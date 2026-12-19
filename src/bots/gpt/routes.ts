import {
  blitzCost,
  dodgeMod,
  effMa,
  hasSkill,
  hasTackleZone,
  movementLeft,
  neighbours,
  pickupMod,
  rerollsFor,
  rushAllowance,
  sequenceChance,
  sq,
  standCost,
  type BotView,
  type FormatConfig,
  type Player,
  type RollStep,
  type Square,
} from '../../engine/index.ts';

export interface Route {
  at: Square;
  prev: Route | null;
  steps: number;
  rolls: readonly RollStep[];
  chance: number;
  ball: boolean;
}

export function path(r: Route): Square[] {
  const out: Square[] = [];
  while (r.prev) {
    out.push(r.at);
    r = r.prev;
  }
  return out.reverse();
}

export class Pitch {
  width: number;
  cells: Square[] = [];
  edges: number[][] = [];
  constructor(f: FormatConfig) {
    this.width = f.width;
    for (let x = 0; x < f.length; x++)
      for (let y = 0; y < f.width; y++) {
        const s = sq(x, y);
        this.cells.push(s);
        this.edges.push(neighbours(f, s).map((n) => this.index(n)));
      }
  }
  index(s: Square) {
    return s.x * this.width + s.y;
  }
}

const rush: RollStep = { kind: 'rush', mod: 0 };
export function hitChance(v: BotView, p: Player, r: Route) {
  const ma = movementLeft(p);
  if (r.steps + blitzCost > ma + rushAllowance(p)) return 0;
  return r.steps + blitzCost <= ma ? r.chance : sequenceChance(p, [...r.rolls, rush], rerollsFor(v, p));
}

// Layered by distance. A less safe arrival can still matter if it gets there
// earlier. Retain separate frontiers before and after crossing the loose ball.
export function explore(v: BotView, board: Pitch, p: Player): Route[] {
  const a = v.activation?.playerId === p.id ? v.activation : null;
  const ma = a?.maLeft ?? movementLeft(p);
  const budget = ma + (a?.rushesLeft ?? rushAllowance(p));
  const res = rerollsFor(v, p);
  const n = board.cells.length;
  const blocked = new Uint8Array(n);
  const marked = new Uint8Array(n);
  const tackle = new Uint8Array(n);
  for (const q of v.players) {
    if (!q.pos || q.location !== 'pitch' || q === p) continue;
    const i = board.index(q.pos);
    blocked[i] = 1;
    if (q.side !== p.side && hasTackleZone(q)) {
      for (const j of board.edges[i]!) {
        marked[j] = 1;
        if (hasSkill(q, 'Tackle')) tackle[j] = 1;
      }
    }
  }
  const loose = v.ball.pos ? board.index(v.ball.pos) : -1;
  const best: (Route | undefined)[] = new Array(n * 2);
  const rolls: RollStep[] = p.stance === 'prone' && effMa(p) < standCost(p) ? [{ kind: 'standup', mod: 0 }] : [];
  const start: Route = {
    at: p.pos!,
    steps: 0,
    prev: null,
    rolls,
    chance: sequenceChance(p, rolls, res),
    ball: v.ball.carrier === p.id,
  };
  const origin = board.index(start.at) + (start.ball ? n : 0);
  best[origin] = start;
  let layer = [origin];
  const mods: number[] = [];
  // Many different paths have the same tests. Intern extensions by prefix
  // and by the few varying inputs to a step. The cache lives for one search.
  type Price = Pick<Route, 'chance' | 'rolls'>;
  const prices = new Map<readonly RollStep[], Map<number, Price>>();
  for (let steps = 1; steps <= budget && layer.length; steps++) {
    const next: number[] = [];
    // Snapshot this layer before relaxing, to keep all paths at equal depth.
    const frontier = layer.map((k) => best[k]!);
    for (const prev of frontier) {
      const i = board.index(prev.at);
      if (prev.chance < 0.025) continue;
      for (const j of board.edges[i]!) {
        if (blocked[j]) continue;
        const pickup = j === loose && !prev.ball;
        const ball = pickup || prev.ball;
        const k = ball ? j + n : j;
        const old = best[k];
        if (old && old.chance >= prev.chance - 1e-10) continue;
        const at = board.cells[j]!;
        let rolls = prev.rolls;
        let chance = prev.chance;
        if (steps > ma || marked[i] || pickup) {
          let options = prices.get(rolls);
          if (!options) prices.set(rolls, (options = new Map()));
          const mod = marked[i] ? (mods[j] ??= dodgeMod(v, p, at)) : 0;
          const code = mod * 16 + marked[i]! * 8 + tackle[i]! * 4 + Number(steps > ma) * 2 + Number(pickup);
          let price = options.get(code);
          if (!price) {
            const tests = [...rolls];
            if (steps > ma) tests.push(rush);
            if (marked[i]) tests.push({ kind: 'dodge', mod, tackleNegated: !!tackle[i] });
            if (pickup) tests.push({ kind: 'pickup', mod: pickupMod(v, p, at) });
            price = { chance: sequenceChance(p, tests, res), rolls: tests };
            options.set(code, price);
          }
          chance = price.chance;
          rolls = price.rolls;
        }
        if (old && old.chance >= chance - 1e-10) continue;
        best[k] = { at, prev, steps, rolls, chance, ball };
        if (old?.steps !== steps) next.push(k);
      }
    }
    layer = next;
  }
  return best.filter((r): r is Route => !!r);
}
