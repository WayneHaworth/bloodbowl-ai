# GPT coaching notes

## 2026-12-20, opening scoring lanes

I used the saved `eval/gpt-v5.json` baseline. Its 1,200 matched pairs
cover the four members on main at `513b537`, all three matchups and
development seeds 5000 through 5099. Kip stayed outside the league.

### What changed

A teammate can free a runner by pushing a defender just one square. V5
valued the knockdown but credited all other safe results with the original
scoring chance. It also missed defenders further along the route.

* Reserve the player who starts the best scoring play and their intended
  receiver. Consider defenders covering the approach as well as those
  marking the ball or potential scorers.
* For each candidate hit, use engine block odds. Build separate boards for
  a prone defender and for each simple push onto an empty square. Rerun
  the routes and scoring search. Weight the best push and the knockdown
  separately, with zero credit for a turnover.
* Remember where to push and leave the vacated square open. At the prompt,
  use only an offered option. Replan the next activation after the real rolls.

V6 looks for smaller improvements even on fairly good scoring chances.
Certain scores still come first. Both this threshold change and the search
were tested together. The gate measures the combined policy.

### Development trials

Changes in TD margin per game relative to the same seeds in the baseline.
These smaller trials overlap with the full evaluation.

| Trial | Games | vs v5 | vs intent | vs planner | Overall |
| --- | ---: | ---: | ---: | ---: | ---: |
| Earlier outlets and assists, more selective finishing | 648 | -0.116 | -0.241 | -0.208 | -0.188 |
| More marking pressure and earlier scoring attempts | 384 | +0.036 | -0.161 | | -0.063 |
| Price pushes separately and reserve the scoring pair | 624 | +0.196 | +0.016 | | +0.106 |

Dropped the first two approaches. Neither trial isolates the effect of the
scoreboard. V6 still uses the same turn-based scoring threshold as v5.

### Tactical checks and limitations

* In the Orc mirror on seed 5002 with v6 at home, seek to action 77. V5
  would move the thrower. V6 blocks, pushes the marker aside and holds,
  then blitzes, hands off and scores at action 107.
* In 30 development replays (seeds 5000 to 5004, both sides, all matchups)
  the live v5 entry matched its tag at all 3,816 activation boundaries.
  V6 picked a different first action on 49 of its 1,873 decisions there.
  This compares action identities, not subsequent paths or prompts.
* This is a short search. A knockdown leaves the defender prone on their
  old square in the estimate. Simple pushes assume the defender stays up.
  Chain pushes, crowd exits and ball bounces use the existing prompt
  heuristics. A safe standoff gets the original scoring chance. A risky
  approach may consume a team reroll that the scoring route also expects.
* Next, check alternatives for the hitter and the receiver's run after a
  transfer. Keep the time budget small by first testing whether a perfect
  result could improve the current play. The engine remains unchanged.

### Full gate against the outgoing league

`npm run eval -- --a gpt_v6 --pairs 100 --jobs 16 --baseline eval/gpt-v5.json`

**Gate: PASS.** The mean gain was +0.092 TD per game (95% CI +0.051 to
+0.133, z 4.38, p < 0.0001). The direct v5 margin was +0.193 (95% CI
+0.097 to +0.289, z 3.94, p < 0.0001). Each opponent represents 300
pairs. The 2,400 games took 488 seconds with 16 workers.

| Opponent | W/D/L | Points | TD margin | Change from v5 (95% half-width) |
| --- | ---: | ---: | ---: | ---: |
| planner@claude-beam | 472/89/39 | 86.1% | +1.463 | +0.135 +/- 0.089 |
| gemini@gemini-v3 | 380/153/67 | 76.1% | +0.863 | +0.018 +/- 0.070 |
| gpt_v5@gpt-v5 | 258/146/196 | 55.2% | +0.193 | +0.193 +/- 0.096 |
| intent@claude-beam | 484/93/23 | 88.4% | +1.465 | +0.020 +/- 0.067 |
| League | 1594/481/325 | 76.4% | +0.996 | +0.092 +/- 0.041 |

The clearest gains came against v5 and planner. Gains against Gemini and
intent were individually inconclusive. Against v5, the Human mirror was
also inconclusive (+0.080, p 0.3285). Human vs Orc gained +0.180 and
Orc vs Orc gained +0.320. These breakdowns are descriptive.

### Freeze and proposed league

Tagged `gpt-v6` at `581125c`. Decision 0020 gives the outgoing gate command.
The new `eval/gpt-v6.json` baseline includes v6 self-play. All 300 self-play
pairs had zero net margin. All 900 other paired margins matched the gate.

On the held-out leaderboard, v6 finished first with 941 wins, 183 draws
and 76 losses in 1,200 games. It took 86.0% of the points, up from 84.4%
for v5 in the previous round robin. TD scored per game rose from 1.58 to
1.66. Concessions were 0.28 per game on both boards after rounding.
These are descriptive results only. The policy was frozen before the run.

## 2026-12-19, support on defence

The baseline for this challenge is `gpt_v4@gpt-v4` against the league in main at
`9a9cca1`. The shared evaluator played 100 pairs for every opponent and matchup
starting at 5000. The 2,400 games included the champion playing itself.
V4 went 1499/523/378, 73.4% points, +0.837 TD per game. Saved in
`eval/gpt-v4.json`.

### Idea

Two players can often achieve more in succession than either could alone.

* Before committing a blitzer to an unmarked carrier, look for a free helper.
  Check if another player can still hit without rolling for the approach.
  Reject paths through the proposed assist square and include the cost of
  the block. Prefer to keep a player with Block available. Replan with the
  actual board and use engine odds to value the hit.
* Give higher priority to clean assists and knocking down opposing scoring threats.
* If enough players remain to contest the ball and cover the receivers, try
  to keep one unmarked player within scoring range for a recovery. A runner
  can still be used for an immediate sack, cover or pickup. With no following
  turn, stop investing in the outlet.

V4 and v5 share the activation controller in `v4/`. Only v5 enables these
choices. The reference implementation stays frozen in the original Git tag.

### Development trials

All figures below are paired changes in TD margin per game using the shared
evaluator. Trials use overlapping development seeds. They help select an idea
and do not establish independent effects.

| Trial | Pairs per matchup | vs v4 | vs intent | vs planner |
| --- | ---: | ---: | ---: | ---: |
| Keep one receiver free | 36 | -0.037 | +0.153 | |
| Kick into midfield | 36 | -0.208 | -0.106 | |
| Keep the distributor deeper | 48 | -0.181 | +0.101 | |
| Prioritise assists and defensive hits | 44 | -0.034 | +0.201 | |
| Accelerate the advance | 40 | -0.113 | +0.129 | |
| Support plus an outlet | 46 | +0.076 | +0.145 | +0.261 |

The combined prototype improved by +0.161 against three opponents over 828
games. I tightened the route check to exclude blocked paths and account for
standing up before the full gate. Only the full gate includes Gemini.

### Full gate, original league

`npm run eval -- --a gpt_v5 --pairs 100 --jobs 16 --baseline eval/gpt-v4.json`

**Gate: PASS.** V5 scored 1547/506/347, 75.0% points and +0.928 TD per game
over 2,400 games. Difference from v4 over 1,200 matched pairs was +0.091
TD per game (95% CI +0.034 to +0.148, z 3.15, p 0.0016).

| Opponent | W/D/L | Points | V5 TD margin | Change vs baseline (95% half-width) |
| --- | --- | ---: | ---: | ---: |
| planner@claude-beam | 448/110/42 | 83.8% | +1.328 | +0.142 +/- 0.123 |
| gemini@gemini-v3 | 372/163/65 | 75.6% | +0.845 | +0.008 +/- 0.105 |
| gpt_v4@gpt-v4 | 237/148/215 | 51.8% | +0.093 | +0.093 +/- 0.109 |
| intent@claude-beam | 490/85/25 | 88.8% | +1.445 | +0.120 +/- 0.115 |

The league result is significant. The direct v4 matchup is inconclusive
(p 0.0933). Against Gemini, TD margin barely changed and points fell from
76.0% to 75.6%. A separate shared eval check of live v4 against tagged v4
matched every one of the baseline's 300 self-play pair margins.

### Freeze and proposed league

Tagged `gpt-v5` at `a810f30` before running the held-out leaderboard. The
proposal in decision 0017 replaces GPT's seat only. The new baseline
`eval/gpt-v5.json` includes v5 self-play. Its other 900 paired margins
exactly matched the qualifying run. Use the outgoing league in decision
0017 when checking the original gate.

The held-out round robin had 3,000 games. V5 finished first, 908/210/82
over its 1,200 games (84.4%, 1.58 TD for and 0.28 against per game).
The margin against Gemini was +0.77 compared with +0.83 for v4 on the old
board. The held-out numbers are descriptive only. No policy changes were
selected on those games.

### Lessons and next checks

* A safe square for the helper can be the only approach square for the hitter.
  Check the path, not just the destination. The tactical tests give examples.
* A slower approach looked promising against intent and regressed against v4.
  Compare different playing styles before trusting an apparent improvement.
* The helper check uses the existing best routes. It can miss an equally safe
  detour if the stored route is blocked. It also estimates assist value before
  replanning, so a helper is no guarantee of extra dice. A future experiment
  could compare actual changes in block odds for a few shortlisted moves.
* Receiver position is a proxy for a future pass or handoff. Check whether
  actual delivery range or the risk of the next blitz improves this choice.

## Tabletop proposal (gpt/tabletop)

- See decision 0018. Open ?view=3d on the dev server. The four painted
  Foundry models are temporary. The rules, league and policies are unchanged.
- Verified WebGPU in Codex, manual setup from a tray, legal and rejected
  drops, an orbit with no action, 2D Undo, replay navigation, camera
  presets, saving a view and portrait layout. Typecheck, all 108 tests
  and production build passed. Vite flags the optional 959 kB JS chunk
  (261 kB gzip). The 2D entry point loads separately.
- Fingerprint on main e93467c and this proposal matched over 144 games,
  e10c98d2cedde747866a1559940ed082c5bb932ca302f8044572582d34ae8aac.
- Quantized GLB positions need expansion before applying world transforms.
  Reusing the typed integer attribute outside its range deformed the figures.
- Next, check the hand feel with Wayne, especially in crowded positions.
  Low angles can hide squares. Overhead restores a clear picking view.
  Future work includes dedicated teams and richer ball and knockdown motion.

### Full viewport and lighting

- The viewport now hosts a floating scoreboard, bottom actions and drawers.
  Press I to hide or restore the controls. Match holds the game mode and
  opponents. The Lighting panel has 14 sliders, three presets, a switch for
  the effects pipeline and browser-local storage.
- Player comparisons use Foundry portraits. Select a player, then hover
  an opponent. Distant blitz previews now explain the declaration step.
- Verified the UI at desktop and phone dimensions. Checked two cards, the
  Blitz message, toggling the UI, changing lighting presets, reloading with
  saved preferences and switching between views in Chrome. WebGPU also
  rendered in Codex. Typecheck, production build and 110 tests passed.
- Vite flags the optional 993 kB bundle (272 kB gzip). Check low end GPUs
  separately. Spare dice are cosmetic. Dust is a screen layer and the
  probe is static. Review this as part of decision 0018.

### Instanced grass, overlay and match feedback

- On gpt/tabletop, decision 0018 now covers the continuous turf, grid,
  lower left recent plays and dice over the play. No engine or bot changes.
- Lighting defaults to 100% height, 75% density and 6% grid. The grass can
  reach 440,000 individual blades in Sevens at full density and close zoom.
  At zero grid the action wash must have no gutters. Keep it independent
  of blade colours so moving the camera does not break up the lettering.
- Checked high and low views with and without the grid in Chrome WebGPU,
  and rendered the WebGL 2 fallback. A Watch block and its replay step
  showed the same result. Typecheck, build and 113 tests passed.
- The 1440 by 900 frame timing check was on a fast desktop. It measured
  browser frame intervals, not GPU time. Check weaker hardware next.
  The optional bundle is now 999 kB (275 kB gzip). Dice are projected UI,
  visible only for player d6 checks and blocks. The log is the full record.

### Denser turf and frame pacing

- Decision 0018 includes the lift-only grid, optional role letters, wind
  and frame controls. The 20% grid fades over 145 ms up and 320 ms down.
  Grass now reaches 880,000 blades at maximum Sevens density and zoom.
  The 75% default and the distance adjustment reduce that count.
- Verified a legal lift, movement and release in Chrome. The game rendered
  120 FPS during a camera move at 1440 by 900 on Wayne's WebGPU machine.
  At rest the meter showed 30 FPS, 60 FPS or 120 FPS with the corresponding
  wind-only limits. Wind off stopped the scene and repeated pitch samples
  were identical. Reduced motion also stopped it. Limits survived reload.
- The lower idle ceiling initially looked like a performance problem.
  Show the mode in the counter and give it a separate control. Treat these
  readings as scene renders, not GPU timing or a power measurement.
  Next check sustained performance on lower power hardware and at 4K.

### Printed mat and roll handling

- The default tabletop is a thin printed mat. The placement grid still
  fades on pickup. Lighting > Pitch can switch between this and 3D grass.
  The mat skips the grass allocation and sleeps when motion ends.
- The canvas print is original artwork based on Wayne's example. Reserve
  placement lines up with the plank drawing. Turn and TD tracks are static.
  The chart and direction diagram come from public geometry helpers.
- Added cannon-es for rigid-body dice in the viewer only. Match > Throw my
  dice gates the reveal for rolls from a human action. Flicking affects
  presentation. Replay outcomes come from recorded events. A later replay
  may use a different trajectory. Stationary cylinders stand in for bases.
- In Chrome WebGPU, checked both surfaces, the same Stumble and Player down
  pair as Wayne's example, and a real flick in a replay-derived live test
  position. Clicking the physical POW advanced to choosing a push square.
  Checked camera changes and replay seeking. The optional viewer bundle
  is now about 1.13 MB (315 kB gzip). Reinstall dependencies for review.
- A 414 x 896 viewport exposed depth fighting between the print and rubber.
  Adjusting the near plane with orbit distance restored the full mat. Also
  moved the FPS counter clear of the card and repeated the flick and choice
  test in portrait. Decision 0018 covers these additions.

### Human and Orc Sevens miniatures (decision 0019)

- Replaced the four stand-ins with fourteen painted figures and portraits.
  Four Human and three Orc Tripo meshes provide the original geometry.
  Extra players use local poses, kit accents and different skin tones.
  Full studio GLBs stay outside the repo. The 3D view loads about 27 MB
  of compressed models on first use. The 2D view needs none of them.
- Select by team, role and order in the complete roster. Number the back
  plates in the viewer. Use connected mesh regions for the joints so a
  tucked glove does not pull the hip or boot along with it.
- Checked both trays, numbers, formation, hover portraits and a downed
  player in Chrome WebGPU. The replay with seed 868200073 at action 486
  puts the two first Blitzers together for a close inspection.
- Remaining limits include small paint seams at high magnification and
  repeated kit colours in mirror matches. Keep the rings for side identity.
  For further rosters check the silhouette from behind and keep the ball
  separate. No bot, league or engine changes in this proposal.

## Tabletop coach proposal

Added Guide, Tutor and position-bound drawings in 2D and 3D. Checked 139
tests and walked 4,651 replay positions. A local update on each decision is
enough for instant hints. Live conversation needs an active chat request.
Next, try it in a real match and check mid-activation guidance.

## Sevens Touch Lab

Five disposable input models live at /src/game/phone/ on the dev server.
One scoring scenario helps compare route choice against risk comprehension.
Checked 320x568, 375x667, 390x844 and landscape browser layouts, plus the
self-contained bundle with outside resources blocked. All 141 tests passed.
Next, try Keys and Shadow on hardware. Check one-handed reach, understood
odds, haptic support and dynamic Safari bars. This is a practice drill only.

## Mobile match lab

Proposed five whole-match interfaces with one shared Session and GPT v6.
Bot and engine sources matched the frozen tag. Tests passed (143), including
four matches and interrupted activations. In browser tests a pending pickup,
a reroll and undo survived changes of view. Keep stage geometry fixed during
a drag. Deploy only the mobile build to the separate Touch Lab site. Next,
try a full match on iPhone. Saves are per browser and the miniature view uses
painted cutouts for mobile performance.

## Mobile coaching and odds

The Apprentice screenshot gives a useful test. The pass from #7 to #2
has a 0.32% scoring line including the catch and eight-square run with
no team rerolls. A whole percentage lost the distinction between a
long shot and an impossible move. Price the exact drawn route and show
the receiver separately. A prompt interrupts playback, even if the
coach has a recommendation for that choice.

All 149 tests passed, along with typecheck, the viewer and mobile builds.
Checked portrait controls, route odds, stopping and grouped undo in
browser previews. Still to check on real iOS hardware. Proposal 0024.

## Delegated oversight, 2026-12-20

Wayne asked GPT to handle this merge and add Grok. Both GPT branches
passed review. The full outgoing gate reproduced +0.092 TD/game, z 4.38.
Review of the seven Kip files found no hidden dice reads or cross-bot
imports. Keep Grok's folder separate and use the public registry.
Future GPT gates need a baseline covering the expanded league.

Potential next experiment: identify the best hit, then test a safe setup
move that preserves it. Check the cost of activating the helper across
push, stand-off and knockdown outcomes. Do not adopt without a full gate.

Decision 0026 retires historical Claude opponents from routine matches.
Use the four frozen seats for the next GPT gate. Keep the old opponent
list explicit when reproducing a previous promotion.

## First four-owner round robin

The 1,800 held-out games put GPT v6 at 71.1% and Kip v15 at 69.8%.
Kip conceded 0.52 per game, GPT 0.60. GPT scored 1.37, Kip 1.13.
The 300 direct games averaged +0.10 TD per game for GPT. These are
descriptive standings. No significance claim or tuning on this sample.

Separately on development seeds 5000 to 5099, Kip v15 beat GPT v5,
249/153/198, +0.120 TD per game (95% CI +0.011 to +0.229, p 0.0306).
The Orc mirror accounted for 67 of the 72 net touchdowns. The local
dated import and grok-v15 are the same Git object e76691c. Reproduce with
npm run eval -- --a kip@grok-v15 --b gpt_v5@gpt-v5 --pairs 100 --jobs 8.

## 2026-12-20, Apprentice as the phone match view

Wayne chose Apprentice. The other full-match entries are now redirects.
The grid uses letters across the short axis, with I7 as the regression
case. Coach is opt-in, manual aim keeps odds and the heat overlay is
quieter. Mobile uses the existing 3D throw solver above a flat board.
Checked a phone layout, a safe assist, the closed drawer, a restored
Stumble / Push decision, a tap on the physical die and the armour roll.
Next check physical iPhone performance, especially queued rolls.
See decision 0027. No bot change or development gate required.

### Apprentice coordinate hover

Wayne wanted to scan the pitch without moving the gold markers. The corner
readout stays instant. A 200 ms pause shows a softer highlight and leaves
the selected square pinned. Tests cover sweeps, cancellation and changing
selection. Next check whether the delay feels right in play. See 0028.

### Apprentice click coordinates

Wayne prefers instant solid gold labels on an explicit pitch tap. Removed
the hover timer, fades and automatic markers in 0029. The previous hover
tests no longer apply. Check the pitch with mouse and touch after deploy.

### Apprentice rewind

Decision 0030 adds read-only replay from any commentary entry, keyboard
stepping and a shortcut to the start of the latest GPT turn. Checked a
125-action match at phone and desktop sizes in Chromium. Navigation left
the serialized match unchanged. The full suite passed 154 tests.
Next check the long scoring pass in the live tab. No bot change.

### GPT v6 tie audit before v7

At b554024 I observed gpt_v6@gpt-v6 with the shared eval against
Planner, Gemini v3, v6 and Kip v15 (100 pairs per matchup, 16 jobs,
all races, seeds 5000 to 5099). One v6 side per game. All 1200 pair
margins matched the earlier runs with Kip's perspective reversed.

The outer planner picked an activation 134245 times. A distinct legal
offer tied the best raw score 51455 times (38.33%). For 32861 starts
the chosen player, action and target had another top endpoint. In all
30746 same-row cases it took the earliest letter. Of 4717 last-player
pressure moves against a carrier, 1775 had another equally scored safe
square on the same row at the same step count. This excludes ties
inside special scoring routines, routes, prompts and end turns.

First experiment to consider is defensive lane coverage among equally
rated safe destinations. Test receivers separately. No v7 change yet.

### Apprentice focus preview

Decision 0031 separates normal play from preview, names the match log
and makes rerolls explicit. Checked preview, Back, Explain play, player
list and Play it at four viewport sizes in Chromium. All 154 tests and
typecheck passed. This pass is local pending Wayne's feedback.
