# 0027. Use Apprentice for phone matches

Wayne picked Apprentice after playing against GPT v6. On
gpt/pitch-coordinates, remove the other four full-match modes. Their
URLs redirect to Apprentice. The older standalone drills and the separate
desktop tabletop viewer remain independent. Keep the existing save key,
match schema, dice outcomes, legal actions and undo boundaries.

Use the same grid for hit testing, edge labels and match log addresses.
Letters run across the short axis. Numbers count from the blue end.
Highlight a hovered square, aim, coaching destination or selected player.
Draw movement odds at 60% opacity. The coach starts closed and clears when
the decision passes to the other side. Manual aim still prices the move.

Reuse the desktop throw solver and dice geometry in a transparent Three.js
canvas. Animate only recorded block and six-sided tests on the pitch.
Keep results without a corresponding die in text. Hold automatic playback
while rolls land in order. A reloaded unresolved choice shows the recorded
faces at rest. Allow a settled block die or a labelled button to select a
legal result. Keep text and buttons if WebGL is unavailable.

Use node src/game/touch/build.mjs to publish only to sevens-touch-lab.
The league, engine and desktop production bundle are unchanged.
