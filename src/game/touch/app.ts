import {
  actingSide,
  botView,
  effMa,
  effAv,
  playerAt,
  player,
  onPitch,
  testTarget,
  type Square,
  type Player,
  type GameState,
  type Action,
} from '../../engine/index.ts';
import { buildModel, CLEAR, type Button, type Model } from '../controls.ts';
import { icon } from '../icons.ts';
import { previousTurn, nextTurn } from './turns.ts';
import { pending, results } from './results.ts';
import { formatEvent, bannerFor } from '../log.ts';
import { movePreview, blockPreview, SKILL_HELP, ROLL_NAME, type MovePreview } from '../preview.ts';
import { address } from './grid.ts';
import { describePlay, percentage, playStep, type Play } from './coach.ts';
import { advise, question, type Tip } from '../coaching/guide.ts';
import { createMatch, Match, ready, equal, type Team, type Saved } from './match.ts';
import { $, hit, highlight, reduced, image, name, paint, role, wide, type Frame } from './pitch.ts';

const symbols: Record<string, string> = {
  buzz: 'M8 13V4a2 2 0 014 0v7-2a2 2 0 014 0v2a2 2 0 014 1v4l-3 6H9l-6-8q0-3 3-2l2 1',
  formation: 'M3 7l9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5',
  log: 'M3 4v6h6M3 10a9 9 0 119 11 9 9 0 01-8-5M12 7v5l3 2',
  menu: 'M10 2h4l.6 2.4 2 .9L19 4l2 3-1.6 2 .6 2 2 .8v3l-2.5.5-.9 1.7 1 2.3-3 2-1.8-1.6-1.9.4-.9 2h-3l-.5-2.5-1.9-1-2 1-2-3 1.5-2-.5-2-2-.7v-3l2.4-.6 1-1.9-1-2 3-2 1.8 1.5 2-.6ZM15.5 12a3.5 3.5 0 11-7 0 3.5 3.5 0 017 0',
  next: 'M9 6l6 6-6 6',
  prev: 'M15 6l-6 6 6 6',
  play: 'M6 4l13 8-13 8Z',
  pause: 'M8 5v14M16 5v14',
  rewind: 'M3 10a9 9 0 113 9M3 3v7h7M11 9l5 3-5 3z',
  info: 'M12 11v5M12 7v.5M12 2a10 10 0 100 20 10 10 0 100-20',
};
function glyph(k: string, size = 20) {
  const path = symbols[k];
  return path
    ? '<svg aria-hidden="true" width="' +
        size +
        '" height="' +
        size +
        '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="' +
        path +
        '"/></svg>'
    : icon(k, size);
}
const key = 'sevens.live.v1';
let canSave = true;
function read(k: string) {
  try {
    return localStorage.getItem(k);
  } catch {
    canSave = false;
    return null;
  }
}
function write(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    canSave = false;
  }
}
let newDrive = false;
function fresh(team: Team = 'human', manual = false) {
  newDrive = true;
  return createMatch(team, crypto.getRandomValues(new Uint32Array(1))[0]!, manual);
}
function restore() {
  try {
    const raw = read(key);
    if (raw) return new Match(JSON.parse(raw) as Saved);
  } catch {
    canSave = false;
  }
  return fresh();
}
let match = restore();
let snapshot = '';
function save() {
  const json = JSON.stringify(match.save());
  if (json !== snapshot) {
    write(key, json);
    snapshot = json;
  }
}
let teaching = false,
  paused = false,
  rematch: Team = 'human',
  replay = -1,
  replayPlaying = false,
  manual = false;
let delay = Number(read(key + '.pace') ?? 280),
  vibration = read(key + '.buzz') !== 'off';
let timer = 0,
  flashTimer = 0,
  rollTimer = 0;
let rolling = false;
let rollId = 0;
let dice: typeof import('./cast.ts') | undefined;
let use3d = true;

let frame: Frame | undefined, lesson: Tip | undefined, lastLesson: GameState | undefined;
let lastPlay = '';
const sheet = $<HTMLDialogElement>('sheet');
const contents = sheet.querySelector('section')!;
const haptic = (ms = 9) => {
  if (vibration) navigator.vibrate?.(ms);
};
const state = () => (replay < 0 ? match.state : match.session.states[replay]!);
const playable = () => !playback && match.mine && replay < 0;
const selected = () => (match.selected ? match.state.players.find((p) => p.id === match.selected) : undefined);
function button(parent: HTMLElement, label: string, click: () => void, cls = '', symbol = '', sub = '') {
  const b = document.createElement('button');
  b.className = cls;
  b.setAttribute('aria-label', label);
  b.innerHTML =
    (symbol ? glyph(symbol, 18) : '') + '<span>' + label + (sub ? '<small>' + sub + '</small>' : '') + '</span>';
  b.onclick = () => {
    haptic();
    click();
  };
  parent.append(b);
  return b;
}
function toast(msg: string, ms = 2300) {
  clearTimeout(flashTimer);
  $('flash').innerHTML = msg;
  $('flash').classList.add('show');
  flashTimer = window.setTimeout(() => $('flash').classList.remove('show'), ms);
}
function hideEffects() {
  $('flash').classList.remove('show');
  clearRolls();
}
function clearRolls() {
  ++rollId;
  clearTimeout(rollTimer);
  rolling = false;
  dice?.stop();
  $('rolls').replaceChildren();
}

function showOpening() {
  if (newDrive) showResults(1);
  else showResults(match.session.cursor, match.session.cursor, true);
  newDrive = false;
}

function showResults(from: number, to = match.session.cursor, still = false) {
  const session = match.session;
  const queue = still ? pending(session) : results(session, from, to);
  const prompt = session.states[to]!.prompt;
  const pinned = prompt && ['reroll', 'blockReroll', 'blockDie'].includes(prompt.kind);
  // Declining a block reroll keeps the very same physical dice on the pitch.
  if (!still && !queue.length && prompt?.kind === 'blockDie' && session.states[to - 1]?.prompt?.kind === 'blockReroll')
    return;
  clearRolls();
  if (!queue.length) return;
  const id = rollId;
  const el = $('rolls');
  const quick = !match.mine && delay < 100 && replay < 0;
  rolling = true;
  async function next() {
    const entry = queue.shift()!;
    const { state, roll, html } = entry;
    dice?.stop();
    const nearBottom = roll && (wide ? roll.at.y >= state.format.width / 2 : roll.at.x < state.format.length / 2);
    el.classList.toggle('above', !!nearBottom && !$('flash').classList.contains('show'));
    const duration = still || (replay >= 0 && !replayPlaying) || reduced.matches ? 0 : quick ? 320 : 640;
    let flight = 0;
    if (roll && use3d) {
      el.textContent = typeof roll.faces[0] === 'string' ? 'Block' : roll.caption.split(' · ')[0]!;
      try {
        dice ??= await import('./cast.ts');
        if (id !== rollId) return;
        dice.show(state, roll, to + queue.length, duration);
        flight = duration;
      } catch {
        if (id !== rollId) return;
        use3d = false;
        dice?.stop();
      }
    }
    if (id !== rollId) return;
    rollTimer = window.setTimeout(() => {
      el.innerHTML = html;
      const hold = quick ? 540 : 1270;
      if (queue.length) {
        rollTimer = window.setTimeout(next, hold);
        return;
      }
      rolling = false;
      if (!pinned) rollTimer = window.setTimeout(clearRolls, 2700);
      schedule(hold);
    }, flight);
  }
  void next();
}
function dialog(title: string) {
  if (playback) {
    playback = undefined;
    render();
  }
  clearTimeout(timer);
  sheet.querySelector('h2')!.textContent = title;
  contents.replaceChildren();
  if (!sheet.open) sheet.showModal();
  return contents;
}
sheet.onclose = () => {
  render();
  schedule();
};
sheet.onclick = (e) => {
  if (e.target === sheet) {
    const r = sheet.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) sheet.close();
  }
};
$('menu').innerHTML = glyph('menu');
$('journal').innerHTML = glyph('log', 18) + 'Match log';
$('journal').onclick = () => journal();
$('menu').onclick = () => options();

function download() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(match.session.replay)], { type: 'application/json' }));
  a.download = 'sevens-v6-' + match.session.cursor + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function options() {
  const box = dialog('Match options');
  box.innerHTML =
    '<p>' +
    (canSave ? 'Progress saves in this browser.' : 'Storage unavailable. Keep this tab open.') +
    ' You play the blue side against GPT v6. A team reroll gives you another try on an eligible roll. Save one for a risk you cannot afford to fail.</p><h3>Opponent speed</h3>';
  const strip = document.createElement('div');
  strip.className = 'strip';
  box.append(strip);
  for (const [n, label] of [
    [640, 'Slow'],
    [280, 'Normal'],
    [55, 'Quick'],
  ] as const)
    button(
      strip,
      label,
      () => {
        delay = n;
        write(key + '.pace', String(n));
        options();
      },
      delay === n ? 'current' : '',
    );
  button(
    box,
    'Vibration ' + (vibration ? 'on' : 'off'),
    () => {
      vibration = !vibration;
      write(key + '.buzz', vibration ? 'on' : 'off');
      options();
    },
    'row',
    'buzz',
    'Where supported by your browser',
  );
  button(box, 'Teams and skills', () => roster(), 'row', 'info');
  button(box, 'Save replay', download, 'row', 'rewind');
  button(box, 'New match', () => newDialog(), 'row', 'play', 'Choose humans or orcs and set up your team');
  box.insertAdjacentHTML(
    'beforeend',
    '<footer><a href="https://github.com/WayneHaworth/sevens-touch-lab">GitHub</a><br>Unofficial, non-commercial fan project.</footer>',
  );
}
function newDialog() {
  const box = dialog('New match');
  box.innerHTML = '<p>Starting a new match replaces this one. You can save a replay first.</p>';
  for (const t of ['human', 'orc'] as const)
    button(
      box,
      t === 'human' ? 'Human Sevens' : 'Orc Sevens',
      () => {
        rematch = t;
        newDialog();
      },
      'row' + (t === rematch ? ' current' : ''),
      rematch === t ? 'check' : '',
    );
  button(
    box,
    manual ? 'Place my team' : 'Quick start',
    () => {
      manual = !manual;
      newDialog();
    },
    'row',
    'formation',
    manual ? 'Tap to switch to automatic setup' : 'Tap to arrange your first formation manually',
  );
  button(box, 'Save replay', download, 'row', 'rewind');
  button(
    box,
    'Start match',
    () => {
      match = fresh(rematch, manual);
      teaching = false;
      paused = false;
      replay = -1;
      lesson = undefined;
      lastLesson = undefined;
      lastPlay = '';
      hideEffects();
      save();
      sheet.close();
      render();
      showOpening();
    },
    'primary',
    'play',
  );
}
function roster() {
  const box = dialog('Teams and skills'),
    s = state();
  for (const side of ['home', 'away'] as const) {
    box.insertAdjacentHTML('beforeend', '<h3>' + s.teams[side].name + '</h3>');
    for (const p of s.players.filter((q) => q.side === side))
      button(
        box,
        name(p),
        () => details(p),
        'row',
        'info',
        p.location === 'pitch' ? p.stance + (p.activated ? ' · used' : '') : p.location.toUpperCase(),
      );
  }
}
function details(p: Player) {
  const s = state(),
    box = dialog(name(p));
  box.innerHTML =
    '<div class="hero ' +
    p.side +
    '"><img alt="" src="' +
    image(s, p) +
    '"><b>' +
    s.teams[p.side].name +
    '<br>' +
    p.stance +
    (p.veteran ? ' · Veteran' : '') +
    '</b></div><div class="stats">' +
    [
      ['MA', effMa(p)],
      ['ST', p.st],
      ['AG', p.ag + '+'],
      ['PA', p.pa ? p.pa + '+' : 'N/A'],
      ['AV', effAv(p) + '+'],
    ]
      .map(([k, v]) => '<span>' + k + '<b>' + v + '</b></span>')
      .join('') +
    '</div>' +
    p.skills.map((k) => '<p><b>' + SKILL_HELP[k].name + '</b><br>' + SKILL_HELP[k].help + '</p>').join('');
  button(box, 'Back to pitch', () => sheet.close(), 'primary', 'check');
}
function commentary(i: number) {
  const session = match.session;
  const s = session.states[i]!;
  const lines = session.events[i]!.map(
    (e) =>
      formatEvent(s, e)?.html ?? (e.type === 'move' ? name(player(s, e.playerId)) + ' moves to ' + address(e.to) : ''),
  ).filter(Boolean);
  const a = session.replay.actions[i - 1];
  if (!lines.length && a?.type === 'activate') lines.push(name(player(s, a.playerId)) + ' starts ' + a.kind);
  return lines;
}
function lastCall(end: number, n = 1) {
  const lines: string[] = [];
  for (let i = end; i > 0 && lines.length < n; i--) lines.push(...commentary(i).reverse());
  return lines.slice(0, n);
}
function journal() {
  const box = dialog('Match log');
  const last = match.session.cursor;
  const start = previousTurn(match.session.events, last, 'away');
  function watch(i: number, play: boolean) {
    sheet.close();
    review(i, play);
  }
  if (start !== null)
    button(box, 'Watch GPT’s last turn', () => watch(start, true), 'row', 'play', 'From action ' + start);
  button(box, 'Watch last play', () => watch(Math.max(0, last - 10), true), 'row', 'rewind', 'Last 10 actions');
  box.insertAdjacentHTML('beforeend', '<p>Tap a line to pause at that action. Use ← and → to step, ↑ and ↓ to jump between turns. Esc returns to live.</p>');
  for (let i = last; i > 0; i--) {
    const line = commentary(i);
    if (!line.length) continue;
    const row = document.createElement('button');
    row.className = 'logLine';
    row.innerHTML = '<small>' + i + '</small><span>' + line.reverse().join('<br>') + '</span>' + glyph('next', 16);
    row.onclick = () => watch(i, false);
    box.append(row);
    if (i === replay) row.setAttribute('aria-current', 'step');
  }
  const current = box.querySelector('[aria-current]');
  if (current) current.scrollIntoView({ block: 'center' });
  else sheet.scrollTop = 0;
}

// Only move the display. The live cursor, decisions and undo history stay intact.
function review(index: number, play = false) {
  clearTimeout(timer);
  playback = undefined;
  tap = undefined;
  hideEffects();
  replay = Math.max(0, Math.min(index, match.session.cursor));
  replayPlaying = play;
  render();
  showResults(replay, replay);
  schedule();
}
function endReplay() {
  clearTimeout(timer);
  hideEffects();
  replay = -1;
  replayPlaying = false;
  render();
  showResults(match.session.cursor, match.session.cursor, true);
  schedule();
}
function toggleReplay() {
  if (!replayPlaying && replay === match.session.cursor) {
    review(Math.max(0, replay - 10), true);
    return;
  }
  replayPlaying = !replayPlaying;
  render();
  schedule();
}
document.addEventListener('keydown', (event) => {
  if (sheet.open || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest('input, select, textarea'))) return;
  const { cursor, events } = match.session;
  const here = replay < 0 ? cursor : replay;
  if (event.key === 'ArrowLeft') review(here - 1);
  else if (event.key === 'ArrowUp') review(previousTurn(events, here - 1) ?? 0);
  else if (replay < 0) return;
  else if (event.key === 'ArrowRight') review(here + 1);
  else if (event.key === 'ArrowDown') review(nextTurn(events, here) ?? cursor);
  else if (event.key === 'Escape' || event.key === 'End') endReplay();
  else if (event.key === 'Home') review(0);
  else if (event.key === ' ' && !(event.target instanceof HTMLButtonElement)) {
    if (!event.repeat) toggleReplay();
  } else return;
  event.preventDefault();
});
function schedule(minimum = 0) {
  clearTimeout(timer);
  if (sheet.open || document.hidden || rolling) return;
  if (playback) {
    timer = window.setTimeout(advance, Math.max(minimum, 260));
    return;
  }
  if (replay >= 0) {
    if (!replayPlaying) return;
    timer = window.setTimeout(
      () => {
        if (replay >= match.session.cursor) {
          endReplay();
          return;
        }
        replay++;
        render();
        showResults(replay, replay);
        schedule();
      },
      Math.max(540, minimum),
    );
    return;
  }
  if (paused || !ready(match.state)) return;
  timer = window.setTimeout(
    () => {
      const before = match.session.states.length;
      match.botStep();
      changed(before);
    },
    Math.max(minimum, delay),
  );
}
document.addEventListener('visibilitychange', () => schedule());
function act(actions: Action[]) {
  if (!playable()) return;
  const before = match.session.states.length;
  match.act(actions);
  if (match.session.states.length === before) {
    toast('That option is no longer available.');
    return;
  }
  changed(before);
}
function changed(before: number) {
  const session = match.session;
  const es = session.events.slice(before).flat();
  const banner = bannerFor(match.state, es, 'home', session.events.slice(Math.max(0, before - 3), before).flat());
  if (banner) {
    toast('<b>' + banner.title + '</b> ' + banner.body, 3000);
    haptic(30);
  }
  showResults(before);
  if (!match.mine) {
    teaching = false;
    lesson = undefined;
    lastLesson = undefined;
  }

  lastPlay =
    session.states[before - 1]!.active === 'away' && match.state.activation ? (match.opponent.explain?.() ?? '') : '';
  save();
  render();
  schedule();
}

function score(s: GameState) {
  const a = s.teams.home,
    b = s.teams.away;
  const tile = (side: 'home' | 'away') => {
    const t = s.teams[side],
      remaining = t.rerollsLeft + t.driveRerolls,
      person = s.players.find((p) => p.side === side)!;
    return (
      '<div aria-label="' + t.name + '" class="team ' +
      side +
      (actingSide(s) === side ? ' live' : '') +
      '"><img alt="" src="' +
      image(s, person) +
      '"><div><b>' +
      (side === 'home' ? 'You' : 'GPT v6') +
      '</b><small>' +
      remaining +
      (remaining === 1 ? ' reroll' : ' rerolls') +
      '</small></div></div>'
    );
  };
  $('brand').textContent = 'Half ' + s.half + ' · Turn ' + Math.max(1, s.teams[s.active].turn) + '/' + s.format.turnsPerHalf;
  $('score').innerHTML =
    tile('home') +
    '<div class="numbers"><strong>' +
    a.score +
    ' <i>:</i> ' +
    b.score +
    '</strong></div>' +
    tile('away');
}
function choose(s: Square) {
  if (!playable()) return;
  const target = playerAt(match.state, s);
  if (match.isAim(s)) {
    act(match.actions());
    return;
  }
  if (!match.state.prompt && !rolling) clearRolls();
  const pick = match.pick(s);
  if (pick.actions?.length) {
    if (pick.actions[0]?.type === 'setupPlace') {
      act(pick.actions);
      return;
    }
    match.aim = s;
  } else if (
    target &&
    !pick.ui?.selected &&
    !match.state.prompt &&
    (target.side === 'away' || target.activated || target.stance === 'stunned')
  ) {
    details(target);
    return;
  } else {
    match.aim = null;
    if (pick.ui) match.ui = pick.ui;
    if (!pick.ui || (!target && match.state.activation && !pick.actions)) toast('Choose a highlighted square.', 1200);
  }
  haptic();
  render();
}
function clearChoice() {
  highlight(null);
  if (match.aim) match.aim = null;
  else if (match.ui.targeting) match.ui.targeting = null;
  else match.ui = { ...CLEAR };
  render();
}
function makeButton(b: Button, parent: HTMLElement) {
  const a = b.action;
  let label = b.label;
  if (label === 'Done with player') label = 'Finish';
  if (label === 'Secure the ball') label = 'Secure';
  if (label === 'Default formation') label = 'Auto setup';
  const pick = () => {
    if (a?.type === 'activate' && a.target) {
      match.ui = { selected: a.playerId, targeting: a.kind === 'block' ? 'block' : 'blitz' };
      match.aim = match.targetOf(a);
      render();
      return;
    }
    b.run();
  };
  const detail = b.action?.type === 'reroll' ? b.sub : undefined;
  const control = button(
    parent,
    label,
    pick,
    (b.tone ?? '') + (teaching && a && equal(a, lesson?.action) ? ' suggested' : ''),
    b.icon ?? '',
    detail,
  );
  if (b.action?.type === 'blockDie' && b.sub) {
    control.title = b.sub;
    control.setAttribute('aria-description', b.sub);
  }
}
function renderAim(actions: Action[], p: Player | undefined, card: Play) {
  const a = actions[0]!,
    last = actions.at(-1)!;
  const s = match.state,
    to = match.aim!,
    target = playerAt(s, to);
  let title = 'Play',
    body = address(to),
    preview: MovePreview | null = null;
  if (last.type === 'moveTo' && p) {
    preview = movePreview(s, p, to);
    title = 'Move ' + (preview?.path.length ?? 1) + (card.chance !== null ? ' · ' + percentage(card.chance) : '');
    const risk = preview?.rolls[0];
    const secure = s.activation?.kind === 'secure';
    if (preview && secure) for (const r of preview.rolls) if (r.kind === 'pickup') r.need = testTarget(p, 'secure');
    body = risk
      ? 'First risk · ' +
        (secure && risk.kind === 'pickup' ? 'Secure' : ROLL_NAME[risk.kind]) +
        ' ' +
        risk.need +
        '+ at ' +
        address(risk.square)
      : 'Clear path · no rolls';
  } else if (a.type === 'activate' && a.target && p && target) {
    title = a.kind === 'blitz' ? 'Blitz' : 'Block';
    if (a.kind === 'block') {
      const o = blockPreview(s, p, target).odds;
      body =
        o.dice +
        (o.dice === 1 ? ' die' : ' dice') +
        ' · ' +
        (o.chooser === 'home' ? 'you' : 'GPT') +
        ' pick · ' +
        percentage(o.defenderDown) +
        ' clean knockdown';
    } else body = 'Declare on ' + name(target) + '. Move next to them, then block.';
  } else if (a.type === 'pass' || a.type === 'handoff') {
    title = a.type === 'pass' ? 'Pass' : 'Hand off';
    body = target?.side === 'home' ? 'Deliver to ' + name(target) : 'Aim at ' + address(to) + ' · no friendly receiver';
  } else if (a.type === 'blitzBlock') {
    title = 'Block';
    body = 'Finish the blitz';
  } else if (a.type === 'kick') {
    title = 'Kick';
    body = 'Aim at ' + address(to) + ' · the kick can drift';
  } else if (a.type === 'touchbackGive') {
    title = 'Give ball';
    body = 'To ' + name(player(s, a.playerId));
  } else if (a.type === 'touchbackPlace') {
    title = 'Place ball';
  } else if (a.type === 'push') {
    title = 'Push';
    body = onPitch(s.format, to) ? 'Push to ' + address(to) : 'Into the crowd';
  }
  $('guide').innerHTML = '<b>' + body + '</b>';
  button($('choices'), 'Cancel', clearChoice, 'quiet', 'cross');
  button($('choices'), title, () => act(actions), 'primary', 'check');
  return preview;
}
let playback: { card: Play; queue: Action[]; origin: number } | undefined;
function play(card: Play) {
  if (!playable() || !card.actions.length) return;
  tap = undefined;
  const aside = document.querySelector('aside')!;
  aside.style.minHeight = aside.offsetHeight + 'px';
  playback = { card, queue: card.actions.slice(), origin: match.session.states.length };
  advance();
}
function advance() {
  const batch = playback;
  if (!batch) return;
  const before = match.session.states.length;
  const more = playStep(match, batch.queue);
  // Keep a safe coach move as a single Undo. The first die clears the checkpoint.
  if (match.checkpoints.includes(batch.origin)) match.checkpoints = match.checkpoints.filter((i) => i <= batch.origin);
  if (!more) playback = undefined;
  if (match.session.states.length !== before) changed(before);
  else {
    toast('The position changed. Check the next step.');
    render();
    schedule();
  }
}
function stop() {
  clearTimeout(timer);
  playback = undefined;
  render();
  schedule();
}

function odds(card: Play) {
  return (card.chance === null ? '' : '<strong>' + percentage(card.chance) + '</strong> ') + card.outcome.replace('incl. RR', 'with rerolls');
}
function closeCoach() {
  teaching = false;
  lesson = undefined;
  lastLesson = undefined;
  render();
}
function advice(card: Play | undefined) {
  const el = $('advice');
  el.replaceChildren();
  if (!card || match.ui.confirmEnd) return;
  if (!match.aim) {
    el.innerHTML = '<div class="focus"><small>Coach preview</small><strong>' + card.title + '</strong><div>' + odds(card) + '</div></div>';
    return;
  }
  const cap = document.createElement('button');
  cap.className = 'readLesson';
  cap.setAttribute('aria-haspopup', 'dialog');
  cap.innerHTML = '<span><b>' + card.title + '</b><small>' + odds(card) + '</small></span><em>See odds ›</em>';
  cap.onclick = () => explain(card);
  el.append(cap);
}
function explain(card: Play) {
  const box = dialog(card.title);
  const manual = !!match.aim;
  const run = card.run.length > 0;
  const headline =
    card.chance !== null && card.chance > 0 && card.chance < 0.1
      ? ' · about 1 in ' + Math.round(1 / card.chance).toLocaleString('en-GB')
      : '';
  box.innerHTML = '<div class="outcome">' + odds(card) + headline + '</div><p>' + card.reason + '</p>';
  if (card.rows.length) {
    const details = document.createElement('details');
    details.className = 'risk';
    details.innerHTML =
      '<summary>Route and odds (' +
      card.rows.length +
      ')</summary>' +
      card.rows.map(([k, t]) => '<div><span>' + k + '</span><b>' + t + '</b></div>').join('') +
      '<p>' +
      card.note +
      ' ' +
      (card.outcome.includes('incl. RR') ? 'The total assumes available team rerolls.' : '') +
      ' Pitch numbers show move percentages before team rerolls. Tap a destination for its route.</p>';
    box.append(details);
  } else if (card.note) box.insertAdjacentHTML('beforeend', '<p>' + card.note + '</p>');
  if (!manual && card.actions.length) {
    const hint = match.state.prompt
      ? 'Applies this choice only.'
      : run
        ? 'Includes the receiver’s run. Stops at any decision.'
        : card.actions.length === 1
          ? 'Plays this choice only.'
          : 'Stops at a decision or the end of this route.';
    button(
      box,
      'Play it',
      () => {
        sheet.close();
        play(card);
      },
      'primary',
      'play',
      hint,
    );
  }
  button(box, 'Back to pitch', () => sheet.close(), 'row', 'prev');
  if (!manual)
    button(
      box,
      'Hide suggestions',
      () => {
        teaching = false;
        sheet.close();
      },
      'row',
      'hint',
      question(botView(match.state)),
    );
}
function describe(model: Model, p: Player | undefined) {
  const s = match.state,
    act = s.activation;
  if (s.prompt?.kind === 'blockDie')
    return model.hint + (use3d ? ' Tap a settled die or a result below.' : ' Pick a result below.');
  if (match.ui.targeting === 'blitz') return 'Tap an opponent to declare your blitz.';
  if (s.prompt || match.ui.confirmEnd || match.ui.targeting) return model.hint;
  if (s.phase === 'setup')
    return match.ui.selected
      ? 'Tap an open square to place your player.'
      : 'Choose a reserve to place, or use auto setup.';
  if (s.phase === 'kickoff') return 'Kick-off · choose a highlighted square to aim.';
  if (act && p) {
    const verb =
      act.kind === 'blitz' && act.blitzTarget && !act.blocked ? 'Blitz #' + act.blitzTarget.slice(1) : act.kind;
    const left = act.maLeft + ' moves + ' + act.rushesLeft + ' rushes';
    return (
      '<b>' +
      name(p) +
      (p.pos ? ' at ' + address(p.pos) : '') +
      '</b> · ' +
      verb +
      ' · ' +
      left +
      (match.throwing ? ' · Aim throw' : '')
    );
  }
  if (!p && !match.legal.some((a) => a.type === 'activate')) return 'Everyone has acted. End your turn.';
  if (p)
    return (
      '<b>' +
      name(p) +
      (p.pos ? ' at ' + address(p.pos) : '') +
      '</b> · MA ' +
      effMa(p) +
      ' · ST ' +
      p.st +
      ' · AG ' +
      p.ag +
      '+'
    );
  return '<div class="focus"><small>Your turn</small><strong>Tap a blue player</strong></div>';
}
function render() {
  const s = state(),
    real = replay < 0,
    our = playable(),
    over = s.phase === 'gameOver';
  const legal = our ? match.legal : [];
  const i = real ? match.session.cursor : replay;
  const p = real ? selected() : undefined;
  if (!playback) document.querySelector('aside')!.style.minHeight = '';
  score(s);
  const model: Model = our
    ? buildModel(s, legal, match.ui, {
        act,
        setUi: (u) => {
          match.ui = u;
          match.aim = null;
          render();
        },
      })
    : { hint: '', buttons: [], pickable: [], highlights: [] };
  if (our && teaching && s !== lastLesson) {
    lesson = advise(botView(s), legal, lesson?.line);
    lastLesson = s;
  }

  const actions = our ? match.actions() : [];
  const aiming = actions.length > 0;
  const card =
    our && (aiming || teaching)
      ? describePlay(botView(s), teaching ? lesson : undefined, match.session.events[i]!, actions)
      : undefined;
  const drawing = teaching && !aiming && !match.ui.confirmEnd && (our || !!playback);
  const marks = drawing ? (lesson?.marks ?? []) : [];
  advice(card);
  const tools = $('tools'),
    choices = $('choices'),
    guide = $('guide');
  tools.replaceChildren();
  choices.replaceChildren();
  guide.replaceChildren();
  let preview: MovePreview | null = null;
  const coaching = our && teaching && !aiming && !match.ui.confirmEnd && !!card;
  const picking = our && !coaching && !aiming && !p && !s.prompt && !s.activation && !match.ui.confirmEnd &&
    s.phase === 'turn' && legal.some((a) => a.type === 'activate');
  document.querySelector('aside')!.classList.toggle('picking', picking);
  document.querySelector('aside')!.classList.toggle('coaching', coaching);
  if (playback) {
    const { card, queue } = playback;
    guide.innerHTML = '<b>Coach · ' + card.title + '</b><br>' + odds(card) + ' at start';
    button(
      choices,
      'Stop',
      stop,
      'primary',
      'pause',
      'Step ' + (card.actions.length - queue.length) + ' of ' + card.actions.length,
    );
  } else if (!real) {
    const last = match.session.cursor;
    const line = commentary(i).join(' · ') || (i ? 'Action complete' : 'Start of match');
    guide.innerHTML = '<b>Replay · ' + i + ' / ' + last + '</b><div class="eventLine">' + line + '</div>';
    button(choices, 'Back', () => review(i - 1), '', 'prev').disabled = i === 0;
    button(choices, replayPlaying ? 'Pause' : i === last ? 'Replay' : 'Play', toggleReplay, 'primary', replayPlaying ? 'pause' : 'play');
    button(choices, 'Next', () => review(i + 1), '', 'next').disabled = i === last;
    button(tools, 'Previous turn', () => review(previousTurn(match.session.events, i - 1) ?? 0), '', 'rewind').disabled = !i;
    button(tools, 'Back to live', endReplay, 'amber', 'next');
  } else if (over) {
    const diff = s.teams.home.score - s.teams.away.score;
    guide.innerHTML = '<b>Full time · ' + (diff > 0 ? 'You win' : diff < 0 ? 'GPT v6 wins' : 'Draw') + '</b>';
    button(choices, 'Save replay', download, '', 'rewind');
    button(choices, 'New match', newDialog, 'primary', 'play');
  } else if (!our) {
    guide.innerHTML =
      '<b>GPT v6</b> · ' +
      (paused
        ? 'Paused'
        : s.phase === 'setup'
          ? 'Setting up'
          : s.phase === 'kickoff'
            ? 'Kick-off'
            : lastPlay || 'Planning the next play');
    button(
      choices,
      paused ? 'Resume' : 'Pause',
      () => {
        paused = !paused;
        render();
        schedule();
      },
      'primary',
      paused ? 'play' : 'pause',
    );
  } else if (coaching) {
    button(choices, 'Back', closeCoach, '', 'prev');
    button(choices, 'Explain play', () => explain(card), '').setAttribute('aria-haspopup', 'dialog');
    if (card.actions.length)
      button(choices, 'Play it', () => play(card), 'primary', 'play')
        .setAttribute('aria-description', 'Coach plays until the next decision or the end of this play.');
  } else if (actions.length) {
    preview = renderAim(actions, p, card!);
  } else {
    guide.innerHTML = describe(model, p);
    if (model.pickable.length) {
      const rail = document.createElement('div');
      rail.className = 'bench';
      choices.append(rail);
      for (const id of model.pickable) {
        const pl = player(s, id);
        button(
          rail,
          role(pl)[0] + id.slice(1),
          () => {
            match.ui = { selected: id, targeting: null };
            render();
          },
          match.ui.selected === id ? 'current' : '',
        );
      }
    }
    if (s.activation?.kind === 'pass' && legal.some((a) => a.type === 'pass'))
      button(
        choices,
        match.throwing ? 'Walk' : 'Aim throw',
        () => {
          match.throwing = !match.throwing;
          render();
        },
        'primary',
        'pass',
      );
    for (const b of model.buttons) {
      if (b.action?.type === 'endTurn' && !match.ui.confirmEnd) {
        makeButton(b, tools);
        continue;
      }
      makeButton(b, choices);
    }
    if (s.prompt?.kind === 'push') {
      const origin = player(s, s.prompt.playerId).pos!;
      for (const a of legal)
        if (a.type === 'push') {
          const dx = a.square.x - origin.x,
            dy = a.square.y - origin.y;
          const direction = wide ? Math.atan2(dy, dx) : Math.atan2(-dx, dy);
          const arrow = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'][(Math.round((direction * 4) / Math.PI) + 8) % 8]!;
          button(
            choices,
            arrow + ' ' + (onPitch(s.format, a.square) ? address(a.square) : 'Crowd'),
            () => act([a]),
            'primary',
          );
        }
    }
    if (!choices.children.length) {
      if (p && !s.prompt) button(choices, 'Deselect', clearChoice, 'quiet', 'cross');
      else if (!s.prompt && s.phase === 'turn' && legal.some((a) => a.type === 'activate'))
        button(choices, 'Player list', pickPlayer);
      else if (s.prompt?.kind === 'touchback') button(choices, 'Choose player', pickPlayer, 'primary', 'ball');
      else if (s.phase === 'kickoff')
        button(
          choices,
          'Aim centrally',
          () => {
            const kicks = legal.filter((a) => a.type === 'kick');
            const a =
              kicks.find(
                (k) =>
                  k.square.y === Math.floor(s.format.width / 2) &&
                  k.square.x === kicks[Math.floor(kicks.length / 2)]?.square.x,
              ) ?? kicks[0];
            if (a) choose(a.square);
          },
          'primary',
          'ball',
        );
    }
  }
  if (real && !playback && !coaching) {
    const b = button(
      tools,
      'Undo',
      () => {
        if (match.aim || match.ui.confirmEnd || match.ui.targeting || (!s.activation && match.ui.selected)) {
          clearChoice();
          match.ui.confirmEnd = false;
        } else {
          match.undo();
          lesson = undefined;
          lastLesson = undefined;
          hideEffects();
        }
        render();
      },
      '',
      'undo',
    );
    b.disabled = !our || (!match.aim && !match.ui.confirmEnd && !match.ui.selected && !match.checkpoints.length);
    if (p && our) button(tools, 'Stats', () => details(p), '', 'info');
    if (our && !aiming && !match.ui.confirmEnd) {
      const toggle = button(
        tools,
        teaching ? 'Close coach' : 'Coach',
        () => {
          teaching = !teaching;
          if (!teaching) {
            lesson = undefined;
            lastLesson = undefined;
          }
          render();
        },
        '',
        'hint',
      );
      toggle.setAttribute('aria-controls', 'advice');
      toggle.setAttribute('aria-expanded', String(teaching));
    } else if (!p || !our) button(tools, 'Team', roster, '', 'info');
  }
  choices.className = choices.children.length > 3 ? 'many' : '';
  if (our && !coaching && !actions.length && model.buttons.some((b) => b.icon === 'move')) choices.classList.add('verbs');
  const lines = lastCall(i, 6);
  $('feed').innerHTML = lines.map((v) => '<div>' + v + '</div>').join('');
  const canWalk =
    our &&
    !coaching &&
    !s.prompt &&
    !match.ui.targeting &&
    !!p &&
    legal.some((a) => a.type === 'moveTo' || (a.type === 'activate' && a.playerId === p.id && a.kind === 'move'));
  if (canWalk && !aiming)
    guide.insertAdjacentHTML(
      'beforeend',
      '<span class="legend">● 100% · Chance to reach each square (%) before team rerolls</span>',
    );
  frame = {
    s,
    selected: coaching ? null : p?.id ?? null,
    highlights: coaching ? [] : model.highlights.filter((h) => h.kind !== 'pass' || match.throwing || !!playerAt(s, h.square)),
    marks,
    run: drawing ? (playback?.card.run ?? card?.run ?? []) : [],
    preview,
    aim: our ? match.aim : null,
    canWalk,
  };
  paint(frame);
  if (real) save();
}
function pickPlayer() {
  const box = dialog('Choose player');
  const ids = new Set(
    match.legal.flatMap((a) => (a.type === 'activate' || a.type === 'touchbackGive' ? [a.playerId] : [])),
  );
  for (const p of match.state.players.filter((p) => ids.has(p.id)))
    button(
      box,
      name(p),
      () => {
        sheet.close();
        choose(p.pos!);
      },
      'row',
      'move',
      p.skills.join(' · '),
    );
  if (!ids.size) {
    box.innerHTML = '<p>No available players. End your turn to continue.</p>';
  }
}

let tap: { id: number; x: number; y: number; source: Square } | undefined;
const stage = $('stage');
stage.onpointerdown = (e) => {
  if (!playable() || e.button !== 0 || !e.isPrimary) return;
  const state = match.state;
  const source = hit(
    e.clientX,
    e.clientY,
    state,
    (!match.selected && !state.prompt) || !!match.ui.targeting || state.prompt?.kind === 'touchback',
  );
  if (!source) return;
  tap = { id: e.pointerId, x: e.clientX, y: e.clientY, source };
  stage.setPointerCapture(e.pointerId);
};
stage.onpointerup = (e) => {
  if (!playable() || !tap || e.pointerId !== tap.id) return;
  const { source, x, y } = tap;
  tap = undefined;
  if (Math.hypot(e.clientX - x, e.clientY - y) > 16) return;
  if (teaching && !match.aim) closeCoach();
  if (match.state.prompt?.kind === 'blockDie') {
    const index = dice?.dieAt(x, y);
    const choice = match.legal.find((a) => a.type === 'blockDie' && a.index === index);
    if (choice && !rolling) {
      haptic();
      act([choice]);
    }
    return;
  }
  highlight(source);
  choose(source);
};
stage.onpointercancel = () => {
  tap = undefined;
};
window.addEventListener('blur', () => {
  tap = undefined;
});
window.addEventListener('storage', (e) => {
  if (e.key !== key || !e.newValue || e.newValue === snapshot) return;
  clearTimeout(timer);
  tap = undefined;
  hideEffects();
  replay = -1;
  playback = undefined;
  match = restore();
  teaching = false;
  snapshot = e.newValue;
  lastLesson = undefined;
  lesson = undefined;
  if (sheet.open) sheet.close();
  render();
  showOpening();
  schedule();
});
new ResizeObserver(() => {
  if (frame) {
    const orientation = wide;
    paint(frame);
    dice?.resize();
    if (orientation !== wide && frame.s.prompt?.kind === 'push') render();
  }
}).observe(stage);
render();
showOpening();
schedule();
