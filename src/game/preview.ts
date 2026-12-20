// What an action would take, before you commit to it: the rolls a move needs
// and its chance, block dice odds, and hand-off and pass chances. Every number
// comes from the engine's own odds helpers, so the preview matches what
// apply() will do. Nothing here reads the dice state.

import { routes } from '../bots/index.ts';
import {
  blockOdds,
  botView,
  catchChance,
  dodgeMod,
  hasSkill,
  knockdownOdds,
  markersOf,
  neighbours,
  passCompletion,
  pickupMod,
  rerollsFor,
  sameSquare,
  sequenceChance,
  testTarget,
  type BlockOdds,
  type GameState,
  type KnockdownOdds,
  type Player,
  type RollStep,
  type SkillName,
  type Square,
} from '../engine/index.ts';
import type { Route } from '../bots/index.ts';

export type RollKind = 'dodge' | 'rush' | 'pickup';

export interface StepRoll {
  square: Square;
  kind: RollKind;
  /** The number to roll on one die, e.g. 4 for 4+. */
  need: number;
}

export interface MovePreview {
  from: Square;
  path: Square[];
  rolls: StepRoll[];
  /** Chance every roll passes using only free skill re-rolls. */
  chance: number;
  /** The same, spending team re-rolls too. */
  withRerolls: number;
  teamRerolls: number;
}

export interface BlockPreview {
  odds: BlockOdds;
  attackerChooses: boolean;
  /** What happens to the target if it goes down. */
  injury: KnockdownOdds;
}

// Routes are a search; cache them per game state and player.
const routeCache = new WeakMap<GameState, Map<string, Map<string, Route>>>();

/** Safest route to every square this player could reach now (standing players only). */
export function routeMap(state: GameState, p: Player): Map<string, Route> | null {
  if (p.location !== 'pitch' || !p.pos || p.stance !== 'standing') return null;
  let byPlayer = routeCache.get(state);
  if (!byPlayer) routeCache.set(state, (byPlayer = new Map()));
  let map = byPlayer.get(p.id);
  if (!map) byPlayer.set(p.id, (map = routes(botView(state), p)));
  return map;
}

const clampNeed = (n: number): number => Math.max(2, Math.min(6, n));

/** The rolls a walk along `path` needs, in the order the engine makes them. */
export function rollsAlong(state: GameState, p: Player, path: readonly Square[], maLeft: number): { rolls: StepRoll[]; steps: RollStep[] } {
  const rolls: StepRoll[] = [];
  const steps: RollStep[] = [];
  const ballLoose = !state.ball.carrier && state.ball.pos;
  let prev = p.pos!;
  path.forEach((sq, i) => {
    if (i >= maLeft) {
      rolls.push({ square: sq, kind: 'rush', need: testTarget(p, 'rush') });
      steps.push({ kind: 'rush', mod: 0 });
    }
    const markers = markersOf(state, p.side, prev);
    if (markers.length > 0) {
      const mod = dodgeMod(state, p, sq);
      rolls.push({ square: sq, kind: 'dodge', need: clampNeed(p.ag - mod) });
      steps.push({ kind: 'dodge', mod, tackleNegated: markers.some((m) => hasSkill(m, 'Tackle')) });
    }
    if (ballLoose && sameSquare(ballLoose, sq)) {
      const mod = pickupMod(state, p, sq);
      rolls.push({ square: sq, kind: 'pickup', need: clampNeed(p.ag - mod) });
      steps.push({ kind: 'pickup', mod });
    }
    prev = sq;
  });
  return { rolls, steps };
}

/**
 * The route search treats every equally safe path as equal, so its pick can
 * zig-zag. A person walks straight: try the straightest path of the same
 * length, and keep it if it is just as safe.
 */
function straighten(state: GameState, p: Player, route: Route, maLeft: number, price: (steps: RollStep[]) => number): Square[] {
  const to = route.square;
  const from = p.pos!;
  const n = route.path.length;
  const path: Square[] = [];
  let at = from;
  for (let i = 0; i < n; i++) {
    const left = n - i - 1;
    let best: Square | null = null;
    let bestScore = Infinity;
    for (const nb of neighbours(state.format, at)) {
      if (Math.max(Math.abs(nb.x - to.x), Math.abs(nb.y - to.y)) > left) continue;
      const occ = state.players.some((q) => q.location === 'pitch' && q.pos && q.id !== p.id && sameSquare(q.pos, nb));
      if (occ) continue;
      // Distance from the straight line between start and destination.
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const off = Math.abs((nb.x - from.x) * dy - (nb.y - from.y) * dx) / len;
      const score = off + 0.001 * Math.hypot(to.x - nb.x, to.y - nb.y);
      if (score < bestScore) {
        bestScore = score;
        best = nb;
      }
    }
    if (!best) return route.path;
    path.push(best);
    at = best;
  }
  if (!sameSquare(at, to)) return route.path;
  const theirs = price(rollsAlong(state, p, route.path, maLeft).steps);
  const mine = price(rollsAlong(state, p, path, maLeft).steps);
  return mine >= theirs - 1e-9 ? path : route.path;
}

/** The rolls along the safest path to `to` and the chance they all pass. */
export function movePreview(state: GameState, p: Player, to: Square): MovePreview | null {
  const route = routeMap(state, p)?.get(`${to.x},${to.y}`);
  if (!route || !p.pos || route.path.length === 0) return null;
  const act = state.activation?.playerId === p.id ? state.activation : null;
  const maLeft = act ? act.maLeft : p.ma + p.maMod;
  const all = rerollsFor(state, p);
  const bare = (steps: RollStep[]): number => sequenceChance(p, steps, { ...all, team: 0 });
  const path = straighten(state, p, route, maLeft, bare);
  return pathPreview(state, p, path);
}

/** Price a specific drawn path. The caller checks that its steps are legal. */
export function pathPreview(state: GameState, p: Player, path: Square[]): MovePreview {
  if (!p.pos) throw new Error('Path preview needs a player on the pitch');
  const act = state.activation?.playerId === p.id ? state.activation : null;
  const all = rerollsFor(state, p);
  const maLeft = act ? act.maLeft : p.ma + p.maMod;
  const { rolls, steps } = rollsAlong(state, p, path, maLeft);
  return { from: p.pos, path, rolls, chance: sequenceChance(p, steps, { ...all, team: 0 }), withRerolls: sequenceChance(p, steps, all), teamRerolls: all.team };
}

export function blockPreview(state: GameState, attacker: Player, target: Player): BlockPreview {
  const odds = blockOdds(state, attacker, target);
  return { odds, attackerChooses: odds.chooser === attacker.side, injury: knockdownOdds(target, hasSkill(attacker, 'MightyBlow')) };
}

/** Chance a hand-off is caught (bare, then with team re-rolls). */
export function handoffChance(state: GameState, receiver: Player): { chance: number; withRerolls: number } | null {
  if (!receiver.pos) return null;
  const all = rerollsFor(state, receiver);
  return { chance: catchChance(state, receiver, receiver.pos, 0, { ...all, team: 0 }), withRerolls: catchChance(state, receiver, receiver.pos, 0, all) };
}

/** Rough chance a pass reaches a team-mate: accurate, not intercepted, caught. */
export function passChance(state: GameState, thrower: Player, receiver: Player): { chance: number; withRerolls: number } {
  const all = rerollsFor(state, thrower);
  return { chance: passCompletion(state, thrower, receiver, { ...all, team: 0 }), withRerolls: passCompletion(state, thrower, receiver, all) };
}

/** Skills in a line each, in plain words (our own summaries, not rulebook text). */
export const SKILL_HELP: Record<SkillName, { name: string; help: string }> = {
  Block: { name: 'Block', help: 'Stays up on a Both Down result.' },
  Dodge: { name: 'Dodge', help: 'Free re-roll on one failed dodge a turn, and Stumble counts as a push.' },
  SureHands: { name: 'Sure Hands', help: 'Free re-roll on a failed pick-up.' },
  Guard: { name: 'Guard', help: 'Gives assists even while marked.' },
  MightyBlow: { name: 'Mighty Blow', help: 'Adds 1 to armour or injury when knocking someone down.' },
  Tackle: { name: 'Tackle', help: 'Opponents dodging away from it lose their Dodge skill.' },
  Catch: { name: 'Catch', help: 'Free re-roll on a failed catch.' },
  Pass: { name: 'Pass', help: 'Free re-roll on a poor pass.' },
  BreakTackle: { name: 'Break Tackle', help: 'Once a turn, adds strength to a dodge that would fail.' },
  ThickSkull: { name: 'Thick Skull', help: 'Harder to knock out.' },
  Stunty: { name: 'Stunty', help: 'Dodges ignore tackle zones, but easier to hurt.' },
};

/** Short, newcomer-friendly names for the two-letter roll kinds on the pitch. */
export const ROLL_NAME: Record<RollKind, string> = { dodge: 'Dodge', rush: 'Rush', pickup: 'Pick up' };
