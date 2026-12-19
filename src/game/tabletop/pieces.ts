import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Player } from '../../engine/index.ts';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { sculptFor } from './sculpt.ts';
import lineman from './models/lineman.glb?url';
import blitzer from './models/blitzer.glb?url';
import rush from './models/rush.glb?url';
import tackle from './models/tackle.glb?url';
import guard from './models/guard.glb?url';
import catcher from './models/catcher.glb?url';
import thrower from './models/thrower.glb?url';
import maul from './models/maul.glb?url';
import ram from './models/ram.glb?url';
import sling from './models/sling.glb?url';
import wall from './models/wall.glb?url';
import hook from './models/hook.glb?url';
import crush from './models/crush.glb?url';
import roar from './models/roar.glb?url';

type SculptName = ReturnType<typeof sculptFor>;
const models: Record<SculptName, string> = {
  lineman, blitzer, rush, tackle, guard, catcher, thrower,
  maul, ram, sling, wall, hook, crush, roar,
};

// Centre of the back plate on each sculpt, in pitch units after scaling.
const jerseys: Record<SculptName, T.Vector3> = {
  lineman: new T.Vector3(.014, .71, -.14),
  blitzer: new T.Vector3(-.032, .686, -.082),
  guard: new T.Vector3(-.023, .686, -.175),
  tackle: new T.Vector3(.027, .689, -.079),
  rush: new T.Vector3(.048, .673, -.034),
  catcher: new T.Vector3(.039, .795, -.164),
  thrower: new T.Vector3(-.016, .652, -.163),
  wall: new T.Vector3(.004, .656, -.181),
  hook: new T.Vector3(.105, .67, -.161),
  crush: new T.Vector3(-.024, .646, -.116),
  roar: new T.Vector3(-.056, .634, -.203),
  maul: new T.Vector3(.004, .76, -.267),
  ram: new T.Vector3(.043, .72, -.204),
  sling: new T.Vector3(-.009, .693, -.185),
};

function shirtInk(number: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.font = '900 110px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#b77d2f';
  ctx.lineWidth = 10;
  ctx.strokeText(number, 64, 104, 109);
  ctx.fillStyle = '#fff1ce';
  ctx.fillText(number, 64, 104, 109);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  const paint = new T.MeshStandardMaterial({
    map, alphaTest: .45, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const used = paint.clone();
  used.color.multiplyScalar(.38);
  return { paint, used };
}

// All models have a 32 mm base and face local +Z. Each sculpt shares a
// single back patch across players. Only the ink varies with the roster.
export async function loadPieces() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const inks = new Map<string, ReturnType<typeof shirtInk>>();
  async function load(name: SculptName) {
    const { scene } = await loader.loadAsync(models[name]);
    scene.updateMatrixWorld();
    const mesh = scene.getObjectByProperty('isMesh', true);
    if (!(mesh instanceof T.Mesh) || !(mesh.material instanceof T.MeshStandardMaterial)) throw Error('Unexpected miniature');
    // Expand quantized attributes before scaling beyond the normalized range.
    const geo = mesh.geometry.clone();
    for (const name of ['position', 'normal', 'uv']) {
      const src = geo.getAttribute(name);
      const floats = new T.BufferAttribute(new Float32Array(src.count * src.itemSize), src.itemSize);
      for (let i = 0; i < src.count; i++) {
        floats.setXY(i, src.getX(i), src.getY(i));
        if (src.itemSize === 3) floats.setZ(i, src.getZ(i));
      }
      geo.setAttribute(name, floats);
    }
    geo.applyMatrix4(mesh.matrixWorld);
    geo.scale(24, 24, 24);
    geo.computeBoundingBox();
    geo.translate(0, -geo.boundingBox!.min.y, 0);
    const used = mesh.material.clone();
    used.color.multiplyScalar(.38);
    const patch = new DecalGeometry(new T.Mesh(geo, mesh.material), jerseys[name],
      new T.Euler(0, Math.PI, 0), new T.Vector3(.146, .16, .19));
    return { geo, paint: mesh.material, used, patch };
  }
  const names = Object.keys(models) as SculptName[];
  const assets = new Map(await Promise.all(names.map(async name => [name, await load(name)] as const)));
  return (p: Player, spent: boolean, roster: readonly Player[]) => {
    const asset = assets.get(sculptFor(p, roster))!;
    const mini = new T.Mesh(asset.geo, spent ? asset.used : asset.paint);
    const number = p.id.slice(1);
    const ink = inks.get(number) ?? shirtInk(number);
    inks.set(number, ink);
    mini.add(new T.Mesh(asset.patch, spent ? ink.used : ink.paint));
    mini.castShadow = mini.receiveShadow = true;
    return mini;
  };
}

type Point = [number, number, number];
const ivory = 0xffedbd;

class Sculpt {
  readonly parts: T.BufferGeometry[] = [];

  add(shape: T.BufferGeometry, paint: number, point: Point) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    g.translate(...point);
    const colors = new Float32Array(g.getAttribute('position').count * 3);
    const color = new T.Color(paint);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    this.parts.push(g);
  }

  oval(paint: number, point: Point, x: number, y: number, z: number) {
    this.add(new T.SphereGeometry(1, 12, 9).scale(x, y, z), paint, point);
  }

  tapered(paint: number, a: Point, b: Point, from: number, to = from) {
    const v = new T.Vector3(...a);
    const d = new T.Vector3(...b).sub(v);
    const shape = new T.CylinderGeometry(to, from, d.length(), 12);
    const mid = v.addScaledVector(d, .5);
    shape.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()));
    this.add(shape, paint, [mid.x, mid.y, mid.z]);
  }

  finish() {
    return mergeGeometries(this.parts);
  }
}

export function football() {
  const b = new Sculpt();
  b.oval(0xb34916, [0, 0, 0], .223, .133, .133);
  for (const s of [-1, 1]) b.tapered(ivory, [s * .128, 0, 0], [s * .15, 0, 0], .112, .1);
  for (let i = -2; i <= 2; i++) b.tapered(ivory, [i * .032, .127, -.032], [i * .032, .127, .032], .01);
  return b.finish();
}
