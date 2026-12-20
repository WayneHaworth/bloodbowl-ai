import type { GameEvent, Side } from '../../engine/index.ts';

// A turn can include prompts for the other coach. Navigate by the actual
// start events, so a prompt or a new drive never splits a scoring play.
export function previousTurn(events: GameEvent[][], from: number, side?: Side): number | null {
  for (let i = from; i >= 0; i--) {
    if (events[i]?.some((e) => e.type === 'turnStart' && (!side || e.side === side))) return i;
  }
  return null;
}

export function nextTurn(events: GameEvent[][], from: number): number | null {
  for (let i = from + 1; i < events.length; i++) {
    if (events[i]!.some((e) => e.type === 'turnStart')) return i;
  }
  return null;
}
