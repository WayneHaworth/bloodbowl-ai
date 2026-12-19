// The turn planner's search. At each activation it lists plausible plans for
// every player, imagines each one's outcomes, and scores them with the board
// judgement. The best few are looked at a step deeper: what is the best next
// activation from the board each one leaves? A plan's value is the chance-
// weighted value of its outcomes, where a failed roll ends the turn on the
// spot. That alone gives risk ordering (a risky action first throws away the
// safe ones that would have followed) and set plays (move a receiver into
// space, then pass to them) without either being written down as a rule.

import {
  distance,
  effMa,
  isScoringSquare,
  neighbours,
  onPitch,
  onPitchPlayers,
  passRange,
  playerAt,
  sameSquare,
  sq,
  type BotView,
  type Player,
  type Square,
} from '../../engine/index.ts';
import type { Route } from '../pathfind.ts';
import type { Ctx } from '../intent/plays.ts';
import { forward, progress } from '../intent/situation.ts';
import { cageGap, evaluate, touchdownValue, type Prep } from './evaluate.ts';
import { imagine, type Outcome, type Plan } from './imagine.ts';

/** How many first moves get a deeper look, and how many follow-ups each. */
const WIDE = 6;
const FOLLOW = 24;
/** Share of the unfinished cage the planner expects to complete this turn. */
const GAP_SHARE = 0.8;
/** Routes below this chance are not worth listing (positioning needs better odds). */
const MIN_ROUTE = 0.5;
const MIN_POSITION_ROUTE = 0.7;
/**
 * What each player still to act is worth while the turn goes on: the search
 * only sees two activations ahead, and this stands in for the rest. A failed
 * roll ends the turn and throws it away, so risky actions drift later.
 */
const PER_PLAYER = 0.25;

const keyOf = (s: Square): string => `${s.x},${s.y}`;

export interface Scored {
  plan: Plan;
  value: number;
}

/** Value of one outcome as a leaf: the turn either ends here or carries on. */
function leaf(o: Outcome, prep: Prep): number {
  if (o.touchdown) return touchdownValue(prep) + o.bonus + evaluate(o.board, prep) * 0.1;
  const v = evaluate(o.board, prep) + o.bonus;
  return o.turnover ? v : v + GAP_SHARE * cageGap(o.board, prep) + PER_PLAYER * stillToAct(o.board, prep);
}

function stillToAct(board: BotView, prep: Prep): number {
  let n = 0;
  for (const q of board.players) if (q.side === prep.side && q.location === 'pitch' && !q.activated && q.stance !== 'stunned') n++;
  return n;
}

function oneStep(board: BotView, plan: Plan, prep: Prep): { value: number; outcomes: Outcome[] } {
  const outcomes = imagine(board, plan);
  let value = 0;
  for (const o of outcomes) value += o.chance * leaf(o, prep);
  return { value, outcomes };
}

/**
 * Pick the next activation, or null to end the turn. `stop` is the value of
 * ending the turn now.
 */
export function planTurn(ctx: Ctx, prep: Prep, trace?: (rows: { why: string; player: string; quick: number; value: number }[], stop: number) => void): Scored | null {
  const view = ctx.view;
  const stop = evaluate(view, prep);
  const plans = generate(ctx, view).filter((p) => ctx.activation(p));
  if (!plans.length) return null;
  const first = plans.map((plan) => ({ plan, ...oneStep(view, plan, prep) })).sort((a, b) => b.value - a.value);

  let best: Scored | null = null;
  const rows: { why: string; player: string; quick: number; value: number }[] = [];
  for (const [i, f] of first.entries()) {
    let value = f.value;
    if (i < WIDE) {
      // Look one activation further from each likely continuing outcome.
      value = 0;
      for (const o of f.outcomes) {
        if (o.turnover || o.touchdown || o.chance < 0.2) {
          value += o.chance * leaf(o, prep);
          continue;
        }
        const here = leaf(o, prep);
        const follow = followUps(ctx, o.board, first.map((x) => x.plan), f.plan);
        let bestNext = evaluate(o.board, prep) + o.bonus; // or simply stop after this one
        for (const n of follow) bestNext = Math.max(bestNext, oneStep(o.board, n, prep).value + o.bonus);
        value += o.chance * Math.max(here, bestNext);
      }
    }
    if (!best || value > best.value) best = { plan: f.plan, value };
    rows.push({ why: f.plan.why, player: f.plan.playerId, quick: f.value, value });
  }
  trace?.(rows.sort((a, b) => b.value - a.value), stop);
  // End the turn unless the best plan beats stopping once its share of the
  // players still to act is set aside (those are only worth something if we go on).
  const rest = PER_PLAYER * Math.max(0, stillToAct(view, prep) - 1);
  return best && best.value - rest > stop + 0.02 ? best : null;
}

/** Plans still possible on an imagined board: earlier ones that still fit, plus new ones the board opens up. */
function followUps(ctx: Ctx, board: BotView, earlier: Plan[], done: Plan): Plan[] {
  const out: Plan[] = [];
  const moved = board.players.find((q) => q.id === done.playerId)!;
  for (const p of earlier) {
    if (out.length >= FOLLOW) break;
    if (p.playerId === done.playerId) continue;
    const me = board.players.find((q) => q.id === p.playerId)!;
    if (me.activated || me.location !== 'pitch') continue;
    if (p.path.some((s) => playerAt(board, s))) continue;
    if (p.target) {
      const t = board.players.find((q) => q.id === p.target)!;
      if (t.stance !== 'standing' || !t.pos) continue;
      if (p.kind === 'block' && distance(t.pos, me.pos!) !== 1) continue;
    }
    if (p.finish?.type === 'pass' || p.finish?.type === 'handoff' || p.finish?.type === 'pickup') continue; // re-made below
    if (done.kind === 'blitz' && p.kind === 'blitz') continue;
    if (done.kind === 'pass' && p.kind === 'pass') continue;
    if (done.kind === 'handoff' && p.kind === 'handoff') continue;
    out.push(p);
  }
  // Ball plays depend on where everyone now stands: make them fresh.
  out.push(...ballPlays(ctx, board, done, moved));
  return out;
}

// ---------------------------------------------------------------------------
// Generating plans

function walkTo(p: Player, r: Route, why: string, extra: Partial<Plan> = {}): Plan {
  return { why, playerId: p.id, kind: 'move', path: r.path, walk: r.chance, ...extra };
}

/** Every plausible activation for our side on the real board. */
export function generate(ctx: Ctx, view: BotView): Plan[] {
  const sit = ctx.sit;
  const out: Plan[] = [];
  const c = sit.carrier;
  const ours = sit.possession === 'us' && c;
  const free = ctx.free();
  const enemies = onPitchPlayers(view, sit.them).filter((e) => e.pos && e.stance === 'standing');

  // Squares worth standing on, by situation.
  const spots: { s: Square; why: string }[] = [];
  const add = (s: Square, why: string): void => {
    if (onPitch(view.format, s) && !playerAt(view, s)) spots.push({ s, why });
  };
  if (ours && c.pos) {
    const f = forward(c.side);
    for (const d of [-1, 1]) {
      add(sq(c.pos.x + f, c.pos.y + d), 'cage corner');
      add(sq(c.pos.x - f, c.pos.y + d), 'cage corner');
    }
    // Receivers: open squares further up the pitch within a quick or short pass.
    for (let dx = 3; dx <= 7; dx++)
      for (const dy of [-3, -1, 0, 1, 3]) {
        const s = sq(c.pos.x + f * dx, c.pos.y + dy);
        const range = passRange(c.pos, s);
        if ((range === 'quick' || range === 'short') && !enemies.some((e) => distance(e.pos!, s) <= 1)) add(s, 'get open');
      }
  }
  const focus = sit.possession === 'them' ? c?.pos : sit.possession === 'loose' ? sit.ball : null;
  if (focus) {
    const back = -forward(sit.side);
    for (const dy of [-6, -3, 0, 3, 6]) add(sq(focus.x + 3 * back, focus.y + dy), 'screen');
    add(sq(focus.x + 6 * back, focus.y), 'screen');
    if (sit.possession === 'them' && c?.pos) {
      for (const g of onPitchPlayers(view, sit.them)) {
        if (!g.pos || distance(g.pos, c.pos) > 1) continue;
        for (const n of neighbours(view.format, g.pos)) add(n, 'pressure the cage');
      }
    }
    if (sit.possession === 'loose') for (const n of neighbours(view.format, focus)) add(n, 'protect the ball');
  }

  for (const p of free) {
    const isCarrier = c?.id === p.id;
    const bare = ctx.bareRoutesOf(p);
    // Positioning.
    if (!isCarrier) {
      const ranked: { r: Route; why: string }[] = [];
      for (const { s, why } of spots) {
        const r = bare.get(keyOf(s));
        if (r && r.chance >= MIN_POSITION_ROUTE && !(sit.possession === 'loose' && r.path.some((q) => sit.ball && sameSquare(q, sit.ball)))) ranked.push({ r, why });
      }
      ranked.sort((a, b) => a.r.path.length - b.r.path.length);
      for (const { r, why } of ranked.slice(0, 6)) out.push(walkTo(p, r, why));
    } else {
      // The carrier: the most forward squares at each level of risk, and a few sideways.
      const routes = [...ctx.routesOf(p).values()].filter((r) => r.chance >= MIN_ROUTE && r.path.length > 0);
      routes.sort((a, b) => progress(view, p.side, b.square) - progress(view, p.side, a.square) || b.chance - a.chance);
      const picked: Route[] = [];
      for (const r of routes) {
        if (picked.length >= 10) break;
        if (isScoringSquare(view.format, p.side, r.square)) {
          picked.push(r);
          continue;
        }
        if (!picked.some((q) => Math.abs(q.square.y - r.square.y) <= 1 && Math.abs(q.square.x - r.square.x) <= 1 && q.chance >= r.chance)) picked.push(r);
      }
      for (const r of picked) out.push(walkTo(p, r, isScoringSquare(view.format, p.side, r.square) ? 'carrier walks in' : 'carrier advances'));
    }
    // Blocks.
    for (const e of enemies) {
      if (!isCarrier && distance(p.pos!, e.pos!) === 1) out.push({ why: `block ${e.id}`, playerId: p.id, kind: 'block', target: e.id, path: [], walk: 1 });
    }
  }
  // Blitzes on the players that matter most: their carrier and its guards, and anyone marking our carrier.
  const targets = enemies.filter((e) => {
    if (sit.possession === 'them' && c?.pos) return distance(e.pos!, c.pos) <= 1;
    if (ours && c.pos) return distance(e.pos!, c.pos) <= 2;
    return sit.ball ? distance(e.pos!, sit.ball) <= 2 : false;
  });
  for (const p of free) {
    if (p.id === c?.id) continue;
    for (const e of targets) {
      let best: Route | null = distance(p.pos!, e.pos!) === 1 ? { square: p.pos!, path: [], chance: 1, dodges: 0, rushes: 0 } : null;
      for (const n of neighbours(view.format, e.pos!)) {
        const r = ctx.routesOf(p).get(keyOf(n));
        if (r && r.path.length <= effMa(p) + 1 && (!best || r.chance > best.chance)) best = r;
      }
      if (best && best.chance >= MIN_ROUTE) out.push({ why: `blitz ${e.id}`, playerId: p.id, kind: 'blitz', target: e.id, path: best.path, walk: best.chance, finish: { type: 'blitzBlock' } });
    }
  }
  // Stand up.
  for (const p of onPitchPlayers(view, sit.side)) {
    if (!p.activated && p.stance === 'prone') out.push({ why: 'stand up', playerId: p.id, kind: 'move', path: [], walk: 1 });
  }
  out.push(...ballPlays(ctx, view, null, null));
  return out;
}

/** Pick-ups, hand-offs and passes, from wherever players stand on `board`. */
function ballPlays(ctx: Ctx, board: BotView, done: Plan | null, moved: Player | null): Plan[] {
  const out: Plan[] = [];
  const side = ctx.sit.side;
  const team = board.teams[side];
  const free = board.players.filter((q) => q.side === side && q.location === 'pitch' && q.stance === 'standing' && !q.activated && q.pos);
  const c = board.ball.carrier ? board.players.find((q) => q.id === board.ball.carrier) : undefined;
  const ball = board.ball.pos;
  const fresh = (p: Player): boolean => !moved || p.id !== moved.id;

  if (!c && ball && onPitch(board.format, ball)) {
    for (const p of free) {
      if (!fresh(p)) continue;
      const r = (p.pos && sameSquare(p.pos, ball)) ? null : ctx.routesOf(ctx.view.players.find((q) => q.id === p.id)!).get(keyOf(ball));
      if (!r || r.chance < 0.3 || r.path.some((s) => !sameSquare(s, ball) && playerAt(board, s))) continue;
      const secure = !team.secureUsed && ctx.activation({ playerId: p.id, kind: 'secure' });
      out.push({ why: secure ? 'secure the ball' : 'pick up the ball', playerId: p.id, kind: secure ? 'secure' : 'move', path: r.path, walk: r.chance, finish: { type: 'pickup' } });
    }
  }
  if (c && c.side === side && !c.activated && c.stance === 'standing' && c.pos) {
    for (const t of board.players) {
      if (t.side !== side || t.id === c.id || t.location !== 'pitch' || t.stance !== 'standing' || !t.pos) continue;
      if (!team.passUsed && (done?.kind !== 'pass') && passRange(c.pos, t.pos)) {
        out.push({ why: `pass to ${t.id}`, playerId: c.id, kind: 'pass', path: [], walk: 1, finish: { type: 'pass', square: t.pos, receiverId: t.id } });
      }
      if (!team.handoffUsed && done?.kind !== 'handoff') {
        let reach: Route | null = distance(c.pos, t.pos) === 1 ? { square: c.pos, path: [], chance: 1, dodges: 0, rushes: 0 } : null;
        if (!reach && moved?.id !== c.id) {
          for (const n of neighbours(board.format, t.pos)) {
            const r = ctx.routesOf(ctx.view.players.find((q) => q.id === c.id)!).get(keyOf(n));
            if (r && !playerAt(board, n) && (!reach || r.chance > reach.chance)) reach = r;
          }
        }
        if (reach && reach.chance >= MIN_ROUTE) out.push({ why: `hand-off to ${t.id}`, playerId: c.id, kind: 'handoff', path: reach.path, walk: reach.chance, finish: { type: 'handoff', targetId: t.id } });
      }
    }
  }
  return out;
}
