// Turns engine events into plain-English log lines (HTML), and turnovers and
// touchdowns into one-sentence banners. Written for someone new to the game:
// say what happened and why, show the die, and say what was needed.

import type { GameEvent, GameState, Side } from '../engine/index.ts';
import { shortPosition } from './board.ts';

const FACE: Record<string, string> = {
  attackerDown: 'Player down',
  bothDown: 'Both down',
  push: 'Push',
  stumble: 'Stumble',
  defenderDown: 'POW',
};
export const faceName = (f: string): string => FACE[f] ?? f;

/** What each block die face does, for the die-choice buttons. */
export const FACE_HELP: Record<string, string> = {
  attackerDown: 'You fall over. Turnover.',
  bothDown: 'Both fall, unless a player has Block.',
  push: 'They are pushed back one square.',
  stumble: 'They fall, unless they have Dodge (then a push).',
  defenderDown: 'They are pushed back and fall over.',
};

const esc = (s: string): string => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

export function who(state: GameState, id: string | undefined): string {
  const p = id ? state.players.find((q) => q.id === id) : undefined;
  if (!p) return '';
  return `<span class="${p.side}">${esc(shortPosition(p.position))} ${p.id}</span>`;
}

const teamName = (state: GameState, side: Side): string => `<span class="${side}">${esc(state.teams[side].name)}</span>`;
const die = (n: number): string => `<span class="die">${n}</span>`;
const bdie = (f: string): string => `<span class="bdie f-${f}">${faceName(f)}</span>`;

/** Verbs for each test: [made it, failed]. */
const TEST: Record<string, [string, string]> = {
  dodge: ['dodged clear', 'failed a dodge'],
  rush: ['rushed an extra square', 'tripped rushing'],
  pickup: ['picked up the ball', 'fumbled the pick-up'],
  secure: ['secured the ball', 'failed to secure the ball'],
  catch: ['caught the ball', 'dropped the catch'],
  intercept: ['intercepted the pass', 'missed the interception'],
  standup: ['stood up', 'failed to stand up'],
  pass: ['threw an accurate pass', 'threw a poor pass'],
  'KO recovery': ['recovered and can play', 'is still knocked out'],
};

/** The number actually needed on the die, after modifiers (2+ to 6+). */
function needed(target: number, mod: number | undefined): number {
  return Math.max(2, Math.min(6, target - (mod ?? 0)));
}

/** One log line for an event, or null for events too small to show. */
export function formatEvent(state: GameState, e: GameEvent): { html: string; kind: string } | null {
  switch (e.type) {
    case 'roll': {
      const subject = e.playerId ? who(state, e.playerId) : '';
      const verbs = TEST[e.what];
      if (verbs && e.target !== undefined && e.success !== undefined) {
        const need = needed(e.target, e.modifier);
        const why = e.modifier ? `, ${e.modifier < 0 ? `${-e.modifier} tackle zone${e.modifier < -1 ? 's' : ''}` : `+${e.modifier}`}` : '';
        return { html: `${subject} ${verbs[e.success ? 0 : 1]} ${die(e.dice[0]!)} <span class="need">needed ${need}+${why}</span>`, kind: e.success ? 'roll' : 'fail' };
      }
      const total = e.dice.reduce((a, b) => a + b, 0) + (e.modifier ?? 0);
      switch (e.what) {
        case 'armour':
          return e.success
            ? { html: `${subject} armour broken ${e.dice.map(die).join('')} <span class="need">${total} against ${e.target}+</span>`, kind: 'fail' }
            : { html: `${subject} armour held ${e.dice.map(die).join('')} <span class="need">${total} against ${e.target}+</span>`, kind: 'roll' };
        case 'injury':
        case 'crowd injury':
          return { html: `${e.what === 'injury' ? 'Injury roll' : 'Crowd injury roll'} for ${subject} ${e.dice.map(die).join('')}`, kind: 'minor' };
        case 'casualty':
          return { html: `Casualty roll for ${subject} ${die(e.dice[0]!)}`, kind: 'minor' };
        case 'bounce':
          return { html: 'The ball bounces', kind: 'minor' };
        case 'scatter':
          return { html: 'The ball scatters', kind: 'minor' };
        case 'throw-in':
          return { html: 'The crowd throws the ball back in', kind: 'minor' };
        case 'kick deviation':
          return { html: `The kick drifts ${e.dice[0]} square${e.dice[0] === 1 ? '' : 's'}`, kind: 'minor' };
      }
      return { html: `${subject} ${esc(e.what)} ${e.dice.map(die).join('')}`, kind: 'minor' };
    }
    case 'blockDice': {
      const chooser = state.players.find((q) => q.id === e.playerId)?.side === e.chooser ? 'attacker picks' : 'defender picks';
      return { html: `${who(state, e.playerId)} blocks ${who(state, e.targetId)} ${e.dice.map(bdie).join('')} <span class="need">${e.dice.length > 1 ? chooser : ''}</span>`, kind: 'roll' };
    }
    case 'move':
      return null;
    case 'push':
      return e.to ? { html: `${who(state, e.playerId)} is pushed back`, kind: 'minor' } : { html: `${who(state, e.playerId)} is pushed into the crowd`, kind: 'fail' };
    case 'status': {
      const p = who(state, e.playerId);
      if (e.location === 'ko') return { html: `${p} is knocked out`, kind: 'fail' };
      if (e.location === 'cas') return { html: `${p} is a casualty, out for the game`, kind: 'fail' };
      if (e.location === 'reserves') return { html: `${p} goes to the reserves`, kind: 'minor' };
      if (e.location === 'pitch') return { html: `${p} is back on the pitch`, kind: 'minor' };
      if (e.note === 'falls over') return { html: `${p} falls over`, kind: 'fail' };
      if (e.note === 'knocked down') return { html: `${p} is knocked down`, kind: 'fail' };
      if (e.stance === 'stunned') return { html: `${p} is stunned and stays down next turn`, kind: 'minor' };
      if (e.stance === 'standing') return null;
      return { html: `${p} ${esc(String(e.note ?? e.stance))}`, kind: 'minor' };
    }
    case 'ball':
      if (e.note === 'touchback given') return { html: `Touchback: the ball goes to ${who(state, e.carrier ?? undefined)}`, kind: 'minor' };
      if (e.note === 'touchback') return { html: 'Touchback: the kick left the pitch', kind: 'minor' };
      return null;
    case 'reroll': {
      const what = { team: 'Team re-roll', skill: 'Skill re-roll', veteran: 'Veteran re-roll', none: '' }[e.source as string] ?? `${e.source} re-roll`;
      return what ? { html: `${what}${e.playerId ? ` for ${who(state, e.playerId)}` : ''}`, kind: 'minor' } : null;
    }
    case 'turnover':
      return { html: `Turnover: ${esc(turnoverReason(e.reason))}`, kind: 'bad' };
    case 'touchdown':
      return { html: `Touchdown ${teamName(state, e.side)}! ${who(state, e.playerId)} scores`, kind: 'big' };
    case 'kickoffEvent':
      return { html: `Kick-off event: ${esc(e.name)}${e.implemented ? '' : ' (not in the game yet)'}`, kind: 'minor' };
    case 'turnStart':
      return { html: `${teamName(state, e.side)}, turn ${e.turn} of half ${e.half}`, kind: 'head' };
    case 'driveStart':
      return { html: `New drive: ${teamName(state, e.kicking)} kick off`, kind: 'head' };
    case 'halfEnd':
      return { html: `End of half ${e.half}`, kind: 'head' };
    case 'gameOver':
      return { html: `Full time: ${e.home} : ${e.away}`, kind: 'big' };
    case 'info':
      return { html: esc(e.text), kind: 'minor' };
  }
}

const REASON: Record<string, string> = {
  'falls over': 'a player fell over',
  'knocked down': 'a player was knocked down',
  'failed pick-up': 'the pick-up failed',
  'pass or hand-off not caught': 'the ball was not caught',
  'fumbled pass': 'the pass was fumbled',
  intercepted: 'the pass was intercepted',
  'pushed into the crowd': 'the ball carrier went into the crowd',
  'secure the ball not completed': 'securing the ball failed',
};
const turnoverReason = (r: string): string => REASON[r] ?? r;
const possessive = (name: string): string => esc(name.endsWith('s') ? `${name}'` : `${name}'s`);

/**
 * A one-sentence banner for a turnover or touchdown in this batch of events,
 * naming who and why. `you` is the human's side, if any.
 */
export function bannerFor(state: GameState, events: readonly GameEvent[], you: Side | null, earlier: readonly GameEvent[] = []): { title: string; body: string; tone: 'turnover' | 'touchdown' } | null {
  const td = events.find((e) => e.type === 'touchdown');
  if (td && td.type === 'touchdown') {
    const mine = td.side === you;
    return { title: mine ? 'Touchdown!' : `Touchdown, ${state.teams[td.side].name}`, body: `${who(state, td.playerId)} scores.`, tone: 'touchdown' };
  }
  const t = events.find((e) => e.type === 'turnover');
  if (!t || t.type !== 'turnover') return null;
  const idx = events.indexOf(t);
  // The cause may be an action or two back (a failed roll, then a declined re-roll).
  const before = [...earlier, ...events.slice(0, idx)];
  const failed = [...before].reverse().find((e) => e.type === 'roll' && e.success === false && TEST[e.what]);
  const blocked = [...before].reverse().find((e) => e.type === 'blockDice');
  let body = '';
  if (t.reason === 'falls over' && failed && failed.type === 'roll') {
    body = `${who(state, failed.playerId)} ${TEST[failed.what]![1]} (rolled ${failed.dice[0]}, needed ${needed(failed.target ?? 0, failed.modifier)}+) and fell over.`;
  } else if (t.reason === 'knocked down' && blocked && blocked.type === 'blockDice') {
    body = `${who(state, blocked.playerId)} came off worse blocking ${who(state, blocked.targetId)}.`;
  } else if (failed && failed.type === 'roll') {
    body = `${who(state, failed.playerId)} ${TEST[failed.what]![1]} (rolled ${failed.dice[0]}, needed ${needed(failed.target ?? 0, failed.modifier)}+).`;
  } else {
    const r = turnoverReason(t.reason);
    body = `${r.charAt(0).toUpperCase()}${r.slice(1)}.`;
  }
  const mine = t.side === you;
  return { title: 'Turnover', body: `${body} ${mine ? 'Your turn is over.' : `${possessive(state.teams[t.side].name)} turn is over.`}`, tone: 'turnover' };
}
