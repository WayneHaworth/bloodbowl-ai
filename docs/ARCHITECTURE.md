# Architecture

Three layers with one-way dependencies:

```
viewer  ──▶  bot  ──▶  engine
   └──────────────────▶  engine
```

The engine knows nothing about the bot or the viewer. The bot knows nothing
about the viewer. A Node tournament harness (Phase 2) uses engine and bot
with no viewer at all.

## Engine (`src/engine/`)

Headless, pure TypeScript. No DOM, canvas, timers or Node-only APIs.

- **State is plain data.** JSON-serialisable objects and arrays, no classes
  with hidden fields, so `structuredClone` (or a hand-written fast clone) is
  cheap. Planners clone state thousands of times per turn.
- **Format config, not constants.** Every size, zone, count and turn limit
  comes from a `FormatConfig` (`format.ts`). Sevens and 11s are presets.
- **Dice are injectable.** All randomness goes through a `Dice` interface
  (`dice.ts`). The default is a seeded PRNG whose state lives in plain data,
  so a game replays exactly from its seed. Tests use a scripted source that
  returns predetermined rolls.
- **Public API (planned):**
  - `newGame(format, teams, seed) -> GameState`
  - `legalActions(state) -> Action[]`
  - `apply(state, action, dice) -> { state, events }`
  - Actions and events are plain data. The event list is the replay log.
- **Probability without rolling (planned for Phase 3):** helpers that compute
  the chance of success of an action from state, used by the bot. These live
  in the bot layer but read rules facts (targets, modifiers) from engine
  functions so the bot never re-implements rules.

### Coordinates

`x` runs along the length of the pitch (0 is the home end zone, `width - 1`
the away end zone). `y` runs across it (0 is one sideline). Squares are
`{ x, y }` with integer coordinates.

## Bots (`src/bots/`)

One folder per AI (`claude/`, `gemini/`, `gpt/`), each listing its bots in a
`bots.ts` that the registry (`index.ts`) merges. `kit/` holds what bots
share: the `Bot` interface, the match runner, routes, heat and danger maps.
Bots only use the engine's public API and the bot view. Claude's design is
in [AI.md](AI.md).

## League (`src/league/`)

Node-only tools that measure bots: `eval` (paired-seed gate against the
league), `leaderboard` (round robin on held-out seeds), `tournament`,
`tune`, and `versions` (loads `name@tag`, a bot frozen at a git tag,
exported into the ignored `.league/` folder). `league.ts` names the league
and the seed ranges.

## Viewer (`src/game/`)

Vite app, 2D canvas, deployed to GitHub Pages from `main`. Modes (Phase 2):
play vs bot, watch bot vs bot, replay scrubber. Must work on a phone.

## Future clients

- **3D game (three.js / WebGPU):** another client of the engine, like the
  viewer. The 2D canvas viewer stays as the debug, overlay and replay tool.
- **Two-player play:** hot-seat works on one engine instance. Online play
  sends actions only; both sides run the same engine from the same seed
  (lockstep), so the engine must stay fully deterministic. If cheating ever
  matters, move dice rolling to a host or server; the action log format does
  not change.

## Tooling

- Vitest for tests, `tsc --noEmit` for types.
- `scripts/guard-rulebook.mjs`: pre-commit and CI guard against rulebook
  material.
- GitHub Actions: `ci.yml` (guard, typecheck, tests on every push),
  `pages.yml` (build and deploy viewer on push to `main`).
