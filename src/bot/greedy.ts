// Baseline: a greedy rule-of-thumb bot. It looks one action ahead with fixed
// priorities and never plans a whole turn. It exists to give the real AI
// (Phases 3 to 5) something to beat, and to make the viewer worth watching.
//
// Turn priorities, safest first (the habit good players call risk ordering):
//   1. score if the carrier can walk in without dodging
//   2. safe moves: carrier forward, team-mates into support, no dodges
//   3. blocks where we choose from two or more dice
//   4. go for a loose ball
//   5. blitz the enemy carrier
//   6. end the turn

import {
  blockDiceCount,
  carrier,
  distance,
  effMa,
  hasSkill,
  isKickTarget,
  isScoringSquare,
  markersOf,
  onPitch,
  onPitchPlayers,
  other,
  player,
  sameSquare,
  sq,
  type Action,
  type BlockFace,
  type BotView,
  type Player,
  type Side,
  type Square,
} from '../engine/index.ts';
import { firstStep, key, reachable, safeReach } from './paths.ts';
import type { Bot, BotFactory } from './types.ts';

interface Plan {
  playerId: string;
  dest: Square;
  dodgeFirst: boolean;
}

export const greedyBot: BotFactory = (): Bot => {
  let plan: Plan | null = null;
  return {
    name: 'greedy',
    decide(view, legal): Action {
      const has = (pred: (a: Action) => boolean): Action | undefined => legal.find(pred);
      if (view.prompt) return answerPrompt(view, legal);
      const auto = has((a) => a.type === 'setupAuto');
      if (auto) return auto;
      if (view.phase === 'kickoff') return chooseKick(view, legal);

      const act = view.activation;
      if (act) {
        if (act.kind === 'blitz') {
          const hit = has((a) => a.type === 'blitzBlock');
          if (hit) return hit;
        }
        const me = player(view, act.playerId);
        if (plan && plan.playerId === me.id && me.pos && me.stance === 'standing') {
          if (!sameSquare(me.pos, plan.dest)) {
            const budget = act.maLeft + act.rushesLeft;
            const step = firstStep(safeReach(view, me.side, me.pos, budget, plan.dodgeFirst), plan.dest);
            const move = step && has((a) => a.type === 'moveTo' && sameSquare(a.square, step));
            if (move) {
              plan.dodgeFirst = false;
              return move;
            }
          }
        }
        plan = null;
        return has((a) => a.type === 'endActivation') ?? legal[0]!;
      }

      const next = chooseActivation(view, legal);
      if (next) {
        plan = next.plan;
        return next.action;
      }
      plan = null;
      return has((a) => a.type === 'endTurn') ?? legal[0]!;
    },
  };
};

// ---------------------------------------------------------------------------
// Choosing what to do next

const forward = (side: Side): number => (side === 'home' ? 1 : -1);

function chooseActivation(view: BotView, legal: readonly Action[]): { action: Action; plan: Plan | null } | null {
  const side = view.active;
  const f = view.format;
  const activation = (playerId: string, kind: string, target?: string): Action | undefined =>
    legal.find((a) => a.type === 'activate' && a.playerId === playerId && a.kind === kind && (target === undefined || a.target === target));
  const mine = onPitchPlayers(view, side).filter((p) => !p.activated && p.stance === 'standing' && p.pos);
  const enemies = onPitchPlayers(view, other(side)).filter((p) => p.pos);
  const c = carrier(view);
  const ball = view.ball.pos;

  // 1. Walk the ball in.
  if (c && c.side === side && !c.activated && c.pos && c.stance === 'standing') {
    const reach = safeReach(view, side, c.pos, effMa(c) + 2);
    const goal = reachable(reach).find((r) => isScoringSquare(f, side, r.square));
    const go = activation(c.id, 'move');
    if (goal && go) return { action: go, plan: { playerId: c.id, dest: goal.square, dodgeFirst: false } };
  }

  // 2. Safe moves. The carrier first, then support players.
  if (c && c.side === side && !c.activated && c.pos && c.stance === 'standing' && markersOf(view, side, c.pos).length === 0) {
    const dest = bestCarrierSquare(view, c, enemies);
    const go = activation(c.id, 'move');
    if (dest && go && !sameSquare(dest, c.pos)) return { action: go, plan: { playerId: c.id, dest, dodgeFirst: false } };
  }
  const picker = ball && !c ? closestTo(view, mine, ball) : null;
  for (const p of mine) {
    if (p.id === c?.id || p.id === picker?.id || markersOf(view, side, p.pos!).length > 0) continue;
    const target = supportTarget(view, p, c, ball);
    if (!target) continue;
    const reach = safeReach(view, side, p.pos!, effMa(p));
    let best: Square | null = null;
    let bestScore = distance(p.pos!, target);
    for (const r of reachable(reach)) {
      const d = distance(r.square, target);
      if (d < bestScore) {
        best = r.square;
        bestScore = d;
      }
    }
    const go = activation(p.id, 'move');
    if (best && go) return { action: go, plan: { playerId: p.id, dest: best, dodgeFirst: false } };
  }

  // 3. Blocks where we pick the die.
  let bestBlock: { action: Action; dice: number } | null = null;
  for (const p of mine) {
    if (p.id === c?.id) continue;
    for (const e of enemies) {
      const go = activation(p.id, 'block', e.id);
      if (!go) continue;
      const { dice, chooser } = blockDiceCount(view, p, e);
      if (chooser === side && dice >= 2 && (!bestBlock || dice > bestBlock.dice)) bestBlock = { action: go, dice };
    }
  }
  if (bestBlock) return { action: bestBlock.action, plan: null };

  // 4. Loose ball: send the closest player, using Secure the Ball when allowed.
  if (picker && ball) {
    const secure = activation(picker.id, 'secure');
    const go = secure ?? activation(picker.id, 'move');
    const reach = safeReach(view, side, picker.pos!, effMa(picker) + (secure ? 0 : 2), true);
    if (go && reach.dist.has(key(ball))) return { action: go, plan: { playerId: picker.id, dest: ball, dodgeFirst: true } };
  }

  // 5. Blitz the enemy carrier.
  if (c && c.side !== side && c.pos) {
    for (const p of mine) {
      const go = activation(p.id, 'blitz', c.id);
      if (!go) continue;
      const reach = safeReach(view, side, p.pos!, effMa(p) + 1);
      const spot = reachable(reach).find((r) => distance(r.square, c.pos!) === 1);
      if (spot || distance(p.pos!, c.pos) === 1) {
        return { action: go, plan: { playerId: p.id, dest: spot?.square ?? p.pos!, dodgeFirst: false } };
      }
    }
  }
  return null;
}

/** Where a team-mate should head: around our carrier, onto theirs, or to the ball. */
function supportTarget(view: BotView, p: Player, c: Player | undefined, ball: Square | null): Square | null {
  const f = view.format;
  if (c && c.pos) {
    if (c.side !== p.side) return c.pos;
    // A loose cage: diagonals in front of and behind the carrier, by player index.
    const corners = [
      sq(c.pos.x + 1, c.pos.y - 1),
      sq(c.pos.x + 1, c.pos.y + 1),
      sq(c.pos.x - 1, c.pos.y - 1),
      sq(c.pos.x - 1, c.pos.y + 1),
      sq(c.pos.x + 2 * forward(p.side), c.pos.y),
    ].filter((s) => onPitch(f, s));
    const index = Number(p.id.slice(1)) % corners.length;
    return corners[index] ?? c.pos;
  }
  return ball;
}

/** Carrier: as far forward as is safe, away from enemies. */
function bestCarrierSquare(view: BotView, c: Player, enemies: Player[]): Square | null {
  const reach = safeReach(view, c.side, c.pos!, effMa(c));
  let best: Square | null = null;
  let bestScore = -Infinity;
  for (const r of reachable(reach)) {
    const progress = r.square.x * forward(c.side);
    const marked = markersOf(view, c.side, r.square).length;
    const near = enemies.filter((e) => distance(e.pos!, r.square) <= 2).length;
    const score = progress - 4 * marked - 1.5 * near;
    if (score > bestScore) {
      best = r.square;
      bestScore = score;
    }
  }
  return best;
}

function closestTo(view: BotView, players: Player[], s: Square): Player | null {
  let best: Player | null = null;
  let bestDist = Infinity;
  for (const p of players) {
    const d = distance(p.pos!, s) + markersOf(view, p.side, p.pos!).length * 2;
    if (d < bestDist) {
      best = p;
      bestDist = d;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Kick-off and prompts

function chooseKick(view: BotView, legal: readonly Action[]): Action {
  const f = view.format;
  const receiver = other(view.kicking);
  const deepX = receiver === 'home' ? 2 : f.length - 3;
  const target = sq(deepX, Math.floor(f.width / 2));
  const exact = legal.find((a) => a.type === 'kick' && sameSquare(a.square, target));
  if (exact && isKickTarget(f, view.kicking, target)) return exact;
  return legal[0]!;
}

/** How good a block face is for the attacker, 0 (awful) to 5 (great). */
function faceValue(view: BotView, attackerId: string, targetId: string, face: BlockFace): number {
  const a = player(view, attackerId);
  const t = player(view, targetId);
  const aBlock = hasSkill(a, 'Block');
  const tBlock = hasSkill(t, 'Block');
  const carrying = view.ball.carrier === a.id;
  switch (face) {
    case 'defenderDown':
      return 5;
    case 'stumble':
      return hasSkill(t, 'Dodge') && !hasSkill(a, 'Tackle') ? 3 : 5;
    case 'push':
      return 3;
    case 'bothDown':
      if (aBlock && !tBlock) return 4.5;
      if (aBlock && tBlock) return 2.5;
      if (carrying) return 0;
      return tBlock ? 0.5 : 1.5;
    case 'attackerDown':
      return 0;
  }
}

function answerPrompt(view: BotView, legal: readonly Action[]): Action {
  const prompt = view.prompt!;
  const pick = (pred: (a: Action) => boolean): Action => legal.find(pred) ?? legal[0]!;
  switch (prompt.kind) {
    case 'reroll': {
      // Skill and Veteran re-rolls are free. Team re-rolls go on the ball.
      const free = prompt.options.find((o) => o !== 'team');
      if (free) return pick((a) => a.type === 'reroll' && a.source === free);
      const ballRoll = ['pickup', 'catch', 'pass', 'secure'].includes(prompt.roll) || view.ball.carrier === prompt.playerId;
      if (ballRoll && prompt.options.includes('team')) return pick((a) => a.type === 'reroll' && a.source === 'team');
      return pick((a) => a.type === 'reroll' && a.source === 'none');
    }
    case 'blockReroll': {
      const best = Math.max(...prompt.dice.map((d) => faceValue(view, prompt.attackerId, prompt.targetId, d)));
      const source = prompt.options.find((o) => o === 'veteran') ?? (best < 2 ? prompt.options[0] : undefined);
      return pick((a) => a.type === 'reroll' && a.source === (source ?? 'none'));
    }
    case 'blockDie': {
      const attacking = player(view, prompt.attackerId).side === prompt.side;
      let bestIndex = 0;
      let bestValue = attacking ? -Infinity : Infinity;
      prompt.dice.forEach((d, i) => {
        const v = faceValue(view, prompt.attackerId, prompt.targetId, d);
        if (attacking ? v > bestValue : v < bestValue) {
          bestValue = v;
          bestIndex = i;
        }
      });
      return pick((a) => a.type === 'blockDie' && a.index === bestIndex);
    }
    case 'push': {
      // Into the crowd if possible, otherwise towards the nearest sideline.
      const f = view.format;
      const edge = (s: Square): number => (onPitch(f, s) ? Math.min(s.y, f.width - 1 - s.y) : -1);
      const best = [...prompt.squares].sort((a, b) => edge(a) - edge(b))[0]!;
      return pick((a) => a.type === 'push' && sameSquare(a.square, best));
    }
    case 'followUp': {
      const follow = view.ball.carrier !== prompt.playerId;
      return pick((a) => a.type === 'followUp' && a.follow === follow);
    }
    case 'touchback': {
      // Give the ball to the player furthest from any enemy.
      const enemies = onPitchPlayers(view, other(prompt.side));
      const safety = (id: string): number => {
        const p = player(view, id);
        return Math.min(99, ...enemies.map((e) => distance(e.pos!, p.pos!)));
      };
      const best = [...prompt.playerIds].sort((a, b) => safety(b) - safety(a))[0];
      return best ? pick((a) => a.type === 'touchbackGive' && a.playerId === best) : legal[0]!;
    }
  }
}
