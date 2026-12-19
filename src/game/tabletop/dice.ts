import * as T from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BLOCK_FACES, type Side } from '../../engine/index.ts';
import { faceName } from '../log.ts';
import { edge, type Pose } from './toss.ts';

const symbols: Record<string, string> = {
  push: 'M3 6h9V2l10 10-10 10v-4H3l5-6z',
  attackerDown: 'M4 15V7Q12-3 20 7v8l-4 1v5H8v-5z M7 9v4h4v-2z M17 9l-4 2v2h4z',
  bothDown: 'M1 3h9v9h3L6 21l-6-9h3V3z M14 3h7v9h3l-6 9-6-9h3V3z',
  stumble: 'M3 3h15l-7 7h10L6 23l5-10H2l6-7z',
  defenderDown: 'M12 0l3 7 7-4-3 7 5 3-7 2 2 8-7-5-6 5 1-8-7-2 6-3-4-7 7 4z',
};
const pips = ['', '4', '08', '048', '0268', '02468', '023568'];

type Face = number | string;

// Material groups on RoundedBoxGeometry run +X, -X, +Y, -Y, +Z, -Z.
// Keep opposite faces paired when orienting a die for its recorded roll.
export function facesFor(face: Face) {
  const values: readonly Face[] = typeof face === 'number' ? [1, 6, 2, 5, 3, 4] : BLOCK_FACES;
  const index = values.indexOf(face);
  const order = [0, 1, 2, 3, 4, 5];
  if (index < 2) order.splice(0, 4, 3, 2, 0, 1);
  if (index >= 4) order.splice(2, 4, 4, 5, 3, 2);
  if (index % 2) order.splice(2, 4, order[3]!, order[2]!, order[5]!, order[4]!);
  return order.map(i => values[i]!);
}

function stamp(g: CanvasRenderingContext2D, value: Face) {
  if (typeof value === 'string') {
    g.fill(new Path2D(symbols[value]), 'evenodd');
    return;
  }
  for (const n of pips[value]!) {
    g.beginPath();
    g.arc(5 + Number(n) % 3 * 7, 5 + Math.floor(Number(n) / 3) * 7, 2.45, 0, Math.PI * 2);
    g.fill();
  }
}

export function diceSet() {
  const shape = new RoundedBoxGeometry(edge, edge, edge, 3, .079);
  const cache = new Map<string, T.MeshStandardMaterial>();
  function paint(value: Face, side: Side, top: boolean) {
    const key = side + value + top;
    const old = cache.get(key);
    if (old) return old;
    const c = document.createElement('canvas');
    c.width = c.height = 192;
    const g = c.getContext('2d')!;
    g.fillStyle = side === 'home' ? '#1555b3' : '#b12519';
    g.fillRect(0, 0, 192, 192);
    if (top) {
      g.beginPath();
      g.roundRect(13, 13, 166, 166, 22);
      g.fillStyle = '#e7ca86';
      g.strokeStyle = '#f7b642';
      g.lineWidth = 7;
      g.fill();
      g.stroke();
    }
    g.translate(36, 36);
    g.scale(5, 5);
    g.fillStyle = top ? '#190f0b' : '#fff3d873';
    stamp(g, value);
    const map = new T.CanvasTexture(c);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    const material = new T.MeshStandardMaterial({
      map, roughness: .36, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: top ? .19 : .04,
    });
    cache.set(key, material);
    return material;
  }

  function make(value: Face, side: Side, path: Pose[], caption: string) {
    const mesh = new T.Mesh(shape, facesFor(value).map(f => paint(f, side, false)));
    mesh.castShadow = mesh.receiveShadow = true;
    const label = document.createElement('button');
    label.type = 'button';
    label.disabled = true;
    const icon = document.createElement('canvas');
    icon.width = icon.height = 72;
    const g = icon.getContext('2d')!;
    g.scale(2, 2);
    g.translate(6, 6);
    g.fillStyle = '#251805';
    stamp(g, value);
    label.append(icon, typeof value === 'string' ? faceName(value) : caption.split(' · ')[0] + ' ' + value);
    const top = paint(value, side, true);
    function sample(t: number) {
      const frame = t * (path.length - 1);
      const first = path[Math.floor(frame)]!, second = path[Math.ceil(frame)]!;
      mesh.position.lerpVectors(first.position, second.position, frame % 1);
      mesh.position.y += .006;
      mesh.quaternion.slerpQuaternions(first.rotation, second.rotation, frame % 1);
      if (t === 1) mesh.material[2] = top;
    }
    return { mesh, label, sample };
  }
  return { make };
}