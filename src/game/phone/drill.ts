import {
  HUMAN_SEVENS,
  ORC_SEVENS,
  SEVENS,
  apply,
  legalActions,
  neighbours,
  newGame,
  player,
  sameSquare,
  sq,
  type Action,
  type Square,
} from '../../engine/index.ts';
import { pathPreview } from '../preview.ts';

export const width = SEVENS.width;
const goal = SEVENS.length - SEVENS.endZoneDepth;
export const mid = Math.floor(width / 2);
export const depth = 6;
export const pos = (lane: number, step: number) => sq(goal - depth + step, mid + lane);
export const row = (s: Square) => s.x - goal + depth;
export const col = (s: Square) => s.y - mid;
export const start = pos(0, 0);
export const guards = [pos(0, 3), pos(3, 2), pos(-1, 5)];

function setup(seed: number) {
  const state = newGame({ format: SEVENS, home: HUMAN_SEVENS, away: ORC_SEVENS, seed });
  state.phase = 'turn';
  state.active = 'home';
  state.teams.home.turn = SEVENS.turnsPerHalf;
  state.teams.home.rerollsLeft = 0;
  state.teams.away.turn = SEVENS.turnsPerHalf - 1;
  state.ball = { carrier: 'h3', pos: null };
  [start, ...guards].forEach((at, i) => {
    const p = player(state, i ? 'a' + (i + 3) : 'h3');
    p.location = 'pitch';
    p.pos = at;
    p.stance = 'standing';
  });
  return state;
}

const game = setup(1);
const runner = player(game, 'h3');
export const price = (path: Square[]) => pathPreview(game, runner, path);
export const percent = (path: Square[]) => Math.round(price(path).chance * 100);
export const lanes = [
  [-1, -2, -3, -3, -4, -4],
  [-1, -2, -2, -3, -2, -2],
  [0, 0, 1, 0, 0, 0],
  [1, 1, 1, 1, 2, 2],
  [1, 2, 3, 4, 4, 4],
].map((xs) => xs.map((x, i) => pos(x, i + 1)));

export function next(path: Square[], direction: number): Square | undefined {
  const prev = path.at(-1) ?? start;
  return neighbours(SEVENS, prev).find(
    (s) => s.x === prev.x + 1 && s.y === prev.y + direction && !guards.some((g) => sameSquare(s, g)),
  );
}

export function play(path: Square[], seed: number) {
  let state = setup(seed);
  let scored = false;
  const rolls: string[] = [];
  function take(match: (a: Action) => boolean) {
    const action = legalActions(state).find(match);
    if (!action) throw new Error('Invalid drill path');
    const result = apply(state, action);
    state = result.state;
    for (const e of result.events) {
      if (e.type === 'touchdown') scored = true;
      if (e.type === 'roll' && ['dodge', 'rush'].includes(e.what)) rolls.push(e.what + ' ' + e.dice.join('+'));
      if (e.type === 'reroll') rolls.push('retry');
    }
  }
  take((a) => a.type === 'activate' && a.playerId === runner.id && a.kind === 'move');
  let count = 0;
  for (const target of path) {
    take((a) => a.type === 'moveTo' && sameSquare(a.square, target));
    count++;
    if (state.prompt?.kind === 'reroll') take((a) => a.type === 'reroll' && a.source !== 'none');
    if (scored || state.active !== 'home' || !state.activation) break;
  }
  return { scored, rolls, count };
}
