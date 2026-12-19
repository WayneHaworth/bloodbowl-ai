// Replays. A game is fully described by its format, the two team lists, the
// seed and the actions taken, because every roll comes from the seeded dice.
// That makes replays tiny and exact, and is also how online play can work:
// both sides apply the same actions to the same starting state.

import { FORMATS } from './format.ts';
import { apply, newGame } from './game.ts';
import { TEAM_LISTS } from './rosters.ts';
import type { Action, GameEvent, GameState } from './types.ts';

export interface Replay {
  version: 1;
  format: string;
  home: string;
  away: string;
  seed: number;
  /** Optional labels, such as which bot played each side. */
  labels?: { home?: string; away?: string };
  actions: Action[];
}

export function replayStart(r: Replay): GameState {
  const format = FORMATS[r.format];
  const home = TEAM_LISTS[r.home];
  const away = TEAM_LISTS[r.away];
  if (!format || !home || !away) throw new Error(`Unknown format or team in replay: ${r.format}, ${r.home}, ${r.away}`);
  return newGame({ format, home, away, seed: r.seed });
}

/** Every state of the game: index 0 is the start, index i is after action i. */
export function replayStates(r: Replay): { states: GameState[]; events: GameEvent[][] } {
  const states = [replayStart(r)];
  const events: GameEvent[][] = [[]];
  for (const action of r.actions) {
    const out = apply(states[states.length - 1]!, action);
    states.push(out.state);
    events.push(out.events);
  }
  return { states, events };
}
