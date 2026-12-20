// Exact Level-4 next-turn scoring probability estimator for Kip v15 (ultra-fast A*-pruned DP).
// Computes exact next-turn TD probability (direct run, handoff, pass, loose-ball steal)
// using engine odds.ts formulas and Chebyshev-pruned forward reachability.

import {
  ballLoose,
  ballSquare,
  carrier,
  catchChance,
  distance,
  dodgeMod,
  effMa,
  hasSkill,
  hasTackleZone,
  isScoringSquare,
  markersOf,
  onPitchPlayers,
  other,
  passCompletion,
  passRange,
  pickupMod,
  sequenceChance,
  type BotView,
  type Player,
  type RollStep,
  type Side,
  type Square,
} from '../../engine/index.ts';
import { scratchBoard } from '../kit/danger.ts';

function distToEZ(view: BotView, side: Side, x: number): number {
  return side === 'home' ? view.format.length - 1 - x : x;
}

function freshCopy(p: Player): Player {
  return {
    ...p,
    stance: 'standing',
    dodgeSkillUsed: false,
    breakTackleUsed: false,
  };
}

interface ReachNode {
  x: number;
  y: number;
  rolls: RollStep[];
  rk: string;
  chance: number;
  steps: number;
}

/**
 * Shared integer-indexed A*-pruned reachability DP.
 * Supports reaching:
 *  - goalKind 'ez': any square with x === goalX
 *  - goalKind 'adj': any square adjacent to (goalX, goalY) (for handoffs)
 *  - goalKind 'sq': exact square (goalX, goalY) (for loose-ball pickup)
 */
function reachGoalProb(
  view: BotView,
  p: Player,
  maLeft: number,
  rushesLeft: number,
  teamRerolls: number,
  goalKind: 'ez' | 'adj' | 'sq',
  goalX: number,
  goalY: number,
): { chance: number; steps: number } {
  if (!p.pos) return { chance: 0, steps: 0 };
  const f = view.format;
  const px = p.pos.x;
  const py = p.pos.y;

  const isGoal = (x: number, y: number): boolean => {
    if (goalKind === 'ez') return x === goalX;
    if (goalKind === 'sq') return x === goalX && y === goalY;
    const dx = Math.abs(x - goalX);
    const dy = Math.abs(y - goalY);
    return dx <= 1 && dy <= 1 && (dx + dy > 0);
  };

  const minDistToGoal = (x: number, y: number): number => {
    if (goalKind === 'ez') return Math.abs(x - goalX);
    const d = Math.max(Math.abs(x - goalX), Math.abs(y - goalY));
    return goalKind === 'sq' ? d : Math.max(0, d - 1);
  };

  if (isGoal(px, py)) return { chance: 1, steps: 0 };
  const budget = maLeft + rushesLeft;
  if (minDistToGoal(px, py) > budget) return { chance: 0, steps: 0 };

  const W = f.width;
  const L = f.length;
  const N = L * W;
  const occupied = new Uint8Array(N);
  for (const q of view.players) {
    if (q.location === 'pitch' && q.pos && q.id !== p.id) {
      occupied[q.pos.x * W + q.pos.y] = 1;
    }
  }

  const oppTz = new Uint8Array(N);
  const oppTackle = new Uint8Array(N);
  const oppSide = other(p.side);
  for (const e of view.players) {
    if (e.side !== oppSide || e.location !== 'pitch' || !e.pos || !hasTackleZone(e)) continue;
    const hasT = hasSkill(e, 'Tackle') ? 1 : 0;
    const ex = e.pos.x;
    const ey = e.pos.y;
    for (let dx = -1; dx <= 1; dx++) {
      const nx = ex + dx;
      if (nx < 0 || nx >= L) continue;
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        const ny = ey + dy;
        if (ny < 0 || ny >= W) continue;
        const idx = nx * W + ny;
        oppTz[idx]!++;
        if (hasT) oppTackle[idx] = 1;
      }
    }
  }

  const rerolls = {
    team: teamRerolls,
    dodgeSkill: true,
    breakTackle: true,
    veteran: false,
  };
  const priced = new Map<string, number>();
  const price = (rolls: RollStep[], rk: string): number => {
    let c = priced.get(rk);
    if (c === undefined) {
      c = sequenceChance(p, rolls, rerolls);
      priced.set(rk, c);
    }
    return c;
  };

  let layer = new Map<number, ReachNode>();
  layer.set(px * W + py, { x: px, y: py, rolls: [], rk: '', chance: 1, steps: 0 });

  let bestChance = 0;
  let bestSteps = 0;

  for (let k = 1; k <= budget; k++) {
    const rem = budget - k;
    const rush = k > maLeft;
    const next = new Map<number, ReachNode>();

    for (const node of layer.values()) {
      if (node.chance <= bestChance + 1e-6) continue;
      const fromIdx = node.x * W + node.y;
      const leaving = oppTz[fromIdx]! > 0;
      const tackle = oppTackle[fromIdx]! > 0;

      for (let dx = -1; dx <= 1; dx++) {
        const nx = node.x + dx;
        if (nx < 0 || nx >= L) continue;
        if (goalKind === 'ez' && Math.abs(nx - goalX) > rem) continue;

        for (let dy = -1; dy <= 1; dy++) {
          if (dx === 0 && dy === 0) continue;
          const ny = node.y + dy;
          if (ny < 0 || ny >= W) continue;
          if (goalKind !== 'ez' && minDistToGoal(nx, ny) > rem) continue;
          const nIdx = nx * W + ny;
          if (occupied[nIdx]) continue;

          let rolls = node.rolls;
          let rk = node.rk;
          let chance = node.chance;
          if (rush || leaving) {
            rolls = [...node.rolls];
            if (rush) {
              rolls.push({ kind: 'rush', mod: 0 });
              rk += 'r,';
            }
            if (leaving) {
              const mod = dodgeMod(view, p, { x: nx, y: ny });
              rolls.push({ kind: 'dodge', mod, tackleNegated: tackle });
              rk += `d${mod}${tackle ? 't' : ''},`;
            }
            chance = price(rolls, rk);
          }

          if (chance <= bestChance + 1e-6) continue;

          if (isGoal(nx, ny)) {
            if (chance > bestChance) {
              bestChance = chance;
              bestSteps = k;
              if (bestChance >= 0.999) return { chance: 1, steps: k };
            }
            continue;
          }

          const old = next.get(nIdx);
          if (!old || chance > old.chance) {
            next.set(nIdx, { x: nx, y: ny, rolls, rk, chance, steps: k });
          }
        }
      }
    }
    if (next.size === 0) break;
    layer = next;
  }

  return { chance: bestChance, steps: bestSteps };
}

export function reachEndZoneProb(
  view: BotView,
  p: Player,
  maLeft: number,
  rushesLeft: number,
  teamRerolls: number,
): number {
  const ezX = p.side === 'home' ? view.format.length - 1 : 0;
  return reachGoalProb(view, p, maLeft, rushesLeft, teamRerolls, 'ez', ezX, 0).chance;
}

/**
 * Estimate the probability that `oppSide` scores a touchdown on their very next turn.
 */
export function oppScoreProbNextTurn(view: BotView, mySide: Side): number {
  const oppSide = other(mySide);
  const f = view.format;
  const oppTeam = view.teams[oppSide];
  const oppTurnsLeft = Math.max(0, f.turnsPerHalf - oppTeam.turn - (oppTeam.skipNextTurn ? 1 : 0));
  if (oppTurnsLeft <= 0) return 0;

  const oppRR = oppTeam.rerollsLeft + oppTeam.driveRerolls > 0 ? 1 : 0;
  const c = carrier(view);
  const oppPitch = onPitchPlayers(view, oppSide);

  // Case A: Opponent has the ball.
  if (c && c.side === oppSide && c.pos && c.stance !== 'stunned') {
    const cMa = Math.max(0, effMa(c) - (c.stance === 'prone' ? 3 : 0));
    const cDistEZ = distToEZ(view, oppSide, c.pos.x);

    let pDirect = 0;
    if (cDistEZ <= cMa + 2) {
      pDirect = reachEndZoneProb(view, freshCopy(c), cMa, 2, oppRR);
      if (pDirect >= 0.98) return pDirect;
    }

    const maxPassReach = c.pa !== null && c.pa <= 5 ? cMa + 10 : cMa + 3;
    const recvs: { e: Player; eMa: number; dCE: number; eDistEZ: number }[] = [];
    for (const e of oppPitch) {
      if (e.id === c.id || !e.pos || e.stance === 'stunned') continue;
      const eMa = Math.max(0, effMa(e) - (e.stance === 'prone' ? 3 : 0));
      const eDistEZ = distToEZ(view, oppSide, e.pos.x);
      if (eDistEZ > eMa + 2) continue;
      const dCE = distance(c.pos, e.pos);
      if (dCE > maxPassReach) continue;
      recvs.push({ e, eMa, dCE, eDistEZ });
    }
    if (recvs.length > 2) {
      recvs.sort((a, b) => a.eDistEZ - b.eDistEZ);
      recvs.length = 2;
    }

    let bestCombo = 0;
    for (const { e, eMa, dCE } of recvs) {
      if (!e.pos) continue;
      const pRecvScore = isScoringSquare(f, oppSide, e.pos)
        ? 1
        : reachEndZoneProb(view, freshCopy(e), eMa, 2, 0);
      if (pRecvScore < 0.15) continue;

      // 1. Handoff route (A*-pruned adjacency reachability, zero full-pitch routes()!).
      if (dCE <= cMa + 3) {
        const bestAdj = reachGoalProb(view, freshCopy(c), cMa, 2, oppRR, 'adj', e.pos.x, e.pos.y).chance;
        if (bestAdj > 0.15) {
          const pCatch = catchChance(view, e, e.pos, 0, {
            team: bestAdj >= 0.99 ? oppRR : 0,
            veteran: e.veteran && !e.veteranUsed,
          });
          const pHO = bestAdj * pCatch * pRecvScore;
          if (pHO > bestCombo) bestCombo = pHO;
        }
      }

      // 2. Pass route.
      if (c.pa !== null && c.pa <= 5) {
        let bestPass = 0;
        const curRng = passRange(c.pos, e.pos);
        if (curRng && curRng !== 'bomb') {
          const pComp = passCompletion(view, c, e, {
            team: oppRR,
            veteran: c.veteran && !c.veteranUsed,
          });
          bestPass = pComp * pRecvScore;
        }
        if (dCE > 3 && markersOf(view, oppSide, c.pos).length === 0) {
          const step = Math.min(cMa, dCE - 3);
          const dx = e.pos.x - c.pos.x;
          const dy = e.pos.y - c.pos.y;
          const maxD = Math.max(Math.abs(dx), Math.abs(dy));
          const tx = Math.max(0, Math.min(f.length - 1, Math.round(c.pos.x + (dx * step) / maxD)));
          const ty = Math.max(0, Math.min(f.width - 1, Math.round(c.pos.y + (dy * step) / maxD)));
          const throwSq: Square = { x: tx, y: ty };
          const rng = passRange(throwSq, e.pos);
          if (rng && rng !== 'bomb' && markersOf(view, oppSide, throwSq).length === 0) {
            const sc = scratchBoard(view);
            const cSc = sc.players.find((q) => q.id === c.id)!;
            cSc.pos = throwSq;
            const eSc = sc.players.find((q) => q.id === e.id)!;
            const pComp = passCompletion(sc, cSc, eSc, {
              team: oppRR,
              veteran: c.veteran && !c.veteranUsed,
            });
            const pMovePass = pComp * pRecvScore * 0.92;
            if (pMovePass > bestPass) bestPass = pMovePass;
          }
        }
        if (bestPass > bestCombo) bestCombo = bestPass;
      }
    }

    const top = Math.max(pDirect, bestCombo);
    const second = Math.min(pDirect, bestCombo);
    return Math.min(1, top + second * 0.25 * (1 - top));
  }

  // Case B: Loose ball - can an opponent pick it up and score next turn?
  const bSq = ballSquare(view);
  if (ballLoose(view) && bSq) {
    const ballDistEZ = distToEZ(view, oppSide, bSq.x);
    let bestLoose = 0;
    for (const e of oppPitch) {
      if (!e.pos || e.stance === 'stunned') continue;
      const eMa = Math.max(0, effMa(e) - (e.stance === 'prone' ? 3 : 0));
      const dToBall = distance(e.pos, bSq);
      if (dToBall + ballDistEZ > eMa + 2) continue;

      const toBall = reachGoalProb(view, freshCopy(e), eMa, 2, 0, 'sq', bSq.x, bSq.y);
      if (toBall.chance < 0.2) continue;

      const pkMod = pickupMod(view, e, bSq);
      const pPk = sequenceChance(e, [{ kind: 'pickup', mod: pkMod }], {
        team: toBall.chance >= 0.99 ? oppRR : 0,
        veteran: e.veteran && !e.veteranUsed,
      });
      const remMa = Math.max(0, eMa - toBall.steps);
      const remRushes = Math.max(0, 2 - Math.max(0, toBall.steps - eMa));
      if (remMa + remRushes < ballDistEZ) continue;

      const sc = scratchBoard(view);
      const eSc = sc.players.find((q) => q.id === e.id)!;
      eSc.pos = bSq;
      eSc.stance = 'standing';
      const pPost = reachEndZoneProb(sc, freshCopy(eSc), remMa, remRushes, 0);
      const pTotal = toBall.chance * pPk * pPost;
      if (pTotal > bestLoose) bestLoose = pTotal;
    }
    return bestLoose;
  }

  return 0;
}

/**
 * Estimate our own probability of scoring on our very next turn (if carrier survives).
 */
export function myDirectScoreProbNextTurn(view: BotView, mySide: Side): number {
  const c = carrier(view);
  if (!c || c.side !== mySide || !c.pos || !hasTackleZone(c)) return 0;
  const f = view.format;
  const myTeam = view.teams[mySide];
  const myTurnsLeft = Math.max(1, f.turnsPerHalf - myTeam.turn + 1);
  if (myTurnsLeft <= 1) return 0;
  const cMa = effMa(c);
  if (distToEZ(view, mySide, c.pos.x) > cMa + 2) return 0;
  const myRR = myTeam.rerollsLeft + myTeam.driveRerolls > 0 ? 1 : 0;
  return reachEndZoneProb(view, freshCopy(c), cMa, 2, myRR);
}
