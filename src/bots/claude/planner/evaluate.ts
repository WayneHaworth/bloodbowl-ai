// The planner's one judgement: how good is this board for us if our turn
// ended now? Everything the planner does comes from comparing boards with
// this, so the intent bot's hand-scored actions ("a corner is worth 1.0")
// become consequences: a corner is worth whatever it does to the carrier's
// blitz danger.
//
// Units: a touchdown is 10. Every other number is in `Weights`, so the
// Phase 6 tuner can change them without touching the code.
//
// The parts:
// - Material: players on their feet, ours minus theirs.
// - Our ball: possession, progress (with time pressure), minus the chance
//   the carrier is knocked down next turn times what that costs.
// - Their ball: minus possession, minus how far their carrier can get next
//   turn through our tackle zones (and whether they can score).
// - Loose ball: who is likely to pick it up next.

import {
  blockOdds,
  distance,
  effMa,
  isScoringSquare,
  neighbours,
  onPitch,
  onPitchPlayers,
  other,
  type BotView,
  type Player,
  type Side,
  type Square,
} from '../../../engine/index.ts';
import { enemyRoutes } from '../../kit/danger.ts';
import type { Route } from '../../kit/pathfind.ts';

export const TD = 10;
/** Value of a loose ball swinging one way or the other. */
export const BALL = 6;
const RUSH = 5 / 6;

/** Every tunable number in the planner. `stall` is a mode set by the orchestrator, not tuned. */
export interface Weights {
  /** Value of a player on their feet. */
  material: number;
  /** A Prone player keeps this share of that value (Stunned keeps 0.35). */
  proneShare: number;
  /** Holding the ball at our own end: well under a touchdown, which it may become. */
  possess: number;
  /** Value per square of progress for our carrier. */
  progress: number;
  /** Cost per square still to go beyond what the turns left can cover. */
  behind: number;
  /** How much a knocked-down carrier costs, as a multiple of what the ball was worth. */
  danger: number;
  /** The same while stalling. */
  stallDanger: number;
  /** Danger counts this share with one turn left, rising by `dangerRamp` per extra turn. */
  dangerFloor: number;
  dangerRamp: number;
  /** Stalling within reach of the end zone is worth this... */
  stallHold: number;
  /** ...and a touchdown with turns to spare this much less. */
  stallTdDiscount: number;
  /** Their carrier: share of a touchdown if they can reach our end zone next turn. */
  theirScore: number;
  /** Their carrier: value per square they can gain next turn, and per square already gained. */
  theirProgress: number;
  theirDepth: number;
  /** A loose ball is worth this share of BALL to us before counting their chance at it. */
  loose: number;
  /** Share of the unfinished cage the planner expects to complete this turn. */
  gapShare: number;
  /** Value of each player still to act while the turn goes on. */
  perPlayer: number;
  /** Positioning routes below this chance are not considered. */
  minPositionRoute: number;
  /** Go for a touchdown this turn when the best chain is at least this likely (score.ts). */
  scoreNow: number;
  /** Hold off a sure-enough touchdown to stall only with this many turns left or fewer (0: never hold off). */
  stallTurns: number;
  stall: boolean;
}

export const DEFAULT_WEIGHTS: Weights = {
  material: 0.8,
  proneShare: 0.55,
  possess: 3,
  progress: 0.3,
  behind: 2,
  danger: 1,
  stallDanger: 1.5,
  dangerFloor: 0.35,
  dangerRamp: 0.25,
  stallHold: 4,
  stallTdDiscount: 4,
  theirScore: 0.7,
  theirProgress: 0.4,
  theirDepth: 0.15,
  loose: 0.3,
  gapShare: 0.8,
  scoreNow: 0.2,
  stallTurns: 0,
  perPlayer: 0.25,
  minPositionRoute: 0.7,
  stall: false,
};

/** The weights the tuner may change, with sensible bounds. */
export const TUNABLE: { [K in Exclude<keyof Weights, 'stall'>]: [number, number] } = {
  material: [0.2, 2],
  scoreNow: [0.15, 0.9],
  stallTurns: [0, 6],
  proneShare: [0.2, 0.9],
  possess: [1, 6],
  progress: [0.1, 0.8],
  behind: [0.5, 4],
  danger: [0.3, 2.5],
  stallDanger: [0.5, 3],
  dangerFloor: [0.1, 0.8],
  dangerRamp: [0.05, 0.5],
  stallHold: [1, 7],
  stallTdDiscount: [0, 7],
  theirScore: [0.2, 1],
  theirProgress: [0.1, 1],
  theirDepth: [0, 0.5],
  loose: [0, 0.8],
  gapShare: [0, 1],
  perPlayer: [0, 0.8],
  minPositionRoute: [0.4, 0.95],
};

const keyOf = (s: Square): string => `${s.x},${s.y}`;

/** Worked out once per decision from the real board and reused for every imagined one. */
export interface Prep {
  side: Side;
  them: Side;
  turnsLeft: number;
  rr: boolean;
  weights: Weights;
  /**
   * Each opponent's routes for their next turn: steps and chance to each
   * square, searched with their movement as it stands now. Whether they can
   * still block from there is worked out on the imagined board, where they
   * may have been knocked down (standing up costs 3).
   */
  arrive: Map<string, { ma: number; squares: Map<string, { steps: number; chance: number }> }>;
  /** Our players' safe routes (for imagining the cage completed). */
  safe: Map<string, Map<string, Route>>;
}

export function prepare(view: BotView, weights: Weights, ourRoutes: Map<string, Map<string, Route>>, forSide?: Side): Prep {
  const side = forSide ?? view.active;
  const them = other(side);
  const team = view.teams[side];
  const anyOurs = onPitchPlayers(view, side)[0];
  const arrive: Prep['arrive'] = new Map();
  if (anyOurs) {
    for (const [id, t] of enemyRoutes(view, anyOurs)) {
      const squares = new Map<string, { steps: number; chance: number }>();
      for (const [k, r] of t.routes) squares.set(k, { steps: r.path.length, chance: r.chance });
      const e = view.players.find((q) => q.id === id)!;
      arrive.set(id, { ma: effMa(e) - (e.stance === 'prone' ? 3 : 0), squares });
    }
  }
  const safe = new Map<string, Map<string, Route>>();
  for (const [id, routes] of ourRoutes) {
    const m = new Map<string, Route>();
    for (const [k, r] of routes) if (r.dodges === 0 && r.rushes === 0) m.set(k, r);
    safe.set(id, m);
  }
  return {
    side,
    them,
    turnsLeft: Math.max(1, view.format.turnsPerHalf - team.turn + 1),
    rr: team.rerollsLeft + team.driveRerolls > 0,
    weights,
    arrive,
    safe,
  };
}

const progressOf = (view: BotView, side: Side, s: Square): number => (side === 'home' ? s.x : view.format.length - 1 - s.x);

/** Value of the board if our turn ended now. */
export function evaluate(board: BotView, prep: Prep): number {
  let v = 0;
  for (const p of board.players) {
    if (p.location !== 'pitch' || !p.pos) continue;
    const w = p.stance === 'standing' ? 1 : p.stance === 'prone' ? prep.weights.proneShare : 0.35;
    v += (p.side === prep.side ? 1 : -1) * prep.weights.material * w;
  }
  const c = board.ball.carrier ? board.players.find((q) => q.id === board.ball.carrier) : undefined;
  if (c?.pos && c.side === prep.side) {
    const held = prep.weights.possess + carrierValue(board, prep, c, c.pos);
    v += held - dangerCost(prep, held) * blitzDanger(board, prep, c, c.pos);
  } else if (c?.pos) v -= prep.weights.possess + theirThreat(board, prep, c);
  else if (board.ball.pos && onPitch(board.format, board.ball.pos)) v += looseValue(board, prep, board.ball.pos);
  return v;
}

/** Value of a touchdown now: less while stalling with turns to spare. */
export function touchdownValue(prep: Prep): number {
  return prep.weights.stall && prep.turnsLeft > 1 ? TD - prep.weights.stallTdDiscount : TD;
}

/**
 * What a knocked-down carrier costs: everything the ball was worth to us,
 * plus the ball most likely ending up near their players. Matters less as
 * the half runs out.
 */
function dangerCost(prep: Prep, held: number): number {
  const later = prep.turnsLeft - 1;
  const w = prep.weights;
  return (w.stall ? w.stallDanger : w.danger) * (held + 2) * Math.min(1, w.dangerFloor + w.dangerRamp * later);
}

function carrierValue(board: BotView, prep: Prep, c: Player, s: Square): number {
  const len = board.format.length - 1;
  const p = progressOf(board, c.side, s);
  const go = len - p;
  const reach = effMa(c);
  const later = prep.turnsLeft - 1;
  const behind = Math.max(0, go - later * reach);
  // Stalling within reach of the end zone: nearly a touchdown later, kept safe now.
  const w = prep.weights;
  if (w.stall) return (go <= reach ? w.stallHold : w.progress * Math.min(p, len - reach)) - w.behind * behind;
  const line = len - reach;
  return w.progress * Math.min(p, line) + 0.1 * Math.max(0, p - line) - w.behind * behind;
}

/**
 * Chance our carrier on `s` is knocked down next turn: every adjacent
 * opponent may block, plus the best single blitz from a free square next to
 * the carrier (occupied squares are what a cage takes away).
 */
export function blitzDanger(board: BotView, prep: Prep, c: Player, s: Square): number {
  let survive = 1;
  let best = 0;
  const free = neighbours(board.format, s).filter((n) => !board.players.some((q) => q.location === 'pitch' && q.pos && q.pos.x === n.x && q.pos.y === n.y));
  for (const e of board.players) {
    if (e.side !== prep.them || e.location !== 'pitch' || !e.pos || e.stance === 'stunned') continue;
    if (e.stance === 'standing' && distance(e.pos, s) === 1) {
      survive *= 1 - knock(board, prep, e, e.pos, c);
      continue;
    }
    const arr = prep.arrive.get(e.id);
    if (!arr) continue;
    // Knocked down since the routes were searched: 3 less to move.
    const ma = Math.min(arr.ma, effMa(e) - (e.stance === 'prone' ? 3 : 0));
    let a = 0;
    let from: Square | null = null;
    for (const n of free) {
      const r = arr.squares.get(keyOf(n));
      const x = !r ? 0 : r.steps < ma ? r.chance : r.steps < ma + 2 ? r.chance * RUSH : 0;
      if (x > a) {
        a = x;
        from = n;
      }
    }
    if (from && a > best) best = Math.max(best, a * knock(board, prep, e, from, c));
  }
  return 1 - survive * (1 - best);
}

function knock(board: BotView, prep: Prep, e: Player, from: Square, c: Player): number {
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
 * How dangerous their carrier is: squares they can reach next turn through
 * our tackle zones (a square in our zone stops them unless they dodge), and
 * whether that reaches our end zone.
 */
function theirThreat(board: BotView, prep: Prep, c: Player): number {
  if (c.stance === 'stunned') return 0;
  const f = board.format;
  const budget = effMa(c) + 2 - (c.stance === 'prone' ? 3 : 0);
  const occupied = new Set<string>();
  const zone = new Set<string>();
  for (const q of board.players) {
    if (q.location !== 'pitch' || !q.pos) continue;
    if (q.id !== c.id) occupied.add(keyOf(q.pos));
    if (q.side === prep.side && q.stance === 'standing') for (const n of neighbours(f, q.pos)) zone.add(keyOf(n));
  }
  // Starting marked means a dodge first: count it as a 60% chance.
  const start = zone.has(keyOf(c.pos!)) ? 0.6 : 1;
  const startProgress = progressOf(board, c.side, c.pos!);
  let bestProgress = startProgress;
  let scores = false;
  const seen = new Set<string>([keyOf(c.pos!)]);
  let frontier: Square[] = [c.pos!];
  for (let step = 0; step < budget && frontier.length; step++) {
    const next: Square[] = [];
    for (const s of frontier) {
      if (step > 0 && zone.has(keyOf(s))) continue; // stopped by a tackle zone
      for (const n of neighbours(f, s)) {
        const k = keyOf(n);
        if (seen.has(k) || occupied.has(k)) continue;
        seen.add(k);
        next.push(n);
        bestProgress = Math.max(bestProgress, progressOf(board, c.side, n));
        if (isScoringSquare(f, c.side, n)) scores = true;
      }
    }
    frontier = next;
  }
  const w = prep.weights;
  return start * ((scores ? w.theirScore * TD : 0) + w.theirProgress * (bestProgress - startProgress)) + w.theirDepth * startProgress;
}

/** A loose ball when our turn ends: they get the first try. */
function looseValue(board: BotView, prep: Prep, ball: Square): number {
  const ourMarkers = board.players.filter((q) => q.side === prep.side && q.location === 'pitch' && q.stance === 'standing' && q.pos && distance(q.pos, ball) === 1).length;
  let reach = 0;
  for (const e of board.players) {
    if (e.side !== prep.them || e.location !== 'pitch' || !e.pos || e.stance === 'stunned') continue;
    const need = distance(e.pos, ball) + (e.stance === 'prone' ? 3 : 0);
    if (need <= effMa(e) + 2) reach = Math.max(reach, need <= effMa(e) ? 1 : RUSH);
  }
  const pick = Math.max(1, Math.min(5, 3 + ourMarkers)); // needs this or more on a d6
  const them = reach * ((7 - pick) / 6);
  return BALL * (prep.weights.loose - them);
}

/**
 * How much better the carrier's safety would be if our free players walked
 * into the empty cage corners: the planner counts most of this for boards
 * where the turn goes on, so it values moving the carrier forward first.
 */
export function cageGap(board: BotView, prep: Prep): number {
  const c = board.ball.carrier ? board.players.find((q) => q.id === board.ball.carrier) : undefined;
  if (!c?.pos || c.side !== prep.side) return 0;
  const f = c.side === 'home' ? 1 : -1;
  const slots = [
    { x: c.pos.x + f, y: c.pos.y - 1 },
    { x: c.pos.x + f, y: c.pos.y + 1 },
    { x: c.pos.x - f, y: c.pos.y - 1 },
    { x: c.pos.x - f, y: c.pos.y + 1 },
  ].filter((s) => onPitch(board.format, s) && !board.players.some((q) => q.location === 'pitch' && q.pos && q.pos.x === s.x && q.pos.y === s.y));
  if (!slots.length) return 0;
  const before = blitzDanger(board, prep, c, c.pos);
  if (before < 0.01) return 0;
  const moved: { p: Player; pos: Square | null }[] = [];
  for (const s of slots) {
    let pick: Player | null = null;
    let steps = Infinity;
    for (const p of board.players) {
      if (p.side !== prep.side || p.activated || p.stance !== 'standing' || p.id === c.id || moved.some((m) => m.p === p)) continue;
      const r = prep.safe.get(p.id)?.get(keyOf(s));
      if (r && r.path.length < steps) {
        pick = p;
        steps = r.path.length;
      }
    }
    if (pick) {
      moved.push({ p: pick, pos: pick.pos });
      pick.pos = { ...s };
    }
  }
  const after = moved.length ? blitzDanger(board, prep, c, c.pos) : before;
  for (const m of moved) m.p.pos = m.pos;
  return dangerCost(prep, prep.weights.possess + carrierValue(board, prep, c, c.pos)) * (before - after);
}
