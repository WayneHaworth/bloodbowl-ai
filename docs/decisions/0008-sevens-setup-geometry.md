# 0008: Sevens geometry uses a setup depth, not a halfway line

**Date:** 2026-12-19

**Context:** The first version of `FormatConfig` assumed the 11s shape for
both formats: one line of scrimmage at halfway. Checking Death Zone (p.90)
showed Sevens is different: two lines of scrimmage split the pitch into
thirds, 7 columns per team (end zone included) and 6 empty columns between.
The Sevens wide zone limit at setup is also 1 per zone, not 2 (p.94).

**Decision:** `FormatConfig.setupDepth` gives the number of columns each team
sets up in. The line of scrimmage is the front column of that area. 11s uses
13 (the areas meet at halfway), Sevens uses 7. All setup and line of
scrimmage logic goes through `isSetupArea` and `lineOfScrimmageX`, never
through `length / 2`.

**Consequences:** `isOwnHalf` still means the geometric half of the pitch and
must not be used for setup rules. Where the core rules talk about a team's
half for other purposes (for example the kick-off target), check what Death
Zone says for Sevens first.
