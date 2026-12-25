# Development guide

Build it (`npm run build`), then open `index.html` in Chrome, Edge or Firefox. It needs no server and no internet: the app, the
PlayCanvas engine, the photo textures, the 3D models and the path tracer are all inlined into that
one file (about 22 MB). Add `?2d` to the address to force the 2D version. Without WebGL2 (or float
render targets) the app falls back to 2D on its own.

## Loading screen

The page shows its loading screen from its first few kilobytes (the 20 MB app script sits at the end
of the file): the title on the left, a big tree on the right that a strand of coloured lights winds
up from the foot to the star as loading progresses, with baubles appearing on the way and the star
lighting at 100%. Meanwhile the room, tree and decorations are built, the photos and models load,
the room reflections are captured, every ornament, garland, topper, base and bulb is drawn once
out of sight (so no shader compiles later, when someone clicks) and the panel's ornament pictures
are rendered. Then it fades into the opening shot, a "Merry Christmas" greeting rises and bursts
into sparks, and the tree turns slowly (it always opens turning; the star topper turns on its stem).
On this laptop's RTX 4060 that takes 22 to 26 s on a first visit. `boot.js` drives it; the screen
is in `app/index.html`, the greeting in `ui/Intro.jsx`.

## Deploy (Cloudflare Pages)

`npm run build` also writes `deploy/` (the single `index.html`, 21 MB, under Pages' 25 MiB file
limit, plus `_headers`). Then either:

    npx wrangler login                     # once
    npm run deploy                         # builds and uploads to the Pages project christmas-tree-builder

or upload the `deploy` folder in the Cloudflare dashboard (Workers & Pages > Create > Pages > Upload
assets).

## Photoreal render

The camera button opens the photo. In a browser with WebGPU (current Chrome and Edge), the photo has
a **Photoreal render** button: it rebuilds the scene in three.js and path-traces it (real bounce
light, soft shadows, reflections of the room in every ornament), then runs Intel Open Image Denoise
on it. The photo fills in live while it renders; **Finish now** stops early and denoises what is
there, **Cancel** stops the render and closes the photo. The finished photo gets a "Path traced" badge and downloads
at the chosen export size.

It renders for about 2.5 minutes, sizing the sample count (12 to 512) to what the GPU manages in
that time. On this laptop's Intel UHD GPU that is about 29 samples at 1600 x 900, 3 minutes from
click to photo. The browser stays usable meanwhile: the scene builds in a worker, and the GPU work
is fed one display frame at a time with at most 3 frames queued. The button is hidden in the 2D
version and in browsers without WebGPU.

## Stack

- React 19 for the UI, [PlayCanvas](https://playcanvas.com) 2.25.0 through `@playcanvas/react` 0.12.0
  for the 3D view. The scene itself is plain engine code: `SceneRoot` calls `R3.attach(app)` once and
  `R3.update()` every frame.
- The Photoreal render: three.js 0.188 (WebGPU), three-gpu-pathtracer 0.0.31, three-mesh-bvh 0.10.1,
  oidn-webgpu 0.7.1 with Intel's small HDR denoiser weights (`assets/weights/`). Code in
  `app/src/engine/pt/`.
- Vite 8 with `vite-plugin-singlefile` builds everything into one HTML file. Textures and `.glb`
  models are imported with `?inline`, because a page opened from `file://` can't fetch files.
- There is no React `StrictMode`: its double-mounted effects would build the GPU scene twice.

## Run it locally

    npm install          # once
    npm run dev          # the source with live reload: http://127.0.0.1:5173
    npm run build        # writes .build/index.html and copies it to ./index.html
    npm run preview      # serves the built file: http://127.0.0.1:4173

Address flags: `?2d` forces the 2D version, `?nointro` skips the title screen, `?noadapt` keeps full
quality whatever the frame rate, `?nothrottle` keeps drawing 60 frames a second when the window is
in the background (otherwise 20), `?ultra` starts at the top quality tier (1.5x supersampling,
4096 px shadow atlas). Without flags the quality adapts: below 28 fps it steps down, and a GPU that
holds 50 fps steps up to supersampling by itself.

## Laptops with two GPUs

Windows runs browsers on the integrated GPU by default, and a web page can't choose otherwise. On
this laptop that means the Intel UHD instead of the RTX 4060: 11 to 24 fps and a busy browser
instead of a steady 60 fps. To switch: Settings > System > Display > Graphics, pick the browser
(Chrome or Edge), Options > High performance, then restart the browser. `chrome://gpu` (or
`edge://gpu`) shows which GPU the browser is using.

## Edit and rebuild

| Folder | What it holds |
| --- | --- |
| `app/index.html`, `app/src/main.jsx`, `app/src/styles.css` | page shell, React entry, UI styles |
| `app/src/ui/` | React UI: `App`, `Panel` (the step panel), `Chrome` (toolbar, status, zoom), `Viewport` (canvas, wheel and pointer input), `Intro`, `controls`, `icons` |
| `app/src/store.js`, `app/src/runtime.js` | the design lives in the engine's mutable `state`; React subscribes with `useSyncExternalStore` |
| `app/src/engine/core.js` | design state, palettes, tree / lights / garland layout (shared by 2D and 3D) |
| `app/src/engine/render2d.js`, `room2d.js`, `sprites2d.js`, `view.js` | 2D canvas renderer (fallback) |
| `app/src/engine/pc-*.js` | PlayCanvas renderer, see [`ARCHITECTURE.md`](ARCHITECTURE.md) |
| `assets/tex/` | CC0 photo textures from Poly Haven (`python tools/fetch_textures.py` fetches them again) |
| `assets/models/` | CC0 Poly Haven models packed into small `.glb` files (`node tools/fetch_models.mjs [name]`) |
| `app/src/engine/pt/` | the Photoreal render: `pt-scene.js` (PlayCanvas scene to three.js), `pt-render.js` (path tracing, denoising, the photo finish), see [`ARCHITECTURE.md`](ARCHITECTURE.md) |
| `assets/weights/` | Open Image Denoise weights (Apache-2.0) |
| `assets/CREDITS.md`, `assets/models/CREDITS.md` | sources and licences |

## Testing

    node tools/cdp-shoot.mjs <outDir> [scenarios]

It opens `index.html` in headless Chrome, saves a JPEG per scenario and prints the render mode, frame
rate and any console errors or exceptions. Scenarios: `lit dark close closedark macro bare edit wheel
mobile export spin fire firedark star mantel lamp ornpanel ornshaped ornedit fill flyin chase
pathtrace`. `pathtrace` runs a Photoreal render and saves the photo (`pathtrace-photo.jpg`) and the
screen (`pathtrace.jpg`); it prints the scene and render stats.
`edit` walks through every garland, bulb, topper, base, wrap, tree style, height and theme;
`ornpanel`, `ornshaped` and `ornedit` cover the ornament step and the toolbar over a selected
ornament; `fill` catches Fill Tree mid-drop; `flyin` saves three moments of the opening shot.

Environment variables:

| Variable | Effect |
| --- | --- |
| `CTB_ADAPT=1` | let the quality step down as it does for users (shots are full quality otherwise) |
| `CTB_QUERY='&2d'` | force the 2D renderer |
| `CTB_PAGE=<path>` | test another copy of the page |
| `CTB_EVAL=<js>` | evaluate JS in the page after each scenario and print the result |
| `CTB_PT_SAMPLES=<n>` | `pathtrace`: fixed sample count (default 48 at 960 x 540); `0` uses the app's own size and time budget |
| `CTB_PT_W`, `CTB_PT_H` | `pathtrace`: trace size with a fixed sample count |
| `CTB_PT_DARK=1` | `pathtrace`: lights out first |
| `CTB_PT_STOP=<s>` | `pathtrace`: press Finish now after that many seconds |
| `CTB_PT_SHOT=<s>` | `pathtrace`: also save `pathtrace-progress.jpg` that many seconds in |
| `CTB_PT_LIMIT=<s>` | `pathtrace`: give up after that many seconds |
| `CTB_PT_DBG=<json>` | `pathtrace`: debug switches: `noNeedles`, `noBulbs`, `noDenoise`, `bounces`, `budget` (path steps per frame), `bloom` (0 turns it off), `offLights` (light names), `listGlow` (list emissive and transparent objects in the stats), `mainBVH` (no worker), `noGate` (no cap on queued frames), `inFlight` (the cap), `mega` (megakernel tracer) |
| `CTB_PT_PROFILE=1` | `pathtrace`: CPU profile of the page during the render, top functions by time |

Scenarios left out of the default run: `boot` (a first visit through the loading screen: its stages,
the time to ready and screenshots), `smooth` (31 panel actions as the UI does them, with the longest
frame after each) and `perf` (frame rate with features switched off one at a time). Their switches:
`CTB_SMOOTH_BOOT=1` (smooth after the loading screen), `CTB_STEPS=a,b` and `CTB_PERF=a,b` (only those),
`CTB_PROFILE=1` / `CTB_BOOT_PROFILE=1` (CPU profile per action / of the load), `CTB_LOADLOG=1` (when
each texture and model finished), `CTB_CHROME_ARGS` (extra browser switches, e.g.
`--use-adapter-luid=0,57393` for the NVIDIA GPU), `CTB_KEEP_PROFILE=1` (keep the browser profile; it
is deleted after each run, since a hundred runs of them once filled the disk).

The `pathtrace` scenario also prints a responsiveness line (long tasks and frame gaps on the page)
and an "other window" line: frame gaps in a second window animating a canvas while the render runs.

If a run hangs, a leftover headless Chrome is usually the cause; close it and run again.

## Making the promo film

    node tools/music.mjs film/music.wav                  # "Jingle Bells" (public domain), synthesised: 88 s at 120 bpm
    node tools/video.mjs film film                       # films every shot, frame by frame, from the dev server
    node tools/video-cut.mjs film promo.mp4 film/music.wav   # crossfades on the bars of the music, H.264 + AAC

`tools/video.mjs` runs the page on a virtual clock (`performance.now`, `requestAnimationFrame`,
timers and CSS animations only move when it steps them), so every frame is rendered at full
quality however long it takes and the motion is still exactly 30 fps. The shots and the cut are in
`tools/video-shots.mjs`; `VIDEO_PREVIEW=1` saves only the first, middle and last frame of each shot.
Needs `npm run dev` running and ffmpeg on the PATH (or `FFMPEG=<path>`).