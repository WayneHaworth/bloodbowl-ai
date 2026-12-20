# Status

Update this file at the end of every session.

**Phase:** 6 in progress. One repo for four AIs (Claude, GPT, Gemini, Grok) with a shared league; beam search in; defence and tempo next
**Edition:** Third Season (decision 0011)
**Last updated:** 2026-12-20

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
- Phase 1 engine core: `newGame`, `legalActions`, `apply` (src/engine).
  A stack machine of plain-data steps pauses on prompts for real decisions
  (re-roll, block die, push square, follow-up, touchback) and automates the
  obvious ones. Covers setup, kick-off with the Sevens event table, move,
  dodge, rush, stand up, pick-up, Secure the Ball, block and blitz with
  assists, pushes and crowd, armour and Sevens injury, pass, interception,
  catch, bounce, throw-in, hand-off, turnovers, touchdowns, drives, halves.
  Human and Orc Sevens rosters with the Veteran lineman. Coverage table in
  docs/RULES.md.
- Tests: 18 scripted-dice rule scenarios (`rules.test.ts`, built with the
  `scenario.ts` helper) and property tests that play 220 complete random
  games checking invariants after every action, plus a determinism check.
- Bots cannot see the dice: `botView(state)` hides the seeded dice state and
  `apply()` refuses to roll hidden dice (decision 0012, `view.test.ts`).
- Phase 2: `Bot` interface (sees only `botView`), random and greedy bots,
  a shared match runner that records replays (seed plus actions), the Node
  tournament harness (`npm run tournament`), and the viewer: play against a
  bot, watch bot vs bot at four speeds, scrub through any game, download and
  open replays. Viewer controls are derived from `legalActions`; on a
  portrait phone the pitch is drawn upright. Greedy beats random 40 of 40;
  greedy mirror games split evenly. About 0.1 s per game.

- Phase 3: roll rules pulled into `src/engine/checks.ts` and shared by the
  engine and the new odds module (decision 0013). Odds for rolls, sequences
  with re-rolls, blocks, armour and injury, passes; simulation tests prove
  they match the engine. Risk-based routes and heat maps in `src/bots/kit/`. The
  viewer's "AI view" menu overlays move odds, tackle zones, threat, safe
  squares and pass lanes; tap a player to see the board through their eyes.

- Phase 4: blitz danger map (`src/bots/kit/danger.ts`), checked against
  simulated blitzes. The `intent` bot (`src/bots/claude/intent/`): six intentions
  (Score, Stall, Cage and advance, Recover, Blitz the carrier, Screen), an
  orchestrator that holds an intention for the turn and across turns until a
  trigger, roles by distance, and risk ordering (safe actions first, then the
  risky one whose failure costs least). Against greedy over 100 games: 49
  wins, 34 draws, 17 losses; 20 of 20 against random. About 0.5 s per game.
  The viewer shows each bot's plan and now defaults to intent.
- Phase 5: the `planner` bot (`src/bots/claude/planner/`). For each activation it
  lists plausible plans for every player, imagines each one's outcomes (a
  failed roll ends the turn there), judges the resulting boards with one
  evaluation (material, our ball's progress against the carrier's blitz
  danger, their carrier's reach through our tackle zones, loose ball), and
  looks one activation deeper for the best six. Risk ordering and hand-offs
  come out of the search, not out of rules. Over 100 games: 29 wins, 57
  draws, 14 losses against intent; 66, 27, 7 against greedy. About 1.2 s per
  game. The harness gained `--jobs` for parallel games. The viewer now
  defaults to the planner (intent as the Watch mode opponent).
- Phase 6 groundwork: the planner judges block dice, pushes and follow-ups
  by the boards they leave (no more "always follow up"). All planner numbers
  in one `Weights` set with bounds. `npm run tune`: a self-play hill
  climber on a reusable worker pool, judged by touchdown margin. First run,
  30 rounds and 14,400 games: no change beat the defaults, so the weights
  are not the bottleneck. Fixed: blitz danger ignored that a knocked-down
  opponent must spend 3 movement standing up.
- Benchmark league: frozen bots (`planner_v5`, and Gemini's independent
  `gemini_v3`; since replaced by git tags, see below). `npm run eval` plays every seed from both sides
  over every race matchup and gates a change by comparing runs seed by seed
  (`--out`, then `--baseline`). Baseline in `eval/planner_v5.json`.
- Whole-turn beam search (`src/bots/claude/planner/beam.ts`): sequences of three
  activations, best six kept per step, candidates made fresh on every
  imagined board. Gate PASS: league margin +0.068 per game (p = 0.001);
  against gemini_v3 from -0.128 to -0.067, against intent from +0.092 to
  +0.215.
- One repo for three AIs (decision 0014): `src/engine`, `src/game`,
  `src/league`, and `src/bots/{kit,claude,gemini,gpt}`. GPT's engine helper
  refactor adopted (280 games identical before and after). Frozen versions
  are git tags (`claude-v5`, `claude-beam`, `gemini-v3`, `gpt-v4`) loaded as
  `name@tag`. League: claude-beam, gemini-v3, gpt-v4, intent. Leaderboard on
  held-out seeds in LEADERBOARD.md.
- First leaderboard (held-out seeds, 3,000 games): gpt_v4 83.8% points,
  gemini-v3 51.9%, planner (claude-beam) 50.4%, intent 39.8%, greedy 24.1%.
- On 2026-12-19 the league was planner@claude-beam, gemini@gemini-v3, gpt_v5@gpt-v5,
  intent@claude-beam (decision 0017). gpt_v5 leads the leaderboard at 84.4%.
  Baselines made against the old league need regenerating before their next gate.
- Viewer play aids (decision 0016): risk map and chalked route with dice,
  block odds, player card, plain-English log and turnover banners, undo
  before dice, risky-move and end-turn checks, and a Hint from the planner.
- Claude oversees merges (decision 0015): `npm run review` checks a branch
  mechanically; every merge is logged in docs/MERGES.md.
- Tried and rejected: assist moves with dice-aware blitz squares, plus crowd
  surfs in the imagined outcomes. League change +0.006 per game (p 0.77),
  slightly worse against gemini_v3. Not adopted.

- On 2026-12-20 Wayne delegated this review to GPT. Added the optional
  3D tabletop, team miniatures, position coach and standalone mobile lab.
  The desktop viewer defaults to 2D. The separate Touch Lab site still
  hosts the five mobile views. Run npm install in older checkouts.
- GPT v6 passed the outgoing league gate again (+0.092 TD per game, z 4.38).
  Grok joined as a fourth owner with Kip v15. Current league seats are
  planner@claude-beam, gemini@gemini-v3, gpt_v6@gpt-v6 and kip@grok-v15.
  Decision 0026 retires Intent and Greedy. Historical opponents remain
  available by name. Refresh incomplete baselines before gating.
  Claude's pending planner seat and CPU changes remain separate.

## Next

1. Close the gap to the top coaches. As a historical reference, GPT v4 beat the
   beam planner 424-122-54 over 600 games, 1.60 touchdowns a game to 0.42.
   It scores within a turn of gaining the ball; we hold it for 3 to 5. Our
   defence after the kick-off lets runners through, and our players make
   about 18 moves a game to its 40. Priorities: defensive shape on their
   drive (deep safety, screen lanes, mark and hit the carrier), faster
   scoring with the ball, then player values, re-roll decisions, setup and
   kick-off.
2. Retune weights against the league once the new behaviour is in.
3. Check the `VERIFY` approximations listed in docs/RULES.md.
4. Deferred rules: fouls, jumping over prone players, stalling, weather,
   remaining kick-off events, Distracted.
5. Re-check the 11s `verify` format rows against the snapshot.

## Known issues

- Switched to Third Season; the 2020 books in `reference/` are superseded.
  The 2025 rules come from a local snapshot of an unofficial transcription
  (core rules, Spike! Journal 19 to 23, team rosters), covered by the guard.
  No official 2025 rulebook yet.
- Rulebook extracts come from fan-shared PDFs; the text extraction on some
  pages interleaves columns, so search both the layout and reading-order
  extracts when looking something up.
- `passCompletion` treats inaccurate passes as failures and lets the pass
  and the catch draw on the same team re-roll pool; both slightly rough.
- Greedy bot is a baseline only: it huddles around the carrier, never
  passes, and rarely scores. Not representative of the real AI.
- Viewer setup: the default formation cannot be adjusted afterwards (the
  engine applies it in one go); manual placement works from scratch.
- The desktop app's preview tool reads the home folder's launch config and
  refuses this project's folder, so viewer checks happen on the live Pages
  site after a push.
- Several kick-off events are logged but not applied (they need player
  moves). Random games run about 0.1 s each, mostly `structuredClone`;
  fine for now, revisit before self-play tuning.
- The engine does not yet have the Third Season stalling rule, so the Stall
  intention is not penalised. Weigh it once the rule is in.
- Bot plans are shown live only; replays do not record them.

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
