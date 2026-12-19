// Claude's bots. Only Claude edits this folder.
import type { BotFactory } from '../kit/types.ts';
import { greedyBot } from './greedy.ts';
import { intentBot } from './intent/index.ts';
import { plannerBot } from './planner/index.ts';
import { randomBot } from './random.ts';

export const bots: Record<string, BotFactory> = {
  random: randomBot,
  greedy: greedyBot,
  intent: intentBot,
  planner: plannerBot,
};
