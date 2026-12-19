// The planner's answers to the questions asked mid-action: which block die
// to take, where to push, whether to follow up. Each choice is judged by the
// board it leaves, with the same evaluation the planner uses for whole
// activations, instead of fixed rules ("always follow up"). Re-roll prompts
// keep the shared answers.

import {
  blockOutcome,
  hasSkill,
  knockdownOdds,
  onPitch,
  player,
  playerAt,
  sameSquare,
  sq,
  type Action,
  type BotView,
  type Player,
  type Side,
  type Square,
} from '../../engine/index.ts';
import { scratchBoard } from '../../bot/danger.ts';
import { answerPrompt } from '../../bot/prompts.ts';
import { evaluate, prepare, type Prep, type Weights } from './evaluate.ts';
import { stillToAct } from './search.ts';

function copy(view: BotView): BotView {
  const b = scratchBoard(view);
  b.ball = { ...view.ball, pos: view.ball.pos && { ...view.ball.pos } };
  return b;
}

function find(b: BotView, id: string): Player {
  return b.players.find((q) => q.id === id)!;
}

/** Will the block now resolving knock the target down? (Public: the engine's own record of the chosen die.) */
function targetGoesDown(view: BotView, targetId: string): boolean {
  for (let i = view.stack.length - 1; i >= 0; i--) {
    const p = view.stack[i]!;
    if (p.t === 'block' && p['targetId'] === targetId) return !!p['defenderDown'];
  }
  return false;
}

function knockDown(b: BotView, p: Player): void {
  p.stance = 'prone';
  if (b.ball.carrier === p.id) b.ball = { pos: p.pos && { ...p.pos }, carrier: null };
}

/** Value of a board for `side`, counting players still to act if it is that side's turn. */
function judge(b: BotView, prep: Prep, turnover: boolean): number {
  let v = evaluate(b, prep);
  const turnSide = b.active;
  if (!turnover && turnSide === prep.side) v += prep.weights.perPlayer * stillToAct(b, prep);
  // Their turnover throws away the rest of their turn: good for us.
  if (turnover && turnSide !== prep.side) v += prep.weights.perPlayer * stillToActFor(b, turnSide);
  return v;
}

function stillToActFor(b: BotView, side: Side): number {
  return b.players.filter((q) => q.side === side && q.location === 'pitch' && !q.activated && q.stance !== 'stunned').length;
}

export function answer(view: BotView, legal: readonly Action[], weights: Weights): Action {
  const prompt = view.prompt!;
  const pick = (pred: (a: Action) => boolean): Action => legal.find(pred) ?? legal[0]!;
  if (prompt.kind !== 'blockDie' && prompt.kind !== 'push' && prompt.kind !== 'followUp') return answerPrompt(view, legal);
  const prep = prepare(view, weights, new Map(), prompt.side);

  if (prompt.kind === 'blockDie') {
    const a = player(view, prompt.attackerId);
    const t = player(view, prompt.targetId);
    let best = 0;
    let bestValue = -Infinity;
    prompt.dice.forEach((face, i) => {
      const o = blockOutcome(a, t, face);
      const b = copy(view);
      const ba = find(b, a.id);
      const bt = find(b, t.id);
      let bonus = 0;
      if (o.pushed && bt.pos && ba.pos) {
        const back = sq(2 * bt.pos.x - ba.pos.x, 2 * bt.pos.y - ba.pos.y);
        if (onPitch(b.format, back) && !playerAt(b, back)) bt.pos = back;
      }
      if (o.defenderDown) {
        knockDown(b, bt);
        const k = knockdownOdds(t, hasSkill(a, 'MightyBlow'));
        bonus += (t.side === prompt.side ? -1 : 1) * weights.material * (k.ko + k.cas);
      }
      if (o.attackerDown) {
        knockDown(b, ba);
        const k = knockdownOdds(a, hasSkill(t, 'MightyBlow'));
        bonus += (a.side === prompt.side ? -1 : 1) * weights.material * (k.ko + k.cas);
      }
      const v = judge(b, prep, o.attackerDown) + bonus;
      if (v > bestValue) {
        bestValue = v;
        best = i;
      }
    });
    return pick((x) => x.type === 'blockDie' && x.index === best);
  }

  if (prompt.kind === 'push') {
    const down = targetGoesDown(view, prompt.playerId);
    let best: Square = prompt.squares[0]!;
    let bestValue = -Infinity;
    for (const s of prompt.squares) {
      const b = copy(view);
      const v = find(b, prompt.playerId);
      if (onPitch(b.format, s)) v.pos = { ...s };
      else {
        // Into the crowd: off the pitch (and hurt, often).
        v.location = 'reserves';
        if (b.ball.carrier === v.id) b.ball = { pos: { ...s }, carrier: null };
        v.pos = null;
      }
      if (down && v.pos) knockDown(b, v);
      const value = judge(b, prep, false);
      if (value > bestValue) {
        bestValue = value;
        best = s;
      }
    }
    return pick((x) => x.type === 'push' && sameSquare(x.square, best));
  }

  // Follow up or stay: compare the two boards.
  const down = targetGoesDown(view, findTarget(view, prompt.playerId) ?? '');
  const stay = copy(view);
  const go = copy(view);
  find(go, prompt.playerId).pos = { ...prompt.square };
  const victim = findTarget(view, prompt.playerId);
  if (down && victim) {
    knockDown(stay, find(stay, victim));
    knockDown(go, find(go, victim));
  }
  const follow = judge(go, prep, false) > judge(stay, prep, false);
  return pick((x) => x.type === 'followUp' && x.follow === follow);
}

function findTarget(view: BotView, attackerId: string): string | undefined {
  for (let i = view.stack.length - 1; i >= 0; i--) {
    const p = view.stack[i]!;
    if (p.t === 'block' && p['attackerId'] === attackerId) return p['targetId'] as string;
  }
  return undefined;
}

