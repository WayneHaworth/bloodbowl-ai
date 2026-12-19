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

## Engine coverage (Phase 1)

Summaries are our own words. Pages cite the local snapshot as
`Site: <page> / <section>`. Status: **done** (implemented and tested),
**partial**, **verify** (implemented on our best reading, needs checking),
**deferred** (not in Phase 1).

### Game sequence

| Rule | Summary | Source | Status |
| --- | --- | --- | --- |
| Setup | Kicking team sets up first. Up to 7 players (Sevens) in your own area, end zone allowed; at most 1 per wide zone; at least 3 on the line of scrimmage; nobody in no man's land. `autoSetup` gives a default formation. | Site: the_game_of_blood_bowl / Setup; S22 | done |
| Kick-off | Kicker picks any square beyond their own line. Deviation: lower of 2D6 squares (Sevens) in a D8 direction. Leaving the pitch or landing in the kicking team's area gives a touchback: the receiver hands the ball to a Standing player, or places it if none. | Site: the_game_of_blood_bowl / Kick-off | done |
| Kick-off events | Sevens table on 2D6, resolved before the ball lands. Applied: Time-out, Cheering Fans, Brilliant Coaching, Changing Weather (as Perfect Conditions: ball scatters 3 times), Dodgy Snack, Pitch Invasion. Logged only: Get the Ref, Alert Defence, High Kick, Quick Snap, Charge. | S22 | partial |
| Rounds and turns | The team that received at the start of the half takes the first turn of each round; 6 turns per team per half in Sevens. A turnover or ending the turn passes play over. Stunned players who started the turn Stunned roll over to Prone at its end. | Site: the_game_of_blood_bowl / Turns | done |
| Touchdowns | A Standing carrier in the opposing end zone scores at once, ending the turn. The scorer kicks the next drive. Scoring in the opponent's turn makes the scorer skip their next turn. | Site: the_game_of_blood_bowl / Touchdowns | done |
| Drive, half and game end | KO'd players recover on 4+ after each drive. Team re-rolls reset at half time; the first receiver kicks the second half. | Site: the_game_of_blood_bowl / Half time | done |
| Stalling (Crowd Takes Action) | | Site: the_game_of_blood_bowl | deferred |
| Weather, Prayers to Nuffle, inducements | | S22 | deferred |

### Actions

| Rule | Summary | Source | Status |
| --- | --- | --- | --- |
| Move, stand up | Standing up costs 3 MA; MA 2 or less needs a 4+ instead. | Site: actions / Move | done |
| Dodge | Leaving a square where you are marked needs an Agility test, -1 per opponent marking the destination. Failure: Falls Over, turnover. | Site: actions / Dodging | done |
| Rush | Up to 2 extra squares, each on 2+, rolled before any dodge. | Site: actions / Rush | done |
| Pick-up | Agility test, -1 per marker; failure bounces the ball and is a turnover. | Site: actions / Picking up | done |
| Secure the Ball | Once per turn, only when no Standing opponent is within 2 squares of the ball. Move onto the ball, then 2+ to pick it up; Sure Hands does not apply; the activation ends. Ending without the ball is a turnover. | Site: actions / Secure the Ball | done |
| Block | Assists from team-mates who mark the target and are not marked by anyone else (Guard ignores that). 1, 2 or 3 dice by strength; the stronger side chooses. | Site: actions / Block | done |
| Pushes | Attacker picks among the push squares; empty squares first. Chain pushes resolve from the far end. Crowd: injury roll, Stunned goes to reserves, carrier causes a throw-in, own player is a turnover. Follow-up is chosen before armour. | Site: actions / Push back | verify |
| Blitz | Once per turn, target declared; the block costs 1 MA and may use a rush. | Site: actions / Blitz | done |
| Pass | PA test: Quick 0, Short -1, Long -2, Bomb -3, -1 per marker. Accurate on success; Inaccurate scatters 3 times; Fumble bounces from the thrower. | Site: actions / Pass | verify |
| Interception | One opponent under the ruler tries: Agility at -3 (accurate) or -2 (inaccurate), -1 per marker, Stunty -1. | Site: actions / Interference | verify |
| Catch, bounce | Agility test, -1 when bouncing or thrown in, -1 per marker. Prone or Stunned players cannot catch. | Site: actions / Catching | done |
| Throw-in | D6 direction from the template; Sevens distance D6+2, counting the start square. | S22 | verify |
| Hand-off | To an adjacent team-mate who can catch; failure is a turnover. | Site: actions / Hand-off | done |
| Armour and injury | 2D6 beats AV to break. Sevens injury table: 2-7 Stunned, 8-9 KO, 10+ casualty (no casualty roll). Stunty and Thick Skull shift the bands. 11s uses the core table plus a D16 casualty roll. | S22; Site: injuries | done |
| Re-rolls | Team re-rolls on your own turn only, any number per turn, never on armour, injury or scatter; no re-rolling a re-roll. Sevens Veteran: once per game on a failed pick-up, catch or pass. | Site: the_game_of_blood_bowl / Re-rolls; S22 | done |
| Foul, Throw Team-mate, jumping over prone players | | Site: actions | deferred |

### Skills (Phase 1 set)

| Skill | Summary | Status |
| --- | --- | --- |
| Block | Not knocked down by Both Down. | done |
| Dodge | Once per turn re-roll of a failed dodge; turns Stumble into a push. | done |
| Sure Hands | Re-roll a failed pick-up (not Secure the Ball). | done |
| Guard | Assists even while marked. | done |
| Mighty Blow | +1 to armour or injury, applied after seeing the roll. | done |
| Tackle | Cancels Dodge on a Stumble and when dodging away. | done |
| Catch | Re-roll a failed catch. | done |
| Pass | Re-roll a failed pass. | done |
| Break Tackle | Once per turn, +1/+2/+3 to a dodge by Strength. | done |
| Thick Skull, Stunty | Injury band shifts; Stunty ignores markers when dodging and has -1 to intercept. | done |

All skills: Site: skills.

### Teams (Phase 1 matchup)

| Team | Source | Status |
| --- | --- | --- |
| Human (Sevens: 2 Blitzers, Catcher, Thrower, 3 Linemen) | Site: teams / Human | done |
| Orc (Sevens: 2 Blitzers, Thrower, 4 Linemen) | Site: teams / Orc | done |

### Approximations to verify

Marked `VERIFY` in the code:

- Pass range bands use rounded distance at 3, 6, 10 and 13 squares, not the
  range ruler itself.
- The interception corridor is one square either side of a straight line.
- Push priority: empty squares, then the crowd, then a chain push.
- A pass fumbles on a natural 1 or a modified result below 1 (the snapshot
  has conflicting lines).
- Throw-ins land without an extra bounce unless a player fails to catch.
- Pitch Invasion ignores Fan Factor; both teams roll as equals.
