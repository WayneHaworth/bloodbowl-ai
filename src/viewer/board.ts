// Canvas drawing of the pitch, players and ball, plus mapping clicks back to
// squares. In a portrait container the pitch is drawn upright (home end zone
// at the bottom) so squares stay large enough to tap on a phone.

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

export interface BoardView {
  state: GameState;
  highlights: Highlight[];
  selected: string | null;
  overlay?: Overlay | null;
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

    if (view.overlay) this.drawOverlay(view.overlay);

    for (const h of view.highlights) {
      const p = this.px(h.square);
      ctx.fillStyle = HIGHLIGHT[h.kind];
      ctx.fillRect(p.x + 1, p.y + 1, cell - 2, cell - 2);
    }

    const st = view.state;
    for (const pl of st.players) {
      if (pl.location !== 'pitch' || !pl.pos) continue;
      this.drawPlayer(pl, pl.id === view.selected, st.phase === 'turn' && pl.side === st.active && pl.activated);
    }
    const carrier = st.ball.carrier ? st.players.find((p) => p.id === st.ball.carrier) : undefined;
    if (carrier?.pos) {
      const p = this.px(carrier.pos);
      this.drawBall(p.x + cell * 0.76, p.y + cell * 0.76, cell * 0.17);
    } else if (st.ball.pos) {
      const p = this.px(st.ball.pos);
      this.drawBall(p.x + cell / 2, p.y + cell / 2, cell * 0.2);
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

  private drawOverlay(o: Overlay): void {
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
          ctx.fillRect(p.x + 1, p.y + 1, cell - 2, cell - 2);
          ctx.fillStyle = '#fff';
          ctx.fillText(`${Math.round(v * 100)}`, p.x + cell / 2, p.y + cell * 0.78);
        } else if (o.kind === 'chance') {
          // Red (risky) through amber; certain squares get a pale wash.
          // Certain squares get a pale wash (green would vanish on the pitch).
          const hue = Math.round(v * 60);
          ctx.fillStyle = v >= 0.999 ? 'rgba(255, 255, 255, 0.16)' : `hsla(${hue}, 80%, 45%, 0.55)`;
          ctx.fillRect(p.x + 1, p.y + 1, cell - 2, cell - 2);
          if (v < 0.999) {
            ctx.fillStyle = '#fff';
            ctx.fillText(`${Math.round(v * 100)}`, p.x + cell / 2, p.y + cell * 0.78);
          }
        } else {
          ctx.fillStyle = `rgba(230, 80, 60, ${Math.min(0.65, 0.18 + v * 0.14)})`;
          ctx.fillRect(p.x + 1, p.y + 1, cell - 2, cell - 2);
          ctx.fillStyle = '#fff';
          ctx.fillText(String(v), p.x + cell / 2, p.y + cell * 0.78);
        }
      }
    ctx.restore();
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
