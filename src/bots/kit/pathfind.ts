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
  sequenceChance,
  type BotView,
  type Player,
  type RollStep,
  type Square,
} from '../../engine/index.ts';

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
  /** The rolls as a string, for the price cache. */
  rk: string;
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

  const priced = new Map<string, number>();
  // Occupied squares and markers, looked up once per search instead of per step.
  const occupied = new Set<string>();
  for (const q of view.players) if (q.location === 'pitch' && q.pos && q.id !== p.id) occupied.add(key(q.pos));
  const zone = new Map<string, { leaving: boolean; tackle: boolean }>();
  const zoneAt = (s: Square): { leaving: boolean; tackle: boolean } => {
    const k = key(s);
    let z = zone.get(k);
    if (!z) {
      const markers = markersOf(view, p.side, s);
      z = { leaving: markers.length > 0, tackle: markers.some((m) => hasSkill(m, 'Tackle')) };
      zone.set(k, z);
    }
    return z;
  };
  const price = (rolls: RollStep[], rk: string): number => {
    let c = priced.get(rk);
    if (c === undefined) {
      c = sequenceChance(p, rolls, rerolls);
      priced.set(rk, c);
    }
    return c;
  };

  // Layered search: layer k holds the best label per square after exactly k steps.
  let layer = new Map<string, Label>([[key(p.pos), { square: p.pos, path: [], rolls: [], rk: '', chance: 1, dodges: 0, rushes: 0 }]]);
  out.set(key(p.pos), layer.get(key(p.pos))!);
  for (let k = 1; k <= budget; k++) {
    const next = new Map<string, Label>();
    const rush = k > maLeft;
    for (const label of layer.values()) {
      const z = zoneAt(label.square);
      for (const n of neighbours(view.format, label.square)) {
        const nk = key(n);
        if (occupied.has(nk)) continue;
        let rolls = label.rolls;
        let rk = label.rk;
        let chance = label.chance;
        if (rush || z.leaving) {
          // Many routes share the same rolls in the same order: price each sequence once.
          rolls = [...label.rolls];
          if (rush) {
            rolls.push({ kind: 'rush', mod: 0 });
            rk += 'r,';
          }
          if (z.leaving) {
            const mod = dodgeMod(view, p, n);
            rolls.push({ kind: 'dodge', mod, tackleNegated: z.tackle });
            rk += `d${mod}${z.tackle ? 't' : ''},`;
          }
          chance = price(rolls, rk);
        }
        const old = next.get(nk);
        if (old && old.chance >= chance) continue;
        next.set(nk, {
          square: n,
          path: [...label.path, n],
          rolls,
          rk,
          chance,
          dodges: label.dodges + (z.leaving ? 1 : 0),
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
