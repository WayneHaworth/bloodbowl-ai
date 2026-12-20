import { it, expect, vi, afterEach } from 'vitest';
import { SEVENS, sq } from '../../engine/index.ts';
import { grid, address, coordinateFocus } from './grid.ts';

it('keeps I7 on the same pitch square after rotation', () => {
  const upright = grid(SEVENS.width, SEVENS.length, false);
  const across = grid(SEVENS.length, SEVENS.width, true);
  const spot = sq(6, 8);
  expect(address(spot)).toBe('I7');
  expect(upright.project(spot)).toEqual(sq(8, 13));
  for (let x = 0; x < SEVENS.length; x++)
    for (let y = 0; y < SEVENS.width; y++) {
      const cell = sq(x, y);
      for (const layout of [upright, across]) {
        const p = layout.project(cell);
        expect(layout.unproject(p.x, p.y)).toEqual(cell);
        const column = layout.columns[p.x]!,
          row = layout.ranks[p.y]!;
        expect(layout === across ? row + column : column + row).toBe(address(cell));
      }
    }
});

afterEach(() => {
  vi.useRealTimers();
});

it('tracks the address immediately but ignores a sweep until one square holds for 200 ms', () => {
  vi.useFakeTimers();
  const read = vi.fn(),
    mark = vi.fn();
  const { hover } = coordinateFocus(read, mark);
  for (let x = 0; x < 11; x++) {
    hover(sq(x, 4));
    expect(read).toHaveBeenLastCalledWith('E' + (x + 1));
    vi.advanceTimersByTime(70);
  }
  hover(sq(11, 4));
  expect(read).toHaveBeenLastCalledWith('E12');
  vi.advanceTimersByTime(150);
  hover(sq(11, 4));
  vi.advanceTimersByTime(49);
  expect(mark).not.toHaveBeenCalledWith('hovered', expect.anything());
  vi.advanceTimersByTime(1);
  expect(mark).toHaveBeenLastCalledWith('hovered', sq(11, 4));
});

it('keeps selections solid and cancels pending highlights on exit or a new selection', () => {
  vi.useFakeTimers();
  const read = vi.fn(),
    mark = vi.fn();
  const { pin, hover } = coordinateFocus(read, mark);
  pin(sq(6, 8));
  expect(mark).toHaveBeenLastCalledWith('lit', sq(6, 8));
  mark.mockClear();
  hover(sq(2, 4));
  vi.advanceTimersByTime(200);
  expect(mark).toHaveBeenLastCalledWith('hovered', sq(2, 4));
  hover(sq(3, 4));
  hover(null);
  vi.runAllTimers();
  expect(read).toHaveBeenLastCalledWith('I7');
  expect(mark).toHaveBeenLastCalledWith('hovered', null);
  expect(mark).not.toHaveBeenCalledWith('lit', null);
  hover(sq(5, 5));
  pin(sq(9, 7));
  vi.runAllTimers();
  expect(read).toHaveBeenLastCalledWith('H10');
  expect(mark).toHaveBeenLastCalledWith('lit', sq(9, 7));
});
