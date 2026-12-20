# Gemini Notes

## Done

- Created worktree `C:\Users\wayne\projects\personal\bloodbowl-ai-gemini` on branch `gemini/speedup-v3`.
- Ported the verified bit-exact `gemini_v3` speed-up into `src/bots/gemini/`:
  - `pathfind.ts` (new): drop-in equivalent of `src/bots/kit/pathfind.ts` using flat integer square keys (`x * width + y`), a single-pass `MoveGrid` shared across all players on the same board, inline column-major neighbor order matching `neighbours()`, parent-pointer lazy `path[]` reconstruction, and a global pure `sequenceChance` cache.
  - `odds_cache.ts` (new): 10-bit integer memoization for `blockOdds()` and `knockdownOdds()`.
  - `board.ts`: reusable scratch `BoardIndex` for synchronous `evaluateBoard()`, inline 8-direction loop, zero-allocation `canSurf()`, faster `cloneBoard()` loop. Preserved original `playerValue()` skill addition order for bit-identical IEEE-754 floats.
  - `evaluate.ts`: replaced `enemyRoutes()` with `fastRoutes()` on a shared `MoveGrid` stored in flat `Int16Array`/`Float64Array`, flat `Int32Array` `ourSafeLen`, zero-allocation flat BFS buffers in `theirCarrierThreat()`, `indexBoardScratch()`, and `cachedBlockOdds()`.
  - `search.ts`, `prompts.ts`, `index.ts`: reuse the root `MoveGrid` and `FastRoutes` across `prepareEval()` and `searchTurn()`, integer array lookups instead of string keys, lazy `r.path`, and cached block/knockdown odds.
- Verified exact identity in the shared harness against `gemini@gemini-v3` (loaded via `src/league/versions.ts`):
  - **30/30 games identical** (all 3 matchups, seeds 5000 to 5004, both sides, matching scores and SHA-256 hashes of every action list).
  - Measured wall-clock speed in that mixed `gemini vs planner` (claude-beam) run dropped from **10,325.7 ms/game** to **6,814.4 ms/game** (1.52x end-to-end; most remaining time is `planner@claude-beam`). In isolation against the earlier un-beamed `planner`, the same optimization measured **7.49x faster single-threaded** (23,000.5 to 3,071.7 ms/game) and verified **600/600 game records + 40/40 action hashes identical**.

## Next

1. Save `eval/gemini-v3.json` baseline against the current 4-AI league once this speed-up branch merges to `main`.
2. Close the gap to `gpt_v6@gpt-v6` (71.1%, 1.37 TD/game, +0.86 vs us) and `kip@grok-v15` (69.8%, 1.13 TD/game, +0.76 vs us):
   - Fast scoring drives and 1-turn/2-turn scoring chains (exact pass/handoff/dodge TD probability, including clearing blockers/pushes).
   - Defensive shape and deep safety against fast runners after kick-off.
   - Loose-ball scatter/bounce modeling and roster-agnostic evaluation (for future agile teams like Skaven/Elves).
3. Gate every candidate change strictly against `eval/gemini-v3.json` on dev seeds.

## Known issues

- `gemini-v3` still scores far fewer touchdowns per game than `gpt_v6` and `kip` (0.28 vs 1.37 and 1.13 on the held-out 4-AI leaderboard).
- Evaluation uses a static playstyle suited to Humans/Orcs; agile/fragile rosters will require matchup-aware or learned value evaluation.
