// Probability helpers. Every chance here is computed by running the engine's
// own roll rules (checks.ts) over each possible die face, so the odds match
// what apply() does. odds.test.ts checks this against simulated games.
//
// Bots should use these instead of re-deriving rules (decision 0005).

import {
  agilityPass,
  armourResult,
  blockOutcome,
  breakTackleBonus,
  catchMod,
  injuryResult,
  interceptMod,
  passMod,
  passOutcome,
  testPasses,
  type BlockOutcome,
  type TestKind,
} from './checks.ts';
import { BLOCK_FACES, type BlockFace } from './dice.ts';
import { underRuler } from './geometry.ts';
import type { Side, Square } from './pitch.ts';
import { blockDiceCount, effAv, hasSkill, hasTackleZone, onPitchPlayers, other } from './state.ts';
import type { GameState, Player } from './types.ts';

const D6 = [1, 2, 3, 4, 5, 6] as const;

// ---------------------------------------------------------------------------
// Single rolls and sequences

export interface RollStep {
  kind: TestKind;
  /** Modifier to the roll (for example -1 per marker on a dodge). */
  mod: number;
  /** A dodge out of a Tackle player's zone, where the Dodge skill cannot help. */
  tackleNegated?: boolean;
}

export interface Rerolls {
  /** Team re-rolls the player's side can spend (0 outside its own turn). */
  team: number;
  /** Dodge skill not yet used this turn. */
  dodgeSkill?: boolean;
  /** Break Tackle not yet used this turn. */
  breakTackle?: boolean;
  /** Sevens Veteran re-roll not yet used this game. */
  veteran?: boolean;
}

/** Defaults taken from the player: skills unused unless the flags say so. */
export function rerollsFor(state: GameState, p: Player): Required<Rerolls> {
  const team = state.teams[p.side];
  const ownTurn = state.phase === 'turn' && state.active === p.side;
  return {
    team: ownTurn ? team.rerollsLeft + team.driveRerolls : 0,
    dodgeSkill: !p.dodgeSkillUsed,
    breakTackle: !p.breakTackleUsed,
    veteran: p.veteran && !p.veteranUsed,
  };
}

/** Chance of one roll passing, with no re-rolls and no Break Tackle. */
export function rollChance(p: Player, step: RollStep): number {
  return D6.filter((n) => testPasses(p, step.kind, n, step.mod)).length / 6;
}

interface Res {
  team: number;
  dodge: boolean;
  bt: boolean;
  vet: boolean;
}

/**
 * Chance that every roll in `steps` passes, for player `p`, spending re-rolls
 * the way a sensible coach would: free skill re-rolls first, then the
 * Veteran, then team re-rolls, at most one re-roll per roll (as the engine
 * allows). Break Tackle is applied when it turns a failed dodge into a pass.
 */
export function sequenceChance(p: Player, steps: readonly RollStep[], rerolls: Rerolls): number {
  const memo = new Map<string, number>();
  const start: Res = { team: rerolls.team, dodge: rerolls.dodgeSkill ?? true, bt: rerolls.breakTackle ?? true, vet: rerolls.veteran ?? false };

  const go = (i: number, r: Res): number => {
    if (i === steps.length) return 1;
    const k = `${i}|${r.team}|${+r.dodge}|${+r.bt}|${+r.vet}`;
    const hit = memo.get(k);
    if (hit !== undefined) return hit;
    const step = steps[i]!;
    let total = 0;
    for (const n of D6) {
      const first = attempt(p, step, n, r);
      if (first) {
        total += go(i + 1, first);
        continue;
      }
      // Failed: try each available re-roll and keep the best.
      let best = 0;
      for (const next of rerollOptions(p, step, r)) {
        let sum = 0;
        for (const m of D6) {
          const second = attempt(p, step, m, next);
          if (second) sum += go(i + 1, second);
        }
        best = Math.max(best, sum / 6);
      }
      total += best;
    }
    const value = total / 6;
    memo.set(k, value);
    return value;
  };
  return go(0, start);
}

/** One die result: the resources left afterwards on a pass, or null on a fail. */
function attempt(p: Player, step: RollStep, natural: number, r: Res): Res | null {
  if (testPasses(p, step.kind, natural, step.mod)) return r;
  if (step.kind === 'dodge' && r.bt && hasSkill(p, 'BreakTackle') && natural !== 1 && testPasses(p, step.kind, natural, step.mod + breakTackleBonus(p))) {
    return { ...r, bt: false };
  }
  return null;
}

function rerollOptions(p: Player, step: RollStep, r: Res): Res[] {
  const out: Res[] = [];
  const k = step.kind;
  const skill = (k === 'pickup' && hasSkill(p, 'SureHands')) || (k === 'catch' && hasSkill(p, 'Catch')) || (k === 'pass' && hasSkill(p, 'Pass'));
  if (skill) out.push(r);
  if (k === 'dodge' && r.dodge && hasSkill(p, 'Dodge') && !step.tackleNegated) out.push({ ...r, dodge: false });
  if (r.vet && (k === 'pickup' || k === 'catch' || k === 'pass')) out.push({ ...r, vet: false });
  if (r.team > 0) out.push({ ...r, team: r.team - 1 });
  return out;
}

// ---------------------------------------------------------------------------
// Blocks

export interface BlockOdds {
  dice: number;
  chooser: Side;
  /** Target down, attacker standing. */
  defenderDown: number;
  /** Both players down. */
  bothDown: number;
  /** Attacker down, target standing. */
  attackerDown: number;
  /** Target pushed, nobody down. */
  pushed: number;
  /** Nothing happens (both have Block on Both Down). */
  standoff: number;
}

/** How good an outcome is for the attacker; both coaches choose dice by this. */
export function blockValue(o: BlockOutcome): number {
  if (o.defenderDown && !o.attackerDown) return 5;
  if (o.pushed && !o.attackerDown) return 3;
  if (!o.attackerDown && !o.defenderDown) return 2;
  if (o.defenderDown) return 1;
  return 0;
}

/**
 * Outcome chances for a block, with the chooser picking the best die for
 * their side. With `reroll`, the attacker re-rolls any result worse than a
 * push (the engine's re-roll prompt offers exactly that choice).
 */
export function blockOdds(state: GameState, attacker: Player, target: Player, reroll = false): BlockOdds {
  const { dice, chooser } = blockDiceCount(state, attacker, target);
  const attackerChooses = chooser === attacker.side;
  const combos: BlockFace[][] = [[]];
  for (let i = 0; i < dice; i++) {
    const next: BlockFace[][] = [];
    for (const c of combos) for (const f of BLOCK_FACES) next.push([...c, f]);
    combos.splice(0, combos.length, ...next);
  }
  const pick = (faces: BlockFace[]): BlockOutcome => {
    let best: BlockOutcome | null = null;
    for (const f of faces) {
      const o = blockOutcome(attacker, target, f);
      if (!best || (attackerChooses ? blockValue(o) > blockValue(best) : blockValue(o) < blockValue(best))) best = o;
    }
    return best!;
  };
  const results = combos.map(pick);
  const odds: BlockOdds = { dice, chooser, defenderDown: 0, bothDown: 0, attackerDown: 0, pushed: 0, standoff: 0 };
  const add = (o: BlockOutcome, w: number): void => {
    if (o.defenderDown && o.attackerDown) odds.bothDown += w;
    else if (o.defenderDown) odds.defenderDown += w;
    else if (o.attackerDown) odds.attackerDown += w;
    else if (o.pushed) odds.pushed += w;
    else odds.standoff += w;
  };
  const w = 1 / results.length;
  for (const o of results) {
    if (reroll && blockValue(o) < 3) for (const o2 of results) add(o2, w * w);
    else add(o, w);
  }
  return odds;
}

// ---------------------------------------------------------------------------
// Armour and injury

export interface KnockdownOdds {
  unhurt: number;
  stunned: number;
  ko: number;
  cas: number;
}

/** What happens to a player knocked down, with or without Mighty Blow against them. */
export function knockdownOdds(victim: Player, mightyBlow: boolean): KnockdownOdds {
  const out: KnockdownOdds = { unhurt: 0, stunned: 0, ko: 0, cas: 0 };
  const w = 1 / 36;
  for (const a1 of D6)
    for (const a2 of D6) {
      const armour = armourResult(a1 + a2, effAv(victim), mightyBlow);
      if (!armour.broken) {
        out.unhurt += w;
        continue;
      }
      const mbLeft = mightyBlow && !armour.usedMightyBlow;
      for (const i1 of D6)
        for (const i2 of D6) {
          const total = i1 + i2;
          let result = injuryResult(victim, total);
          if (mbLeft && injuryResult(victim, total + 1) !== result) result = injuryResult(victim, total + 1);
          out[result] += w * w;
        }
    }
  return out;
}

// ---------------------------------------------------------------------------
// Passing

export interface PassOdds {
  accurate: number;
  inaccurate: number;
  fumble: number;
}

/** Pass test chances, re-rolling anything short of accurate when a re-roll is available. */
export function passOdds(state: GameState, thrower: Player, from: Square, to: Square, rerolls: Rerolls): PassOdds {
  const mod = passMod(state, thrower, from, to);
  const odds: PassOdds = { accurate: 0, inaccurate: 0, fumble: 0 };
  if (mod === null) return { accurate: 0, inaccurate: 0, fumble: 1 };
  const pa = thrower.pa ?? 7;
  const canReroll = hasSkill(thrower, 'Pass') || rerolls.team > 0 || (rerolls.veteran ?? false);
  for (const n of D6) {
    const o = passOutcome(n, mod, pa);
    if (o !== 'accurate' && canReroll) {
      for (const m of D6) odds[passOutcome(m, mod, pa)] += 1 / 36;
    } else {
      odds[o] += 1 / 6;
    }
  }
  return odds;
}

/** Chance a given opponent intercepts (one roll, no re-rolls). */
export function interceptChance(state: GameState, q: Player, accurate: boolean): number {
  const mod = interceptMod(state, q, accurate);
  return D6.filter((n) => agilityPass(n, mod, q.ag)).length / 6;
}

/** The engine lets the best-placed opponent under the ruler try; this is that chance. */
export function interceptionRisk(state: GameState, passingSide: Side, from: Square, to: Square, accurate: boolean): number {
  let best = 0;
  for (const q of onPitchPlayers(state, other(passingSide))) {
    if (!hasTackleZone(q) || !q.pos || !underRuler(from, to, q.pos)) continue;
    best = Math.max(best, interceptChance(state, q, accurate));
  }
  return best;
}

/** Chance `receiver` catches in square `at` (base modifier 0 for an accurate pass or hand-off, -1 for a bounce). */
export function catchChance(state: GameState, receiver: Player, at: Square, base: number, rerolls: Rerolls): number {
  if (!hasTackleZone(receiver)) return 0;
  return sequenceChance(receiver, [{ kind: 'catch', mod: catchMod(state, receiver, at, base) }], rerolls);
}

/**
 * Rough chance a pass to a team-mate is completed: accurate, not intercepted,
 * then caught. Inaccurate passes are counted as failures (they scatter and
 * rarely reach the receiver), which slightly undersells long bombs.
 */
export function passCompletion(state: GameState, thrower: Player, receiver: Player, rerolls: Rerolls): number {
  if (!thrower.pos || !receiver.pos) return 0;
  const p = passOdds(state, thrower, thrower.pos, receiver.pos, rerolls);
  const safe = 1 - interceptionRisk(state, thrower.side, thrower.pos, receiver.pos, true);
  return p.accurate * safe * catchChance(state, receiver, receiver.pos, 0, rerolls);
}
