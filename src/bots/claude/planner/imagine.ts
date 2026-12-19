// The imagined board: what the planner thinks happens if it takes an action.
// Each action splits into outcomes (success, a failed roll, the faces of a
// block), each with its chance and the board it leaves. No dice are rolled;
// this is the planner's own model, built from the engine's odds.
//
// Simplifications, kept honest here:
// - A failed move leaves the player Prone on their starting square (the real
//   fall happens somewhere along the route).
// - A ball that comes loose stays on the square where it dropped (no bounce).
// - A push moves the target one square straight back, if that square is free.
// - Injuries are not removed from the board; the value of a knock-down counts
//   the chance of an injury instead (see evaluate.ts).

import {
  blockOdds,
  catchChance,
  isScoringSquare,
  knockdownOdds,
  hasSkill,
  onPitch,
  passCompletion,
  pickupMod,
  playerAt,
  sequenceChance,
  sq,
  type ActionKind,
  type BotView,
  type Player,
  type Square,
} from '../../../engine/index.ts';
import { scratchBoard } from '../../kit/danger.ts';

/** A planned activation, as the planner sees it. */
export interface Plan {
  why: string;
  playerId: string;
  kind: ActionKind;
  target?: string;
  path: Square[];
  /** Chance the walk succeeds (dodges and rushes), from the route search. */
  walk: number;
  finish?: { type: 'blitzBlock' } | { type: 'handoff'; targetId: string } | { type: 'pass'; square: Square; receiverId: string } | { type: 'pickup' };
}

export interface Outcome {
  chance: number;
  board: BotView;
  /** The turn ends here (a turnover). */
  turnover: boolean;
  /** Value not visible on the board, such as the chance of an injury. */
  bonus: number;
  /** A touchdown was scored. */
  touchdown: boolean;
}

const RUSH = 5 / 6;

function find(board: BotView, id: string): Player {
  return board.players.find((q) => q.id === id)!;
}

function drop(board: BotView, at: Square): void {
  board.ball = { pos: { ...at }, carrier: null };
}

/** Board after the activation's walk, with the player moved and marked activated. */
function walked(view: BotView, plan: Plan): BotView {
  const b = scratchBoard(view);
  b.ball = { ...view.ball, pos: view.ball.pos && { ...view.ball.pos } };
  const p = find(b, plan.playerId);
  p.activated = true;
  if (p.stance === 'prone') p.stance = 'standing';
  const end = plan.path.at(-1);
  if (end) p.pos = { ...end };
  return b;
}

function failedWalk(view: BotView, plan: Plan): BotView {
  const b = scratchBoard(view);
  b.ball = { ...view.ball, pos: view.ball.pos && { ...view.ball.pos } };
  const p = find(b, plan.playerId);
  p.activated = true;
  p.stance = 'prone';
  if (b.ball.carrier === p.id) drop(b, p.pos!);
  return b;
}

/** Every outcome of `plan` from `view`, with chances summing to 1. */
export function imagine(view: BotView, plan: Plan): Outcome[] {
  const me = find(view, plan.playerId);
  const out: Outcome[] = [];
  const ok = (chance: number, board: BotView, bonus = 0): void => {
    if (chance <= 0) return;
    const c = board.ball.carrier ? find(board, board.ball.carrier) : undefined;
    const td = !!c && c.side === me.side && c.stance === 'standing' && !!c.pos && isScoringSquare(board.format, c.side, c.pos);
    out.push({ chance, board, turnover: td, bonus, touchdown: td });
  };
  const lose = (chance: number, board: BotView, bonus = 0): void => {
    if (chance > 0) out.push({ chance, board, turnover: true, bonus, touchdown: false });
  };

  let walk = plan.walk;
  // Standing up with MA under 3 needs a 4+.
  if (me.stance === 'prone' && me.ma + me.maMod < 3) walk *= 0.5;
  const after = walked(view, plan);
  lose(1 - walk, failedWalk(view, plan));
  const f = plan.finish;

  if (!f) {
    ok(walk, after);
    return out;
  }

  if (f.type === 'pickup') {
    const ball = plan.path.at(-1) ?? me.pos!;
    const roll = sequenceChance(me, [{ kind: plan.kind === 'secure' ? 'secure' : 'pickup', mod: plan.kind === 'secure' ? 0 : pickupMod(view, me, ball) }], { team: rerollsLeft(view) });
    const got = scratchBoard(after);
    got.ball = { pos: null, carrier: me.id };
    ok(walk * roll, got);
    lose(walk * (1 - roll), after);
    return out;
  }

  if (f.type === 'handoff') {
    const t = find(after, f.targetId);
    const roll = t.pos ? catchChance(after, t, t.pos, 0, { team: rerollsLeft(view) }) : 0;
    const got = scratchBoard(after);
    got.ball = { pos: null, carrier: t.id };
    const missed = scratchBoard(after);
    if (t.pos) drop(missed, t.pos);
    ok(walk * roll, got);
    lose(walk * (1 - roll), missed);
    return out;
  }

  if (f.type === 'pass') {
    const t = find(after, f.receiverId);
    const thrower = find(after, me.id);
    const roll = passCompletion(after, thrower, t, { team: rerollsLeft(view) });
    const got = scratchBoard(after);
    got.ball = { pos: null, carrier: t.id };
    const missed = scratchBoard(after);
    drop(missed, f.square);
    ok(walk * roll, got);
    lose(walk * (1 - roll), missed);
    return out;
  }

  // Block or blitz: walk (for a blitz the block may need a rush), then the dice.
  const target = find(after, plan.target!);
  const attacker = find(after, me.id);
  let arrive = walk;
  if (plan.kind === 'blitz' && plan.path.length >= me.ma + me.maMod) arrive *= rerollsLeft(view) > 0 ? 1 - (1 / 6) ** 2 : RUSH;
  if (plan.kind === 'blitz') lose(walk - arrive, failedWalkAt(after, me.id));
  const o = blockOdds(after, attacker, target, rerollsLeft(view) > 0);
  const injury = (() => {
    const k = knockdownOdds(target, hasSkill(attacker, 'MightyBlow'));
    return k.ko + k.cas;
  })();

  const down = scratchBoard(after);
  down.ball = { ...after.ball, pos: after.ball.pos && { ...after.ball.pos } };
  const dt = find(down, target.id);
  dt.stance = 'prone';
  if (down.ball.carrier === dt.id) drop(down, dt.pos!);
  ok(arrive * o.defenderDown, down, injury);

  const pushed = scratchBoard(after);
  pushed.ball = { ...after.ball, pos: after.ball.pos && { ...after.ball.pos } };
  const pt = find(pushed, target.id);
  const back = sq(2 * pt.pos!.x - attacker.pos!.x, 2 * pt.pos!.y - attacker.pos!.y);
  if (onPitch(pushed.format, back) && !playerAt(pushed, back)) pt.pos = back;
  ok(arrive * (o.pushed + o.standoff), pushed);

  const fell = failedWalkAt(after, me.id);
  lose(arrive * o.attackerDown, fell);

  const both = failedWalkAt(after, me.id);
  const bt = find(both, target.id);
  bt.stance = 'prone';
  if (both.ball.carrier === bt.id) drop(both, bt.pos!);
  lose(arrive * o.bothDown, both, injury);
  return out;
}

/** The player is Prone where they now stand (the turn ends). */
function failedWalkAt(board: BotView, id: string): BotView {
  const b = scratchBoard(board);
  b.ball = { ...board.ball, pos: board.ball.pos && { ...board.ball.pos } };
  const p = find(b, id);
  p.stance = 'prone';
  if (b.ball.carrier === p.id) drop(b, p.pos!);
  return b;
}

function rerollsLeft(view: BotView): number {
  const t = view.teams[view.active];
  return t.rerollsLeft + t.driveRerolls > 0 ? 1 : 0;
}

