// The rules engine: a stack machine of plain-data steps (procs).
//
// apply() clones the state, handles one action, then runs procs until the
// stack is empty or a step needs a decision (state.prompt). Each proc handler
// returns 'done' (remove it) or 'wait' (keep it; it either set a prompt or
// pushed child steps above itself and will be re-entered when they finish).
//
// Rules are described in docs/RULES.md. Nothing here quotes the rulebook.

import { SeededDice, type BlockFace, type Dice } from './dice.ts';
import type { FormatConfig } from './format.ts';
import {
  D8_DIRECTIONS,
  PASS_MODIFIER,
  d8Step,
  passRange,
  pushSquares,
  stepsFrom,
  throwInDirections,
  underRuler,
} from './geometry.ts';
import {
  distance,
  isKickTarget,
  isLineOfScrimmage,
  isScoringSquare,
  isSetupArea,
  isWideZone,
  lineOfScrimmageX,
  onPitch,
  sameSquare,
  sq,
  wideZoneIndex,
  type Side,
  type Square,
} from './pitch.ts';
import { buildTeam, type TeamList } from './rosters.ts';
import {
  ballLoose,
  blockDiceCount,
  carrier,
  effAv,
  effMa,
  hasSkill,
  hasTackleZone,
  markersOf,
  onPitchPlayers,
  other,
  player,
  playerAt,
} from './state.ts';
import type { Action, ActionKind, GameEvent, GameState, Player, Proc, RerollSource } from './types.ts';

interface Ctx {
  state: GameState;
  dice: Dice;
  events: GameEvent[];
}

type StepResult = 'done' | 'wait';

// ---------------------------------------------------------------------------
// Public API

export interface NewGameOptions {
  format: FormatConfig;
  home: TeamList;
  away: TeamList;
  seed: number;
}

export function newGame(opts: NewGameOptions): GameState {
  const sevens = opts.format.injuryTable === 'sevens';
  const home = buildTeam('home', opts.home, sevens);
  const away = buildTeam('away', opts.away, sevens);
  const state: GameState = {
    format: opts.format,
    rng: SeededDice.fromSeed(opts.seed).state,
    half: 1,
    phase: 'setup',
    firstReceiver: 'home',
    kicking: 'away',
    active: 'away',
    setupSide: 'away',
    teams: { home: home.team, away: away.team },
    players: [...home.players, ...away.players],
    ball: { pos: null, carrier: null },
    activation: null,
    turnover: false,
    stack: [],
    prompt: null,
    lastResult: null,
    touchback: false,
    pendingTouchdown: null,
  };
  // Roll off; the winner receives (the usual choice).
  const dice = new SeededDice(state.rng!);
  let h = 0;
  let a = 0;
  while (h === a) {
    h = dice.d6();
    a = dice.d6();
  }
  const receiver: Side = h > a ? 'home' : 'away';
  state.firstReceiver = receiver;
  state.kicking = other(receiver);
  state.active = state.kicking; // so the receiver takes the first turn
  state.setupSide = state.kicking;
  return state;
}

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

/**
 * Play one action. Without `dice`, rolls come from the game's own seeded dice.
 * A bot's view has those hidden, so a bot simulating ahead must pass its own.
 */
export function apply(prev: GameState, action: Action, dice?: Dice): ApplyResult {
  if (!dice && !prev.rng) throw new Error('Dice are hidden in this view: pass your own Dice to apply()');
  const state = structuredClone(prev);
  const ctx: Ctx = { state, dice: dice ?? new SeededDice(state.rng!), events: [] };
  handleAction(ctx, action);
  run(ctx);
  return { state, events: ctx.events };
}

// ---------------------------------------------------------------------------
// Action handling

function handleAction(ctx: Ctx, action: Action): void {
  const { state } = ctx;
  if (state.phase === 'gameOver') throw new Error('Game is over');
  if (state.prompt) {
    const top = state.stack[state.stack.length - 1];
    if (!top) throw new Error('Prompt without a step');
    if (!answers(state.prompt.kind, action.type)) throw new Error(`Expected an answer to ${state.prompt.kind}, got ${action.type}`);
    top['decision'] = action;
    state.prompt = null;
    return;
  }
  switch (state.phase) {
    case 'setup':
      return handleSetup(ctx, action);
    case 'kickoff':
      if (action.type !== 'kick') throw new Error(`Expected kick, got ${action.type}`);
      if (!onPitch(state.format, action.square) || !isKickTarget(state.format, state.kicking, action.square)) throw new Error('Illegal kick target');
      state.stack.push({ t: 'kickoff', stage: 'deviate', target: action.square });
      return;
    case 'turn':
      return handleTurnAction(ctx, action);
  }
}

function answers(prompt: string, action: string): boolean {
  switch (prompt) {
    case 'reroll':
    case 'blockReroll':
      return action === 'reroll';
    case 'blockDie':
      return action === 'blockDie';
    case 'push':
      return action === 'push';
    case 'followUp':
      return action === 'followUp';
    case 'touchback':
      return action === 'touchbackGive' || action === 'touchbackPlace';
  }
  return false;
}

// ---------------------------------------------------------------------------
// Setup

function handleSetup(ctx: Ctx, action: Action): void {
  const { state } = ctx;
  const side = state.setupSide;
  switch (action.type) {
    case 'setupAuto':
      autoSetup(state, side);
      finishSetup(ctx);
      return;
    case 'setupPlace': {
      const p = player(state, action.playerId);
      if (p.side !== side || (p.location !== 'reserves' && p.location !== 'pitch')) throw new Error('Cannot place that player');
      if (!isSetupArea(state.format, side, action.square) || playerAt(state, action.square)) throw new Error('Illegal setup square');
      if (p.location === 'reserves' && onPitchPlayers(state, side).length >= state.format.playersOnPitch) throw new Error('Too many players');
      p.location = 'pitch';
      p.pos = action.square;
      return;
    }
    case 'setupRemove': {
      const p = player(state, action.playerId);
      if (p.side !== side || p.location !== 'pitch') throw new Error('Player is not on the pitch');
      p.location = 'reserves';
      p.pos = null;
      return;
    }
    case 'setupDone':
      if (!setupValid(state, side)) throw new Error('Setup is not legal');
      finishSetup(ctx);
      return;
  }
  throw new Error(`Unexpected ${action.type} during setup`);
}

const available = (state: GameState, side: Side): Player[] =>
  state.players.filter((p) => p.side === side && (p.location === 'reserves' || p.location === 'pitch'));

export function setupValid(state: GameState, side: Side): boolean {
  const f = state.format;
  const placed = onPitchPlayers(state, side);
  const need = Math.min(available(state, side).length, f.playersOnPitch);
  if (placed.length !== need) return false;
  const wide = [0, 0];
  let onLine = 0;
  for (const p of placed) {
    if (!p.pos || !isSetupArea(f, side, p.pos)) return false;
    const w = wideZoneIndex(f, p.pos);
    if (w !== null) wide[w]!++;
    if (isLineOfScrimmage(f, side, p.pos)) onLine++;
  }
  if (wide[0]! > f.maxPerWideZone || wide[1]! > f.maxPerWideZone) return false;
  return onLine >= Math.min(f.minOnLineOfScrimmage, placed.length);
}

/** A sensible default formation: 3 on the line, wide zones filled, the rest behind. */
export function autoSetup(state: GameState, side: Side): void {
  const f = state.format;
  for (const p of onPitchPlayers(state, side)) {
    p.location = 'reserves';
    p.pos = null;
  }
  const pool = available(state, side).slice(0, f.playersOnPitch);
  const losX = lineOfScrimmageX(f, side);
  const back = side === 'home' ? -1 : 1;
  const mid = Math.floor(f.width / 2);
  const squares: Square[] = [sq(losX, mid), sq(losX, mid - 1), sq(losX, mid + 1)];
  const wideY = [f.wideZoneWidth - 1, f.width - f.wideZoneWidth];
  for (const y of wideY) squares.push(sq(losX + 2 * back, y));
  for (let depth = 2; squares.length < f.playersOnPitch * 2 && depth < f.setupDepth; depth++) {
    for (const dy of [0, -2, 2, -1, 1, -3, 3]) {
      const s = sq(losX + depth * back, mid + dy);
      if (onPitch(f, s) && !isWideZone(f, s) && !squares.some((t) => sameSquare(t, s))) squares.push(s);
    }
  }
  pool.forEach((p, i) => {
    p.location = 'pitch';
    p.pos = squares[i]!;
    p.stance = 'standing';
  });
}

function finishSetup(ctx: Ctx): void {
  const { state } = ctx;
  if (state.setupSide === state.kicking) {
    state.setupSide = other(state.kicking);
  } else {
    state.phase = 'kickoff';
  }
}

// ---------------------------------------------------------------------------
// Turn actions

function handleTurnAction(ctx: Ctx, action: Action): void {
  const { state } = ctx;
  const act = state.activation;
  switch (action.type) {
    case 'endTurn':
      if (act) endActivation(ctx);
      state.turnover = false;
      state.stack.push({ t: 'endTurn', stage: 'start' });
      return;
    case 'endActivation':
      if (!act) throw new Error('No activation');
      endActivation(ctx);
      return;
    case 'activate':
      if (act) throw new Error('Already activating a player');
      return activate(ctx, action.playerId, action.kind, action.target);
    case 'moveTo':
      if (!act) throw new Error('No activation');
      state.stack.push({ t: 'moveStep', stage: 'start', playerId: act.playerId, to: action.square });
      return;
    case 'blitzBlock':
      if (!act || act.kind !== 'blitz' || !act.blitzTarget || act.blocked) throw new Error('Cannot blitz now');
      state.stack.push({ t: 'blitzBlock', stage: 'start', playerId: act.playerId, targetId: act.blitzTarget });
      return;
    case 'pass':
      if (!act || act.kind !== 'pass') throw new Error('Not a pass action');
      state.activation = null;
      state.stack.push({ t: 'pass', stage: 'test', playerId: act.playerId, target: action.square });
      return;
    case 'handoff':
      if (!act || act.kind !== 'handoff') throw new Error('Not a hand-off action');
      state.activation = null;
      state.ball.carrier = null;
      ctx.events.push({ type: 'info', text: `${act.playerId} hands off to ${action.targetId}` });
      state.stack.push({ t: 'afterPass', stage: 'start' });
      state.stack.push({ t: 'catch', stage: 'start', playerId: action.targetId, mod: 0, kickoff: false });
      return;
  }
  throw new Error(`Unexpected ${action.type} during a turn`);
}

function activate(ctx: Ctx, playerId: string, kind: ActionKind, target: string | undefined): void {
  const { state } = ctx;
  const p = player(state, playerId);
  const team = state.teams[state.active];
  if (p.side !== state.active || p.location !== 'pitch' || p.activated || p.stance === 'stunned') throw new Error('Player cannot be activated');
  p.activated = true;
  if (kind === 'blitz') team.blitzUsed = true;
  if (kind === 'pass') team.passUsed = true;
  if (kind === 'handoff') team.handoffUsed = true;
  if (kind === 'secure') team.secureUsed = true;
  state.activation = { playerId, kind, maLeft: effMa(p), rushesLeft: 2, blitzTarget: kind === 'blitz' ? (target ?? null) : null, blocked: false };
  if (kind === 'block') {
    const t = target ? player(state, target) : undefined;
    if (!t || t.side === p.side || t.stance !== 'standing' || !t.pos || !p.pos || distance(p.pos, t.pos) !== 1 || p.stance !== 'standing') {
      throw new Error('Illegal block target');
    }
    state.stack.push({ t: 'block', stage: 'roll', attackerId: playerId, targetId: t.id, isBlitz: false });
    return;
  }
  if (p.stance === 'prone') state.stack.push({ t: 'standUp', stage: 'start', playerId });
}

function endActivation(ctx: Ctx): void {
  const { state } = ctx;
  const act = state.activation;
  if (!act) return;
  state.activation = null;
  if (act.kind === 'secure' && state.ball.carrier !== act.playerId) {
    // A Secure the Ball action must end with the ball picked up.
    turnover(ctx, 'secure the ball not completed');
  }
}

function turnover(ctx: Ctx, reason: string): void {
  if (ctx.state.turnover) return;
  ctx.state.turnover = true;
  ctx.state.activation = null;
  ctx.events.push({ type: 'turnover', side: ctx.state.active, reason });
}

// ---------------------------------------------------------------------------
// The run loop

function run(ctx: Ctx): void {
  const { state } = ctx;
  for (let guard = 0; guard < 10_000; guard++) {
    if (state.prompt) return;
    const top = state.stack[state.stack.length - 1];
    if (!top) {
      if (!settle(ctx)) return;
      continue;
    }
    const index = state.stack.length - 1;
    const handler = PROCS[top.t];
    if (!handler) throw new Error(`Unknown step ${top.t}`);
    if (handler(ctx, top) === 'done') state.stack.splice(index, 1);
  }
  throw new Error('Engine loop did not settle');
}

/** Called when the stack is empty. Returns true if it queued more work. */
function settle(ctx: Ctx): boolean {
  const { state } = ctx;
  if (state.phase !== 'turn') return false;
  if (state.pendingTouchdown || state.turnover) {
    state.stack.push({ t: 'endTurn', stage: 'start' });
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Dice tests with re-rolls

type TestKind = 'dodge' | 'rush' | 'pickup' | 'secure' | 'catch' | 'intercept' | 'standup' | 'pass';

function rerollOptions(state: GameState, p: Player, kind: TestKind, tackleNegated: boolean): RerollSource[] {
  const opts: RerollSource[] = [];
  const team = state.teams[p.side];
  if (state.phase === 'turn' && p.side === state.active && team.rerollsLeft + team.driveRerolls > 0) opts.push('team');
  const skill =
    (kind === 'dodge' && hasSkill(p, 'Dodge') && !p.dodgeSkillUsed && !tackleNegated) ||
    (kind === 'pickup' && hasSkill(p, 'SureHands')) ||
    (kind === 'catch' && hasSkill(p, 'Catch')) ||
    (kind === 'pass' && hasSkill(p, 'Pass'));
  if (skill) opts.push('skill');
  if (p.veteran && !p.veteranUsed && (kind === 'pickup' || kind === 'catch' || kind === 'pass')) opts.push('veteran');
  return opts;
}

function useReroll(ctx: Ctx, p: Player, source: RerollSource): void {
  const team = ctx.state.teams[p.side];
  if (source === 'team') {
    if (team.driveRerolls > 0) team.driveRerolls--;
    else team.rerollsLeft--;
  } else if (source === 'veteran') {
    p.veteranUsed = true;
  } else if (source === 'skill' && hasSkill(p, 'Dodge')) {
    p.dodgeSkillUsed = true;
  }
  ctx.events.push({ type: 'reroll', source, playerId: p.id });
}

/** Agility-style test: natural 1 fails, natural 6 passes, modified score clamped to 1..6. */
function agilityPass(natural: number, mod: number, target: number): boolean {
  if (natural === 1) return false;
  if (natural === 6) return true;
  return Math.min(6, Math.max(1, natural + mod)) >= target;
}

function evalTest(p: Player, kind: TestKind, natural: number, mod: number): boolean {
  switch (kind) {
    case 'rush':
    case 'secure':
      return natural >= 2;
    case 'standup':
      return natural >= 4;
    default:
      return agilityPass(natural, mod, p.ag);
  }
}

const procTest = (ctx: Ctx, proc: Proc): StepResult => {
  const { state } = ctx;
  const p = player(state, proc['playerId']);
  const kind = proc['kind'] as TestKind;
  const mod = proc['mod'] as number;
  if (proc.stage === 'roll' || proc.stage === 'reroll') {
    const natural = ctx.dice.d6();
    let success = evalTest(p, kind, natural, mod);
    // Break Tackle: once per turn, add a bonus to a dodge when it makes the difference.
    if (!success && kind === 'dodge' && hasSkill(p, 'BreakTackle') && !p.breakTackleUsed && natural !== 1) {
      const bonus = p.st <= 3 ? 1 : p.st === 4 ? 2 : 3;
      if (evalTest(p, kind, natural, mod + bonus)) {
        p.breakTackleUsed = true;
        success = true;
        ctx.events.push({ type: 'info', text: `${p.id} uses Break Tackle` });
      }
    }
    ctx.events.push({ type: 'roll', what: kind, playerId: p.id, dice: [natural], target: p.ag, modifier: mod, success });
    if (!success && proc.stage === 'roll') {
      const options = rerollOptions(state, p, kind, proc['tackleNegated'] === true);
      if (options.length > 0) {
        proc.stage = 'await';
        state.prompt = { kind: 'reroll', side: p.side, playerId: p.id, roll: kind, options };
        return 'wait';
      }
    }
    state.lastResult = { success, value: natural };
    return 'done';
  }
  if (proc.stage === 'await') {
    const decision = proc['decision'] as Extract<Action, { type: 'reroll' }>;
    if (decision.source === 'none') {
      state.lastResult = { success: false, value: 0 };
      return 'done';
    }
    useReroll(ctx, p, decision.source);
    proc.stage = 'reroll';
    return 'wait';
  }
  throw new Error(`bad test stage ${proc.stage}`);
};

function pushTest(state: GameState, playerId: string, kind: TestKind, mod: number, extra: Record<string, unknown> = {}): void {
  state.stack.push({ t: 'test', stage: 'roll', playerId, kind, mod, ...extra });
}

function takeResult(state: GameState): boolean {
  const r = state.lastResult;
  if (!r) throw new Error('No test result');
  state.lastResult = null;
  return r.success;
}

// ---------------------------------------------------------------------------
// Movement

const procStandUp = (ctx: Ctx, proc: Proc): StepResult => {
  const { state } = ctx;
  const p = player(state, proc['playerId']);
  const act = state.activation;
  if (!act) return 'done';
  if (proc.stage === 'start') {
    if (effMa(p) <= 2) {
      proc.stage = 'rolled';
      pushTest(state, p.id, 'standup', 0);
      return 'wait';
    }
    p.stance = 'standing';
    act.maLeft = effMa(p) - 3;
    ctx.events.push({ type: 'status', playerId: p.id, stance: 'standing' });
    return 'done';
  }
  if (takeResult(state)) {
    p.stance = 'standing';
    act.maLeft = 0;
    ctx.events.push({ type: 'status', playerId: p.id, stance: 'standing' });
  } else {
    state.activation = null;
  }
  return 'done';
};

const procMoveStep = (ctx: Ctx, proc: Proc): StepResult => {
  const { state } = ctx;
  const f = state.format;
  const p = player(state, proc['playerId']);
  const act = state.activation;
  const to = proc['to'] as Square;
  switch (proc.stage) {
    case 'start': {
      if (!act || p.stance !== 'standing' || !p.pos) throw new Error('Player cannot move');
      if (!onPitch(f, to) || distance(p.pos, to) !== 1 || playerAt(state, to)) throw new Error('Illegal move');
      proc['from'] = p.pos;
      proc['marked'] = markersOf(state, p.side, p.pos).length > 0;
      proc['tackleNegated'] = markersOf(state, p.side, p.pos).some((m) => hasSkill(m, 'Tackle'));
      if (act.maLeft <= 0) {
        if (act.rushesLeft <= 0) throw new Error('No movement left');
        act.rushesLeft--;
        proc['rushed'] = true;
        proc.stage = 'afterRush';
        pushTest(state, p.id, 'rush', 0);
        return 'wait';
      }
      act.maLeft--;
      proc.stage = 'dodge';
      return 'wait';
    }
    case 'afterRush':
      if (!takeResult(state)) {
        movePlayer(ctx, p, to);
        state.activation = null;
        state.stack.splice(state.stack.indexOf(proc), 1, { t: 'fallOver', stage: 'start', playerId: p.id });
        return 'wait';
      }
      proc.stage = 'dodge';
      return 'wait';
    case 'dodge': {
      movePlayer(ctx, p, to);
      if (proc['marked']) {
        const mod = hasSkill(p, 'Stunty') ? 0 : -markersOf(state, p.side, to).length;
        proc.stage = 'afterDodge';
        pushTest(state, p.id, 'dodge', mod, { tackleNegated: proc['tackleNegated'] });
        return 'wait';
      }
      proc.stage = 'arrived';
      return 'wait';
    }
    case 'afterDodge':
      if (!takeResult(state)) {
        state.activation = null;
        state.stack.splice(state.stack.indexOf(proc), 1, { t: 'fallOver', stage: 'start', playerId: p.id });
        return 'wait';
      }
      proc.stage = 'arrived';
      return 'wait';
    case 'arrived': {
      if (ballLoose(state) && state.ball.pos && sameSquare(state.ball.pos, to)) {
        if (act?.kind === 'secure') {
          proc.stage = 'afterSecure';
          pushTest(state, p.id, 'secure', 0);
          return 'wait';
        }
        proc.stage = 'afterPickup';
        pushTest(state, p.id, 'pickup', -markersOf(state, p.side, to).length);
        return 'wait';
      }
      checkTouchdown(ctx);
      return 'done';
    }
    case 'afterSecure':
    case 'afterPickup': {
      const ok = takeResult(state);
      if (ok) {
        state.ball = { pos: null, carrier: p.id };
        ctx.events.push({ type: 'ball', pos: null, carrier: p.id, note: 'picked up' });
        if (proc.stage === 'afterSecure') state.activation = null;
        checkTouchdown(ctx);
        return 'done';
      }
      turnover(ctx, 'failed pick-up');
      state.stack.splice(state.stack.indexOf(proc), 1, { t: 'bounce', stage: 'start', from: to, kickoff: false });
      return 'wait';
    }
  }
  throw new Error(`bad moveStep stage ${proc.stage}`);
};

function movePlayer(ctx: Ctx, p: Player, to: Square): void {
  const from = p.pos!;
  p.pos = to;
  ctx.events.push({ type: 'move', playerId: p.id, from, to });
}

// ---------------------------------------------------------------------------
// Falling over, knock-downs, armour and injury

const procFallOver = (ctx: Ctx, proc: Proc): StepResult => {
  const p = player(ctx.state, proc['playerId']);
  return knockOver(ctx, proc, p, false, 'falls over');
};

const procKnockDown = (ctx: Ctx, proc: Proc): StepResult => {
  const p = player(ctx.state, proc['playerId']);
  return knockOver(ctx, proc, p, proc['mightyBlow'] === true, 'knocked down');
};

function knockOver(ctx: Ctx, proc: Proc, p: Player, mightyBlow: boolean, note: string): StepResult {
  const { state } = ctx;
  if (p.location !== 'pitch' || !p.pos) return 'done';
  const square = p.pos;
  const hadBall = state.ball.carrier === p.id;
  p.stance = 'prone';
  ctx.events.push({ type: 'status', playerId: p.id, stance: 'prone', note });
  if (state.phase === 'turn' && p.side === state.active) turnover(ctx, note);
  armourAndInjury(ctx, p, mightyBlow);
  if (hadBall) {
    state.ball = { pos: square, carrier: null };
    state.stack.splice(state.stack.indexOf(proc), 1, { t: 'bounce', stage: 'start', from: square, kickoff: false });
    return 'wait';
  }
  return 'done';
}

function armourAndInjury(ctx: Ctx, p: Player, mightyBlow: boolean): void {
  const a1 = ctx.dice.d6();
  const a2 = ctx.dice.d6();
  let mbLeft = mightyBlow;
  let broken = a1 + a2 >= effAv(p);
  if (!broken && mbLeft && a1 + a2 + 1 >= effAv(p)) {
    broken = true;
    mbLeft = false;
  }
  ctx.events.push({ type: 'roll', what: 'armour', playerId: p.id, dice: [a1, a2], target: effAv(p), modifier: mightyBlow && !mbLeft ? 1 : 0, success: broken });
  if (!broken) return;
  injury(ctx, p, mbLeft, false);
}

type InjuryResult = 'stunned' | 'ko' | 'cas';

function injuryResult(state: GameState, p: Player, total: number): InjuryResult {
  const stunty = hasSkill(p, 'Stunty');
  let stunMax = stunty ? 6 : 7;
  const koMax = stunty ? 8 : 9;
  if (hasSkill(p, 'ThickSkull')) stunMax++;
  if (total <= stunMax) return 'stunned';
  if (total <= koMax) return 'ko';
  // Sevens: 10 badly hurt, 11 seriously hurt, 12 dead (Stunty: 9-10 badly hurt).
  // All of these remove the player for the rest of the game.
  void state;
  return 'cas';
}

function injury(ctx: Ctx, p: Player, mightyBlow: boolean, crowd: boolean): void {
  const { state } = ctx;
  const i1 = ctx.dice.d6();
  const i2 = ctx.dice.d6();
  let total = i1 + i2;
  let result = injuryResult(state, p, total);
  if (mightyBlow && injuryResult(state, p, total + 1) !== result) {
    total += 1;
    result = injuryResult(state, p, total);
  }
  ctx.events.push({ type: 'roll', what: crowd ? 'crowd injury' : 'injury', playerId: p.id, dice: [i1, i2], modifier: total - i1 - i2 });
  if (result === 'stunned') {
    if (crowd || p.location !== 'pitch') {
      setLocation(ctx, p, 'reserves');
    } else {
      p.stance = 'stunned';
      ctx.events.push({ type: 'status', playerId: p.id, stance: 'stunned' });
    }
    return;
  }
  if (result === 'cas' && state.format.injuryTable === 'core') {
    const cas = ctx.dice.d16();
    ctx.events.push({ type: 'roll', what: 'casualty', playerId: p.id, dice: [cas] });
  }
  setLocation(ctx, p, result);
}

function setLocation(ctx: Ctx, p: Player, location: 'reserves' | 'ko' | 'cas'): void {
  p.location = location;
  p.pos = null;
  p.stance = 'standing';
  ctx.events.push({ type: 'status', playerId: p.id, location });
}

// ---------------------------------------------------------------------------
// The ball: bounce, catch, throw-in

const procBounce = (ctx: Ctx, proc: Proc): StepResult => {
  const { state } = ctx;
  const f = state.format;
  const from = proc['from'] as Square;
  const roll = ctx.dice.d8();
  const to = d8Step(from, roll);
  ctx.events.push({ type: 'roll', what: 'bounce', dice: [roll] });
  const kickoff = proc['kickoff'] === true;
  if (kickoff && (!onPitch(f, to) || !isKickTarget(f, state.kicking, to))) {
    state.touchback = true;
    state.ball = { pos: null, carrier: null };
    ctx.events.push({ type: 'ball', pos: null, carrier: null, note: 'touchback' });
    return 'done';
  }
  if (!onPitch(f, to)) {
    state.ball = { pos: null, carrier: null };
    state.stack.splice(state.stack.indexOf(proc), 1, { t: 'throwIn', stage: 'start', last: from });
    return 'wait';
  }
  return landBall(ctx, proc, to, -1, kickoff);
};

/** The ball arrives in a square: rest there, or a player there must try to catch it. */
function landBall(ctx: Ctx, proc: Proc, to: Square, catchMod: number, kickoff: boolean): StepResult {
  const { state } = ctx;
  const occupant = playerAt(state, to);
  if (!occupant) {
    state.ball = { pos: to, carrier: null };
    ctx.events.push({ type: 'ball', pos: to, carrier: null, note: 'lands' });
    return 'done';
  }
  state.ball = { pos: to, carrier: null };
  state.stack.splice(state.stack.indexOf(proc), 1, { t: 'catch', stage: 'start', playerId: occupant.id, mod: catchMod, kickoff });
  return 'wait';
}

const procCatch = (ctx: Ctx, proc: Proc): StepResult => {
  const { state } = ctx;
  const p = player(state, proc['playerId']);
  const square = p.pos!;
  const kickoff = proc['kickoff'] === true;
  if (proc.stage === 'start') {
    if (!hasTackleZone(p)) {
      state.stack.splice(state.stack.indexOf(proc), 1, { t: 'bounce', stage: 'start', from: square, kickoff });
      return 'wait';
    }
    proc.stage = 'result';
    pushTest(state, p.id, 'catch', (proc['mod'] as number) - markersOf(state, p.side, square).length);
    return 'wait';
  }
  if (takeResult(state)) {
    state.ball = { pos: null, carrier: p.id };
    ctx.events.push({ type: 'ball', pos: null, carrier: p.id, note: 'caught' });
    if (!kickoff) checkTouchdown(ctx);
    return 'done';
  }
  state.ball = { pos: square, carrier: null };
  state.stack.splice(state.stack.indexOf(proc), 1, { t: 'bounce', stage: 'start', from: square, kickoff });
  return 'wait';
};

const procThrowIn = (ctx: Ctx, proc: Proc): StepResult => {
  const { state } = ctx;
  const f = state.format;
  const last = proc['last'] as Square;
  const dirs = throwInDirections(f, last);
  const dirRoll = ctx.dice.d6();
  const dir = dirs[Math.ceil(dirRoll / 2) - 1]!;
  const distDice: number[] = [];
  for (let i = 0; i < f.throwIn.dice; i++) distDice.push(ctx.dice.d6());
  const dist = distDice.reduce((a, b) => a + b, 0) + f.throwIn.add;
  ctx.events.push({ type: 'roll', what: 'throw-in', dice: [dirRoll, ...distDice] });
  // The square under the template counts as the first square travelled.
  const path = stepsFrom(f, last, dir, dist - 1);
  if (path.left) {
    state.stack.splice(state.stack.indexOf(proc), 1, { t: 'throwIn', stage: 'start', last: path.lastOnPitch });
    return 'wait';
  }
  return landBall(ctx, proc, path.end, -1, false);
};

/** After a pass or hand-off: if the active team does not hold the ball, it is a turnover. */
const procAfterPass = (ctx: Ctx): StepResult => {
  const { state } = ctx;
  const c = carrier(state);
  if (!c || c.side !== state.active) turnover(ctx, 'pass or hand-off not caught');
  return 'done';
};

// ---------------------------------------------------------------------------
// Passing

const procPass = (ctx: Ctx, proc: Proc): StepResult => {
  const { state } = ctx;
  const f = state.format;
  const p = player(state, proc['playerId']);
  const target = proc['target'] as Square;
  const from = p.pos!;
  switch (proc.stage) {
    case 'test': {
      const range = passRange(from, target);
      if (!range || state.ball.carrier !== p.id) throw new Error('Illegal pass');
      proc['mod'] = PASS_MODIFIER[range] - markersOf(state, p.side, from).length;
      proc.stage = 'roll';
      return 'wait';
    }
    case 'roll':
    case 'reroll': {
      const natural = ctx.dice.d6();
      const mod = proc['mod'] as number;
      const modified = natural + mod;
      const pa = p.pa ?? 7;
      // VERIFY: fumble on a natural 1 or a modified result below 1.
      const outcome = natural === 1 || modified < 1 ? 'fumble' : natural === 6 || Math.min(6, modified) >= pa ? 'accurate' : 'inaccurate';
      ctx.events.push({ type: 'roll', what: 'pass', playerId: p.id, dice: [natural], target: pa, modifier: mod, success: outcome === 'accurate' });
      if (outcome !== 'accurate' && proc.stage === 'roll') {
        const options = rerollOptions(state, p, 'pass', false);
        if (options.length > 0) {
          proc['outcome'] = outcome;
          proc.stage = 'await';
          state.prompt = { kind: 'reroll', side: p.side, playerId: p.id, roll: 'pass', options };
          return 'wait';
        }
      }
      proc['outcome'] = outcome;
      proc.stage = 'flight';
      return 'wait';
    }
    case 'await': {
      const decision = proc['decision'] as Extract<Action, { type: 'reroll' }>;
      if (decision.source === 'none') {
        proc.stage = 'flight';
        return 'wait';
      }
      useReroll(ctx, p, decision.source);
      proc.stage = 'reroll';
      return 'wait';
    }
    case 'flight': {
      const outcome = proc['outcome'] as string;
      state.ball = { pos: null, carrier: null };
      if (outcome === 'fumble') {
        turnover(ctx, 'fumbled pass');
        state.stack.splice(state.stack.indexOf(proc), 1, { t: 'bounce', stage: 'start', from, kickoff: false });
        return 'wait';
      }
      let landing = target;
      let left = false;
      let lastOnPitch = target;
      if (outcome === 'inaccurate') {
        for (let i = 0; i < 3 && !left; i++) {
          const r = ctx.dice.d8();
          ctx.events.push({ type: 'roll', what: 'scatter', dice: [r] });
          const next = d8Step(landing, r);
          if (!onPitch(f, next)) left = true;
          else lastOnPitch = next;
          landing = next;
        }
      }
      // Interception: the best-placed opponent under the ruler may try.
      const end = left ? lastOnPitch : landing;
      const candidates = onPitchPlayers(state, other(p.side)).filter((q) => hasTackleZone(q) && q.pos && underRuler(from, end, q.pos));
      const interceptMod = (q: Player): number =>
        (outcome === 'accurate' ? -3 : -2) - markersOf(state, q.side, q.pos!).length - (hasSkill(q, 'Stunty') ? 1 : 0);
      candidates.sort((a, b) => a.ag - interceptMod(a) - (b.ag - interceptMod(b)));
      const interceptor = candidates[0];
      if (interceptor) {
        const natural = ctx.dice.d6();
        const ok = agilityPass(natural, interceptMod(interceptor), interceptor.ag);
        ctx.events.push({ type: 'roll', what: 'intercept', playerId: interceptor.id, dice: [natural], target: interceptor.ag, modifier: interceptMod(interceptor), success: ok });
        if (ok) {
          state.ball = { pos: null, carrier: interceptor.id };
          ctx.events.push({ type: 'ball', pos: null, carrier: interceptor.id, note: 'intercepted' });
          turnover(ctx, 'intercepted');
          return 'done';
        }
      }
      const next: Proc = left ? { t: 'throwIn', stage: 'start', last: lastOnPitch } : { t: 'land', stage: 'start', to: landing };
      state.stack.splice(state.stack.indexOf(proc), 1, { t: 'afterPass', stage: 'start' }, next);
      return 'wait';
    }
  }
  throw new Error(`bad pass stage ${proc.stage}`);
};

const procLand = (ctx: Ctx, proc: Proc): StepResult => {
  const to = proc['to'] as Square;
  const occupant = playerAt(ctx.state, to);
  if (!occupant) {
    ctx.state.stack.splice(ctx.state.stack.indexOf(proc), 1, { t: 'bounce', stage: 'start', from: to, kickoff: false });
    ctx.state.ball = { pos: to, carrier: null };
    return 'wait';
  }
  return landBall(ctx, proc, to, 0, false);
};

// ---------------------------------------------------------------------------
// Blocking

const procBlitzBlock = (ctx: Ctx, proc: Proc): StepResult => {
  const { state } = ctx;
  const act = state.activation;
  const p = player(state, proc['playerId']);
  const target = player(state, proc['targetId']);
  if (!act) return 'done';
  if (proc.stage === 'start') {
    if (!p.pos || !target.pos || distance(p.pos, target.pos) !== 1 || target.stance !== 'standing') throw new Error('Blitz target not in reach');
    if (act.maLeft > 0) {
      act.maLeft--;
      proc.stage = 'block';
      return 'wait';
    }
    if (act.rushesLeft <= 0) throw new Error('No movement left to block');
    act.rushesLeft--;
    proc.stage = 'afterRush';
    pushTest(state, p.id, 'rush', 0);
    return 'wait';
  }
  if (proc.stage === 'afterRush') {
    if (!takeResult(state)) {
      // A failed rush to block: falls over in their own square.
      state.activation = null;
      state.stack.splice(state.stack.indexOf(proc), 1, { t: 'fallOver', stage: 'start', playerId: p.id });
      return 'wait';
    }
    proc.stage = 'block';
    return 'wait';
  }
  act.blocked = true;
  state.stack.splice(state.stack.indexOf(proc), 1, { t: 'block', stage: 'roll', attackerId: p.id, targetId: target.id, isBlitz: true });
  return 'wait';
};

const procBlock = (ctx: Ctx, proc: Proc): StepResult => {
  const { state } = ctx;
  const attacker = player(state, proc['attackerId']);
  const target = player(state, proc['targetId']);
  switch (proc.stage) {
    case 'roll':
    case 'reroll': {
      if (proc.stage === 'roll') {
        const { dice, chooser } = blockDiceCount(state, attacker, target);
        state.teams[attacker.side].cheeringBonus = false;
        proc['count'] = dice;
        proc['chooser'] = chooser;
      }
      const faces: BlockFace[] = [];
      for (let i = 0; i < proc['count']; i++) faces.push(ctx.dice.block());
      proc['faces'] = faces;
      ctx.events.push({ type: 'blockDice', playerId: attacker.id, targetId: target.id, dice: faces, chooser: proc['chooser'] });
      if (proc.stage === 'roll') {
        const options: RerollSource[] = [];
        const team = state.teams[attacker.side];
        if (attacker.side === state.active && team.rerollsLeft + team.driveRerolls > 0) options.push('team');
        if (attacker.veteran && !attacker.veteranUsed) options.push('veteran');
        if (options.length > 0 && !blockIsGood(attacker, target, faces, proc['chooser'])) {
          proc.stage = 'awaitReroll';
          state.prompt = { kind: 'blockReroll', side: attacker.side, attackerId: attacker.id, targetId: target.id, options, dice: faces };
          return 'wait';
        }
      }
      proc.stage = 'choose';
      return 'wait';
    }
    case 'awaitReroll': {
      const decision = proc['decision'] as Extract<Action, { type: 'reroll' }>;
      if (decision.source === 'none') {
        proc.stage = 'choose';
        return 'wait';
      }
      useReroll(ctx, attacker, decision.source);
      proc.stage = 'reroll';
      return 'wait';
    }
    case 'choose': {
      const faces = proc['faces'] as BlockFace[];
      if (faces.length === 1) {
        proc['face'] = faces[0];
        proc.stage = 'resolve';
        return 'wait';
      }
      proc.stage = 'awaitChoice';
      state.prompt = { kind: 'blockDie', side: proc['chooser'], attackerId: attacker.id, targetId: target.id, dice: faces };
      return 'wait';
    }
    case 'awaitChoice': {
      const decision = proc['decision'] as Extract<Action, { type: 'blockDie' }>;
      const faces = proc['faces'] as BlockFace[];
      if (decision.index < 0 || decision.index >= faces.length) throw new Error('Bad block die index');
      proc['face'] = faces[decision.index];
      proc.stage = 'resolve';
      return 'wait';
    }
    case 'resolve': {
      let face = proc['face'] as BlockFace;
      if (face === 'stumble') face = hasSkill(target, 'Dodge') && !hasSkill(attacker, 'Tackle') ? 'push' : 'defenderDown';
      proc['attackerDown'] = face === 'attackerDown' || (face === 'bothDown' && !hasSkill(attacker, 'Block'));
      proc['defenderDown'] = face === 'defenderDown' || (face === 'bothDown' && !hasSkill(target, 'Block'));
      if (face === 'push' || face === 'defenderDown') {
        proc['targetFrom'] = target.pos;
        proc.stage = 'afterPush';
        state.stack.push({ t: 'pushChain', stage: 'choose', pusherFrom: attacker.pos, victimId: target.id, moves: [], attackerSide: attacker.side });
        return 'wait';
      }
      proc.stage = 'knockdowns';
      return 'wait';
    }
    case 'afterPush': {
      const vacated = proc['targetFrom'] as Square;
      if (attacker.stance === 'standing' && attacker.location === 'pitch' && !playerAt(state, vacated)) {
        proc.stage = 'awaitFollow';
        state.prompt = { kind: 'followUp', side: attacker.side, playerId: attacker.id, square: vacated };
        return 'wait';
      }
      proc.stage = 'knockdowns';
      return 'wait';
    }
    case 'awaitFollow': {
      const decision = proc['decision'] as Extract<Action, { type: 'followUp' }>;
      if (decision.follow) movePlayer(ctx, attacker, proc['targetFrom'] as Square);
      proc.stage = 'knockdowns';
      return 'wait';
    }
    case 'knockdowns': {
      proc.stage = 'finish';
      // Knock-downs are pushed so the attacker resolves last (the stack is LIFO).
      if (proc['attackerDown'] && attacker.location === 'pitch') {
        state.stack.push({ t: 'knockDown', stage: 'start', playerId: attacker.id, mightyBlow: hasSkill(target, 'MightyBlow') });
      }
      if (proc['defenderDown'] && target.location === 'pitch') {
        state.stack.push({ t: 'knockDown', stage: 'start', playerId: target.id, mightyBlow: hasSkill(attacker, 'MightyBlow') });
      }
      return 'wait';
    }
    case 'finish': {
      checkTouchdown(ctx);
      if (!proc['isBlitz'] && state.activation?.playerId === attacker.id) state.activation = null;
      return 'done';
    }
  }
  throw new Error(`bad block stage ${proc.stage}`);
};

/** Skip the re-roll prompt when the chooser already has an obviously good result. */
function blockIsGood(attacker: Player, target: Player, faces: BlockFace[], chooser: Side): boolean {
  const good = (f: BlockFace): boolean =>
    f === 'defenderDown' || (f === 'stumble' && (!hasSkill(target, 'Dodge') || hasSkill(attacker, 'Tackle')));
  if (chooser === attacker.side) return faces.some(good);
  return faces.every(good);
}

const procPushChain = (ctx: Ctx, proc: Proc): StepResult => {
  const { state } = ctx;
  const f = state.format;
  const moves = proc['moves'] as { id: string; from: Square; to: Square }[];
  const victim = player(state, proc['victimId']);
  const pusherFrom = proc['pusherFrom'] as Square;
  if (proc.stage === 'choose') {
    const all = pushSquares(pusherFrom, victim.pos!);
    const taken = (s: Square): boolean => moves.some((m) => sameSquare(m.to, s));
    const empty = all.filter((s) => onPitch(f, s) && !playerAt(state, s) && !taken(s));
    const crowd = all.filter((s) => !onPitch(f, s));
    const occupied = all.filter((s) => onPitch(f, s) && playerAt(state, s) && !taken(s));
    // VERIFY: empty squares first, then the crowd, then a chain push.
    const options = empty.length ? empty : crowd.length ? crowd : occupied;
    if (options.length === 0) {
      proc.stage = 'execute';
      return 'wait';
    }
    if (options.length === 1) {
      proc['decision'] = { type: 'push', square: options[0] };
      proc.stage = 'chosen';
      return 'wait';
    }
    proc.stage = 'chosen';
    state.prompt = { kind: 'push', side: proc['attackerSide'], playerId: victim.id, squares: options };
    return 'wait';
  }
  if (proc.stage === 'chosen') {
    const decision = proc['decision'] as Extract<Action, { type: 'push' }>;
    const to = decision.square;
    moves.push({ id: victim.id, from: victim.pos!, to });
    delete proc['decision'];
    const occupant = onPitch(f, to) ? playerAt(state, to) : undefined;
    if (occupant && !moves.some((m) => m.id === occupant.id)) {
      proc['pusherFrom'] = victim.pos;
      proc['victimId'] = occupant.id;
      proc.stage = 'choose';
      return 'wait';
    }
    proc.stage = 'execute';
    return 'wait';
  }
  // Execute the chain from the far end back towards the attacker.
  const follow: Proc[] = [];
  const looseBall = ballLoose(state) ? state.ball.pos : null;
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i]!;
    const p = player(state, m.id);
    if (!onPitch(f, m.to)) {
      ctx.events.push({ type: 'push', playerId: p.id, from: m.from, to: null });
      const hadBall = state.ball.carrier === p.id;
      if (p.side === state.active && state.phase === 'turn') turnover(ctx, 'pushed into the crowd');
      p.location = 'reserves';
      p.pos = null;
      injury(ctx, p, false, true);
      if (hadBall) {
        state.ball = { pos: null, carrier: null };
        follow.push({ t: 'throwIn', stage: 'start', last: m.from });
      }
      continue;
    }
    p.pos = m.to;
    ctx.events.push({ type: 'push', playerId: p.id, from: m.from, to: m.to });
    if (looseBall && sameSquare(looseBall, m.to)) follow.push({ t: 'bounce', stage: 'start', from: m.to, kickoff: false });
  }
  // Ball movements resolve after the follow-up and knock-downs: put them under the block step.
  const blockIndex = state.stack.indexOf(proc) - 1;
  state.stack.splice(state.stack.indexOf(proc), 1);
  if (follow.length) state.stack.splice(Math.max(0, blockIndex), 0, ...follow);
  return 'wait';
};

// ---------------------------------------------------------------------------
// Touchdowns

function checkTouchdown(ctx: Ctx): void {
  const { state } = ctx;
  if (state.pendingTouchdown || state.phase !== 'turn') return;
  const c = carrier(state);
  if (!c || !c.pos || c.stance !== 'standing') return;
  if (!isScoringSquare(state.format, c.side, c.pos)) return;
  state.pendingTouchdown = c.side;
  state.teams[c.side].score++;
  ctx.events.push({ type: 'touchdown', side: c.side, playerId: c.id });
  if (c.side !== state.active) state.teams[c.side].skipNextTurn = true;
  state.activation = null;
}

// ---------------------------------------------------------------------------
// Kick-off

const procKickoff = (ctx: Ctx, proc: Proc): StepResult => {
  const { state } = ctx;
  const f = state.format;
  switch (proc.stage) {
    case 'deviate': {
      const target = proc['target'] as Square;
      const d1 = ctx.dice.d6();
      const dist = f.kickDeviation === 'lowestOf2d6' ? Math.min(d1, ctx.dice.d6()) : d1;
      const dir = ctx.dice.d8();
      const d = D8_DIRECTIONS[dir - 1]!;
      const landing = sq(target.x + d[0] * dist, target.y + d[1] * dist);
      ctx.events.push({ type: 'roll', what: 'kick deviation', dice: [dist, dir] });
      proc['landing'] = landing;
      state.touchback = false;
      kickoffEvent(ctx, proc);
      proc.stage = 'land';
      return 'wait';
    }
    case 'land': {
      const landing = proc['landing'] as Square;
      proc.stage = 'afterLanding';
      if (!onPitch(f, landing) || !isKickTarget(f, state.kicking, landing)) {
        state.touchback = true;
        ctx.events.push({ type: 'ball', pos: null, carrier: null, note: 'touchback' });
        return 'wait';
      }
      const occupant = playerAt(state, landing);
      state.ball = { pos: landing, carrier: null };
      if (occupant) state.stack.push({ t: 'catch', stage: 'start', playerId: occupant.id, mod: 0, kickoff: true });
      else state.stack.push({ t: 'bounce', stage: 'start', from: landing, kickoff: true });
      return 'wait';
    }
    case 'afterLanding': {
      if (!state.touchback) {
        proc.stage = 'finish';
        return 'wait';
      }
      const receiving = other(state.kicking);
      const standing = onPitchPlayers(state, receiving).filter((p) => p.stance === 'standing');
      const squares: Square[] = [];
      if (standing.length === 0) {
        for (let x = 0; x < f.length; x++)
          for (let y = 0; y < f.width; y++) {
            const s = sq(x, y);
            if (isSetupArea(f, receiving, s) && !playerAt(state, s)) squares.push(s);
          }
      }
      proc.stage = 'touchbackGiven';
      state.prompt = { kind: 'touchback', side: receiving, playerIds: standing.map((p) => p.id), squares };
      return 'wait';
    }
    case 'touchbackGiven': {
      const decision = proc['decision'] as Action;
      if (decision.type === 'touchbackGive') state.ball = { pos: null, carrier: decision.playerId };
      else if (decision.type === 'touchbackPlace') state.ball = { pos: decision.square, carrier: null };
      ctx.events.push({ type: 'ball', pos: state.ball.pos, carrier: state.ball.carrier, note: 'touchback given' });
      state.touchback = false;
      proc.stage = 'finish';
      return 'wait';
    }
    case 'finish':
      state.phase = 'turn';
      nextTurn(ctx);
      return 'done';
  }
  throw new Error(`bad kickoff stage ${proc.stage}`);
};

const KICKOFF_NAMES: Record<number, string> = {
  2: 'Get the Ref',
  3: 'Time-out',
  4: 'Solid / Alert Defence',
  5: 'High Kick',
  6: 'Cheering Fans',
  7: 'Brilliant Coaching',
  8: 'Changing Weather',
  9: 'Quick Snap',
  10: 'Charge!',
  11: 'Dodgy Snack',
  12: 'Pitch Invasion',
};

/** Kick-off events. Events that need player choices are logged but not yet applied. */
function kickoffEvent(ctx: Ctx, proc: Proc): void {
  const { state } = ctx;
  const f = state.format;
  const r1 = ctx.dice.d6();
  const r2 = ctx.dice.d6();
  const roll = r1 + r2;
  let implemented = true;
  const rollOff = (): { home: number; away: number } => ({ home: ctx.dice.d6(), away: ctx.dice.d6() });
  const losers = (r: { home: number; away: number }): Side[] => (r.home === r.away ? ['home', 'away'] : r.home < r.away ? ['home'] : ['away']);
  const winners = (r: { home: number; away: number }): Side[] => (r.home === r.away ? ['home', 'away'] : r.home > r.away ? ['home'] : ['away']);
  switch (roll) {
    case 3: {
      const delta = state.teams[state.kicking].turn >= f.timeOutFromTurn ? -1 : 1;
      for (const s of ['home', 'away'] as Side[]) state.teams[s].turn = Math.max(0, state.teams[s].turn + delta);
      break;
    }
    case 6:
      for (const s of winners(rollOff())) state.teams[s].cheeringBonus = true;
      break;
    case 7:
      for (const s of winners(rollOff())) state.teams[s].driveRerolls++;
      break;
    case 8: {
      // Weather is always Perfect Conditions in Phase 1, so the ball scatters three times.
      let landing = proc['landing'] as Square;
      for (let i = 0; i < 3; i++) landing = d8Step(landing, ctx.dice.d8());
      proc['landing'] = landing;
      break;
    }
    case 11:
      for (const s of losers(rollOff())) {
        const pool = onPitchPlayers(state, s);
        if (pool.length === 0) continue;
        const victim = pool[ctx.dice.roll(pool.length) - 1]!;
        if (ctx.dice.d6() >= 2) {
          victim.maMod -= 1;
          victim.avMod -= 1;
        } else {
          setLocation(ctx, victim, 'reserves');
        }
      }
      break;
    case 12: {
      // VERIFY: Fan Factor is not modelled yet; both teams count as equal.
      const count = f.injuryTable === 'sevens' ? 1 : Math.ceil(ctx.dice.d6() / 2);
      for (const s of losers(rollOff())) {
        const pool = onPitchPlayers(state, s).filter((p) => p.stance === 'standing');
        for (let i = 0; i < count && pool.length; i++) {
          const victim = pool.splice(ctx.dice.roll(pool.length) - 1, 1)[0]!;
          victim.stance = 'stunned';
        }
      }
      break;
    }
    default:
      implemented = false;
  }
  ctx.events.push({ type: 'kickoffEvent', roll, name: KICKOFF_NAMES[roll] ?? '?', implemented });
}

// ---------------------------------------------------------------------------
// Turns, drives and halves

const procEndTurn = (ctx: Ctx): StepResult => {
  const { state } = ctx;
  const side = state.active;
  for (const p of state.players) {
    if (p.side === side && p.stunnedAtTurnStart && p.stance === 'stunned' && p.location === 'pitch') p.stance = 'prone';
  }
  state.activation = null;
  state.turnover = false;
  if (state.pendingTouchdown) {
    const scorer = state.pendingTouchdown;
    state.pendingTouchdown = null;
    endDrive(ctx);
    if (turnsRemain(state)) startDrive(ctx, scorer);
    else endHalf(ctx);
    return 'done';
  }
  nextTurn(ctx);
  return 'done';
};

const turnsRemain = (state: GameState): boolean =>
  state.teams.home.turn < state.format.turnsPerHalf || state.teams.away.turn < state.format.turnsPerHalf;

function nextTurn(ctx: Ctx): void {
  const { state } = ctx;
  const T = state.format.turnsPerHalf;
  let candidate = other(state.active);
  for (let i = 0; i < 4; i++) {
    const team = state.teams[candidate];
    if (team.turn < T) {
      if (team.skipNextTurn) {
        team.skipNextTurn = false;
        team.turn++;
        ctx.events.push({ type: 'info', text: `${candidate} skips a turn celebrating` });
      } else {
        startTurn(ctx, candidate);
        return;
      }
    }
    candidate = other(candidate);
  }
  endDrive(ctx);
  endHalf(ctx);
}

function startTurn(ctx: Ctx, side: Side): void {
  const { state } = ctx;
  const team = state.teams[side];
  state.active = side;
  team.turn++;
  team.blitzUsed = false;
  team.passUsed = false;
  team.handoffUsed = false;
  team.secureUsed = false;
  for (const p of state.players) {
    if (p.side !== side) continue;
    p.activated = false;
    p.dodgeSkillUsed = false;
    p.breakTackleUsed = false;
    p.stunnedAtTurnStart = p.location === 'pitch' && p.stance === 'stunned';
  }
  ctx.events.push({ type: 'turnStart', side, turn: team.turn, half: state.half });
}

function endDrive(ctx: Ctx): void {
  const { state } = ctx;
  for (const p of state.players) {
    p.maMod = 0;
    p.avMod = 0;
    if (p.location === 'ko') {
      const r = ctx.dice.d6();
      ctx.events.push({ type: 'roll', what: 'KO recovery', playerId: p.id, dice: [r], target: 4, success: r >= 4 });
      if (r >= 4) p.location = 'reserves';
    }
  }
  state.teams.home.driveRerolls = 0;
  state.teams.away.driveRerolls = 0;
  state.teams.home.cheeringBonus = false;
  state.teams.away.cheeringBonus = false;
}

function startDrive(ctx: Ctx, kicking: Side): void {
  const { state } = ctx;
  for (const p of state.players) {
    if (p.location === 'pitch') {
      p.location = 'reserves';
      p.pos = null;
    }
    p.stance = 'standing';
  }
  state.ball = { pos: null, carrier: null };
  state.kicking = kicking;
  state.setupSide = kicking;
  state.phase = 'setup';
  state.activation = null;
  ctx.events.push({ type: 'driveStart', kicking });
}

function endHalf(ctx: Ctx): void {
  const { state } = ctx;
  ctx.events.push({ type: 'halfEnd', half: state.half });
  if (state.half >= state.format.halves) {
    state.phase = 'gameOver';
    state.stack = [];
    ctx.events.push({ type: 'gameOver', home: state.teams.home.score, away: state.teams.away.score });
    return;
  }
  state.half++;
  for (const s of ['home', 'away'] as Side[]) {
    const t = state.teams[s];
    t.turn = 0;
    t.rerollsLeft = t.rerolls;
    t.skipNextTurn = false;
  }
  const kicking = state.firstReceiver;
  state.active = kicking;
  startDrive(ctx, kicking);
}

// ---------------------------------------------------------------------------

const PROCS: Record<string, (ctx: Ctx, proc: Proc) => StepResult> = {
  test: procTest,
  standUp: procStandUp,
  moveStep: procMoveStep,
  fallOver: procFallOver,
  knockDown: procKnockDown,
  bounce: procBounce,
  catch: procCatch,
  throwIn: procThrowIn,
  afterPass: procAfterPass,
  pass: procPass,
  land: procLand,
  blitzBlock: procBlitzBlock,
  block: procBlock,
  pushChain: procPushChain,
  kickoff: procKickoff,
  endTurn: procEndTurn,
};
