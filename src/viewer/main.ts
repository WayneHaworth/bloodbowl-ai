// Placeholder viewer until Phase 2. Draws the configured pitch so the Pages
// deploy shows something real from the engine.
import { SEVENS, isEndZoneOf, isLineOfScrimmage, isWideZone, sq } from '../engine';
import './style.css';

const f = SEVENS;
const app = document.querySelector<HTMLElement>('#app')!;
app.innerHTML = `
  <h1>bloodbowl-ai</h1>
  <p>Phase 1: rules engine in progress. ${f.name} pitch, ${f.length} x ${f.width}.</p>
  <canvas id="pitch"></canvas>
  <p class="small">Unofficial, non-commercial fan project. Not affiliated with or endorsed by Games Workshop.</p>
`;

const canvas = document.querySelector<HTMLCanvasElement>('#pitch')!;
const cell = Math.floor(Math.min(window.innerWidth - 32, 720) / f.length);
const dpr = window.devicePixelRatio || 1;
canvas.width = f.length * cell * dpr;
canvas.height = f.width * cell * dpr;
canvas.style.width = `${f.length * cell}px`;
canvas.style.height = `${f.width * cell}px`;
const ctx = canvas.getContext('2d')!;
ctx.scale(dpr, dpr);

for (let x = 0; x < f.length; x++) {
  for (let y = 0; y < f.width; y++) {
    const s = sq(x, y);
    let fill = (x + y) % 2 === 0 ? '#3f7d3a' : '#447f3f';
    if (isWideZone(f, s)) fill = (x + y) % 2 === 0 ? '#386f34' : '#3b7237';
    if (isEndZoneOf(f, 'home', s) || isEndZoneOf(f, 'away', s)) fill = '#2f5f2b';
    if (isLineOfScrimmage(f, 'home', s) || isLineOfScrimmage(f, 'away', s)) fill = '#4d8a47';
    ctx.fillStyle = fill;
    ctx.fillRect(x * cell, y * cell, cell, cell);
  }
}
ctx.strokeStyle = 'rgba(255,255,255,0.7)';
ctx.lineWidth = 2;
// Lines of scrimmage sit on the front edge of each setup area. In 11s they
// coincide at halfway; in Sevens they split the pitch into thirds.
ctx.beginPath();
for (const lineX of [f.setupDepth, f.length - f.setupDepth]) {
  ctx.moveTo(lineX * cell, 0);
  ctx.lineTo(lineX * cell, f.width * cell);
}
ctx.stroke();
