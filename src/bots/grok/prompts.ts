// Context-aware prompt decisions: block dice, push squares, follow-ups, re-rolls, touchbacks.

import {
  blockDiceCount,
  blockOdds,
  blockOutcome,
  ballSquare,
  carrier,
  distance,
  effAv,
  effMa,
  hasSkill,
  isScoringSquare,
  markersOf,
  onPitch,
  onPitchPlayers,
  other,
  player,
  playerAt,
  sameSquare,
  type Action,
  type BotView,
  type Player,
  type Side,
  type Square,
} from '../../engine/index.ts';
import { dangerAt, scratchBoard } from '../kit/danger.ts';

function isEdge(view: BotView, s: Square): boolean {
  return s.y === 0 || s.y === view.format.width - 1 || s.x === 0 || s.x === view.format.length - 1;
}

function progressX(view: BotView, side: Side, x: number): number {
  return side === 'home' ? x : view.format.length - 1 - x;
}

/** Choose the best block die from prompt.dice. */
function chooseBlockDie(view: BotView, legal: readonly Action[]): Action {
  const prompt = view.prompt!;
  if (prompt.kind !== 'blockDie') return legal[0]!;
  const attacker = player(view, prompt.attackerId);
  const target = player(view, prompt.targetId);
  const mySide = prompt.side;
  const iAmAttacker = attacker.side === mySide;
  const targetIsCarrier = view.ball.carrier === target.id;
  const attackerIsCarrier = view.ball.carrier === attacker.id;
  const turnsLeft = view.format.turnsPerHalf - view.teams[mySide].turn + 1;
  const desperateDefense = !iAmAttacker ? false : targetIsCarrier && turnsLeft <= 1;

  // Check if pushing target could crowd-surf them (target on sideline).
  const canSurf = target.pos !== null && isEdge(view, target.pos);

  let bestAct = legal[0]!;
  let bestVal = -Infinity;

  for (const act of legal) {
    if (act.type !== 'blockDie') continue;
    const face = prompt.dice[act.index]!;
    const out = blockOutcome(attacker, target, face);

    // Score from attacker's perspective first.
    let atkVal = 0;
    if (out.defenderDown && !out.attackerDown) {
      atkVal = 100;
      if (targetIsCarrier) atkVal += 80;
      if (out.pushed && canSurf) atkVal += 40;
      if (out.pushed) atkVal += 5; // POW slightly better than Both Down w/ Block because of push option
    } else if (out.pushed && !out.attackerDown) {
      atkVal = 40;
      if (canSurf) atkVal += 70; // Crowd surf on a push!
      if (targetIsCarrier) atkVal += 10;
    } else if (!out.attackerDown && !out.defenderDown) {
      // Standoff (both have Block on Both Down)
      atkVal = 25;
    } else if (out.defenderDown && out.attackerDown) {
      // Both Down (neither has Block -> turnover, but target also goes down!)
      atkVal = -60;
      if (targetIsCarrier) {
        // Taking down enemy carrier on a desperate blitz can save a TD!
        atkVal = desperateDefense ? 55 : -10;
      }
      if (attackerIsCarrier) atkVal -= 80;
    } else {
      // Attacker Down (pure turnover)
      atkVal = -120;
      if (attackerIsCarrier) atkVal -= 80;
    }

    const myVal = iAmAttacker ? atkVal : -atkVal;
    if (myVal > bestVal) {
      bestVal = myVal;
      bestAct = act;
    }
  }
  return bestAct;
}

/** Choose push destination square. */
function choosePush(view: BotView, legal: readonly Action[]): Action {
  const prompt = view.prompt!;
  if (prompt.kind !== 'push') return legal[0]!;
  const mySide = prompt.side;
  const victim = player(view, prompt.playerId);
  const f = view.format;
  const isEnemy = victim.side !== mySide;
  const bSq = ballSquare(view);
  const myCarrier = carrier(view);
  const isMyCarrier = myCarrier?.side === mySide;

  let bestAct = legal[0]!;
  let bestVal = -Infinity;

  for (const act of legal) {
    if (act.type !== 'push') continue;
    const s = act.square;
    let val = 0;

    if (!onPitch(f, s)) {
      // Crowd surf!
      val = isEnemy ? 500 : -500;
      if (view.ball.carrier === victim.id) val += isEnemy ? 200 : -200;
    } else if (isEnemy) {
      // Prefer pushing enemy toward sidelines (future crowd surf).
      const edgeDist = Math.min(s.y, f.width - 1 - s.y);
      if (edgeDist === 0) val += 30;
      else if (edgeDist === 1) val += 10;

      // Push enemy away from our carrier or loose ball.
      if (myCarrier?.pos && isMyCarrier) {
        val += distance(s, myCarrier.pos) * 14;
      } else if (bSq) {
        if (view.ball.carrier === victim.id) {
          // Enemy carrier: push backward toward their own end zone and into our tackle zones!
          val += progressX(view, mySide, s.x) * 8;
          val += markersOf(view, victim.side, s).length * 18;
        } else {
          val += distance(s, bSq) * 10;
        }
      }

      // Push into our tackle zones (to keep them pinned or enable follow-up blocks).
      val += markersOf(view, victim.side, s).length * 5;

      // Avoid pushing onto a loose ball unless it bounces favorably.
      if (view.ball.carrier === null && view.ball.pos && sameSquare(s, view.ball.pos)) {
        val -= 8;
      }

      // Chain push onto another enemy is slightly good; onto our own player is risky.
      const occ = playerAt(view, s);
      if (occ) {
        val += occ.side !== mySide ? 6 : -12;
      }
    } else {
      // Pushing our own player (rare chain push): keep on pitch, toward target end zone, away from enemy TZs.
      val -= markersOf(view, mySide, s).length * 15;
      val += progressX(view, mySide, s.x) * 5;
    }

    if (val > bestVal) {
      bestVal = val;
      bestAct = act;
    }
  }
  return bestAct;
}

/** Decide whether to follow up into the vacated square. */
function chooseFollowUp(view: BotView, legal: readonly Action[]): Action {
  const prompt = view.prompt!;
  if (prompt.kind !== 'followUp') return legal[0]!;
  const mySide = prompt.side;
  const p = player(view, prompt.playerId);
  const to = prompt.square;
  const from = p.pos;
  const yes = legal.find((a) => a.type === 'followUp' && a.follow)!;
  const no = legal.find((a) => a.type === 'followUp' && !a.follow)!;
  if (!from) return no;

  const isCarrier = view.ball.carrier === p.id;
  const bSq = ballSquare(view);
  const curMarkers = markersOf(view, mySide, from).length;
  const nextMarkers = markersOf(view, mySide, to).length;

  // Never follow up onto a loose ball accidentally (causes bounce!).
  if (view.ball.carrier === null && view.ball.pos && sameSquare(to, view.ball.pos)) {
    return no;
  }

  // If we are the ball carrier:
  if (isCarrier) {
    if (isScoringSquare(view.format, mySide, to)) return yes;
    // Compare safety and forward progress.
    const dCur = dangerAt(view, p, from);
    const scratch = scratchBoard(view);
    const ps = scratch.players.find((q) => q.id === p.id)!;
    ps.pos = to;
    const dNext = dangerAt(scratch, ps, to);
    const progGain = progressX(view, mySide, to.x) - progressX(view, mySide, from.x);
    const edgePen = (to.y === 0 || to.y === view.format.width - 1) ? 0.18 : 0;
    const score = progGain * 0.06 + (dCur - dNext) - edgePen;
    return score > 0.02 ? yes : no;
  }

  // Non-carrier:
  let score = 0;

  // If enemy carrier is adjacent to 'to', following up marks them!
  const c = carrier(view);
  if (c && c.side !== mySide && c.pos) {
    const distCur = distance(from, c.pos);
    const distNext = distance(to, c.pos);
    if (distNext === 1 && distCur > 1) score += 45;
    if (distCur === 1 && distNext > 1) score -= 45;
  }

  // If ball is loose and adjacent to 'to', follow up to put TZ on it.
  if (view.ball.carrier === null && bSq) {
    const distCur = distance(from, bSq);
    const distNext = distance(to, bSq);
    if (distNext === 1 && distCur > 1) score += 28;
    if (distCur === 1 && distNext > 1) score -= 28;
  }

  // If our carrier is nearby, prefer staying closer to cage/protect them.
  if (c && c.side === mySide && c.pos) {
    const distCur = distance(from, c.pos);
    const distNext = distance(to, c.pos);
    if (distNext <= 1 && distCur > 1) score += 18;
    if (distCur <= 1 && distNext > 1) score -= 12;
  }

  // Avoid stepping into a free 2-die counter-block next turn (especially AV8 Catcher / non-Block)!
  const hasBlock = hasSkill(p, 'Block');
  const fragile = !hasBlock && effAv(p) <= 8;
  const markDiff = nextMarkers - curMarkers;
  score -= markDiff * (hasBlock ? 6 : fragile ? 24 : 15);
  if (nextMarkers >= 2 && !hasBlock) score -= 24;
  if (fragile && nextMarkers >= 1) score -= 18;

  // Avoid stepping onto the sideline where we can be surfed!
  const onEdgeNext = to.y === 0 || to.y === view.format.width - 1;
  const onEdgeCur = from.y === 0 || from.y === view.format.width - 1;
  if (onEdgeNext && !onEdgeCur && nextMarkers > 0) score -= 25;

  // Mild forward progress bonus when unmarked.
  if (nextMarkers === 0) {
    score += (progressX(view, mySide, to.x) - progressX(view, mySide, from.x)) * 5;
  }

  return score > 0 ? yes : no;
}

/** Decide whether to spend a re-roll on a failed roll or block. */
function chooseReroll(view: BotView, legal: readonly Action[]): Action {
  const prompt = view.prompt!;
  const none = legal.find((a) => a.type === 'reroll' && a.source === 'none')!;
  const skill = legal.find((a) => a.type === 'reroll' && a.source === 'skill');
  // Free skill re-rolls (SureHands, Dodge, Catch, Pass) are ALWAYS worth using!
  if (skill) return skill;

  const teamAct = legal.find((a) => a.type === 'reroll' && a.source === 'team');
  const vetAct = legal.find((a) => a.type === 'reroll' && a.source === 'veteran');
  const mySide = prompt.side;
  const team = view.teams[mySide];
  const turnsLeft = view.format.turnsPerHalf - team.turn + 1;
  const hasDriveRR = team.driveRerolls > 0;
  // Prefer drive re-roll (via team) if available, otherwise veteran before team (since veteran is narrower).
  const pickRR = (): Action => {
    if (hasDriveRR && teamAct) return teamAct;
    if (vetAct) return vetAct;
    return teamAct ?? none;
  };

  // Count how many standing unactivated teammates remain (higher = turnover hurts more).
  const remainingActive = onPitchPlayers(view, mySide).filter(
    (q) => !q.activated && q.stance !== 'stunned',
  ).length;
  const totalRerolls = team.rerollsLeft + team.driveRerolls;

  if (prompt.kind === 'blockReroll') {
    const attacker = player(view, prompt.attackerId);
    const target = player(view, prompt.targetId);
    const { dice, chooser } = blockDiceCount(view, attacker, target);
    const iChoose = chooser === mySide;
    const outcomes = prompt.dice.map((f) => blockOutcome(attacker, target, f));
    const best = iChoose
      ? outcomes.reduce((a, b) => (blockRank(b) > blockRank(a) ? b : a))
      : outcomes.reduce((a, b) => (blockRank(b) < blockRank(a) ? b : a));

    const isTurnover = best.attackerDown;
    const targetIsCarrier = view.ball.carrier === target.id;
    const attackerIsCarrier = view.ball.carrier === attacker.id;
    const odds = blockOdds(view, attacker, target, false);
    const safeChance = 1 - odds.attackerDown - odds.bothDown;

    if (isTurnover) {
      // Never re-roll an uphill 2-die against unless super desperate.
      if (!iChoose && dice >= 2 && !attackerIsCarrier && !targetIsCarrier) return none;
      // Always re-roll if our carrier is about to fall over!
      if (attackerIsCarrier) return pickRR();
      // Always re-roll if we have drive rerolls or if we have >=2 players left or ball is loose.
      if (hasDriveRR || view.ball.carrier === null || remainingActive >= 2) {
        return safeChance >= 0.45 ? pickRR() : none;
      }
      // Late in turn with 0-1 players left: re-roll on 2-die blocks or late in half.
      if (dice >= 2 && iChoose) return pickRR();
      if (turnsLeft <= 2 && safeChance >= 0.5) return pickRR();
      // Save our last team re-roll on a 1-die end-of-turn block early in the half if carrier is safe.
      const c = carrier(view);
      if (c && c.side === mySide && c.pos && dangerAt(view, c, c.pos) < 0.25 && totalRerolls <= 1 && turnsLeft >= 4) {
        return none;
      }
      return safeChance >= 0.6 ? pickRR() : none;
    }

    // Not a turnover (push or standoff): only re-roll if target is the ball carrier
    // and knocking them down is critical (especially on 2-die block!).
    if (targetIsCarrier && iChoose && dice >= 2) {
      const enemyNearEZ = target.pos !== null && progressX(view, other(mySide), target.pos.x) >= view.format.length - 8;
      if (enemyNearEZ || turnsLeft <= 2 || hasDriveRR) {
        // Re-roll push on carrier if we have high knockdown chance (>= 55%).
        if (odds.defenderDown >= 0.5) return pickRR();
      }
    }
    return none;
  }

  if (prompt.kind === 'reroll') {
    const p = player(view, prompt.playerId);
    const roll = prompt.roll;
    const isCarrier = view.ball.carrier === p.id;

    // Scoring rush or dodge into end zone: ALWAYS re-roll!
    if (isCarrier && p.pos) {
      const distEZ = mySide === 'home' ? view.format.length - 1 - p.pos.x : p.pos.x;
      if (distEZ <= 2) return pickRR();
    }

    // Pick-up / Secure the ball: very high value because failing drops ball + turnover!
    if (roll === 'secure' || roll === 'pickup') {
      const markers = p.pos ? markersOf(view, mySide, p.pos).length : 0;
      // Don't burn a precious re-roll on a 5+/6+ pickup in heavy TZs unless last turn or drive RR.
      if (roll === 'pickup' && markers >= 2 && !hasDriveRR && turnsLeft > 1) return none;
      return pickRR();
    }

    // Last turn of half: unused re-rolls expire, so burn on any meaningful roll!
    if (turnsLeft <= 1 && roll !== 'standup') {
      return pickRR();
    }

    // Pass / Catch: re-roll if scoring threat or late half or drive RR.
    if (roll === 'catch' || roll === 'pass') {
      if (hasDriveRR || turnsLeft <= 2 || remainingActive >= 2) return pickRR();
      const nearEZ = p.pos !== null && progressX(view, mySide, p.pos.x) >= view.format.length - 5;
      if (nearEZ) return pickRR();
      return totalRerolls >= 2 ? pickRR() : none;
    }

    // Carrier dodge or rush: high value!
    if (isCarrier && (roll === 'dodge' || roll === 'rush')) {
      return pickRR();
    }

    // Non-carrier rush or dodge:
    if (roll === 'rush' || roll === 'dodge') {
      // If ball is loose or many players still haven't moved, saving turnover is huge.
      if (hasDriveRR || view.ball.carrier === null || remainingActive >= 3) return pickRR();
      // If this player is blitzing the enemy carrier, save the blitz!
      if (view.activation?.kind === 'blitz' && view.activation.blitzTarget === view.ball.carrier) {
        return pickRR();
      }
      if (turnsLeft <= 1) return pickRR();
      // Otherwise save our precious team re-roll on a low-impact late-turn dodge/rush.
      return none;
    }

    if (roll === 'standup') {
      return hasDriveRR ? pickRR() : none;
    }
  }

  return none;
}

function blockRank(o: { attackerDown: boolean; defenderDown: boolean; pushed: boolean }): number {
  if (o.defenderDown && !o.attackerDown) return 5;
  if (o.pushed && !o.attackerDown) return 3;
  if (!o.attackerDown && !o.defenderDown) return 2;
  if (o.defenderDown) return 1;
  return 0;
}

/** Choose who gets the ball on a touchback. */
function chooseTouchback(view: BotView, legal: readonly Action[]): Action {
  const mySide = view.prompt!.side;
  let bestAct = legal[0]!;
  let bestVal = -Infinity;

  for (const act of legal) {
    if (act.type === 'touchbackGive') {
      const p = player(view, act.playerId);
      let val = effMa(p) * 12 + effAv(p) * 2;
      if (hasSkill(p, 'Dodge')) val += 18;
      if (hasSkill(p, 'Block')) val += 15;
      if (hasSkill(p, 'SureHands')) val += 10;
      if (p.pos) {
        val += progressX(view, mySide, p.pos.x) * 3;
        val -= markersOf(view, mySide, p.pos).length * 20;
        const edgeDist = Math.min(p.pos.y, view.format.width - 1 - p.pos.y);
        if (edgeDist === 0) val -= 15;
      }
      if (val > bestVal) {
        bestVal = val;
        bestAct = act;
      }
    } else if (act.type === 'touchbackPlace') {
      const val = progressX(view, mySide, act.square.x) * 3 - Math.abs(act.square.y - Math.floor(view.format.width / 2));
      if (val > bestVal) {
        bestVal = val;
        bestAct = act;
      }
    }
  }
  return bestAct;
}

export function choosePromptAction(view: BotView, legal: readonly Action[]): Action {
  const prompt = view.prompt;
  if (!prompt) return legal[0]!;
  switch (prompt.kind) {
    case 'blockDie':
      return chooseBlockDie(view, legal);
    case 'push':
      return choosePush(view, legal);
    case 'followUp':
      return chooseFollowUp(view, legal);
    case 'reroll':
    case 'blockReroll':
      return chooseReroll(view, legal);
    case 'touchback':
      return chooseTouchback(view, legal);
  }
}
