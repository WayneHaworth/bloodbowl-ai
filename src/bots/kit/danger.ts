// Blitz danger: for each square, the chance a given player standing there is
// knocked down during the opponent's next turn. This is what a good coach
// checks before leaving the ball carrier somewhere.
//
// Two sources of danger:
// - Opponents already next to the square can simply Block (no movement, and
//   any number of them may do it).
// - One other opponent may Blitz: move, then block. Only one Blitz per turn,
//   so the danger from blitzers is the best single one, not the sum. The
//   block costs one square of movement (Third Season), so a blitzer must
//   arrive with movement or a rush to spare. Its chance of arriving uses the
//   risk-based routes (every rush and dodge priced at its real odds).
//
// Approximations, noted so they can be improved:
// - Blocks are treated as independent, and every opponent is assumed to try.
// - Positions are as they stand now: our own moves this turn are not
//   simulated, and the route search does not treat the victim's square as
//   occupied unless the victim is already there.
// - Team re-rolls on the block are counted if the opponent has any.

import {
  blockOdds,
  distance,
  effMa,
  neighbours,
  onPitchPlayers,
  other,
  playerAt,
  sameSquare,
  sq,
  type BotView,
  type Player,
  type Square,
} from '../../engine/index.ts';
import { grid, type Grid } from './heat.ts';
import { routes, type Route } from './pathfind.ts';

const RUSH = 5 / 6;

/**
 * A copy of the board that is safe to move players around on: fresh player
 * objects, everything else shared. Much cheaper than cloning the whole state,
 * and enough for route and block-odds questions.
 */
export function scratchBoard(view: BotView): BotView {
  return { ...view, players: view.players.map((q) => ({ ...q, pos: q.pos && { ...q.pos } })) };
}

/** Chance `victim` is knocked down if left on square `s` (they are moved there hypothetically). */
export function dangerAt(view: BotView, victim: Player, s: Square, cache?: EnemyRoutes): number {
  if (playerAt(view, s) && playerAt(view, s)!.id !== victim.id) return NaN;
  const routesByEnemy = cache ?? enemyRoutes(view, victim);
  // Work on a scratch copy with the victim moved to s.
  const scratch = scratchBoard(view);
  const v = scratch.players.find((q) => q.id === victim.id)!;
  v.pos = s;
  v.location = 'pitch';
  v.stance = 'standing';
  const enemySide = other(victim.side);
  const reroll = scratch.teams[enemySide].rerollsLeft + scratch.teams[enemySide].driveRerolls > 0;
  // Block odds depend on who stands where (assists), so put the attacker in place first.
  const knockdown = (attackerId: string, from: Square): number => {
    const a = scratch.players.find((q) => q.id === attackerId)!;
    const saved = a.pos;
    a.pos = from;
    const o = blockOdds(scratch, a, v, reroll);
    a.pos = saved;
    return o.defenderDown + o.bothDown;
  };

  let survive = 1;
  let bestBlitz = 0;
  for (const e of onPitchPlayers(scratch, enemySide)) {
    if (!e.pos || e.stance === 'stunned') continue;
    if (e.stance === 'standing' && distance(e.pos, s) === 1) {
      survive *= 1 - knockdown(e.id, e.pos);
      continue;
    }
    const table = routesByEnemy.get(e.id);
    if (!table) continue;
    let best = 0;
    let bestFrom: Square | null = null;
    for (const n of neighbours(scratch.format, s)) {
      const r = table.routes.get(`${n.x},${n.y}`);
      if (!r || (playerAt(scratch, n) && !sameSquare(n, e.pos))) continue;
      const arrive = arriveForBlock(r, table.ma);
      if (arrive > best) {
        best = arrive;
        bestFrom = n;
      }
    }
    if (bestFrom && best > 0) bestBlitz = Math.max(bestBlitz, best * knockdown(e.id, bestFrom));
  }
  return 1 - survive * (1 - bestBlitz);
}

/** Chance of arriving with movement to spare for the block (one square, or a rush). */
function arriveForBlock(r: Route, ma: number): number {
  const steps = r.path.length;
  if (steps < ma) return r.chance;
  if (steps < ma + 2) return r.chance * RUSH; // the block itself needs a rush
  return 0;
}

export type EnemyRoutes = Map<string, { ma: number; routes: Map<string, Route> }>;

/**
 * Each opponent's routes for their next turn, worked out once and reused for
 * every square. A Prone opponent spends 3 movement standing up first.
 */
export function enemyRoutes(view: BotView, victim: Player): EnemyRoutes {
  const out: EnemyRoutes = new Map();
  for (const e of onPitchPlayers(view, other(victim.side))) {
    if (!e.pos || e.stance === 'stunned') continue;
    const ma = effMa(e) - (e.stance === 'prone' ? 3 : 0);
    if (ma < 0) continue;
    // Next turn their skills are fresh, so search on an unused copy.
    const fresh = { ...e, stance: 'standing' as const, dodgeSkillUsed: false, breakTackleUsed: false };
    out.set(e.id, { ma, routes: routes(view, fresh, { maLeft: ma, rushesLeft: 2 }) });
  }
  return out;
}

/** The danger map for one player: NaN where another player stands. */
export function blitzDanger(view: BotView, victim: Player): Grid {
  const g = grid(view, NaN);
  const cache = enemyRoutes(view, victim);
  for (let x = 0; x < view.format.length; x++)
    for (let y = 0; y < view.format.width; y++) g[x]![y] = dangerAt(view, victim, sq(x, y), cache);
  return g;
}
