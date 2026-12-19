// Legal action generator. Every option offered here must be accepted by
// apply(); the random-game tests enforce that.

import { setupValid } from './game.ts';
import { passRange } from './geometry.ts';
import { distance, isKickTarget, isSetupArea, neighbours, onPitch, sq, type Side, type Square } from './pitch.ts';
import { ballLoose, carrier, effMa, rushAllowance, standCost, blitzCost, hasTackleZone, onPitchPlayers, other, player, playerAt } from './state.ts';
import type { Action, GameState } from './types.ts';

/** The side that must act next (prompt owner, setup side, kicker or active team). */
export function actingSide(state: GameState): Side {
  if (state.prompt) return state.prompt.side;
  if (state.phase === 'setup') return state.setupSide;
  if (state.phase === 'kickoff') return state.kicking;
  return state.active;
}

export function legalActions(state: GameState): Action[] {
  if (state.phase === 'gameOver') return [];
  if (state.prompt) return promptActions(state);
  if (state.phase === 'setup') return setupActions(state);
  if (state.phase === 'kickoff') return kickActions(state);
  return turnActions(state);
}

function allSquares(state: GameState): Square[] {
  const out: Square[] = [];
  for (let x = 0; x < state.format.length; x++) for (let y = 0; y < state.format.width; y++) out.push(sq(x, y));
  return out;
}

function promptActions(state: GameState): Action[] {
  const p = state.prompt!;
  switch (p.kind) {
    case 'reroll':
    case 'blockReroll':
      return [...p.options.map((source) => ({ type: 'reroll', source }) as Action), { type: 'reroll', source: 'none' }];
    case 'blockDie':
      return p.dice.map((_, index) => ({ type: 'blockDie', index }));
    case 'push':
      return p.squares.map((square) => ({ type: 'push', square }));
    case 'followUp':
      return [
        { type: 'followUp', follow: true },
        { type: 'followUp', follow: false },
      ];
    case 'touchback':
      return p.playerIds.length
        ? p.playerIds.map((playerId) => ({ type: 'touchbackGive', playerId }))
        : p.squares.map((square) => ({ type: 'touchbackPlace', square }));
  }
}

function setupActions(state: GameState): Action[] {
  const side = state.setupSide;
  const out: Action[] = [{ type: 'setupAuto' }];
  if (setupValid(state, side)) out.push({ type: 'setupDone' });
  const free = allSquares(state).filter((s) => isSetupArea(state.format, side, s) && !playerAt(state, s));
  const placed = onPitchPlayers(state, side);
  const canAdd = placed.length < state.format.playersOnPitch;
  for (const p of state.players) {
    if (p.side !== side) continue;
    if (p.location === 'pitch') out.push({ type: 'setupRemove', playerId: p.id });
    if (p.location === 'pitch' || (p.location === 'reserves' && canAdd)) {
      for (const square of free) out.push({ type: 'setupPlace', playerId: p.id, square });
    }
  }
  return out;
}

function kickActions(state: GameState): Action[] {
  return allSquares(state)
    .filter((s) => isKickTarget(state.format, state.kicking, s))
    .map((square) => ({ type: 'kick', square }));
}

function turnActions(state: GameState): Action[] {
  const out: Action[] = [];
  const act = state.activation;
  const f = state.format;
  if (act) {
    const p = player(state, act.playerId);
    const canStep = p.stance === 'standing' && (act.maLeft > 0 || act.rushesLeft > 0);
    if (canStep && p.pos) {
      for (const n of neighbours(f, p.pos)) if (!playerAt(state, n)) out.push({ type: 'moveTo', square: n });
    }
    if (act.kind === 'blitz' && act.blitzTarget && !act.blocked && canStep && p.pos) {
      const t = player(state, act.blitzTarget);
      if (t.location === 'pitch' && t.stance === 'standing' && t.pos && distance(p.pos, t.pos) === 1) out.push({ type: 'blitzBlock' });
    }
    const holding = state.ball.carrier === p.id && p.stance === 'standing' && p.pos;
    if (act.kind === 'pass' && holding && p.pos) {
      for (const s of allSquares(state)) {
        if ((s.x !== p.pos.x || s.y !== p.pos.y) && passRange(p.pos, s)) out.push({ type: 'pass', square: s });
      }
    }
    if (act.kind === 'handoff' && holding && p.pos) {
      for (const q of onPitchPlayers(state, p.side)) {
        if (q.id !== p.id && hasTackleZone(q) && q.pos && distance(p.pos, q.pos) === 1) out.push({ type: 'handoff', targetId: q.id });
      }
    }
    out.push({ type: 'endActivation' });
    out.push({ type: 'endTurn' });
    return out;
  }

  const team = state.teams[state.active];
  const enemies = onPitchPlayers(state, other(state.active)).filter((q) => q.stance === 'standing');
  const loose = ballLoose(state);
  const ball = state.ball.pos;
  const secureOk =
    loose &&
    ball !== null &&
    onPitch(f, ball) &&
    !onPitchPlayers(state, other(state.active)).some((q) => q.stance === 'standing' && q.pos && distance(q.pos, ball) <= 2);
  const c = carrier(state);
  for (const p of onPitchPlayers(state, state.active)) {
    if (p.activated || p.stance === 'stunned' || !p.pos) continue;
    out.push({ type: 'activate', playerId: p.id, kind: 'move' });
    if (p.stance === 'standing') {
      for (const q of enemies) if (q.pos && distance(p.pos, q.pos) === 1) out.push({ type: 'activate', playerId: p.id, kind: 'block', target: q.id });
    }
    if (!team.blitzUsed) {
      const reach = effMa(p) + rushAllowance(p) + blitzCost - (p.stance === 'prone' ? standCost(p) : 0);
      for (const q of enemies) if (q.pos && distance(p.pos, q.pos) <= reach) out.push({ type: 'activate', playerId: p.id, kind: 'blitz', target: q.id });
    }
    const ballInReach = c?.id === p.id || loose;
    if (!team.passUsed && ballInReach) out.push({ type: 'activate', playerId: p.id, kind: 'pass' });
    if (!team.handoffUsed && ballInReach) out.push({ type: 'activate', playerId: p.id, kind: 'handoff' });
    if (!team.secureUsed && secureOk && !p.keywords.includes('Big Guy')) out.push({ type: 'activate', playerId: p.id, kind: 'secure' });
  }
  out.push({ type: 'endTurn' });
  return out;
}
