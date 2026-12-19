# Status

Update this file at the end of every session.

**Phase:** 1, rules engine (just started)
**Last updated:** 2026-12-19

## Done

- Repo created. `reference/` gitignored from the first commit; pre-commit
  guard blocks rulebook paths and any 10-word run copied from a local text
  extract. CI runs tests, typecheck and the guard on every push.
- GitHub Pages deploy on every push to `main` (placeholder viewer page).
- Docs skeleton and first decision notes.
- Engine foundations: `FormatConfig` with Sevens and 11s presets, pitch
  geometry helpers, seeded dice with a scriptable source for tests.

## Next

1. Put the Second Season rulebook PDF in `reference/` and make a text extract
   (`pdftotext -layout`), so the guard's text check is active locally.
2. Verify the Sevens values in `src/engine/format.ts` against the rulebook
   (marked `verify` in docs/RULES.md).
3. Phase 1 engine core: game state types, team rosters (one matchup, humans vs
   orcs), setup, kick-off, move with dodge and going for it, block with block
   dice, pick-up, pass, catch, hand-off, armour and injury, turnovers,
   touchdowns, half and game end.
4. Core skills: Block, Dodge, Sure Hands, Guard, Mighty Blow.
5. Legal action generator and replay log; property tests (random legal games
   never crash, state stays consistent).

## Known issues

- Sevens format values are from memory and not yet checked against the book.
- Viewer is a placeholder until Phase 2.

## Phases

1. Rules engine (Sevens, one matchup, core skills)
2. Canvas viewer (play vs bot, bot vs bot, replay scrubber, mobile), Node
   tournament harness, random and greedy baseline bots
3. Probability helpers, pathfinding, heat maps, debug overlay
4. Intention vocabulary and orchestrator
5. Turn planner
6. Self-play tuning of evaluation weights
7. Style layer

Later: 11s tuning pass, plug into Wayne's own game, optional learning from
human replays.
