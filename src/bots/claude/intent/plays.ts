// Candidate activations. Each generator proposes "activate this player for
// this action, walk this route, then finish like this", with its chance of
// working and its expected value once failure costs are counted. Intentions
// choose which generators run and how much each kind of gain is worth; the bot
// then plays the candidates safest first.
//
// Values are in rough "touchdown = 10" units, set by hand for now (Phase 6
// tunes them by self-play).

import {
  blockOdds,
  catchChance,
  distance,
  effMa,
  isScoringSquare,
  neighbours,
  onPitch,
  onPitchPlayers,
  passCompletion,
  pickupMod,
  playerAt,
  sameSquare,
  sequenceChance,
  sq,
  type Action,
  type ActionKind,
  type BotView,
  type Player,
  type Square,
} from '../../../engine/index.ts';
import { dangerAt, enemyRoutes, scratchBoard } from '../../kit/danger.ts';
import { routes, type Route } from '../../kit/pathfind.ts';
import { forward, progress, toGo, type Situation } from './situation.ts';

export const TD = 10;
const BALL = 6;
const KNOCKDOWN = 1;
const RUSH = 5 / 6;
/** Routes at least this likely are worth considering for positioning moves. */
const LIKELY = 0.7;

export type Finish = { type: 'blitzBlock' } | { type: 'handoff'; targetId: string } | { type: 'pass'; square: Square };

export interface Candidate {
  /** Plain words for the viewer and for debugging. */
  why: string;
  playerId: string;
  kind: ActionKind;
  target?: string;
  /** Squares to walk through, in order. */
  path: Square[];
  finish?: Finish;
  /** Chance the whole thing works. */
  chance: number;
  /** Expected gain, failure costs included. */
  ev: number;
  /** True when no roll on the way can cause a turnover. */
  safe: boolean;
}

/** Shared per-decision context with caches, so routes are worked out once per decision. */
export class Ctx {
  private routeCache = new Map<string, Map<string, Route>>();
  private bareCache = new Map<string, Map<string, Route>>();
  /** Team re-rolls counted on when pricing a plan: at most one, as one plan rarely gets more. */
  readonly rr: number;
  readonly view: BotView;
  readonly sit: Situation;
  readonly legal: readonly Action[];
  constructor(view: BotView, sit: Situation, legal: readonly Action[]) {
    this.view = view;
    this.sit = sit;
    this.legal = legal;
    this.rr = sit.teamRerolls > 0 ? 1 : 0;
  }

  /**
   * Routes priced without team re-rolls. Positioning moves use these: a
   * coach does not spend a re-roll to put a screen player in place.
   */
  bareRoutesOf(p: Player): Map<string, Route> {
    if (this.rr === 0) return this.routesOf(p);
    let r = this.bareCache.get(p.id);
    if (!r) {
      r = routes(this.view, p, { teamRerolls: 0 });
      this.bareCache.set(p.id, r);
    }
    return r;
  }

  routesOf(p: Player): Map<string, Route> {
    let r = this.routeCache.get(p.id);
    if (!r) {
      r = routes(this.view, p, { teamRerolls: this.rr });
      this.routeCache.set(p.id, r);
    }
    return r;
  }

  activation(c: Pick<Candidate, 'playerId' | 'kind' | 'target'>): Action | undefined {
    return this.legal.find(
      (a) => a.type === 'activate' && a.playerId === c.playerId && a.kind === c.kind && (c.target === undefined ? a.target === undefined : a.target === c.target),
    );
  }

  /** Our players who can still act and are on their feet. */
  free(): Player[] {
    return onPitchPlayers(this.view, this.sit.side).filter((p) => !p.activated && p.stance === 'standing' && p.pos);
  }

  /** Cost of a turnover caused by this player's failed roll. */
  failCost(p: Player): number {
    if (this.sit.carrier?.id === p.id) return 1.5 + BALL;
    return this.sit.possession === 'us' ? 3.5 : 1.5;
  }
}

const isSafe = (r: Route): boolean => r.dodges === 0 && r.rushes === 0;

/** Walking over a loose ball means trying to pick it up: only pickers should. */
function crossesLooseBall(ctx: Ctx, r: Route): boolean {
  const b = ctx.sit.possession === 'loose' ? ctx.sit.ball : null;
  return b !== null && r.path.some((s) => sameSquare(s, b));
}
const keyOf = (s: Square): string => `${s.x},${s.y}`;

function moveCandidate(ctx: Ctx, p: Player, r: Route, gain: number, why: string, kind: ActionKind = 'move'): Candidate {
  const fail = ctx.failCost(p);
  return { why, playerId: p.id, kind, path: r.path, chance: r.chance, ev: r.chance * gain - (1 - r.chance) * fail, safe: isSafe(r) };
}

// ---------------------------------------------------------------------------
// Scoring

/** Best chance for `p` to walk into the end zone this activation, and the route. */
export function bestScoringRoute(ctx: Ctx, p: Player): Route | null {
  if (!p.pos || p.activated || p.stance !== 'standing') return null;
  if (isScoringSquare(ctx.view.format, p.side, p.pos)) return { square: p.pos, path: [], chance: 1, dodges: 0, rushes: 0 };
  let best: Route | null = null;
  for (const r of ctx.routesOf(p).values()) {
    if (isScoringSquare(ctx.view.format, p.side, r.square) && (!best || r.chance > best.chance || (r.chance === best.chance && r.path.length < best.path.length))) best = r;
  }
  return best;
}

/** Ways to score this turn: walk in, or hand off or pass to someone who can. */
export function scoringPlays(ctx: Ctx): Candidate[] {
  const c = ctx.sit.carrier;
  if (!c || ctx.sit.possession !== 'us' || c.activated || c.stance !== 'standing' || !c.pos) return [];
  const out: Candidate[] = [];
  const walk = bestScoringRoute(ctx, c);
  if (walk) out.push(moveCandidate(ctx, c, walk, TD, 'carrier walks in'));
  const fail = ctx.failCost(c);
  const rr = { team: ctx.rr };
  for (const t of ctx.free()) {
    if (t.id === c.id) continue;
    const then = bestScoringRoute(ctx, t);
    if (!then || then.chance < 0.3) continue;
    // Hand-off: carrier walks next to the receiver first.
    if (ctx.activation({ playerId: c.id, kind: 'handoff' })) {
      let reach: Route | null = distance(c.pos, t.pos!) === 1 ? { square: c.pos, path: [], chance: 1, dodges: 0, rushes: 0 } : null;
      for (const r of ctx.routesOf(c).values()) if (distance(r.square, t.pos!) === 1 && (!reach || r.chance > reach.chance)) reach = r;
      if (reach) {
        const chance = reach.chance * catchChance(ctx.view, t, t.pos!, 0, rr) * then.chance;
        out.push({ why: `hand-off to ${t.id}, who runs in`, playerId: c.id, kind: 'handoff', path: reach.path, finish: { type: 'handoff', targetId: t.id }, chance, ev: chance * TD - (1 - chance) * fail, safe: false });
      }
    }
    // Pass from where the carrier stands.
    if (ctx.activation({ playerId: c.id, kind: 'pass' })) {
      const chance = passCompletion(ctx.view, c, t, rr) * then.chance;
      if (chance > 0) out.push({ why: `pass to ${t.id}, who runs in`, playerId: c.id, kind: 'pass', path: [], finish: { type: 'pass', square: t.pos! }, chance, ev: chance * TD - (1 - chance) * fail, safe: false });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Cage

export interface CagePlan {
  /** Where the carrier should end this turn. */
  target: Square;
  /** Chance the carrier is knocked down there next turn, with the cage formed. */
  danger: number;
}

/** Corner squares around a carrier square, front ones first. */
export function cageSlots(view: BotView, side: Player['side'], t: Square): Square[] {
  const f = forward(side);
  return [sq(t.x + f, t.y - 1), sq(t.x + f, t.y + 1), sq(t.x - f, t.y - 1), sq(t.x - f, t.y + 1)].filter((s) => onPitch(view.format, s));
}

/**
 * Choose the carrier's square for this turn: forward progress against blitz
 * danger, with the cage imagined in place. `cap` stops progress counting once
 * the carrier is within easy scoring reach (so a stalling carrier stays put).
 */
export function planCage(ctx: Ctx, dangerWeight: number, stall: boolean): CagePlan {
  const c = ctx.sit.carrier!;
  const view = ctx.view;
  if (c.activated || c.stance !== 'standing' || !c.pos) return { target: c.pos!, danger: 0 };
  const scoreReach = effMa(c);
  // Time pressure: squares still to go beyond what the carrier can cover in
  // the turns left after this one cost heavily, and danger matters less as
  // the half runs out.
  const later = ctx.sit.turnsLeft - 1;
  const behind = (go: number): number => Math.max(0, go - later * scoreReach);
  dangerWeight *= Math.min(1, 0.35 + 0.25 * later);
  const worth = (s: Square): number => {
    const go = toGo(view, c.side, s);
    const p = progress(view, c.side, s);
    if (stall) return go <= scoreReach ? 3 : -go;
    return 0.6 * Math.min(p, view.format.length - 1 - scoreReach) + 0.1 * Math.max(0, p - (view.format.length - 1 - scoreReach)) - 2 * behind(go);
  };
  const options: Square[] = [c.pos];
  const riskOf = new Map<string, number>([[keyOf(c.pos), 0]]);
  for (const r of ctx.routesOf(c).values()) {
    if (r.chance < LIKELY || isScoringSquare(view.format, c.side, r.square) || sameSquare(r.square, c.pos)) continue;
    options.push(r.square);
    riskOf.set(keyOf(r.square), (1 - r.chance) * (BALL + 2));
  }
  // Cheap pass: danger on the board as it stands.
  const cache = enemyRoutes(view, c);
  const ranked = options
    .map((s) => ({ s, score: worth(s) - riskOf.get(keyOf(s))! - dangerWeight * dangerAt(view, c, s, cache) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
  // Careful pass: imagine the corners in place, then measure again.
  let best: CagePlan & { score: number } = { target: c.pos, danger: 1, score: -Infinity };
  for (const { s } of ranked) {
    const scratch = scratchBoard(view);
    const cc = scratch.players.find((q) => q.id === c.id)!;
    cc.pos = s;
    for (const a of assignSlots(ctx, cageSlots(view, c.side, s), [c.id], scratch, 0.999)) {
      scratch.players.find((q) => q.id === a.player.id)!.pos = a.slot;
    }
    const danger = dangerAt(scratch, cc, s);
    const score = worth(s) - riskOf.get(keyOf(s))! - dangerWeight * danger;
    if (score > best.score) best = { target: s, danger, score };
  }
  return { target: best.target, danger: best.danger };
}

/**
 * Give each slot the closest free player who can walk there without a roll.
 * Slots already held by a team-mate are skipped. Never by roster number.
 */
export function assignSlots(
  ctx: Ctx,
  slots: Square[],
  exclude: string[],
  board: BotView = ctx.view,
  minChance = LIKELY,
): { player: Player; slot: Square; route: Route }[] {
  const out: { player: Player; slot: Square; route: Route }[] = [];
  const taken = new Set(exclude);
  const pairs: { player: Player; slot: Square; route: Route }[] = [];
  const open: Square[] = [];
  for (const s of slots) {
    const there = playerAt(board, s);
    if (there && there.side === ctx.sit.side) {
      taken.add(there.id);
      continue;
    }
    if (!there) open.push(s);
  }
  for (const p of ctx.free()) {
    if (taken.has(p.id)) continue;
    for (const s of open) {
      const r = ctx.bareRoutesOf(p).get(keyOf(s));
      if (r && r.chance >= minChance && !crossesLooseBall(ctx, r)) pairs.push({ player: p, slot: s, route: r });
    }
  }
  // Safest first, then closest: a sure walk beats a short dodge.
  const cost = (x: { route: Route }): number => (1 - x.route.chance) * 20 + x.route.path.length;
  pairs.sort((a, b) => cost(a) - cost(b));
  const filled = new Set<string>();
  for (const pr of pairs) {
    if (taken.has(pr.player.id) || filled.has(keyOf(pr.slot))) continue;
    taken.add(pr.player.id);
    filled.add(keyOf(pr.slot));
    out.push(pr);
  }
  return out;
}

/** Carrier to the planned square, corners around it, spare players ahead. */
export function cagePlays(ctx: Ctx, plan: CagePlan): Candidate[] {
  const c = ctx.sit.carrier!;
  const out: Candidate[] = [];
  if (!c.activated && c.stance === 'standing' && c.pos && !sameSquare(c.pos, plan.target)) {
    const r = ctx.routesOf(c).get(keyOf(plan.target));
    if (r) out.push(moveCandidate(ctx, c, r, 3, 'carrier advances'));
  }
  const slots = cageSlots(ctx.view, c.side, plan.target);
  const corners = assignSlots(ctx, slots, [c.id]);
  for (const a of corners) out.push(moveCandidate(ctx, a.player, a.route, slots.indexOf(a.slot) < 2 ? 1 : 0.8, 'cage corner'));
  // Spare players go ahead of the cage, a little apart, to screen.
  const f = forward(c.side);
  const ahead = [sq(plan.target.x + 3 * f, plan.target.y), sq(plan.target.x + 2 * f, plan.target.y - 3), sq(plan.target.x + 2 * f, plan.target.y + 3)];
  const busy = [c.id, ...corners.map((a) => a.player.id)];
  for (const a of assignSlots(ctx, ahead.filter((s) => onPitch(ctx.view.format, s)), busy)) out.push(moveCandidate(ctx, a.player, a.route, 0.4, 'escort'));
  return out;
}

// ---------------------------------------------------------------------------
// Loose ball

/** Pick up the ball, and get team-mates around it first. */
export function recoverPlays(ctx: Ctx): Candidate[] {
  const ball = ctx.sit.ball;
  if (!ball || !onPitch(ctx.view.format, ball)) return [];
  const out: Candidate[] = [];
  let pickers = 0;
  for (const p of ctx.free()) {
    const secure = ctx.activation({ playerId: p.id, kind: 'secure' });
    const r = ctx.routesOf(p).get(keyOf(ball));
    if (!r) continue;
    const kind: ActionKind = secure ? 'secure' : 'move';
    const roll = sequenceChance(p, [{ kind: secure ? 'secure' : 'pickup', mod: secure ? 0 : pickupMod(ctx.view, p, ball) }], { team: ctx.rr });
    const chance = r.chance * roll;
    out.push({ why: secure ? 'secure the ball' : 'pick up the ball', playerId: p.id, kind, path: r.path, chance, ev: chance * BALL - (1 - chance) * 1.5, safe: false });
    pickers++;
  }
  if (pickers > 0) {
    // Protection: corners round the ball before anyone tries for it.
    const slots = cageSlots(ctx.view, ctx.sit.side, ball);
    for (const a of assignSlots(ctx, slots, [])) out.push(moveCandidate(ctx, a.player, a.route, 0.5, 'protect the ball'));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Hitting people

/** Value of knocking `e` down: much more when they hold the ball. */
function knockValue(ctx: Ctx, e: Player): number {
  return KNOCKDOWN + (ctx.sit.carrier?.id === e.id ? BALL : 0);
}

/** Blocks from where our players stand. Only worth it when the dice favour us. */
export function blockPlays(ctx: Ctx, bonus: (e: Player) => number = () => 0): Candidate[] {
  const out: Candidate[] = [];
  const enemies = onPitchPlayers(ctx.view, ctx.sit.them).filter((e) => e.stance === 'standing' && e.pos);
  for (const p of ctx.free()) {
    if (p.id === ctx.sit.carrier?.id) continue;
    for (const e of enemies) {
      if (distance(p.pos!, e.pos!) !== 1 || !ctx.activation({ playerId: p.id, kind: 'block', target: e.id })) continue;
      const o = blockOdds(ctx.view, p, e, ctx.rr > 0);
      const down = o.defenderDown + o.bothDown;
      const fall = o.attackerDown + o.bothDown;
      const ev = down * (knockValue(ctx, e) + bonus(e)) - fall * ctx.failCost(p);
      out.push({ why: `block ${e.id}`, playerId: p.id, kind: 'block', target: e.id, path: [], chance: 1 - fall, ev, safe: fall === 0 });
    }
  }
  return out;
}

/**
 * Blitzes: walk next to the target by the safest route, keeping a square (or
 * a rush) for the block, then hit. Only one per turn, so the best is enough.
 */
export function blitzPlays(ctx: Ctx, targets: Player[], bonus: (e: Player) => number = () => 0): Candidate[] {
  const out: Candidate[] = [];
  const scratch = scratchBoard(ctx.view);
  for (const p of ctx.free()) {
    if (p.id === ctx.sit.carrier?.id) continue;
    const me = scratch.players.find((q) => q.id === p.id)!;
    const home = me.pos;
    for (const e of targets) {
      if (!e.pos || e.stance !== 'standing' || !ctx.activation({ playerId: p.id, kind: 'blitz', target: e.id })) continue;
      const them = scratch.players.find((q) => q.id === e.id)!;
      let best: Candidate | null = null;
      const spots: Route[] = distance(p.pos!, e.pos) === 1 ? [{ square: p.pos!, path: [], chance: 1, dodges: 0, rushes: 0 }] : [];
      for (const n of neighbours(ctx.view.format, e.pos)) {
        const r = ctx.routesOf(p).get(keyOf(n));
        if (r) spots.push(r);
      }
      for (const r of spots) {
        const steps = r.path.length;
        const ma = effMa(p);
        const arrive = steps < ma ? r.chance : steps < ma + 2 ? r.chance * (ctx.rr > 0 ? 1 - (1 / 6) ** 2 : RUSH) : 0;
        if (arrive <= 0) continue;
        me.pos = r.square;
        const o = blockOdds(scratch, me, them, ctx.rr > 0);
        me.pos = home;
        const down = o.defenderDown + o.bothDown;
        const fall = o.attackerDown + o.bothDown;
        const fail = ctx.failCost(p);
        const ev = arrive * (down * (knockValue(ctx, e) + bonus(e)) - fall * fail) - (1 - arrive) * fail;
        if (!best || ev > best.ev) {
          best = { why: `blitz ${e.id}`, playerId: p.id, kind: 'blitz', target: e.id, path: r.path, finish: { type: 'blitzBlock' }, chance: arrive * (1 - fall), ev, safe: false };
        }
      }
      if (best) out.push(best);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Defence

/**
 * A screen between the ball and our end zone: a line about three squares in
 * front of the ball, players three apart so one opponent cannot tie up two,
 * and a deep safety behind. Players already marking the carrier stay put.
 */
export function screenPlays(ctx: Ctx, focus: Square): Candidate[] {
  const view = ctx.view;
  const back = -forward(ctx.sit.side); // towards our own end zone
  const clampY = (y: number): number => Math.max(0, Math.min(view.format.width - 1, y));
  const clampX = (x: number): number => Math.max(0, Math.min(view.format.length - 1, x));
  const lineX = clampX(focus.x + 3 * back);
  const deepX = clampX(focus.x + 6 * back);
  const slots = [
    sq(lineX, clampY(focus.y)),
    sq(lineX, clampY(focus.y - 3)),
    sq(lineX, clampY(focus.y + 3)),
    sq(deepX, clampY(focus.y)),
    sq(lineX, clampY(focus.y - 6)),
    sq(lineX, clampY(focus.y + 6)),
  ];
  const enemies = onPitchPlayers(view, ctx.sit.them).filter((e) => e.stance === 'standing' && e.pos);
  // Nudge a slot back a square if it sits next to an opponent (they would just block it).
  const adjusted = slots.map((s) => (enemies.some((e) => distance(e.pos!, s) === 1) ? sq(clampX(s.x + back), s.y) : s));
  const c = ctx.sit.carrier;
  const marking = c?.pos ? ctx.free().filter((p) => distance(p.pos!, c.pos!) === 1).map((p) => p.id) : [];
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const unique = adjusted.filter((s) => (seen.has(keyOf(s)) ? false : (seen.add(keyOf(s)), true)));
  for (const a of assignSlots(ctx, unique, marking)) {
    if (a.route.path.length === 0) continue;
    out.push(moveCandidate(ctx, a.player, a.route, 0.6, 'screen'));
  }
  return out;
}

/**
 * Pressure on a cage: walk up next to the players guarding the carrier, from
 * our side, so next turn they can be blocked with help (and the carrier is
 * slowed by our tackle zones). Safe moves only.
 */
export function pressurePlays(ctx: Ctx): Candidate[] {
  const c = ctx.sit.carrier;
  if (!c?.pos || ctx.sit.possession !== 'them') return [];
  const guards = onPitchPlayers(ctx.view, ctx.sit.them).filter((e) => e.pos && e.id !== c.id && distance(e.pos, c.pos!) === 1);
  const slots: Square[] = [];
  const seen = new Set<string>();
  for (const g of [...guards, c]) {
    for (const n of neighbours(ctx.view.format, g.pos!)) {
      if (playerAt(ctx.view, n) || seen.has(keyOf(n))) continue;
      seen.add(keyOf(n));
      slots.push(n);
    }
  }
  // Squares on the carrier's path to our end zone first.
  const towards = forward(ctx.sit.them);
  slots.sort((a, b) => (b.x - a.x) * towards - 0);
  const out: Candidate[] = [];
  for (const a of assignSlots(ctx, slots.slice(0, 6), [], ctx.view, 0.999)) {
    if (a.route.path.length) out.push(moveCandidate(ctx, a.player, a.route, 0.45, 'pressure the cage'));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Fillers every intention uses

/** Prone players stand up (a roll only if their MA is under 3). */
export function standUpPlays(ctx: Ctx): Candidate[] {
  const out: Candidate[] = [];
  for (const p of onPitchPlayers(ctx.view, ctx.sit.side)) {
    if (p.activated || p.stance !== 'prone' || !ctx.activation({ playerId: p.id, kind: 'move' })) continue;
    const safe = effMa(p) >= 3;
    const chance = safe ? 1 : 0.5;
    out.push({ why: 'stand up', playerId: p.id, kind: 'move', path: [], chance, ev: 0.3 * chance - (1 - chance) * 1.5, safe });
  }
  return out;
}
