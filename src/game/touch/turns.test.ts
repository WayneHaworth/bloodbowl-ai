import { expect, it } from 'vitest';
import type { GameEvent } from '../../engine/index.ts';
import { nextTurn, previousTurn } from './turns.ts';

it('finds the whole previous opponent turn after the next kickoff', () => {
  const history: GameEvent[][] = [
    [],
    [{ type: 'turnStart', side: 'home', half: 1, turn: 1 }],
    [{ type: 'turnStart', side: 'away', half: 1, turn: 1 }],
    ...Array.from({ length: 30 }, () => []),
    [{ type: 'turnStart', side: 'home', half: 1, turn: 2 }],
  ];
  expect(previousTurn(history, 33, 'away')).toBe(2);
  expect(previousTurn(history, 1, 'away')).toBeNull();
  expect(previousTurn(history, 32)).toBe(2);
  expect(previousTurn(history, -1)).toBeNull();
  expect(nextTurn(history, 2)).toBe(33);
  expect(nextTurn(history, 33)).toBeNull();
});
