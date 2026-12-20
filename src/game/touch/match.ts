import {
  actingSide,
  botView,
  legalActions,
  sameSquare,
  playerAt,
  type Action,
  type GameState,
  type Replay,
  type Square,
} from '../../engine/index.ts';
import { gptV6 } from '../../bots/gpt/v4/index.ts';
import { Session } from '../session.ts';
import { CLEAR, boardClick, type UiState } from '../controls.ts';

export type Team = 'human' | 'orc';
export type Saved = { replay: Replay; checkpoints: number[]; ui: UiState; aim: Square | null; throwing: boolean };
export const equal = (a: Action | undefined, b: Action | undefined) => JSON.stringify(a) === JSON.stringify(b);
export const human = (s: GameState) => s.phase !== 'gameOver' && actingSide(s) === 'home';
export const ready = (s: GameState) => s.phase !== 'gameOver' && !human(s);

export function createMatch(home: Team, seed: number, manual = false) {
  const replay: Replay = {
    version: 1,
    format: 'sevens',
    home,
    away: home === 'human' ? 'orc' : 'human',
    seed,
    labels: { home: 'You', away: 'gpt_v6' },
    actions: [],
  };
  const match = new Match({ replay, checkpoints: [], ui: { ...CLEAR }, aim: null, throwing: false });
  while (ready(match.state)) match.botStep();
  if (!manual && match.state.phase === 'setup') {
    match.act([{ type: 'setupAuto' }]);
    while (ready(match.state) && match.session.live.phase !== 'turn') match.botStep();
  }
  return match;
}

export class Match {
  session: Session;
  checkpoints: number[];
  ui: UiState;
  aim: Square | null;
  throwing: boolean;
  opponent = gptV6(0);
  get state() {
    return this.session.live;
  }
  get legal() {
    return legalActions(this.state);
  }
  get mine() {
    return human(this.state);
  }
  get selected() {
    return this.state.activation?.playerId ?? this.ui.selected;
  }
  constructor(saved: Saved) {
    this.session = new Session(saved.replay);
    this.checkpoints = saved.checkpoints;
    this.ui = saved.ui;
    this.aim = saved.aim;
    this.throwing = saved.throwing;
    // Recover the opponent's current plan from visible decisions after a reload.
    // Earlier completed activations cannot affect the next plan.
    const live = this.state;
    if (live.activation && live.active === 'away') {
      let i = this.session.cursor;
      while (i > 0 && this.session.states[i]!.activation) i--;
      for (; i < this.session.cursor; i++) {
        const s = this.session.states[i]!;
        if (ready(s)) this.opponent.decide(botView(s), legalActions(s));
      }
    }
  }
  save(): Saved {
    return {
      replay: this.session.replay,
      ui: this.ui,
      aim: this.aim,
      throwing: this.throwing,
      checkpoints: this.checkpoints,
    };
  }
  clear() {
    this.ui = { ...CLEAR };
    this.aim = null;
    this.throwing = false;
  }
  botStep() {
    if (!ready(this.state)) return;
    const legal = this.legal;
    const action = this.opponent.decide(botView(this.state), legal);
    if (!legal.some((a) => equal(a, action))) throw Error('Opponent chose an unavailable action');
    this.session.apply(action);
    this.checkpoints = [];
    this.clear();
  }
  act(actions: Action[]) {
    if (!this.mine) return;
    const before = this.session.states.length;
    for (const action of actions) {
      if (!this.mine) break;
      const legal = this.legal.find((x) => equal(x, action));
      if (!legal) break;
      this.session.apply(legal);
      if (this.state.prompt || (action.type === 'moveTo' && !this.state.activation)) break;
    }
    if (before === this.session.states.length) return;
    const first = this.session.states[before - 1]!;
    const rolled = this.session.events
      .slice(before)
      .some((es) => es.some((e) => e.type === 'roll' || e.type === 'blockDice'));
    if (
      rolled ||
      !this.mine ||
      this.state.active !== first.active ||
      this.state.half !== first.half ||
      actions[0]?.type === 'endTurn' ||
      first.prompt
    )
      this.checkpoints = [];
    else this.checkpoints.push(before);
    this.clear();
  }
  undo() {
    if (!this.mine) return;
    const target = this.checkpoints.pop();
    if (target) this.session.truncate(target);
    this.clear();
  }
  // When passing, leave empty squares available to walk to until Throw is armed.
  pick(s: Square) {
    let legal = this.legal;
    if (!this.throwing && !playerAt(this.state, s)) legal = legal.filter((a) => a.type !== 'pass');
    return boardClick(this.state, legal, this.ui, s, { confirmRisky: false });
  }
  actions() {
    if (!this.aim) return [];
    return this.pick(this.aim).actions ?? [];
  }
  targetOf(a: Action): Square | null {
    if ('square' in a) return a.square;
    const id =
      a.type === 'activate'
        ? (a.target ?? a.playerId)
        : a.type === 'handoff'
          ? a.targetId
          : a.type === 'touchbackGive'
            ? a.playerId
            : a.type === 'blitzBlock'
              ? this.state.activation?.blitzTarget
              : null;
    return this.state.players.find((p) => p.id === id)?.pos ?? null;
  }
  isAim(s: Square) {
    return !!this.aim && sameSquare(this.aim, s);
  }
}
