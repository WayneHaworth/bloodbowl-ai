// Scenario tests for individual rules, using scripted dice.

import { describe, expect, it } from 'vitest';
import { ScriptedDice, apply, blockRolls, legalActions, player, sq, type Action, type GameState } from './index.ts';
import { scenario } from './scenario.ts';

/** Apply a sequence of actions with one scripted dice queue; returns the final state and all events. */
function play(state: GameState, actions: Action[], rolls: number[] = []) {
  const dice = new ScriptedDice(rolls);
  const events = [];
  for (const a of actions) {
    const r = apply(state, a, dice);
    state = r.state;
    events.push(...r.events);
  }
  return { state, events, unusedRolls: dice.remaining };
}

const at = (state: GameState, id: string) => player(state, id).pos;

describe('movement', () => {
  it('scores a touchdown by walking into the end zone, then restarts the drive', () => {
    // Human Catcher (h3) carries the ball one square from the away end zone (x = 19).
    const s = scenario({ home: [{ id: 'h3', x: 18, y: 5 }], away: [{ id: 'a4', x: 10, y: 5 }], ball: { carrier: 'h3' } });
    const r = play(s, [
      { type: 'activate', playerId: 'h3', kind: 'move' },
      { type: 'moveTo', square: sq(19, 5) },
    ]);
    expect(r.state.teams.home.score).toBe(1);
    expect(r.events.some((e) => e.type === 'touchdown')).toBe(true);
    // Scorer kicks the next drive; setup starts with the kicking team.
    expect(r.state.phase).toBe('setup');
    expect(r.state.kicking).toBe('home');
    expect(r.state.setupSide).toBe('home');
  });

  it('dodging out of a tackle zone rolls Agility with -1 per marker on the destination', () => {
    // h5 (Lineman, AG 3+) at (5,5), marked by a4 at (6,5). Dodge to (4,4): not marked there.
    const s = scenario({ home: [{ id: 'h5', x: 5, y: 5 }], away: [{ id: 'a4', x: 6, y: 5 }] });
    const ok = play(s, [{ type: 'activate', playerId: 'h5', kind: 'move' }, { type: 'moveTo', square: sq(4, 4) }], [3]);
    expect(at(ok.state, 'h5')).toEqual(sq(4, 4));
    expect(player(ok.state, 'h5').stance).toBe('standing');

    // Dodge to (5,4): still marked by a4 there, so a 3 becomes 2 and fails. Armour roll 2+2 holds.
    const bad = play(s, [{ type: 'activate', playerId: 'h5', kind: 'move' }, { type: 'moveTo', square: sq(5, 4) }], [3, 2, 2]);
    expect(player(bad.state, 'h5').stance).toBe('prone');
    expect(bad.events.some((e) => e.type === 'turnover')).toBe(true);
    expect(bad.state.active).toBe('away');
  });

  it('Dodge skill offers a re-roll once per turn', () => {
    const s = scenario({ home: [{ id: 'h3', x: 5, y: 5 }], away: [{ id: 'a4', x: 6, y: 5 }] }); // h3 has Catch, Dodge
    let r = play(s, [{ type: 'activate', playerId: 'h3', kind: 'move' }, { type: 'moveTo', square: sq(5, 4) }], [1]);
    expect(r.state.prompt?.kind).toBe('reroll');
    expect(legalActions(r.state)).toContainEqual({ type: 'reroll', source: 'skill' });
    r = play(r.state, [{ type: 'reroll', source: 'skill' }], [4]);
    expect(at(r.state, 'h3')).toEqual(sq(5, 4));
    expect(player(r.state, 'h3').dodgeSkillUsed).toBe(true);
  });

  it('rushing: two extra squares on 2+, a 1 falls over', () => {
    const s = scenario({ home: [{ id: 'h5', x: 2, y: 5, ma: 1 }], away: [{ id: 'a4', x: 15, y: 5 }] });
    const r = play(
      s,
      [
        { type: 'activate', playerId: 'h5', kind: 'move' },
        { type: 'moveTo', square: sq(3, 5) },
        { type: 'moveTo', square: sq(4, 5) },
        { type: 'moveTo', square: sq(5, 5) },
      ],
      [2, 2],
    );
    expect(at(r.state, 'h5')).toEqual(sq(5, 5));
    expect(legalActions(r.state).some((a) => a.type === 'moveTo')).toBe(false);
  });

  it('failed pick-up bounces the ball and is a turnover; Sure Hands offers a re-roll', () => {
    const s = scenario({ home: [{ id: 'h5', x: 5, y: 5 }, { id: 'h4', x: 5, y: 7 }], away: [{ id: 'a4', x: 15, y: 5 }], ball: { x: 6, y: 5 } });
    const r = play(s, [{ type: 'activate', playerId: 'h5', kind: 'move' }, { type: 'moveTo', square: sq(6, 5) }], [2, 5]);
    expect(r.events.some((e) => e.type === 'turnover')).toBe(true);
    expect(r.state.ball.pos).toEqual(sq(7, 5)); // bounced in direction 5 (right)

    const thrower = play(s, [{ type: 'activate', playerId: 'h4', kind: 'move' }, { type: 'moveTo', square: sq(6, 6) }, { type: 'moveTo', square: sq(6, 5) }], [2]);
    expect(thrower.state.prompt).toMatchObject({ kind: 'reroll', roll: 'pickup' });
  });
});

describe('blocking', () => {
  it('equal strength rolls one die; POW knocks the target down after a push', () => {
    const s = scenario({ home: [{ id: 'h5', x: 5, y: 5 }], away: [{ id: 'a4', x: 6, y: 5 }] });
    // One die: defenderDown (POW). Push options: only (7,5),(7,4),(7,6) all empty -> prompt.
    let r = play(s, [{ type: 'activate', playerId: 'h5', kind: 'block', target: 'a4' }], blockRolls('defenderDown'));
    expect(r.state.prompt?.kind).toBe('push');
    r = play(r.state, [{ type: 'push', square: sq(7, 5) }, { type: 'followUp', follow: true }], [3, 3]);
    expect(at(r.state, 'a4')).toEqual(sq(7, 5));
    expect(at(r.state, 'h5')).toEqual(sq(6, 5));
    expect(player(r.state, 'a4').stance).toBe('prone');
  });

  it('an unmarked team-mate gives an assist: two dice, attacker chooses', () => {
    const s = scenario({
      home: [{ id: 'h5', x: 5, y: 5 }, { id: 'h6', x: 6, y: 6 }],
      away: [{ id: 'a4', x: 6, y: 5 }],
    });
    const r = play(s, [{ type: 'activate', playerId: 'h5', kind: 'block', target: 'a4' }], blockRolls('attackerDown', 'push'));
    expect(r.state.prompt).toMatchObject({ kind: 'blockDie', side: 'home' });
  });

  it('a marked team-mate cannot assist, unless they have Guard', () => {
    const base = {
      home: [{ id: 'h5', x: 5, y: 5 }, { id: 'h6', x: 6, y: 6 }],
      away: [{ id: 'a4', x: 6, y: 5 }, { id: 'a5', x: 7, y: 7 }],
    };
    const noGuard = play(scenario(base), [{ type: 'activate', playerId: 'h5', kind: 'block', target: 'a4' }], blockRolls('push'));
    expect(noGuard.events.find((e) => e.type === 'blockDice')).toMatchObject({ dice: ['push'] });

    const guard = scenario({ ...base, home: [base.home[0]!, { ...base.home[1]!, skills: ['Guard'] }] });
    const r = play(guard, [{ type: 'activate', playerId: 'h5', kind: 'block', target: 'a4' }], blockRolls('push', 'push'));
    expect(r.events.find((e) => e.type === 'blockDice')).toMatchObject({ dice: ['push', 'push'] });
  });

  it('Block skill keeps a player up on Both Down; without it the attacker falls and it is a turnover', () => {
    const s = scenario({ home: [{ id: 'h1', x: 5, y: 5 }], away: [{ id: 'a4', x: 6, y: 5 }] }); // h1 Blitzer has Block
    const r = play(s, [{ type: 'activate', playerId: 'h1', kind: 'block', target: 'a4' }], [...blockRolls('bothDown'), 2, 2]);
    expect(player(r.state, 'h1').stance).toBe('standing');
    expect(player(r.state, 'a4').stance).toBe('prone');
    expect(r.state.active).toBe('home');

    const s2 = scenario({ home: [{ id: 'h5', x: 5, y: 5 }], away: [{ id: 'a1', x: 6, y: 5 }] }); // a1 Orc Blitzer has Block
    const r2 = play(s2, [{ type: 'activate', playerId: 'h5', kind: 'block', target: 'a1' }], [...blockRolls('bothDown'), 2, 2]);
    expect(player(r2.state, 'h5').stance).toBe('prone');
    expect(player(r2.state, 'a1').stance).toBe('standing');
    expect(r2.events.some((e) => e.type === 'turnover')).toBe(true);
  });

  it('Stumble: pushed only if the target has Dodge and the attacker lacks Tackle', () => {
    // Human Catcher h3 (Dodge) defending against Orc lineman a4: stumble becomes a push.
    const s = scenario({ home: [{ id: 'h3', x: 6, y: 5 }], away: [{ id: 'a4', x: 5, y: 5 }], active: 'away' });
    const r = play(s, [{ type: 'activate', playerId: 'a4', kind: 'block', target: 'h3' }, { type: 'push', square: sq(7, 5) }, { type: 'followUp', follow: false }], blockRolls('stumble'));
    expect(player(r.state, 'h3').stance).toBe('standing');
    expect(at(r.state, 'h3')).toEqual(sq(7, 5));
  });

  it('Mighty Blow turns a held armour roll into a break', () => {
    const s = scenario({ home: [{ id: 'h5', x: 5, y: 5, skills: ['MightyBlow'] }], away: [{ id: 'a4', x: 6, y: 5 }] });
    // Orc lineman AV 10+: armour 5+4 = 9 holds, Mighty Blow makes it 10. Injury 3+3 = 6, stunned.
    const r = play(
      s,
      [{ type: 'activate', playerId: 'h5', kind: 'block', target: 'a4' }, { type: 'push', square: sq(7, 5) }, { type: 'followUp', follow: false }],
      [...blockRolls('defenderDown'), 5, 4, 3, 3],
    );
    expect(player(r.state, 'a4').stance).toBe('stunned');
  });

  it('pushing a player into the crowd injures them and sends a stunned result to reserves', () => {
    const s = scenario({ home: [{ id: 'h5', x: 5, y: 9 }], away: [{ id: 'a4', x: 5, y: 10 }] });
    const r = play(s, [{ type: 'activate', playerId: 'h5', kind: 'block', target: 'a4' }, { type: 'push', square: sq(5, 11) }], [...blockRolls('push'), 2, 2]);
    expect(player(r.state, 'a4').location).toBe('reserves');
  });
});

describe('passing and catching', () => {
  it('an accurate quick pass is caught', () => {
    const s = scenario({ home: [{ id: 'h4', x: 5, y: 5 }, { id: 'h3', x: 7, y: 5 }], away: [{ id: 'a4', x: 15, y: 5 }], ball: { carrier: 'h4' } });
    const r = play(s, [{ type: 'activate', playerId: 'h4', kind: 'pass' }, { type: 'pass', square: sq(7, 5) }], [4, 4]);
    expect(r.state.ball.carrier).toBe('h3');
    expect(r.events.some((e) => e.type === 'turnover')).toBe(false);
  });

  it('a fumble bounces from the thrower and is a turnover', () => {
    const s = scenario({ home: [{ id: 'h4', x: 5, y: 5 }, { id: 'h3', x: 7, y: 5 }], away: [{ id: 'a4', x: 15, y: 5 }], ball: { carrier: 'h4' } });
    // Natural 1 fumbles; h4 has Pass, so decline the re-roll; bounce direction 2 (up).
    const r = play(s, [{ type: 'activate', playerId: 'h4', kind: 'pass' }, { type: 'pass', square: sq(7, 5) }, { type: 'reroll', source: 'none' }], [1, 2]);
    expect(r.state.ball.pos).toEqual(sq(5, 4));
    expect(r.events.some((e) => e.type === 'turnover')).toBe(true);
  });

  it('an opponent under the ruler can intercept', () => {
    const s = scenario({
      home: [{ id: 'h4', x: 5, y: 5 }, { id: 'h3', x: 9, y: 5 }],
      away: [{ id: 'a4', x: 7, y: 5 }],
      ball: { carrier: 'h4' },
    });
    // Accurate pass (5), interception roll natural 6 always succeeds.
    const r = play(s, [{ type: 'activate', playerId: 'h4', kind: 'pass' }, { type: 'pass', square: sq(9, 5) }], [5, 6]);
    expect(r.state.ball.carrier).toBe('a4');
    expect(r.events.some((e) => e.type === 'turnover')).toBe(true);
  });

  it('hand-off to an adjacent team-mate', () => {
    const s = scenario({ home: [{ id: 'h4', x: 5, y: 5 }, { id: 'h3', x: 6, y: 5 }], away: [{ id: 'a4', x: 15, y: 5 }], ball: { carrier: 'h4' } });
    const r = play(s, [{ type: 'activate', playerId: 'h4', kind: 'handoff' }, { type: 'handoff', targetId: 'h3' }], [3]);
    expect(r.state.ball.carrier).toBe('h3');
  });
});

describe('secure the ball', () => {
  it('picks up on a 2+ with no Agility test, then the activation ends', () => {
    const s = scenario({ home: [{ id: 'h5', x: 5, y: 5 }], away: [{ id: 'a4', x: 15, y: 5 }], ball: { x: 6, y: 5 } });
    expect(legalActions(s)).toContainEqual({ type: 'activate', playerId: 'h5', kind: 'secure' });
    const r = play(s, [{ type: 'activate', playerId: 'h5', kind: 'secure' }, { type: 'moveTo', square: sq(6, 5) }], [2]);
    expect(r.state.ball.carrier).toBe('h5');
    expect(r.state.activation).toBeNull();
  });

  it('is not allowed with a standing opponent within 2 squares of the ball', () => {
    const s = scenario({ home: [{ id: 'h5', x: 5, y: 5 }], away: [{ id: 'a4', x: 8, y: 5 }], ball: { x: 6, y: 5 } });
    expect(legalActions(s)).not.toContainEqual({ type: 'activate', playerId: 'h5', kind: 'secure' });
  });
});
