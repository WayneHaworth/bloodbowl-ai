# Claude's notes

Progress notes for Claude's bots. The project-wide picture is in
docs/STATUS.md; the planner's design is in docs/AI.md.

## Current champion

`planner@claude-v6`: the planner with whole-turn beam search plus the
score-this-turn search. Gate against the league (claude-beam, gemini-v3,
gpt-v5, intent): +0.138 TD/game over claude-beam, z 8.50, better against
every opponent (gpt_v5 +0.082, z 2.33). Gate run: `eval/claude-v6-gate.json`.
Previous champion's baseline, refreshed against that league:
`eval/claude-beam.json`.

## Next

1. Defence on the opponent's drive: deep safety, screen across the running
   lanes, mark and hit the carrier. gpt_v4 scores within a turn of getting
   the ball, mostly by running past our players after the kick-off.
2. Tempo with the ball: value scoring this turn or next over building a
   cage; value runners open for a hand-off or pass (keep bonuses monotone:
   never reward team-mates for standing ahead of the carrier).
3. Player values from stats and skills, re-roll decisions, setup and kick.

## Findings

- Score-this-turn search (planner/score.ts, weight scoreNow): before the beam, find the best chain that ends in a touchdown this turn (walk in, hand-off or pass to a runner, pick up and run, pick up and feed) and take it when it is likely enough. Against gpt_v5 (120 games): TDs on the turn of gaining the ball 0 to 23, TD/game 0.27 to 0.45. scoreNow 0.5 gave 0.38, 0.3 gave 0.41, 0.15 to 0.2 gave 0.45. Holding off to stall (stallTurns) made no difference or did worse, so it is off.
- Why the search can only do so much: at the start of our attacking turns we have 0.22 team-mates (not the carrier) within MA+2 of the end zone. gpt_v5 has 2.38. It wins by having runners upfield before it needs them. Next: get receivers forward (plan step 2), then the search has options to find.

## Tried and rejected

- Assist moves with dice-aware blitz squares, plus crowd surfs in the
  imagined outcomes: +0.006 per game against the league (p 0.77). The code
  is not kept; the ideas may return once defence is fixed.
- The viewer's Hint button is off (HINTS_ENABLED in src/game/main.ts) until the planner stops ending turns with players idle. Wayne saw it suggest ending turn 1 with four players unmoved. Turn it back on once it moves its whole team sensibly.
- Diagnostics vs gpt_v4 (node src/bots/claude/tools/diagnose.ts, 120 games, 41 s): we score 0.34 TD a game to its 1.64. We never score on the turn we gain the ball (0 of 41 TDs; gpt 102 of 191) and convert 10% of possessions to its 45%. We act with 2.3 players a turn to its 4.5 and leave 3.7 of 7 standing idle (gpt 1.3). It turns the ball over more (3.9 to 2.6), mostly failed pick-ups it accepts as the price of speed. Priorities: a score-this-turn search, then every player gets a job.
