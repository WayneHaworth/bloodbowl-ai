// Canvas drawing of the pitch, players and ball, plus mapping clicks back to
// squares. In a portrait container the pitch is drawn upright (home end zone
// at the bottom) so squares stay large enough to tap on a phone.

import { drawInk, type Mark } from './coaching/chalk.ts';
import {
  isEndZoneOf,
  isLineOfScrimmage,
  isWideZone,
  sq,
  type FormatConfig,
  type GameState,
  type Player,
  type Square,
} from '../engine/index.ts';

export type HighlightKind = 'move' | 'target' | 'push' | 'pass' | 'place' | 'kick' | 'path';

export interface Highlight {
  square: Square;
  kind: HighlightKind;
}

/**
 * A debug layer: one number per square ([x][y]), NaN for blank. 'chance'
 * values are 0..1 and drawn as percentages; 'count' values as small numbers.
 */
export interface Overlay {
  values: number[][];
  /** chance: higher is better (green to red). danger: higher is worse. count: small numbers. */
  kind: 'chance' | 'count' | 'danger';
}

/** A chalked route: the squares walked and a die badge on each square that needs a roll. */
export interface ChalkPath {
  from: Square;
  path: Square[];
  rolls: { square: Square; need: number }[];
  /** 'plan' is the coach's suggestion: dashed and amber. */
  tone: 'move' | 'plan';
}

export interface BoardView {
  state: GameState;
  highlights: Highlight[];
  selected: string | null;
  overlay?: Overlay | null;
  /** Reachable squares and the chance of getting there (1 = no rolls). */
  reach?: { square: Square; chance: number }[];
  chalk?: ChalkPath | null;
  /** Squares to ring: a player the coach suggests, or the target of a preview. */
  rings?: { square: Square; tone: 'plan' | 'target' }[];
  hover?: Square | null;
  marks?: readonly Mark[];
}

/** Position without the team prefix: 'Human Blitzer' becomes 'Blitzer'. */
export const shortPosition = (position: string): string => position.split(' ').pop() ?? position;

export const TEAM_COLOURS = { home: '#4a78c2', away: '#c4553a' } as const;

const HIGHLIGHT: Record<HighlightKind, string> = {
  move: 'rgba(255, 255, 255, 0.22)',
  path: 'rgba(255, 255, 255, 0.38)',
  target: 'rgba(230, 80, 60, 0.45)',
  push: 'rgba(245, 200, 70, 0.45)',
  pass: 'rgba(120, 190, 255, 0.35)',
  place: 'rgba(255, 255, 255, 0.16)',
  kick: 'rgba(245, 200, 70, 0.22)',
};

export class Board {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private format: FormatConfig | null = null;
  private cell = 30;
  private vertical = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  /** Size the canvas to fit its container. Call on load and on resize. */
  layout(f: FormatConfig, width: number, maxHeight: number): void {
    this.format = f;
    this.vertical = width < 640 && width < maxHeight;
    const cols = this.vertical ? f.width : f.length;
    const rows = this.vertical ? f.length : f.width;
    this.cell = Math.max(14, Math.floor(Math.min(width / cols, maxHeight / rows)));
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = cols * this.cell * dpr;
    this.canvas.height = rows * this.cell * dpr;
    this.canvas.style.width = `${cols * this.cell}px`;
    this.canvas.style.height = `${rows * this.cell}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** Top-left pixel of a square. */
  private px(s: Square): { x: number; y: number } {
    const f = this.format!;
    return this.vertical ? { x: s.y * this.cell, y: (f.length - 1 - s.x) * this.cell } : { x: s.x * this.cell, y: s.y * this.cell };
  }

  squareAt(clientX: number, clientY: number): Square | null {
    const f = this.format;
    if (!f) return null;
    const r = this.canvas.getBoundingClientRect();
    const cx = Math.floor((clientX - r.left) / this.cell);
    const cy = Math.floor((clientY - r.top) / this.cell);
    const s = this.vertical ? sq(f.length - 1 - cy, cx) : sq(cx, cy);
    return s.x >= 0 && s.x < f.length && s.y >= 0 && s.y < f.width ? s : null;
  }

  draw(view: BoardView): void {
    const f = view.state.format;
    const { ctx, cell } = this;
    for (let x = 0; x < f.length; x++) {
      for (let y = 0; y < f.width; y++) {
        const s = sq(x, y);
        const light = (x + y) % 2 === 0;
        let fill = light ? '#3f7d3a' : '#447f3f';
        if (isWideZone(f, s)) fill = light ? '#386f34' : '#3b7237';
        if (isEndZoneOf(f, 'home', s) || isEndZoneOf(f, 'away', s)) fill = light ? '#2f5f2b' : '#31622d';
        if (isLineOfScrimmage(f, 'home', s) || isLineOfScrimmage(f, 'away', s)) fill = light ? '#4a8744' : '#4d8a47';
        const p = this.px(s);
        ctx.fillStyle = fill;
        ctx.fillRect(p.x, p.y, cell, cell);
      }
    }
    // Lines: end zones and lines of scrimmage solid, wide zones faint.
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 2;
    for (const b of [f.endZoneDepth, f.setupDepth, f.length - f.setupDepth, f.length - f.endZoneDepth]) this.lengthLine(b);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    for (const b of [f.wideZoneWidth, f.width - f.wideZoneWidth]) this.widthLine(b);

    this.drawGround(view);
    const st = view.state;
    for (const pl of st.players) {
      if (pl.location !== 'pitch' || !pl.pos) continue;
      this.drawPlayer(pl, pl.id === view.selected, st.phase === 'turn' && pl.side === st.active && pl.activated && st.activation?.playerId !== pl.id);
    }
    this.drawMarks(view);
    const carrier = st.ball.carrier ? st.players.find((p) => p.id === st.ball.carrier) : undefined;
    if (carrier?.pos) {
      const p = this.px(carrier.pos);
      this.drawBall(p.x + cell * 0.76, p.y + cell * 0.76, cell * 0.17);
    } else if (st.ball.pos) {
      const p = this.px(st.ball.pos);
      this.drawBall(p.x + cell / 2, p.y + cell / 2, cell * 0.2);
    }
  }

  /** Transparent, landscape texture in pitch coordinates for the tabletop. */
  drawGuides(view: BoardView): void {
    const f = view.state.format;
    const cell = 64;
    this.format = f;
    this.vertical = false;
    this.cell = cell;
    if (this.canvas.width !== f.length * cell || this.canvas.height !== f.width * cell) {
      this.canvas.width = f.length * cell;
      this.canvas.height = f.width * cell;
    }
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawGround(view, 0);
    this.drawMarks(view);
  }

  private wash(p: { x: number; y: number }, pad: number) {
    // A continuous wash under the tabletop grid. Preserve the 2D cell gutters.
    this.ctx.fillRect(p.x + pad, p.y + pad, this.cell - 2 * pad, this.cell - 2 * pad);
  }

  private drawGround(view: BoardView, pad = 1): void {
    const ctx = this.ctx;
    if (view.overlay) this.drawOverlay(view.overlay, pad);
    if (view.reach) this.drawReach(view.reach, pad);

    for (const h of view.highlights) {
      const p = this.px(h.square);
      ctx.fillStyle = HIGHLIGHT[h.kind];
      this.wash(p, pad);
    }
  }

  private drawMarks(view: BoardView): void {
    const { ctx, cell } = this;
    for (const r of view.rings ?? []) this.drawRing(r.square, r.tone);
    if (view.chalk) this.drawChalk(view.chalk);
    if (view.marks?.length) drawInk(ctx, view.marks, cell, s => this.px(s));
    if (view.hover) {
      const p = this.px(view.hover);
      ctx.strokeStyle = 'rgba(244, 240, 228, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(p.x + 1.5, p.y + 1.5, cell - 3, cell - 3);
    }
  }

  /** A line across the pitch at length boundary b (between x = b-1 and x = b). */
  private lengthLine(b: number): void {
    const f = this.format!;
    const { ctx, cell } = this;
    ctx.beginPath();
    if (this.vertical) {
      const y = (f.length - b) * cell;
      ctx.moveTo(0, y);
      ctx.lineTo(f.width * cell, y);
    } else {
      ctx.moveTo(b * cell, 0);
      ctx.lineTo(b * cell, f.width * cell);
    }
    ctx.stroke();
  }

  private widthLine(b: number): void {
    const f = this.format!;
    const { ctx, cell } = this;
    ctx.beginPath();
    if (this.vertical) {
      ctx.moveTo(b * cell, 0);
      ctx.lineTo(b * cell, f.length * cell);
    } else {
      ctx.moveTo(0, b * cell);
      ctx.lineTo(f.length * cell, b * cell);
    }
    ctx.stroke();
  }

  private drawPlayer(pl: Player, selected: boolean, activated: boolean): void {
    const { ctx, cell } = this;
    const p = this.px(pl.pos!);
    const cx = p.x + cell / 2;
    const cy = p.y + cell / 2;
    const r = cell * 0.36;
    const down = pl.stance !== 'standing';
    ctx.save();
    ctx.globalAlpha = activated ? 0.6 : 1;
    if (down) {
      // Knocked over: a flattened, hollow token.
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r * 0.6, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(20,20,20,0.55)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = TEAM_COLOURS[pl.side];
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = TEAM_COLOURS[pl.side];
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.stroke();
    }
    ctx.fillStyle = down ? '#e6e6e6' : '#ffffff';
    ctx.font = `600 ${Math.round(cell * 0.36)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shortPosition(pl.position).charAt(0).toUpperCase(), cx, cy + 1);
    if (pl.stance === 'stunned') {
      ctx.font = `600 ${Math.round(cell * 0.26)}px system-ui, sans-serif`;
      ctx.fillStyle = '#f5c846';
      ctx.fillText('z', p.x + cell * 0.8, p.y + cell * 0.22);
    }
    ctx.restore();
    if (selected) {
      ctx.beginPath();
      ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#f5c846';
      ctx.stroke();
    }
  }

  private drawOverlay(o: Overlay, pad: number): void {
    const { ctx, cell } = this;
    const f = this.format!;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.max(9, Math.round(cell * 0.28))}px system-ui, sans-serif`;
    for (let x = 0; x < f.length; x++)
      for (let y = 0; y < f.width; y++) {
        const v = o.values[x]?.[y];
        if (v === undefined || Number.isNaN(v) || (o.kind === 'count' && v === 0)) continue;
        const p = this.px(sq(x, y));
        if (o.kind === 'danger') {
          // Clear when safe, deepening red as the knock-down chance rises.
          if (v < 0.005) continue;
          ctx.fillStyle = `rgba(230, 70, 50, ${0.12 + Math.min(1, v) * 0.6})`;
          this.wash(p, pad);
          ctx.fillStyle = '#fff';
          ctx.fillText(`${Math.round(v * 100)}`, p.x + cell / 2, p.y + cell * 0.78);
        } else if (o.kind === 'chance') {
          // Red (risky) through amber; certain squares get a pale wash.
          // Certain squares get a pale wash (green would vanish on the pitch).
          const hue = Math.round(v * 60);
          ctx.fillStyle = v >= 0.999 ? 'rgba(255, 255, 255, 0.16)' : `hsla(${hue}, 80%, 45%, 0.55)`;
          this.wash(p, pad);
          if (v < 0.999) {
            ctx.fillStyle = '#fff';
            ctx.fillText(`${Math.round(v * 100)}`, p.x + cell / 2, p.y + cell * 0.78);
          }
        } else {
          ctx.fillStyle = `rgba(230, 80, 60, ${Math.min(0.65, 0.18 + v * 0.14)})`;
          this.wash(p, pad);
          ctx.fillStyle = '#fff';
          ctx.fillText(String(v), p.x + cell / 2, p.y + cell * 0.78);
        }
      }
    ctx.restore();
  }

  /** Where the selected player can get to, washed by risk: chalk for certain, amber, then red. */
  private drawReach(reach: { square: Square; chance: number }[], pad: number): void {
    const { ctx, cell } = this;
    ctx.save();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `600 ${Math.max(9, Math.round(cell * 0.24))}px system-ui, sans-serif`;
    for (const r of reach) {
      const p = this.px(r.square);
      if (r.chance >= 0.999) {
        ctx.fillStyle = pad ? 'rgba(244, 240, 228, 0.16)' : 'rgba(203, 240, 183, 0.085)';
        this.wash(p, pad);
        continue;
      }
      // Risky squares: darken a touch and mark with a coloured bar and number,
      // so amber never mixes with the grass into brown.
      const tone = r.chance >= 0.67 ? '#f0b43c' : '#ff7a5c';
      ctx.fillStyle = 'rgba(10, 20, 10, 0.22)';
      this.wash(p, pad);
      ctx.fillStyle = tone;
      ctx.fillRect(p.x + 3, p.y + cell - 5, (cell - 6) * Math.max(0.08, r.chance), 2.5);
      ctx.fillText(`${Math.round(r.chance * 100)}`, p.x + cell - 4, p.y + cell - 8);
    }
    ctx.restore();
  }

  /** The coach's chalk line: centre to centre, with a die on every square that needs a roll. */
  private drawChalk(c: ChalkPath): void {
    const { ctx, cell } = this;
    const mid = (s: Square): { x: number; y: number } => {
      const p = this.px(s);
      return { x: p.x + cell / 2, y: p.y + cell / 2 };
    };
    const pts = [c.from, ...c.path].map(mid);
    const plan = c.tone === 'plan';
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Two passes, slightly offset, give the line a hand-drawn chalk edge.
    for (const [w, a, off] of [
      [cell * 0.11, 0.35, 0.8],
      [cell * 0.065, 0.95, 0],
    ] as const) {
      ctx.beginPath();
      pts.forEach((q, i) => (i ? ctx.lineTo(q.x + off, q.y - off) : ctx.moveTo(q.x + off, q.y - off)));
      ctx.lineWidth = w;
      ctx.strokeStyle = plan ? `rgba(245, 190, 70, ${a})` : `rgba(244, 240, 228, ${a})`;
      ctx.setLineDash(plan ? [cell * 0.18, cell * 0.14] : []);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    const end = pts.at(-1)!;
    ctx.beginPath();
    ctx.arc(end.x, end.y, cell * 0.13, 0, Math.PI * 2);
    ctx.fillStyle = plan ? '#f5be46' : '#f4f0e4';
    ctx.fill();
    // Die badges: a small square die with the number needed.
    const size = Math.max(16, cell * 0.42);
    ctx.font = `700 ${Math.round(size * 0.5)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const seen = new Map<string, number>();
    for (const r of c.rolls) {
      const k = `${r.square.x},${r.square.y}`;
      const n = seen.get(k) ?? 0;
      seen.set(k, n + 1);
      const p = this.px(r.square);
      const x = p.x + cell * 0.08 + n * (size + 2);
      const y = p.y + cell * 0.08;
      ctx.fillStyle = '#f4f0e4';
      ctx.strokeStyle = 'rgba(20, 22, 24, 0.7)';
      ctx.lineWidth = 1;
      this.roundRect(x, y, size, size, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = r.need >= 5 ? '#b3341f' : r.need >= 4 ? '#8a5a00' : '#1d2124';
      ctx.fillText(`${r.need}+`, x + size / 2, y + size / 2 + 0.5);
    }
    ctx.restore();
  }

  private drawRing(s: Square, tone: 'plan' | 'target'): void {
    const { ctx, cell } = this;
    const p = this.px(s);
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x + cell / 2, p.y + cell / 2, cell * 0.45, 0, Math.PI * 2);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = tone === 'plan' ? '#f5be46' : '#e0553f';
    if (tone === 'plan') ctx.setLineDash([cell * 0.12, cell * 0.08]);
    ctx.stroke();
    ctx.restore();
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /** Pixel centre of a square, relative to the canvas (for HTML placed over the board). */
  centre(s: Square): { x: number; y: number } {
    const p = this.px(s);
    return { x: p.x + this.cell / 2, y: p.y + this.cell / 2 };
  }

  get isVertical(): boolean {
    return this.vertical;
  }

  private drawBall(x: number, y: number, r: number): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.25, r, -0.5, 0, Math.PI * 2);
    ctx.fillStyle = '#8a4b22';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#f3e3c3';
    ctx.stroke();
  }
}
