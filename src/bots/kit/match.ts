// Plays one game between two bots. Shared by the Node harness and the viewer.
// The match runner is the referee: it holds the real state and rolls the real
// dice; each bot only ever sees botView (decision 0012).

import { actingSide, apply, botView, legalActions, replayStart, type GameEvent, type GameState, type Replay, type Side } from '../../engine/index.ts';
import type { Bot } from './types.ts';

export interface MatchStats {
  score: Record<Side, number>;
  casualtiesCaused: Record<Side, number>;
  turnovers: Record<Side, number>;
  actions: number;
}

export interface MatchResult {
  replay: Replay;
  final: GameState;
  stats: MatchStats;
}

const MAX_ACTIONS = 50_000;

export function newStats(): MatchStats {
  return { score: { home: 0, away: 0 }, casualtiesCaused: { home: 0, away: 0 }, turnovers: { home: 0, away: 0 }, actions: 0 };
}

/** Fold one action's events into the running stats. */
export function countEvents(stats: MatchStats, state: GameState, events: GameEvent[]): void {
  for (const e of events) {
    if (e.type === 'turnover') stats.turnovers[e.side]++;
    if (e.type === 'status' && e.location === 'cas') {
      const victim = state.players.find((p) => p.id === e.playerId);
      if (victim) stats.casualtiesCaused[victim.side === 'home' ? 'away' : 'home']++;
    }
  }
}

export function playMatch(setup: Omit<Replay, 'version' | 'actions'>, bots: Record<Side, Bot>): MatchResult {
  const replay: Replay = { version: 1, ...setup, actions: [] };
  let state = replayStart(replay);
  const stats = newStats();
  while (state.phase !== 'gameOver') {
    if (replay.actions.length >= MAX_ACTIONS) throw new Error(`Game ${setup.seed} did not finish`);
    const legal = legalActions(state);
    const side = actingSide(state);
    const action = bots[side].decide(botView(state), legal);
    if (!legal.includes(action)) throw new Error(`${bots[side].name} chose an action that is not in the legal list`);
    const out = apply(state, action);
    countEvents(stats, out.state, out.events);
    replay.actions.push(action);
    state = out.state;
  }
  stats.score = { home: state.teams.home.score, away: state.teams.away.score };
  stats.actions = replay.actions.length;
  return { replay, final: state, stats };
}
