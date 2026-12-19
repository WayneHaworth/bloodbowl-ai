# 0002: Sevens first, everything in a format config

**Date:** 2026-12-19

**Context:** Sevens games are shorter (smaller pitch, fewer players and
turns), which makes the engine, tests and AI search cheaper to build.

**Decision:** Build for Sevens first, with an 11s toggle. Pitch size, zones,
player counts, turns per half and setup limits all come from `FormatConfig`.
Nothing format-specific is hardcoded.

**Consequences:** 11s needs a tuning pass later (evaluation weights may not
transfer), but no engine rewrite.
