# 0022. Try five phone controls in a disposable practice drill

Proposed on gpt/tabletop. On a phone the deployed viewer separates
the pitch and the active decision by a scroll. Before moving controls
in the full match, try different ways to express intent one-handed.

Run npm run dev and open /src/game/phone/ in that server. Sling uses
inverse aim, Rip eliminates futures, Radio translates risk into sound,
Keys composes steps and Shadow vetoes lanes. One switcher, same starting
position. This is an isolated development entry, outside the normal
production build. Remove src/game/phone to retire the experiments.

Use the real engine for each play. Extract pathPreview from the viewer's
movePreview so a deliberately chosen path can be priced exactly, including
skill retries. The drill constructs the same scenario for each attempt.
Only Run it takes legal game actions. Undo edits an uncommitted route.
The scenario ends on a score or a fall. No league, bot or engine edits.

Tests walk every forward keyboard path and compare the canned routes
against legal steps. Keep the chosen control only after a phone trial
measuring mis-taps, risk comprehension and reach, including landscape
and the browser bars. No remote analytics or publishing in this proposal.
