// Multi-activation Beam Search with exact cumulative turnover probability.
//
// Core idea (inspired by Justesen et al., Online Evolutionary Planning /
// multi-action stochastic search, plus GrodBot tactical action shaping):
//
// Instead of evaluating only 1-2 activations, we maintain a beam of partial
// turn sequences (up to maxDepth activations). Each node tracks:
//   - pSurvive: exact cumulative chance the prefix succeeded with no turnover
//   - evAcc:    probability-weighted value of early-ending branches (turnovers & TDs)
//   - board:    the continuing board state assuming the prefix succeeded
//
// Total score = evAcc + pSurvive * evaluateBoard(board).
//
// This naturally solves:
//   1. Whole-turn risk ordering (safe moves & assists first, risky last)
//   2. Assist -> 2-die block combos
//   3. Carrier advance -> cage corners
//   4. Handoff/pass -> touchdown chains
//   5. Defensive screening before risky blitzes

import {
  blockDiceCount,
  catchChance,
  distance,
  effMa,
  hasSkill,
  isScoringSquare,
  neighbours,
  onPitch,
  passCompletion,
  passRange,
  pickupMod,
  pushSquares,
  rerollsFor,
  sameSquare,
  sequenceChance,
  type BotView,
  type Player,
  type Square,
} from '../../engine/index.ts';
import {
  canSurf,
  cloneBoard,
  forwardDir,
  indexBoard,
  isOnSideline,
  occAt,
  playerValue,
  progressOf,
  sqKey,
} from './board.ts';
import {
  countUnactivated,
  estimateCagePotential,
  evaluateBoard,
  scoreNowValue,
  type EvalPrep,
} from './evaluate.ts';
import { cachedBlockOdds, cachedKnockdownOdds } from './odds_cache.ts';
import { buildMoveGrid, fastRoutes, type FastRoute, type FastRoutes, type MoveGrid } from './pathfind.ts';
import type { CandidatePlan } from './types.ts';

export interface SearchConfig {
  beamWidth: number;
  maxDepth: number;
  perNodeExpand: number;
  minMoveChance: number;
}

export const DEFAULT_SEARCH_CONFIG: SearchConfig = {
  beamWidth: 6,
  maxDepth: 4,
  perNodeExpand: 10,
  minMoveChance: 0.62,
};

/** Value of keeping one unactivated player alive when the turn continues (opportunity cost of a turnover). */
const PER_UNACTIVATED = 4.2;

interface OutcomeBranch {
  chance: number;
  value: number; // used directly if terminal (turnover / TD)
  terminal: boolean;
  continuingBoard?: BotView;
}

export interface SearchResult {
  plan: CandidatePlan;
  value: number;
  depthReached: number;
}

/** Check if an activation is legally startable on the engine's legal list. */
function isLegalStart(legal: readonly { type: string; playerId?: string; kind?: string; target?: string }[], p: CandidatePlan): boolean {
  return legal.some(
    (a) =>
      a.type === 'activate' &&
      a.playerId === p.playerId &&
      a.kind === p.kind &&
      (p.kind !== 'block' || a.target === p.targetId) &&
      (p.kind !== 'blitz' || a.target === p.targetId),
  );
}

/** Expected *additional* value of KO/CAS beyond the prone penalty already in evaluateBoard. */
function kdBonus(attacker: Player, victim: Player): number {
  const ko = cachedKnockdownOdds(victim, hasSkill(attacker, 'MightyBlow'));
  const pv = playerValue(victim);
  return pv * (ko.ko * 9 + ko.cas * 14);
}

/** Estimate exact outcome distribution of executing `plan` on `board`. */
function imaginePlan(
  board: BotView,
  plan: CandidatePlan,
  prep: EvalPrep,
  cfg: { evaluateNow: boolean },
): { continueChance: number; continueBoard: BotView; terminalEv: number; continueBonus: number; scored: boolean } {
  const side = prep.side;
  const f = board.format;
  const walk = Math.max(0, Math.min(1, plan.walkChance));
  const tdVal = scoreNowValue(prep);

  // Build turnover board if walk fails.
  let terminalEv = 0;
  let continueChance = walk;
  let continueBonus = 0;
  let scored = false;

  if (walk < 1) {
    const failB = cloneBoard(board);
    const fm = failB.players.find((q) => q.id === plan.playerId)!;
    fm.stance = 'prone';
    fm.activated = true;
    if (failB.ball.carrier === fm.id) {
      failB.ball.carrier = null;
      failB.ball.pos = fm.pos ? { ...fm.pos } : null;
    }
    terminalEv += (1 - walk) * (cfg.evaluateNow ? evaluateBoard(failB, prep) : 0);
  }

  // Continuing board after walking to `plan.dest`.
  const b = cloneBoard(board);
  const me = b.players.find((q) => q.id === plan.playerId)!;
  const wasProne = me.stance === 'prone';
  me.stance = 'standing';
  me.activated = true;
  if (plan.path.length > 0) {
    me.pos = { x: plan.dest.x, y: plan.dest.y };
  }
  if (b.ball.carrier === me.id && me.pos) {
    b.ball.pos = null;
    if (isScoringSquare(f, side, me.pos)) {
      terminalEv += walk * (tdVal + (cfg.evaluateNow ? evaluateBoard(b, prep) * 0.05 : 0));
      return { continueChance: 0, continueBoard: b, terminalEv, continueBonus: 0, scored: true };
    }
  }
  if (plan.kind === 'blitz') b.teams[side].blitzUsed = true;
  if (plan.kind === 'pass') b.teams[side].passUsed = true;
  if (plan.kind === 'handoff') b.teams[side].handoffUsed = true;
  if (plan.kind === 'secure') b.teams[side].secureUsed = true;

  const fType = plan.finish?.type;

  // --- BLOCK / BLITZ ---
  if (plan.kind === 'block' || fType === 'blitzBlock') {
    const target = plan.targetId ? b.players.find((q) => q.id === plan.targetId) : undefined;
    if (!target || !target.pos || !me.pos || target.stance !== 'standing') {
      return { continueChance, continueBoard: b, terminalEv, continueBonus, scored };
    }
    const surf = canSurf(b, me.pos, target.pos);
    const useRr =
      b.teams[side].rerollsLeft + b.teams[side].driveRerolls > 0 &&
      (plan.targetId === b.ball.carrier || prep.turnsLeft === 1 || (surf && !hasSkill(me, 'Block')));
    const odds = cachedBlockOdds(b, me, target, useRr);
    const isCarrierTgt = b.ball.carrier === target.id;
    const isCarrierAtk = b.ball.carrier === me.id;

    // Exact expectimax-style evaluation of all 5 block outcome categories.
    const toChance = odds.attackerDown + odds.bothDown;
    if (toChance > 0) {
      if (odds.attackerDown > 0) {
        const tb = cloneBoard(b);
        const tme = tb.players.find((q) => q.id === me.id)!;
        tme.stance = 'prone';
        if (tb.ball.carrier === tme.id) {
          tb.ball.carrier = null;
          tb.ball.pos = tme.pos ? { ...tme.pos } : null;
        }
        terminalEv += walk * odds.attackerDown * (evaluateBoard(tb, prep) - kdBonus(target, me));
      }
      if (odds.bothDown > 0) {
        const tb = cloneBoard(b);
        const tme = tb.players.find((q) => q.id === me.id)!;
        const td = tb.players.find((q) => q.id === target.id)!;
        tme.stance = 'prone';
        td.stance = 'prone';
        if (tb.ball.carrier === tme.id) {
          tb.ball.carrier = null;
          tb.ball.pos = tme.pos ? { ...tme.pos } : null;
        } else if (tb.ball.carrier === td.id) {
          tb.ball.carrier = null;
          tb.ball.pos = td.pos ? { ...td.pos } : null;
        }
        terminalEv += walk * odds.bothDown * (evaluateBoard(tb, prep) - kdBonus(target, me) + kdBonus(me, target));
      }
    }

    // Continuing branch: defenderDown + pushed + standoff.
    const contBlock = odds.defenderDown + odds.pushed + odds.standoff;
    if (contBlock <= 0) {
      return { continueChance: 0, continueBoard: b, terminalEv, continueBonus: 0, scored };
    }
    continueChance = walk * contBlock;

    // Compute exact expected value across the continuing outcomes.
    const baseEval = evaluateBoard(b, prep);
    let weightedContEval = 0;

    // 1. defenderDown
    let downBoard = b;
    if (odds.defenderDown > 0) {
      downBoard = cloneBoard(b);
      const dt = downBoard.players.find((q) => q.id === target.id)!;
      if (surf) {
        dt.location = 'ko';
        dt.pos = null;
        if (isCarrierTgt) {
          downBoard.ball.carrier = null;
          downBoard.ball.pos = me.pos ? { ...me.pos } : null;
        }
        weightedContEval += (odds.defenderDown / contBlock) * (evaluateBoard(downBoard, prep) + 4 * playerValue(target));
      } else {
        dt.stance = 'prone';
        if (isCarrierTgt) {
          downBoard.ball.carrier = null;
          downBoard.ball.pos = target.pos ? { ...target.pos } : null;
        }
        weightedContEval += (odds.defenderDown / contBlock) * (evaluateBoard(downBoard, prep) + kdBonus(me, target));
      }
    }

    // 2. pushed
    let pushBoard = b;
    if (odds.pushed > 0 && target.pos && me.pos) {
      pushBoard = cloneBoard(b);
      const pt = pushBoard.players.find((q) => q.id === target.id)!;
      if (surf) {
        pt.location = 'ko';
        pt.pos = null;
        if (isCarrierTgt) {
          pushBoard.ball.carrier = null;
          pushBoard.ball.pos = me.pos ? { ...me.pos } : null;
        }
        weightedContEval += (odds.pushed / contBlock) * (evaluateBoard(pushBoard, prep) + 4 * playerValue(target));
      } else {
        const cands = pushSquares(me.pos, target.pos).filter(
          (s) => onPitch(f, s) && !pushBoard.players.some((q) => q.location === 'pitch' && q.pos && sameSquare(q.pos, s)),
        );
        if (cands.length > 0) {
          cands.sort((s1, s2) => {
            const side1 = isOnSideline(f, s1) ? 1 : 0;
            const side2 = isOnSideline(f, s2) ? 1 : 0;
            if (side2 !== side1) return side2 - side1;
            return progressOf(f, side, s2) - progressOf(f, side, s1);
          });
          pt.pos = cands[0]!;
        }
        weightedContEval += (odds.pushed / contBlock) * evaluateBoard(pushBoard, prep);
      }
    }

    // 3. standoff
    if (odds.standoff > 0) {
      weightedContEval += (odds.standoff / contBlock) * baseEval;
    }

    // Pick representative continuing board for deeper beam expansion.
    const bestBoard =
      odds.defenderDown >= odds.pushed && odds.defenderDown >= odds.standoff
        ? downBoard
        : odds.pushed >= odds.standoff
          ? pushBoard
          : b;
    const bestBoardEval = evaluateBoard(bestBoard, prep);
    continueBonus = weightedContEval - bestBoardEval;
    if (isCarrierAtk && odds.attackerDown > 0.01) {
      continueBonus -= 5;
    }
    return { continueChance, continueBoard: bestBoard, terminalEv, continueBonus, scored };
  }

  // --- PICKUP / SECURE ---
  if (fType === 'pickup' && me.pos) {
    const isSecure = plan.kind === 'secure';
    const pSuccess = sequenceChance(
      me,
      [{ kind: isSecure ? 'secure' : 'pickup', mod: isSecure ? 0 : pickupMod(board, me, me.pos) }],
      rerollsFor(board, me),
    );

    if (pSuccess < 1) {
      const fb = cloneBoard(b);
      fb.ball.carrier = null;
      fb.ball.pos = { ...me.pos };
      terminalEv += walk * (1 - pSuccess) * evaluateBoard(fb, prep);
    }
    continueChance = walk * pSuccess;
    b.ball.carrier = me.id;
    b.ball.pos = null;
    if (isScoringSquare(f, side, me.pos)) {
      terminalEv += continueChance * tdVal;
      return { continueChance: 0, continueBoard: b, terminalEv, continueBonus: 0, scored: true };
    }
    return { continueChance, continueBoard: b, terminalEv, continueBonus, scored };
  }

  // --- HANDOFF ---
  if (plan.finish?.type === 'handoff') {
    const targetId = plan.finish.targetId;
    const target = b.players.find((q) => q.id === targetId);
    if (!target || !target.pos || target.stance !== 'standing') {
      return { continueChance, continueBoard: b, terminalEv, continueBonus, scored };
    }
    const pCatch = catchChance(b, target, target.pos, 0, rerollsFor(b, target));
    if (pCatch < 1) {
      const fb = cloneBoard(b);
      fb.ball.carrier = null;
      fb.ball.pos = { ...target.pos };
      terminalEv += walk * (1 - pCatch) * evaluateBoard(fb, prep);
    }
    continueChance = walk * pCatch;
    b.ball.carrier = target.id;
    b.ball.pos = null;
    if (isScoringSquare(f, side, target.pos)) {
      terminalEv += continueChance * tdVal;
      return { continueChance: 0, continueBoard: b, terminalEv, continueBonus: 0, scored: true };
    }
    return { continueChance, continueBoard: b, terminalEv, continueBonus, scored };
  }

  // --- PASS ---
  if (plan.finish?.type === 'pass' && me.pos) {
    const pf = plan.finish;
    const target = b.players.find((q) => q.id === pf.receiverId);
    if (!target || !target.pos || target.stance !== 'standing') {
      return { continueChance: 0, continueBoard: b, terminalEv, continueBonus, scored };
    }
    const pOk = passCompletion(board, me, target, rerollsFor(board, me));
    if (pOk < 1) {
      const fb = cloneBoard(b);
      fb.ball.carrier = null;
      fb.ball.pos = { ...target.pos };
      terminalEv += walk * (1 - pOk) * evaluateBoard(fb, prep);
    }
    continueChance = walk * pOk;
    b.ball.carrier = target.id;
    b.ball.pos = null;
    if (isScoringSquare(f, side, target.pos)) {
      terminalEv += continueChance * tdVal;
      return { continueChance: 0, continueBoard: b, terminalEv, continueBonus: 0, scored: true };
    }
    return { continueChance, continueBoard: b, terminalEv, continueBonus, scored };
  }

  // Stand-up note: slight bonus to encourage standing up prone players early when safe.
  if (wasProne && plan.path.length === 0) continueBonus += 0.2;

  return { continueChance, continueBoard: b, terminalEv, continueBonus, scored };
}

/** Generate high-leverage candidate activations for `board`. */
function generateCandidates(
  board: BotView,
  prep: EvalPrep,
  cfg: SearchConfig,
  legalStart?: readonly { type: string; playerId?: string; kind?: string; target?: string }[],
  precomputedSafe?: Map<string, FastRoutes>,
  precomputedGrid?: MoveGrid,
): CandidatePlan[] {
  const side = prep.side;
  const f = board.format;
  const wid = f.width;
  const team = board.teams[side];
  const idx = indexBoard(board, side);
  const free = idx.ourPitch.filter((p) => !p.activated && p.pos && p.stance !== 'stunned');
  if (!free.length) return [];

  const enemies = idx.theirPitch.filter((e) => e.pos && e.stance === 'standing');
  const carrier = idx.carrier;
  const ourBall = carrier && carrier.side === side;
  const theirBall = carrier && carrier.side === prep.them;
  const looseBall = !carrier && board.ball.pos && onPitch(f, board.ball.pos) ? board.ball.pos : null;
  const dir = forwardDir(side);

  const out: CandidatePlan[] = [];
  const seenKey = new Set<string>();
  const add = (c: CandidatePlan): void => {
    if (legalStart && !isLegalStart(legalStart, c)) return;
    const k = `${c.playerId}|${c.kind}|${c.dest.x},${c.dest.y}|${c.targetId ?? ''}|${c.finish?.type ?? ''}`;
    if (seenKey.has(k)) return;
    seenKey.add(k);
    out.push(c);
  };

  // Build ONE MoveGrid per board and share it across all players!
  const grid = precomputedGrid ?? buildMoveGrid(board, side);
  const safeRoutes = new Map<string, FastRoutes>();
  const fullRoutes = new Map<string, FastRoutes>();
  const hasTeamRr = team.rerollsLeft + team.driveRerolls > 0;
  const rrForMove = hasTeamRr && prep.turnsLeft === 1;
  for (const p of free) {
    if (p.stance === 'prone') {
      add({
        why: 'stand up',
        playerId: p.id,
        kind: 'move',
        path: [],
        dest: { ...p.pos! },
        walkChance: 1,
        dodges: 0,
        rushes: 0,
      });
      continue;
    }
    const sr = precomputedSafe?.get(p.id) ?? fastRoutes(board, p, { teamRerolls: 0 }, grid);
    safeRoutes.set(p.id, sr);
    fullRoutes.set(
      p.id,
      rrForMove || p.id === carrier?.id ? fastRoutes(board, p, { teamRerolls: hasTeamRr ? 1 : 0 }, grid) : sr,
    );
  }

  // Build desired positioning spots.
  const spots: { s: Square; why: string; prio: number }[] = [];
  const addSpot = (s: Square, why: string, prio: number): void => {
    if (!onPitch(f, s) || occAt(idx, s)) return;
    spots.push({ s, why, prio });
  };

  if (ourBall && carrier?.pos) {
    // 1. Cage corners around our carrier (highest priority!).
    for (const dx of [dir, -dir]) {
      for (const dy of [-1, 1]) {
        const s = { x: carrier.pos.x + dx, y: carrier.pos.y + dy };
        addSpot(s, 'cage corner', 10);
      }
    }
    // 2. Forward receivers for handoff / quick pass next turn.
    for (let dx = 2; dx <= 6; dx++) {
      for (const dy of [-3, -1, 0, 1, 3]) {
        const s = { x: carrier.pos.x + dir * dx, y: carrier.pos.y + dy };
        if (!onPitch(f, s) || occAt(idx, s)) continue;
        if (idx.theirTz[sqKey(f, s)]! === 0) addSpot(s, 'get open', 6);
      }
    }
  } else if (theirBall && carrier?.pos) {
    // 1. 2-square spaced defensive screen between their carrier and our end zone.
    const back = -dir;
    for (const distX of [2, 3, 4]) {
      for (const dy of [-4, -2, 0, 2, 4]) {
        const s = { x: carrier.pos.x + back * distX, y: carrier.pos.y + dy };
        if (!onPitch(f, s) || occAt(idx, s)) continue;
        const unmarked = idx.theirTz[sqKey(f, s)]! === 0;
        addSpot(s, 'screen', unmarked ? 9 : 4);
      }
    }
    // 2. Pressure cage corners / tag carrier.
    for (const n of neighbours(f, carrier.pos)) {
      if (!occAt(idx, n)) addSpot(n, 'tag carrier', 7);
    }
  } else if (looseBall) {
    for (const n of neighbours(f, looseBall)) {
      addSpot(n, 'protect ball', 8);
    }
  }

  // 3. ASSIST SPOTS: squares adjacent to an enemy who is already adjacent to another standing friendly!
  //    Turning a 1-die block into a 2-die block is one of the highest-EV plays in Blood Bowl.
  const assistTargets = new Set<string>();
  for (const e of enemies) {
    if (!e.pos) continue;
    const adjOurs = idx.ourPitch.filter((p) => p.pos && p.stance === 'standing' && distance(p.pos, e.pos!) === 1);
    if (adjOurs.length > 0 && adjOurs.some((p) => !p.activated)) {
      assistTargets.add(e.id);
      for (const n of neighbours(f, e.pos)) {
        if (!onPitch(f, n) || occAt(idx, n)) continue;
        // Prefer squares NOT adjacent to other enemies (so the assist actually counts!).
        const enemyMarks = idx.theirTz[sqKey(f, n)]!;
        if (enemyMarks === 1) {
          addSpot(n, 'assist block', e.id === carrier?.id ? 11 : 8);
        }
      }
    }
  }

  for (const p of free) {
    if (p.stance !== 'standing' || !p.pos) continue;
    const isCarrier = carrier?.id === p.id;
    const sr = safeRoutes.get(p.id)!;
    const fr = fullRoutes.get(p.id)!;

    if (isCarrier) {
      // Carrier: prioritize scoring squares (even at lower chance), safe forward squares, center lane over sidelines!
      const cands: FastRoute[] = [];
      for (let i = 0; i < fr.list.length; i++) {
        const r = fr.list[i]!;
        if (r.len === 0) continue;
        const minC = isScoringSquare(f, side, r.square) ? 0.35 : cfg.minMoveChance;
        if (r.chance >= minC) cands.push(r);
      }
      cands.sort((a, b) => {
        const aScore = isScoringSquare(f, side, a.square) ? 1 : 0;
        const bScore = isScoringSquare(f, side, b.square) ? 1 : 0;
        if (bScore !== aScore) return bScore - aScore;
        const aProg = progressOf(f, side, a.square);
        const bProg = progressOf(f, side, b.square);
        const aSide = isOnSideline(f, a.square) ? -3 : 0;
        const bSide = isOnSideline(f, b.square) ? -3 : 0;
        return (bProg + bSide) - (aProg + aSide) || b.chance - a.chance;
      });
      const picked: FastRoute[] = [];
      for (let i = 0; i < cands.length; i++) {
        const r = cands[i]!;
        if (picked.length >= 8) break;
        if (isScoringSquare(f, side, r.square)) {
          picked.push(r);
          continue;
        }
        let dup = false;
        for (let j = 0; j < picked.length; j++) {
          const q = picked[j]!;
          if (Math.abs(q.square.x - r.square.x) <= 1 && Math.abs(q.square.y - r.square.y) <= 1 && q.chance >= r.chance) {
            dup = true;
            break;
          }
        }
        if (!dup) picked.push(r);
      }
      for (const r of picked) {
        add({
          why: isScoringSquare(f, side, r.square) ? 'score touchdown' : 'advance carrier',
          playerId: p.id,
          kind: 'move',
          path: r.path,
          dest: r.square,
          walkChance: r.chance,
          dodges: r.dodges,
          rushes: r.rushes,
        });
      }
    } else {
      // Non-carrier positioning moves.
      const ranked: { r: FastRoute; why: string; score: number }[] = [];
      for (const sp of spots) {
        const r = sr.byKey[sp.s.x * wid + sp.s.y];
        if (!r || r.chance < 0.65 || r.len === 0) continue;
        // Avoid accidentally walking over a loose ball when positioning.
        if (looseBall && r.path.some((q) => sameSquare(q, looseBall))) continue;
        // Penalize sideline exposure next to enemies.
        const sidePen = isOnSideline(f, sp.s) && enemies.some((e) => e.pos && distance(e.pos, sp.s) <= 2) ? 4 : 0;
        ranked.push({ r, why: sp.why, score: sp.prio + r.chance * 4 - r.len * 0.2 - sidePen });
      }
      ranked.sort((a, b) => b.score - a.score);
      for (const item of ranked.slice(0, 4)) {
        add({
          why: item.why,
          playerId: p.id,
          kind: 'move',
          path: item.r.path,
          dest: item.r.square,
          walkChance: item.r.chance,
          dodges: item.r.dodges,
          rushes: item.r.rushes,
        });
      }
    }

    // Blocks (avoid uphill 2-die against us unless desperate).
    if (!isCarrier) {
      for (const e of enemies) {
        if (!e.pos || distance(p.pos, e.pos) !== 1) continue;
        const bc = blockDiceCount(board, p, e);
        const surf = canSurf(board, p.pos, e.pos);
        // Never offer uphill 2-die/3-die blocks in search unless it's a surf (impossible uphill? still skip).
        if (bc.chooser !== side && bc.dice >= 2) continue;
        add({
          why: surf ? `surf ${e.id}` : `block ${e.id}`,
          playerId: p.id,
          kind: 'block',
          path: [],
          dest: { ...p.pos },
          targetId: e.id,
          walkChance: 1,
          dodges: 0,
          rushes: 0,
        });
      }
    }
  }

  // --- BLITZES ---
  if (!team.blitzUsed) {
    const blitzTargets = enemies.filter((e) => {
      if (!e.pos) return false;
      if (theirBall && carrier?.pos) return distance(e.pos, carrier.pos) <= 1 || isOnSideline(f, e.pos);
      if (ourBall && carrier?.pos) return distance(e.pos, carrier.pos) <= 2 || isOnSideline(f, e.pos);
      if (looseBall) return distance(e.pos, looseBall) <= 2 || isOnSideline(f, e.pos);
      return isOnSideline(f, e.pos);
    });
    for (const p of free) {
      if (p.stance !== 'standing' || !p.pos || p.id === carrier?.id) continue;
      const fr = fullRoutes.get(p.id)!;
      for (const e of blitzTargets) {
        if (!e.pos) continue;
        const pPos: Square = p.pos;
        let bestR: FastRoute | null =
          distance(pPos, e.pos) === 1 ? { square: pPos, len: 0, path: [], chance: 1, dodges: 0, rushes: 0 } : null;
        let bestScore = bestR ? 10 + (canSurf(board, pPos, e.pos) ? 15 : 0) : -Infinity;
        for (const n of neighbours(f, e.pos)) {
          const r = fr.byKey[n.x * wid + n.y];
          if (!r || r.len > effMa(p) + 1 || r.chance < cfg.minMoveChance) continue;
          const surfBonus = canSurf(board, n, e.pos) ? 10 : 0;
          // Evaluate actual block dice from this square (prefers squares with assists!).
          p.pos = n;
          const bc = blockDiceCount(board, p, e);
          p.pos = pPos;
          const diceBonus = bc.chooser === side ? (bc.dice >= 2 ? 6 + bc.dice : 0) : -8 * bc.dice;
          const s = r.chance * 12 + diceBonus + surfBonus;
          if (s > bestScore) {
            bestScore = s;
            bestR = r;
          }
        }
        if (!bestR) continue;
        add({
          why: canSurf(board, bestR.square, e.pos) ? `blitz surf ${e.id}` : `blitz ${e.id}`,
          playerId: p.id,
          kind: 'blitz',
          path: bestR.path,
          dest: bestR.square,
          targetId: e.id,
          finish: { type: 'blitzBlock' },
          walkChance: bestR.chance,
          dodges: bestR.dodges,
          rushes: bestR.rushes,
        });
      }
    }
  }

  // --- PICKUP / SECURE ---
  if (looseBall) {
    const lbk = looseBall.x * wid + looseBall.y;
    for (const p of free) {
      if (p.stance !== 'standing' || !p.pos) continue;
      const fr = fullRoutes.get(p.id)!;
      const r = sameSquare(p.pos, looseBall) ? null : fr.byKey[lbk];
      if (!r || r.chance < 0.3) continue;
      const useSecure = !team.secureUsed && r.dodges === 0 && r.rushes <= 1;
      add({
        why: useSecure ? 'secure ball' : 'pick up ball',
        playerId: p.id,
        kind: useSecure ? 'secure' : 'move',
        path: r.path,
        dest: { ...looseBall },
        finish: { type: 'pickup' },
        walkChance: r.chance,
        dodges: r.dodges,
        rushes: r.rushes,
      });
    }
  }

  // --- HANDOFF & QUICK/SHORT PASS ---
  if (ourBall && carrier && !carrier.activated && carrier.stance === 'standing' && carrier.pos) {
    const fr = fullRoutes.get(carrier.id);
    for (const mate of idx.ourPitch) {
      if (mate.id === carrier.id || !mate.pos || mate.stance !== 'standing') continue;
      if (!team.handoffUsed && fr) {
        let reach: FastRoute | null =
          distance(carrier.pos, mate.pos) === 1
            ? { square: carrier.pos, len: 0, path: [], chance: 1, dodges: 0, rushes: 0 }
            : null;
        if (!reach) {
          for (const n of neighbours(f, mate.pos)) {
            if (occAt(idx, n)) continue;
            const r = fr.byKey[n.x * wid + n.y];
            if (r && r.chance >= cfg.minMoveChance && (!reach || r.chance > reach.chance)) reach = r;
          }
        }
        if (reach) {
          add({
            why: `hand-off to ${mate.id}`,
            playerId: carrier.id,
            kind: 'handoff',
            path: reach.path,
            dest: reach.square,
            finish: { type: 'handoff', targetId: mate.id },
            walkChance: reach.chance,
            dodges: reach.dodges,
            rushes: reach.rushes,
          });
        }
      }
      if (!team.passUsed) {
        const range = passRange(carrier.pos, mate.pos);
        if (range === 'quick' || range === 'short') {
          add({
            why: `pass to ${mate.id}`,
            playerId: carrier.id,
            kind: 'pass',
            path: [],
            dest: { ...carrier.pos },
            finish: { type: 'pass', square: mate.pos, receiverId: mate.id },
            walkChance: 1,
            dodges: 0,
            rushes: 0,
          });
        }
      }
    }
  }

  return out;
}

interface BeamNode {
  firstPlan: CandidatePlan;
  board: BotView;
  pSurvive: number;
  evAcc: number;
  score: number;
  depth: number;
}

/**
 * Search the current turn using Beam Search with exact cumulative turnover
 * probability. Returns the best first activation, or null to end the turn.
 */
export function searchTurn(
  view: BotView,
  prep: EvalPrep,
  legal: readonly { type: string; playerId?: string; kind?: string; target?: string }[],
  cfg: SearchConfig = DEFAULT_SEARCH_CONFIG,
  precomputedSafe?: Map<string, FastRoutes>,
  precomputedGrid?: MoveGrid,
): SearchResult | null {
  const stopScore = evaluateBoard(view, prep);
  const rootCands = generateCandidates(view, prep, cfg, legal, precomputedSafe, precomputedGrid);
  if (!rootCands.length) return null;

  // Score all root candidates at depth 1 (with turnover opportunity cost!).
  const scoredRoot: BeamNode[] = [];
  for (const plan of rootCands) {
    const res = imaginePlan(view, plan, prep, { evaluateNow: true });
    const rem = res.continueChance > 0 ? countUnactivated(res.continueBoard, prep.side) : 0;
    const leafEval = res.continueChance > 0 ? evaluateBoard(res.continueBoard, prep) + res.continueBonus + PER_UNACTIVATED * rem : 0;
    const cagePot = res.continueChance > 0 ? estimateCagePotential(res.continueBoard, prep) : 0;
    const score = res.terminalEv + res.continueChance * (leafEval + cagePot * 0.55);
    scoredRoot.push({
      firstPlan: plan,
      board: res.continueBoard,
      pSurvive: res.continueChance,
      evAcc: res.terminalEv + res.continueChance * res.continueBonus,
      score,
      depth: 1,
    });
  }
  scoredRoot.sort((a, b) => b.score - a.score);

  let bestNode = scoredRoot[0]!;
  // Beam of continuing nodes for deeper multi-activation search.
  let beam = scoredRoot.filter((n) => n.pSurvive >= 0.45 && countUnactivated(n.board, prep.side) > 0).slice(0, cfg.beamWidth);

  for (let depth = 2; depth <= cfg.maxDepth && beam.length > 0; depth++) {
    const nextBeam: BeamNode[] = [];
    for (const node of beam) {
      const subCands = generateCandidates(node.board, prep, cfg);
      if (!subCands.length) continue;

      // Quickly rank sub-candidates by immediate outcome score, keep top `perNodeExpand`.
      const quick: { res: ReturnType<typeof imaginePlan>; score: number }[] = [];
      for (const p of subCands) {
        const res = imaginePlan(node.board, p, prep, { evaluateNow: true });
        const rem = res.continueChance > 0 ? countUnactivated(res.continueBoard, prep.side) : 0;
        const contScore = res.continueChance > 0 ? evaluateBoard(res.continueBoard, prep) + res.continueBonus + PER_UNACTIVATED * rem : 0;
        const localScore = res.terminalEv + res.continueChance * contScore;
        quick.push({ res, score: localScore });
      }
      quick.sort((a, b) => b.score - a.score);

      for (const q of quick.slice(0, cfg.perNodeExpand)) {
        const newPSurvive = node.pSurvive * q.res.continueChance;
        const newEvAcc = node.evAcc + node.pSurvive * (q.res.terminalEv + q.res.continueChance * q.res.continueBonus);
        const rem = newPSurvive > 0 ? countUnactivated(q.res.continueBoard, prep.side) : 0;
        const contEval = newPSurvive > 0 ? evaluateBoard(q.res.continueBoard, prep) + PER_UNACTIVATED * rem : 0;
        const totalScore = newEvAcc + newPSurvive * contEval;

        const child: BeamNode = {
          firstPlan: node.firstPlan,
          board: q.res.continueBoard,
          pSurvive: newPSurvive,
          evAcc: newEvAcc,
          score: totalScore,
          depth,
        };
        if (child.score > bestNode.score) {
          bestNode = child;
        }
        if (newPSurvive >= 0.45 && rem > 0) {
          nextBeam.push(child);
        }
      }
    }
    nextBeam.sort((a, b) => b.score - a.score);
    // Keep diverse firstPlans in the beam (at most 2 per firstPlan).
    const kept: BeamNode[] = [];
    const counts = new Map<string, number>();
    for (const n of nextBeam) {
      const k = `${n.firstPlan.playerId}|${n.firstPlan.kind}|${n.firstPlan.dest.x},${n.firstPlan.dest.y}`;
      const c = counts.get(k) ?? 0;
      if (c >= 2) continue;
      counts.set(k, c + 1);
      kept.push(n);
      if (kept.length >= cfg.beamWidth) break;
    }
    beam = kept;
  }

  // Apples-to-apples check against ending the turn now (remove unactivated-player credit from the starting count).
  const restCredit = PER_UNACTIVATED * Math.max(0, countUnactivated(view, prep.side) - 1);
  if (bestNode.score - restCredit <= stopScore + 0.05) return null;
  return {
    plan: bestNode.firstPlan,
    value: bestNode.score,
    depthReached: bestNode.depth,
  };
}
