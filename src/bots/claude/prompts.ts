// Answers to the engine's questions (re-rolls, block dice, pushes, follow-ups,
// touchbacks) and the kick-off aim, shared by the baseline bots. Moved here
// unchanged from the greedy bot so that bot keeps playing exactly as before.

import {
  distance,
  hasSkill,
  isKickTarget,
  onPitch,
  onPitchPlayers,
  other,
  player,
  sameSquare,
  sq,
  type Action,
  type BlockFace,
  type BotView,
  type Square,
} from '../../engine/index.ts';


export function chooseKick(view: BotView, legal: readonly Action[]): Action {
  const f = view.format;
  const receiver = other(view.kicking);
  const deepX = receiver === 'home' ? 2 : f.length - 3;
  const target = sq(deepX, Math.floor(f.width / 2));
  const exact = legal.find((a) => a.type === 'kick' && sameSquare(a.square, target));
  if (exact && isKickTarget(f, view.kicking, target)) return exact;
  return legal[0]!;
}

/** How good a block face is for the attacker, 0 (awful) to 5 (great). */
export function faceValue(view: BotView, attackerId: string, targetId: string, face: BlockFace): number {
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

export function answerPrompt(view: BotView, legal: readonly Action[]): Action {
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
