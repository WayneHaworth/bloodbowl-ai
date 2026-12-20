// Gemini Blood Bowl 7s AI.
// Uses:
//   - Dynamic formation setup & kick-off targeting (setup.ts)
//   - GrodBot-inspired tactical board evaluator (evaluate.ts)
//   - Multi-activation Beam Search with exact cumulative turnover odds (search.ts)
//   - Exact-EV prompt solver with crowd surfs & reroll economy (prompts.ts)
//
// Strictly uses only BotView (no dice state) and the engine's public API.

import { onPitchPlayers, player, sameSquare, type Action, type BotView, type Side, type Square } from '../../engine/index.ts';
import type { Bot, BotFactory } from '../kit/types.ts';
import { prepareEval } from './evaluate.ts';
import { buildMoveGrid, fastRoutes, type FastRoutes } from './pathfind.ts';
import { solvePrompt } from './prompts.ts';
import { DEFAULT_SEARCH_CONFIG, searchTurn, type SearchConfig } from './search.ts';
import { chooseKickTarget, chooseSetup } from './setup.ts';
import { DEFAULT_EVAL_WEIGHTS, type CandidatePlan, type EvalWeights } from './types.ts';

export interface GeminiOptions {
  weights?: Partial<EvalWeights>;
  search?: Partial<SearchConfig>;
}

export const makeGemini = (options: GeminiOptions = {}): BotFactory => (): Bot => {
  const weights: EvalWeights = { ...DEFAULT_EVAL_WEIGHTS, ...options.weights };
  const searchCfg: SearchConfig = { ...DEFAULT_SEARCH_CONFIG, ...options.search };
  const setupMemo: { plan: { playerId: string; square: Square }[] | null; side: Side | null } = {
    plan: null,
    side: null,
  };
  let activePlan: { plan: CandidatePlan; left: Square[]; finished: boolean } | null = null;
  let lastWhy = '';

  return {
    name: 'gemini_v3',
    explain: () => (lastWhy ? `Beam v3: ${lastWhy}` : ''),
    decide(view: BotView, legal: readonly Action[]): Action {
      if (view.prompt) return solvePrompt(view, legal, weights);
      if (view.phase === 'setup') return chooseSetup(view, legal, setupMemo);
      if (view.phase === 'kickoff') return chooseKickTarget(view, legal);
      if (view.activation) return continueActivation(view, legal);

      activePlan = null;
      const free = onPitchPlayers(view, view.active).filter((p) => !p.activated && p.stance === 'standing');
      const rootGrid = buildMoveGrid(view, view.active);
      const ourRoutes = new Map<string, FastRoutes>();
      for (const p of free) ourRoutes.set(p.id, fastRoutes(view, p, { teamRerolls: 0 }, rootGrid));
      const prep = prepareEval(view, weights, ourRoutes);
      const pick = searchTurn(view, prep, legal, searchCfg, ourRoutes, rootGrid);
      if (pick) {
        activePlan = { plan: pick.plan, left: [...pick.plan.path], finished: false };
        lastWhy = `${pick.plan.why} (d${pick.depthReached})`;
        const start = legal.find(
          (a) =>
            a.type === 'activate' &&
            a.playerId === pick.plan.playerId &&
            a.kind === pick.plan.kind &&
            (pick.plan.kind !== 'block' || a.target === pick.plan.targetId) &&
            (pick.plan.kind !== 'blitz' || a.target === pick.plan.targetId),
        );
        if (start) return start;
      }

      lastWhy = '';
      return legal.find((a) => a.type === 'endTurn') ?? legal[0]!;
    },
  };

  function continueActivation(view: BotView, legal: readonly Action[]): Action {
    const act = view.activation!;
    const me = player(view, act.playerId);
    const end = legal.find((a) => a.type === 'endActivation') ?? legal[0]!;
    if (!activePlan || activePlan.plan.playerId !== me.id || !me.pos || me.stance !== 'standing') return end;

    if (activePlan.left.length > 0) {
      const next = activePlan.left[0]!;
      let step = legal.find((a) => a.type === 'moveTo' && sameSquare(a.square, next));
      if (!step) {
        // Re-path if an unexpected bounce or prompt shifted the board.
        const dest = activePlan.plan.path.at(-1);
        if (dest) {
          const r = fastRoutes(view, me).byKey[dest.x * view.format.width + dest.y];
          activePlan.left = r ? [...r.path] : [];
          const again = activePlan.left[0];
          step = again && legal.find((a) => a.type === 'moveTo' && sameSquare(a.square, again));
        }
      }
      if (step) {
        activePlan.left.shift();
        return step;
      }
      activePlan.left = [];
    }

    const fin = activePlan.plan.finish;
    if (fin && !activePlan.finished) {
      activePlan.finished = true;
      const done = legal.find(
        (a) =>
          (fin.type === 'blitzBlock' && a.type === 'blitzBlock') ||
          (fin.type === 'handoff' && a.type === 'handoff' && a.targetId === fin.targetId) ||
          (fin.type === 'pass' && a.type === 'pass' && sameSquare(a.square, fin.square)),
      );
      if (done) return done;
    }

    return end;
  }
};

export const geminiV3Bot: BotFactory = makeGemini();
