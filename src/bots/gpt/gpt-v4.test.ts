import { describe, expect, it } from 'vitest';
import { botView, ELEVENS, isScoringSquare, legalActions } from '../../engine/index.ts';
import { scenario } from '../../engine/scenario.ts';
import { Pitch } from './routes.ts';
import { recover } from './v4/finish.ts';
import { BOTS } from '../index.ts';

function start(s: ReturnType<typeof scenario>) {
  const view = botView(s);
  const legal = legalActions(s);
  const before = JSON.stringify(view);
  const action = BOTS.gpt_v4!(0).decide(view, legal);
  expect(legal).toContain(action);
  expect(JSON.stringify(view)).toBe(before);
  return action;
}

describe('v4 scoring decisions', () => {
  it('moves a doubly marked catcher before the throw, then delivers to the end zone', () => {
    const s = scenario({
      home: [
        { id: 'h4', x: 6, y: 4 },
        { id: 'h3', x: 13, y: 5 },
      ],
      away: [
        { id: 'a5', x: 12, y: 5 },
        { id: 'a6', x: 12, y: 4 },
      ],
      ball: { carrier: 'h4' },
      rerolls: 1,
    });
    expect(start(s)).toMatchObject({ type: 'activate', playerId: 'h3', kind: 'move' });
    const q = s.players.find((p) => p.id === 'h3')!;
    q.pos = { x: s.format.length - 1, y: 5 };
    q.activated = true;
    expect(start(s)).toMatchObject({ type: 'activate', playerId: 'h4', kind: 'pass' });
  });
  it('keeps the certain direct score on a different pitch and side', () => {
    const s = scenario({
      active: 'away',
      format: { ...ELEVENS, endZoneDepth: 2 },
      home: [],
      away: [
        { id: 'a1', x: 7, y: 11, ma: 6 },
        { id: 'a2', x: 3, y: 5 },
      ],
      ball: { carrier: 'a1' },
    });
    expect(start(s)).toMatchObject({ type: 'activate', playerId: 'a1', kind: 'move' });
  });
  it('uses remaining blitz steps for a pickup and score only when reachable on the final turn', () => {
    const s = scenario({
      home: [{ id: 'h1', x: 16, y: 5 }],
      away: [{ id: 'a1', x: 15, y: 5, stance: 'prone' }],
      ball: { x: 17, y: 5 },
    });
    s.teams.home.turn = s.format.turnsPerHalf;
    s.activation = { playerId: 'h1', kind: 'blitz', maLeft: 3, rushesLeft: 0, blitzTarget: 'a1', blocked: true };
    const pitch = new Pitch(s.format);
    const route = recover(botView(s), pitch);
    expect(route).toHaveLength(3);
    expect(route[0]).toEqual(s.ball.pos);
    expect(isScoringSquare(s.format, 'home', route.at(-1)!)).toBe(true);
    s.activation.maLeft = 2;
    expect(recover(botView(s), pitch)).toEqual([]);
  });
});
