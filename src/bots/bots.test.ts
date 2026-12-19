import { describe, expect, it } from 'vitest';
import { replayStates } from '../engine/index.ts';
import { BOTS } from './index.ts';
import { playMatch } from './kit/match.ts';

const setup = (seed: number) => ({ format: 'sevens', home: 'human', away: 'orc', seed });

describe('baseline bots', { timeout: 120_000 }, () => {
  it('greedy beats random', () => {
    let greedyWins = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const greedyHome = seed % 2 === 0;
      const { stats } = playMatch(setup(seed), {
        home: (greedyHome ? BOTS.greedy! : BOTS.random!)(seed),
        away: (greedyHome ? BOTS.random! : BOTS.greedy!)(seed + 100),
      });
      const g = greedyHome ? stats.score.home - stats.score.away : stats.score.away - stats.score.home;
      if (g > 0) greedyWins++;
    }
    expect(greedyWins).toBeGreaterThanOrEqual(8);
  });

  it('a replay reproduces the game exactly', () => {
    const { replay, final } = playMatch(setup(5), { home: BOTS.greedy!(1), away: BOTS.greedy!(2) });
    const json = JSON.parse(JSON.stringify(replay));
    const { states } = replayStates(json);
    expect(states[states.length - 1]).toEqual(final);
  });
});
