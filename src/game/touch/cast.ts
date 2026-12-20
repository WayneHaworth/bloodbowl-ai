// Use the desktop throw solver, rendered through a small transparent overhead camera.
import { AmbientLight, DirectionalLight, OrthographicCamera, Scene, WebGLRenderer } from 'three';
import { centre } from '../tabletop/coordinates.ts';
import { toss } from '../tabletop/toss.ts';
import { diceSet } from '../tabletop/dice.ts';
import { casts } from '../tabletop/rolls.ts';
import type { Session } from '../session.ts';
import { $, wide } from './pitch.ts';

let renderer: WebGLRenderer | undefined;
let stamp = 0;
const dice = diceSet();
const canvas = $<HTMLCanvasElement>('cubes');
export function stop() {
  stamp++;
  canvas.hidden = true;
}
export function show(session: Session, from: number) {
  stop();
  const key = stamp;
  const s = session.live,
    f = s.format;
  const cast = casts(session.events.slice(from).flat(), session.states[from - 1]!.players, s.players).at(-1);
  if (!cast) return;
  renderer ??= new WebGLRenderer({ canvas, antialias: true, alpha: true });
  const w = wide ? f.length : f.width,
    h = wide ? f.width : f.length;
  renderer.setSize(56 * w, 56 * h, false);
  const camera = new OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.01, 50);
  camera.position.y = 25;
  camera.up.set(wide ? 0 : 1, 0, wide ? -1 : 0);
  camera.lookAt(0, 0, 0);
  const scene = new Scene();
  const light = new DirectionalLight(0xffffff, 2.1);
  light.position.set(4, 9, -6);
  scene.add(new AmbientLight(0xfffbee, 1.4), light);
  const occupied = s.players.flatMap((p) => (p.pos ? [centre(f, p.pos)] : []));
  const paths = toss(
    f,
    centre(f, cast.at),
    occupied,
    cast.faces.length,
    wide ? 0 : -Math.PI / 2,
    { x: 2, z: 2 },
    session.cursor,
  );
  const group = cast.faces.map((v, i) => dice.make(v, cast.side, paths[i]!, cast.caption));
  for (const d of group) scene.add(d.mesh);
  canvas.hidden = false;
  const start = performance.now();
  function frame(now: number) {
    if (key !== stamp) return;
    const t = Math.min(1, Math.max(0, (now - start) / 570));
    for (const d of group) d.sample(t);
    renderer!.render(scene, camera);
    if (t < 1) requestAnimationFrame(frame);
    else
      window.setTimeout(() => {
        if (stamp === key) stop();
      }, 1250);
  }
  requestAnimationFrame(frame);
}
