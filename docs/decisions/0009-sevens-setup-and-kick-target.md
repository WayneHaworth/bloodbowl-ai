# 0009: Sevens end zone setup and kick-off target

**Date:** 2026-12-19

**Context:** Death Zone (p.94) describes Sevens setup loosely and says nothing
about where a kick-off may land. The core rulebook's kick-off and touchback
rules (p.41) talk about the receiving team's half, which has no direct
meaning on a Sevens pitch split into thirds.

**Decision:** Following an experienced Sevens player (Wayne's brother):

- A team may set up in its own end zone.
- A kick-off must be aimed at, and land in, any square beyond the kicking
  team's own line of scrimmage (middle third or receiving third). Landing in
  the kicking team's third or off the pitch is a touchback.

**Supporting source:** the later Sevens rules in Spike! Journal 22 (Third
Season era) state the kick-off rule explicitly: a ball landing between the
two lines of scrimmage is fine, and only leaving the pitch or crossing back
over the kicking team's own line causes a touchback. That publication is the
other edition, so only this point is taken from it.

**Consequences:** One helper, `isKickTarget`, covers both formats: "not in
the kicking team's setup area". If a FUMBBL or botbowl Sevens implementation
turns out to differ, add a note that supersedes this one.
