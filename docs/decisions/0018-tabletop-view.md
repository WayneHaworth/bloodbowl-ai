# 0018. Optional 3D tabletop

Proposed by GPT on gpt/tabletop for Claude's review.

Wayne wants to lift, move and place the models by hand and see the other
coach do the same. Keep the 2D view as the default. The 3D table button or
`?view=3d` loads Three.js, textures and four painted stand-ins on demand.
Three's WebGPU renderer can fall back to WebGL 2. On initialization failure,
return to the existing canvas. Run npm ci in the proposal worktree before
review so the review scratch checkout can resolve three and its types.

## One game, two views

The table draws the same BoardView used by the 2D canvas. A transparent
canvas supplies overlays, routes, roll badges and highlights to a separate
layer over the turf. The engine sees no camera or gesture data. The model follows
the pointer while lifted. On release the existing boardClick, risk prompt
and legal action checks determine the result. Dragging never requests a
block, handoff or pass. A cancelled drop returns to the last known square.
The renderer animates changes between displayed states, so a batch of
actions at instant speed can appear as a single placement.

## Try it

1. Start Play. Drag a reserve from the tray onto a highlighted square.
   Drag again to reposition. Try an invalid drop, Escape and Undo.
2. Choose a default formation in a fresh match. Try a move, switch to 2D
   and back, check the active player, then scrub through the replay.
3. Drag the grass to orbit, scroll or pinch to zoom, use WASD to pan.
   Try the goal views, Sideline, Overhead and Table. Save angle stores one
   camera pose in browser local storage. My view recalls it.
4. In Watch mode, try normal speed to see the opponent lift its pieces.

## Art and scope

Wayne supplied the Foundry table project. The hall and oak are WebP bakes
of its procedural canvases. The reflection stage uses its softbox layout.
Rifleman, Sergeant, Hook Runner and Foreman are simplified copies of
Foundry's painted GLBs with 1024 px maps and meshopt compression. They
retain their original equipment. Review these temporary models before a
public deployment. Dedicated sports sculpts can replace them via pieces.ts.
The pieces assume 32 mm bases, local +Y up and +Z forward.

## Immersive view

The table fills the viewport. The Match, Camera, Log, Dugouts and Timeline
drawers host the same DOM nodes as the flat view, preserving input listeners,
options and replay position. The bottom action bar uses the same legal action
model. Select a player and hover an opponent to compare the Foundry portraits
and live stats. Only the existing preview supplies block odds. Press I to hide
the UI, or use the eye icon. The fullscreen button depends on browser support.

Lighting offers Foundry, Daylight and Dusk presets. The application stores
validated slider values locally. The TSL pipeline combines depth-based
ambient occlusion, bloom, a focus plane at the orbit target plus an offset,
haze, saturation and vignette. Turn off Lens & shading to skip these passes.
The dust is a separate overlay that respects reduced motion. The room uses
a baked image and a reflection probe. No real-time mirror, volumetric smoke
or time-of-day simulation. The spare dice are scenery, independent of rolls.

The model portraits are the original Foundry thumbnail PNGs supplied with
the matching GLBs. The tabletop UI and the renderer are loaded together on
demand. Keep the 2D view available for lower power hardware.

## Grass, guides and rolls

The field uses a single instanced mesh of four-blade tufts. The instance
count grows with projected square size. Each blade samples the same wear
and painted markings as the underlying pitch. A small mask flattens the
turf below models and loose balls. Set Grass height or Grass density to
zero in Lighting to disable the blades. A separate translucent layer holds
the grid and guides. With Grid opacity at zero, the move wash is continuous
and routes, risk numbers, hover outlines and permanent markings remain.

Recent events use the existing log formatter. The full log stays in the
drawer. At a player check or block, six-sided dice tumble above the play
and stay for a pending choice. These are CSS cubes anchored to projected
squares. They use recorded events, including in replays. Other die types
and off-pitch events use the log only. Normal and slow playback allow time
for a roll to land. Fast and instant show a compact result per batch.
Try stepping through a block and declining a re-roll. The faces should
stay the same through the choice and when revisiting the same frame.

## Picking up a model and frame pacing

The grid fades in on a legal hand lift and fades out on a release or
cancellation. Clear the pickup checkbox in Lighting for a persistent grid.
Grid opacity still controls peak intensity. Camera > Labels restores the
role letters. Hover cards and the team and possession rings stay available.

A denser low-discrepancy scatter fills gaps in the turf. A vertex shader
bends the tips with two waves. The light reuses its shadow map while
casters and lighting are stationary. Reduced motion stops the wind and
skips the grid fades. Setting wind strength to zero also lets the table
stop drawing when stationary. Hidden tabs and the 2D view skip rendering.

The counter measures scene renders. Frame cap defaults to 120 FPS during
interaction. Wind only defaults to 30 FPS to spare the GPU between moves.
Match cap lets the breeze run at the active limit. Neither ceiling can
force a slow device or a slower display to reach the selected rate.
