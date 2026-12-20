import {
  blockOdds,
  distance,
  effMa,
  hasTackleZone,
  markersOf,
  onPitch,
  playerAt,
  pushSquares,
  rushAllowance,
  sameSquare,
  type BotView,
  type Player,
  type Square,
} from '../../engine/index.ts';
import { findFinish, type Finish } from './attack.ts';
import { remaining } from './coach.ts';
import { explore, hitChance, type Pitch, type Route } from './routes.ts';

interface Hit {
  p: Player;
  q: Player;
  route: Route;
  kind: 'block' | 'blitz';
  down: number;
  survive: number;
  pushed: number;
  pushTo?: Square;
}

// Search one additional activation before the scoring play. Try a reliable
// hit on each marker of a potential scorer, the passer or the loose ball.
// V6 also checks markers along the best scoring route and prices a push
// independently. Even a standing opponent may no longer cover the lane.
export function clearance(v: BotView, pitch: Pitch, routes: Map<Player, Route[]>, current: number, lane?: Finish) {
  if (current >= (lane ? 0.94 : 0.82) || routes.size < 2) return;
  const us = v.active;
  const key = new Set<Player>();
  const runners = new Set<Player>();
  for (const [p, paths] of routes) {
    if (remaining(v, us, p.pos!) <= effMa(p) + rushAllowance(p)) runners.add(p);
    if (paths.some((r) => r.ball)) key.add(p);
  }
  if (!key.size || !runners.size) return;
  const targets = new Set<Player>();
  for (const p of [...runners, ...key]) {
    if (!runners.has(p) && p.id !== v.ball.carrier) continue;
    for (const q of markersOf(v, us, p.pos!)) targets.add(q);
  }
  if (v.ball.pos) for (const q of markersOf(v, us, v.ball.pos)) targets.add(q);
  if (lane) {
    for (let r: Route | null = lane.route; r; r = r.prev)
      for (const q of markersOf(v, us, r.at)) targets.add(q);
  }
  let best: Hit | undefined;
  let value = current + (lane ? 0.035 : 0.075);
  for (const q of targets) {
    let hit: Hit | undefined;
    for (const [p, paths] of routes) {
      // Keep both ends of the original delivery available after the block.
      if (p === lane?.player || p === lane?.target || p.id === v.ball.carrier) continue;
      if ((key.has(p) && key.size === 1) || (runners.has(p) && runners.size === 1)) continue;
      const scratch = { ...p, stance: 'standing' as const };
      const board = { ...v, players: v.players.map((t) => (t === p ? scratch : t)) };
      for (const r of paths) {
        if (r.ball || r.chance < 0.85 || distance(r.at, q.pos!) !== 1) continue;
        const normal = r.steps === 0 && hasTackleZone(p);
        if (!normal && v.teams[us].blitzUsed) continue;
        const arrive = normal ? 1 : hitChance(v, p, r);
        if (arrive < 0.85) continue;
        scratch.pos = r.at;
        const o = blockOdds(board, scratch, q);
        const down = o.defenderDown * arrive;
        const survive = (1 - o.attackerDown - o.bothDown) * arrive;
        if (down < 0.3 || survive < 0.77) continue;
        if (!hit || down + survive > hit.down + hit.survive)
          hit = { p, q, route: r, kind: normal ? 'block' : 'blitz', down, survive, pushed: arrive * o.pushed };
      }
    }
    if (!hit) continue;
    const next: BotView = {
      ...v,
      players: v.players.map((t) =>
        t === q
          ? { ...q, stance: 'prone' }
          : t === hit.p
            ? { ...t, pos: hit.route.at, stance: 'standing', activated: true }
            : t,
      ),
    };
    const hitter = hit.p;
    const finish = (board: BotView) => {
      const paths = new Map<Player, Route[]>();
      for (const p of routes.keys())
        if (p !== hitter && (key.has(p) || runners.has(p))) paths.set(p, explore(board, pitch, p));
      return findFinish(board, paths)?.chance ?? 0;
    };
    // A prone defender is a conservative approximation of the knockdown.
    // Start by crediting all other non-turnovers with the original chance.
    const after = finish(next);
    let estimate = after * hit.down + current * (hit.survive - hit.down);
    if (lane && hit.pushed && hit.survive > value) {
      // Search simple displacements only. Defer chains, crowd and bounces
      // to the normal prompt policy. Keep the vacated square open.
      let pushValue = -1;
      for (const pos of pushSquares(hit.route.at, q.pos!)) {
        if (!onPitch(v.format, pos) || playerAt(next, pos) || (v.ball.pos && sameSquare(v.ball.pos, pos))) continue;
        const board = { ...next, players: next.players.map((t) => (t.id === q.id ? { ...q, pos } : t)) };
        const score = finish(board);
        if (score > pushValue) {
          hit.pushTo = pos;
          pushValue = score;
        }
      }
      if (hit.pushTo) estimate += hit.pushed * (pushValue - current);
    }
    if (estimate > value && estimate > 0.18) {
      best = hit;
      value = estimate;
    }
  }
  return best;
}
