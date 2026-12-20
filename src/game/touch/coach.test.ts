import { it, expect } from 'vitest';
import { botView, newGame, SEVENS, HUMAN_SEVENS, ORC_SEVENS, player, type Action } from '../../engine/index.ts';
import { createMatch } from './match.ts';
import { advise } from '../coaching/guide.ts';
import { describePlay, playStep, percentage } from './coach.ts';

// Last-turn loose ball and a marked outlet from the phone screenshot.
function fixture(i: number) {
  const s = newGame({ format: SEVENS, home: HUMAN_SEVENS, away: ORC_SEVENS, seed: i });
  s.phase = 'turn';
  s.teams.home.score = 0;
  s.teams.away.score = 1;
  s.teams.home.turn = 6;
  s.teams.away.turn = 6;
  s.teams.home.rerollsLeft = 0;
  s.teams.away.rerollsLeft = 0;
  s.active = 'home';
  s.ball = { carrier: null, pos: { x: 14, y: 1 } };
  for (const [id, x, y, stance = 'standing'] of [
    ['h1', 11, 2],
    ['h2', 11, 6],
    ['h3', 11, 3, 'stunned'],
    ['h4', 12, 1],
    ['h5', 9, 4],
    ['h6', 10, 3],
    ['h7', 10, 2],
    ['a5', 13, 1],
    ['a3', 13, 2, 'prone'],
    ['a1', 12, 3, 'prone'],
    ['a4', 13, 4],
    ['a7', 12, 6],
    ['a2', 7, 5],
  ] as const) {
    const p = player(s, id);
    Object.assign(p, { pos: { x, y }, location: 'pitch', activated: ['h1', 'h4'].includes(id), stance });
  }

  const m = createMatch('human', 5);
  m.session.states[m.session.cursor] = s;
  return m;
}

function suggestion(m: ReturnType<typeof fixture>, aim: Action[] = []) {
  const v = botView(m.state);
  return describePlay(v, advise(v, m.legal), m.session.events.at(-1)!, aim);
}
it('keeps long shots distinct from impossible or guaranteed results', () => {
  expect([0, 0.000001, 0.003215, 0.5, 0.999999, 1].map(percentage)).toEqual([
    '0%',
    '<0.01%',
    '0.32%',
    '50%',
    '>99.99%',
    '100%',
  ]);
});
it('prices and plays both legs of the last-turn pass, including the receiver rush', () => {
  const m = fixture(264);
  const card = suggestion(m);
  expect(card.chance).toBeCloseTo(0.0032150205761316874, 10);
  expect(card.outcome).toBe('to score');
  expect(card.run).toHaveLength(9);
  expect(card.actions.filter((a) => a.type === 'activate')).toEqual([
    { type: 'activate', playerId: 'h7', kind: 'pass' },
    { type: 'activate', playerId: 'h2', kind: 'move' },
  ]);
  expect(card.reason).not.toContain('0%');
  const queue = card.actions.slice();
  while (playStep(m, queue)) {}
  expect(queue).toHaveLength(0);
  expect(m.state.teams.home.score).toBe(1);
});
it('hands back control on a failed dodge and quotes just the fresh roll', () => {
  const m = fixture(1);
  const queue = suggestion(m).actions;
  m.state.teams.home.rerollsLeft = 1;
  while (playStep(m, queue)) {}
  expect(m.state.prompt?.kind).toBe('reroll');
  expect(m.state.teams.home.rerollsLeft).toBe(1);
  expect(queue.length).toBeGreaterThan(0);
  expect(suggestion(m).chance).toBe(0.5);
  expect(m.checkpoints).toHaveLength(0);
});
it('stops after a turnover even when it is our next setup', () => {
  const m = fixture(1),
    queue = suggestion(m).actions;
  while (playStep(m, queue)) {}
  expect(queue.length).toBeGreaterThan(0);
  expect(m.session.replay.actions.some((a) => a.type === 'pass')).toBe(false);
});
it('prices a selected route independently of the suggested scoring play', () => {
  const m = fixture(1);
  const aim: Action[] = [
    { type: 'activate', playerId: 'h7', kind: 'move' },
    { type: 'moveTo', square: { x: 11, y: 1 } },
  ];
  const card = suggestion(m, aim);
  const closed = describePlay(botView(m.state), undefined, [], aim);
  expect(closed).toEqual(card);
  expect(card.actions).toEqual(aim);
  expect(card.chance).toEqual(1);
  expect(card.run).toHaveLength(0);
});
it('can follow hints in both halves without auto-answering a prompt or ending a turn', () => {
  for (const team of ['orc', 'human'] as const) {
    const m = createMatch(team, 15);
    let previous,
      prompts = 0;
    for (let n = 0; n < 1500 && m.state.phase !== 'gameOver'; n++) {
      if (!m.mine) {
        m.botStep();
        previous = undefined;
        continue;
      }
      const v = botView(m.state);
      const tip = advise(v, m.legal, previous);
      previous = tip.line;
      const card = describePlay(v, tip, m.session.events.at(-1)!);
      const before = m.session.cursor;
      if (card.actions.length) {
        expect(card.actions.some((a) => a.type === 'endTurn')).toBe(false);
        if (m.state.prompt) {
          prompts++;
          expect(card.actions).toHaveLength(1);
        }
        const queue = card.actions.slice();
        while (playStep(m, queue)) expect(m.state.prompt).toBeNull();
      } else {
        const done = m.legal.find((a) => a.type === 'endActivation' || a.type === 'endTurn');
        expect(done).toBeDefined();
        m.act([done!]);
      }
      expect(m.session.cursor, card.title).toBeGreaterThan(before);
    }
    expect(prompts).toBeGreaterThan(0);
    expect(m.state.phase).toBe('gameOver');
  }
}, 20000);
