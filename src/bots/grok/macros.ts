// Whole-player macro-action generator and fast scratch-board simulation for Kip v2.

import {
  ballLoose,
  ballSquare,
  blockDiceCount,
  blockOdds,
  carrier,
  catchChance,
  distance,
  dodgeMod,
  effAv,
  effMa,
  hasSkill,
  hasTackleZone,
  isScoringSquare,
  knockdownOdds,
  markersOf,
  neighbours,
  onPitch,
  onPitchPlayers,
  other,
  passCompletion,
  passRange,
  pickupMod,
  player,
  playerAt,
  pushSquares,
  rerollsFor,
  sameSquare,
  sequenceChance,
  type BotView,
  type Player,
  type RollStep,
  type Side,
  type Square,
} from '../../engine/index.ts';
import { scratchBoard } from '../kit/danger.ts';
import { routes, type Route } from '../kit/pathfind.ts';
import { distToEndZone, fastCarrierDanger, progressX } from './eval.ts';

export type MacroKind = 'move' | 'secure' | 'block' | 'blitz' | 'handoff' | 'pass' | 'endTurn';

export interface Macro {
  kind: MacroKind;
  playerId: string;
  path: Square[];
  targetId?: string | undefined;
  targetSquare?: Square | undefined;
  followUp?: boolean | undefined;
  postPath?: Square[] | undefined;
  pOk: number;
  pAlt: number;
  pFail: number;
  /** Small EV penalty if this macro relies on burning a team re-roll. */
  rrCost: number;
  /** Extra expected value on okState (e.g. exact Sevens KO/CAS injury EV). */
  okBonus?: number | undefined;
  okState: BotView;
  altState?: BotView | undefined;
  failState?: BotView | undefined;
  hint: number;
  label: string;
}

const key = (s: Square): string => `${s.x},${s.y}`;

function cloneView(view: BotView): BotView {
  return {
    ...view,
    teams: {
      home: { ...view.teams.home },
      away: { ...view.teams.away },
    },
    ball: {
      pos: view.ball.pos ? { ...view.ball.pos } : null,
      carrier: view.ball.carrier,
    },
    players: view.players.map((q) => ({ ...q, pos: q.pos ? { ...q.pos } : null })),
    activation: null,
    prompt: null,
  };
}

function canCrowdSurf(view: BotView, pusherSq: Square, victimSq: Square): boolean {
  const f = view.format;
  const opts = pushSquares(pusherSq, victimSq);
  const onP = opts.filter((s) => onPitch(f, s));
  if (onP.length === opts.length) return false;
  return onP.every((s) => playerAt(view, s) !== undefined);
}

function routeRolls(view: BotView, p: Player, path: readonly Square[], maLeft: number): RollStep[] {
  const rolls: RollStep[] = [];
  if (!p.pos || path.length === 0) return rolls;
  let cur = p.pos;
  for (let i = 0; i < path.length; i++) {
    const next = path[i]!;
    if (i + 1 > maLeft) rolls.push({ kind: 'rush', mod: 0 });
    const markers = markersOf(view, p.side, cur);
    if (markers.length > 0) {
      const tackle = markers.some((m) => hasSkill(m, 'Tackle'));
      rolls.push({ kind: 'dodge', mod: dodgeMod(view, p, next), tackleNegated: tackle });
    }
    cur = next;
  }
  return rolls;
}

function isSecureLegal(view: BotView, side: Side): boolean {
  const team = view.teams[side];
  if (team.secureUsed || !ballLoose(view) || !view.ball.pos) return false;
  if (!onPitch(view.format, view.ball.pos)) return false;
  const bPos = view.ball.pos;
  return !onPitchPlayers(view, other(side)).some(
    (q) => q.stance === 'standing' && q.pos && distance(q.pos, bPos) <= 2,
  );
}

/**
 * Compute effective success probability and expected re-roll cost for a roll sequence.
 * If we have a team re-roll available, important plays (scoring, pickup, carrier move)
 * can count on it, paying `expectedRRUsed * 35` as `rrCost`.
 */
function effectiveChance(
  view: BotView,
  p: Player,
  rolls: readonly RollStep[],
  allowTeamRR: boolean,
): { chance: number; rrCost: number } {
  if (rolls.length === 0) return { chance: 1, rrCost: 0 };
  const rrObj = rerollsFor(view, p);
  const bare = sequenceChance(p, rolls, { ...rrObj, team: 0 });
  if (!allowTeamRR || rrObj.team <= 0) return { chance: bare, rrCost: 0 };
  const with1 = sequenceChance(p, rolls, { ...rrObj, team: 1 });
  const gain = Math.max(0, with1 - bare);
  // Expected probability of burning the team reroll is roughly (1 - bare).
  const hasDrive = view.teams[p.side].driveRerolls > 0;
  const isLastTurn = view.format.turnsPerHalf - view.teams[p.side].turn + 1 <= 1;
  const rrUnitCost = isLastTurn ? 0 : hasDrive ? 18 : 34;
  return { chance: with1, rrCost: gain > 1e-4 ? (1 - bare) * rrUnitCost : 0 };
}

function makeMoveMacro(
  view: BotView,
  p: Player,
  path: Square[],
  chance: number,
  rrCost: number,
  picksUp: boolean,
  isSecure: boolean,
  hint: number,
  label: string,
): Macro {
  const mySide = p.side;
  const dest = path.length > 0 ? path[path.length - 1]! : p.pos!;
  const ok = cloneView(view);
  const pOk = player(ok, p.id);
  pOk.activated = true;
  pOk.stance = 'standing';
  pOk.pos = dest;
  if (isSecure) ok.teams[mySide].secureUsed = true;
  if (picksUp) ok.ball = { pos: null, carrier: p.id };
  if (ok.ball.carrier === p.id && isScoringSquare(ok.format, mySide, dest)) {
    ok.teams[mySide].score += 1;
  }

  let failState: BotView | undefined;
  const pFail = Math.max(0, 1 - chance);
  if (pFail > 1e-6) {
    failState = cloneView(view);
    const pF = player(failState, p.id);
    pF.activated = true;
    pF.stance = 'prone';
    const failSq = picksUp && view.ball.pos ? view.ball.pos : dest;
    pF.pos = failSq;
    if (failState.ball.carrier === p.id || picksUp) {
      failState.ball = { pos: failSq, carrier: null };
    }
    failState.turnover = true;
  }

  return {
    kind: isSecure ? 'secure' : 'move',
    playerId: p.id,
    path,
    pOk: Math.min(1, chance),
    pAlt: 0,
    pFail,
    rrCost,
    okState: ok,
    failState,
    hint,
    label,
  };
}

function makeBlockOrBlitzMacro(
  view: BotView,
  p: Player,
  target: Player,
  kind: 'block' | 'blitz',
  path: Square[],
  routeChance: number,
  routeRrCost: number,
  postPath: Square[] = [],
  postChance = 1,
): Macro | null {
  if (!p.pos || !target.pos) return null;
  const mySide = p.side;
  const attackSq = path.length > 0 ? path[path.length - 1]! : p.pos;

  const sim = cloneView(view);
  const pSim = player(sim, p.id);
  pSim.stance = 'standing';
  pSim.pos = attackSq;
  const tSim = player(sim, target.id);

  const hasTeamRR = sim.teams[mySide].rerollsLeft + sim.teams[mySide].driveRerolls > 0;
  const bare = blockOdds(sim, pSim, tSim, false);
  const targetIsCarrier = view.ball.carrier === target.id;

  const surf = canCrowdSurf(sim, attackSq, target.pos);
  const myC = carrier(view);
  const marksMyCarrier = myC && myC.side === mySide && myC.pos && distance(target.pos, myC.pos) === 1;
  // Skip terrible uphill blocks unless target is the ball carrier.
  if (bare.chooser !== mySide && !targetIsCarrier) return null;
  // Skip reckless 1-die blocks by non-Block players (33% turnover!) unless high-leverage target.
  if (bare.dice === 1 && !hasSkill(pSim, 'Block') && !targetIsCarrier && !surf && !marksMyCarrier && effAv(tSim) > 8) return null;
  if (bare.attackerDown + bare.bothDown > 0.48 && !targetIsCarrier) return null;

  const useRR = hasTeamRR && bare.chooser === mySide && (bare.attackerDown + bare.bothDown) > 0.04;
  const odds = useRR ? blockOdds(sim, pSim, tSim, true) : bare;
  const hasDrive = sim.teams[mySide].driveRerolls > 0;
  const isLastTurn = sim.format.turnsPerHalf - sim.teams[mySide].turn + 1 <= 1;
  const blockRrCost = useRR && !isLastTurn ? (bare.attackerDown + bare.bothDown) * (hasDrive ? 18 : 34) : 0;

  const kd = knockdownOdds(tSim, hasSkill(pSim, 'MightyBlow'));

  const pOpts = pushSquares(attackSq, target.pos).filter((s) => onPitch(sim.format, s) && !playerAt(sim, s));
  // Prefer pushing away from our carrier or toward sideline.
  const bestPushSq = pOpts.sort((a, b) => {
    const ea = Math.min(a.y, sim.format.width - 1 - a.y);
    const eb = Math.min(b.y, sim.format.width - 1 - b.y);
    return ea - eb;
  })[0] ?? target.pos;

  // okState: target knocked down (or surfed).
  const ok = cloneView(sim);
  const pOk = player(ok, p.id);
  const tOk = player(ok, target.id);
  pOk.activated = true;
  if (kind === 'blitz') ok.teams[mySide].blitzUsed = true;

  if (surf) {
    tOk.location = 'ko';
    tOk.pos = null;
    if (ok.ball.carrier === target.id) ok.ball = { pos: target.pos, carrier: null };
  } else {
    tOk.pos = bestPushSq;
    // Reflect Sevens injury value: AV8/9 high KO/CAS rate makes hits much more valuable!
    if (kd.ko + kd.cas > 0.26) tOk.stance = 'stunned';
    else if (kd.ko + kd.cas > 0.16) tOk.stance = 'stunned';
    else tOk.stance = 'prone';
    if (ok.ball.carrier === target.id) ok.ball = { pos: bestPushSq, carrier: null };
  }

  if (postPath.length > 0) {
    pOk.pos = postPath[postPath.length - 1]!;
    if (ok.ball.carrier === p.id && isScoringSquare(ok.format, mySide, pOk.pos)) {
      ok.teams[mySide].score += 1;
    }
  } else if (targetIsCarrier && onPitch(ok.format, target.pos)) {
    pOk.pos = target.pos;
  }

  // altState: push or standoff (NO TURNOVER! Turn continues!).
  const alt = cloneView(sim);
  const pAlt = player(alt, p.id);
  const tAlt = player(alt, target.id);
  pAlt.activated = true;
  if (kind === 'blitz') alt.teams[mySide].blitzUsed = true;
  if (surf && odds.pushed > 0) {
    tAlt.location = 'ko';
    tAlt.pos = null;
    if (alt.ball.carrier === target.id) alt.ball = { pos: target.pos, carrier: null };
  } else if (odds.pushed > 0) {
    tAlt.pos = bestPushSq;
  }
  if (postPath.length > 0 && odds.pushed > 0) {
    pAlt.pos = postPath[postPath.length - 1]!;
    if (alt.ball.carrier === p.id && isScoringSquare(alt.format, mySide, pAlt.pos)) {
      alt.teams[mySide].score += 1;
    }
  }

  // failState: turnover.
  const fail = cloneView(sim);
  const pF = player(fail, p.id);
  pF.activated = true;
  pF.stance = 'prone';
  if (kind === 'blitz') fail.teams[mySide].blitzUsed = true;
  if (fail.ball.carrier === p.id) fail.ball = { pos: attackSq, carrier: null };
  fail.turnover = true;

  const pKnockdown = surf ? odds.defenderDown + odds.pushed : odds.defenderDown;
  const pPushOnly = surf ? odds.standoff : odds.pushed + odds.standoff;

  const totalOk = routeChance * pKnockdown * postChance;
  const totalAlt = routeChance * pPushOnly * postChance;
  const totalFail = Math.max(0, 1 - totalOk - totalAlt);

  let hint = odds.dice * 32 + (targetIsCarrier ? 240 : 0) + (surf ? 105 : 0) - totalFail * 145;
  if (hasSkill(p, 'Block')) hint += 18;
  if (effAv(target) <= 8) hint += 14;
  if (postPath.length > 0 && ok.teams[mySide].score > view.teams[mySide].score) hint += 450;

  return {
    kind,
    playerId: p.id,
    path,
    targetId: target.id,
    postPath: postPath.length > 0 ? postPath : undefined,
    pOk: totalOk,
    pAlt: totalAlt,
    pFail: totalFail,
    rrCost: routeRrCost + blockRrCost,
    okBonus: surf ? 75 : (kd.ko * 55 + kd.cas * 105 + kd.stunned * 22),
    okState: ok,
    altState: alt,
    failState: fail,
    hint,
    label: `${kind} ${p.id}->${target.id} (${odds.dice}d${surf ? ' SURF' : ''})`,
  };
}

/** Generate high-value macro-actions for all unactivated players on `mySide`. */
export function generateMacros(view: BotView, mySide: Side, maxMacros = 20): Macro[] {
  const f = view.format;
  const oppSide = other(mySide);
  const team = view.teams[mySide];
  const myPitch = onPitchPlayers(view, mySide);
  const oppPitch = onPitchPlayers(view, oppSide);
  const standingEnemies = oppPitch.filter((e) => e.stance === 'standing' && e.pos);
  const c = carrier(view);
  const bSq = ballSquare(view);
  const loose = ballLoose(view);
  const secureLegal = isSecureLegal(view, mySide);
  const dir = mySide === 'home' ? 1 : -1;
  const hasTeamRR = team.rerollsLeft + team.driveRerolls > 0;
  const turnsLeft = Math.max(1, f.turnsPerHalf - team.turn + 1);

  const macros: Macro[] = [];

  const unactivated = myPitch.filter((p) => !p.activated && p.stance !== 'stunned' && p.pos);

  // Identify enemies that unactivated teammates can block or blitz (for assist moves).
  const assistTargets = new Set<string>();
  for (const ally of unactivated) {
    if (!ally.pos || ally.stance !== 'standing') continue;
    for (const e of standingEnemies) {
      if (!e.pos) continue;
      if (distance(ally.pos, e.pos) === 1 || (!team.blitzUsed && distance(ally.pos, e.pos) <= effMa(ally) + 2)) {
        assistTargets.add(e.id);
      }
    }
  }

  for (const p of unactivated) {
    if (!p.pos) continue;
    const isProne = p.stance === 'prone';
    const maLeft = Math.max(0, effMa(p) - (isProne ? 3 : 0));
    const pRoutes = routes(view, p, { maLeft, rushesLeft: 2, teamRerolls: 0 });
    const isCarrier = c?.id === p.id;

    // -----------------------------------------------------------------------
    // 1. STANDING ADJACENT BLOCKS
    if (!isProne) {
      for (const e of standingEnemies) {
        if (!e.pos || distance(p.pos, e.pos) !== 1) continue;
        const m = makeBlockOrBlitzMacro(view, p, e, 'block', [], 1, 0);
        if (m) macros.push(m);
      }
    }

    // -----------------------------------------------------------------------
    // 2. BALL CARRIER MACROS (Score, Blitz+Score, Advance/Cage, Handoff, Pass)
    if (isCarrier) {
      // 2a. Direct Touchdown!
      let bestScoreRoute: Route | null = null;
      for (const r of pRoutes.values()) {
        if (!isScoringSquare(f, mySide, r.square)) continue;
        if (!bestScoreRoute || r.chance > bestScoreRoute.chance) bestScoreRoute = r;
      }
      if (bestScoreRoute && bestScoreRoute.chance >= (turnsLeft === 1 ? 0.03 : 0.08)) {
        const rolls = routeRolls(view, p, bestScoreRoute.path, maLeft);
        const eff = effectiveChance(view, p, rolls, hasTeamRR);
        macros.push(
          makeMoveMacro(view, p, bestScoreRoute.path, eff.chance, eff.rrCost, false, false, 600, `SCORE ${p.id}`),
        );
      }

      // 2b. Top advancing / safe / stalling squares for carrier.
      const carrierCands: { r: Route; val: number }[] = [];
      const scratch = scratchBoard(view);
      const pSc = scratch.players.find((q) => q.id === p.id)!;
      const savedPos = pSc.pos;

      for (const r of pRoutes.values()) {
        if (r.path.length === 0) continue;
        if (isScoringSquare(f, mySide, r.square)) continue;
        if (r.chance < (turnsLeft <= 2 ? 0.45 : 0.62)) continue;
        const s = r.square;
        pSc.pos = s;
        pSc.stance = 'standing';
        const danger = fastCarrierDanger(scratch, pSc, false);
        const prog = progressX(view, mySide, s.x);
        const edgePen = (s.y === 0 || s.y === f.width - 1) ? 45 : 0;
        const markPen = markersOf(scratch, mySide, s).length * 28;
        let alliesNear = 0;
        for (const a of myPitch) {
          if (a.id !== p.id && hasTackleZone(a) && a.pos && distance(a.pos, s) <= 2) alliesNear++;
        }
        const val = prog * 14 - danger * 140 - edgePen - markPen + alliesNear * 12 + r.chance * 45;
        carrierCands.push({ r, val });
      }
      pSc.pos = savedPos;

      carrierCands.sort((a, b) => b.val - a.val);
      const pickedKeys = new Set<string>();
      const pushCarrierCand = (cand: { r: Route; val: number }, tag: string): void => {
        const k = key(cand.r.square);
        if (pickedKeys.has(k)) return;
        pickedKeys.add(k);
        const rolls = routeRolls(view, p, cand.r.path, maLeft);
        const eff = effectiveChance(view, p, rolls, hasTeamRR);
        macros.push(
          makeMoveMacro(view, p, cand.r.path, eff.chance, eff.rrCost, false, false, 185 + cand.val * 0.25, `${tag} ${p.id}->${k}`),
        );
      };
      for (const cand of carrierCands.slice(0, 3)) pushCarrierCand(cand, 'carry');
      // Also include top advancing square where >=2 unactivated teammates are within reach to build a cage!
      const cageable = carrierCands
        .filter((cand) => {
          const s = cand.r.square;
          if (s.y === 0 || s.y === f.width - 1) return false;
          let reachAllies = 0;
          for (const a of unactivated) {
            if (a.id === p.id || !a.pos) continue;
            if (distance(a.pos, s) <= effMa(a) + 1) reachAllies++;
          }
          return reachAllies >= 2 && progressX(view, mySide, s.x) >= progressX(view, mySide, p.pos!.x) + 2;
        })
        .sort((a, b) => progressX(view, mySide, b.r.square.x) - progressX(view, mySide, a.r.square.x));
      if (cageable[0]) pushCarrierCand(cageable[0], 'advance-cage');
      // Also include deepest central advance (>= 0.72 chance) so carrier never gets trapped in own half!
      const deepest = carrierCands
        .filter((cand) => cand.r.chance >= 0.72 && cand.r.square.y > 0 && cand.r.square.y < f.width - 1)
        .sort((a, b) => progressX(view, mySide, b.r.square.x) - progressX(view, mySide, a.r.square.x))[0];
      if (deepest) pushCarrierCand(deepest, 'advance-cage');

      // 2c. Handoff to an unactivated or forward standing teammate!
      if (!team.handoffUsed) {
        for (const ally of myPitch) {
          if (ally.id === p.id || !hasTackleZone(ally) || !ally.pos) continue;
          const allyDistEZ = distToEndZone(view, mySide, ally.pos.x);
          const myDistEZ = distToEndZone(view, mySide, p.pos.x);
          if (ally.activated && allyDistEZ >= myDistEZ - 2) continue;

          let bestAdj: Route | null = null;
          for (const n of neighbours(f, ally.pos)) {
            const r = pRoutes.get(key(n));
            if (r && (!bestAdj || r.chance > bestAdj.chance)) bestAdj = r;
          }
          const allyCanScoreHO = isScoringSquare(f, mySide, ally.pos) || (!ally.activated && allyDistEZ <= effMa(ally) + 2);
          if (!bestAdj || bestAdj.chance < (turnsLeft === 1 && allyCanScoreHO ? 0.18 : 0.5)) continue;

          const rolls = routeRolls(view, p, bestAdj.path, maLeft);
          const eff = effectiveChance(view, p, rolls, hasTeamRR && bestAdj.chance < 0.99);
          const cChance = catchChance(view, ally, ally.pos, 0, {
            team: hasTeamRR && bestAdj.chance >= 0.99 ? 1 : 0,
            dodgeSkill: false,
            breakTackle: false,
            veteran: ally.veteran && !ally.veteranUsed,
          });
          const totalChance = eff.chance * cChance;
          if (totalChance < (turnsLeft === 1 && allyCanScoreHO ? 0.08 : 0.45)) continue;

          const ok = cloneView(view);
          const pOk = player(ok, p.id);
          pOk.activated = true;
          pOk.stance = 'standing';
          pOk.pos = bestAdj.square;
          ok.teams[mySide].handoffUsed = true;
          ok.ball = { pos: null, carrier: ally.id };
          if (isScoringSquare(f, mySide, ally.pos)) ok.teams[mySide].score += 1;

          const fail = cloneView(view);
          const pF = player(fail, p.id);
          pF.activated = true;
          pF.pos = bestAdj.square;
          fail.teams[mySide].handoffUsed = true;
          fail.ball = { pos: ally.pos, carrier: null };
          fail.turnover = true;

          macros.push({
            kind: 'handoff',
            playerId: p.id,
            path: bestAdj.path,
            targetId: ally.id,
            pOk: totalChance,
            pAlt: 0,
            pFail: Math.max(0, 1 - totalChance),
            rrCost: eff.rrCost + (hasTeamRR && bestAdj.chance >= 0.99 ? (1 - catchChance(view, ally, ally.pos, 0, { team: 0 })) * 28 : 0),
            okState: ok,
            failState: fail,
            hint: 215 + (!ally.activated && allyDistEZ <= effMa(ally) + 2 ? 150 : ally.activated ? 0 : 60) + (myDistEZ - allyDistEZ) * 10,
            label: `handoff ${p.id}->${ally.id}`,
          });
        }
      }

      // 2d. Quick/Short Pass (find closest safe throw square to each forward receiver!).
      if (!team.passUsed && p.pa !== null && p.pa <= 4) {
        for (const ally of myPitch) {
          if (ally.id === p.id || !hasTackleZone(ally) || !ally.pos) continue;
          const allyDistEZ = distToEndZone(view, mySide, ally.pos.x);
          const myDistEZ = distToEndZone(view, mySide, p.pos.x);
          const allyCanScore = !ally.activated && allyDistEZ <= effMa(ally) + 2;
          if (!allyCanScore && allyDistEZ >= myDistEZ - 2) continue;
          if (markersOf(view, mySide, ally.pos).length > 1) continue;

          // Pick the best reachable throw square (unmarked, closest to ally for Quick/Short Pass!).
          let bestTr: Route | null = null;
          let bestTrScore = -Infinity;
          for (const r of pRoutes.values()) {
            if (r.chance < 0.72) continue;
            if (sameSquare(r.square, ally.pos)) continue;
            const rng = passRange(r.square, ally.pos);
            if (!rng || (rng === 'bomb' && turnsLeft > 1)) continue;
            const marks = markersOf(view, mySide, r.square).length;
            if (marks > 0 && !allyCanScore && turnsLeft > 1) continue;
            const rangeBonus = rng === 'quick' ? 40 : rng === 'short' ? 24 : rng === 'long' ? 8 : 0;
            const sc = rangeBonus + r.chance * 45 - marks * 35;
            if (sc > bestTrScore) {
              bestTrScore = sc;
              bestTr = r;
            }
          }
          if (!bestTr) continue;

          const rng = passRange(bestTr.square, ally.pos)!;
          const simP = cloneView(view);
          player(simP, p.id).pos = bestTr.square;
          const pComp = passCompletion(simP, player(simP, p.id), player(simP, ally.id), {
            team: hasTeamRR && bestTr.chance >= 0.99 ? 1 : 0,
            dodgeSkill: false,
            breakTackle: false,
            veteran: p.veteran && !p.veteranUsed,
          });
          const total = bestTr.chance * pComp;
          if (total < (turnsLeft === 1 && allyCanScore ? 0.08 : turnsLeft === 1 ? 0.16 : 0.42)) continue;

          const ok = cloneView(view);
          const pOk = player(ok, p.id);
          pOk.activated = true;
          pOk.stance = 'standing';
          pOk.pos = bestTr.square;
          ok.teams[mySide].passUsed = true;
          ok.ball = { pos: null, carrier: ally.id };
          if (isScoringSquare(f, mySide, ally.pos)) ok.teams[mySide].score += 1;

          const fail = cloneView(view);
          const pF = player(fail, p.id);
          pF.activated = true;
          pF.pos = bestTr.square;
          fail.teams[mySide].passUsed = true;
          fail.ball = { pos: ally.pos, carrier: null };
          fail.turnover = true;

          macros.push({
            kind: 'pass',
            playerId: p.id,
            path: bestTr.path,
            targetId: ally.id,
            targetSquare: ally.pos,
            pOk: total,
            pAlt: 0,
            pFail: Math.max(0, 1 - total),
            rrCost: hasTeamRR && bestTr.chance >= 0.99 ? (1 - passCompletion(simP, player(simP, p.id), player(simP, ally.id), { team: 0 })) * 28 : 0,
            okState: ok,
            failState: fail,
            hint: 205 + (allyCanScore ? 120 : 0) + total * 90 + (myDistEZ - allyDistEZ) * 10,
            label: `pass ${p.id}->${ally.id} (${rng})`,
          });
        }
      }
    }

    // -----------------------------------------------------------------------
    // 3. LOOSE BALL PICK-UP / SECURE THE BALL (+ CONTINUATION / HANDOFF)
    if (loose && bSq) {
      const toBall = pRoutes.get(key(bSq));
      if (toBall && toBall.chance >= (turnsLeft === 1 ? 0.18 : 0.4)) {
        const rollsToBall = routeRolls(view, p, toBall.path, maLeft);

        // 3a. Secure the Ball (2+, ends activation on ball square).
        if (secureLegal && !p.keywords.includes('Big Guy')) {
          const secRolls: RollStep[] = [...rollsToBall, { kind: 'secure', mod: 0 }];
          const eff = effectiveChance(view, p, secRolls, hasTeamRR);
          const edgeSecPen = (bSq.y === 0 || bSq.y === f.width - 1) ? 55 : (bSq.y === 1 || bSq.y === f.width - 2 ? 20 : 0);
          macros.push(
            makeMoveMacro(view, p, toBall.path, eff.chance, eff.rrCost, true, true, 250 + eff.chance * 100 - edgeSecPen, `secure ${p.id}`),
          );
        }

        // 3b. Normal Pick-up + optional continuation movement!
        const pkMod = pickupMod(view, p, bSq);
        const pkRolls: RollStep[] = [...rollsToBall, { kind: 'pickup', mod: pkMod }];
        const pkEff = effectiveChance(view, p, pkRolls, hasTeamRR);

        if (pkEff.chance >= 0.4) {
          macros.push(
            makeMoveMacro(view, p, toBall.path, pkEff.chance, pkEff.rrCost, true, false, 230 + pkEff.chance * 100, `pickup ${p.id}`),
          );
        }

        // Continuation movement after pickup!
        const stepsUsed = toBall.path.length;
        const remMa = Math.max(0, maLeft - stepsUsed);
        const remRushes = Math.max(0, 2 - Math.max(0, stepsUsed - maLeft));
        if (remMa + remRushes > 0 && pkEff.chance >= (turnsLeft === 1 ? 0.18 : 0.45)) {
          const afterView = cloneView(view);
          const pAfter = player(afterView, p.id);
          pAfter.pos = bSq;
          pAfter.stance = 'standing';
          afterView.ball = { pos: null, carrier: p.id };
          const postRoutes = routes(afterView, pAfter, { maLeft: remMa, rushesLeft: remRushes, teamRerolls: 0 });

          let bestPost: { r: Route; val: number; isTd: boolean } | null = null;
          for (const pr of postRoutes.values()) {
            if (pr.path.length === 0) continue;
            const isTd = isScoringSquare(f, mySide, pr.square);
            if (isTd && pr.chance >= (turnsLeft === 1 ? 0.08 : 0.25)) {
              if (!bestPost || !bestPost.isTd || pr.chance > bestPost.r.chance) {
                bestPost = { r: pr, val: 9999, isTd: true };
              }
              continue;
            }
            if (bestPost?.isTd || pr.chance < 0.78) continue;
            const s = pr.square;
            pAfter.pos = s;
            const prog = progressX(view, mySide, s.x);
            const marks = markersOf(afterView, mySide, s).length;
            const dng = fastCarrierDanger(afterView, pAfter, false);
            const edgePen = (s.y === 0 || s.y === f.width - 1) ? 65 : (s.y === 1 || s.y === f.width - 2 ? 15 : 0);
            const val = prog * 14 - dng * 140 - marks * 40 - edgePen + pr.chance * 35;
            if (!bestPost || val > bestPost.val) bestPost = { r: pr, val, isTd: false };
          }
          if (bestPost) {
            const fullPath = [...toBall.path, ...bestPost.r.path];
            const fullChance = pkEff.chance * bestPost.r.chance;
            macros.push(
              makeMoveMacro(
                view,
                p,
                fullPath,
                fullChance,
                pkEff.rrCost,
                true,
                false,
                bestPost.isTd ? 560 : 280 + fullChance * 80,
                bestPost.isTd ? `pickup+SCORE ${p.id}` : `pickup+run ${p.id}->${key(bestPost.r.square)}`,
              ),
            );
          }

          // Pickup + Quick/Short Pass to a forward standing teammate!
          if (!team.passUsed && p.pa !== null && p.pa <= 4) {
            for (const ally of myPitch) {
              if (ally.id === p.id || !hasTackleZone(ally) || !ally.pos) continue;
              const allyDistEZ = distToEndZone(view, mySide, ally.pos.x);
              const ballDistEZ = distToEndZone(view, mySide, bSq.x);
              if (allyDistEZ >= ballDistEZ - 2) continue;
              if (markersOf(afterView, mySide, ally.pos).length > 1) continue;

              let bestTr: Route | null = null;
              let bestTrScore = -Infinity;
              const allyCanScoreP = isScoringSquare(f, mySide, ally.pos) || (!ally.activated && allyDistEZ <= effMa(ally) + 2);
              for (const pr of postRoutes.values()) {
                if (pr.chance < (turnsLeft === 1 && allyCanScoreP ? 0.3 : 0.8)) continue;
                if (sameSquare(pr.square, ally.pos)) continue;
                const rng = passRange(pr.square, ally.pos);
                if (!rng || (rng === 'bomb' && turnsLeft > 1)) continue;
                const marks = markersOf(afterView, mySide, pr.square).length;
                if (marks > (turnsLeft === 1 && allyCanScoreP ? 1 : 0)) continue;
                const rangeBonus = rng === 'quick' ? 40 : rng === 'short' ? 24 : 8;
                const sc = rangeBonus + pr.chance * 40;
                if (sc > bestTrScore) {
                  bestTrScore = sc;
                  bestTr = pr;
                }
              }
              if (!bestTr) continue;
              const simP = cloneView(afterView);
              player(simP, p.id).pos = bestTr.square;
              const pComp = passCompletion(simP, player(simP, p.id), player(simP, ally.id), {
                team: 0,
                dodgeSkill: false,
                breakTackle: false,
                veteran: p.veteran && !p.veteranUsed,
              });
              const totalChance = pkEff.chance * bestTr.chance * pComp;
              if (totalChance < (turnsLeft === 1 && allyCanScoreP ? 0.08 : 0.42)) continue;

              const ok = cloneView(afterView);
              const pOk = player(ok, p.id);
              pOk.activated = true;
              pOk.pos = bestTr.square;
              ok.teams[mySide].passUsed = true;
              ok.ball = { pos: null, carrier: ally.id };
              if (isScoringSquare(f, mySide, ally.pos)) ok.teams[mySide].score += 1;

              const fail = cloneView(view);
              player(fail, p.id).activated = true;
              fail.teams[mySide].passUsed = true;
              fail.ball = { pos: ally.pos, carrier: null };
              fail.turnover = true;

              macros.push({
                kind: 'pass',
                playerId: p.id,
                path: [...toBall.path, ...bestTr.path],
                targetId: ally.id,
                targetSquare: ally.pos,
                pOk: totalChance,
                pAlt: 0,
                pFail: Math.max(0, 1 - totalChance),
                rrCost: pkEff.rrCost,
                okState: ok,
                failState: fail,
                hint: 255 + (ally.activated ? 0 : 85),
                label: `pickup+pass ${p.id}->${ally.id}`,
              });
            }
          }

          // Pickup + Handoff to a forward standing teammate!
          if (!team.handoffUsed) {
            for (const ally of myPitch) {
              if (ally.id === p.id || !hasTackleZone(ally) || !ally.pos) continue;
              if (progressX(view, mySide, ally.pos.x) <= progressX(view, mySide, bSq.x) + 1) continue;
              let bestAdj: Route | null = null;
              for (const n of neighbours(f, ally.pos)) {
                const pr = postRoutes.get(key(n));
                if (pr && pr.chance >= 0.8 && (!bestAdj || pr.chance > bestAdj.chance)) bestAdj = pr;
              }
              if (!bestAdj) continue;
              const cChance = catchChance(afterView, ally, ally.pos, 0, { team: 0 });
              const totalChance = pkEff.chance * bestAdj.chance * cChance;
              if (totalChance < 0.45) continue;

              const ok = cloneView(afterView);
              const pOk = player(ok, p.id);
              pOk.activated = true;
              pOk.pos = bestAdj.square;
              ok.teams[mySide].handoffUsed = true;
              ok.ball = { pos: null, carrier: ally.id };
              if (isScoringSquare(f, mySide, ally.pos)) ok.teams[mySide].score += 1;

              const fail = cloneView(view);
              player(fail, p.id).activated = true;
              fail.teams[mySide].handoffUsed = true;
              fail.ball = { pos: ally.pos, carrier: null };
              fail.turnover = true;

              macros.push({
                kind: 'handoff',
                playerId: p.id,
                path: [...toBall.path, ...bestAdj.path],
                targetId: ally.id,
                pOk: totalChance,
                pAlt: 0,
                pFail: Math.max(0, 1 - totalChance),
                rrCost: pkEff.rrCost,
                okState: ok,
                failState: fail,
                hint: 260 + (ally.activated ? 0 : 70),
                label: `pickup+handoff ${p.id}->${ally.id}`,
              });
            }
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // 4. BLITZES (including carrier blitz+run and 2-die / surf / carrier blitzes!)
    if (!team.blitzUsed) {
      for (const e of standingEnemies) {
        if (!e.pos) continue;
        const isEnemyCarrier = c?.id === e.id;
        const marksOurCarrier = c && c.side === mySide && c.pos && distance(e.pos, c.pos) === 1;
        const nearBall = bSq && distance(e.pos, bSq) <= 2;
        const onEdge = e.pos.y === 0 || e.pos.y === f.width - 1;

        let bestBlitzSq: { r: Route; chance: number; rrCost: number; dice: number; surf: boolean } | null = null;
        for (const n of neighbours(f, e.pos)) {
          const r = pRoutes.get(key(n));
          if (!r) continue;
          const steps = r.path.length;
          if (steps >= maLeft + 2) continue;
          const needsBlockRush = steps >= maLeft;
          const rolls = routeRolls(view, p, r.path, maLeft);
          if (needsBlockRush) rolls.push({ kind: 'rush', mod: 0 });
          const eff = effectiveChance(view, p, rolls, hasTeamRR && (isEnemyCarrier || marksOurCarrier || isCarrier));
          if (eff.chance < (isEnemyCarrier ? 0.25 : 0.55)) continue;

          const sc = scratchBoard(view);
          const ps = sc.players.find((q) => q.id === p.id)!;
          ps.pos = n;
          ps.stance = 'standing';
          const { dice, chooser } = blockDiceCount(sc, ps, sc.players.find((q) => q.id === e.id)!);
          if (chooser !== mySide && !isEnemyCarrier) continue;
          // Skip low-value 1-die blitzes by non-Block players unless key target.
          if (dice < 2 && !hasSkill(p, 'Block') && !isEnemyCarrier && !marksOurCarrier && !onEdge && !nearBall) continue;
          const surf = canCrowdSurf(sc, n, e.pos);
          const score = eff.chance * (dice * 32 + (surf ? 65 : 0));
          const prevScore = bestBlitzSq ? bestBlitzSq.chance * (bestBlitzSq.dice * 32 + (bestBlitzSq.surf ? 65 : 0)) : -1;
          if (score > prevScore) {
            bestBlitzSq = { r, chance: eff.chance, rrCost: eff.rrCost, dice, surf };
          }
        }

        if (bestBlitzSq) {
          // If the carrier is blitzing, check if they can run forward / score after the blitz!
          let postPath: Square[] = [];
          let postChance = 1;
          if (isCarrier) {
            const stepsUsed = bestBlitzSq.r.path.length + 1; // +1 for blitzBlock
            const remMa = Math.max(0, maLeft - stepsUsed);
            const remRushes = Math.max(0, 2 - Math.max(0, stepsUsed - maLeft));
            if (remMa + remRushes > 0) {
              const afterB = cloneView(view);
              player(afterB, p.id).pos = bestBlitzSq.r.square;
              player(afterB, e.id).stance = 'prone';
              const prMap = routes(afterB, player(afterB, p.id), { maLeft: remMa, rushesLeft: remRushes, teamRerolls: 0 });
              let bestAfter: Route | null = null;
              for (const pr of prMap.values()) {
                if (pr.path.length === 0) continue;
                if (isScoringSquare(f, mySide, pr.square) && pr.chance >= 0.4) {
                  if (!bestAfter || !isScoringSquare(f, mySide, bestAfter.square) || pr.chance > bestAfter.chance) {
                    bestAfter = pr;
                  }
                } else if (!bestAfter || (!isScoringSquare(f, mySide, bestAfter.square) && pr.chance >= 0.99 && progressX(view, mySide, pr.square.x) > progressX(view, mySide, bestAfter.square.x))) {
                  bestAfter = pr;
                }
              }
              if (bestAfter) {
                postPath = bestAfter.path;
                postChance = bestAfter.chance;
              }
            }
          }
          const m = makeBlockOrBlitzMacro(
            view,
            p,
            e,
            'blitz',
            bestBlitzSq.r.path,
            bestBlitzSq.chance,
            bestBlitzSq.rrCost,
            postPath,
            postChance,
          );
          if (m) macros.push(m);
        }
      }
    }

    // -----------------------------------------------------------------------
    // 5. POSITIONAL MOVES (Stand-up, Assist, Cage, Screen, Mark, Forward Threat)
    if (!isCarrier) {
      const posCands: { r: Route; val: number; tag: string }[] = [];
      const seenSq = new Set<string>();

      const addCand = (r: Route, val: number, tag: string): void => {
        const k = key(r.square);
        if (seenSq.has(k)) return;
        seenSq.add(k);
        posCands.push({ r, val, tag });
      };

      if (isProne) {
        const stay = pRoutes.get(key(p.pos));
        if (stay) addCand(stay, 50, 'standup');
      }

      for (const r of pRoutes.values()) {
        if (r.path.length === 0) continue;
        if (r.chance < 0.999) {
          if (r.chance < 0.8) continue;
          if (r.rushes > 0) {
            const marksOppC = c && c.side === oppSide && c.pos && distance(r.square, c.pos) === 1;
            const marksOppRecv = c && c.side === oppSide && markersOf(view, mySide, r.square).some(
              (e) => e.id !== c.id && e.pos && distToEndZone(view, oppSide, e.pos.x) <= effMa(e) + 2,
            );
            if (!marksOppC && !marksOppRecv) continue;
          }
        }
        const s = r.square;
        const marks = markersOf(view, mySide, s).length;
        const edgePen = (s.y === 0 || s.y === f.width - 1) ? 22 : 0;
        let val = -edgePen;
        let tag = 'move';

        // Role A: Assist an enemy (HUGE priority if assisting against enemy carrier!).
        if (marks === 1) {
          const adjE = markersOf(view, mySide, s)[0]!;
          if (c && c.id === adjE.id) {
            val += 115;
            tag = 'assist-carrier';
          } else if (assistTargets.has(adjE.id)) {
            val += 80;
            tag = 'assist';
          }
        }

        // Role B: Cage / protect our carrier OR push forward as a scoring threat!
        if (c && c.side === mySide && c.pos) {
          const dx = s.x - c.pos.x;
          const dy = Math.abs(s.y - c.pos.y);
          const ax = Math.abs(dx);
          if (ax === 1 && dy === 1) {
            val += 98 - marks * 14;
            tag = 'cage';
          } else if (ax + dy === 1) {
            val += 64 - marks * 14;
            tag = 'guard';
          } else if (dx * dir >= 1 && distToEndZone(view, mySide, s.x) <= effMa(p) && marks === 0) {
            val += 85 + (hasSkill(p, 'Catch') || hasSkill(p, 'Dodge') ? 22 : 0);
            tag = 'receiver';
          } else if (dx * dir >= 1 && dx * dir <= 4 && dy <= 2 && marks === 0) {
            val += 62 + progressX(view, mySide, s.x) * 1.6;
            tag = 'screen-off';
          }
        }

        // Role C: Defense against enemy carrier (mark or column-screen!).
        if (c && c.side === oppSide && c.pos) {
          const d = distance(s, c.pos);
          if (d === 1) {
            val += 105 + (hasSkill(p, 'Block') ? 22 : 0) + (hasSkill(p, 'Tackle') && hasSkill(c, 'Dodge') ? 30 : 0);
            tag = 'mark-carrier';
          } else {
            const oppDir = oppSide === 'home' ? 1 : -1;
            const ahead = (s.x - c.pos.x) * oppDir;
            const lat = Math.abs(s.y - c.pos.y);
            if (ahead >= 1 && ahead <= 4 && lat <= 2 && marks === 0) {
              val += 92 - Math.abs(ahead - 2) * 8 - lat * 6;
              tag = 'screen-def';
            }
          }
        }

        // Role D: Loose ball coverage OR Turn-1 fast-break receiver positioning!
        if (loose && bSq) {
          const d = distance(s, bSq);
          if (d === 1 && !sameSquare(s, bSq)) {
            val += 78 - marks * 10;
            tag = 'cover-ball';
          } else if (marks === 0 && distToEndZone(view, mySide, s.x) <= effMa(p) && (hasSkill(p, 'Catch') || hasSkill(p, 'Dodge') || effMa(p) >= 7)) {
            // Fast players push into scoring range on Turn 1 while Thrower retrieves the ball!
            val += 72;
            tag = 'fast-break';
          }
        }
        // Role C2: On defense, mark dangerous enemy receivers (including MA+2 rush threats & multi-receiver marks!) or cancel cage assists.
        if (c && c.side === oppSide && marks >= 1) {
          const adjList = markersOf(view, mySide, s);
          let recvCount = 0;
          let recvBonus = 0;
          for (const adjE of adjList) {
            if (adjE.id === c.id || !adjE.pos) continue;
            if (distToEndZone(view, oppSide, adjE.pos.x) <= effMa(adjE) + 2) {
              recvCount++;
              recvBonus += (hasSkill(p, 'Tackle') && hasSkill(adjE, 'Dodge') ? 35 : 0) + (hasSkill(adjE, 'Catch') ? 20 : 0);
            }
          }
          if (recvCount > 0) {
            val += recvCount * 125 + recvBonus - (marks - recvCount) * 20;
            tag = 'mark-recv';
          } else if (marks === 1 && c.pos && adjList[0]?.pos && adjList[0]!.id !== c.id && distance(adjList[0]!.pos, c.pos) === 1) {
            val += 82;
            tag = 'cancel-assist';
          }
        }

        // Role E: General forward positioning.
        if (marks === 0) {
          val += progressX(view, mySide, s.x) * 2.2 - Math.abs(s.y - Math.floor(f.width / 2)) * 1.0;
        } else if (tag === 'move') {
          val -= marks * 24;
        }

        if (r.chance < 0.999) val -= 22;
        if (val > 18) addCand(r, val, tag);
      }

      posCands.sort((a, b) => b.val - a.val);
      for (const cand of posCands.slice(0, 3)) {
        macros.push(
          makeMoveMacro(
            view,
            p,
            cand.r.path,
            cand.r.chance,
            0,
            false,
            false,
            cand.tag === 'mark-recv' || cand.tag === 'mark-carrier' || cand.tag === 'assist-carrier'
              ? Math.min(145, 25 + cand.val * 0.55)
              : Math.min(125, cand.val * 0.65),
            `${cand.tag} ${p.id}->${key(cand.r.square)}`,
          ),
        );
      }
    }
  }

  // Sort by hint descending and pick up to maxMacros with per-player and category balance.
  macros.sort((a, b) => b.hint - a.hint);
  const out: Macro[] = [];
  const used = new Set<Macro>();
  const posPerPlayer = new Map<string, number>();
  const maxPosPerPlayer = maxMacros <= 10 ? 1 : 2;

  const tryAdd = (m: Macro): boolean => {
    if (used.has(m) || out.length >= maxMacros) return false;
    if (m.kind === 'move' && m.hint < 160) {
      const cnt = posPerPlayer.get(m.playerId) ?? 0;
      if (cnt >= maxPosPerPlayer) return false;
      posPerPlayer.set(m.playerId, cnt + 1);
    }
    used.add(m);
    out.push(m);
    return true;
  };

  // Guarantee at least top 2 safe blocks/blitzes and top 3 positional moves aren't starved out.
  let blkAdded = 0;
  for (const m of macros) {
    if (blkAdded >= 2) break;
    if ((m.kind === 'block' || m.kind === 'blitz') && m.pFail < 0.15) {
      if (tryAdd(m)) blkAdded++;
    }
  }
  let posAdded = 0;
  for (const m of macros) {
    if (posAdded >= 3) break;
    if (m.kind === 'move' && m.hint < 160) {
      if (tryAdd(m)) posAdded++;
    }
  }
  for (const m of macros) {
    if (out.length >= maxMacros) break;
    tryAdd(m);
  }
  out.sort((a, b) => b.hint - a.hint);
  return out;
}
