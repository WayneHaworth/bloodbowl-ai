// Format configuration. Every size, zone, count and turn limit the engine
// needs comes from here, so Sevens and 11s share one engine.
//
// Values and their sources are listed in docs/RULES.md; rows marked "verify"
// there still need checking against the Third Season rules.

export interface FormatConfig {
  readonly id: string;
  readonly name: string;
  /** Squares along the length of the pitch, end zones included (x axis). */
  readonly length: number;
  /** Squares across the pitch (y axis). */
  readonly width: number;
  /** Depth of each end zone in squares, measured from the back of the pitch. */
  readonly endZoneDepth: number;
  /**
   * Columns each team may set up in, counted from its own back edge (end
   * zone included). Its line of scrimmage is the last of these columns.
   * In 11s the two setup areas meet at halfway; in Sevens they leave an
   * empty band between the two lines of scrimmage.
   */
  readonly setupDepth: number;
  /** Width of each wide zone in squares, measured in from the sideline. */
  readonly wideZoneWidth: number;
  /** Players each team may field at setup. */
  readonly playersOnPitch: number;
  /** Minimum players a team must place on its line of scrimmage at setup. */
  readonly minOnLineOfScrimmage: number;
  /** Maximum players a team may place in each wide zone at setup. */
  readonly maxPerWideZone: number;
  readonly turnsPerHalf: number;
  readonly halves: number;
  /** Kick-off deviation distance: one D6, or the lower of two D6 (Sevens). */
  readonly kickDeviation: 'd6' | 'lowestOf2d6';
  /** Throw-in distance: `dice` D6 plus `add`. 11s: 2D6. Sevens: D6+2. */
  readonly throwIn: { readonly dice: number; readonly add: number };
  /** Which injury table to use. Sevens has its own, with no casualty roll. */
  readonly injuryTable: 'core' | 'sevens';
  /** Time-out kick-off event: turn marker at or past this goes back, else forward. */
  readonly timeOutFromTurn: number;
}

export const SEVENS: FormatConfig = {
  id: 'sevens',
  name: 'Sevens',
  length: 20,
  width: 11,
  endZoneDepth: 1,
  setupDepth: 7,
  wideZoneWidth: 2,
  playersOnPitch: 7,
  minOnLineOfScrimmage: 3,
  maxPerWideZone: 1,
  turnsPerHalf: 6,
  halves: 2,
  kickDeviation: 'lowestOf2d6',
  throwIn: { dice: 1, add: 2 },
  injuryTable: 'sevens',
  timeOutFromTurn: 5,
};

export const ELEVENS: FormatConfig = {
  id: 'elevens',
  name: 'Eleven-a-side',
  length: 26,
  width: 15,
  endZoneDepth: 1,
  setupDepth: 13,
  wideZoneWidth: 4,
  playersOnPitch: 11,
  minOnLineOfScrimmage: 3,
  maxPerWideZone: 2,
  turnsPerHalf: 8,
  halves: 2,
  kickDeviation: 'd6',
  throwIn: { dice: 2, add: 0 },
  injuryTable: 'core',
  timeOutFromTurn: 6,
};

export const FORMATS: Readonly<Record<string, FormatConfig>> = {
  [SEVENS.id]: SEVENS,
  [ELEVENS.id]: ELEVENS,
};

/** Throws if a config is internally inconsistent. Call on custom configs. */
export function validateFormat(f: FormatConfig): void {
  const fail = (msg: string): never => {
    throw new Error(`Invalid format "${f.id}": ${msg}`);
  };
  if (f.length % 2 !== 0) fail('length must be even so each half is the same size');
  if (f.width < 2 * f.wideZoneWidth + 1) fail('wide zones leave no centre field');
  if (f.endZoneDepth < 1 || f.endZoneDepth * 2 >= f.length) fail('bad end zone depth');
  if (f.setupDepth <= f.endZoneDepth || f.setupDepth * 2 > f.length) fail('setup areas must fit in the pitch without overlapping');
  if (f.minOnLineOfScrimmage > f.playersOnPitch) fail('more required on the line than on the pitch');
  if (f.turnsPerHalf < 1 || f.halves < 1) fail('needs at least one turn and one half');
}
