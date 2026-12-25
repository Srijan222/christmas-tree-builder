import * as pc from 'playcanvas';
import { TAU, TOPPER_COLORS, TREE_R, TRUNK_H, clamp, coneR, lerp, lights, mulberry32, state, tree } from './core.js';
import { FX_STRIDE, SpriteBatch } from './pc-fx.js';
import { updateFire } from './pc-fire.js';
import { buildRoom } from './pc-room.js';
import { buildDecor3D, buildTree3D, ornRadius, slotHang, sprayMeshes, swayMaterial, updateGlow, updateGlowAnim, updateOrnaments } from './pc-tree.js';
import { updateThumbs } from './pc-thumbs.js';
import { M4, MatBuf, PTEX, R3, V, WR, canvasTex, hexLin, instanced, srgbToLin, stdMat, treeK } from './pc-util.js';
import { lightColorIndex, lightIntensity, sim } from './render2d.js';
import { drag, isMobile, layout, panelGeometry } from './view.js';

/* =====================================================================
   PlayCanvas renderer, part 5: the R3 interface the app calls.
   The PlayCanvas Application itself is created by <Application> from @playcanvas/react
   (see ui/Viewport.jsx); R3.attach(app) builds the scene into it and R3.update() runs once
   per engine frame before the engine renders.
   R3.attach(app), R3.detach(), R3.resize(w, h, dpr), R3.update(), R3.pickSlot(x, y, touch),
   R3.overTree(x, y), R3.snapshot(w, h)
   ===================================================================== */
export { R3 };

// WebGL2 with renderable float targets, tested on a throwaway canvas before React mounts the
// PlayCanvas canvas, so the 2D fallback can still take over cleanly.
R3.probe = function () {
  if (!pc.Application || !pc.CameraFrame) return false;
  try {
    const c = document.createElement('canvas'); c.width = c.height = 4;
    const gl = c.getContext('webgl2');
    if (!gl) return false;
    const ok = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    return ok;
  } catch (e) { return false; }
};

// graphics device options for <Application>: MSAA happens in CameraFrame, not on the back buffer
export const DEVICE_OPTIONS = { antialias: false, alpha: false, depth: true, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };

R3.attach = function (app) {
  R3.app = app; R3.device = app.graphicsDevice; R3.cv = app.graphicsDevice.canvas;
  app.autoRender = false;                       // R3.update flags the frames to draw (livePace)
  const sc = app.scene;
  sc.ambientLight = new pc.Color(0.05, 0.042, 0.035);
  sc.exposure = 0.9;
  sc.lighting.shadowsEnabled = true;
  sc.lighting.cookiesEnabled = false;
  sc.lighting.areaLightsEnabled = false;
  sc.lighting.shadowAtlasResolution = 2048;
  sc.lighting.shadowType = pc.SHADOW_PCF5_32F;
  sc.lighting.maxLightsPerCell = 16;
  sc.lighting.cells = new pc.Vec3(14, 8, 12);

  // main camera; its projection is ours so picking matches exactly (and phones get an off-centre lens)
  const cam = (R3.camE = new pc.Entity('camera'));
  cam.addComponent('camera', { clearColor: new pc.Color(0.01, 0.008, 0.006), nearClip: 0.04, farClip: 40, fov: 47 });
  cam.camera.layers = cam.camera.layers.filter((id) => id !== pc.LAYERID_SKYBOX);
  cam.camera.calculateProjection = (mat) => { if (R3.projM) mat.set(R3.projM); };
  // depth-only prepass for the needles: thousands of overlapping sprays would otherwise run the full
  // lighting shader many times per pixel; with depth laid down first each pixel is shaded once
  const layers = app.scene.layers, world = layers.getLayerByName('World');
  R3.preLayer = new pc.Layer({ name: 'DepthPre' });
  layers.insertOpaque(R3.preLayer, layers.getOpaqueIndex(world));
  cam.camera.layers = cam.camera.layers.concat([R3.preLayer.id]);
  const dm = (R3.depthMat = new pc.StandardMaterial());
  dm.useLighting = false; dm.useSkybox = false; dm.useFog = false; dm.diffuse = new pc.Color(0, 0, 0);
  dm.redWrite = dm.greenWrite = dm.blueWrite = dm.alphaWrite = false; dm.cull = pc.CULLFACE_NONE; dm.update();
  swayMaterial(dm);                             // only the needles use the prepass; it must bend them the same way
  R3.swayId = R3.device.scope.resolve('uSway'); R3.swayId.setValue(0);
  R3.sway = { x: 0, v: 0, t: null, th: null };
  app.root.addChild(cam);
  const cf = (R3.cf = new pc.CameraFrame(app, cam.camera));
  cf.rendering.samples = 4;
  cf.rendering.toneMapping = pc.TONEMAP_NEUTRAL;
  cf.bloom.intensity = 0.02; cf.bloom.blurLevel = 14;
  cf.ssao.type = pc.SSAOTYPE_LIGHTING; cf.ssao.intensity = 0.55; cf.ssao.radius = 40; cf.ssao.samples = 12; cf.ssao.power = 6; cf.ssao.minAngle = 12; cf.ssao.scale = 0.5;
  cf.vignette.intensity = 0.42; cf.vignette.inner = 0.42; cf.vignette.outer = 1.15; cf.vignette.curvature = 0.6;
  cf.grading.enabled = true; cf.grading.saturation = 1.04; cf.grading.contrast = 1.06; cf.grading.brightness = 1;
  cf.dof.enabled = false; cf.dof.nearBlur = true; cf.dof.highQuality = true;
  // (TAA was tried and left off: PlayCanvas reprojects camera motion only, so the turning tree and
  // the swinging ornaments ghosted. PCSS soft shadows don't compile with clustered lighting.)
  // ?ultra starts at the top quality tier (what a fast GPU steps up to by itself, see adaptQuality)
  if (/[?&]ultra/.test(location.search)) { R3.ssaa = 1.5; sc.lighting.shadowAtlasResolution = 4096; }
  cf.update();
  R3.cfKey = '';

  R3.treeRoot = new pc.Entity('tree'); app.root.addChild(R3.treeRoot);
  R3.treeRoot.setLocalPosition(WR.treeX, 0, WR.treeZ);
  buildRoom();
  buildMantelGarland();
  buildGlowLights();
  const T = PTEX.halo(), F = PTEX.flame();
  R3.fx = {
    halo: new SpriteBatch('halos', T, true, R3.treeRoot, 1024),        // tree-local
    glint: new SpriteBatch('glints', T, true, R3.treeRoot, 1024),
    floorRefl: new SpriteBatch('floor-reflections', T, true, R3.treeRoot, 400),   // tree-local
    hover: new SpriteBatch('hover', T, true, R3.treeRoot, 4),
    sel: new SpriteBatch('selection', canvasTex(128, 128, (g, w) => {
      const gr = g.createRadialGradient(w / 2, w / 2, w * 0.36, w / 2, w / 2, w * 0.5);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.35, 'rgba(255,255,255,1)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    }, { clamp: true, linear: true }), true, R3.treeRoot, 2),
    fire: new SpriteBatch('fire', F, true, null, 256),                  // world
    glow: new SpriteBatch('glow', T, true, null, 64),
    snow: new SpriteBatch('snow', PTEX.snow(), true, null, 300),
  };
  R3.cam = { yaw: 0.2, pitch: 0.07, dist: 4.55, target: [-0.62, 1.08, -0.62] };
  R3.designKey = ''; R3.treeKey = '';
  R3.env = { on: null, dark: null, want: 0, frames: 0 };
  R3.onTexturesReady = () => { R3.env.want = 1; };
  if (!R3.pending) R3.env.want = 1;
  R3.ok = true;
  window.__ctbR3 = R3;                          // for tools/cdp-shoot.mjs
  return true;
};
// React unmounts the <Application> (and destroys the engine app) after this
R3.detach = function () {
  R3.ok = false;
  for (const k of ['treeParts', 'decorParts', 'sprayCache', 'bulbMeshCache', 'ornMesh', 'ornMats', 'beadMesh', 'tinselMesh', 'topMesh', 'quadMesh', 'cube', 'cubeRig', 'cubeCams', 'shell', 'seats', 'fillers',
    'needleMats', 'innerMat', 'glowMats', 'glowTex', 'glowB', 'clutterTex', 'fireFx', 'oilFlame', 'props', 'glassMat', 'socketMat', 'cordMat', 'copperMat', 'capMat', 'wireMat', 'garMats', 'baseMats', 'ribbonMats', 'kraftTex', 'paperTex', 'mercTex', 'glitTex', 'fxFormat', 'fxAttr', 'q',
    'glowAnimTex', 'glowAnimNum', 'glowAnimDen', 'glowAnimSteady', 'ornAnim', 'thumb', 'glints', 'decorBy', 'decorTree']) delete R3[k];
  R3.app = R3.device = R3.cv = null;
};

// dpr: the page's pixel ratio; R3.ssaa (set by adaptQuality on fast GPUs) supersamples on top of it
R3.resize = function (w, h, dpr) {
  const s = Math.min(dpr * (R3.ssaa || 1), 4096 / Math.max(w, h, 1));
  const W = Math.max(2, Math.round(w * s)), H = Math.max(2, Math.round(h * s));
  R3.cssW = w; R3.cssH = h; R3.dpr = dpr; R3.W = W; R3.H = H;
  R3.device.setResolution(W, H);
};

/* ---------- static extras ---------- */
export function buildMantelGarland() {
  const [m] = sprayMeshes('fir'), M = R3.mantel, rnd = mulberry32(88), buf = new MatBuf(160);
  const mat = stdMat({ vcol: true, diffuse: [190, 190, 190], gloss: 0.4, twoSided: true });
  const put = (p, d, s) => {
    d = V.norm(d); let side = V.norm([-d[2], 0, d[0]]); if (!isFinite(side[0])) side = [1, 0, 0];
    const u = V.cross(side, d);
    buf.push(M4.basis(V.mul(d, s), V.mul(u, s), V.mul(side, s), p));
  };
  for (let i = 0; i < 130; i++) {
    const t = i / 129, x = M.x - M.w / 2 + 0.06 + t * (M.w - 0.12), y = M.y + 0.08 + rnd() * 0.04, z = M.z + 0.04 + (rnd() - 0.5) * 0.12;
    const a = rnd() * TAU, front = i % 3 === 0;                  // every third spray spills over the front edge
    put([x, y, z + (front ? 0.08 : 0)], front ? [Math.cos(a) * 0.6, -0.35 - rnd() * 0.3, 0.8] : [Math.cos(a), 0.1 + rnd() * 0.3, Math.sin(a) * 0.6 + 0.3], 0.19 + rnd() * 0.1);
  }
  // a swag hanging down the left end
  for (let i = 0; i < 26; i++) {
    const t = i / 25, x = M.x - M.w / 2 + 0.04 + (rnd() - 0.5) * 0.05, y = M.y + 0.04 - t * 0.62, z = M.z + 0.14 + (rnd() - 0.5) * 0.05;
    put([x, y, z], [(rnd() - 0.5) * 0.8, -0.7, 0.3 + rnd() * 0.4], 0.12 + rnd() * 0.06);
  }
  instanced(m, mat, buf.d, buf.n, R3.roomRoot, { name: 'mantel-pine' });
}
// glow of the fairy lights on the needles: a ring of soft lights inside the crown
export function buildGlowLights() {
  R3.glowLights = [];
  for (const [y, n, rk] of [[0.18, 3, 0.55], [0.56, 2, 0.48]]) {
    for (let j = 0; j < n; j++) {
      const a = (j / n) * TAU + y * 5, e = new pc.Entity('tree-glow');
      e.addComponent('light', { type: 'omni', color: new pc.Color(1, 0.8, 0.5), intensity: 0, range: 1.1, falloffMode: pc.LIGHTFALLOFF_INVERSESQUARED, castShadows: false });
      e.base = [Math.cos(a) * rk, y, Math.sin(a) * rk];
      R3.treeRoot.addChild(e); R3.glowLights.push(e);
    }
  }
}

/* ---------- camera ---------- */
export function designKey() {
  return JSON.stringify([state.placed, state.garland, state.topper, state.base, state.tree, state.lights.count, state.lights.palette, state.lights.custom, state.lights.layout, state.lights.bulb]);
}
// Zoom: from the room view (z = 1) the camera dollies toward a focus point on the outside of the
// foliage (the point under the cursor when zooming with the wheel), so close-ups look at needles
// and ornaments instead of flying into the trunk. At 10x the camera is about 30 cm from the needles.
export const ZOOM_MAX_3D = 10;
R3.camera = function (W, H, exportMode) {
  // R3.camOverride {eye, tgt, fov}: a scripted camera (tools/video.mjs films the promo with it)
  const ov = !exportMode && R3.camOverride;
  if (ov) {
    const near = ov.near || 0.02;
    return { eye: ov.eye, tgt: ov.tgt, view: M4.lookAt(ov.eye, ov.tgt, [0, 1, 0]), proj: M4.persp(ov.fov || 0.82, W / H, near, 40), near };
  }
  const z = exportMode ? 1 : sim.zoom || 1;
  const base = !exportMode && isMobile() ? R3.cameraFit(W, H) : R3.cameraRoom(W, H);
  let eye = base.eye, tgt = base.tgt, near = 0.04;
  if (z > 1.0001) {
    const f = 1 - 1 / z, e = f * f * (3 - 2 * f);
    const fp = R3.focus || (R3.focus = R3.defaultFocus(base));
    const d0 = V.len(V.sub(base.eye, base.tgt)), dir = V.norm(V.sub(base.eye, base.tgt));
    const dist = Math.max(0.14, d0 / Math.pow(z, 1.12));
    tgt = V.lerp(base.tgt, fp, e);
    eye = V.add(tgt, V.mul(dir, dist));
    near = clamp(dist * 0.1, 0.006, 0.04);
  }
  const proj = M4.persp(base.fov, base.aspect, near, 40);
  if (base.shift) proj[9] = base.shift;
  if (base.shiftX) proj[8] = base.shiftX;
  return { eye, tgt, view: M4.lookAt(eye, tgt, [0, 1, 0]), proj, near };
};
// the room's fixed composition: fireplace left, tree, window right
R3.cameraRoom = function (W, H) {
  const c = R3.cam, k = treeK() / 1.95, yaw = c.yaw + (R3.camYaw || 0);   // camYaw: the swing of the opening fly-in
  const tgt = [c.target[0], c.target[1] * (0.9 + 0.1 * k), c.target[2]], dist = c.dist * (0.92 + 0.08 * k);
  const eye = [tgt[0] + Math.sin(yaw) * Math.cos(c.pitch) * dist, tgt[1] + Math.sin(c.pitch) * dist, tgt[2] + Math.cos(yaw) * Math.cos(c.pitch) * dist];
  const aspect = W / H, fov = aspect < 1.2 ? 2 * Math.atan(Math.tan(0.5 * 0.82) * (1.35 / aspect)) : 0.82;
  return { eye, tgt, fov, aspect };
};
// phones: fit the whole tree in the strip between the toolbar and the bottom sheet (off-centre lens)
// (and phones held sideways: the strip right of the slim side panel; both axes off-centre)
R3.cameraFit = function (W, H) {
  const cssW = R3.cssW || W, cssH = R3.cssH || H, [pl, pb] = panelGeometry(), side = layout() === 'side';
  const top = side ? 48 : 60, bot = cssH - pb - (side ? 40 : 48), regionH = Math.max(140, bot - top);
  const left = pl, regionW = Math.max(160, cssW - left), fr = 0.74, K = treeK();
  const treeH = (1.13 + TRUNK_H) * K + 0.08, treeW = 2 * TREE_R * K * 1.45;
  // the tree a little smaller in a wide strip, so some of the room shows round it
  const fill = side ? 0.86 : 0.92;
  const half = Math.max(treeH * 0.5, (treeW * 0.5 * regionH) / regionW) / fill;
  const dist = half / Math.tan(fr / 2), yaw = 0.14, pitch = 0.05;
  const tgt = [WR.treeX + 0.04, treeH * 0.48, WR.treeZ];
  const eye = [tgt[0] + Math.sin(yaw) * Math.cos(pitch) * dist, tgt[1] + Math.sin(pitch) * dist, tgt[2] + Math.cos(yaw) * Math.cos(pitch) * dist];
  const fov = 2 * Math.atan((Math.tan(fr / 2) * cssH) / regionH);
  return { eye, tgt, fov, aspect: W / H, shift: -(1 - (2 * (top + regionH / 2)) / cssH), shiftX: -((2 * (left + regionW / 2)) / cssW - 1) };
};
// a point on the outside of the foliage, half way up, facing the camera
R3.defaultFocus = function (base) {
  const k = treeK(), y = 0.5, d = V.norm([base.eye[0] - WR.treeX, 0, base.eye[2] - WR.treeZ]), r = coneR(y) * k * 1.02;
  return [WR.treeX + d[0] * r, (y + TRUNK_H) * k, WR.treeZ + d[2] * r];
};
// where a ray through the pixel first meets the foliage (world metres), or null
R3.surfaceAt = function (px, py) {
  const cam = R3.lastCam; if (!cam) return null;
  const P = cam.proj, fw = V.norm(V.sub(cam.tgt, cam.eye)), rt = V.norm(V.cross(fw, [0, 1, 0])), up = V.cross(rt, fw);
  const nx = (px / R3.cssW) * 2 - 1, ny = 1 - (py / R3.cssH) * 2;
  const dir = V.norm(V.add(fw, V.add(V.mul(rt, (nx + P[8]) / P[0]), V.mul(up, (ny + P[9]) / P[5]))));
  const k = treeK();
  for (let t = 0.05; t < 12; t += 0.01) {
    const p = V.add(cam.eye, V.mul(dir, t)), y = p[1] / k - TRUNK_H;
    if (y < 0 || y > 1) continue;
    if (Math.hypot(p[0] - WR.treeX, p[2] - WR.treeZ) < coneR(y) * k * 1.02) return p;
  }
  return null;
};
R3.resetFocus = function () { R3.focus = null; R3.focusGoal = null; };
// the branch the opening shot starts on: low on the side facing the camera, a little to the left,
// where there are bulbs and ornaments close together
R3.introFocus = function () {
  const base = R3.cameraRoom(R3.W || 1600, R3.H || 900), k = treeK(), y = 0.4;
  const a = Math.atan2(base.eye[0] - WR.treeX, base.eye[2] - WR.treeZ) - 0.22, r = coneR(y) * k * 1.0;
  return [WR.treeX + Math.sin(a) * r, (y + TRUNK_H) * k, WR.treeZ + Math.cos(a) * r];
};

/* ---------- per-frame lighting ---------- */
export function lightAmount() { return Math.sqrt(lights.n / 800) * state.lights.brightness; }
export function setLights(lit, t) {
  const L = R3.L, l2 = lit * lit, dark = 1 - lit, fire = state.room.fire ? sim.flicker * (0.8 + 0.2 * Math.sin(t * 17.3) * Math.sin(t * 5.1)) : 0;
  const room = 0.2 + 0.8 * l2;
  L.lamp.light.intensity = 3.4 * room; L.fill.light.intensity = 1.7 * room;
  const sconce = R3.M.sconce, sk = 6 * l2;                   // the room's own lamps (seen only in reflections)
  if (sconce && Math.abs(sconce.emissiveIntensity - sk) > 1e-3) { sconce.emissiveIntensity = sk; sconce.update(); }
  const ceil = R3.M.ceil, ck = 0.6 * l2 + 0.04;              // fake bounce light on the ceiling (pc-room.js)
  if (ceil && Math.abs(ceil.emissiveIntensity - ck) > 1e-3) { ceil.emissiveIntensity = ck; ceil.update(); }
  L.fire.light.intensity = 1.3 * fire * (1 + 0.4 * dark); L.fireIn.light.intensity = 1.25 * fire;
  L.moon.light.intensity = 0.35 + 0.45 * dark;
  // practical lights stay on when the room lights go out: the oil lamp and the mantel candles
  if (L.oil) L.oil.light.intensity = 0.9 * (0.95 + 0.05 * Math.sin(t * 9.1) * Math.sin(t * 3.7));
  if (L.candle) L.candle.light.intensity = 0.32 * (0.9 + 0.1 * Math.sin(t * 11.3) * Math.sin(t * 4.3));
  const amt = lightAmount(), avg = srgbToLin(lights.avg), mx = Math.max(avg[0], avg[1], avg[2], 1e-3), k = treeK();
  const col = new pc.Color(0.62 + 0.38 * avg[0] / mx, 0.62 + 0.38 * avg[1] / mx, 0.62 + 0.38 * avg[2] / mx);   // bulb light on needles reads paler than the bulbs
  for (const e of R3.glowLights) {
    e.light.color = col; e.light.intensity = lights.n ? amt * (0.18 + 0.15 * dark) : 0; e.light.range = 1.35 * k / 1.95;
    e.setLocalPosition(e.base[0] * coneR(e.base[1]) / TREE_R * TREE_R * k, (e.base[1] + TRUNK_H) * k, e.base[2] * coneR(e.base[1]) / TREE_R * TREE_R * k);
  }
  // fairy-light fill on the needles themselves (emissive, follows the vertex colours)
  const ek = lights.n ? amt * (0.002 + 0.007 * dark) : 0;
  for (const m of R3.needleMats || []) { m.emissive.set(col.r * ek * m.glowK, col.g * ek * m.glowK, col.b * ek * m.glowK); m.update(); }
}

// the sprays lag behind when the tree turns and spring back when it stops (an under-damped spring
// driven by the turning speed; about 1.3 Hz, settles in a second). Feeds uSway in the needle shader.
export function updateSway(t) {
  const S = R3.sway; if (!S) return;
  const dt = S.t === null ? 0 : clamp(t - S.t, 0, 0.05), w = dt > 0 ? (sim.theta - S.th) / dt : 0;
  S.t = t; S.th = sim.theta;
  if (dt > 0) {
    const target = clamp(-w * 0.03, -0.07, 0.07);
    S.v += ((target - S.x) * 70 - S.v * 5) * dt; S.x += S.v * dt;
    if (Math.abs(S.x) < 1e-5 && Math.abs(S.v) < 1e-4) S.x = S.v = 0;
  }
  R3.swayId.setValue(S.x);
}
// strength of the bulb glow on the needles (see buildGlowVolume), stronger with the room lights off.
// How bright the bulbs are right now, place by place, comes from the animated volume (updateGlowAnim).
export function glowGain(dark) {
  if (!lights.n || !R3.bulbI || !R3.bulbI.length) return 0;
  return state.lights.brightness * (1.5 + 4 * dark);
}

/* ---------- room reflections: render a cube map from the middle of the room ---------- */
export function captureEnv(lit) {
  const app = R3.app, dev = R3.device;
  if (!R3.cube) {
    R3.cube = new pc.Texture(dev, { name: 'room-cube', width: 256, height: 256, format: pc.PIXELFORMAT_RGBA16F, cubemap: true, mipmaps: false, minFilter: pc.FILTER_LINEAR, magFilter: pc.FILTER_LINEAR });
    R3.cubeRig = new pc.Entity('cube-rig'); app.root.addChild(R3.cubeRig);
    const rots = [[0, 90, 0], [0, -90, 0], [-90, 0, 180], [90, 0, 180], [0, 180, 0], [0, 0, 0]];
    const world = app.scene.layers.getLayerByName('World').id;
    R3.cubeCams = rots.map((r, i) => {
      const rt = new pc.RenderTarget({ colorBuffer: R3.cube, depth: true, face: i, origin: pc.RENDERTARGET_ORIGIN_TOP });
      // (no tone mapping, like the main camera's HDR scene pass, so both use the same compiled shaders:
      // with linear tone mapping the first capture compiled a second set, 7 s on the loading screen)
      const e = new pc.Entity('cube-cam'); e.addComponent('camera', { fov: 90, nearClip: 0.05, farClip: 30, clearColor: new pc.Color(0, 0, 0), layers: [world], gammaCorrection: pc.GAMMA_NONE, toneMapping: pc.TONEMAP_NONE, renderTarget: rt, priority: -1 });
      e.setLocalEulerAngles(r[0], r[1], r[2]); R3.cubeRig.addChild(e); e.enabled = false;
      return e;
    });
  }
  R3.cubeRig.setPosition(0.35, 1.25, 1.15);
  setLights(lit, 1.0);
  // without the needles: five million triangles drawn six times made each capture a long frame,
  // for a blurry green shape the inner cone and the limbs stand in for well enough
  const hidden = (R3.treeParts || []).filter((e) => e.name === 'needles' && e.enabled);
  hidden.forEach((e) => (e.enabled = false));
  R3.camE.enabled = false; R3.cubeCams.forEach((e) => (e.enabled = true));
  try { app.render(); } finally {
    R3.cubeCams.forEach((e) => (e.enabled = false)); R3.camE.enabled = true;
    hidden.forEach((e) => (e.enabled = true));
  }
  const src = pc.EnvLighting.generateLightingSource(R3.cube, { size: 128 });
  const atlas = pc.EnvLighting.generateAtlas(src, { size: 512 });
  src.destroy();
  return atlas;
}
export function updateEnv() {
  const E = R3.env, sc = R3.app.scene;
  if (E.want && !E.on) {
    // first time: on, on again with the first result as ambient (one bounce), then the lights-out version
    sc.skyboxIntensity = 1;
    E.on = captureEnv(1); sc.envAtlas = E.on;
    E.on2 = captureEnv(1); sc.envAtlas = E.on2; E.on.destroy(); E.on = E.on2;
    sc.skyboxIntensity = 0.18;
    E.dark = captureEnv(0);
    E.want = 0;
  } else if (E.want) {
    // after a design change: the lit room this frame (its last capture is the ambient), the
    // lights-out one next frame, so no single frame does all of it
    sc.skyboxIntensity = 1; sc.envAtlas = E.on;
    const on = captureEnv(1); E.on.destroy(); E.on = on;
    E.want = 0; E.wantDark = 1;
  } else if (E.wantDark) {
    sc.skyboxIntensity = 0.18; sc.envAtlas = E.on;
    const dark = captureEnv(0); if (E.dark) E.dark.destroy(); E.dark = dark;
    E.wantDark = 0;
  }
  if (!E.on) return;
  const lit = sim.roomLight;
  sc.envAtlas = lit >= 0.5 ? E.on : E.dark;
  sc.skyboxIntensity = lit >= 0.5 ? 0.6 + 0.3 * ((lit - 0.5) * 2) : 0.9 + 0.3 * (lit * 2);
}

/* ---------- per-frame bulbs, halos, glints, fire, snow ---------- */
export function updateBulbs(t, dark, zoom, exportMode) {
  const n = lights.n, G = R3.glass, bright = state.lights.brightness, s3 = treeK() / 1.95;
  const H = R3.fx.halo; H.begin();
  if (!n || !G) { H.end(); R3.fx.floorRefl.begin(); R3.fx.floorRefl.end(); return; }
  const kind = R3.bulbKind, d = G.d;
  const zk = exportMode ? 1 : zoom, haloS = (kind === 'c9' ? 0.085 : kind === 'fairy' ? 0.03 : 0.05) * s3 / Math.pow(zk, 0.25);
  const dens = clamp(Math.sqrt(260 / n), 0.42, 1);
  R3.bulbI = R3.bulbI && R3.bulbI.length === n ? R3.bulbI : new Float32Array(n);
  // Reflections of the bulbs in the glossy floor: where the eye ray to each bulb's mirror image
  // (below the floor) meets the floor. Tree-local space; the floor is y = 0 there too. Not on the
  // rug or under the tree skirt, and only every third bulb (each streak is soft and wide).
  const FR = R3.fx.floorRefl; FR.begin();
  const cam = R3.lastCam, th = sim.theta, ct = Math.cos(th), st = Math.sin(th);
  const ex = cam ? cam.eye[0] - WR.treeX : 0, ez = cam ? cam.eye[2] - WR.treeZ : 0, eL = cam ? [ct * ex - st * ez, cam.eye[1], st * ex + ct * ez] : null;
  const skirt = (0.5 * treeK() * 1.08) ** 2, rug = R3.rugRect;
  for (let i = 0; i < n; i++) {
    const I = lightIntensity(i, t), c = R3.bulbLin[lightColorIndex(i, t)] || R3.bulbLin[0];
    R3.bulbI[i] = I;
    if (eL && i % 3 === 0 && I > 0.1) {
      const bx = R3.bulbPos[i * 3], by = R3.bulbPos[i * 3 + 1], bz = R3.bulbPos[i * 3 + 2], k = eL[1] / (eL[1] + by);
      const px = eL[0] + (bx - eL[0]) * k, pz = eL[2] + (bz - eL[2]) * k;
      if (px * px + pz * pz > skirt) {
        // back to world space for the rug test
        const wx = WR.treeX + px * ct + pz * st, wz = WR.treeZ - px * st + pz * ct;
        const onRug = rug && Math.abs((wx - rug.x) * rug.c - (wz - rug.z) * rug.s) < rug.hw && Math.abs((wx - rug.x) * rug.s + (wz - rug.z) * rug.c) < rug.hd;
        // rough varnish: big soft streaks that merge into a glow; the longer the path (bulbs high
        // up reflect far from the tree) the fainter and blurrier
        const fade = k * k * k;
        if (!onRug && fade > 0.04) { const kk = I * bright * (0.03 + 0.05 * dark) * fade; FR.push(px, 0.002, pz, (0.1 + 0.12 * (1 - k)) * s3, 1, 2.2, 0, 0.004, c[0] * kk, c[1] * kk, c[2] * kk); }
      }
    }
    const e = I * (5 + 5 * dark) * bright, o = i * FX_STRIDE + 16;
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = e;
    if (I > 0.05) {
      const kk = I * bright * dens * (0.7 + 0.2 * dark) * Math.min(2.2, Math.pow(zk, 0.7));   // close up the glow reads as it does in a photo
      H.push(R3.bulbPos[i * 3], R3.bulbPos[i * 3 + 1], R3.bulbPos[i * 3 + 2], haloS * (0.75 + 0.25 * I), 1, 1, 0, 0.016 * s3, c[0] * kk, c[1] * kk, c[2] * kk);
    }
  }
  G.vb.setData(d);
  if (R3.glassMat) R3.glassMat.setParameter('uGlass', 0.4 + 0.6 * sim.roomLight);
  H.end(); FR.end();
}
export function updateGlints(cam, dark) {
  const Gb = R3.fx.glint; Gb.begin();
  if (!lights.n || !R3.glints) { Gb.end(); return; }
  // camera in tree-local coordinates
  const th = sim.theta, c = Math.cos(th), s = Math.sin(th);
  const ex = cam.eye[0] - WR.treeX, ez = cam.eye[2] - WR.treeZ;
  const eL = [c * ex - s * ez, cam.eye[1], s * ex + c * ez];
  const gain = state.lights.brightness * (0.6 + 1.4 * dark);
  for (const g of R3.glints) {
    let ev = V.norm(V.sub(eL, [g.x, g.y, g.z]));
    for (const bi of g.near) {
      const I = R3.bulbI ? R3.bulbI[bi] : 1; if (I < 0.08) continue;
      const bp = [R3.bulbPos[bi * 3], R3.bulbPos[bi * 3 + 1], R3.bulbPos[bi * 3 + 2]];
      const pv = V.sub(bp, [g.x, g.y, g.z]), dd = V.len(pv), pn = V.mul(pv, 1 / dd);
      const h = V.add(ev, pn), hl = V.len(h); if (hl < 0.3) continue;
      const nrm = V.mul(h, 1 / hl);
      const p = V.add([g.x, g.y, g.z], V.mul(V.add(nrm, V.mul(ev, 0.3)), g.r));
      const col = R3.bulbLin[lightColorIndex(bi, sim.t)] || R3.bulbLin[0];
      const kk = (I * gain * g.k) / (1 + (dd / 0.12) * (dd / 0.12)) * 1.6;
      Gb.push(p[0], p[1], p[2], g.r * 0.2, 1, 1, 0, 0.002, col[0] * kk * g.tint[0], col[1] * kk * g.tint[1], col[2] * kk * g.tint[2]);
    }
  }
  Gb.end();
}
export function updateRoomFx(t, dark) {
  const F = R3.fx.fire, G = R3.fx.glow, S = R3.fx.snow;
  F.begin(); G.begin(); S.begin();
  updateFire(t, dark);                                    // flames, coals, candle flames (pc-fire.js)
  if (state.room.fire) {
    // sparks: tiny hot streaks drifting up the flue
    for (const e of sim.embers) {
      const a = clamp(1 - e.life / e.max, 0, 1);
      G.push(R3.fire.x + (e.u - 0.5) * R3.fire.w * 1.4, R3.fire.y + 0.05 + e.v * 0.4, R3.fire.z + 0.03, 0.007, 0.6, 1.8, Math.sin(e.max * 7) * 0.3, 0, 5 * a, 1.6 * a, 0.25 * a);
    }
    G.push(R3.fire.x, R3.fire.y + 0.12, R3.fire.z + 0.04, 0.8, 1.4, 0.7, 0, 0, 0.32 * sim.flicker, 0.11 * sim.flicker, 0.02);   // warm haze
  }
  for (const c of R3.candles) G.push(c[0], c[1], c[2] + 0.004, 0.1, 1, 1, 0, 0, 0.3, 0.16, 0.05);
  if (R3.oilFlame) { const p = R3.oilFlame; G.push(p[0], p[1], p[2], 0.22, 1, 1.3, 0, 0.05, 0.32, 0.19, 0.07); }
  // topper glow
  if (state.topper.type !== 'none' && state.topper.glow && R3.topPos) {
    const tc = hexLin(TOPPER_COLORS[state.topper.color] || '#d9a441'), g = 0.06 + 0.35 * dark, s3 = treeK() / 1.95;
    G.push(R3.topPos[0], R3.topGlowY, R3.topPos[2] + 0.06, 0.6 * s3, 1, 1, 0, 0, tc[0] * g, tc[1] * g, tc[2] * g);
  }
  if (state.room.snow) {
    const W = R3.win, sk = 0.5 + 0.25 * dark;
    for (const f of sim.snow) {
      const x = W.x - W.w / 2 - 0.35 + (((f.x + Math.sin(t * 0.7 + f.p) * 0.03) % 1) + 1) % 1 * (W.w + 0.7);
      const y = W.y0 - 0.35 + (1 - f.y) * (W.h + 0.7), z = WR.wallZ - 0.22 - ((f.p * 0.37) % 1) * 1.25;
      S.push(x, y, z, 0.009 + f.r * 0.006, 1, 1, 0, 0, 0.75 * sk, 0.82 * sk, 1.0 * sk);
    }
  }
  F.end(); G.end(); S.end();
  // sprite toppers (angel / bow)
  if (R3.topperSprite) {
    const s = R3.topperSprite;
    // (it belongs to the topper's parts, rebuilt with the topper)
    if (!s.batch) { s.batch = new SpriteBatch('topper', s.tex, false, null, 2); ((R3.decorBy && R3.decorBy.topper && R3.decorBy.topper.parts) || R3.decorParts).push(s.batch.e); }
    const k2 = lerp(0.45, 1, sim.roomLight) + (state.topper.glow ? 0.35 * dark : 0);
    s.batch.begin(); s.batch.push(s.x, s.y, s.z, s.s, 1, 1, 0, 0, k2, k2, k2, 1); s.batch.end();
  }
}

/* ---------- frame pacing: how often the live view draws ---------- */
// At most 60 frames a second (a 144 Hz laptop screen would otherwise get 144, for nothing a
// fireside scene needs), 20 while the window isn't the one in use (another app or window in
// front), none while the photo is being path-traced (R3.livePaused). The engine only renders the
// frames flagged here (autoRender is off).
function livePace() {
  const P = R3.pace || (R3.pace = { last: 0, throttled: false });
  if (R3.livePaused) return false;
  const now = performance.now(), focused = R3.noThrottle || document.hasFocus();
  P.throttled = !focused;
  if (now - P.last < 1000 / (focused ? 60 : 20) - 3) return false;
  P.last = now; P.n = (P.n || 0) + 1;            // (frames drawn, for tools/cdp-shoot.mjs)
  R3.app.renderNextFrame = true;
  return true;
}
R3.noThrottle = /[?&]nothrottle/.test(location.search);

/* ---------- adaptive quality: step down (never up) while the frame rate stays low ---------- */
R3.noAdapt = /[?&]noadapt/.test(location.search);
// Integrated graphics (Intel, AMD APUs) start two steps down, without SSAO and with 2x MSAA:
// at full quality an Intel UHD laptop GPU draws 11 to 24 frames a second and keeps the GPU so
// busy that the whole browser feels heavy; it would step there within seconds anyway.
const INTEGRATED = /Intel|Radeon\(TM\) Graphics|Radeon Vega|Radeon Graphics/i;
// Phone and tablet GPUs start two steps down too (and runtime.js draws them at no more than 1.5x pixels).
const MOBILE_GPU = /Adreno|Mali|PowerVR|Apple GPU|Xclipse|Immortalis|Tegra|Vivante/i;
export function adaptQuality() {
  if (!R3.q) {
    R3.q = { level: 0, t0: performance.now(), last: 0, acc: 0, n: 0, up: 0, capped: false };
    const gpu = R3.device.unmaskedRenderer || '', phone = MOBILE_GPU.test(gpu) || (isMobile() && matchMedia('(pointer: coarse)').matches);
    if (!R3.noAdapt && !/[?&]ultra/.test(location.search) && (phone || INTEGRATED.test(gpu))) {
      for (const l of [1, 2]) stepQuality(R3.cf, (R3.q.level = l));
      R3.cf.update(); R3.q.integrated = true; R3.q.phone = phone;
    }
  }
  const Q = R3.q, now = performance.now(), dt = now - (Q.last || now);
  Q.last = now;
  // (frames drawn at the 20 fps of a window in the background say nothing about the GPU)
  // (nor do the loading screen's frames, which compile shaders and build the scene)
  if (R3.noAdapt || R3.booting || Q.level >= 4 || now - Q.t0 < 3000 || dt > 250 || drag.active || (R3.pace && R3.pace.throttled)) return;   // warm-up, hidden tab, rotating
  Q.acc += dt; Q.n++;
  if (Q.acc < 1500) return;
  const fps = (1000 * Q.n) / Q.acc;
  Q.acc = 0; Q.n = 0;
  const cf = R3.cf;
  // Fast GPUs step up while the frame rate stays above 50: supersampling (the canvas is rendered at
  // 1.25x, then 1.5x its pixel size and the browser scales it down, which calms the shimmer of
  // thin needles) and a sharper shadow atlas. If that costs too much it drops back once and stays.
  if (Q.level === 0) {
    const ss = R3.ssaa || 1;
    if (fps >= 50 && !Q.capped) {
      if (++Q.up >= 2 && ss < 1.5) { R3.ssaa = ss + 0.25; R3.app.scene.lighting.shadowAtlasResolution = 4096; R3.resize(R3.cssW, R3.cssH, R3.dpr); Q.up = 0; }
      return;
    }
    Q.up = 0;
    if (ss > 1 && fps < 34) { R3.ssaa = 1; R3.app.scene.lighting.shadowAtlasResolution = 2048; R3.resize(R3.cssW, R3.cssH, R3.dpr); Q.capped = true; return; }
    if (ss > 1) return;
  }
  if (fps >= 28) return;
  for (let s = fps < 18 ? 2 : 1; s > 0 && Q.level < 4; s--) stepQuality(cf, ++Q.level);
  cf.update();
}
export function stepQuality(cf, level) {
  // measured on an Intel UHD laptop GPU at 1600x900: MSAA 4->2 saves ~12 ms of GPU time, SSAO ~17 ms
  if (level === 1) cf.rendering.samples = 2;
  if (level === 2) cf.ssao.type = pc.SSAOTYPE_NONE;
  if (level === 3) cf.rendering.renderTargetScale = 0.8;
  if (level === 4) cf.rendering.samples = 1;
}

/* ---------- frame ---------- */
// Called from the engine's 'update' event; the engine renders right after it.
R3.update = function (opts = {}) {
  if (!R3.ok) return;
  if (!opts.export) {
    if (!livePace()) return;                    // not a frame we draw: skip the scene work too
    adaptQuality();
    // the canvas size is ours (R3.resize); put it back if anything else resized the canvas
    if (R3.W && (R3.device.width !== R3.W || R3.device.height !== R3.H)) R3.device.setResolution(R3.W, R3.H);
  }
  const W = opts.W || R3.W, H = opts.H || R3.H;
  const tk = state.tree.style + state.tree.height;
  const key = designKey();
  let shadowsDirty = false;
  // (while loading, R3.bootGate holds each first build back one frame so the loading screen can say
  // what is being built before the page is busy building it)
  if (tk !== R3.treeKey) { if (R3.bootGate && !R3.bootGate('tree')) return; buildTree3D(); R3.treeKey = tk; R3.designKey = ''; }
  if (key !== R3.designKey) { if (R3.bootGate && !R3.bootGate('decor')) return; buildDecor3D(); R3.designKey = key; shadowsDirty = true; if (R3.env.on) R3.env.wantAt = performance.now() + 700; }
  if (R3.env.wantAt && performance.now() > R3.env.wantAt && !drag.active) { R3.env.wantAt = 0; R3.env.want = 1; }
  const ov = !opts.export && R3.camOverride;
  const t = sim.t, dark = 1 - sim.roomLight, zoom = ov ? ov.zoom || 1 : sim.zoom || 1;
  R3.treeRoot.setLocalEulerAngles(0, (-sim.theta * 180) / Math.PI, 0);
  if (!opts.export) updateSway(t);
  updateOrnaments(t, opts.export);
  // the star topper turns slowly on its stem, its facets catching the light one after another
  if (R3.topperE) R3.topperE.setLocalEulerAngles(0, 12 + t * 32, 0);
  // the lamp's shadow follows the turning tree, but at most about seven times a second (each update
  // draws the tree into the shadow map again; while it spins by itself that was every frame)
  const nowS = performance.now();
  if (Math.abs(sim.theta - (R3.shadowTheta ?? 1e9)) > 0.002 && (opts.export || nowS - (R3.shadowAt || 0) > (drag.active ? 40 : 140))) shadowsDirty = true;
  if (shadowsDirty) { R3.L.lamp.light.shadowUpdateMode = pc.SHADOWUPDATE_THISFRAME; R3.shadowTheta = sim.theta; R3.shadowAt = nowS; }

  updateEnv();
  // camera: the zoom focus glides toward the point picked by the wheel; back at 1x it resets
  if (zoom <= 1.01) R3.resetFocus();
  else if (R3.focusGoal) R3.focus = R3.focus ? V.lerp(R3.focus, R3.focusGoal, 0.12) : R3.focusGoal;
  const cam = R3.camera(W, H, opts.export);
  R3.lastCam = cam; R3.projM = cam.proj; R3.lastVP = M4.mul(cam.proj, cam.view);
  // post effects linearise depth with the camera's clip planes, so keep them equal to our projection
  if (R3.camE.camera.nearClip !== cam.near) R3.camE.camera.nearClip = cam.near;
  R3.camE.setPosition(cam.eye[0], cam.eye[1], cam.eye[2]);
  R3.camE.lookAt(cam.tgt[0], cam.tgt[1], cam.tgt[2]);
  // close-ups get a shallow depth of field, like a macro lens, focused on the foliage surface
  const cf = R3.cf, dofOn = ov ? !!ov.dof : !opts.export && zoom > 1.7;
  const focus = ov && ov.dof ? ov.dof.focus : R3.focus ? V.len(V.sub(cam.eye, R3.focus)) : V.len(V.sub(cam.eye, cam.tgt));
  const ck = [dofOn, Math.round(focus * 100), Math.round(zoom * 10), ov && ov.dof ? ov.dof.range + ',' + ov.dof.radius : ''].join();
  if (ck !== R3.cfKey) {
    cf.dof.enabled = dofOn; cf.dof.focusDistance = Math.max(0.05, focus); cf.dof.focusRange = ov && ov.dof && ov.dof.range ? ov.dof.range : Math.max(0.08, focus * 0.45);
    cf.dof.blurRadius = ov && ov.dof && ov.dof.radius ? ov.dof.radius : clamp((zoom - 1.7) * 2.2, 1, 6);
    cf.update(); R3.cfKey = ck;
  }
  setLights(sim.roomLight, t);
  updateBulbs(t, dark, zoom, opts.export);
  updateGlowAnim();
  updateGlow(glowGain(dark));
  updateGlints(cam, dark);
  updateRoomFx(t, dark);
  // hover ring under the slot the pointer is over
  const Hv = R3.fx.hover; Hv.begin();
  if (!opts.export && sim.hover >= 0 && sim.hoverValid && sim.hover !== sim.sel) {
    const p = slotHang(sim.hover), r = ornRadius({ s: state.orn.size });
    // red where a click removes, pale blue where a moved ornament would land, gold where one is hung
    const col = state.orn.tool === 'erase' ? [1.6, 0.25, 0.3] : sim.moving ? [0.8, 1.15, 1.7] : [1.6, 1.15, 0.5];
    Hv.push(p[0], p[1] - r * 1.4, p[2], r * 3.2, 1, 1, 0, 0.02, col[0], col[1], col[2]);
  }
  Hv.end();
  // the selected ornament: a thin gold ring round it, breathing gently (a glow would hide it)
  const Sr = R3.fx.sel; Sr.begin();
  if (!opts.export && sim.sel >= 0) {
    const id = tree.slots[sim.sel] && tree.slots[sim.sel].id, o = id && state.placed && state.placed[id];
    if (o) { const p = slotHang(sim.sel), r = ornRadius(o), k = 0.75 + 0.2 * Math.sin(t * 4); Sr.push(p[0], p[1] - r * 1.5, p[2], r * 3.4, 1, 1, 0, 0.02, 1.4 * k, 1.05 * k, 0.5 * k); }
  }
  Sr.end();
  if (!opts.export) updateThumbs();
  if (!opts.export && R3.onFrame) R3.onFrame();   // the loading sequence (boot.js)
};
// update + an immediate render, for exports (the canvas is read straight after)
R3.render = function (opts = {}) {
  if (!R3.ok) return;
  R3.update(opts);
  R3.app.render();
};

/* ---------- picking (same projection as the renderer) ---------- */
R3.slotWorld = function (si) {
  const p = slotHang(si), c = Math.cos(-sim.theta), s = Math.sin(-sim.theta);
  return [WR.treeX + p[0] * c + p[2] * s, p[1], WR.treeZ - p[0] * s + p[2] * c];
};
// screen position of a hung ornament's centre (CSS px), its radius on screen, and whether it faces
// the camera; for the on-tree toolbar
R3.ornScreen = function (si) {
  const cam = R3.lastCam; if (!cam || si < 0) return null;
  const id = tree.slots[si].id, o = (state.placed || {})[id]; if (!o) return null;
  const r = ornRadius(o), h = slotHang(si), c = Math.cos(-sim.theta), s = Math.sin(-sim.theta);
  const p = [WR.treeX + h[0] * c + h[2] * s, h[1] - r * 1.5, WR.treeZ - h[0] * s + h[2] * c];
  const a = R3.toScreen(p), b = R3.toScreen([p[0], p[1] + r, p[2]]);
  const ox = p[0] - WR.treeX, oz = p[2] - WR.treeZ, cx = cam.eye[0] - WR.treeX, cz = cam.eye[2] - WR.treeZ;
  const facing = (ox * cx + oz * cz) / ((Math.hypot(ox, oz) || 1) * (Math.hypot(cx, cz) || 1));
  return { x: a[0], y: a[1], r: Math.abs(a[1] - b[1]), facing };
};
R3.toScreen = function (p) {
  const vp = R3.lastVP; if (!vp) return [0, 0, 1];
  const q = M4.xform(vp, p[0], p[1], p[2]);
  return [(q[0] / q[3] * 0.5 + 0.5) * R3.cssW, (0.5 - (q[1] / q[3]) * 0.5) * R3.cssH, q[3]];
};
R3.pickSlot = function (px, py, touch) {
  const cam = R3.lastCam; if (!cam) return -1;
  const maxD = touch ? 34 : 26, r = ornRadius({ s: state.orn.size });
  let best = -1, bestS = 1e9;
  for (let i = 0; i < tree.slots.length; i++) {
    const p = R3.slotWorld(i);
    const ox = p[0] - WR.treeX, oz = p[2] - WR.treeZ, cx = cam.eye[0] - WR.treeX, cz = cam.eye[2] - WR.treeZ;
    const facing = (ox * cx + oz * cz) / ((Math.hypot(ox, oz) || 1) * (Math.hypot(cx, cz) || 1));
    if (facing < -0.05) continue;
    const s = R3.toScreen([p[0], p[1] - r * 1.4, p[2]]);
    const d = Math.hypot(s[0] - px, s[1] - py), score = d - facing * 12;
    if (d < maxD && score < bestS) { bestS = score; best = i; }
  }
  return best;
};
R3.overTree = function (px, py) {
  const k = treeK(), top = R3.toScreen([WR.treeX, (1.05 + TRUNK_H) * k, WR.treeZ]), bot = R3.toScreen([WR.treeX, 0, WR.treeZ]);
  const w = R3.toScreen([WR.treeX + TREE_R * k * 1.15, TRUNK_H * k, WR.treeZ]);
  return py > top[1] && py < bot[1] + 20 && Math.abs(px - top[0]) < Math.abs(w[0] - bot[0]) + 20;
};
R3.snapshot = function (w, h) {
  if (!R3.ok || !R3.device) return null;        // (asked for before the 3D view has started)
  const prev = [R3.cssW, R3.cssH, R3.dpr || 1];
  R3.cssW = w; R3.cssH = h; R3.W = w; R3.H = h;
  R3.device.setResolution(w, h);
  // the export is one frame, so render it at full quality even if the live view stepped down
  const cf = R3.cf, keep = [cf.rendering.samples, cf.ssao.type, cf.rendering.renderTargetScale];
  cf.rendering.samples = 4; cf.ssao.type = pc.SSAOTYPE_LIGHTING; cf.rendering.renderTargetScale = 1; cf.update();
  R3.render({ export: true, W: w, H: h });
  const url = R3.cv.toDataURL('image/jpeg', 0.93);
  [cf.rendering.samples, cf.ssao.type, cf.rendering.renderTargetScale] = keep; cf.update();
  R3.resize(prev[0], prev[1], prev[2]);
  R3.update();                                  // the engine renders the live view again next frame
  return url;
};
