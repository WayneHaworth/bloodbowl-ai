# 0010: End goal is a 3D game for play against the AI and people

**Date:** 2026-12-19

**Context:** The AI is not the end product. Wayne wants a three.js / WebGPU
game on top of it, to play matches against the AI and against his brother.

**Decision:** Keep the engine renderer-agnostic and deterministic (seed plus
action list reproduces any game), so a 3D client, hot-seat and online
two-player play need no engine changes.

**Consequences:** The rules edition should match what the human opponents
actually play. The reasons in 0001 for Second Season (FUMBBL replays, botbowl
cross-checks) serve AI research, not play, so 0001 is open for review until
Wayne confirms which edition his brother plays.
