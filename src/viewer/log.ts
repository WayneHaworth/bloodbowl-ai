// Turns engine events into short, readable log lines (HTML).

import type { GameEvent, GameState } from '../engine/index.ts';
import { shortPosition } from './board.ts';

const FACE: Record<string, string> = {
  attackerDown: 'Player down',
  bothDown: 'Both down',
  push: 'Push',
  stumble: 'Stumble',
  defenderDown: 'POW',
};
export const faceName = (f: string): string => FACE[f] ?? f;

const esc = (s: string): string => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

export function who(state: GameState, id: string | undefined): string {
  const p = id ? state.players.find((q) => q.id === id) : undefined;
  if (!p) return '';
  return `<span class="${p.side}">${esc(shortPosition(p.position))} ${p.id}</span>`;
}

const teamName = (state: GameState, side: 'home' | 'away'): string => `<span class="${side}">${esc(state.teams[side].name)}</span>`;

/** One log line for an event, or null for events too small to show. */
export function formatEvent(state: GameState, e: GameEvent): { html: string; kind: string } | null {
  switch (e.type) {
    case 'roll': {
      const need = e.target !== undefined && e.success !== undefined && !['armour', 'injury', 'crowd injury'].includes(e.what) ? ` (${e.target}+${e.modifier ? `, ${e.modifier > 0 ? '+' : ''}${e.modifier}` : ''})` : '';
      const armour = e.what === 'armour';
      const result =
        e.success === undefined ? '' : armour ? (e.success ? ' <b class="bad">broken</b>' : ' <b class="ok">holds</b>') : e.success ? ' <b class="ok">ok</b>' : ' <b class="bad">failed</b>';
      const subject = e.playerId ? `${who(state, e.playerId)} ` : '';
      if (e.what === 'bounce' || e.what === 'scatter') return { html: `ball ${e.what}s`, kind: 'minor' };
      return { html: `${subject}${esc(e.what)}: ${e.dice.join(' + ')}${need}${result}`, kind: 'roll' };
    }
    case 'blockDice':
      return { html: `${who(state, e.playerId)} blocks ${who(state, e.targetId)}: ${e.dice.map(faceName).join(', ')}`, kind: 'roll' };
    case 'move':
      return null;
    case 'push':
      return { html: `${who(state, e.playerId)} pushed ${e.to ? 'back' : 'into the crowd'}`, kind: 'minor' };
    case 'status': {
      const what = e.location ? { ko: 'knocked out', cas: 'a casualty', reserves: 'sent to reserves', pitch: 'back on the pitch' }[e.location] : e.note ?? e.stance;
      return { html: `${who(state, e.playerId)} ${esc(String(what))}`, kind: e.location === 'cas' || e.location === 'ko' ? 'bad' : 'minor' };
    }
    case 'ball':
      return e.note === 'lands' ? null : { html: `ball ${esc(e.note)}${e.carrier ? ` by ${who(state, e.carrier)}` : ''}`, kind: 'minor' };
    case 'reroll':
      return { html: `${e.source} re-roll${e.playerId ? ` for ${who(state, e.playerId)}` : ''}`, kind: 'minor' };
    case 'turnover':
      return { html: `Turnover: ${esc(e.reason)}`, kind: 'bad' };
    case 'touchdown':
      return { html: `TOUCHDOWN ${teamName(state, e.side)}! ${who(state, e.playerId)}`, kind: 'big' };
    case 'kickoffEvent':
      return { html: `Kick-off: ${esc(e.name)} (${e.roll})${e.implemented ? '' : ', not applied yet'}`, kind: 'minor' };
    case 'turnStart':
      return { html: `${teamName(state, e.side)} turn ${e.turn}, half ${e.half}`, kind: 'head' };
    case 'driveStart':
      return { html: `New drive, ${teamName(state, e.kicking)} kick`, kind: 'head' };
    case 'halfEnd':
      return { html: `End of half ${e.half}`, kind: 'head' };
    case 'gameOver':
      return { html: `Full time: ${e.home} : ${e.away}`, kind: 'big' };
    case 'info':
      return { html: esc(e.text), kind: 'minor' };
  }
}
