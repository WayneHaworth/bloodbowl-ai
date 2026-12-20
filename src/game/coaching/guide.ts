import {
  actingSide, blockOdds, blockOutcome, carrier, distance, effAv, effMa,
  isScoringSquare, markersOf, player, playerAt, sameSquare,
  type Action, type BotView, type Player, type Side, type Square,
} from '../../engine/index.ts';
import { plan, type Plan } from '../../bots/gpt/v4/plan.ts';
import { kick, respond, setup } from '../../bots/gpt/coach.ts';
import { explore, path, Pitch } from '../../bots/gpt/routes.ts';
import { faceName } from '../log.ts';
import { address, type Mark } from './chalk.ts';

export interface Tip {
  title: string;
  text: string;
  marks: Mark[];
  action?: Action;
  line?: Plan;
}

const percent = (x: number) => Math.round(x * 100) + '%';
const label = (p: Player) => p.position.split(' ').at(-1) + ' ' + p.id;
const verbs = { move: 'Move', pass: 'Pass', handoff: 'Hand off', secure: 'Secure', block: 'Block', blitz: 'Blitz' };

export function positionText(v: BotView, legal: readonly Action[], code: string, human: Side | null) {
  const { format: f } = v;
  const lines = [
    code + '  ' + f.name + '  ' + f.length + 'x' + f.width + '  x,y from 0,0. Home attacks +x. End zone depth ' + f.endZoneDepth,
    'You: ' + (human ?? 'observer') + '. Half ' + v.half + '/' + f.halves + ', ' + v.phase +
      ', decision: ' + (v.phase === 'gameOver' ? 'none' : actingSide(v)) + ', kicking: ' + v.kicking,
    'Ball: ' + (v.ball.carrier ?? (v.ball.pos ? address(v.ball.pos) : 'off pitch')),
  ];
  for (const t of [v.teams.home, v.teams.away]) {
    const used = ['blitz', 'handoff', 'pass', 'secure'].filter((_, i) =>
      [t.blitzUsed, t.handoffUsed, t.passUsed, t.secureUsed][i]);
    lines.push(t.side + ' ' + t.name + ' score ' + t.score + ', turn ' + t.turn + '/' + f.turnsPerHalf +
      ', rerolls ' + t.rerollsLeft + ' + ' + t.driveRerolls + ' drive, used ' + (used.join(', ') || 'none') +
      (t.cheeringBonus ? ', cheering bonus' : ''));
    lines.push('ID role square MA/ST/AG/PA/AV skills & status');
    for (const p of v.players.filter(p => p.side === t.side)) {
      lines.push([p.id, p.position, p.pos ? address(p.pos) : p.location,
        [effMa(p), p.st, p.ag, p.pa ?? '-', effAv(p)].join('/'), ...p.skills,
        p.veteran && (p.veteranUsed ? 'veteran spent' : 'veteran'), p.activated && 'activated',
        p.stance, p.dodgeSkillUsed && 'Dodge spent', p.breakTackleUsed && 'Break Tackle spent'].filter(Boolean).join(' '));
    }
  }
  if (v.activation) lines.push('Active: ' + JSON.stringify(v.activation));
  if (v.prompt) lines.push('Prompt: ' + JSON.stringify(v.prompt));
  // Group identical verbs, including every legal target. Never serialize the engine or a replay.
  const groups = new Map<string, Set<string>>();
  for (const a of legal) {
    const key = a.type === 'activate' ? a.playerId + ' ' + a.kind : a.type === 'setupPlace' ? a.playerId + ' place' : a.type;
    const value = 'square' in a ? address(a.square) : a.type === 'activate' ? a.target ?? '' :
      'targetId' in a ? a.targetId : 'index' in a ? String(a.index) : 'source' in a ? a.source :
      'follow' in a ? String(a.follow) : 'playerId' in a ? a.playerId : '';
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key)!.add(value);
  }
  const choices = [...groups].map(([verb, args]) => (verb + ' ' + [...args].join(' ')).trim());
  lines.push('Legal actions: ' + choices.join(' / '));
  return lines.join('\n');
}

function explainHit(v: BotView, p: Player, end: Square, q: Player) {
  const hitter: Player = { ...p, pos: end, stance: 'standing' };
  const board = { ...v, players: v.players.map(t => t === p ? hitter : t) };
  const o = blockOdds(board, hitter, q);
  return 'At contact, ' + o.dice + (o.dice === 1 ? ' die' : ' dice') +
    (o.chooser !== p.side ? ' (opponent picks)' : '') + '. ' +
    percent(o.defenderDown) + ' to drop them and stay up, ' + percent(o.attackerDown + o.bothDown) +
    ' to fall before rerolls.';
}

function activation(v: BotView, line: Plan): Tip {
  const a = line.start;
  if (a.type !== 'activate') return { title: 'End the turn', text: 'V6 sees no further useful activation.', marks: [], action: a };
  const p = player(v, a.playerId);
  const start = p.pos!;
  const end = line.moves.at(-1) ?? start;
  const f = line.finish;
  const target = a.target ? player(v, a.target) : f?.type === 'handoff' ? player(v, f.targetId) :
    f?.type === 'pass' ? playerAt(v, f.square) : undefined;
  const marks: Mark[] = [{ ink: 'ring', points: [start] }];
  const title = verbs[a.kind] + ' · ' + label(p);
  const why = line.why.split(' · ').at(-1)!;
  const body = [why + '.'];
  if (line.moves.length) {
    marks.push({ ink: 'move', points: [start, ...line.moves] }, { ink: 'ghost', player: p.id, points: [end] });
  }
  if (target?.pos) {
    marks.push({ ink: 'ring', points: [target.pos] });
    const hit = target.side !== p.side;
    marks.push({ ink: hit ? 'threat' : 'move', points: [end, target.pos] });
    if (hit) {
      if (a.kind === 'blitz') body.push('Declare Blitz on ' + label(target) +
        (line.moves.length ? ', follow the green route, then tap Block.' : ', then tap Block.'));
      body.push(explainHit(v, p, end, target));
      if (line.push) {
        marks.push({ ink: 'move', points: [target.pos, line.push.square] });
        body.push('Push towards ' + address(line.push.square) + ' and leave the gap open.');
      }
    } else body.push('Aim for ' + label(target) + '. The estimate includes the finish.');
  } else if (p.stance === 'prone') body.push('Stand up before moving.');
  else if (why === 'Stay open for the counterattack') body.push('Stay unmarked so you can receive if the ball comes loose.');
  else if (why === 'Run a receiving lane') body.push('Give the ball carrier an unmarked target for the next turn.');
  else if (why === 'Cover the receiver') body.push('Make the catch or the run harder before they can score.');
  else if (why === 'Screen the carrier') body.push('Make a direct blitz harder without trapping your own runner.');
  else if (why === 'Pressure the ball') body.push('Make the opposition move around your tackle zone.');
  return { title, text: body.join(' '), marks, action: a, line };
}

function continuation(v: BotView, legal: readonly Action[], last?: Plan): Tip {
  const act = v.activation!;
  const p = player(v, act.playerId);
  const marks: Mark[] = [{ ink: 'ring', points: [p.pos!] }];
  const title = verbs[act.kind] + ' · ' + label(p);
  const first = last?.start;
  const aligned = first?.type === 'activate' && first.playerId === p.id && first.kind === act.kind &&
    (act.kind !== 'blitz' || first.target === act.blitzTarget);
  const moves = last?.moves ?? [];
  const idx = moves.findIndex(s => sameSquare(s, p.pos!));
  const rest = moves.slice(idx + 1);
  const next = rest[0];
  if (aligned && !act.blocked && next && distance(next, p.pos!) === 1 &&
    legal.some(a => a.type === 'moveTo' && sameSquare(a.square, next))) {
    marks.push({ ink: 'move', points: [p.pos!, ...rest] }, { ink: 'ghost', player: p.id, points: [rest.at(-1)!] });
    const target = first.target && player(v, first.target).pos;
    if (target) marks.push({ ink: 'ring', points: [target] });
    return { title, text: 'Follow the green line. ' + act.maLeft + ' moves and ' + act.rushesLeft + ' rushes left.', marks, line: last! };
  }
  if (act.blitzTarget && !act.blocked) {
    const q = player(v, act.blitzTarget);
    const action = legal.find(a => a.type === 'blitzBlock');
    if (q.pos) marks.push({ ink: 'threat', points: [p.pos!, q.pos] }, { ink: 'ring', points: [q.pos] });
    if (action) return { title, text: 'Block ' + label(q) + ' now. ' + explainHit(v, p, p.pos!, q), action, marks, ...(aligned ? { line: last! } : {}) };
    return { title, text: 'Approach the marked target. Leave enough movement for the block. The red arrow shows the target only.', marks };
  }
  const delivery = aligned && rest.length === 0 && last?.finish;
  if (delivery && (delivery.type === 'pass' || delivery.type === 'handoff')) {
    const action = legal.find(a => delivery.type === 'pass' ? a.type === 'pass' && sameSquare(a.square, delivery.square)
      : a.type === 'handoff' && a.targetId === delivery.targetId);
    if (action) {
      const to = delivery.type === 'pass' ? delivery.square : player(v, delivery.targetId).pos!;
      marks.push({ ink: 'move', points: [p.pos!, to] }, { ink: 'ring', points: [to] });
      return { title, text: 'Deliver the ball to the marked teammate.', marks, action };
    }
  }
  if (legal.some(a => a.type === 'moveTo') && (v.ball.carrier === p.id || v.ball.pos)) {
    const options = explore(v, new Pitch(v.format), p).filter(r => r.ball && r.steps && isScoringSquare(v.format, p.side, r.at));
    const best = options.sort((a, b) => b.chance - a.chance)[0];
    if (best) {
      marks.push({ ink: 'move', points: [p.pos!, ...path(best)] }, { ink: 'ghost', player: p.id, points: [best.at] });
      return { title, text: 'Route to score, ' + percent(best.chance) + ' with available rerolls.', marks };
    }
  }
  const risk = markersOf(v, p.side, p.pos!).length ? 'Moving away will need a dodge.' : 'Check the next square before committing.';
  return { title, text: aligned && !rest.length ? 'Finish this action to reassess the field.' :
    act.maLeft + ' moves and ' + act.rushesLeft + ' rushes left. ' + risk, marks };
}

export function advise(v: BotView, legal: readonly Action[], last?: Plan): Tip {
  const marks: Mark[] = [];
  if (!legal.length) return { title: 'Full time', text: 'Use the timeline to review an earlier decision.', marks };
  if (!v.prompt && v.phase === 'turn') {
    if (v.activation) return continuation(v, legal, last);
    return activation(v, plan(v, legal, new Pitch(v.format), true, true));
  }
  const ask = v.prompt;
  let action = ask ? respond(v, legal, !!last?.priority) : v.phase === 'setup' ? setup(v, legal) : kick(v, legal);
  const push = last?.push;
  if (push && ask?.kind === 'push' && push.id === ask.playerId)
    action = legal.find(a => a.type === 'push' && sameSquare(a.square, push.square)) ?? action;
  if (push && ask?.kind === 'followUp') action = legal.find(a => a.type === 'followUp' && !a.follow) ?? action;
  if ('square' in action) marks.push({ ink: 'ring', points: [action.square] });
  const tip = (title: string, text: string): Tip => ({ title, text, marks, action, ...(last ? { line: last } : {}) });
  switch (action.type) {
    case 'setupPlace': return tip('Place ' + label(player(v, action.playerId)), 'Use the gold ring. Keep a retriever available and spread your runners.');
    case 'setupDone': return tip('Confirm formation', 'Your setup is legal. Check the wings before you commit.');
    case 'setupAuto': return tip('Default formation', 'Start with the automatic setup.');
    case 'kick': return tip('Kick deep', 'Aim at the ring to make the receiving team travel for the ball.');
    case 'push': return tip('Push to the gold ring', push ? 'Leave the scoring lane open.' : 'Check where the defender will still exert a tackle zone.');
    case 'followUp': return tip(action.follow ? 'Follow up' : 'Hold your ground', 'Check the space left behind before you commit.');
    case 'touchbackGive': return tip('Give it to ' + label(player(v, action.playerId)), 'Start with a reliable ball handler.');
    case 'reroll': {
      const keep = action.source === 'none';
      return tip(keep ? 'Keep the result' : 'Use the ' + action.source + ' reroll',
        keep ? 'Save the reroll for a later risk.' : 'This is a fresh roll. The result can still get worse.');
    }
    case 'blockDie': {
      if (ask?.kind !== 'blockDie') break;
      const die = ask.dice[action.index]!;
      const o = blockOutcome(player(v, ask.attackerId), player(v, ask.targetId), die);
      return tip('Choose ' + faceName(die), o.attackerDown ? 'The attacker goes down.' :
        o.defenderDown ? 'The defender falls and the attacker stays up.' : o.pushed ? 'A push without a knockdown.' : 'Both players stay up.');
    }
  }
  return tip('Review the options', 'Only the highlighted legal choice is suggested.');
}

export function question(v: BotView) {
  if (v.prompt) return 'Which choice keeps the most useful players standing and the ball safe?';
  if (v.phase === 'setup') return 'Who can collect a deep kick, and who can reach a wing?';
  if (v.phase === 'kickoff') return 'How far can you make their best ball handler travel?';
  const c = carrier(v);
  return !c ? 'Can you cover the loose ball before rolling for the pickup?' :
    c.side === v.active ? 'Can a teammate open a safer scoring lane before you move the carrier?' :
    'Who can assist a hit on the carrier? Check the open receivers too.';
}
