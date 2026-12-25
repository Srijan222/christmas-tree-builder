# 3D renderer notes (PlayCanvas)

History: a hand-written WebGL2 renderer was replaced by PlayCanvas on 2026-12-24
(`../_backup_webgl2_2026-12-24/`), then the app was ported to React and Vite
(`../_backup_playcanvas_vanilla_2026-12-24/` is the copy before the port).

## Files (`app/src/engine/`)
- `pc-util.js`: vector and matrix helpers, the `Geo` mesh builder (lathe, tube, rounded box, puffy
  shapes, faceted star, disc), instancing, `stdMat()` (a PBR material from a short option list),
  canvas textures (`PTEX`), photo textures (`photoTex`).
- `pc-fx.js`: custom GLSL. Bulb glass (800 instanced bulbs whose colour and brightness change every
  frame) and `SpriteBatch`, camera-facing sprites with an optional custom fragment shader (halos,
  glints, flames, embers, snow, floor reflections of the bulbs).
- `pc-room.js`: walls, floor, rug, chimney, firebox, mantel, bookcases, window, curtains, chair,
  firewood, the fourth wall behind the camera, and the room lights.
- `pc-fire.js`: the log fire (noise-shader flame sheets, charred logs with glowing cracks, coal bed)
  and the candle flames.
- `pc-props.js`: knitted stockings, wreath, fire tools, poinsettia, window frost, and the placement of
  the CC0 models.
- `pc-models.js`: loads the inlined `.glb` models (blob URL, container asset) and places them.
- `pc-tree.js`: needles, limbs, bulb glow volume, bulbs and cord, ornaments (and their drop and swing
  animation), garland, topper, base, presents.
- `pc-thumbs.js`: studio renders of ornaments for the panel tiles.
- `pc-main.js`: `R3.attach` / `R3.update`, camera, zoom, per-frame lighting, sway, room reflections,
  adaptive quality, picking, export.
- `pt/pt-scene.js`, `pt/pt-render.js`: the Photoreal render (see below).

## How it works
- World units are metres. The tree layout (branches, tufts, ornament slots, lights, garland path,
  presents) comes from `core.js`, the same data the 2D renderer uses. `treeK()` scales tree units to metres.
- Needles: about 5,800 instanced fir sprays in a bottle-brush arrangement, darker deeper in the crown.
  A depth-only copy renders first, so each pixel is lit once. Needles pass some light through
  (`diffuseTransmission`), and a shear in the instancing shader makes the tree sway when it turns.
- Bulb light on the needles: every bulb is splatted into a 64 x 72 x 64 3D texture each frame; a
  replaced `emissivePS` chunk reads it, so 800 bulbs light the needles around them without 800 lights.
  A second, coarse volume (16 x 18 x 16, about 13 cm cells) is rebuilt every frame with each cell's
  current bulb brightness over steady, so Twinkle, Chase, Cascade and the other modes run through the
  needle glow too. It costs a few thousand texels per frame instead of re-splatting 800 bulbs.
- Inner cone: an unlit cone textured with dark needle strokes fills the crown so the wall never shows
  through.
- Ornaments: a type gives the shape (Mercury, Matte, Ribbed, Quilted balls; Teardrop, Finial, Bell,
  Star, Snowflake, Heart, Candy cane), a finish gives the surface (Mirror, Satin, Glitter, Frosted).
  Placed ornaments are `{ t, c, s, f }`; designs saved before finishes (a `glitter` type, no `f`)
  are read through `ornSpec()`. Each ornament remembers where its parts sit in the instance buffers,
  and `updateOrnaments()` turns them about their hang point: a fresh one falls onto its branch,
  bounces on the hook and swings out; when the tree turns they all trail like pendulums, driven by the
  same spring as the needle sway. Only moving ornaments are rewritten each frame.
- Panel tiles: `pc-thumbs.js` draws the requested ornaments in one row with an orthographic camera
  into an offscreen target, in a layer of their own with three studio lights and the lights-on room
  reflections, reads it back once and caches each tile as a PNG. In 2D the painted sprites stand in.
- Opening shot: after the title screen the camera starts as a macro of one branch (8x, shallow depth
  of field), holds, then pulls back and swings round to the room view over about 6 s.
- Lighting: a shadow-casting key lamp, one fill, two fire spots (one facing out of the opening, one
  inside the firebox), the oil lamp and the mantel candles (both stay on in lights-out), moonlight, and
  warm lights inside the tree. Each light costs every pixel it reaches, so the count is kept low.
- Reflections: after load and after each design change, six cameras render a cube map from the middle
  of the room. It is the environment for reflections and ambient light; the lights-on version gets one
  extra bounce. A fourth wall with lit sconces behind the camera keeps reflections from showing a void.
- Post: `CameraFrame` with MSAA, SSAO, bloom, vignette, depth of field on the zoom focus, and the
  Khronos PBR Neutral tone mapper (ACES pushed the warm room to orange).
- Zoom: up to 10x. The wheel zooms by scroll distance toward the point under the cursor
  (`R3.surfaceAt` ray-marches the crown); the camera dollies toward it and the near plane follows.
- Procedural textures: knit stitches (height field to normal map, Fair Isle patterns per stitch),
  leaf veins, Voronoi ember cracks, firewood end grain, frost, mercury speckle, wrapping paper.

## Loading and smooth browsing
`app/index.html` holds the loading screen (inline CSS, compositor-only animations, `window.__boot`);
the build moves the inlined app script to the end of `<body>` so it paints first. `boot.js` waits for:
the first tree and decor builds (`R3.bootGate` holds each back one frame so the screen can name it),
`R3.pending` (photos, models), the reflection capture, then a tour of six designs that between them
show every ornament type in every finish, every garland, topper, base, bulb and wrapping (drawing
them compiles their shaders), the other tree styles' sprays, the panel's ornament pictures, and a
dozen steady frames. Adaptive quality ignores the loading frames.

Measured per panel action (`smooth` scenario, RTX 4060), longest frame after it, before and after:
tab to ornaments 1152 ms to 0-292 ms, Surprise me 736-1376 ms to 465 ms, garland, topper, base and
ornament changes 230-470 ms to 14-50 ms, tree style or height 300-780 ms to 125-173 ms, light
settings 300-460 ms to 104-118 ms. What changed:
- Shaders compile on the loading screen instead of on first use (up to 1.3 s a time before).
- `buildDecor3D` rebuilds only the parts whose settings changed (bulbs, ornaments, garland, topper,
  base with presents), not everything.
- The room reflections leave the needles out (5 M triangles drawn six times per capture), and a
  capture after a design change does the lit and the lights-out room on separate frames.

## Frame pacing
The engine's `autoRender` is off; `livePace()` in `pc-main.js` flags the frames to draw: at most 60
a second (this laptop's screen runs at 144 Hz), 20 while the window isn't the one in use, none
while a photo is path-traced. Skipped ticks also skip the scene update. `?nothrottle` keeps 60 in a
background window (the test harness instead emulates focus).

This laptop has two GPUs, an Intel UHD and an NVIDIA RTX 4060 Laptop GPU, and Windows gives
browsers the Intel one: WebGL and WebGPU both get it, even when asked for high performance. On the
Intel GPU the full live view draws 11 to 24 frames a second with the GPU flat out; on the RTX 4060
(tested with Chrome's `--use-adapter-luid`) it holds the 60 fps cap at full quality, and a Photoreal
render reaches 323 samples in its 150 s budget (0.2 samples/s on the Intel GPU).

## Adaptive quality
Integrated GPUs (Intel, AMD APUs) start two steps down (2x MSAA, no SSAO). The live view is
measured every 1.5 s after a 3 s warm-up, on frames drawn. Below 28 fps it steps
down: MSAA 4 to 2, then SSAO off, then 0.8 render scale, then no MSAA. Above 50 fps it steps up:
the canvas is rendered at 1.25x, then 1.5x its pixel size (supersampling, within 4096 px) with a
4096 px shadow atlas; if that drops it below 34 fps it goes back once and stays. Exports always
render at full quality. `?noadapt` turns the stepping off, `?ultra` starts at the top tier.

Tried and left off: PlayCanvas TAA (it reprojects camera motion only, so the turning tree and the
swinging ornaments ghosted badly, even with temporal upscaling) and PCSS soft shadows (they don't
compile with clustered lighting in 2.25).

Measured after phase 4 on this laptop (Intel UHD integrated GPU, headless Chrome, 1600 x 900):
20 to 24 fps at full quality, 22 to 25 fps after the steps. The 2D fallback ran at 40 to 47 fps
earlier in the day and about 30 fps in the last runs; the phase 3 build measured the same 31 fps then,
so that drop is the machine, not the code.

## Photoreal render (path tracer)
The live view stays PlayCanvas; the photo can be path-traced. Rewriting the app for three.js or
React Three Fiber was weighed and left: weeks of work for no live-view gain on this GPU.

`buildPTScene(R3, W, H, dbg)` in `pt/pt-scene.js` copies the live scene into three.js once per photo:
- Meshes come from the PlayCanvas meshes (`getPositions`, `getNormals`, `getUvs`, `getColors`,
  `getIndices`) and instance buffers (`vertexBuffer.storage`), about 5.1 M triangles and 17,000
  instances. `sanitize` repairs zero normals and tangents, `validInstances` drops collapsed
  instance matrices (ornaments hidden until their drop); both were sources of NaN pixels.
- `StandardMaterial` becomes `MeshPhysicalMaterial`: maps, gloss to roughness, metalness, clear coat,
  iridescence, alpha. Sheen is scaled to 0.12 because three.js renders it as a full layer. Clear glass
  (lamp chimneys, lantern panes) becomes real refraction. Vertex-colour emission (logs, coals) is
  split into five brightness bands, each an emissive copy. The needles also flag vertex-colour
  emission (a token value for the live glow shader); they are skipped, since as emitters their
  millions of triangles went into the light tree, a 5 s main-thread build for no visible light.
- The live view's fakes are left out: needle glow emission, the ceiling's emissive bounce, the
  tree-glow lights and the sprite effects (halos, glints, floor reflections, snow). The crown's inner
  cone becomes plain dark needle colour.
- Bulbs become small emissive glass spheres grouped by colour and brightness, so they light the
  needles themselves. Flames become emissive cards.
- Lights: intensity times pi, and for inverse-square lights times 16 d^2 / (d^2 + 1) at d = a third of
  the range, where PlayCanvas' falloff and true 1/d^2 agree. The fire's light is scaled by 0.55 and the
  candles' by 0.3, since their flames now emit too. Each light gets a size for soft shadows (lamp
  0.14 m, fire 0.22, moon 0.4, others 0.04).
- A `PhysicalCamera` with the photo's framing and f/7 focused on the tree.

`pathTrace()` in `pt/pt-render.js` runs three-gpu-pathtracer's WebGPU path tracer:
- 5 bounces, a fixed frame budget of 2^18 path steps (60 to 130 ms of tracing per frame here; the
  first version's 500,000 let other windows stall for over a second). Fixed, since the wavefront
  tracer reallocates its paths whenever the budget changes.
- One frame per display frame, and never more than 3 frames queued on the GPU (counted with
  `queue.onSubmittedWorkDone()`). Waiting for every frame before the next was tried: the completion
  arrives late, so it rendered about 30% slower.
- The geometry BVHs build in a worker (`pt-bvh.js`, `bvh.worker.js`, inlined by Vite so it runs from
  disk too), falling back to the main thread if workers fail.
- Sample count from a time budget of 150 s, sized during the render: every 2 s, the samples that fit
  the time left at the rate since the first sample, between 12 and 512, fixed once the goal is near.
  A separate 3-sample measuring pass read 4x slower than the real render and cost a minute itself.
- Traced at up to 1600 px wide, then scaled to the export size.
- Open Image Denoise (small HDR model with albedo and normal guides) runs when the samples are in.
  If its output overflows (NaN, a pixel at half-float max, or a mean over 50) the raw samples are
  used instead.
- The finish runs on the CPU once: bloom from the light above white (capped at 2.5 over white, so
  800 bulbs can't fog the tree; a tight halo at 0.4 and a wide veil at 0.08), Khronos PBR Neutral
  tone mapping, the live view's grading and vignette.

Measured on this laptop (Intel UHD integrated GPU, 1600 x 900 trace, app defaults): 0.2 samples per
second, 29 samples, 3 minutes from click to photo; scene conversion 0.6 s, scene build 1.7 s.
Debug switches (`R3.ptDebug`, set by the harness from `CTB_PT_DBG`) are listed in the README.

Responsiveness while it renders (harness probe: long tasks on the page, and frame gaps in a second
window animating a canvas, which stands in for other tabs):

| | First version | Now |
|---|---|---|
| Longest freeze of the page | 7.6 s, once 36 s | 1.3 s (the scene build) |
| Page frame gaps over 1 s | 15 | 1 |
| Other window: longest frame gap | 1.0 to 1.1 s (the old frame loop) | 0.7 s |

The freezes came from the main thread: the BVH build (now in a worker) and a light tree over the
needles' millions of triangles (now not emitters, see above).

Fixed on the way: the first photos came out white (the result is now copied to the target twice, a
frame apart, before it is read back), the denoiser now and then returned an overflowed
image (the fallback above), and in lights-out photos the wide bloom of the dense bulbs drew a hard
yellow haze along the tree's left side (the cap above).

Known limits: the denoiser prints deprecation warnings from oidn-webgpu 0.7 because
three-gpu-pathtracer 0.0.31 still uses the old API; the photo is a still, so twinkle and the swing
of ornaments are frozen; ornaments still waiting for their drop are left out. Mirror ornaments look
darker in the live view than in the photo, because the live view reflects a dim captured room.

## Bugs found and fixed
- `gTube` was wound clockwise seen from outside, so every tube was drawn inside-out: you saw the inner
  far wall. Fire logs looked hollow, the stocking cuffs vanished, and limbs, cords, hooks and fire tools
  were subtly wrong. Fixed in phase 3.
- Replacing `transformInstancingVS` stops the engine mapping the instance attributes, so the sway
  material maps `instance_line1..4` itself.
- Flame sheets in front of the logs washed them out to pale shapes; they now stand behind the logs.
- Packed glass textures from the models rendered as smoky black; model glass is replaced with clear glass.
- PlayCanvas frees a mesh when its last mesh instance is destroyed, so cached meshes hold an extra
  reference (`kept()` / `keptAll()`).
- Nothing at module top level touches `pc` before the WebGL probe, so the 2D fallback still loads
  without the engine.
- The tree skirt was wound clockwise and faced the floor.

## Known gaps
- The animated needle glow works per 13 cm cell, not per bulb, so a fast Chase blurs a little.
- Ornaments don't collide with needles or each other while they swing.
- The ceiling's bounce light is faked with a little emission.
- Not tested on a phone or a discrete GPU.
