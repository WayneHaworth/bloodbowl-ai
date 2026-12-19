# AI design

Goal: average club-player strength, played in a human shape. Two layers.

## Core: plays well, in a human shape

The core produces a **ranked list of candidate plans** for the whole turn.

- **Heat maps:** tackle zones, threat range (who can reach where this turn
  and next), safe squares, pass lanes.
- **Probability helpers:** chance of each roll succeeding given modifiers and
  skills; chance of a whole action sequence succeeding, including rerolls.
- **Pathfinding with odds:** cheapest path by risk, not distance, accounting
  for dodges and going for it.
- **Intention vocabulary:** named, reusable goals a human would recognise:
  cage up, blitz the carrier, screen, stall, foul, surf, cage break, score.
- **Orchestrator:** commits to an intention for several turns instead of
  re-deciding from scratch each turn. Changes plan only when the situation
  changes enough (this is a big part of looking human).
- **Turn planner:** orders actions safest first (the classic "risk ordering"
  habit), computes expected value over dice outcomes, and checks what the
  opponent can punish next turn before committing.

One planner owns the whole turn. No per-player AIs.

**Built so far (Phase 3):**

- Odds (`src/engine/odds.ts`, decision 0013): single rolls, whole sequences
  with re-rolls spent sensibly (skills, Veteran, then team), block outcome
  chances with the chooser picking well, armour and injury chances, pass
  accuracy, interception risk and catch chances. Checked against the engine
  by simulation.
- Routes (`src/bots/kit/pathfind.ts`): safest route to every reachable square,
  with its chance, dodges and rushes. About 1 ms per player.
- Heat maps (`src/bots/kit/heat.ts`): tackle zones, threat next turn (who could
  get next to a square), safe squares, pass lanes.
- The viewer's "AI view" draws any of these over the pitch, for the selected
  player or the side to act.

**Fair play:** the bot only ever sees `botView(state)`, which hides the dice
(decision 0012). Lookahead uses odds or the bot's own dice, never the game's.

## Phase 4: intentions and orchestrator (built)

**Blitz danger (built):** `src/bots/kit/danger.ts` gives, for any player and
square, the chance that player is knocked down there during the opponent's
next turn. Opponents already adjacent may each Block; one other opponent may
Blitz, arriving by its safest route (rushes and dodges priced) with movement
to spare for the block, which costs a square. A simulated blitz through the
engine matches the prediction. This is the number behind "where is the
carrier safe?" and "is this cage good enough?".

**Intentions.** Named goals a human coach would recognise. Each one reads
the situation, says how well it fits (a score), and when chosen hands out
roles and target squares for this turn.

| Situation | Intention | Idea |
| --- | --- | --- |
| We have the ball | Score | Carrier can reach the end zone this turn at acceptable odds |
| We have the ball | Cage and advance | Carrier forward to a low-danger square, corners around it |
| We have the ball | Stall | Ahead or level late in the half: keep the ball safe, score on the last turn |
| We have the ball | Pass play | Get the ball to an open receiver (agile teams) |
| They have the ball | Blitz the carrier | Best blitz on the carrier if the odds are worth it |
| They have the ball | Cage break | Knock corners down, then blitz |
| They have the ball | Screen | A spaced line that slows the drive and denies pass lanes |
| Ball loose | Recover | Secure or pick up, protect the square first if possible |
| Any | Grind | Free blocks that thin the opposition when the ball is not at stake |

**Orchestrator.** Each turn it measures the situation (possession, carrier
danger, distance to score, turns left, score difference, players on the
pitch), scores the intentions, and keeps the current one unless a trigger
fires or another scores clearly better (a margin, so it does not flip-flop).
Triggers: possession changes, the carrier goes down, a touchdown becomes
possible, a new drive or half. Committing for several turns is a large part
of looking human. The current intention is kept in bot memory and shown in
the viewer, so a replay explains what the bot was trying to do.

**Roles.** Who does what is chosen by fit and distance (closest suitable
player takes a cage corner), never by roster number, which is the greedy
bot's biggest tell.

**Built.** `src/bots/claude/intent/`: `situation.ts` (what the orchestrator reads),
`plays.ts` (candidate activations with chance and expected value, in
"touchdown = 10" units set by hand until Phase 6), `intentions.ts`,
`orchestrator.ts` and `index.ts` (the bot and its risk ordering). Positioning
moves are priced without team re-rolls; scoring, pick-ups and blitzes count
one. Results are in docs/STATUS.md.

**Deliverable (as planned).** An `intent` bot in the registry: orchestrator plus simple
per-intention execution (safest-first ordering, routes, danger checks).
It must beat greedy clearly in the harness. Phase 5 replaces the simple
execution with a turn planner that weighs whole action sequences by
expected value.

## Phase 5: turn planner (built)

`src/bots/claude/planner/`. The orchestrator still picks the intention (it decides
stalling and explains the plan); the planner decides the actions.

- `imagine.ts`: each plan (activate a player, walk a route, finish with a
  block, pass, hand-off or pick-up) splits into outcomes with chances: a
  failed roll, each block result, a dropped catch. A turnover ends the turn.
- `evaluate.ts`: one judgement of a board if our turn ended now. Material on
  its feet; our ball worth possession plus progress (with time pressure)
  minus blitz danger times what losing it costs; their ball worth minus how
  far their carrier can get through our tackle zones; a loose ball by who
  reaches it first.
- `search.ts`: list plans, score each by its outcomes, look one activation
  deeper for the best six, and end the turn when nothing beats stopping.
  Boards where the turn goes on also count most of the unfinished cage and a
  small value per player still to act, which is what pushes risky actions
  later in the turn.

What came out of it without being written as rules: safe actions before
risky ones, hand-offs to faster players (more for Humans than Orcs),
blitzes on cage guards rather than only the carrier.

**Prompts.** Mid-action questions (which block die, where to push, whether
to follow up) are judged the same way: the planner compares the boards each
choice leaves. Re-roll prompts still use the shared rules in
`src/bots/claude/prompts.ts`, which greedy and intent keep using for all prompts.

## Phase 6: self-play tuning

Every number in the planner's judgement lives in `Weights`
(`src/bots/claude/planner/evaluate.ts`) with bounds in `TUNABLE`. `npm run tune`
runs a noisy hill climber (`src/league/tune.ts`): each round nudges two or
three weights, plays the nudged planner against the current best over
paired seeds (each seed from both sides) on worker threads
(`src/league/pool.ts`), and keeps the nudge only if its average touchdown
margin is more than two standard errors above zero. Touchdown margin
rather than wins because planner games are mostly draws. Results go to
`tuning/best.json` and `tuning/log.jsonl`; adopted weights are copied into
`DEFAULT_WEIGHTS` by hand, so the code stays the source of truth.

**First run (2026-12-19):** 30 rounds of 480 games, 14,400 planner games in
28 minutes. No nudge was kept: every round landed within about 0.05
touchdowns per game of the defaults, inside the noise, including large
changes (holding the ball worth 1 instead of 3, progress 0.1 instead of
0.3, danger 50% heavier). The planner is insensitive to its numbers, and
two games in three are draws: what limits it is behaviour the judgement
cannot express (players with no job stand still, little passing, a two
activation search), not the balance of what it can. The log is in
`tuning/log.jsonl`.

Limits, by design for now: it tunes against itself (with the benchmarks as
a check afterwards), so it can drift into habits that only beat itself; it
changes numbers, not behaviours the judgement cannot express.

## Benchmark league and beam search

Changes are judged against fixed opponents, not against themselves:
the league (`src/league/league.ts`) holds frozen bots loaded from git tags
(`planner@claude-beam`, Gemini's `gemini@gemini-v3`, GPT's `gpt_v4@gpt-v4`,
`intent@claude-beam`), and `npm run eval` plays each seed from both sides
across every race matchup. A change is adopted when, seed by seed against the previous run,
it improves the league margin with p < 0.05 and gets significantly worse
against no single opponent.

The planner's search is now a beam over whole turns (`beam.ts`): sequences
of up to three activations, each carrying the chance it has survived
without a turnover and the value banked by branches that ended early. The
best six sequences survive each step (at most two per first move), and each
step makes its candidates fresh on the imagined board, so one activation can
set up the next. The first move of the best sequence is played and the
search runs again from the real board.

## Style layer (Phase 7)

Picks from the core's candidates rather than always taking the top one.

- **Difficulty temperature:** softmax over candidate scores.
- **Human-shaped mistakes:** forgetting a reroll was used, mis-ordering a
  risky action first, overlooking a far-away threat. Mistakes a person makes,
  not random noise.
- **Personalities:** risk appetite, violence, patience.
- **Pacing:** think time that scales with how hard the decision is.

## Evaluation and tuning

- Baselines (Phase 2): random bot, greedy bot.
- Node tournament harness plays thousands of games headless.
- Phase 6: evolutionary tuner over evaluation weights via self-play.

## Prior art

- Justesen et al., "Blood Bowl: A New Board Game Challenge and Competition
  for AI" (CoG 2019); the botbowl framework and tutorials.
- Justesen et al., "Playing Multi-Action Adversarial Games: Online
  Evolutionary Planning versus Tree Search" (2017).
- Pezzotti, "MimicBot" (2021).
- Jervis Fantasy Football (cmelchior.github.io/jervis-ffb).
- Maia chess (human-like play by rating band), for the style layer.
