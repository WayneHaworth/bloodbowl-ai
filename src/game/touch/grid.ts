import { sameSquare, sq, type Square } from '../../engine/index.ts';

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

// Only a deliberate pause lights the edges. Keep the readout and any
// selected destination independent of that delay.
export function coordinateFocus(
  read: (text: string) => void,
  mark: (kind: 'hovered' | 'lit', cell: Square | null) => void,
) {
  let pinned: Square | null = null;
  let over: Square | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function hover(cell: Square | null) {
    if (over === cell || (over && cell && sameSquare(over, cell))) return;
    clearTimeout(timer);
    over = cell;
    read(cell ? address(cell) : pinned ? address(pinned) : '');
    mark('hovered', null);
    if (cell) timer = setTimeout(() => mark('hovered', cell), 200);
  }

  function pin(cell: Square | null) {
    pinned = cell;
    if (over) hover(null);
    else read(cell ? address(cell) : '');
    mark('lit', cell);
  }

  return { hover, pin };
}
