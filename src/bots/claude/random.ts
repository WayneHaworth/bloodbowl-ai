// Baseline: picks a random legal action. Uses the default formation and only
// ends the turn by choice one time in six, so it at least does things.

import { SeededDice, type Action } from '../../engine/index.ts';
import type { Bot, BotFactory } from '../kit/types.ts';

export const randomBot: BotFactory = (seed): Bot => {
  const dice = SeededDice.fromSeed(seed);
  return {
    name: 'random',
    decide(_view, legal): Action {
      const auto = legal.find((a) => a.type === 'setupAuto');
      if (auto) return auto;
      const busy = legal.filter((a) => a.type !== 'endTurn');
      const pool = busy.length > 0 && dice.d6() > 1 ? busy : legal;
      return pool[dice.roll(pool.length) - 1]!;
    },
  };
};
