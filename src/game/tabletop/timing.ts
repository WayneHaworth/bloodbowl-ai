// Schedule from the previous deadline so a 120 Hz ceiling also works on
// displays with refresh rates that are not multiples of 120.
export function frameGate() {
  let last = -Infinity;
  let deadline = 0;
  let rate = 0;
  return (now: number, cap: number) => {
    const step = cap ? 1000 / cap : 0;
    if (cap !== rate) {
      rate = cap;
      deadline = last + step;
    }
    if (now + .12 < deadline) return false;
    last = now;
    deadline = (now - deadline >= step ? now : deadline) + step;
    return true;
  };
}

// Count scene renders, excluding skipped animation callbacks.
export function fpsMeter() {
  let start = 0;
  let frames = 0;
  let last = -Infinity;
  return (now: number) => {
    if (now - last > 750) {
      start = now;
      frames = 0;
    }
    last = now;
    if (now === start) return;
    frames++;
    if (now - start < 500) return;
    const fps = Math.round(frames * 1000 / (now - start));
    start = now;
    frames = 0;
    return fps + ' FPS';
  };
}

// Reverse a fade from its current intensity when a piece is lifted again.
export function gridFade() {
  let from = 0;
  let to = 0;
  let start = 0;
  let value = 0;
  return (now: number, visible: boolean, reduced: boolean) => {
    if (+visible !== to) {
      from = value;
      to = +visible;
      start = now;
    }
    const t = reduced ? 1 : Math.min(1, (now - start) / (visible ? 145 : 320));
    value = from + (to - from) * t * t * (3 - 2 * t);
    return value;
  };
}
