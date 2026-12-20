import {
  ballSquare,
  onPitch,
  playerAt,
  sameSquare,
  sequenceChance,
  rerollsFor,
  sq,
  type GameState,
  type Player,
  type Square,
} from '../../engine/index.ts';
import { grid, address } from './grid.ts';
import { drawInk, type Mark } from '../coaching/chalk.ts';
import { sculptFor } from '../tabletop/sculpt.ts';
import { movePreview, routeMap, rollsAlong, type MovePreview } from '../preview.ts';
import type { Highlight } from '../board.ts';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const art = import.meta.glob<string>('../tabletop/models/*.png', { eager: true, query: '?url', import: 'default' });
export const image = (s: GameState, p: Player) => art['../tabletop/models/' + sculptFor(p, s.players) + '.png']!;
export const role = (p: Player) => p.position.split(' ').at(-1)!;
export const name = (p: Player) => role(p) + ' #' + p.id.slice(1);
export const field = $('field');
const men = $('men');
let terrain = '';
export let wide = false;
let cols = 0,
  rows = 0;
const scale = 64;
let layout = grid(0, 0, false);
const project = (s: Square) => layout.project(s);
let pinned: Square | null = null;
let lit: Element[] = [];
function labels(node: HTMLElement, values: string[]) {
  node.replaceChildren(
    ...values.map((value) => {
      const tick = document.createElement('span');
      tick.textContent = value;
      return tick;
    }),
  );
}
export function highlight(hover: Square | null) {
  const cell = hover ?? pinned;
  const tag = $('square');
  const id = cell ? address(cell) : '';
  if (tag.textContent === id) return;
  tag.textContent = id;
  for (const el of lit) el.classList.remove('lit');
  lit = [];
  if (!cell) return;
  const { x, y } = project(cell);
  lit = [$('columns').children[x]!, $('rows').children[y]!];
  for (const el of lit) el.classList.add('lit');
}
const crop = (v: number, max: number) => Math.min(max - 1, Math.max(0, v));
export function hit(x: number, y: number, s: GameState, magnet: boolean) {
  const r = field.getBoundingClientRect();
  const u = ((x - r.left) / r.width) * cols,
    v = ((y - r.top) / r.height) * rows;
  if (u < -0.15 || u > cols + 0.15 || v < -0.15 || v > rows + 0.15) return null;
  const cell = layout.unproject(crop(Math.floor(u), cols), crop(Math.floor(v), rows));
  if (!magnet || playerAt(s, cell)) return cell;
  let result = cell,
    best = 0.85;
  for (const p of s.players) {
    if (!p.pos || p.location !== 'pitch') continue;
    const a = project(p.pos),
      d = Math.hypot(u - a.x - 0.5, v - a.y - 0.44);
    if (d < best) {
      result = p.pos;
      best = d;
    }
  }
  return result;
}
function place(node: HTMLElement, s: Square) {
  const { x, y } = project(s);
  node.style.left = ((x + 0.5) / cols) * 100 + '%';
  node.style.top = ((y + 0.5) / rows) * 100 + '%';
}
const piece = (id: string) => $('man-' + id);
function surface(id: string) {
  const canvas = $<HTMLCanvasElement>(id);
  if (canvas.width !== cols * scale || canvas.height !== rows * scale) {
    canvas.width = cols * scale;
    canvas.height = rows * scale;
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.clearRect(0, 0, cols, rows);
  return g;
}
function drawField(s: GameState) {
  const { length: l, width: w, endZoneDepth: end, wideZoneWidth: wing, setupDepth: los } = s.format;
  const g = surface('turf');
  const base = '#155449',
    chalk = '#dfefd5';
  g.save();
  if (!wide) {
    g.translate(0, l);
    g.rotate(-Math.PI / 2);
  }
  g.fillStyle = base;
  g.fillRect(0, 0, l, w);
  for (let x = 0; x < l; x++) {
    g.fillStyle = x % 4 < 2 ? '#ffffff08' : '#0000000a';
    g.fillRect(x, 0, 1, w);
  }
  const shade = g.createRadialGradient(l / 2, w / 2, w * 0.1, l / 2, w / 2, l * 0.57);
  shade.addColorStop(0, '#ffffff0b');
  shade.addColorStop(1, '#00081155');
  g.fillStyle = shade;
  g.fillRect(0, 0, l, w);
  for (const home of [true, false]) {
    g.save();
    if (!home) {
      g.translate(l, w);
      g.rotate(Math.PI);
    }
    g.fillStyle = home ? '#25579e' : '#ac422b';
    g.fillRect(0, 0, end, w);
    g.fillStyle = '#ffffff13';
    for (let i = 0; i < w * 2; i++) {
      g.beginPath();
      g.moveTo(0, i / 2);
      g.lineTo(end, i / 2 - 0.36);
      g.lineTo(end, i / 2 - 0.12);
      g.lineTo(0, i / 2 + 0.24);
      g.fill();
    }
    g.translate(end / 2, w / 2);
    g.rotate(Math.PI / 2);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 40px Arial';
    g.scale(0.018, 0.016);
    g.fillStyle = '#fff4daef';
    g.fillText('T O U C H D O W N', 0, 1);
    g.restore();
  }
  function line(x: number, y: number, X: number, Y: number, n: number, colour: string) {
    g.strokeStyle = colour;
    g.lineWidth = n;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(X, Y);
    g.stroke();
  }
  for (let x = 0; x <= l; x++) line(x, 0, x, w, 0.019, '#fff8dc26');
  for (let y = 0; y <= w; y++) line(0, y, l, y, 0.019, '#fff8dc26');
  for (let x = end; x <= l - end; x++)
    for (let y = 1; y < w; y++) {
      line(x - 0.065, y, x + 0.065, y, 0.033, chalk + '84');
      line(x, y - 0.065, x, y + 0.065, 0.033, chalk + '84');
    }
  for (const x of [end, l - end, los, l - los]) line(x, 0, x, w, 0.052, chalk + 'cc');
  g.setLineDash([0.26, 0.21]);
  for (const y of [wing, w - wing]) line(end, y, l - end, y, 0.035, chalk + '92');
  g.setLineDash([]);
  g.save();
  g.translate(l / 2, w / 2);
  if (!wide) g.rotate(Math.PI / 2);
  g.strokeStyle = chalk + '63';
  g.lineWidth = 0.06;
  for (const r of [1.46, 1.32]) {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.fillStyle = chalk + '60';
  g.transform(1, 0, -0.16, 1, 0, 0);
  g.fill(new Path2D('M-.68-.77H.65V-.46L-.1.8H-.57L.16-.4H-.68ZM-1-.18H-.16L-.35.09H-1Z'));
  g.restore();
  g.restore();
  {
    const grain = g.getImageData(0, 0, g.canvas.width, g.canvas.height);
    const a = grain.data;
    let n = 123;
    for (let i = 0; i < a.length; i += 4) {
      n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
      const d = (n / 4294967296 - 0.5) * 16;
      for (let j = i; j < i + 3; j++) a[j] = a[j]! + d;
    }
    g.putImageData(grain, 0, 0);
  }
}
export interface Frame {
  s: GameState;
  selected: string | null;
  highlights: Highlight[];
  marks: Mark[];
  run: Square[];
  preview: MovePreview | null;
  aim: Square | null;
  canWalk: boolean;
}
const oddsCache = new WeakMap<GameState, Map<string, number>>();
function squareChance(s: GameState, p: Player, at: Square, base: number) {
  const secure = s.activation?.kind === 'secure';
  if (!secure && (!p.veteran || p.veteranUsed)) return base;
  let cache = oddsCache.get(s);
  if (!cache) oddsCache.set(s, (cache = new Map()));
  const key = p.id + ':' + at.x + ',' + at.y;
  const old = cache.get(key);
  if (old !== undefined) return old;
  const route = movePreview(s, p, at);
  if (!route) return base;
  let chance = route.chance;
  if (secure) {
    const { steps } = rollsAlong(s, p, route.path, s.activation!.maLeft);
    for (const step of steps)
      if (step.kind === 'pickup') {
        step.kind = 'secure';
        step.mod = 0;
      }
    chance = sequenceChance(p, steps, { ...rerollsFor(s, p), team: 0 });
  }
  cache.set(key, chance);
  return chance;
}
let lastState: GameState | undefined;
export function paint(view: Frame) {
  const { s, aim, selected, marks, preview } = view;
  const stage = $('stage'),
    W = stage.clientWidth,
    H = stage.clientHeight;
  if (!W || !H) return;
  wide = W / H > 1.17;
  cols = wide ? s.format.length : s.format.width;
  rows = wide ? s.format.width : s.format.length;
  const pad = 30;
  const cell = Math.min((W - pad) / cols, (H - pad) / rows);
  const w = Math.min(W - pad, cell * cols * (wide ? 1.05 : 1.31));
  const h = Math.min(H - pad, cell * rows * (wide ? 1.24 : 1.04));
  const unit = Math.min(w / cols, h / rows);
  field.style.width = w + 'px';
  field.style.height = h + 'px';
  field.style.setProperty('--cell', unit + 'px');
  const key = [cols, rows, wide].join('-');
  if (key !== terrain) {
    terrain = key;
    layout = grid(cols, rows, wide);
    labels($('columns'), layout.columns);
    labels($('rows'), layout.ranks);
    $('square').textContent = '';
    drawField(s);
  }
  const g = surface('lines');
  const fill = (p: Square, c: string, inset = 0.04) => {
    const t = project(p);
    g.fillStyle = c;
    g.fillRect(t.x + inset, t.y + inset, 1 - 2 * inset, 1 - 2 * inset);
  };
  const text = (p: Square, t: string, c: string, size = 0.43) => {
    const a = project(p);
    g.save();
    g.translate(a.x + 0.5, a.y + 0.53);
    g.scale(size / 32, size / 32);
    g.fillStyle = c;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 32px Arial';
    g.lineWidth = 5;
    g.strokeStyle = '#091616b5';
    g.strokeText(t, 0, 0);
    g.fillText(t, 0, 0);
    g.restore();
  };
  const person = s.players.find((p) => p.id === selected);
  const target = aim ?? marks.find((m) => m.ink === 'ghost')?.points[0] ?? marks.at(-1)?.points.at(-1) ?? person?.pos;
  pinned = target && onPitch(s.format, target) ? target : null;
  highlight(null);
  if (person && view.canWalk) {
    g.save();
    g.globalAlpha = 0.6;
    for (const r of routeMap(s, person)?.values() ?? []) {
      if (!r.path.length) continue;
      const p = r.square;
      const chance = squareChance(s, person, p, r.chance);
      const ok = chance >= 1;
      fill(p, ok ? '#76ffcb31' : chance >= 0.65 ? '#ffca4957' : '#ff655365', 0.05);
      const rounded = Math.round(chance * 100);
      const n = ok ? '•' : rounded === 100 ? '>99' : rounded === 0 && chance > 0 ? '<1' : String(rounded);
      text(p, n, ok ? '#bef5de' : '#ffe494', ok ? 0.48 : 0.45);
    }
    g.restore();
  }
  for (const { square, kind } of view.highlights) {
    if (!onPitch(s.format, square)) continue;
    const strong = kind === 'target' || kind === 'push';
    fill(square, strong ? '#ff994586' : '#64cefa40');
    if (strong) {
      const a = project(square);
      g.strokeStyle = '#ffde76';
      g.lineWidth = 0.085;
      g.strokeRect(a.x + 0.03, a.y + 0.03, 0.94, 0.94);
    }
  }
  const corner = (p: Square) => {
    const u = project(p);
    return sq(u.x * scale, u.y * scale);
  };
  if (view.run.length) {
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    for (const point of view.run) {
      const u = project(point);
      g.lineTo(u.x + 0.5, u.y + 0.5);
    }
    g.strokeStyle = '#1a281b';
    g.lineWidth = 0.16;
    g.stroke();
    g.setLineDash([0.3, 0.19]);
    g.strokeStyle = '#ffda72';
    g.lineWidth = 0.09;
    g.stroke();
    const end = project(view.run.at(-1)!);
    g.setLineDash([]);
    g.beginPath();
    g.arc(end.x + 0.5, end.y + 0.5, 0.28, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }
  if (aim) fill(aim, '#ffda596f', 0);
  g.save();
  g.resetTransform();
  drawInk(g, marks, scale, corner);
  if (preview) drawInk(g, [{ ink: 'move', points: [preview.from, ...preview.path] }], scale, corner);
  g.restore();
  if (preview)
    for (const r of preview.rolls) {
      const a = project(r.square);
      g.fillStyle = '#241e1a';
      g.beginPath();
      g.arc(a.x + 0.5, a.y + 0.5, 0.38, 0, 7);
      g.fill();
      text(r.square, r.need + '+', '#fff0ac', 0.44);
    }

  for (const p of s.players) {
    let node = piece(p.id);
    if (!node) {
      node = document.createElement('div');
      node.id = 'man-' + p.id;
      men.append(node);
    }
    node.hidden = !p.pos || p.location !== 'pitch';
    if (!p.pos || node.hidden) continue;
    const at = project(p.pos);
    node.style.zIndex = String(10 + at.y);
    const badge = role(p)[0] + p.id.slice(1);
    if (node.textContent !== badge) node.innerHTML = '<b>' + badge + '</b><i></i>';
    node.title = name(p) + ' · ' + address(p.pos);
    node.className = [
      'player',
      p.side,
      p.stance,
      selected === p.id ? 'selected' : '',
      p.activated && p.side === s.active ? 'spent' : '',
      s.ball.carrier === p.id ? 'carrier' : '',
      view.highlights.some((h) => h.kind === 'target' && sameSquare(p.pos!, h.square)) ? 'target' : '',
    ].join(' ');
    place(node, p.pos);
    if (lastState && lastState !== s && !reduced.matches) {
      const old = lastState.players.find((q) => q.id === p.id)?.pos;
      if (old && !sameSquare(old, p.pos)) {
        const a = project(old),
          dx = ((a.x - at.x) * w) / cols,
          dy = ((a.y - at.y) * h) / rows;
        node.animate(
          [
            { translate: dx + 'px ' + dy + 'px' },
            { translate: dx * 0.42 + 'px ' + (dy * 0.42 - unit * 0.38) + 'px', scale: 1.18 },
            { translate: '0 0' },
          ],
          { duration: 180, easing: 'ease-out' },
        );
      }
    }
  }
  lastState = s;
  const ball = $('football'),
    b = ballSquare(s);
  ball.hidden = !b;
  if (b) {
    place(ball, b);
    ball.className = s.ball.carrier ? 'carried' : '';
  }
}
