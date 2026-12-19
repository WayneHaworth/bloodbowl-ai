// Plain-data game state, actions, prompts and events.
//
// Everything here must stay JSON-serialisable: no classes, no functions, no
// Maps or Sets. The planner clones states thousands of times per turn.

import type { BlockFace, RngState } from './dice.ts';
import type { FormatConfig } from './format.ts';
import type { Side, Square } from './pitch.ts';

export type SkillName =
  | 'Block'
  | 'Dodge'
  | 'SureHands'
  | 'Guard'
  | 'MightyBlow'
  | 'Tackle'
  | 'Catch'
  | 'Pass'
  | 'BreakTackle'
  | 'ThickSkull'
  | 'Stunty';

export type Location = 'pitch' | 'reserves' | 'ko' | 'cas';
export type Stance = 'standing' | 'prone' | 'stunned';

export interface Player {
  id: string;
  side: Side;
  name: string;
  position: string;
  keywords: string[];
  ma: number;
  st: number;
  /** Target number, e.g. 3 means 3+. */
  ag: number;
  /** Target number, or null if the player cannot pass (a "-" on the roster). */
  pa: number | null;
  /** Target number for the armour roll, e.g. 9 means 9+ breaks armour. */
  av: number;
  skills: SkillName[];
  /** Sevens Veteran: once per game re-roll on pick-up, catch, pass or own block knock-down. */
  veteran: boolean;
  veteranUsed: boolean;

  location: Location;
  pos: Square | null;
  stance: Stance;

  // Per-turn flags, reset at the start of the owning team's turn.
  activated: boolean;
  stunnedAtTurnStart: boolean;
  dodgeSkillUsed: boolean;
  breakTackleUsed: boolean;

  // Per-drive modifiers (Dodgy Snack).
  maMod: number;
  avMod: number;
}

export interface TeamState {
  side: Side;
  name: string;
  rerolls: number;
  rerollsLeft: number;
  /** Free re-rolls that expire at the end of the drive (Brilliant Coaching). */
  driveRerolls: number;
  score: number;
  /** Turns started this half (the turn marker). */
  turn: number;
  /** Skip the next turn (scored during the opponent's turn). */
  skipNextTurn: boolean;
  blitzUsed: boolean;
  passUsed: boolean;
  handoffUsed: boolean;
  secureUsed: boolean;
  /** Cheering Fans: the first block of the next turn gets an extra assist. */
  cheeringBonus: boolean;
}

export type ActionKind = 'move' | 'block' | 'blitz' | 'pass' | 'handoff' | 'secure';

export interface Activation {
  playerId: string;
  kind: ActionKind;
  maLeft: number;
  rushesLeft: number;
  blitzTarget: string | null;
  blocked: boolean;
}

export interface Ball {
  pos: Square | null;
  carrier: string | null;
}

export type Phase = 'setup' | 'kickoff' | 'turn' | 'gameOver';

export type RerollSource = 'team' | 'skill' | 'veteran';

export type Prompt =
  | { kind: 'reroll'; side: Side; playerId: string; roll: string; options: RerollSource[] }
  | { kind: 'blockReroll'; side: Side; attackerId: string; targetId: string; options: RerollSource[]; dice: BlockFace[] }
  | { kind: 'blockDie'; side: Side; attackerId: string; targetId: string; dice: BlockFace[] }
  | { kind: 'push'; side: Side; playerId: string; squares: Square[] }
  | { kind: 'followUp'; side: Side; playerId: string; square: Square }
  | { kind: 'touchback'; side: Side; playerIds: string[]; squares: Square[] };

export type Action =
  // Setup
  | { type: 'setupAuto' }
  | { type: 'setupPlace'; playerId: string; square: Square }
  | { type: 'setupRemove'; playerId: string }
  | { type: 'setupDone' }
  // Kick-off
  | { type: 'kick'; square: Square }
  // Turn
  | { type: 'activate'; playerId: string; kind: ActionKind; target?: string }
  | { type: 'moveTo'; square: Square }
  | { type: 'blitzBlock' }
  | { type: 'pass'; square: Square }
  | { type: 'handoff'; targetId: string }
  | { type: 'endActivation' }
  | { type: 'endTurn' }
  // Prompt answers
  | { type: 'reroll'; source: RerollSource | 'none' }
  | { type: 'blockDie'; index: number }
  | { type: 'push'; square: Square }
  | { type: 'followUp'; follow: boolean }
  | { type: 'touchbackGive'; playerId: string }
  | { type: 'touchbackPlace'; square: Square };

export type GameEvent =
  | { type: 'roll'; what: string; playerId?: string; dice: number[]; target?: number; modifier?: number; success?: boolean }
  | { type: 'blockDice'; playerId: string; targetId: string; dice: string[]; chooser: Side }
  | { type: 'move'; playerId: string; from: Square; to: Square }
  | { type: 'push'; playerId: string; from: Square; to: Square | null }
  | { type: 'status'; playerId: string; stance?: Stance; location?: Location; note?: string }
  | { type: 'ball'; pos: Square | null; carrier: string | null; note: string }
  | { type: 'reroll'; source: RerollSource; playerId?: string }
  | { type: 'turnover'; side: Side; reason: string }
  | { type: 'touchdown'; side: Side; playerId: string }
  | { type: 'kickoffEvent'; roll: number; name: string; implemented: boolean }
  | { type: 'turnStart'; side: Side; turn: number; half: number }
  | { type: 'driveStart'; kicking: Side }
  | { type: 'halfEnd'; half: number }
  | { type: 'gameOver'; home: number; away: number }
  | { type: 'info'; text: string };

/**
 * One step of pending engine work, as plain data. See game.ts for what each
 * step type does. Fields vary by type, hence the loose typing.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Proc = { t: string; stage: string; [k: string]: any };

export interface GameState {
  format: FormatConfig;
  /**
   * The game's dice state. Null in a bot's view (see botView in view.ts): the
   * future rolls are the only hidden information in the game, and a bot that
   * could read them would know the future. apply() then needs its own dice.
   */
  rng: RngState | null;
  half: number;
  phase: Phase;
  /** Side that received at the start of the first half. */
  firstReceiver: Side;
  kicking: Side;
  active: Side;
  /** Side placing players during setup. */
  setupSide: Side;
  teams: Record<Side, TeamState>;
  players: Player[];
  ball: Ball;
  activation: Activation | null;
  turnover: boolean;
  stack: Proc[];
  prompt: Prompt | null;
  /** Result register: the outcome of the last completed test step. */
  lastResult: { success: boolean; value: number } | null;
  /** Set when a kick-off ends up off the pitch or in the kicking team's area. */
  touchback: boolean;
  /** Side that scored, while the touchdown is being processed. */
  pendingTouchdown: Side | null;
}
