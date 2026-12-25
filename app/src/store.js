// Design state and every action the UI can take.
// The design lives in the engine's mutable `state` object (the renderers read it every frame).
// React components subscribe with useStore() and re-render when an action calls emit().
import { useSyncExternalStore } from 'react';
import {
  state, DEFAULTS, THEMES, ORN_COLORS, ORN_COLOR_NAMES, ORN_FINISH_DEFAULT, TREE_STYLES, GARLAND_COLORS, TOPPER_COLORS, SKIRT_COLORS, EXPORT_SIZES,
  tree, mulberry32, loadState, saveState, buildLights, buildGarland, buildTree, buildPresents, ornSpec,
} from './engine/core.js';
import { buildFrondAtlas, buildLightSprites, buildFxSprites } from './engine/sprites2d.js';
import { sim, currentOrnColor } from './engine/render2d.js';
import { rt, renderJPG, pullBack, ornScreen } from './runtime.js';
import { R3 } from './engine/pc-main.js';
import { pathTrace, ptSupported, stopPathTrace, cancelPathTrace } from './engine/pt/pt-render.js';

/* ---------- subscription ---------- */
let version = 0;
const subs = new Set();
const subscribe = (fn) => (subs.add(fn), () => subs.delete(fn));
export function emit() { version++; for (const fn of subs) fn(); }
export function useStore() { useSyncExternalStore(subscribe, () => version); return state; }

// UI-only state (not saved, not in undo history). sel: slot id of the selected ornament;
// moving: the next branch clicked receives it.
export const ui = { tab: 'lights', toast: null, hintHidden: false, photo: null, sel: null, moving: false };
export const TABS = [['tree', 'Tree'], ['lights', 'Lights'], ['ornaments', 'Ornaments'], ['garland', 'Garland'], ['topper', 'Topper'], ['base', 'Base'], ['room', 'Room']];

/* ---------- undo / redo over the whole design ---------- */
const DESIGN_KEYS = ['lights', 'orn', 'placed', 'garland', 'topper', 'base', 'tree', 'room'];
export const hist = { undo: [], redo: [], last: '' };
function snapshot() { const o = {}; for (const k of DESIGN_KEYS) o[k] = state[k]; return JSON.stringify(o); }
export function commit() {
  const now = snapshot();
  if (now !== hist.last) {
    hist.undo.push(hist.last);
    if (hist.undo.length > 80) hist.undo.shift();
    hist.redo.length = 0;
    hist.last = now;
  }
  saveState(); emit();
}
function restore(str) {
  const o = JSON.parse(str), panel = state.room.panel;
  for (const k of DESIGN_KEYS) if (o[k] !== undefined) state[k] = k === 'placed' ? o[k] : Object.assign(JSON.parse(JSON.stringify(DEFAULTS[k] || {})), o[k]);
  state.room.panel = panel;
  hist.last = snapshot();
  clearSel();
  applyAll(); saveState(); emit();
}
export function undo() { if (!hist.undo.length) return toast('Nothing to undo'); hist.redo.push(hist.last); restore(hist.undo.pop()); }
export function redo() { if (!hist.redo.length) return toast('Nothing to redo'); hist.undo.push(hist.last); restore(hist.redo.pop()); }

/* ---------- layout rebuilds ---------- */
export function rebuildLights() { buildLights(); buildLightSprites(); }
export function applyAll() { buildFrondAtlas(state.tree.style); rebuildLights(); buildGarland(); }

// set one design value; rebuild the layouts it affects
export function set(group, key, value, opts = {}) {
  state[group][key] = value;
  if (group === 'lights' && ['count', 'layout', 'palette', 'custom'].includes(key)) rebuildLights();
  else if (group === 'garland') buildGarland();
  else if (group === 'tree' && key === 'style') buildFrondAtlas(value);
  if (opts.noCommit) { saveState(); emit(); } else commit();
}
// while a slider is dragged: update live, commit on release
export function setLive(group, key, value) {
  state[group][key] = value;
  if (group === 'lights' && ['count', 'custom'].includes(key)) rebuildLights();
  else if (group === 'garland') buildGarland();
  emit();
}

/* ---------- ornaments ---------- */
const slotOf = (id) => { const i = tree.slotIndex.get(id); return i === undefined ? -1 : i; };
function syncSel() {
  if (ui.sel && !(state.placed && state.placed[ui.sel])) { ui.sel = null; ui.moving = false; }
  sim.sel = ui.sel ? slotOf(ui.sel) : -1; sim.moving = !!(ui.sel && ui.moving);
}
function clearSel() { ui.sel = null; ui.moving = false; syncSel(); }
export const colorKeyOf = (hex) => Object.keys(ORN_COLORS).find((k) => ORN_COLORS[k].toLowerCase() === String(hex).toLowerCase()) || null;
export const colorName = (hex) => { const k = colorKeyOf(hex); return k ? ORN_COLOR_NAMES[k] || k[0].toUpperCase() + k.slice(1) : 'Custom'; };
export const selected = () => (ui.sel && state.placed ? state.placed[ui.sel] || null : null);

// Clicking a branch: hangs the ornament being picked, or selects the one already there, or (after
// "move") puts the selected one there. Right-click removes.
export function hangAt(si, erase) {
  const sl = tree.slots[si];
  if (!state.placed) state.placed = {};
  const here = state.placed[sl.id];
  if (erase || state.orn.tool === 'erase') {
    if (!here) return;
    delete state.placed[sl.id];
    syncSel(); commit(); return;
  }
  if (ui.moving && selected()) {
    if (sl.id === ui.sel) { ui.moving = false; syncSel(); emit(); return; }
    if (here) { toast('That branch already has an ornament'); return; }
    state.placed[sl.id] = state.placed[ui.sel]; delete state.placed[ui.sel];
    sim.drops.set(sl.id, sim.t);
    ui.sel = sl.id; ui.moving = false; syncSel(); commit(); return;
  }
  if (here) { selectOrn(sl.id); hideHint(); return; }
  state.placed[sl.id] = { t: state.orn.type, c: currentOrnColor(false), s: state.orn.size, f: state.orn.finish };
  sim.drops.set(sl.id, sim.t);
  clearSel(); commit(); hideHint();
}
// selecting an ornament loads it into the panel, so the panel shows (and edits) that one
export function selectOrn(id) {
  const o = state.placed && state.placed[id]; if (!o) return;
  const sp = ornSpec(o), ck = colorKeyOf(o.c);
  Object.assign(state.orn, { type: sp.t, finish: sp.f, size: o.s, tool: 'hang' });
  if (ck) state.orn.color = ck;
  ui.sel = id; ui.moving = false; ui.ornSection = null;     // the Glass / Shaped tab follows it
  if (state.room.panel) ui.tab = 'ornaments';
  syncSel(); saveState(); emit();
}
export function deselect() { if (ui.sel || ui.moving) { clearSel(); emit(); } }
export function setOrnSection(k) { ui.ornSection = k; emit(); }
// the toolbar over a selected ornament
export function moveSel() { if (!selected()) return; ui.moving = !ui.moving; syncSel(); emit(); if (ui.moving) toast('Click a branch to move it there'); }
export function copySel() {
  const o = selected(); if (!o) return;
  const a = tree.slots[slotOf(ui.sel)];
  // onto the nearest free branch tip (height counts a little more, so copies spread round the tree)
  let best = null, bd = 1e9;
  for (const s of tree.slots) {
    if (state.placed[s.id]) continue;
    const d = (s.x - a.x) ** 2 + (s.y - a.y) ** 2 * 1.4 + (s.z - a.z) ** 2;
    if (d < bd) { bd = d; best = s; }
  }
  if (!best) { toast('Every branch already has an ornament'); return; }
  state.placed[best.id] = { ...o };
  sim.drops.set(best.id, sim.t);
  ui.sel = best.id; ui.moving = false; syncSel(); commit();
}
export function deleteSel() { if (!selected()) return; delete state.placed[ui.sel]; clearSel(); commit(); toast('Ornament removed'); }

// Panel picks change the ornament being hung and, if one is selected, restyle that one too.
function restyle(patch) {
  const o = selected(); if (!o) { saveState(); emit(); return; }
  state.placed[ui.sel] = { ...o, ...patch };
  commit();
}
export function pickType(t) {
  state.orn.type = t; state.orn.finish = ORN_FINISH_DEFAULT[t] || 'mirror'; state.orn.tool = 'hang';
  restyle({ t, f: state.orn.finish });
}
export function pickFinish(f) { state.orn.finish = f; restyle({ f, t: state.orn.type }); }
export function pickColor(k) { state.orn.color = k; restyle({ c: k === 'random' ? currentOrnColor(false) : ORN_COLORS[k] }); }
export function pickSize(s) { state.orn.size = s; restyle({ s }); }

// hang the ornament being picked on every free branch (a few left bare so it doesn't look stamped
// out); they drop in from the top of the tree down
export function fillTree() {
  if (!state.placed) state.placed = {};
  let n = 0;
  for (const sl of tree.slots) {
    if (state.placed[sl.id] || Math.random() > 0.92) continue;
    state.placed[sl.id] = { t: state.orn.type, c: currentOrnColor(false), s: +(state.orn.size * (0.93 + Math.random() * 0.14)).toFixed(2), f: state.orn.finish };
    sim.drops.set(sl.id, sim.t + 0.05 + (1 - sl.y) * 1.1 + Math.random() * 0.35);
    n++;
  }
  if (!n) { toast('Every branch already has an ornament'); return; }
  clearSel(); commit(); toast(`Hung ${n} more ornaments`);
}
export function autoDecorate(themeKey, density = 0.85, silent) {
  const th = THEMES[themeKey] || THEMES.classic, rnd = mulberry32(Math.floor(Math.random() * 1e9)), placed = {};
  tree.slots.forEach((sl, i) => {
    if (rnd() > density) return;
    let type, col, fin;
    if (th.combos) { const c = th.combos[Math.floor(rnd() * th.combos.length)]; [type, col, fin] = c; }
    else { type = th.types[Math.floor(rnd() * th.types.length)]; col = th.colors[(i * 7 + Math.floor(rnd() * 3)) % th.colors.length]; }
    const sp = ornSpec({ t: type, f: fin });
    placed[sl.id] = { t: sp.t, f: sp.f, c: ORN_COLORS[col], s: +(0.85 + rnd() * 0.4).toFixed(2) };
    sim.drops.set(sl.id, sim.t + rnd() * 0.6);
  });
  state.placed = placed;
  clearSel();
  if (!silent) commit(); else emit();
}
export function clearOrnaments() { state.placed = {}; clearSel(); commit(); toast('Ornaments cleared'); }

/* ---------- whole-design actions ---------- */
export function surprise() {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  Object.assign(state.lights, { palette: pick(['warm', 'warm', 'cool', 'multi', 'candy', 'frost', 'gold', 'rainbow', 'neon']), mode: pick(['steady', 'twinkle', 'breathe', 'chase', 'sparkle']), count: 900, bulb: pick(['fairy', 'mini', 'mini', 'c9']) });
  Object.assign(state.garland, { type: pick(['beads', 'beads', 'tinsel', 'ribbon', 'none']), color: pick(Object.keys(GARLAND_COLORS)), wraps: pick([4, 5, 6]) });
  Object.assign(state.topper, { type: pick(['star', 'star', 'north', 'angel', 'bow', 'snowflake']), color: pick(Object.keys(TOPPER_COLORS)) });
  Object.assign(state.base, { type: pick(['burlap', 'burlap', 'skirt', 'basket', 'bucket', 'collar']), color: pick(Object.keys(SKIRT_COLORS)), presents: pick([3, 5, 7, 9]), wrap: pick(['kraft', 'kraft', 'bright']) });
  Object.assign(state.tree, { style: pick(['fir', 'fir', 'fir', 'spruce', 'flocked', 'pink']) });
  applyAll();
  autoDecorate(pick(Object.keys(THEMES)), 0.75 + Math.random() * 0.2, true);
  commit();
  toast('Surprise! A new look');
}
export function startOver() {
  const panel = state.room.panel;
  for (const k of Object.keys(DEFAULTS)) state[k] = JSON.parse(JSON.stringify(DEFAULTS[k]));
  Object.assign(state.room, { panel });
  state.placed = {};
  state.garland.type = 'none'; state.topper.type = 'none'; state.base.type = 'stand'; state.base.presents = 0;
  clearSel();
  applyAll(); commit();
  ui.tab = 'tree';
  toast('A bare tree, ready to decorate');
}
export function toggleLights() { set('room', 'lightsOn', !state.room.lightsOn); }
export function togglePanel() { state.room.panel = !state.room.panel; saveState(); emit(); }
export function setTab(k) { ui.tab = k; emit(); }
export function nextStep() {
  const i = TABS.findIndex((t) => t[0] === ui.tab);
  if (i < TABS.length - 1) setTab(TABS[i + 1][0]); else takePhoto();
}

/* ---------- toast + hint ---------- */
let toastTimer = 0;
export function toast(msg) {
  ui.toast = { msg, id: (ui.toast ? ui.toast.id : 0) + 1, show: true }; emit();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast = { ...ui.toast, show: false }; emit(); }, 2200);
}
export function hideHint() { if (!ui.hintHidden) { ui.hintHidden = true; emit(); } }

/* ---------- photo ---------- */
export function takePhoto() {
  const [w, h] = EXPORT_SIZES[state.room.exportSize] || EXPORT_SIZES.hd;
  ui.photo = { url: renderJPG(w, h), cap: `Our ${TREE_STYLES[state.tree.style].name} · Christmas ${new Date().getFullYear()}`, id: (ui.photo ? ui.photo.id : 0) + 1, w, h };
  emit();
}
export function closePhoto() { if (ui.pt) cancelPathTrace(); if (ui.photo || ui.pt) { ui.photo = null; ui.pt = null; emit(); } }

/* ---------- path-traced photo (3D with WebGPU only) ---------- */
// The live view pauses while the path tracer has the GPU; the frame shows the image converging.
// It renders at up to 1600 px wide (the size of the photo in the frame), then the finished JPEG
// replaces the quick photo.
export const canPhotoreal = () => rt.mode === '3d' && ptSupported();
export async function photoreal(opts = {}) {
  if (!canPhotoreal() || ui.pt) return null;
  // traced at up to 1600 px, then scaled to the photo size
  const [ew, eh] = EXPORT_SIZES[state.room.exportSize] || EXPORT_SIZES.hd, k = Math.min(1, (opts.maxW || 1600) / ew, (opts.maxW || 1600) / eh);
  // By default it aims at about two and a half minutes of rendering, however many samples this GPU
  // manages in that (at least 12, at most 512); a fixed `samples` count is for tests.
  const W = opts.w || Math.round(ew * k), H = opts.h || Math.round(eh * k), samples = opts.samples || 512, budgetS = opts.samples ? 0 : opts.budgetS || 150;
  ui.pt = { stage: 'Preparing', samples: 0, max: samples, eta: null, canvas: null };
  if (!ui.photo) ui.photo = { url: null, cap: `Our ${TREE_STYLES[state.tree.style].name} · Christmas ${new Date().getFullYear()}`, id: 1, w: W, h: H };
  emit();
  R3.livePaused = true;                         // the live view stops drawing while the tracer has the GPU
  let url = null;
  try {
    url = await pathTrace(R3, {
      W, H, samples, budgetS, minS: 12, outW: opts.w ? W : ew, outH: opts.h ? H : eh,
      onProgress: (p) => { if (ui.pt) { Object.assign(ui.pt, p); emit(); } },
      onPreview: (c) => { if (ui.pt) { ui.pt.canvas = c; emit(); } },
    });
  } catch (e) {
    console.error(e);
    toast('The photoreal render failed on this device');
  } finally {
    R3.livePaused = false;
  }
  if (url && ui.photo) ui.photo = { ...ui.photo, url, id: ui.photo.id + 1, w: opts.w ? W : ew, h: opts.h ? H : eh, pt: true };
  ui.pt = null; emit();
  return url;
}
export function finishPhotoreal() { stopPathTrace(); }
export function downloadPhoto() {
  const [w, h] = EXPORT_SIZES[state.room.exportSize] || EXPORT_SIZES.hd;
  const a = document.createElement('a');
  a.href = (ui.photo && ui.photo.url) || renderJPG(w, h); a.download = `my-christmas-tree-${w}x${h}.jpg`;
  document.body.appendChild(a); a.click(); a.remove();
  toast('Saved your photo');
}

/* ---------- share link (design encoded in the URL hash) ---------- */
function encodeDesign() { const o = JSON.parse(snapshot()); delete o.room.panel; return btoa(unescape(encodeURIComponent(JSON.stringify(o)))); }
function loadFromHash() {
  const m = location.hash.match(/#d=([^&]+)/);
  if (!m) return false;
  try { restore(decodeURIComponent(escape(atob(m[1])))); return true; } catch (e) { return false; }
}
export async function share() {
  const url = location.href.split('#')[0] + '#d=' + encodeDesign();
  try { await navigator.clipboard.writeText(url); toast('Link to your tree copied'); }
  catch (e) { window.history.replaceState(null, '', url); toast('Link is in the address bar'); }
}

/* ---------- start-up ---------- */
// returns true if the design came from a shared link (then the intro is skipped)
export function initDesign() {
  const had = loadState();
  state.orn.tool = 'hang';                       // the eraser tool is gone (right-click or the toolbar removes)
  state.room.spin = true;                        // the tree always opens turning slowly (it pauses while you decorate)
  if (state.lights.count === 800) state.lights.count = 900;   // 800 was the old maximum (and default): those trees get the new one
  state.room.panel = true;                       // and with the decorating panel open, even if it was closed last time
  buildTree();
  buildPresents();
  buildFxSprites();
  if (!state.tree || !state.tree.style) state.tree = JSON.parse(JSON.stringify(DEFAULTS.tree));
  applyAll();
  // in 3D more slots sit behind needles, so the first tree gets a slightly denser decoration
  if (!had || !state.placed) autoDecorate(state.orn.theme, rt.mode === '3d' ? 0.55 : 0.4, true);
  hist.last = snapshot();
  const fromLink = loadFromHash();
  // test hooks for tools/cdp-shoot.mjs
  window.__ctb = {
    apply: (patch, theme) => { for (const g in patch) Object.assign(state[g], patch[g]); applyAll(); if (theme) autoDecorate(theme, 0.85, true); emit(); },
    renderToDataURL: (w, h) => renderJPG(w, h, 0.92), state, sim,
    // select the hung ornament nearest the given screen point (for the panel screenshots)
    selectNear: (x, y) => {
      let best = null, bd = 1e9;
      for (const id in state.placed || {}) { const p = ornScreen(tree.slotIndex.get(id)); if (!p || p.facing < 0.3) continue; const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = id; } }
      if (best) selectOrn(best);
      return best;
    },
    flyIn: () => pullBack(), fillTree, setTab, pickType, pickFinish, pickColor, pickSize, copySel, moveSel, deleteSel,
    photoreal, finishPhotoreal, ui, set, hangAt, toggleLights, surprise,
  };
  return fromLink;
}
