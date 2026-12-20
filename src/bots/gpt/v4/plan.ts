import { canHitAfterAssist } from './support.ts';
import { runFirst } from './finish.ts';
import {
  ballSquare,
  blockOdds,
  carrier,
  distance,
  effMa,
  hasSkill,
  hasTackleZone,
  isMarked,
  markersOf,
  movementLeft,
  onPitch,
  onPitchPlayers,
  other,
  rushAllowance,
  pushSquares,
  rerollsFor,
  sequenceChance,
  type Action,
  type ActionKind,
  type BotView,
  type Player,
  type Square,
} from '../../../engine/index.ts';
import { clearance } from '../clear.ts';
import { findFinish } from '../attack.ts';
import { edge, remaining, runner } from '../coach.ts';
import { explore, hitChance, path, type Pitch, type Route } from '../routes.ts';

export interface Plan {
  start: Action;
  moves: Square[];
  finish?: Action | undefined;
  why: string;
  priority: boolean;
  push?: { id: string; square: Square };
}

// One coordinator ranks activations, then replans after the real rolls.
export function plan(v: BotView, legal: readonly Action[], pitch: Pitch, support = false, combinations = false): Plan {
  const us = v.active,
    team = v.teams[us];
  const last = team.turn >= v.format.turnsPerHalf;
  const mates = onPitchPlayers(v, us);
  const foes = onPitchPlayers(v, other(us));
  const c = carrier(v),
    ball = ballSquare(v);
  let choice: Plan = { start: legal.find((a) => a.type === 'endTurn')!, moves: [], why: 'End turn', priority: false };
  if (!ball) return choice;
  let high = 0;
  const offer = (value: number, p: Player, r: Route, kind: ActionKind, why: string, priority = false, q?: Player) => {
    if (!(value > high)) return;
    const start = legal.find(
      (a) =>
        a.type === 'activate' &&
        a.playerId === p.id &&
        a.kind === kind &&
        ((kind !== 'block' && kind !== 'blitz') || a.target === q?.id),
    );
    if (!start) return;
    const finish: Action | undefined =
      kind === 'blitz'
        ? { type: 'blitzBlock' }
        : kind === 'handoff'
          ? { type: 'handoff', targetId: q!.id }
          : kind === 'pass'
            ? { type: 'pass', square: q!.pos! }
            : undefined;
    high = value;
    choice = { start, moves: path(r), finish, why: p.name + ' · ' + why, priority };
  };
  const routes = new Map<Player, Route[]>();
  for (const p of mates) if (!p.activated && p.stance !== 'stunned') routes.set(p, explore(v, pitch, p));
  const toGo = (s: Square) => remaining(v, us, s);
  const theirBall = c && c.side !== us;
  const attack = !theirBall && (c || toGo(ball) >= v.format.length * 0.38);
  const shot = !theirBall && findFinish(v, routes);
  if (!theirBall) {
    const hit = clearance(v, pitch, routes, shot ? shot.chance : 0, combinations && shot ? shot : undefined);
    if (hit) {
      offer(510, hit.p, hit.route, hit.kind, 'Clear a scoring lane', true, hit.q);
      if (hit.pushTo) choice.push = { id: hit.q.id, square: hit.pushTo };
      if (high) return choice;
    }
  }
  const threshold = last ? 0 : team.turn + 1 >= v.format.turnsPerHalf ? 0.12 : 0.29;
  if (c?.side === us) {
    const option = runFirst(v, pitch, routes, Math.max(threshold, (shot ? shot.chance : 0) + 0.03));
    if (option) {
      offer(505, option.player, option.route, 'move', 'Break coverage before the throw', true);
      if (high) return choice;
    }
  }
  if (shot && (last || shot.chance > threshold)) {
    offer(
      500,
      shot.player,
      shot.route,
      shot.kind,
      `${shot.kind} to score (${Math.round(shot.chance * 100)}%)`,
      true,
      shot.target,
    );
    if (high) return choice;
  }
  const possible = [...routes].filter(([, rs]) => rs.some((r) => r.ball));
  const open = mates.filter((p) => p !== c && hasTackleZone(p) && toGo(p.pos!) <= effMa(p) + 1 && !isMarked(v, p));
  const protect = c?.side === us;
  // Explicitly price the opponent's immediate scoring options. Spending
  // multiple players on the same threat has diminishing returns.
  const threats = new Map<Player, number>();
  if (theirBall || !c) {
    for (const q of foes) {
      if (q === c || !hasTackleZone(q)) continue;
      const short = remaining(v, q.side, q.pos!) - effMa(q);
      if (short > rushAllowance(q)) continue;
      const count = markersOf(v, q.side, q.pos!).length;
      const grade =
        (c && remaining(v, c.side, ball) <= effMa(c) + rushAllowance(c) ? 26 : 84) -
        11 * Math.max(0, short) +
        runner(q);
      threats.set(q, (c ? 1 : 0.43) * grade * (count === 0 ? 1 : count === 1 ? 0.67 : 0.025));
    }
  }
  // V5 keeps one receiver free for a recovery when we have spare bodies.
  // The runner can still cover, sack, or get directly onto the ball.
  const counter = support && !last && !protect && mates.length > threats.size + 2;
  const outletReady = counter && open.length === 1 ? open[0] : undefined;
  const needAssist = support && theirBall && !markersOf(v, c.side, ball).length;
  const freeBall = !c && !markersOf(v, us, ball).length;
  const inRange = (q: Player, s: Square) => distance(q.pos!, s) - movementLeft(q);
  const nearest = (s: Square) =>
    Math.min(v.format.length, ...foes.filter((q) => q.stance !== 'stunned').map((q) => inRange(q, s)));
  const dir = us === 'home' ? 1 : -1;

  for (const [p, rs] of possible) {
    const res = rerollsFor(v, p);
    const passing = hasSkill(p, 'Pass');
    for (const r of rs) {
      if (!r.ball) continue;
      const s = r.at,
        goal = toGo(s);
      const marks = markersOf(v, us, s).length;
      const gap = nearest(s);
      const cover = mates.filter((q) => q !== p && hasTackleZone(q) && distance(s, q.pos!) <= 2).length;
      const safety =
        Math.min(2, gap) * 1.6 -
        (gap <= 0 ? 4 : 0) -
        marks * 10 -
        (edge(v, s) === 0 ? 5 : 0) +
        Math.min(3, cover) * 1.5;
      const gain = toGo(ball) - goal;
      const run = gain * 2.5 + (goal <= effMa(p) ? 14 : goal <= effMa(p) + rushAllowance(p) ? 8 : 0);
      const launch = !last && passing && goal > effMa(p) ? Math.min(4, edge(v, s)) + (gap >= 1 ? 3 : 0) : 0;
      const val = launch + 44 + safety + run + (passing ? 4 : 0) + (hasSkill(p, 'Block') ? 2 : 0);
      const rank = (chance: number) => (val + 27) * chance - 27 - 0.03 * r.steps;
      if (r.steps || p.stance === 'prone')
        offer(rank(r.chance), p, r, 'move', c ? 'Advance the ball' : 'Collect and carry', true);
      if (
        !c &&
        distance(s, ball) === 0 &&
        legal.some((a) => a.type === 'activate' && a.playerId === p.id && a.kind === 'secure')
      ) {
        const safe = sequenceChance(p, [...r.rolls.slice(0, -1), { kind: 'secure', mod: 0 }], res);
        offer(rank(safe), p, r, 'secure', 'Secure possession', true);
      }
    }
  }

  for (const [p, rs] of routes) {
    const start = rs.find((r) => !r.steps)!;
    if (p === c) continue;
    if (p.stance === 'prone') offer(32, p, start, 'move', 'Get up');
    const reserved = possible.length === 1 && possible[0]![0] === p;
    const marked = isMarked(v, p);
    // Send receivers into separate lanes. The value of a lane is measured
    // from the end zone and never enters the carrier's progress score.
    const outlet =
      attack &&
      !last &&
      !marked &&
      !reserved &&
      open.length < Math.max(2, mates.length - 2) &&
      !open.includes(p) &&
      (!freeBall || !hasSkill(p, 'SureHands'));
    const scratch = { ...p, stance: 'standing' as const };
    const board = { ...v, players: v.players.map((q) => (q === p ? scratch : q)) };
    for (const r of rs) {
      if (r.ball) continue;
      const s = r.at;
      const d = distance(s, ball);
      const enemies = markersOf(v, us, s);
      const friends = markersOf(v, other(us), s).filter((q) => q !== p);
      const sideline = edge(v, s) === 0;
      scratch.pos = s;
      if (outlet && !enemies.length && r.chance === 1 && r.steps && toGo(s) <= effMa(p) + rushAllowance(p)) {
        const separation = Math.min(5, ...open.map((q) => distance(s, q.pos!)));
        const rating = 65 + runner(p) - toGo(s) * 1.3 + separation * 1.6 - (sideline ? 6 : 0);
        offer(rating, p, r, 'move', 'Run a receiving lane');
      }
      if (
        counter &&
        !open.length &&
        !reserved &&
        !marked &&
        !enemies.length &&
        r.steps &&
        r.chance === 1 &&
        toGo(s) <= effMa(p) + 1 &&
        d <= effMa(p) + 1
      ) {
        const quality = runner(p) - d * 1.4 - (sideline ? 8 : 0) - Math.max(0, toGo(s) - effMa(p)) * 4;
        offer(32 + quality, p, r, 'move', 'Stay open for the counterattack');
      }
      if (!reserved && threats.size && r.steps && r.chance === 1) {
        let denial = 0;
        for (const q of enemies) {
          const urgency = threats.get(q);
          if (urgency)
            denial +=
              urgency +
              (hasSkill(p, 'Tackle') && hasSkill(q, 'Dodge') ? 4 : 0) -
              5 * (s.x - q.pos!.x) * dir -
              2 * Math.abs(s.y - q.pos!.y);
        }
        if (denial)
          offer(denial - 0.3 * r.steps - (sideline ? 6 : 0) - effMa(p) * 0.6, p, r, 'move', 'Cover the receiver');
      }
      for (const q of enemies) {
        const normal = !r.steps && p.stance === 'standing';
        if (!normal && (team.blitzUsed || (r.chance < 0.45 && q !== c))) continue;
        const arrive = normal ? 1 : hitChance(v, p, r);
        if (!arrive) continue;
        const o = blockOdds(board, scratch, q);
        const risk = o.attackerDown + o.bothDown;
        const knock = o.defenderDown;
        const surf = edge(v, q.pos!) === 0 && pushSquares(s, q.pos!).every((x) => !onPitch(v.format, x));
        const target = q === c;
        const close = distance(q.pos!, ball);
        const removesMarker = close === 1 && !theirBall;
        // Removing a potential scorer can secure a full turn to recover.
        const threatBonus = support ? 77 : 49;
        const impact =
          (support && !protect ? 37 : 25) +
          (threats.has(q) ? threatBonus : 0) +
          (target ? 85 : removesMarker ? 35 : 0) +
          (surf ? 32 : 0) +
          Math.max(0, 6 - close) * 1.6 +
          (hasSkill(p, 'MightyBlow') ? 5 : 0);
        const reward =
          (knock + (surf ? o.pushed : 0)) * impact +
          (target ? 14 : 3) +
          (normal ? 3 : -r.steps * 0.18) +
          (removesMarker ? 10 : 0);
        const penalty = target ? 18 : 30 + routes.size * 3;
        let value = arrive * (reward - penalty * risk) - (1 - arrive) * penalty;
        if (!target && !surf && !removesMarker) {
          value -= (1 - arrive + risk) * 28 + (protect ? 4 : 0);
        }
        if (!normal && !surf) {
          if (!target && !removesMarker) value -= (1 - arrive) * 55 + 5;
          if (target && arrive < 1) value -= (1 - arrive) * 50;
        }
        offer(
          value,
          p,
          r,
          normal ? 'block' : 'blitz',
          (target ? 'Sack ' : 'Hit ') + q.name,
          target || removesMarker,
          q,
        );
      }
      if (p === outletReady && d > 1) continue;
      if (!r.steps || reserved || (protect && open.includes(p)) || r.chance < 0.4) continue;
      const sideRisk = sideline ? 7 : 0;
      const assist = enemies.some((q) => markersOf(v, q.side, q.pos!).some((t) => t !== p && !t.activated && t !== c));
      const help = assist && enemies.length === 1 ? (support ? 27 : 17) : 0;
      let value: number;
      if (protect) {
        const dx = (s.x - ball.x) * dir;
        const screen = d === 1 && s.y !== ball.y && dx !== 0 ? 9 : d === 2 && dx > 0 ? 6 : 0;
        value = 12 - d * 1.7 + Math.min(3, dx) + screen - enemies.length * 4 + help;
      } else {
        const front = (ball.x - s.x) * dir;
        const pressure = d === 1 ? (theirBall ? 27 : 15) : 0;
        const tie = enemies.filter((q) => !isMarked(v, q)).length;
        value =
          19 -
          d * 2.6 +
          pressure +
          Math.min(2, front) * 1.2 +
          tie * 4 -
          enemies.length * 2 +
          help -
          friends.length * 1.1;
        // Prefer to mark with a helper and keep the better hitter free.
        if (
          needAssist &&
          d === 1 &&
          enemies.length === 1 &&
          r.chance === 1 &&
          canHitAfterAssist(v, routes, p, s, ball)
        ) {
          value += hasSkill(p, 'Block') ? 40 : 45;
        }
        if (d === 1 && theirBall && enemies.length === 1 && [...routes].some(([m]) => m !== p && hasSkill(m, 'Block')))
          value += 18;
      }
      value -= sideRisk + r.steps * 0.05;
      if (marked && p.stance === 'prone') value += 3;
      if (r.chance < 1 && d > 1) continue;
      if (r.chance < 1) value = value * r.chance - (1 - r.chance) * (32 + routes.size * 4) - 12;
      offer(value, p, r, 'move', protect ? 'Screen the carrier' : 'Pressure the ball');
    }
  }
  return choice;
}
