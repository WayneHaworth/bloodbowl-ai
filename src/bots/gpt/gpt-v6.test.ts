import { describe, expect, it } from 'vitest';
import { botView, legalActions, markersOf, player, pushSquares, sq } from '../../engine/index.ts';
import { scenario } from '../../engine/scenario.ts';
import { bots } from './bots.ts';

const marked = () =>
  scenario({
    home: [
      { id: 'h1', x: 12, y: 3 },
      { id: 'h6', x: 13, y: 5 },
    ],
    away: [{ id: 'a5', x: 12, y: 4 }],
    ball: { carrier: 'h6' },
    rerolls: 1,
  });

describe('v6 scoring lanes', () => {
  it('plans through the push prompt and leaves the scoring lane open', () => {
    const s = marked();
    const bot = bots.gpt_v6!(0);
    const view = botView(s);
    const before = JSON.stringify(view);
    const legal = legalActions(s);
    expect(bots.gpt_v5!(0).decide(view, legal)).toMatchObject({ playerId: 'h6', kind: 'move' });
    expect(bot.decide(view, legal)).toMatchObject({ playerId: 'h1', kind: 'block', target: 'a5' });
    expect(JSON.stringify(view)).toBe(before);

    const blocker = player(s, 'h1');
    const defender = player(s, 'a5');
    const vacated = defender.pos!;
    const squares = pushSquares(blocker.pos!, vacated).filter((p) => p.x !== 13);
    s.prompt = { kind: 'push', side: 'home', playerId: defender.id, squares };
    const choices = legalActions(s);
    const push = bot.decide(botView(s), choices);
    expect(choices).toContain(push);
    if (push.type !== 'push') throw new Error('Expected a push');
    expect(push.square).toEqual(sq(11, 5));
    defender.pos = push.square;
    expect(markersOf(s, 'home', player(s, 'h6').pos!)).toHaveLength(0);
    s.prompt = { kind: 'followUp', side: 'home', playerId: blocker.id, square: vacated };
    expect(bot.decide(botView(s), legalActions(s))).toEqual({ type: 'followUp', follow: false });
    s.prompt = null;
    blocker.activated = true;
    expect(bot.decide(botView(s), legalActions(s))).toMatchObject({ playerId: 'h6', kind: 'move' });
    expect(bot.explain?.()).toContain('100%');
  });

  it('never insists on an unavailable square', () => {
    const s = marked();
    const bot = bots.gpt_v6!(0);
    bot.decide(botView(s), legalActions(s));
    s.prompt = { kind: 'push', side: 'home', playerId: 'a5', squares: [sq(12, 5)] };
    const choices = legalActions(s);
    expect(bot.decide(botView(s), choices)).toBe(choices[0]);
  });

  it('clears a defender further along the route and takes a safe touchdown immediately', () => {
    const s = scenario({
      home: [
        { id: 'h1', x: 14, y: 2 },
        { id: 'h6', x: 13, y: 0 },
      ],
      away: [{ id: 'a5', x: 15, y: 1, st: 2 }],
      ball: { carrier: 'h6' },
      rerolls: 1,
    });
    const bot = bots.gpt_v6!(0);
    expect(markersOf(s, 'home', player(s, 'h6').pos!)).toHaveLength(0);
    expect(bot.decide(botView(s), legalActions(s))).toMatchObject({ playerId: 'h1', kind: 'block' });
    player(s, 'a5').pos = sq(15, 3);
    expect(bot.decide(botView(s), legalActions(s))).toMatchObject({ playerId: 'h6', kind: 'move' });
  });
});
