import { expect, it } from 'vitest';
import { BOTS, OWNERS } from '../bots/index.ts';
import { playMatch } from '../bots/kit/match.ts';

it('registers Kip as Grok and plays a reproducible full match through the public interface', () => {
  expect(OWNERS['kip']).toBe('grok');
  const play = (factorySeed: number) =>
    playMatch(
      { format: 'sevens', home: 'orc', away: 'human', seed: 5123 },
      { home: BOTS['kip']!(factorySeed), away: BOTS['gpt_v6']!(3) },
    );
  const first = play(1);
  expect(first.final.phase).toBe('gameOver');
  expect(play(2).replay.actions).toEqual(first.replay.actions);
}, 30000);
