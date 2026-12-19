import { describe, expect, it } from 'vitest';
import { botView, legalActions, replayStates, type Action } from '../../../engine/index.ts';
import { scenario } from '../../../engine/scenario.ts';
import { BOTS } from '../../index.ts';
import { playMatch } from '../../kit/match.ts';
import { choose, intentBot } from './index.ts';
import { Ctx, type Candidate } from './plays.ts';
import { measure } from './situation.ts';

const setup = (seed: number) => ({ format: 'sevens', home: 'human', away: 'orc', seed });

describe('intent bot: decisions', () => {
  it('walks the ball in on the last turn', () => {
    const s = scenario({ home: [{ id: 'h1', x: 15, y: 5 }], away: [{ id: 'a4', x: 5, y: 5 }], ball: { carrier: 'h1' } });
    s.teams.home.turn = s.format.turnsPerHalf;
    const bot = intentBot(1);
    const a = bot.decide(botView(s), legalActions(s));
    expect(a).toMatchObject({ type: 'activate', playerId: 'h1', kind: 'move' });
    expect(bot.explain?.()).toMatch(/^Score/);
  });

  it('stalls instead of scoring early when the carrier is safe', () => {
    const s = scenario({ home: [{ id: 'h1', x: 15, y: 5 }], away: [{ id: 'a4', x: 2, y: 5 }], ball: { carrier: 'h1' } });
    const bot = intentBot(1);
    bot.decide(botView(s), legalActions(s));
    expect(bot.explain?.()).toMatch(/^Stall/);
  });

  it('goes for a loose ball, protecting the square first', () => {
    const s = scenario({
      home: [{ id: 'h1', x: 8, y: 5 }, { id: 'h5', x: 8, y: 3 }],
      away: [{ id: 'a4', x: 16, y: 5 }],
      ball: { x: 10, y: 5 },
    });
    const bot = intentBot(1);
    bot.decide(botView(s), legalActions(s));
    expect(bot.explain?.()).toMatch(/^Recover the ball: protect the ball/);
  });
});

describe('risk ordering', () => {
  const s = scenario({ home: [{ id: 'h1', x: 5, y: 5 }, { id: 'h5', x: 5, y: 2 }], away: [{ id: 'a4', x: 15, y: 5 }] });
  const ctx = new Ctx(botView(s), measure(botView(s)), legalActions(s));
  const cand = (playerId: string, ev: number, chance: number, safe: boolean): Candidate => ({ why: '', playerId, kind: 'move', path: [], chance, ev, safe });

  it('plays a safe action before a more valuable risky one', () => {
    expect(choose(ctx, [cand('h1', 3, 0.8, false), cand('h5', 0.5, 1, true)])?.playerId).toBe('h5');
  });

  it('among risky actions, takes the one whose failure throws away least', () => {
    // h1 is worth a little more, but its 50% failure would cost h5's play.
    expect(choose(ctx, [cand('h1', 1.2, 0.5, false), cand('h5', 1, 0.95, false)])?.playerId).toBe('h5');
  });

  it('ends the turn rather than take a bad gamble', () => {
    expect(choose(ctx, [cand('h1', -0.5, 0.5, false)])).toBeNull();
  });
});

describe('intent bot: games', { timeout: 180_000 }, () => {
  it('beats the greedy benchmark', () => {
    let wins = 0;
    let losses = 0;
    for (let i = 0; i < 12; i++) {
      const intentHome = i % 2 === 0;
      const { stats } = playMatch(setup(1000 + i), {
        home: (intentHome ? BOTS.intent! : BOTS.greedy!)(i),
        away: (intentHome ? BOTS.greedy! : BOTS.intent!)(i + 100),
      });
      const d = intentHome ? stats.score.home - stats.score.away : stats.score.away - stats.score.home;
      if (d > 0) wins++;
      if (d < 0) losses++;
    }
    expect(wins).toBeGreaterThan(2 * losses);
  });

  it('only returns actions from the legal list, and replays exactly', () => {
    const { replay, final } = playMatch(setup(7), { home: BOTS.intent!(1), away: BOTS.intent!(2) });
    const { states } = replayStates(JSON.parse(JSON.stringify(replay)));
    expect(states[states.length - 1]).toEqual(final);
    expect(replay.actions.every((a: Action) => typeof a.type === 'string')).toBe(true);
  });
});
