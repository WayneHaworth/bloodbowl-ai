// Whole-turn beam search. Instead of one activation and a glance at the next,
// the planner imagines sequences of activations through the turn and keeps
// the most promising few at each step.
//
// Each sequence carries the chance it has got this far without a turnover,
// and the value already banked by the branches that ended early (failed
// rolls, touchdowns, block results it did not follow). At every step the
// candidates are made fresh on the imagined board, so an earlier move can
// open a later one: a player steps in to assist, then a team-mate throws a
// two-dice block; the carrier advances, then the cage forms round them.
//
// Risk ordering falls out of the sums: a sequence that rolls the dice first
// banks less, because a failure throws away everything after it.

import { type Action, type BotView } from '../../../engine/index.ts';
import { Ctx } from '../intent/plays.ts';
import { measure } from '../intent/situation.ts';
import { cageGap, evaluate, touchdownValue, type Prep } from './evaluate.ts';
import { imagine, type Outcome, type Plan } from './imagine.ts';
import { generate, stillToAct, type Scored } from './search.ts';

/** Sequences kept at each step, and how many activations ahead to look. */
const BEAM = 6;
const DEPTH = 3;
/** At most this many kept sequences may start with the same first plan (keeps the beam varied). */
const PER_FIRST = 2;

interface Used {
  blitz: boolean;
  pass: boolean;
  handoff: boolean;
}

interface Node {
  board: BotView;
  first: Plan | null;
  /** Chance of reaching this board with no turnover. */
  p: number;
  /** Banked value of branches that ended early, scored as leaves (turn goes on) and as if the turn ended. */
  accLeaf: number;
  accEnd: number;
  /** Value off the board (injuries) picked up along the surviving branch. */
  bonus: number;
  used: Used;
  /** Ranking value: banked plus the surviving board as a leaf. */
  total: number;
  /** The same, counting nothing for players still to act. Ending the turn must beat this. */
  ended: number;
}

/** A Ctx for an imagined board: legality is worked out from the board, as no legal list exists for it. */
class ImaginedCtx extends Ctx {
  private readonly used: Used;
  constructor(board: BotView, used: Used) {
    super(board, measure(board), []);
    this.used = used;
  }
  override activation(c: { playerId: string; kind: string; target?: string | undefined }): Action | undefined {
    const p = this.view.players.find((q) => q.id === c.playerId);
    if (!p || p.side !== this.sit.side || p.activated || p.location !== 'pitch' || !p.pos) return undefined;
    if (p.stance === 'stunned') return undefined;
    if (p.stance === 'prone' && c.kind !== 'move') return undefined;
    if ((c.kind === 'blitz' && this.used.blitz) || (c.kind === 'pass' && this.used.pass) || (c.kind === 'handoff' && this.used.handoff)) return undefined;
    if (c.kind === 'secure' && this.view.teams[this.sit.side].secureUsed) return undefined;
    return { type: 'activate', playerId: c.playerId, kind: c.kind, ...(c.target ? { target: c.target } : {}) } as Action;
  }
}

function leaf(o: Outcome, prep: Prep): number {
  if (o.touchdown) return touchdownValue(prep) + o.bonus + evaluate(o.board, prep) * 0.1;
  const v = evaluate(o.board, prep) + o.bonus;
  return o.turnover ? v : v + prep.weights.gapShare * cageGap(o.board, prep) + prep.weights.perPlayer * stillToAct(o.board, prep);
}

function ended(o: Outcome, prep: Prep): number {
  if (o.touchdown) return touchdownValue(prep) + o.bonus + evaluate(o.board, prep) * 0.1;
  return evaluate(o.board, prep) + o.bonus;
}

function boardLeaf(b: BotView, prep: Prep): number {
  return evaluate(b, prep) + prep.weights.gapShare * cageGap(b, prep) + prep.weights.perPlayer * stillToAct(b, prep);
}

function usedAfter(u: Used, plan: Plan): Used {
  return {
    blitz: u.blitz || plan.kind === 'blitz',
    pass: u.pass || plan.kind === 'pass',
    handoff: u.handoff || plan.kind === 'handoff',
  };
}

/** The children of a node: one per plan, following its most likely continuing outcome. */
function expand(node: Node, plans: Plan[], prep: Prep): Node[] {
  const out: Node[] = [];
  for (const plan of plans) {
    const outcomes = imagine(node.board, plan);
    let keep: Outcome | null = null;
    for (const o of outcomes) if (!o.turnover && !o.touchdown && (!keep || o.chance > keep.chance)) keep = o;
    let accLeaf = node.accLeaf;
    let accEnd = node.accEnd;
    for (const o of outcomes) {
      if (o === keep) continue;
      // Branches the sequence does not follow are scored where they stand.
      accLeaf += node.p * o.chance * (leaf(o, prep) + node.bonus);
      accEnd += node.p * o.chance * (ended(o, prep) + node.bonus);
    }
    const p = keep ? node.p * keep.chance : 0;
    const bonus = node.bonus + (keep?.bonus ?? 0);
    const board = keep?.board ?? node.board;
    const evalHere = keep ? evaluate(board, prep) : 0;
    const total = accLeaf + (keep ? p * (boardLeaf(board, prep) + bonus) : 0);
    const end = accEnd + (keep ? p * (evalHere + bonus) : 0);
    out.push({ board, first: node.first ?? plan, p, accLeaf, accEnd, bonus, used: usedAfter(node.used, plan), total, ended: end });
  }
  return out;
}

function prune(children: Node[]): Node[] {
  children.sort((a, b) => b.total - a.total);
  const kept: Node[] = [];
  const perFirst = new Map<Plan, number>();
  for (const c of children) {
    if (kept.length >= BEAM) break;
    const n = perFirst.get(c.first!) ?? 0;
    if (n >= PER_FIRST) continue;
    perFirst.set(c.first!, n + 1);
    kept.push(c);
  }
  return kept;
}

/**
 * Pick the next activation, or null to end the turn. The first move of the
 * best sequence found at any depth is played; the whole search runs again at
 * the next activation, from the real board.
 */
export function beamTurn(ctx: Ctx, prep: Prep, trace?: (rows: { why: string; player: string; quick: number; value: number }[], stop: number) => void): Scored | null {
  const view = ctx.view;
  const stop = evaluate(view, prep);
  const team = view.teams[prep.side];
  const rootPlans = generate(ctx, view, prep.weights.minPositionRoute).filter((p) => ctx.activation(p));
  if (!rootPlans.length) return null;

  const root: Node = {
    board: view,
    first: null,
    p: 1,
    accLeaf: 0,
    accEnd: 0,
    bonus: 0,
    used: { blitz: team.blitzUsed, pass: team.passUsed, handoff: team.handoffUsed },
    total: 0,
    ended: stop,
  };

  // Best value seen for each first plan, at any depth.
  const bestFor = new Map<Plan, { total: number; ended: number; quick: number }>();
  const note = (n: Node, depth: number): void => {
    const b = bestFor.get(n.first!);
    if (!b) bestFor.set(n.first!, { total: n.total, ended: n.ended, quick: depth === 1 ? n.total : -Infinity });
    else if (n.total > b.total) {
      b.total = n.total;
      b.ended = Math.max(b.ended, n.ended);
    } else b.ended = Math.max(b.ended, n.ended);
  };

  let beam = prune(
    expand(root, rootPlans, prep).map((n) => {
      note(n, 1);
      return n;
    }),
  );
  for (let depth = 2; depth <= DEPTH && beam.length; depth++) {
    const children: Node[] = [];
    for (const node of beam) {
      if (node.p < 0.05) continue;
      const deep = new ImaginedCtx(node.board, node.used);
      const plans = generate(deep, node.board, prep.weights.minPositionRoute).filter((p) => deep.activation(p));
      for (const c of expand(node, plans, prep)) {
        note(c, depth);
        children.push(c);
      }
    }
    beam = prune(children);
  }

  let best: Scored | null = null;
  const rows: { why: string; player: string; quick: number; value: number }[] = [];
  for (const [plan, v] of bestFor) {
    rows.push({ why: plan.why, player: plan.playerId, quick: v.quick, value: v.total });
    // Worth doing only if some sequence starting with it beats ending the turn now.
    if (v.ended <= stop + 0.02) continue;
    if (!best || v.total > best.value) best = { plan, value: v.total };
  }
  trace?.(rows.sort((a, b) => b.value - a.value).slice(0, 12), stop);
  return best;
}
