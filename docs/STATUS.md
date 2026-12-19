# Status

Update this file at the end of every session.

**Phase:** 1, rules engine (foundations done, core next)
**Edition:** Third Season (decision 0011)
**Last updated:** 2026-12-19

## Done

- Repo created. `reference/` gitignored from the first commit; pre-commit
  guard blocks rulebook paths and any 10-word run copied from a local text
  extract. CI runs tests, typecheck and the guard on every push.
- GitHub Pages deploy on every push to `main` (placeholder viewer page).
- Docs skeleton and first decision notes.
- Engine foundations: `FormatConfig` with Sevens and 11s presets, pitch
  geometry helpers, seeded dice with a scriptable source for tests.
- Rulebooks in `reference/` (local only): 2020 core rulebook and Death Zone
  2021 (Sevens rules), each with a layout extract and a reading-order
  extract. The guard's text check is active and was proven to block a real
  sentence from the book.
- Format values verified against the books. Sevens geometry corrected: two
  lines of scrimmage split the pitch into thirds (6 empty columns between),
  and the wide zone limit is 1 per zone, not 2. See decision 0008.
- Sevens end zone setup and kick-off target settled (decision 0009);
  `isKickTarget` helper added.

## Next

1. Re-check every `verify` row in docs/RULES.md against the local Third
   Season snapshot (`reference/bb2025-site/`). Replace the snapshot with the
   official rulebook PDF when Wayne has one. The Sevens pitch length is not
   in the snapshot: confirm 20 squares from a physical Sevens board.
2. Phase 1 engine core: game state types, team rosters (one matchup, humans vs
   orcs), setup, kick-off, move with dodge and going for it, block with block
   dice, pick-up, pass, catch, hand-off, armour and injury, turnovers,
   touchdowns, half and game end.
3. Core skills: Block, Dodge, Sure Hands, Guard, Mighty Blow.
4. Legal action generator and replay log; property tests (random legal games
   never crash, state stays consistent).

## Known issues

- Switched to Third Season; the 2020 books in `reference/` are superseded.
  The 2025 rules come from a local snapshot of an unofficial transcription
  (core rules, Spike! Journal 19 to 23, team rosters), covered by the guard.
  No official 2025 rulebook yet.
- Rulebook extracts come from fan-shared PDFs; the text extraction on some
  pages interleaves columns, so search both the layout and reading-order
  extracts when looking something up.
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
