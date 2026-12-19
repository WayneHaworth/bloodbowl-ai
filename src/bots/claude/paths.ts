// Simple movement search for the baseline bots. Phase 3 replaces this with
// pathfinding that weighs the odds of each dodge and rush.

import { markersOf, neighbours, playerAt, type BotView, type Side, type Square } from '../../engine/index.ts';

export const key = (s: Square): string => `${s.x},${s.y}`;

export interface Reach {
  /** Steps needed to reach each square. */
  dist: Map<string, number>;
  /** Previous square on the path, for walking it back. */
  prev: Map<string, Square>;
}

/**
 * Squares a player of `side` can reach from `from` in up to `maxSteps` steps
 * without dodging: every square it leaves must be free of enemy tackle zones.
 * With `dodgeFirst`, the first step may leave a marked starting square.
 */
export function safeReach(view: BotView, side: Side, from: Square, maxSteps: number, dodgeFirst = false): Reach {
  const dist = new Map<string, number>([[key(from), 0]]);
  const prev = new Map<string, Square>();
  let frontier = [from];
  for (let step = 1; step <= maxSteps && frontier.length > 0; step++) {
    const next: Square[] = [];
    for (const s of frontier) {
      const leavingStart = step === 1;
      if (markersOf(view, side, s).length > 0 && !(leavingStart && dodgeFirst)) continue;
      for (const n of neighbours(view.format, s)) {
        const k = key(n);
        if (dist.has(k) || playerAt(view, n)) continue;
        dist.set(k, step);
        prev.set(k, s);
        next.push(n);
      }
    }
    frontier = next;
  }
  return { dist, prev };
}

/** The first step from the search origin towards `to`, or null if unreachable. */
export function firstStep(reach: Reach, to: Square): Square | null {
  let cur = to;
  if (!reach.dist.has(key(cur))) return null;
  for (;;) {
    const p = reach.prev.get(key(cur));
    if (!p) return null;
    if (!reach.prev.has(key(p))) return cur;
    cur = p;
  }
}

/** All reachable squares, with their step counts. */
export function reachable(reach: Reach): { square: Square; steps: number }[] {
  return [...reach.dist.entries()].map(([k, steps]) => {
    const [x, y] = k.split(',').map(Number) as [number, number];
    return { square: { x, y }, steps };
  });
}
