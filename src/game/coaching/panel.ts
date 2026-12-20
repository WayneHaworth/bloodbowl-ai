import { actingSide, playerAt, sameSquare, type Action, type BotView, type Side, type Square } from '../../engine/index.ts';
import { readDrawing, type Ink, type Mark } from './chalk.ts';
import { advise, positionText, question, type Tip } from './guide.ts';
import './panel.css';

type Mode = 'Guide' | 'Tutor' | 'Draw';

export function mountCoach(redraw: () => void) {
  const toggle = document.querySelector<HTMLButtonElement>('#coachBtn')!;
  const box = document.querySelector<HTMLElement>('#dugoutCoach')!;
  box.innerHTML = `
    <header><strong>Coach</strong><small id="pulse"></small><button id="foldCoach" aria-label="Minimise coach" aria-expanded="true">−</button><button id="closeCoach" aria-label="Close coach">×</button></header>
    <div class="modes">${['Guide','Tutor','Draw'].map(m => '<button data-mode-coach="' + m + '">' + m + '</button>').join('')}</div>
    <section aria-live="polite"><h3></h3><p id="coachText"></p></section>
    <button id="revealTip">Show the play</button>
    <div id="inkBar" hidden>
      <div class="pens">
        <button data-ink="move">Route</button><button data-ink="threat">Threat</button>
        <button data-ink="ring">Ring</button><button data-ink="zone">Zone</button>
        <button data-ink="ghost">Ghost</button>
      </div>
      <div class="edits"><button id="eraseStroke">Undo mark</button><button id="wipe">Clear</button><button id="pin">Play with marks</button></div>
    </div>
    <details id="positionDetails">
      <summary>Position &amp; chat</summary>
      <p>Ask in your Codex chat while this tab stays open, or copy the position. Nothing is sent automatically.</p>
      <button id="copyBoard">Copy position</button>
      <pre tabindex="0" aria-label="Public position"></pre>
      <label for="playNotes">Draw a play</label>
      <small id="notation"></small>
      <textarea id="playNotes" rows="4" maxlength="2000" spellcheck="false"></textarea>
      <button id="showPlay">Show on pitch</button>
      <p id="drawingError" role="alert"></p>
    </details>`;
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => box.querySelector<T>(selector)!;
  const modes = box.querySelectorAll<HTMLButtonElement>('[data-mode-coach]');
  const pens = box.querySelectorAll<HTMLButtonElement>('[data-ink]');
  const notes = get<HTMLTextAreaElement>('#playNotes');
  const details = get<HTMLDetailsElement>('#positionDetails');
  const reveal = get<HTMLButtonElement>('#revealTip');
  let mode: Mode = 'Guide';
  let ink: Ink = 'move';
  let tip: Tip | undefined;
  let view: BotView | undefined;
  let human: Side | null = null;
  let code = '';
  let explanation = '';
  let strokes: Mark[] = [];
  let pending: Square | undefined;
  let shown = false;
  let pinned = false;
  let frame = -1;
  let revision = 0;
  const prefix = '@' + Date.now().toString(36).slice(-5) + '.';
  const drawing = () => !box.hidden && mode === 'Draw';
  const visible = () => !box.hidden && (mode === 'Guide' || (mode === 'Tutor' && shown));
  function reset() {
    pinned = false;
    strokes = [];
    explanation = '';
    pending = undefined;
    shown = false;
    get('#drawingError').textContent = '';
  }
  function paint() {
    if (box.hidden || !view) return;
    for (const b of modes) b.setAttribute('aria-pressed', String(b.dataset.modeCoach === mode));
    for (const b of pens) b.setAttribute('aria-pressed', String(b.dataset.ink === ink));
    const waiting = human && view.phase !== 'gameOver' && actingSide(view) !== human;
    const here = visible() || waiting || view.phase === 'gameOver';
    const title = pinned ? 'Play with marks' : drawing() ? (explanation ? 'Play notes' : 'Draw on the pitch') : here ? tip?.title : 'What would you do?';
    const instructions = ink === 'ghost' ? 'Tap a player, then an empty square.' :
      ink === 'ring' || ink === 'zone' ? 'Tap squares to mark them.' : 'Tap the start, then the end of the arrow.';
    get('h3').textContent = title ?? '';
    get('strong').textContent = drawing() ? 'Drawing' : 'Coach';
    get('#coachText').textContent = pinned ? (explanation || 'Play normally. Marks clear on the next action.') : drawing() ? (pending ? 'Tap a destination or tap the start to cancel.' :
      explanation || instructions + ' Switch to Guide to play.') : here ? tip?.text ?? '' : question(view);
    get('#inkBar').hidden = !drawing();
    reveal.hidden = mode !== 'Tutor' || !!waiting || view.phase === 'gameOver';
    reveal.textContent = shown ? 'Hide the play' : 'Show the play';
    get<HTMLButtonElement>('#eraseStroke').disabled = !strokes.length && !pending;
    get<HTMLButtonElement>('#pin').disabled = !strokes.length && !explanation;
    get<HTMLButtonElement>('#wipe').disabled = !strokes.length && !pending && !explanation;
  }
  function refresh() { paint(); redraw(); }
  function select(next: Mode) {
    pinned = false;
    mode = next;
    pending = undefined;
    shown = false;
    refresh();
  }
  for (const b of modes) b.onclick = () => select(b.dataset.modeCoach as Mode);
  for (const b of pens) b.onclick = () => { ink = b.dataset.ink as Ink; pending = undefined; refresh(); };
  const fold = get<HTMLButtonElement>('#foldCoach');
  function collapse(small: boolean) {
    box.classList.toggle('folded', small);
    box.scrollTop = 0;
    fold.setAttribute('aria-expanded', String(!small));
    fold.ariaLabel = small ? 'Expand coach' : 'Minimise coach';
    fold.textContent = small ? '+' : '−';
  }
  fold.onclick = () => collapse(!box.classList.contains('folded'));
  toggle.onclick = () => {
    collapse(false);
    box.hidden = !box.hidden;
    toggle.setAttribute('aria-expanded', String(!box.hidden));
    if (box.hidden) {
      view = tip = undefined;
      reset();
      mode = 'Guide';
      notes.value = '';
      get('pre').textContent = '';
      details.open = false;
    }
    redraw();
  };
  get('#closeCoach').onclick = () => toggle.click();
  reveal.onclick = () => { shown = !shown; refresh(); };
  get('#eraseStroke').onclick = () => {
    if (pending) pending = undefined;
    else strokes.pop();
    refresh();
  };
  get('#pin').onclick = () => {
    pending = undefined;
    pinned = true;
    mode = 'Guide';
    refresh();
  };
  get('#wipe').onclick = () => { reset(); refresh(); };
  get('#copyBoard').onclick = async () => {
    const pre = get('pre');
    try {
      await navigator.clipboard.writeText(pre.textContent ?? '');
      get('#copyBoard').textContent = 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(pre);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      get('#copyBoard').textContent = 'Select and copy the text';
    }
  };
  get('#showPlay').onclick = () => {
    if (!view) return;
    try {
      const diagram = readDrawing(notes.value, code, view);
      reset();
      strokes = diagram.marks;
      explanation = diagram.text;
      details.open = false;
      select('Draw');
    } catch (error) {
      get('#drawingError').textContent = (error as Error).message;
    }
  };
  function tap(s: Square | null) {
    if (!drawing() || !view) return false;
    if (!s || (pending && sameSquare(s, pending))) pending = undefined;
    else if (ink === 'ring' || ink === 'zone') strokes.push({ ink, points: [s] });
    else if (!pending) {
      if (ink !== 'ghost' || playerAt(view, s)) pending = s;
    } else {
      if (ink === 'ghost') {
        if (playerAt(view, s)) return true;
        strokes.push({ ink, player: playerAt(view, pending)!.id, points: [s] });
      } else strokes.push({ ink, points: [pending, s] });
      pending = undefined;
    }
    refresh();
    return true;
  }
  return {
    tap, drawing,
    get open() { return !box.hidden; },
    get suggestion() { return !pinned && visible() ? tip?.action : undefined; },
    get marks(): readonly Mark[] {
      if (pinned) return strokes;
      if (drawing()) return pending ? [...strokes, { ink: 'ring', points: [pending] }] : strokes;
      return visible() && tip ? tip.marks : [];
    },
    // The session emits one revision per displayed state, including undo and
    // replay seek. Pointer movement and camera frames never call the planner.
    update(v: BotView, legal: readonly Action[], cursor: number, side: Side | null) {
      // A board tap can commit several steps. Retain the plan only if
      // this player is on the suggested path in the same activation.
      const act = v.activation;
      const onLine = act && v.players.find(p => p.id === act.playerId)?.pos;
      const origin = act && view?.players.find(p => p.id === act.playerId)?.pos;
      const previous = view && frame < cursor && onLine && origin &&
        (sameSquare(origin, onLine) || tip?.line?.moves.some(s => sameSquare(s, onLine))) && v.activation &&
        v.active === view.active && v.half === view.half && v.teams[v.active].turn === view.teams[v.active].turn &&
        tip?.line?.start.type === 'activate' && v.activation.playerId === tip.line.start.playerId &&
        v.activation.kind === tip.line.start.kind ? tip.line : undefined;
      view = v;
      human = side;
      frame = cursor;
      code = prefix + ++revision;
      reset();
      const waiting = human && v.phase !== 'gameOver' && actingSide(v) !== human;
      tip = waiting ? { title: 'Opponent playing', text: 'Advice resumes at your next decision.', marks: [] } :
        advise(v, legal, previous);
      get('#pulse').textContent = (side ? 'Live' : 'Review') + ' · ' + cursor + ' · v6';
      get('#copyBoard').textContent = 'Copy position';
      get('pre').textContent = positionText(v, legal, code, side);
      get('#notation').textContent = 'Start with ' + code + ' on its own line. Use move, threat, ring, zone, ghost or note. Use player IDs or x,y.';
      notes.placeholder = code + '\nring h1\nmove h1 8,4\nnote Check the wing.';
      paint();
    },
  };
}
