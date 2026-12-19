# Frozen benchmark bots

Bots kept unchanged so new work is measured against fixed opponents
(see `npm run eval`). Do not edit these files: copy a bot here to freeze it,
and leave it alone afterwards.

- `planner_v5/`: our planner as of the Phase 6 groundwork commit. It still
  shares `src/bot/` helpers (pathfinding, danger, intent's orchestrator), so
  changes there can move it slightly.
- `gemini_v3/`: an independent bot written by Gemini against the same engine
  and `Bot` interface, copied from its own repo with only import paths changed. It uses only the
  engine's public API and `src/bot/` helpers, and never sees the dice.
