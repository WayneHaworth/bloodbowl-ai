import { describe, expect, it } from 'vitest';
import { botView, legalActions, player, replayStates } from '../../../engine/index.ts';
import { scenario } from '../../../engine/scenario.ts';
import { BOTS } from '../../index.ts';
import { playMatch } from '../../kit/match.ts';
import { Ctx } from '../intent/plays.ts';
import { measure } from '../intent/situation.ts';
import { blitzDanger, DEFAULT_WEIGHTS, prepare } from './evaluate.ts';
import { imagine, type Plan } from './imagine.ts';
import { plannerBot } from './index.ts';
import { answer } from './prompts.ts';
import type { Action, BotView } from '../../../engine/index.ts';

const setup = (seed: number) => ({ format: 'sevens', home: 'human', away: 'orc', seed });
const prepFor = (s: ReturnType<typeof scenario>) => {
  const v = botView(s);
  const ctx = new Ctx(v, measure(v), legalActions(s));
  return { v, ctx, prep: prepare(v, DEFAULT_WEIGHTS, new Map(ctx.free().map((p) => [p.id, ctx.bareRoutesOf(p)]))) };
};

describe('imagined outcomes', () => {
  const s = scenario({
    home: [{ id: 'h1', x: 5, y: 5 }, { id: 'h5', x: 8, y: 5 }],
    away: [{ id: 'a4', x: 9, y: 5 }, { id: 'a1', x: 6, y: 6 }],
    ball: { carrier: 'h1' },
    rerolls: 1,
  });
  const v = botView(s);
  const plans: Plan[] = [
    { why: 'dodge away', playerId: 'h1', kind: 'move', path: [{ x: 4, y: 4 }, { x: 3, y: 3 }], walk: 0.8 },
    { why: 'block', playerId: 'h5', kind: 'block', target: 'a4', path: [], walk: 1 },
    { why: 'blitz', playerId: 'h5', kind: 'blitz', target: 'a1', path: [{ x: 7, y: 6 }], walk: 0.9, finish: { type: 'blitzBlock' } },
    { why: 'hand-off', playerId: 'h1', kind: 'handoff', path: [{ x: 6, y: 4 }, { x: 7, y: 4 }], walk: 0.9, finish: { type: 'handoff', targetId: 'h5' } },
  ];
  for (const plan of plans) {
    it(`chances add up to 1: ${plan.why}`, () => {
      const total = imagine(v, plan).reduce((a, o) => a + o.chance, 0);
      expect(total).toBeCloseTo(1, 9);
    });
  }

  it('never changes the board it was given', () => {
    const before = JSON.stringify(v);
    for (const plan of plans) imagine(v, plan);
    expect(JSON.stringify(v)).toBe(before);
  });
});

describe('position judgement', () => {
  it('a team-mate in a cage corner lowers the carrier blitz danger', () => {
    const open = scenario({ home: [{ id: 'h1', x: 8, y: 5 }, { id: 'h5', x: 2, y: 2 }], away: [{ id: 'a1', x: 13, y: 5 }], ball: { carrier: 'h1' } });
    const caged = scenario({
      home: [{ id: 'h1', x: 8, y: 5 }, { id: 'h5', x: 9, y: 4 }, { id: 'h6', x: 9, y: 6 }, { id: 'h3', x: 7, y: 4 }, { id: 'h4', x: 7, y: 6 }],
      away: [{ id: 'a1', x: 13, y: 5 }],
      ball: { carrier: 'h1' },
    });
    const a = prepFor(open);
    const b = prepFor(caged);
    expect(blitzDanger(b.v, b.prep, player(b.v, 'h1'), { x: 8, y: 5 })).toBeLessThan(blitzDanger(a.v, a.prep, player(a.v, 'h1'), { x: 8, y: 5 }));
  });
});

describe('planner prompt answers', () => {
  const base = scenario({ home: [{ id: 'h1', x: 5, y: 5 }, { id: 'h5', x: 8, y: 5 }], away: [{ id: 'a4', x: 9, y: 5 }], ball: { carrier: 'h1' } });
  const dieLegal: Action[] = [
    { type: 'blockDie', index: 0 },
    { type: 'blockDie', index: 1 },
  ];
  const ask = (prompt: BotView['prompt']): Action => answer({ ...botView(base), prompt } as BotView, dieLegal, DEFAULT_WEIGHTS);

  it('takes the knock-down over a push when attacking', () => {
    expect(ask({ kind: 'blockDie', side: 'home', attackerId: 'h5', targetId: 'a4', dice: ['push', 'defenderDown'] })).toEqual({ type: 'blockDie', index: 1 });
  });

  it('as the defender choosing, picks the face that floors the attacker', () => {
    const s = { ...botView(base), active: 'away' as const };
    const prompt = { kind: 'blockDie' as const, side: 'home' as const, attackerId: 'a4', targetId: 'h5', dice: ['push' as const, 'attackerDown' as const] };
    expect(answer({ ...s, prompt } as BotView, dieLegal, DEFAULT_WEIGHTS)).toEqual({ type: 'blockDie', index: 1 });
  });
});

describe('planner bot: decisions', () => {
  it('scores when it can on the last turn', () => {
    const s = scenario({ home: [{ id: 'h1', x: 15, y: 5 }], away: [{ id: 'a4', x: 5, y: 5 }], ball: { carrier: 'h1' } });
    s.teams.home.turn = s.format.turnsPerHalf;
    const bot = plannerBot(1);
    expect(bot.decide(botView(s), legalActions(s))).toMatchObject({ type: 'activate', playerId: 'h1', kind: 'move' });
    expect(bot.explain?.()).toMatch(/walks in/);
  });

  it('ends the turn when nothing is worth the risk', () => {
    const s = scenario({ home: [{ id: 'h5', x: 2, y: 5 }], away: [{ id: 'a4', x: 18, y: 5 }] });
    const bot = plannerBot(1);
    expect(bot.decide(botView(s), legalActions(s))).toMatchObject({ type: 'endTurn' });
  });
});

describe('planner bot: games', { timeout: 240_000 }, () => {
  it('beats the greedy benchmark', () => {
    let wins = 0;
    let losses = 0;
    for (let i = 0; i < 10; i++) {
      const home = i % 2 === 0;
      const { stats } = playMatch(setup(1000 + i), { home: (home ? BOTS.planner! : BOTS.greedy!)(i), away: (home ? BOTS.greedy! : BOTS.planner!)(i) });
      const d = home ? stats.score.home - stats.score.away : stats.score.away - stats.score.home;
      if (d > 0) wins++;
      if (d < 0) losses++;
    }
    expect(wins).toBeGreaterThan(2 * losses);
  });

  it('replays exactly', () => {
    const { replay, final } = playMatch(setup(9), { home: BOTS.planner!(1), away: BOTS.intent!(2) });
    const { states } = replayStates(JSON.parse(JSON.stringify(replay)));
    expect(states[states.length - 1]).toEqual(final);
  });
});
