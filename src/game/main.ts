// The viewer: play against a bot, watch two bots, or step through a replay.
// It is a referee like the harness: it holds the real game, lets bots see only
// botView (decision 0012), and records every action as a replay.

import { BOTS, blitzDanger, passLanes, routes, safeSquares, tackleZones, threat, type Bot } from '../bots/index.ts';
import { TEAM_LISTS, actingSide, botView, legalActions, type Action, type GameState, type Replay, type Side } from '../engine/index.ts';
import { Board, shortPosition, type Overlay } from './board.ts';
import { boardClick, buildModel, type UiState } from './controls.ts';
import { formatEvent } from './log.ts';
import { Session } from './session.ts';
import './style.css';

type Mode = 'play' | 'watch' | 'replay';
const SPEEDS: Record<string, number> = { slow: 900, normal: 350, fast: 90, instant: 0 };

const app = document.querySelector<HTMLElement>('#app')!;
app.innerHTML = `
  <header class="top">
    <h1>bloodbowl-ai</h1>
    <nav class="tabs" role="tablist">
      <button data-mode="play" role="tab">Play</button>
      <button data-mode="watch" role="tab">Watch</button>
      <button data-mode="replay" role="tab">Replay</button>
    </nav>
  </header>
  <div class="options">
    <span class="opt play-only">You play <select id="humanTeam"></select></span>
    <span class="opt play-only">against <select id="opponent"></select></span>
    <span class="opt watch-only"><select id="homeBot"></select> <select id="homeTeam"></select> vs <select id="awayBot"></select> <select id="awayTeam"></select></span>
    <span class="opt watch-only play-only">Speed <select id="speed"><option>slow</option><option selected>normal</option><option>fast</option><option>instant</option></select></span>
    <button id="newGame" class="play-only watch-only primary">New game</button>
    <button id="pause" class="watch-only">Pause</button>
    <label class="replay-only file">Open replay <input id="file" type="file" accept=".json,application/json" /></label>
    <span class="opt play-only watch-only replay-only">AI view <select id="overlay">
      <option value="none">off</option>
      <option value="routes">move odds (selected player)</option>
      <option value="tz">tackle zones</option>
      <option value="danger">blitz danger (selected player)</option>
      <option value="threat">threat next turn (rough)</option>
      <option value="safe">safe squares</option>
      <option value="pass">pass lanes (selected player)</option>
    </select></span>
  </div>
  <section class="game">
    <div class="board-wrap"><canvas id="board"></canvas></div>
    <aside class="panel">
      <div class="score" id="score"></div>
      <div class="hint" id="hint"></div>
      <div class="buttons" id="buttons"></div>
      <div class="dugouts" id="dugouts"></div>
      <ol class="log" id="log"></ol>
    </aside>
  </section>
  <div class="scrubber">
    <button id="first" aria-label="First">|&lt;</button>
    <button id="prev" aria-label="Back">&lt;</button>
    <input id="seek" type="range" min="0" max="0" value="0" />
    <button id="next" aria-label="Forward">&gt;</button>
    <button id="last" aria-label="Latest">&gt;|</button>
    <span id="pos" class="pos"></span>
    <button id="download" class="quiet">Download replay</button>
  </div>
  <footer>Unofficial, non-commercial fan project. Not affiliated with or endorsed by Games Workshop.</footer>
`;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const board = new Board($<HTMLCanvasElement>('board'));
const teamOptions = Object.keys(TEAM_LISTS).map((k) => `<option value="${k}">${TEAM_LISTS[k]!.name}</option>`).join('');
const botOptions = Object.keys(BOTS).map((k) => `<option>${k}</option>`).join('');
$<HTMLSelectElement>('humanTeam').innerHTML = teamOptions;
$<HTMLSelectElement>('homeTeam').innerHTML = teamOptions;
$<HTMLSelectElement>('awayTeam').innerHTML = teamOptions;
$<HTMLSelectElement>('awayTeam').value = 'orc';
for (const id of ['opponent', 'homeBot', 'awayBot']) {
  $<HTMLSelectElement>(id).innerHTML = botOptions;
  // The strongest bot by default, except as the Watch mode benchmark.
  $<HTMLSelectElement>(id).value = id === 'awayBot' ? 'intent' : 'planner';
}

// ---------------------------------------------------------------------------
// State

let mode: Mode = 'play';
let session: Session;
let bots: Partial<Record<Side, Bot>> = {};
let humanSide: Side | null = 'home';
let ui: UiState = { selected: null, targeting: null };
let paused = false;
let timer: number | undefined;

function newGame(): void {
  const seed = Math.floor(Math.random() * 1_000_000_000);
  if (mode === 'play') {
    const mine = $<HTMLSelectElement>('humanTeam').value;
    const theirs = mine === 'human' ? 'orc' : 'human';
    const bot = $<HTMLSelectElement>('opponent').value;
    humanSide = 'home';
    bots = { away: BOTS[bot]!(seed) };
    start({ version: 1, format: 'sevens', home: mine, away: theirs, seed, labels: { home: 'you', away: bot }, actions: [] });
  } else {
    const hb = $<HTMLSelectElement>('homeBot').value;
    const ab = $<HTMLSelectElement>('awayBot').value;
    humanSide = null;
    bots = { home: BOTS[hb]!(seed), away: BOTS[ab]!(seed + 1) };
    start({
      version: 1,
      format: 'sevens',
      home: $<HTMLSelectElement>('homeTeam').value,
      away: $<HTMLSelectElement>('awayTeam').value,
      seed,
      labels: { home: hb, away: ab },
      actions: [],
    });
  }
}

function start(replay: Replay): void {
  session = new Session(replay);
  ui = { selected: null, targeting: null };
  paused = false;
  $('pause').textContent = 'Pause';
  render();
  schedule();
}

function setMode(m: Mode): void {
  mode = m;
  document.body.dataset['mode'] = m;
  for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs button')) b.setAttribute('aria-selected', String(b.dataset['mode'] === m));
  window.clearTimeout(timer);
  if (m === 'replay') {
    bots = {};
    humanSide = null;
    session.seek(0);
    render();
  } else {
    newGame();
  }
}

// ---------------------------------------------------------------------------
// Playing

/** Play a list of actions for the human, stopping when the game asks something. */
function humanAct(actions: Action[]): void {
  for (const action of actions) {
    const legal = legalActions(session.live);
    const match = legal.find((a) => JSON.stringify(a) === JSON.stringify(action));
    if (!match) break;
    session.apply(match);
    const s = session.live;
    if (s.prompt || (action.type === 'moveTo' && !s.activation)) break;
  }
  if (!session.live.activation && session.live.phase === 'turn') ui = { selected: null, targeting: null };
  render();
  schedule();
}

function botToMove(): Bot | undefined {
  const s = session.live;
  if (s.phase === 'gameOver') return undefined;
  return bots[actingSide(s)];
}

function schedule(): void {
  window.clearTimeout(timer);
  if (mode === 'replay' || paused || !botToMove()) return;
  const delay = SPEEDS[$<HTMLSelectElement>('speed').value] ?? 350;
  timer = window.setTimeout(() => {
    // At instant speed, play a batch per frame so the page stays responsive.
    const budget = delay === 0 ? 40 : 1;
    for (let i = 0; i < budget; i++) {
      const bot = botToMove();
      if (!bot) break;
      const s = session.live;
      const legal = legalActions(s);
      session.apply(bot.decide(botView(s), legal));
    }
    render();
    schedule();
  }, delay);
}

// ---------------------------------------------------------------------------
// Rendering

function render(): void {
  const s = session.viewed;
  const live = session.atLive && mode !== 'replay';
  const legal = live ? legalActions(s) : [];
  const humanTurn = live && humanSide !== null && s.phase !== 'gameOver' && actingSide(s) === humanSide;
  if (humanTurn && ui.selected && s.players.find((q) => q.id === ui.selected)?.side !== humanSide) ui = { selected: null, targeting: null };
  const model = humanTurn ? buildModel(s, legal, ui, { act: humanAct, setUi: (u) => { ui = u; render(); } }) : null;

  const wrap = document.querySelector<HTMLElement>('.board-wrap')!;
  board.layout(s.format, wrap.clientWidth, Math.max(260, window.innerHeight * 0.72));
  const focus = overlayFocus(s);
  board.draw({ state: s, highlights: model?.highlights ?? [], selected: humanTurn ? ui.selected : focus, overlay: buildOverlay(s, focus) });

  $('score').innerHTML = scoreLine(s);
  $('hint').innerHTML = model ? model.hint : statusLine(s, live);
  const buttons = $('buttons');
  buttons.replaceChildren();
  for (const b of model?.buttons ?? []) {
    const el = document.createElement('button');
    el.textContent = b.label;
    if (b.tone) el.className = b.tone;
    el.onclick = b.run;
    buttons.append(el);
  }
  renderDugouts(s, model?.pickable ?? []);
  renderLog();

  const seek = $<HTMLInputElement>('seek');
  seek.max = String(session.states.length - 1);
  seek.value = String(session.cursor);
  $('pos').textContent = `${session.cursor} / ${session.states.length - 1}`;
}

/** The player the AI view is about: the selected one, else whoever is acting, else the carrier. */
function overlayFocus(s: GameState): string | null {
  return ui.selected ?? s.activation?.playerId ?? s.ball.carrier ?? null;
}

/** What the AI sees, drawn over the pitch. Uses the same helpers the planner will. */
function buildOverlay(s: GameState, focus: string | null): Overlay | null {
  const kind = $<HTMLSelectElement>('overlay').value;
  if (kind === 'none') return null;
  const view = botView(s);
  const p = focus ? view.players.find((q) => q.id === focus) : undefined;
  const side: Side = p?.side ?? (s.phase === 'turn' ? s.active : (humanSide ?? 'home'));
  const blank = (): number[][] => Array.from({ length: s.format.length }, () => new Array<number>(s.format.width).fill(NaN));
  switch (kind) {
    case 'tz':
      return { kind: 'count', values: tackleZones(view, side) };
    case 'threat':
      return { kind: 'count', values: threat(view, side) };
    case 'safe':
      return { kind: 'chance', values: safeSquares(view, side).map((col) => col.map((v) => (v ? 1 : NaN))) };
    case 'routes': {
      const values = blank();
      if (p && p.location === 'pitch' && p.stance === 'standing') {
        for (const r of routes(view, p).values()) values[r.square.x]![r.square.y] = r.chance;
      }
      return { kind: 'chance', values };
    }
    case 'danger': {
      // Chance the focus player is knocked down next turn if left on each square.
      if (!p || p.location !== 'pitch') return { kind: 'danger', values: blank() };
      return { kind: 'danger', values: blitzDanger(view, p) };
    }
    case 'pass': {
      if (!p || p.location !== 'pitch') return { kind: 'chance', values: blank() };
      return { kind: 'chance', values: passLanes(view, p).map((col) => col.map((v) => (v > 0 ? v : NaN))) };
    }
  }
  return null;
}

function scoreLine(s: GameState): string {
  const t = s.teams;
  const turn = (side: Side): string => `${t[side].turn}/${s.format.turnsPerHalf}`;
  const rr = (side: Side): string => `${t[side].rerollsLeft + t[side].driveRerolls} RR`;
  const label = (side: Side): string => session.replay.labels?.[side] ?? '';
  return `
    <div class="team home"><b>${t.home.name}</b> <small>${label('home')}</small><span>Turn ${turn('home')}, ${rr('home')}</span></div>
    <div class="goals">${t.home.score} : ${t.away.score}<small>Half ${s.half}</small></div>
    <div class="team away"><b>${t.away.name}</b> <small>${label('away')}</small><span>Turn ${turn('away')}, ${rr('away')}</span></div>`;
}

function statusLine(s: GameState, live: boolean): string {
  if (s.phase === 'gameOver') return `Full time: ${s.teams.home.score} : ${s.teams.away.score}.`;
  if (!live) return mode === 'replay' ? 'Replay. Use the slider or arrow keys.' : 'Looking back. Press &gt;| to return to the game.';
  const side = actingSide(s);
  if (paused) return 'Paused.';
  const plans = (['home', 'away'] as const)
    .map((sd) => ({ sd, plan: bots[sd]?.explain?.() }))
    .filter((x) => x.plan)
    .map((x) => `<br><span class="plan">${s.teams[x.sd].name} plan: ${x.plan}</span>`)
    .join('');
  return `${s.teams[side].name} (${session.replay.labels?.[side] ?? side}) to act.${plans}`;
}

function renderDugouts(s: GameState, pickable: string[]): void {
  const box = $('dugouts');
  box.replaceChildren();
  for (const side of ['home', 'away'] as const) {
    const groups: [string, string][] = [
      ['reserves', 'Reserves'],
      ['ko', 'KO'],
      ['cas', 'Out'],
    ];
    for (const [loc, title] of groups) {
      const list = s.players.filter((p) => p.side === side && p.location === loc);
      if (!list.length) continue;
      const row = document.createElement('div');
      row.className = 'dugout';
      row.innerHTML = `<span class="${side}">${s.teams[side].name}</span> ${title}: `;
      for (const p of list) {
        const chip = document.createElement('button');
        chip.className = `chip ${side}${ui.selected === p.id ? ' selected' : ''}`;
        chip.textContent = `${shortPosition(p.position)} ${p.id}`;
        chip.disabled = !pickable.includes(p.id);
        chip.onclick = () => {
          ui = { selected: ui.selected === p.id ? null : p.id, targeting: null };
          render();
        };
        row.append(chip);
      }
      box.append(row);
    }
  }
}

function renderLog(): void {
  const lines: string[] = [];
  for (let i = session.cursor; i >= 1 && lines.length < 120; i--) {
    const evs = session.events[i]!;
    const st = session.states[i]!;
    for (let j = evs.length - 1; j >= 0 && lines.length < 120; j--) {
      const line = formatEvent(st, evs[j]!);
      if (line) lines.push(`<li class="${line.kind}">${line.html}</li>`);
    }
  }
  $('log').innerHTML = lines.join('');
}

// ---------------------------------------------------------------------------
// Wiring

board.canvas.addEventListener('pointerdown', (e) => {
  const live = session.live;
  const myTurn = mode === 'play' && session.atLive && humanSide !== null && live.phase !== 'gameOver' && actingSide(live) === humanSide;
  if (!myTurn) {
    // Watching, waiting or looking back: a tap picks whose eyes the AI view uses.
    const square = board.squareAt(e.clientX, e.clientY);
    const at = square ? session.viewed.players.find((q) => q.pos && q.pos.x === square.x && q.pos.y === square.y) : undefined;
    ui = { selected: at && ui.selected !== at.id ? at.id : null, targeting: null };
    render();
    return;
  }
  const s = live;
  const square = board.squareAt(e.clientX, e.clientY);
  if (!square) return;
  const out = boardClick(s, legalActions(s), ui, square);
  if (out.ui) ui = out.ui;
  if (out.actions?.length) humanAct(out.actions);
  else render();
});

for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs button')) b.onclick = () => setMode(b.dataset['mode'] as Mode);
$('newGame').onclick = newGame;
$('pause').onclick = () => {
  paused = !paused;
  $('pause').textContent = paused ? 'Resume' : 'Pause';
  render();
  schedule();
};
$('speed').onchange = schedule;
$('overlay').onchange = () => render();
const seekTo = (i: number): void => {
  session.seek(i);
  render();
};
$('seek').oninput = () => seekTo(Number($<HTMLInputElement>('seek').value));
$('first').onclick = () => seekTo(0);
$('prev').onclick = () => seekTo(session.cursor - 1);
$('next').onclick = () => seekTo(session.cursor + 1);
$('last').onclick = () => {
  seekTo(session.states.length - 1);
  schedule();
};
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (e.key === 'ArrowLeft') seekTo(session.cursor - 1);
  if (e.key === 'ArrowRight') seekTo(session.cursor + 1);
});
$('download').onclick = () => {
  const blob = new Blob([JSON.stringify(session.replay)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bloodbowl-${session.replay.home}-vs-${session.replay.away}-${session.replay.seed}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};
$<HTMLInputElement>('file').onchange = async () => {
  const file = $<HTMLInputElement>('file').files?.[0];
  if (!file) return;
  try {
    const replay = JSON.parse(await file.text()) as Replay;
    session = new Session(replay);
    session.seek(0);
    render();
  } catch (err) {
    $('hint').textContent = `Could not open that replay: ${(err as Error).message}`;
  }
};
window.addEventListener('resize', () => render());

// Start in play mode.
session = new Session({ version: 1, format: 'sevens', home: 'human', away: 'orc', seed: 1, actions: [] });
setMode('play');
