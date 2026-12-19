// Pathfinding by risk: for every square a player could reach this activation,
// the safest route there and its chance of success. A route's risk is its
// dodges (leaving a marked square) and rushes (steps beyond MA), with odds
// from the engine. "Safest" beats "shortest": a longer walk round a tackle
// zone is better than a 4+ dodge.

import {
  dodgeMod,
  effMa,
  hasSkill,
  markersOf,
  neighbours,
  playerAt,
  sequenceChance,
  type BotView,
  type Player,
  type RollStep,
  type Square,
} from '../engine/index.ts';

export interface Route {
  square: Square;
  /** Squares stepped through, ending at `square` (empty for the start). */
  path: Square[];
  /** Chance every roll on the way succeeds. */
  chance: number;
  dodges: number;
  rushes: number;
}

export interface RouteOptions {
  /** Movement left; defaults to the player's MA, or the live activation's. */
  maLeft?: number;
  rushesLeft?: number;
  /** Team re-rolls to count on (default 0: the bare odds a coach reads first). */
  teamRerolls?: number;
}

const key = (s: Square): string => `${s.x},${s.y}`;

interface Label {
  square: Square;
  path: Square[];
  rolls: RollStep[];
  chance: number;
  dodges: number;
  rushes: number;
}

/** Best route to every reachable square for player `p` (keyed "x,y"). */
export function routes(view: BotView, p: Player, opts: RouteOptions = {}): Map<string, Route> {
  const act = view.activation?.playerId === p.id ? view.activation : null;
  const maLeft = opts.maLeft ?? act?.maLeft ?? effMa(p);
  const rushesLeft = opts.rushesLeft ?? act?.rushesLeft ?? 2;
  const budget = maLeft + rushesLeft;
  const rerolls = { team: opts.teamRerolls ?? 0, dodgeSkill: !p.dodgeSkillUsed, breakTackle: !p.breakTackleUsed, veteran: false };
  const out = new Map<string, Route>();
  if (!p.pos) return out;

  // Layered search: layer k holds the best label per square after exactly k steps.
  let layer = new Map<string, Label>([[key(p.pos), { square: p.pos, path: [], rolls: [], chance: 1, dodges: 0, rushes: 0 }]]);
  out.set(key(p.pos), layer.get(key(p.pos))!);
  for (let k = 1; k <= budget; k++) {
    const next = new Map<string, Label>();
    for (const label of layer.values()) {
      const markers = markersOf(view, p.side, label.square);
      const leavingMarked = markers.length > 0;
      const tackleNegated = markers.some((m) => hasSkill(m, 'Tackle'));
      for (const n of neighbours(view.format, label.square)) {
        if (playerAt(view, n) && !(n.x === p.pos.x && n.y === p.pos.y)) continue;
        const rolls = [...label.rolls];
        const rush = k > maLeft;
        if (rush) rolls.push({ kind: 'rush', mod: 0 });
        if (leavingMarked) rolls.push({ kind: 'dodge', mod: dodgeMod(view, p, n), tackleNegated });
        const chance = rolls.length === label.rolls.length ? label.chance : sequenceChance(p, rolls, rerolls);
        const nk = key(n);
        const old = next.get(nk);
        if (old && old.chance >= chance) continue;
        next.set(nk, {
          square: n,
          path: [...label.path, n],
          rolls,
          chance,
          dodges: label.dodges + (leavingMarked ? 1 : 0),
          rushes: label.rushes + (rush ? 1 : 0),
        });
      }
    }
    for (const [nk, label] of next) {
      const best = out.get(nk);
      // Prefer the safer route; on a tie, the shorter one (it was found first).
      if (!best || label.chance > best.chance + 1e-9) out.set(nk, label);
    }
    layer = next;
  }
  const result = new Map<string, Route>();
  for (const [k, l] of out) result.set(k, { square: l.square, path: l.path, chance: l.chance, dodges: l.dodges, rushes: l.rushes });
  return result;
}
