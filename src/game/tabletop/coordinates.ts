import type { FormatConfig, Square } from '../../engine/index.ts';

export function centre(f: FormatConfig, s: Square) {
  return { x: s.x + .5 - f.length / 2, z: s.y + .5 - f.width / 2 };
}

export function square(f: FormatConfig, point: { x: number; z: number }): Square | null {
  const x = Math.floor(point.x + f.length / 2);
  const y = Math.floor(point.z + f.width / 2);
  return x >= 0 && x < f.length && y >= 0 && y < f.width ? { x, y } : null;
}

// The near edge of the table is closer to the lens by depth * cos(elevation).
export function framing(f: FormatConfig, aspect: number, fov: number, overhead: boolean) {
  const vertical = aspect < 1;
  const halfWidth = vertical ? f.width / 2 + 2.2 : f.length / 2 + .75;
  const depth = vertical ? f.length / 2 + .75 : f.width / 2 + 2.2;
  const angle = overhead ? Math.PI / 2 - .0001 : vertical ? 1.16 : .60;
  const distance = Math.min(depth, f.width / 2 + .75) * Math.cos(angle) +
    Math.max(halfWidth / aspect, depth * Math.sin(angle)) / Math.tan(fov / 2) + (vertical ? 1.6 : .65);
  return { vertical, distance: overhead ? distance * 1.12 : distance * (vertical ? 1.1 : 1.025), angle };
}

export function tray(f: FormatConfig, home: boolean, printed = false) {
  const sign = home ? 1 : -1;
  if (printed) return {
    x: -sign * (f.length - f.playersOnPitch - .24) / 2, z: sign * (f.width / 2 + .87),
  };
  return { x: -sign * f.length * .22, z: sign * (f.width / 2 + 1.34) };
}
