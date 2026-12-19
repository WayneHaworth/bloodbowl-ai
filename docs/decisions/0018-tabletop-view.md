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
canvas supplies overlays, routes, roll badges and highlights to a TSL turf
material. The engine sees no camera or gesture data. The model follows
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

The room has a fixed backdrop with baked haze. This first pass omits
Foundry's moving atmosphere, time of day and lens postprocessing. The
two views share the existing HUD and replay format. Engine, bot and
league files are outside this proposal.
