// Kip: original Blood Bowl Sevens AI bot built from scratch.

import type { Action, BotView, Square } from '../../engine/index.ts';
import type { Bot, BotFactory } from '../kit/types.ts';
import { executeTurnAction, type ActivePlan } from './planner.ts';
import { choosePromptAction } from './prompts.ts';
import { chooseKickAction, chooseSetupAction } from './setup.ts';

export const createKip: BotFactory = (_seed: number): Bot => {
  const planRef: { current: ActivePlan | null; note: string } = { current: null, note: '' };

  return {
    name: 'kip',

    decide(view: BotView, legal: readonly Action[]): Action {
      if (legal.length === 1) return legal[0]!;

      if (view.prompt) {
        return choosePromptAction(view, legal);
      }
      if (view.phase === 'setup') {
        planRef.current = null;
        return chooseSetupAction(view, legal);
      }
      if (view.phase === 'kickoff') {
        planRef.current = null;
        return chooseKickAction(view, legal);
      }
      return executeTurnAction(view, legal, planRef);
    },

    explain(): string {
      return planRef.note;
    },

    intent(): { playerId: string; path: readonly Square[]; targetId?: string; square?: Square } | null {
      const m = planRef.current?.macro;
      if (!m) return null;
      const out: { playerId: string; path: readonly Square[]; targetId?: string; square?: Square } = {
        playerId: m.playerId,
        path: m.path,
      };
      if (m.targetId !== undefined) out.targetId = m.targetId;
      if (m.targetSquare !== undefined) out.square = m.targetSquare;
      return out;
    },
  };
};

export const bots: Record<string, BotFactory> = {
  kip: createKip,
};
