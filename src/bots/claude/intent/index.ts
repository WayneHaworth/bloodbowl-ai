// The intent bot (Phase 4). Each time it must start an activation it reads
// the situation, lets the orchestrator confirm or change the intention, asks
// that intention for candidate activations, and plays them safest first:
// anything with no risk of a turnover before anything that needs a roll, and
// among the risky ones the action whose failure would cost the least of the
// rest of the turn. Within an activation it follows the chosen route.

import { player, sameSquare, type Action, type BotView, type Square } from '../../../engine/index.ts';
import { routes } from '../../kit/pathfind.ts';
import { answerPrompt, chooseKick } from '../prompts.ts';
import type { Bot, BotFactory } from '../../kit/types.ts';
import { Reading } from './intentions.ts';
import { Orchestrator } from './orchestrator.ts';
import { Ctx, type CagePlan, type Candidate, type Finish } from './plays.ts';
import { measure } from './situation.ts';

/** Below this an action is not worth the time (or the risk). */
const MIN_EV = 0.05;

interface ActivePlan {
  playerId: string;
  path: Square[];
  dest: Square | null;
  finish: Finish | undefined;
}

export const intentBot: BotFactory = (): Bot => {
  const orchestrator = new Orchestrator();
  const cageMemo = new Map<string, CagePlan>();
  let plan: ActivePlan | null = null;
  let lastWhy = '';

  return {
    name: 'intent',
    explain: () => (orchestrator.label ? `${orchestrator.label}${lastWhy ? `: ${lastWhy}` : ''}` : ''),
    decide(view, legal): Action {
      if (view.prompt) return answerPrompt(view, legal);
      const auto = legal.find((a) => a.type === 'setupAuto');
      if (auto) return auto;
      if (view.phase === 'kickoff') return chooseKick(view, legal);
      if (view.activation) return continueActivation(view, legal);
      plan = null;

      const ctx = new Ctx(view, measure(view), legal);
      const reading = new Reading(ctx, cageMemo);
      const { intention } = orchestrator.choose(reading);
      const pick = choose(ctx, intention.candidates(reading));
      if (pick) {
        const act = ctx.activation(pick)!;
        plan = { playerId: pick.playerId, path: [...pick.path], dest: pick.path.at(-1) ?? null, finish: pick.finish };
        lastWhy = pick.why;
        return act;
      }
      lastWhy = '';
      return legal.find((a) => a.type === 'endTurn') ?? legal[0]!;
    },
  };

  function continueActivation(view: BotView, legal: readonly Action[]): Action {
    const act = view.activation!;
    const me = player(view, act.playerId);
    const end = legal.find((a) => a.type === 'endActivation') ?? legal[0]!;
    if (!plan || plan.playerId !== me.id || !me.pos || me.stance !== 'standing') return end;
    if (plan.path.length > 0) {
      const next = plan.path[0]!;
      let step = legal.find((a) => a.type === 'moveTo' && sameSquare(a.square, next));
      if (!step && plan.dest) {
        // Knocked off the planned route (a push, say): find a new one to the same square.
        const r = routes(view, me).get(`${plan.dest.x},${plan.dest.y}`);
        plan.path = r ? [...r.path] : [];
        const again = plan.path[0];
        step = again && legal.find((a) => a.type === 'moveTo' && sameSquare(a.square, again));
      }
      if (step) {
        plan.path.shift();
        return step;
      }
      plan.path = [];
    }
    const f = plan.finish;
    plan.finish = undefined;
    if (f) {
      const done = legal.find(
        (a) =>
          (f.type === 'blitzBlock' && a.type === 'blitzBlock') ||
          (f.type === 'handoff' && a.type === 'handoff' && a.targetId === f.targetId) ||
          (f.type === 'pass' && a.type === 'pass' && sameSquare(a.square, f.square)),
      );
      if (done) return done;
    }
    return end;
  }
};

/**
 * Risk ordering. Safe candidates first, best value first. Then risky ones,
 * scoring each by its own value minus what a failure would throw away: the
 * chance it fails times the value of the other risky plays still to come.
 */
export function choose(ctx: Ctx, all: Candidate[]): Candidate | null {
  const usable = all.filter((c) => c.ev > MIN_EV && ctx.activation(c));
  const safe = usable.filter((c) => c.safe);
  if (safe.length) return safe.reduce((a, b) => (b.ev > a.ev ? b : a));
  const risky = usable;
  if (!risky.length) return null;
  // The best risky play per player (one activation each).
  const bestPer = new Map<string, Candidate>();
  for (const c of risky) if (!bestPer.has(c.playerId) || c.ev > bestPer.get(c.playerId)!.ev) bestPer.set(c.playerId, c);
  const total = [...bestPer.values()].reduce((s, c) => s + c.ev, 0);
  let best: Candidate | null = null;
  let bestScore = -Infinity;
  for (const c of risky) {
    const rest = total - (bestPer.get(c.playerId)?.ev ?? 0);
    const score = c.ev - (1 - c.chance) * rest;
    if (score > bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}
