import type { Player } from '../../engine/index.ts';

const humans = Object.entries({
  Blitzer: ['blitzer', 'rush'],
  Catcher: ['catcher'],
  Thrower: ['thrower'],
  Lineman: ['guard', 'tackle', 'lineman'],
} as const);

const orcs = Object.entries({
  Blitzer: ['maul', 'ram'],
  Thrower: ['sling'],
  Lineman: ['wall', 'hook', 'crush', 'roar'],
} as const);

// Use the complete roster so leaving the pitch never changes a teammate's pose.
// Cards and the pitch share this lookup without importing Three into the 2D view.
export function sculptFor(p: Player, roster: readonly Player[]) {
  const team = p.keywords.includes('Orc') ? orcs : humans;
  const entry = team.find(([role]) => p.keywords.includes(role));
  if (!entry) return p.keywords.includes('Orc') ? 'wall' : 'lineman';
  const [role, choices] = entry;
  let index = 0;
  for (const other of roster) {
    if (other.id === p.id) break;
    if (other.side === p.side && other.keywords.includes(role)) index++;
  }
  return choices[index % choices.length]!;
}
