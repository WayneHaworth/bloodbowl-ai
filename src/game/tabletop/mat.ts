import * as T from 'three/webgpu';
import { attribute, uv } from 'three/tsl';
import { edge } from './toss.ts';
import { D8_DIRECTIONS, passRange, type FormatConfig } from '../../engine/index.ts';
import { tray } from './coordinates.ts';

type Ink = CanvasRenderingContext2D;
const chalk = '#f7f1d7';
const binding = .21;
const margin = .54;
const rail = 2.15;

function line(g: Ink, x: number, y: number, X: number, Y: number) {
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(X, Y);
  g.stroke();
}

function lettering(g: Ink, value: string, x: number, y: number, width: number, height: number) {
  g.save();
  g.font = 'bold 100px Arial, sans-serif';
  const m = g.measureText(value);
  g.translate(x, y);
  g.scale(width / m.width, height / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent));
  g.fillText(value, -m.width / 2, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  g.restore();
}

// Ink for both sidelines. The opposite coach sees the same layout turned
// through half a turn. The plank illustration lines up with reserve slots.
function sideline(g: Ink, f: FormatConfig, random: () => number, home: boolean) {
  const w = f.length;
  const length = f.playersOnPitch + .24;
  const x = tray(f, true, true).x + w / 2 - length / 2;
  g.save();
  g.translate(x, .09);
  g.fillStyle = '#171b1c';
  g.fillRect(0, 0, length, 1.56);
  for (let plank = 0; plank < 5; plank++) {
    g.save();
    g.translate(.075, .085 + plank * .28);
    g.fillStyle = ['#614e42', '#7e6e5d', '#6b5b50', '#837263', '#615449'][plank]!;
    g.fillRect(0, 0, length - .15, .262);
    g.fillStyle = '#d6ba9888';
    g.fillRect(0, 0, length - .15, .019);
    for (let i = 0; i < 180; i++) {
      g.fillStyle = random() < .6 ? '#170f0e44' : '#e3c69244';
      g.fillRect(random() * (length - 1.2), random() * .25, random() + .03, random() * .024);
    }
    g.restore();
  }
  for (let i = 0; i <= 3; i++) {
    const at = .08 + i * (length - .16) / 3;
    g.fillStyle = '#211d1b';
    g.fillRect(at - .11, 0, .22, 1.56);
    g.fillStyle = '#393a35';
    g.fillRect(at - .07, 0, .14, 1.56);
    for (const y of [.16, 1.4]) {
      g.beginPath();
      g.arc(at, y, .04, 0, Math.PI * 2);
      g.fillStyle = '#b8a888';
      g.fill();
    }
  }
  g.strokeStyle = g.fillStyle = chalk;
  g.lineWidth = .042;
  for (let i = 0; i < 3; i++) {
    g.save();
    g.translate((i + .5) * length / 3, .78);
    g.globalAlpha = .82;
    g.beginPath();
    g.arc(0, 0, .52, 0, Math.PI * 2);
    g.stroke();
    if (i === 0) {
      g.beginPath();
      g.moveTo(0, -.41); g.lineTo(.32, -.27); g.lineTo(.26, .14);
      g.lineTo(0, .38); g.lineTo(-.26, .14); g.lineTo(-.32, -.27); g.closePath();
      g.fill();
    } else if (i === 1) {
      lettering(g, 'KO', 0, 0, .76, .45);
    } else {
      g.rotate(.7854);
      g.fillRect(-.4, -.1, .8, .2); g.fillRect(-.1, -.4, .2, .8);
    }
    g.restore();
  }
  g.restore();

  g.strokeStyle = g.fillStyle = chalk;
  g.lineWidth = .032;
  // Register boxes count out the configured turns and halves.
  const n = f.turnsPerHalf;
  const unit = Math.min(.84, w * .265 / n);
  const track = w - n * unit;
  const row = 1.21 / f.halves;
  for (let half = 0; half < f.halves; half++) {
    const y = .28 + half * row;
    g.strokeRect(track, y, unit * n, row);
    lettering(g, half ? 'II' : 'I', track - .31, y + row / 2, .21, row * .6);
    for (let i = 0; i < n; i++) {
      g.strokeRect(track + i * unit, y, unit, row);
      lettering(g, String(i + 1), track + (i + .5) * unit, y + row / 2, unit * .53, row * .72);
    }
  }
  const start = x + length + .45;
  const size = Math.min(.76, (track - start - .93) / 5);
  for (let i = 0; i < 2; i++) {
    g.fillStyle = i ? '#b95515' : '#154875';
    g.fillRect(start, .28 + i * .605, size, .605);
    g.fillStyle = chalk;
    for (let j = 0; j < 5; j++) {
      g.strokeRect(start + j * size, .28 + i * .605, size, .605);
      lettering(g, j ? String(j) : 'TD', start + (j + .5) * size, .58 + i * .605, size * (j ? .52 : .7), j ? .43 : .32);
    }
  }
  const gap = track - .58 - (start + 5 * size);
  const step = Math.min(.42, gap / 7);
  const sign = home ? 1 : -1;
  const centre = start + 5 * size + gap * .74;
  D8_DIRECTIONS.forEach(([x, y], i) => {
    lettering(g, String(i + 1), centre + sign * x * step, .9 + sign * y * step, step * .47, step * .64);
  });
  g.beginPath();
  g.arc(centre, .9, step * .22, 0, Math.PI * 2);
  g.stroke();
  const tones = { quick: '#fff1bd', short: '#dbc234', long: '#d87522', bomb: '#ae3a26' };
  const origin = { x: 0, y: 0 };
  let reach = 0;
  while (reach < Math.max(w, f.width) && passRange(origin, { x: reach, y: 0 })) reach++;
  const tile = step * 3 / reach;
  for (let x = 0; x < reach; x++) for (let y = 0; y < reach; y++) {
    const band = passRange(origin, { x, y });
    if (!band) continue;
    g.fillStyle = tones[band];
    g.fillRect(centre - gap * .28 - (x + 1) * tile, .9 - step * 1.5 + y * tile, tile * .87, tile * .87);
  }
}

function midfield(g: Ink, x: number, y: number) {
  g.save();
  g.translate(x, y);
  g.lineWidth = .048;
  g.globalAlpha = .89;
  g.beginPath();
  g.arc(0, 0, 1.38, 0, Math.PI * 2);
  g.stroke();
  g.rotate(.67);
  g.beginPath();
  g.moveTo(0, -1);
  g.bezierCurveTo(.68, -.65, .68, .65, 0, 1);
  g.bezierCurveTo(-.68, .65, -.68, -.65, 0, -1);
  g.stroke();
  line(g, 0, -.56, 0, .56);
  for (let i = -2; i <= 2; i++) line(g, -.14, .18 * i, .14, .18 * i);
  for (let i = 0; i < 2; i++) {
    g.rotate(Math.PI);
    g.beginPath();
    g.arc(0, 0, .96, -.74, .45);
    g.stroke();
    g.beginPath();
    g.moveTo(.89, .63); g.lineTo(.69, .32); g.lineTo(1.06, .46);
    g.fill();
  }
  g.restore();
}

// Render the illustration once per format. Scale noise at several frequencies
// to mimic mottled print, worn patches and the fine weave of a cloth top.
function print(f: FormatConfig) {
  const { length: w, width: h, endZoneDepth: end } = f;
  const W = w + 2 * margin, H = h + 2 * rail;
  const art = document.createElement('canvas');
  const scale = 120;
  art.width = Math.round(W * scale);
  art.height = Math.round(H * scale);
  const g = art.getContext('2d')!;
  let n = 157;
  const random = () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296);
  g.scale(scale, scale);
  g.save();
  g.beginPath();
  g.roundRect(0, 0, W, H, .54);
  g.clip();
  g.fillStyle = '#345222';
  g.fillRect(0, 0, W, H);
  g.translate(margin, rail);
  for (let i = 0; i < w * h * 3; i++) {
    const x = random() * W - margin, y = random() * H - rail;
    const r = .15 + random() * 1.19;
    const grd = g.createRadialGradient(x, y, .01, x, y, r);
    grd.addColorStop(0, ['#95843972', '#163e30b0', '#567530ab', '#756141a0', '#2d591eb0'][i % 5]!);
    grd.addColorStop(1, '#41632a00');
    g.fillStyle = grd;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < w * h; i++) {
    const x = random() * w, y = random() * h;
    for (let j = 0; j < 23; j++) {
      g.fillStyle = i % 3 ? '#ada14b1e' : '#a26b4c2f';
      g.beginPath();
      g.ellipse(x + (random() - .5) * .63, y + (random() - .5) * .44, random() * .17, random() * .14, random() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }
  for (const home of [true, false]) {
    g.save();
    g.translate(home ? end / 2 : w - end / 2, h / 2);
    g.rotate(home ? -Math.PI / 2 : Math.PI / 2);
    g.fillStyle = home ? '#0b456b' : '#b35206';
    g.fillRect(-h / 2, -end / 2, h, end);
    g.fillStyle = chalk;
    lettering(g, 'TOUCHDOWN', 0, 0, h * .84, end * .72);
    g.restore();
    g.save();
    g.translate(home ? 0 : w, home ? h : 0);
    if (!home) g.rotate(Math.PI);
    sideline(g, f, random, home);
    g.restore();
  }
  g.lineWidth = .032;
  g.fillStyle = g.strokeStyle = chalk;
  g.strokeRect(0, 0, w, h);
  for (const x of new Set([end, w - end, f.setupDepth, w - f.setupDepth])) line(g, x, 0, x, h);
  for (let x = end + 1; x < w - end; x++) {
    for (let y = 1; y < h; y++) {
      g.fillRect(x - .055, y - .012, .11, .024);
      g.fillRect(x - .012, y - .055, .024, .11);
    }
  }
  midfield(g, w / 2, h / 2);
  // Small iron access covers and rusty scuffs printed into the fabric.
  for (const sign of [-1, 1]) {
    g.save();
    g.translate(w / 2 + sign * (w / 2 - f.setupDepth + 1.5), h / 2 + sign * (h / 2 - f.wideZoneWidth - .5));
    g.fillStyle = '#35291ba0';
    g.fillRect(-.46, -.46, .92, .92);
    g.strokeStyle = '#a28a61aa';
    g.lineWidth = .023;
    g.strokeRect(-.4, -.4, .8, .8);
    g.beginPath(); g.arc(0, 0, .11, 0, Math.PI * 2); g.stroke();
    for (const i of [-.32, .32]) for (const j of [-.32, .32]) g.fillRect(i - .036, j - .036, .072, .072);
    g.restore();
    for (let i = 0; i < 3; i++) {
      g.save();
      g.translate(w / 2 + sign * (2 + random() * (w * .31)), random() * h);
      g.rotate(random() * Math.PI);
      for (let j = 0; j < 48; j++) {
        g.fillStyle = '#641d157a';
        g.beginPath();
        g.ellipse((random() - .5) * .27, (random() - .5) * .88, random() * .066, random() * .092, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }
  }
  g.translate(-margin, -rail);
  g.strokeStyle = '#151515';
  g.lineWidth = binding;
  g.beginPath();
  g.roundRect(binding / 2, binding / 2, W - binding, H - binding, .44);
  g.stroke();
  g.strokeStyle = '#656357';
  g.lineWidth = .135;
  g.setLineDash([.016, .026]);
  g.stroke();
  g.setLineDash([]);
  g.strokeStyle = '#181710';
  g.lineWidth = .023;
  g.beginPath();
  g.roundRect(binding, binding, W - 2 * binding, H - 2 * binding, .34);
  g.stroke();
  g.globalCompositeOperation = 'soft-light';
  for (const size of [7, 24, 120]) {
    const layer = document.createElement('canvas');
    layer.width = Math.round(W * size);
    layer.height = Math.round(H * size);
    const ctx = layer.getContext('2d')!;
    const grain = ctx.createImageData(layer.width, layer.height);
    const data = grain.data;
    for (let i = 0; i < data.length; i += 4) {
      const ink = random() * 255;
      data[i] = data[i + 1] = data[i + 2] = ink;
      data[i + 3] = size === 120 ? 148 : 80;
    }
    ctx.putImageData(grain, 0, 0);
    g.drawImage(layer, 0, 0, W, H);
  }
  g.globalCompositeOperation = 'source-over';
  for (let i = 0; i < W * H * 133; i++) {
    g.fillStyle = i % 4 ? '#221f1550' : '#faf0bb75';
    g.fillRect(random() * W, random() * H, .006 + random() * .019, .006 + random() * .018);
  }
  g.restore();
  const map = new T.CanvasTexture(art);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

export function printedMat(f: FormatConfig) {
  const w = f.length + 2 * margin, h = f.width + 2 * rail;
  const map = print(f);
  const group = new T.Group();
  const cloth = new T.MeshStandardMaterial({ map, roughness: .96, alphaTest: .5 });
  const top = new T.Mesh(new T.PlaneGeometry(w, h), cloth);
  top.rotation.x = -Math.PI / 2;
  top.receiveShadow = true;
  group.add(top);
  const shape = new T.Shape();
  const r = .54;
  for (let i = 0; i < 4; i++) {
    shape.absarc((i === 0 || i === 3 ? 1 : -1) * (w / 2 - r),
      (i < 2 ? 1 : -1) * (h / 2 - r), r, i * Math.PI / 2, (i + 1) * Math.PI / 2, false);
  }
  const rubber = new T.Mesh(new T.ExtrudeGeometry(shape, { depth: .095, bevelEnabled: false }),
    new T.MeshStandardMaterial({ color: 0x17171b, roughness: .87 }));
  rubber.rotation.x = -Math.PI / 2;
  rubber.position.y = -.099;
  rubber.castShadow = true;
  group.add(rubber);
  // The flat print needs a small contact penumbra at the foot of each
  // object. Fade it with lift height, independently of the key light.
  const foot = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const amount = new T.InstancedBufferAttribute(new Float32Array(2 * f.playersOnPitch + 8), 1);
  foot.setAttribute('strength', amount);
  const shade = new T.MeshBasicNodeMaterial({ color: 0x0b0704, transparent: true, depthWrite: false });
  shade.opacityNode = uv().sub(.5).length().smoothstep(.16, .5).oneMinus().mul(attribute('strength', 'float'));
  const shadows = new T.InstancedMesh(foot, shade, amount.count);
  shadows.frustumCulled = false;
  group.add(shadows);
  const matrix = new T.Matrix4();
  function ground(figures: T.Group, ball: T.Object3D, dice: T.Group, contact: number) {
    shadows.count = 0;
    function add(obj: T.Object3D, diameter: number, centreHeight: number) {
      const { x, y, z } = obj.position;
      const lift = Math.max(0, y - centreHeight);
      if (lift >= .85 || shadows.count >= amount.count) return;
      const span = diameter + lift * .55;
      matrix.makeScale(span, 1, span).setPosition(x, .002, z);
      amount.setX(shadows.count, contact / 100 * (1 - lift / .85) ** 2);
      shadows.setMatrixAt(shadows.count++, matrix);
    }
    for (const piece of figures.children) add(piece, 1.45, 0);
    if (ball.visible) add(ball, .72, .16);
    for (const die of dice.children) add(die, 1.52, edge / 2);
    amount.needsUpdate = shadows.instanceMatrix.needsUpdate = true;
  }
  return { group, map, ground };
}
