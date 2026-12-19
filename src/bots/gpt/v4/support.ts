import { distance, sameSquare, type BotView, type Player, type Square } from '../../../engine/index.ts';
import { hitChance, type Route } from '../routes.ts';

// Test the whole approach, including the movement cost of the block.
// A helper who steps into the attacker's path can spoil the blitz.
export function canHitAfterAssist(
  view: BotView,
  routes: ReadonlyMap<Player, Route[]>,
  helper: Player,
  square: Square,
  target: Square,
): boolean {
  for (const [p, paths] of routes) {
    if (p === helper) continue;
    if (p.stance === 'standing' && distance(p.pos!, target) === 1) return true;
    if (view.teams[p.side].blitzUsed) continue;
    for (const r of paths) {
      if (r.chance !== 1 || distance(r.at, target) !== 1 || hitChance(view, p, r) !== 1) continue;
      let step: Route | null = r;
      while (step && !sameSquare(step.at, square)) step = step.prev;
      if (!step) return true;
    }
  }
  return false;
}
