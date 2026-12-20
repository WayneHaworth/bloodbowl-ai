import * as T from 'three/webgpu';
import { uniform } from 'three/tsl';
import { rollDisplay } from './rolls.ts';
import { frameGate, fpsMeter, gridFade } from './timing.ts';
import { effects } from './effects.ts';
import { readLook, type Look } from './settings.ts';
import hall from './hall.webp';
import { camera } from './camera.ts';
import { room } from './room.ts';
import type { FormatConfig, Player, Square } from '../../engine/index.ts';
import { Board, shortPosition, type BoardView } from '../board.ts';
import { centre, square, tray } from './coordinates.ts';
import { football, loadPieces } from './pieces.ts';
import { bindHand, type TableInput } from './hand.ts';
import { movement } from './motion.ts';
import { buildPitch } from './pitch.ts';
export { mountHud } from './hud.ts';

function badge(text: string, colour: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = colour;
  g.strokeStyle = '#fff6d9';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(48, 48, 43, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.font = 'bold 64px system-ui';
  g.textAlign = 'center';
  g.fillStyle = 'white';
  g.fillText(text, 48, 70);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  return new T.SpriteMaterial({ map, depthTest: false, depthWrite: false, toneMapped: false });
}

function halo(color: number, radius: number) {
  const ring = new T.Mesh(new T.RingGeometry(radius - .054, radius, 48), new T.MeshBasicMaterial({ color }));
  ring.rotation.x = -Math.PI / 2;
  return ring;
}

export async function createTable(canvas: HTMLCanvasElement, onFailure: (error: unknown) => void, input: TableInput) {
  const renderer = new T.WebGPURenderer({ canvas, antialias: true, alpha: true });
  const [miniature] = await Promise.all([loadPieces(), renderer.init()]);
  renderer.onDeviceLost = onFailure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new T.Scene();
  const oak = await room(renderer, canvas, scene);
  const ready = frameGate();
  const measure = fpsMeter();
  const fade = gridFade();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const counter = document.createElement('span');
  counter.id = 'tableFps';
  counter.textContent = 'FPS';
  counter.title = '3D frames rendered per second. Change the active and wind-only limits in Lighting.';
  let idleTimer: number | undefined;
  let pending = false;
  let dirty = false;
  let wasMoving = false;
  const cam = camera(canvas, refresh);
  const lens = cam.lens;
  const rolls = rollDisplay(scene, lens, refresh);
  const sun = new T.DirectionalLight(0xffe3bd, 2.44);
  sun.position.set(-8, 12, 5);
  sun.castShadow = true;
  // Blades receive light but never cast shadows. A breeze can reuse the
  // light's depth map while the miniatures and lamps stay in place.
  sun.shadow.autoUpdate = false;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = .018;
  sun.shadow.bias = -.0002;
  sun.shadow.radius = 3;
  const rim = new T.DirectionalLight(0xd0e6ff, 1.5);
  rim.position.set(5, 4, -8);
  scene.add(sun, rim, new T.HemisphereLight(0xfffaff, 0x9d7e75, .64));

  let look = readLook();
  const grid = uniform(look.grid / 100);
  const wear = uniform(look.wear / 100);
  let report = () => {};
  let film: ReturnType<typeof effects> | undefined;
  function setLook(next: Look) {
    const swap = next.printed !== look.printed;
    look = next;
    const warmth = look.warmth / 100;
    const angle = T.MathUtils.degToRad(look.angle);
    sun.position.set(12 * Math.sin(angle), 14 - warmth * 8, 12 * Math.cos(angle));
    sun.color.setHex(0xc3e2ff).lerp(new T.Color(0xffbc70), warmth);
    sun.intensity = 3.2;
    rim.color.setHex(0xb5ceff);
    scene.environmentIntensity = look.reflections / 100;
    renderer.toneMappingExposure = look.exposure / 100;
    counter.hidden = !look.counter;
    sun.shadow.needsUpdate = true;
    wear.value = look.wear / 100;
    lens.fov = look.fov;
    lens.updateProjectionMatrix();
    canvas.style.backgroundImage = `radial-gradient(ellipse at 27% 0%, rgba(255,222,170,${.10 + look.haze / 195}), rgba(98,132,171,${look.haze / 500}) 67%, #080b1538), url("${hall}")`;
    if (swap && previous) draw(previous, width, height);
    refresh();
  }

  const guides = new Board(document.createElement('canvas'));
  const chalk = new T.CanvasTexture(guides.canvas);
  chalk.colorSpace = T.SRGBColorSpace;
  chalk.generateMipmaps = false;
  chalk.minFilter = T.LinearFilter;
  const paint = new T.MeshStandardMaterial({ vertexColors: true, roughness: .47, metalness: .18 });
  const rims = {
    home: halo(0x479fff, .416),
    away: halo(0xff543b, .416),
  };
  const badges = new Map<string, T.SpriteMaterial>();
  const ball = new T.Mesh(football(), paint);
  ball.castShadow = true;
  ball.rotation.y = .62;
  const possession = halo(0xff9534, .432);
  const selected = halo(0xffed5a, .5);
  scene.add(ball, possession, selected);
  const figures = new T.Group();
  // Ghosts borrow the sculpt geometry. Keep them out of picking, dice,
  // animation and shadow calculations.
  const ghosts = new T.Group();
  const ghostInk = new T.MeshStandardMaterial({
    color: 0x7dffcb, emissive: 0x196254, transparent: true, opacity: .38, depthWrite: false,
  });
  scene.add(figures, ghosts);
  const motion = movement(figures);
  let holder: T.Object3D | undefined;
  let format: FormatConfig | undefined;
  let pitch: ReturnType<typeof buildPitch> | undefined;
  let previous: BoardView | undefined;
  let labels = false;
  let width = 0, height = 0;

  setLook(look);

  reduced.addEventListener('change', refresh);
  document.addEventListener('visibilitychange', refresh);

  function refresh() {
    dirty = true;
    requestFrame();
  }

  function requestFrame() {
    if (pending || canvas.hidden || document.hidden || !format) return;
    pending = true;
    requestAnimationFrame(now => {
      pending = false;
      if (canvas.hidden || document.hidden) return;
      const windOnly = !dirty;
      const cap = windOnly && look.windCap ? Math.min(look.cap || Infinity, look.windCap) : look.cap;
      if (!ready(now, cap)) return requestFrame();
      dirty = false;
      try {
        const windy = !look.printed && !reduced.matches && !!(look.wind && look.grass && look.density);
        const showGrid = !look.liftGrid || motion.holding();
        const opacity = fade(now, showGrid, reduced.matches);
        grid.value = opacity * look.grid / 100;
        const moving = cam.tick(now);
        const busy = motion.tick(now);
        const moved = busy || (motion.holding() && !windOnly);
        if (moved || wasMoving) sun.shadow.needsUpdate = true;
        wasMoving = moved;
        const roll = rolls.tick(now, width, height);
        if (roll.updated) sun.shadow.needsUpdate = true;
        if (holder) {
          ball.position.copy(holder.position);
          ball.position.y += 1.43;
          possession.position.copy(holder.position);
          possession.position.y += .016;
        }
        const pixels = height / (2 * cam.distance() * Math.tan(T.MathUtils.degToRad(lens.fov / 2)));
        if (pitch) {
          pitch.ground?.(figures, ball, rolls.group, look.contact);
          pitch.grass?.(figures, ball, look, pixels, now, windy);
          pitch.overlay.position.y = .005 + (!look.printed && look.density ? look.grass * .00088 : 0);
        }
        if (look.effects) {
          try {
            film ??= effects(renderer, scene, lens);
            film(look, cam.distance());
          } catch (error) {
            console.warn('Using direct lighting', error);
            look = { ...look, effects: false };
            report();
            renderer.setRenderTarget(null);
            renderer.render(scene, lens);
          }
        } else renderer.render(scene, lens);
        dirty ||= busy || moving || roll.moving || opacity !== +showGrid;
        const reading = measure(now);
        if (reading && reading !== counter.textContent) counter.textContent = reading;
        if (counter.hasAttribute('data-wind') !== windOnly) counter.toggleAttribute('data-wind', windOnly);
        if (idleTimer !== undefined) {
          window.clearTimeout(idleTimer);
          idleTimer = undefined;
        }
        if (dirty || windy) requestFrame();
        else idleTimer = window.setTimeout(() => { counter.textContent = 'Idle'; }, 750);
      } catch (error) {
        onFailure(error);
      }
    });
  }

  function at(o: T.Object3D, pos: Square, y: number) {
    const p = centre(format!, pos);
    o.position.set(p.x, y, p.z);
    o.userData.square = pos;
  }

  function place(player: Player, view: BoardView, old?: T.Object3D) {
    const { state: s } = view;
    const reserve = player.location === 'reserves';
    if (!reserve && (player.location !== 'pitch' || !player.pos)) return;
    const used = s.phase === 'turn' && player.side === s.active && player.activated && s.activation?.playerId !== player.id;
    const stand = new T.Group();
    stand.name = player.id;
    const rim = rims[player.side].clone();
    rim.position.y = .016;
    const body = miniature(player, used, s.players);
    if (player.pos) at(stand, player.pos, 0);
    else {
      const { x, z } = tray(s.format, player.side === 'home', look.printed);
      const team = s.players.filter(p => p.side === player.side);
      const slot = team.indexOf(player) % s.format.playersOnPitch;
      stand.position.set(x + slot - (s.format.playersOnPitch - 1) / 2, 0, z);
      stand.userData.reserve = player.id;
    }
    stand.userData.rest = stand.position.clone();
    stand.rotation.y = (player.side === 'home' ? 1 : -1) * Math.PI / 2;
    if (reserve) stand.rotation.y = player.side === 'home' ? Math.PI - .32 : -.32;
    if (old) {
      stand.position.copy(old.position);
      stand.rotation.z = old.rotation.z;
      if (!old.userData.rest.equals(stand.userData.rest)) motion.place(stand, stand.userData.rest, old.position.y > .1);
    }
    stand.add(rim, body);
    const down = player.stance !== 'standing';
    if (down) {
      const sign = player.stance === 'prone' ? -1 : 1;
      body.rotation.x = sign * Math.PI / 2;
      body.scale.setScalar(.68);
      // Rest on the nearest part of this sculpt, including a trailing boot.
      const bounds = body.geometry.boundingBox!;
      const support = sign > 0 ? bounds.max.z : -bounds.min.z;
      body.position.set(0, support * body.scale.y + .003, -sign * .47);
    }
    if (player.id === s.ball.carrier) holder = stand;
    if (player.id === view.selected) {
      selected.visible = true;
      selected.position.copy(stand.userData.rest);
      selected.position.y = .018;
    }
    figures.add(stand);
    if (!labels) return;
    const letter = player.stance === 'stunned' ? 'Z' : shortPosition(player.position).charAt(0);
    const colour = used ? '#3b3842' : player.side === 'home' ? '#144a98' : '#a12413';
    const code = colour + letter;
    if (!badges.has(code)) badges.set(code, badge(letter, colour));
    const tag = new T.Sprite(badges.get(code)!);
    tag.scale.setScalar(.36);
    tag.position.set(0, down ? .52 : .16, 0);
    stand.add(tag);
  }

  function draw(view: BoardView, w: number, h: number) {
    const s = view.state;
    const f = s.format;
    const changed = !format || format.id !== f.id || format.length !== f.length || format.width !== f.width ||
      format.endZoneDepth !== f.endZoneDepth || format.setupDepth !== f.setupDepth || format.wideZoneWidth !== f.wideZoneWidth;
    const rebuild = changed || pitch?.printed !== look.printed;
    if (rebuild) {
      format = f;
      pitch?.group.removeFromParent();
      pitch = buildPitch(f, chalk, oak, wear, grid, look.printed);
      scene.add(pitch.group);
      const span = Math.hypot(f.length, f.width) / 2 + 1;
      Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span });
      sun.shadow.camera.updateProjectionMatrix();
    }
    if (changed || w !== width || h !== height) {
      width = w;
      height = h;
      renderer.setSize(w, h);
      cam.resize(f, w, h);
    }
    guides.drawGuides(view);
    chalk.needsUpdate = true;
    if (rebuild || previous?.state !== s || previous.selected !== view.selected) {
      if (previous && previous.state !== s) cancel();
      sun.shadow.needsUpdate = true;
      const old = new Map(figures.children.map(obj => [obj.name, obj]));
      if (changed || s.phase === 'setup' && !s.players.some(p => p.pos)) motion.clear();
      holder = undefined;
      figures.clear();
      selected.visible = false;
      for (const player of s.players) place(player, view, rebuild ? undefined : old.get(player.id));
      const carrier = s.players.find(p => p.id === s.ball.carrier)?.pos;
      const pos = carrier ?? s.ball.pos;
      ball.visible = possession.visible = !!pos;
      if (pos) {
        at(ball, pos, carrier ? 1.51 : .16);
        at(possession, pos, .016);
      }
    }
    if (rebuild || previous?.marks !== view.marks || previous?.state !== s) {
      ghosts.clear();
      for (const mark of view.marks ?? []) {
        if (mark.ink !== 'ghost') continue;
        const player = s.players.find(p => p.id === mark.player);
        if (!player) continue;
        const preview = new T.Mesh(miniature(player, false, s.players).geometry, ghostInk);
        at(preview, mark.points[0]!, .02);
        preview.rotation.y = (player.side === 'home' ? 1 : -1) * Math.PI / 2;
        ghosts.add(preview);
      }
    }
    previous = view;
    refresh();
  }

  const picker = new T.Raycaster();
  const plane = new T.Plane(new T.Vector3(0, 1, 0));
  function squareAt(x: number, y: number): Square | string | null {
    if (!format) return null;
    const r = canvas.getBoundingClientRect();
    lens.updateMatrixWorld();
    picker.setFromCamera(new T.Vector2((x - r.left) * 2 / r.width - 1, 1 - (y - r.top) * 2 / r.height), lens);
    figures.updateMatrixWorld();
    ball.updateMatrixWorld();
    const hit = picker.intersectObjects(ball.visible ? [ball, figures] : [figures], true)[0];
    if (hit) {
      let obj = hit.object;
      while (obj.parent && !obj.userData.square && !obj.userData.reserve) obj = obj.parent;
      if (obj.userData.reserve) return obj.userData.reserve;
      if (obj.userData.square) return obj.userData.square;
    }
    const point = picker.ray.intersectPlane(plane, new T.Vector3());
    return point ? square(format, point) : null;
  }

  function screenX(s: Square) {
    const p = centre(format!, s);
    lens.updateMatrixWorld();
    return (1 + new T.Vector3(p.x, 0, p.z).project(lens).x) / 2;
  }

  function setLabels(enabled: boolean) {
    labels = enabled;
    const view = previous;
    previous = undefined;
    if (view) draw(view, width, height);
  }

  const cancel = bindHand(canvas, input, {
    pick: squareAt,
    lift(id) {
      motion.lift(id);
      refresh();
    },
    carry(x, y) {
      const r = canvas.getBoundingClientRect();
      picker.setFromCamera(new T.Vector2((x - r.left) * 2 / r.width - 1, 1 - (y - r.top) * 2 / r.height), lens);
      const hit = picker.ray.intersectPlane(plane, new T.Vector3());
      if (!hit || !format) return null;
      motion.carry(hit);
      refresh();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
      return square(format, hit);
    },
    release() {
      motion.release();
      refresh();
    },
  });

  const backend = renderer.coordinateSystem === T.WebGPUCoordinateSystem ? 'WebGPU' : 'WebGL 2';
  return {
    draw, cam, rolls, counter, setLabels, screenX, backend, cancel, setLook,
    getLook: () => look,
    onFallback: (callback: () => void) => { report = callback; },
  };
}
