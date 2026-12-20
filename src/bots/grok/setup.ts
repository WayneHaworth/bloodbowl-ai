// Custom Sevens setup formations and expected-value kick-off targeting.

import {
  D8_DIRECTIONS,
  distance,
  effMa,
  hasSkill,
  isKickTarget,
  isLineOfScrimmage,
  isSetupArea,
  isWideZone,
  lineOfScrimmageX,
  onPitch,
  onPitchPlayers,
  other,
  sameSquare,
  sq,
  stepsFrom,
  type Action,
  type BotView,
  type Player,
  type Side,
  type Square,
} from '../../engine/index.ts';

// Exact distribution of min(2d6) for Sevens kick-off deviation.
const LOWEST_2D6: readonly (readonly [number, number])[] = [
  [1, 11 / 36],
  [2, 9 / 36],
  [3, 7 / 36],
  [4, 5 / 36],
  [5, 3 / 36],
  [6, 1 / 36],
];

const UNIFORM_D6: readonly (readonly [number, number])[] = [
  [1, 1 / 6],
  [2, 1 / 6],
  [3, 1 / 6],
  [4, 1 / 6],
  [5, 1 / 6],
  [6, 1 / 6],
];

function roleOf(p: Player): 'blitzer' | 'catcher' | 'thrower' | 'veteran' | 'lineman' {
  const pos = p.position.toLowerCase();
  if (pos.includes('blitzer')) return 'blitzer';
  if (pos.includes('catcher')) return 'catcher';
  if (pos.includes('thrower')) return 'thrower';
  if (p.veteran) return 'veteran';
  return 'lineman';
}

/**
 * Compute desired (playerId -> Square) formation for setup.
 * Respects >= minOnLineOfScrimmage on LoS and <= maxPerWideZone per wide zone.
 */
function desiredFormation(view: BotView, side: Side): Map<string, Square> {
  const f = view.format;
  const receiving = view.kicking !== side;
  const losX = lineOfScrimmageX(f, side);
  const backDir = side === 'home' ? -1 : 1; // step back toward own end zone
  const midY = Math.floor(f.width / 2); // 5 on Sevens

  const available = view.players.filter(
    (p) => p.side === side && (p.location === 'pitch' || p.location === 'reserves'),
  );

  // Pick up to format.playersOnPitch players, prioritizing key positionals.
  const priority = (p: Player): number => {
    const r = roleOf(p);
    if (r === 'blitzer') return 50;
    if (r === 'catcher') return receiving ? 48 : 42;
    if (r === 'thrower') return receiving ? 49 : 35;
    if (r === 'lineman') return 20 + effMa(p);
    return 15 + (p.veteranUsed ? 0 : 8);
  };
  const squad = [...available].sort((a, b) => priority(b) - priority(a)).slice(0, f.playersOnPitch);

  const blitzers = squad.filter((p) => roleOf(p) === 'blitzer');
  const catchers = squad.filter((p) => roleOf(p) === 'catcher');
  const throwers = squad.filter((p) => roleOf(p) === 'thrower');
  const linemen = squad.filter((p) => roleOf(p) === 'lineman' || roleOf(p) === 'veteran');
  // Put faster linemen on flanks/deep safety; on defense put the slower Veteran on center LoS.
  linemen.sort((a, b) => (a.veteran ? 1 : 0) - (b.veteran ? 1 : 0));
  if (!receiving && linemen.length >= 2) {
    const vetIdx = linemen.findIndex((p) => p.veteran);
    if (vetIdx >= 0 && vetIdx !== 1) {
      const [vet] = linemen.splice(vetIdx, 1);
      linemen.splice(1, 0, vet!);
    }
  }

  const assigned = new Map<string, Square>();
  const used = new Set<string>();
  const place = (p: Player | undefined, x: number, y: number): void => {
    if (!p || assigned.has(p.id)) return;
    const s = sq(x, y);
    const k = `${x},${y}`;
    if (!isSetupArea(f, side, s) || used.has(k)) return;
    assigned.set(p.id, s);
    used.add(k);
  };

  if (f.id === 'sevens') {
    if (receiving) {
      // OFFENSE: we move first!
      // Put Blitzers forward on LoS flanks (y=3, 7) to surge into no-man's-land,
      // 1 Lineman center LoS (y=5), Catcher forward near LoS (y=2),
      // Thrower centrally deep (losX + 3*backDir, y=5) to cover any kick,
      // remaining linemen at flanks (losX + 2*backDir, y=2, 8) and backfield safety.
      place(blitzers[0], losX, midY - 2); // y=3
      place(blitzers[1], losX, midY + 2); // y=7
      place(linemen[0], losX, midY); // y=5
      place(throwers[0], losX + 3 * backDir, midY); // central ball retriever
      place(catchers[0], losX + 1 * backDir, midY - 3); // y=2, safe from wide zone limit, MA8 threat
      place(linemen[1], losX + 2 * backDir, midY + 3); // y=8
      place(linemen[2], losX + 2 * backDir, midY - 3); // y=2 (Orcs have no catcher)
      place(linemen[3], losX + 4 * backDir, midY); // deep Orc safety if needed
    } else {
      // DEFENSE: 11-wide full-pitch wall to stop Turn 2-3 fast-break touchdowns!
      // 3 tough Linemen on LoS (y=3, 5, 7) covering y=2..8.
      // 2 Blitzers 2 steps back in wide zones (y=1, 9; legal max 1 per wide zone) covering y=0..2 and y=8..10!
      // 2 deep safeties 4 steps back (y=3, 7) sealing the entire backfield.
      place(linemen[0], losX, midY - 2); // y=3
      place(linemen[1], losX, midY); // y=5
      place(linemen[2], losX, midY + 2); // y=7
      place(blitzers[0], losX + 2 * backDir, 1); // y=1 (top wide zone, covers y=0,1,2)
      place(blitzers[1], losX + 2 * backDir, f.width - 2); // y=9 (bottom wide zone, covers y=8,9,10)
      place(catchers[0], losX + 3 * backDir, midY - 2); // y=3 deep safety (Human)
      place(throwers[0], losX + 3 * backDir, midY + 2); // y=7 deep safety
      place(linemen[3], losX + 3 * backDir, midY - 2); // y=3 deep safety (Orc)
    }
  }

  // Fallback for any unassigned players (e.g. reduced squad after KOs/CAS, or 11s).
  // First ensure >= minOnLineOfScrimmage on LoS.
  const losNeeded = Math.min(f.minOnLineOfScrimmage, squad.length);
  const currentLosCount = (): number => {
    let c = 0;
    for (const s of assigned.values()) if (isLineOfScrimmage(f, side, s)) c++;
    return c;
  };
  const losCandidates: Square[] = [];
  for (let y = f.wideZoneWidth; y < f.width - f.wideZoneWidth; y++) {
    losCandidates.push(sq(losX, y));
  }
  losCandidates.sort((a, b) => Math.abs(a.y - midY) - Math.abs(b.y - midY));

  const remaining = squad.filter((p) => !assigned.has(p.id));
  // If we need more on LoS and have unassigned players, put them on LoS first.
  for (const p of remaining) {
    if (currentLosCount() >= losNeeded) break;
    const spot = losCandidates.find((s) => !used.has(`${s.x},${s.y}`));
    if (spot) place(p, spot.x, spot.y);
  }
  // If still short on LoS (e.g. reduced squad where players were placed off LoS), move non-LoS players onto LoS.
  if (currentLosCount() < losNeeded) {
    for (const p of [...squad].reverse()) {
      if (currentLosCount() >= losNeeded) break;
      const cur = assigned.get(p.id);
      if (cur && isLineOfScrimmage(f, side, cur)) continue;
      const spot = losCandidates.find((s) => !used.has(`${s.x},${s.y}`));
      if (spot) {
        if (cur) used.delete(`${cur.x},${cur.y}`);
        assigned.set(p.id, spot);
        used.add(`${spot.x},${spot.y}`);
      }
    }
  }

  // Place any still-unassigned players in safe central setup squares.
  const fallbackSpots: Square[] = [];
  for (let step = 1; step < f.setupDepth - f.endZoneDepth; step++) {
    const x = losX + step * backDir;
    for (let y = f.wideZoneWidth; y < f.width - f.wideZoneWidth; y++) {
      fallbackSpots.push(sq(x, y));
    }
  }
  for (const p of squad) {
    if (assigned.has(p.id)) continue;
    const spot = fallbackSpots.find((s) => !used.has(`${s.x},${s.y}`) && !isWideZone(f, s));
    if (spot) place(p, spot.x, spot.y);
  }

  return assigned;
}

export function chooseSetupAction(view: BotView, legal: readonly Action[]): Action {
  const side = view.setupSide;
  const target = desiredFormation(view, side);

  // Check if any player currently on pitch shouldn't be in our target set.
  for (const p of onPitchPlayers(view, side)) {
    if (!target.has(p.id)) {
      const rem = legal.find((a) => a.type === 'setupRemove' && a.playerId === p.id);
      if (rem) return rem;
    }
  }

  // Place players onto their target squares.
  for (const [playerId, dest] of target) {
    const p = view.players.find((q) => q.id === playerId);
    if (p && p.location === 'pitch' && p.pos && sameSquare(p.pos, dest)) continue;
    const act = legal.find((a) => a.type === 'setupPlace' && a.playerId === playerId && sameSquare(a.square, dest));
    if (act) return act;
  }

  // If a target square is temporarily occupied by another player who needs to move, swap via empty square.
  for (const [playerId, dest] of target) {
    const p = view.players.find((q) => q.id === playerId);
    if (p && p.location === 'pitch' && p.pos && sameSquare(p.pos, dest)) continue;
    const blocker = onPitchPlayers(view, side).find((q) => q.pos && sameSquare(q.pos, dest));
    if (blocker) {
      const rem = legal.find((a) => a.type === 'setupRemove' && a.playerId === blocker.id);
      if (rem) return rem;
    }
  }

  const done = legal.find((a) => a.type === 'setupDone');
  if (done) return done;
  const auto = legal.find((a) => a.type === 'setupAuto');
  return auto ?? legal[0]!;
}

/**
 * Pick the kick-off target with highest expected value across all 48 scatter outcomes.
 * Penalizes touchbacks heavily and rewards deep placement far from enemy SureHands / receivers.
 */
export function chooseKickAction(view: BotView, legal: readonly Action[]): Action {
  const f = view.format;
  const kicking = view.kicking;
  const receiving = other(kicking);
  const enemies = onPitchPlayers(view, receiving);
  const distTable = f.kickDeviation === 'lowestOf2d6' ? LOWEST_2D6 : UNIFORM_D6;

  // Direction into receiving team's half (higher = deeper in their backfield).
  const depth = (s: Square): number => (kicking === 'home' ? s.x : f.length - 1 - s.x);

  // Score a single landing square for the kicking team.
  const scoreLanding = (s: Square): number => {
    if (!onPitch(f, s) || !isKickTarget(f, kicking, s)) {
      // Touchback: opponent hands ball to their Thrower/Catcher for free! Very bad.
      return -28;
    }
    let val = depth(s) * 2.1;

    // Distance to nearest enemy and nearest enemy Thrower (SureHands).
    let minDist = 99;
    let minThrowerDist = 99;
    for (const e of enemies) {
      if (!e.pos) continue;
      const d = distance(s, e.pos);
      if (d < minDist) minDist = d;
      if (hasSkill(e, 'SureHands') && d < minThrowerDist) minThrowerDist = d;
    }
    // Reward kicking away from their players, especially their SureHands Thrower.
    val += Math.min(minDist, 8) * 1.8;
    if (minThrowerDist < 99) {
      val += Math.min(minThrowerDist, 9) * 1.9;
      if (minThrowerDist <= 3) val -= 5.0;
    }

    // Mild bonus for off-center / near-sideline landing (harder to cage),
    // without risking touchback (already accounted for by scatter loop).
    const edgeDist = Math.min(s.y, f.width - 1 - s.y);
    if (edgeDist <= 2) val += 1.5;

    // Small penalty if it lands right in no-man's-land close to our LoS? Actually
    // shallow kicks can let us blitz the ball, but deep kicks against slow teams are much safer.
    return val;
  };

  let bestAct = legal[0]!;
  let bestScore = -Infinity;

  for (const act of legal) {
    if (act.type !== 'kick') continue;
    let ev = 0;
    for (const dir of D8_DIRECTIONS) {
      for (const [steps, prob] of distTable) {
        const res = stepsFrom(f, act.square, dir, steps);
        const land = res.left ? sq(-1, -1) : res.end;
        ev += (prob / 8) * scoreLanding(land);
      }
    }
    if (ev > bestScore) {
      bestScore = ev;
      bestAct = act;
    }
  }
  return bestAct;
}
