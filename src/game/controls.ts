// Human input. Everything offered here comes from legalActions(), so the
// viewer can never offer a move the engine would refuse, and new rules appear
// in the interface without viewer changes beyond a label.

import {
  playerAt,
  sameSquare,
  type Action,
  type ActionKind,
  type GameState,
  type Square,
} from '../engine/index.ts';
import type { Highlight } from './board.ts';
import { FACE_HELP, faceName, who } from './log.ts';
import { movePreview } from './preview.ts';

export interface UiState {
  selected: string | null;
  targeting: 'block' | 'blitz' | null;
  /** A move that needs dice, waiting for a second tap ("x,y"). */
  armed?: string | null;
  /** End turn pressed with players still to act: waiting for a second press. */
  confirmEnd?: boolean;
}

export const CLEAR: UiState = { selected: null, targeting: null };

export interface Button {
  label: string;
  run: () => void;
  tone?: 'primary' | 'quiet' | 'amber' | 'suggested';
  /** A short line under the label. */
  sub?: string;
  /** An icon name from icons.ts. */
  icon?: string;
  title?: string;
  /** The action this button plays, so a coach suggestion can mark it. */
  action?: Action;
}

/** Viewer settings that change what a tap does. */
export interface ClickOptions {
  /** Ask for a second tap before a move that needs dice. */
  confirmRisky: boolean;
}

const ICON: Record<ActionKind, string> = { move: 'move', block: 'block', blitz: 'blitz', pass: 'pass', handoff: 'handoff', secure: 'secure' };
const KIND_HELP: Record<ActionKind, string> = {
  move: 'Walk up to the player\'s movement allowance. Up to two extra squares need a 2+ rush each.',
  block: 'Hit an opponent next to you. The player does not move.',
  blitz: 'Move, then block once on the way. One blitz per turn.',
  pass: 'Move, then throw the ball. One pass per turn.',
  handoff: 'Move, then give the ball to a team-mate next to you. One hand-off per turn.',
  secure: 'Move onto the loose ball and secure it on a 2+.',
};

/** Players who could still act this turn (for the end-turn check). */
export function stillToAct(legal: readonly Action[]): number {
  return new Set(legal.filter((a) => a.type === 'activate').map((a) => (a as Extract<Action, { type: 'activate' }>).playerId)).size;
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
  const endTurnButton = (a: Action): Button => {
    const left = state.activation ? 0 : stillToAct(legal);
    return {
      label: 'End turn',
      icon: 'end',
      tone: 'amber',
      action: a,
      run: () => (left > 0 && !ui.confirmEnd ? h.setUi({ ...ui, confirmEnd: true }) : h.act([a])),
    };
  };
  const model: Model = { hint: '', buttons: [], highlights: [], pickable: [] };
  const p = state.prompt;

  if (p) {
    switch (p.kind) {
      case 'reroll':
      case 'blockReroll': {
        const team = state.teams[p.side];
        model.hint =
          p.kind === 'reroll'
            ? `${who(state, p.playerId)} failed a ${p.roll} roll. Re-roll it? If you don't, the failure stands.`
            : `Block dice: ${p.dice.map(faceName).join(', ')}. Re-roll all the dice, or keep them and pick one.`;
        for (const a of ofType(legal, 'reroll')) {
          const left = team.rerollsLeft + team.driveRerolls;
          const label = a.source === 'team' ? 'Team re-roll' : a.source === 'none' ? (p.kind === 'reroll' ? 'Accept it' : 'Keep dice') : a.source === 'skill' ? 'Use skill' : 'Use Veteran';
          const sub = a.source === 'team' ? `${left} left this half` : a.source === 'skill' ? 'Free' : a.source === 'veteran' ? 'Once a game' : '';
          model.buttons.push({ label, sub, icon: a.source === 'none' ? 'cross' : 'dice', run: one(a), action: a, tone: a.source === 'none' ? 'quiet' : 'primary' });
        }
        return model;
      }
      case 'blockDie':
        model.hint = `${who(state, p.attackerId)} blocks ${who(state, p.targetId)}. ${p.side === state.players.find((q) => q.id === p.attackerId)?.side ? 'You pick the result.' : 'Pick the result.'}`;
        for (const a of ofType(legal, 'blockDie')) {
          const face = p.dice[a.index]!;
          model.buttons.push({ label: faceName(face), sub: FACE_HELP[face] ?? '', run: one(a), action: a, tone: 'primary' });
        }
        return model;
      case 'push':
        model.hint = `Choose where to push ${who(state, p.playerId)}. Off the pitch is the crowd.`;
        for (const a of ofType(legal, 'push')) model.highlights.push({ square: a.square, kind: 'push' });
        return model;
      case 'followUp':
        model.hint = `Follow up with ${who(state, p.playerId)}?`;
        for (const a of ofType(legal, 'followUp'))
          model.buttons.push({ label: a.follow ? 'Follow up' : 'Stay put', sub: a.follow ? 'Step into their old square' : 'Keep your position', run: one(a), action: a, tone: a.follow ? 'primary' : 'quiet' });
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
    const moves = ofType(legal, 'moveTo').length > 0;
    model.hint = `${who(state, me.id)} is on a ${KIND_LABEL[act.kind].toLowerCase()}: ${act.maLeft} square${act.maLeft === 1 ? '' : 's'} left${act.rushesLeft ? `, then ${act.rushesLeft} rush${act.rushesLeft === 1 ? '' : 'es'}` : ''}.${moves ? ' Tap a square to move.' : ''}`;
    const blitz = legal.find((a) => a.type === 'blitzBlock');
    if (blitz && act.blitzTarget) {
      const t = state.players.find((q) => q.id === act.blitzTarget)?.pos;
      if (t) model.highlights.push({ square: t, kind: 'target' });
      model.buttons.push({ label: 'Block', icon: 'block', sub: 'Tap the target too', run: one(blitz), action: blitz, tone: 'primary' });
    }
    for (const a of ofType(legal, 'pass')) model.highlights.push({ square: a.square, kind: 'pass' });
    for (const a of ofType(legal, 'handoff')) {
      const t = state.players.find((q) => q.id === a.targetId)?.pos;
      if (t) model.highlights.push({ square: t, kind: 'pass' });
    }
    const end = legal.find((a) => a.type === 'endActivation');
    if (end) model.buttons.push({ label: 'Done with player', icon: 'check', run: one(end), action: end });
    if (endTurn) model.buttons.push(endTurnButton(endTurn));
    return model;
  }

  const activations = ofType(legal, 'activate');
  model.hint = 'Your turn. Tap one of your players to see what they can do.';
  if (ui.confirmEnd && endTurn) {
    const left = stillToAct(legal);
    model.hint = `${left} player${left === 1 ? ' has' : 's have'} not acted yet. End your turn anyway?`;
    model.buttons.push({ label: 'End turn', icon: 'end', tone: 'amber', run: one(endTurn), action: endTurn });
    model.buttons.push({ label: 'Keep playing', icon: 'cross', tone: 'quiet', run: () => h.setUi({ ...ui, confirmEnd: false }) });
    return model;
  }
  if (ui.selected) {
    const mine = activations.filter((a) => a.playerId === ui.selected);
    if (ui.targeting) {
      model.hint = `${KIND_LABEL[ui.targeting]}: tap the target.`;
      for (const a of mine) {
        if (a.kind !== ui.targeting || !a.target) continue;
        const t = state.players.find((q) => q.id === a.target)?.pos;
        if (t) model.highlights.push({ square: t, kind: 'target' });
      }
      model.buttons.push({ label: 'Cancel', icon: 'cross', run: () => h.setUi({ selected: ui.selected, targeting: null }), tone: 'quiet' });
    } else {
      const canWalk = mine.some((a) => a.kind === 'move');
      model.hint = `${who(state, ui.selected)}: ${canWalk ? 'tap a square to move there, or choose an action.' : 'choose an action.'}`;
      const kinds = [...new Set(mine.map((a) => a.kind))];
      for (const kind of kinds) {
        const options = mine.filter((a) => a.kind === kind);
        const needsTarget = kind === 'block' || kind === 'blitz';
        model.buttons.push({
          label: KIND_LABEL[kind],
          icon: ICON[kind],
          title: KIND_HELP[kind],
          tone: 'primary',
          ...(options.length === 1 || !needsTarget ? { action: options[0]! } : {}),
          run: () => {
            if (needsTarget && options.length > 1) h.setUi({ selected: ui.selected, targeting: kind });
            else h.act([options[0]!]);
          },
        });
      }
    }
  }
  if (endTurn) model.buttons.push(endTurnButton(endTurn));
  return model;
}

/** A walk to `s` for the player: the same safest route the preview draws. */
function walk(state: GameState, playerId: string, s: Square): { actions: Action[]; chance: number } | null {
  const me = state.players.find((q) => q.id === playerId);
  if (!me) return null;
  const mp = movePreview(state, me, s);
  if (!mp) return null;
  return { actions: mp.path.map((square) => ({ type: 'moveTo', square }) as Action), chance: mp.chance };
}

/** What a tap on the board does: a list of actions to play, a new UI state, or nothing. */
export function boardClick(state: GameState, legal: readonly Action[], ui: UiState, s: Square, opts: ClickOptions = { confirmRisky: true }): { actions?: Action[]; ui?: UiState } {
  const sk = `${s.x},${s.y}`;
  // A move that needs dice waits for a second tap on the same square.
  const go = (w: { actions: Action[]; chance: number }, base: UiState): { actions?: Action[]; ui?: UiState } =>
    opts.confirmRisky && w.chance < 0.999 && ui.armed !== sk ? { ui: { ...base, armed: sk } } : { actions: w.actions, ui: { ...base, armed: null } };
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
      find((x) => x.type === 'pass' && sameSquare(x.square, s)) ??
      (at && at.id === act.blitzTarget ? find((x) => x.type === 'blitzBlock') : undefined) ??
      (at ? find((x) => x.type === 'handoff' && x.targetId === at.id) : undefined);
    if (direct) return { actions: [direct], ui: { ...ui, armed: null } };
    if (!at && legal.some((x) => x.type === 'moveTo')) {
      const w = walk(state, act.playerId, s);
      if (w) return go(w, ui);
    }
    return { ui: { ...ui, armed: null } };
  }
  if (ui.targeting && ui.selected && at) {
    const a = find((x) => x.type === 'activate' && x.playerId === ui.selected && x.kind === ui.targeting && x.target === at.id);
    if (a) return { actions: [a], ui: { selected: null, targeting: null } };
  }
  if (at && legal.some((x) => x.type === 'activate' && x.playerId === at.id)) {
    return { ui: { selected: ui.selected === at.id ? null : at.id, targeting: null } };
  }
  // Tap a player, then an empty square: start a Move and walk there in one go.
  if (!at && ui.selected && !ui.targeting) {
    const activate = find((x) => x.type === 'activate' && x.playerId === ui.selected && x.kind === 'move');
    const w = activate ? walk(state, ui.selected, s) : null;
    if (activate && w) {
      const out = go({ actions: [activate, ...w.actions], chance: w.chance }, ui);
      return out.actions ? { actions: out.actions, ui: { ...CLEAR } } : out;
    }
  }
  return { ui: { ...CLEAR } };
}
