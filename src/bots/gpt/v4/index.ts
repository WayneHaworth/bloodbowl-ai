import { recover } from './finish.ts';
import { sameSquare } from '../../../engine/index.ts';
import type { Bot, BotFactory } from '../../kit/types.ts';
import { kick, respond, setup } from '../coach.ts';
import { plan, type Plan } from './plan.ts';
import { Pitch } from '../routes.ts';

export const gptV4: BotFactory = () => coach('gpt_v4', false);
export const gptV5: BotFactory = () => coach('gpt_v5', true);
export const gptV6: BotFactory = () => coach('gpt_v6', true, true);

function coach(name: string, support: boolean, combinations = false): Bot {
  let pitch: Pitch | undefined;
  let pick: Plan | undefined;
  let afterHit = false;
  return {
    name,
    explain: () => pick?.why ?? 'Set up for the drive',
    decide(v, legal) {
      if (v.prompt && pick?.push && v.active === v.prompt.side) {
        const { id, square } = pick.push;
        if (v.prompt.kind === 'push' && v.prompt.playerId === id) {
          const shove = legal.find((a) => a.type === 'push' && sameSquare(a.square, square));
          if (shove) return shove;
        }
        if (v.prompt.kind === 'followUp') {
          const hold = legal.find((a) => a.type === 'followUp' && !a.follow);
          if (hold) return hold;
        }
      }
      if (v.prompt) return respond(v, legal, !!pick?.priority);
      if (v.phase === 'setup') {
        pick = undefined;
        return setup(v, legal);
      }
      if (v.phase === 'kickoff') return kick(v, legal);
      if (!v.activation) {
        afterHit = false;
        pick = plan(v, legal, (pitch ??= new Pitch(v.format)), support, combinations);
        return pick.start;
      }
      const end = legal.find((a) => a.type === 'endActivation') ?? legal[0]!;
      if (!pick || pick.start.type !== 'activate' || pick.start.playerId !== v.activation.playerId) return end;
      if (v.activation.blocked && !afterHit && pitch) {
        afterHit = true;
        pick.moves = recover(v, pitch);
        if (pick.moves.length) {
          pick.why = 'Recover the ball after the blitz';
          pick.priority = true;
        }
      }
      const next = pick.moves.shift();
      if (next) return legal.find((a) => a.type === 'moveTo' && sameSquare(a.square, next)) ?? end;
      const f = pick.finish;
      pick.finish = undefined;
      return (
        legal.find(
          (a) =>
            (a.type === 'blitzBlock' && f?.type === a.type) ||
            (a.type === 'pass' && f?.type === a.type && sameSquare(a.square, f.square)) ||
            (a.type === 'handoff' && f?.type === a.type && a.targetId === f.targetId),
        ) ?? end
      );
    },
  };
}
