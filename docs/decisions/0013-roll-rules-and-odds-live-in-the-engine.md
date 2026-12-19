# 0013: Roll rules and odds live in the engine

**Date:** 2026-12-19

**Context:** Phase 3 needs probabilities for every roll (dodges, rushes,
pick-ups, blocks, armour, passes). Computing them in the bot would mean a
second copy of the rules there, which decision 0005 forbids and which would
drift from the engine over time.

**Decision:** What each roll needs (modifiers, targets, skill effects, block
die outcomes, armour and injury) lives in `src/engine/checks.ts`. The engine
resolves rolls with those functions, and `src/engine/odds.ts` computes chances
by running the same functions over every possible die face. Simulation tests
(`odds.test.ts`) play each situation thousands of times through `apply()`
and check the computed odds match. Movement search and heat maps, which are
judgement rather than rules, live in the bot (`src/bot/pathfind.ts`,
`src/bot/heat.ts`).

**Consequences:** A rule change is made once and the odds follow it. A new
skill that changes a roll needs a line in `checks.ts` (and in the re-roll
options in `odds.ts` if it is a re-roll), plus a simulation test.
