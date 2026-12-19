import {
  ballSquare,
  blockDiceCount,
  blockOutcome,
  blockValue,
  carrier,
  distance,
  effMa,
  hasSkill,
  isLineOfScrimmage,
  isScoringSquare,
  lineOfScrimmageX,
  markersOf,
  onPitch,
  onPitchPlayers,
  other,
  player,
  wideZoneIndex,
  type Action,
  type BotView,
  type Player,
  type Side,
  type Square,
} from '../../engine/index.ts';

export function best<T>(items: readonly T[], rate: (item: T) => number): T {
  let top: T = items[0]!;
  let value = -Infinity;
  for (const item of items) {
    const x = rate(item);
    if (x > value) {
      value = x;
      top = item;
    }
  }
  return top;
}

export function remaining(v: BotView, side: Side, s: Square): number {
  const f = v.format;
  return Math.max(0, (side === 'home' ? f.length - 1 - s.x : s.x) - f.endZoneDepth + 1);
}
export function edge(v: BotView, s: Square) {
  return Math.min(s.y, v.format.width - 1 - s.y);
}
const arm = (p: Player) => +hasSkill(p, 'SureHands') * 4 + +hasSkill(p, 'Pass') * 2 - p.ag - (p.pa ?? 8) * 0.3;
export const runner = (p: Player) =>
  effMa(p) - 0.6 * p.ag + +hasSkill(p, 'Catch') + 0.6 * +hasSkill(p, 'Dodge') + 0.5 * +hasSkill(p, 'Block');

// Keep a retriever behind the front. Spread the fastest players across the two wings.
export function setup(v: BotView, legal: readonly Action[]): Action {
  const done = legal.find((a) => a.type === 'setupDone');
  if (done) return done;
  const side = v.setupSide,
    f = v.format,
    line = lineOfScrimmageX(f, side);
  const placed = onPitchPlayers(v, side);
  const pool = v.players.filter((p) => p.side === side && p.location === 'reserves');
  const auto = legal.find((a) => a.type === 'setupAuto')!;
  if (!pool.length || placed.length >= f.playersOnPitch) return auto;
  const mid = (f.width - 1) / 2;
  const need = f.minOnLineOfScrimmage - placed.filter((q) => isLineOfScrimmage(f, side, q.pos!)).length;
  const slots = Math.min(pool.length, f.playersOnPitch - placed.length);
  const back = !placed.length && slots > need && side !== v.kicking;
  const wings = placed.filter((q) => wideZoneIndex(f, q.pos!) !== null);
  const wing = !back && slots > need && wings.length < 2 && f.maxPerWideZone && f.wideZoneWidth;
  const who = best(pool, back ? arm : wing ? runner : (p) => p.st + 0.5 * +hasSkill(p, 'Block') + effMa(p) * 0.12);
  const options = legal.filter((a): a is Extract<Action, { type: 'setupPlace' }> => {
    if (a.type !== 'setupPlace' || a.playerId !== who.id) return false;
    const w = wideZoneIndex(f, a.square);
    if (w !== null && wings.filter((q) => wideZoneIndex(f, q.pos!) === w).length >= f.maxPerWideZone) return false;
    return slots > need || isLineOfScrimmage(f, side, a.square);
  });
  if (!options.length) return auto;
  const y = wing ? (wings.length ? f.width - f.wideZoneWidth : f.wideZoneWidth - 1) : mid;
  return best(options, ({ square: s }) => {
    const depth = Math.abs(s.x - line);
    const spacing = Math.min(3, ...placed.map((q) => distance(s, q.pos!)));
    return (
      -8 * Math.abs(depth - (back ? Math.floor(f.setupDepth * 0.35) : 0)) -
      Math.abs(s.y - y) +
      (wing || back ? 0 : spacing * 1.6)
    );
  });
}

export function kick(v: BotView, legal: readonly Action[]) {
  const them = other(v.kicking);
  const pool = onPitchPlayers(v, them);
  const retriever = pool.length && best(pool, arm);
  return best(legal, (a) => {
    if (a.type !== 'kick') return -Infinity;
    const depth = remaining(v, v.kicking, a.square);
    return (
      -Math.abs(depth - v.format.setupDepth * 0.43) * 3 +
      Math.min(edge(v, a.square), 3) * 1.8 +
      (retriever ? distance(a.square, retriever.pos!) : 0)
    );
  });
}

export function respond(v: BotView, legal: readonly Action[], priority: boolean): Action {
  const ask = v.prompt!;
  const us = ask.side,
    c = carrier(v),
    ball = ballSquare(v);
  switch (ask.kind) {
    case 'blockDie':
    case 'blockReroll': {
      const p = player(v, ask.attackerId),
        q = player(v, ask.targetId);
      const value = (i: number) => blockValue(blockOutcome(p, q, ask.dice[i]!));
      if (ask.kind === 'blockDie')
        return best(legal, (a) => (a.type === 'blockDie' ? value(a.index) * (p.side === us ? 1 : -1) : -Infinity));
      const choose = blockDiceCount(v, p, q).chooser === us;
      const outcome = (choose ? Math.max : Math.min)(...ask.dice.map((_, i) => value(i)));
      const critical = c === q && choose && outcome < 5;
      if (
        !critical &&
        (outcome >= 2 || (!priority && v.teams[us].turn < v.format.turnsPerHalf && !ask.options.includes('veteran')))
      )
        return legal.find((a) => a.type === 'reroll' && a.source === 'none')!;
      break;
    }
    case 'reroll':
      break;
    case 'push': {
      const q = player(v, ask.playerId);
      return best(legal, (a) => {
        if (a.type !== 'push') return -Infinity;
        const s = a.square;
        if (!onPitch(v.format, s)) return q.side === us ? -999 : 999;
        const away = ball ? distance(ball, s) : 0;
        const val =
          (c === q ? 5 * remaining(v, q.side, s) + 4 * markersOf(v, q.side, s).length : away) -
          0.6 * edge(v, s) +
          remaining(v, q.side, s) * 0.4;
        return q.side === us ? -val : val;
      });
    }
    case 'followUp': {
      const p = player(v, ask.playerId);
      const score = (s: Square) =>
        c === p && isScoringSquare(v.format, us, s)
          ? 100
          : -(ball ? distance(s, ball) : 0) -
            (edge(v, s) === 0 ? 3 : 0) -
            markersOf(v, us, s).length * (c?.side === other(us) ? 0.2 : 1.1) -
            0.15 * remaining(v, us, s);
      return best(legal, (a) => score(a.type === 'followUp' && a.follow ? ask.square : p.pos!));
    }
    case 'touchback':
      return best(legal, (a) => (a.type === 'touchbackGive' ? arm(player(v, a.playerId)) : 0));
  }
  return best(legal, (a) => (a.type === 'reroll' ? ['none', 'team', 'veteran', 'skill'].indexOf(a.source) : -1));
}
