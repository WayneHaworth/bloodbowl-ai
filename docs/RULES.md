# Rules coverage

Edition: **Second Season** (2020 rules). Format: **Sevens** first, 11s toggle.

Every rule here is described **in our own words** with a page reference to
the books kept locally in `reference/`. Never paste rulebook text. The
pre-commit guard rejects any 10-word run that matches the local extracts.

Sources (printed page numbers, not PDF page numbers):

- **Core:** the 2020 core rulebook (`reference/core-rulebook-2020.pdf`).
  PDF page = printed page + 1.
- **DZ:** Death Zone (2021), which holds the Sevens rules
  (`reference/death-zone-2021.pdf`). PDF page = printed page + 2.

Status values: `todo`, `partial`, `done`, `verify` (implemented or configured
from memory, must be checked against the book).

## Format

| Item | Sevens | 11s | Page | Status |
| --- | --- | --- | --- | --- |
| Pitch size (length x width) | 20 x 11 | 26 x 15 | DZ 90, Core 19 | done |
| Setup area depth per team (end zone included) | 7 | 13 | DZ 90, Core 19 | done |
| Empty columns between the lines of scrimmage | 6 | 0 | DZ 90 | done |
| Wide zone width | 2 | 4 | DZ 90, Core 19 | done |
| Players on pitch at setup (max) | 7 | 11 | DZ 94, Core 40 | done |
| Minimum in centre field next to own line | 3 | 3 | DZ 94, Core 40 | done |
| Maximum per wide zone at setup | 1 | 2 | DZ 94, Core 40 | done |
| Turns per half | 6 | 8 | DZ 90, Core 37 | done |

How the two formats differ in shape: in 11s a single line of scrimmage sits
at halfway and each team sets up in its own half. In Sevens two lines of
scrimmage cut the pitch into thirds; each team sets up in the third at its
own end and nobody may set up in the middle third. The engine models both
with `setupDepth`, so the line of scrimmage is always the front column of a
team's setup area.

### Open questions

- **Sevens setup and the end zone:** DZ 94 describes the setup area as lying
  between a team's end zone and its line of scrimmage. Unclear whether the end
  zone row itself is allowed. `isSetupArea` currently allows it. Check how
  FUMBBL or botbowl handle it before Phase 1 setup validation.
- **"Own half" in Sevens:** the core rules refer to halves for things like
  where the kick must land. Sevens has no halfway line in setup terms; find
  what DZ says about the kick-off target area when implementing kick-off.

### Other Sevens differences to cover later (DZ 91 to 96)

Team drafting limits, Sevens Prayers to Nuffle table, Sevens kick-off event
table, Sevens injury table, inducement list. Leagues and advancement are out
of scope.

## Game sequence

| Rule | Summary | Page | Status |
| --- | --- | --- | --- |
| Setup | | | todo |
| Kick-off and kick-off table | | | todo |
| Turn structure and turnovers | | | todo |
| Touchdowns, half time, game end | | | todo |

## Actions

| Rule | Summary | Page | Status |
| --- | --- | --- | --- |
| Move, dodge, going for it | | | todo |
| Block and block dice | | | todo |
| Blitz | | | todo |
| Pick-up, pass, catch, hand-off | | | todo |
| Foul | | | todo |
| Armour, injury, casualties | | | todo |
| Rerolls (team and skill) | | | todo |

## Skills (Phase 1 set)

| Skill | Summary | Page | Status |
| --- | --- | --- | --- |
| Block | | | todo |
| Dodge | | | todo |
| Sure Hands | | | todo |
| Guard | | | todo |
| Mighty Blow | | | todo |

## Teams (Phase 1 matchup)

| Team | Page | Status |
| --- | --- | --- |
| Human | | todo |
| Orc | | todo |
