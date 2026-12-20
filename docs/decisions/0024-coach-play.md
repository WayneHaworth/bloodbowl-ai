# 0024. Show the odds for a play and let the coach execute it

Proposed on gpt/tabletop. A last-turn pass with a plausible completion
but a very unlikely finish appeared as 0% in the mobile lab. Wayne wants
to see the risk, explore how it is calculated and try the suggested play.

Show the next action and name the outcome being priced. Open Why? for
the reason, then expand the route for the checks and reroll comparison.
Use a dot for clear squares and numbers for risky ones. A manual aim
replaces the suggestion until cancelled. Use the existing rollsAlong
helper from preview.ts to price specific paths. Only its export changes.

Use the public view and engine odds. Count an accurate pass, a clear
interception lane, a catch and any displayed scoring run, sharing the team
reroll budget across stages. This estimate omits lucky scatters. Show
clean knockdown odds before block rerolls. A reroll decision shows just
the fresh roll. Never interpret these percentages as game win rates.

Play it captures the displayed actions once. Recheck legality at each
step, pause at prompts and return control at completion or interruption.
Start the gold route only if that receiver has the ball on the same turn.
Keep a single undo point for a roll-free play. Store the normal replay,
never a background queue. No league, rule, bot or save schema change.

Tests reconstruct the phone position, including a touchdown, an early
turnover, a reroll pause and a different manual target. Exercise human
and orc matches through both halves. Publish only the independent mobile
build to the Touch Lab site.
