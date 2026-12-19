// Paired-seed evaluation against a league of opponents.
//
// Every seed is played twice, once from each side, so the dice and the
// roster luck cancel out. With two races, swapping sides also swaps who plays
// which race in the mixed matchup. The unit of evidence is the pair: A's
// touchdown margin summed over both games of a seed, and the standard error
// comes from those pairs.
//
// The gate for adopting a change compares two runs on the same seeds:
// save the old version's run with --out, then run the new one with
// --baseline pointing at it. Pair by pair, the new version must improve the
// league margin with p < 0.05, and must not get significantly worse against
// any single opponent. (Beating each opponent outright is reported, but is
// a goal, not the gate: nothing could pass while a stronger bot is in the
// league.) The baseline must cover every pair this run plays: if the league
// changed since it was saved, the gate fails and says how to regenerate it.
//
// Bots are live names or name@tag (frozen versions, see versions.ts). The
// default opponents are the league in league.ts.
//
// Run: npm run eval -- --a planner --pairs 100 --jobs 28 --baseline eval/claude-beam.json

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { TEAM_LISTS } from '../engine/index.ts';
import { DEV_SEED, HOLDOUT_SEED, LEAGUE } from './league.ts';
import { Pool, type Task } from './pool.ts';

const { values: args } = parseArgs({
  options: {
    a: { type: 'string', default: 'planner' },
    b: { type: 'string', default: LEAGUE.join(',') },
    pairs: { type: 'string', default: '100' },
    seed: { type: 'string', default: String(DEV_SEED) },
    matchup: { type: 'string', default: 'all' },
    format: { type: 'string', default: 'sevens' },
    jobs: { type: 'string', default: '16' },
    out: { type: 'string' },
    baseline: { type: 'string' },
  },
});

/** Race pairings to play: "all" is every unordered pair of races, including mirrors. */
function matchups(spec: string): [string, string][] {
  if (spec !== 'all') return spec.split(',').map((m) => m.split('-vs-') as [string, string]);
  const races = Object.keys(TEAM_LISTS);
  const out: [string, string][] = [];
  races.forEach((r, i) => races.slice(i).forEach((s) => out.push([r, s])));
  return out;
}

interface Tally {
  w: number;
  d: number;
  l: number;
  tdFor: number;
  tdAgainst: number;
  pairMargins: number[];
}

const blank = (): Tally => ({ w: 0, d: 0, l: 0, tdFor: 0, tdAgainst: 0, pairMargins: [] });

/** Two-sided p-value of a z-score (normal approximation). */
function pValue(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  // Abramowitz and Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 1 - erf;
}

export interface Summary {
  games: number;
  w: number;
  d: number;
  l: number;
  points: number;
  tdFor: number;
  tdAgainst: number;
  /** Mean touchdown margin per game, its standard error, z and p. */
  margin: number;
  se: number;
  z: number;
  p: number;
}

function summarise(t: Tally): Summary {
  const games = t.w + t.d + t.l;
  const n = t.pairMargins.length;
  const mean = t.pairMargins.reduce((s, x) => s + x, 0) / n;
  const sd = Math.sqrt(t.pairMargins.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, n - 1));
  // Per pair (two games) -> per game.
  const margin = mean / 2;
  const se = sd / Math.sqrt(n) / 2;
  const z = se > 0 ? margin / se : 0;
  return { games, w: t.w, d: t.d, l: t.l, points: (t.w + t.d / 2) / games, tdFor: t.tdFor / games, tdAgainst: t.tdAgainst / games, margin, se, z, p: pValue(z) };
}

function line(name: string, s: Summary): string {
  const pts = `${(100 * s.points).toFixed(1)}%`;
  const m = `${s.margin >= 0 ? '+' : ''}${s.margin.toFixed(3)} +/- ${(1.96 * s.se).toFixed(3)}`;
  return `${name.padEnd(22)} ${String(s.games).padStart(5)}  ${`${s.w}/${s.d}/${s.l}`.padEnd(13)} ${pts.padStart(6)}  ${s.tdFor.toFixed(2)} v ${s.tdAgainst.toFixed(2)}  ${m.padEnd(18)} z ${s.z.toFixed(2).padStart(6)}  p ${s.p < 0.0001 ? '<0.0001' : s.p.toFixed(4)}`;
}

/** A saved run (--out), used as a baseline (--baseline). */
interface Saved {
  a: string;
  league?: string[];
  pairsPerMatchup?: number;
  seed?: number;
  matchups?: string[];
  pairs: Record<string, number>;
}

const opponents = args.b.split(',');
if (Number(args.seed) >= HOLDOUT_SEED) throw new Error('Those are the held-out leaderboard seeds: develop and gate on the dev seeds');
const pairs = Number(args.pairs);
const races = matchups(args.matchup);
const firstSeed = Number(args.seed);

const tasks: Task[] = [];
const meta: { opp: string; race: string; seed: number; aHome: boolean }[] = [];
for (const opp of opponents)
  for (const [r1, r2] of races)
    for (let i = 0; i < pairs; i++) {
      const seed = firstSeed + i;
      for (const aHome of [true, false]) {
        meta.push({ opp, race: `${r1}-vs-${r2}`, seed, aHome });
        tasks.push({
          id: tasks.length,
          seed,
          format: args.format,
          homeTeam: r1,
          awayTeam: r2,
          home: { bot: aHome ? args.a : opp },
          away: { bot: aHome ? opp : args.a },
        });
      }
    }

const started = performance.now();
const pool = new Pool(Number(args.jobs));
const results = await pool.run(tasks);
pool.close();

const byOpp = new Map<string, Tally>();
const byRace = new Map<string, Tally>();
const all = blank();
const pending = new Map<string, number>();
/** Each pair's margin by opponent, race matchup and seed, for comparing runs. */
const pairsByKey: Record<string, number> = {};
results.forEach((r, i) => {
  const m = meta[i]!;
  const forA = m.aHome ? r.home : r.away;
  const against = m.aHome ? r.away : r.home;
  const keys = [`${m.opp}`, `${m.opp} ${m.race}`];
  for (const t of [all, ...keys.map((k, j) => {
    const map = j === 0 ? byOpp : byRace;
    if (!map.has(k)) map.set(k, blank());
    return map.get(k)!;
  })]) {
    if (forA > against) t.w++;
    else if (forA < against) t.l++;
    else t.d++;
    t.tdFor += forA;
    t.tdAgainst += against;
  }
  // Pair the two games of a seed.
  const pk = `${m.opp}|${m.race}|${m.seed}`;
  const prev = pending.get(pk);
  if (prev === undefined) pending.set(pk, forA - against);
  else {
    const pm = prev + forA - against;
    pairsByKey[pk] = pm;
    all.pairMargins.push(pm);
    byOpp.get(m.opp)!.pairMargins.push(pm);
    byRace.get(`${m.opp} ${m.race}`)!.pairMargins.push(pm);
  }
});

console.log(`${args.a} against ${opponents.join(', ')}: ${pairs} pairs per race matchup, seeds ${firstSeed}+\n`);
console.log(`${'opponent'.padEnd(22)} games  W/D/L         points  TD/game       margin (95%)       z         p`);
for (const opp of opponents) {
  for (const [r1, r2] of races) console.log(line(`  ${opp} ${r1}-${r2}`, summarise(byRace.get(`${opp} ${r1}-vs-${r2}`)!)));
  console.log(line(opp, summarise(byOpp.get(opp)!)));
}
const overall = summarise(all);
console.log(line('LEAGUE', overall));

const behind = opponents.filter((o) => summarise(byOpp.get(o)!).z < -1.96);
console.log(`\nAgainst the league: ${overall.z > 1.96 ? 'significantly ahead' : overall.z < -1.96 ? 'significantly behind' : 'level'}${behind.length ? `; significantly behind ${behind.join(', ')}` : ''}. ${tasks.length} games in ${((performance.now() - started) / 1000).toFixed(0)} s.`);

if (args.out) {
  mkdirSync(dirname(args.out), { recursive: true });
  const saved: Saved = { a: args.a, league: opponents, pairsPerMatchup: pairs, seed: firstSeed, matchups: races.map(([r1, r2]) => `${r1}-vs-${r2}`), pairs: pairsByKey };
  writeFileSync(args.out, JSON.stringify(saved) + '\n');
}

if (args.baseline) {
  const base = JSON.parse(readFileSync(args.baseline, 'utf8')) as Saved;
  // Refuse a comparison that would quietly leave pairs out: the baseline
  // must hold every pair this run played (each opponent, matchup and seed).
  const missing = new Map<string, number>();
  for (const k of Object.keys(pairsByKey)) if (!(k in base.pairs)) missing.set(k.split('|')[0]!, (missing.get(k.split('|')[0]!) ?? 0) + 1);
  if (missing.size) {
    console.log(`\nGate: FAIL (incomplete baseline). ${args.baseline} is missing ${[...missing].map(([o, n]) => `${n} pairs against ${o}`).join(', ')}.`);
    console.log(`Regenerate it with the same league, pairs and seed: npm run eval -- --a ${base.a} --b ${opponents.join(',')} --pairs ${pairs} --seed ${firstSeed} --out ${args.baseline}`);
    process.exit(1);
  }
  /** Improvement per game, pair by pair on shared seeds. */
  const diff = (filter: (k: string) => boolean): { d: number; se: number; z: number; n: number } => {
    const xs: number[] = [];
    for (const [k, v] of Object.entries(pairsByKey)) if (filter(k) && k in base.pairs) xs.push((v - base.pairs[k]!) / 2);
    const n = xs.length;
    const mean = xs.reduce((s, x) => s + x, 0) / Math.max(1, n);
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, n - 1));
    const se = sd / Math.sqrt(Math.max(1, n));
    return { d: mean, se, z: se > 0 ? mean / se : 0, n };
  };
  console.log(`\nChange from ${base.a} (same seeds, per game):`);
  const worse: string[] = [];
  for (const opp of opponents) {
    const r = diff((k) => k.startsWith(`${opp}|`));
    if (r.z < -1.96) worse.push(opp);
    console.log(`  ${opp.padEnd(20)} ${r.d >= 0 ? '+' : ''}${r.d.toFixed(3)} +/- ${(1.96 * r.se).toFixed(3)}  z ${r.z.toFixed(2)}  (${r.n} pairs)`);
  }
  const all = diff(() => true);
  console.log(`  ${'LEAGUE'.padEnd(20)} ${all.d >= 0 ? '+' : ''}${all.d.toFixed(3)} +/- ${(1.96 * all.se).toFixed(3)}  z ${all.z.toFixed(2)}  p ${pValue(all.z).toFixed(4)}`);
  const pass = all.z > 1.96 && worse.length === 0;
  console.log(`Gate: ${pass ? 'PASS' : 'FAIL'}${all.z > 1.96 ? '' : ' (league improvement not significant)'}${worse.length ? ` (significantly worse against ${worse.join(', ')})` : ''}`);
}
