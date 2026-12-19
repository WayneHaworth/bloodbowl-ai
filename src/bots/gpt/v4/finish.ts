import {
  distance,
  isScoringSquare,
  markersOf,
  player,
  rerollsFor,
  sequenceChance,
  type BotView,
  type Player,
  type Square,
} from '../../../engine/index.ts';
import { findFinish } from '../attack.ts';
import { remaining } from '../coach.ts';
import { explore, path, type Pitch, type Route } from '../routes.ts';

// If the receiver must dodge anyway, can they break coverage before the catch?
// Reprice the throw with the original target square vacated, and debit team
// rerolls spent by the runner before giving the distributor a budget.
export function runFirst(v: BotView, pitch: Pitch, routes: Map<Player, Route[]>, floor: number) {
  const us = v.active,
    team = v.teams[us];
  if (team.passUsed || floor > 0.68 || !v.ball.carrier) return;
  const distributor = player(v, v.ball.carrier);
  if (!routes.has(distributor)) return;
  const budget = team.rerollsLeft + team.driveRerolls;
  let top = floor;
  let pick: { player: Player; route: Route; chance: number } | undefined;
  for (const [q, rs] of routes) {
    if (q === distributor) continue;
    const goals = rs
      .filter((r) => r.steps > 0 && r.chance > top && isScoringSquare(v.format, us, r.at))
      .sort((a, b) => b.chance - a.chance || distance(a.at, distributor.pos!) - distance(b.at, distributor.pos!));
    if (!goals.length) continue;
    const receiver: Player = { ...q, stance: 'standing', activated: true, pos: goals[0]!.at };
    const b = { ...v, players: v.players.map((t) => (t === q ? receiver : t)) };

    for (const r of goals.slice(0, 3)) {
      receiver.pos = r.at;
      const delivery = new Map([[distributor, explore(b, pitch, distributor)]]);
      let total = 0,
        previous = 0;
      for (let spent = 0; spent <= budget; spent++) {
        const success = sequenceChance(q, r.rolls, { ...rerollsFor(v, q), team: spent });
        const mass = success - previous;
        previous = success;
        if (mass <= 0) break;
        const board = { ...b, teams: { ...v.teams, [us]: { ...team, driveRerolls: 0, rerollsLeft: budget - spent } } };
        const finish = findFinish(board, delivery);
        if (finish?.target === receiver) total += mass * finish.chance;
        if (total + r.chance - success <= top || success >= r.chance) break;
      }
      if (total > top) {
        top = total;
        pick = { player: q, route: r, chance: total };
      }
    }
  }
  return pick;
}

// After a blitz, the real push, follow-up and bounce are known. Use only
// the live activation's remaining movement. Avoid gambling away a safe pickup
// by a team-mate unless this player can finish now.
export function recover(v: BotView, pitch: Pitch): Square[] {
  const act = v.activation!;
  const p = player(v, act.playerId);
  if (!act.blocked || (!v.ball.pos && v.ball.carrier !== p.id) || !p.pos) return [];
  let high = 0,
    chosen: Route | undefined;
  const last = v.teams[p.side].turn >= v.format.turnsPerHalf;
  for (const r of explore(v, pitch, p)) {
    if (!r.steps || !r.ball) continue;
    const goal = remaining(v, p.side, r.at);
    const value =
      goal === 0
        ? 100 * r.chance
        : r.chance >= 0.8 && v.ball.pos && !last
          ? r.chance * 16 - goal * 0.25 - markersOf(v, p.side, r.at).length * 3
          : 0;
    if (value > high) {
      chosen = r;
      high = value;
    }
  }
  return chosen ? path(chosen) : [];
}
