import { describe, expect, it } from 'vitest';
import {
  blockDiceCount,
  botView,
  distance,
  legalActions,
  markersOf,
  player,
  type BotView,
} from '../../engine/index.ts';
import { scenario } from '../../engine/scenario.ts';
import { bots } from './bots.ts';
import { explore, path, Pitch } from './routes.ts';
import { plan } from './v4/plan.ts';
import { canHitAfterAssist } from './v4/support.ts';

const sack = () =>
  scenario({
    home: [
      { id: 'h1', x: 6, y: 4 },
      { id: 'h6', x: 6, y: 6 },
    ],
    away: [{ id: 'a6', x: 11, y: 5 }],
    ball: { carrier: 'a6' },
  });

describe('v5 support play', () => {
  it('moves a helper first and replans a two-dice blitz without changing the supplied view', () => {
    const s = sack();
    const v = botView(s);
    const before = JSON.stringify(v);
    const legal = legalActions(s);
    const first = bots.gpt_v5!(0).decide(v, legal);
    expect(legal).toContain(first);
    expect(first).toMatchObject({ kind: 'move', playerId: 'h6' });
    expect(JSON.stringify(v)).toEqual(before);
    expect(bots.gpt_v4!(0).decide(v, legal)).toMatchObject({ kind: 'blitz', playerId: 'h1' });

    const pitch = new Pitch(v.format);
    const setup = plan(v, legal, pitch, true);
    const helper = player(s, 'h6');
    helper.pos = setup.moves.at(-1)!;
    helper.activated = true;
    const hit = plan(botView(s), legalActions(s), pitch, true);
    expect(hit.start).toMatchObject({ kind: 'blitz', playerId: 'h1', target: 'a6' });
    expect(hit.moves).not.toContainEqual(helper.pos);
    const hitter = player(s, 'h1');
    hitter.pos = hit.moves.at(-1)!;
    expect(blockDiceCount(s, hitter, player(s, 'a6'))).toEqual({ dice: 2, chooser: 'home' });
  });

  it('rejects a blocked approach, a spent blitz and a route without movement left to hit', () => {
    const s = sack();
    function approach(v: BotView) {
      const hitter = player(v, 'h1');
      const helper = player(v, 'h6');
      const target = player(v, 'a6').pos!;
      const r = explore(v, new Pitch(v.format), hitter).find((r) => r.at.x === 10 && r.at.y === 4)!;
      return {
        via: path(r)[1]!,
        check: (square: typeof target) => canHitAfterAssist(v, new Map([[hitter, [r]]]), helper, square, target),
      };
    }
    const v = botView(s);
    const { check, via } = approach(v);
    expect(check({ x: 10, y: 5 })).toBe(true);
    expect(check(via)).toBe(false);
    v.teams.home.blitzUsed = true;
    expect(check({ x: 10, y: 5 })).toBe(false);
    player(s, 'h1').ma = 4;
    expect(approach(botView(s)).check({ x: 10, y: 5 })).toBe(false);
  });

  it('leaves a catcher open for the next turn only when there is a next turn', () => {
    const s = scenario({
      home: [
        { id: 'h3', x: 6, y: 5 },
        { id: 'h6', x: 2, y: 6 },
        { id: 'h7', x: 1, y: 1 },
      ],
      away: [{ id: 'a6', x: 16, y: 5 }],
      ball: { carrier: 'a6' },
    });
    s.teams.home.blitzUsed = true;
    const decide = () => plan(botView(s), legalActions(s), new Pitch(s.format), true);
    const lane = decide();
    expect(lane.start).toMatchObject({ kind: 'move', playerId: 'h3' });
    expect(markersOf(s, 'home', lane.moves.at(-1)!)).toHaveLength(0);
    s.teams.home.turn = s.format.turnsPerHalf;
    expect(distance(decide().moves.at(-1)!, player(s, 'a6').pos!)).toBe(1);
  });
});
