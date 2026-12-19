// What the orchestrator reads before choosing an intention: who has the ball,
// how long is left, the score, and keys that change when a new drive, half or
// turn begins (its triggers for re-thinking).

import { carrier, other, type BotView, type Player, type Side, type Square } from '../../../engine/index.ts';

export type Possession = 'us' | 'them' | 'loose' | 'none';

export interface Situation {
  side: Side;
  them: Side;
  possession: Possession;
  carrier: Player | undefined;
  ball: Square | null;
  /** Turns left in this half for us, counting the current one. */
  turnsLeft: number;
  /** Our score minus theirs. */
  scoreDiff: number;
  /** Team re-rolls we can still spend this turn. */
  teamRerolls: number;
  /** Changes when a new drive or half starts. */
  driveKey: string;
  /** Changes every turn. */
  turnKey: string;
}

export function measure(view: BotView): Situation {
  const side = view.active;
  const them = other(side);
  const c = carrier(view);
  const team = view.teams[side];
  const possession: Possession = c ? (c.side === side ? 'us' : 'them') : view.ball.pos ? 'loose' : 'none';
  const totalScore = view.teams.home.score + view.teams.away.score;
  return {
    side,
    them,
    possession,
    carrier: c,
    ball: view.ball.pos,
    turnsLeft: Math.max(1, view.format.turnsPerHalf - team.turn + 1),
    scoreDiff: team.score - view.teams[them].score,
    teamRerolls: team.rerollsLeft + team.driveRerolls,
    driveKey: `${view.half}:${view.kicking}:${totalScore}`,
    turnKey: `${view.half}:${side}:${team.turn}`,
  };
}

/** +1 for home (scores at the far end), -1 for away. */
export const forward = (side: Side): number => (side === 'home' ? 1 : -1);

/** Squares gained towards the end zone `side` scores in (0 at their own end). */
export function progress(view: BotView, side: Side, s: Square): number {
  return side === 'home' ? s.x : view.format.length - 1 - s.x;
}

/** Squares still to go before `s` is in the end zone `side` scores in. */
export function toGo(view: BotView, side: Side, s: Square): number {
  return view.format.length - 1 - progress(view, side, s);
}
