import * as T from 'three/webgpu';

type Travel = { from: T.Vector3; to: T.Vector3; start: number; duration: number; height: number; tilt: number };

// Keep visual motion separate from square ownership. A drop ends wherever
// the referee actually placed the player, including interrupted routes.
export function movement(figures: T.Group) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const trips = new Map<string, Travel>();
  let held: { id: string; start: number; target: T.Vector3 } | undefined;
  const find = (id: string) => figures.children.find(obj => obj.name === id);

  function lift(id: string) {
    const piece = find(id);
    if (!piece) return;
    trips.delete(id);
    held = { id, start: performance.now(), target: piece.position.clone() };
  }

  function carry(point: T.Vector3) {
    if (held) held.target.copy(point);
  }

  function place(piece: T.Object3D, to: T.Vector3, drop = false) {
    const from = piece.position.clone();
    const distance = from.distanceTo(to);
    if (!drop && distance < .001) return;
    const duration = drop ? Math.min(340, 155 + distance * 32) : Math.min(410, 210 + distance * 42);
    trips.set(piece.name, {
      from, to, start: performance.now(), duration, tilt: piece.rotation.z,
      height: drop ? .025 : Math.min(1.4, .43 + distance * .16),
    });
  }

  function release() {
    if (!held) return;
    const piece = find(held.id);
    if (piece) place(piece, piece.userData.rest, true);
    held = undefined;
  }

  function tick(now: number) {
    let busy = false;
    for (const piece of figures.children) {
      if (held?.id === piece.name) {
        const t = reduce.matches ? 1 : T.MathUtils.clamp((now - held.start) / 135, 0, 1);
        piece.position.copy(held.target);
        piece.position.y = reduce.matches ? .12 : .62 * (1 - (1 - t) ** 3);
        piece.rotation.z = reduce.matches ? 0 : .09 * t;
        busy ||= t < 1;
        continue;
      }
      const trip = trips.get(piece.name);
      if (!trip) continue;
      const t = reduce.matches ? 1 : T.MathUtils.clamp((now - trip.start) / trip.duration, 0, 1);
      if (t === 1) {
        piece.position.copy(trip.to);
        piece.rotation.z = 0;
        trips.delete(piece.name);
        continue;
      }
      const arc = Math.sin(t * Math.PI);
      piece.position.lerpVectors(trip.from, trip.to, T.MathUtils.smoothstep(t, .1, .9));
      piece.position.y = trip.from.y * (1 - t * t) + arc * trip.height;
      piece.rotation.z = trip.tilt * (1 - t) + arc * .078;
      busy = true;
    }
    return busy;
  }

  return { lift, carry, release, place, tick, holding: () => !!held, clear: () => trips.clear() };
}
