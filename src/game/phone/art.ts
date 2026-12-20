import { col, depth, guards, lanes, mid, percent, price, row, start, width } from './drill.ts';
import { sameSquare, type Square } from '../../engine/index.ts';

export const modes = ['Sling', 'Rip', 'Radio', 'Keys', 'Shadow'];
export const routes = ['West wing', 'The hook', 'Dead centre', 'The seam', 'East wing'];
const icons = [
  'M4 3l8 11 8-11M4 3l8 5 8-5M12 14v7M10 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  'M3 4h18v6a2 2 0 0 0 0 4v6H3v-6a2 2 0 0 0 0-4ZM15 5v2m0 4v2m0 4v2',
  'M2 10v4m5-8v12m5-16v20m5-16v12m5-8v4',
  'M3 4h18v16H3zM9 5v15m6-15v15M7 5v8h3V5m4 0v8h3V5',
  'M12 2a10 10 0 1 0 10 10M12 6a6 6 0 1 0 6 6m-6 0 9-9M12 12h.01',
  'M4 10a8 8 0 1 1 2 8M4 4v6h6',
  'M9 5l-6 6 6 6M3 11h10q7 0 7 8',
  'M4 12h16M14 6l6 6-6 6',
  'M6 6l12 12M18 6 6 18',
  'M3 13l6 6L21 5',
];
export const icon = (i: number) =>
  `<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[i]}"/></svg>`;
export const ball = `<svg viewBox="0 0 100 64" width="85" aria-hidden="true">
  <path fill="#7d2e16" stroke="#341b14" stroke-width="3" d="M3 32Q46-24 97 32Q52 89 3 32Z"/>
  <path fill="#d46634" d="M5 31Q47-21 95 31Q57 21 5 31"/>
  <path d="M5 32Q50 54 95 32" fill="#a8421d"/>
  <path stroke="#fcf0c8" fill="none" stroke-width="6" d="M25 15q-6 17 0 34m50-34q6 17 0 34"/>
  <path stroke="#401d17" stroke-width="3" d="M29 31h42"/>
  <path stroke="#fff7d0" stroke-width="3" d="M35 27v8m7-9v9m7-9v9m7-9v9m7-8v8"/></svg>`;

const series = (n: number, fn: (i: number) => string) => Array.from({ length: n }, (_, i) => fn(i)).join('');
const circle = (x: number, y: number, r: number, fill: string) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const line = (x: number, y: number, X: number, Y: number, stroke: string, w = 1) =>
  `<path d="M${x} ${y}L${X} ${Y}" stroke="${stroke}" stroke-width="${w}"/>`;

// The compressed view leaves room for the controller without scrolling the pitch.
export function point(lane: number, step: number, mode: number) {
  const t = 1 - step / depth;
  const flat = mode === 4;
  return { x: 190 + (flat ? 33 : 21 + 16 * t) * lane, y: flat ? 71 + 266 * t : 98 + 158 * t + 79 * t * t };
}
function xy(s: Square, mode: number) {
  return point(col(s), row(s), mode);
}
function pathD(path: Square[], mode: number) {
  return [start, ...path]
    .map((s, i) => {
      const p = xy(s, mode);
      return (i ? 'L' : 'M') + p.x + ' ' + p.y;
    })
    .join('');
}

function arena(mode: number) {
  const keys = mode === 3;
  const shadow = mode === 4;
  const colors = keys
    ? ['#3a1554', '#fa54b7', '#c0a3ff', '#27173f', '#201333']
    : shadow
      ? ['#071c21', '#205842', '#82ffc1', '#0a2325', '#0c2929']
      : ['#296271', '#ffb76b', '#ffedab', '#19785c', '#218563'];
  const rim = shadow ? 71 : 98;
  const edge = ((shadow ? 33 : 21) * width) / 2;
  const tint = shadow ? '#78fdb1' : keys ? '#cf7fff' : '#e7ffda';
  const lamps = series(
    2,
    (i) =>
      `<g transform="translate(${i ? 330 : 46},24) rotate(${i ? 10 : -10})"><path stroke="#172737" stroke-width="5" d="M0 0v80"/><rect x="-23" y="-12" width="46" height="24" rx="3" fill="#152135"/>${series(10, (j) => circle(((j % 5) - 2) * 8, Math.floor(j / 5) * 9 - 4, 3, '#fff5ce'))}</g>`,
  );
  const horizon = shadow
    ? ''
    : `<rect width="380" height="94" fill="url(#sky)"/>
    ${circle(190, 58, 43, colors[2]!)}
    ${keys ? series(8, (i) => line(143, 34 + 5 * i, 237, 34 + 5 * i, colors[1]!, i * 0.6)) : ''}
    <path d="M0 30L90 53 120 45 183 70 234 46 250 48 320 23 380 50V89H0" fill="${keys ? '#471852' : '#405566'}"/>
    ${lamps}
    <path d="M0 34Q190 97 380 34V99H0" fill="#122533"/>
    <path d="M0 41Q190 104 380 41" fill="none" stroke="${colors[2]}" stroke-width="2"/>
    <path d="M0 49Q190 112 380 49" fill="none" stroke="url(#crowd)" stroke-width="11"/>
    ${series(2, (i) => `<g transform="translate(${i ? 285 : 95},26)"><path stroke="white" stroke-width="2" d="M0 0v37"/><path d="M0 0l24 5-24 8" fill="${keys ? '#04ffeb' : '#ff6145'}"/></g>`)}`;
  return `<defs>
    <linearGradient id="sky" x2="0" y2="1"><stop stop-color="${colors[0]}"/><stop offset="1" stop-color="${colors[1]}"/></linearGradient>
    <pattern id="crowd" width="17" height="8" patternUnits="userSpaceOnUse"><path fill="${colors[1]}" d="M0 0h3v2H0zM6 5h4v2H6z"/><path fill="#ffecbd" d="M11 0h2v2h-2zM2 6h2v2H2z"/></pattern>
    <pattern id="stripes" width="15" height="15" patternUnits="userSpaceOnUse" patternTransform="rotate(32)"><rect width="7" height="15" fill="#fff" opacity=".15"/></pattern>
    <radialGradient id="shade"><stop offset="0" stop-color="#0d1126" stop-opacity="0"/><stop offset="1" stop-color="#030912" stop-opacity=".32"/></radialGradient>
    </defs>
    <rect width="380" height="380" fill="${colors[3]}"/>
    ${horizon}
    ${series(depth + 1, (i) => {
      const a = point(0, depth - i, mode).y;
      const b = point(0, depth - i - 1, mode).y;
      return (
        `<rect x="0" y="${a}" height="${b - a + 0.5}" width="380" fill="${colors[3 + (i % 2)]}"/>` +
        line(0, a, 380, a, tint + '55')
      );
    })}
    ${series(width + 1, (i) => {
      const a = point(i - width / 2, depth, mode);
      const b = point(i - width / 2, 0, mode);
      return line(
        a.x,
        a.y,
        a.x + (b.x - a.x) * 1.3,
        410,
        tint + (i === 0 || i === width ? 'bb' : '35'),
        i === 0 || i === width ? 3 : 1,
      );
    })}
    <rect y="${rim}" width="380" height="300" fill="url(#shade)"/>
    <rect y="${rim - 30}" width="380" height="30" fill="${shadow ? '#27674b' : keys ? '#9935a1' : '#d9773f'}"/>
    <rect y="${rim - 30}" width="380" height="30" fill="url(#stripes)"/>
    <text x="190" y="${rim - 16}" font-size="12" font-weight="1000" letter-spacing="4" text-anchor="middle" fill="white">TOUCHDOWN</text>
    ${line(190 - edge, rim, 190 + edge, rim, '#fffcdf', 3)}
    ${shadow ? series(4, (i) => `<circle cx="190" cy="337" r="${(i + 1) * 77}" fill="none" stroke="#69f2af44" stroke-dasharray="4 4"/>`) : ''}`;
}

function token(home: boolean, scale: number) {
  const fill = home ? '#358cff' : '#ee4a30';
  return `<g transform="scale(${scale})">
    <ellipse cy="9" rx="21" ry="12" fill="#071920" opacity=".54"/>
    <circle cy="3" r="17" fill="#091923" stroke="#0f1c28" stroke-width="3"/>
    <circle r="17" fill="${fill}" stroke="${home ? '#fff095' : '#ffab72'}" stroke-width="2"/>
    <path d="M-15-1A15 15 0 0 1 15-1L0 7Z" fill="#fff" opacity=".22"/>
    <path d="M-10 -2L0 -12 10 -2V9L0 13 -10 9Z" fill="#162435"/>
    ${
      home
        ? `<path fill="#fff6de" d="M-5-15H5L2-6H-2ZM-9-2H9V1H-9ZM-9 4H9V7H-9Z"/>
    <g transform="translate(9 13) rotate(-35)"><ellipse rx="12" ry="7" fill="#a94b24" stroke="#fff1a5" stroke-width="1.8"/><path d="M-5 0h10M0 -3v6" stroke="white" stroke-width="2"/></g>`
        : `<path d="M-14 -4L-20 -17 -7 -9M14 -4L20 -17 7 -9M-10 10L-10 1 -4 10M10 10L10 1 4 10" fill="#fff4cd"/>
    <path d="M-9 -6L-2 -3V0L-9 -2ZM9 -6L2 -3V0L9 -2Z" fill="#fbcb43"/>`
    }
    </g>`;
}

export function pitch(mode: number) {
  return `<svg id="pitch" role="img" aria-label="Run upfield past three defenders. Dots mark each dodge target." viewBox="0 0 380 380" preserveAspectRatio="none">
    ${arena(mode)}
    <g id="tracks"></g>
    ${guards
      .map((g) => {
        const { x, y } = xy(g, mode);
        return `<g transform="translate(${x} ${y})">${token(false, mode === 4 ? 0.79 : 1 - row(g) * 0.055)}</g>`;
      })
      .join('')}
    <g id="runner">${token(true, 1.05)}</g>
    </svg>`;
}
export function locate(s: Square, mode: number) {
  const { x, y } = xy(s, mode);
  return `translate(${x}px,${y}px) scale(${mode === 4 ? 0.86 : 1 - row(s) * 0.06})`;
}

export function tracks(path: Square[], mode: number, blocked: number[]) {
  const color = mode === 3 ? '#63f6ff' : mode === 4 ? '#a1ffba' : '#ffe765';
  const trace = (p: Square[], stroke: string, weight: number, dash = '') =>
    `<path d="${pathD(p, mode)}" fill="none" stroke="${stroke}" stroke-width="${weight}" stroke-dasharray="${dash}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const dots = price(path).rolls;
  return (
    (mode === 3
      ? ''
      : lanes
          .map((p, i) => {
            const { x, y } = xy(p.at(-1)!, mode);
            const off = blocked.includes(i);
            return (
              trace(p, off ? '#f0686866' : '#ffffff65', mode === 4 ? 4 : 2, '3 6') +
              circle(x, y, 6, off ? '#b73d38' : '#102635') +
              (mode === 4
                ? `<text x="${x}" y="25" text-anchor="middle" font-size="16" font-weight="900" fill="${off ? '#ff968c' : '#beffcf'}">${off ? '×' : percent(p) + '%'}</text>`
                : '')
            );
          })
          .join('')) +
    trace(path, '#071823b3', 10) +
    trace(path, color, 5) +
    path
      .map((s, i) => {
        const { x, y } = xy(s, mode);
        const roll = dots.find((r) => sameSquare(s, r.square));
        const r = roll ? 11 : 6;
        return (
          `<circle cx="${x}" cy="${y}" r="${r}" fill="${roll ? '#321b32' : color}" stroke="${roll ? '#ff9f74' : '#10252e'}" stroke-width="2"/>` +
          (roll
            ? `<text x="${x}" y="${y + 4}" fill="white" font-size="11" font-weight="900" text-anchor="middle">${roll.need}+</text>`
            : '') +
          (i === path.length - 1
            ? `<circle cx="${x}" cy="${y}" r="15" fill="none" stroke="${color}" stroke-width="3"/>`
            : '')
        );
      })
      .join('')
  );
}

export function slip(path: Square[]) {
  const coords = (s: Square) => [6 + row(s) * 16, 29 + col(s) * 5];
  return `<svg width="110" height="58" viewBox="0 0 110 58" aria-hidden="true">
    ${guards
      .map((s) => {
        const [x, y] = coords(s);
        return `<path d="M-3 -3l6 6m-6 0 6-6" transform="translate(${x} ${y})" stroke="#dd3a29" stroke-width="2.5"/>`;
      })
      .join('')}
    <path d="M${[start, ...path].map(coords).join('L')}" stroke="currentColor" stroke-width="3" fill="none" stroke-linejoin="round"/>
    ${path
      .map((s) => {
        const [x, y] = coords(s);
        return circle(x!, y!, 3, 'currentColor');
      })
      .join('')}
    ${circle(6, 29, 5, 'currentColor')}</svg>`;
}

export function radio(path: Square[]) {
  const rolls = price(path).rolls;
  return `<svg viewBox="0 0 340 168" role="img" aria-label="Audio trace, taller peaks mean harder dodges">
    ${series(7, (i) => line(20 + i * 50, 0, 20 + i * 50, 168, '#a6ffc433'))}
    ${series(6, (i) => line(0, 14 + i * 28, 340, 14 + i * 28, '#a6ffc433'))}
    ${series(96, (i) => {
      const step = Math.floor(i / 16);
      const roll = rolls.find((r) => sameSquare(path[step]!, r.square));
      const h =
        (roll ? roll.need * 13 : 9) *
        (0.22 + 0.78 * Math.sin((Math.PI * (i % 16)) / 16)) *
        (0.66 + 0.34 * Math.sin(i * 2.4));
      const x = 21 + i * 3.1;
      return line(x, 74 - h, x, 74 + h, roll ? '#ffae6d' : '#8ef4bc', 2);
    })}
    ${path
      .map((s, i) => {
        const roll = rolls.find((r) => sameSquare(s, r.square));
        return `<text x="${45 + i * 50}" y="154" text-anchor="middle" fill="${roll ? '#ffb580' : '#8ef4bc'}" font-size="14" font-weight="bold">${roll ? roll.need + '+' : 'OK'}</text>`;
      })
      .join('')}
    </svg>`;
}
