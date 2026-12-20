// Ultra-fast board utilities for gemini_v3: lightweight cloning,
// player role valuation, zero-allocation surf detection, and reusable
// scratch BoardIndex grids. Zero behavior change.

import {
  distance,
  hasSkill,
  hasTackleZone,
  onPitch,
  pushSquares,
  type BotView,
  type FormatConfig,
  type Player,
  type Side,
  type Square,
} from '../../engine/index.ts';

export const RUSH_ODDS = 5 / 6;

const DX = [-1, -1, -1, 0, 0, 1, 1, 1] as const;
const DY = [-1, 0, 1, -1, 1, -1, 0, 1] as const;

/** Fast shallow clone of BotView for search (orders of magnitude faster than structuredClone). */
export function cloneBoard(v: BotView): BotView {
  const srcPlayers = v.players;
  const n = srcPlayers.length;
  const players = new Array<Player>(n);
  for (let i = 0; i < n; i++) {
    const p = srcPlayers[i]!;
    players[i] = p.pos ? { ...p, pos: { x: p.pos.x, y: p.pos.y } } : { ...p };
  }
  return {
    ...v,
    teams: {
      home: { ...v.teams.home },
      away: { ...v.teams.away },
    },
    players,
    ball: {
      pos: v.ball.pos ? { x: v.ball.pos.x, y: v.ball.pos.y } : null,
      carrier: v.ball.carrier,
    },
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
 * Exact original addition order preserved for bit-identical IEEE-754 floats.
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

/** Zero-allocation check: can a push from `pusherPos` against `victimPos` surf them off the pitch? */
export function canSurf(board: BotView, pusherPos: Square, victimPos: Square): boolean {
  const f = board.format;
  const cands = pushSquares(pusherPos, victimPos);
  let hasOff = false;
  for (let i = 0; i < cands.length; i++) {
    const s = cands[i]!;
    if (!onPitch(f, s)) {
      hasOff = true;
    }
  }
  if (!hasOff) return false;
  const players = board.players;
  for (let i = 0; i < cands.length; i++) {
    const s = cands[i]!;
    if (!onPitch(f, s)) continue;
    let occ = false;
    for (let j = 0; j < players.length; j++) {
      const p = players[j]!;
      if (p.location === 'pitch' && p.pos && p.pos.x === s.x && p.pos.y === s.y) {
        occ = true;
        break;
      }
    }
    if (!occ) return false;
  }
  return true;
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

function fillBoardIndex(target: BoardIndex, board: BotView, side: Side): BoardIndex {
  const f = board.format;
  const len = f.length;
  const wid = f.width;
  const size = len * wid;
  const them: Side = side === 'home' ? 'away' : 'home';

  if (target.occ.length < size) {
    target.occ = new Array(size);
    target.ourTz = new Uint8Array(size);
    target.theirTz = new Uint8Array(size);
  } else {
    target.occ.fill(undefined, 0, size);
    target.ourTz.fill(0, 0, size);
    target.theirTz.fill(0, 0, size);
  }
  target.ourPitch.length = 0;
  target.theirPitch.length = 0;
  target.f = f;
  target.side = side;
  target.them = them;
  target.carrier = undefined;

  const carrierId = board.ball.carrier;
  const players = board.players;
  const ourTz = target.ourTz;
  const theirTz = target.theirTz;
  const occ = target.occ;

  for (let i = 0; i < players.length; i++) {
    const p = players[i]!;
    if (p.location !== 'pitch' || !p.pos) continue;
    const px = p.pos.x;
    const py = p.pos.y;
    if (p.id === carrierId) target.carrier = p;
    occ[px * wid + py] = p;
    const tz = p.side === side ? ourTz : theirTz;
    if (p.side === side) target.ourPitch.push(p);
    else target.theirPitch.push(p);
    if (hasTackleZone(p)) {
      for (let d = 0; d < 8; d++) {
        const nx = px + DX[d]!;
        const ny = py + DY[d]!;
        if (nx >= 0 && nx < len && ny >= 0 && ny < wid) {
          tz[nx * wid + ny]!++;
        }
      }
    }
  }
  return target;
}

export function indexBoard(board: BotView, side: Side): BoardIndex {
  const f = board.format;
  const size = f.length * f.width;
  const idx: BoardIndex = {
    f,
    side,
    them: side === 'home' ? 'away' : 'home',
    occ: new Array(size),
    ourTz: new Uint8Array(size),
    theirTz: new Uint8Array(size),
    ourPitch: [],
    theirPitch: [],
    carrier: undefined,
  };
  return fillBoardIndex(idx, board, side);
}

// Reusable scratch BoardIndex for synchronous evaluateBoard() calls (zero allocations).
const evalScratch: BoardIndex = {
  f: null as unknown as FormatConfig,
  side: 'home',
  them: 'away',
  occ: [],
  ourTz: new Uint8Array(0),
  theirTz: new Uint8Array(0),
  ourPitch: [],
  theirPitch: [],
  carrier: undefined,
};

export function indexBoardScratch(board: BotView, side: Side): BoardIndex {
  return fillBoardIndex(evalScratch, board, side);
}

/** Find occupant quickly using BoardIndex. */
export function occAt(idx: BoardIndex, s: Square): Player | undefined {
  if (!onPitch(idx.f, s)) return undefined;
  return idx.occ[s.x * idx.f.width + s.y];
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
    if (distance(e.pos, p.pos) === 1 && !isOnSideline(idx.f, e.pos)) {
      if (canSurf({ ...({} as BotView), format: idx.f, players: [...idx.ourPitch, ...idx.theirPitch] }, e.pos, p.pos)) {
        return true;
      }
    }
  }
  return false;
}
