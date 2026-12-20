import type { Point } from './toss.ts';

// The game has already recorded its roll. Hold back the new frame until the
// coach throws. Pointer movement changes the visual impulse only.
export function throwControl() {
  const dialog = document.createElement('dialog');
  dialog.id = 'throwDice';
  dialog.innerHTML = `<button type="button" autofocus>
    <svg width="32" height="32" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
      <g transform="rotate(-12 16 16)"><rect x="4" y="4" width="24" height="24" rx="5" fill="none" stroke="currentColor" stroke-width="2"/>
      <circle cx="10" cy="10" r="2"/><circle cx="16" cy="16" r="2"/><circle cx="22" cy="22" r="2"/></g>
    </svg><span><strong></strong><small>Click or flick to throw</small></span></button>`;
  const button = dialog.querySelector('button')!;
  let press: PointerEvent | undefined;
  let reveal: (() => void) | undefined;
  let flick: Point | undefined;

  function close() {
    reveal = undefined;
    press = undefined;
    dialog.close();
    dialog.remove();
  }
  function launch() {
    const finish = reveal;
    close();
    finish?.();
  }
  button.onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary) return;
    button.setPointerCapture(e.pointerId);
    press = e;
  };
  button.onpointermove = e => {
    if (!press || e.pointerId !== press.pointerId) return;
    const x = e.clientX - press.clientX, y = e.clientY - press.clientY;
    button.style.transform = `translate(${Math.tanh(x / 90) * 54}px,${Math.tanh(y / 90) * 54}px) rotate(${Math.tanh(x / 90) * 12}deg)`;
  };
  button.onpointerup = e => {
    if (!press || e.pointerId !== press.pointerId) return;
    const dx = e.clientX - press.clientX, dy = e.clientY - press.clientY;
    const length = Math.hypot(dx, dy);
    if (length > 6) {
      const scale = Math.min(5, 1.6 + length / 65) / length;
      flick = { x: dx * scale, z: dy * scale };
    }
    press = undefined;
  };
  button.onpointercancel = () => { press = undefined; button.style.transform = ''; };
  button.onclick = launch;
  dialog.oncancel = e => { e.preventDefault(); launch(); };
  dialog.onkeydown = e => e.stopPropagation();
  function open(count: number, name: string, finish: () => void) {
    reveal = finish;
    flick = { x: .6, z: -1.6 };
    button.style.transform = '';
    button.querySelector('strong')!.textContent = name + ' · ' + count + (count === 1 ? ' die' : ' dice');
    document.body.append(dialog);
    dialog.showModal();
  }
  function take() {
    const result = flick;
    flick = undefined;
    return result;
  }
  return { open, close, take, waiting: () => dialog.open };
}
