import { describe, expect, it } from 'vitest';
import {
  botView,
  catchChance,
  ELEVENS,
  legalActions,
  passOdds,
  player,
  replayStates,
  rerollsFor,
  sequenceChance,
  type BotView,
} from '../../engine/index.ts';
import { scenario } from '../../engine/scenario.ts';
import { findFinish } from './attack.ts';
import { remaining } from './coach.ts';
import { explore, path, Pitch } from './routes.ts';
import { BOTS } from '../index.ts';
import { playMatch } from '../kit/match.ts';

const decide = (s: ReturnType<typeof scenario>) => {
  const legal = legalActions(s);
  const view = botView(s);
  const before = JSON.stringify(view);
  const result = BOTS.gpt_v3!(0).decide(view, legal);
  expect(legal.includes(result)).toBe(true);
  expect(JSON.stringify(view)).toEqual(before);
  return result;
};

describe('scoring search', () => {
  it('runs straight in even when there is a team-mate further forward', () => {
    const s = scenario({
      home: [
        { id: 'h1', x: 13, y: 6 },
        { id: 'h3', x: 18, y: 2 },
      ],
      away: [],
      ball: { carrier: 'h1' },
    });
    expect(decide(s)).toMatchObject({ type: 'activate', playerId: 'h1', kind: 'move' });
  });
  it('uses the other end zone on a longer pitch', () => {
    const s = scenario({
      active: 'away',
      format: { ...ELEVENS, endZoneDepth: 2 },
      home: [],
      away: [{ id: 'a1', x: 7, y: 11, ma: 6 }],
      ball: { carrier: 'a1' },
    });
    expect(remaining(botView(s), 'away', { x: 7, y: 11 })).toBe(6);
    expect(decide(s)).toMatchObject({ playerId: 'a1', kind: 'move' });
  });
  it('picks up, walks and hands off to a player who can score', () => {
    const s = scenario({
      home: [
        { id: 'h4', x: 5, y: 4 },
        { id: 'h3', x: 11, y: 5 },
      ],
      away: [],
      ball: { x: 6, y: 4 },
      rerolls: 1,
    });
    expect(decide(s)).toMatchObject({ playerId: 'h4', kind: 'handoff' });
    const v = botView(s),
      p = player(v, 'h4');
    const rs = explore(v, new Pitch(v.format), p);
    const r = rs.find((r) => r.at.x === 10 && r.at.y === 4 && r.ball)!;
    expect(path(r)).toContainEqual(s.ball.pos);
    expect(r.chance).toBeCloseTo(sequenceChance(p, r.rolls, rerollsFor(v, p)), 10);
  });
  it('chooses a pass beyond handoff range', () => {
    const s = scenario({
      home: [
        { id: 'h4', x: 1, y: 4 },
        { id: 'h3', x: 12, y: 4 },
      ],
      away: [],
      ball: { carrier: 'h4' },
      rerolls: 1,
    });
    expect(decide(s)).toMatchObject({ playerId: 'h4', kind: 'pass' });
  });
  it('does not spend a single team reroll twice', () => {
    const v: BotView = botView(
      scenario({
        home: [
          { id: 'h6', x: 16, y: 4 },
          { id: 'h7', x: 19, y: 4 },
        ],
        away: [],
        ball: { carrier: 'h6' },
        rerolls: 1,
      }),
    );
    const p = player(v, 'h6'),
      q = player(v, 'h7');
    const start = explore(v, new Pitch(v.format), p).filter((r) => !r.steps);
    const chance = findFinish(v, new Map([[p, start]]))!.chance;
    const pass = (team: number) => passOdds(v, p, p.pos!, q.pos!, { team }).accurate;
    const receive = (team: number) => catchChance(v, q, q.pos!, 0, { team });
    expect(chance).toBeCloseTo(pass(0) * receive(1) + (pass(1) - pass(0)) * receive(0), 10);
    expect(chance).toBeLessThan(pass(1) * receive(1));
  });
  it('clears a marker first when it makes a touchdown safer', () => {
    const s = scenario({
      home: [
        { id: 'h4', x: 14, y: 4 },
        { id: 'h1', x: 14, y: 6, st: 5 },
      ],
      away: [{ id: 'a5', x: 14, y: 5 }],
      ball: { carrier: 'h4' },
    });
    expect(decide(s)).toMatchObject({ playerId: 'h1', kind: 'block', target: 'a5' });
  });
});

// Fingerprints of complete action lists captured at the development freeze.
// These catch drift in the shared code paths of the historical entries.
describe('frozen policies', { timeout: 30000 }, () => {
  it.each([
    ['gpt_v1', '8e13e7fccbf6bf3e944ac22f51d1fc9e65fee567a9552fb6961d7d996e121c4d'],
    ['gpt_v2', '65bdb183e254618229274c3f269c3ef687cb5b7232c492f43f98218aea334ae2'],
  ] as const)('reproduces v3 vs %s', async (opponent, expected) => {
    const result = playMatch(
      { format: 'sevens', home: 'human', away: 'orc', seed: 1800 },
      { home: BOTS.gpt_v3!(123), away: BOTS[opponent]!(456) },
    );
    const data = new TextEncoder().encode(JSON.stringify(result.replay.actions));
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    expect(Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')).toBe(expected);
    expect(replayStates(result.replay).states.at(-1)).toEqual(result.final);
  });
  it('finishes on the larger format with the available team lists', () => {
    const result = playMatch(
      { format: 'elevens', home: 'orc', away: 'human', seed: 42 },
      { home: BOTS.gpt_v3!(1), away: BOTS.gpt_v2!(2) },
    );
    expect(result.final.phase).toBe('gameOver');
  });
});
