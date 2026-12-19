// All engine randomness goes through a Dice source, so games replay exactly.
//
// SeededDice keeps its PRNG state as plain numbers (sfc32), which can be
// stored inside game state and cloned with it. ScriptedDice returns
// predetermined rolls for tests.

/** Results on the block die, in face order. Two faces show Push. */
export type BlockFace = 'attackerDown' | 'bothDown' | 'push' | 'stumble' | 'defenderDown';

export const BLOCK_FACES: readonly BlockFace[] = ['attackerDown', 'bothDown', 'push', 'push', 'stumble', 'defenderDown'];

export interface Dice {
  /** Uniform integer in 1..sides. */
  roll(sides: number): number;
  d6(): number;
  d8(): number;
  d16(): number;
  block(): BlockFace;
}

/** Plain-data PRNG state. Safe to JSON-serialise and structuredClone. */
export interface RngState {
  a: number;
  b: number;
  c: number;
  d: number;
}

export function seedRng(seed: number): RngState {
  const s: RngState = { a: 0x9e3779b9, b: 0x243f6a88, c: 0xb7e15162, d: seed >>> 0 };
  for (let i = 0; i < 15; i++) nextUint32(s);
  return s;
}

/** sfc32: small, fast, good statistical quality. Mutates `s`. */
export function nextUint32(s: RngState): number {
  const t = (((s.a + s.b) >>> 0) + s.d) >>> 0;
  s.d = (s.d + 1) >>> 0;
  s.a = s.b ^ (s.b >>> 9);
  s.b = (s.c + (s.c << 3)) >>> 0;
  s.c = ((s.c << 21) | (s.c >>> 11)) >>> 0;
  s.c = (s.c + t) >>> 0;
  return t;
}

abstract class BaseDice implements Dice {
  abstract roll(sides: number): number;
  d6(): number {
    return this.roll(6);
  }
  d8(): number {
    return this.roll(8);
  }
  d16(): number {
    return this.roll(16);
  }
  block(): BlockFace {
    return BLOCK_FACES[this.roll(6) - 1]!;
  }
}

export class SeededDice extends BaseDice {
  /** The state object is shared, not copied: store it in game state to keep replays exact. */
  readonly state: RngState;
  constructor(state: RngState) {
    super();
    this.state = state;
  }

  static fromSeed(seed: number): SeededDice {
    return new SeededDice(seedRng(seed));
  }

  override roll(sides: number): number {
    // Rejection sampling avoids modulo bias.
    const limit = Math.floor(0x1_0000_0000 / sides) * sides;
    let v: number;
    do v = nextUint32(this.state);
    while (v >= limit);
    return (v % sides) + 1;
  }
}

/** Returns queued values in order; throws if the test asks for more than it scripted. */
export class ScriptedDice extends BaseDice {
  private readonly queue: number[];
  constructor(values: readonly number[]) {
    super();
    this.queue = [...values];
  }

  override roll(sides: number): number {
    const v = this.queue.shift();
    if (v === undefined) throw new Error(`ScriptedDice ran out of rolls (asked for d${sides})`);
    if (v < 1 || v > sides) throw new Error(`ScriptedDice value ${v} is not a valid d${sides} result`);
    return v;
  }

  get remaining(): number {
    return this.queue.length;
  }
}

/** Scripted block die results, mapped back to die faces. */
export function blockRolls(...faces: BlockFace[]): number[] {
  return faces.map((f) => BLOCK_FACES.indexOf(f) + 1);
}
