// What each roll needs, in one place. The engine resolves rolls with these
// functions and the odds module (odds.ts) computes chances with the same
// ones, so the two cannot drift apart. Rules are described in docs/RULES.md.

import type { BlockFace } from './dice.ts';
import { PASS_MODIFIER, passRange } from './geometry.ts';
import type { Square } from './pitch.ts';
import { hasSkill, markersOf } from './state.ts';
import type { GameState, Player } from './types.ts';

export type TestKind = 'dodge' | 'rush' | 'pickup' | 'secure' | 'catch' | 'intercept' | 'standup' | 'pass';

/** Agility-style test: natural 1 fails, natural 6 passes, modified score clamped to 1..6. */
export function agilityPass(natural: number, mod: number, target: number): boolean {
  if (natural === 1) return false;
  if (natural === 6) return true;
  return Math.min(6, Math.max(1, natural + mod)) >= target;
}

/** The unmodified target for a test: 2+ to rush or secure, 4+ to stand up, otherwise the player's Agility. */
export function testTarget(p: Player, kind: TestKind): number {
  switch (kind) {
    case 'rush':
    case 'secure':
      return 2;
    case 'standup':
      return 4;
    default:
      return p.ag;
  }
}

/** Whether a natural roll passes a test of this kind for this player. */
export function testPasses(p: Player, kind: TestKind, natural: number, mod: number): boolean {
  switch (kind) {
    case 'rush':
    case 'secure':
    case 'standup':
      return natural >= testTarget(p, kind);
    default:
      return agilityPass(natural, mod, p.ag);
  }
}

/** Break Tackle's bonus to one dodge per turn, by Strength. */
export const breakTackleBonus = (p: Player): number => (p.st <= 3 ? 1 : p.st === 4 ? 2 : 3);

/** Dodge modifier for moving into `to`: -1 per marker there (Stunty ignores this). */
export const dodgeMod = (state: GameState, p: Player, to: Square): number => (hasSkill(p, 'Stunty') ? 0 : -markersOf(state, p.side, to).length);

/** Pick-up modifier in square `s`: -1 per marker. */
export const pickupMod = (state: GameState, p: Player, s: Square): number => -markersOf(state, p.side, s).length;

/** Catch modifier: `base` is -1 for a bouncing or thrown-in ball, 0 otherwise; -1 per marker. */
export const catchMod = (state: GameState, p: Player, s: Square, base: number): number => base - markersOf(state, p.side, s).length;

/** Pass modifier from `from` to `to`, or null if out of range. */
export function passMod(state: GameState, p: Player, from: Square, to: Square): number | null {
  const range = passRange(from, to);
  return range ? PASS_MODIFIER[range] - markersOf(state, p.side, from).length : null;
}

export type PassOutcome = 'fumble' | 'inaccurate' | 'accurate';

/** VERIFY: fumble on a natural 1 or a modified result below 1. */
export function passOutcome(natural: number, mod: number, pa: number): PassOutcome {
  const modified = natural + mod;
  if (natural === 1 || modified < 1) return 'fumble';
  return natural === 6 || Math.min(6, modified) >= pa ? 'accurate' : 'inaccurate';
}

/** Interception modifier for player `q`: harder against an accurate pass. */
export const interceptMod = (state: GameState, q: Player, accurate: boolean): number =>
  (accurate ? -3 : -2) - markersOf(state, q.side, q.pos!).length - (hasSkill(q, 'Stunty') ? 1 : 0);

/**
 * Armour roll: 2D6 at or above AV breaks it. Mighty Blow adds 1 after seeing
 * the roll, only when that makes the difference (it can then go on injury).
 */
export function armourResult(total: number, av: number, mightyBlow: boolean): { broken: boolean; usedMightyBlow: boolean } {
  if (total >= av) return { broken: true, usedMightyBlow: false };
  if (mightyBlow && total + 1 >= av) return { broken: true, usedMightyBlow: true };
  return { broken: false, usedMightyBlow: false };
}

export type InjuryResult = 'stunned' | 'ko' | 'cas';

/**
 * Injury table on 2D6, shifted for Stunty and Thick Skull. In Sevens 10+ is a
 * casualty with no casualty roll; the core table's 10+ also removes the
 * player, then rolls a D16 for the kind of casualty.
 */
export function injuryResult(p: Player, total: number): InjuryResult {
  const stunty = hasSkill(p, 'Stunty');
  let stunMax = stunty ? 6 : 7;
  const koMax = stunty ? 8 : 9;
  if (hasSkill(p, 'ThickSkull')) stunMax++;
  if (total <= stunMax) return 'stunned';
  if (total <= koMax) return 'ko';
  return 'cas';
}

export interface BlockOutcome {
  attackerDown: boolean;
  defenderDown: boolean;
  /** The target is pushed back (and the attacker may follow up). */
  pushed: boolean;
}

/**
 * What a block die face does, after skills. Stumble is a push against Dodge
 * unless the attacker has Tackle, otherwise the target goes down. Both Down
 * knocks over each player who lacks Block, with no push.
 */
export function blockOutcome(attacker: Player, target: Player, face: BlockFace): BlockOutcome {
  const f = face === 'stumble' ? (hasSkill(target, 'Dodge') && !hasSkill(attacker, 'Tackle') ? 'push' : 'defenderDown') : face;
  return {
    attackerDown: f === 'attackerDown' || (f === 'bothDown' && !hasSkill(attacker, 'Block')),
    defenderDown: f === 'defenderDown' || (f === 'bothDown' && !hasSkill(target, 'Block')),
    pushed: f === 'push' || f === 'defenderDown',
  };
}
