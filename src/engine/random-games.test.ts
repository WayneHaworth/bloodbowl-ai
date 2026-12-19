// Property tests: random legal play must never crash and must keep the state
// consistent. Every action legalActions() offers must be accepted by apply().

import { describe, expect, it } from 'vitest';
import {
  HUMAN_SEVENS,
  ORC_SEVENS,
  SEVENS,
  ELEVENS,
  SeededDice,
  apply,
  legalActions,
  newGame,
  onPitch,
  type Action,
  type FormatConfig,
  type GameState,
} from './index.ts';

function checkInvariants(state: GameState): void {
  const f = state.format;
  const seen = new Set<string>();
  for (const p of state.players) {
    if (p.location === 'pitch') {
      expect(p.pos, `${p.id} on pitch without a square`).not.toBeNull();
      expect(onPitch(f, p.pos!), `${p.id} off the pitch`).toBe(true);
      const key = `${p.pos!.x},${p.pos!.y}`;
      expect(seen.has(key), `two players on ${key}`).toBe(false);
      seen.add(key);
    } else {
      expect(p.pos, `${p.id} in ${p.location} with a square`).toBeNull();
    }
  }
  if (state.ball.carrier) {
    const c = state.players.find((p) => p.id === state.ball.carrier)!;
    expect(c.location, 'carrier must be on the pitch').toBe('pitch');
    expect(c.stance, 'carrier must be standing').toBe('standing');
    expect(state.ball.pos, 'carried ball has no loose square').toBeNull();
  } else if (state.ball.pos) {
    expect(onPitch(f, state.ball.pos), 'loose ball on the pitch').toBe(true);
  }
  for (const side of ['home', 'away'] as const) {
    const t = state.teams[side];
    expect(t.turn).toBeLessThanOrEqual(f.turnsPerHalf);
    expect(t.rerollsLeft).toBeGreaterThanOrEqual(0);
    if (state.phase === 'turn') {
      expect(onPitchCount(state, side)).toBeLessThanOrEqual(f.playersOnPitch);
    }
  }
  if (state.phase === 'turn' && !state.prompt && state.stack.length === 0) {
    // Outside a prompt, play only rests between actions with a ball in play somewhere sensible.
    expect(state.half).toBeGreaterThanOrEqual(1);
  }
}

const onPitchCount = (state: GameState, side: 'home' | 'away'): number =>
  state.players.filter((p) => p.side === side && p.location === 'pitch').length;

/**
 * Random policy with light biases: avoid instant turn-ends, and half the time
 * let the ball carrier run for the end zone, so scoring paths get exercised.
 */
function pick(state: GameState, actions: Action[], rng: SeededDice): Action {
  const auto = actions.find((a) => a.type === 'setupAuto');
  if (auto) return auto;
  const carrierId = state.ball.carrier;
  if (carrierId && rng.d6() > 3) {
    const c = state.players.find((p) => p.id === carrierId)!;
    if (c.side === state.active && c.pos) {
      const dir = c.side === 'home' ? 1 : -1;
      const act = state.activation;
      if (!act) {
        const run = actions.find((a) => a.type === 'activate' && a.playerId === carrierId && a.kind === 'move');
        if (run) return run;
      } else if (act.playerId === carrierId) {
        const forward = actions.find((a) => a.type === 'moveTo' && (a.square.x - c.pos!.x) * dir > 0);
        if (forward) return forward;
      }
    }
  }
  const nonEnd = actions.filter((a) => a.type !== 'endTurn');
  const pool = nonEnd.length && rng.d6() > 1 ? nonEnd : actions;
  return pool[rng.roll(pool.length) - 1]!;
}

function playRandom(format: FormatConfig, seed: number): { state: GameState; steps: number } {
  let state = newGame({ format, home: HUMAN_SEVENS, away: ORC_SEVENS, seed });
  const rng = SeededDice.fromSeed(seed * 7919 + 1);
  let steps = 0;
  while (state.phase !== 'gameOver') {
    const actions = legalActions(state);
    expect(actions.length, `no legal actions in phase ${state.phase}`).toBeGreaterThan(0);
    const action = pick(state, actions, rng);
    try {
      state = apply(state, action).state;
    } catch (e) {
      throw new Error(`seed ${seed} step ${steps}: ${JSON.stringify(action)} failed: ${(e as Error).message}`);
    }
    checkInvariants(state);
    steps++;
    if (steps > 20_000) throw new Error(`seed ${seed}: game did not finish`);
  }
  return { state, steps };
}

// Whole games take a while; these run for tens of seconds.
describe('random legal games', { timeout: 180_000 }, () => {
  it('Sevens: 200 random games finish without errors', () => {
    let touchdowns = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const { state } = playRandom(SEVENS, seed);
      expect(state.phase).toBe('gameOver');
      touchdowns += state.teams.home.score + state.teams.away.score;
    }
    // The carrier bias makes scoring happen, so touchdown and restart paths run.
    expect(touchdowns).toBeGreaterThan(0);
  });

  it('11s pitch also runs (Sevens teams on a full pitch)', () => {
    for (let seed = 1; seed <= 20; seed++) expect(playRandom(ELEVENS, seed).state.phase).toBe('gameOver');
  });

  it('is deterministic: same seed, same game', () => {
    const a = playRandom(SEVENS, 42);
    const b = playRandom(SEVENS, 42);
    expect(b.steps).toBe(a.steps);
    expect(b.state).toEqual(a.state);
  });
});
