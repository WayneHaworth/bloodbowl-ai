import * as T from 'three/webgpu';
import { centre } from './coordinates.ts';
import { diceSet } from './dice.ts';
import { toss } from './toss.ts';
import { throwControl } from './throw.ts';
import type { GameEvent, Player, Side, Square } from '../../engine/index.ts';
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

function batch(session: Session, start: number) {
  const queue: Cast[] = [];
  for (let i = Math.max(1, start); i <= session.cursor; i++) {
    queue.push(...casts(session.events[i]!, session.states[i - 1]!.players, session.states[i]!.players));
  }
  return queue;
}

export function rollDisplay(scene: T.Scene, lens: T.PerspectiveCamera, refresh: () => void) {
  const set = diceSet();
  const group = new T.Group();
  scene.add(group);
  const root = document.createElement('div');
  root.id = 'pitch-roll';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Dice on the pitch');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const manual = throwControl();
  let dice: ReturnType<typeof set.make>[] = [];
  let timer: number | undefined;
  let until = 0, startTime = 0, duration = 0;
  let last: Session['viewed'] | undefined;
  let changed = false;
  let finalBlock = false;
  let choose: ((index: number) => void) | undefined;

  function remove() {
    root.remove();
    group.clear();
    dice = [];
    changed = true;
    refresh();
  }

  function clear() {
    window.clearTimeout(timer);
    if (dice.length) remove();
    manual.close();
    last = undefined;
    until = 0;
  }

  function ask(session: Session, start: number, side: Side | null, reveal: () => void) {
    if (!side || !document.querySelector<HTMLInputElement>('#manualDice')?.checked) return false;
    const roll = batch(session, start).find(r => r.side === side);
    if (!roll) return false;
    clear();
    manual.open(roll.faces.length, typeof roll.faces[0] === 'string' ? 'Block' : roll.caption.split(' · ')[0]!, reveal);
    return true;
  }

  function show(session: Session, start: number, fast: boolean, pick?: (index: number) => void) {
    if (manual.waiting()) return;
    choose = pick;
    if (last === session.viewed) return;
    const prompt = session.viewed.prompt;
    if (last?.prompt?.kind === 'blockReroll' && prompt?.kind === 'blockDie' &&
        session.states[session.cursor - 1] === last && !session.events[session.cursor]!.some(e => e.type === 'blockDice')) {
      last = session.viewed;
      until = 0;
      return;
    }
    const flick = manual.take();
    clear();
    const state = session.viewed;
    last = state;
    const queue = batch(session, start);
    const pinned = prompt && ['reroll', 'blockReroll', 'blockDie'].includes(prompt.kind);
    const existing = queue.length === 0;
    if (existing && (prompt?.kind === 'blockDie' || prompt?.kind === 'blockReroll')) {
      const target = state.players.find(p => p.id === prompt.targetId)?.pos;
      const side = state.players.find(p => p.id === prompt.attackerId)?.side;
      if (target && side) queue.push({ at: target, side, faces: prompt.dice, caption: prompt.dice.map(faceName).join(' / ') });
    }
    if (!queue.length) return;
    const quick = fast && !flick;
    const step = quick ? 260 : 1510;
    if (quick || (pinned && !flick)) queue.splice(0, queue.length - 1);
    const occupied = state.players.flatMap(p => p.pos ? [centre(state.format, p.pos)] : []);
    if (!state.ball.carrier && state.ball.pos) occupied.push(centre(state.format, state.ball.pos));
    until = performance.now() + step * queue.length;
    function next() {
      const roll = queue.shift()!;
      const right = new T.Vector3(1, 0, 0).applyQuaternion(lens.quaternion);
      const yaw = Math.atan2(-right.z, right.x);
      const paths = toss(state.format, centre(state.format, roll.at), occupied, roll.faces.length,
        yaw, flick ?? { x: .6, z: -1.6 }, session.cursor + queue.length);
      group.clear();
      finalBlock = !queue.length && typeof roll.faces[0] === 'string';
      dice = roll.faces.map((value, i) => set.make(value, roll.side, paths[i]!, roll.caption));
      group.add(...dice.map(d => d.mesh));
      dice.forEach((d, i) => { d.label.onclick = () => { if (!duration && dice[i] === d) choose?.(i); }; });
      root.replaceChildren(...dice.map(d => d.label));
      document.getElementById('tableHud')!.prepend(root);
      startTime = performance.now();
      duration = quick || reduced.matches || existing ? 0 : Math.min(1020, paths[0]!.length * 1000 / 120);
      root.classList.toggle('rolling', duration > 0);
      changed = true;
      refresh();
      if (queue.length) timer = window.setTimeout(next, step);
      else if (!pinned) timer = window.setTimeout(remove, quick ? 550 : 2900);
    }
    next();
  }

  function tick(now: number, w: number, h: number) {
    const updated = changed;
    changed = false;
    if (!dice.length) return { updated, moving: false };
    const t = duration ? T.MathUtils.clamp((now - startTime) / duration, 0, 1) : 1;
    if (updated || duration) for (const die of dice) die.sample(t);
    if (t < 1) return { updated: true, moving: true };
    const justLanded = duration > 0;
    duration = 0;
    if (justLanded) root.classList.remove('rolling');
    lens.updateMatrixWorld();
    // Keep each result anchored to its own die, even when the camera turns.
    const labels: { x: number; y: number }[] = [];
    for (const { mesh, label } of dice) {
      const p = mesh.position.clone().project(lens);
      label.hidden = Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || Math.abs(p.z) > 1;
      if (label.hidden) continue;
      const x = T.MathUtils.clamp((1 + p.x) * w / 2, 64, w - 64);
      const radius = h * .55 / (2 * Math.tan(T.MathUtils.degToRad(lens.fov / 2)) * mesh.position.distanceTo(lens.position));
      const base = (1 - p.y) * h / 2;
      const dir = base + radius + 110 > h ? -1 : 1;
      let y = base + dir * (radius + 17);
      while (labels.some(other => Math.abs(other.x - x) < 121 && Math.abs(other.y - y) < 30)) y += dir * 31;
      labels.push({ x, y });
      label.disabled = !choose || !finalBlock;
      if (!label.disabled) {
        label.style.setProperty('--offset-x', (1 + p.x) * w / 2 - x + 'px');
        label.style.setProperty('--offset-y', base - y + 'px');
        label.style.setProperty('--diameter', Math.max(26, radius * 1.63) + 'px');
      }
      label.style.left = Math.round(x) + 'px';
      label.style.top = Math.round(y) + 'px';
    }
    return { updated: updated || justLanded, moving: false };
  }
  return { clear, show, ask, tick, group, waiting: manual.waiting, wait: () => Math.max(0, until - performance.now()) };
}
