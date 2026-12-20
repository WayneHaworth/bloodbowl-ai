// Fast, rich Sevens board evaluator for Kip v3.

import {
  ballLoose,
  ballSquare,
  blockDiceCount,
  carrier,
  distance,
  effAv,
  effMa,
  hasSkill,
  hasTackleZone,
  isScoringSquare,
  markersOf,
  onPitchPlayers,
  other,
  type BotView,
  type Player,
  type Side,
} from '../../engine/index.ts';
import { dangerAt, enemyRoutes, type EnemyRoutes } from '../kit/danger.ts';
import { myDirectScoreProbNextTurn, oppScoreProbNextTurn } from './threat.ts';

export interface MatchContext {
  half: number;
  isHalf2: boolean;
  myTurnsLeft: number;
  oppTurnsLeft: number;
  scoreDiff: number;
  isLastTurnOfHalf: boolean;
  isFinalTurnOfHalf: boolean;
  leadingLate: boolean;
  trailingLate: boolean;
}

export function matchContext(view: BotView, mySide: Side): MatchContext {
  const oppSide = other(mySide);
  const f = view.format;
  const myTeam = view.teams[mySide];
  const oppTeam = view.teams[oppSide];
  const myTurnsLeft = Math.max(1, f.turnsPerHalf - myTeam.turn + 1);
  const oppTurnsLeft = Math.max(0, f.turnsPerHalf - oppTeam.turn - (oppTeam.skipNextTurn ? 1 : 0));
  const scoreDiff = myTeam.score - oppTeam.score;
  const isHalf2 = view.half >= 2;
  return {
    half: view.half,
    isHalf2,
    myTurnsLeft,
    oppTurnsLeft,
    scoreDiff,
    isLastTurnOfHalf: myTurnsLeft === 1,
    isFinalTurnOfHalf: myTurnsLeft === 1 && oppTurnsLeft === 0,
    leadingLate: isHalf2 && scoreDiff > 0,
    trailingLate: isHalf2 && scoreDiff < 0,
  };
}

export function progressX(view: BotView, side: Side, x: number): number {
  return side === 'home' ? x : view.format.length - 1 - x;
}

export function distToEndZone(view: BotView, side: Side, x: number): number {
  return side === 'home' ? view.format.length - 1 - x : x;
}

function playerValue(p: Player): number {
  let v = 44 + effMa(p) * 3.5 + (effAv(p) - 8) * 4;
  if (hasSkill(p, 'Block')) v += 16;
  if (hasSkill(p, 'Dodge')) v += 12;
  if (hasSkill(p, 'Tackle')) v += 9;
  if (hasSkill(p, 'SureHands')) v += 9;
  if (hasSkill(p, 'BreakTackle')) v += 7;
  return v;
}

/**
 * Fast approximate carrier knockdown risk, or exact dangerAt (with reusable cache).
 */
export function fastCarrierDanger(view: BotView, c: Player, exact = true, cache?: EnemyRoutes): number {
  if (!c.pos) return 0;
  if (exact) return dangerAt(view, c, c.pos, cache);
  const enemySide = other(c.side);
  const adj = markersOf(view, c.side, c.pos);
  let survive = 1;
  for (const e of adj) {
    const { dice, chooser } = blockDiceCount(view, e, c);
    const hasBlk = hasSkill(e, 'Block');
    const cBlk = hasSkill(c, 'Block');
    const cDodge = hasSkill(c, 'Dodge') && !hasSkill(e, 'Tackle');
    let singleKd = cDodge ? (cBlk ? 1 / 6 : 2 / 6) : (cBlk ? 2 / 6 : 3 / 6);
    if (!hasBlk && !cBlk) singleKd = cDodge ? 2 / 6 : 3 / 6;
    const kd = chooser === enemySide
      ? (dice >= 2 ? 1 - (1 - singleKd) * (1 - singleKd) : singleKd)
      : singleKd * singleKd;
    survive *= 1 - kd;
  }

  // Count cage corners around carrier to discount unobstructed enemy blitz paths.
  let cageCorners = 0;
  for (const ally of onPitchPlayers(view, c.side)) {
    if (ally.id === c.id || !hasTackleZone(ally) || !ally.pos) continue;
    if (Math.abs(ally.pos.x - c.pos.x) === 1 && Math.abs(ally.pos.y - c.pos.y) === 1) cageCorners++;
  }
  const cageDiscount = cageCorners >= 4 ? 0.35 : cageCorners === 3 ? 0.52 : cageCorners === 2 ? 0.72 : 1.0;

  let bestBlitz = 0;
  for (const e of onPitchPlayers(view, enemySide)) {
    if (!e.pos || e.stance === 'stunned') continue;
    const d = distance(e.pos, c.pos);
    if (d <= 1 && e.stance === 'standing') continue;
    const ma = effMa(e) - (e.stance === 'prone' ? 3 : 0);
    if (d - 1 <= ma + 2) {
      const m = markersOf(view, enemySide, e.pos).length;
      const dodgeFactor = m > 0 ? (hasSkill(e, 'Dodge') ? 0.85 : 0.56) : 1;
      const rushSteps = Math.max(0, d - ma);
      const rushFactor = Math.pow(5 / 6, rushSteps);
      const kd = hasSkill(e, 'Block') ? 0.48 : 0.34;
      bestBlitz = Math.max(bestBlitz, dodgeFactor * rushFactor * kd * cageDiscount);
    }
  }
  return 1 - survive * (1 - bestBlitz);
}

/**
 * Evaluate a board position from `mySide`'s perspective as an end-of-turn state.
 * Higher is better for `mySide`.
 */
export function evalBoard(view: BotView, mySide: Side, opts?: { exactDanger?: boolean; exactThreat?: boolean; enemyCache?: EnemyRoutes; oppThreatOverride?: number }): number {
  const oppSide = other(mySide);
  const f = view.format;
  const myTeam = view.teams[mySide];
  const oppTeam = view.teams[oppSide];
  const ctx = matchContext(view, mySide);
  const { myTurnsLeft, scoreDiff, isLastTurnOfHalf, isFinalTurnOfHalf, leadingLate, trailingLate } = ctx;

  let score = 0;

  // 1. Touchdown score (dominant term).
  score += scoreDiff * 10000;

  // Check immediate scoring square early.
  const cEarly = carrier(view);
  if (cEarly && cEarly.pos && cEarly.side === mySide && isScoringSquare(f, mySide, cEarly.pos)) {
    score += 10000;
    return score;
  }

  // On literally the final turn of the half (opponent has 0 turns left),
  // positional state does not matter: only scoring and Half 1 KO/CAS carry-over matter.
  if (isFinalTurnOfHalf) {
    if (!ctx.isHalf2) {
      for (const p of view.players) {
        const sign = p.side === mySide ? 1 : -1;
        const base = playerValue(p);
        if (p.location === 'ko') score -= sign * (base * 0.45);
        else if (p.location === 'cas') score -= sign * (base * 1.1);
      }
    }
    return score;
  }

  // 2. Re-rolls remaining (worth 0 on our last turn of the half since they reset).
  if (!isLastTurnOfHalf) {
    score += (myTeam.rerollsLeft * 36 + myTeam.driveRerolls * 20) - (oppTeam.rerollsLeft * 36 + oppTeam.driveRerolls * 20);
  }

  // 3. Material, stance, and pitch numbers.
  const myPitch = onPitchPlayers(view, mySide);
  const oppPitch = onPitchPlayers(view, oppSide);

  let myStanding = 0;
  let oppStanding = 0;
  for (const p of view.players) {
    const sign = p.side === mySide ? 1 : -1;
    const base = playerValue(p);
    if (p.location === 'pitch') {
      if (p.stance === 'standing') {
        score += sign * base;
        if (p.side === mySide) myStanding++;
        else oppStanding++;
      } else if (p.stance === 'prone') {
        score += sign * (base - 30);
      } else {
        score += sign * (base - 60);
      }
      if (p.veteran && !p.veteranUsed) score += sign * 12;
    } else if (p.location === 'ko') {
      score -= sign * (base * 1.05);
    } else if (p.location === 'cas') {
      score -= sign * (base * 1.65);
    }
  }
  score += (myStanding - oppStanding) * 24;

  // 4. Ball situation.
  const c = carrier(view);
  const bSq = ballSquare(view);

  if (c && c.pos) {
    if (c.side === mySide) {
      // === OFFENSE: WE HAVE THE BALL ===
      score += 290;
      const distEZ = distToEndZone(view, mySide, c.pos.x);
      const prog = progressX(view, mySide, c.pos.x);

      if (isScoringSquare(f, mySide, c.pos)) {
        score += 10000;
        return score;
      }

      let urgency = myTurnsLeft <= 2 ? 1.6 : myTurnsLeft === 3 ? 1.25 : 1.0;
      if (trailingLate) urgency *= 1.16;
      else if (leadingLate) urgency *= 0.94;

      // Forward progress toward end zone + continuous schedule-urgency slope (prevents cage paralysis!).
      score += prog * 28 * urgency;
      const ma = effMa(c);
      if (distEZ <= ma) {
        score += 240 * urgency;
      } else if (distEZ <= ma + 2) {
        score += 120 * urgency;
      } else if (myTurnsLeft === 1) {
        score -= 220;
      }
      const maxRemainingReach = (myTurnsLeft - 1) * ma;
      if (myTurnsLeft >= 2 && distEZ > maxRemainingReach) {
        score -= (distEZ - maxRemainingReach) * 52;
      }

      // Carrier safety: protect ball against sacks & steals while still driving downfield.
      const exact = opts?.exactDanger ?? false;
      const danger = fastCarrierDanger(view, c, exact, opts?.enemyCache);
      let dangerWeight = myTurnsLeft <= 2 ? 290 : 395;
      if (leadingLate) dangerWeight *= 1.12;
      score -= danger * dangerWeight;
      if (danger > 0.42) score -= (danger - 0.42) * 280;

      // Exact next-turn direct scoring probability (only computed when within MA + 2 and exactThreat).
      if (opts?.exactThreat && myTurnsLeft >= 2 && distEZ <= ma + 2) {
        const pMyScore = myDirectScoreProbNextTurn(view, mySide);
        score += (1 - danger) * pMyScore * 260 * urgency;
      }

      // Sideline penalty (crowd-surf vulnerability).
      const edgeDist = Math.min(c.pos.y, f.width - 1 - c.pos.y);
      if (edgeDist === 0) score -= 130;
      else if (edgeDist === 1) score -= 30;

      // Direct markers on our carrier.
      const cMarkers = markersOf(view, mySide, c.pos).length;
      score -= cMarkers * 64;

      // Cage corners, bodyguards, and forward scoring receivers!
      let diagCorners = 0;
      let orthoGuards = 0;
      let forwardThreats = 0;
      const dir = mySide === 'home' ? 1 : -1;
      for (const ally of myPitch) {
        if (ally.id === c.id || !hasTackleZone(ally) || !ally.pos) continue;
        const dx = ally.pos.x - c.pos.x;
        const dy = ally.pos.y - c.pos.y;
        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        if (ax === 1 && ay === 1) diagCorners++;
        else if ((ax === 1 && ay === 0) || (ax === 0 && ay === 1)) orthoGuards++;

        const aDistEZ = distToEndZone(view, mySide, ally.pos.x);
        const aMarked = markersOf(view, mySide, ally.pos).length;
        if (dx * dir >= 1 && aDistEZ <= effMa(ally) && aMarked === 0) {
          forwardThreats++;
          const inPassRange = distance(c.pos, ally.pos) <= 9;
          score += (inPassRange ? 68 : 38) + (hasSkill(ally, 'Catch') || hasSkill(ally, 'Dodge') ? 22 : 0);
        } else if (dx * dir >= 1 && dx * dir <= 5 && ay <= 3) {
          score += 18;
        }
      }
      // Scale cage reward by pitch progress: don't turtle in our own end zone!
      const cageUnit = prog < 5 ? 16 : prog < 8 ? 30 : 44;
      score += Math.min(diagCorners, 4) * cageUnit + Math.min(orthoGuards, 2) * Math.round(cageUnit * 0.42);
      if (forwardThreats > 2) score -= (forwardThreats - 2) * 18;

      // Bulletproof Half-2 clock stall: when tied or ahead with >=2 opp turns left,
      // standing 1 step from EZ with literally 0.0% blitz danger denies the opponent a comeback drive!
      if (ctx.isHalf2 && scoreDiff >= 0 && myTurnsLeft >= 2 && ctx.oppTurnsLeft >= 2 && distEZ === 1 && cMarkers === 0 && exact && danger < 0.001) {
        score += 20350;
      } else if (distEZ <= 2 && danger < 0.08 && cMarkers === 0 && myTurnsLeft >= 2 && scoreDiff >= 0) {
        score += 40;
      }
    } else {
      // === DEFENSE: OPPONENT HAS THE BALL ===
      score -= 290;
      const oppDistEZ = distToEndZone(view, oppSide, c.pos.x);
      const oppProg = progressX(view, oppSide, c.pos.x);
      score -= oppProg * 26;

      const oppMa = effMa(c);
      const oppMarkers = markersOf(view, oppSide, c.pos);

      // Defensive lane coverage between enemy carrier and our end zone!
      const oppDir = oppSide === 'home' ? 1 : -1;
      const coveredY = new Set<number>();
      let screeners = 0;
      let blitzersInRange = 0;
      for (const def of myPitch) {
        if (!hasTackleZone(def) || !def.pos) continue;
        const ahead = (def.pos.x - c.pos.x) * oppDir;
        const lat = Math.abs(def.pos.y - c.pos.y);
        if (ahead >= 1 && ahead <= Math.min(7, oppDistEZ)) {
          if (lat <= 3) {
            screeners++;
            const defMarked = markersOf(view, mySide, def.pos).length;
            if (defMarked === 0 && ahead >= 2 && ahead <= 4 && lat <= 2) score += 38;
            else score += 16;
          }
          for (let dy = -1; dy <= 1; dy++) {
            const yy = def.pos.y + dy;
            if (yy >= 0 && yy < f.width) coveredY.add(yy);
          }
        }
        if (distance(def.pos, c.pos) <= effMa(def) + 1) blitzersInRange++;
      }

      let lanesCovered = 0;
      let totalLanes = 0;
      for (let yy = Math.max(0, c.pos.y - 2); yy <= Math.min(f.width - 1, c.pos.y + 2); yy++) {
        totalLanes++;
        if (coveredY.has(yy)) lanesCovered++;
      }
      const laneRatio = totalLanes > 0 ? lanesCovered / totalLanes : 0;
      score += lanesCovered * 24;

      // Check if enemy carrier's 3 immediate forward squares are uncovered by our TZs!
      let fwdCovered = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = c.pos.y + dy;
        const nx = c.pos.x + oppDir;
        if (ny >= 0 && ny < f.width && nx >= 0 && nx < f.length) {
          if (markersOf(view, oppSide, { x: nx, y: ny }).length > 0) fwdCovered++;
        }
      }
      // Exact Level-4 next-turn opponent scoring probability (direct run, handoff, pass)!
      const defLeakMult = leadingLate ? 1.16 : 1.0;
      if (opts?.exactThreat) {
        const pOppScore = opts.oppThreatOverride !== undefined ? opts.oppThreatOverride : oppScoreProbNextTurn(view, mySide);
        score -= pOppScore * 1150 * defLeakMult;
      }

      // Residual lane-leak gradient (stronger when exactThreat is off at deep plies).
      const leakBase = opts?.exactThreat ? 180 : 580;
      const leakRushBase = opts?.exactThreat ? 95 : 300;
      if (oppDistEZ <= oppMa) {
        const leakFactor = (oppMarkers.length === 0 ? 1.0 : 0.42) * (1.25 - 0.55 * laneRatio) * (fwdCovered === 0 ? 1.2 : 1.0);
        score -= leakBase * leakFactor * defLeakMult;
      } else if (oppDistEZ <= oppMa + 2) {
        const leakFactor = (oppMarkers.length === 0 ? 1.0 : 0.42) * (1.25 - 0.55 * laneRatio) * (fwdCovered === 0 ? 1.15 : 1.0);
        score -= leakRushBase * leakFactor * defLeakMult;
      }

      // Reward marking the enemy ball carrier!
      score += Math.min(oppMarkers.length, 3) * 78;
      for (const m of oppMarkers) {
        if (hasSkill(m, 'Block')) score += 18;
        if (hasSkill(m, 'Tackle') && hasSkill(c, 'Dodge')) score += 34;
      }

      // Push enemy carrier to sideline!
      const edgeDist = Math.min(c.pos.y, f.width - 1 - c.pos.y);
      if (edgeDist === 0) score += 65;
      else if (edgeDist === 1) score += 18;

      if (screeners === 0 && oppDistEZ <= oppMa + 5) score -= 180;
      score += Math.min(blitzersInRange, 3) * 18;



      // Heavy penalty for unmarked enemy receivers in scoring range (including 2-rush reach MA+2!).
      const maxPassReach = Math.max(11, oppMa + 9);
      for (const e of oppPitch) {
        if (e.id === c.id || !hasTackleZone(e) || !e.pos) continue;
        const eDistEZ = distToEndZone(view, oppSide, e.pos.x);
        const eMa = effMa(e);
        const distFromCarrier = distance(e.pos, c.pos);
        if (eDistEZ <= eMa + 2 && distFromCarrier <= maxPassReach) {
          const eMarks = markersOf(view, oppSide, e.pos).length;
          const isEasyScore = eDistEZ <= eMa + 1;
          if (eMarks === 0) {
            const elite = hasSkill(e, 'Catch') || hasSkill(e, 'Dodge');
            score -= (isEasyScore ? (elite ? 95 : 70) : (elite ? 75 : 55)) * defLeakMult;
          } else if (eMarks === 1 && hasSkill(e, 'Dodge')) {
            const hasTackleMarker = markersOf(view, oppSide, e.pos).some((m) => hasSkill(m, 'Tackle'));
            if (!hasTackleMarker) score -= 25 * defLeakMult;
          }
        }
      }
    }
  } else if (ballLoose(view) && bSq) {
    // === LOOSE BALL ===
    if (opts?.exactThreat) {
      const pOppLoose = oppScoreProbNextTurn(view, mySide);
      if (pOppLoose > 0) score -= pOppLoose * 680 * (leadingLate ? 1.16 : 1.0);
    }
    const myTzOnBall = markersOf(view, oppSide, bSq).length;
    const oppTzOnBall = markersOf(view, mySide, bSq).length;
    score += (myTzOnBall - oppTzOnBall) * 42;

    let myBest = 99;
    let oppBest = 99;
    for (const p of myPitch) {
      if (!p.pos || p.stance === 'stunned') continue;
      const d = distance(p.pos, bSq) + (p.stance === 'prone' ? 3 : 0);
      if (d < myBest) myBest = d;
    }
    for (const e of oppPitch) {
      if (!e.pos || e.stance === 'stunned') continue;
      const d = distance(e.pos, bSq) + (e.stance === 'prone' ? 3 : 0);
      if (d < oppBest) oppBest = d;
    }
    score += (oppBest - myBest) * 24;
    score += (progressX(view, mySide, bSq.x) - f.length / 2) * 5;
  }

  // 5. Contact & free-block exposure.
  for (const p of myPitch) {
    if (!p.pos || !hasTackleZone(p)) continue;
    if (c && c.id === p.id) continue;
    const adjEnemies = markersOf(view, mySide, p.pos);
    if (adjEnemies.length === 0) continue;

    const markingCarrier = c && c.side === oppSide && c.pos && distance(p.pos, c.pos) === 1;
    const markingBall = ballLoose(view) && bSq && distance(p.pos, bSq) === 1;
    const markingReceiver = c && c.side === oppSide && adjEnemies.some(
      (e) => e.id !== c.id && e.pos && distToEndZone(view, oppSide, e.pos.x) <= effMa(e) + 2,
    );
    if (markingCarrier || markingBall || markingReceiver) continue;

    let worstDice = 0;
    for (const e of adjEnemies) {
      const { dice, chooser } = blockDiceCount(view, e, p);
      if (chooser === oppSide && dice > worstDice) worstDice = dice;
    }
    const fragile = !hasSkill(p, 'Block');
    if (worstDice >= 2) {
      score -= fragile ? 38 : 18;
    } else if (worstDice === 1 && fragile && effAv(p) <= 8) {
      score -= 22;
    }
    if ((p.pos.y === 0 || p.pos.y === f.width - 1) && adjEnemies.length > 0) {
      score -= 42;
    }
  }

  // 6. Mild central positioning bonus.
  for (const p of myPitch) {
    if (!p.pos || !hasTackleZone(p)) continue;
    const centerDist = Math.abs(p.pos.y - Math.floor(f.width / 2));
    score -= centerDist * 0.7;
  }

  return score;
}

export function carrierEnemyCache(view: BotView, mySide: Side): EnemyRoutes | undefined {
  const c = carrier(view);
  if (c && c.side === mySide && c.pos) {
    return enemyRoutes(view, c);
  }
  return undefined;
}
