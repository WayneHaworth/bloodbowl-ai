// Public bot API: the interface and the registry of available bots.
import { greedyBot } from './greedy.ts';
import { intentBot } from './intent/index.ts';
import { plannerBot } from './planner/index.ts';
import { randomBot } from './random.ts';
import type { BotFactory } from './types.ts';
import { geminiV3Bot } from '../bench/gemini_v3/index.ts';
import { plannerV5Bot } from '../bench/planner_v5/index.ts';

export type { Bot, BotFactory } from './types.ts';

export const BOTS: Record<string, BotFactory> = {
  random: randomBot,
  greedy: greedyBot,
  intent: intentBot,
  planner: plannerBot,
  // Frozen benchmarks (src/bench/).
  planner_v5: plannerV5Bot,
  gemini_v3: geminiV3Bot,
};
export { routes, type Route, type RouteOptions } from './pathfind.ts';
export { tackleZones, threat, safeSquares, passLanes, grid, at, type Grid } from './heat.ts';
export { blitzDanger, dangerAt, enemyRoutes, scratchBoard, type EnemyRoutes } from './danger.ts';
