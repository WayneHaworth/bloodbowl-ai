# 0023. Play complete matches through five mobile interfaces

Proposed on gpt/tabletop. The isolated drill tested gestures. Wayne wants
to compare whole interfaces in a real match against the frozen GPT v6.

Use a single Session, one opponent and one set of legal choices. Change the
presentation in place. A browser-local replay, undo boundaries, selection and
aim allow any entry to resume the match. Rebuild an interrupted opponent plan
by replaying only the decisions within its current activation on bot views.
Do not record hidden bot state or let visual dice determine the result.

Tabletop uses the painted portraits and existing physical dice solver on
demand. Broadcast tracks a player and replays recent actions. Commander
uses public pressure maps and route odds. One hand decouples aiming from
touch position. Apprentice projects the read-only planner onto the pitch.

Run node src/game/touch/build.mjs after the normal build to generate the
independent site in dist/touch. Publish those assets to sevens-touch-lab
only, preserving the original drills there. The main viewer build and league
are independent. No engine, bot strength or league proposal.

Tests cover undo, saved moves and resumed decisions against a continuous
opponent. On a physical device, check the Safari safe area, indirect targeting
and fallback when vibration or WebGL is unavailable.
