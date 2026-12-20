import * as T from 'three/webgpu';
import { mix, positionWorld, texture, uv, vec2, vec3 } from 'three/tsl';
import { printedMat } from './mat.ts';
import { grow } from './grass.ts';
import { props } from './props.ts';
import { furniture } from './room.ts';
import { tray } from './coordinates.ts';
import type { FormatConfig } from '../../engine/index.ts';

// Paint the permanent markings once. Coordinates are squares, with the origin
// in the same corner as the viewer. The live chalk texture changes separately.
function grass(f: FormatConfig): T.CanvasTexture {
  const { length: w, width: h, endZoneDepth: end } = f;
  const canvas = document.createElement('canvas');
  const resolution = 96;
  canvas.width = w * resolution;
  canvas.height = h * resolution;
  const c = canvas.getContext('2d')!;
  c.scale(resolution, resolution);
  for (let x = 0; x < w; x++) {
    c.fillStyle = x % 4 < 2 ? '#467348' : '#527f4f';
    c.fillRect(x, 0, 1, h);
  }
  for (const y of [0, h - f.wideZoneWidth]) {
    c.fillStyle = '#0e292034';
    c.fillRect(0, y, w, f.wideZoneWidth);
  }
  // End zone stencils, read from each coach's seat.
  for (const home of [true, false]) {
    c.save();
    c.translate(home ? end / 2 : w - end / 2, h / 2);
    c.rotate(home ? -Math.PI / 2 : Math.PI / 2);
    c.fillStyle = home ? '#234f83' : '#923c31';
    c.fillRect(-h / 2, -end / 2, h, end);
    c.fillStyle = '#fff3cd15';
    for (let i = 0; i < h; i += 2) c.fillRect(i - h / 2, -end / 2, 1, end);
    c.fillStyle = '#f4e6bfda';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 60px Georgia';
    c.scale(.01, .01);
    c.fillText(home ? 'H O M E' : 'A W A Y', 0, 3, h * 48);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const x = s * (h * 36 + i * 30);
        c.beginPath();
        c.moveTo(x, -24);
        c.lineTo(x + s * 15, 0);
        c.lineTo(x, 24);
        c.lineTo(x + s * 12, 24);
        c.lineTo(x + s * 27, 0);
        c.lineTo(x + s * 12, -24);
        c.fill();
      }
    }
    c.restore();
  }
  // A worn, winged ball at midfield.
  c.save();
  c.translate(w / 2, h / 2);
  c.globalAlpha = .27;
  c.strokeStyle = c.fillStyle = '#fff3cb';
  c.lineWidth = .07;
  c.beginPath();
  c.arc(0, 0, 1.62, 0, Math.PI * 2);
  c.stroke();
  for (const s of [-1, 1]) {
    c.save();
    c.scale(s, 1);
    for (let i = 0; i < 3; i++) {
      const y = -.53 + i * .36;
      c.beginPath();
      c.moveTo(.76, y);
      c.lineTo(2.6 - i * .38, y - .2);
      c.lineTo(2.29 - i * .38, y + .1);
      c.lineTo(.76, y + .26);
      c.fill();
    }
    c.restore();
  }
  c.rotate(.37);
  c.beginPath();
  c.ellipse(0, 0, .52, 1.03, 0, 0, Math.PI * 2);
  c.stroke();
  c.fillRect(-.04, -.53, .08, 1.06);
  for (let i = -2; i <= 2; i++) c.fillRect(-.22, i * .2 - .04, .44, .08);
  c.restore();

  c.fillStyle = '#ecedd8b0';
  for (let x = 1; x < w; x++) {
    c.fillRect(x - .025, 0, .05, .18);
    c.fillRect(x - .025, h - .18, .05, .18);
  }
  c.strokeStyle = '#f5f1dccc';
  c.lineWidth = .08;
  c.strokeRect(.04, .04, w - .08, h - .08);
  for (const x of new Set([end, f.setupDepth, w - f.setupDepth, w - end])) c.fillRect(x - .033, 0, .066, h);
  c.fillStyle = '#f5f1dc80';
  for (const y of [f.wideZoneWidth, h - f.wideZoneWidth]) {
    for (let x = end; x < w - end; x++) c.fillRect(x + .19, y - .024, .62, .048);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// Tileable flock. A fixed texture keeps the fibres still on camera movement.
function flock(): T.DataTexture {
  const n = 256;
  const pixels = new Uint8Array(n * n * 4);
  let value = 31;
  for (let i = 0; i < pixels.length; i += 4) {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    pixels.fill(value >>> 24, i, i + 3);
    pixels[i + 3] = 255;
  }
  const map = new T.DataTexture(pixels, n, n);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = map.minFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function buildPitch(f: FormatConfig, guides: T.CanvasTexture, oak: T.Texture, wear: T.UniformNode<'float'>, grid: T.UniformNode<'float'>, printed: boolean) {
  const group = new T.Group();
  const { length: w, width: h } = f;
  // A separate translucent sheet carries the play guides. Screen-space
  // derivatives keep lines a consistent fine weight as the camera orbits.
  const veil = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const cell = uv().mul(vec2(w, h));
  const span = cell.fwidth().max(.0001);
  const edge = cell.add(.5).fract().sub(.5).abs().div(span);
  const line = edge.x.min(edge.y).smoothstep(.08, 1.02).oneMinus().mul(grid);
  const chalk = texture(guides);
  const alpha = line.mul(chalk.a.oneMinus()).add(chalk.a);
  veil.colorNode = mix(vec3(1, .92, .70), chalk.rgb, chalk.a.div(alpha.max(.0001)));
  veil.opacityNode = alpha;
  const overlay = new T.Mesh(new T.PlaneGeometry(w, h), veil);
  overlay.rotation.x = -Math.PI / 2;

  const table = furniture(f, oak);
  const lamps = props(f, printed);
  let ground: ReturnType<typeof printedMat>['ground'] | undefined;
  let grassUpdate: ReturnType<typeof grow>['update'] | undefined;
  if (printed) {
    const mat = printedMat(f);
    table.position.y = lamps.position.y = .51;
    group.add(mat.group);
    ground = mat.ground;
    group.addEventListener('removed', () => mat.map.dispose());
  } else {
    grassUpdate = turfBoard(f, group, wear);
  }
  group.add(table, lamps, overlay);
  group.addEventListener('removed', () => {
    group.traverse(obj => {
      if (obj instanceof T.Mesh) {
        obj.geometry.dispose();
        obj.material.dispose();
        if (obj instanceof T.InstancedMesh) obj.dispose();
      }
    });
  });
  return { group, overlay, printed, ground, grass: grassUpdate };
}

function turfBoard(f: FormatConfig, group: T.Group, wear: T.UniformNode<'float'>) {
  const { length: w, width: h } = f;
  const turf = grass(f);
  const grain = flock();
  const surface = new T.MeshStandardNodeMaterial({ roughness: .93 });
  const squares = vec2(positionWorld.x.add(w / 2), positionWorld.z.negate().add(h / 2));
  const fieldUV = squares.div(vec2(w, h));
  const fibres = texture(grain, squares.mul(.48)).r.mul(.69).add(.68);
  const patches = texture(grain, squares.mul(.012)).r.mul(.36).add(.8);
  // Break up the turf and the permanent field markings together.
  const clumps = texture(grain, squares.mul(.049)).r;
  const dirt = patches.sub(.8).mul(2.4).add(clumps.mul(.32)).add(fibres.mul(.16));
  const worn = dirt.smoothstep(.55, 1.19).mul(wear);
  const earth = mix(vec3(.115, .062, .027), vec3(.26, .17, .064), clumps);
  const dye = mix(texture(turf, fieldUV).rgb, earth, worn);
  const paint = dye.mul(fibres).mul(patches);
  const field = new T.Mesh(new T.PlaneGeometry(w, h), surface);
  field.rotation.x = -Math.PI / 2;
  field.receiveShadow = true;
  surface.colorNode = paint;
  const blades = grow(f, paint, grain, wear);
  group.add(field, blades.mesh);
  const brass = new T.MeshStandardMaterial({ color: 0xd8a256, metalness: .52, roughness: .35 });
  const walnut = new T.MeshStandardMaterial({ color: 0x562e21 });
  const leather = new T.MeshStandardMaterial({ color: 0x242429 });
  function slab(extra: number, top: number, depth: number, mat: T.Material) {
    const mesh = new T.Mesh(new T.BoxGeometry(w + extra, depth, h + extra), mat);
    mesh.position.y = top - depth / 2;
    mesh.receiveShadow = mesh.castShadow = true;
    group.add(mesh);
  }
  slab(1.12, -.4, .21, leather);
  slab(1.04, -.32, .08, brass);
  slab(1, -.04, .28, walnut);
  slab(.76, -.03, .05, brass);
  slab(.68, -.02, .05, leather);
  slab(.12, -.01, .05, brass);
  const stud = new T.CylinderGeometry(.052, .07, .04, 10);
  for (const z of [-h / 2 - .19, h / 2 + .19]) {
    for (let x = 0; x <= w; x++) {
      const pin = new T.Mesh(stud, brass);
      pin.position.set(x - w / 2, 0, z);
      group.add(pin);
    }
  }
  // Recessed felt trays, with the same surface height as the pitch.
  for (const home of [true, false]) {
    const { x, z } = tray(f, home);
    const felt = new T.MeshStandardMaterial({ color: home ? 0x25446b : 0x732e22, roughness: .96 });
    const length = f.playersOnPitch + .68;
    for (const [inset, top, depth, mat] of [
      [0, -.07, .54, walnut], [.06, -.03, .07, brass], [.13, -.01, .04, leather], [.23, 0, .02, felt],
    ] as const) {
      const strip = new T.Mesh(new T.BoxGeometry(length - inset, depth, 1.36 - inset), mat);
      strip.position.set(x, top - depth / 2, z);
      strip.receiveShadow = strip.castShadow = true;
      group.add(strip);
    }
    const socket = new T.RingGeometry(.427, .444, 48);
    for (let i = 0; i < f.playersOnPitch; i++) {
      const slot = new T.Mesh(socket, brass);
      slot.rotation.x = -Math.PI / 2;
      slot.position.set(x + i - (f.playersOnPitch - 1) / 2, .006, z);
      group.add(slot);
    }
  }
  group.addEventListener('removed', () => {
    turf.dispose();
    grain.dispose();
    blades.dispose();
  });
  return blades.update;
}
