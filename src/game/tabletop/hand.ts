import type { Square } from '../../engine/index.ts';

export interface TableInput {
  point(square: Square | null): void;
  tap(square: Square | null, pointerType: string, drop?: boolean): void;
  canLift(square: Square | string): string | undefined;
  select(id: string): void;
}

interface Grip {
  pick(x: number, y: number): Square | string | null;
  lift(id: string): void;
  carry(x: number, y: number): Square | null;
  release(): void;
}

// Capture before OrbitControls. One hand owns a gesture from press to release.
// A second pointer cancels placement and can never turn a pinch into a tap.
export function bindHand(canvas: HTMLCanvasElement, input: TableInput, grip: Grip) {
  let press: PointerEvent | undefined;
  let holding: string | undefined;
  let moved = false;
  let origin: Square | string | null = null;
  function cancel() {
    if (!press) return;
    press = undefined;
    if (holding) grip.release();
    holding = undefined;
    input.point(null);
  }

  canvas.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || press) return cancel();
    press = e;
    moved = false;
    origin = grip.pick(e.clientX, e.clientY);
    holding = origin ? input.canLift(origin) : undefined;
    if (holding) {
      e.stopImmediatePropagation();
      canvas.setPointerCapture(e.pointerId);
      grip.lift(holding);
    }
  }, true);

  canvas.addEventListener('pointermove', e => {
    if (!press) {
      if (!e.buttons && e.pointerType === 'mouse') {
        const hit = grip.pick(e.clientX, e.clientY);
        input.point(typeof hit === 'string' ? null : hit);
      }
      return;
    }
    if (press.pointerId !== e.pointerId) return;
    if (!moved && Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) > 5) {
      moved = true;
      if (holding) input.select(holding);
      else input.point(null);
    }
    if (holding && moved) input.point(grip.carry(e.clientX, e.clientY));
  });

  canvas.addEventListener('pointerup', e => {
    if (press?.pointerId !== e.pointerId) return;
    press = undefined;
    if (holding) {
      holding = undefined;
      const target = moved ? grip.carry(e.clientX, e.clientY) : origin;
      grip.release();
      if (typeof target === 'string') return input.select(target);
      input.point(target);
      if (target) input.tap(target, e.pointerType, moved);
    } else if (!moved) {
      if (typeof origin !== 'string') input.tap(origin, e.pointerType);
    }
  });
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('lostpointercapture', () => { if (press) cancel(); });
  canvas.addEventListener('pointerleave', () => { if (!press) input.point(null); });
  canvas.addEventListener('wheel', e => {
    if (holding) {
      e.preventDefault();
      e.stopImmediatePropagation();
    } else input.point(null);
  }, { capture: true, passive: false });
  window.addEventListener('blur', () => { if (press) cancel(); });
  return cancel;
}
