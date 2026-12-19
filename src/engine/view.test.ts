// A bot must not be able to read future dice rolls (decision 0012).

import { describe, expect, it } from 'vitest';
import { HUMAN_SEVENS, ORC_SEVENS, SEVENS, SeededDice, apply, botView, legalActions, newGame, seedRng, type GameState } from './index.ts';

const start = (): GameState => newGame({ format: SEVENS, home: HUMAN_SEVENS, away: ORC_SEVENS, seed: 7 });

/** True if any object anywhere in the value looks like dice state. */
function containsRngState(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  const keys = Object.keys(value).sort().join(',');
  if (keys === 'a,b,c,d') return true;
  return Object.values(value).some(containsRngState);
}

describe('bot view', () => {
  it('hides the dice state completely', () => {
    const state = start();
    expect(containsRngState(state)).toBe(true);
    const view = botView(state);
    expect(view.rng).toBeNull();
    expect(containsRngState(view)).toBe(false);
  });

  it('reveals nothing about the dice: positions that differ only in dice look identical', () => {
    const a = start();
    const b = { ...structuredClone(a), rng: seedRng(999) };
    expect(b.rng).not.toEqual(a.rng);
    expect(botView(b)).toEqual(botView(a));
  });

  it('refuses to roll the hidden dice, so a bot must bring its own', () => {
    const view = botView(start());
    const action = legalActions(view)[0]!;
    expect(() => apply(view, action)).toThrow(/hidden/);
    const own = SeededDice.fromSeed(1);
    expect(() => apply(view, action, own)).not.toThrow();
  });

  it('is a copy: changing the view does not touch the real game', () => {
    const state = start();
    const before = structuredClone(state);
    const view = botView(state);
    view.players[0]!.ma = 99;
    view.teams.home.score = 5;
    expect(state).toEqual(before);
  });

  it('a whole game can be driven from bot views', () => {
    let state = start();
    const rng = SeededDice.fromSeed(3);
    for (let i = 0; i < 5000 && state.phase !== 'gameOver'; i++) {
      const options = legalActions(botView(state));
      const auto = options.find((o) => o.type === 'setupAuto');
      const choice = auto ?? options[rng.roll(options.length) - 1]!;
      state = apply(state, choice).state; // the referee rolls the real dice
    }
    expect(state.phase).toBe('gameOver');
  });
});
