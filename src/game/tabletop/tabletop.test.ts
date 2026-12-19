import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ELEVENS, SEVENS } from '../../engine/index.ts';
import { centre, framing, square, tray } from './coordinates.ts';
import { dials, parseLook, presets, ranges } from './settings.ts';
import { casts } from './rolls.ts';
import { bindHand } from './hand.ts';

describe.each([SEVENS, ELEVENS])('$name tabletop', f => {
  it('maps every base back to its own square, with no squares on the frame', () => {
    for (let x = 0; x < f.length; x++) {
      for (let y = 0; y < f.width; y++) {
        expect(square(f, centre(f, { x, y }))).toEqual({ x, y });
      }
    }
    expect(square(f, { x: f.length / 2, z: 0 })).toBeNull();
    expect(square(f, { x: -f.length / 2 - .001, z: 0 })).toBeNull();
    for (const home of [true, false]) expect(square(f, tray(f, home))).toBeNull();
  });

  it('fits the pitch in portrait, landscape and overhead views', () => {
    const fov = 27 * Math.PI / 180;
    for (const aspect of [.48, .92, 1, 1.5, 2.2]) {
      for (const overhead of [true, false]) {
        const { vertical, distance, angle } = framing(f, aspect, fov, overhead);
        const run = (vertical ? f.length : f.width) / 2;
        const rise = (vertical ? f.width : f.length) / 2;
        const halfHeight = (distance - run * Math.cos(angle)) * Math.tan(fov / 2);
        expect(halfHeight).toBeGreaterThan(run * Math.sin(angle));
        expect(halfHeight * aspect).toBeGreaterThan(rise);
      }
    }
  });
});

function gesture(piece: boolean) {
  const canvas = Object.assign(new EventTarget(), { setPointerCapture: vi.fn() });
  const tap = vi.fn();
  const release = vi.fn();
  const select = vi.fn();
  const target = { x: 3, y: 4 };
  const cancel = bindHand(canvas as unknown as HTMLCanvasElement, {
    point: vi.fn(), select, tap, canLift: () => piece ? 'h1' : undefined,
  }, {
    pick: () => ({ x: 1, y: 2 }), lift: vi.fn(), carry: () => target, release,
  });
  function emit(type: string, x: number, id = 1) {
    canvas.dispatchEvent(Object.assign(new Event(type), {
      clientX: x, clientY: 0, pointerId: id, isPrimary: id === 1, button: 0, pointerType: 'touch',
    }));
  }
  emit('pointerdown', 0);
  return { emit, tap, release, select, target, cancel };
}

describe('tabletop gestures', () => {
  beforeEach(() => { vi.stubGlobal('window', new EventTarget()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('submits one drop on release, never on press or drag', () => {
    const g = gesture(true);
    g.emit('pointermove', 27);
    expect(g.select).toHaveBeenCalledWith('h1');
    expect(g.tap).not.toHaveBeenCalled();
    g.emit('pointerup', 28);
    expect(g.tap).toHaveBeenCalledExactlyOnceWith(g.target, 'touch', true);
    expect(g.release).toHaveBeenCalledOnce();
  });

  it('taps the original square even when the model has lifted out of the ray', () => {
    const g = gesture(true);
    g.emit('pointermove', 2);
    g.emit('pointerup', 2);
    expect(g.tap).toHaveBeenCalledExactlyOnceWith({ x: 1, y: 2 }, 'touch', false);
  });

  it('keeps orbits, cancellations and pinches out of the match', () => {
    const orbit = gesture(false);
    orbit.emit('pointermove', 40);
    orbit.emit('pointerup', 40);
    expect(orbit.tap).not.toHaveBeenCalled();
    for (const cancel of ['pointercancel', 'pointerdown', 'escape']) {
      const g = gesture(true);
      g.emit('pointermove', 20);
      if (cancel === 'escape') g.cancel();
      else g.emit(cancel, 20, 2);
      g.emit('pointerup', 20);
      expect(g.release).toHaveBeenCalledOnce();
      expect(g.tap).not.toHaveBeenCalled();
    }
  });
});


describe('lighting controls', () => {
  it('recovers valid preferences and rejects missing or corrupted controls', () => {
    expect(parseLook(null)).toEqual(presets.Foundry);
    expect(parseLook({ blur: null, angle: NaN, effects: 0 })).toEqual(presets.Foundry);
    expect(parseLook({ grid: -2, grass: 200, density: 0, wear: 700, focus: -500, effects: false })).toMatchObject({
      grid: 0, grass: 180, density: 0, wear: 100, focus: -100, effects: false,
    });
  });

  it('round trips the lighting presets with every dial in range', () => {
    for (const look of Object.values(presets)) {
      expect(parseLook(JSON.parse(JSON.stringify(look)))).toEqual(look);
      for (const key of dials) {
        expect(look[key]).toBeGreaterThanOrEqual(ranges[key][1]);
        expect(look[key]).toBeLessThanOrEqual(ranges[key][2]);
      }
    }
  });
});

describe('tabletop dice', () => {
  const attacker = { id: 'h', pos: { x: 2, y: 3 }, side: 'home' } as const;
  const target = { id: 'a', pos: { x: 3, y: 4 }, side: 'away' } as const;
  const pieces = [attacker, target];

  it('places the attacking team dice over the defender and preserves the reported order', () => {
    const dice = ['push', 'bothDown', 'defenderDown'];
    const block = { type: 'blockDice', playerId: 'h', targetId: 'a', dice, chooser: 'away' } as const;
    expect(casts([block], pieces, pieces)).toEqual([
      { at: target.pos, side: 'home', faces: dice, caption: 'Push / Both down / POW' },
    ]);
  });

  it('keeps each roll at the square where it happened after a player leaves the pitch', () => {
    const to = { x: 4, y: 5 };
    const list = casts([
      { type: 'push', playerId: 'a', from: target.pos, to },
      { type: 'roll', what: 'armour', playerId: 'a', dice: [6, 4] },
      { type: 'roll', what: 'injury', playerId: 'a', dice: [5, 6] },
      { type: 'roll', what: 'casualty', playerId: 'a', dice: [4] },
    ], pieces, [attacker]);
    expect(list.map(r => [r.at, r.faces])).toEqual([[to, [6, 4]], [to, [5, 6]]]);
  });

  it('shows repeated checks in sequence without treating other dice as d6 rolls', () => {
    const list = casts([
      { type: 'roll', what: 'pickup', playerId: 'h', dice: [1] },
      { type: 'roll', what: 'pickup', playerId: 'h', dice: [5] },
      { type: 'roll', what: 'bounce', dice: [2] },
      { type: 'roll', what: 'kick deviation', dice: [4, 5] },
    ], pieces, pieces);
    expect(list.map(r => r.caption)).toEqual(['Pickup · 1', 'Pickup · 5']);
  });
});
