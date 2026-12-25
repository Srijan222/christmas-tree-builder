import * as pc from 'playcanvas';
import { ORN_LOOK, ornHardware, ornMat, ornMeshes, ornPose } from './pc-tree.js';
import { M4, R3, meshEntity } from './pc-util.js';
import { drag } from './view.js';

/* =====================================================================
   PlayCanvas renderer: studio renders of ornaments for the panel tiles.
   The panel asks for an ornament (type, colour, finish) with getThumb(); queued requests are drawn
   together in one row by an orthographic camera into an offscreen target, in a layer of their own
   with three studio lights and the room's reflections, read back and cut into PNG tiles. Each tile
   is cached, so a colour or finish is only rendered once.
   ===================================================================== */
const TILE = 96, SS = 2, BATCH = 16;           // tile size (CSS px), supersampling, tiles per render
const cache = new Map(), want = new Map(), subs = new Set();
let version = 0, busy = false;
export const subscribeThumbs = (fn) => (subs.add(fn), () => subs.delete(fn));
export const thumbsVersion = () => version;
// tiles asked for and not yet drawn (the loading screen waits for none)
export const thumbsPending = () => want.size + (busy ? 1 : 0);
// a data URL, or null while it is being rendered (the caller shows its 2D drawing meanwhile)
export function getThumb(t, c, f) {
  const k = t + '|' + c + '|' + f;
  if (cache.has(k)) return cache.get(k);
  if (!want.has(k)) want.set(k, { t, c, f, k });
  return null;
}

function studio() {
  if (R3.thumb) return R3.thumb;
  const app = R3.app, layer = new pc.Layer({ name: 'Thumbs' });
  app.scene.layers.push(layer);
  const holder = new pc.Entity('thumb-studio'); app.root.addChild(holder);
  const cam = new pc.Entity('thumb-cam');
  cam.addComponent('camera', {
    projection: pc.PROJECTION_ORTHOGRAPHIC, orthoHeight: 1.5, nearClip: 0.1, farClip: 30, clearColor: new pc.Color(0, 0, 0, 0),
    layers: [layer.id], priority: -3, gammaCorrection: pc.GAMMA_SRGB, toneMapping: pc.TONEMAP_NEUTRAL,
  });
  cam.setLocalPosition(0, 0, 10); holder.addChild(cam); cam.enabled = false;
  // key light high on the left, a soft fill from the right, a rim from behind
  const lights = [[[1, 0.95, 0.88], 2.4, [-38, -34, 0]], [[0.9, 0.93, 1], 0.7, [-10, 48, 0]], [[1, 0.9, 0.78], 1.3, [-150, 20, 0]]].map(([c, k, e]) => {
    const l = new pc.Entity('thumb-light');
    l.addComponent('light', { type: 'directional', color: new pc.Color(c[0], c[1], c[2]), intensity: k, castShadows: false, layers: [layer.id] });
    l.setLocalEulerAngles(e[0], e[1], e[2]); holder.addChild(l); l.enabled = false;
    return l;
  });
  return (R3.thumb = { layer, holder, cam, lights, tex: null, rt: null });
}

// place a matrix from M4.trs on an entity (translation, rotation, scale; no shear)
const tmpM = new pc.Mat4(), tmpQ = new pc.Quat();
function setMatrix(e, m) {
  const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
  tmpM.set([m[0] / sx, m[1] / sx, m[2] / sx, 0, m[4] / sy, m[5] / sy, m[6] / sy, 0, m[8] / sz, m[9] / sz, m[10] / sz, 0, 0, 0, 0, 1]);
  tmpQ.setFromMat4(tmpM);
  e.setLocalPosition(m[12], m[13], m[14]); e.setLocalRotation(tmpQ); e.setLocalScale(sx, sy, sz);
}

// called once per frame from R3.update; renders one batch when the panel has asked for tiles
export function updateThumbs() {
  if (busy || !want.size || !R3.ok || !R3.env || !R3.env.on || drag.active || R3.pending) return;
  const items = [...want.values()].slice(0, BATCH);
  items.forEach((it) => want.delete(it.k));
  busy = true;
  const S = studio(), app = R3.app, dev = R3.device, M = ornMeshes(), n = items.length, px = TILE * SS, W = px * n, H = px;
  ornHardware();
  if (!S.tex || S.tex.width !== W) {
    if (S.rt) S.rt.destroy(); if (S.tex) S.tex.destroy();
    S.tex = new pc.Texture(dev, { name: 'thumbs', width: W, height: H, format: pc.PIXELFORMAT_RGBA8, mipmaps: false, minFilter: pc.FILTER_LINEAR, magFilter: pc.FILTER_LINEAR });
    S.rt = new pc.RenderTarget({ colorBuffer: S.tex, depth: true });
  }
  S.cam.camera.renderTarget = S.rt;
  S.cam.camera.orthoHeight = 1.5;
  // one group per ornament: the ornament, its cap and its wire loop, centred in a 3 x 3 tile
  const groups = items.map((it, i) => {
    const L = ORN_LOOK[it.t] || ORN_LOOK.bauble, P = ornPose(L, [0, 0, 0], 1, 0.12, 0, 0), g = new pc.Entity('thumb');
    S.holder.addChild(g);
    const part = (mesh, mat, m) => { const e = meshEntity(mesh, mat, g, { shadows: false }); e.render.layers = [S.layer.id]; setMatrix(e, m); };
    part(M[L.mesh], ornMat(it.t, it.c, it.f), P.m);
    if (P.cap) part(M.cap, R3.capMat, P.cap);
    if (P.loopY !== null) part(M.loop, R3.wireMat, M4.trs(P.c[0], P.loopY, P.c[2], 0, 0, 0, 0.14, 0.14, 0.14));
    const lo = [1e9, 1e9], hi = [-1e9, -1e9];
    for (const r of g.findComponents('render')) for (const mi of r.meshInstances) {
      const a = mi.aabb, mn = a.getMin(), mx = a.getMax();
      lo[0] = Math.min(lo[0], mn.x); lo[1] = Math.min(lo[1], mn.y); hi[0] = Math.max(hi[0], mx.x); hi[1] = Math.max(hi[1], mx.y);
    }
    // fill the tile: most ornaments are taller than wide, so height sets the scale unless it is wide
    const sc = Math.min(2.8 / Math.max(hi[1] - lo[1], 0.01), 2.7 / Math.max(hi[0] - lo[0], 0.01)), cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2;
    g.setLocalScale(sc, sc, sc);
    g.setLocalPosition((i - (n - 1) / 2) * 3 - cx * sc, -cy * sc, 0);
    return g;
  });
  // (the studio sits at the origin: only its own camera draws its layer, and only its lights reach it)
  S.cam.camera.aspectRatioMode = pc.ASPECT_MANUAL; S.cam.camera.aspectRatio = n;
  // render just this camera, lit by the lights-on reflections whatever the room is doing
  const sc = app.scene, prev = [sc.envAtlas, sc.skyboxIntensity];
  sc.envAtlas = R3.env.on; sc.skyboxIntensity = 1;
  R3.camE.enabled = false; S.cam.enabled = true; S.lights.forEach((l) => (l.enabled = true));
  try { app.render(); } finally {
    S.cam.enabled = false; R3.camE.enabled = true; S.lights.forEach((l) => (l.enabled = false));
    [sc.envAtlas, sc.skyboxIntensity] = prev;
  }
  const done = () => { groups.forEach((g) => g.destroy()); busy = false; version++; for (const fn of subs) fn(); };
  S.tex.read(0, 0, W, H, { renderTarget: S.rt, immediate: true }).then((data) => {
    // rows come bottom-up; cut the strip into tiles and downsample each (that is the anti-aliasing)
    const big = document.createElement('canvas'); big.width = px; big.height = px;
    const bg = big.getContext('2d'), img = bg.createImageData(px, px);
    items.forEach((it, i) => {
      for (let y = 0; y < px; y++) {
        const src = ((H - 1 - y) * W + i * px) * 4;
        img.data.set(data.subarray(src, src + px * 4), y * px * 4);
      }
      bg.putImageData(img, 0, 0);
      const c = document.createElement('canvas'); c.width = c.height = TILE * 1.5;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(big, 0, 0, c.width, c.height);
      cache.set(it.k, c.toDataURL('image/png'));
    });
    done();
  }).catch(() => { items.forEach((it) => cache.set(it.k, null)); done(); });
}
