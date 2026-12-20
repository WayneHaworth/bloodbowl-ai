import { sameSquare, SEVENS, type Square } from '../../engine/index.ts';
import { col, depth, lanes, next, percent, play, price, row, start } from './drill.ts';
import { ball, icon, locate, modes, pitch, point, radio, routes, slip, tracks } from './art.ts';

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id)! as T;
const stage = element('stage');
const control = element('control');
const readout = element('readout');
const undo = element<HTMLButtonElement>('undo');
const go = element<HTMLButtonElement>('go');
const nav = document.querySelector('nav')!;
const help = element<HTMLDialogElement>('infoPanel');
const hints = [
  'Pull the leather ball away from the lane you want. Release to preview. You can also tap the ends to aim. Each numbered dot is a dodge.',
  'The tickets show five possible futures. Tear off four by swiping them sideways or tapping the cross. Each route reads left to right. The red crosses are defenders.',
  'Slide the tuning scale or tap a frequency. Listen plays six beats. Rougher, lower notes are tougher dodges. The screen shows the same information silently.',
  'Compose a run using the three keys. Tap quickly or hold to repeat. Each key moves one row forward. Undo erases the most recent note.',
  'Draw through lanes you refuse to take. The catcher chooses the safest remaining route. The five switches below do the same thing. Undo restores a whole stroke.',
];
const helpCopy = element('help');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const buzz = (duration = 10) => {
  if (element<HTMLInputElement>('buzz').checked) navigator.vibrate?.(duration);
};
element('turn').textContent = 'Turn ' + SEVENS.turnsPerHalf + '/' + SEVENS.turnsPerHalf;
element('reset').innerHTML = icon(5);
undo.innerHTML = icon(6) + ' Undo';
type Draft = { lane: number; cut: number[]; steps: Square[] };
const fresh = (mode: number): Draft => ({ lane: mode === 4 ? 0 : 3, cut: [], steps: [] });
let mode = 0;
let draft = fresh(0);
let history: Draft[] = [];
let busy = false;
let done = false;
let runId = 0;
let audio: AudioContext | undefined;
let soundId = 0;
let cancelPointer: (() => void) | undefined;
let queuedMode: number | null = null;
const open = () => lanes.map((_, i) => i).filter((i) => !draft.cut.includes(i));
const route = () => (mode === 3 ? draft.steps : lanes[draft.lane]!);
const complete = () => route().length === depth && (mode !== 1 || open().length === 1);
const remember = () => history.push({ ...draft, cut: [...draft.cut], steps: [...draft.steps] });
const toggle = (k: number) => {
  if (draft.cut.includes(k)) draft.cut = draft.cut.filter((i) => i !== k);
  else if (open().length > 1) draft.cut.push(k);
  else return;
  draft.lane = open().sort((a, b) => percent(lanes[b]!) - percent(lanes[a]!))[0]!;
  buzz();
};

function button(label: string, content: string, onClick: () => void) {
  const b = document.createElement('button');
  b.setAttribute('aria-label', label);
  b.innerHTML = content;
  b.onclick = onClick;
  return b;
}
function surface(
  node: HTMLElement,
  begin: (e: PointerEvent) => void,
  move: (e: PointerEvent) => void,
  end: (cancelled: boolean) => void,
) {
  let pointer: number | null = null;
  const finish = (cancelled: boolean) => {
    if (pointer === null) return;
    pointer = null;
    cancelPointer = undefined;
    end(cancelled);
  };
  node.onpointerdown = (e) => {
    if (busy || done || cancelPointer || e.button !== 0 || !e.isPrimary) return;
    pointer = e.pointerId;
    node.setPointerCapture(e.pointerId);
    cancelPointer = () => finish(true);
    begin(e);
  };
  node.onpointermove = (e) => {
    if (pointer === e.pointerId) move(e);
  };
  node.onpointerup = (e) => {
    if (pointer === e.pointerId) finish(false);
  };
  node.onpointercancel = node.onlostpointercapture = (e) => {
    if (pointer === e.pointerId) finish(true);
  };
}

function aim() {
  stage.innerHTML = pitch(mode);
  control.innerHTML = `<strong>Pull sideways to aim the other way</strong>
    <div class="sling"><i></i><i></i><b>${ball}</b></div>`;
  const pad = control.querySelector<HTMLElement>('.sling')!;
  let from = 0,
    dx = 0,
    original = 0;
  const aimAt = (lane: number) => {
    const v = Math.max(0, Math.min(lanes.length - 1, lane));
    if (draft.lane === v) return;
    draft.lane = v;
    buzz();
    paint();
  };
  for (const side of [-1, 1]) {
    const b = button(side < 0 ? 'Aim left' : 'Aim right', icon(7), () => {
      if (busy || done) return;
      remember();
      aimAt(draft.lane + side);
      if (history.at(-1)?.lane === draft.lane) history.pop();
    });
    b.onpointerdown = (e) => e.stopPropagation();
    pad.append(b);
  }
  surface(
    pad,
    (e) => {
      from = e.clientX;
      dx = 0;
      original = draft.lane;
      remember();
      pad.classList.add('pulling');
      pad.style.setProperty('--pull', '0px');
      buzz();
    },
    (e) => {
      dx = Math.max(-106, Math.min(106, e.clientX - from));
      pad.style.setProperty('--pull', dx + 'px');
      if (Math.abs(dx) > 6) aimAt(2 - Math.round(dx / 39));
    },
    (cancelled) => {
      if (cancelled || Math.abs(dx) < 6) draft.lane = original;
      if (draft.lane === original) history.pop();
      pad.classList.remove('pulling');
      pad.style.setProperty('--pull', '0px');
      paint();
    },
  );
}

function rip() {
  stage.innerHTML = '<div class="tearTitle">THE LAST RUN <small>ADMIT ONE</small></div>';
  control.innerHTML = '<strong>Swipe away the routes you dislike</strong>';
  lanes.forEach((p, i) => {
    const b = button(
      'Tear off ' + routes[i] + ' ' + percent(p) + '%',
      `<span><small>0${i + 1} / 05</small>${routes[i]}</span>${slip(p)}
      <b>${percent(p)}%</b><i>${icon(8)}</i>`,
      () => remove(),
    );
    b.className = 'ticket';
    stage.append(b);
    let x = 0,
      dx = 0;
    let suppress = false;
    function remove() {
      if (suppress || busy || done || open().length === 1 || draft.cut.includes(i)) return;
      remember();
      toggle(i);
      paint();
    }
    surface(
      b,
      (e) => {
        x = e.clientX;
        dx = 0;
        suppress = false;
      },
      (e) => {
        dx = e.clientX - x;
        b.style.transform = 'translateX(' + dx + 'px) rotate(' + dx / 26 + 'deg)';
      },
      (cancelled) => {
        b.style.transform = '';
        if (!cancelled && Math.abs(dx) > 42) remove();
        suppress = cancelled || Math.abs(dx) > 7;
        window.setTimeout(() => {
          suppress = false;
        }, 250);
      },
    );
  });
}

function listen() {
  const key = ++soundId;
  const listenButton = element('listen');
  if (!window.AudioContext) {
    listenButton.textContent = 'Silent';
    return;
  }
  try {
    const ctx = (audio ??= new AudioContext());
    void ctx.resume().catch(() => {
      listenButton.textContent = 'Silent';
    });
    const path = route();
    const odds = price(path);
    const beat = (i: number) => {
      if (key !== soundId) return;
      if (i === depth) {
        listenButton.textContent = 'Listen';
        return;
      }
      const target = odds.rolls.find((r) => sameSquare(r.square, path[i]!));
      const osc = ctx.createOscillator();
      osc.frequency.value = target ? 330 - target.need * 40 : 554;
      osc.type = target ? 'triangle' : 'sine';
      const gain = ctx.createGain();
      const time = ctx.currentTime;
      gain.gain.setValueAtTime(0.001, time);
      gain.gain.exponentialRampToValueAtTime(0.14, time + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(time);
      osc.stop(time + 0.2);
      listenButton.textContent = 'Beat ' + (i + 1);
      window.setTimeout(() => beat(i + 1), 270);
    };
    beat(0);
  } catch {
    listenButton.textContent = 'Silent';
  }
}

function tune() {
  stage.innerHTML =
    '<div class="radioHead"><b>FIELD FM</b><span>CATCHER / LIVE</span></div><div id="signal"></div><div class="speaker"><div id="mini"></div><button id="listen">Listen</button></div>';
  element('listen').onclick = listen;
  control.innerHTML =
    '<strong>Slide to tune a run</strong><div class="tuner"><i></i><input aria-label="Route frequency" type="range" min="0" max="4" step="1"></div>';
  const input = control.querySelector('input')!;
  input.oninput = () => {
    if (+input.value === draft.lane || busy || done) return;
    soundId++;
    element('listen').textContent = 'Listen';
    remember();
    draft.lane = +input.value;
    buzz();
    paint();
  };
}

function keyboard() {
  stage.innerHTML = pitch(mode);
  control.innerHTML = '<strong>Tap or hold to build your run</strong><div class="keys"></div>';
  for (const dir of [-1, 0, 1]) {
    const label = ['Left', 'Forward', 'Right'][dir + 1]!;
    const step = () => {
      if (busy || done || complete()) return;
      const dest = next(draft.steps, dir);
      if (!dest) return;
      remember();
      draft.steps.push(dest);
      buzz();
      paint();
    };
    let timer = 0;
    const b = button(label, icon(7) + label, () => {});
    b.onclick = (e) => {
      if (e.detail === 0) step();
    };
    const repeat = () => {
      if (b.disabled || !b.isConnected) return;
      step();
      if (!b.disabled) timer = window.setTimeout(repeat, 175);
    };
    surface(
      b,
      () => {
        step();
        timer = window.setTimeout(repeat, 380);
      },
      () => {},
      () => window.clearTimeout(timer),
    );
    control.lastElementChild!.append(b);
  }
}

function exclude() {
  stage.innerHTML = pitch(mode);
  control.innerHTML = '<strong>Strike out lanes to reroute</strong><div class="veto"></div>';
  lanes.forEach((_, i) => {
    const b = button('Block or reopen ' + routes[i], String(i + 1), () => {
      if (busy || done) return;
      remember();
      toggle(i);
      paint();
    });
    control.lastElementChild!.append(b);
  });
  let touched = false;
  const mark = (e: PointerEvent) => {
    const rect = stage.getBoundingClientRect();
    const x = (380 * (e.clientX - rect.left)) / rect.width;
    const y = (380 * (e.clientY - rect.top)) / rect.height;
    let nearest = 30,
      lane = -1;
    for (const i of open()) {
      for (const s of lanes[i]!) {
        if (row(s) < 2) continue;
        const p = point(col(s), row(s), mode);
        const distance = Math.hypot(p.x - x, p.y - y);
        if (distance < nearest) {
          lane = i;
          nearest = distance;
        }
      }
    }
    if (y < 44) {
      const i = lanes.findIndex((p) => Math.abs(point(col(p.at(-1)!), depth, mode).x - x) < 30);
      lane = open().includes(i) ? i : -1;
    }
    if (lane >= 0 && open().length > 1) {
      if (!touched) remember();
      touched = true;
      toggle(lane);
      paint();
    }
  };
  surface(
    stage,
    (e) => {
      touched = false;
      mark(e);
    },
    mark,
    (cancelled) => {
      if (cancelled && touched) {
        draft = history.pop()!;
        paint();
      }
    },
  );
}

function paint() {
  const path = route();
  undo.disabled = !history.length;
  go.disabled = !complete();
  const count = open().length;
  const odds = price(path);
  const tests = odds.rolls.map((r) => r.need + '+');
  const picking = mode === 1 && count > 1;
  const label =
    mode === 3 ? path.length + ' / ' + depth + ' steps' : picking ? count + ' tickets left' : routes[draft.lane];
  const chance = path.length ? percent(path) + '%' : '';
  const rollText = tests.length ? 'Dodge ' + tests.join(' · ') : 'No rolls';
  readout.innerHTML = `<div><b>${label}</b><span>${picking ? 'Keep one to play' : path.length ? rollText : 'Reach the striped line'}</span></div>
    ${picking ? '' : `<strong>${chance}<small>${path.length ? (complete() ? 'to score' : 'so far') : ''}</small></strong>`}`;
  if (mode === 1) {
    control.querySelector('strong')!.textContent = picking
      ? 'Swipe away the routes you dislike'
      : 'Last ticket standing';
    stage.querySelectorAll<HTMLButtonElement>('.ticket').forEach((b, i) => {
      b.classList.toggle('torn', draft.cut.includes(i));
      b.disabled = draft.cut.includes(i) || count === 1;
      b.querySelector('i')!.innerHTML = icon(count === 1 ? 9 : 8);
    });
  } else if (mode === 2) {
    element('signal').innerHTML = radio(path);
    element('mini').innerHTML = slip(path);
    const input = control.querySelector('input')!;
    input.value = String(draft.lane);
    input.ariaValueText = routes[draft.lane] + ' ' + chance;
  } else {
    element('tracks').innerHTML = tracks(path, mode, draft.cut);
    element('runner').style.transform = locate(mode === 3 ? (path.at(-1) ?? start) : start, mode);
    if (mode === 0) {
      const arrows = control.querySelectorAll('button');
      arrows[0]!.disabled = draft.lane === 0;
      arrows[1]!.disabled = draft.lane === lanes.length - 1;
    }
    if (mode === 3) {
      control.querySelectorAll('button').forEach((b, i) => {
        b.disabled = complete() || !next(path, i - 1);
      });
    }
    if (mode === 4) {
      control.querySelectorAll('button').forEach((b, i) => {
        const off = draft.cut.includes(i);
        b.disabled = count === 1 && !off;
        b.setAttribute('aria-pressed', String(off));
        b.setAttribute('aria-label', (off ? 'Reopen ' : 'Block ') + routes[i] + ' ' + percent(lanes[i]!) + '%');
        b.textContent = off ? '×' : percent(lanes[i]!) + '%';
        b.classList.toggle('chosen', i === draft.lane);
      });
    }
  }
  go.innerHTML = complete()
    ? 'Run it ' + icon(7)
    : mode === 1
      ? 'Tear off ' + (count - 1) + ' more'
      : depth - path.length + ' steps left';
}

function load(i: number) {
  cancelPointer?.();
  runId++;
  soundId++;
  mode = i;
  readout.classList.remove('result');
  queuedMode = null;
  busy = done = false;
  stage.inert = control.inert = false;
  draft = fresh(i);
  history = [];
  element('score').textContent = '0 : 0';
  document.body.className = modes[i]!.toLowerCase();
  helpCopy.textContent = hints[i]!;
  nav.querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
  [aim, rip, tune, keyboard, exclude][i]!();
  const hash = '#' + modes[i]!.toLowerCase();
  if (location.hash !== hash) location.replace(hash);
  paint();
}
const delay = (time: number) => new Promise<void>((resolve) => window.setTimeout(resolve, time));
async function run() {
  if (busy || cancelPointer) return;
  if (done) {
    load(mode);
    return;
  }
  if (!complete()) return;
  soundId++;
  const serial = ++runId;
  busy = true;
  go.disabled = undo.disabled = true;
  stage.inert = control.inert = true;
  go.textContent = 'Running...';
  buzz(18);
  const path = route();
  const result = play(path, crypto.getRandomValues(new Uint32Array(1))[0]!);
  if (mode === 2) element('listen').textContent = 'On air';
  if (mode === 3) element('runner').style.transform = locate(start, mode);
  if (!reduced.matches) {
    await delay(140);
    for (let i = 0; i < result.count; i++) {
      if (serial !== runId) return;
      if (mode === 1 || mode === 2) go.textContent = 'Step ' + (i + 1) + ' / ' + depth;
      else element('runner').style.transform = locate(path[i]!, mode);
      await delay(115);
    }
  }
  if (serial !== runId) return;
  if (mode !== 1 && mode !== 2) element('runner').style.transform = locate(path[result.count - 1]!, mode);
  element('score').textContent = result.scored ? '1 : 0' : '0 : 0';
  readout.innerHTML =
    '<div><b>' +
    (result.scored ? 'Touchdown!' : 'Down on step ' + result.count) +
    '</b><span>' +
    (result.rolls.join(' / ') || 'Clear run, no dice') +
    '</span></div>' +
    icon(result.scored ? 9 : 8);
  readout.classList.add('result');
  if (mode === 2) element('listen').textContent = 'Off air';
  control.querySelector('strong')!.textContent = 'Practice complete';
  go.textContent = 'Try again';
  go.disabled = false;
  done = true;
  busy = false;
  buzz(result.scored ? 38 : 17);
  if (queuedMode !== null) load(queuedMode);
}

modes.forEach((name, i) =>
  nav.append(
    button(name, icon(i) + name, () => {
      if (mode === i) return;
      if (busy) {
        queuedMode = i;
        return;
      }
      buzz();
      load(i);
    }),
  ),
);
window.addEventListener('blur', () => cancelPointer?.());
element('reset').onclick = () => load(mode);
element('info').onclick = () => help.showModal();
undo.onclick = () => {
  if (busy || done || cancelPointer || !history.length) return;
  soundId++;
  if (mode === 2) element('listen').textContent = 'Listen';
  draft = history.pop()!;
  buzz();
  paint();
};
go.onclick = () => void run();
window.onhashchange = () => {
  const i = modes.findIndex((name) => name.toLowerCase() === location.hash.slice(1));
  if (i >= 0 && i !== mode) load(i);
};
load(
  Math.max(
    0,
    modes.findIndex((name) => name.toLowerCase() === location.hash.slice(1)),
  ),
);
