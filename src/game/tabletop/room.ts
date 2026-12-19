import * as T from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { FormatConfig } from '../../engine/index.ts';
import hall from './hall.webp';
import oak from './oak.webp';

// The original Foundry hall and oak canvases are baked as WebP. Keep the
// distant hall out of the reflection map so metal can catch bright windows.
export async function room(renderer: T.WebGPURenderer, canvas: HTMLCanvasElement, scene: T.Scene) {
  canvas.style.background = `radial-gradient(ellipse at 30% 0%, #f8dfbb40, #7595b519 65%, #0b142417), url("${hall}") center top / cover`;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .96;
  const studio = new T.Scene();
  studio.background = new T.Color().setRGB(.045, .056, .082);
  const panel = (x: number, y: number, z: number, w: number, h: number, r: number, g: number, b: number) => {
    const light = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({
      color: new T.Color().setRGB(r, g, b), side: T.DoubleSide, toneMapped: false,
    }));
    light.position.set(x, y, z);
    light.lookAt(0, 0, 0);
    studio.add(light);
  };
  panel(0, -6, 0, 90, 90, .11, .072, .053);
  panel(-5, 7, 3, 6.7, 4.1, 5.8, 5.35, 4.68);
  panel(2, 5, -6, 7.9, 1.25, 4.4, 5.7, 8.9);
  panel(6, 1, 1, 1.5, 5.1, 1.5, 1.93, 2.4);
  panel(-6, 1, -2, .52, 5.2, 4.05, 1.64, .58);
  panel(1, 2, 7, 5, 3, .65, .67, .71);
  const pm = new T.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(studio, .024, .1, 100, { size: 128 }).texture;
  scene.environmentIntensity = .68;
  pm.dispose();
  studio.traverse(o => {
    if (o instanceof T.Mesh) {
      o.geometry.dispose();
      o.material.dispose();
    }
  });
  const map = await new T.TextureLoader().loadAsync(oak);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.repeat.set(3, 1);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

export function furniture(f: FormatConfig, oak: T.Texture) {
  const group = new T.Group();
  const width = f.length + 4, depth = f.width + 6;
  const wood = new T.MeshStandardMaterial({ map: oak, bumpMap: oak, bumpScale: .028, roughness: .62 });
  const dark = new T.MeshStandardMaterial({ color: 0x291f1b, roughness: .53 });
  const metal = new T.MeshStandardMaterial({ color: 0xb58953, metalness: .68, roughness: .44 });
  function box(w: number, h: number, d: number, y: number, r: number, material: T.Material) {
    const m = new T.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), material);
    m.position.y = y;
    m.receiveShadow = true;
    group.add(m);
    return m;
  }
  box(width, .84, depth, -1.07, .15, dark);
  box(width - .08, .15, depth - .08, -.685, .07, wood);
  box(width + .01, .045, depth + .01, -.89, .02, metal);
  for (const side of [-1, 1]) {
    box(.032, .012, depth - .84, -.61, .004, metal).position.x = side * (width / 2 - .42);
    box(width - .84, .012, .032, -.61, .004, metal).position.z = side * (depth / 2 - .42);
    for (const end of [-1, 1]) {
      const pin = new T.Mesh(new T.CylinderGeometry(.11, .14, .025, 20), metal);
      pin.position.set(side * (width / 2 - .42), -.605, end * (depth / 2 - .42));
      group.add(pin);
    }
  }
  return group;
}
