// The planner bot (Phase 5). The orchestrator from Phase 4 still decides the
// intention (and with it whether to stall), and explains what the bot is up
// to. What to actually do each activation comes from the turn planner's
// search over imagined boards instead of hand-scored candidates.

import { player, sameSquare, type Action, type BotView } from '../../../engine/index.ts';
import { routes } from '../../kit/pathfind.ts';
import { chooseKick } from '../prompts.ts';
import { answer } from './prompts.ts';
import type { Bot, BotFactory } from '../../kit/types.ts';
import { Reading } from '../intent/intentions.ts';
import { Orchestrator } from '../intent/orchestrator.ts';
import { Ctx, type CagePlan } from '../intent/plays.ts';
import { measure } from '../intent/situation.ts';
import { DEFAULT_WEIGHTS, prepare, type Weights } from './evaluate.ts';
import type { Plan } from './imagine.ts';
import { beamTurn } from './beam.ts';
import { scoreThisTurn, scoreThreshold } from './score.ts';

/** A planner with some weights changed (the tuner uses this). */
export const makePlanner = (overrides: Partial<Weights> = {}): BotFactory => (): Bot => {
  const base: Weights = { ...DEFAULT_WEIGHTS, ...overrides };
  const orchestrator = new Orchestrator();
  const cageMemo = new Map<string, CagePlan>();
  let plan: (Plan & { left: Plan['path']; finished: boolean }) | null = null;
  let lastWhy = '';
  let weightsNow: Weights = base;

  return {
    name: 'planner',
    explain: () => (orchestrator.label ? `${orchestrator.label}${lastWhy ? `: ${lastWhy}` : ''}` : ''),
    intent: () => {
      if (!plan) return null;
      const f = plan.finish;
      const targetId = f?.type === 'handoff' ? f.targetId : f?.type === 'pass' ? f.receiverId : plan.target;
      return { playerId: plan.playerId, path: plan.path, ...(targetId ? { targetId } : {}), ...(f?.type === 'pass' ? { square: f.square } : {}) };
    },
    decide(view, legal): Action {
      if (view.prompt) return answer(view, legal, weightsNow);
      const auto = legal.find((a) => a.type === 'setupAuto');
      if (auto) return auto;
      if (view.phase === 'kickoff') return chooseKick(view, legal);
      if (view.activation) return continueActivation(view, legal);
      plan = null;

      const ctx = new Ctx(view, measure(view), legal);
      const { intention } = orchestrator.choose(new Reading(ctx, cageMemo));
      const weights: Weights = { ...base, stall: intention.name === 'stall' };
      weightsNow = weights;
      // A touchdown this turn beats any position: take a good enough chain first.
      const chain = scoreThisTurn(ctx);
      if (chain && chain.chance >= scoreThreshold(ctx.sit.turnsLeft, weights.scoreNow, weights.stall, weights.stallTurns)) {
        const go = ctx.activation(chain.plan);
        if (go) {
          plan = { ...chain.plan, left: [...chain.plan.path], finished: false };
          lastWhy = `${chain.plan.why} (${Math.round(chain.chance * 100)}%)`;
          return go;
        }
      }
      const ours = new Map(ctx.free().map((p) => [p.id, ctx.bareRoutesOf(p)]));
      const pick = beamTurn(ctx, prepare(view, weights, ours));
      if (pick) {
        plan = { ...pick.plan, left: [...pick.plan.path], finished: false };
        lastWhy = pick.plan.why;
        return ctx.activation(pick.plan)!;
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
    if (plan.left.length > 0) {
      const next = plan.left[0]!;
      let step = legal.find((a) => a.type === 'moveTo' && sameSquare(a.square, next));
      if (!step) {
        const dest = plan.path.at(-1)!;
        const r = routes(view, me).get(`${dest.x},${dest.y}`);
        plan.left = r ? [...r.path] : [];
        const again = plan.left[0];
        step = again && legal.find((a) => a.type === 'moveTo' && sameSquare(a.square, again));
      }
      if (step) {
        plan.left.shift();
        return step;
      }
      plan.left = [];
    }
    const f = plan.finish;
    if (f && !plan.finished) {
      plan.finished = true;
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

export const plannerBot: BotFactory = makePlanner();
