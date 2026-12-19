import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Player } from '../../engine/index.ts';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import rifleman from './models/rifleman.glb?url';
import sergeant from './models/sergeant.glb?url';
import runner from './models/hook-runner.glb?url';
import foreman from './models/foreman.glb?url';

// Foundry stand-ins. Both sets have a 32 mm base and face local +Z.
// Geometry and textures are shared between players and across replays.
export async function loadPieces() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const assets = await Promise.all([rifleman, sergeant, runner, foreman].map(async url => {
    const { scene } = await loader.loadAsync(url);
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
    return { geo, paint: mesh.material, used };
  }));
  return (p: Player, spent: boolean) => {
    const i = (p.keywords.includes('Orc') ? 2 : 0) + (p.keywords.includes('Blitzer') ? 1 : 0);
    const asset = assets[i]!;
    const mini = new T.Mesh(asset.geo, spent ? asset.used : asset.paint);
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
