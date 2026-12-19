// Diagnostics: why does one bot beat another? Plays A against B over every
// race matchup, each seed from both sides, in parallel, and reports tempo
// (turns from gaining the ball to scoring), how many players act per turn,
// how many stand idle, turnovers by cause, and how fast each side scores
// after the other loses the ball.
//
// Run: node src/bots/claude/tools/diagnose.ts planner@claude-beam gpt_v4@gpt-v4 [pairs=20] [jobs=16]

import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { load } from '../../../league/versions.ts';
import { playMatch } from '../../kit/match.ts';
import { replayStates, type GameState, type Side } from '../../../engine/index.ts';

interface SideStats {
  td: number;
  turns: number;
  activations: number;
  idle: number;
  turnovers: Record<string, number>;
  /** Touchdowns by how many of the scorer's own turns started between gaining the ball and scoring. */
  tdLag: number[];
  /** Times this side gained the ball, and how many became touchdowns. */
  gains: number;
  gainsScored: number;
  /** Own turns started while holding the ball. */
  holdTurns: number;
  /** Blitzes aimed at the opposing ball carrier. */
  carrierBlitzes: number;
  /** Opponent turns where we could have blitzed their carrier (blitz unused, carrier on pitch). */
  carrierChances: number;
}

interface Task {
  seed: number;
  home: string;
  away: string;
  homeTeam: string;
  awayTeam: string;
  /** Which entrant ('a' or 'b') plays home. */
  aHome: boolean;
}

const blank = (): SideStats => ({ td: 0, turns: 0, activations: 0, idle: 0, turnovers: {}, tdLag: [], gains: 0, gainsScored: 0, holdTurns: 0, carrierBlitzes: 0, carrierChances: 0 });

const carrierSide = (s: GameState): Side | null => {
  const c = s.ball.carrier ? s.players.find((p) => p.id === s.ball.carrier) : undefined;
  return c ? c.side : null;
};

async function playOne(t: Task): Promise<{ a: SideStats; b: SideStats }> {
  const home = (await load(t.home))(t.seed * 2);
  const away = (await load(t.away))(t.seed * 2 + 1);
  const { replay } = playMatch({ format: 'sevens', home: t.homeTeam, away: t.awayTeam, seed: t.seed }, { home, away });
  const { states, events } = replayStates(replay);
  const st: Record<Side, SideStats> = { home: blank(), away: blank() };
  let holder: Side | null = null;
  let gainAt: { side: Side; turnsSeen: number } | null = null;
  let current: Side | null = null;

  for (let i = 1; i < states.length; i++) {
    const before = states[i - 1]!;
    const after = states[i]!;
    const action = replay.actions[i - 1]!;
    if (action.type === 'activate' && before.phase === 'turn') {
      st[before.active].activations++;
      if (action.kind === 'blitz' && action.target && action.target === before.ball.carrier) st[before.active].carrierBlitzes++;
    }
    for (const e of events[i]!) {
      if (e.type === 'turnStart') {
        // The previous team turn ended at `before`: count who stood idle.
        if (current) {
          st[current].idle += before.players.filter((p) => p.side === current && p.location === 'pitch' && p.stance === 'standing' && !p.activated).length;
        }
        current = e.side;
        st[e.side].turns++;
        if (carrierSide(after) === e.side) st[e.side].holdTurns++;
        if (gainAt && gainAt.side === e.side) gainAt.turnsSeen++;
        const opp = e.side === 'home' ? 'away' : 'home';
        const carrier = after.ball.carrier ? after.players.find((p) => p.id === after.ball.carrier) : undefined;
        if (carrier && carrier.side === opp && !after.teams[e.side].blitzUsed) st[e.side].carrierChances++;
      }
      if (e.type === 'turnover') st[e.side].turnovers[e.reason] = (st[e.side].turnovers[e.reason] ?? 0) + 1;
      if (e.type === 'touchdown') {
        st[e.side].td++;
        if (gainAt && gainAt.side === e.side) {
          st[e.side].tdLag.push(gainAt.turnsSeen);
          st[e.side].gainsScored++;
        }
        gainAt = null;
      }
      if (e.type === 'driveStart' || e.type === 'halfEnd') {
        gainAt = null;
        current = null;
      }
    }
    const h = carrierSide(after);
    if (h && h !== holder) {
      st[h].gains++;
      // A gain during your own turn counts as turn 0; otherwise the next own turn is 0.
      const ownTurn = after.phase === 'turn' && after.active === h;
      gainAt = { side: h, turnsSeen: ownTurn ? 0 : -1 };
    }
    holder = h;
  }
  const aSide: Side = t.aHome ? 'home' : 'away';
  return { a: st[aSide], b: st[aSide === 'home' ? 'away' : 'home'] };
}

if (!isMainThread && parentPort) {
  const port = parentPort;
  port.on('message', (t: Task | null) => {
    if (t === null) process.exit(0);
    void playOne(t).then((r) => port.postMessage(r));
  });
} else if (isMainThread) {
  const [a = 'planner@claude-beam', b = 'gpt_v4@gpt-v4', pairsArg = '20', jobsArg] = process.argv.slice(2);
  const pairs = Number(pairsArg);
  const jobs = Number(jobsArg ?? Math.max(1, availableParallelism() - 1));
  const matchups: [string, string][] = [
    ['human', 'human'],
    ['human', 'orc'],
    ['orc', 'orc'],
  ];
  const tasks: Task[] = [];
  for (const [r1, r2] of matchups)
    for (let k = 0; k < pairs; k++) {
      const seed = 5000 + k;
      tasks.push({ seed, home: a, away: b, homeTeam: r1, awayTeam: r2, aHome: true });
      tasks.push({ seed, home: b, away: a, homeTeam: r1, awayTeam: r2, aHome: false });
    }
  const total: { a: SideStats; b: SideStats } = { a: blank(), b: blank() };
  const add = (into: SideStats, x: SideStats): void => {
    for (const k of ['td', 'turns', 'activations', 'idle', 'gains', 'gainsScored', 'holdTurns', 'carrierBlitzes', 'carrierChances'] as const) into[k] += x[k];
    into.tdLag.push(...x.tdLag);
    for (const [r, n] of Object.entries(x.turnovers)) into.turnovers[r] = (into.turnovers[r] ?? 0) + n;
  };
  const started = Date.now();
  let next = 0;
  let done = 0;
  await new Promise<void>((resolve) => {
    for (let w = 0; w < Math.min(jobs, tasks.length); w++) {
      const worker = new Worker(fileURLToPath(import.meta.url));
      const feed = (): void => worker.postMessage(next < tasks.length ? tasks[next++]! : null);
      worker.on('message', (r: { a: SideStats; b: SideStats }) => {
        add(total.a, r.a);
        add(total.b, r.b);
        if (++done === tasks.length) resolve();
        feed();
      });
      feed();
    }
  });

  const games = tasks.length;
  const row = (name: string, s: SideStats): string[] => {
    const lag = [0, 1, 2, 3].map((n) => s.tdLag.filter((x) => (n === 3 ? x >= 3 : x === n)).length);
    const to = Object.values(s.turnovers).reduce((x, y) => x + y, 0);
    return [
      name,
      (s.td / games).toFixed(2),
      (s.activations / s.turns).toFixed(2),
      (s.idle / s.turns).toFixed(2),
      (to / games).toFixed(2),
      `${s.gainsScored}/${s.gains} (${Math.round((100 * s.gainsScored) / Math.max(1, s.gains))}%)`,
      lag.join(' / '),
      (s.holdTurns / Math.max(1, s.gainsScored + (s.gains - s.gainsScored))).toFixed(2),
      `${s.carrierBlitzes}/${s.carrierChances}`,
    ];
  };
  const head = ['bot', 'TD/game', 'acts/turn', 'idle/turn', 'TO/game', 'gains scored', 'TD lag 0/1/2/3+', 'hold turns/gain', 'carrier blitzes/chances'];
  const rows = [head, row(a, total.a), row(b, total.b)];
  const widths = head.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  for (const r of rows) console.log(r.map((c, i) => c.padEnd(widths[i]!)).join('  '));
  for (const [name, s] of [
    [a, total.a],
    [b, total.b],
  ] as const) {
    const causes = Object.entries(s.turnovers)
      .sort((x, y) => y[1] - x[1])
      .map(([r, n]) => `${r} ${(n / games).toFixed(2)}`)
      .join(', ');
    console.log(`${name} turnovers per game: ${causes}`);
  }
  console.log(`${games} games in ${Math.round((Date.now() - started) / 1000)} s`);
}
