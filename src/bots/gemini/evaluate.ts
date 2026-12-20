// Rich tactical board evaluation for gemini_v3 (optimized, zero behavior change).
// Uses:
// - cachedBlockOdds() instead of recomputing 6^dice enumerations
// - fastRoutes() with shared MoveGrid instead of bot/danger.ts enemyRoutes()
// - Flat typed arrays for enemyArrive, ourSafe, and theirCarrierThreat BFS
// - indexBoardScratch() for zero-allocation board indexing in evaluateBoard()

import {
  blockDiceCount,
  distance,
  effMa,
  hasSkill,
  isScoringSquare,
  onPitch,
  type BotView,
  type Player,
  type Side,
  type Square,
} from '../../engine/index.ts';
import {
  RUSH_ODDS,
  distToEndZone,
  forwardDir,
  indexBoardScratch,
  isOnSideline,
  occAt,
  playerValue,
  progressOf,
  sqKey,
  type BoardIndex,
} from './board.ts';
import { cachedBlockOdds } from './odds_cache.ts';
import { buildMoveGrid, fastRoutes, type FastRoutes } from './pathfind.ts';
import type { EvalWeights } from './types.ts';

export const TD_VALUE = 100;

const DX = [-1, -1, -1, 0, 0, 1, 1, 1] as const;
const DY = [-1, 0, 1, -1, 1, -1, 0, 1] as const;

export interface EnemyArriveEntry {
  ma: number;
  /** Route step length per sqKey (-1 if unreachable). */
  steps: Int16Array;
  /** Route chance per sqKey. */
  chance: Float64Array;
}

export interface EvalPrep {
  side: Side;
  them: Side;
  turnsLeft: number;
  scoreDiff: number;
  weights: EvalWeights;
  /** Opponent movement routes from their current board positions (flat typed arrays). */
  enemyArrive: Map<string, EnemyArriveEntry>;
  /** Safe route step lengths for our currently unactivated players (flat Int32Array, -1 = unreachable). */
  ourSafeLen: Map<string, Int32Array>;
}

/**
 * Exact equivalent of bot/danger.ts:enemyRoutes() using fastRoutes() and one shared MoveGrid.
 */
function buildEnemyArrive(view: BotView, side: Side, them: Side): Map<string, EnemyArriveEntry> {
  const f = view.format;
  const size = f.length * f.width;
  const out = new Map<string, EnemyArriveEntry>();

  const anyOurs = view.players.find((p) => p.side === side && p.location === 'pitch' && p.pos);
  if (!anyOurs) return out;

  // Match bot/danger.ts:enemyRoutes(view, anyOurs) exactly:
  // search on `view` directly with `fresh` opponent copies (standing, skills unused).
  const grid = buildMoveGrid(view, them);
  for (const e of view.players) {
    if (e.side !== them || e.location !== 'pitch' || !e.pos || e.stance === 'stunned') continue;
    const ma = effMa(e) - (e.stance === 'prone' ? 3 : 0);
    if (ma < 0) continue;
    const fresh = { ...e, stance: 'standing' as const, dodgeSkillUsed: false, breakTackleUsed: false };
    const fr = fastRoutes(view, fresh, { maLeft: ma, rushesLeft: 2, teamRerolls: 0 }, grid);
    const steps = new Int16Array(size);
    steps.fill(-1);
    const chance = new Float64Array(size);
    for (let i = 0; i < fr.list.length; i++) {
      const r = fr.list[i]!;
      const k = r.square.x * f.width + r.square.y;
      steps[k] = r.len;
      chance[k] = r.chance;
    }
    out.set(e.id, { ma, steps, chance });
  }
  return out;
}

export function prepareEval(
  view: BotView,
  weights: EvalWeights,
  ourRoutes: Map<string, FastRoutes>,
  forSide?: Side,
): EvalPrep {
  const f = view.format;
  const size = f.length * f.width;
  const side = forSide ?? view.active;
  const them: Side = side === 'home' ? 'away' : 'home';
  const team = view.teams[side];
  const opp = view.teams[them];
  const turnsLeft = Math.max(1, f.turnsPerHalf - team.turn + 1);
  const scoreDiff = team.score - opp.score;

  const enemyArrive = buildEnemyArrive(view, side, them);

  const ourSafeLen = new Map<string, Int32Array>();
  for (const [id, fr] of ourRoutes) {
    const arr = new Int32Array(size);
    arr.fill(-1);
    for (let i = 0; i < fr.list.length; i++) {
      const r = fr.list[i]!;
      if (r.dodges === 0 && r.rushes === 0) {
        arr[r.square.x * f.width + r.square.y] = r.len;
      }
    }
    ourSafeLen.set(id, arr);
  }

  return { side, them, turnsLeft, scoreDiff, weights, enemyArrive, ourSafeLen };
}

/** Dynamic value of a team re-roll given turns left in the half. */
export function dynamicRerollValue(prep: EvalPrep): number {
  const halfFrac = Math.min(1, prep.turnsLeft / 4);
  return prep.weights.rerollValue * (0.45 + 0.55 * halfFrac);
}

/** Value of scoring a touchdown right now (clock-aware, never blindly stalling if vulnerable). */
export function scoreNowValue(prep: EvalPrep): number {
  if (prep.scoreDiff > 0 && prep.turnsLeft >= 3) return TD_VALUE - 4;
  return TD_VALUE;
}

/** Exact blitz danger: chance our carrier on `s` is knocked down next turn. */
export function carrierBlitzDanger(board: BotView, idx: BoardIndex, prep: EvalPrep, c: Player, s: Square): number {
  const f = idx.f;
  const len = f.length;
  const wid = f.width;
  let surviveAdj = 1;
  let bestBlitz = 0;

  // Collect up to 8 free adjacent squares without allocating neighbours().
  const sx = s.x;
  const sy = s.y;
  const freeX = new Int8Array(8);
  const freeY = new Int8Array(8);
  const freeK = new Int32Array(8);
  let freeN = 0;
  for (let d = 0; d < 8; d++) {
    const nx = sx + DX[d]!;
    const ny = sy + DY[d]!;
    if (nx >= 0 && nx < len && ny >= 0 && ny < wid) {
      const nk = nx * wid + ny;
      if (!idx.occ[nk]) {
        freeX[freeN] = nx;
        freeY[freeN] = ny;
        freeK[freeN] = nk;
        freeN++;
      }
    }
  }

  const enemies = idx.theirPitch;
  for (let ei = 0; ei < enemies.length; ei++) {
    const e = enemies[ei]!;
    if (!e.pos || e.stance === 'stunned') continue;
    if (e.stance === 'standing' && distance(e.pos, s) === 1) {
      surviveAdj *= 1 - knockChance(board, prep, e, e.pos, c);
      continue;
    }
    const arr = prep.enemyArrive.get(e.id);
    if (!arr) continue;
    const ma = Math.min(arr.ma, effMa(e) - (e.stance === 'prone' ? 3 : 0));
    const stepsArr = arr.steps;
    const chanceArr = arr.chance;
    let bestArrive = 0;
    let bestFi = -1;
    for (let fi = 0; fi < freeN; fi++) {
      const fk = freeK[fi]!;
      const st = stepsArr[fk]!;
      if (st < 0) continue;
      const ch = st < ma ? chanceArr[fk]! : st < ma + 2 ? chanceArr[fk]! * RUSH_ODDS : 0;
      if (ch > bestArrive) {
        bestArrive = ch;
        bestFi = fi;
      }
    }
    if (bestFi >= 0 && bestArrive > 0) {
      const kd = bestArrive * knockChance(board, prep, e, { x: freeX[bestFi]!, y: freeY[bestFi]! }, c);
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
  const o = cachedBlockOdds(board, e, c, board.teams[prep.them].rerollsLeft > 0);
  e.pos = pos;
  e.stance = stance;
  return o.defenderDown + o.bothDown;
}

/**
 * Evaluate the board for `prep.side` if our turn ended now.
 */
export function evaluateBoard(board: BotView, prep: EvalPrep): number {
  const w = prep.weights;
  const idx = indexBoardScratch(board, prep.side);
  const f = idx.f;
  const wid = f.width;
  let score = 0;

  // 1. Material (role-weighted) + numerical advantage (huge in Sevens).
  // Exact original ourPitch-then-theirPitch summation order for bit-identical IEEE-754 floats.
  let ourStanding = 0;
  let theirStanding = 0;
  const ourPitch = idx.ourPitch;
  const theirPitch = idx.theirPitch;
  for (let i = 0; i < ourPitch.length; i++) {
    const p = ourPitch[i]!;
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
  for (let i = 0; i < theirPitch.length; i++) {
    const p = theirPitch[i]!;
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
      let enemyNear = false;
      for (let i = 0; i < theirPitch.length; i++) {
        const e = theirPitch[i]!;
        if (e.pos && e.stance === 'standing' && distance(e.pos, c.pos) <= 2) {
          enemyNear = true;
          break;
        }
      }
      score -= w.carrierSideline * (enemyNear ? 1.5 : 0.7);
    }

    // Cage corner quality around carrier (exact [dir, -dir] order for bit-identical float sum).
    const dir = forwardDir(prep.side);
    const cx = c.pos.x;
    const cy = c.pos.y;
    for (const dx of [dir, -dir]) {
      for (const dy of [-1, 1]) {
        const sx = cx + dx;
        const sy = cy + dy;
        if (sx < 0 || sx >= f.length || sy < 0 || sy >= wid) continue;
        const occ = idx.occ[sx * wid + sy];
        if (occ && occ.side === prep.side && occ.stance === 'standing') {
          let bonus = w.cageCorner;
          if (hasSkill(occ, 'Block') || hasSkill(occ, 'Guard')) bonus *= 1.25;
          score += bonus;
        }
      }
    }

    // Forward receiver threat (standing teammate ahead in handoff/quick-pass range, not heavily marked).
    let bestRec = 0;
    const cReach = effMa(c) + 1;
    for (let i = 0; i < ourPitch.length; i++) {
      const mate = ourPitch[i]!;
      if (mate.id === c.id || !mate.pos || mate.stance !== 'standing') continue;
      const mProg = progressOf(f, prep.side, mate.pos);
      if (mProg <= prog + 1) continue;
      const d = distance(c.pos, mate.pos);
      if (d <= cReach) {
        const marks = idx.theirTz[mate.pos.x * wid + mate.pos.y]!;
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
    for (let i = 0; i < ourPitch.length; i++) {
      const p = ourPitch[i]!;
      if (!p.pos || p.stance !== 'standing') continue;
      const pProg = progressOf(f, prep.them, p.pos);
      if (pProg > cProg && pProg <= cProg + 6) {
        const dy = Math.abs(p.pos.y - c.pos.y);
        if (dy <= 4) {
          const marks = idx.theirTz[p.pos.x * wid + p.pos.y]!;
          const relX = (p.pos.x - c.pos.x) * dirToOurEnd;
          if (relX >= 1 && relX <= 4) {
            screenCount += marks === 0 ? 1.0 : marks === 1 ? 0.5 : 0.15;
          }
        }
      }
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
  for (let i = 0; i < ourPitch.length; i++) {
    const p = ourPitch[i]!;
    if (!p.pos || p.stance !== 'standing') continue;
    if (c && p.id === c.id) continue;

    if (isOnSideline(f, p.pos)) {
      let adjEnemy = false;
      for (let j = 0; j < theirPitch.length; j++) {
        const e = theirPitch[j]!;
        if (e.pos && e.stance === 'standing' && distance(e.pos, p.pos) === 1) {
          adjEnemy = true;
          break;
        }
      }
      if (adjEnemy) score -= w.sidelineExpose;
    }

    if (idx.theirTz[p.pos.x * wid + p.pos.y]! > 0) {
      let worst = 0;
      const pBlock = hasSkill(p, 'Block');
      for (let j = 0; j < theirPitch.length; j++) {
        const e = theirPitch[j]!;
        if (!e.pos || e.stance !== 'standing' || distance(e.pos, p.pos) !== 1) continue;
        const { dice, chooser } = blockDiceCount(board, e, p);
        if (chooser === prep.them && dice >= 2) {
          const v = pBlock ? 0.55 : 1.0;
          if (v > worst) worst = v;
        }
      }
      if (worst > 0 && !(c && c.side === prep.them && distance(p.pos, c.pos!) === 1)) {
        score -= w.badBase * worst;
      }
    }
  }

  return score;
}

// Reusable scratch buffers for theirCarrierThreat BFS (zero allocations!).
let bfsSize = 0;
let bfsSeen = new Uint8Array(0);
let bfsQx = new Int16Array(0);
let bfsQy = new Int16Array(0);

function ensureBfs(size: number): void {
  if (size <= bfsSize) return;
  bfsSize = size;
  bfsSeen = new Uint8Array(size);
  bfsQx = new Int16Array(size);
  bfsQy = new Int16Array(size);
}

/** How dangerous the opponent's carrier is on their next turn (zero-allocation flat BFS). */
function theirCarrierThreat(idx: BoardIndex, prep: EvalPrep, c: Player): number {
  if (c.stance === 'stunned' || !c.pos) return 0;
  const f = idx.f;
  const len = f.length;
  const wid = f.width;
  const size = len * wid;
  const w = prep.weights;
  const budget = effMa(c) + 2 - (c.stance === 'prone' ? 3 : 0);

  ensureBfs(size);
  bfsSeen.fill(0, 0, size);

  const cx = c.pos.x;
  const cy = c.pos.y;
  const startKey = cx * wid + cy;
  const startFactor = idx.ourTz[startKey]! > 0 ? 0.62 : 1.0;
  const isHome = c.side === 'home';
  const startProg = isHome ? cx : len - 1 - cx;
  let bestProg = startProg;
  let canScore = false;

  const endDepth = f.endZoneDepth;
  const ourTz = idx.ourTz;
  const occ = idx.occ;

  bfsSeen[startKey] = 1;
  bfsQx[0] = cx;
  bfsQy[0] = cy;
  let head = 0;
  let tail = 1;

  for (let step = 0; step < budget && head < tail; step++) {
    const layerEnd = tail;
    for (; head < layerEnd; head++) {
      const sx = bfsQx[head]!;
      const sy = bfsQy[head]!;
      if (step > 0 && ourTz[sx * wid + sy]! > 0) continue; // stopped by our tackle zone
      for (let d = 0; d < 8; d++) {
        const nx = sx + DX[d]!;
        const ny = sy + DY[d]!;
        if (nx < 0 || nx >= len || ny < 0 || ny >= wid) continue;
        const nk = nx * wid + ny;
        if (bfsSeen[nk] === 1) continue;
        const o = occ[nk];
        if (o && o.id !== c.id) continue;
        bfsSeen[nk] = 1;
        bfsQx[tail] = nx;
        bfsQy[tail] = ny;
        tail++;
        const np = isHome ? nx : len - 1 - nx;
        if (np > bestProg) bestProg = np;
        if (!canScore && (isHome ? nx >= len - endDepth : nx < endDepth)) canScore = true;
      }
    }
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
  const bk = ball.x * f.width + ball.y;
  const ourBallTz = idx.ourTz[bk]!;
  const theirBallTz = idx.theirTz[bk]!;

  let bestThem = 0;
  const theirPitch = idx.theirPitch;
  for (let i = 0; i < theirPitch.length; i++) {
    const e = theirPitch[i]!;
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
  const ourPitch = idx.ourPitch;
  for (let i = 0; i < ourPitch.length; i++) {
    const p = ourPitch[i]!;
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
  const carrierId = board.ball.carrier;
  if (!carrierId) return 0;
  const c = board.players.find((p) => p.id === carrierId);
  if (!c?.pos || c.side !== prep.side) return 0;
  const f = board.format;
  const dir = forwardDir(prep.side);
  const idx0 = indexBoardScratch(board, prep.side);

  const slots: Square[] = [];
  for (const dx of [dir, -dir]) {
    for (const dy of [-1, 1]) {
      const s = { x: c.pos.x + dx, y: c.pos.y + dy };
      if (onPitch(f, s) && !occAt(idx0, s)) slots.push(s);
    }
  }
  if (!slots.length) return 0;

  const before = carrierBlitzDanger(board, idx0, prep, c, c.pos);
  if (before < 0.02) return 0;

  const moved: { p: Player; pos: Square | null }[] = [];
  for (let si = 0; si < slots.length; si++) {
    const s = slots[si]!;
    const sk = sqKey(f, s);
    let pick: Player | null = null;
    let bestLen = Infinity;
    for (let pi = 0; pi < board.players.length; pi++) {
      const p = board.players[pi]!;
      if (p.side !== prep.side || p.location !== 'pitch' || p.activated || p.stance !== 'standing' || p.id === c.id) continue;
      let used = false;
      for (let mi = 0; mi < moved.length; mi++) {
        if (moved[mi]!.p === p) { used = true; break; }
      }
      if (used) continue;
      const lens = prep.ourSafeLen.get(p.id);
      if (!lens) continue;
      const rl = lens[sk]!;
      if (rl >= 0 && rl < bestLen) {
        pick = p;
        bestLen = rl;
      }
    }
    if (pick) {
      moved.push({ p: pick, pos: pick.pos });
      pick.pos = s;
    }
  }
  if (!moved.length) return 0;
  const idx1 = indexBoardScratch(board, prep.side);
  const after = carrierBlitzDanger(board, idx1, prep, c, c.pos);
  for (let mi = 0; mi < moved.length; mi++) moved[mi]!.p.pos = moved[mi]!.pos;

  const go = distToEndZone(f, prep.side, c.pos);
  const prog = progressOf(f, prep.side, c.pos);
  const held = prep.weights.possess + prep.weights.progress * prog + (go <= effMa(c) ? prep.weights.inScoreRange : 0);
  const swing = Math.max(25, held + 18);
  return 0.75 * prep.weights.danger * swing * Math.max(0, before - after);
}

/** Check if a player still has an activation available on our side. */
export function countUnactivated(board: BotView, side: Side): number {
  let n = 0;
  const players = board.players;
  for (let i = 0; i < players.length; i++) {
    const p = players[i]!;
    if (p.side === side && p.location === 'pitch' && !p.activated && p.stance !== 'stunned') n++;
  }
  return n;
}
