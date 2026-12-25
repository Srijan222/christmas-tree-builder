/* =====================================================================
   Loading. index.html paints the loading screen and offers window.__boot (set / done / hide); this
   drives it from the app and decides when everything is really ready:
     the room, the tree and its decorations are built; every photo texture and model has loaded;
     the room reflections are captured; every shader the panel can ask for is compiled (a tour of
     every ornament type and finish, garland, topper, base, bulb and wrapping, drawn under the
     loading screen); the panel's ornament pictures are rendered; and the frame rate has settled.
   Before this, each of those happened the first time someone used it: a shader compile alone froze
   the page for up to 1.3 s on an integrated GPU.
   ===================================================================== */
import { R3 } from './engine/pc-main.js';
import { state, tree, ORN_TYPES, ORN_FINISHES, ORN_COLORS, ORN_PANEL_COLORS, TREE_STYLES } from './engine/core.js';
import { sprayMeshes } from './engine/pc-tree.js';
import { thumbsPending } from './engine/pc-thumbs.js';
import { applyAll, emit } from './store.js';

const B = () => window.__boot;
let finished = false;
export const bootSet = (p, stage) => { const b = B(); if (b) b.set(p, stage); };
export const bootHide = () => { finished = true; const b = B(); if (b) b.hide(); };
// whether the loading screen is up and waiting for the app
export const bootActive = () => !finished && !!document.getElementById('boot');
const doneFns = [];
// fn runs when the loading screen starts to fade (at once if it already has)
export function onBootDone(fn) { if (finished) fn(); else doneFns.push(fn); }
function finish() {
  if (finished) return;
  finished = true; R3.booting = false; R3.bootGate = null; R3.onFrame = null;
  if (R3.q) R3.q.t0 = performance.now();          // adaptive quality measures from here, not the loading frames
  const run = () => { for (const fn of doneFns.splice(0)) fn(); };
  const b = B(); if (b) b.done(run); else run();
}

/* ---------- 2D: ready after a couple of frames ---------- */
export function boot2D() {
  bootSet(60, 'Shaping the branches');
  let n = 0; const f = () => { if (++n < 3) requestAnimationFrame(f); else finish(); };
  requestAnimationFrame(f);
}

/* ---------- 3D ---------- */
// what the panel can switch to, in as few scenes as possible: each step is drawn for a few frames
const TOUR = [
  { garland: { type: 'tinsel', color: 'gold' }, topper: { type: 'north' }, base: { type: 'skirt' }, lights: { bulb: 'c9' } },
  { garland: { type: 'ribbon', color: 'red' }, topper: { type: 'angel' }, base: { type: 'stand', wrap: 'bright' }, lights: { bulb: 'fairy' } },
  { garland: { type: 'beads', color: 'gold' }, topper: { type: 'bow' }, base: { type: 'basket' }, lights: { bulb: 'mini' } },
  { garland: { type: 'beads', color: 'pearl' }, topper: { type: 'snowflake' }, base: { type: 'bucket', wrap: 'kraft' } },
  { garland: { type: 'tinsel', color: 'rainbow' }, topper: { type: 'star' }, base: { type: 'collar' } },
  { garland: { type: 'ribbon', color: 'gold' }, base: { type: 'burlap' } },
  { garland: { type: 'tinsel', color: 'silver' } },
];
const STAGES = {
  room: [18, 'Building the room'], tree: [30, 'Shaping the branches'], decor: [42, 'Stringing the lights'],
  assets: [50, 'Carrying in the furniture'], env: [72, 'Lighting the fire'], tour: [76, 'Trying on every ornament'],
  thumbs: [93, 'Polishing the ornaments'], settle: [97, 'Warming up the room'],
};
const stage = (k, extra = 0) => { performance.mark('boot:' + k); bootSet(STAGES[k][0] + extra, STAGES[k][1]); };

// every ornament type in every finish, on slots spread round the tree
function allOrnaments() {
  const placed = {}, slots = tree.slots, n = ORN_TYPES.length * ORN_FINISHES.length;
  let i = 0;
  for (const [t] of ORN_TYPES) for (const [f] of ORN_FINISHES) {
    const sl = slots[Math.floor(((i + 0.5) / n) * slots.length)];
    placed[sl.id] = { t, c: ORN_COLORS[ORN_PANEL_COLORS[i % ORN_PANEL_COLORS.length]], s: 1, f };
    i++;
  }
  return placed;
}

export function boot3D({ prewarmThumbs }) {
  R3.booting = true;
  stage('room');
  // the first tree and decor builds take a frame each; say so first, so the screen shows it
  const told = new Set();
  R3.bootGate = (k) => { if (told.has(k)) return true; told.add(k); stage(k); return false; };
  const keep = JSON.stringify({ placed: state.placed || {}, garland: state.garland, topper: state.topper, base: state.base, lights: state.lights });
  let phase = 'build', frames = 0, step = 0, pendMax = 0, t0 = performance.now(), last = 0;
  const gaps = [];
  R3.onFrame = () => {
    const now = performance.now(), dt = last ? now - last : 0; last = now;
    frames++;
    // give up waiting after a minute whatever is left (a model that never loads, say)
    if (now - t0 > 60000) { finish(); return; }
    if (phase === 'build') {
      if (!R3.treeKey || !R3.designKey) return;
      phase = 'assets'; stage('assets');
    }
    if (phase === 'assets') {
      pendMax = Math.max(pendMax, R3.pending || 0);
      if (R3.pending) { bootSet(STAGES.assets[0] + 20 * (1 - R3.pending / Math.max(1, pendMax)), STAGES.assets[1]); return; }
      phase = 'env'; stage('env'); return;
    }
    if (phase === 'env') {
      if (!R3.env || !R3.env.on || R3.env.want) return;
      // the other tree styles' sprays, built now rather than on the first click
      for (const k of Object.keys(TREE_STYLES)) sprayMeshes(k);
      phase = 'tour'; step = -1; frames = 0;
    }
    if (phase === 'tour') {
      // each scene: applied, rebuilt by R3.update on the next frame, then drawn twice (that compiles it)
      if (step >= 0 && frames < 3) return;
      step++; frames = 0;
      if (step < TOUR.length) {
        const s = TOUR[step];
        if (step === 0) state.placed = allOrnaments();
        for (const g in s) Object.assign(state[g], s[g]);
        applyAll();
        bootSet(STAGES.tour[0] + ((STAGES.thumbs[0] - STAGES.tour[0]) * step) / TOUR.length, STAGES.tour[1]);
        return;
      }
      // back to the visitor's own design
      const k = JSON.parse(keep);
      state.placed = k.placed; Object.assign(state.garland, k.garland); Object.assign(state.topper, k.topper); Object.assign(state.base, k.base); Object.assign(state.lights, k.lights);
      applyAll(); emit();
      phase = 'thumbs'; frames = 0; stage('thumbs');
      prewarmThumbs();
      return;
    }
    if (phase === 'thumbs') {
      if (frames < 3 || thumbsPending()) return;
      phase = 'settle'; frames = 0; stage('settle'); gaps.length = 0;
      return;
    }
    if (phase === 'settle') {
      // the reflections are captured again 0.7 s after the design last changed: wait for that too
      if (R3.env.want || R3.env.wantAt || R3.env.wantDark) { gaps.length = 0; return; }
      // a dozen frames, none more than twice the typical one (or 120 frames, whichever first)
      gaps.push(dt);
      const recent = gaps.slice(-12), med = [...recent].sort((a, b) => a - b)[recent.length >> 1] || 0;
      if ((recent.length >= 12 && Math.max(...recent) < Math.max(2 * med, 50)) || gaps.length > 120 || (gaps.length > 6 && now - t0 > 45000)) finish();
    }
  };
}
