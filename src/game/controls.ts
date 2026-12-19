// Human input. Everything offered here comes from legalActions(), so the
// viewer can never offer a move the engine would refuse, and new rules appear
// in the interface without viewer changes beyond a label.

import {
  markersOf,
  neighbours,
  playerAt,
  sameSquare,
  type Action,
  type ActionKind,
  type GameState,
  type Square,
} from '../engine/index.ts';
import type { Highlight } from './board.ts';
import { faceName, who } from './log.ts';

export interface UiState {
  selected: string | null;
  targeting: 'block' | 'blitz' | null;
}

export interface Button {
  label: string;
  run: () => void;
  tone?: 'primary' | 'quiet';
}

export interface Model {
  hint: string;
  buttons: Button[];
  highlights: Highlight[];
  /** Player ids in the dugout panel that can be tapped (setup). */
  pickable: string[];
}

export interface Handlers {
  act: (actions: Action[]) => void;
  setUi: (ui: UiState) => void;
}

const KIND_LABEL: Record<ActionKind, string> = {
  move: 'Move',
  block: 'Block',
  blitz: 'Blitz',
  pass: 'Pass',
  handoff: 'Hand-off',
  secure: 'Secure the ball',
};

const ofType = <T extends Action['type']>(legal: readonly Action[], type: T): Extract<Action, { type: T }>[] =>
  legal.filter((a): a is Extract<Action, { type: T }> => a.type === type);

export function buildModel(state: GameState, legal: readonly Action[], ui: UiState, h: Handlers): Model {
  const one = (a: Action): (() => void) => () => h.act([a]);
  const model: Model = { hint: '', buttons: [], highlights: [], pickable: [] };
  const p = state.prompt;

  if (p) {
    switch (p.kind) {
      case 'reroll':
      case 'blockReroll': {
        const team = state.teams[p.side];
        model.hint =
          p.kind === 'reroll'
            ? `${who(state, p.playerId)} failed a ${p.roll} roll. Re-roll?`
            : `Block dice: ${p.dice.map(faceName).join(', ')}. Re-roll?`;
        for (const a of ofType(legal, 'reroll')) {
          const label =
            a.source === 'team' ? `Team re-roll (${team.rerollsLeft + team.driveRerolls} left)` : a.source === 'none' ? 'No re-roll' : a.source === 'skill' ? 'Use skill' : 'Use Veteran';
          model.buttons.push({ label, run: one(a), tone: a.source === 'none' ? 'quiet' : 'primary' });
        }
        return model;
      }
      case 'blockDie':
        model.hint = `${who(state, p.attackerId)} blocks ${who(state, p.targetId)}. Choose a die.`;
        for (const a of ofType(legal, 'blockDie')) model.buttons.push({ label: faceName(p.dice[a.index]!), run: one(a), tone: 'primary' });
        return model;
      case 'push':
        model.hint = `Choose where to push ${who(state, p.playerId)}. Off the pitch is the crowd.`;
        for (const a of ofType(legal, 'push')) model.highlights.push({ square: a.square, kind: 'push' });
        return model;
      case 'followUp':
        model.hint = `Follow up with ${who(state, p.playerId)}?`;
        for (const a of ofType(legal, 'followUp')) model.buttons.push({ label: a.follow ? 'Follow up' : 'Stay put', run: one(a), tone: a.follow ? 'primary' : 'quiet' });
        return model;
      case 'touchback':
        model.hint = 'Touchback: tap a player to give them the ball.';
        for (const a of ofType(legal, 'touchbackGive')) {
          const pos = state.players.find((q) => q.id === a.playerId)?.pos;
          if (pos) model.highlights.push({ square: pos, kind: 'target' });
        }
        for (const a of ofType(legal, 'touchbackPlace')) model.highlights.push({ square: a.square, kind: 'place' });
        return model;
    }
  }

  if (state.phase === 'setup') {
    model.hint = 'Set up: tap a player, then a square in your half. Or take the default formation.';
    const auto = legal.find((a) => a.type === 'setupAuto');
    if (auto) model.buttons.push({ label: 'Default formation', run: one(auto), tone: 'primary' });
    const done = legal.find((a) => a.type === 'setupDone');
    if (done) model.buttons.push({ label: 'Done', run: one(done), tone: 'primary' });
    model.pickable = state.players.filter((q) => q.side === state.setupSide && q.location === 'reserves').map((q) => q.id);
    if (ui.selected) {
      for (const a of ofType(legal, 'setupPlace')) if (a.playerId === ui.selected) model.highlights.push({ square: a.square, kind: 'place' });
      const remove = ofType(legal, 'setupRemove').find((a) => a.playerId === ui.selected);
      if (remove) model.buttons.push({ label: 'Back to reserves', run: () => { h.act([remove]); h.setUi({ selected: null, targeting: null }); }, tone: 'quiet' });
    }
    return model;
  }

  if (state.phase === 'kickoff') {
    model.hint = 'Kick-off: tap where to aim. It will deviate.';
    for (const a of ofType(legal, 'kick')) model.highlights.push({ square: a.square, kind: 'kick' });
    return model;
  }

  const endTurn = legal.find((a) => a.type === 'endTurn');
  const act = state.activation;
  if (act) {
    const me = state.players.find((q) => q.id === act.playerId)!;
    model.hint = `${who(state, me.id)} (${KIND_LABEL[act.kind]}): ${act.maLeft} moves${act.rushesLeft ? ` + ${act.rushesLeft} rushes` : ''} left.`;
    const steps = ofType(legal, 'moveTo');
    if (steps.length && me.pos) {
      for (const r of reachableSquares(state, me.pos, act.maLeft + act.rushesLeft)) {
        const adjacent = steps.some((s) => sameSquare(s.square, r));
        model.highlights.push({ square: r, kind: adjacent ? 'path' : 'move' });
      }
    }
    const blitz = legal.find((a) => a.type === 'blitzBlock');
    if (blitz && act.blitzTarget) {
      const t = state.players.find((q) => q.id === act.blitzTarget)?.pos;
      if (t) model.highlights.push({ square: t, kind: 'target' });
      model.buttons.push({ label: 'Block', run: one(blitz), tone: 'primary' });
    }
    for (const a of ofType(legal, 'pass')) model.highlights.push({ square: a.square, kind: 'pass' });
    for (const a of ofType(legal, 'handoff')) {
      const t = state.players.find((q) => q.id === a.targetId)?.pos;
      if (t) model.highlights.push({ square: t, kind: 'pass' });
    }
    const end = legal.find((a) => a.type === 'endActivation');
    if (end) model.buttons.push({ label: 'End action', run: one(end) });
    if (endTurn) model.buttons.push({ label: 'End turn', run: one(endTurn), tone: 'quiet' });
    return model;
  }

  const activations = ofType(legal, 'activate');
  model.hint = 'Your turn: tap a player.';
  if (ui.selected) {
    const mine = activations.filter((a) => a.playerId === ui.selected);
    if (ui.targeting) {
      model.hint = `${KIND_LABEL[ui.targeting]}: tap the target.`;
      for (const a of mine) {
        if (a.kind !== ui.targeting || !a.target) continue;
        const t = state.players.find((q) => q.id === a.target)?.pos;
        if (t) model.highlights.push({ square: t, kind: 'target' });
      }
      model.buttons.push({ label: 'Cancel', run: () => h.setUi({ selected: ui.selected, targeting: null }), tone: 'quiet' });
    } else {
      model.hint = `${who(state, ui.selected)}: choose an action.`;
      const kinds = [...new Set(mine.map((a) => a.kind))];
      for (const kind of kinds) {
        const options = mine.filter((a) => a.kind === kind);
        const needsTarget = kind === 'block' || kind === 'blitz';
        model.buttons.push({
          label: KIND_LABEL[kind],
          tone: 'primary',
          run: () => {
            if (needsTarget && options.length > 1) h.setUi({ selected: ui.selected, targeting: kind });
            else h.act([options[0]!]);
          },
        });
      }
    }
  }
  if (endTurn) model.buttons.push({ label: 'End turn', run: one(endTurn), tone: 'quiet' });
  return model;
}

/** What a tap on the board does: a list of actions to play, a new UI state, or nothing. */
export function boardClick(state: GameState, legal: readonly Action[], ui: UiState, s: Square): { actions?: Action[]; ui?: UiState } {
  const at = playerAt(state, s);
  const find = (pred: (a: Action) => boolean): Action | undefined => legal.find(pred);
  const p = state.prompt;
  if (p) {
    const a = find((x) => (x.type === 'push' || x.type === 'touchbackPlace') && sameSquare(x.square, s)) ?? (at ? find((x) => x.type === 'touchbackGive' && x.playerId === at.id) : undefined);
    return a ? { actions: [a] } : {};
  }
  if (state.phase === 'kickoff') {
    const a = find((x) => x.type === 'kick' && sameSquare(x.square, s));
    return a ? { actions: [a] } : {};
  }
  if (state.phase === 'setup') {
    if (at && at.side === state.setupSide) return { ui: { selected: ui.selected === at.id ? null : at.id, targeting: null } };
    if (ui.selected) {
      const a = find((x) => x.type === 'setupPlace' && x.playerId === ui.selected && sameSquare(x.square, s));
      if (a) return { actions: [a], ui: { selected: null, targeting: null } };
    }
    return {};
  }
  const act = state.activation;
  if (act) {
    const direct =
      find((x) => (x.type === 'moveTo' || x.type === 'pass') && sameSquare(x.square, s)) ??
      (at && at.id === act.blitzTarget ? find((x) => x.type === 'blitzBlock') : undefined) ??
      (at ? find((x) => x.type === 'handoff' && x.targetId === at.id) : undefined);
    if (direct) return { actions: [direct] };
    const me = state.players.find((q) => q.id === act.playerId);
    if (me?.pos && legal.some((x) => x.type === 'moveTo')) {
      const path = bestPath(state, me.pos, s, act.maLeft + act.rushesLeft);
      if (path) return { actions: path.map((square) => ({ type: 'moveTo', square }) as Action) };
    }
    return {};
  }
  if (ui.targeting && ui.selected && at) {
    const a = find((x) => x.type === 'activate' && x.playerId === ui.selected && x.kind === ui.targeting && x.target === at.id);
    if (a) return { actions: [a], ui: { selected: null, targeting: null } };
  }
  if (at && legal.some((x) => x.type === 'activate' && x.playerId === at.id)) {
    return { ui: { selected: ui.selected === at.id ? null : at.id, targeting: null } };
  }
  return { ui: { selected: null, targeting: null } };
}

// ---------------------------------------------------------------------------
// Paths for tap-to-move: fewest dodges first, then fewest steps.

function reachableSquares(state: GameState, from: Square, budget: number): Square[] {
  const seen = new Set([`${from.x},${from.y}`]);
  const out: Square[] = [];
  let frontier = [from];
  for (let i = 0; i < budget; i++) {
    const next: Square[] = [];
    for (const s of frontier) {
      for (const n of neighbours(state.format, s)) {
        const k = `${n.x},${n.y}`;
        if (seen.has(k) || playerAt(state, n)) continue;
        seen.add(k);
        out.push(n);
        next.push(n);
      }
    }
    frontier = next;
  }
  return out;
}

function bestPath(state: GameState, from: Square, to: Square, budget: number): Square[] | null {
  const mover = playerAt(state, from);
  if (!mover || playerAt(state, to)) return null;
  // Layer k holds, for each square, the fewest dodges to reach it in exactly k steps.
  type Node = { dodges: number; prev: string | null };
  const layers: Map<string, Node>[] = [new Map([[`${from.x},${from.y}`, { dodges: 0, prev: null }]])];
  const parse = (k: string): Square => {
    const [x, y] = k.split(',').map(Number) as [number, number];
    return { x, y };
  };
  for (let k = 1; k <= budget; k++) {
    const layer = new Map<string, Node>();
    for (const [key, node] of layers[k - 1]!) {
      const s = parse(key);
      const dodge = markersOf(state, mover.side, s).length > 0 ? 1 : 0;
      for (const n of neighbours(state.format, s)) {
        if (playerAt(state, n)) continue;
        const nk = `${n.x},${n.y}`;
        const cost = node.dodges + dodge;
        const old = layer.get(nk);
        if (!old || cost < old.dodges) layer.set(nk, { dodges: cost, prev: key });
      }
    }
    layers.push(layer);
  }
  const target = `${to.x},${to.y}`;
  let bestK = -1;
  let bestCost = Infinity;
  layers.forEach((layer, k) => {
    const node = layer.get(target);
    if (node && k > 0 && node.dodges * 100 + k < bestCost) {
      bestCost = node.dodges * 100 + k;
      bestK = k;
    }
  });
  if (bestK < 0) return null;
  const path: Square[] = [];
  let key: string | null = target;
  for (let k = bestK; k > 0 && key; k--) {
    path.unshift(parse(key));
    key = layers[k]!.get(key)!.prev;
  }
  return path;
}
