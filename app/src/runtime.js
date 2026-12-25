// Everything between the UI and the renderers that isn't design state: which renderer runs,
// canvas sizing, the per-frame tick, zoom, picking and photo export.
import { R3, ZOOM_MAX_3D } from './engine/pc-main.js';
import { createView } from './engine/room2d.js';
import { renderView, updateSim, sim, unzoom, setTreeProjection, proj, tmp, P, zoomFocus } from './engine/render2d.js';
import { state, tree, coneR, clamp, lerp, ORN_R, makeCanvas } from './engine/core.js';
import { isMobile, panelGeometry } from './engine/view.js';

// (phones: at most 1.5 canvas pixels per CSS pixel; their screens are 3x, and the GPU is a phone's)
const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
export const rt = { mode: '2d', canvas: null, ctx: null, view: null, dprCap: TOUCH ? 1.5 : 2 };

// 3D unless ?2d is in the address or the browser can't do WebGL2 with float render targets
export function chooseMode() {
  rt.mode = !/[?&]2d/.test(location.search) && R3.probe() ? '3d' : '2d';
  document.body.dataset.mode = rt.mode;
  window.__ctbMode = rt.mode;
  return rt.mode;
}

/* ---------- canvas size ---------- */
export function rebuildView() {
  const W = window.innerWidth, H = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, rt.dprCap);
  if (rt.mode === '3d') { if (R3.ok) R3.resize(W, H, dpr); return; }
  if (!rt.canvas) return;
  rt.canvas.width = Math.round(W * dpr); rt.canvas.height = Math.round(H * dpr);
  const [pl, pb] = panelGeometry();
  rt.view = createView(W, H, dpr, pl, pb, isMobile() ? 54 : 66);
}

/* ---------- zoom (its own tiny subscription: it changes every frame while it glides) ---------- */
// 3D goes in to 10x (needle close-ups); the painted 2D sprites would only blur past 3x
export const zoomMax = () => (rt.mode === '3d' ? ZOOM_MAX_3D : 3);
sim.zoom = 1;
let zoomAnim = null, zoomGoal = 1;
const zoomSubs = new Set();
export const subscribeZoom = (fn) => (zoomSubs.add(fn), () => zoomSubs.delete(fn));
export const getZoom = () => Math.round(zoomGoal * 10) / 10;
const zoomChanged = () => { for (const fn of zoomSubs) fn(); };
// zoom glides to the new value; with a screen point (wheel) it also moves toward what is under the cursor
export function setZoom(z, px, py) {
  zoomAnim = null;                     // (an interrupted fly-in's camera swing settles in tick)
  const prev = zoomGoal;
  zoomGoal = clamp(z, 1, zoomMax());
  if (rt.mode === '3d' && px !== undefined && zoomGoal > prev && R3.ok) {
    const p = R3.surfaceAt(px, py);
    if (p) R3.focusGoal = p;
  }
  zoomChanged();
}
export const zoomGoalValue = () => zoomGoal;
export const zoomStep = (dir) => setZoom(zoomGoal * (dir > 0 ? 1.25 : 1 / 1.25));
// The opening shot after the title. In 3D it starts as a macro of one branch (needles, bulbs, an
// ornament, shallow depth of field), holds a moment, then pulls back and swings round to the room
// view, like the opening of a film. The 2D view only has a gentle zoom out.
export function pullBack() {
  if (rt.mode === '3d' && R3.ok) {
    const f = R3.introFocus();
    if (f) { R3.focus = f; R3.focusGoal = f; }
    zoomAnim = { from: 8, to: 1, t0: performance.now() + 700, dur: 5400, smooth: true, yaw: 0.38 };
    sim.zoom = zoomGoal = 8; R3.camYaw = 0.38;
  } else {
    zoomAnim = { from: 2.7, to: 1, t0: performance.now(), dur: 3200 }; sim.zoom = zoomGoal = 2.7;
  }
  zoomChanged();
}

/* ---------- per frame, before the renderer draws ---------- */
const perf = { acc: 0, frames: 0, slow: 0 };
export function tick(dtSeconds) {
  const now = performance.now(), dt = Math.min(0.05, dtSeconds);
  if (zoomAnim) {
    const k = clamp((now - zoomAnim.t0) / zoomAnim.dur, 0, 1);
    // the fly-in eases in and out (in log zoom, so the dolly speed feels even); the 2D zoom eases out
    const e = zoomAnim.smooth ? k * k * k * (k * (6 * k - 15) + 10) : 1 - Math.pow(1 - k, 3);
    sim.zoom = zoomGoal = zoomAnim.smooth ? Math.exp(lerp(Math.log(zoomAnim.from), Math.log(zoomAnim.to), e)) : lerp(zoomAnim.from, zoomAnim.to, e);
    if (zoomAnim.yaw) R3.camYaw = zoomAnim.yaw * (1 - e);
    zoomChanged();
    if (k >= 1) { zoomAnim = null; R3.camYaw = 0; }
  } else {
    // a fly-in cut short by the user: its camera swing settles instead of jumping back
    if (R3.camYaw) { R3.camYaw *= Math.exp(-dt * 3); if (Math.abs(R3.camYaw) < 1e-4) R3.camYaw = 0; }
    if (Math.abs(zoomGoal - sim.zoom) > 1e-4) {
      // ease toward the goal in log space, so 1x->2x and 5x->10x feel the same
      const a = Math.log(sim.zoom), b = Math.log(zoomGoal);
      sim.zoom = Math.exp(a + (b - a) * (1 - Math.exp(-dt * 9)));
      if (Math.abs(zoomGoal - sim.zoom) < 1e-3) sim.zoom = zoomGoal;
    }
  }
  updateSim(dt);
  perf.acc += dt; perf.frames++;
  if (perf.acc > 2) {
    // in 3D, frames drawn: the engine ticks at the display's rate but draws at most 60 a second
    // (20 in a background window, none during a path-traced photo: those say nothing of the GPU)
    const n = rt.mode === '3d' && R3.pace ? R3.pace.n : null, idle = rt.mode === '3d' && (R3.livePaused || (R3.pace && R3.pace.throttled));
    const fps = n != null && perf.n0 != null ? (n - perf.n0) / perf.acc : perf.frames / perf.acc;
    perf.n0 = n;
    // high-DPI screens drop to a lower pixel ratio if the frame rate stays low
    if (idle || R3.booting) perf.slow = 0;
    else if (fps < 38 && rt.dprCap > 1) { if (++perf.slow >= 2) { rt.dprCap = rt.dprCap > 1.5 ? 1.5 : 1; rebuildView(); perf.slow = 0; } } else perf.slow = 0;
    window.__ctbFps = fps;
    perf.acc = 0; perf.frames = 0;
  }
}
export function draw2D() { if (rt.view && rt.ctx) renderView(rt.view, rt.ctx); }

/* ---------- picking ---------- */
export function pickSlot(px, py, touch) {
  if (rt.mode === '3d') return R3.ok ? R3.pickSlot(px, py, touch) : -1;
  if (!rt.view) return -1;
  const L = rt.view.L;
  [px, py] = unzoom(L, px, py);
  setTreeProjection(L);
  const maxD = ((touch ? 34 : 24) * Math.max(0.8, P.S / 600)) / (sim.zoom || 1);
  let best = -1, bestScore = 1e9;
  const r = ORN_R * state.orn.size * P.S;
  for (let i = 0; i < tree.slots.length; i++) {
    const sl = tree.slots[i];
    proj(sl.x, sl.y, sl.z, tmp);
    if (tmp[3] < -0.06) continue;
    const d = Math.hypot(px - tmp[0], py - (tmp[1] + r * tmp[2] * 1.2));
    if (d > maxD) continue;
    const score = d - tmp[3] * 30;
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return best;
}
// where a hung ornament is on screen (CSS px): centre, radius, and facing < 0 when it is round the back
export function ornScreen(si) {
  if (si < 0) return null;
  if (rt.mode === '3d') return R3.ok ? R3.ornScreen(si) : null;
  if (!rt.view || !tree.slots[si]) return null;
  const sl = tree.slots[si], o = (state.placed || {})[sl.id]; if (!o) return null;
  const L = rt.view.L;
  setTreeProjection(L);
  proj(sl.x, sl.y, sl.z, tmp);
  const r = ORN_R * o.s * P.S * tmp[2], z = sim.zoom || 1;
  let x = tmp[0], y = tmp[1] + r * 1.4;
  if (z !== 1) { const f = zoomFocus(L); x = f[0] + (x - f[0]) * z; y = f[1] + (y - f[1]) * z; }
  return { x, y, r: r * z, facing: tmp[3] > -0.06 ? 1 : -1 };
}
export function overTree(px, py) {
  if (rt.mode === '3d') return R3.ok && R3.overTree(px, py);
  if (!rt.view) return false;
  const L = rt.view.L;
  [px, py] = unzoom(L, px, py);
  setTreeProjection(L);
  const top = P.cy - 0.55 * P.S, bottom = L.baseY;
  if (py < top || py > bottom) return false;
  const y = 0.5 - (py - P.cy) / P.S;
  return Math.abs(px - P.cx) < coneR(clamp(y, 0, 1)) * P.S * 1.15 + 20;
}
// drag sensitivity in radians per pixel
export function dragRate() { return (rt.mode === '3d' ? 0.006 : 0.0085 * (600 / Math.max(300, rt.view ? rt.view.L.S : 600))) / (sim.zoom || 1); }

/* ---------- photo ---------- */
export function renderJPG(w, h, q = 0.94) {
  if (rt.mode === '3d') return R3.snapshot(w, h);
  const ev = createView(w, h, 1, 0, 0, Math.round(h * 0.05));
  const c = makeCanvas(w, h);
  renderView(ev, c.getContext('2d'), { export: true });
  return c.toDataURL('image/jpeg', q);
}
