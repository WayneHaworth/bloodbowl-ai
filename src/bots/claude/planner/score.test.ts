import { describe, expect, it } from 'vitest';
import { botView, legalActions, sameSquare } from '../../../engine/index.ts';
import { scenario } from '../../../engine/scenario.ts';
import { Ctx } from '../intent/plays.ts';
import { measure } from '../intent/situation.ts';
import { plannerBot } from './index.ts';
import { scoreThisTurn, scoreThreshold } from './score.ts';

// Sevens: home attacks towards x = 19 (the end zone is x 19).
const ctxFor = (s: ReturnType<typeof scenario>): Ctx => {
  const v = botView(s);
  return new Ctx(v, measure(v), legalActions(s));
};

describe('score this turn', () => {
  it('walks the carrier in when the way is clear', () => {
    const s = scenario({ home: [{ id: 'h1', x: 14, y: 5 }], away: [{ id: 'a4', x: 3, y: 5 }], ball: { carrier: 'h1' } });
    const chain = scoreThisTurn(ctxFor(s))!;
    expect(chain.plan.kind).toBe('move');
    expect(chain.chance).toBeCloseTo(1, 6);
    expect(chain.plan.path.at(-1)!.x).toBe(19);
  });

  it('picks up a loose ball and keeps running in one move', () => {
    const s = scenario({ home: [{ id: 'h3', x: 11, y: 5 }], away: [{ id: 'a4', x: 3, y: 5 }], ball: { x: 12, y: 5 } });
    const chain = scoreThisTurn(ctxFor(s))!;
    expect(chain.plan.playerId).toBe('h3');
    expect(chain.plan.kind).toBe('move');
    expect(chain.plan.path.some((q) => sameSquare(q, { x: 12, y: 5 }))).toBe(true);
    expect(chain.plan.path.at(-1)!.x).toBe(19);
    // Eight squares for a Catcher (MA 8): the pick-up roll (AG 3+: 4 in 6) is the only risk.
    expect(chain.chance).toBeCloseTo(4 / 6, 6);
  });

  it('hands off to a runner who can reach the end zone', () => {
    const s = scenario({
      home: [
        { id: 'h5', x: 6, y: 5 },
        { id: 'h3', x: 12, y: 5 },
      ],
      away: [{ id: 'a4', x: 2, y: 5 }],
      ball: { carrier: 'h5' },
    });
    const chain = scoreThisTurn(ctxFor(s))!;
    expect(chain.plan.playerId).toBe('h5');
    expect(chain.plan.finish).toEqual({ type: 'handoff', targetId: 'h3' });
    expect(chain.chance).toBeGreaterThan(0.5);
  });

  it('finds nothing when no one can get there', () => {
    const s = scenario({ home: [{ id: 'h5', x: 2, y: 5 }], away: [{ id: 'a4', x: 15, y: 5 }], ball: { carrier: 'h5' } });
    expect(scoreThisTurn(ctxFor(s))).toBeNull();
  });

  it('goes for anything on the last turn, and holds off to stall only when told to', () => {
    expect(scoreThreshold(1, 0.5, false, 0)).toBeLessThan(0.1);
    expect(scoreThreshold(4, 0.5, true, 0)).toBe(0.5);
    expect(scoreThreshold(2, 0.5, true, 2)).toBeGreaterThan(1);
    expect(scoreThreshold(4, 0.5, false, 6)).toBe(0.5);
  });

  it('the planner takes a sure touchdown', () => {
    const s = scenario({ home: [{ id: 'h1', x: 14, y: 5 }, { id: 'h5', x: 8, y: 3 }], away: [{ id: 'a4', x: 3, y: 5 }], ball: { carrier: 'h1' } });
    const action = plannerBot(1).decide(botView(s), legalActions(s));
    expect(action).toEqual({ type: 'activate', playerId: 'h1', kind: 'move' });
  });
});
