import { expect, it } from 'vitest';
import { type GameEvent } from '../../engine/index.ts';
import { createMatch, Match } from './match.ts';
import { pending, results } from './results.ts';

it('shows the individual rolls in order and keeps the victim location for injury', () => {
  const { session } = createMatch('human', 5);
  const state = structuredClone(session.live);
  const p = state.players.find((x) => x.id === 'h1')!;
  const at = p.pos!;
  p.pos = null;
  const events: GameEvent[] = [
    { type: 'roll', playerId: p.id, what: 'armour', dice: [5, 6], target: 9, success: true },
    { type: 'roll', playerId: p.id, what: 'injury', dice: [4, 4] },
    { type: 'status', playerId: p.id, location: 'ko' },
    { type: 'roll', what: 'bounce', dice: [8] },
  ];
  session.states.push(state);
  session.events.push(events);
  const i = session.states.length - 1;
  const queue = results(session, i, i);
  expect(queue.map((x) => x.roll?.faces)).toEqual([[5, 6], [4, 4], undefined]);
  expect(queue[1]!.roll?.at).toEqual(at);
  expect(queue[1]!.html).toContain('Knocked out');
  expect(queue[2]!.html).toContain('bounces');
});

it('shows the same pending block faces after a declined reroll and reload', () => {
  const m = createMatch('human', 5);
  const { session } = new Match(m.save());
  expect(pending(session)).toEqual([]);
  const dice = ['push', 'stumble'] as const;
  const state = structuredClone(session.live);
  state.prompt = { kind: 'blockDie', side: 'home', attackerId: 'h1', targetId: 'a1', dice: [...dice] };
  session.states.push(state, state);
  session.events.push([{ type: 'blockDice', playerId: 'h1', targetId: 'a1', chooser: 'home', dice: [...dice] }], []);
  session.cursor += 2;
  expect(pending(session).map((x) => x.roll?.faces)).toEqual([dice]);
});
