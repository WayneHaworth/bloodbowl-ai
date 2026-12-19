// Intentions: named goals a coach would recognise. Each says how well it fits
// the situation and, when chosen, which candidate activations to consider.
// The orchestrator below picks one and sticks with it.

import { carrier, effMa, onPitchPlayers } from '../../../engine/index.ts';
import {
  Ctx,
  blitzPlays,
  blockPlays,
  cagePlays,
  planCage,
  pressurePlays,
  recoverPlays,
  scoringPlays,
  screenPlays,
  standUpPlays,
  type CagePlan,
  type Candidate,
} from './plays.ts';
import { toGo } from './situation.ts';

export type IntentName = 'score' | 'stall' | 'cage' | 'recover' | 'blitz' | 'screen';

export const INTENT_LABELS: Record<IntentName, string> = {
  score: 'Score',
  stall: 'Stall',
  cage: 'Cage and advance',
  recover: 'Recover the ball',
  blitz: 'Blitz the carrier',
  screen: 'Screen',
};

/** Work shared by the fit and candidate steps of one decision. */
export class Reading {
  private scoring?: Candidate[];
  private blitzes?: Candidate[];
  readonly ctx: Ctx;
  /** Cage plans survive between decisions within a turn (they are the costly part). */
  readonly cageMemo: Map<string, CagePlan>;
  constructor(ctx: Ctx, cageMemo: Map<string, CagePlan>) {
    this.ctx = ctx;
    this.cageMemo = cageMemo;
  }

  scoringPlays(): Candidate[] {
    return (this.scoring ??= scoringPlays(this.ctx));
  }
  bestScore(): number {
    return Math.max(0, ...this.scoringPlays().map((c) => c.chance));
  }
  cagePlan(stall: boolean): CagePlan {
    const c = this.ctx.sit.carrier!;
    const key = `${this.ctx.sit.turnKey}|${c.id}|${stall}`;
    let plan = this.cageMemo.get(key);
    if (!plan) {
      plan = planCage(this.ctx, stall ? 12 : 8, stall);
      this.cageMemo.set(key, plan);
    }
    // Once the carrier has moved, the cage forms where they stand.
    if (c.activated && c.pos) return { target: c.pos, danger: plan.danger };
    return plan;
  }
  /** Blitzes on the carrier and on anyone guarding them (knocking a guard down opens the cage). */
  carrierBlitzes(): Candidate[] {
    const c = this.ctx.sit.carrier;
    if (this.blitzes) return this.blitzes;
    if (!c?.pos) return (this.blitzes = []);
    const guards = onPitchPlayers(this.ctx.view, c.side).filter((e) => e.pos && e.id !== c.id && Math.max(Math.abs(e.pos.x - c.pos!.x), Math.abs(e.pos.y - c.pos!.y)) === 1);
    return (this.blitzes = blitzPlays(this.ctx, [c, ...guards], (e) => (e.id === c.id ? 0 : 0.5)));
  }
  /** Just the blitzes on the carrier. */
  onCarrier(): Candidate[] {
    const id = this.ctx.sit.carrier?.id;
    return this.carrierBlitzes().filter((c) => c.target === id);
  }
}

export interface Intention {
  name: IntentName;
  /** How well it fits now: 0 means not at all. */
  fit(r: Reading): number;
  candidates(r: Reading): Candidate[];
}

/**
 * Hitting and standing up are open to every intention. `nearBonus` is extra
 * value for knocking down anyone next to the ball carrier: on defence that
 * opens their cage, on offence it frees our carrier to move.
 */
function fillers(r: Reading, nearBonus = 0): Candidate[] {
  const c = r.ctx.sit.carrier;
  const nearCarrier = (e: { pos: { x: number; y: number } | null }): number =>
    nearBonus && c?.pos && e.pos && Math.max(Math.abs(e.pos.x - c.pos.x), Math.abs(e.pos.y - c.pos.y)) === 1 ? nearBonus : 0;
  return [...blockPlays(r.ctx, nearCarrier), ...standUpPlays(r.ctx)];
}

const score: Intention = {
  name: 'score',
  fit(r) {
    const s = r.bestScore();
    if (s <= 0) return 0;
    if (r.ctx.sit.turnsLeft === 1) return 10;
    return s >= 0.75 ? 8 * s : s >= 0.5 && r.ctx.sit.turnsLeft === 2 ? 6 : 0;
  },
  candidates(r) {
    return [...r.scoringPlays(), ...blockPlays(r.ctx), ...standUpPlays(r.ctx)];
  },
};

const stall: Intention = {
  name: 'stall',
  fit(r) {
    const { sit } = r.ctx;
    const c = sit.carrier;
    if (sit.possession !== 'us' || !c?.pos || sit.turnsLeft < 2 || r.bestScore() < 0.5) return 0;
    const plan = r.cagePlan(true);
    const canScoreNext = toGo(r.ctx.view, c.side, plan.target) <= effMa(c);
    return canScoreNext && plan.danger <= 0.1 ? 9 : 0;
  },
  candidates(r) {
    return [...cagePlays(r.ctx, r.cagePlan(true)), ...fillers(r, 1.5)];
  },
};

const cage: Intention = {
  name: 'cage',
  fit: (r) => (r.ctx.sit.possession === 'us' ? 5 : 0),
  candidates(r) {
    return [...cagePlays(r.ctx, r.cagePlan(false)), ...fillers(r, 1.5)];
  },
};

const recover: Intention = {
  name: 'recover',
  fit(r) {
    if (r.ctx.sit.possession !== 'loose') return 0;
    return recoverPlays(r.ctx).some((c) => c.chance > 0.2) ? 7 : 0;
  },
  candidates: (r) => [...recoverPlays(r.ctx), ...fillers(r)],
};

const blitz: Intention = {
  name: 'blitz',
  fit(r) {
    if (r.ctx.sit.possession !== 'them') return 0;
    const best = Math.max(0, ...r.onCarrier().map((c) => c.ev));
    return best > 1.5 ? 4 + best : 0;
  },
  candidates(r) {
    // Hit the cage corners too: each one down opens the carrier.
    return [...r.carrierBlitzes(), ...screenFocus(r), ...pressurePlays(r.ctx), ...fillers(r, 0.5)];
  },
};

const screen: Intention = {
  name: 'screen',
  fit: (r) => (r.ctx.sit.possession === 'them' || r.ctx.sit.possession === 'loose' ? 4 : 0),
  candidates(r) {
    // Still take a blitz on the carrier if one is clearly worth it.
    const good = r.carrierBlitzes().filter((c) => c.ev > 0.6);
    return [...good, ...screenFocus(r), ...pressurePlays(r.ctx), ...fillers(r, 0.5)];
  },
};

function screenFocus(r: Reading): Candidate[] {
  const c = carrier(r.ctx.view);
  const focus = c?.pos ?? r.ctx.sit.ball;
  if (!focus) return [];
  // Keep a couple of players back only when there are enough to spare.
  return onPitchPlayers(r.ctx.view, r.ctx.sit.side).length > 2 ? screenPlays(r.ctx, focus) : [];
}

export const INTENTIONS: Intention[] = [score, stall, cage, recover, blitz, screen];
