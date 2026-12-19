// Rules geometry: direction templates, push squares, pass ranges and the
// interception corridor. Board state queries live in state.ts.

import type { FormatConfig } from './format.ts';
import { onPitch, sq, type Square } from './pitch.ts';

/**
 * Random direction template, indexed by a D8 roll (1 to 8):
 *   1 2 3
 *   4 . 5
 *   6 7 8
 * with "up" meaning towards y = 0.
 */
export const D8_DIRECTIONS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

export function d8Step(from: Square, roll: number): Square {
  const d = D8_DIRECTIONS[roll - 1]!;
  return sq(from.x + d[0], from.y + d[1]);
}

/** The three squares a player can be pushed into, away from the pusher. */
export function pushSquares(pusher: Square, victim: Square): Square[] {
  const dx = Math.sign(victim.x - pusher.x);
  const dy = Math.sign(victim.y - pusher.y);
  if (dx !== 0 && dy !== 0) {
    // Diagonal push: straight on, and the two squares either side of it.
    return [sq(victim.x + dx, victim.y + dy), sq(victim.x + dx, victim.y), sq(victim.x, victim.y + dy)];
  }
  if (dx !== 0) return [sq(victim.x + dx, victim.y), sq(victim.x + dx, victim.y - 1), sq(victim.x + dx, victim.y + 1)];
  return [sq(victim.x, victim.y + dy), sq(victim.x - 1, victim.y + dy), sq(victim.x + 1, victim.y + dy)];
}

export type PassRange = 'quick' | 'short' | 'long' | 'bomb';

export const PASS_MODIFIER: Record<PassRange, number> = { quick: 0, short: -1, long: -2, bomb: -3 };

/**
 * Pass range between two squares, or null if out of range.
 * VERIFY: approximates the range ruler by rounded centre-to-centre distance
 * with bands at 3, 6, 10 and 13 squares. Replace with the official passing
 * range chart once it is checked (docs/RULES.md).
 */
export function passRange(from: Square, to: Square): PassRange | null {
  const d = Math.round(Math.hypot(to.x - from.x, to.y - from.y));
  if (d <= 3) return 'quick';
  if (d <= 6) return 'short';
  if (d <= 10) return 'long';
  if (d <= 13) return 'bomb';
  return null;
}

/**
 * Squares under the range ruler between thrower and landing square, which is
 * where interceptors may stand. VERIFY: models the ruler as a corridor one
 * square wide (centre within 1 square of the line), excluding both ends.
 */
export function underRuler(from: Square, to: Square, s: Square): boolean {
  const vx = to.x - from.x;
  const vy = to.y - from.y;
  const len2 = vx * vx + vy * vy;
  if (len2 === 0) return false;
  if ((s.x === from.x && s.y === from.y) || (s.x === to.x && s.y === to.y)) return false;
  const t = ((s.x - from.x) * vx + (s.y - from.y) * vy) / len2;
  if (t <= 0 || t >= 1) return false;
  const px = from.x + t * vx - s.x;
  const py = from.y + t * vy - s.y;
  return Math.hypot(px, py) <= 1;
}

/**
 * Throw-in directions from the last square the ball occupied: the three
 * directions pointing back into the pitch (diagonal, straight, diagonal).
 * Corner squares use the three inward directions.
 */
export function throwInDirections(f: FormatConfig, last: Square): (readonly [number, number])[] {
  const nx = last.x === 0 ? 1 : last.x === f.length - 1 ? -1 : 0;
  const ny = last.y === 0 ? 1 : last.y === f.width - 1 ? -1 : 0;
  if (nx !== 0 && ny !== 0) return [[nx, 0], [nx, ny], [0, ny]];
  if (ny !== 0) return [[-1, ny], [0, ny], [1, ny]];
  return [[nx, -1], [nx, 0], [nx, 1]];
}

export function stepsFrom(f: FormatConfig, start: Square, dir: readonly [number, number], n: number): { end: Square; lastOnPitch: Square; left: boolean } {
  let cur = start;
  let lastOnPitch = start;
  for (let i = 0; i < n; i++) {
    cur = sq(cur.x + dir[0], cur.y + dir[1]);
    if (!onPitch(f, cur)) return { end: cur, lastOnPitch, left: true };
    lastOnPitch = cur;
  }
  return { end: cur, lastOnPitch, left: false };
}
