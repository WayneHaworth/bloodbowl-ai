import { address } from './grid.ts';
import {
  blitzCost,
  blockOdds,
  catchMod,
  effMa,
  interceptionRisk,
  isScoringSquare,
  movementLeft,
  passOdds,
  passOutcome,
  player,
  playerAt,
  rerollsFor,
  rollChance,
  sequenceChance,
  standCost,
  type Action,
  type BotView,
  type GameEvent,
  type Player,
  type RollStep,
  type Square,
  type TestKind,
} from '../../engine/index.ts';
import { explore, path, Pitch } from '../../bots/gpt/routes.ts';
import type { Tip } from '../coaching/guide.ts';
import { rollsAlong } from '../preview.ts';
import { equal, type Match } from './match.ts';

export function percentage(n: number) {
  if (n <= 0) return '0%';
  if (n >= 1) return '100%';
  if (n < 0.0001) return '<0.01%';
  if (n > 0.9999) return '>99.99%';
  return Number((100 * n).toFixed(n < 0.01 || n > 0.99 ? 2 : 1)) + '%';
}

const label = (p: Player) => p.position.split(' ').at(-1) + ' #' + p.id.slice(1);
const moves = (points: Square[]): Action[] => points.map((square) => ({ type: 'moveTo', square }));
const verb = { move: 'Move', secure: 'Secure', pass: 'Pass', handoff: 'Hand off', block: 'Block', blitz: 'Blitz' };
const names = {
  standup: 'Stand up',
  rush: 'Rush',
  dodge: 'Dodge',
  pickup: 'Pick up',
  secure: 'Secure',
  catch: 'Catch',
  pass: 'Pass',
  intercept: 'Intercept',
};

export interface Play {
  title: string;
  reason: string;
  outcome: string;
  chance: number | null;
  rows: [string, string][];
  actions: Action[];
  run: Square[];
  note: string;
}

function retry(v: BotView, events: readonly GameEvent[], card: Play) {
  const ask = v.prompt;
  if (ask?.kind === 'blockReroll') {
    const o = blockOdds(v, player(v, ask.attackerId), player(v, ask.targetId));
    card.chance = o.defenderDown;
    card.outcome = 'clean hit if rerolled';
    card.rows.push(['Attacker falls on a reroll', percentage(o.attackerDown + o.bothDown)]);
  }
  if (ask?.kind !== 'reroll') return;
  const event = events
    .slice()
    .reverse()
    .find((e) => e.type === 'roll' && e.what === ask.roll && e.playerId === ask.playerId);
  if (event?.type !== 'roll') return;
  const p = player(v, ask.playerId),
    mod = event.modifier ?? 0,
    kind = ask.roll as TestKind;
  card.outcome = kind === 'pass' ? 'accurate if rerolled' : 'to ' + names[kind].toLowerCase() + ' on retry';
  card.chance =
    kind === 'pass'
      ? [1, 2, 3, 4, 5, 6].filter((n) => passOutcome(n, mod, p.pa ?? 7) === 'accurate').length / 6
      : rollChance(p, { kind, mod });
  card.rows.push([names[kind] + ' · ' + label(p), 'Rolled ' + event.dice.join('+')]);
  card.note = 'This is the chance on the next roll alone. Keeping the result spends nothing.';
}

// A team retry spent on a pickup is no longer available for the pass or catch.
// Each stage returns its cumulative chance given a budget. Differences give the
// success mass for exactly k retries used, as in the GPT scoring search.
type Stage = (budget: number) => number;
function combined(stages: Stage[], budget: number): number {
  let remaining = Array.from({ length: budget + 1 }, () => 1);
  for (const stage of stages.slice().reverse()) {
    const cumulative = remaining.map((_, i) => stage(i));
    remaining = remaining.map((_, n) =>
      cumulative.slice(0, n + 1).reduce((sum, x, k) => sum + (x - (cumulative[k - 1] ?? 0)) * remaining[n - k]!, 0),
    );
  }
  return remaining[budget]!;
}

function walk(v: BotView, p: Player, points: Square[], card: Play, secure = false, hit = false) {
  const left = v.activation?.playerId === p.id ? v.activation.maLeft : movementLeft(p);
  const { steps, rolls } = rollsAlong(v, p, points, left);
  if (secure)
    for (const step of steps)
      if (step.kind === 'pickup') {
        step.kind = 'secure';
        step.mod = 0;
      }
  if (p.stance === 'prone' && effMa(p) < standCost(p)) {
    card.rows.push(['Stand up', percentage(rollChance(p, { kind: 'standup', mod: 0 }))]);
    steps.unshift({ kind: 'standup', mod: 0 });
  }
  if (points.length)
    card.rows.push([
      label(p) + ' · ' + points.length + (points.length === 1 ? ' step' : ' steps'),
      address(points.at(-1)!),
    ]);
  for (const r of rolls) {
    const kind = secure && r.kind === 'pickup' ? 'secure' : r.kind;
    const step = steps.find((x) => x.kind === kind);
    card.rows.push([
      names[kind] + ' at ' + address(r.square),
      kind === 'secure' && step ? percentage(rollChance(p, step)) : r.need + '+',
    ]);
  }
  if (hit && points.length + blitzCost > left) {
    const rush = { kind: 'rush', mod: 0 } as const;
    card.rows.push(['Rush to block', percentage(rollChance(p, rush))]);
    steps.push(rush);
  }
  return steps;
}

function sequence(v: BotView, p: Player, steps: RollStep[]): Stage {
  const available = rerollsFor(v, p);
  return (team) => sequenceChance(p, steps, { ...available, team });
}

// Freeze the exact actions being shown. A manual aim always takes precedence.
export function describePlay(
  v: BotView,
  tip: Tip = { title: '', text: '', marks: [] },
  events: readonly GameEvent[],
  aim: Action[] = [],
): Play {
  const manual = aim.length > 0;
  const action = manual ? aim[0] : tip.action;
  const card: Play = {
    title: manual ? 'Your target' : tip.title.replace(/\bh(\d+)\b/g, '#$1'),
    reason: manual ? 'You picked this target.' : tip.text.replace(/ \(\d+%\)/g, ''),
    actions: manual ? aim.slice() : action && action.type !== 'endTurn' ? [action] : [],
    outcome: 'No roll',
    chance: null,
    rows: [],
    run: [],
    note: '',
  };
  if (v.prompt) {
    retry(v, events, card);
    if (manual && action && 'square' in action) card.title = 'Your target · ' + address(action.square);
    if (manual && action?.type === 'touchbackGive') card.title = 'Give to ' + label(player(v, action.playerId));
    return card;
  }
  if (v.phase !== 'turn') {
    if (action?.type === 'kick') {
      card.outcome = 'Kick can drift';
      card.title = 'Kick to ' + address(action.square);
    }
    return card;
  }
  if (action?.type === 'endTurn') {
    card.outcome = 'Your decision';
    return card;
  }
  const start = action?.type === 'activate' ? action : null;
  const id = start?.playerId ?? v.activation?.playerId;
  if (!id) return card;
  const p = player(v, id),
    kind = start?.kind ?? v.activation!.kind;
  const marked = !action ? tip.marks.find((m) => m.ink === 'move')?.points.slice(1) : undefined;
  if (!manual) {
    const points = start ? tip.line?.moves : marked;
    if (points) card.actions.push(...moves(points));
    if ((start || marked) && tip.line?.finish) card.actions.push(tip.line.finish);
    if (kind === 'move' && (start || marked)) card.actions.push({ type: 'endActivation' });
  }
  if (!card.actions.length) {
    card.outcome = 'Choose a square for odds';
    if (tip.text.startsWith('Finish this action') && kind !== 'secure') {
      card.title = 'Finish ' + label(p);
      card.outcome = 'No roll';
      card.actions.push({ type: 'endActivation' });
    }
    return card;
  }
  const finish = card.actions.at(-1)!;
  const points = card.actions.flatMap((a) => (a.type === 'moveTo' ? [a.square] : []));
  const end = points.at(-1) ?? p.pos!;
  const hit = finish.type === 'blitzBlock';
  const targetId = start?.target ?? v.activation?.blitzTarget;
  const contact = (kind === 'block' || hit) && targetId ? player(v, targetId) : null;
  const delivery = finish.type === 'pass' || finish.type === 'handoff';
  const q =
    finish.type === 'pass'
      ? playerAt(v, finish.square)
      : finish.type === 'handoff'
        ? player(v, finish.targetId)
        : undefined;
  const runner = { ...p, pos: end, stance: 'standing' as const };
  const board = { ...v, players: v.players.map((t) => (t === p ? runner : t)) };
  const steps = walk(v, p, points, card, kind === 'secure', hit);
  const stages = [sequence(v, p, steps)];
  let factor = 1;
  const scores =
    isScoringSquare(v.format, p.side, end) &&
    (v.ball.carrier === p.id || steps.some((x) => x.kind === 'pickup' || x.kind === 'secure'));
  card.title =
    (manual && finish.type === 'moveTo' && kind !== 'secure' ? 'Move' : verb[kind]) +
    ' · ' +
    label(p) +
    (points.length ? ' → ' + address(end) : '');
  card.outcome = scores
    ? 'to score'
    : steps.some((x) => x.kind === 'secure' || x.kind === 'pickup')
      ? 'to collect the ball'
      : steps.length
        ? 'to reach ' + address(end)
        : 'clear path';
  if (contact) {
    const o = blockOdds(board, runner, contact);
    card.title = verb[kind] + ' #' + p.id.slice(1) + ' → ' + label(contact);
    card.outcome = 'clean knockdown';
    card.rows.push(
      [
        o.dice + (o.dice === 1 ? ' die' : ' dice') + ' · ' + (o.chooser === p.side ? 'you' : 'GPT') + ' choose',
        percentage(o.defenderDown),
      ],
      ['Attacker falls on contact', percentage(o.attackerDown + o.bothDown)],
    );
    card.note =
      'Includes getting into contact and knocking the defender down while staying up, before any block reroll.';
    factor = o.defenderDown;
  } else if (delivery) {
    const pass = finish.type === 'pass';
    const to = pass ? finish.square : q!.pos!;
    card.title = verb[finish.type] + ' #' + p.id.slice(1) + ' → ' + (q ? label(q) : address(to));
    card.outcome = 'to complete';
    card.reason = card.reason.replace(' The estimate includes the finish.', '');
    if (pass) {
      const resources = rerollsFor(v, p);
      const accurate = (team: number) =>
        passOdds(board, runner, end, to, { ...resources, team, veteran: resources.veteran && v.ball.carrier === p.id })
          .accurate;
      stages.push(accurate);
      factor = 1 - interceptionRisk(board, p.side, end, to, true);
      card.rows.push(['Accurate throw from ' + address(end), percentage(accurate(0))]);
      if (factor < 1) card.rows.push(['Avoid interception', percentage(factor)]);
      card.note = 'Counts accurate passes only. A lucky bounce or scatter can still change the result.';
    }
    if (q?.pos && q.side === p.side) {
      const take = { kind: 'catch', mod: catchMod(board, q, to, 0) } as const;
      const tests: RollStep[] = [take];
      card.rows.push([label(q) + ' catches', percentage(rollChance(q, take))]);
      if (isScoringSquare(v.format, p.side, to)) card.outcome = 'to score';
      else if (!manual && !q.activated && tip.line?.why.includes('to score')) {
        const received = { ...board, activation: null, ball: { pos: null, carrier: q.id } };
        const best = explore(received, new Pitch(v.format), q)
          .filter((r) => isScoringSquare(v.format, q.side, r.at))
          .sort((a, b) => b.chance - a.chance)[0];
        if (best) {
          const route = path(best);
          card.run = [to, ...route];
          card.outcome = 'to score';
          card.actions.push({ type: 'activate', playerId: q.id, kind: 'move' }, ...moves(route));
          tests.push(...walk(received, q, route, card));
          card.reason =
            (v.teams[v.active].turn === v.format.turnsPerHalf ? 'Last turn of the half. ' : '') +
            label(p) +
            ' needs to get the ball to ' +
            label(q) +
            ', who must run ' +
            route.length +
            ' more squares to score. The green line shows the delivery. Follow the dashed gold line for the run.';
        }
      }
      stages.push(sequence(board, q, tests));
    } else card.outcome = 'accurate and clear';
  } else if (start?.kind === 'blitz') {
    card.outcome = 'Declare only';
    card.title = 'Blitz #' + p.id.slice(1) + ' → ' + label(player(v, start.target!));
    card.reason = 'Choose the approach after declaring. The block odds depend on where you make contact.';
    return card;
  } else if (scores) {
    card.reason = 'Carry the ball into the end zone on the marked route.';
  } else if (manual) {
    card.reason = steps.length
      ? 'The move stops at any reroll decision.'
      : 'No dice needed. Check which opponents will be able to reach you.';
  }
  const team = rerollsFor(v, p).team;
  const bare = factor * combined(stages, 0);
  const full = factor * combined(stages, team);
  card.chance = manual ? bare : full;
  if (full > bare + 1e-8) {
    card.rows.push(['Without team rerolls', percentage(bare)], ['With team rerolls', percentage(full)]);
    card.outcome += manual ? '' : ' incl. RR';
  }
  return card;
}

// One legal step at a time. Never re-plan in the middle of a requested play.
export function playStep(m: Match, queue: Action[]) {
  const a = queue.shift();
  if (!a || !m.mine || !m.legal.some((x) => equal(a, x))) return false;
  const before = m.state;
  m.act([a]);
  const s = m.state;
  if (
    !queue.length ||
    !m.mine ||
    s.prompt ||
    s.active !== before.active ||
    s.half !== before.half ||
    s.teams.home.turn !== before.teams.home.turn ||
    s.phase !== 'turn'
  )
    return false;
  const next = queue[0]!;
  if (next.type === 'activate')
    return (a.type === 'pass' || a.type === 'handoff') && s.ball.carrier === next.playerId && !s.activation;
  return !!s.activation;
}
