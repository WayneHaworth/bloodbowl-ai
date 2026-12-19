import * as T from 'three/webgpu';
import { cameraViewMatrix, float, positionLocal, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { Look } from './settings.ts';
import type { FormatConfig } from '../../engine/index.ts';

// A gently curved ribbon tapers from a dark foot to a sunlit point. Four
// different lean directions per tuft keep the grass visible at low angles.
function tuft() {
  const points: number[] = [], normals: number[] = [], coords: number[] = [], index: number[] = [];
  for (let blade = 0; blade < 4; blade++) {
    const a = blade * 2.4;
    const u = Math.cos(a), v = Math.sin(a);
    const height = [.124, .099, .087, .116][blade]!;
    const lean = [.021, .04, .028, .016][blade]!;
    const root = blade * 5;
    for (const [t, w] of [[0, -.009], [0, .009], [.57, -.006], [.57, .006], [1, 0]] as const) {
      const offset = .012 + t * t * lean;
      points.push(u * offset - v * w, t * height, v * offset + u * w);
      normals.push(.35 * u, .94, .35 * v);
      coords.push(blade / 3, t);
    }
    for (const i of [0, 1, 2, 1, 3, 2, 2, 3, 4]) index.push(root + i);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(coords, 2));
  geo.setIndex(index);
  return geo;
}

export function grow(f: FormatConfig, paint: T.Node<'vec3'>, grain: T.Texture, wear: T.UniformNode<'float'>) {
  const { length: w, width: h } = f;
  // A low resolution pressure map squashes the blades under each moving
  // base. The map changes only as pieces move, independently of the camera.
  const mask = document.createElement('canvas');
  const size = 24;
  mask.width = w * size;
  mask.height = h * size;
  const ctx = mask.getContext('2d')!;
  const pressure = new T.CanvasTexture(mask);
  pressure.generateMipmaps = false;
  pressure.minFilter = T.LinearFilter;

  const material = new T.MeshLambertNodeMaterial({ side: T.DoubleSide });
  const ground = vec2(positionLocal.x, positionLocal.z.negate()).add(vec2(w / 2, h / 2));
  const free = texture(pressure, ground.div(vec2(w, h))).level(float(0)).a.oneMinus();
  const patch = texture(grain, ground.mul(.012)).level(float(0)).r;
  const cut = patch.smoothstep(.52, .98).mul(wear).mul(.54).oneMinus();
  // Rolling gusts move the tips together while the roots stay planted.
  // The shader receives one clock and an amplitude for the whole pitch.
  const clock = uniform(0);
  const strength = uniform(0);
  const wave = ground.x.mul(1.85).add(ground.y.mul(.91)).sub(clock.mul(1.65)).sin();
  const ripple = ground.y.mul(4.1).sub(ground.x.mul(2.9)).add(clock.mul(2.34)).sin();
  const gust = wave.add(ripple.mul(.35)).add(.48);
  const y = positionLocal.y.mul(free).mul(cut);
  const bend = y.mul(uv().y).mul(strength);
  material.positionNode = vec3(positionLocal.x.add(gust.mul(bend)), y, positionLocal.z.add(ripple.mul(bend).mul(.43)));
  const tint = uv().y.mul(1.25).add(.36).mul(uv().x.mul(.24).add(.9));
  material.colorNode = paint.mul(tint);
  // Leaf blades diffuse light from both sides.
  material.normalNode = vec3(0, 1, 0).transformDirection(cameraViewMatrix);
  const total = w * h * 1000;
  const mesh = new T.InstancedMesh(tuft(), material, total);
  const mat = new T.Matrix4();
  const scale = new T.Vector3();
  let n = 51;
  const random = () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < total; i++) {
    // Jitter a low-discrepancy R2 sequence. Even the far-view subset
    // covers the pitch without the bare spots of independent samples.
    const x = ((i * .754877666246693 + .5) % 1 - .5) * (w - .08) + (random() - .5) * .022;
    const z = ((i * .569840290998053 + .5) % 1 - .5) * (h - .08) + (random() - .5) * .022;
    const width = .75 + random() * .54;
    mat.makeRotationY(random() * Math.PI * 2);
    mat.scale(scale.set(width, .78 + random() * .45, width));
    mat.setPosition(x, 0, z);
    mesh.setMatrixAt(i, mat);
  }
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.addEventListener('removed', () => { pressure.dispose(); mesh.dispose(); });

  let last = '';
  function update(figures: T.Group, ball: T.Object3D, look: Look, pixels: number, now: number, windy: boolean) {
    const { grass: height, density } = look;
    mesh.visible = height > 0 && density > 0;
    if (!mesh.visible) return;
    // A stable prefix of the same scatter. Far views need fewer subpixel tips.
    mesh.count = Math.round(total * density / 100 * T.MathUtils.clamp(pixels / 122, .27, 1));
    mesh.scale.y = height / 100;
    clock.value = now / 1000;
    strength.value = windy ? look.wind * .004 * mesh.scale.y : 0;
    const bodies = figures.children.filter(p => p.position.y < .16 && p.userData.square);
    if (ball.visible && ball.position.y < .3) bodies.push(ball);
    const key = bodies.map(o => [o.position.x, o.position.z, o === ball]).join('|');
    if (last === key) return;
    last = key;
    ctx.clearRect(0, 0, mask.width, mask.height);
    for (const obj of bodies) {
      const { x, z } = obj.position;
      ctx.beginPath();
      ctx.arc((x + w / 2) * size, (z + h / 2) * size, (obj === ball ? .23 : .40) * size, 0, Math.PI * 2);
      ctx.fill();
    }
    pressure.needsUpdate = true;
  }
  return { mesh, update };
}
