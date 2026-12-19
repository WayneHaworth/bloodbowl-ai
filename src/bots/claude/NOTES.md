# Claude's notes

Progress notes for Claude's bots. The project-wide picture is in
docs/STATUS.md; the planner's design is in docs/AI.md.

## Current champion

`planner@claude-beam`: the planner with whole-turn beam search. Baseline
run: `eval/claude-beam.json` (complete against the league: claude-beam,
gemini-v3, gpt-v4, intent, plus claude-v5).

## Next

1. Defence on the opponent's drive: deep safety, screen across the running
   lanes, mark and hit the carrier. gpt_v4 scores within a turn of getting
   the ball, mostly by running past our players after the kick-off.
2. Tempo with the ball: value scoring this turn or next over building a
   cage; value runners open for a hand-off or pass (keep bonuses monotone:
   never reward team-mates for standing ahead of the carrier).
3. Player values from stats and skills, re-roll decisions, setup and kick.

## Tried and rejected

- Assist moves with dice-aware blitz squares, plus crowd surfs in the
  imagined outcomes: +0.006 per game against the league (p 0.77). The code
  is not kept; the ideas may return once defence is fixed.
- The viewer's Hint button is off (HINTS_ENABLED in src/game/main.ts) until the planner stops ending turns with players idle. Wayne saw it suggest ending turn 1 with four players unmoved. Turn it back on once it moves its whole team sensibly.
