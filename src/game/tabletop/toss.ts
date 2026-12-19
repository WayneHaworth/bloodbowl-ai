import { Body, Box, Cylinder, Plane, Vec3, World } from 'cannon-es';
import { Quaternion, Vector3 } from 'three/webgpu';
import type { FormatConfig } from '../../engine/index.ts';

export type Point = { x: number; z: number };
export type Pose = { position: Vector3; rotation: Quaternion };
export const edge = .74;
const half = edge / 2;
const up = new Vector3(0, 1, 0);
const axes = [new Vector3(1, 0, 0), up, new Vector3(0, 0, 1)];
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

// Simulate unmarked cubes, then orient their artwork once for the entire
// throw. A cube's symmetry lets any recorded face finish on top without
// steering a moving die or changing its markings during the flight.
function mark(path: Pose[], yaw: number) {
  const end = path.at(-1)!;
  const localUp = up.clone().applyQuaternion(end.rotation.clone().invert());
  const axis = axes.reduce((a, b) => Math.abs(a.dot(localUp)) > Math.abs(b.dot(localUp)) ? a : b);
  const normal = axis.clone().multiplyScalar(Math.sign(axis.dot(localUp)));
  const offset = new Quaternion().setFromUnitVectors(up, normal);
  const front = new Vector3(0, 0, 1).applyQuaternion(offset).applyQuaternion(end.rotation);
  const quarter = Math.PI / 2;
  const turns = Math.round((yaw - Math.atan2(front.x, front.z)) / quarter);
  offset.multiply(new Quaternion().setFromAxisAngle(up, quarter * turns));
  for (const pose of path) pose.rotation.multiply(offset);
  // Remove sub-millimetre solver jitter from the resting pose.
  const top = up.clone().applyQuaternion(end.rotation);
  end.rotation.premultiply(new Quaternion().setFromUnitVectors(top, up));
  end.position.y = half;
}

export function toss(f: FormatConfig, origin: Point, occupied: Point[], count: number,
  yaw: number, flick: Point, variant: number, attempt = 0): Pose[][] {
  const xMax = f.length / 2, zMax = f.width / 2;
  const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  const near = { x: -right.z, z: right.x };
  const vx = right.x * flick.x + near.x * flick.z;
  const vz = right.z * flick.x + near.z * flick.z;
  // Prefer open turf just in front of the action, away from the touchline.
  const aim = { x: origin.x + near.x * 1.8, z: origin.z + near.z * 1.8 };
  const candidates: Point[] = [];
  for (let x = 1 - xMax; x <= xMax - 1; x += .5) {
    for (let z = 1 - zMax; z <= zMax - 1; z += .5) {
      const point = { x, z };
      if (occupied.every(p => distance(p, point) > 1.12)) candidates.push(point);
    }
  }
  const starts: Point[] = [];
  for (let i = 0; i < count; i++) {
    const offset = (i - (count - 1) / 2) * 1.34;
    const goal = { x: aim.x + right.x * offset, z: aim.z + right.z * offset };
    let best = Infinity;
    let start = goal;
    for (const p of candidates) {
      if (starts.some(s => distance(s, p) < 1.12)) continue;
      const cost = distance(goal, p) + Math.max(0, 2 - distance(origin, p));
      if (cost < best) { best = cost; start = p; }
    }
    starts.push(start);
  }

  const world = new World({ gravity: new Vec3(0, -64, 0) });
  world.defaultContactMaterial.friction = .48;
  world.defaultContactMaterial.restitution = .37;
  const floor = new Body({ shape: new Plane() });
  floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(floor);
  for (const sign of [-1, 1]) {
    world.addBody(new Body({ shape: new Box(new Vec3(.5, 3, zMax)), position: new Vec3(sign * (xMax + .5), 0, 0) }));
    world.addBody(new Body({ shape: new Box(new Vec3(xMax, 3, .5)), position: new Vec3(0, 0, sign * (zMax + .5)) }));
  }
  for (const p of occupied) {
    world.addBody(new Body({ shape: new Cylinder(.45, .45, 4, 10), position: new Vec3(p.x, 1, p.z) }));
  }

  const dice = starts.map((p, i) => {
    const phase = variant * .93 + i * 1.7;
    const body = new Body({
      mass: 1, shape: new Box(new Vec3(half, half, half)),
      position: new Vec3(p.x, 1.8 + i * .21, p.z),
      velocity: new Vec3(vx + .55 * Math.sin(phase), 1.8, vz + .55 * Math.cos(phase)),
      angularVelocity: new Vec3(16 + 6 * Math.cos(phase), 8 * Math.sin(phase), i % 2 ? -13 : 14),
      linearDamping: .43, angularDamping: .65,
    });
    body.quaternion.setFromEuler(phase, yaw, .7 * phase);
    if (attempt >= 3) {
      body.velocity.set(0, 0, 0);
      body.angularVelocity.set(0, 0, 0);
      body.quaternion.setFromEuler(0, yaw, 0);
    }
    world.addBody(body);
    return body;
  });
  const paths = dice.map((): Pose[] => []);
  for (let tick = 0; tick < 216; tick++) {
    world.step(1 / 120);
    dice.forEach((body, i) => {
      const p = body.position, q = body.quaternion;
      paths[i]!.push({ position: new Vector3(p.x, p.y, p.z), rotation: new Quaternion(q.x, q.y, q.z, q.w) });
    });
    if (tick > 72 && dice.every(d => d.velocity.length() < .06 && d.angularVelocity.length() < .09)) break;
  }
  // A cocked die between two bases has no readable top. Try a softer
  // trajectory before showing anything, ending with a flat drop if needed.
  if (attempt < 3 && dice.some(d => Math.abs(d.position.y - half) > .009)) {
    return toss(f, origin, occupied, count, yaw, { x: flick.x * .35, z: flick.z * .35 }, variant + 1, attempt + 1);
  }
  paths.forEach(path => mark(path, yaw));
  return paths;
}
