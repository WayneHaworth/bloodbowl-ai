import { describe, it, expect } from 'vitest';
import { botView, ELEVENS, legalActions, player, sq } from '../../engine/index.ts';
import { scenario } from '../../engine/scenario.ts';
import { readDrawing } from './chalk.ts';
import { advise, positionText } from './guide.ts';

const marked = () => scenario({
  home: [{ id: 'h1', x: 12, y: 3 }, { id: 'h6', x: 13, y: 5 }],
  away: [{ id: 'a5', x: 12, y: 4 }],
  ball: { carrier: 'h6' },
  rerolls: 1,
});

describe('match coach', () => {
  it('uses a legal v6 clearance, explains the odds and remembers the intended push', () => {
    const s = marked();
    const v = botView(s);
    const before = JSON.stringify(v);
    const legal = legalActions(s);
    const first = advise(v, legal);
    expect(legal).toContain(first.action);
    expect(first.action).toMatchObject({ kind: 'block', target: 'a5' });
    expect(first.text).toContain('2 dice');
    expect(first.marks.some(m => m.ink === 'threat')).toBe(true);
    expect(JSON.stringify(v)).toBe(before);
    s.prompt = { kind: 'push', side: 'home', playerId: 'a5', squares: [sq(12, 5), sq(11, 5)] };
    const follow = advise(botView(s), legalActions(s), first.line);
    expect(follow.action).toEqual({ type: 'push', square: sq(11, 5) });
  });

  it('handles a user-selected activation without a cached plan or a valid blitz target', () => {
    const s = marked();
    s.activation = { playerId: 'h6', kind: 'move', maLeft: 6, rushesLeft: 2, blitzTarget: null, blocked: false };
    const run = advise(botView(s), legalActions(s));
    expect(run.text).toContain('Route to score');
    expect(run.marks.find(m => m.ink === 'ghost')?.player).toBe('h6');
    s.activation.maLeft = s.activation.rushesLeft = 0;
    expect(advise(botView(s), legalActions(s)).marks.some(m => m.ink === 'ghost')).toBe(false);
  });

  it('explains Both Down for a player with Block and offers a legal die', () => {
    const s = marked();
    s.prompt = { kind: 'blockDie', side: 'home', attackerId: 'h1', targetId: 'a5', dice: ['attackerDown', 'bothDown'] };
    const choice = advise(botView(s), legalActions(s));
    expect(choice.action).toMatchObject({ type: 'blockDie', index: 1 });
    expect(choice.text).toContain('attacker stays up');
  });

  it('exports the visible situation, omitting referee data and future actions', () => {
    const s = marked();
    const v = botView(s);
    const text = positionText(v, legalActions(s), '@test.1', 'home');
    expect(text).toContain('@test.1');
    expect(text).toContain('Ball: h6');
    expect(text).toContain('h1 Human Blitzer 12,3');
    expect(text).toContain('h1 block a5');
    expect(text).not.toMatch(/rng|seed|stack|replay|pendingTouchdown|lastResult/i);
  });

  it('resolves IDs and coordinates, rejects stale notes and never parses a move as a game action', () => {
    const s = marked();
    const v = botView(s);
    const before = JSON.stringify(v);
    const picture = readDrawing('@test.1\nmove h6 14,6 15,6\nring a5\nthreat a5 h1\nghost h6 15,6\nzone 13,6\nnote Look here', '@test.1', v);
    expect(picture.text).toBe('Look here');
    expect(picture.marks[0]!.points).toEqual([player(v, 'h6').pos, sq(14, 6), sq(15, 6)]);
    expect(picture.marks[3]!.player).toBe('h6');
    expect(JSON.stringify(v)).toBe(before);
    expect(() => readDrawing('@test.1\nring h6', '@test.2', v)).toThrow(/changed/);
    for (const command of ['endTurn', 'move h1', 'zone 99,5', 'ghost unknown 0,0', 'ring a2', 'move h1 h1']) {
      expect(() => readDrawing('@now\n' + command, '@now', v)).toThrow();
    }
    const wider = botView(scenario({ home: [], away: [], format: ELEVENS }));
    const far = sq(ELEVENS.length - 1, ELEVENS.width - 1);
    expect(readDrawing('@now\nring ' + far.x + ',' + far.y, '@now', wider).marks[0]!.points).toEqual([far]);
  });
});
