// The orchestrator: commits to an intention and keeps it across turns unless
// something important changes. Flip-flopping every action is a large part of
// what makes game AI look robotic; a coach decides "we cage this drive" and
// sticks to it until the ball comes loose or a score opens up.

import { INTENTIONS, INTENT_LABELS, type IntentName, type Intention, type Reading } from './intentions.ts';

/** How much better another intention must fit before we drop the current one. */
const MARGIN = 2;

export interface Decision {
  intention: Intention;
  /** Why we switched, or "keep". */
  reason: string;
}

export class Orchestrator {
  private current: IntentName | null = null;
  private driveKey = '';
  private turnKey = '';
  private possession = '';
  private carrierId: string | undefined;
  /** Each switch, in order, for the viewer and for debugging. */
  readonly history: { turnKey: string; intent: IntentName; reason: string }[] = [];

  get label(): string {
    return this.current ? INTENT_LABELS[this.current] : '';
  }

  choose(r: Reading): Decision {
    const sit = r.ctx.sit;
    const fits = INTENTIONS.map((i) => ({ i, fit: i.fit(r) })).sort((a, b) => b.fit - a.fit);
    const best = fits[0]!;
    const now = fits.find((f) => f.i.name === this.current);
    let reason = 'keep';
    if (!now || now.fit <= 0) reason = this.current ? `${INTENT_LABELS[this.current]} no longer fits` : 'start';
    else if (sit.driveKey !== this.driveKey) reason = 'new drive';
    else if (sit.possession !== this.possession) reason = 'possession changed';
    else if (sit.carrier?.id !== this.carrierId) reason = 'new ball carrier';
    else if (best.i.name === 'score' && best.fit > now.fit) reason = 'touchdown on';
    // Mid-turn, only the triggers above change the plan: no second thoughts.
    else if (sit.turnKey !== this.turnKey && best.fit > now.fit + MARGIN) reason = `${INTENT_LABELS[best.i.name]} is clearly better`;

    this.driveKey = sit.driveKey;
    this.turnKey = sit.turnKey;
    this.possession = sit.possession;
    this.carrierId = sit.carrier?.id;
    if (reason === 'keep' && now) return { intention: now.i, reason };
    if (best.i.name !== this.current) this.history.push({ turnKey: sit.turnKey, intent: best.i.name, reason });
    this.current = best.i.name;
    return { intention: best.i, reason };
  }
}
