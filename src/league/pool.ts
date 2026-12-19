// A pool of worker threads that play games. Each task names the two bots
// (live names, or name@tag for a frozen version: see versions.ts; planner
// weight overrides for tuning) and a seed; each result is the final score. Workers are started once and reused, so a tuning run does not
// pay the start-up cost on every batch.

import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import type { BotFactory } from '../bots/index.ts';
import { load, prepare } from './versions.ts';
import { playMatch } from '../bots/kit/match.ts';
import { makePlanner } from '../bots/claude/planner/index.ts';
import type { Weights } from '../bots/claude/planner/evaluate.ts';

export interface Entrant {
  bot: string;
  weights?: Partial<Weights>;
}

export interface Task {
  id: number;
  seed: number;
  home: Entrant;
  away: Entrant;
  format?: string;
  homeTeam?: string;
  awayTeam?: string;
}

export interface Result {
  id: number;
  home: number;
  away: number;
}

async function factory(e: Entrant): Promise<BotFactory> {
  if (e.weights) {
    if (e.bot !== 'planner') throw new Error('Only the live planner takes weights');
    return makePlanner(e.weights);
  }
  return load(e.bot);
}

export async function play(t: Task): Promise<Result> {
  const home = await factory(t.home);
  const away = await factory(t.away);
  const { stats } = playMatch(
    { format: t.format ?? 'sevens', home: t.homeTeam ?? 'human', away: t.awayTeam ?? 'orc', seed: t.seed },
    { home: home(t.seed * 2), away: away(t.seed * 2 + 1) },
  );
  return { id: t.id, home: stats.score.home, away: stats.score.away };
}

if (!isMainThread && parentPort) {
  const port = parentPort;
  port.on('message', (t: Task | null) => {
    if (t === null) process.exit(0);
    void play(t).then((r) => port.postMessage(r));
  });
}

export class Pool {
  private workers: Worker[] = [];
  constructor(size: number) {
    for (let i = 0; i < size; i++) this.workers.push(new Worker(new URL(import.meta.url)));
  }

  /** Play every task, spreading them over the workers. Results come back in task order. */
  async run(tasks: Task[]): Promise<Result[]> {
    prepare([...new Set(tasks.flatMap((t) => [t.home.bot, t.away.bot]))]);
    const out: Result[] = new Array(tasks.length);
    let next = 0;
    await Promise.all(
      this.workers.map(
        (w) =>
          new Promise<void>((resolve, reject) => {
            const feed = (): void => {
              if (next >= tasks.length) {
                w.off('message', onMessage);
                w.off('error', reject);
                resolve();
                return;
              }
              w.postMessage(tasks[next++]);
            };
            const onMessage = (r: Result): void => {
              out[tasks.findIndex((t) => t.id === r.id)] = r;
              feed();
            };
            w.on('message', onMessage);
            w.on('error', reject);
            feed();
          }),
      ),
    );
    return out;
  }

  close(): void {
    for (const w of this.workers) w.postMessage(null);
  }
}
