// Use the desktop throw solver, rendered through a small transparent overhead camera.
import { AmbientLight, DirectionalLight, Group, OrthographicCamera, Scene, WebGLRenderer } from 'three';
import { centre } from '../tabletop/coordinates.ts';
import { toss } from '../tabletop/toss.ts';
import { diceSet } from '../tabletop/dice.ts';
import type { casts } from '../tabletop/rolls.ts';
import type { GameState } from '../../engine/index.ts';
import { $, wide, field } from './pitch.ts';

let renderer: WebGLRenderer | undefined;
let stamp = 0;
let centres: { x: number; y: number }[] = [];

export function dieAt(x: number, y: number) {
  if (canvas.hidden || !centres.length) return -1;
  const bounds = canvas.getBoundingClientRect();
  let best = -1;
  let radius = Math.max(20, parseFloat(field.style.getPropertyValue('--cell')) * 0.59);
  centres.forEach((p, index) => {
    const d = Math.hypot(p.x * bounds.width + bounds.left - x, p.y * bounds.height + bounds.top - y);
    if (d < radius) {
      best = index;
      radius = d;
    }
  });
  return best;
}

let redraw: (() => void) | undefined;
export function resize() {
  redraw?.();
}
const dice = diceSet();
const canvas = $<HTMLCanvasElement>('cubes');
export function stop() {
  stamp++;
  centres = [];
  redraw = undefined;
  canvas.hidden = true;
}
export function show(s: GameState, cast: ReturnType<typeof casts>[number], variant: number, duration: number) {
  stop();
  const key = stamp;
  const f = s.format;
  renderer ??= new WebGLRenderer({ canvas, antialias: true, alpha: true });
  const camera = new OrthographicCamera();
  camera.position.y = 25;
  camera.near = 0.01;
  camera.far = 50;
  const scene = new Scene();
  const light = new DirectionalLight(0xffffff, 2.1);
  light.position.set(4, 9, -6);
  scene.add(new AmbientLight(0xfffbee, 1.4), light);
  const occupied = s.players.flatMap((p) => (p.pos ? [centre(f, p.pos)] : []));
  if (s.ball.pos && !s.ball.carrier) occupied.push(centre(f, s.ball.pos));
  const paths = toss(
    f,
    centre(f, cast.at),
    occupied,
    cast.faces.length,
    wide ? 0 : -Math.PI / 2,
    { x: 1.1, z: -1.4 },
    variant,
  );
  const group = cast.faces.map((v, i) => dice.make(v, cast.side, paths[i]!, cast.caption));
  const tray = new Group();
  scene.add(tray);
  for (const d of group) tray.add(d.mesh);
  let progress = duration ? 0 : 1;
  redraw = () => {
    const w = wide ? f.length : f.width;
    const h = wide ? f.width : f.length;
    const px = Math.min(2, devicePixelRatio);
    renderer!.setSize(Math.round(field.clientWidth * px), Math.round(field.clientHeight * px), false);
    camera.left = -w / 2;
    camera.right = w / 2;
    camera.top = h / 2;
    camera.bottom = -h / 2;
    camera.up.set(wide ? 0 : 1, 0, wide ? -1 : 0);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    draw();
  };
  function draw() {
    // Compensate for the rectangular cells so the cubes stay square.
    const dx = field.clientWidth / f.length;
    const dz = field.clientHeight / f.width;
    const ratio = wide ? dx / dz : field.clientHeight / f.length / (field.clientWidth / f.width);
    tray.scale.set(Math.min(1, 1 / ratio), 1, Math.min(1, ratio));
    for (const d of group) {
      d.sample(progress);
      d.mesh.scale.setScalar(1.12);
      d.mesh.position.divide(tray.scale);
    }
    renderer!.render(scene, camera);
    if (progress === 1 && typeof cast.faces[0] === 'string') {
      centres = group.map((d) => {
        const p = d.mesh.position.clone().multiply(tray.scale).project(camera);
        return { x: (1 + p.x) / 2, y: (1 - p.y) / 2 };
      });
    }
  }
  canvas.hidden = false;
  redraw();
  const start = performance.now();
  function frame(now: number) {
    if (key !== stamp) return;
    progress = Math.min(1, Math.max(0, (now - start) / duration));
    draw();
    if (progress < 1) requestAnimationFrame(frame);
  }
  if (duration) requestAnimationFrame(frame);
}
