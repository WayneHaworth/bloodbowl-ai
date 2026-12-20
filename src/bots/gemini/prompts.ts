// Exact-EV prompt solver for the Gemini AI:
// - blockDie: evaluates each block outcome (including crowd surfs, knockdowns,
//   armour/injury EV, and ball knock-loose).
// - blockReroll: spends free skill/veteran rerolls; spends team rerolls when
//   expected gain beats dynamic reroll value.
// - reroll: value-based reroll decision using turn clock & action criticality.
// - push: crowd surf bonus, breaking cages, freeing lanes, sideline defense.
// - followUp: evaluates board with vs without following up.
// - touchback: gives to best carrier / places ball safely on defense.

import {
  blockOutcome,
  distance,
  hasSkill,
  isScoringSquare,
  onPitch,
  player,
  pushSquares,
  sameSquare,
  type Action,
  type BotView,
  type Player,
  type RerollSource,
  type Square,
} from '../../engine/index.ts';
import { cachedBlockOdds, cachedKnockdownOdds } from './odds_cache.ts';
import { cloneBoard, isOnSideline, playerValue, progressOf } from './board.ts';
import { dynamicRerollValue, evaluateBoard, prepareEval, scoreNowValue, type EvalPrep } from './evaluate.ts';
import type { EvalWeights } from './types.ts';

function pickFreeReroll(options: RerollSource[]): RerollSource | null {
  if (options.includes('skill')) return 'skill';
  if (options.includes('veteran')) return 'veteran';
  return null;
}

/**
 * Additional expected value of KO/CAS beyond the prone penalty already counted
 * by evaluateBoard (avoids double-counting knockdowns).
 */
function injuryEv(attacker: Player, victim: Player): number {
  const mb = hasSkill(attacker, 'MightyBlow');
  const ko = cachedKnockdownOdds(victim, mb);
  const pv = playerValue(victim);
  return pv * (ko.ko * 9 + ko.cas * 14);
}

/** Evaluate pushing `victim` from `victim.pos` to `dest` (or off-pitch surf!). */
function evalPushSquare(view: BotView, prep: EvalPrep, attacker: Player, victim: Player, dest: Square): number {
  const b = cloneBoard(view);
  const v = b.players.find((p) => p.id === victim.id)!;
  const f = b.format;

  if (!onPitch(f, dest)) {
    // Crowd surf: automatic injury roll (evaluateBoard already counts removal!).
    const pv = playerValue(v);
    v.location = 'ko';
    v.pos = null;
    if (b.ball.carrier === v.id) {
      b.ball.carrier = null;
      b.ball.pos = victim.pos ? { ...victim.pos } : null;
    }
    return evaluateBoard(b, prep) + (v.side === prep.them ? 5 * pv : -5 * pv);
  }

  v.pos = { x: dest.x, y: dest.y };
  let bonus = 0;
  // Extra bonus for pushing an opponent *closer* to a sideline (setting up a surf!).
  if (v.side === prep.them && isOnSideline(f, dest)) bonus += 6;
  // Pushing our carrier into the end zone = TOUCHDOWN? (Pushing doesn't happen to own carrier except weird cases.)
  if (b.ball.carrier === v.id && v.side === prep.side && isScoringSquare(f, prep.side, dest)) {
    bonus += scoreNowValue(prep);
  }
  return evaluateBoard(b, prep) + bonus;
}

export function solvePrompt(view: BotView, legal: readonly Action[], weights: EvalWeights): Action {
  const p = view.prompt;
  if (!p) return legal[0]!;
  const prep = prepareEval(view, weights, new Map(), p.side);

  switch (p.kind) {
    case 'reroll': {
      const free = pickFreeReroll(p.options);
      if (free) {
        return legal.find((a) => a.type === 'reroll' && a.source === free) ?? legal[0]!;
      }
      if (!p.options.includes('team')) {
        return legal.find((a) => a.type === 'reroll' && a.source === 'none') ?? legal[0]!;
      }

      const actor = player(view, p.playerId);
      const team = view.teams[p.side];
      const rrVal = dynamicRerollValue(prep);
      const turnsLeft = prep.turnsLeft;

      // Critical rolls always worth spending a team re-roll:
      const isCarrier = view.ball.carrier === actor.id;
      const isScoring = isCarrier && actor.pos !== null && isScoringSquare(view.format, p.side, actor.pos);
      if (isScoring) {
        return legal.find((a) => a.type === 'reroll' && a.source === 'team') ?? legal[0]!;
      }
      if (p.roll === 'catch' && actor.pos !== null && isScoringSquare(view.format, p.side, actor.pos)) {
        return legal.find((a) => a.type === 'reroll' && a.source === 'team') ?? legal[0]!;
      }
      if (turnsLeft === 1) {
        // Last turn of the half: use it or lose it!
        return legal.find((a) => a.type === 'reroll' && a.source === 'team') ?? legal[0]!;
      }
      if (p.roll === 'pickup' || p.roll === 'secure') {
        const spend = team.rerollsLeft >= 1 && (turnsLeft <= 4 || rrVal < 12);
        if (spend) return legal.find((a) => a.type === 'reroll' && a.source === 'team') ?? legal[0]!;
      }
      if (p.roll === 'dodge' || p.roll === 'rush') {
        // Worth it for the ball carrier, a blitz, or when multiple turns/players remain.
        const valuable = isCarrier || (view.activation?.kind === 'blitz') || turnsLeft <= 2;
        if (valuable) return legal.find((a) => a.type === 'reroll' && a.source === 'team') ?? legal[0]!;
        return legal.find((a) => a.type === 'reroll' && a.source === 'none') ?? legal[0]!;
      }
      if (p.roll === 'pass' || p.roll === 'catch' || p.roll === 'handoff') {
        if (turnsLeft <= 3 || (actor.pos && progressOf(view.format, p.side, actor.pos) >= view.format.length * 0.5)) {
          return legal.find((a) => a.type === 'reroll' && a.source === 'team') ?? legal[0]!;
        }
      }
      return legal.find((a) => a.type === 'reroll' && a.source === 'none') ?? legal[0]!;
    }

    case 'blockReroll': {
      const free = pickFreeReroll(p.options);
      if (free) {
        return legal.find((a) => a.type === 'reroll' && a.source === free) ?? legal[0]!;
      }
      if (!p.options.includes('team')) {
        return legal.find((a) => a.type === 'reroll' && a.source === 'none') ?? legal[0]!;
      }

      const atk = player(view, p.attackerId);
      const def = player(view, p.targetId);
      const outcomes = p.dice.map((f) => blockOutcome(atk, def, f));
      const hasTurnover = outcomes.every((o) => o.attackerDown);
      const hasSafeKnock = outcomes.some((o) => o.defenderDown && !o.attackerDown);
      if (hasSafeKnock) {
        return legal.find((a) => a.type === 'reroll' && a.source === 'none') ?? legal[0]!;
      }

      const odds = cachedBlockOdds(view, atk, def, false);
      const isCarrierBlitz = view.ball.carrier === def.id;
      const isLastTurn = prep.turnsLeft === 1;

      if (hasTurnover) {
        // Avoid guaranteed turnover if re-roll has decent chance to improve.
        if (odds.attackerDown < 0.45 || isCarrierBlitz || isLastTurn || view.ball.carrier === atk.id) {
          return legal.find((a) => a.type === 'reroll' && a.source === 'team') ?? legal[0]!;
        }
      } else if (isCarrierBlitz && odds.defenderDown > 0.4) {
        // Re-roll a push/standoff against the enemy ball carrier if we have a good knock chance!
        return legal.find((a) => a.type === 'reroll' && a.source === 'team') ?? legal[0]!;
      } else if (isLastTurn && odds.defenderDown > 0.35) {
        return legal.find((a) => a.type === 'reroll' && a.source === 'team') ?? legal[0]!;
      }

      return legal.find((a) => a.type === 'reroll' && a.source === 'none') ?? legal[0]!;
    }

    case 'blockDie': {
      const atk = player(view, p.attackerId);
      const def = player(view, p.targetId);
      const acts = legal.filter((a): a is Extract<Action, { type: 'blockDie' }> => a.type === 'blockDie');
      let best = acts[0]!;
      let bestScore = -Infinity;

      const ourChoice = p.side === atk.side;
      for (const a of acts) {
        const face = p.dice[a.index]!;
        const out = blockOutcome(atk, def, face);
        const b = cloneBoard(view);
        const ba = b.players.find((q) => q.id === atk.id)!;
        const bd = b.players.find((q) => q.id === def.id)!;

        let bonus = 0;
        if (out.attackerDown) {
          ba.stance = 'prone';
          if (b.ball.carrier === ba.id) {
            b.ball.carrier = null;
            b.ball.pos = ba.pos ? { ...ba.pos } : null;
          }
          // Turnover hurts the attacker hugely.
          bonus += ourChoice ? -35 - injuryEv(def, atk) * 0.6 : 35 + injuryEv(def, atk) * 0.6;
        }
        if (out.defenderDown) {
          bd.stance = 'prone';
          if (b.ball.carrier === bd.id) {
            b.ball.carrier = null;
            b.ball.pos = bd.pos ? { ...bd.pos } : null;
          }
          bonus += ourChoice ? 12 + injuryEv(atk, def) * 0.65 : -12 - injuryEv(atk, def) * 0.65;
        }
        if (out.pushed && atk.pos && def.pos) {
          // Check best push destination (including surf!).
          const cands = pushSquares(atk.pos, def.pos);
          const off = cands.filter((s) => !onPitch(b.format, s));
          const empty = cands.filter(
            (s) =>
              onPitch(b.format, s) &&
              !b.players.some((q) => q.location === 'pitch' && q.pos && sameSquare(q.pos, s)),
          );
          if (empty.length === 0 && off.length > 0) {
            // Automatic crowd surf!
            bd.location = 'ko';
            bd.pos = null;
            if (b.ball.carrier === bd.id) {
              b.ball.carrier = null;
              b.ball.pos = def.pos ? { ...def.pos } : null;
            }
            bonus += ourChoice ? 5 * playerValue(def) : -5 * playerValue(def);
          } else if (empty.length > 0) {
            // Quick estimate: pick best empty push square.
            let pushScore = -Infinity;
            for (const s of empty) {
              const sv = evalPushSquare(b, prep, ba, bd, s);
              if (sv > pushScore) pushScore = sv;
            }
            // Apply push score delta directly.
            const baseEval = evaluateBoard(b, prep);
            const total = baseEval + bonus + (pushScore - baseEval) * 0.7;
            if (total > bestScore) {
              bestScore = total;
              best = a;
            }
            continue;
          }
        }
        const total = evaluateBoard(b, prep) + bonus;
        if (total > bestScore) {
          bestScore = total;
          best = a;
        }
      }
      return best;
    }

    case 'push': {
      const victim = player(view, p.playerId);
      const atk = view.activation ? player(view, view.activation.playerId) : victim;
      const acts = legal.filter((a): a is Extract<Action, { type: 'push' }> => a.type === 'push');
      let best = acts[0]!;
      let bestScore = -Infinity;
      for (const a of acts) {
        const s = evalPushSquare(view, prep, atk, victim, a.square);
        if (s > bestScore) {
          bestScore = s;
          best = a;
        }
      }
      return best;
    }

    case 'followUp': {
      const me = player(view, p.playerId);
      const stay = cloneBoard(view);
      const follow = cloneBoard(view);
      const mf = follow.players.find((q) => q.id === me.id)!;
      mf.pos = { x: p.square.x, y: p.square.y };
      // Slightly prefer staying put on exact ties to avoid unnecessary marking/sideline traps.
      const stayScore = evaluateBoard(stay, prep);
      const followScore = evaluateBoard(follow, prep);
      // Small bonus for following up onto the enemy's carrier square or if we have more movement left to keep blocking/blitzing? No, followUp ends block.
      const wantFollow = followScore > stayScore + 0.1;
      return legal.find((a) => a.type === 'followUp' && a.follow === wantFollow) ?? legal[0]!;
    }

    case 'touchback': {
      const give = legal.filter((a): a is Extract<Action, { type: 'touchbackGive' }> => a.type === 'touchbackGive');
      if (give.length > 0) {
        let best = give[0]!;
        let bestScore = -Infinity;
        for (const a of give) {
          const pl = player(view, a.playerId);
          // Give to fastest, safest, Sure Hands / high-AG player!
          let s = pl.ma * 8 + (7 - pl.ag) * 10;
          if (hasSkill(pl, 'SureHands')) s += 20;
          if (hasSkill(pl, 'Block')) s += 10;
          if (hasSkill(pl, 'Dodge')) s += 12;
          if (pl.pos && isOnSideline(view.format, pl.pos)) s -= 15;
          if (pl.pos) s += progressOf(view.format, p.side, pl.pos) * 1.5;
          // Penalize players standing right next to enemies.
          if (pl.pos) {
            const adj = view.players.filter(
              (e) => e.side !== p.side && e.location === 'pitch' && e.pos && distance(e.pos, pl.pos!) === 1,
            ).length;
            s -= adj * 12;
          }
          if (s > bestScore) {
            bestScore = s;
            best = a;
          }
        }
        return best;
      }
      return legal[0]!;
    }
  }
}
