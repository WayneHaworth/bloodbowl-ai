// What a bot is allowed to see.
//
// Blood Bowl has no hidden information except the dice: both coaches see the
// whole board. The engine keeps its seeded dice state inside GameState so that
// replays and saved games are exact, which means a copy of the state can
// predict every future roll. A bot must never get that, so bots receive a
// view with the dice removed. See docs/decisions/0012-bots-cannot-see-dice.md.

import type { GameState } from './types.ts';

/** A game state with the dice hidden. Safe to give to a bot. */
export type BotView = GameState & { rng: null };

/**
 * Make a bot's view of the game. It is a deep copy, so a bot cannot change the
 * real game either. Cost is one copy per bot decision (well under a
 * millisecond); a planner's lookahead then works from the view at no extra cost.
 */
export function botView(state: GameState): BotView {
  const { rng: _hidden, ...visible } = state;
  return { ...structuredClone(visible), rng: null };
}
