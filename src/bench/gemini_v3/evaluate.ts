// Rich tactical board evaluation for Blood Bowl 7s (GrodBot-inspired).
// Units: touchdown = 100.
//
// Evaluates:
// - Role-weighted material (ST, MA, AG, AV, skills) + numerical advantage
// - Offense: possession, progress, 1-turn scoring corridor, clock pressure,
//   exact blitz danger, cage corner coverage, sideline surf risk, receiver threat
// - Defense: opponent scoring threat, progress through our tackle zones,
//   spaced 2-square defensive screen, safe carrier tagging, avoiding bad basing
// - Loose ball: race to recover + tackle zones covering the ball
// - Re-roll economy: remaining team re-rolls valued by turns left

import {
  blockDiceCount,
  blockOdds,
  distance,
  effMa,
  hasSkill,
  hasTackleZone,
  isScoringSquare,
  neighbours,
  onPitch,
  type BotView,
  type Player,
  type Side,
  type Square,
} from '../../engine/index.ts';
import { enemyRoutes } from '../../bot/danger.ts';
import type { Route } from '../../bot/pathfind.ts';
import {
  RUSH_ODDS,
  distToEndZone,
  forwardDir,
  indexBoard,
  isOnSideline,
  occAt,
  playerValue,
  progressOf,
  sqKey,
  type BoardIndex,
} from './board.ts';
import type { EvalWeights } from './types.ts';

export const TD_VALUE = 100;

export interface EvalPrep {
  side: Side;
  them: Side;
  turnsLeft: number;
  scoreDiff: number;
  weights: EvalWeights;
  /** Opponent movement routes from their current board positions (for fast blitz danger checks). */
  enemyArrive: Map<string, { ma: number; squares: Map<number, { steps: number; chance: number }> }>;
  /** Safe routes for our currently unactivated players (for imagining cage/screen completion). */
  ourSafe: Map<string, Map<number, Route>>;
}

export function prepareEval(
  view: BotView,
  weights: EvalWeights,
  ourRoutes: Map<string, Map<string, Route>>,
  forSide?: Side,
): EvalPrep {
  const f = view.format;
  const side = forSide ?? view.active;
  const them: Side = side === 'home' ? 'away' : 'home';
  const team = view.teams[side];
  const opp = view.teams[them];
  const turnsLeft = Math.max(1, f.turnsPerHalf - team.turn + 1);
  const scoreDiff = team.score - opp.score;

  const enemyArrive: EvalPrep['enemyArrive'] = new Map();
  const anyOurs = view.players.find((p) => p.side === side && p.location === 'pitch' && p.pos);
  if (anyOurs) {
    for (const [id, info] of enemyRoutes(view, anyOurs)) {
      const squares = new Map<number, { steps: number; chance: number }>();
      for (const [k, r] of info.routes) {
        squares.set(sqKey(f, r.square), { steps: r.path.length, chance: r.chance });
      }
      const e = view.players.find((p) => p.id === id);
      if (e) {
        enemyArrive.set(id, {
          ma: effMa(e) - (e.stance === 'prone' ? 3 : 0),
          squares,
        });
      }
    }
  }

  const ourSafe = new Map<string, Map<number, Route>>();
  for (const [id, rmap] of ourRoutes) {
    const m = new Map<number, Route>();
    for (const r of rmap.values()) {
      if (r.dodges === 0 && r.rushes === 0) m.set(sqKey(f, r.square), r);
    }
    ourSafe.set(id, m);
  }

  return { side, them, turnsLeft, scoreDiff, weights, enemyArrive, ourSafe };
}

/** Dynamic value of a team re-roll given turns left in the half. */
export function dynamicRerollValue(prep: EvalPrep): number {
  const halfFrac = Math.min(1, prep.turnsLeft / 4);
  return prep.weights.rerollValue * (0.45 + 0.55 * halfFrac);
}

/** Value of scoring a touchdown right now (clock-aware, never blindly stalling if vulnerable). */
export function scoreNowValue(prep: EvalPrep): number {
  // Always strongly value scoring in Blood Bowl 7s (short halves, high variance).
  // Only slightly prefer holding if winning with many turns left (safe clock management).
  if (prep.scoreDiff > 0 && prep.turnsLeft >= 3) return TD_VALUE - 4;
  return TD_VALUE;
}

/** Exact blitz danger: chance our carrier on `s` is knocked down next turn. */
export function carrierBlitzDanger(board: BotView, idx: BoardIndex, prep: EvalPrep, c: Player, s: Square): number {
  const f = idx.f;
  let surviveAdj = 1;
  let bestBlitz = 0;

  const freeAdj: Square[] = [];
  for (const n of neighbours(f, s)) {
    if (!occAt(idx, n)) freeAdj.push(n);
  }

  for (const e of idx.theirPitch) {
    if (!e.pos || e.stance === 'stunned') continue;
    if (e.stance === 'standing' && distance(e.pos, s) === 1) {
      surviveAdj *= 1 - knockChance(board, prep, e, e.pos, c);
      continue;
    }
    const arr = prep.enemyArrive.get(e.id);
    if (!arr) continue;
    const ma = Math.min(arr.ma, effMa(e) - (e.stance === 'prone' ? 3 : 0));
    let bestArrive = 0;
    let fromSq: Square | null = null;
    for (const n of freeAdj) {
      const r = arr.squares.get(sqKey(f, n));
      if (!r) continue;
      const ch = r.steps < ma ? r.chance : r.steps < ma + 2 ? r.chance * RUSH_ODDS : 0;
      if (ch > bestArrive) {
        bestArrive = ch;
        fromSq = n;
      }
    }
    if (fromSq && bestArrive > 0) {
      const kd = bestArrive * knockChance(board, prep, e, fromSq, c);
      if (kd > bestBlitz) bestBlitz = kd;
    }
  }
  return 1 - surviveAdj * (1 - bestBlitz);
}

function knockChance(board: BotView, prep: EvalPrep, e: Player, from: Square, c: Player): number {
  const pos = e.pos;
  const stance = e.stance;
  e.pos = from;
  e.stance = 'standing';
  const o = blockOdds(board, e, c, board.teams[prep.them].rerollsLeft > 0);
  e.pos = pos;
  e.stance = stance;
  return o.defenderDown + o.bothDown;
}

/**
 * Evaluate the board for `prep.side` if our turn ended now.
 */
export function evaluateBoard(board: BotView, prep: EvalPrep): number {
  const w = prep.weights;
  const idx = indexBoard(board, prep.side);
  const f = idx.f;
  let score = 0;

  // 1. Material (role-weighted) + numerical advantage (huge in Sevens).
  let ourStanding = 0;
  let theirStanding = 0;
  for (const p of idx.ourPitch) {
    const pv = playerValue(p);
    if (p.stance === 'standing') {
      ourStanding++;
      score += w.material * pv;
    } else if (p.stance === 'prone') {
      score += w.material * pv * w.proneShare;
    } else {
      score += w.material * pv * w.stunnedShare;
    }
  }
  for (const p of idx.theirPitch) {
    const pv = playerValue(p);
    if (p.stance === 'standing') {
      theirStanding++;
      score -= w.material * pv;
    } else if (p.stance === 'prone') {
      score -= w.material * pv * w.proneShare;
    } else {
      score -= w.material * pv * w.stunnedShare;
    }
  }
  score += w.manAdvantage * (ourStanding - theirStanding);

  // 2. Team re-roll economy.
  const myTeam = board.teams[prep.side];
  const oppTeam = board.teams[prep.them];
  const rrVal = dynamicRerollValue(prep);
  score += rrVal * (myTeam.rerollsLeft + myTeam.driveRerolls - oppTeam.rerollsLeft - oppTeam.driveRerolls);

  // 3. Ball situation.
  const c = idx.carrier;
  if (c?.pos && c.side === prep.side) {
    // --- OFFENSE ---
    const prog = progressOf(f, prep.side, c.pos);
    const go = distToEndZone(f, prep.side, c.pos);
    const reach = effMa(c);
    const later = prep.turnsLeft - 1;
    const behind = Math.max(0, go - later * reach);

    let held = w.possess + w.progress * Math.min(prog, f.length - f.endZoneDepth - 1);
    if (go <= reach) held += w.inScoreRange;
    else if (go <= reach + 2) held += w.inScoreRange * 0.55;
    held -= w.behindClock * behind;

    // Carrier blitz danger.
    const danger = carrierBlitzDanger(board, idx, prep, c, c.pos);
    const swingCost = Math.max(25, held + 18);
    const timeFactor = Math.min(1, 0.35 + 0.25 * later);
    score += held - w.danger * swingCost * timeFactor * danger;

    // Sideline penalty (crowd surf risk with the ball!).
    if (isOnSideline(f, c.pos)) {
      const enemyNear = idx.theirPitch.some((e) => e.pos && e.stance === 'standing' && distance(e.pos, c.pos!) <= 2);
      score -= w.carrierSideline * (enemyNear ? 1.5 : 0.7);
    }

    // Cage corner quality around carrier.
    const dir = forwardDir(prep.side);
    const corners: Square[] = [
      { x: c.pos.x + dir, y: c.pos.y - 1 },
      { x: c.pos.x + dir, y: c.pos.y + 1 },
      { x: c.pos.x - dir, y: c.pos.y - 1 },
      { x: c.pos.x - dir, y: c.pos.y + 1 },
    ];
    for (const s of corners) {
      if (!onPitch(f, s)) continue;
      const occ = occAt(idx, s);
      if (occ && occ.side === prep.side && occ.stance === 'standing') {
        let bonus = w.cageCorner;
        if (hasSkill(occ, 'Block') || hasSkill(occ, 'Guard')) bonus *= 1.25;
        score += bonus;
      }
    }

    // Forward receiver threat (standing teammate ahead in handoff/quick-pass range, not heavily marked).
    let bestRec = 0;
    for (const mate of idx.ourPitch) {
      if (mate.id === c.id || !mate.pos || mate.stance !== 'standing') continue;
      const mProg = progressOf(f, prep.side, mate.pos);
      if (mProg <= prog + 1) continue;
      const d = distance(c.pos, mate.pos);
      if (d <= effMa(c) + 1) {
        const marks = idx.theirTz[sqKey(f, mate.pos)]!;
        const recGo = distToEndZone(f, prep.side, mate.pos);
        const q = (marks === 0 ? 1.0 : marks === 1 ? 0.55 : 0.15) * (recGo <= effMa(mate) ? 1.3 : 0.8);
        if (q > bestRec) bestRec = q;
      }
    }
    score += w.receiverThreat * bestRec;
  } else if (c?.pos && c.side === prep.them) {
    // --- DEFENSE ---
    score -= w.possess + theirCarrierThreat(idx, prep, c);

    // Defensive screening: standing players in front of opponent carrier forming spaced columns.
    const cProg = progressOf(f, prep.them, c.pos);
    const dirToOurEnd = forwardDir(prep.them);
    let screenCount = 0;
    for (const p of idx.ourPitch) {
      if (!p.pos || p.stance !== 'standing') continue;
      const pProg = progressOf(f, prep.them, p.pos);
      // Player is between enemy carrier and our end zone.
      if (pProg > cProg && pProg <= cProg + 6) {
        const dy = Math.abs(p.pos.y - c.pos.y);
        if (dy <= 4) {
          // Higher value when NOT giving up free blocks (classic 2-square screen).
          const marks = idx.theirTz[sqKey(f, p.pos)]!;
          const relX = (p.pos.x - c.pos.x) * dirToOurEnd;
          if (relX >= 1 && relX <= 4) {
            screenCount += marks === 0 ? 1.0 : marks === 1 ? 0.5 : 0.15;
          }
        }
      }
      // Safe carrier tagging bonus.
      if (distance(p.pos, c.pos) === 1) {
        const isSafe = hasSkill(p, 'Block') || hasSkill(p, 'Dodge') || hasSkill(p, 'Guard');
        score += w.tagCarrier * (isSafe ? 1.15 : 0.65);
      }
    }
    score += w.screen * Math.min(screenCount, 5);
  } else if (board.ball.pos && onPitch(f, board.ball.pos)) {
    // --- LOOSE BALL ---
    score += looseBallValue(idx, prep, board.ball.pos);
  }

  // 4. General positional hygiene for our players: sideline exposure & bad basing.
  for (const p of idx.ourPitch) {
    if (!p.pos || p.stance !== 'standing') continue;
    if (c && p.id === c.id) continue;

    // Sideline exposure when enemy stands nearby.
    if (isOnSideline(f, p.pos)) {
      const adjEnemy = idx.theirPitch.some((e) => e.pos && e.stance === 'standing' && distance(e.pos, p.pos!) === 1);
      if (adjEnemy) score -= w.sidelineExpose;
    }

    // Bad basing: standing next to an enemy who can get a free 2-die block on us (especially non-Block players).
    if (idx.theirTz[sqKey(f, p.pos)]! > 0) {
      let worst = 0;
      for (const e of idx.theirPitch) {
        if (!e.pos || e.stance !== 'standing' || distance(e.pos, p.pos) !== 1) continue;
        const { dice, chooser } = blockDiceCount(board, e, p);
        if (chooser === prep.them && dice >= 2) {
          worst = Math.max(worst, hasSkill(p, 'Block') ? 0.55 : 1.0);
        }
      }
      // If we are on defense marking the carrier, don't penalize as heavily.
      if (worst > 0 && !(c && c.side === prep.them && distance(p.pos, c.pos!) === 1)) {
        score -= w.badBase * worst;
      }
    }

    // Prone penalty if we didn't stand up? (Already handled by proneShare above.)
  }

  return score;
}

/** How dangerous the opponent's carrier is on their next turn. */
function theirCarrierThreat(idx: BoardIndex, prep: EvalPrep, c: Player): number {
  if (c.stance === 'stunned' || !c.pos) return 0;
  const f = idx.f;
  const w = prep.weights;
  const budget = effMa(c) + 2 - (c.stance === 'prone' ? 3 : 0);
  const startKey = sqKey(f, c.pos);
  const startFactor = idx.ourTz[startKey]! > 0 ? 0.62 : 1.0;
  const startProg = progressOf(f, c.side, c.pos);
  let bestProg = startProg;
  let canScore = false;

  const seen = new Uint8Array(f.length * f.width);
  seen[startKey] = 1;
  let frontier: Square[] = [c.pos];
  for (let step = 0; step < budget && frontier.length > 0; step++) {
    const next: Square[] = [];
    for (const s of frontier) {
      if (step > 0 && idx.ourTz[sqKey(f, s)]! > 0) continue; // stopped by our tackle zone
      for (const n of neighbours(f, s)) {
        const nk = sqKey(f, n);
        if (seen[nk]) continue;
        const occ = idx.occ[nk];
        if (occ && occ.id !== c.id) continue;
        seen[nk] = 1;
        next.push(n);
        const np = progressOf(f, c.side, n);
        if (np > bestProg) bestProg = np;
        if (isScoringSquare(f, c.side, n)) canScore = true;
      }
    }
    frontier = next;
  }

  return (
    startFactor * ((canScore ? w.theirScore : 0) + w.theirProgress * (bestProg - startProg)) +
    w.theirDepth * startProg
  );
}

/** Loose ball evaluation: who reaches first + tackle zone control. */
function looseBallValue(idx: BoardIndex, prep: EvalPrep, ball: Square): number {
  const f = idx.f;
  const w = prep.weights;
  const bk = sqKey(f, ball);
  const ourBallTz = idx.ourTz[bk]!;
  const theirBallTz = idx.theirTz[bk]!;

  let bestThem = 0;
  for (const e of idx.theirPitch) {
    if (!e.pos || e.stance === 'stunned') continue;
    const need = distance(e.pos, ball) + (e.stance === 'prone' ? 3 : 0);
    const ma = effMa(e);
    if (need <= ma + 2) {
      const reach = need <= ma ? 1.0 : RUSH_ODDS;
      const pickMod = hasSkill(e, 'SureHands') ? 0.89 : 0.67;
      const tzPenalty = Math.max(0.25, 1 - 0.16 * ourBallTz);
      const ch = reach * pickMod * tzPenalty;
      if (ch > bestThem) bestThem = ch;
    }
  }

  let bestUs = 0;
  for (const p of idx.ourPitch) {
    if (!p.pos || p.stance === 'stunned') continue;
    const need = distance(p.pos, ball) + (p.stance === 'prone' ? 3 : 0);
    const ma = effMa(p);
    if (need <= ma + 2) {
      const reach = need <= ma ? 1.0 : RUSH_ODDS;
      const tzPenalty = Math.max(0.25, 1 - 0.16 * theirBallTz);
      const ch = reach * 0.67 * tzPenalty;
      if (ch > bestUs) bestUs = ch;
    }
  }

  const progBonus = (progressOf(f, prep.side, ball) - f.length / 2) * 0.8;
  return w.looseBall * (0.45 * bestUs - bestThem) + w.ballZone * (ourBallTz - theirBallTz) + progBonus;
}

/**
 * Expected additional safety if unactivated players safely fill empty cage corners.
 * Used at non-terminal beam nodes so moving the carrier forward is properly rewarded
 * before its guards move in.
 */
export function estimateCagePotential(board: BotView, prep: EvalPrep): number {
  const c = board.ball.carrier ? board.players.find((p) => p.id === board.ball.carrier) : undefined;
  if (!c?.pos || c.side !== prep.side) return 0;
  const f = board.format;
  const dir = forwardDir(prep.side);
  const slots: Square[] = [
    { x: c.pos.x + dir, y: c.pos.y - 1 },
    { x: c.pos.x + dir, y: c.pos.y + 1 },
    { x: c.pos.x - dir, y: c.pos.y - 1 },
    { x: c.pos.x - dir, y: c.pos.y + 1 },
  ].filter((s) => onPitch(f, s) && !board.players.some((p) => p.location === 'pitch' && p.pos && p.pos.x === s.x && p.pos.y === s.y));
  if (!slots.length) return 0;

  const idx0 = indexBoard(board, prep.side);
  const before = carrierBlitzDanger(board, idx0, prep, c, c.pos);
  if (before < 0.02) return 0;

  const moved: { p: Player; pos: Square | null }[] = [];
  for (const s of slots) {
    const sk = sqKey(f, s);
    let pick: Player | null = null;
    let bestLen = Infinity;
    for (const p of board.players) {
      if (p.side !== prep.side || p.location !== 'pitch' || p.activated || p.stance !== 'standing' || p.id === c.id) continue;
      if (moved.some((m) => m.p === p)) continue;
      const r = prep.ourSafe.get(p.id)?.get(sk);
      if (r && r.path.length < bestLen) {
        pick = p;
        bestLen = r.path.length;
      }
    }
    if (pick) {
      moved.push({ p: pick, pos: pick.pos });
      pick.pos = s;
    }
  }
  if (!moved.length) return 0;
  const idx1 = indexBoard(board, prep.side);
  const after = carrierBlitzDanger(board, idx1, prep, c, c.pos);
  for (const m of moved) m.p.pos = m.pos;

  const go = distToEndZone(f, prep.side, c.pos);
  const prog = progressOf(f, prep.side, c.pos);
  const held = prep.weights.possess + prep.weights.progress * prog + (go <= effMa(c) ? prep.weights.inScoreRange : 0);
  const swing = Math.max(25, held + 18);
  return 0.75 * prep.weights.danger * swing * Math.max(0, before - after);
}

/** Check if a player still has an activation available on our side. */
export function countUnactivated(board: BotView, side: Side): number {
  let n = 0;
  for (const p of board.players) {
    if (p.side === side && p.location === 'pitch' && !p.activated && p.stance !== 'stunned') n++;
  }
  return n;
}
