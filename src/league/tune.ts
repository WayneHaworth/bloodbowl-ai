// Phase 6: tune the planner's weights by self-play.
//
// A hill climber that can cope with noisy results: each round it nudges two
// or three weights at random, plays the nudged planner against the current
// best for a batch of games (sides alternate, seeds paired), and keeps the
// nudge only if it scores clearly better: its average touchdown margin more
// than two standard errors above zero. Margin rather than wins: planner
// games are mostly draws, and the margin still tells a 1:0 from a 2:0.
//
// Run: npm run tune -- --rounds 30 --games 240 --jobs 24
// Writes tuning/best.json (the weights to adopt) and tuning/log.jsonl.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { DEFAULT_WEIGHTS, TUNABLE, type Weights } from '../bots/claude/planner/evaluate.ts';
import { Pool, type Task } from './pool.ts';

const { values: args } = parseArgs({
  options: {
    rounds: { type: 'string', default: '20' },
    games: { type: 'string', default: '240' },
    jobs: { type: 'string', default: '16' },
    seed: { type: 'string', default: '100000' },
    step: { type: 'string', default: '0.2' },
    from: { type: 'string' },
    out: { type: 'string', default: 'tuning' },
  },
});

type Tunable = Exclude<keyof Weights, 'stall'>;
const keys = Object.keys(TUNABLE) as Tunable[];

/** Small seeded generator so a tuning run can be repeated. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = rng(Number(args.seed));
const gauss = (): number => Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand());

function nudge(w: Weights, step: number): { next: Weights; changed: Tunable[] } {
  const next = { ...w };
  const count = 2 + Math.floor(rand() * 2);
  const changed: Tunable[] = [];
  while (changed.length < count) {
    const k = keys[Math.floor(rand() * keys.length)]!;
    if (changed.includes(k)) continue;
    const [lo, hi] = TUNABLE[k];
    next[k] = Math.round(Math.min(hi, Math.max(lo, w[k] + gauss() * step * (hi - lo))) * 1000) / 1000;
    changed.push(k);
  }
  return { next, changed };
}

/** Score of `a` against `b` over paired games: points per game and its standard error. */
async function duel(pool: Pool, a: Weights, b: Weights, games: number, firstSeed: number): Promise<{ margin: number; se: number; w: number; d: number; l: number }> {
  const tasks: Task[] = [];
  for (let i = 0; i < games; i++) {
    const aHome = i % 2 === 0;
    const seed = firstSeed + Math.floor(i / 2); // each seed played twice, once from each side
    tasks.push({ id: i, seed, home: { bot: 'planner', weights: aHome ? a : b }, away: { bot: 'planner', weights: aHome ? b : a } });
  }
  const results = await pool.run(tasks);
  let w = 0;
  let d = 0;
  let l = 0;
  const pts: number[] = [];
  results.forEach((r, i) => {
    const aHome = i % 2 === 0;
    const diff = aHome ? r.home - r.away : r.away - r.home;
    if (diff > 0) w++;
    else if (diff < 0) l++;
    else d++;
    pts.push(diff);
  });
  const mean = pts.reduce((s, x) => s + x, 0) / pts.length;
  const sd = Math.sqrt(pts.reduce((s, x) => s + (x - mean) ** 2, 0) / (pts.length - 1));
  return { margin: mean, se: sd / Math.sqrt(pts.length), w, d, l };
}

const rounds = Number(args.rounds);
const games = Number(args.games);
const step = Number(args.step);
mkdirSync(args.out, { recursive: true });
const log = `${args.out}/log.jsonl`;
let best: Weights = { ...DEFAULT_WEIGHTS };
if (args.from && existsSync(args.from)) best = { ...best, ...JSON.parse(readFileSync(args.from, 'utf8')) };

const pool = new Pool(Number(args.jobs));
const started = performance.now();
let accepted = 0;
for (let round = 1; round <= rounds; round++) {
  const { next, changed } = nudge(best, step);
  const r = await duel(pool, next, best, games, Number(args.seed) + round * 10_000);
  const keep = r.margin > 2 * r.se;
  const desc = changed.map((k) => `${k} ${best[k]} -> ${next[k]}`).join(', ');
  console.log(`round ${round}: ${desc} | ${r.w}-${r.d}-${r.l}, margin ${r.margin.toFixed(3)} +/- ${r.se.toFixed(3)} ${keep ? 'KEPT' : ''}`);
  appendFileSync(log, JSON.stringify({ round, changed, from: Object.fromEntries(changed.map((k) => [k, best[k]])), to: Object.fromEntries(changed.map((k) => [k, next[k]])), ...r, keep }) + '\n');
  if (keep) {
    best = next;
    accepted++;
    const { stall: _stall, ...tuned } = best;
    writeFileSync(`${args.out}/best.json`, JSON.stringify(tuned, null, 2) + '\n');
  }
}
pool.close();
console.log(`\n${accepted} of ${rounds} nudges kept in ${((performance.now() - started) / 60000).toFixed(1)} min. Best weights in ${args.out}/best.json`);
