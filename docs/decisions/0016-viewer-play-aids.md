# 0016: Play aids in the viewer

**Decision.** The viewer helps a newcomer play. Before acting you see the
risk of every reachable square, a chalked route with the dice each square
needs, block odds, and hand-off and pass chances; a floating card shows the
player's stats and skills in plain words. The log is plain English, grouped
by turn, and a banner explains each turnover and touchdown. Undo takes back
anything that rolled no dice. A move that needs dice asks for a second tap,
and ending the turn with players still to act asks once. The Hint button runs
the planner on the bot view and draws its plan.

**Shared changes this needed.**
- Engine: roll events now report the real target (2+ for a rush or secure,
  4+ to stand up) instead of the player's Agility. `testTarget` in checks.ts
  is the single source. Reporting only: the rules fingerprint is unchanged.
- Kit: `Bot` gains an optional `intent()` (the planned path and target),
  which the planner implements for the Hint. Bots never read each other's.

**Why these are fair.** Every number comes from the engine's odds helpers,
which already back the bots; nothing reads the dice state. Undo is refused
once the dice state has moved, so it can never be used to re-roll luck. The
Hint sees exactly what a bot sees.

**Style.** The look follows Wayne's own tabletop game UI: frosted panels with
a team-colour edge, tracked labels, segmented counters, icon tiles and amber
for End turn.
