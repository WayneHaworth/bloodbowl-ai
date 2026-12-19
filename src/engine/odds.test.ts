// Odds: exact values worked out by hand, then simulations that play the same
// situation thousands of times in the real engine and compare.

import { describe, expect, it } from 'vitest';
import {
  SeededDice,
  apply,
  blockOdds,
  dodgeMod,
  knockdownOdds,
  legalActions,
  player,
  pickupMod,
  rollChance,
  sequenceChance,
  sq,
  type Action,
  type GameState,
} from './index.ts';
import { scenario } from './scenario.ts';

describe('odds: exact values', () => {
  const s = scenario({ home: [{ id: 'h5', x: 5, y: 5 }, { id: 'h3', x: 5, y: 7 }, { id: 'h1', x: 8, y: 5 }], away: [{ id: 'a4', x: 9, y: 5 }, { id: 'a1', x: 12, y: 5 }] });
  const lineman = player(s, 'h5'); // AG 3+
  const catcher = player(s, 'h3'); // Dodge
  const orcBlitzer = player(s, 'a1'); // ST 3, Break Tackle

  it('a 4+ dodge is 1 in 2; Dodge skill makes it 3 in 4', () => {
    expect(rollChance(lineman, { kind: 'dodge', mod: -1 })).toBeCloseTo(1 / 2);
    expect(sequenceChance(catcher, [{ kind: 'dodge', mod: -1 }], { team: 0 })).toBeCloseTo(3 / 4);
    expect(sequenceChance(catcher, [{ kind: 'dodge', mod: -1, tackleNegated: true }], { team: 0 })).toBeCloseTo(1 / 2);
  });

  it('two rushes: 25/36 bare, 25/27 with one team re-roll', () => {
    const rush = { kind: 'rush', mod: 0 } as const;
    expect(sequenceChance(lineman, [rush, rush], { team: 0 })).toBeCloseTo(25 / 36);
    expect(sequenceChance(lineman, [rush, rush], { team: 1 })).toBeCloseTo(25 / 27);
  });

  it('Break Tackle turns a 3 into a pass once per turn', () => {
    expect(sequenceChance(orcBlitzer, [{ kind: 'dodge', mod: -1 }], { team: 0 })).toBeCloseTo(4 / 6);
    expect(sequenceChance(orcBlitzer, [{ kind: 'dodge', mod: -1 }], { team: 0, breakTackle: false })).toBeCloseTo(3 / 6);
  });

  it('the Dodge skill is used once per turn across a sequence', () => {
    const dodge = { kind: 'dodge', mod: -1 } as const;
    // Two 4+ dodges, one skill re-roll between them: 1 - P(at least one fails after the single re-roll).
    // P = q^2 + 2 * q * (1-q) * q with q = 1/2: 1/4 + 1/4 = 1/2.
    expect(sequenceChance(catcher, [dodge, dodge], { team: 0 })).toBeCloseTo(1 / 2);
  });

  it('armour 9+ breaks on 10 of 36 rolls', () => {
    const k = knockdownOdds(lineman, false);
    expect(1 - k.unhurt).toBeCloseTo(10 / 36);
    expect(k.stunned + k.ko + k.cas).toBeCloseTo(10 / 36);
  });

  it('one block die for a Blitzer with Block: half the time the target goes down', () => {
    const o = blockOdds(s, player(s, 'h1'), player(s, 'a4'));
    expect(o.dice).toBe(1);
    expect(o.defenderDown).toBeCloseTo(3 / 6);
    expect(o.attackerDown).toBeCloseTo(1 / 6);
    expect(o.pushed).toBeCloseTo(2 / 6);
  });
});

/** Play actions with seeded dice, answering prompts with `answer`, until no prompt is pending. */
function trial(start: GameState, actions: Action[], seed: number, answer: (s: GameState, legal: Action[]) => Action): GameState {
  const dice = SeededDice.fromSeed(seed);
  let s = start;
  for (const a of actions) {
    s = apply(s, a, dice).state;
    while (s.prompt) {
      s = apply(s, answer(s, legalActions(s)), dice).state;
    }
    if (s.active !== start.active) break;
  }
  return s;
}

/** Still standing on the pitch (an injured player leaves the pitch with stance reset). */
const upright = (s: GameState, id: string): boolean => player(s, id).location === 'pitch' && player(s, id).stance === 'standing';

const N = 3000;
const TOL = 0.03;
const preferSkill = (_s: GameState, legal: Action[]): Action =>
  legal.find((a) => a.type === 'reroll' && a.source === 'skill') ?? legal.find((a) => a.type === 'reroll' && a.source === 'none') ?? legal[0]!;

describe('odds match the engine (simulated)', { timeout: 120_000 }, () => {
  it('dodge with the Dodge skill', () => {
    const s = scenario({ home: [{ id: 'h3', x: 5, y: 5 }], away: [{ id: 'a4', x: 6, y: 5 }] });
    const to = sq(5, 4);
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const out = trial(s, [{ type: 'activate', playerId: 'h3', kind: 'move' }, { type: 'moveTo', square: to }], i, preferSkill);
      if (upright(out, 'h3')) ok++;
    }
    const h3 = player(s, 'h3');
    const moved = { ...s, players: s.players.map((p) => (p.id === 'h3' ? { ...p, pos: to } : p)) };
    const expected = sequenceChance(h3, [{ kind: 'dodge', mod: dodgeMod(moved, h3, to) }], { team: 0 });
    expect(Math.abs(ok / N - expected)).toBeLessThan(TOL);
  });

  it('dodge with Break Tackle', () => {
    const s = scenario({ home: [{ id: 'h5', x: 9, y: 5 }], away: [{ id: 'a1', x: 10, y: 5 }], active: 'away' });
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const out = trial(s, [{ type: 'activate', playerId: 'a1', kind: 'move' }, { type: 'moveTo', square: sq(10, 4) }], i, preferSkill);
      if (upright(out, 'a1')) ok++;
    }
    expect(Math.abs(ok / N - 4 / 6)).toBeLessThan(TOL);
  });

  it('pick-up with Sure Hands', () => {
    const s = scenario({ home: [{ id: 'h4', x: 5, y: 5 }], away: [{ id: 'a4', x: 15, y: 5 }], ball: { x: 6, y: 5 } });
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const out = trial(s, [{ type: 'activate', playerId: 'h4', kind: 'move' }, { type: 'moveTo', square: sq(6, 5) }], i, preferSkill);
      if (out.ball.carrier === 'h4') ok++;
    }
    const h4 = player(s, 'h4');
    const expected = sequenceChance(h4, [{ kind: 'pickup', mod: pickupMod(s, h4, sq(6, 5)) }], { team: 0 });
    expect(expected).toBeCloseTo(8 / 9);
    expect(Math.abs(ok / N - expected)).toBeLessThan(TOL);
  });

  it('two-dice block distribution', () => {
    const s = scenario({ home: [{ id: 'h5', x: 5, y: 5 }, { id: 'h6', x: 6, y: 6 }], away: [{ id: 'a4', x: 6, y: 5 }] });
    const odds = blockOdds(s, player(s, 'h5'), player(s, 'a4'));
    expect(odds.dice).toBe(2);
    const choose = (st: GameState, legal: Action[]): Action => {
      const p = st.prompt!;
      if (p.kind === 'blockDie') {
        // Same policy as blockOdds: best value for the chooser.
        const rank = ['attackerDown', 'bothDown', 'push', 'stumble', 'defenderDown'];
        const best = p.dice.map((d, i) => ({ i, r: rank.indexOf(d === 'stumble' ? 'defenderDown' : d) })).sort((a, b) => b.r - a.r)[0]!;
        return legal.find((a) => a.type === 'blockDie' && a.index === best.i)!;
      }
      if (p.kind === 'followUp') return legal.find((a) => a.type === 'followUp' && !a.follow)!;
      return legal[0]!;
    };
    let down = 0;
    let attackerDown = 0;
    for (let i = 0; i < N; i++) {
      const out = trial(s, [{ type: 'activate', playerId: 'h5', kind: 'block', target: 'a4' }], i, choose);
      const a4 = player(out, 'a4');
      const h5 = player(out, 'h5');
      if (a4.stance !== 'standing' || a4.location !== 'pitch') down++;
      if (h5.stance !== 'standing') attackerDown++;
    }
    expect(Math.abs(down / N - (odds.defenderDown + odds.bothDown))).toBeLessThan(TOL);
    expect(Math.abs(attackerDown / N - (odds.attackerDown + odds.bothDown))).toBeLessThan(TOL);
  });
});
