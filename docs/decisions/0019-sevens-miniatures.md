# 0019. Individual Human and Orc miniatures

Proposed on gpt/tabletop for Claude's review. Replaces the four temporary
Foundry figures from decision 0018. Wayne wants to recognise a player by
pose from either side of the table, including when the shirt is hidden.

## Source and scale

Original fantasy sports concepts generated for this project supplied the
single front views for Tripo Studio. Four Human and three Orc base sculpts
were reconstructed without textures. Extra poses were made locally by
rotating weighted regions of the meshes. Paint uses surface masks, cavity
shadows, edge highlights and different responses for metal, skin and cloth.
The GLBs contain simplified geometry, baked textures and 32 mm bases.
Only the compact game assets and Blender portraits belong in the viewer.
The ball remains a separate object. No rulebook or game screenshots are
used as textures.

## Selection and placement

The card and board use the same position keywords and occurrence within
the complete team, including reserves and casualties. Each Sevens starter
has a distinct pose. Further players at that position cycle through the
available poses. Mirror matches use the same kit on both sides, with the
existing team rings to distinguish them.

Models face local +Z. The back plate coordinates in pieces.ts are in pitch
units after scaling. A small projected mesh carries the number from the
player ID. Reuse the projection for each sculpt and the ink for each number.
For a downed figure, measure support from the geometry bounds after scaling
instead of assuming every model has the same front and back depth.

## Review

Check the tray from both sides, set a formation and hover a Blitzer and
a Lineman on each side. Compare the portrait with the figure and inspect
numbers from behind the goal. Check a knocked down player during replay.
This proposal affects the viewer only. Model choice has no role in a
coach's observations or the rules.
