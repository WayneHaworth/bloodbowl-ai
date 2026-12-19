// Team rosters (Third Season profiles) and Phase 1 team lists.
//
// Only positions whose skills the engine implements are used in the default
// teams. Profiles come from the team rosters (see docs/RULES.md, Teams).

import type { Side } from './pitch.ts';
import type { Player, SkillName, TeamState } from './types.ts';

export interface PositionDef {
  name: string;
  keywords: string[];
  ma: number;
  st: number;
  ag: number;
  pa: number | null;
  av: number;
  skills: SkillName[];
  cost: number;
}

export interface RosterDef {
  name: string;
  rerollCost: number;
  positions: Record<string, PositionDef>;
}

export const HUMAN: RosterDef = {
  name: 'Human',
  rerollCost: 50_000,
  positions: {
    lineman: { name: 'Human Lineman', keywords: ['Lineman', 'Human'], ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [], cost: 50_000 },
    catcher: { name: 'Human Catcher', keywords: ['Catcher', 'Human'], ma: 8, st: 3, ag: 3, pa: 4, av: 8, skills: ['Catch', 'Dodge'], cost: 75_000 },
    thrower: { name: 'Human Thrower', keywords: ['Thrower', 'Human'], ma: 6, st: 3, ag: 3, pa: 3, av: 9, skills: ['Pass', 'SureHands'], cost: 75_000 },
    blitzer: { name: 'Human Blitzer', keywords: ['Blitzer', 'Human'], ma: 7, st: 3, ag: 3, pa: 4, av: 9, skills: ['Block', 'Tackle'], cost: 85_000 },
  },
};

export const ORC: RosterDef = {
  name: 'Orc',
  rerollCost: 60_000,
  positions: {
    lineman: { name: 'Orc Lineman', keywords: ['Lineman', 'Orc'], ma: 5, st: 3, ag: 3, pa: 4, av: 10, skills: [], cost: 50_000 },
    thrower: { name: 'Orc Thrower', keywords: ['Thrower', 'Orc'], ma: 6, st: 3, ag: 3, pa: 3, av: 9, skills: ['Pass', 'SureHands'], cost: 75_000 },
    blitzer: { name: 'Orc Blitzer', keywords: ['Blitzer', 'Orc'], ma: 6, st: 3, ag: 3, pa: 4, av: 10, skills: ['Block', 'BreakTackle'], cost: 85_000 },
  },
};

export interface TeamList {
  roster: RosterDef;
  name: string;
  /** Position keys, in order. The first lineman is the Sevens Veteran. */
  players: string[];
  rerolls: number;
}

/** Sevens lists inside the 600k budget with Sevens re-rolls at 100k each. */
export const HUMAN_SEVENS: TeamList = {
  roster: HUMAN,
  name: 'Human Sevens',
  players: ['blitzer', 'blitzer', 'catcher', 'thrower', 'lineman', 'lineman', 'lineman'],
  rerolls: 1,
};

export const ORC_SEVENS: TeamList = {
  roster: ORC,
  name: 'Orc Sevens',
  players: ['blitzer', 'blitzer', 'thrower', 'lineman', 'lineman', 'lineman', 'lineman'],
  rerolls: 1,
};

export function makePlayer(side: Side, index: number, def: PositionDef, veteran = false): Player {
  return {
    id: `${side[0]}${index + 1}`,
    side,
    name: `${def.name} ${index + 1}`,
    position: def.name,
    keywords: [...def.keywords],
    // The Veteran loses 1 MA in exchange for their once-per-game re-roll.
    ma: veteran ? def.ma - 1 : def.ma,
    st: def.st,
    ag: def.ag,
    pa: def.pa,
    av: def.av,
    skills: [...def.skills],
    veteran,
    veteranUsed: false,
    location: 'reserves',
    pos: null,
    stance: 'standing',
    activated: false,
    stunnedAtTurnStart: false,
    dodgeSkillUsed: false,
    breakTackleUsed: false,
    maMod: 0,
    avMod: 0,
  };
}

export function buildTeam(side: Side, list: TeamList, sevensVeteran: boolean): { team: TeamState; players: Player[] } {
  let veteranGiven = !sevensVeteran;
  const players = list.players.map((key, i) => {
    const def = list.roster.positions[key];
    if (!def) throw new Error(`Unknown position "${key}" in ${list.name}`);
    const veteran = !veteranGiven && def.keywords.includes('Lineman');
    if (veteran) veteranGiven = true;
    return makePlayer(side, i, def, veteran);
  });
  const team: TeamState = {
    side,
    name: list.name,
    rerolls: list.rerolls,
    rerollsLeft: list.rerolls,
    driveRerolls: 0,
    score: 0,
    turn: 0,
    skipNextTurn: false,
    blitzUsed: false,
    passUsed: false,
    handoffUsed: false,
    secureUsed: false,
    cheeringBonus: false,
  };
  return { team, players };
}

/** Team lists by key, as used in replays and the harness. */
export const TEAM_LISTS: Readonly<Record<string, TeamList>> = {
  human: HUMAN_SEVENS,
  orc: ORC_SEVENS,
};
