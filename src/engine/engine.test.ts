import { describe, expect, it } from 'vitest';
import {
  ELEVENS,
  SEVENS,
  ScriptedDice,
  SeededDice,
  blockRolls,
  distance,
  isKickTarget,
  isLineOfScrimmage,
  isScoringSquare,
  isSetupArea,
  isWideZone,
  lineOfScrimmageX,
  neighbours,
  noMansLandWidth,
  sq,
  validateFormat,
  type FormatConfig,
} from './index.ts';

describe('formats', () => {
  it.each([SEVENS, ELEVENS])('$name preset is valid', (f) => {
    expect(() => validateFormat(f)).not.toThrow();
  });

  it('rejects an odd-length pitch', () => {
    const bad: FormatConfig = { ...SEVENS, id: 'bad', length: 21 };
    expect(() => validateFormat(bad)).toThrow(/even/);
  });
});

describe('pitch geometry', () => {
  it('11s lines of scrimmage meet at halfway', () => {
    expect(lineOfScrimmageX(ELEVENS, 'home')).toBe(12);
    expect(lineOfScrimmageX(ELEVENS, 'away')).toBe(13);
    expect(noMansLandWidth(ELEVENS)).toBe(0);
  });

  it('Sevens splits the pitch into thirds: 7 columns each side, 6 empty between', () => {
    expect(lineOfScrimmageX(SEVENS, 'home')).toBe(6);
    expect(lineOfScrimmageX(SEVENS, 'away')).toBe(13);
    expect(noMansLandWidth(SEVENS)).toBe(6);
    expect(isSetupArea(SEVENS, 'home', sq(6, 5))).toBe(true);
    expect(isSetupArea(SEVENS, 'home', sq(7, 5))).toBe(false);
    expect(isSetupArea(SEVENS, 'away', sq(12, 5))).toBe(false);
    expect(isSetupArea(SEVENS, 'away', sq(13, 5))).toBe(true);
  });

  it("kick-offs must land beyond the kicking team's own line", () => {
    // Sevens: middle third and receiving third are fine, kicker's third is a touchback.
    expect(isKickTarget(SEVENS, 'home', sq(6, 5))).toBe(false);
    expect(isKickTarget(SEVENS, 'home', sq(7, 5))).toBe(true);
    expect(isKickTarget(SEVENS, 'home', sq(19, 5))).toBe(true);
    expect(isKickTarget(SEVENS, 'away', sq(13, 5))).toBe(false);
    expect(isKickTarget(SEVENS, 'away', sq(12, 5))).toBe(true);
    expect(isKickTarget(SEVENS, 'home', sq(7, -1))).toBe(false);
    // 11s: exactly the receiving team's half.
    for (let x = 0; x < ELEVENS.length; x++) {
      expect(isKickTarget(ELEVENS, 'home', sq(x, 7))).toBe(x >= ELEVENS.length / 2);
    }
  });

  it('wide zones sit on both sidelines and are not part of the line of scrimmage', () => {
    const x = lineOfScrimmageX(SEVENS, 'home');
    expect(isWideZone(SEVENS, sq(x, 0))).toBe(true);
    expect(isWideZone(SEVENS, sq(x, SEVENS.width - 1))).toBe(true);
    expect(isLineOfScrimmage(SEVENS, 'home', sq(x, 0))).toBe(false);
    expect(isLineOfScrimmage(SEVENS, 'home', sq(x, 5))).toBe(true);
  });

  it('each side scores in the far end zone', () => {
    expect(isScoringSquare(SEVENS, 'home', sq(SEVENS.length - 1, 5))).toBe(true);
    expect(isScoringSquare(SEVENS, 'home', sq(0, 5))).toBe(false);
    expect(isScoringSquare(SEVENS, 'away', sq(0, 5))).toBe(true);
  });

  it('neighbours are clipped at the edge and use Chebyshev distance', () => {
    expect(neighbours(SEVENS, sq(0, 0))).toHaveLength(3);
    expect(neighbours(SEVENS, sq(5, 5))).toHaveLength(8);
    expect(distance(sq(0, 0), sq(3, 2))).toBe(3);
  });
});

describe('dice', () => {
  it('seeded dice replay exactly from the same seed', () => {
    const a = SeededDice.fromSeed(42);
    const b = SeededDice.fromSeed(42);
    const rollsA = Array.from({ length: 50 }, () => a.d6());
    const rollsB = Array.from({ length: 50 }, () => b.d6());
    expect(rollsA).toEqual(rollsB);
  });

  it('rng state is plain data and resumes after a structured clone', () => {
    const a = SeededDice.fromSeed(7);
    a.d6();
    const resumed = new SeededDice(structuredClone(a.state));
    expect(resumed.d6()).toBe(a.d6());
  });

  it('d6 is roughly uniform', () => {
    const d = SeededDice.fromSeed(1);
    const counts = [0, 0, 0, 0, 0, 0];
    const n = 60_000;
    for (let i = 0; i < n; i++) counts[d.d6() - 1]!++;
    for (const c of counts) expect(Math.abs(c - n / 6)).toBeLessThan(n * 0.01);
  });

  it('scripted dice return queued rolls and map block faces', () => {
    const d = new ScriptedDice([4, ...blockRolls('defenderDown', 'push')]);
    expect(d.d6()).toBe(4);
    expect(d.block()).toBe('defenderDown');
    expect(d.block()).toBe('push');
    expect(() => d.d6()).toThrow(/ran out/);
  });
});
