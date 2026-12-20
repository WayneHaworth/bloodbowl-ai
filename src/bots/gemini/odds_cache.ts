// Zero-behavior-change memoization for engine blockOdds() and knockdownOdds().
// Keys capture every single rule input read by blockOdds / blockOutcome /
// knockdownOdds / armourResult / injuryResult.

import {
  blockDiceCount,
  blockOdds,
  effAv,
  hasSkill,
  knockdownOdds,
  type BlockOdds,
  type BotView,
  type KnockdownOdds,
  type Player,
} from '../../engine/index.ts';

const blockCache = new Map<number, BlockOdds>();
const kdCache = new Map<number, KnockdownOdds>();

export function cachedBlockOdds(state: BotView, attacker: Player, target: Player, reroll = false): BlockOdds {
  const { dice, chooser } = blockDiceCount(state, attacker, target);
  const attackerChooses = chooser === attacker.side ? 1 : 0;
  const aBlock = hasSkill(attacker, 'Block') ? 1 : 0;
  const aTackle = hasSkill(attacker, 'Tackle') ? 1 : 0;
  const tBlock = hasSkill(target, 'Block') ? 1 : 0;
  const tDodge = hasSkill(target, 'Dodge') ? 1 : 0;
  const rr = reroll ? 1 : 0;
  // Pack exact inputs into a 10-bit integer key.
  const key =
    (dice << 7) |
    (attackerChooses << 6) |
    (rr << 5) |
    (aBlock << 4) |
    (aTackle << 3) |
    (tBlock << 2) |
    (tDodge << 1);

  let hit = blockCache.get(key);
  if (hit !== undefined) {
    // Return exact shape with the live chooser side.
    if (hit.chooser === chooser && hit.dice === dice) return hit;
    return { ...hit, chooser };
  }
  const computed = blockOdds(state, attacker, target, reroll);
  blockCache.set(key, computed);
  return computed;
}

export function cachedKnockdownOdds(victim: Player, mightyBlow: boolean): KnockdownOdds {
  const av = effAv(victim);
  const stunty = hasSkill(victim, 'Stunty') ? 1 : 0;
  const thick = hasSkill(victim, 'ThickSkull') ? 1 : 0;
  const mb = mightyBlow ? 1 : 0;
  const key = (av << 3) | (stunty << 2) | (thick << 1) | mb;
  let hit = kdCache.get(key);
  if (hit === undefined) {
    hit = knockdownOdds(victim, mightyBlow);
    kdCache.set(key, hit);
  }
  return hit;
}
