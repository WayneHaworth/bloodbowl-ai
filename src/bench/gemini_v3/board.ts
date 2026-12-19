// Ultra-fast board utilities for the Gemini AI: lightweight cloning,
// player role valuation, push/surf detection, and progress helpers.

import {
  distance,
  hasSkill,
  hasTackleZone,
  neighbours,
  onPitch,
  pushSquares,
  type BotView,
  type FormatConfig,
  type Player,
  type Side,
  type Square,
} from '../../engine/index.ts';

export const RUSH_ODDS = 5 / 6;

/** Fast shallow clone of BotView for search (orders of magnitude faster than structuredClone). */
export function cloneBoard(v: BotView): BotView {
  return {
    ...v,
    teams: {
      home: { ...v.teams.home },
      away: { ...v.teams.away },
    },
    players: v.players.map((p) => (p.pos ? { ...p, pos: { x: p.pos.x, y: p.pos.y } } : { ...p })),
    ball: {
      pos: v.ball.pos ? { x: v.ball.pos.x, y: v.ball.pos.y } : null,
      carrier: v.ball.carrier,
    },
    // Search never mutates format, stack, or prompt.
  };
}

export function sqKey(f: FormatConfig, s: Square): number {
  return s.x * f.width + s.y;
}

export function forwardDir(side: Side): number {
  return side === 'home' ? 1 : -1;
}

export function progressOf(f: FormatConfig, side: Side, s: Square): number {
  return side === 'home' ? s.x : f.length - 1 - s.x;
}

export function distToEndZone(f: FormatConfig, side: Side, s: Square): number {
  return Math.max(0, f.length - f.endZoneDepth - progressOf(f, side, s));
}

export function isOnSideline(f: FormatConfig, s: Square): boolean {
  return s.y === 0 || s.y === f.width - 1;
}

export function isNearSideline(f: FormatConfig, s: Square): boolean {
  return s.y <= 1 || s.y >= f.width - 2;
}

/**
 * Relative importance of a player (normalized so an average lineman ~ 1.0).
 * Used for both material evaluation and prioritizing blitz/block/injury targets.
 */
export function playerValue(p: Player): number {
  let v = 0.65;
  v += (p.st - 3) * 0.25;
  v += (p.ma - 5) * 0.055;
  v += (3 - p.ag) * 0.14;
  v += (p.av - 9) * 0.06;
  if (hasSkill(p, 'Block')) v += 0.22;
  if (hasSkill(p, 'Dodge')) v += 0.18;
  if (hasSkill(p, 'Guard')) v += 0.24;
  if (hasSkill(p, 'MightyBlow')) v += 0.16;
  if (hasSkill(p, 'Tackle')) v += 0.12;
  if (hasSkill(p, 'SureHands')) v += 0.15;
  if (hasSkill(p, 'Catch')) v += 0.08;
  if (hasSkill(p, 'Pass')) v += 0.06;
  if (hasSkill(p, 'BreakTackle')) v += 0.07;
  if (hasSkill(p, 'ThickSkull')) v += 0.04;
  if (p.veteran && !p.veteranUsed) v += 0.08;
  return Math.max(0.45, v);
}

/** Can a push from `pusherPos` against a player at `victimPos` surf them off the pitch? */
export function canSurf(board: BotView, pusherPos: Square, victimPos: Square): boolean {
  const cands = pushSquares(pusherPos, victimPos);
  const off = cands.filter((s) => !onPitch(board.format, s));
  if (off.length === 0) return false;
  // Engine allows surfing only when no empty on-pitch push square exists (unless ALL candidates are off-pitch).
  const occupied = new Set<number>();
  for (const p of board.players) {
    if (p.location === 'pitch' && p.pos) occupied.add(sqKey(board.format, p.pos));
  }
  const hasEmptyOnPitch = cands.some((s) => onPitch(board.format, s) && !occupied.has(sqKey(board.format, s)));
  return !hasEmptyOnPitch;
}

/** Fast board lookup snapshot for evaluation and candidate generation. */
export interface BoardIndex {
  f: FormatConfig;
  side: Side;
  them: Side;
  occ: (Player | undefined)[];
  ourTz: Uint8Array;
  theirTz: Uint8Array;
  ourPitch: Player[];
  theirPitch: Player[];
  carrier: Player | undefined;
}

export function indexBoard(board: BotView, side: Side): BoardIndex {
  const f = board.format;
  const them: Side = side === 'home' ? 'away' : 'home';
  const size = f.length * f.width;
  const occ: (Player | undefined)[] = new Array(size);
  const ourTz = new Uint8Array(size);
  const theirTz = new Uint8Array(size);
  const ourPitch: Player[] = [];
  const theirPitch: Player[] = [];
  let carrier: Player | undefined;

  for (const p of board.players) {
    if (p.location !== 'pitch' || !p.pos) continue;
    if (p.id === board.ball.carrier) carrier = p;
    occ[sqKey(f, p.pos)] = p;
    const tz = p.side === side ? ourTz : theirTz;
    if (p.side === side) ourPitch.push(p);
    else theirPitch.push(p);
    if (hasTackleZone(p)) {
      for (const n of neighbours(f, p.pos)) {
        tz[sqKey(f, n)]!++;
      }
    }
  }
  return { f, side, them, occ, ourTz, theirTz, ourPitch, theirPitch, carrier };
}

/** Find occupant quickly using BoardIndex. */
export function occAt(idx: BoardIndex, s: Square): Player | undefined {
  if (!onPitch(idx.f, s)) return undefined;
  return idx.occ[sqKey(idx.f, s)];
}

/** Distance helper (Chebyshev). */
export function cheb(a: Square, b: Square): number {
  return distance(a, b);
}

/** True if `p` is standing on the sideline next to at least one standing opponent who could surf them. */
export function isSurfExposed(idx: BoardIndex, p: Player): boolean {
  if (!p.pos || p.stance !== 'standing') return false;
  if (!isOnSideline(idx.f, p.pos)) return false;
  const enemies = p.side === idx.side ? idx.theirPitch : idx.ourPitch;
  for (const e of enemies) {
    if (!e.pos || e.stance !== 'standing') continue;
    // Standing opponent already on the inside adjacent square can surf directly.
    if (distance(e.pos, p.pos) === 1 && !isOnSideline(idx.f, e.pos)) {
      if (canSurf({ ...({} as BotView), format: idx.f, players: [...idx.ourPitch, ...idx.theirPitch] }, e.pos, p.pos)) {
        return true;
      }
    }
  }
  return false;
}
