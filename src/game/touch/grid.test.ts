import { it, expect } from 'vitest';
import { SEVENS, sq } from '../../engine/index.ts';
import { grid, address } from './grid.ts';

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
