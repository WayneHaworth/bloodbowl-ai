import { caps, windCaps, dials, parseLook, presets, ranges, remember, type Look } from './settings.ts';
import type { createTable } from './table.ts';
import './hud.css';

type Table = Awaited<ReturnType<typeof createTable>>;

const icons = {
  match: 'M3 7h18v11H3zM12 7v11M3 11h3v3H3m18-3h-3v3h3M10 12.5a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  camera: 'M3 7h4l2-3h6l2 3h4v12H3zM8 13a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  sun: 'M7.5 12a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  eye: 'M2 12Q12-3 22 12Q12 27 2 12M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  screen: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  book: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  team: 'M8 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0M5 21v-2a7 5 0 0 1 14 0v2M4 6a3 3 0 0 0 0 6m16-6a3 3 0 0 1 0 6',
  clock: 'M3 12a9 9 0 1 0 9-9 9 9 0 0 0-8 5M3 3v5h5m4-1v5l3 2',
};
const svg = (key: keyof typeof icons) => `<svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7" fill="none" aria-hidden="true"><path d="${icons[key]}"/></svg>`;

function button(name: string, icon: keyof typeof icons, label: string, short = false) {
  return `<button type="button" data-tool="${name}" title="${label}" aria-label="${label}">${svg(icon)}${short ? '' : '<span>' + label + '</span>'}</button>`;
}

const get = (id: string) => document.getElementById(id)!;

// Move the existing controls into drawers for 3D, then put them back on
// exit. Each action keeps its original listeners and live match state.
export function mountHud(table: Table) {
  const root = document.createElement('div');
  root.id = 'tableHud';
  root.innerHTML = `
    <div class="table-bar north-west" id="matchBar">
      ${button('match', 'match', 'Match')}
      <button id="watchPause"></button>
      <button id="back2d">2D</button>
    </div>
    <div class="table-bar north-east">
      ${button('view', 'camera', 'Camera')}
      ${button('light', 'sun', 'Lighting')}
      ${button('clean', 'eye', 'Hide controls (I)', true)}
      ${button('screen', 'screen', 'Fullscreen', true)}
    </div>
    <ol id="recent" class="log" role="log" aria-label="Recent plays"></ol>
    <div class="table-bar south-west">
      ${button('log', 'book', 'Log')}
      ${button('bench', 'team', 'Dugouts')}
      ${button('time', 'clock', 'Timeline')}
    </div>
    <section class="drawer" id="menu-match" hidden><h2>Match settings</h2>
      <label class="play-only check"><input type="checkbox" id="manualDice" checked> Throw my dice</label>
    </section>
    <section class="drawer" id="menu-view" hidden>
      <h2>Camera</h2>
      <div id="views"></div>
      <p>WASD to pan. Drag the table to orbit. Scroll or pinch to zoom. Press I to hide or show the controls.</p>
    </section>
    <section class="drawer" id="menu-light" hidden>
      <h2>Lighting &amp; lens</h2>
      <label class="effects-row surface">Pitch
        <select id="surface"><option value="mat">Printed mat</option><option value="turf">3D grass</option></select>
      </label>
      <div class="presets">${Object.keys(presets).map(name => `<button data-look="${name}">${name}</button>`).join('')}</div>
      <div class="effects-row performance">
        <label><input type="checkbox" id="showFps"> FPS counter</label>
        <label>Frame cap <select id="frameCap">${caps.map(n => `<option value="${n}">${n || 'Display'}</option>`).join('')}</select></label>
      </div>
      <label class="effects-row performance">Wind only, table at rest
        <select id="windCap">${windCaps.map(n => `<option value="${n}">${n ? n + ' FPS' : 'Match cap'}</option>`).join('')}</select>
      </label>
      <div id="dials"></div>
      <div class="effects-row"><label><input type="checkbox" id="post"> Lens &amp; shading</label><button id="resetLight">Reset</button></div>
      <small id="graphics"></small>
    </section>
    <section class="drawer" id="menu-bench" hidden><h2>Dugouts</h2><p>No players off the pitch.</p></section>
    <section class="drawer" id="menu-log" hidden><h2>Match log</h2><p>Waiting for the first play.</p></section>
    <section class="drawer" id="menu-time" hidden><h2>Timeline</h2></section>
    <button id="reveal" title="Show controls (I)" aria-label="Show controls">${svg('eye')}</button>
    <span id="dust" aria-hidden="true"></span>`;
  document.body.append(root);
  document.body.classList.add('immersive');
  const restore: (() => void)[] = [];
  function move(selector: string, destination: string) {
    const node = document.querySelector<HTMLElement>(selector)!;
    const marker = document.createComment('table');
    node.before(marker);
    get(destination).append(node);
    restore.push(() => marker.replaceWith(node));
  }
  move('#coachBtn', 'matchBar');
  move('.tabs', 'menu-match');
  move('.options', 'menu-match');
  move('footer', 'menu-match');
  const manual = get('manualDice') as HTMLInputElement;
  get('menu-match').querySelector('.tabs')!.after(manual.parentElement!);
  try { manual.checked = localStorage.getItem('tabletop.throw') !== 'auto'; } catch { /* session only */ }
  manual.onchange = () => {
    try { localStorage.setItem('tabletop.throw', manual.checked ? 'hand' : 'auto'); } catch { /* session only */ }
  };
  move('#cameraTools', 'views');
  move('#log', 'menu-log');
  move('#dugouts', 'menu-bench');
  move('.scrubber', 'menu-time');
  const abort = new AbortController();
  const signal = abort.signal;
  const tool = (key: string) => root.querySelector<HTMLButtonElement>(`[data-tool="${key}"]`)!;
  function menu(id = '') {
    for (const drawer of root.querySelectorAll<HTMLElement>('.drawer')) {
      drawer.hidden = drawer.id !== 'menu-' + id;
      tool(drawer.id.slice(5)).setAttribute('aria-expanded', String(!drawer.hidden));
    }
  }
  for (const drawer of root.querySelectorAll<HTMLElement>('.drawer')) {
    const id = drawer.id.slice(5);
    const trigger = tool(id);
    trigger.setAttribute('aria-controls', drawer.id);
    trigger.onclick = () => menu(drawer.hidden ? id : '');
    const close = document.createElement('button');
    close.className = 'close';
    close.textContent = '×';
    close.ariaLabel = 'Close';
    close.onclick = () => { menu(); trigger.focus(); };
    drawer.append(close);
  }
  document.addEventListener('pointerdown', e => { if (e.target === get('table')) menu(); }, { capture: true, signal });
  root.addEventListener('click', e => {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest('[data-camera], #newGame, .chip')) menu();
    if (e.target.closest('[data-mode="replay"]')) menu('match');
  });
  get('back2d').onclick = () => get('toggle3d').click();
  get('watchPause').onclick = () => get('pause').click();
  const updateWatch = () => { get('watchPause').textContent = get('pause').textContent; };
  const observer = new MutationObserver(updateWatch);
  observer.observe(get('pause'), { childList: true });
  updateWatch();
  function clean() {
    menu();
    const hidden = document.body.classList.toggle('clean-table');
    table.setLabels(!hidden && get('labels').getAttribute('aria-pressed') === 'true');
  }
  tool('clean').onclick = get('reveal').onclick = clean;
  window.addEventListener('keydown', e => {
    if (e.target instanceof HTMLTextAreaElement) return;
    if (table.rolls.waiting()) return;
    if (e.key === 'Escape' && (document.body.classList.contains('clean-table') || root.querySelector('.drawer:not([hidden])'))) {
      e.stopImmediatePropagation();
      if (document.body.classList.contains('clean-table')) clean();
      else menu();
    }
    if (e.code === 'KeyI' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !(e.target instanceof HTMLInputElement)) clean();
  }, { capture: true, signal });
  tool('screen').hidden = !document.fullscreenEnabled;
  tool('screen').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { tool('screen').hidden = true; }
  };

  let look = table.getLook();
  const surface = get('surface') as HTMLSelectElement;
  const post = get('post') as HTMLInputElement;
  const fps = get('showFps') as HTMLInputElement;
  const cap = get('frameCap') as HTMLSelectElement;
  const windCap = get('windCap') as HTMLSelectElement;
  get('back2d').after(table.counter);
  get('dials').innerHTML = dials.map(key => {
    const [label, min, max] = ranges[key];
    return `<label>${label}<input type="range" id="dial-${key}" min="${min}" max="${max}"><output id="out-${key}"></output></label>`;
  }).join('');
  const liftGrid = document.createElement('input');
  liftGrid.type = 'checkbox';
  liftGrid.id = 'liftGrid';
  const gridOption = document.createElement('label');
  gridOption.append(liftGrid, 'Show grid only while holding a player');
  get('dial-grid').parentElement!.after(gridOption);

  function show(next: Look) {
    look = next;
    surface.value = look.printed ? 'mat' : 'turf';
    windCap.parentElement!.hidden = look.printed;
    post.checked = look.effects;
    fps.checked = look.counter;
    cap.value = String(look.cap);
    windCap.value = String(look.windCap);
    liftGrid.checked = look.liftGrid;
    for (const key of dials) {
      const control = get('dial-' + key) as HTMLInputElement;
      control.parentElement!.hidden = look.printed && ['grass', 'density', 'wind', 'wear'].includes(key);
      control.value = String(look[key]);
      control.disabled = !look.effects && ['contact', 'glow', 'blur', 'focus', 'saturation', 'vignette'].includes(key);
      get('out-' + key).textContent = key === 'fov' || key === 'angle' ? look[key] + '°'
        : key === 'focus' ? (look[key] / 10).toFixed(1) : look[key] + '%';
    }
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-look]')) {
      const preset = presets[b.dataset['look']!]!;
      b.setAttribute('aria-pressed', String(dials.every(key => look[key] === preset[key]) && look.effects === preset.effects));
    }
    get('graphics').textContent = table.backend + ' / Settings saved locally when available';
    root.style.setProperty('--dust', String(look.dust / 100));
  }
  function update(next: Look) {
    table.setLook(next);
    remember(next);
    show(next);
  }
  for (const key of dials) {
    const dial = get('dial-' + key) as HTMLInputElement;
    dial.oninput = () => update({ ...look, [key]: dial.valueAsNumber });
  }
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-look]')) b.onclick = () => update({
    ...presets[b.dataset['look']!]!, printed: look.printed, cap: look.cap, windCap: look.windCap, counter: look.counter, liftGrid: look.liftGrid,
  });
  surface.onchange = () => update({ ...look, printed: surface.value === 'mat' });
  fps.onchange = () => update({ ...look, counter: fps.checked });
  cap.onchange = () => update(parseLook({ ...look, cap: Number(cap.value) }));
  windCap.onchange = () => update(parseLook({ ...look, windCap: Number(windCap.value) }));
  liftGrid.onchange = () => update({ ...look, liftGrid: liftGrid.checked });
  post.onchange = () => update({ ...look, effects: post.checked });
  get('resetLight').onclick = () => update(parseLook(null));
  table.onFallback(() => { show(table.getLook()); get('graphics').textContent = 'Using basic lighting on this device'; });
  show(look);
  menu();
  return () => {
    abort.abort();
    observer.disconnect();
    table.onFallback(() => {});
    for (const undo of restore) undo();
    root.remove();
    document.body.classList.remove('immersive', 'clean-table');
  };
}
