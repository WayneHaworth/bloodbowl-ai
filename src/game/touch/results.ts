import type { GameEvent, GameState } from '../../engine/index.ts';
import { formatEvent } from '../log.ts';
import { casts } from '../tabletop/rolls.ts';
import type { Session } from '../session.ts';

export type Result = {
  state: GameState;
  html: string;
  roll: ReturnType<typeof casts>[number] | undefined;
};

// Read each action separately. A player can move, roll again or leave the
// pitch before the UI gets the final state of a multi-step route.
export function results(session: Session, from: number, to: number): Result[] {
  const list: Result[] = [];
  for (let i = Math.max(1, from); i <= to; i++) {
    const before = session.states[i - 1]!;
    const state = session.states[i]!;
    const events = session.events[i]!;
    const throws = casts(events, before.players, state.players);
    for (const e of events) {
      if (e.type !== 'roll' && e.type !== 'blockDice' && e.type !== 'kickoffEvent') continue;
      const line = formatEvent(state, e);
      if (!line) continue;
      const roll = e.type === 'kickoffEvent' ? undefined : throws.find((t) => t.faces === e.dice);
      const extra = e.type === 'roll' ? consequence(events, e) : '';
      list.push({ state, html: line.html + extra, roll });
    }
  }
  return list;
}

// Restore only the unresolved die. A declined reroll has no new dice event.
export function pending(session: Session) {
  const prompt = session.live.prompt;
  if (!prompt || !['reroll', 'blockDie', 'blockReroll'].includes(prompt.kind)) return [];
  for (let i = session.cursor; i >= 1; i--) {
    const entry = results(session, i, i).at(-1);
    if (entry) return [entry];
  }
  return [];
}

function consequence(events: GameEvent[], e: Extract<GameEvent, { type: 'roll' }>) {
  if (!e.what.includes('injury')) return '';
  const outcome = events.slice(events.indexOf(e) + 1).find((x) => x.type === 'status' && x.playerId === e.playerId);
  if (outcome?.type !== 'status') return '';
  if (outcome.stance === 'stunned') return ' · Stunned';
  if (outcome.location === 'ko') return ' · Knocked out';
  if (outcome.location === 'cas') return ' · Casualty';
  return '';
}
