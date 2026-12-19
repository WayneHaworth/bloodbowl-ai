// The contract every bot implements. Bots see only a BotView (no dice state,
// decision 0012) and the list of legal actions, and return one of them.

import type { Action, BotView, Square } from '../../engine/index.ts';

export interface Bot {
  readonly name: string;
  /**
   * Pick one action from `legal`. Called whenever this bot's side must act,
   * including prompts (re-rolls, block dice, pushes). A bot may keep memory
   * between calls within one game, such as where a player is heading.
   */
  decide(view: BotView, legal: readonly Action[]): Action;
  /** Optional: what the bot is trying to do right now, in plain words (shown in the viewer). */
  explain?(): string;
  /**
   * Optional: the squares the player just activated plans to walk through,
   * and who it means to block, hand off to or pass to at the end. The viewer's
   * Hint button draws this; bots never read each other's.
   */
  intent?(): { playerId: string; path: readonly Square[]; targetId?: string; square?: Square } | null;
}

/** Makes a fresh bot for one game. The seed drives the bot's own dice only. */
export type BotFactory = (seed: number) => Bot;
