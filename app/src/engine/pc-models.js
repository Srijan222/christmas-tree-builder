import * as pc from 'playcanvas';
import { R3 } from './pc-util.js';

/* =====================================================================
   CC0 room props from Poly Haven (see assets/models/CREDITS.md), packed by tools/fetch_models.mjs.
   The GLBs are inlined into the page at build time (file:// pages can't fetch files), turned into
   blob URLs at runtime and loaded as PlayCanvas container assets.
   ===================================================================== */
// the ottoman is packed but not placed in the room yet, so it stays out of index.html
const files = import.meta.glob(['../../../assets/models/*.glb', '!**/ottoman.glb'], { eager: true, query: '?inline', import: 'default' });
export const MODEL_DATA = {};
for (const path in files) MODEL_DATA[path.split('/').pop().replace(/\.glb$/, '')] = files[path];

// load one model; cb(container resource) once it's ready (environment reflections wait for it too)
export function loadModel(name, cb) {
  const src = MODEL_DATA[name]; if (!src) return false;
  const bin = atob(src.slice(src.indexOf(',') + 1)), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' })), app = R3.app;
  R3.pending++;
  const t0 = performance.now();
  app.assets.loadFromUrlAndFilename(url, name + '.glb', 'container', (err, asset) => {
    URL.revokeObjectURL(url);
    (R3.loadLog || (R3.loadLog = [])).push(['model ' + name, Math.round(t0), Math.round(performance.now())]);   // (for tools/cdp-shoot.mjs)
    if (err) console.warn('model', name, err);
    else if (R3.ok && R3.app === app) cb(asset.resource);
    R3.pending--;
    if (!R3.pending && R3.onTexturesReady) R3.onTexturesReady();
  });
  return true;
}
// bounds of everything rendered under an entity (world space)
export function entityBounds(e) {
  const b = new pc.BoundingBox(); let first = true;
  for (const r of e.findComponents('render')) for (const mi of r.meshInstances) { if (first) { b.copy(mi.aabb); first = false; } else b.add(mi.aabb); }
  return b;
}
// Place a model with the bottom centre of its bounds at pos, turned by yaw degrees, at its real size
// (o.s scales it, o.h sets its height in metres). o.done(entity, info) can adjust it afterwards;
// info gives its size and a function mapping a point in its 0..1 bounds to world space.
export function addModel(name, parent, pos, yaw = 0, o = {}) {
  return loadModel(name, (res) => {
    const inner = res.instantiateRenderEntity({ castShadows: o.shadows !== false, receiveShadows: true });
    const b = entityBounds(inner), mn = b.getMin(), mx = b.getMax(), size = [mx.x - mn.x, mx.y - mn.y, mx.z - mn.z];
    const s = o.h ? o.h / size[1] : o.s || 1;
    const e = new pc.Entity(name);
    e.addChild(inner);
    inner.setLocalPosition(-(mn.x + mx.x) / 2, -mn.y, -(mn.z + mx.z) / 2);
    e.setLocalScale(s, s, s);
    e.setLocalPosition(pos[0], pos[1], pos[2]);
    e.setLocalEulerAngles(0, yaw, 0);
    parent.addChild(e);
    const at = (u, v, w) => { const p = new pc.Vec3((u - 0.5) * size[0], v * size[1], (w - 0.5) * size[2]); e.getWorldTransform().transformPoint(p, p); return [p.x, p.y, p.z]; };
    if (o.done) o.done(e, { size: size.map((x) => x * s), at, inner });
  });
}
// every material used under an entity (to tune glass, flames, varnish after loading)
export function entityMaterials(e) {
  const out = new Set();
  for (const r of e.findComponents('render')) for (const mi of r.meshInstances) out.add(mi.material);
  return [...out];
}
