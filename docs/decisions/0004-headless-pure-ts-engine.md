# 0004: Headless, pure TypeScript engine

**Date:** 2026-12-19

**Decision:** The rules engine is pure TypeScript with plain-data state,
injectable seeded dice, a legal-action generator and an event log for replays.
No rendering code in the engine.

**Consequences:** The same engine runs in the browser viewer, the Node
tournament harness and the planner's search. Cheap cloning matters because
planners clone state many times per turn.
