import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { FormatConfig } from '../../engine/index.ts';
import { framing } from './coordinates.ts';

type Pose = { target: T.Vector3; orbit: T.Spherical };
const savedKey = 'tabletop.camera.v1';

export function camera(canvas: HTMLCanvasElement, refresh: () => void) {
  const lens = new T.PerspectiveCamera(27, 1, .055, 180);
  const controls = new OrbitControls(lens, canvas);
  controls.maxPolarAngle = Math.PI * .468;
  controls.minDistance = 3.2;
  controls.zoomToCursor = true;
  controls.screenSpacePanning = false;
  controls.rotateSpeed = .52;
  const keys = new Set<string>();
  let format: FormatConfig;
  let last = 0;
  let transition: { from: Pose; to: Pose; start: number } | undefined;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  controls.addEventListener('start', () => { transition = undefined; });
  controls.addEventListener('change', refresh);

  function pose(): Pose {
    return { target: controls.target.clone(), orbit: new T.Spherical().setFromVector3(lens.position.clone().sub(controls.target)) };
  }

  function put({ target, orbit }: Pose) {
    controls.target.copy(target);
    lens.position.setFromSpherical(orbit).add(target);
    controls.update();
  }

  function frame(top = false): Pose {
    const { vertical, angle, distance } = framing(format, lens.aspect, T.MathUtils.degToRad(lens.fov), top);
    return { target: new T.Vector3(), orbit: new T.Spherical(distance, Math.PI / 2 - angle, vertical ? -Math.PI / 2 : 0) };
  }

  function resize(f: FormatConfig, w: number, h: number) {
    format = f;
    lens.aspect = w / h;
    lens.updateProjectionMatrix();
    transition = undefined;
    const overview = frame();
    controls.maxDistance = overview.orbit.radius * 1.5;
    put(overview);
  }

  function bookmark() {
    const { target, orbit } = pose();
    try {
      localStorage.setItem(savedKey, JSON.stringify([...target.toArray(), orbit.radius, orbit.phi, orbit.theta]));
      return true;
    } catch {
      return false;
    }
  }

  function read(): Pose | undefined {
    try {
      const data = JSON.parse(localStorage.getItem(savedKey) ?? 'null');
      if (!Array.isArray(data) || data.length !== 6 || !data.every(Number.isFinite)) return;
      return { target: new T.Vector3().fromArray(data), orbit: new T.Spherical(data[3], data[4], data[5]) };
    } catch {
      return;
    }
  }

  function go(name: string) {
    const from = pose();
    let to = frame(name === 'overhead');
    if (name === 'home' || name === 'away') {
      const sign = name === 'home' ? -1 : 1;
      const distance = Math.max(format.length * .87, format.width * 2.3 / lens.aspect);
      to = { target: new T.Vector3(0, .25, 0), orbit: new T.Spherical(distance, 1.11, sign * Math.PI / 2) };
    }
    if (name === 'sideline') {
      to = { target: new T.Vector3(0, .65, 0), orbit: new T.Spherical(format.width * 1.42, 1.31, .13) };
    }
    if (name === 'saved') to = read() ?? frame();
    if (reduced.matches) put(to);
    else {
      // Take the short route around the pitch, even when crossing north.
      to.orbit.theta = from.orbit.theta + T.MathUtils.euclideanModulo(to.orbit.theta - from.orbit.theta + Math.PI, 2 * Math.PI) - Math.PI;
      transition = { from, to, start: performance.now() };
    }
    refresh();
  }

  function stop() {
    keys.clear();
    transition = undefined;
  }
  window.addEventListener('blur', stop);
  window.addEventListener('keydown', e => {
    if (canvas.hidden || e.altKey || e.ctrlKey || e.metaKey || !['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (!keys.size) last = performance.now();
    transition = undefined;
    keys.add(e.code);
    refresh();
  });
  window.addEventListener('keyup', e => { keys.delete(e.code); });

  function tick(now: number) {
    if (transition) {
      const { from, to, start } = transition;
      const t = T.MathUtils.smoothstep(now - start, 0, 550);
      const lerp = (a: number, b: number) => T.MathUtils.lerp(a, b, t);
      put({
        target: from.target.clone().lerp(to.target, t),
        orbit: new T.Spherical(lerp(from.orbit.radius, to.orbit.radius), lerp(from.orbit.phi, to.orbit.phi), lerp(from.orbit.theta, to.orbit.theta)),
      });
      if (t >= 1) transition = undefined;
    }
    if (keys.size) {
      const stride = Math.min(.05, Math.max(0, now - last) / 1000) * controls.getDistance() * .45;
      last = now;
      const move = new T.Vector3(+keys.has('KeyD') - +keys.has('KeyA'), 0, +keys.has('KeyS') - +keys.has('KeyW'));
      move.normalize().multiplyScalar(stride).applyAxisAngle(new T.Vector3(0, 1, 0), controls.getAzimuthalAngle());
      const bound = new T.Vector3(format.length / 2 + 1, 2, format.width / 2 + 2);
      move.add(controls.target).clamp(bound.clone().negate(), bound).sub(controls.target);
      controls.target.add(move);
      lens.position.add(move);
      controls.update();
    }
    // Keep enough depth precision to separate the print, backing and
    // contact shadows even when framing the entire table in portrait.
    const near = Math.max(.055, (controls.getDistance() - 5) * .06);
    if (Math.abs(lens.near - near) > .001) {
      lens.near = near;
      lens.updateProjectionMatrix();
    }
    return keys.size > 0 || !!transition;
  }
  return { lens, distance: () => controls.getDistance(), resize, go, bookmark, hasBookmark: !!read(), stop, tick };
}
