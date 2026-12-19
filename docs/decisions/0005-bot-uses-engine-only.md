# 0005: Bot uses the engine only; one planner owns the turn

**Date:** 2026-12-19

**Decision:** The bot never reads the rulebook or duplicates rules logic; it
only uses the engine's API. One planner owns the whole turn; no independent
per-player AIs. The core outputs ranked candidate plans; a separate style
layer (later) picks among them to look human.

**Consequences:** Rules fixes land in one place. Coordinated plays (cages,
screens, blitz then score) come naturally from a single planner.
