<div align="center">

# 🎄 Christmas Tree Builder

### Decorate a photoreal 3D Christmas tree, right in your browser.
**900 lights. A crackling fire. Snow at the window. Nothing to install.**

<a href="https://christmas-tree-builder.pages.dev"><img src="media/hero.gif" alt="Christmas Tree Builder: close-ups of the lit tree, the room opening with Merry Christmas, Surprise me, lights out" width="100%"></a>

<a href="https://christmas-tree-builder.pages.dev"><img src="https://img.shields.io/badge/%F0%9F%8E%84%20Build%20your%20tree-live%20demo-c9a24a?style=for-the-badge" alt="Build your tree: live demo"></a>
<a href="media/promo.mp4"><img src="https://img.shields.io/badge/%E2%96%B6%20Watch%20the%20film-88%20s%2C%20with%20music-1f6f43?style=for-the-badge" alt="Watch the film"></a>

![React 19](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)
![PlayCanvas](https://img.shields.io/badge/PlayCanvas-2.25-e05c2a)
![WebGPU path tracing](https://img.shields.io/badge/WebGPU-path%20traced-8a2be2)
![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)
![Cloudflare Pages](https://img.shields.io/badge/Cloudflare-Pages-f38020?logo=cloudflare&logoColor=white)

</div>

---

## ✨ What you can do

Pick a tree, dress it branch by branch, then turn the room lights off and watch it glow by the fire.

| | |
| --- | --- |
| 🌲 **4 trees, 3 heights** | Fraser Fir, Blue Spruce, Snow Flocked or Candy Pink, at 6, 7.5 or 9 ft |
| 💡 **Up to 900 lights** | 9 colour sets (or your own colour), 8 ways to twinkle: Steady, Twinkle, Fade, Chase, Sparkle, Cascade, Alternate, Color cycle. Fairy, mini or big C9 bulbs |
| 🔴 **Ornaments, one branch at a time** | 11 glass and shaped ornaments, 4 finishes (mirror, satin, glitter, frosted), 17 colours. Click a branch to hang one, or press **Fill tree** and watch them drop in |
| ✨ **Garland, topper, base** | Beads, tinsel or ribbon. A star that turns on its stem, a north star, an angel, a bow or a snowflake. Skirts, a basket, a bucket, presents underneath |
| 🎲 **Surprise me** | A whole new look in one click |
| 🌙 **Lights out** | The room goes dark and the tree, the fire and the snow at the window carry it |
| 📸 **Photoreal photo** | Path traces your tree on your GPU: real bounce light, soft shadows, the fire reflected in every bauble |
| 🔗 **Share** | Your design travels in the link |

## 🖼️ Gallery

<table>
<tr>
<td width="50%"><img src="media/merry-christmas.jpg" alt="The room opens with Merry Christmas"><br><sub><b>The opening.</b> A macro of a branch pulls back to the room.</sub></td>
<td width="50%"><img src="media/lights-out.jpg" alt="Lights out by the fire"><br><sub><b>Lights out.</b> Only the tree, the fire and the snow.</sub></td>
</tr>
<tr>
<td><img src="media/closeup.jpg" alt="Macro of the needles and bulbs"><br><sub><b>Zoom right in.</b> Needles, bulbs and depth of field.</sub></td>
<td><img src="media/ornament.jpg" alt="A glass bauble reflecting the room"><br><sub><b>Real reflections.</b> Every bauble mirrors the room.</sub></td>
</tr>
<tr>
<td><img src="media/surprise.jpg" alt="Surprise me: a pink tree with a ribbon garland"><br><sub><b>Surprise me.</b> A new design in one click.</sub></td>
<td><img src="media/photoreal.jpg" alt="Path traced photo of the room"><br><sub><b>Photoreal.</b> Path traced in the browser, then denoised.</sub></td>
</tr>
<tr>
<td><img src="media/panel.jpg" alt="The decorating panel"><br><sub><b>The panel.</b> Seven steps from tree to room.</sub></td>
<td><img src="media/bookshelf.jpg" alt="The bookshelf with titled books"><br><sub><b>The details.</b> Titled books, a globe, stockings, a clock.</sub></td>
</tr>
</table>

## 🧠 Under the hood

Everything you see is built and lit live in the browser, from a single HTML file.

- **Real-time 3D with [PlayCanvas](https://playcanvas.com)**, driven from React 19 through `@playcanvas/react`. Thousands of instanced needle sprays, MSAA, SSAO, soft shadows, depth of field on close-ups, and room reflections captured into cube maps so every ornament mirrors the fire.
- **900 bulbs that actually light the tree.** They can't all be real lights, so their light is splatted into a 3D texture wrapped around the tree. Every bulb lights the needles next to it, and the twinkle modes animate it.
- **A path tracer in your tab.** The Photoreal button rebuilds the scene in three.js, path traces it on WebGPU (`three-gpu-pathtracer`, BVH built in a worker) and cleans it with Intel Open Image Denoise. The browser stays usable while it renders.
- **No hitch on the first click.** Under the loading screen, every ornament, garland, topper, base and bulb is drawn once out of sight, so their shaders compile there and not when you click.
- **It adapts.** It holds 60 fps on a discrete GPU, steps down by itself on integrated graphics, and falls back to a hand-drawn 2D renderer where WebGL2 isn't available.
- **One file, no server.** Vite and `vite-plugin-singlefile` inline the app, the engine, the textures, the models and the denoiser into one `index.html`. It even runs from `file://`.

## 🚀 Run it

```bash
npm install
npm run dev        # http://127.0.0.1:5173 with live reload
npm run build      # one self-contained index.html (also copied to deploy/)
npm run deploy     # build and publish to Cloudflare Pages
```

Address flags: `?2d` (2D renderer), `?nointro` (skip the loading screen), `?ultra` (top quality from the start), `?noadapt` (never step down).

More in the [development guide](docs/DEVELOPMENT.md) (testing, the Photoreal render, laptops with two GPUs) and the [architecture notes](docs/ARCHITECTURE.md).

## 🎬 The film was made by the app itself

[`media/promo.mp4`](media/promo.mp4) wasn't screen-recorded. `tools/video.mjs` puts the page on a virtual clock (time, frames, timers and CSS animations only move when the script says so), flies a scripted camera through the room, and saves every frame at full quality. The soundtrack is "Jingle Bells" (public domain), synthesised note by note in `tools/music.mjs` at 120 bpm so the cuts land on the bars.

```bash
node tools/music.mjs film/music.wav
node tools/video.mjs film film
node tools/video-cut.mjs film promo.mp4 film/music.wav
```

## 📁 Project layout

| Path | What's there |
| --- | --- |
| `app/index.html` | the page and its loading screen |
| `app/src/ui/` | React UI: the panel, toolbar, viewport, greeting |
| `app/src/engine/core.js` | the design state and the tree, light and garland layout |
| `app/src/engine/pc-*.js` | the PlayCanvas renderer: room, tree, effects, thumbnails |
| `app/src/engine/pt/` | the Photoreal path tracer |
| `app/src/engine/render2d.js` | the 2D fallback |
| `assets/` | CC0 textures and models, denoiser weights |
| `tools/` | headless tests, the film tools, asset fetchers |

## 🙏 Credits

- Photo textures and models: [Poly Haven](https://polyhaven.com) (CC0). Details in [`assets/CREDITS.md`](assets/CREDITS.md).
- Denoiser: [Intel Open Image Denoise](https://www.openimagedenoise.org) weights (Apache-2.0) via `oidn-webgpu`.
- Music: "Jingle Bells" by James Lord Pierpont (1857, public domain), arranged and synthesised in `tools/music.mjs`.

<div align="center">

### 🎁 If it made you smile, leave a ⭐ and share your tree!

**[christmas-tree-builder.pages.dev](https://christmas-tree-builder.pages.dev)**

Merry Christmas! 🎄

</div>
