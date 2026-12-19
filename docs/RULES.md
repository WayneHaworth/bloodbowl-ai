# Rules coverage

Edition: **Third Season** (2025 rules), the edition Wayne's brother plays
(decision 0011). Format: **Sevens** first, 11s toggle.

Every rule here is described **in our own words** with a page reference to
the books kept locally in `reference/`. Never paste rulebook text. The
pre-commit guard rejects any 10-word run that matches the local extracts.

Sources:

- **S22:** Spike! Journal 22, the Third Season Sevens rules. Primary source
  for anything Sevens-specific.
- **Core 2025:** the Third Season core rules. No official copy yet. Working
  source: a local snapshot of an online transcription (Blood Bowl Base,
  taken 2026-12-19) in `reference/bb2025-site/`, one text file per page.
  Cite as `Site: <page> / <section heading>`, for example
  `Site: the_game_of_blood_bowl / Rushing`. See "Source status" below.
- **Core / DZ (2020):** the 2020 core rulebook and Death Zone 2021 in
  `reference/` (printed page numbers; PDF page = printed + 1 for Core, + 2
  for DZ). Superseded. Use only where the 2025 rules are confirmed
  unchanged, and say so in the row.

Status values: `todo`, `partial`, `done`, `verify` (taken from a superseded or
unconfirmed source, must be checked against the 2025 rules).

### Source status

Until a Third Season core rulebook is in `reference/`, 2025 core rules can
only be checked against the local snapshot of an unofficial transcription
(no live site dependency). The guard's text check covers the snapshot. Rows checked that
way say so. Any value still taken from the 2020 books is marked `verify`.

Reliability check (2026-12-19): the transcription site (Blood Bowl Base) also
hosts the 2020 rules. Its 2020 figures matched the local 2020 book on every
point checked: kick deviation dice, rush target, block dice counts and who
chooses, pass range modifiers, armour, the injury table and the casualty
table. Its 2025 pages are therefore a reasonable working reference until an
official Third Season book is available. Known differences it shows for 2025
include: Secure the Ball action, one Blitz per turn, the Distracted state, a
five-step pre-game with no Prayers to Nuffle step, three pass accuracy results
(no Wildly Inaccurate), more exclusions on team re-rolls, and changed casualty
bands (to confirm against the full table).

## Format

| Item | Sevens | 11s | Page | Status |
| --- | --- | --- | --- | --- |
| Pitch size (length x width) | 20 x 11 | 26 x 15 | DZ 90, Sevens mat, Core 19 | done (Sevens), verify (11s) |
| Setup area depth per team (end zone included) | 7 | 13 | DZ 90, Sevens mat, Core 19 | done (Sevens), verify (11s) |
| Empty columns between the lines of scrimmage | 6 | 0 | S22, DZ 90, Sevens mat | done |
| Wide zone width | 2 | 4 | S22, Core 19 | done (Sevens), verify (11s) |
| Players on pitch at setup (max) | 7 | 11 | S22, Core 40 | done (Sevens), verify (11s) |
| Minimum in centre field next to own line | 3 | 3 | S22, Core 40 | done (Sevens), verify (11s) |
| Maximum per wide zone at setup | 1 | 2 | S22, Core 40 | done (Sevens), verify (11s) |
| Turns per half | 6 | 8 | S22, Core 37 | done (Sevens), verify (11s) |

"Sevens mat": a third-party Third Season Sevens pitch mat (checked from
product photos, 2026-12-19). Its grid shows three sections of 6 squares
between the end zones and 11 rows, which agrees with the 20 x 11 figure from
DZ 90. S22 describes the zones but gives no length.

How the two formats differ in shape: in 11s a single line of scrimmage sits
at halfway and each team sets up in its own half. In Sevens two lines of
scrimmage cut the pitch into thirds; each team sets up in the third at its
own end and nobody may set up in the middle third. The engine models both
with `setupDepth`, so the line of scrimmage is always the front column of a
team's setup area.

### Settled interpretations

Settled with Wayne's brother, who plays Sevens regularly (2026-12-19), and
confirmed for the kick-off by S22. See decision 0009.

- **Setting up in your own end zone is allowed** in Sevens, as in 11s. DZ 94's
  wording ("between" the end zone and the line) does not exclude it.
  `isSetupArea` includes the end zone.
- **Kick-off target:** the core rule (Core 41) says the kick must be placed in,
  and land in, the receiving team's half, or it is a touchback. DZ says
  nothing for Sevens. In Sevens, "receiving half" means everything beyond the
  kicking team's own line of scrimmage: the middle third plus the receiving
  team's third. `isKickTarget` implements this for both formats (in 11s it
  is exactly the receiving half). S22 states this explicitly.

### Third Season Sevens changes to implement (S22)

These replace the Death Zone 2021 versions: kick deviation rolled on two dice
keeping the lower, throw-ins of D6+2 squares, the Sevens injury tables
(including a Stunty version), flat-cost team re-rolls, the Veteran lineman,
and the Sevens kick-off event, Prayers to Nuffle and Argue the Call tables.

### Other Sevens differences to cover later (S22)

Team drafting limits and the inducement list. Leagues and advancement are out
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
