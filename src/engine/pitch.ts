// Pitch geometry derived from a FormatConfig.
//
// Coordinates: x runs along the length (0 = home end zone side), y runs
// across (0 = one sideline). The home team defends x = 0 and scores at the
// far end; the away team the reverse.

import type { FormatConfig } from './format.ts';

export interface Square {
  readonly x: number;
  readonly y: number;
}

export type Side = 'home' | 'away';

export const sq = (x: number, y: number): Square => ({ x, y });

export const sameSquare = (a: Square, b: Square): boolean => a.x === b.x && a.y === b.y;

export const onPitch = (f: FormatConfig, s: Square): boolean =>
  s.x >= 0 && s.x < f.length && s.y >= 0 && s.y < f.width;

/** Chebyshev distance: squares are adjacent (including diagonals) at distance 1. */
export const distance = (a: Square, b: Square): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

export function neighbours(f: FormatConfig, s: Square): Square[] {
  const out: Square[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if (dx === 0 && dy === 0) continue;
      const n = sq(s.x + dx, s.y + dy);
      if (onPitch(f, n)) out.push(n);
    }
  }
  return out;
}

/** The end zone a side defends (and the other side scores in). */
export function isEndZoneOf(f: FormatConfig, side: Side, s: Square): boolean {
  return side === 'home' ? s.x < f.endZoneDepth : s.x >= f.length - f.endZoneDepth;
}

/** True if a player of `side` standing here with the ball has scored. */
export function isScoringSquare(f: FormatConfig, side: Side, s: Square): boolean {
  return isEndZoneOf(f, side === 'home' ? 'away' : 'home', s);
}

export function isWideZone(f: FormatConfig, s: Square): boolean {
  return s.y < f.wideZoneWidth || s.y >= f.width - f.wideZoneWidth;
}

/** Which wide zone a square is in, or null for the centre field. */
export function wideZoneIndex(f: FormatConfig, s: Square): 0 | 1 | null {
  if (s.y < f.wideZoneWidth) return 0;
  if (s.y >= f.width - f.wideZoneWidth) return 1;
  return null;
}

/** The column of a side's line of scrimmage: the last column of its setup area. */
export function lineOfScrimmageX(f: FormatConfig, side: Side): number {
  return side === 'home' ? f.setupDepth - 1 : f.length - f.setupDepth;
}

/** Columns between the two lines of scrimmage where nobody may set up (0 in 11s, 6 in Sevens). */
export function noMansLandWidth(f: FormatConfig): number {
  return f.length - 2 * f.setupDepth;
}

/**
 * Squares a side may set up in: from its back edge (end zone included) up to
 * and including its line of scrimmage.
 */
export function isSetupArea(f: FormatConfig, side: Side, s: Square): boolean {
  return onPitch(f, s) && (side === 'home' ? s.x < f.setupDepth : s.x >= f.length - f.setupDepth);
}

/**
 * Squares where a kick-off may be aimed and must land without causing a
 * touchback: anywhere on the pitch beyond the kicking team's own setup area.
 * In 11s this is the receiving team's half; in Sevens it is the middle third
 * plus the receiving team's third.
 */
export function isKickTarget(f: FormatConfig, kickingSide: Side, s: Square): boolean {
  return onPitch(f, s) && !isSetupArea(f, kickingSide, s);
}

export function isOwnHalf(f: FormatConfig, side: Side, s: Square): boolean {
  return side === 'home' ? s.x < f.length / 2 : s.x >= f.length / 2;
}

/** Line of scrimmage squares exclude the wide zones. */
export function isLineOfScrimmage(f: FormatConfig, side: Side, s: Square): boolean {
  return s.x === lineOfScrimmageX(f, side) && !isWideZone(f, s);
}
