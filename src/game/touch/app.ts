import {
  actingSide,
  ballSquare,
  botView,
  effMa,
  effAv,
  playerAt,
  player,
  onPitch,
  sameSquare,
  testTarget,
  sq,
  type Square,
  type Player,
  type GameState,
  type Action,
} from '../../engine/index.ts';
import { buildModel, CLEAR, type Button, type Model } from '../controls.ts';
import { icon } from '../icons.ts';
import { formatEvent, bannerFor, faceName } from '../log.ts';
import { movePreview, blockPreview, SKILL_HELP, ROLL_NAME, type MovePreview } from '../preview.ts';
import { address, describePlay, percentage, playStep, type Play } from './coach.ts';
import { advise, question, type Tip } from '../coaching/guide.ts';
import { createMatch, Match, ready, equal, type Team, type Saved } from './match.ts';
import {
  $,
  cursor,
  field,
  hit,
  image,
  modes,
  name,
  offset,
  paint,
  piece,
  reduced,
  role,
  wide,
  type Frame,
  type Mode,
  type Layer,
} from './pitch.ts';

const designs = {
  tabletop: [
    'Tabletop',
    'Lift and place painted figures. Watch the dice tumble.',
    'M3 7l9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5',
  ],
  broadcast: [
    'Broadcast',
    'Follow the play with a TV camera and instant replay.',
    'M3 6h18v14H3zM8 2l4 4 4-4M10 10v6l5-3z',
  ],
  commander: [
    'Commander',
    'Map tackle zones, possible threats and move odds.',
    'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18',
  ],
  thumb: [
    'One hand',
    'Aim from the bottom of the screen with a thumb pad.',
    'M8 13V4a2 2 0 014 0v7-2a2 2 0 014 0v2a2 2 0 014 1v4l-3 6H9l-6-8q0-3 3-2l2 1',
  ],
  apprentice: [
    'Apprentice',
    'See the odds. Tap Why? to learn or Play it to watch.',
    'M2 8l10-5 10 5-10 5zM6 11v6q6 5 12 0v-6M22 8v7',
  ],
};
const symbols: Record<string, string> = {
  log: 'M5 5h15M5 12h15M5 19h10',
  menu: 'M3 6h18M3 12h18M3 18h18M8 4v4m8 2v4M9 16v4',
  down: 'M6 9l6 6 6-6',
  prev: 'M15 6l-6 6 6 6',
  next: 'M9 6l6 6-6 6',
  play: 'M6 4l13 8-13 8Z',
  pause: 'M8 5v14M16 5v14',
  rewind: 'M3 10a9 9 0 113 9M3 3v7h7M11 9l5 3-5 3z',
  info: 'M12 11v5M12 7v.5M12 2a10 10 0 100 20 10 10 0 100-20',
};
function glyph(k: string, size = 20) {
  const path = symbols[k] ?? designs[k as Mode]?.[2];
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
const base = new URL(document.body.dataset.base ?? './', location.href);
const modeFromUrl = () => modes.find((k) => location.pathname.endsWith('/' + k + '/')) ?? 'tabletop';
let mode: Mode = modeFromUrl();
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
function fresh(team: Team = 'human', manual = false) {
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
let layer: Layer = 'Odds',
  teaching = true,
  pointer = ballSquare(match.state) ?? sq(0, 0);
let paused = false,
  rematch: Team = 'human',
  replay = -1,
  manual = false;
let follow = true,
  delay = Number(read(key + '.pace') ?? 280),
  vibration = read(key + '.buzz') !== 'off';
let timer = 0,
  flashTimer = 0,
  rollTimer = 0;
let frame: Frame | undefined, lesson: Tip | undefined, lastLesson: GameState | undefined;
let thrower: typeof import('./cast.ts') | undefined;
let failedWebGL = false;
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
    (symbol ? glyph(symbol, 18) : '') +
    (cls.includes('iconOnly') ? '' : '<span>' + label + (sub ? '<small>' + sub + '</small>' : '') + '</span>');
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
  $('rolls').replaceChildren();
  thrower?.stop();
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
function switcher() {
  const box = dialog('Switch view');
  box.innerHTML = '<p>Same match, same decision. Pick a different way to play.</p>';
  modes.forEach((k) => {
    const b = button(
      box,
      designs[k][0]!,
      () => {
        if (k !== mode) {
          mode = k;
          if (document.body.dataset.base) history.replaceState(null, '', new URL(k + '/', base));
          hideEffects();
          centrePointer();
          resetDrag();
        }
        sheet.close();
      },
      'row' + (k === mode ? ' current' : ''),
      k,
      designs[k][1]!,
    );
    b.setAttribute('aria-pressed', String(k === mode));
  });
}
$('modes').onclick = switcher;
$('menu').innerHTML = glyph('menu');
$('journal').innerHTML = glyph('log');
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
    ' You play the blue side against GPT v6.</p><h3>Opponent speed</h3>';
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
    'thumb',
    'Where supported by your browser',
  );
  button(box, 'Teams and skills', () => roster(), 'row', 'info');
  button(box, 'Save replay', download, 'row', 'rewind');
  button(box, 'New match', () => newDialog(), 'row', 'play', 'Choose humans or orcs and set up your team');
  box.insertAdjacentHTML(
    'beforeend',
    '<footer><a href="' +
      new URL('drills/', base).href +
      '">Original five drills</a> · <a href="https://github.com/WayneHaworth/sevens-touch-lab">GitHub</a><br>Unofficial, non-commercial fan project.</footer>',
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
    'tabletop',
    manual ? 'Tap to switch to automatic setup' : 'Tap to arrange your first formation manually',
  );
  button(box, 'Save replay', download, 'row', 'rewind');
  button(
    box,
    'Start match',
    () => {
      match = fresh(rematch, manual);
      paused = false;
      replay = -1;
      lesson = undefined;
      lastLesson = undefined;
      lastPlay = '';
      hideEffects();
      centrePointer();
      save();
      sheet.close();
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
  button(
    box,
    'Watch last play',
    () => {
      sheet.close();
      startReplay();
    },
    'row',
    'rewind',
  );
  for (let i = match.session.cursor; i > 0; i--) {
    const line = commentary(i);
    if (line.length)
      box.insertAdjacentHTML(
        'beforeend',
        '<div class="logLine"><small>' + i + '</small><div>' + line.reverse().join('<br>') + '</div></div>',
      );
  }
}
function startReplay() {
  clearTimeout(timer);
  hideEffects();
  replay = Math.max(0, match.session.cursor - 10);
  render();
  schedule();
}
function endReplay() {
  replay = -1;
  render();
  schedule();
}
function schedule() {
  clearTimeout(timer);
  if (sheet.open || document.hidden) return;
  if (playback) {
    timer = window.setTimeout(advance, 260);
    return;
  }
  if (replay >= 0) {
    timer = window.setTimeout(() => {
      if (replay >= match.session.cursor) {
        endReplay();
        return;
      }
      replay++;
      render();
      schedule();
    }, 540);
    return;
  }
  if (paused || !ready(match.state)) return;
  timer = window.setTimeout(() => {
    const before = match.session.states.length;
    match.botStep();
    changed(before);
  }, delay);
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
  const die = es.filter((e) => e.type === 'blockDice' || e.type === 'roll').at(-1);
  if (die) {
    clearTimeout(rollTimer);
    $('rolls').innerHTML =
      die.type === 'blockDice'
        ? die.dice.map(faceName).join(' · ')
        : die.what + ' ' + die.dice.join(' + ') + (die.success === false ? ' ×' : die.success ? ' ✓' : '');
    rollTimer = window.setTimeout(() => $('rolls').replaceChildren(), 2100);
    if (mode === 'tabletop' && !failedWebGL && !reduced.matches) {
      const ticket = session.cursor;
      void import('./cast.ts')
        .then((c) => {
          thrower = c;
          if (mode === 'tabletop' && session === match.session && ticket === session.cursor && replay < 0)
            c.show(session, before);
        })
        .catch(() => {
          failedWebGL = true;
          thrower?.stop();
        });
    }
  }
  if (!match.mine) lesson = undefined;

  lastPlay =
    session.states[before - 1]!.active === 'away' && match.state.activation ? (match.opponent.explain?.() ?? '') : '';
  centrePointer();
  save();
  render();
  schedule();
}
function centrePointer() {
  const s = match.state;
  pointer =
    match.aim ?? selected()?.pos ?? ballSquare(s) ?? s.players.find((p) => p.pos && p.side === 'home')?.pos ?? sq(0, 0);
}

function score(s: GameState) {
  const a = s.teams.home,
    b = s.teams.away;
  const tile = (side: 'home' | 'away') => {
    const t = s.teams[side],
      person = s.players.find((p) => p.side === side)!;
    return (
      '<div class="team ' +
      side +
      (actingSide(s) === side ? ' live' : '') +
      '"><img alt="" src="' +
      image(s, person) +
      '"><div><b>' +
      (side === 'home' ? 'You' : 'GPT v6') +
      '</b><small>' +
      t.name.split(' ')[0] +
      's · ' +
      (t.rerollsLeft + t.driveRerolls) +
      ' RR</small></div></div>'
    );
  };
  $('score').innerHTML =
    tile('home') +
    '<div class="numbers"><strong>' +
    a.score +
    ' <i>:</i> ' +
    b.score +
    '</strong><small>H' +
    s.half +
    ' · T' +
    Math.max(a.turn, b.turn, 1) +
    '/' +
    s.format.turnsPerHalf +
    '</small></div>' +
    tile('away');
}
function choose(s: Square, drop = false) {
  if (!playable()) return;
  const target = playerAt(match.state, s);
  if (!drop && match.isAim(s)) {
    act(match.actions());
    return;
  }
  const pick = match.pick(s);
  pointer = s;
  if (pick.actions?.length) {
    if (pick.actions[0]?.type === 'setupPlace') {
      act(pick.actions);
      return;
    }
    const p = selected();
    if (drop && p && pick.actions.at(-1)?.type === 'moveTo') {
      const route = movePreview(match.state, p, s);
      if (route && !route.rolls.length && match.state.activation?.kind !== 'secure') {
        haptic(17);
        act(pick.actions);
        return;
      }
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
    (b.tone ?? '') + (mode === 'apprentice' && teaching && a && equal(a, lesson?.action) ? ' suggested' : ''),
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
  resetDrag();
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
  return (card.chance === null ? '' : '<strong>' + percentage(card.chance) + '</strong> ') + card.outcome;
}
function advice(card: Play | undefined) {
  const el = $('advice');
  el.replaceChildren();
  if (!card || match.ui.confirmEnd) return;
  const apprentice = mode === 'apprentice';
  const manual = !!match.aim;
  const hidden = apprentice && !teaching && !manual;
  const cap = document.createElement('button');
  cap.className = 'readLesson';
  cap.setAttribute('aria-haspopup', 'dialog');
  const label = hidden ? 'Hint hidden' : card.title;
  cap.innerHTML =
    (!manual && !hidden ? glyph('apprentice', 17) : '') +
    '<span><b>' +
    label +
    '</b><small>' +
    odds(card) +
    '</small></span><em>' +
    (hidden ? 'Reveal' : manual ? 'Odds' : 'Why?') +
    ' ›</em>';
  cap.onclick = () => {
    if (hidden) {
      teaching = true;
      render();
    } else explain(card);
  };
  el.append(cap);
  if (!hidden && !manual && card.actions.length) {
    const b = button(el, 'Play it', () => play(card), 'playIt', 'play');
    b.setAttribute('aria-description', 'Coach plays ' + card.title + ' until a decision or the end of this play.');
  }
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
  if (mode === 'apprentice' && !manual)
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
function extras(s: GameState, i: number) {
  const el = $('extra');
  el.replaceChildren();
  if (mode === 'commander') {
    for (const k of ['Zones', 'Reach', 'Odds', 'Off'] as const)
      button(
        el,
        k,
        () => {
          layer = k;
          render();
          toast(
            {
              Zones: 'Number of opposing tackle zones',
              Reach: 'Possible next-turn threats, ignoring dodges',
              Odds: 'Select a player for move success percentages',
              Off: 'Overlays hidden',
            }[k],
          );
        },
        layer === k ? 'current' : '',
      );
  }
  if (mode === 'broadcast') {
    const who =
      s.players.find((p) => p.id === (s.activation?.playerId ?? s.ball.carrier)) ??
      s.players.find((p) => p.side === s.active)!;
    el.innerHTML =
      '<img src="' +
      image(s, who) +
      '" alt=""><div><b>' +
      (replay >= 0 ? 'REPLAY' : 'LIVE') +
      ' · ' +
      name(who) +
      '</b><span>' +
      (lastCall(i)[0] ?? 'The teams take the field') +
      '</span></div>';
    if (replay < 0)
      button(el, follow ? 'Full pitch' : 'Follow', () => {
        follow = !follow;
        render();
      });
  }
  if (mode === 'thumb' && playable()) {
    button(el, 'Previous player', () => cycle(-1), 'iconOnly', 'prev');
    const p = playerAt(s, pointer);
    button(el, (p ? name(p) : address(pointer)) + ' · Pick', () => choose(pointer), 'current');
    button(el, 'Next player', () => cycle(1), 'iconOnly', 'next');
  }
}
function cycle(dir: number) {
  const s = match.state;
  const ids = new Set(
    match.legal.flatMap((a) => (a.type === 'activate' || a.type === 'touchbackGive' ? [a.playerId] : [])),
  );
  const ps = s.players.filter((p) => p.pos && (ids.size ? ids.has(p.id) : true));
  if (!ps.length) return;
  const idx = ps.findIndex((p) => sameSquare(pointer, p.pos!));
  pointer = ps[idx < 0 ? 0 : (idx + dir + ps.length) % ps.length]!.pos!;
  render();
}
function describe(model: Model, p: Player | undefined) {
  const s = match.state,
    act = s.activation;
  if (s.prompt?.kind === 'blockDie') return model.hint + ' Tap a die to choose.';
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
    return '<b>' + name(p) + '</b> · ' + verb + ' · ' + left + (match.throwing ? ' · Aim throw' : '');
  }
  if (!p && !match.legal.some((a) => a.type === 'activate')) return 'Everyone has acted. End your turn.';
  if (p) return '<b>' + name(p) + '</b> · MA ' + effMa(p) + ' · ST ' + p.st + ' · AG ' + p.ag + '+';
  if (mode === 'thumb') return '<b>Your turn</b> · Use the arrows to cycle players.';
  if (mode === 'tabletop') return '<b>Your turn</b> · Lift a blue figure or tap to select.';
  if (mode === 'commander')
    return (
      '<b>Select a unit</b> · ' +
      {
        Zones: 'Red shows enemy zones',
        Reach: 'Red shows possible threats',
        Odds: 'Preview move percentages',
        Off: 'Map layers off',
      }[layer]
    );
  return '<b>Your turn</b> · Tap a blue player to act.';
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
  document.body.className = mode;
  document.title = designs[mode][0] + ' | Sevens Match Lab';
  $('modes').innerHTML = glyph(mode) + '<b>' + designs[mode][0] + '</b>' + glyph('down', 17);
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
  if (our && s !== lastLesson) {
    lesson = advise(botView(s), legal, lesson?.line);
    lastLesson = s;
  }

  const actions = our ? match.actions() : [];
  const aiming = actions.length > 0;
  const card = our && lesson ? describePlay(botView(s), lesson, match.session.events[i]!, actions) : undefined;
  const drawing =
    (mode === 'apprentice' ? teaching : !!(playback || card?.run.length)) &&
    !aiming &&
    !match.ui.confirmEnd &&
    (our || !!playback);
  const marks = drawing ? (lesson?.marks ?? []) : [];
  advice(card);
  const tools = $('tools'),
    choices = $('choices'),
    guide = $('guide');
  tools.replaceChildren();
  choices.replaceChildren();
  guide.replaceChildren();
  $('pad').hidden = mode !== 'thumb' || !our;
  extras(s, i);
  let preview: MovePreview | null = null;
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
    guide.innerHTML = 'Replay · ' + i + ' / ' + match.session.cursor;
    button(choices, 'Back to live match', endReplay, 'primary', 'play');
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
    button(choices, 'Match log', journal, '', 'log');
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
        button(choices, 'Choose player', pickPlayer, 'primary', 'move');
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
  if (real && !playback) {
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
          centrePointer();
        }
        render();
      },
      '',
      'undo',
    );
    b.disabled = !our || (!match.aim && !match.ui.confirmEnd && !match.ui.selected && !match.checkpoints.length);
    if (p && our) button(tools, 'Stats', () => details(p), '', 'info');
    if (mode === 'broadcast') button(tools, 'Replay', startReplay, '', 'rewind');
    else if (mode === 'apprentice' && our && card)
      button(
        tools,
        teaching ? 'Hide' : 'Show',
        () => {
          teaching = !teaching;
          render();
        },
        '',
        'hint',
      );
    else if (!p || !our) button(tools, 'Team', roster, '', 'info');
  }
  choices.className = choices.children.length > 3 ? 'many' : '';
  if (our && !actions.length && model.buttons.some((b) => b.icon === 'move')) choices.classList.add('verbs');
  const lines = lastCall(i, 6);
  $('feed').innerHTML = lines.map((v) => '<div>' + v + '</div>').join('');
  const current = s.activation?.playerId;
  const centre = current ? s.players.find((q) => q.id === current)?.pos : undefined;
  const focus = centre ?? ballSquare(s);
  const canWalk =
    our &&
    !s.prompt &&
    !match.ui.targeting &&
    !!p &&
    legal.some((a) => a.type === 'moveTo' || (a.type === 'activate' && a.playerId === p.id && a.kind === 'move'));
  if (canWalk && !aiming && (mode !== 'commander' || layer === 'Odds'))
    guide.insertAdjacentHTML(
      'beforeend',
      '<span class="legend">● 100% · Numbers show move % before team rerolls</span>',
    );
  frame = {
    s,
    mode,
    selected: p?.id ?? null,
    highlights: model.highlights.filter((h) => h.kind !== 'pass' || match.throwing || !!playerAt(s, h.square)),
    layer,
    marks,
    run: drawing ? (playback?.card.run ?? card?.run ?? []) : [],
    preview,
    aim: our ? match.aim : null,
    pointer: mode === 'thumb' && our ? pointer : null,
    canWalk,
    focus,
    zoom: follow && !reduced.matches && !our && !playback,
    active: our,
  };
  paint(frame);
  save();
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

type Grip = { id: number; x: number; y: number; source: Square; player?: Player | undefined; dragging: boolean };
let grip: Grip | undefined;
function resetDrag() {
  if (grip?.player) {
    const node = piece(grip.player.id);
    node?.classList.remove('lifted');
    if (node) node.style.translate = '';
  }
  grip = undefined;
}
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
  const p = playerAt(state, source);
  const movable =
    mode === 'tabletop' &&
    p &&
    p.side === 'home' &&
    !state.prompt &&
    !match.ui.targeting &&
    (match.legal.some(
      (a) =>
        (a.type === 'activate' && a.playerId === p.id && a.kind === 'move') ||
        (a.type === 'setupPlace' && a.playerId === p.id),
    ) ||
      state.activation?.playerId === p.id);
  grip = { id: e.pointerId, x: e.clientX, y: e.clientY, source, player: movable ? p : undefined, dragging: false };
  stage.setPointerCapture(e.pointerId);
  if (grip.player) piece(grip.player.id).classList.add('lifted');
};
stage.onpointermove = (e) => {
  if (!grip?.player || e.pointerId !== grip.id) return;
  const dx = e.clientX - grip.x,
    dy = e.clientY - grip.y;
  if (!grip.dragging && Math.hypot(dx, dy) > 6) {
    grip.dragging = true;
    haptic();
    // Keep the same pixel-to-square transform until release.
    if (!match.state.activation && frame) {
      paint({ ...frame, selected: grip.player.id, canWalk: match.state.phase === 'turn', aim: null, preview: null });
    }
  }
  if (!grip.dragging) return;
  const node = piece(grip.player.id);
  node.classList.add('lifted');
  node.style.translate = dx + 'px ' + dy + 'px';
  cursor(hit(e.clientX, e.clientY, match.state, false));
};
stage.onpointerup = (e) => {
  if (!grip || e.pointerId !== grip.id) return;
  const target = grip.dragging ? hit(e.clientX, e.clientY, match.state, false) : grip.source;
  const moved = grip.dragging;
  const far = Math.hypot(e.clientX - grip.x, e.clientY - grip.y) > 16;
  const dragged = grip.player;
  resetDrag();
  cursor(null);
  if (target && moved && dragged && !match.state.activation) {
    match.ui = { selected: dragged.id, targeting: null };
    match.aim = null;
  }
  if (target && (moved || !far)) choose(target, moved);
  else render();
};
stage.onpointercancel = () => {
  resetDrag();
  render();
};
const pad = $('pad');
let finger: { x: number; y: number; point: Square; drag: boolean } | null = null;
pad.onpointerdown = (e) => {
  if (!playable() || !e.isPrimary) return;
  pad.setPointerCapture(e.pointerId);
  finger = { x: e.clientX, y: e.clientY, point: pointer, drag: false };
};
pad.onpointermove = (e) => {
  if (!finger || !e.isPrimary) return;
  const dx = e.clientX - finger.x,
    dy = e.clientY - finger.y;
  if (Math.hypot(dx, dy) > 5) finger.drag = true;
  if (!finger.drag) return;
  const next = offset(finger.point, Math.round(dx / 17), Math.round(dy / 9));
  if (!sameSquare(next, pointer)) {
    pointer = next;
    cursor(next);
    haptic(5);
    const target = playerAt(match.state, next);
    const label = target ? name(target) : address(next);
    const b = $('extra').querySelector('button.current span');
    if (b) b.textContent = label + ' · Pick';
  }
};
pad.onpointerup = (e) => {
  if (!e.isPrimary) return;
  if (finger && !finger.drag) choose(pointer);
  finger = null;
};
pad.onpointercancel = () => {
  finger = null;
};
window.addEventListener('blur', () => {
  resetDrag();
  finger = null;
});
window.addEventListener('storage', (e) => {
  if (e.key !== key || !e.newValue || e.newValue === snapshot) return;
  clearTimeout(timer);
  resetDrag();
  hideEffects();
  replay = -1;
  playback = undefined;
  match = restore();
  snapshot = e.newValue;
  lastLesson = undefined;
  lesson = undefined;
  centrePointer();
  if (sheet.open) sheet.close();
  render();
  schedule();
});
new ResizeObserver(() => {
  if (frame) {
    const orientation = wide;
    paint(frame);
    if (orientation !== wide && frame.s.prompt?.kind === 'push') render();
  }
}).observe(stage);
centrePointer();
render();
schedule();
