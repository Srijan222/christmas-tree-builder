import * as pc from 'playcanvas';
import { TAU, clamp, mulberry32, state } from './core.js';
import { SpriteBatch } from './pc-fx.js';
import { Geo, M4, PTEX, R3, V, canvasTex, gSphere, gTube, meshEntity, stdMat, toMesh } from './pc-util.js';
import { sim } from './render2d.js';

/* =====================================================================
   PlayCanvas renderer: the log fire and the candle flames.
   - flames: camera-facing sheets whose shape and colour come from animated noise in the shader
     (teardrop body that tears into tongues near the top; red edges, orange body, yellow-white core)
   - logs: charred bark with a glowing crack network, hottest underneath
   - coal bed: lumpy coals under the logs, each glowing by its own heat
   Everything writes HDR colour; bloom in CameraFrame makes it bleed like a photo.
   ===================================================================== */
export const SH_FLAME_FS = `
varying vec2 vUv; varying vec4 vCol;
uniform float uTime; uniform float uCandle;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
void main(void) {
  float seed = vCol.a * 37.0, t = uTime, h = vUv.y;
  if (uCandle > 0.5) {
    // candle: a steady teardrop that breathes and leans a little, blue at the wick
    float sway = (sin(t * 4.7 + seed) * 0.5 + noise(vec2(t * 2.3, seed)) - 0.5) * 0.07 * h;
    float x = vUv.x - 0.5 - sway;
    float w = 0.3 * pow(max(sin(3.14159 * pow(clamp(h, 0.0, 1.0), 0.62)), 0.0), 0.85) + 0.001;
    float d = abs(x) / w;
    float I = (1.0 - smoothstep(0.5, 1.0, d)) * smoothstep(0.02, 0.12, h) * (1.0 - smoothstep(0.88, 1.0, h));
    float core = (1.0 - smoothstep(0.0, 0.55, d)) * smoothstep(0.12, 0.3, h) * (1.0 - smoothstep(0.4, 0.72, h));
    vec3 c = mix(vec3(1.0, 0.42, 0.07), vec3(1.0, 0.78, 0.38), 1.0 - smoothstep(0.2, 0.9, d));
    c += vec3(1.0, 0.96, 0.86) * core * 1.6;
    c = mix(c, vec3(0.12, 0.22, 1.0), (1.0 - smoothstep(0.06, 0.2, h)) * 0.7);
    gl_FragColor = vec4(c * I * vCol.rgb, 1.0);
    return;
  }
  // log fire: turbulence rises through the sheet, stronger toward the top
  float n1 = fbm(vec2(vUv.x * 2.4 + seed, h * 1.9 - t * 1.7));
  float n2 = fbm(vec2(vUv.x * 5.2 - seed, h * 4.0 - t * 3.3));
  float x = vUv.x - 0.5 + (n1 - 0.5) * 0.6 * h + sin(t * 2.1 + seed + h * 3.0) * 0.05 * h;
  float w = 0.4 * pow(max(1.0 - h, 0.0), 0.7) * (0.7 + 0.6 * n2) + 0.015;
  float body = (1.0 - smoothstep(w * 0.2, w, abs(x))) * smoothstep(0.0, 0.1, h);
  float tongue = smoothstep(0.2, 0.62, n2 + (1.0 - h) * 0.8 - 0.28);
  float I = clamp(body * tongue, 0.0, 1.0);
  float temp = I * (1.2 - h * 0.75);
  vec3 c = mix(vec3(0.5, 0.05, 0.0), vec3(1.0, 0.3, 0.03), smoothstep(0.04, 0.32, temp));
  c = mix(c, vec3(1.0, 0.66, 0.18), smoothstep(0.32, 0.68, temp));
  c = mix(c, vec3(1.0, 0.93, 0.72), smoothstep(0.68, 1.0, temp));
  gl_FragColor = vec4(c * I * vCol.rgb, 1.0);
}`;

// Glowing cracks of charred wood (emissive map; u wraps around the log, v runs along it): the edges
// of stretched Voronoi cells give the blocky "alligator" pattern of burnt wood. Each crack has its
// own heat, and some cells glow faintly through the char.
export function emberTex() {
  return canvasTex(512, 256, (g, w, h) => {
    const rnd = mulberry32(73), N = 70, px = [], py = [], heat = [];
    for (let i = 0; i < N; i++) { px.push(rnd() * w); py.push(rnd() * h); heat.push(rnd()); }
    const img = g.createImageData(w, h), SY = 0.45;               // cells are longer along the grain
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let d1 = 1e9, d2 = 1e9, i1 = 0;
      for (let i = 0; i < N; i++) {
        let dx = Math.abs(x - px[i]); if (dx > w / 2) dx = w - dx;  // wraps around the log
        const dy = (y - py[i]) * SY, d = dx * dx + dy * dy;
        if (d < d1) { d2 = d1; d1 = d; i1 = i; } else if (d < d2) d2 = d;
      }
      const edge = Math.sqrt(d2) - Math.sqrt(d1);                    // 0 on a crack
      const hk = heat[i1], crack = Math.max(0, 1 - edge / (1.2 + 2.2 * hk)), cell = 0.06 + 0.12 * hk * hk;
      const v = Math.min(1, crack * crack * (0.35 + 0.9 * hk) + cell * (0.5 + 0.5 * Math.sin(x * 0.07 + y * 0.03)));
      const o = (y * w + x) * 4;
      img.data[o] = 255 * v; img.data[o + 1] = 255 * v * (0.55 + 0.4 * v); img.data[o + 2] = 255 * v * v * 0.5; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
}
// End grain of seasoned split firewood (mapped on a disc): uneven growth rings, a darker heartwood,
// grey weathering, a bark ring, and radial drying checks that wander a little.
export function endGrainTex() {
  return canvasTex(256, 256, (g, w, h) => {
    const rnd = mulberry32(31), img = g.createImageData(w, h);
    const cx = 0.06, cy = -0.04;                                       // the pith is rarely dead centre
    const lobes = [0, 1, 2, 3].map(() => [rnd() * TAU, 0.02 + rnd() * 0.03]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (x + 0.5) / w * 2 - 1, dy = (y + 0.5) / h * 2 - 1, R = Math.hypot(dx, dy), a = Math.atan2(dy - cy, dx - cx);
      let r = Math.hypot(dx - cx, dy - cy);
      for (let i = 0; i < 4; i++) r += lobes[i][1] * Math.sin(a * (i + 2) + lobes[i][0]) * r;
      // rings: wide early wood, a thin dark late-wood line, spacing that varies year to year
      const yr = r * 34 + 1.6 * Math.sin(r * 9) + 0.7 * Math.sin(r * 23 + 1), f = yr - Math.floor(yr);
      const late = Math.pow(Math.max(0, f - 0.78) / 0.22, 1.5);
      const heart = clamp(1.2 - r * 1.9, 0, 1), grey = 0.5 + 0.5 * Math.sin(dx * 13 + Math.sin(dy * 9) * 2) * Math.sin(dy * 11 - dx * 4);
      const n = (rnd() - 0.5) * 0.07;
      let v = 0.66 - 0.2 * late - 0.12 * heart + n;
      let cr = 176 * v, cg = 134 * v, cb = 92 * v;
      // weathered grey on the outer sapwood
      const wz = clamp((R - 0.45) * 1.6, 0, 1) * (0.35 + 0.35 * grey);
      cr = cr * (1 - wz) + 122 * v * wz; cg = cg * (1 - wz) + 112 * v * wz; cb = cb * (1 - wz) + 100 * v * wz;
      if (R > 0.88) { const b = 0.35 + 0.15 * Math.sin(a * 37) * Math.sin(a * 11); cr = 92 * b; cg = 70 * b; cb = 54 * b; }   // bark ring
      const o = (y * w + x) * 4;
      img.data[o] = cr; img.data[o + 1] = cg; img.data[o + 2] = cb; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // drying checks: dark, jagged, widest at the bark
    for (let i = 0; i < 7; i++) {
      let a = rnd() * TAU, r = 0.12 + rnd() * 0.35;
      g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * r * w / 2, h / 2 + Math.sin(a) * r * h / 2);
      while (r < 0.9) { r += 0.06; a += (rnd() - 0.5) * 0.08; g.lineTo(w / 2 + Math.cos(a) * r * w / 2, h / 2 + Math.sin(a) * r * h / 2); }
      g.strokeStyle = 'rgba(38,24,14,0.85)'; g.lineWidth = 0.8 + rnd() * 1.6; g.stroke();
    }
  });
}

export function buildFire(root) {
  const F = R3.fire, ob = F.ob, fx = F.x, fz = F.front;
  const parts = (R3.fireFx = { sheets: [] });
  // charred logs: bark photo texture, very dark, glowing cracks hottest underneath
  const logMat = (parts.logMat = stdMat({ map: 'bark', tile: [1, 1], diffuse: [40, 34, 31], gloss: 0.12 }));
  logMat.emissiveMap = emberTex(); logMat.emissive = new pc.Color(1, 0.38, 0.1); logMat.emissiveVertexColor = true; logMat.emissiveIntensity = 2; logMat.update();
  const logs = new Geo();
  for (const [x, y, z, len, r, yaw, roll] of [[-0.02, 0.1, -0.17, 0.56, 0.05, 0.08, 0], [0.04, 0.17, -0.22, 0.5, 0.045, -0.12, 0.3], [-0.03, 0.22, -0.14, 0.44, 0.04, 0.2, -0.25], [0.12, 0.12, -0.09, 0.3, 0.032, 0.9, 0.1]]) {
    const ax = [Math.cos(yaw), Math.sin(roll) * 0.3, Math.sin(yaw)], c = [fx + x, ob + y, fz + z];
    // a slightly knobbly log: radius wobbles along its length
    const pts = []; for (let j = 0; j <= 8; j++) pts.push(V.add(c, V.mul(ax, (j / 8 - 0.5) * len)));
    const rr = mulberry32(Math.round(len * 1000));
    logs.add(gTube(pts, (t) => r * (0.92 + 0.12 * rr() - 0.08 * Math.pow(Math.abs(t - 0.5) * 2, 3)), 14, { caps: true, vScale: 2 }));
  }
  // heat per vertex: the undersides face the coals; the tops are just black char
  logs.tint((i) => { const ny = logs.n[i * 3 + 1], k = clamp(0.5 - ny * 0.5, 0, 1); const v = 255 * Math.pow(k, 2.4); return [v, v, v]; });
  meshEntity(toMesh(logs, { tangents: true }), logMat, root, { name: 'fire-logs' });

  // coal bed on the grate: lumps glowing by their own heat (vertex colour), hotter in the middle
  const coalMat = (parts.coalMat = stdMat({ diffuse: [22, 20, 19], gloss: 0.12, vcol: false }));
  coalMat.emissive = new pc.Color(1, 0.3, 0.06); coalMat.emissiveVertexColor = true; coalMat.emissiveIntensity = 1; coalMat.update();
  const coals = new Geo(), rnd = mulberry32(19);
  // heat of a coal vertex: most of a lump is black, its underside and cracks glow (and only near the middle)
  const lumpHeat = (lump, heat, seed) => lump.tint((i) => {
    const ny = lump.n[i * 3 + 1], crack = Math.pow(Math.abs(Math.sin(lump.p[i * 3] * 9 + seed) * Math.sin(lump.p[i * 3 + 2] * 7 - seed)), 3);
    const q = 255 * clamp(heat * (0.25 + 0.75 * clamp(0.4 - ny, 0, 1) + 0.6 * crack), 0, 1) ** 1.8; return [q, q, q];
  });
  for (let i = 0; i < 110; i++) {
    const u = rnd(), v = rnd(), x = fx + (u - 0.5) * 0.5, z = fz - 0.06 - v * 0.27, s = 0.011 + rnd() * 0.02;
    const centre = 1 - Math.min(1, Math.hypot((u - 0.5) * 2, (v - 0.55) * 2.2));
    const heat = clamp(centre * (0.3 + 0.9 * rnd()) - 0.05, 0, 1), seed = rnd() * 10;
    const lump = gSphere(7, 5, (phi, t) => 0.8 + 0.35 * Math.abs(Math.sin(phi * 2.3 + seed) * Math.sin(t * 5.1 + seed)));
    coals.add(lumpHeat(lump, heat, seed), M4.trs(x, ob + 0.055 + s * 0.4, z, rnd() * TAU, 0, 0, s, s * 0.62, s * 1.1));
  }
  // a few dying coals and ash lumps spilled onto the firebox floor in front of the grate
  for (let i = 0; i < 18; i++) {
    const x = fx + (rnd() - 0.5) * 0.56, z = fz - 0.02 - rnd() * 0.05, s = 0.007 + rnd() * 0.01, seed = rnd() * 10;
    coals.add(lumpHeat(gSphere(6, 4), rnd() * rnd() * 0.6, seed), M4.trs(x, ob + s * 0.4, z, rnd() * TAU, 0, 0, s, s * 0.6, s));
  }
  meshEntity(toMesh(coals), coalMat, root, { name: 'coals', shadows: false });

  // flame sheets along the logs: x offset, height, width, z offset, brightness
  const r = mulberry32(5);
  // All of them stand behind the front logs, so the logs show dark against the flames rising past them
  // (a sheet in front would wash a log out to a pale shape).
  for (const [dx, h, w, dz, k] of [[-0.14, 0.34, 0.2, -0.2, 1], [-0.02, 0.45, 0.27, -0.21, 1.1], [0.1, 0.38, 0.22, -0.19, 1], [0.21, 0.22, 0.14, -0.22, 0.8],
    [-0.24, 0.2, 0.13, -0.19, 0.75], [0.04, 0.26, 0.3, -0.17, 0.7], [-0.08, 0.31, 0.18, -0.25, 0.9], [0.15, 0.17, 0.12, -0.16, 0.6]]) {
    parts.sheets.push({ x: fx + dx, y: ob + 0.14, z: fz + dz, h, w, k, seed: r(), f: 1.5 + r() * 2 });
  }
  const T = PTEX.halo();
  parts.flames = new SpriteBatch('flames', T, true, null, 16, { fs: SH_FLAME_FS, key: 'flame' });
  parts.flames.mat.setParameter('uCandle', 0); parts.flames.mat.setParameter('uTime', 0);
  parts.candles = new SpriteBatch('candle-flames', T, true, null, 8, { fs: SH_FLAME_FS, key: 'flame' });
  parts.candles.mat.setParameter('uCandle', 1); parts.candles.mat.setParameter('uTime', 0);
}

// per frame: flames, candle flames, and how hot the logs and coals glow
export function updateFire(t, dark) {
  const P = R3.fireFx; if (!P) return;
  const on = state.room.fire, fl = sim.flicker;
  P.flames.mat.setParameter('uTime', t); P.candles.mat.setParameter('uTime', t);
  P.flames.begin();
  if (on) {
    const k = (1.7 + 0.5 * dark) * fl;
    for (const s of P.sheets) {
      const h = s.h * (0.86 + 0.14 * Math.sin(t * s.f + s.seed * 9) * Math.sin(t * s.f * 0.37 + 2));
      P.flames.push(s.x, s.y + h * 0.5, s.z, h, s.w / h, 1, 0, 0, k * s.k, k * s.k, k * s.k, s.seed);
    }
  }
  P.flames.end();
  P.candles.begin();
  R3.candles.forEach((c, i) => P.candles.push(c[0], c[1] - 0.004, c[2] + 0.002, 0.034, 0.5, 1, 0, 0, 2.6, 2.6, 2.6, (i * 0.27) % 1));
  P.candles.end();
  const glow = on ? fl : 0;
  P.logMat.emissiveIntensity = 2.2 * glow; P.logMat.update();
  P.coalMat.emissiveIntensity = (2.6 + 0.7 * Math.sin(t * 1.7) * Math.sin(t * 0.63)) * glow; P.coalMat.update();
}
