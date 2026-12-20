import { expect, it } from 'vitest';
import { SEVENS, sameSquare, type Square } from '../../engine/index.ts';
import { col, depth, lanes, next, percent, play, start } from './drill.ts';

it('offers five different risks for the same one-turn challenge', () => {
  expect(new Set(lanes.map(percent)).size).toBe(lanes.length);
  for (const lane of lanes) {
    const plan: Square[] = [];
    for (const s of lane) {
      const step = next(plan, col(s) - col(plan.at(-1) ?? start));
      expect(step && sameSquare(s, step)).toBe(true);
      plan.push(s);
    }
    expect(plan).toHaveLength(depth);
    for (let seed = 1; seed <= 20; seed++) {
      const outcome = play(plan, seed);
      expect(outcome.count).toBeLessThanOrEqual(depth);
      if (percent(plan) === 100) expect(outcome.scored).toBe(true);
    }
  }
});

it('every accepted key sequence has a legal continuation and a playable finish', () => {
  function walk(plan: Square[]) {
    if (plan.length === depth) {
      expect(plan.at(-1)!.x).toBe(SEVENS.length - SEVENS.endZoneDepth);
      play(plan, 42);
      return;
    }
    const steps = [-1, 0, 1].map((d) => next(plan, d)).filter((s): s is Square => !!s);
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) walk([...plan, step]);
  }
  walk([]);
});
