# AGENTS.md

Front door for any AI (Claude, Codex, or anything else) working on this repo.
Read this first, then [docs/STATUS.md](docs/STATUS.md).

## What this project is

A Blood Bowl AI that plays at average club-player strength in a human-looking
way. Wayne plays against it, watches bot vs bot replays, and judges what looks
robotic. The AI writes the code.

End goal: a three.js / WebGPU game on top of the engine, for matches against
the AI and against Wayne's brother (a regular Sevens player). Keep the engine
renderer-agnostic and every game reproducible from seed plus action list, so
a 3D client and two-player online play can sit on top without engine changes.

## Session routine

1. Read [docs/STATUS.md](docs/STATUS.md): current phase, what is next, known issues.
2. Check the relevant doc: [ARCHITECTURE](docs/ARCHITECTURE.md), [AI](docs/AI.md), [RULES](docs/RULES.md).
3. Work in small, tested steps. `npm test` must pass before every commit.
4. Before you finish: update docs/STATUS.md (done, next, known issues). Add a
   note to docs/decisions/ for any decision a future session should not
   re-litigate.
5. Push to `main` deploys the viewer to GitHub Pages. CI runs tests and the
   rulebook guard on every push.

## Hard rules

- **Never copy rulebook text into tracked files.** The rulebook lives in
  `reference/`, which is gitignored and blocked by a pre-commit guard
  (`scripts/guard-rulebook.mjs`). Describe rules in your own words in
  docs/RULES.md with a page reference. If the guard blocks you, rewrite; do
  not bypass it with `--no-verify`.
- No Games Workshop art, logos or names of products beyond what the
  disclaimer needs. Non-commercial.
- **Imports carry `.ts` extensions and only erasable TypeScript syntax is
  used** (no enums, no constructor parameter properties), so Node runs the
  code directly. `tsconfig.json` enforces this.
- **The engine is headless and pure.** No DOM, canvas or Node-only APIs in
  `src/engine/`. State is plain data that clones cheaply. All randomness goes
  through the injectable dice source so games replay exactly.
- **The bot never reads the rulebook.** It only uses the engine's public API
  (state, legal actions, apply). No rules knowledge duplicated in `src/bot/`.
- **The bot never sees the dice.** Bots get `botView(state)`, which hides
  the seeded dice state; lookahead uses odds or the bot's own dice. Never pass
  a bot the real `GameState` (decision 0012).
- **Nothing format-specific is hardcoded.** Pitch size, zones, player counts,
  turns and setup limits come from `FormatConfig` (`src/engine/format.ts`).
- **One planner owns the whole turn.** No independent per-player AIs.
- Writing style: no em dashes or en dashes in docs, comments or commit
  messages. Use commas, colons, parentheses or a new sentence.

## Layout

```
src/engine/   rules engine (pure TS, no rendering)
src/bot/      AI: Bot interface, baseline bots (random, greedy), match runner,
              routes, heat and danger maps
src/bot/intent/  the intent bot: situation, plays, intentions, orchestrator
src/bot/planner/ the planner bot: imagined outcomes, position judgement,
              whole-turn beam search (uses the intent orchestrator)
src/bench/    frozen benchmark bots (never edit; see its README)
src/harness/  Node-only tools (tournament, eval, tune); runs TS directly with node
eval/         saved eval runs, used as baselines by npm run eval
src/viewer/   browser viewer (canvas), deployed to Pages
scripts/      repo tooling (rulebook guard)
docs/         status, architecture, AI design, rules coverage, decisions
reference/    LOCAL ONLY: rulebook PDF and text extract (gitignored)
```

## Commands

```powershell
npm install        # deps + installs .githooks as the hooks path
npm test           # vitest, run once
npm run typecheck  # tsc, browser config plus Node config (tsconfig.node.json)
npm run tournament -- --a planner --b intent --games 100 --jobs 16 --save 5
npm run tune -- --rounds 30 --games 480 --jobs 28   # self-play weight tuning
npm run eval -- --a planner --pairs 100 --jobs 28 --baseline eval/planner_beam.json   # gate a change against the league
                   # bot vs bot results; --save writes replays to replays/
npm run dev        # viewer dev server
npm run build      # viewer build to dist/
npm run guard      # rulebook guard on staged changes
```
