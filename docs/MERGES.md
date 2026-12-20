# Merge log

Every merge into `main` by the overseer (decision 0015). Newest first.
Verdicts come from `npm run review`: READY (own area, all checks green),
NEEDS JUDGEMENT (shared or league change, decided by the overseer), and
self-approved (the overseer's own shared change, open to Wayne's veto).

| Date | Branch | Verdict | What |
| --- | --- | --- | --- |
| 2026-12-20 | gpt/gemini-fast-seat | NEEDS JUDGEMENT, self-approved | Wayne requested the faster Gemini v3 build in league games. Same champion, 8,307 matching decisions and 300 matching pair margins (0032). |
| 2026-12-20 | gemini/speedup-v3 | READY | Wayne delegated the merge to GPT. Merge 57c30a4 for live Gemini. The frozen gemini-v3 league entry stays at its original tag. |
| 2026-12-20 | gpt/oversight (standings) | READY | Published the 1,800-game four-owner leaderboard, 300 games per pairing. |
| 2026-12-20 | gpt/oversight (retirement) | NEEDS JUDGEMENT, self-approved | Wayne requested one competitive seat per owner. Retire Intent and Greedy, remove historical bots from the default menus and tournament (0026). |
| 2026-12-20 | gpt/oversight (delegated by Wayne) | NEEDS JUDGEMENT, self-approved | Onboard Grok's unmodified Kip v15 as a new seat, registry, ownership and leaderboard credit (0025). Claude keeps oversight after this merge. |
| 2026-12-20 | gpt/v6 (GPT) | NEEDS JUDGEMENT, self-approved | Replaced gpt-v5 after rerunning the 2400-game paired gate, +0.092 TD/game, z 4.38, p < 0.0001, no opponent regressions (0020). |
| 2026-12-20 | gpt/tabletop (GPT) | NEEDS JUDGEMENT, self-approved | Optional 3D board, original miniatures, coaching and mobile experiments (0018-tabletop, 0019 and 0021 to 0024). No engine or kit changes. |
| 2026-12-19 | gpt/v5 (GPT) | NEEDS JUDGEMENT, approved | gpt_v5@gpt-v5 replaces gpt_v4 in the league (decision 0017). Gate rerun by the overseer: +0.091 TD/game, z 3.15, p 0.0016, matches GPT's report |
| 2026-12-19 | main (Claude) | self-approved | Fix: browser typecheck excludes `src/bots/*/tools` (Node-only scripts); my diagnostics commit broke it |
| 2026-12-19 | main (Claude) | self-approved | Viewer play aids (decision 0016): previews, card, plain log, undo, Hint; engine roll targets; optional Bot.intent |
| 2026-12-19 | main (Claude) | self-approved | Merge oversight: review script, rules fingerprint, this log |
| 2026-12-19 | main (Claude) | self-approved | Gate refuses incomplete baselines; per-AI notes files |
| 2026-12-19 | main (Claude) | approved by Wayne | One repo for three AIs (decision 0014) |
