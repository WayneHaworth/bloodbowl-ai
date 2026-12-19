import { describe, expect, it } from 'vitest';
import { botView, player, sq } from '../../engine/index.ts';
import { scenario } from '../../engine/scenario.ts';
import { at, passLanes, safeSquares, tackleZones, threat } from './heat.ts';
import { routes } from './pathfind.ts';

const k = (x: number, y: number): string => `${x},${y}`;

describe('risk pathfinding', () => {
  // Human lineman (MA 6, AG 3+) at (5,5); an Orc lineman at (7,5) covers x 6..8, y 4..6.
  const view = botView(scenario({ home: [{ id: 'h5', x: 5, y: 5 }], away: [{ id: 'a4', x: 7, y: 5 }] }));
  const h5 = player(view, 'h5');
  const r = routes(view, h5);

  it('walks round a tackle zone rather than dodging', () => {
    const route = r.get(k(9, 5))!;
    expect(route.chance).toBe(1);
    expect(route.dodges).toBe(0);
    expect(route.path).toHaveLength(6);
  });

  it('stepping into a tackle zone is free; only leaving one needs a dodge', () => {
    expect(r.get(k(6, 5))!.chance).toBe(1);
  });

  it('a seventh square needs a rush (2+)', () => {
    const route = r.get(k(5, 0))!; // 5 squares away, no rush
    expect(route.rushes).toBe(0);
    const far = r.get(k(12, 5))!; // 7 squares, round the zone needs more
    expect(far.rushes).toBeGreaterThan(0);
    expect(far.chance).toBeLessThan(1);
  });

  it('starting marked: every route begins with a dodge', () => {
    const v = botView(scenario({ home: [{ id: 'h5', x: 6, y: 5 }], away: [{ id: 'a4', x: 7, y: 5 }] }));
    const route = routes(v, player(v, 'h5')).get(k(4, 5))!;
    expect(route.dodges).toBe(1);
    expect(route.chance).toBeCloseTo(4 / 6); // AG 3+, no markers where it lands
  });

  it('team re-rolls raise the odds when asked for', () => {
    const v = botView(scenario({ home: [{ id: 'h5', x: 6, y: 5 }], away: [{ id: 'a4', x: 7, y: 5 }] }));
    const bare = routes(v, player(v, 'h5')).get(k(4, 5))!.chance;
    const withRr = routes(v, player(v, 'h5'), { teamRerolls: 1 }).get(k(4, 5))!.chance;
    expect(withRr).toBeCloseTo(bare + (1 - bare) * bare);
  });
});

describe('heat maps', () => {
  const view = botView(scenario({ home: [{ id: 'h4', x: 3, y: 5 }], away: [{ id: 'a4', x: 10, y: 5 }] }));

  it('tackle zones cover the eight squares round a standing player', () => {
    const tz = tackleZones(view, 'home');
    expect(at(tz, sq(9, 4))).toBe(1);
    expect(at(tz, sq(10, 5))).toBe(0); // a player's own square is not in its own zone
    expect(at(tz, sq(8, 5))).toBe(0);
  });

  it('threat reaches as far as MA plus two rushes, plus one square', () => {
    // Orc lineman MA 5: 7 squares of movement, then adjacent.
    const th = threat(view, 'home');
    expect(at(th, sq(2, 5))).toBe(1);
    expect(at(th, sq(1, 0))).toBe(0);
  });

  it('safe squares are unmarked and out of reach', () => {
    const safe = safeSquares(view, 'home');
    expect(at(safe, sq(0, 0))).toBe(1);
    expect(at(safe, sq(9, 5))).toBe(0);
  });

  it('pass lanes: short and open beats long, an interceptor under the ruler lowers it', () => {
    const lanes = passLanes(view, player(view, 'h4'));
    expect(at(lanes, sq(5, 5))).toBeGreaterThan(at(lanes, sq(13, 5)));
    const open = at(lanes, sq(12, 2));
    const blocked = at(lanes, sq(14, 5)); // a4 at (10,5) stands on the line
    expect(open).toBeGreaterThan(0);
    expect(blocked).toBeLessThan(passLanes(botView(scenario({ home: [{ id: 'h4', x: 3, y: 5 }], away: [] })), player(view, 'h4'))[14]![5]!);
  });
});
