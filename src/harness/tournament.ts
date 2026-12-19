// Node tournament harness. Plays many games between two bots and reports
// results. Run with: npm run tournament -- --a greedy --b random --games 200
//
// Each pairing plays half its games with the bots swapped, so neither bot
// gets the same race or side every game.

import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { BOTS } from '../bot/index.ts';
import { playMatch } from '../bot/match.ts';

const { values: args } = parseArgs({
  options: {
    a: { type: 'string', default: 'greedy' },
    b: { type: 'string', default: 'random' },
    games: { type: 'string', default: '100' },
    seed: { type: 'string', default: '1' },
    format: { type: 'string', default: 'sevens' },
    home: { type: 'string', default: 'human' },
    away: { type: 'string', default: 'orc' },
    save: { type: 'string', default: '0' },
  },
});

const games = Number(args.games);
const firstSeed = Number(args.seed);
const toSave = Number(args.save);
const botA = BOTS[args.a];
const botB = BOTS[args.b];
if (!botA || !botB) throw new Error(`Unknown bot. Available: ${Object.keys(BOTS).join(', ')}`);

interface Tally {
  wins: number;
  draws: number;
  losses: number;
  tdFor: number;
  tdAgainst: number;
  cas: number;
  turnovers: number;
}
const tally = (): Tally => ({ wins: 0, draws: 0, losses: 0, tdFor: 0, tdAgainst: 0, cas: 0, turnovers: 0 });
const results = { a: tally(), b: tally() };
let totalActions = 0;
const started = performance.now();

for (let i = 0; i < games; i++) {
  const seed = firstSeed + i;
  const aIsHome = i % 2 === 0;
  const homeName = aIsHome ? args.a : args.b;
  const awayName = aIsHome ? args.b : args.a;
  const { replay, stats } = playMatch(
    { format: args.format, home: args.home, away: args.away, seed, labels: { home: homeName, away: awayName } },
    { home: (aIsHome ? botA : botB)(seed * 2), away: (aIsHome ? botB : botA)(seed * 2 + 1) },
  );
  totalActions += stats.actions;
  const sides = aIsHome ? ({ a: 'home', b: 'away' } as const) : ({ a: 'away', b: 'home' } as const);
  for (const who of ['a', 'b'] as const) {
    const me = sides[who];
    const them = me === 'home' ? 'away' : 'home';
    const t = results[who];
    t.tdFor += stats.score[me];
    t.tdAgainst += stats.score[them];
    t.cas += stats.casualtiesCaused[me];
    t.turnovers += stats.turnovers[me];
    if (stats.score[me] > stats.score[them]) t.wins++;
    else if (stats.score[me] < stats.score[them]) t.losses++;
    else t.draws++;
  }
  if (i < toSave) {
    mkdirSync('replays', { recursive: true });
    writeFileSync(`replays/${args.a}-vs-${args.b}-${seed}.json`, JSON.stringify(replay));
  }
}

const ms = performance.now() - started;
const per = (n: number): string => (n / games).toFixed(2);
console.log(`\n${games} games, ${args.format}, ${args.home} vs ${args.away}, sides alternate`);
console.log(`${(ms / games).toFixed(1)} ms per game, ${((ms * 1000) / totalActions).toFixed(0)} us per action\n`);
console.log('bot'.padEnd(10), 'W'.padStart(5), 'D'.padStart(5), 'L'.padStart(5), '  TD for/game', ' TD agst/game', '  cas/game', '  turnovers/game');
for (const who of ['a', 'b'] as const) {
  const t = results[who];
  const name = who === 'a' ? args.a : args.b;
  console.log(
    name.padEnd(10),
    String(t.wins).padStart(5),
    String(t.draws).padStart(5),
    String(t.losses).padStart(5),
    per(t.tdFor).padStart(13),
    per(t.tdAgainst).padStart(13),
    per(t.cas).padStart(10),
    per(t.turnovers).padStart(16),
  );
}
if (toSave > 0) console.log(`\nSaved ${Math.min(toSave, games)} replays to replays/ (open them in the viewer)`);
