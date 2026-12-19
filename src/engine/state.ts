// Read-only queries over GameState. Shared by the engine and (later) the bot.

import { distance, sameSquare, type Side, type Square } from './pitch.ts';
import type { GameState, Player, SkillName } from './types.ts';

export const other = (s: Side): Side => (s === 'home' ? 'away' : 'home');

export function player(state: GameState, id: string): Player {
  const p = state.players.find((q) => q.id === id);
  if (!p) throw new Error(`No player ${id}`);
  return p;
}

export function playerAt(state: GameState, s: Square): Player | undefined {
  return state.players.find((p) => p.location === 'pitch' && p.pos !== null && sameSquare(p.pos, s));
}

export const onPitchPlayers = (state: GameState, side?: Side): Player[] =>
  state.players.filter((p) => p.location === 'pitch' && (side === undefined || p.side === side));

export const hasSkill = (p: Player, s: SkillName): boolean => p.skills.includes(s);

/** Standing players have a tackle zone (no Distracted state in Phase 1). */
export const hasTackleZone = (p: Player): boolean => p.location === 'pitch' && p.stance === 'standing';

export const effMa = (p: Player): number => Math.max(1, p.ma + p.maMod);
export const rushAllowance = (_p: Player): number => 2;
export const standCost = (_p: Player): number => 3;
export const blitzCost = 1;
export const movementLeft = (p: Player): number =>
  Math.max(0, effMa(p) - (p.stance === 'prone' ? standCost(p) : 0));

export const effAv = (p: Player): number => p.av + p.avMod;

/** Opposition players with a tackle zone covering square `s` (relative to `side`). */
export function markersOf(state: GameState, side: Side, s: Square): Player[] {
  return state.players.filter(
    (q) => q.side !== side && q.location === 'pitch' && q.pos !== null && hasTackleZone(q) && distance(q.pos, s) === 1,
  );
}

export const isMarked = (state: GameState, p: Player): boolean => p.pos !== null && markersOf(state, p.side, p.pos).length > 0;

export const carrier = (state: GameState): Player | undefined =>
  state.ball.carrier ? state.players.find((p) => p.id === state.ball.carrier) : undefined;

/** The square the ball is in, whether carried or loose. */
export function ballSquare(state: GameState): Square | null {
  const c = carrier(state);
  return c ? c.pos : state.ball.pos;
}

export const ballLoose = (state: GameState): boolean => state.ball.carrier === null && state.ball.pos !== null;

/**
 * Assists for a block. Offensive: attacker's team-mates marking the target
 * and not marked by any other opponent (Guard ignores that). Defensive: the
 * target's team-mates marking the attacker, same restriction.
 */
export function assists(state: GameState, attacker: Player, target: Player): { offensive: number; defensive: number } {
  const count = (helpers: Player, enemy: Player, ignore: Player): number => {
    let n = 0;
    for (const h of onPitchPlayers(state, helpers.side)) {
      if (h.id === helpers.id || !hasTackleZone(h) || !h.pos || !enemy.pos) continue;
      if (distance(h.pos, enemy.pos) !== 1) continue;
      const otherMarkers = markersOf(state, h.side, h.pos).filter((m) => m.id !== ignore.id);
      if (otherMarkers.length === 0 || hasSkill(h, 'Guard')) n++;
    }
    return n;
  };
  return { offensive: count(attacker, target, target), defensive: count(target, attacker, attacker) };
}

export function blockDiceCount(state: GameState, attacker: Player, target: Player): { dice: number; chooser: Side } {
  const a = assists(state, attacker, target);
  let atk = attacker.st + a.offensive;
  const def = target.st + a.defensive;
  if (state.teams[attacker.side].cheeringBonus) atk += 1;
  if (atk === def) return { dice: 1, chooser: attacker.side };
  if (atk > def) return { dice: atk > 2 * def ? 3 : 2, chooser: attacker.side };
  return { dice: def > 2 * atk ? 3 : 2, chooser: target.side };
}
