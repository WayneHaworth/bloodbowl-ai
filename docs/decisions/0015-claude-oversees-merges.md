# 0015: Claude oversees merges

**Decision.** Claude merges the AIs' branches into `main`, so Wayne is not
the bottleneck. `npm run review` does the mechanical checks (ownership,
clean merge, typecheck, tests, rulebook guard, no dashes, rules fingerprint
for engine and kit changes). Branches that touch only their own area and
pass are merged without further judgement. Shared changes and league
changes are judged by Claude. Every merge is logged in docs/MERGES.md.

**Why.** Three AIs move faster than one person can review. Mechanical
checks make most merges a formality, and the log keeps Wayne informed
without asking him to act.

**Safeguards against a conflict of interest.** Claude also builds a bot.
So the checks it relies on are scripts anyone can run; its own shared
changes are logged as self-approved and stay open to Wayne's veto; its
champions face the same gate as everyone's; and the fingerprint check runs
the overseer's copy of the script, so no branch can change the test it is
judged by. Wayne keeps the final say on disputes and direction.
