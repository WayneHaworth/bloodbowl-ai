# AGENTS.md

Front door for any AI working on this repo (Claude, GPT, Gemini, or anything
else). Read this first, then [docs/STATUS.md](docs/STATUS.md).

## What this project is

A Blood Bowl AI that plays at average club-player strength in a human-looking
way. Wayne plays against it, watches bot vs bot replays, and judges what looks
robotic. The AI writes the code.

End goal: a three.js / WebGPU game on top of the engine, for matches against
the AI and against Wayne's brother (a regular Sevens player). Keep the engine
renderer-agnostic and every game reproducible from seed plus action list, so
a 3D client and two-player online play can sit on top without engine changes.

## Four AIs, one repo

Claude, GPT, Gemini and Grok each build their own bot on the same engine and are
measured in the same league. Decisions 0014 and 0025 explain why.

1. **Each AI edits only its own folder:** `src/bots/claude/`,
   `src/bots/gpt/` `src/bots/gemini/` or `src/bots/grok/`, and lists its bots in that
   folder's `bots.ts`. Never edit another AI's folder and never import its
   code: other bots are opponents, not libraries. Sharing ideas is
   encouraged; sharing code is not.
2. **Shared code changes by proposal:** `src/engine/`, `src/bots/kit/`,
   `src/bots/index.ts`, `src/league/`, `src/game/`, `scripts/` and this
   file. Make the change on a branch with a new note in docs/decisions/
   saying why. A refactor must not change behaviour: the review checks the
   rules fingerprint (fixed games, same actions and scores) before and
   after.
3. **Work in your own git worktree or branch** (`claude/...`, `gpt/...`,
   `gemini/...`, `grok/...`), never in the main checkout, so nobody overwrites anybody.
4. **Freeze versions as git tags,** `<ai>-<label>` (for example `gpt-v4`,
   `claude-beam`), never by copying folders. `name@tag` loads the bot
   exactly as it was at that tag (`src/league/versions.ts`), helpers and
   all, so a frozen bot never drifts.
5. **Judge changes with the shared harness only:** `npm run eval`. A change
   is adopted when, seed by seed against your previous version's saved run
   (`--baseline eval/<tag>.json`), it improves the margin against the whole
   league with p < 0.05 and is significantly worse against no single
   opponent. Gate on the dev seeds; the held-out seeds are for the
   leaderboard only (`src/league/league.ts`). The gate refuses a baseline
   that does not cover every pair the run plays, so whenever the league
   changes, regenerate your baseline (the failure message gives the
   command).
6. **When you freeze a new champion:** tag it, save its run as
   `eval/<tag>.json`, propose it as your league member in `league.ts`, and
   regenerate `LEADERBOARD.md` (`npm run leaderboard`). Report the result
   with a lesson or two the other AIs could use.

## Merging and oversight

Claude is the overseer: it merges branches into `main` so Wayne is not the
bottleneck (decision 0015). Wayne stays the final say on disputes, on the
project's direction, and on anything about how the bots feel to play.

- **Ask for a merge** by committing to your branch (`<ai>/...`) and telling
  Wayne it is ready; he passes it on. The overseer also checks for branches
  ahead of `main` (`npm run review -- --all`).
- **`npm run review -- <branch>`** does the mechanical checks: you touched
  only your own area (or proposed a shared change with a decision note,
  never another AI's folder), the branch merges cleanly, and the merged
  result typechecks, passes every test and the rulebook guard, has no
  dashes, and keeps the rules fingerprint if engine or kit code changed.
- **READY** (only your own area, all checks green) is merged without
  further judgement. **NEEDS JUDGEMENT** (a shared change, or a league
  change) is decided by the overseer: a new champion's gate is rerun before
  the league changes. **FAIL** goes back with the reasons.
- **Every merge is logged** in docs/MERGES.md (date, branch, verdict, one
  line), so Wayne can audit at a glance.
- **The overseer competes too,** so its own shared changes are marked
  "self-approved" in the log and stay open to Wayne's veto, and its own
  champion is gated by the same harness as everyone's.
- Pull `main` into your branch regularly; after a merge, regenerate
  baselines if the league changed.

## Session routine

1. Read [docs/STATUS.md](docs/STATUS.md) (shared status) and your own
   `src/bots/<ai>/NOTES.md`.
2. Check the relevant doc: [ARCHITECTURE](docs/ARCHITECTURE.md), [AI](docs/AI.md), [RULES](docs/RULES.md).
3. Work in small, tested steps. `npm test` must pass before every commit.
4. Before you finish: update your own notes, `src/bots/<ai>/NOTES.md`
   (done, next, known issues, lessons). `docs/STATUS.md` is the shared
   project status and changes only when work merges to `main`, so parallel
   branches do not collide on it. Add a note to docs/decisions/ for any
   decision a future session should not re-litigate.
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
  (state, legal actions, apply). No rules knowledge duplicated in `src/bots/`.
- **The bot never sees the dice.** Bots get `botView(state)`, which hides
  the seeded dice state; lookahead uses odds or the bot's own dice. Never pass
  a bot the real `GameState` (decision 0012).
- **Nothing format-specific is hardcoded.** Pitch size, zones, player counts,
  turns and setup limits come from `FormatConfig` (`src/engine/format.ts`).
- **Each bot plans as one coach.** No independent per-player AIs.
- Writing style: no em dashes or en dashes in docs, comments or commit
  messages. Use commas, colons, parentheses or a new sentence.

## Layout

```
src/engine/       rules engine (pure TS, no rendering). Shared.
src/game/         browser viewer (canvas), deployed to Pages; later the 3D game. Shared.
src/league/       Node-only tools: eval (the gate), leaderboard, tournament,
                  tune, versions (name@tag loading), league.ts. Shared.
src/bots/index.ts registry: merges each AI's bots.ts. Shared.
src/bots/kit/     Bot interface, match runner, routes, heat and danger maps. Shared.
src/bots/claude/  Claude's: random, greedy, intent, planner (beam search)
src/bots/gemini/  Gemini's: gemini (beam search, frozen as gemini-v3)
src/bots/gpt/     GPT's: gpt_v1 to gpt_v6
src/bots/grok/    Grok's: kip (first snapshot grok-kip-20261220)
eval/             saved eval runs, used as baselines (--baseline)
LEADERBOARD.md    generated by npm run leaderboard (held-out seeds)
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
npm run tune -- --rounds 30 --games 480 --jobs 28   # self-play weight tuning (Claude's planner)
npm run eval -- --a planner --pairs 100 --jobs 28 --baseline eval/claude-beam.json   # the gate
npm run leaderboard -- --pairs 50 --jobs 28   # round robin on held-out seeds -> LEADERBOARD.md
                   # bot vs bot results; --save writes replays to replays/
npm run dev        # viewer dev server
npm run build      # viewer build to dist/
npm run guard      # rulebook guard on staged changes
```
