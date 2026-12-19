// A game in the viewer: the replay record plus every state along the way, so
// any moment can be shown. The last state is the live game.

import { apply, replayStates, type Action, type GameEvent, type GameState, type Replay } from '../engine/index.ts';

export class Session {
  readonly replay: Replay;
  readonly states: GameState[];
  readonly events: GameEvent[][];
  /** Index of the state being shown. */
  cursor: number;

  constructor(replay: Replay) {
    this.replay = replay;
    const built = replayStates(replay);
    this.states = built.states;
    this.events = built.events;
    this.cursor = this.states.length - 1;
  }

  get live(): GameState {
    return this.states[this.states.length - 1]!;
  }

  get viewed(): GameState {
    return this.states[this.cursor]!;
  }

  get atLive(): boolean {
    return this.cursor === this.states.length - 1;
  }

  /** Play an action on the live game. The view follows if it was at the end. */
  apply(action: Action): void {
    const follow = this.atLive;
    const out = apply(this.live, action);
    this.replay.actions.push(action);
    this.states.push(out.state);
    this.events.push(out.events);
    if (follow) this.cursor = this.states.length - 1;
  }

  /** Drop everything after state `length - 1` (for undo). The view moves to the new end. */
  truncate(length: number): void {
    if (length < 1 || length >= this.states.length) return;
    this.states.length = length;
    this.events.length = length;
    this.replay.actions.length = length - 1;
    this.cursor = length - 1;
  }

  seek(index: number): void {
    this.cursor = Math.max(0, Math.min(this.states.length - 1, index));
  }
}
