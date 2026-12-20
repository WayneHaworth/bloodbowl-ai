import { it, expect } from 'vitest';
import { botView, legalActions, type Action } from '../../engine/index.ts';
import { gptV6 } from '../../bots/gpt/v4/index.ts';
import { createMatch, Match } from './match.ts';

it('restores a selected player, aimed route and undo point', () => {
  const m = createMatch('human', 5);
  const a = m.legal.find((a) => a.type === 'activate' && a.kind === 'move')!;
  if (a.type !== 'activate') throw Error('no player');
  m.ui = { selected: a.playerId, targeting: null };
  m.act([a]);
  const step = m.legal.find((a) => a.type === 'moveTo');
  if (!step || step.type !== 'moveTo') throw Error('no step');
  m.aim = step.square;
  const restored = new Match(structuredClone(m.save()));
  expect(restored.actions()).toEqual(m.actions());
  expect(restored.state).toEqual(m.state);
  restored.undo();
  expect(restored.state.activation).toBeNull();
});
it('plays through both halves, including reloading in the middle of V6 activations and prompts', () => {
  let prompts = 0,
    moves = 0;
  for (const seed of [1, 6, 14, 25]) {
    let m = createMatch(seed % 2 ? 'human' : 'orc', seed, true);
    const human = gptV6(0),
      opponent = gptV6(0);
    for (let n = 0; n < 2200 && m.state.phase !== 'gameOver'; n++) {
      const s = m.state;
      if (s.prompt) prompts++;
      const act = (m.mine ? human : opponent).decide(botView(s), legalActions(s));
      if (m.mine) m.act([act]);
      else {
        if (s.activation && moves < 12 && act.type === 'moveTo') {
          moves++;
          m = new Match(structuredClone(m.save()));
          expect(m.state).toEqual(s);
        }
        m.botStep();
      }
      const last: Action = m.session.replay.actions.at(-1)!;
      expect(last).toEqual(act);
    }
    expect(m.state.phase).toBe('gameOver');
  }
  expect(moves).toBe(12);
  expect(prompts).toBeGreaterThan(0);
}, 20000);
