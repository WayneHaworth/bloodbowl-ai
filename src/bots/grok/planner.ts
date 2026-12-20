// Turn-level Beam Search with exact chance-node EV, turnover opportunity cost, and push continuation.

import {
  carrier,
  distance,
  effMa,
  isScoringSquare,
  onPitchPlayers,
  player,
  sameSquare,
  type Action,
  type BotView,
  type Side,
} from '../../engine/index.ts';
import { carrierEnemyCache, distToEndZone, evalBoard, matchContext } from './eval.ts';
import { oppScoreProbNextTurn } from './threat.ts';
import { generateMacros, type Macro } from './macros.ts';

interface BeamNode {
  view: BotView;
  pSurv: number;
  evOffset: number;
  firstMacro: Macro;
  stopEv: number;
  rankEv: number;
}

/** Count unactivated non-stunned teammates who would lose their turn on a turnover. */
function countUnactivated(view: BotView, mySide: Side): number {
  let n = 0;
  for (const p of onPitchPlayers(view, mySide)) {
    if (!p.activated && p.stance !== 'stunned') n++;
  }
  return n;
}

/**
 * Multi-activation turn-level Beam Search.
 * Returns the best first Macro to execute, or null if ending the turn now is optimal.
 */
function isScoringChain(m: Macro, mySide: Side): boolean {
  if (m.kind !== 'handoff' && m.kind !== 'pass') return false;
  const c = carrier(m.okState);
  if (!c || c.side !== mySide || !c.pos || c.activated || c.stance === 'stunned') return false;
  return distToEndZone(m.okState, mySide, c.pos.x) <= effMa(c) + 2;
}

export function planNextMacro(view: BotView, mySide: Side): { macro: Macro | null; reason: string } {
  const ctx = matchContext(view, mySide);
  const rootCache = carrierEnemyCache(view, mySide);
  const rootCarrier = carrier(view);
  const rootOnDefense = rootCarrier !== undefined && rootCarrier !== null && rootCarrier.side !== mySide;
  const rootOppThreat = rootOnDefense ? oppScoreProbNextTurn(view, mySide) : undefined;
  const stopNowEv = evalBoard(
    view,
    mySide,
    rootCache
      ? { exactDanger: true, exactThreat: true, enemyCache: rootCache }
      : { exactDanger: true, exactThreat: true, ...(rootOppThreat !== undefined ? { oppThreatOverride: rootOppThreat } : {}) },
  );

  const rootMacros = generateMacros(view, mySide, 26);
  if (rootMacros.length === 0) {
    return { macro: null, reason: 'no useful activations; end turn' };
  }

  // With rootCache precomputed, exactDanger is O(1) (~0.02ms) for any state where our carrier exists!
  const evalCached = (v: BotView): number =>
    evalBoard(v, mySide, rootCache ? { exactDanger: true, exactThreat: true, enemyCache: rootCache } : { exactDanger: false, exactThreat: true });
  const evalRoot = (v: BotView): number =>
    evalBoard(v, mySide, rootCache ? { exactDanger: true, exactThreat: true, enemyCache: rootCache } : { exactDanger: true, exactThreat: true });

  // Evaluate a turnover failure state, including match-context horizon opportunity cost!
  const lostUnitCost = ctx.isFinalTurnOfHalf ? 0 : ctx.isLastTurnOfHalf ? 14 : 36;
  const evalFail = (failView: BotView): number => {
    const base = rootOppThreat !== undefined
      ? evalBoard(failView, mySide, { exactDanger: false, exactThreat: true, oppThreatOverride: rootOppThreat })
      : evalCached(failView);
    if (lostUnitCost === 0) return base;
    const lost = countUnactivated(failView, mySide);
    return base - lost * lostUnitCost;
  };
  const minPSurv = ctx.isLastTurnOfHalf ? 0.06 : 0.2;

  let beam: BeamNode[] = [];
  let bestStopEv = stopNowEv;
  let bestFirst: Macro | null = null;

  for (const m of rootMacros) {
    const failVal = m.pFail > 1e-6 && m.failState ? evalFail(m.failState) : 0;
    const altVal = m.pAlt > 1e-6 && m.altState ? evalCached(m.altState) : 0;
    const okVal = evalRoot(m.okState) + (m.okBonus ?? 0);

    const stopEv = m.pOk * okVal + m.pAlt * altVal + m.pFail * failVal - m.rrCost;
    if (stopEv > bestStopEv + 1e-6) {
      bestStopEv = stopEv;
      bestFirst = m;
    }

    if (m.okState.teams[mySide].score > view.teams[mySide].score) {
      continue;
    }

    const chain = ctx.isLastTurnOfHalf && isScoringChain(m, mySide);
    const pContinue = m.pOk + m.pAlt;
    if (pContinue > minPSurv) {
      const evOffset = m.pFail * failVal + m.pAlt * (altVal - okVal) - m.rrCost;
      let coordBonus = m.pFail < 1e-6 ? 32 : 0;
      if (m.label.startsWith('advance-cage') || m.label.startsWith('pickup+run')) coordBonus += 110;
      if (m.label.startsWith('assist-carrier') || m.kind === 'handoff' || m.kind === 'pass') coordBonus += 95;
      if (chain) coordBonus += 600;
      if (m.kind === 'blitz' && m.hint >= 200) coordBonus += 90;
      beam.push({
        view: m.okState,
        pSurv: pContinue,
        evOffset,
        firstMacro: m,
        stopEv,
        rankEv: stopEv + coordBonus,
      });
    }
  }

  const BEAM_WIDTH = 7;
  const MAX_DEPTH = 4;

  const pruneBeam = (nodes: BeamNode[], maxPerFirst: number): BeamNode[] => {
    nodes.sort((a, b) => b.rankEv - a.rankEv);
    const out: BeamNode[] = [];
    const perFirst = new Map<string, number>();
    for (const n of nodes) {
      if (n.pSurv <= minPSurv) continue;
      const fk = `${n.firstMacro.kind}:${n.firstMacro.playerId}:${n.firstMacro.label}`;
      const cnt = perFirst.get(fk) ?? 0;
      if (cnt >= maxPerFirst) continue;
      perFirst.set(fk, cnt + 1);
      out.push(n);
      if (out.length >= BEAM_WIDTH) break;
    }
    return out;
  };

  beam = pruneBeam(beam, 2);

  for (let depth = 2; depth <= MAX_DEPTH && beam.length > 0; depth++) {
    const nextBeam: BeamNode[] = [];
    const childLimit = depth === 2 ? 12 : 8;
    for (const node of beam) {
      const childMacros = generateMacros(node.view, mySide, childLimit);
      for (const m of childMacros) {
        const failVal = m.pFail > 1e-6 && m.failState ? evalFail(m.failState) : 0;
        const altVal = m.pAlt > 1e-6 && m.altState ? evalCached(m.altState) : 0;
        const okVal = evalCached(m.okState) + (m.okBonus ?? 0);

        const stepEv = m.pOk * okVal + m.pAlt * altVal + m.pFail * failVal - m.rrCost;
        const nodeStopEv = node.evOffset + node.pSurv * stepEv;
        if (nodeStopEv > bestStopEv + 1e-6) {
          bestStopEv = nodeStopEv;
          bestFirst = node.firstMacro;
        }

        if (m.okState.teams[mySide].score > node.view.teams[mySide].score) continue;

        const pContinue = m.pOk + m.pAlt;
        const nextPSurv = node.pSurv * pContinue;
        if (nextPSurv > minPSurv && depth < MAX_DEPTH) {
          const nextOffset = node.evOffset + node.pSurv * (m.pFail * failVal + m.pAlt * (altVal - okVal) - m.rrCost);
          nextBeam.push({
            view: m.okState,
            pSurv: nextPSurv,
            evOffset: nextOffset,
            firstMacro: node.firstMacro,
            stopEv: nodeStopEv,
            rankEv: nodeStopEv + (m.pFail < 1e-6 ? 15 : 0),
          });
        }
      }
    }
    beam = pruneBeam(nextBeam, 2);
  }

  if (!bestFirst) {
    return { macro: null, reason: `endTurn optimal (EV ${stopNowEv.toFixed(1)})` };
  }
  return {
    macro: bestFirst,
    reason: `${bestFirst.label} (EV ${bestStopEv.toFixed(1)} vs stop ${stopNowEv.toFixed(1)})`,
  };
}

export interface ActivePlan {
  macro: Macro;
  stepIdx: number;
  postIdx: number;
}

export function executeTurnAction(
  view: BotView,
  legal: readonly Action[],
  planRef: { current: ActivePlan | null; note: string },
): Action {
  const mySide = view.active;
  const act = view.activation;

  if (act) {
    const plan = planRef.current;
    if (plan && plan.macro.playerId === act.playerId) {
      const m = plan.macro;

      if (plan.stepIdx < m.path.length) {
        const nextSq = m.path[plan.stepIdx]!;
        const moveAct = legal.find((a) => a.type === 'moveTo' && sameSquare(a.square, nextSq));
        if (moveAct) {
          plan.stepIdx++;
          return moveAct;
        }
      }

      if (m.kind === 'blitz' && !act.blocked) {
        const bAct = legal.find((a) => a.type === 'blitzBlock');
        if (bAct) return bAct;
      }
      if (m.kind === 'handoff' && m.targetId) {
        const hAct = legal.find((a) => a.type === 'handoff' && a.targetId === m.targetId);
        if (hAct) {
          planRef.current = null;
          return hAct;
        }
      }
      if (m.kind === 'pass' && m.targetSquare) {
        const pAct = legal.find((a) => a.type === 'pass' && sameSquare(a.square, m.targetSquare!));
        if (pAct) {
          planRef.current = null;
          return pAct;
        }
      }

      if (m.postPath && plan.postIdx < m.postPath.length) {
        const nextSq = m.postPath[plan.postIdx]!;
        const moveAct = legal.find((a) => a.type === 'moveTo' && sameSquare(a.square, nextSq));
        if (moveAct) {
          plan.postIdx++;
          return moveAct;
        }
      }
    }

    const p = player(view, act.playerId);
    if (view.ball.carrier === p.id) {
      const scoreMove = legal.find((a) => a.type === 'moveTo' && isScoringSquare(view.format, mySide, a.square));
      if (scoreMove) return scoreMove;
    }
    if (act.kind === 'secure' && view.ball.pos) {
      const toBall = legal.find((a) => a.type === 'moveTo' && sameSquare(a.square, view.ball.pos!));
      if (toBall) return toBall;
      const closer = legal
        .filter((a): a is Extract<Action, { type: 'moveTo' }> => a.type === 'moveTo')
        .sort((a, b) => distance(a.square, view.ball.pos!) - distance(b.square, view.ball.pos!))[0];
      if (closer) return closer;
    }

    planRef.current = null;
    const endAct = legal.find((a) => a.type === 'endActivation');
    return endAct ?? legal[0]!;
  }

  planRef.current = null;
  const { macro, reason } = planNextMacro(view, mySide);
  planRef.current = macro ? { macro, stepIdx: 0, postIdx: 0 } : null;
  planRef.note = reason;

  if (!macro) {
    const endT = legal.find((a) => a.type === 'endTurn');
    return endT ?? legal[0]!;
  }

  const activateAct = legal.find((a) => {
    if (a.type !== 'activate') return false;
    if (a.playerId !== macro.playerId) return false;
    if (a.kind !== macro.kind) return false;
    if (macro.kind === 'block' || macro.kind === 'blitz') return a.target === macro.targetId;
    return true;
  });

  if (activateAct) return activateAct;

  planRef.current = null;
  const endT = legal.find((a) => a.type === 'endTurn');
  return endT ?? legal[0]!;
}
