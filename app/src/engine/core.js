'use strict';

/* =====================================================================
   Utilities
   ===================================================================== */
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hexToRgb(h) {
  h = String(h || '#ffffff').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
export const mixC = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const mulC = (c, k) => [clamp(c[0] * k, 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * k, 0, 255)];
export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  const f = (n) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}
export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/* =====================================================================
   Catalogue: palettes, colors, themes
   ===================================================================== */
export const LIGHT_PALETTES = {
  warm:    { name: 'Warm White',  colors: ['#ffc977'] },
  cool:    { name: 'Cool White',  colors: ['#eaf4ff'] },
  multi:   { name: 'Multicolor',  colors: ['#ff2a2a', '#22e05a', '#2f6bff', '#ffb51f'] },
  candy:   { name: 'Candy Cane',  colors: ['#ff2238', '#fff3ec'] },
  frost:   { name: 'Frost',       colors: ['#7fd8ff', '#ffffff', '#4a86ff'] },
  custom:  { name: 'Custom',      custom: true },
  gold:    { name: 'Golden',      colors: ['#ffb300', '#ffe08a'] },
  rainbow: { name: 'Rainbow',     rainbow: true },
  neon:    { name: 'Neon Party',  colors: ['#ff2fd0', '#a54bff', '#2fe6ff', '#39ff8f'] },
};
export const RAINBOW_STEPS = 36;

export const TWINKLE_MODES = [
  ['steady', 'Steady'], ['twinkle', 'Twinkle'], ['breathe', 'Fade'], ['chase', 'Chase'],
  ['sparkle', 'Sparkle'], ['cascade', 'Cascade'], ['alternate', 'Alternate'], ['cycle', 'Color cycle'],
];
export const BULBS = {
  fairy: { name: 'Fairy', core: 0.0058, halo: 0.045 },
  mini:  { name: 'Mini',  core: 0.0078, halo: 0.06 },
  c9:    { name: 'C9 bulbs', core: 0.02, halo: 0.105 },
};

export const ORN_COLORS = {
  red: '#e3122b', crimson: '#b3081f', orange: '#ff8a1c', gold: '#ffc21a', champagne: '#e9d3a4', lime: '#8dff2e', emerald: '#00d97e',
  forest: '#1f7a4c', teal: '#00e0cc', sky: '#7cc4ec', royal: '#3f5bff', navy: '#203a86', purple: '#a443ff', magenta: '#ff2ec8',
  pink: '#ff86bf', silver: '#d9e2ec', white: '#fbfbff',
};
// the colours offered in the ornament panel, plus "random" at the end
export const ORN_PANEL_COLORS = ['red', 'crimson', 'gold', 'champagne', 'silver', 'white', 'forest', 'navy', 'sky', 'pink'];
export const ORN_COLOR_NAMES = { crimson: 'Burgundy', forest: 'Green', sky: 'Ice blue', random: 'Random' };
// Glass balls (one shape, different glass) and shaped ornaments. `bauble` is the mercury glass ball;
// the key is kept so saved designs and shared links still load.
export const ORN_GLASS = [['bauble', 'Mercury'], ['matte', 'Matte'], ['ribbed', 'Ribbed'], ['quilted', 'Quilted']];
export const ORN_SHAPED = [['teardrop', 'Teardrop'], ['finial', 'Finial'], ['bell', 'Bell'], ['star', 'Star'], ['snowflake', 'Snowflake'], ['heart', 'Heart'], ['candy', 'Candy cane']];
export const ORN_TYPES = [...ORN_GLASS, ...ORN_SHAPED];
export const ORN_FINISHES = [['mirror', 'Mirror'], ['satin', 'Satin'], ['glitter', 'Glitter'], ['frosted', 'Frosted']];
// the finish each ornament comes in when it is picked
export const ORN_FINISH_DEFAULT = { matte: 'frosted', snowflake: 'glitter' };
export const ORN_SIZES = [['0.8', 'Small'], ['1', 'Medium'], ['1.25', 'Large']];
// type and finish of a placed ornament (designs saved before finishes had a "glitter" ball type)
export function ornSpec(o) {
  if (o.t === 'glitter') return { t: 'matte', f: o.f || 'glitter' };
  return { t: o.t, f: o.f || ORN_FINISH_DEFAULT[o.t] || 'mirror' };
}
export const ORN_TYPE_NAMES = Object.fromEntries(ORN_TYPES);
export const THEMES = {
  // combos: [type, colour, finish?]
  classic: { name: 'Classic Red & Gold', combos: [['bauble', 'red'], ['matte', 'red', 'glitter'], ['ribbed', 'gold'], ['finial', 'gold'], ['teardrop', 'red'], ['quilted', 'champagne'], ['bauble', 'gold'], ['matte', 'crimson', 'satin'], ['teardrop', 'gold']] },
  jewel:   { name: 'Jewel Tones',        colors: ['red', 'emerald', 'royal', 'purple', 'gold', 'magenta', 'teal'], types: ['bauble', 'bauble', 'quilted', 'glitter', 'finial', 'teardrop', 'heart', 'star'] },
  festive: { name: 'Festive Mix',        colors: ['red', 'gold', 'red', 'gold', 'white'], types: ['bauble', 'bauble', 'glitter', 'star', 'bell', 'finial', 'candy', 'teardrop'] },
  frost:   { name: 'Winter Frost',       colors: ['silver', 'white', 'sky', 'navy', 'champagne'], types: ['bauble', 'glitter', 'snowflake', 'snowflake', 'quilted', 'finial', 'star', 'matte'] },
  candy:   { name: 'Candy Land',         colors: ['pink', 'red', 'white', 'teal', 'magenta'], types: ['bauble', 'candy', 'candy', 'heart', 'glitter', 'star'] },
  rainbow: { name: 'Rainbow Pop',        colors: ['red', 'orange', 'gold', 'lime', 'emerald', 'sky', 'royal', 'purple', 'magenta'], types: ['bauble', 'glitter', 'star', 'heart', 'bell', 'finial', 'snowflake', 'teardrop'] },
  woodland: { name: 'Woodland Green',    combos: [['matte', 'forest'], ['bauble', 'champagne'], ['quilted', 'forest', 'satin'], ['teardrop', 'champagne'], ['matte', 'white', 'glitter'], ['ribbed', 'gold'], ['finial', 'champagne']] },
};

export const GARLAND_TYPES = [['none', 'None'], ['tinsel', 'Tinsel'], ['beads', 'Beads'], ['ribbon', 'Ribbon']];
export const GARLAND_COLORS = {
  pearl: '#f4f1ea', gold: '#ffc83a', silver: '#e2e9f1', red: '#ff2447', green: '#22d062', blue: '#3b7bff',
  pink: '#ff5fb0', rainbow: 'rainbow',
};
export const TOPPER_TYPES = [['star', 'Star'], ['north', 'North Star'], ['angel', 'Angel'], ['bow', 'Bow'], ['snowflake', 'Snowflake'], ['none', 'None']];
export const TOPPER_COLORS = { gold: '#d9a441', silver: '#e8eef5', red: '#ff2a4a', rose: '#ffb09a', ice: '#9fe8ff' };
export const BASE_TYPES = [['burlap', 'Burlap skirt'], ['skirt', 'Velvet skirt'], ['stand', 'Tree stand'], ['basket', 'Wicker basket'], ['bucket', 'Metal bucket'], ['collar', 'Gold collar']];
export const WRAP_STYLES = [['kraft', 'Kraft & red ribbon'], ['bright', 'Bright paper']];
export const TREE_HEIGHTS = [['6', '6 ft'], ['7.5', '7.5 ft'], ['9', '9 ft']];
export const SKIRT_COLORS = { red: '#d0102e', green: '#0f8a44', white: '#f3efe6', navy: '#203f9a', gold: '#d9a514', purple: '#7a2bc4' };
export const TREE_STYLES = {
  // desat3d: how far the 3D needles move toward grey (real needles are duller than the painted 2D ones)
  fir:     { name: 'Fraser Fir',   dark: [10, 36, 22],  mid: [30, 84, 46],   tip: [92, 146, 78],   under: [104, 132, 120], snow: 0, desat3d: 0.2 },
  spruce:  { name: 'Blue Spruce',  dark: [16, 50, 58],  mid: [52, 108, 114], tip: [150, 200, 196], under: [150, 180, 184], snow: 0, desat3d: 0.12 },
  flocked: { name: 'Snow Flocked', dark: [14, 46, 30],  mid: [40, 96, 56],   tip: [110, 160, 104], under: [120, 140, 130], snow: 1, desat3d: 0.2 },
  pink:    { name: 'Candy Pink',   dark: [140, 34, 84], mid: [236, 92, 162], tip: [255, 204, 230], under: [250, 170, 200], snow: 0 },
};
export const EXPORT_SIZES = { hd: [1920, 1080, 'HD landscape 1920×1080'], portrait: [1080, 1350, 'Portrait 1080×1350'], square: [1440, 1440, 'Square 1440×1440'], uhd: [3840, 2160, '4K 3840×2160'] };

/* =====================================================================
   State
   ===================================================================== */
export const DEFAULTS = {
  lights:  { count: 900, palette: 'warm', custom: '#ff3355', mode: 'steady', speed: 1, brightness: 1.15, bulb: 'mini', layout: 'nestled' },
  orn:     { type: 'bauble', color: 'red', size: 1, finish: 'mirror', theme: 'classic', tool: 'hang' },
  placed:  null,
  garland: { type: 'beads', color: 'pearl', wraps: 5 },
  topper:  { type: 'star', color: 'gold', glow: true },
  base:    { type: 'burlap', color: 'red', presents: 5, wrap: 'kraft' },
  tree:    { style: 'fir', height: '7.5' },
  room:    { lightsOn: true, fire: true, snow: true, spin: true, spinSpeed: 0.18, exportSize: 'hd', panel: true },
};
export const STORE_KEY = 'christmas-tree-builder:v2';
export const state = JSON.parse(JSON.stringify(DEFAULTS));

export function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return false;
    const s = JSON.parse(raw);
    for (const k of Object.keys(DEFAULTS)) {
      if (k === 'placed') continue;
      if (s[k] && typeof s[k] === 'object') Object.assign(state[k], s[k]);
    }
    if (s.placed && typeof s.placed === 'object') state.placed = s.placed;
    return true;
  } catch (e) { return false; }
}
export let saveTimer = 0;
export function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* storage unavailable */ }
  }, 250);
}

/* =====================================================================
   Tree geometry (deterministic). Units: foliage spans y = 0..1.
   ===================================================================== */
export const TREE_R = 0.43;      // base radius of the foliage cone
export const TRUNK_H = 0.1;      // trunk visible below the lowest branches
export const ORN_R = 0.027;      // ornament radius in tree units
export const CAM_D = 3.3;        // camera distance (perspective strength)
export const TILT = 0.19;        // fake camera pitch: nearer points drop lower

export function coneR(y) { return TREE_R * Math.pow(clamp(1 - y, 0, 1), 0.93); }

export const tree = {
  tufts: null, nTufts: 0,
  branches: [],
  slots: [],
  slotIndex: new Map(),
};

export function buildTree() {
  const rnd = mulberry32(1225);
  const T = 13;
  const branches = [];
  const tuftList = [];
  let off = 0.4;
  for (let i = 0; i < T; i++) {
    const t = i / (T - 1);
    const y0 = 0.035 + t * 0.84;
    const n = Math.round(6 + 15 * Math.pow(1 - t, 1.05));
    off += 2.39996;
    for (let k = 0; k < n; k++) {
      const phi = off + (k / n) * TAU + (rnd() - 0.5) * (TAU / n) * 0.55;
      const y = y0 + (rnd() - 0.5) * 0.028;
      const L = coneR(y) * (0.93 + rnd() * 0.16) + 0.018;
      const droop = L * (0.2 + rnd() * 0.14);
      branches.push({ id: branches.length, tier: i, phi, y, L, droop });
    }
  }
  // the leader (top spire)
  const leaderTop = 1.0;

  const cosP = Math.cos, sinP = Math.sin;
  function branchPoint(b, s) {
    const rho = b.L * s;
    return [rho * cosP(b.phi), b.y - b.droop * Math.pow(s, 1.7) + 0.012 * Math.sin(Math.PI * s), rho * sinP(b.phi)];
  }

  for (const b of branches) {
    const m = Math.max(3, Math.round(b.L / 0.019));
    const ux = cosP(b.phi), uz = sinP(b.phi);       // outward direction
    const vx = -uz, vz = ux;                          // lateral direction
    for (let j = 0; j < m; j++) {
      const s = 0.1 + 0.9 * (j + 0.5 + (rnd() - 0.5) * 0.4) / m;
      const p = branchPoint(b, s);
      const slope = -b.droop * 1.7 * Math.pow(s, 0.7) / b.L;
      const sizeBase = 0.052 + 0.03 * (b.L / TREE_R);
      // main frond along the branch
      tuftList.push({ x: p[0], y: p[1], z: p[2], dx: ux, dy: slope, dz: uz,
        size: sizeBase * (0.8 + 0.25 * rnd()) * (0.75 + 0.35 * s), sh: s * 1.1 - 0.4 + (rnd() - 0.5) * 0.9, s });
      // side fronds (herringbone) every other step
      if (j % 2 === 1 || b.L < 0.12) {
        for (const side of [-1, 1]) {
          if (rnd() < 0.15) continue;
          const lat = (0.018 + 0.09 * s) * b.L * 2.2 * (0.6 + rnd() * 0.5);
          const a = side * (0.55 + rnd() * 0.35);
          const dx = ux * Math.cos(a) + vx * Math.sin(a);
          const dz = uz * Math.cos(a) + vz * Math.sin(a);
          tuftList.push({ x: p[0] + vx * lat * side, y: p[1] - 0.006 - rnd() * 0.01, z: p[2] + vz * lat * side,
            dx, dy: slope - 0.15, dz, size: sizeBase * (0.7 + 0.25 * rnd()) * (0.75 + 0.3 * s), sh: s - 0.55 + (rnd() - 0.5) * 0.9, s });
        }
      }
    }
  }
  // leader fronds
  for (let j = 0; j < 12; j++) {
    const y = 0.86 + j * 0.0125;
    const a = rnd() * TAU;
    tuftList.push({ x: Math.cos(a) * 0.006, y, z: Math.sin(a) * 0.006, dx: Math.cos(a) * 0.25, dy: 1, dz: Math.sin(a) * 0.25,
      size: 0.046 - j * 0.0022, sh: 0.4 + rnd() * 0.4, s: 1 });
  }

  const n = tuftList.length;
  const f = (k) => new Float32Array(n);
  const T2 = { x: f(), y: f(), z: f(), dx: f(), dy: f(), dz: f(), size: f(), sh: f(), rot: f(), varI: new Uint8Array(n), lit: f() };
  for (let i = 0; i < n; i++) {
    const q = tuftList[i];
    const dl = Math.hypot(q.dx, q.dy, q.dz) || 1;
    T2.x[i] = q.x; T2.y[i] = q.y; T2.z[i] = q.z;
    T2.dx[i] = q.dx / dl; T2.dy[i] = q.dy / dl; T2.dz[i] = q.dz / dl;
    T2.size[i] = q.size; T2.sh[i] = q.sh + q.y * 0.35;
    T2.rot[i] = (rnd() - 0.5) * 0.5;
    T2.varI[i] = rnd() < 0.5 ? 0 : 1;
  }
  tree.tufts = T2; tree.nTufts = n; tree.branches = branches;

  // ornament slots: near branch tips, hanging a little below the branch
  const slots = [];
  for (const b of branches) {
    const ss = b.L > 0.25 ? [0.6, 0.95] : b.L > 0.085 ? [0.93] : (b.tier >= T - 2 ? [0.9] : []);
    for (const s of ss) {
      const p = branchPoint(b, s);
      const id = `b${b.id}s${Math.round(s * 100)}`;
      slots.push({ id, x: p[0], y: p[1] - 0.008, z: p[2], phase: rnd() * TAU, tier: b.tier, s });
    }
  }
  tree.slots = slots;
  tree.slotIndex = new Map(slots.map((s, i) => [s.id, i]));
  tree.leaderTop = leaderTop;
}

/* =====================================================================
   Lights geometry
   ===================================================================== */
export const lights = { n: 0, x: null, y: null, z: null, ph: null, ci: null, ord: null, colors: [], avg: [255, 220, 160] };

export function paletteColors() {
  const p = LIGHT_PALETTES[state.lights.palette] || LIGHT_PALETTES.multi;
  if (p.rainbow) {
    const out = [];
    for (let i = 0; i < RAINBOW_STEPS; i++) out.push(hslToRgb((i / RAINBOW_STEPS) * 360, 1, 0.56));
    return out;
  }
  if (p.custom) return [hexToRgb(state.lights.custom)];
  return p.colors.map(hexToRgb);
}

export function buildLights() {
  const N = clamp(Math.round(state.lights.count), 0, 900);
  const rnd = mulberry32(4242);
  const yTop = 0.95, yBot = 0.02;
  const x = new Float32Array(N), y = new Float32Array(N), z = new Float32Array(N);
  const ph = new Float32Array(N), ci = new Uint16Array(N), ord = new Float32Array(N);
  const colors = paletteColors();
  const nC = colors.length;
  const spiral = state.lights.layout !== 'nestled';
  const turns = 8 + 6 * Math.sqrt(N / 800);
  const keys = [];
  for (let i = 0; i < N; i++) {
    let d, phi;
    if (spiral) {
      const u = (i + 0.5) / Math.max(N, 1);
      d = Math.sqrt(u);
      phi = d * turns * TAU + (rnd() - 0.5) * 0.12;
    } else {
      const u = ((i * 0.6180339887) + 0.31) % 1;
      d = Math.sqrt((i + 0.5) / Math.max(N, 1)) * 0.5 + Math.sqrt(u) * 0.5;
      phi = i * 2.39996323 + rnd() * 0.3;
    }
    const yy = yTop - d * (yTop - yBot) + (rnd() - 0.5) * 0.012;
    let depth = spiral ? 0.86 + rnd() * 0.14 : 0.62 + rnd() * 0.36;
    if (spiral && rnd() < 0.18) depth *= 0.78;
    const r = coneR(yy) * depth + 0.004;
    x[i] = Math.cos(phi) * r; y[i] = yy; z[i] = Math.sin(phi) * r;
    ph[i] = rnd();
    keys.push(d * turns + (((phi / TAU) % 1) + 1) % 1);
  }
  // string order (for chase / colour alternation)
  const idx = Array.from({ length: N }, (_, i) => i).sort((a, b) => keys[a] - keys[b]);
  idx.forEach((li, k) => { ord[li] = k; ci[li] = (state.lights.palette === 'rainbow') ? Math.floor(k * 1.3) % nC : k % nC; });

  lights.n = N; lights.x = x; lights.y = y; lights.z = z; lights.ph = ph; lights.ci = ci; lights.ord = ord;
  lights.colors = colors;
  const avg = colors.reduce((a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]], [0, 0, 0]).map((v) => v / Math.max(1, nC));
  lights.avg = mixC(avg, [255, 230, 190], 0.25);
  computeTuftLighting();
}

/* Pre-compute how much light each frond receives (used when the room is dark). */
export function computeTuftLighting() {
  const T = tree.tufts; if (!T) return;
  const N = lights.n; const cell = 0.07;
  const grid = new Map();
  const key = (a, b, c) => a + ',' + b + ',' + c;
  for (let i = 0; i < N; i++) {
    const k = key(Math.floor(lights.x[i] / cell), Math.floor(lights.y[i] / cell), Math.floor(lights.z[i] / cell));
    let arr = grid.get(k); if (!arr) grid.set(k, (arr = [])); arr.push(i);
  }
  const r2 = cell * cell;
  for (let t = 0; t < tree.nTufts; t++) {
    const gx = Math.floor(T.x[t] / cell), gy = Math.floor(T.y[t] / cell), gz = Math.floor(T.z[t] / cell);
    let acc = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const arr = grid.get(key(gx + a, gy + b, gz + c)); if (!arr) continue;
      for (const i of arr) {
        const dx = lights.x[i] - T.x[t], dy = lights.y[i] - T.y[t], dz = lights.z[i] - T.z[t];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < r2) acc += 1 - d2 / r2;
      }
    }
    T.lit[t] = Math.min(1.6, acc * 0.55);
  }
}

/* =====================================================================
   Garland geometry
   ===================================================================== */
export const garland = { pts: [], beads: [] };
export function buildGarland() {
  const pts = [];
  const g = state.garland;
  if (g.type === 'none') { garland.pts = []; garland.beads = []; return; }
  const wraps = clamp(g.wraps, 2, 8);
  const yTop = 0.84, yBot = 0.07;
  const swagsPerTurn = 3;
  const total = Math.round(wraps * swagsPerTurn);
  const per = 16;
  const steps = total * per;
  for (let j = 0; j <= steps; j++) {
    const u = j / steps;
    const yb = yTop - u * (yTop - yBot);
    const phi = u * wraps * TAU + 0.9;
    const local = (j % per) / per;
    const sag = 4 * local * (1 - local);
    const r = coneR(yb) * 1.0 + 0.016 + sag * 0.03;
    const y = yb - sag * (0.035 + 0.06 * coneR(yb) / TREE_R);
    pts.push([Math.cos(phi) * r, y, Math.sin(phi) * r]);
  }
  garland.pts = pts;
  // beads evenly spaced along the path
  const beads = [];
  const spacing = 0.025;
  let acc = 0;
  for (let j = 1; j < pts.length; j++) {
    const a = pts[j - 1], b = pts[j];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    acc += seg;
    while (acc >= spacing) {
      acc -= spacing;
      const t = 1 - acc / seg;
      beads.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
    }
  }
  garland.beads = beads;
}

/* =====================================================================
   Presents (fixed on the floor; they do not spin with the tree)
   ===================================================================== */
export const presents = [];
export function buildPresents() {
  presents.length = 0;
  const rnd = mulberry32(2025);
  const wraps = ['#e8173a', '#1aa34f', '#1e63d6', '#ffbf1f', '#9b30ff', '#ff4fa3', '#00b8d9', '#f7f3ea', '#ff7a00', '#c81d6b', '#0e7c86', '#ffd54a'];
  const ribbons = ['#ffd24a', '#f4f6fa', '#ff2a4a', '#ffd24a', '#ffffff', '#2fd47a'];
  // [angle deg (90 = front), radius, scale]
  const spots = [[98, 0.46, 1.0], [64, 0.5, 0.82], [128, 0.5, 0.9], [38, 0.56, 0.74], [150, 0.56, 0.78],
    [82, 0.62, 0.6], [114, 0.63, 0.58], [14, 0.54, 0.8], [170, 0.52, 0.72], [-12, 0.48, 0.75], [192, 0.46, 0.66], [142, 0.68, 0.52]];
  for (let i = 0; i < spots.length; i++) {
    const [deg, rad, sc] = spots[i];
    const a = deg * Math.PI / 180;
    const w = (0.11 + rnd() * 0.06) * sc, d = (0.1 + rnd() * 0.05) * sc, h = (0.075 + rnd() * 0.07) * sc;
    const wrap = wraps[Math.floor(rnd() * wraps.length)];
    let rib = ribbons[Math.floor(rnd() * ribbons.length)];
    if (rib === wrap) rib = '#ffd24a';
    const kraft = mixC([186, 146, 104], [205, 170, 126], rnd());
    presents.push({ x: Math.cos(a) * rad, z: Math.sin(a) * rad, w, d, h, yaw: (rnd() - 0.5) * 0.9,
      wrap: hexToRgb(wrap), rib: hexToRgb(rib), stripes: rnd() < 0.35, dots: rnd() < 0.3,
      kraft, kraftRib: rnd() < 0.8 ? [196, 18, 30] : [236, 228, 210] });
  }
}
