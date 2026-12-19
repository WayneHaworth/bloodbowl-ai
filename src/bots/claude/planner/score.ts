// Score this turn: the best chain of actions that ends in a touchdown before
// the turn is over, and its chance. The beam search looks three activations
// deep and values boards, so it undervalues the plain fact that a touchdown
// now is worth more than a good position (diagnostics against gpt_v4: we never
// scored on the turn we gained the ball; it did so 102 times in 120 games).
//
// Chains, each as the first activation's plan (the next activation is found
// by searching again, so a hand-off is followed by the receiver's run):
//   carrier walks in;
//   carrier hands off or passes to a team-mate who walks in;
//   a player picks up the loose ball and walks in, in one move;
//   a player picks up the loose ball, then hands off or passes to a runner.
// Each leg is priced with the engine's odds and at most one team re-roll, as
// the rest of the planner does; legs are treated as independent.

import {
  catchChance,
  distance,
  effMa,
  isScoringSquare,
  neighbours,
  passCompletion,
  passRange,
  pickupMod,
  playerAt,
  sameSquare,
  sequenceChance,
  type BotView,
  type Player,
  type Square,
} from '../../../engine/index.ts';
import { routes, type Route } from '../../kit/pathfind.ts';
import { scratchBoard } from '../../kit/danger.ts';
import type { Ctx } from '../intent/plays.ts';
import type { Plan } from './imagine.ts';

export interface ScoreChain {
  plan: Plan;
  /** Chance the whole chain ends in a touchdown this turn. */
  chance: number;
}

const here: Route = { square: { x: 0, y: 0 }, path: [], chance: 1, dodges: 0, rushes: 0 };
const key = (s: Square): string => `${s.x},${s.y}`;

/** Best route into the end zone for `p` on `board`, with this much movement left. */
function runIn(board: BotView, p: Player, rr: number, maLeft?: number, rushesLeft?: number): Route | null {
  if (!p.pos) return null;
  if (isScoringSquare(board.format, p.side, p.pos)) return { ...here, square: p.pos };
  const opts = { teamRerolls: rr, ...(maLeft !== undefined ? { maLeft } : {}), ...(rushesLeft !== undefined ? { rushesLeft } : {}) };
  let best: Route | null = null;
  for (const r of routes(board, p, opts).values()) {
    if (!isScoringSquare(board.format, p.side, r.square)) continue;
    if (!best || r.chance > best.chance + 1e-9 || (Math.abs(r.chance - best.chance) < 1e-9 && r.path.length < best.path.length)) best = r;
  }
  return best;
}

/** Best route for `p` on `board` to a free square next to `t` (or stay, if already next to them). */
function reachNextTo(board: BotView, p: Player, t: Player, rr: number, maLeft?: number, rushesLeft?: number): Route | null {
  if (!p.pos || !t.pos) return null;
  if (distance(p.pos, t.pos) === 1) return { ...here, square: p.pos };
  const all = routes(board, p, { teamRerolls: rr, ...(maLeft !== undefined ? { maLeft } : {}), ...(rushesLeft !== undefined ? { rushesLeft } : {}) });
  let best: Route | null = null;
  for (const n of neighbours(board.format, t.pos)) {
    const r = all.get(key(n));
    if (r && !playerAt(board, n) && (!best || r.chance > best.chance)) best = r;
  }
  return best;
}

export function scoreThisTurn(ctx: Ctx): ScoreChain | null {
  const view = ctx.view;
  const side = ctx.sit.side;
  const team = view.teams[side];
  const rr = ctx.rr;
  const rerolls = { team: rr };
  const free = ctx.free();
  const canHandoff = (id: string): boolean => !team.handoffUsed && !!ctx.activation({ playerId: id, kind: 'handoff' });
  const canPass = (id: string): boolean => !team.passUsed && !!ctx.activation({ playerId: id, kind: 'pass' });

  // Runners: free team-mates and their best walk in from where they stand.
  const runs = new Map<string, Route>();
  for (const t of free) {
    const r = runIn(view, t, rr);
    if (r && r.chance > 0.05) runs.set(t.id, r);
  }

  let best = null as ScoreChain | null;
  const offer = (chance: number, plan: Plan): void => {
    if (chance > 0.01 && (!best || chance > best.chance)) best = { plan, chance };
  };

  /** From a ball handler on `board` with this much movement: hand-offs and passes to runners. */
  const feed = (board: BotView, h: Player, lead: Route, leadChance: number, kindOk: { handoff: boolean; pass: boolean }, maLeft?: number, rushesLeft?: number): void => {
    for (const t of free) {
      if (t.id === h.id) continue;
      const run = runs.get(t.id);
      if (!run) continue;
      if (kindOk.handoff) {
        const reach = reachNextTo(board, h, t, rr, maLeft, rushesLeft);
        if (reach) {
          const chance = leadChance * reach.chance * catchChance(board, t, t.pos!, 0, rerolls) * run.chance;
          offer(chance, { why: `score: hand-off to ${t.id}, who runs in`, playerId: h.id, kind: 'handoff', path: [...lead.path, ...reach.path], walk: leadChance * reach.chance, finish: { type: 'handoff', targetId: t.id } });
        }
      }
      if (kindOk.pass && h.pos && passRange(h.pos, t.pos!)) {
        const chance = leadChance * passCompletion(board, h, t, rerolls) * run.chance;
        offer(chance, { why: `score: pass to ${t.id}, who runs in`, playerId: h.id, kind: 'pass', path: [...lead.path], walk: leadChance, finish: { type: 'pass', square: t.pos!, receiverId: t.id } });
      }
    }
  };

  const c = ctx.sit.carrier;
  if (ctx.sit.possession === 'us' && c && !c.activated && c.stance === 'standing' && c.pos) {
    const walk = runIn(view, c, rr);
    if (walk) offer(walk.chance, { why: 'score: carrier walks in', playerId: c.id, kind: 'move', path: walk.path, walk: walk.chance });
    feed(view, c, here, 1, { handoff: canHandoff(c.id), pass: canPass(c.id) });
  }

  const ball = ctx.sit.possession === 'loose' ? view.ball.pos : null;
  if (ball) {
    for (const p of free) {
      const r1 = ctx.routesOf(p).get(key(ball));
      if (!r1 || r1.path.length === 0 || r1.chance < 0.2) continue;
      if (r1.path.slice(0, -1).some((s) => sameSquare(s, ball))) continue;
      const pick = sequenceChance(p, [{ kind: 'pickup', mod: pickupMod(view, p, ball) }], rerolls);
      const lead = r1.chance * pick;
      // Movement left after reaching the ball.
      const ma = effMa(p);
      const used = r1.path.length;
      const maLeft = Math.max(0, ma - used);
      const rushesLeft = Math.max(0, 2 - Math.max(0, used - ma));
      const board = scratchBoard(view);
      const p2 = board.players.find((q) => q.id === p.id)!;
      p2.pos = { ...ball };
      board.ball = { pos: null, carrier: p.id };
      if (ctx.activation({ playerId: p.id, kind: 'move' })) {
        const run = runIn(board, p2, rr, maLeft, rushesLeft);
        if (run) offer(lead * run.chance, { why: 'score: pick up and run in', playerId: p.id, kind: 'move', path: [...r1.path, ...run.path], walk: lead * run.chance });
      }
      feed(board, p2, r1, lead, { handoff: canHandoff(p.id), pass: canPass(p.id) }, maLeft, rushesLeft);
    }
  }
  return best;
}

/**
 * How likely a chain must be before we go for it now rather than build up.
 * On the last turn of a half anything is worth trying; otherwise `base`,
 * unless we are stalling (scoring late on purpose) with time in hand.
 */
export function scoreThreshold(turnsLeft: number, base: number, stalling: boolean, stallTurns: number): number {
  if (turnsLeft <= 1) return 0.05;
  if (stalling && turnsLeft <= stallTurns) return 1.01;
  return base;
}
