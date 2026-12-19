# 0003: Rulebook stays local, rules described in our own words

**Date:** 2026-12-19

**Decision:** The rulebook PDF and its text extract live in `reference/`,
gitignored from the first commit. A pre-commit guard (also run in CI) blocks
rulebook paths and, when the local extract exists, any added line sharing a
10-word run with it. docs/RULES.md describes each rule in our own words with a
page reference.

**Consequences:** Anyone checking a rule needs their own copy of the book. The
guard is skipped only by `--no-verify`, which agents must never use.
