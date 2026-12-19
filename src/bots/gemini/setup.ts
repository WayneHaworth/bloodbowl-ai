// Smart formation setup and kick-off placement.
// Works dynamically with any FormatConfig (Sevens, 11s, custom) and any roster.
//
// Core principles:
// - Defense (kicking): strongest/highest-AV/Block players on the LOS to absorb
//   initial blocks; wide-zone wingers staggered to deny sideline breakthroughs;
//   fast safety deep enough to cover breakaways and chase the ball.
// - Offense (receiving): sturdy LOS players centered to open lanes/pocket;
//   best ball-retriever (SureHands/AG/PA) safe in the backfield; fast agile
//   wingers positioned to threaten both flanks without getting surfed.
// - Kick-off: deep enough into the opponent's half away from the LOS and
//   sidelines to minimize touchback risk while maximizing pressure.

import {
  hasSkill,
  isKickTarget,
  isLineOfScrimmage,
  isWideZone,
  sameSquare,
  setupValid,
  type Action,
  type BotView,
  type FormatConfig,
  type Player,
  type Side,
  type Square,
} from '../../engine/index.ts';

/** Score a player for LOS duty (tough, Block, not our prime ball carrier or fastest scorer). */
function losScore(p: Player): number {
  let s = p.st * 10 + p.av * 4;
  if (hasSkill(p, 'Block')) s += 8;
  if (hasSkill(p, 'Guard')) s += 10;
  if (hasSkill(p, 'BreakTackle')) s += 4;
  if (hasSkill(p, 'SureHands')) s -= 15;
  if (hasSkill(p, 'Pass')) s -= 10;
  if (hasSkill(p, 'Catch')) s -= 12;
  if (hasSkill(p, 'Dodge')) s -= 6;
  if (p.ma >= 8) s -= 10;
  return s;
}

/** Score a player for primary ball-retriever / thrower duty. */
function retrieverScore(p: Player): number {
  let s = (7 - p.ag) * 10 + p.ma * 2;
  if (hasSkill(p, 'SureHands')) s += 25;
  if (hasSkill(p, 'Pass')) s += 10;
  if (p.pa !== null) s += (7 - p.pa) * 3;
  if (hasSkill(p, 'Dodge')) s += 6;
  return s;
}

/** Score a player for wing/blitzer/safety duty (fast, Block/Dodge/Tackle). */
function flankScore(p: Player): number {
  let s = p.ma * 6 + p.st * 4;
  if (hasSkill(p, 'Block')) s += 10;
  if (hasSkill(p, 'Dodge')) s += 8;
  if (hasSkill(p, 'Tackle')) s += 7;
  if (hasSkill(p, 'Catch')) s += 6;
  return s;
}

function validSetupSquares(f: FormatConfig, side: Side, placed: Map<string, Square>): Square[] {
  const out: Square[] = [];
  const taken = new Set([...placed.values()].map((s) => `${s.x},${s.y}`));
  const xMin = side === 'home' ? f.endZoneDepth : f.length - f.setupDepth;
  const xMax = side === 'home' ? f.setupDepth - 1 : f.length - f.endZoneDepth - 1;
  for (let x = xMin; x <= xMax; x++) {
    for (let y = 0; y < f.width; y++) {
      const k = `${x},${y}`;
      if (!taken.has(k)) out.push({ x, y });
    }
  }
  return out;
}

function planFormation(view: BotView): { playerId: string; square: Square }[] {
  const f = view.format;
  const side = view.setupSide;
  const kicking = view.kicking === side;
  const avail = view.players.filter((p) => p.side === side && p.location === 'reserves');
  const count = Math.min(f.playersOnPitch, avail.length);
  const pool = [...avail];

  const dir = side === 'home' ? 1 : -1;
  const losX = side === 'home' ? f.setupDepth - 1 : f.length - f.setupDepth;
  const midY = Math.floor(f.width / 2);

  // Desired slots: ordered by role [LOS, flanks, retriever/safety].
  const losSlots: Square[] = [];
  const midYs = [midY, midY - 1, midY + 1, midY - 2, midY + 2].filter(
    (y) => y >= 0 && y < f.width && !isWideZone(f, { x: losX, y }),
  );
  for (const y of midYs) {
    if (losSlots.length < f.minOnLineOfScrimmage) losSlots.push({ x: losX, y });
  }

  // Spread flank/wing players in a staggered anti-breakaway chevron (offense more forward, defense deeper).
  const flankSlots: Square[] = [];
  const backOffset = kicking ? 2 : 1;
  const wingX = losX - dir * backOffset;
  const wideOffset = Math.max(0, f.wideZoneWidth - 1);
  // Top and bottom wingers just inside wide zones (respects maxPerWideZone).
  flankSlots.push({ x: wingX, y: wideOffset });
  flankSlots.push({ x: wingX, y: f.width - 1 - wideOffset });

  // Deep safety / ball retriever slots.
  const backX = Math.max(
    f.endZoneDepth,
    Math.min(f.length - f.endZoneDepth - 1, losX - dir * (kicking ? 3 : 3)),
  );
  const centerSlots: Square[] = [
    { x: backX, y: midY },
    { x: losX - dir * 2, y: midY - 2 },
    { x: losX - dir * 2, y: midY + 2 },
    { x: losX - dir * 4, y: midY - 1 },
    { x: losX - dir * 4, y: midY + 1 },
  ].filter(
    (s) =>
      s.x >= (side === 'home' ? f.endZoneDepth : f.length - f.setupDepth) &&
      s.x <= (side === 'home' ? f.setupDepth - 1 : f.length - f.endZoneDepth - 1) &&
      s.y >= 0 &&
      s.y < f.width,
  );

  const assignments: { playerId: string; square: Square }[] = [];
  const used = new Map<string, Square>();
  const wideCount = [0, 0]; // [top, bottom]

  const canUse = (s: Square): boolean => {
    if (used.size >= count) return false;
    for (const u of used.values()) if (sameSquare(u, s)) return false;
    if (s.y < f.wideZoneWidth && wideCount[0]! >= f.maxPerWideZone) return false;
    if (s.y >= f.width - f.wideZoneWidth && wideCount[1]! >= f.maxPerWideZone) return false;
    return true;
  };

  const place = (p: Player, s: Square): void => {
    used.set(p.id, s);
    assignments.push({ playerId: p.id, square: s });
    const idx = pool.findIndex((q) => q.id === p.id);
    if (idx >= 0) pool.splice(idx, 1);
    if (s.y < f.wideZoneWidth) wideCount[0]!++;
    else if (s.y >= f.width - f.wideZoneWidth) wideCount[1]!++;
  };

  // 1. Place required LOS players (prefer linemen / high AV / Block).
  const byLos = [...pool].sort((a, b) => losScore(b) - losScore(a));
  for (const s of losSlots) {
    if (!canUse(s) || !byLos.length) continue;
    const p = byLos.shift()!;
    if (pool.includes(p)) place(p, s);
  }

  // 2. On offense, place best ball retriever deep center.
  if (!kicking && pool.length > 0 && assignments.length < count) {
    const ret = [...pool].sort((a, b) => retrieverScore(b) - retrieverScore(a))[0]!;
    const retSlot = centerSlots.find(canUse);
    if (retSlot) place(ret, retSlot);
  }

  // 3. Place flanks (fast, Block/Dodge/Tackle wingers).
  const byFlank = [...pool].sort((a, b) => flankScore(b) - flankScore(a));
  for (const s of flankSlots) {
    if (!canUse(s) || !byFlank.length) continue;
    const p = byFlank.shift()!;
    if (pool.includes(p)) place(p, s);
  }

  // 4. Remaining players fill center/safety slots.
  const byRest = [...pool].sort((a, b) => (kicking ? flankScore(b) - flankScore(a) : retrieverScore(b) - retrieverScore(a)));
  for (const s of centerSlots) {
    if (!canUse(s) || !byRest.length) continue;
    const p = byRest.shift()!;
    if (pool.includes(p)) place(p, s);
  }

  // 5. Fallback for any remaining players (e.g., 11s or unusual formats).
  if (assignments.length < count) {
    for (const s of validSetupSquares(f, side, used)) {
      if (assignments.length >= count || !pool.length) break;
      if (!canUse(s)) continue;
      if (isLineOfScrimmage(f, side, s) && assignments.length >= count) continue;
      place(pool[0]!, s);
    }
  }

  return assignments;
}

/**
 * Choose a setup action. Builds our planned formation once per setup phase
 * and executes each placement sequentially, then confirms with setupDone.
 */
export function chooseSetup(
  view: BotView,
  legal: readonly Action[],
  memo: { plan: { playerId: string; square: Square }[] | null; side: Side | null },
): Action {
  const done = legal.find((a) => a.type === 'setupDone');
  const placed = view.players.filter((p) => p.side === view.setupSide && p.location === 'pitch');

  // Recompute plan at start of this side's setup.
  if (memo.side !== view.setupSide || (placed.length === 0 && !memo.plan)) {
    memo.side = view.setupSide;
    memo.plan = planFormation(view);
  }

  // Find next unplaced player from the plan.
  if (memo.plan) {
    for (const item of memo.plan) {
      const p = view.players.find((q) => q.id === item.playerId);
      if (p && p.location === 'reserves') {
        const act = legal.find(
          (a) => a.type === 'setupPlace' && a.playerId === item.playerId && sameSquare(a.square, item.square),
        );
        if (act) return act;
      }
    }
  }

  if (done && setupValid(view, view.setupSide)) {
    memo.plan = null;
    memo.side = null;
    return done;
  }

  // Fallback to setupAuto if custom placement hit an edge case.
  memo.plan = null;
  memo.side = null;
  return legal.find((a) => a.type === 'setupAuto') ?? done ?? legal[0]!;
}

/**
 * Choose the best kick-off target square: deep enough and away from
 * sidelines to minimize touchback risk, while favoring squares farthest from
 * the opponent's best ball-retriever.
 */
export function chooseKickTarget(view: BotView, legal: readonly Action[]): Action {
  const kicks = legal.filter((a): a is Extract<Action, { type: 'kick' }> => a.type === 'kick');
  if (!kicks.length) return legal[0]!;

  const f = view.format;
  const recv: Side = view.kicking === 'home' ? 'away' : 'home';
  const receivers = view.players.filter((p) => p.side === recv && p.location === 'pitch' && p.pos);
  // Find best ball retriever to kick away from.
  const bestRet = [...receivers].sort((a, b) => retrieverScore(b) - retrieverScore(a))[0];

  const maxScatter = f.kickDeviation === 'lowestOf2d6' ? 3 : 4;
  let best = kicks[0]!;
  let bestScore = -Infinity;

  for (const k of kicks) {
    const s = k.square;
    if (!isKickTarget(f, recv, s)) continue;

    // Distance to nearest pitch edge / opponent LOS (touchback margin).
    const edgeDist = Math.min(s.y, f.width - 1 - s.y);
    const xEndDist = recv === 'home' ? s.x - f.endZoneDepth : f.length - 1 - f.endZoneDepth - s.x;
    const xLosDist = recv === 'home' ? f.setupDepth - 1 - s.x : s.x - (f.length - f.setupDepth);
    const minMargin = Math.min(edgeDist, xEndDist, xLosDist);

    // Strongly penalize squares likely to deviate into a touchback.
    let score = 0;
    if (minMargin < 2) score -= 25 * (2 - minMargin);
    else if (minMargin < maxScatter) score -= 4 * (maxScatter - minMargin);
    else score += 6;

    // Prefer deeper kicks (forces receiver to run back and spend turns advancing).
    const depth = recv === 'home' ? f.setupDepth - 1 - s.x : s.x - (f.length - f.setupDepth);
    score += depth * 2.2;

    // Prefer kicking away from the opponent's best retriever.
    if (bestRet?.pos) {
      const distRet = Math.max(Math.abs(s.x - bestRet.pos.x), Math.abs(s.y - bestRet.pos.y));
      score += Math.min(distRet, 6) * 2.0;
    }

    if (score > bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return best;
}
