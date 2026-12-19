// A fingerprint of the rules: plays fixed games with the fixed benchmark bots
// (random and greedy, which never change) in both formats and hashes every
// action and score. Two checkouts with the same fingerprint run the same
// rules. Used by review-branch.mjs when a branch touches the engine or kit.
//
// Run: node scripts/fingerprint.ts [checkout root, default this one]

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2] ?? resolve(import.meta.dirname, '..'));
const layout = existsSync(resolve(root, 'src/bots/index.ts')) ? { reg: 'src/bots/index.ts', match: 'src/bots/kit/match.ts' } : { reg: 'src/bot/index.ts', match: 'src/bot/match.ts' };
const { BOTS } = await import(pathToFileURL(resolve(root, layout.reg)).href);
const { playMatch } = await import(pathToFileURL(resolve(root, layout.match)).href);

const h = createHash('sha256');
let games = 0;
for (const format of ['sevens', 'elevens']) {
  for (const [a, b] of [
    ['random', 'greedy'],
    ['greedy', 'random'],
    ['greedy', 'greedy'],
  ]) {
    for (let seed = 1; seed <= (format === 'sevens' ? 40 : 8); seed++) {
      const races = seed % 3 === 0 ? ['orc', 'orc'] : seed % 3 === 1 ? ['human', 'orc'] : ['human', 'human'];
      const r = playMatch({ format, home: races[0], away: races[1], seed }, { home: BOTS[a](seed), away: BOTS[b](seed + 1) });
      h.update(JSON.stringify(r.replay.actions) + JSON.stringify(r.stats.score));
      games++;
    }
  }
}
console.log(`${games} games ${h.digest('hex')}`);
