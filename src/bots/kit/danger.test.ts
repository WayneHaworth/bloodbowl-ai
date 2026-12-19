import { describe, expect, it } from 'vitest';
import { SeededDice, apply, botView, legalActions, player, sq, type Action, type GameState } from '../../engine/index.ts';
import { scenario } from '../../engine/scenario.ts';
import { blitzDanger, dangerAt } from './danger.ts';

describe('blitz danger', () => {
  it('is zero with nobody in reach', () => {
    const v = botView(scenario({ home: [{ id: 'h5', x: 2, y: 5 }], away: [{ id: 'a4', x: 18, y: 5 }] }));
    expect(dangerAt(v, player(v, 'h5'), sq(2, 5))).toBe(0);
  });

  it('an opponent already next to you blocks without moving: one die, 1 in 2 for a plain lineman', () => {
    const v = botView(scenario({ home: [{ id: 'h5', x: 5, y: 5 }], away: [{ id: 'a4', x: 6, y: 5 }] }));
    expect(dangerAt(v, player(v, 'h5'), sq(5, 5))).toBeCloseTo(1 / 2);
  });

  it('a blitzer who needs a rush for the block: arrive 5/6, then knock down 1/2', () => {
    // Orc Blitzer (MA 6) is 7 squares away: 6 squares to get adjacent, then the block costs a rush.
    const v = botView(scenario({ home: [{ id: 'h5', x: 5, y: 5 }], away: [{ id: 'a1', x: 12, y: 5 }] }));
    expect(dangerAt(v, player(v, 'h5'), sq(5, 5))).toBeCloseTo((5 / 6) * (1 / 2));
  });

  it('only one blitz per turn: two equal blitzers are no worse than one', () => {
    const one = botView(scenario({ home: [{ id: 'h5', x: 5, y: 5 }], away: [{ id: 'a1', x: 12, y: 5 }] }));
    const two = botView(scenario({ home: [{ id: 'h5', x: 5, y: 5 }], away: [{ id: 'a1', x: 12, y: 5 }, { id: 'a2', x: 12, y: 7 }] }));
    expect(dangerAt(two, player(two, 'h5'), sq(5, 5))).toBeCloseTo(dangerAt(one, player(one, 'h5'), sq(5, 5)));
  });

  it('the map is low far away, higher close in, and blank where players stand', () => {
    const v = botView(scenario({ home: [{ id: 'h5', x: 2, y: 5 }], away: [{ id: 'a1', x: 12, y: 5 }] }));
    const g = blitzDanger(v, player(v, 'h5'));
    expect(g[0]![0]).toBe(0);
    expect(g[11]![5]).toBeGreaterThan(0.4);
    expect(Number.isNaN(g[12]![5]!)).toBe(true);
  });
});

describe('blitz danger matches the engine (simulated)', { timeout: 120_000 }, () => {
  it('a rush-to-block blitz knocks the target down as often as predicted', () => {
    const start = scenario({ home: [{ id: 'h5', x: 5, y: 5 }], away: [{ id: 'a1', x: 12, y: 5 }], active: 'away' });
    const predicted = dangerAt(botView(start), player(start, 'h5'), sq(5, 5));
    const path: Action[] = [11, 10, 9, 8, 7, 6].map((x) => ({ type: 'moveTo', square: sq(x, 5) }));
    const answer = (s: GameState, legal: Action[]): Action => {
      const p = s.prompt!;
      if (p.kind === 'reroll' || p.kind === 'blockReroll') return legal.find((a) => a.type === 'reroll' && a.source === 'none')!;
      if (p.kind === 'followUp') return legal.find((a) => a.type === 'followUp' && !a.follow)!;
      return legal[0]!;
    };
    const N = 3000;
    let down = 0;
    for (let i = 0; i < N; i++) {
      const dice = SeededDice.fromSeed(i);
      let s = apply(start, { type: 'activate', playerId: 'a1', kind: 'blitz', target: 'h5' }, dice).state;
      for (const a of [...path, { type: 'blitzBlock' } as Action]) {
        if (s.active !== 'away' || !s.activation) break;
        s = apply(s, a, dice).state;
        while (s.prompt) s = apply(s, answer(s, legalActions(s)), dice).state;
      }
      const h5 = player(s, 'h5');
      if (h5.location !== 'pitch' || h5.stance !== 'standing') down++;
    }
    expect(Math.abs(down / N - predicted)).toBeLessThan(0.03);
  });
});
