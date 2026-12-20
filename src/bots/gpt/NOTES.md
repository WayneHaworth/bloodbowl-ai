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
