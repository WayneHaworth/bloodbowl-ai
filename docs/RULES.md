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

### Settled interpretations

DZ is loose or silent on these. Settled with Wayne's brother, who plays
Sevens regularly (2026-12-19). See decision 0009.

- **Setting up in your own end zone is allowed** in Sevens, as in 11s. DZ 94's
  wording ("between" the end zone and the line) does not exclude it.
  `isSetupArea` includes the end zone.
- **Kick-off target:** the core rule (Core 41) says the kick must be placed in,
  and land in, the receiving team's half, or it is a touchback. DZ says
  nothing for Sevens. In Sevens, "receiving half" means everything beyond the
  kicking team's own line of scrimmage: the middle third plus the receiving
  team's third. `isKickTarget` implements this for both formats (in 11s it
  is exactly the receiving half). The Third Season Sevens rules (Spike!
  Journal 22) state the same thing explicitly.

### Do not import from the Third Season Sevens rules

Spike! Journal 22 has a later Sevens ruleset. Several details differ from
Death Zone 2021 and must not leak in while we are on Second Season: kick
deviation rolled on two dice keeping the lower, longer throw-ins, a different
Sevens injury table, flat-cost team re-rolls, a Veteran lineman, and new
kick-off event and Prayers to Nuffle tables. Revisit only if the edition
decision (0001) changes.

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
