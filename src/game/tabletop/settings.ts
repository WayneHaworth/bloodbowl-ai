// All settings are visual preferences local to this browser.
export const ranges = {
  exposure: ['Exposure', 40, 180, 98],
  warmth: ['Warmth', 0, 100, 66],
  angle: ['Sun angle', -180, 180, -56],
  reflections: ['Reflections', 0, 160, 62],
  saturation: ['Saturation', 0, 160, 104],
  contact: ['Contact shadows', 0, 100, 62],
  glow: ['Bloom', 0, 120, 30],
  haze: ['Haze', 0, 100, 26],
  grid: ['Grid opacity', 0, 100, 6],
  grass: ['Grass height', 0, 180, 100],
  density: ['Grass density', 0, 100, 75],
  wear: ['Turf wear', 0, 100, 61],
  dust: ['Dust', 0, 100, 45],
  vignette: ['Vignette', 0, 90, 42],
  blur: ['Lens blur', 0, 100, 29],
  focus: ['Focus offset', -100, 100, 0],
  fov: ['Field of view', 18, 55, 27],
} as const;
export type Dial = keyof typeof ranges;
export type Look = Record<Dial, number> & { effects: boolean };
export const dials = Object.keys(ranges) as Dial[];
const defaults = Object.fromEntries(dials.map(key => [key, ranges[key][3]])) as Record<Dial, number>;
export const presets: Record<string, Look> = {
  Foundry: { ...defaults, effects: true },
  Daylight: { ...defaults, effects: true, exposure: 114, warmth: 32, angle: 46, reflections: 80, saturation: 99, wear: 18, glow: 12, haze: 9, dust: 18, vignette: 19, blur: 0 },
  Dusk: { ...defaults, effects: true, exposure: 79, warmth: 94, angle: -107, reflections: 39, wear: 84, glow: 67, haze: 44, dust: 74, vignette: 65, blur: 48 },
};

export function parseLook(data: unknown): Look {
  const look = { ...presets.Foundry! };
  if (!data || typeof data !== 'object') return look;
  const input = data as Partial<Look>;
  for (const key of dials) {
    const value = input[key];
    const [, min, max] = ranges[key];
    if (typeof value === 'number' && Number.isFinite(value)) look[key] = Math.max(min, Math.min(max, value));
  }
  if (typeof input.effects === 'boolean') look.effects = input.effects;
  return look;
}

const storageKey = 'tabletop.lighting.v1';
export function readLook(): Look {
  try { return parseLook(JSON.parse(localStorage.getItem(storageKey) ?? 'null')); }
  catch { return parseLook(null); }
}

export function remember(look: Look) {
  try { localStorage.setItem(storageKey, JSON.stringify(look)); }
  catch { /* Session only when storage is blocked. */ }
}
