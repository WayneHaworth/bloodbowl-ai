import {
  catchMod,
  distance,
  interceptionRisk,
  isScoringSquare,
  passOdds,
  passRange,
  rerollsFor,
  sequenceChance,
  type BotView,
  type Player,
  type RollStep,
  type Square,
} from '../../engine/index.ts';
import type { Route } from './routes.ts';

export interface Finish {
  kind: 'move' | 'pass' | 'handoff';
  target: Player | undefined;
  route: Route;
  player: Player;
  chance: number;
}

// P(success and exactly k team re-rolls consumed) is the difference of the
// cumulative success chances with budgets k and k-1. This lets the thrower,
// catch and run share a scarce re-roll instead of each assuming it is theirs.
function distribution(limit: number, cumulative: (n: number) => number): number[] {
  const mass: number[] = [];
  let last = 0;
  for (let k = 0; k <= limit; k++) {
    const p = cumulative(k);
    mass.push(p - last);
    last = p;
    if (p >= 1 || (k && mass[k] === 0)) break;
  }
  return mass;
}

export function findFinish(v: BotView, routes: Map<Player, Route[]>): Finish | undefined {
  const team = v.teams[v.active],
    budget = team.rerollsLeft + team.driveRerolls;
  let top: Finish | undefined;
  const goal = (s: Square) => isScoringSquare(v.format, v.active, s);
  const outlets = [];
  for (const p of v.players) {
    if (p.side !== v.active || !p.pos || p.stance !== 'standing' || p.location !== 'pitch') continue;
    const paths = goal(p.pos) ? [null] : routes.get(p)?.filter((r) => !r.ball && goal(r.at));
    if (!paths?.length) continue;
    const reach = Array<number>(budget + 1).fill(0);
    for (const path of paths) {
      const tests: RollStep[] = [{ kind: 'catch', mod: catchMod(v, p, p.pos, 0) }, ...(path?.rolls ?? [])];
      for (let k = 0; k <= budget; k++)
        reach[k] = Math.max(reach[k]!, sequenceChance(p, tests, { ...rerollsFor(v, p), team: k }));
    }
    outlets.push({ p, at: p.pos, reach });
  }
  for (const [p, paths] of routes)
    for (const r of paths) {
      if (!r.ball || r.chance <= (top?.chance ?? 0)) continue;
      if (goal(r.at)) {
        top = { kind: 'move', player: p, route: r, target: undefined, chance: r.chance };
        if (top.chance === 1) return top;
      }
    }
  for (const [p, paths] of routes) {
    const resources = rerollsFor(v, p);
    for (const r of paths) {
      if (!r.ball || r.chance <= (top?.chance ?? 0) || goal(r.at)) continue;
      let walk: number[] | undefined;
      for (const { p: q, at, reach } of outlets) {
        if (p === q || r.chance * reach[budget]! <= (top?.chance ?? 0)) continue;
        const give = !team.handoffUsed && distance(r.at, at) === 1;
        if (!give && (team.passUsed || !passRange(r.at, at))) continue;
        walk ??= distribution(budget, (k) => sequenceChance(p, r.rolls, { ...resources, team: k }));
        const throwMass = give
          ? [1]
          : distribution(
              budget,
              (k) =>
                passOdds(v, p, r.at, at, {
                  ...resources,
                  team: k,
                  veteran: resources.veteran && v.ball.carrier === p.id,
                }).accurate,
            );
        const safe = give ? 1 : 1 - interceptionRisk(v, p.side, r.at, at, true);
        let chance = 0;
        for (let i = 0; i < walk.length; i++)
          for (let j = 0; j < throwMass.length && i + j <= budget; j++)
            chance += safe * walk[i]! * throwMass[j]! * reach[budget - i - j]!;
        if (chance > (top?.chance ?? 0) + 1e-9)
          top = { kind: give ? 'handoff' : 'pass', player: p, target: q, route: r, chance };
      }
    }
  }
  return top;
}
