// The viewer: play against a bot, watch two bots, or step through a replay.
// It is a referee like the harness: it holds the real game, lets bots see only
// botView (decision 0012), and records every action as a replay.
//
// Play aids (decision 0016): a risk-washed reach map and a chalked route with
// the dice each square needs, block odds on hover, a player card, a plain
// English log with turnover banners, undo for anything that rolled no dice,
// a check before risky moves and early end turns, and a coach's Hint from
// the planner, which sees exactly what a bot would see.

import { BOTS, blitzDanger, passLanes, routes, safeSquares, tackleZones, threat, type Bot } from '../bots/index.ts';
import {
  TEAM_LISTS,
  actingSide,
  distance,
  botView,
  legalActions,
  playerAt,
  type Action,
  type GameEvent,
  type GameState,
  type Player,
  type Replay,
  type Side,
  type Square,
} from '../engine/index.ts';
import { Board, shortPosition, type ChalkPath, type Overlay } from './board.ts';
import { CLEAR, boardClick, buildModel, type Button, type Model, type UiState } from './controls.ts';
import { icon } from './icons.ts';
import { bannerFor, formatEvent, who } from './log.ts';
import { ROLL_NAME, SKILL_HELP, blockPreview, handoffChance, movePreview, passChance, routeMap } from './preview.ts';
import { Session } from './session.ts';
import './style.css';

type Mode = 'play' | 'watch' | 'replay';
/**
 * The Hint button is off until the planner is a coach worth copying: it still
 * ends turns with players idle (it makes about half the moves gpt_v4 does).
 * The code stays so it can come back with a stronger planner.
 */
const HINTS_ENABLED = false;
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
    <div class="table-tools">
      <button id="toggle3d" aria-pressed="false">3D table</button>
      <span id="cameraTools" hidden>
        <button id="fit" data-camera="fit">Table</button>
        <button id="topView" data-camera="overhead">Overhead</button>
        <button data-camera="home">Home goal</button>
        <button data-camera="away">Away goal</button>
        <button data-camera="sideline">Sideline</button>
        <button data-camera="saved" id="savedView" disabled>My view</button>
        <button id="saveView" title="Save the current camera as My view">Save angle</button>
        <button id="labels" aria-pressed="false">Labels</button>
      </span>
      <small id="tableStatus" role="status"></small>
    </div>
  </header>
  <div class="options">
    <span class="opt play-only">You play <select id="humanTeam"></select></span>
    <span class="opt play-only">against <select id="opponent"></select></span>
    <span class="opt watch-only"><select id="homeBot"></select> <select id="homeTeam"></select> vs <select id="awayBot"></select> <select id="awayTeam"></select></span>
    <span class="opt watch-only play-only">Speed <select id="speed"><option>slow</option><option selected>normal</option><option>fast</option><option>instant</option></select></span>
    <button id="newGame" class="play-only watch-only primary">New game</button>
    <button id="pause" class="watch-only">Pause</button>
    <label class="replay-only file">Open replay <input id="file" type="file" accept=".json,application/json" /></label>
    <label class="opt play-only check"><input type="checkbox" id="confirmRisky" checked /> Ask before moves that need dice</label>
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
    <div class="board-wrap">
      <div class="board-frame">
        <canvas id="board"></canvas>
        <canvas id="table" hidden aria-label="3D pitch"></canvas>
        <div class="card" id="card" hidden></div>
        <div class="banner" id="banner" role="status" aria-live="polite"></div>
      </div>
    </div>
    <aside class="panel">
      <div class="sheet" id="sheet"></div>
      <div class="turnbox" id="turnbox">
        <div class="hint" id="hint"></div>
        <div class="buttons" id="buttons"></div>
        <div class="tools" id="tools">
          <button id="hintBtn" class="tool" ${HINTS_ENABLED ? '' : 'hidden'} title="Ask the planner what it would do (H)">${icon('hint')}<span>Hint</span></button>
          <button id="undoBtn" class="tool" title="Take back moves that rolled no dice (Z)">${icon('undo')}<span>Undo</span></button>
        </div>
        <div class="coach" id="coach" hidden></div>
      </div>
      <div class="dugouts" id="dugouts"></div>
      <ol class="log" id="log"></ol>
    </aside>
  </section>
  <div class="scrubber">
    <button id="first" aria-label="First">|&lt;</button>
    <button id="prev" aria-label="Back">&lt;</button>
    <input id="seek" type="range" min="0" max="0" value="0" aria-label="Moment in the game" />
    <button id="next" aria-label="Forward">&gt;</button>
    <button id="last" aria-label="Latest">&gt;|</button>
    <span id="pos" class="pos"></span>
    <button id="download" class="quiet">Download replay</button>
  </div>
  <footer>Unofficial, non-commercial fan project. Not affiliated with or endorsed by Games Workshop.</footer>
`;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const board = new Board($<HTMLCanvasElement>('board'));
const canvas3d = $<HTMLCanvasElement>('table');
type Table = Awaited<ReturnType<typeof import('./tabletop/table.ts').createTable>>;
let table: Table | undefined;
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
let ui: UiState = { ...CLEAR };
let paused = false;
let timer: number | undefined;
let hover: Square | null = null;
let model: Model | null = null;
/** States-length before each of the human's actions this turn, for undo. */
let checkpoints: number[] = [];

interface Coach {
  /** Session length the hint was made for; it goes stale when the game moves on. */
  at: number;
  action: Action;
  text: string;
  chalk: ChalkPath | null;
  rings: { square: Square; tone: 'plan' | 'target' }[];
  /** Actions "Play it" would take. */
  play: Action[];
}
let coach: Coach | null = null;
let coachBot: Bot | null = null;
let thinking = false;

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
  ui = { ...CLEAR };
  paused = false;
  checkpoints = [];
  coach = null;
  coachBot = null;
  hideBanner();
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

const isHumanTurn = (): boolean => {
  const s = session.live;
  return mode === 'play' && session.atLive && humanSide !== null && s.phase !== 'gameOver' && actingSide(s) === humanSide;
};

/** Play a list of actions for the human, stopping when the game asks something. */
function humanAct(actions: Action[]): void {
  const before = session.states.length;
  checkpoints.push(before);
  for (const action of actions) {
    const legal = legalActions(session.live);
    const match = legal.find((a) => JSON.stringify(a) === JSON.stringify(action));
    if (!match) break;
    session.apply(match);
    const s = session.live;
    if (s.prompt || (action.type === 'moveTo' && !s.activation)) break;
  }
  if (session.states.length === before) checkpoints.pop();
  if (!session.live.activation && session.live.phase === 'turn') ui = { ...CLEAR };
  ui = { ...ui, armed: null, confirmEnd: false };
  const reveal = () => {
    announce(before);
    render(before);
    schedule();
  };
  if (!table?.rolls.ask(session, before, humanSide, reveal)) reveal();
}

/** Undo is allowed back to a checkpoint only if no dice were rolled since. */
function undoTarget(): number | null {
  if (!isHumanTurn() || !checkpoints.length) return null;
  const at = checkpoints.at(-1)!;
  const then = session.states[at - 1];
  if (!then || JSON.stringify(then.rng) !== JSON.stringify(session.live.rng)) return null;
  return at;
}

function undo(): void {
  const at = undoTarget();
  if (at === null) return;
  checkpoints.pop();
  session.truncate(at);
  ui = { ...CLEAR };
  coach = null;
  render();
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
    const before = session.states.length;
    for (let i = 0; i < budget; i++) {
      const bot = botToMove();
      if (!bot) break;
      const s = session.live;
      const legal = legalActions(s);
      session.apply(bot.decide(botView(s), legal));
    }
    checkpoints = [];
    coachBot = null;
    if (delay > 0 || isHumanTurn()) announce(before);
    render(before);
    schedule();
  }, delay >= 350 && session.atLive ? Math.max(delay, table?.rolls.wait() ?? 0) : delay);
}

// ---------------------------------------------------------------------------
// Banner: one sentence on a turnover or touchdown, then it gets out of the way.

let bannerTimer: number | undefined;

function announce(fromLength: number): void {
  const events: GameEvent[] = session.events.slice(fromLength).flat();
  const earlier: GameEvent[] = session.events.slice(Math.max(1, fromLength - 3), fromLength).flat();
  const b = bannerFor(session.live, events, humanSide, earlier);
  if (!b) return;
  const el = $('banner');
  el.className = `banner ${b.tone}`;
  el.innerHTML = `<b>${b.title}</b><span>${b.body}</span>`;
  void el.offsetWidth;
  el.classList.add('show');
  window.clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(hideBanner, 4200);
}

function hideBanner(): void {
  $('banner').classList.remove('show');
}

// ---------------------------------------------------------------------------
// Coach's hint: the planner, seeing only the bot view, says what it would do.

function askCoach(): void {
  if (!HINTS_ENABLED || !isHumanTurn() || thinking) return;
  thinking = true;
  $('coach').hidden = false;
  $('coach').innerHTML = `<span class="lbl">Coach</span><p>Thinking about it.</p>`;
  window.setTimeout(() => {
    try {
      coach = makeHint();
    } finally {
      thinking = false;
      render();
    }
  }, 20);
}

function makeHint(): Coach | null {
  const s = session.live;
  const legal = legalActions(s);
  const view = botView(s);
  const at = session.states.length;
  const act = s.activation;
  // Mid-activation, only the bot that planned it knows where it was going.
  const continuing = act && coachBot?.intent?.()?.playerId === act.playerId;
  if (act && !continuing) return { at, action: legal[0]!, text: 'Hints start at the beginning of a player\u2019s action. Finish this one, then ask again.', chalk: null, rings: [], play: [] };
  if (!continuing) coachBot = BOTS['planner']!(Math.floor(Math.random() * 1e9));
  const bot = coachBot!;
  const action = bot.decide(view, legal);
  const why = bot.explain?.() ?? '';
  const name = (id: string | undefined): string => who(s, id);

  switch (action.type) {
    case 'activate': {
      const intent = bot.intent?.();
      const p = s.players.find((q) => q.id === action.playerId)!;
      const rings: Coach['rings'] = p.pos ? [{ square: p.pos, tone: 'plan' }] : [];
      const target = intent?.targetId ?? action.target;
      const tp = target ? s.players.find((q) => q.id === target) : undefined;
      if (tp?.pos) rings.push({ square: tp.pos, tone: tp.side === p.side ? 'plan' : 'target' });
      const path = intent?.playerId === p.id ? [...intent.path] : [];
      const verb = { move: 'Move', block: 'Block with', blitz: 'Blitz with', pass: 'Pass with', handoff: 'Hand off with', secure: 'Secure the ball with' }[action.kind];
      const tail = tp ? (action.kind === 'handoff' || action.kind === 'pass' ? ` to ${name(tp.id)}` : action.kind === 'move' ? '' : ` on ${name(tp.id)}`) : '';
      const mp = path.length && p.pos ? movePreview(s, p, path.at(-1)!) : null;
      const risk = mp && mp.rolls.length ? ` The walk is ${Math.round(mp.chance * 100)}% without re-rolls.` : '';
      return {
        at,
        action,
        text: `${verb} ${name(p.id)}${tail}.${risk}${why ? ` <span class="why">${why}</span>` : ''}`,
        chalk: path.length && p.pos ? { from: p.pos, path, rolls: mp?.rolls ?? [], tone: 'plan' } : null,
        rings,
        play: [action, ...path.map((square) => ({ type: 'moveTo', square }) as Action)],
      };
    }
    case 'moveTo': {
      const intent = bot.intent?.();
      const me = act ? s.players.find((q) => q.id === act.playerId) : undefined;
      const path = intent ? [...intent.path] : [action.square];
      const from = me?.pos;
      const idx = path.findIndex((q) => q.x === action.square.x && q.y === action.square.y);
      const rest = idx >= 0 ? path.slice(idx) : [action.square];
      return { at, action, text: 'Keep walking along the chalk line.', chalk: from ? { from, path: rest, rolls: [], tone: 'plan' } : null, rings: [], play: rest.map((square) => ({ type: 'moveTo', square }) as Action) };
    }
    case 'blitzBlock':
      return { at, action, text: `Throw the block now.${why ? ` <span class="why">${why}</span>` : ''}`, chalk: null, rings: [], play: [action] };
    case 'handoff':
      return { at, action, text: `Hand the ball to ${name(action.targetId)}.`, chalk: null, rings: [], play: [action] };
    case 'pass':
      return { at, action, text: 'Throw to the ringed square.', chalk: null, rings: [{ square: action.square, tone: 'plan' }], play: [action] };
    case 'endActivation':
      return { at, action, text: 'Stop here and finish with this player.', chalk: null, rings: [], play: [action] };
    case 'endTurn':
      return { at, action, text: 'The coach would end the turn here.', chalk: null, rings: [], play: [action] };
    case 'kick':
      return { at, action, text: 'Kick to the ringed square.', chalk: null, rings: [{ square: action.square, tone: 'plan' }], play: [action] };
    case 'setupAuto':
      return { at, action, text: 'Take the default formation.', chalk: null, rings: [], play: [action] };
    case 'push':
      return { at, action, text: 'Push them to the ringed square.', chalk: null, rings: [{ square: action.square, tone: 'plan' }], play: [action] };
    default:
      return { at, action, text: 'The coach would pick the highlighted option.', chalk: null, rings: [], play: [action] };
  }
}

const liveCoach = (): Coach | null => (coach && coach.at === session.states.length && isHumanTurn() ? coach : null);

// ---------------------------------------------------------------------------
// Previews: what the hovered (or armed) square would mean.

interface Preview {
  subject: Player;
  html: string;
  chalk: ChalkPath | null;
  rings: { square: Square; tone: 'plan' | 'target' }[];
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;
const toneOf = (x: number): string => (x >= 0.999 ? 'safe' : x >= 0.67 ? 'risky' : 'long');
const bar = (x: number, tone = toneOf(x)): string => `<div class="bar ${tone}"><i style="width:${Math.max(2, Math.round(x * 100))}%"></i></div>`;

/** The player who would move or act now: the one mid-action, else the selected one. */
function mover(s: GameState): Player | null {
  const id = s.activation?.playerId ?? ui.selected;
  return id ? (s.players.find((q) => q.id === id) ?? null) : null;
}

function previewAt(s: GameState, legal: readonly Action[], sq: Square | null): Preview | null {
  if (!sq || s.prompt || s.phase !== 'turn') return null;
  const me = mover(s);
  if (!me) return null;
  const at = playerAt(s, sq);
  const act = s.activation;
  const canWalk = act ? legal.some((a) => a.type === 'moveTo') : legal.some((a) => a.type === 'activate' && a.playerId === me.id && a.kind === 'move');

  if (!at && canWalk) {
    const mp = movePreview(s, me, sq);
    if (!mp) return null;
    const armed = ui.armed === `${sq.x},${sq.y}`;
    const rolls = mp.rolls.length
      ? `<ul class="rolls">${mp.rolls.map((r) => `<li><span class="die">${r.need}+</span>${ROLL_NAME[r.kind]}${r.kind === 'dodge' ? ' out of a tackle zone' : r.kind === 'rush' ? ', an extra square' : ', the loose ball'}</li>`).join('')}</ul>
         <p class="note">If a roll fails, ${r0(mp.rolls[0]!.kind)} and your turn ends.</p>
         ${mp.teamRerolls ? `<p class="note">With a team re-roll: ${pct(mp.withRerolls)} (${mp.teamRerolls} left)</p>` : ''}`
      : '<p class="note">No dice needed.</p>';
    return {
      subject: me,
      html: `<div class="pv-head"><span class="lbl">Move here</span><b class="pct ${toneOf(mp.chance)}">${pct(mp.chance)}</b></div>${bar(mp.chance)}${rolls}${armed ? '<p class="confirm">Tap the square again to go.</p>' : ''}`,
      chalk: { from: mp.from, path: mp.path, rolls: mp.rolls, tone: 'move' },
      rings: [],
    };
  }
  if (!at || !me.pos || !at.pos) return null;

  if (at.side !== me.side) {
    const asTarget =
      (act?.kind === 'blitz' && act.blitzTarget === at.id) ||
      (!act && legal.some((a) => a.type === 'activate' && a.playerId === me.id && (a.kind === 'block' || a.kind === 'blitz') && a.target === at.id));
    if (!asTarget) return null;
    const blitz = act?.kind === 'blitz' || ui.targeting === 'blitz' || distance(me.pos, at.pos) !== 1;
    const head = `<div class="pv-head"><span class="lbl">${blitz ? 'Blitz' : 'Block'} ${shortPosition(at.position)} ${at.id}</span></div>`;
    if (distance(me.pos, at.pos) !== 1) {
      const approach = act ? 'Move next to them first.' : ui.targeting === 'blitz' ? 'Choose this target, then move next to them.' : 'Choose Blitz, declare this target, then move next to them.';
      return { subject: me, html: `${head}<p class="note">${approach} The dice depend on where you block from, and the block costs one square.</p>`, chalk: null, rings: [{ square: at.pos, tone: 'target' }] };
    }
    const b = blockPreview(s, me, at);
    const o = b.odds;
    const theyFall = o.defenderDown + o.bothDown;
    const youFall = o.attackerDown + o.bothDown;
    const push = o.pushed + o.standoff;
    const dice = `${o.dice} ${o.dice === 1 ? 'die' : 'dice'}${o.dice > 1 ? (b.attackerChooses ? ', you pick' : ', they pick') : ''}`;
    const hurt = b.injury.ko + b.injury.cas;
    return {
      subject: me,
      html: `${head}<p class="dice-line">${dice}</p>
        <div class="odds"><span>They go down</span><b>${pct(theyFall)}</b>${bar(theyFall, 'safe')}
        <span>You go down</span><b>${pct(youFall)}</b>${bar(youFall, 'long')}
        <span>Push, nobody falls</span><b>${pct(push)}</b>${bar(push, 'risky')}</div>
        <p class="note">If you go down, your turn ends. If they go down: ${pct(hurt)} chance they are knocked out or worse.</p>`,
      chalk: null,
      rings: [{ square: at.pos, tone: 'target' }],
    };
  }

  if (legal.some((a) => a.type === 'handoff' && a.targetId === at.id)) {
    const c = handoffChance(s, at);
    if (!c) return null;
    return { subject: me, html: `<div class="pv-head"><span class="lbl">Hand off to ${shortPosition(at.position)} ${at.id}</span><b class="pct ${toneOf(c.chance)}">${pct(c.chance)}</b></div>${bar(c.chance)}<p class="note">The catch is the only roll. A drop ends your turn.${c.withRerolls > c.chance + 0.005 ? ` With a team re-roll: ${pct(c.withRerolls)}.` : ''}</p>`, chalk: null, rings: [{ square: at.pos, tone: 'plan' }] };
  }
  if (legal.some((a) => a.type === 'pass' && a.square.x === at.pos!.x && a.square.y === at.pos!.y)) {
    const c = passChance(s, me, at);
    return { subject: me, html: `<div class="pv-head"><span class="lbl">Pass to ${shortPosition(at.position)} ${at.id}</span><b class="pct ${toneOf(c.chance)}">${pct(c.chance)}</b></div>${bar(c.chance)}<p class="note">Roughly: an accurate throw, no interception, then the catch. Anything else ends your turn.${c.withRerolls > c.chance + 0.005 ? ` With re-rolls: ${pct(c.withRerolls)}.` : ''}</p>`, chalk: null, rings: [{ square: at.pos, tone: 'plan' }] };
  }
  return null;
}

const r0 = (k: string): string => (k === 'pickup' ? 'the ball bounces away' : 'the player falls');

// ---------------------------------------------------------------------------
// Rendering

function render(from = session.cursor): void {
  if (table?.rolls.waiting()) return;
  const s = session.viewed;
  const live = session.atLive && mode !== 'replay';
  const legal = live ? legalActions(s) : [];
  const humanTurn = live && isHumanTurn();
  if (humanTurn && ui.selected && s.players.find((q) => q.id === ui.selected)?.side !== humanSide) ui = { ...CLEAR };
  model = humanTurn ? buildModel(s, legal, ui, { act: humanAct, setUi: (u) => { ui = u; render(); } }) : null;

  renderBoard();
  $('sheet').innerHTML = sheet(s);
  $('turnbox').dataset['side'] = s.phase === 'turn' ? actingSide(s) : '';
  $('hint').innerHTML = table && model && s.phase === 'setup'
    ? 'Drag your figures from the tray or take the default formation.'
    : model ? model.hint : statusLine(s, live);
  renderButtons(model?.buttons ?? []);
  renderTools(humanTurn);
  renderDugouts(s, model?.pickable ?? []);
  renderLog();
  if (table) {
    const speed = $<HTMLSelectElement>('speed').value;
    const fast = mode !== 'replay' && !humanTurn && (speed === 'instant' || speed === 'fast');
    const choose = humanTurn && s.prompt?.kind === 'blockDie'
      ? (index: number) => model?.buttons.find(b => b.action?.type === 'blockDie' && b.action.index === index)?.run()
      : undefined;
    table.rolls.show(session, from, fast, choose);
  }

  const seek = $<HTMLInputElement>('seek');
  seek.max = String(session.states.length - 1);
  seek.value = String(session.cursor);
  $('pos').textContent = `${session.cursor} / ${session.states.length - 1}`;
}

/** The board and the floating card: cheap enough to redraw on every hover. */
function renderBoard(): void {
  const s = session.viewed;
  const live = session.atLive && mode !== 'replay';
  const humanTurn = live && isHumanTurn();
  const legal = humanTurn ? legalActions(s) : [];
  const frame = document.querySelector<HTMLElement>('.board-wrap')!;
  const maxHeight = table ? frame.clientHeight : Math.max(300, window.innerHeight - 190);
  if (!table) board.layout(s.format, frame.clientWidth, maxHeight);

  const armedSq = ui.armed ? (([x, y]) => ({ x: x!, y: y! }))(ui.armed.split(',').map(Number)) : null;
  const pv = humanTurn ? previewAt(s, legal, hover ?? armedSq) : null;
  const c = liveCoach();

  // Where the active or selected player could walk, washed by risk.
  let reach: { square: Square; chance: number }[] | undefined;
  const me = humanTurn ? mover(s) : null;
  const walkable = me && (s.activation ? legal.some((a) => a.type === 'moveTo') : legal.some((a) => a.type === 'activate' && a.playerId === me.id && a.kind === 'move'));
  if (me && walkable && !ui.targeting && !s.prompt) {
    const map = routeMap(s, me);
    if (map) reach = [...map.values()].filter((r) => r.path.length > 0).map((r) => ({ square: r.square, chance: r.chance }));
  }

  const focus = overlayFocus(s);
  const view = {
    state: s,
    highlights: model?.highlights ?? [],
    selected: humanTurn ? ui.selected ?? s.activation?.playerId ?? null : focus,
    overlay: buildOverlay(s, focus),
    ...(reach ? { reach } : {}),
    chalk: pv?.chalk ?? c?.chalk ?? null,
    rings: [...(pv?.rings ?? []), ...(pv ? [] : (c?.rings ?? []))],
    hover: humanTurn ? hover : null,
  };
  if (table) table.draw(view, frame.clientWidth, maxHeight);
  else board.draw(view);
  renderCard(s, pv);
}

let cardSide: 'left' | 'right' = 'right';

/** The floating player card: who they are, their stats and skills, then the preview. */
function renderCard(s: GameState, pv: Preview | null): void {
  const el = $('card');
  const hovered = hover ? playerAt(s, hover) : undefined;
  const subject = pv?.subject ?? hovered ?? (isHumanTurn() ? mover(s) : null) ?? (ui.selected ? s.players.find((q) => q.id === ui.selected) : undefined);
  if (!subject || subject.location !== 'pitch') {
    el.hidden = true;
    return;
  }
  // Keep the card on the far side from where you are looking.
  const look = hover ?? subject.pos;
  if (look) {
    const x = table ? table.screenX(look) : board.isVertical ? look.y / s.format.width : look.x / s.format.length;
    if (x > 0.58) cardSide = 'left';
    else if (x < 0.42) cardSide = 'right';
  }
  el.dataset['side'] = subject.side;
  el.dataset['at'] = cardSide;
  el.hidden = false;
  const active = table && isHumanTurn() && !s.prompt && s.phase === 'turn' ? mover(s) : null;
  const compare = active?.pos && hovered && hovered.side !== active.side;
  const other = compare ? hovered : null;
  el.classList.toggle('versus', !!other);
  el.innerHTML = `<div class="lineup">${playerCard(s, compare ? active : subject, !!other)}${other ? playerCard(s, other, true) : ''}</div>
    ${pv ? `<div class="pv">${pv.html}</div>` : ''}`;
}

function playerCard(s: GameState, p: Player, compare: boolean): string {
  const stat = (label: string, v: string): string => `<div class="stat"><span class="lbl">${label}</span><b>${v}</b></div>`;
  const status: string[] = [];
  if (p.stance === 'prone') status.push(`<div class="tag">${icon('down', 14)}Prone</div>`);
  if (p.stance === 'stunned') status.push(`<div class="tag">${icon('zz', 14)}Stunned</div>`);
  if (s.ball.carrier === p.id) status.push(`<div class="tag ball">${icon('ball', 14)}Has the ball</div>`);
  if (s.activation?.playerId === p.id) status.push(`<div class="tag acting">${icon('move', 14)}Acting</div>`);
  else if (s.phase === 'turn' && p.side === s.active && p.activated) status.push(`<div class="tag done">${icon('check', 14)}Acted</div>`);
  const skills = p.skills.length
    ? `<ul class="skills">${p.skills.map((k) => `<li><b>${SKILL_HELP[k].name}</b> ${SKILL_HELP[k].help}</li>`).join('')}</ul>`
    : '';
  const sculpt = p.keywords.includes('Orc') ? (p.keywords.includes('Blitzer') ? 'foreman' : 'hook-runner')
    : (p.keywords.includes('Blitzer') ? 'sergeant' : 'rifleman');
  return `<section class="profile" data-side="${p.side}">
    <div class="card-head"><h3>${shortPosition(p.position)} ${p.id}</h3><span>${p.position}</span></div>
    ${table ? `<div class="portrait" data-sculpt="${sculpt}"><strong>${p.id.slice(1)}</strong></div>` : ''}
    <div class="stats">${stat('MA', String(p.ma + p.maMod))}${stat('ST', String(p.st))}${stat('AG', `${p.ag}+`)}${stat('PA', p.pa ? `${p.pa}+` : '-')}${stat('AV', `${p.av + p.avMod}+`)}</div>
    ${status.length ? `<div class="tags">${status.join('')}</div>` : ''}
    ${compare ? `<div class="traits">${p.skills.map(k => SKILL_HELP[k].name).join(' / ') || 'No skills'}</div>` : skills}
  </section>`;
}

function renderButtons(list: Button[]): void {
  const box = $('buttons');
  box.replaceChildren();
  const c = liveCoach();
  const suggested = c ? JSON.stringify(c.action) : null;
  for (const b of list) {
    const el = document.createElement('button');
    const isSuggested = suggested !== null && b.action !== undefined && JSON.stringify(b.action) === suggested;
    el.className = `act ${b.tone ?? ''}${isSuggested ? ' suggested' : ''}${b.sub ? ' has-sub' : ''}`;
    el.innerHTML = `${icon(b.icon, 18)}<span class="label">${b.label}</span>${b.sub ? `<small>${b.sub}</small>` : ''}`;
    if (b.title) el.title = b.title;
    el.onclick = b.run;
    box.append(el);
  }
}

function renderTools(humanTurn: boolean): void {
  $<HTMLButtonElement>('undoBtn').disabled = undoTarget() === null;
  $<HTMLButtonElement>('hintBtn').disabled = !humanTurn || thinking;
  $('tools').hidden = mode !== 'play';
  const c = liveCoach();
  const box = $('coach');
  if (thinking) return;
  if (!c) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.innerHTML = `<span class="lbl">Coach</span><p>${c.text}</p>`;
  if (c.play.length && c.play[0]!.type !== 'endTurn' && !c.text.startsWith('Hints start')) {
    const go = document.createElement('button');
    go.className = 'act quiet';
    go.innerHTML = `${icon('check', 16)}<span class="label">Play it</span>`;
    go.title = 'Make this move for you. Dice are rolled as normal.';
    go.onclick = () => humanAct(c.play);
    box.append(go);
  }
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

/** The match sheet: score, a turn track per team, re-rolls, and what the acting team has used. */
function sheet(s: GameState): string {
  const t = s.teams;
  const acting = s.phase === 'turn' ? actingSide(s) : null;
  const label = (side: Side): string => session.replay.labels?.[side] ?? '';
  const team = (side: Side): string => {
    const tm = t[side];
    const n = s.format.turnsPerHalf;
    const segs = Array.from({ length: n }, (_, i) => {
      const cls = i < tm.turn - 1 || (i === tm.turn - 1 && acting !== side) ? 'used' : i === tm.turn - 1 ? 'now' : '';
      return `<i class="${cls}"></i>`;
    }).join('');
    const rr = Array.from({ length: Math.max(tm.rerolls, tm.rerollsLeft) }, (_, i) => `<i class="${i < tm.rerollsLeft ? 'on' : ''}"></i>`).join('') + Array.from({ length: tm.driveRerolls }, () => '<i class="on bonus"></i>').join('');
    return `<div class="team ${side}${acting === side ? ' acting' : ''}">
      <div class="tname"><b>${tm.name}</b><small>${label(side)}</small></div>
      <div class="row"><span class="lbl">Turn</span><span class="track" title="Turn ${tm.turn} of ${n}">${segs}</span><span class="num">${Math.max(tm.turn, 0)}/${n}</span></div>
      <div class="row"><span class="lbl">Re-rolls</span><span class="rr" title="${tm.rerollsLeft + tm.driveRerolls} team re-rolls left">${rr || '<em>none</em>'}</span></div>
    </div>`;
  };
  let used = '';
  if (acting) {
    const tm = t[acting];
    const tile = (name: string, ic: string, done: boolean): string => `<span class="once${done ? ' spent' : ''}" title="${done ? `${name} used this turn` : `${name} still available this turn`}">${icon(ic, 14)}${name}</span>`;
    used = `<div class="onces"><span class="lbl">Once a turn</span>${tile('Blitz', 'blitz', tm.blitzUsed)}${tile('Pass', 'pass', tm.passUsed)}${tile('Hand-off', 'handoff', tm.handoffUsed)}</div>`;
  }
  return `<div class="score">${team('home')}<div class="goals"><b>${t.home.score}<span>:</span>${t.away.score}</b><small>Half ${s.half}</small></div>${team('away')}</div>${used}`;
}

function statusLine(s: GameState, live: boolean): string {
  if (s.phase === 'gameOver') return `Full time: ${s.teams.home.score} : ${s.teams.away.score}.`;
  if (!live) return mode === 'replay' ? 'Replay. Use the slider or the arrow keys.' : 'Looking back. Press &gt;| to return to the game.';
  const side = actingSide(s);
  if (paused) return 'Paused.';
  const plans = (['home', 'away'] as const)
    .map((sd) => ({ sd, plan: bots[sd]?.explain?.() }))
    .filter((x) => x.plan)
    .map((x) => `<br><span class="plan">${s.teams[x.sd].name} plan: ${x.plan}</span>`)
    .join('');
  return `${s.teams[side].name} (${session.replay.labels?.[side] ?? side}) is playing.${plans}`;
}

function renderDugouts(s: GameState, pickable: string[]): void {
  const box = $('dugouts');
  box.replaceChildren();
  for (const side of ['home', 'away'] as const) {
    const groups: [string, string][] = [
      ['reserves', 'Reserves'],
      ['ko', 'Knocked out'],
      ['cas', 'Injured'],
    ];
    for (const [loc, title] of groups) {
      const list = s.players.filter((p) => p.side === side && p.location === loc);
      if (!list.length) continue;
      const row = document.createElement('div');
      row.className = `dugout ${side}`;
      row.innerHTML = `<span class="lbl">${title}</span>`;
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

/** The log, grouped by turn: newest turn first, and each turn's events in the order they happened. */
function renderLog(): void {
  type Group = { head: string; lines: string[] };
  const groups: Group[] = [{ head: '', lines: [] }];
  let count = 0;
  const recent: string[] = [];
  for (let i = 1; i <= session.cursor; i++) {
    const st = session.states[i]!;
    for (const e of session.events[i]!) {
      const line = formatEvent(st, e);
      if (!line) continue;
      if (table) {
        recent.push(`<li class="${line.kind}">${line.html}</li>`);
        if (recent.length > 3) recent.shift();
      }
      if (line.kind === 'head') groups.push({ head: line.html, lines: [] });
      else groups.at(-1)!.lines.push(`<li class="${line.kind}">${line.html}</li>`);
      count++;
    }
  }
  const html = groups
    .filter((g) => g.head || g.lines.length)
    .reverse()
    .slice(0, 12)
    .map((g) => `${g.head ? `<li class="head">${g.head}</li>` : ''}${g.lines.join('')}`)
    .join('');
  if (table && $('recent').innerHTML !== recent.join('')) $('recent').innerHTML = recent.join('');
  $('log').innerHTML = html;
  $('log').hidden = count === 0;
}

// ---------------------------------------------------------------------------
// Wiring

board.canvas.addEventListener('pointerdown', (e) => {
  tap(board.squareAt(e.clientX, e.clientY), e.pointerType);
});

function tap(square: Square | null, pointerType: string, drop = false) {
  if (!isHumanTurn()) {
    // Watching, waiting or looking back: a tap picks whose eyes the AI view uses.
    const at = square ? session.viewed.players.find((q) => q.pos && q.pos.x === square.x && q.pos.y === square.y) : undefined;
    ui = { selected: at && ui.selected !== at.id ? at.id : null, targeting: null };
    render();
    return;
  }
  if (!square) return;
  // On touch there is no hover: the tap itself shows the preview first.
  if (pointerType !== 'mouse') hover = square;
  const s = session.live;
  const out = boardClick(s, legalActions(s), ui, square, { confirmRisky: $<HTMLInputElement>('confirmRisky').checked });
  // Dragging only moves a base. Passes, hits and handoffs still require an
  // explicit tap. A risky drop can arm a route but cannot bypass confirmation.
  if (drop && !out.ui?.armed && !out.actions?.some(a => a.type === 'moveTo' || a.type === 'setupPlace')) return;
  if (out.ui) ui = { ...out.ui, confirmEnd: false };
  if (out.actions?.length) humanAct(out.actions);
  else render();
}

board.canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  point(board.squareAt(e.clientX, e.clientY));
});
function point(sq: Square | null) {
  if (table?.rolls.waiting()) return;
  if (sq?.x === hover?.x && sq?.y === hover?.y) return;
  hover = sq;
  renderBoard();
}
board.canvas.addEventListener('pointerleave', () => {
  hover = null;
  renderBoard();
});
function canLift(sq: Square | string) {
  const s = session.live;
  if (!isHumanTurn() || !session.atLive || mode === 'replay' || s.prompt || ui.targeting) return;
  const p = typeof sq === 'string' ? s.players.find(player => player.id === sq) : playerAt(s, sq);
  if (!p) return;
  const canMove = legalActions(s).some(a =>
    (a.type === 'setupPlace' && a.playerId === p.id) ||
    (a.type === 'activate' && a.kind === 'move' && a.playerId === p.id) ||
    (a.type === 'moveTo' && s.activation?.playerId === p.id));
  if (canMove) return p.id;
}

const toggle = $<HTMLButtonElement>('toggle3d');
let cached: Table | undefined;
let mount: typeof import('./tabletop/hud.ts').mountHud;
let unmount: (() => void) | undefined;
function showTable(next?: Table) {
  table?.cancel();
  table?.rolls.clear();
  table?.cam.stop();
  unmount?.();
  table = next;
  unmount = next ? mount(next) : undefined;
  hover = null;
  board.canvas.hidden = !!table;
  canvas3d.hidden = !table;
  $('cameraTools').hidden = !table;
  toggle.setAttribute('aria-pressed', String(!!table));
  $('tableStatus').textContent = table ? table.backend + ' / WASD to pan. Drag a figure to move, grass to orbit. Scroll or pinch to zoom.' : '';
  if (table?.cam.hasBookmark) $<HTMLButtonElement>('savedView').disabled = false;
  render();
}
function failed(error: unknown) {
  console.error(error);
  showTable();
  $('tableStatus').textContent = '3D unavailable. Continuing in 2D.';
  toggle.disabled = true;
}
toggle.onclick = async () => {
  if (table) return showTable();
  toggle.disabled = true;
  $('tableStatus').textContent = 'Setting up the table...';
  try {
    const module = await import('./tabletop/table.ts');
    mount = module.mountHud;
    cached ??= await module.createTable(canvas3d, failed, {
      point, tap, canLift,
      select(id) {
        if (ui.selected !== id) ui = { selected: id, targeting: null };
        render();
      },
    });
    showTable(cached);
    toggle.disabled = false;
  } catch (error) {
    failed(error);
  }
};
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-camera]')) {
  b.onclick = () => table?.cam.go(b.dataset['camera']!);
}
$('saveView').onclick = () => {
  const ok = table?.cam.bookmark();
  if (ok) $<HTMLButtonElement>('savedView').disabled = false;
  $('saveView').textContent = ok ? 'Saved' : 'Storage unavailable';
  window.setTimeout(() => { $('saveView').textContent = 'Save angle'; }, 1600);
};
$('labels').onclick = () => {
  const enabled = $('labels').getAttribute('aria-pressed') !== 'true';
  $('labels').setAttribute('aria-pressed', String(enabled));
  table?.setLabels(enabled);
};

$('banner').onclick = hideBanner;
$('hintBtn').onclick = askCoach;
$('undoBtn').onclick = undo;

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
  if (e.key === 'z' || e.key === 'Z') undo();
  if (e.key === 'h' || e.key === 'H') askCoach();
  if (e.key === 'Escape') {
    table?.cancel();
    ui = { ...CLEAR };
    render();
  }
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
if (new URLSearchParams(location.search).get('view') === '3d') toggle.click();
