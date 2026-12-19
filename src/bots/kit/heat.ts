// Heat maps: per-square pictures of the board the planner can read at a
// glance, as a human coach does. All are from one side's point of view.

import {
  effMa,
  hasTackleZone,
  markersOf,
  neighbours,
  onPitchPlayers,
  other,
  passOdds,
  playerAt,
  interceptionRisk,
  sq,
  type BotView,
  type Player,
  type Side,
  type Square,
} from '../../engine/index.ts';

/** A value per square, indexed [x][y]. */
export type Grid = number[][];

export function grid(view: BotView, fill = 0): Grid {
  return Array.from({ length: view.format.length }, () => new Array<number>(view.format.width).fill(fill));
}

export const at = (g: Grid, s: Square): number => g[s.x]?.[s.y] ?? 0;

/** How many opposing tackle zones cover each square (what a `side` player would be marked by). */
export function tackleZones(view: BotView, side: Side): Grid {
  const g = grid(view);
  for (let x = 0; x < view.format.length; x++)
    for (let y = 0; y < view.format.width; y++) g[x]![y] = markersOf(view, side, sq(x, y)).length;
  return g;
}

/**
 * Threat: for each square, how many opposing players could get next to it in
 * their next turn (full movement plus two rushes, standing up costs 3,
 * Stunned players excluded). Dodges are ignored, so this is an upper bound:
 * it shows where trouble can come from, not how likely it is.
 */
export function threat(view: BotView, side: Side): Grid {
  const g = grid(view);
  for (const e of onPitchPlayers(view, other(side))) {
    if (!e.pos || e.stance === 'stunned') continue;
    const reach = reachIgnoringZones(view, e, effMa(e) + 2 - (e.stance === 'prone' ? 3 : 0));
    const touched = new Set<string>();
    for (const s of reach) {
      for (const n of [s, ...neighbours(view.format, s)]) touched.add(`${n.x},${n.y}`);
    }
    for (const k of touched) {
      const [x, y] = k.split(',').map(Number) as [number, number];
      g[x]![y]! += 1;
    }
  }
  return g;
}

function reachIgnoringZones(view: BotView, p: Player, steps: number): Square[] {
  if (steps < 0 || !p.pos) return [];
  const seen = new Set([`${p.pos.x},${p.pos.y}`]);
  const out: Square[] = [p.pos];
  let frontier = [p.pos];
  for (let i = 0; i < steps; i++) {
    const next: Square[] = [];
    for (const s of frontier)
      for (const n of neighbours(view.format, s)) {
        const k = `${n.x},${n.y}`;
        if (seen.has(k) || playerAt(view, n)) continue;
        seen.add(k);
        out.push(n);
        next.push(n);
      }
    frontier = next;
  }
  return out;
}

/** Squares no opponent marks now or can reach next turn: 1 if safe, else 0. */
export function safeSquares(view: BotView, side: Side): Grid {
  const tz = tackleZones(view, side);
  const th = threat(view, side);
  return tz.map((col, x) => col.map((v, y) => (v === 0 && th[x]![y] === 0 ? 1 : 0)));
}

/**
 * Pass lanes for a thrower: for each target square, the chance the pass is
 * accurate and not intercepted. The receiver's catch roll is left out, since
 * it depends on who stands there.
 */
export function passLanes(view: BotView, thrower: Player, teamRerolls = 0): Grid {
  const g = grid(view);
  if (!thrower.pos || !hasTackleZone(thrower)) return g;
  for (let x = 0; x < view.format.length; x++)
    for (let y = 0; y < view.format.width; y++) {
      const to = sq(x, y);
      if (x === thrower.pos.x && y === thrower.pos.y) continue;
      const odds = passOdds(view, thrower, thrower.pos, to, { team: teamRerolls });
      if (odds.fumble === 1) continue;
      g[x]![y] = odds.accurate * (1 - interceptionRisk(view, thrower.side, thrower.pos, to, true));
    }
  return g;
}
