import { BLOCK_FACES, type GameEvent, type Player, type Side, type Square } from '../../engine/index.ts';
import { faceName } from '../log.ts';
import type { Session } from '../session.ts';

type Cast = { at: Square; side: Side; faces: readonly (number | string)[]; caption: string };
type Piece = Pick<Player, 'id' | 'pos' | 'side'>;

// Only animate rolls whose individual six-sided faces were actually recorded.
// Direction, casualty and kick-off results stay in the match log.
const tests = new Set(['pickup', 'dodge', 'rush', 'pass', 'catch', 'intercept', 'secure', 'standup',
  'armour', 'injury', 'crowd injury']);

export function casts(events: readonly GameEvent[], before: readonly Piece[], after: readonly Piece[]): Cast[] {
  const result: Cast[] = [];
  const moved = new Map<string, Square>();
  for (const e of events) {
    if (e.type === 'move' || e.type === 'push') moved.set(e.playerId, e.to ?? e.from);
    if (e.type !== 'blockDice' && e.type !== 'roll') continue;
    if (e.type === 'roll' && !tests.has(e.what)) continue;
    const id = e.type === 'blockDice' ? e.targetId : e.playerId;
    if (!id || !e.dice.length) continue;
    const at = moved.get(id) ?? after.find(p => p.id === id)?.pos ?? before.find(p => p.id === id)?.pos;
    const side = after.find(p => p.id === e.playerId)?.side ?? before.find(p => p.id === e.playerId)?.side;
    if (!at || !side) continue;
    const caption = e.type === 'blockDice' ? e.dice.map(faceName).join(' / ')
      : e.what.charAt(0).toUpperCase() + e.what.slice(1) + ' · ' + e.dice.join(' + ');
    result.push({ at, side, faces: e.dice, caption });
  }
  return result;
}

const symbols: Record<string, string> = {
  push: 'M3 6h9V2l10 10-10 10v-4H3l5-6z',
  attackerDown: 'M4 15V7Q12-3 20 7v8l-4 1v5H8v-5z M7 9v4h4v-2z M17 9l-4 2v2h4z',
  bothDown: 'M1 3h9v9h3L6 21l-6-9h3V3z M14 3h7v9h3l-6 9-6-9h3V3z',
  stumble: 'M3 3h15l-7 7h10L6 23l5-10H2l6-7z',
  defenderDown: 'M12 0l3 7 7-4-3 7 5 3-7 2 2 8-7-5-6 5 1-8-7-2 6-3-4-7 7 4z',
};
const pips = ['', '4', '08', '048', '0268', '02468', '023568'];
const spins = ['rotateY(0deg)', 'rotateX(90deg)', 'rotateY(90deg)', 'rotateY(-90deg)', 'rotateX(-90deg)', 'rotateY(180deg)'];

function cube(value: string | number) {
  const die = document.createElement('div');
  die.className = 'tumble';
  const faces: (string | number)[] = typeof value === 'number' ? [1, 2, 3, 4, 5, 6] : [...BLOCK_FACES];
  const first = faces.indexOf(value);
  // Present the rolled face towards the camera, keeping opposite pips paired.
  const order = [first, ...[0, 1, 2, 3, 4, 5].filter(i => i !== first && i !== 5 - first), 5 - first];
  for (const i of order) {
    const face = document.createElement('span');
    face.style.transform = spins[die.childElementCount] + ' translateZ(18px)';
    const v = faces[i]!;
    const icon = typeof v === 'string' ? '<path fill-rule="evenodd" d="' + symbols[v] + '"/>'
      : [...pips[v]!].map(n => '<circle cx="' + (5 + +n % 3 * 7) + '" cy="' + (5 + Math.floor(+n / 3) * 7) + '" r="2.4"/>').join('');
    face.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor">' + icon + '</svg>';
    die.append(face);
  }
  return die;
}

export function rollDisplay(refresh: () => void) {
  const root = document.createElement('div');
  root.id = 'pitch-roll';
  root.setAttribute('aria-hidden', 'true');
  let anchor: Square | undefined;
  let timer: number | undefined;
  let until = 0;
  let last: Session['viewed'] | undefined;

  function clear() {
    window.clearTimeout(timer);
    root.remove();
    anchor = last = undefined;
    until = 0;
  }

  function show(session: Session, start: number, fast: boolean) {
    if (last === session.viewed) return;
    const prompt = session.viewed.prompt;
    if (last?.prompt?.kind === 'blockReroll' && prompt?.kind === 'blockDie' &&
        session.states[session.cursor - 1] === last && !session.events[session.cursor]!.some(e => e.type === 'blockDice')) {
      last = session.viewed;
      until = 0;
      return;
    }
    clear();
    last = session.viewed;
    const queue: Cast[] = [];
    const pinned = prompt && ['reroll', 'blockReroll', 'blockDie'].includes(prompt.kind);
    for (let i = Math.max(1, start); i <= session.cursor; i++) {
      queue.push(...casts(session.events[i]!, session.states[i - 1]!.players, session.states[i]!.players));
    }
    // Jumping straight to a die choice in the timeline skips the initial roll.
    const existing = queue.length === 0;
    if (!queue.length && (prompt?.kind === 'blockDie' || prompt?.kind === 'blockReroll')) {
      const target = last.players.find(p => p.id === prompt.targetId)?.pos;
      const side = last.players.find(p => p.id === prompt.attackerId)?.side;
      if (target && side) queue.push({ at: target, side, faces: prompt.dice, caption: prompt.dice.map(faceName).join(' / ') });
    }
    if (!queue.length) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = fast ? 260 : 800;
    if (fast || pinned) queue.splice(0, queue.length - 1);
    until = performance.now() + step * queue.length;
    function next() {
      const roll = queue.shift()!;
      anchor = roll.at;
      root.dataset['side'] = roll.side;
      const caption = document.createElement('b');
      caption.textContent = roll.caption;
      root.replaceChildren(...roll.faces.map(cube), caption);
      document.getElementById('tableHud')!.prepend(root);
      refresh();
      if (queue.length) timer = window.setTimeout(next, step);
      else if (!pinned) timer = window.setTimeout(() => root.remove(), fast ? 550 : 1650);
    }
    root.classList.toggle('quick', fast || reduced || existing);
    next();
  }

  function position(project: (at: Square) => { x: number; y: number; z: number }, w: number, h: number) {
    if (!anchor || !root.isConnected) return;
    const p = project(anchor);
    root.hidden = Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || Math.abs(p.z) > 1;
    const x = (1 + p.x) * w / 2;
    const y = (1 - p.y) * h / 2;
    const pad = Math.min(w / 2, 96);
    root.style.left = Math.max(pad, Math.min(w - pad, x)) + 'px';
    root.style.top = Math.max(50, Math.min(h - 60, y < 190 ? y + 86 : y - 74)) + 'px';
  }
  return { clear, show, position, wait: () => Math.max(0, until - performance.now()) };
}
