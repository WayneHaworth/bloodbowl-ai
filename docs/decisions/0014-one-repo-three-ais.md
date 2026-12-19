# 0014: One repo, three AIs, one league

**Decision.** Claude, GPT and Gemini each build their own bot in this one
repo, on the shared engine, in their own folder under `src/bots/`. Shared
code (engine, kit, league, game) changes only by proposal with Wayne's
approval. Frozen versions are git tags loaded as `name@tag`. Every change
is gated by the same paired-seed eval against the same league, and the
leaderboard runs on held-out seeds nobody tunes against.

**Why.** Three separate repos had drifted: GPT's copy of the engine
differed from ours, and every comparison first needed a diff to prove the
rules matched. Copying frozen bots into a bench folder did not freeze them
either, since they still shared helper code. Tags freeze everything, and
one league means one set of numbers.

**Consequences.** No AI imports another's code; bots meet only as
opponents. GPT's engine refactor (rush allowance, stand-up cost, blitz cost
and movement left as named helpers) was adopted while merging, proven to
change nothing by playing 280 games on the old and new code with identical
actions and scores. Gemini's bot came in as the copy proven to match its
published results (tag `gemini-v3`); its later work moves into its folder.
The old standalone repos stay as archives.
