import { sameSquare } from '../../engine/index.ts';
import type { BotFactory } from '../kit/types.ts';
import { kick, respond, setup } from './coach.ts';
import { plan, type Plan } from './plan.ts';
import { Pitch } from './routes.ts';

export const gptV1 = build(1);
export const gptV2 = build(2);
export const gptV3 = build(3);

function build(version: 1 | 2 | 3): BotFactory {
  return () => {
    let pitch: Pitch | undefined;
    let pick: Plan | undefined;
    return {
      name: 'gpt_v' + version,
      explain: () => pick?.why ?? 'Set up for the drive',
      decide(v, legal) {
        if (v.prompt) return respond(v, legal, !!pick?.priority);
        if (v.phase === 'setup') {
          pick = undefined;
          return setup(v, legal);
        }
        if (v.phase === 'kickoff') return kick(v, legal);
        if (!v.activation) {
          pick = plan(v, legal, (pitch ??= new Pitch(v.format)), version);
          return pick.start;
        }
        const end = legal.find((a) => a.type === 'endActivation') ?? legal[0]!;
        if (!pick || pick.start.type !== 'activate' || pick.start.playerId !== v.activation.playerId) return end;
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
  };
}
