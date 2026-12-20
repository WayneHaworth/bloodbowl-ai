// Drop-in fast implementation of bot/pathfind.ts `routes()`.
// Preserves exact semantics: layered BFS/relaxation over k = 1..budget,
// exact tie-breaking (strict `>` inside layer, `> best + 1e-9` across layers),
// exact dodge/rush roll ordering, and exact sequenceChance probabilities.
//
// Optimizations (zero behavioral change):
// - Flat integer square indices (x * width + y) instead of "x,y" strings
// - Single-pass markerCount & hasTackle Uint8Arrays instead of per-edge markersOf()
// - Inline 8-direction neighbor loop instead of allocating neighbours() arrays
// - Parent-pointer linked labels instead of cloning path[] at every step
// - Shared global sequenceChance cache keyed by player profile + reroll flags + roll key
// - Returns FastRouteMap indexed by integer sqKey (lazy path materialization!)

import {
  effMa,
  hasSkill,
  hasTackleZone,
  sequenceChance,
  type BotView,
  type Player,
  type RollStep,
  type Square,
} from '../../engine/index.ts';

export interface FastRoute {
  square: Square;
  /** Lazily materialized path (never mutated; use getPath() to read). */
  readonly len: number;
  readonly chance: number;
  readonly dodges: number;
  readonly rushes: number;
  readonly path: Square[];
}

export interface FastRouteOptions {
  maLeft?: number;
  rushesLeft?: number;
  teamRerolls?: number;
}

const DX = [-1, -1, -1, 0, 0, 1, 1, 1] as const;
const DY = [-1, 0, 1, -1, 1, -1, 0, 1] as const;

// Global sequenceChance cache: keyed by player agility/skills/rerolls + roll string.
// Completely pure function of (ag, st, skills, rerollFlags, rolls).
const globalSeqCache = new Map<string, number>();

function playerChanceKey(p: Player, teamRerolls: number): string {
  // Include every player field read by sequenceChance / testPasses / breakTackleBonus / rerollOptions.
  return `${p.ag}|${p.st}|${+hasSkill(p, 'Dodge')}|${+hasSkill(p, 'BreakTackle')}|${+hasSkill(p, 'Stunty')}|${teamRerolls}|${+!p.dodgeSkillUsed}|${+!p.breakTackleUsed}|`;
}

interface Label {
  idx: number;
  x: number;
  y: number;
  len: number;
  parent: Label | null;
  rolls: RollStep[] | null; // null if empty
  rk: string;
  chance: number;
  dodges: number;
  rushes: number;
}

/** Lazy route entry returned by fastRoutes(). */
class LazyRoute implements FastRoute {
  readonly square: Square;
  readonly len: number;
  readonly chance: number;
  readonly dodges: number;
  readonly rushes: number;
  private _label: Label | null;
  private _path: Square[] | null = null;

  constructor(l: Label) {
    this.square = { x: l.x, y: l.y };
    this.len = l.len;
    this.chance = l.chance;
    this.dodges = l.dodges;
    this.rushes = l.rushes;
    this._label = l;
  }

  get path(): Square[] {
    if (this._path !== null) return this._path;
    const l = this._label!;
    const p = new Array<Square>(l.len);
    let cur: Label | null = l;
    for (let i = l.len - 1; i >= 0; i--) {
      p[i] = { x: cur!.x, y: cur!.y };
      cur = cur!.parent;
    }
    this._path = p;
    this._label = null;
    return p;
  }
}

export interface FastRoutes {
  /** Indexed by integer sqKey = x * width + y. Undefined if unreachable. */
  readonly byKey: (FastRoute | undefined)[];
  /** All reachable routes in exact insertion order (matches Map iteration order). */
  readonly list: FastRoute[];
  /** Number of squares in grid (length * width). */
  readonly size: number;
  /** Pitch width (for sqKey). */
  readonly width: number;
}

// Reusable scratch buffers for single-threaded pathfinding (safe because fastRoutes is synchronous).
let scratchSize = 0;
let scratchOcc = new Uint8Array(0);
let scratchMarkers = new Uint8Array(0);
let scratchTackle = new Uint8Array(0);
let scratchOutChance = new Float64Array(0);
let scratchOutSeen = new Uint8Array(0);
let scratchOutSlot = new Int32Array(0);
let scratchNextGen = new Uint32Array(0);
let scratchNextIdx = new Int32Array(0);
let scratchGen = 0;

function ensureScratch(size: number): void {
  if (size <= scratchSize) return;
  scratchSize = size;
  scratchOcc = new Uint8Array(size);
  scratchMarkers = new Uint8Array(size);
  scratchTackle = new Uint8Array(size);
  scratchOutChance = new Float64Array(size);
  scratchOutSeen = new Uint8Array(size);
  scratchOutSlot = new Int32Array(size);
  scratchNextGen = new Uint32Array(size);
  scratchNextIdx = new Int32Array(size);
}

/** Precomputed board marker/occupancy snapshot shared across all players on the same board & side! */
export interface MoveGrid {
  readonly length: number;
  readonly width: number;
  readonly size: number;
  readonly occ: Uint8Array;
  readonly markers: Uint8Array;
  readonly tackle: Uint8Array;
}

export function buildMoveGrid(view: BotView, side: 'home' | 'away'): MoveGrid {
  const f = view.format;
  const len = f.length;
  const wid = f.width;
  const size = len * wid;
  const occ = new Uint8Array(size);
  const markers = new Uint8Array(size);
  const tackle = new Uint8Array(size);

  for (const q of view.players) {
    if (q.location !== 'pitch' || !q.pos) continue;
    const qx = q.pos.x;
    const qy = q.pos.y;
    occ[qx * wid + qy] = 1;
    if (q.side !== side && hasTackleZone(q)) {
      const hasT = hasSkill(q, 'Tackle') ? 1 : 0;
      for (let d = 0; d < 8; d++) {
        const nx = qx + DX[d]!;
        const ny = qy + DY[d]!;
        if (nx >= 0 && nx < len && ny >= 0 && ny < wid) {
          const nk = nx * wid + ny;
          markers[nk]!++;
          if (hasT) tackle[nk] = 1;
        }
      }
    }
  }
  return { length: len, width: wid, size, occ, markers, tackle };
}

/**
 * Compute exact safest routes for player `p`, matching `bot/pathfind.ts:routes()`
 * bit-for-bit in probabilities and tie-breaking.
 */
export function fastRoutes(
  view: BotView,
  p: Player,
  opts: FastRouteOptions = {},
  sharedGrid?: MoveGrid,
): FastRoutes {
  const f = view.format;
  const len = f.length;
  const wid = f.width;
  const size = len * wid;
  const byKey: (FastRoute | undefined)[] = new Array(size);
  const list: FastRoute[] = [];
  if (!p.pos) return { byKey, list, size, width: wid };

  const act = view.activation?.playerId === p.id ? view.activation : null;
  const maLeft = opts.maLeft ?? act?.maLeft ?? effMa(p);
  const rushesLeft = opts.rushesLeft ?? act?.rushesLeft ?? 2;
  const budget = maLeft + rushesLeft;
  const teamRerolls = opts.teamRerolls ?? 0;
  const rerolls = { team: teamRerolls, dodgeSkill: !p.dodgeSkillUsed, breakTackle: !p.breakTackleUsed, veteran: false };
  const stunty = hasSkill(p, 'Stunty');
  const pKeyPrefix = playerChanceKey(p, teamRerolls);

  ensureScratch(size);
  const occ = sharedGrid ? sharedGrid.occ : scratchOcc;
  const markers = sharedGrid ? sharedGrid.markers : scratchMarkers;
  const tackle = sharedGrid ? sharedGrid.tackle : scratchTackle;

  if (!sharedGrid) {
    occ.fill(0, 0, size);
    markers.fill(0, 0, size);
    tackle.fill(0, 0, size);
    for (const q of view.players) {
      if (q.location !== 'pitch' || !q.pos) continue;
      const qx = q.pos.x;
      const qy = q.pos.y;
      if (q.id !== p.id) occ[qx * wid + qy] = 1;
      if (q.side !== p.side && hasTackleZone(q)) {
        const hasT = hasSkill(q, 'Tackle') ? 1 : 0;
        for (let d = 0; d < 8; d++) {
          const nx = qx + DX[d]!;
          const ny = qy + DY[d]!;
          if (nx >= 0 && nx < len && ny >= 0 && ny < wid) {
            const nk = nx * wid + ny;
            markers[nk]!++;
            if (hasT) tackle[nk] = 1;
          }
        }
      }
    }
  }

  const startX = p.pos.x;
  const startY = p.pos.y;
  const startIdx = startX * wid + startY;
  // When using sharedGrid, remember startIdx is occupied in sharedGrid (player `p` itself),
  // which matches bot/pathfind.ts excluding `p.id` from occupied.

  scratchOutSeen.fill(0, 0, size);

  const startLabel: Label = {
    idx: startIdx,
    x: startX,
    y: startY,
    len: 0,
    parent: null,
    rolls: null,
    rk: '',
    chance: 1,
    dodges: 0,
    rushes: 0,
  };
  const startRoute = new LazyRoute(startLabel);
  byKey[startIdx] = startRoute;
  scratchOutSeen[startIdx] = 1;
  scratchOutChance[startIdx] = 1;
  scratchOutSlot[startIdx] = 0;
  list.push(startRoute);

  const priced = new Map<string, number>();
  const price = (rolls: RollStep[], rk: string): number => {
    let c = priced.get(rk);
    if (c !== undefined) return c;
    const gk = pKeyPrefix + rk;
    c = globalSeqCache.get(gk);
    if (c === undefined) {
      c = sequenceChance(p, rolls, rerolls);
      globalSeqCache.set(gk, c);
    }
    priced.set(rk, c);
    return c;
  };

  let layer: Label[] = [startLabel];

  for (let k = 1; k <= budget; k++) {
    const rush = k > maLeft;
    const nextLabels: Label[] = [];
    scratchGen = (scratchGen + 1) | 0;
    if (scratchGen === 0) {
      scratchNextGen.fill(0, 0, size);
      scratchGen = 1;
    }
    const gen = scratchGen;

    for (let li = 0; li < layer.length; li++) {
      const label = layer[li]!;
      const lx = label.x;
      const ly = label.y;
      const lIdx = label.idx;
      const leaving = markers[lIdx]! > 0;
      const tac = leaving && tackle[lIdx] === 1;

      for (let d = 0; d < 8; d++) {
        const nx = lx + DX[d]!;
        const ny = ly + DY[d]!;
        if (nx < 0 || nx >= len || ny < 0 || ny >= wid) continue;
        const nk = nx * wid + ny;
        if (occ[nk] === 1 && nk !== startIdx) continue;

        let rolls = label.rolls;
        let rk = label.rk;
        let chance = label.chance;

        if (rush || leaving) {
          if (rolls === null) {
            rolls = [];
          } else {
            rolls = rolls.slice();
          }
          if (rush) {
            rolls.push({ kind: 'rush', mod: 0 });
            rk += 'r,';
          }
          if (leaving) {
            const mod = stunty ? 0 : -markers[nk]!;
            rolls.push({ kind: 'dodge', mod, tackleNegated: tac });
            rk += tac ? `d${mod}t,` : `d${mod},`;
          }
          chance = price(rolls, rk);
        }

        if (scratchNextGen[nk] === gen) {
          const oldSlot = scratchNextIdx[nk]!;
          if (nextLabels[oldSlot]!.chance >= chance) continue;
          nextLabels[oldSlot] = {
            idx: nk,
            x: nx,
            y: ny,
            len: k,
            parent: label,
            rolls,
            rk,
            chance,
            dodges: label.dodges + (leaving ? 1 : 0),
            rushes: label.rushes + (rush ? 1 : 0),
          };
        } else {
          scratchNextGen[nk] = gen;
          scratchNextIdx[nk] = nextLabels.length;
          nextLabels.push({
            idx: nk,
            x: nx,
            y: ny,
            len: k,
            parent: label,
            rolls,
            rk,
            chance,
            dodges: label.dodges + (leaving ? 1 : 0),
            rushes: label.rushes + (rush ? 1 : 0),
          });
        }
      }
    }

    for (let ni = 0; ni < nextLabels.length; ni++) {
      const lbl = nextLabels[ni]!;
      const nk = lbl.idx;
      if (scratchOutSeen[nk] === 0) {
        scratchOutSeen[nk] = 1;
        scratchOutChance[nk] = lbl.chance;
        scratchOutSlot[nk] = list.length;
        const r = new LazyRoute(lbl);
        byKey[nk] = r;
        list.push(r);
      } else if (lbl.chance > scratchOutChance[nk]! + 1e-9) {
        scratchOutChance[nk] = lbl.chance;
        const r = new LazyRoute(lbl);
        byKey[nk] = r;
        list[scratchOutSlot[nk]!] = r;
      }
    }
    layer = nextLabels;
  }

  return { byKey, list, size, width: wid };
}

/** Fast wrapper returning the exact same Map<string, Route> shape for prepareEval(). */
export function fastRoutesAsStringMap(fr: FastRoutes): Map<string, FastRoute> {
  const m = new Map<string, FastRoute>();
  for (let i = 0; i < fr.list.length; i++) {
    const r = fr.list[i]!;
    m.set(`${r.square.x},${r.square.y}`, r);
  }
  return m;
}
