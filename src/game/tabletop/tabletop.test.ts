import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BLOCK_FACES, ELEVENS, HUMAN_SEVENS, newGame, ORC_SEVENS, SEVENS } from '../../engine/index.ts';
import { centre, framing, square, tray } from './coordinates.ts';
import { dials, parseLook, presets, ranges } from './settings.ts';
import { frameGate, fpsMeter, gridFade } from './timing.ts';
import { edge, toss } from './toss.ts';
import { facesFor } from './dice.ts';
import { casts } from './rolls.ts';
import { bindHand } from './hand.ts';
import { sculptFor } from './sculpt.ts';

describe('miniature and portrait selection', () => {
  it('assigns each Human a distinct pose independently for each side', () => {
    const { players } = newGame({ format: SEVENS, home: HUMAN_SEVENS, away: HUMAN_SEVENS, seed: 1 });
    for (const side of ['home', 'away']) {
      expect(players.filter(p => p.side === side).map(p => sculptFor(p, players))).toEqual([
        'blitzer', 'rush', 'catcher', 'thrower', 'guard', 'tackle', 'lineman',
      ]);
    }
  });
  it('gives each Orc a distinct sculpt, even when the other side shares the position', () => {
    const { players } = newGame({ format: SEVENS, home: HUMAN_SEVENS, away: ORC_SEVENS, seed: 1 });
    expect(players.filter(p => p.side === 'away').map(p => sculptFor(p, players))).toEqual([
      'maul', 'ram', 'sling', 'wall', 'hook', 'crush', 'roar',
    ]);
    expect(new Set(players.map(p => sculptFor(p, players))).size).toBe(players.length);
  });
});

describe.each([SEVENS, ELEVENS])('$name tabletop', f => {
  it('maps every base back to its own square, with no squares on the frame', () => {
    for (let x = 0; x < f.length; x++) {
      for (let y = 0; y < f.width; y++) {
        expect(square(f, centre(f, { x, y }))).toEqual({ x, y });
      }
    }
    expect(square(f, { x: f.length / 2, z: 0 })).toBeNull();
    expect(square(f, { x: -f.length / 2 - .001, z: 0 })).toBeNull();
    for (const home of [true, false]) {
      expect(square(f, tray(f, home))).toBeNull();
      const p = tray(f, home, true);
      expect(square(f, p)).toBeNull();
      expect(Math.abs(p.x) + f.playersOnPitch / 2).toBeLessThan(f.length / 2);
    }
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
    expect(parseLook({ grass: 140, wind: 90 }).printed).toBe(true);
    expect(parseLook({ printed: false }).printed).toBe(false);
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

describe('tabletop frame pacing', () => {
  it.each([60, 120, 144, 165, 240])('keeps the active cap at a %i Hz refresh rate', hz => {
    const gate = frameGate();
    const measure = fpsMeter();
    let count = 0;
    let reading: string | undefined;
    for (let i = 0; i < 5 * hz; i++) {
      const now = i * 1000 / hz;
      if (!gate(now, 120)) continue;
      reading = measure(now) ?? reading;
      count++;
    }
    const expected = Math.min(120, hz);
    expect(count).toBe(5 * expected);
    expect(reading).toBe(expected + ' FPS');
  });

  it('can wake for input before the next breeze and skips missed deadlines', () => {
    const gate = frameGate();
    expect(gate(0, 30)).toBe(true);
    expect(gate(9, 30)).toBe(false);
    expect(gate(12, 120)).toBe(true);
    expect(gate(16, 120)).toBe(false);
    expect(gate(900, 120)).toBe(true);
    expect(gate(901, 120)).toBe(false);
    expect(gate(902, 0)).toBe(true);
  });

  it('reverses a partially faded grid and honours reduced motion', () => {
    const fade = gridFade();
    expect(fade(0, true, false)).toBe(0);
    expect(fade(145, true, false)).toBe(1);
    expect(fade(200, false, false)).toBe(1);
    expect(fade(360, false, false)).toBe(.5);
    expect(fade(361, true, false)).toBe(.5);
    expect(fade(550, true, false)).toBe(1);
    expect(fade(551, false, true)).toBe(0);
  });

  it('keeps display and motion preferences within the supported choices', () => {
    expect(parseLook({ cap: 144, windCap: -1, wind: 600, liftGrid: 'no', counter: 1 })).toMatchObject({
      cap: 120, windCap: 30, wind: 100, liftGrid: true, counter: true,
    });
    const custom = { cap: 60, windCap: 0, wind: 0, counter: false, liftGrid: false, grid: 0 };
    expect(parseLook(custom)).toMatchObject(custom);
  });
});

describe('physical table dice', () => {
  it('puts each recorded result on top while preserving the other five faces', () => {
    for (const face of [1, 2, 3, 4, 5, 6, ...BLOCK_FACES]) {
      const order = facesFor(face);
      expect(order[2]).toBe(face);
      if (typeof face === 'number') {
        expect(order[3]).toBe(7 - face);
        expect(order.sort()).toEqual([1, 2, 3, 4, 5, 6]);
      } else expect(order.sort()).toEqual([...BLOCK_FACES].sort());
    }
  });

  it('settles level and within the pitch after a flick beside crowded bases', () => {
    const occupied = [{ x: -8, z: 4 }, { x: -7, z: 3 }, { x: -6, z: 4 }];
    const paths = toss(SEVENS, occupied[0]!, occupied, 3, .33, { x: -4, z: 2 }, 11);
    expect(paths).toHaveLength(3);
    for (const path of paths) {
      const end = path.at(-1)!;
      expect(path[0]!.position.y).toBeGreaterThan(1);
      expect(Math.abs(end.position.x)).toBeLessThan(SEVENS.length / 2 - edge / 2 + .01);
      expect(Math.abs(end.position.z)).toBeLessThan(SEVENS.width / 2 - edge / 2 + .01);
      expect(end.position.y).toBeCloseTo(edge / 2);
      expect(end.rotation.x).toBeCloseTo(0);
      expect(end.rotation.z).toBeCloseTo(0);
      for (const p of occupied) expect(Math.hypot(end.position.x - p.x, end.position.z - p.z)).toBeGreaterThan(.75);
    }
  });
});
