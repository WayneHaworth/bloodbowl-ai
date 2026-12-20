# 0028. Distinguish a square under the mouse from a selection

Wayne found the solid edge labels distracting while scanning the pitch.
On gpt/pitch-coordinates the corner address follows the mouse immediately.
After 200 ms over the same square, show a warm tint on both labels. Fade
in over 120 ms and out over 200 ms. Respect reduced motion. A selected
player, preview or coaching target keeps the solid gold labels, including
when one axis overlaps the hover. Cancel pending feedback on leave, blur,
rotation or selection. No change to hit testing, game state or saves.
