// The registry of every bot in the repo. Each AI owns its own folder and
// lists its bots in that folder's bots.ts; this file only merges them.
// Bot names must be unique across folders.
import { bots as claude } from './claude/bots.ts';
import { bots as gemini } from './gemini/bots.ts';
import { bots as gpt } from './gpt/bots.ts';
import { bots as grok } from './grok/bots.ts';
import type { BotFactory } from './kit/types.ts';

export type { Bot, BotFactory } from './kit/types.ts';

/** Which AI owns each bot, by name. */
export const OWNERS: Record<string, 'claude' | 'gemini' | 'gpt' | 'grok'> = {};

function merge(): Record<string, BotFactory> {
  const out: Record<string, BotFactory> = {};
  for (const [owner, set] of [['claude', claude], ['gemini', gemini], ['gpt', gpt], ['grok', grok]] as const) {
    for (const [name, f] of Object.entries(set)) {
      if (out[name]) throw new Error(`Bot name ${name} is used twice`);
      out[name] = f;
      OWNERS[name] = owner;
    }
  }
  return out;
}

export const BOTS: Record<string, BotFactory> = merge();

export { routes, type Route, type RouteOptions } from './kit/pathfind.ts';
export { tackleZones, threat, safeSquares, passLanes, grid, at, type Grid } from './kit/heat.ts';
export { blitzDanger, dangerAt, enemyRoutes, scratchBoard, type EnemyRoutes } from './kit/danger.ts';
