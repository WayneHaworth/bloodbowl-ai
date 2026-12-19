// Shared types for the Gemini Blood Bowl AI.

import type { ActionKind, Square } from '../../engine/index.ts';

export type FinishMove =
  | { type: 'blitzBlock' }
  | { type: 'handoff'; targetId: string }
  | { type: 'pass'; square: Square; receiverId: string }
  | { type: 'pickup' };

export interface CandidatePlan {
  why: string;
  playerId: string;
  kind: ActionKind;
  path: Square[];
  dest: Square;
  targetId?: string;
  finish?: FinishMove;
  /** Probability that moving along `path` succeeds without turnover. */
  walkChance: number;
  dodges: number;
  rushes: number;
}

export interface EvalWeights {
  /** Base value of an average standing player on the pitch. */
  material: number;
  /** Share of standing value kept when prone. */
  proneShare: number;
  /** Share of standing value kept when stunned. */
  stunnedShare: number;
  /** Value per player advantage (ours - theirs) beyond linear material (huge in 7s). */
  manAdvantage: number;
  /** Value of holding possession of the ball at our own end zone. */
  possess: number;
  /** Value per square our carrier advances toward their end zone. */
  progress: number;
  /** Extra value for being inside 1-turn scoring range (safe corridor). */
  inScoreRange: number;
  /** Penalty per square short of what remaining turns can cover. */
  behindClock: number;
  /** Multiplier on blitz danger * ball swing cost. */
  danger: number;
  /** Bonus per safe occupied cage corner around our carrier. */
  cageCorner: number;
  /** Penalty for leaving our carrier on the sideline (crowd surf risk). */
  carrierSideline: number;
  /** Penalty for leaving a non-carrier on the sideline next to an enemy. */
  sidelineExpose: number;
  /** Bonus for having a standing teammate in hand-off/quick-pass range further forward. */
  receiverThreat: number;
  /** Opponent carrier: penalty if they can reach our end zone next turn. */
  theirScore: number;
  /** Opponent carrier: penalty per square they can advance next turn through our zones. */
  theirProgress: number;
  /** Opponent carrier: penalty per square already advanced. */
  theirDepth: number;
  /** Bonus for screening squares between opponent carrier and our end zone. */
  screen: number;
  /** Penalty for leaving a standing player exposed to a free 2-die enemy block. */
  badBase: number;
  /** Bonus for tagging an enemy carrier safely (with Block or >=ST). */
  tagCarrier: number;
  /** Loose ball base swing value. */
  looseBall: number;
  /** Bonus per standing tackle zone on a loose ball. */
  ballZone: number;
  /** Bonus for having a player ready to score on our end zone approach. */
  assistReady: number;
  /** Penalty for holding a reroll? No, positive value per remaining team reroll. */
  rerollValue: number;
  /** Discount for leaving an unactivated prone player down. */
  pronePenalty: number;
}

/** Principled Blood Bowl 7s weights in "TD = 100" units. */
export const DEFAULT_EVAL_WEIGHTS: EvalWeights = {
  material: 10.5,
  proneShare: 0.55,
  stunnedShare: 0.30,
  manAdvantage: 3.0,
  possess: 36,
  progress: 4.2,
  inScoreRange: 20,
  behindClock: 13,
  danger: 1.15,
  cageCorner: 4.0,
  carrierSideline: 18,
  sidelineExpose: 6.5,
  receiverThreat: 8.5,
  theirScore: 72,
  theirProgress: 4.2,
  theirDepth: 2.2,
  screen: 3.2,
  badBase: 3.5,
  tagCarrier: 7.5,
  looseBall: 46,
  ballZone: 6.5,
  assistReady: 1.8,
  rerollValue: 8.5,
  pronePenalty: 1.0,
};
