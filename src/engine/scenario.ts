// Test helper: build a mid-turn position directly, without playing a drive.
// Lives outside the engine API; only tests import it.

import { HUMAN_SEVENS, ORC_SEVENS } from './rosters.ts';
import { SEVENS, type FormatConfig } from './format.ts';
import { newGame } from './game.ts';
import { sq, type Side } from './pitch.ts';
import type { GameState, Player, SkillName } from './types.ts';

export interface Placement {
  id: string;
  x: number;
  y: number;
  stance?: Player['stance'];
  skills?: SkillName[];
  st?: number;
  ag?: number;
  ma?: number;
  av?: number;
}

/**
 * Home attacks towards high x, away towards low x. Players not listed stay in
 * reserves. Home is the active team on turn 1 unless `active` says otherwise.
 */
export function scenario(opts: {
  home: Placement[];
  away: Placement[];
  ball?: { carrier: string } | { x: number; y: number };
  active?: Side;
  format?: FormatConfig;
  rerolls?: number;
}): GameState {
  const state = newGame({ format: opts.format ?? SEVENS, home: HUMAN_SEVENS, away: ORC_SEVENS, seed: 1 });
  state.phase = 'turn';
  state.active = opts.active ?? 'home';
  state.kicking = 'away';
  state.firstReceiver = 'home';
  for (const side of ['home', 'away'] as const) {
    const t = state.teams[side];
    t.turn = 1;
    t.rerolls = opts.rerolls ?? 0;
    t.rerollsLeft = opts.rerolls ?? 0;
  }
  for (const pl of [...opts.home, ...opts.away]) {
    const p = state.players.find((q) => q.id === pl.id);
    if (!p) throw new Error(`No player ${pl.id}`);
    p.location = 'pitch';
    p.pos = sq(pl.x, pl.y);
    p.stance = pl.stance ?? 'standing';
    if (pl.skills) p.skills = pl.skills;
    if (pl.st !== undefined) p.st = pl.st;
    if (pl.ag !== undefined) p.ag = pl.ag;
    if (pl.ma !== undefined) p.ma = pl.ma;
    if (pl.av !== undefined) p.av = pl.av;
    // Scenarios use plain players: undo the Sevens Veteran and its MA penalty.
    if (p.veteran && pl.ma === undefined) p.ma += 1;
    p.veteran = false;
  }
  if (opts.ball && 'carrier' in opts.ball) state.ball = { pos: null, carrier: opts.ball.carrier };
  else if (opts.ball) state.ball = { pos: sq(opts.ball.x, opts.ball.y), carrier: null };
  return state;
}
