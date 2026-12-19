# 0012: Bots cannot see the dice

**Date:** 2026-12-19

**Context:** The engine keeps its seeded dice state inside `GameState`, so
replays and saved games reproduce exactly. That also means any copy of the
state can predict every future roll. A planner that simulated ahead on such
a copy would know whether its dodge succeeds before trying it. Wayne wants
the bot to play fair: no reading the future.

**Decision:** Bots receive `botView(state)`, never the real state. The view
is a deep copy with `rng` set to null. Dice are the only hidden information
in Blood Bowl, so the view is exactly what a human coach sees. `apply()`
refuses to roll hidden dice: a bot simulating ahead must pass its own `Dice`
(its own seed, unrelated to the game's) or reason from odds instead. Only the
referee (harness, viewer, game server) holds the real state and rolls the
real dice. Tests in `view.test.ts` check that the view holds no dice state,
that positions differing only in dice look identical, and that the hidden
dice cannot be rolled.

**Consequences:** Fairness is enforced by the code, not by discipline, so a
later change cannot quietly bring the peek back. The cost is one copy per
bot decision (well under a millisecond); planner lookahead from the view
costs nothing extra. Seeding the bot's own dice stays fine and keeps the bot
reproducible. For online play against a human the same rule applies: only
the host keeps the seed, or both sides combine secret seeds revealed after
each roll. Decide that when online play is built.
