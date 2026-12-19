// Format configuration. Every size, zone, count and turn limit the engine
// needs comes from here, so Sevens and 11s share one engine.
//
// Values marked "verify" in docs/RULES.md were entered from memory and must be
// checked against the rulebook in reference/.

export interface FormatConfig {
  readonly id: string;
  readonly name: string;
  /** Squares along the length of the pitch, end zones included (x axis). */
  readonly length: number;
  /** Squares across the pitch (y axis). */
  readonly width: number;
  /** Depth of each end zone in squares, measured from the back of the pitch. */
  readonly endZoneDepth: number;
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
}

export const SEVENS: FormatConfig = {
  id: 'sevens',
  name: 'Sevens',
  length: 20,
  width: 11,
  endZoneDepth: 1,
  wideZoneWidth: 2,
  playersOnPitch: 7,
  minOnLineOfScrimmage: 3,
  maxPerWideZone: 2,
  turnsPerHalf: 6,
  halves: 2,
};

export const ELEVENS: FormatConfig = {
  id: 'elevens',
  name: 'Eleven-a-side',
  length: 26,
  width: 15,
  endZoneDepth: 1,
  wideZoneWidth: 4,
  playersOnPitch: 11,
  minOnLineOfScrimmage: 3,
  maxPerWideZone: 2,
  turnsPerHalf: 8,
  halves: 2,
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
  if (f.minOnLineOfScrimmage > f.playersOnPitch) fail('more required on the line than on the pitch');
  if (f.turnsPerHalf < 1 || f.halves < 1) fail('needs at least one turn and one half');
}
