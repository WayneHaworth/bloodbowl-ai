import * as T from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { FormatConfig } from '../../engine/index.ts';

// Cast metal bookends with inset orange glass, just beyond the play area.
export function props(f: FormatConfig, printed = false) {
  const group = new T.Group();
  const bronze = new T.MeshStandardMaterial({ color: 0xba894d, metalness: .76, roughness: .35 });
  const iron = new T.MeshStandardMaterial({ color: 0x332d2a, metalness: .69, roughness: .44 });
  const amber = new T.MeshStandardMaterial({ color: 0xffb644, emissive: 0xff6815, emissiveIntensity: 5.5 });
  const lamp = new T.Group();
  function barrel(bottom: number, top: number, y: number, h: number, paint: T.Material) {
    const mesh = new T.Mesh(new T.CylinderGeometry(top, bottom, h, 8), paint);
    mesh.position.y = y;
    mesh.castShadow = true;
    lamp.add(mesh);
  }
  barrel(.56, .48, -.53, .16, iron);
  barrel(.48, .48, -.41, .08, bronze);
  barrel(.47, .34, -.15, .48, iron);
  barrel(.39, .39, .11, .11, bronze);
  barrel(.34, .34, .21, .13, iron);
  barrel(.28, .28, .69, .85, amber);
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const bar = new T.Mesh(new T.CylinderGeometry(.035, .046, .88, 6), iron);
    bar.position.set(.29 * Math.cos(angle), .69, .29 * Math.sin(angle));
    lamp.add(bar);
  }
  for (const y of [.38, .69, 1]) barrel(.313, .313, y, .044, bronze);
  barrel(.38, .39, 1.15, .1, bronze);
  barrel(.43, .13, 1.33, .29, iron);
  barrel(.1, .01, 1.6, .3, bronze);
  const light = new T.PointLight(0xff7929, 4.4, 5, 2);
  light.position.y = .68;
  lamp.add(light);
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const copy = lamp.clone();
      copy.position.set(x * (f.length / 2 + (printed ? 1.27 : .94)), 0, z * (f.width / 2 + (printed ? 2.18 : .87)));
      group.add(copy);
    }
  }

  if (printed) return group;

  // Spare dice on the wood are decorative. They never represent a game roll.
  const bone = new T.MeshStandardMaterial({ color: 0xfbe0b6, roughness: .39 });
  const pips = new T.CylinderGeometry(.054, .054, .012, 14);
  const faces = [[4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
  for (const side of [-1, 1]) {
    const resin = new T.MeshStandardMaterial({ color: side === 1 ? 0x1760a6 : 0x9b2b16, roughness: .29 });
    for (let i = 0; i < 2; i++) {
      const die = new T.Mesh(new RoundedBoxGeometry(.74, .74, .74, 3, .092), i ? bone : resin);
      die.castShadow = die.receiveShadow = true;
      const normals = [[0, 1, 0], [0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 0, -1], [0, -1, 0]];
      normals.forEach((axis, n) => {
        const face = new T.Group();
        face.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3().fromArray(axis));
        for (const pip of faces[n]!) {
          const dot = new T.Mesh(pips, i ? iron : bone);
          dot.position.set((pip % 3 - 1) * .191, .368, (Math.floor(pip / 3) - 1) * .191);
          face.add(dot);
        }
        die.add(face);
      });
      die.position.set(side * (1.7 + i * 1.01), -.24, side * (f.width / 2 + 1.56 + i * .28));
      die.rotation.order = 'YXZ';
      die.rotation.set(i ? Math.PI / 2 : Math.PI, side * (i ? -.47 : .21), 0);
      group.add(die);
    }
  }
  return group;
}
