import { sq, type Square } from '../../engine/index.ts';

const letter = (index: number) => String.fromCharCode(65 + index);
export const address = (s: Square) => letter(s.y) + (s.x + 1);

// The board rotates, the square names in the match log never change.
export function grid(cols: number, rows: number, wide: boolean) {
  return {
    columns: Array.from({ length: cols }, (_, x) => (wide ? String(x + 1) : letter(x))),
    ranks: Array.from({ length: rows }, (_, y) => (wide ? letter(y) : String(rows - y))),
    project: (s: Square) => (wide ? s : sq(s.y, rows - 1 - s.x)),
    unproject: (x: number, y: number) => (wide ? sq(x, y) : sq(rows - 1 - y, x)),
  };
}
