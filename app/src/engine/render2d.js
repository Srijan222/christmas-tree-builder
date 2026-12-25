import { BULBS, CAM_D, GARLAND_COLORS, ORN_COLORS, ORN_R, ornSpec, SKIRT_COLORS, TAU, TILT, TOPPER_COLORS, TREE_R, TREE_STYLES, TRUNK_H, clamp, coneR, garland, hexToRgb, hslToRgb, lerp, lights, mixC, mulC, mulberry32, presents, rgba, smoothstep, state, tree } from './core.js';
import { FROND, N_ANG, N_SH, OBR, OH, OW, beadSprite, ornamentSprite, sprites, topperSprite } from './sprites2d.js';
import { drag } from './view.js';

/* =====================================================================
   Simulation state shared by all views
   ===================================================================== */
export const sim = {
  t: 0, theta: 0.35, omega: 0, roomLight: 1, hover: -1, hoverValid: false,
  fire: [], embers: [], snow: [], fireSpawn: 0, flicker: 1,
  drops: new Map(), // slotId -> time placed (for the drop-in animation)
  sel: -1, moving: false, // the selected ornament's slot index, and whether it is being moved
  interactUntil: 0, pointerOverTree: false,
};
(function initSim() {
  const rnd = mulberry32(9);
  for (let i = 0; i < 260; i++) sim.snow.push({ x: rnd(), y: rnd(), v: 0.05 + rnd() * 0.1, r: 0.5 + rnd() * rnd() * 2.6, p: rnd() * TAU });
})();

export function updateSim(dt) {
  sim.t += dt;
  const target = state.room.lightsOn ? 1 : 0;
  sim.roomLight += (target - sim.roomLight) * (1 - Math.exp(-dt * 2.6));
  if (Math.abs(target - sim.roomLight) < 0.001) sim.roomLight = target;

  // rotation: inertia + auto spin
  const now = performance.now();
  const autoSpin = state.room.spin && !drag.active && now > sim.interactUntil && !sim.pointerOverTree;
  if (!drag.active) {
    sim.theta += sim.omega * dt;
    sim.omega *= Math.exp(-dt * 2.2);
    if (Math.abs(sim.omega) < 0.002) sim.omega = 0;
  }
  if (autoSpin) sim.theta += state.room.spinSpeed * dt;

  // fire particles in firebox-normalised coordinates
  sim.flicker = 0.84 + 0.1 * Math.sin(sim.t * 11.3) * Math.sin(sim.t * 4.1 + 1) + 0.06 * Math.sin(sim.t * 23.7);
  if (state.room.fire) {
    sim.fireSpawn += dt * 62;
    while (sim.fireSpawn > 1) {
      sim.fireSpawn -= 1;
      const u = 0.3 + Math.random() * 0.4;
      const centre = 1 - Math.abs(u - 0.5) * 2;
      sim.fire.push({ u, v: 0, vu: (Math.random() - 0.5) * 0.05, vv: 0.45 + Math.random() * 0.5 * (0.5 + centre),
        life: 0, max: 0.45 + Math.random() * 0.55 * (0.4 + centre), size: 0.16 + Math.random() * 0.14, seed: Math.random() * 10 });
    }
    if (Math.random() < dt * 5) sim.embers.push({ u: 0.3 + Math.random() * 0.4, v: 0.05, vu: (Math.random() - 0.5) * 0.15, vv: 0.5 + Math.random() * 0.6, life: 0, max: 1 + Math.random() * 1.2 });
  }
  for (const p of sim.fire) {
    p.life += dt;
    p.u += (p.vu + Math.sin(sim.t * 7 + p.seed) * 0.06) * dt;
    p.v += p.vv * dt;
    p.u += (0.5 - p.u) * dt * 0.8;
  }
  sim.fire = sim.fire.filter((p) => p.life < p.max);
  for (const e of sim.embers) { e.life += dt; e.u += e.vu * dt + Math.sin(sim.t * 3 + e.max * 9) * 0.02 * dt; e.v += e.vv * dt; }
  sim.embers = sim.embers.filter((e) => e.life < e.max && e.v < 1.4);

  for (const f of sim.snow) { f.y += f.v * dt; if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); } }
}

/* =====================================================================
   Twinkle
   ===================================================================== */
export function lightIntensity(i, t) {
  const L = state.lights, sp = L.speed;
  const ph = lights.ph[i], ord = lights.ord[i];
  switch (L.mode) {
    case 'steady': return 1;
    case 'twinkle': { const v = Math.sin(t * sp * (1.2 + ph * 2.2) + ph * 50); return 0.38 + 0.62 * (0.5 + 0.5 * v) ** 1.6; }
    case 'breathe': return 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(t * sp * 1.3));
    case 'chase': { const v = 0.5 + 0.5 * Math.sin(ord * 0.5 - t * sp * 6); return 0.1 + 0.9 * v * v * v; }
    case 'sparkle': { const f = (t * sp * 0.55 + ph * 13.7) % 1; return 0.5 + 1.0 * Math.exp(-f * 26); }
    case 'cascade': { const v = 0.5 + 0.5 * Math.sin(lights.y[i] * 15 + t * sp * 3.4); return 0.1 + 0.9 * v ** 4; }
    case 'alternate': { const v = 0.5 + 0.5 * Math.sin(Math.PI * t * sp * 1.5 + (ord % 2) * Math.PI); return 0.1 + 0.9 * clamp(v * 1.7 - 0.35, 0, 1); }
    case 'cycle': { const f = (t * sp * 0.7 + ord * 0.04) % 1; return 0.4 + 0.6 * smoothstep(0, 0.18, f); }
  }
  return 1;
}
export function lightColorIndex(i, t) {
  const nC = lights.colors.length;
  if (state.lights.mode !== 'cycle' || nC < 2) return lights.ci[i];
  const step = Math.floor(t * state.lights.speed * 0.7 + lights.ord[i] * 0.04);
  const jump = state.lights.palette === 'rainbow' ? 5 : 1;
  return (lights.ci[i] + step * jump) % nC;
}

/* =====================================================================
   Per-frame buffers
   ===================================================================== */
export const NB = 72, ZMIN = -0.85, ZMAX = 0.85;
export const buckets = Array.from({ length: NB }, () => []);
export const buf = { tsx: null, tsy: null, tss: null, tsr: null, tsc: null, lsx: null, lsy: null, lp: null, lzr: null, li: null, lc: null };
export function ensureBuffers() {
  const n = tree.nTufts;
  if (!buf.tsx || buf.tsx.length < n) {
    buf.tsx = new Float32Array(n); buf.tsy = new Float32Array(n); buf.tss = new Float32Array(n);
    buf.tsr = new Uint8Array(n); buf.tsc = new Uint8Array(n);
  }
  if (!buf.lsx || buf.lsx.length < 900) {
    buf.lsx = new Float32Array(900); buf.lsy = new Float32Array(900); buf.lp = new Float32Array(900);
    buf.lzr = new Float32Array(900); buf.li = new Float32Array(900); buf.lc = new Uint16Array(900);
  }
}
export const bucketOf = (zr) => clamp(Math.floor(((zr - ZMIN) / (ZMAX - ZMIN)) * NB), 0, NB - 1);

/* Projection helpers bound per frame */
export let P = { c: 1, s: 0, cx: 0, cy: 0, S: 1 };
export const HEIGHT_SCALE = { '6': 0.84, '7.5': 1, '9': 1.1 };
export function setTreeProjection(L) {
  const hs = HEIGHT_SCALE[state.tree.height] || 1;
  const S = L.S * hs;
  P = { c: Math.cos(sim.theta), s: Math.sin(sim.theta), cx: L.cx, cy: L.baseY - (0.5 + TRUNK_H) * S, S };
}
export function zoomFocus(L) { return [L.cx, L.baseY - L.S * 0.62]; }
export function unzoom(L, x, y) {
  const z = sim.zoom || 1; if (z === 1) return [x, y];
  const f = zoomFocus(L); return [f[0] + (x - f[0]) / z, f[1] + (y - f[1]) / z];
}
export function proj(x, y, z, out) {
  const xr = x * P.c + z * P.s, zr = -x * P.s + z * P.c;
  const p = CAM_D / (CAM_D - zr);
  out[0] = P.cx + xr * P.S * p;
  out[1] = P.cy - (y - 0.5) * P.S * p + zr * P.S * TILT * p;
  out[2] = p; out[3] = zr;
  return out;
}
export function projCam(x, y, z, out) { // camera space (no tree rotation)
  const p = CAM_D / (CAM_D - z);
  out[0] = P.cx + x * P.S * p;
  out[1] = P.cy - (y - 0.5) * P.S * p + z * P.S * TILT * p;
  out[2] = p; out[3] = z;
  return out;
}
export const tmp = [0, 0, 0, 0], tmp2 = [0, 0, 0, 0];

/* =====================================================================
   Main render
   ===================================================================== */
export function renderView(v, ctx, opts = {}) {
  const { W, H, L } = v;
  const t = sim.t;
  const rl = sim.roomLight;
  const dark = 1 - rl;
  const bright = state.lights.brightness;
  ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  setTreeProjection(L);
  const S = P.S;
  const z = opts.export ? 1 : (sim.zoom || 1);
  if (z !== 1) { const f = zoomFocus(L); ctx.translate(f[0], f[1]); ctx.scale(z, z); ctx.translate(-f[0], -f[1]); }

  /* ---------- room ---------- */
  ctx.drawImage(v.bg, 0, 0, W, H);
  drawCandles(ctx, v, dark);
  drawWindowSnow(ctx, v);

  /* ---------- lighting (multiply lightmap) ---------- */
  const lightAmount = Math.sqrt(lights.n / 800) * bright;
  {
    const lc = v.light, lg = lc.getContext('2d'), k = v.lightScale;
    lg.setTransform(1, 0, 0, 1, 0, 0);
    lg.globalCompositeOperation = 'source-over';
    const amb = mixC([18, 18, 32], [222, 210, 192], rl * rl);
    lg.fillStyle = rgba(amb); lg.fillRect(0, 0, lc.width, lc.height);
    lg.globalCompositeOperation = 'lighter';
    if (state.room.fire) {
      const B = L.firebox, fxc = (B.x + B.w / 2) * k, fyc = (B.y + B.h * 0.8) * k;
      const rad = S * 1.25 * k;
      const gr = lg.createRadialGradient(fxc, fyc, 0, fxc, fyc, rad);
      const fc = mulC([255, 150, 60], sim.flicker * (0.22 + 0.62 * dark));
      gr.addColorStop(0, rgba(fc, 1)); gr.addColorStop(0.35, rgba(fc, 0.45)); gr.addColorStop(1, rgba(fc, 0));
      lg.fillStyle = gr; lg.fillRect(0, 0, lc.width, lc.height);
    }
    if (lights.n > 0) {
      const tc = mulC(lights.avg, (0.12 + 0.55 * dark) * lightAmount);
      const tx = L.cx * k, ty = (L.cy + S * 0.1) * k;
      let gr = lg.createRadialGradient(tx, ty, 0, tx, ty, S * 1.1 * k);
      gr.addColorStop(0, rgba(tc, 1)); gr.addColorStop(0.45, rgba(tc, 0.4)); gr.addColorStop(1, rgba(tc, 0));
      lg.fillStyle = gr; lg.fillRect(0, 0, lc.width, lc.height);
      // floor pool
      lg.save(); lg.translate(L.cx * k, L.baseY * k); lg.scale(1, 0.28);
      gr = lg.createRadialGradient(0, 0, 0, 0, 0, S * 1.2 * k);
      gr.addColorStop(0, rgba(tc, 0.9)); gr.addColorStop(1, rgba(tc, 0));
      lg.fillStyle = gr; lg.fillRect(-S * 1.3 * k, -S * 1.3 * k, S * 2.6 * k, S * 2.6 * k);
      lg.restore();
    }
    // moonlight through the window
    const Wn = L.win;
    const mc = mulC([120, 150, 220], dark * 0.9);
    lg.fillStyle = rgba(mc, 1); lg.fillRect(Wn.x * k, Wn.y * k, Wn.w * k, Wn.h * k);
    const gr2 = lg.createRadialGradient((Wn.x + Wn.w / 2) * k, (Wn.y + Wn.h) * k, 0, (Wn.x + Wn.w / 2) * k, (Wn.y + Wn.h) * k, Wn.w * 1.4 * k);
    gr2.addColorStop(0, rgba(mulC(mc, 0.5), 1)); gr2.addColorStop(1, rgba(mc, 0));
    lg.fillStyle = gr2; lg.fillRect(0, 0, lc.width, lc.height);

    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(lc, 0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }

  /* ---------- fire ---------- */
  drawFire(ctx, v, dark);

  /* ---------- base under the tree ---------- */
  drawBase(ctx, v, rl);

  /* ---------- depth-sorted tree ---------- */
  ensureBuffers();
  for (let b = 0; b < NB; b++) buckets[b].length = 0;
  const T = tree.tufts, nT = tree.nTufts;
  const c = P.c, s = P.s, cx = P.cx, cy = P.cy;
  const baseShade = lerp(0.45, 4.7, rl);
  const depthK = lerp(1.5, 2.8, rl);
  const litK = dark * 1.7 * bright;
  const varK = lerp(1.0, 1.4, rl);
  for (let i = 0; i < nT; i++) {
    const x = T.x[i], y = T.y[i], z = T.z[i];
    const xr = x * c + z * s, zr = -x * s + z * c;
    const p = CAM_D / (CAM_D - zr);
    buf.tsx[i] = cx + xr * S * p;
    buf.tsy[i] = cy - (y - 0.5) * S * p + zr * S * TILT * p;
    const dxr = T.dx[i] * c + T.dz[i] * s, dzr = -T.dx[i] * s + T.dz[i] * c;
    const ex = dxr, ey = -T.dy[i] + dzr * TILT;
    const ang = Math.atan2(ey, ex) + T.rot[i];
    let ai = Math.round((ang / TAU) * N_ANG) % N_ANG; if (ai < 0) ai += N_ANG;
    const fore = Math.min(1, Math.sqrt(ex * ex + ey * ey));
    buf.tss[i] = T.size[i] * S * p * (0.62 + 0.38 * fore);
    const lvl = baseShade + (zr / TREE_R) * depthK + T.sh[i] * varK + T.lit[i] * litK;
    const si = lvl < 0 ? 0 : lvl > N_SH - 1 ? N_SH - 1 : Math.round(lvl);
    buf.tsr[i] = T.varI[i] * N_SH + si;
    buf.tsc[i] = ai;
    buckets[bucketOf(zr)].push(i);
  }
  // trunk
  buckets[bucketOf(0)].push(5 << 20);
  // lights
  const nL = lights.n;
  for (let i = 0; i < nL; i++) {
    proj(lights.x[i], lights.y[i], lights.z[i], tmp);
    buf.lsx[i] = tmp[0]; buf.lsy[i] = tmp[1]; buf.lp[i] = tmp[2]; buf.lzr[i] = tmp[3];
    buf.li[i] = lightIntensity(i, t);
    buf.lc[i] = lightColorIndex(i, t);
    buckets[bucketOf(tmp[3])].push((1 << 20) | i);
  }
  // garland
  const gType = state.garland.type;
  const gp = garland.pts;
  let gsx = null, gsy = null, gpp = null, gzr = null;
  if (gType === 'tinsel' || gType === 'ribbon') {
    const n = gp.length;
    gsx = new Float32Array(n); gsy = new Float32Array(n); gpp = new Float32Array(n); gzr = new Float32Array(n);
    for (let j = 0; j < n; j++) { proj(gp[j][0], gp[j][1], gp[j][2], tmp); gsx[j] = tmp[0]; gsy[j] = tmp[1]; gpp[j] = tmp[2]; gzr[j] = tmp[3]; }
    for (let j = 0; j < n - 1; j++) buckets[bucketOf((gzr[j] + gzr[j + 1]) / 2 + 0.01)].push((2 << 20) | j);
  } else if (gType === 'beads') {
    const n = garland.beads.length;
    gsx = new Float32Array(n); gsy = new Float32Array(n); gpp = new Float32Array(n); gzr = new Float32Array(n);
    for (let j = 0; j < n; j++) { const q = garland.beads[j]; proj(q[0], q[1], q[2], tmp); gsx[j] = tmp[0]; gsy[j] = tmp[1]; gpp[j] = tmp[2]; gzr[j] = tmp[3]; buckets[bucketOf(tmp[3] + 0.01)].push((2 << 20) | j); }
  }
  // ornaments
  const orns = placedList();
  const osx = new Float32Array(orns.length), osy = new Float32Array(orns.length), op = new Float32Array(orns.length), ozr = new Float32Array(orns.length);
  for (let k = 0; k < orns.length; k++) {
    const sl = tree.slots[orns[k].si];
    proj(sl.x, sl.y, sl.z, tmp);
    osx[k] = tmp[0]; osy[k] = tmp[1]; op[k] = tmp[2]; ozr[k] = tmp[3];
    buckets[bucketOf(tmp[3] + 0.02)].push((3 << 20) | k);
  }
  // presents
  const nP = clamp(state.base.presents | 0, 0, presents.length);
  for (let k = 0; k < nP; k++) buckets[bucketOf(presents[k].z)].push((4 << 20) | k);

  // tree core: darker inner volume so the wall never shows through the middle
  drawTreeCore(ctx, rl);

  const atlas = sprites.atlas;
  const bulb = BULBS[state.lights.bulb] || BULBS.mini;
  const offAlpha = lerp(0.1, 0.55, rl);
  const gColor = state.garland.color === 'rainbow' ? null : hexToRgb(GARLAND_COLORS[state.garland.color] || '#ffc83a');
  const gShade = lerp(0.62, 1, rl);
  for (let b = 0; b < NB; b++) {
    const list = buckets[b];
    for (let q = 0; q < list.length; q++) {
      const code = list[q];
      const type = code >> 20, i = code & 0xfffff;
      if (type === 0) {
        const sz = buf.tss[i];
        ctx.drawImage(atlas, buf.tsc[i] * FROND, buf.tsr[i] * FROND, FROND, FROND, buf.tsx[i] - sz / 2, buf.tsy[i] - sz / 2, sz, sz);
      } else if (type === 1) {
        const I = buf.li[i], p = buf.lp[i];
        const spr = sprites.light[buf.lc[i]] || sprites.light[0];
        if (!spr) continue;
        const a = clamp(Math.max(I, offAlpha), 0, 1);
        ctx.globalAlpha = a;
        if (state.lights.bulb === 'c9') {
          const h = bulb.core * S * p * 2.6, w = h * (40 / 60);
          ctx.drawImage(spr.c9, buf.lsx[i] - w / 2, buf.lsy[i] - h * 0.62, w, h);
        } else {
          const sz = bulb.core * S * p * 2;
          ctx.drawImage(spr.core, buf.lsx[i] - sz / 2, buf.lsy[i] - sz / 2, sz, sz);
        }
        ctx.globalAlpha = 1;
      } else if (type === 2) {
        drawGarlandPiece(ctx, gType, i, gsx, gsy, gpp, gzr, gColor, gShade, S, t);
      } else if (type === 3) {
        drawOrnamentAt(ctx, orns[i], osx[i], osy[i], op[i], ozr[i], rl, S, t, 1);
      } else if (type === 4) {
        drawPresent(ctx, presents[i], rl);
      } else if (type === 5) {
        drawTrunk(ctx, rl);
      }
    }
  }

  /* ---------- topper ---------- */
  const tp = state.topper;
  let topX = 0, topY = 0;
  proj(0, 1.0, 0, tmp); topX = tmp[0]; topY = tmp[1];
  if (tp.type !== 'none') {
    const spr = topperSprite(tp.type, TOPPER_COLORS[tp.color] || '#ffc83a');
    const size = S * (tp.type === 'angel' ? 0.21 : tp.type === 'bow' ? 0.19 : 0.18);
    const bob = Math.sin(t * 1.4) * S * 0.002;
    const ty = topY - size * (tp.type === 'angel' ? 0.38 : 0.32) + bob;
    ctx.drawImage(spr.dark, topX - size / 2, ty - size / 2, size, size);
    ctx.globalAlpha = clamp(rl + (tp.glow ? 0.55 : 0) * dark, 0, 1);
    ctx.drawImage(spr.lit, topX - size / 2, ty - size / 2, size, size);
    ctx.globalAlpha = 1;
    topY = ty;
  }

  /* ---------- glow pass (additive) ---------- */
  ctx.globalCompositeOperation = 'lighter';
  if (nL > 0) {
    // ambient tree glow
    const ga = dark * 0.09 * lightAmount;
    if (ga > 0.01) {
      const gr = ctx.createRadialGradient(cx, cy + S * 0.05, S * 0.05, cx, cy + S * 0.05, S * 0.78);
      gr.addColorStop(0, rgba(lights.avg, ga)); gr.addColorStop(0.6, rgba(lights.avg, ga * 0.35)); gr.addColorStop(1, rgba(lights.avg, 0));
      ctx.fillStyle = gr; ctx.fillRect(cx - S, cy - S, S * 2, S * 2);
    }
    const densK = clamp(Math.sqrt(260 / Math.max(1, nL)), 0.42, 1);
    const haloK = lerp(0.62, 0.36, rl) * bright * densK;
    const haloS = bulb.halo * S * lerp(0.95, 0.6, rl) * Math.sqrt(bright) * (0.65 + 0.35 * densK);
    for (let i = 0; i < nL; i++) {
      const I = buf.li[i];
      if (I < 0.05) continue;
      const zr = buf.lzr[i];
      const atten = clamp(0.38 + ((zr + TREE_R) / (2 * TREE_R)) * 0.72, 0.3, 1.1);
      const a = clamp(I * atten * haloK, 0, 1);
      if (a < 0.02) continue;
      const spr = sprites.light[buf.lc[i]] || sprites.light[0];
      const sz = haloS * buf.lp[i] * (0.7 + 0.35 * Math.min(I, 1.3));
      ctx.globalAlpha = a;
      ctx.drawImage(spr.halo, buf.lsx[i] - sz / 2, buf.lsy[i] - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
  }
  // ornament glints
  for (let k = 0; k < orns.length; k++) {
    const o = orns[k];
    if (o.t === 'snowflake' || o.t === 'candy' || ozr[k] < -0.05) continue;
    const tw = 0.5 + 0.5 * Math.sin(t * 2.2 + tree.slots[o.si].phase * 3);
    const a = tw * tw * (0.35 + 0.65 * dark) * (o.t === 'glitter' ? 1.2 : 0.8);
    if (a < 0.04) continue;
    const r = ORN_R * o.s * S * op[k];
    const sz = r * (1.4 + dark * 1.2);
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.drawImage(sprites.glint, osx[k] - r * 0.38 - sz / 2, osy[k] + r * 0.62 - sz / 2, sz, sz);
  }
  ctx.globalAlpha = 1;
  // tinsel sparkles
  if (gType === 'tinsel' && gsx) {
    for (let j = 0; j < gsx.length; j += 3) {
      if (gzr[j] < -0.1) continue;
      const f = Math.sin(t * 3.1 + j * 1.7) * Math.sin(t * 1.3 + j * 0.37);
      if (f < 0.55) continue;
      const sz = 0.03 * S * gpp[j] * (0.6 + dark * 0.8);
      ctx.globalAlpha = clamp((f - 0.55) * 2.2, 0, 1);
      ctx.drawImage(sprites.glint, gsx[j] - sz / 2, gsy[j] - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
  }
  // topper glow and rays
  if (tp.type !== 'none' && tp.glow) {
    const col = hexToRgb(TOPPER_COLORS[tp.color] || '#ffc83a');
    const gcol = mixC(col, [255, 240, 200], 0.4);
    const pulse = 0.85 + 0.15 * Math.sin(t * 2.1);
    const gr = ctx.createRadialGradient(topX, topY, 0, topX, topY, S * 0.3);
    const ga = (0.25 + 0.55 * dark) * pulse;
    gr.addColorStop(0, rgba(gcol, ga)); gr.addColorStop(0.3, rgba(gcol, ga * 0.4)); gr.addColorStop(1, rgba(gcol, 0));
    ctx.fillStyle = gr; ctx.fillRect(topX - S * 0.3, topY - S * 0.3, S * 0.6, S * 0.6);
    if (tp.type === 'star' || tp.type === 'north' || tp.type === 'snowflake') {
      ctx.save(); ctx.translate(topX, topY);
      const nr = 12;
      for (let k = 0; k < nr; k++) {
        ctx.save();
        ctx.rotate(t * 0.15 + (k / nr) * TAU);
        const len = S * (0.16 + 0.1 * (0.5 + 0.5 * Math.sin(t * 1.7 + k * 2.3))) * (0.6 + dark * 0.6);
        ctx.globalAlpha = (0.12 + 0.35 * dark) * pulse;
        ctx.drawImage(sprites.ray, 0, -len * 0.045, len, len * 0.09);
        ctx.restore();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }
  ctx.globalCompositeOperation = 'source-over';

  /* ---------- the selected ornament ---------- */
  if (!opts.export && sim.sel >= 0 && tree.slots[sim.sel]) {
    const sl = tree.slots[sim.sel], o = (state.placed || {})[sl.id];
    proj(sl.x, sl.y, sl.z, tmp);
    if (o && tmp[3] > -0.06) {
      const r = ORN_R * o.s * S * tmp[2];
      ctx.save(); ctx.strokeStyle = 'rgba(255,214,130,0.95)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(tmp[0], tmp[1] + r * 1.4, r * 1.75, 0, TAU); ctx.stroke(); ctx.restore();
    }
  }

  /* ---------- hover ghost ---------- */
  if (!opts.export && sim.hover >= 0 && sim.hoverValid) {
    const sl = tree.slots[sim.hover];
    proj(sl.x, sl.y, sl.z, tmp);
    const r = ORN_R * state.orn.size * S * tmp[2];
    ctx.save();
    ctx.strokeStyle = state.orn.tool === 'erase' ? 'rgba(255,90,110,0.95)' : 'rgba(255,230,150,0.95)';
    ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.arc(tmp[0], tmp[1] + r * 1.3, r * 1.6, 0, TAU); ctx.stroke();
    ctx.restore();
    // a ghost of the ornament that a click would hang (a click on a hung one selects it instead)
    if (state.orn.tool === 'hang' && !(state.placed || {})[sl.id]) {
      const ghost = { si: sim.hover, t: state.orn.type, c: currentOrnColor(true), s: state.orn.size, f: state.orn.finish, ghost: true };
      drawOrnamentAt(ctx, ghost, tmp[0], tmp[1], tmp[2], tmp[3], rl, S, t, 0.6);
    }
  }

  /* ---------- vignette ---------- */
  ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
  if (v.vignette) {
    ctx.globalAlpha = 0.55 + 0.45 * dark;
    ctx.drawImage(v.vignette, 0, 0, W, H);
    ctx.globalAlpha = 1;
  }
}

/* =====================================================================
   Pieces
   ===================================================================== */
export function drawWindowSnow(ctx, v) {
  const Wn = v.L.win;
  if (!state.room.snow || Wn.h < 60) return;
  ctx.save();
  ctx.beginPath(); ctx.rect(Wn.x, Wn.y, Wn.w, Wn.h); ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  const k = Wn.w / 220;
  for (const f of sim.snow) {
    const x = Wn.x + (((f.x + Math.sin(sim.t * 0.7 + f.p) * 0.03) % 1 + 1) % 1) * Wn.w;
    const y = Wn.y + f.y * Wn.h;
    const r = f.r * k + 0.4;
    ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU);
  }
  ctx.fill();
  ctx.restore();
}

export function drawCandles(ctx, v, dark) {
  if (!v.candles) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < v.candles.length; i++) {
    const c = v.candles[i];
    const fl = 0.85 + 0.15 * Math.sin(sim.t * (9 + i) + i * 2) * Math.sin(sim.t * 3.3 + i);
    const s = c.s;
    const gr = ctx.createRadialGradient(c.x, c.y - s * 0.01, 0, c.x, c.y - s * 0.01, s * (0.07 + dark * 0.09));
    gr.addColorStop(0, `rgba(255,200,120,${(0.35 + dark * 0.35) * fl})`); gr.addColorStop(1, 'rgba(255,170,80,0)');
    ctx.fillStyle = gr; ctx.fillRect(c.x - s * 0.2, c.y - s * 0.2, s * 0.4, s * 0.4);
    ctx.fillStyle = `rgba(255,236,170,${0.95 * fl})`;
    ctx.beginPath(); ctx.ellipse(c.x + Math.sin(sim.t * 5 + i) * s * 0.0015, c.y - s * 0.012, s * 0.0045, s * 0.013 * fl, 0, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

export function drawFire(ctx, v, dark) {
  if (!state.room.fire) return;
  const B = v.L.firebox;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(B.x, B.y + B.h); ctx.lineTo(B.x, B.y + B.h * 0.12);
  ctx.quadraticCurveTo(B.x + B.w / 2, B.y - B.h * 0.1, B.x + B.w, B.y + B.h * 0.12);
  ctx.lineTo(B.x + B.w, B.y + B.h); ctx.closePath(); ctx.clip();
  ctx.globalCompositeOperation = 'lighter';
  // ember bed
  const eb = ctx.createRadialGradient(B.x + B.w / 2, B.logTop + B.h * 0.06, 0, B.x + B.w / 2, B.logTop + B.h * 0.06, B.w * 0.45);
  eb.addColorStop(0, `rgba(255,140,40,${0.55 * sim.flicker})`); eb.addColorStop(1, 'rgba(255,60,0,0)');
  ctx.fillStyle = eb; ctx.fillRect(B.x, B.y, B.w, B.h);
  const fh = B.h * 0.95;
  for (const p of sim.fire) {
    const age = p.life / p.max;
    const spr = sprites.flame[age < 0.3 ? 0 : age < 0.65 ? 1 : 2];
    const sz = p.size * B.w * (1 - age * 0.6) * 0.46;
    const x = B.x + p.u * B.w, y = B.logTop - p.v * fh * 0.5;
    ctx.globalAlpha = clamp((1 - age) * 0.5 * (age < 0.12 ? age / 0.12 : 1), 0, 1);
    ctx.drawImage(spr, x - sz / 2, y - sz * 1.6, sz, sz * 2);
  }
  for (const e of sim.embers) {
    const a = 1 - e.life / e.max;
    const x = B.x + e.u * B.w, y = B.logTop - e.v * fh * 0.6;
    const sz = Math.max(2, B.w * 0.025);
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.drawImage(sprites.ember, x - sz / 2, y - sz / 2, sz, sz);
  }
  ctx.restore();
  ctx.globalAlpha = 1;
  // glow spilling out of the firebox
  ctx.globalCompositeOperation = 'lighter';
  const gx = B.x + B.w / 2, gy = B.y + B.h * 0.75;
  const gr = ctx.createRadialGradient(gx, gy, 0, gx, gy, B.w * (0.9 + dark * 0.9));
  const a = (0.12 + 0.3 * dark) * sim.flicker;
  gr.addColorStop(0, `rgba(255,150,60,${a})`); gr.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = gr; ctx.fillRect(gx - B.w * 2, gy - B.w * 2, B.w * 4, B.w * 4);
  ctx.globalCompositeOperation = 'source-over';
}

export function drawTreeCore(ctx, rl) {
  const st = TREE_STYLES[state.tree.style] || TREE_STYLES.fir;
  const col = mulC(st.dark, lerp(0.35, 0.95, rl));
  ctx.fillStyle = rgba(col, 0.96);
  ctx.beginPath();
  const n = 24;
  for (let k = 0; k <= n; k++) {
    const y = 0.84 - (k / n) * 0.8;
    const r = coneR(y) * 0.74 * smoothstep(0.84, 0.7, y);
    projCamX(tmp, -r, y);
    k ? ctx.lineTo(tmp[0], tmp[1]) : ctx.moveTo(tmp[0], tmp[1]);
  }
  for (let k = n; k >= 0; k--) {
    const y = 0.84 - (k / n) * 0.8;
    const r = coneR(y) * 0.74 * smoothstep(0.84, 0.7, y);
    projCamX(tmp, r, y);
    ctx.lineTo(tmp[0], tmp[1]);
  }
  ctx.closePath(); ctx.fill();
}
export function projCamX(out, x, y) { // silhouette point in camera space at z = 0
  out[0] = P.cx + x * P.S; out[1] = P.cy - (y - 0.5) * P.S; return out;
}

export function drawTrunk(ctx, rl) {
  projCam(0, -TRUNK_H, 0, tmp); projCam(0, 0.3, 0, tmp2);
  const w0 = 0.042 * P.S, w1 = 0.022 * P.S;
  const gr = ctx.createLinearGradient(tmp[0] - w0, 0, tmp[0] + w0, 0);
  const k = lerp(0.3, 1, rl);
  gr.addColorStop(0, rgba(mulC([60, 36, 20], k))); gr.addColorStop(0.45, rgba(mulC([120, 78, 44], k))); gr.addColorStop(1, rgba(mulC([46, 28, 16], k)));
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.moveTo(tmp[0] - w0, tmp[1]); ctx.lineTo(tmp[0] + w0, tmp[1]);
  ctx.lineTo(tmp2[0] + w1, tmp2[1]); ctx.lineTo(tmp2[0] - w1, tmp2[1]); ctx.closePath(); ctx.fill();
}

export function drawGarlandPiece(ctx, gType, j, gsx, gsy, gpp, gzr, gColor, gShade, S, t) {
  const depth = clamp(0.62 + gzr[j] / TREE_R * 0.38, 0.3, 1.05);
  let col = gColor || hslToRgb((j * 2.2) % 360, 1, 0.58);
  if (gType === 'beads') {
    const spr = beadSprite(mulC(col, gShade * depth).map(Math.round));
    const sz = 0.027 * S * gpp[j];
    ctx.drawImage(spr, gsx[j] - sz / 2, gsy[j] - sz / 2, sz, sz);
    return;
  }
  const x0 = gsx[j], y0 = gsy[j], x1 = gsx[j + 1], y1 = gsy[j + 1];
  if (gType === 'tinsel') {
    const w = 0.02 * S * gpp[j];
    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba(mulC(col, gShade * depth * 0.62)); ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    const sh = 0.75 + 0.35 * Math.sin(j * 1.9 + t * 2.5);
    ctx.strokeStyle = rgba(mulC(mixC(col, [255, 255, 255], 0.35), gShade * depth * sh)); ctx.lineWidth = w * 0.45;
    ctx.beginPath(); ctx.moveTo(x0, y0 - w * 0.18); ctx.lineTo(x1, y1 - w * 0.18); ctx.stroke();
    // fuzzy strands
    ctx.lineWidth = Math.max(1, w * 0.12);
    ctx.strokeStyle = rgba(mulC(mixC(col, [255, 255, 255], 0.5), gShade * depth), 0.9);
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const a = (j * 7.3 + k * 2.1) % TAU;
      const mx = lerp(x0, x1, k / 3), my = lerp(y0, y1, k / 3);
      ctx.moveTo(mx, my); ctx.lineTo(mx + Math.cos(a) * w * 0.7, my + Math.sin(a) * w * 0.7);
    }
    ctx.stroke();
  } else {
    // ribbon: a twisting band
    const w = 0.03 * S * gpp[j];
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const twist = 0.55 + 0.45 * Math.sin(j * 0.32);
    const hw = (w / 2) * (0.45 + 0.55 * twist);
    ctx.fillStyle = rgba(mulC(col, gShade * depth * (0.55 + 0.55 * twist)));
    ctx.beginPath();
    ctx.moveTo(x0 + nx * hw, y0 + ny * hw); ctx.lineTo(x1 + nx * hw, y1 + ny * hw);
    ctx.lineTo(x1 - nx * hw, y1 - ny * hw); ctx.lineTo(x0 - nx * hw, y0 - ny * hw); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = rgba(mulC(mixC(col, [255, 240, 200], 0.6), gShade * depth), 0.8); ctx.lineWidth = Math.max(0.8, w * 0.07);
    ctx.beginPath(); ctx.moveTo(x0 + nx * hw, y0 + ny * hw); ctx.lineTo(x1 + nx * hw, y1 + ny * hw); ctx.stroke();
  }
}

export function drawOrnamentAt(ctx, o, x, y, p, zr, rl, S, t, alpha) {
  const spr = ornamentSprite(o.t, o.c, o.f);
  const r = ORN_R * o.s * S * p;
  const scale = r / OBR;
  const sl = tree.slots[o.si];
  let sway = Math.sin(t * 1.5 + sl.phase) * 0.055;
  let drop = 1;
  const placedAt = sim.drops.get(sl.id);
  if (placedAt !== undefined && !o.ghost) {
    const e = (sim.t - placedAt);
    if (e < 0) return;   // staggered auto-decorate: this one has not been hung yet (the bounce formula blows up for e < 0)
    if (e < 1.2) { drop = 1 - Math.exp(-e * 9) * Math.cos(e * 16) * 0.35; sway += Math.sin(e * 9) * Math.exp(-e * 3) * 0.35; }
    else sim.drops.delete(sl.id);
  }
  const hook = 0.011 * S * p;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(sway);
  ctx.scale(drop, drop);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = rl > 0.5 ? 'rgba(220,200,150,0.85)' : 'rgba(150,130,90,0.6)';
  ctx.lineWidth = Math.max(0.8, r * 0.05);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, hook); ctx.stroke();
  const w = OW * scale, h = OH * scale;
  const mix = clamp(rl * clamp(0.72 + (zr / TREE_R) * 0.35, 0.4, 1.05), 0, 1);
  if (mix < 0.999) ctx.drawImage(spr.dark, -w / 2, hook, w, h);
  if (mix > 0.001) { ctx.globalAlpha = alpha * mix; ctx.drawImage(spr.lit, -w / 2, hook, w, h); }
  ctx.restore();
  ctx.globalAlpha = 1;
}

export function drawBase(ctx, v, rl) {
  const b = state.base;
  const S = P.S;
  const k = lerp(0.26, 1, rl);
  const floorY = -TRUNK_H;
  // soft contact shadow
  projCam(0, floorY, 0, tmp);
  ctx.save(); ctx.translate(tmp[0], tmp[1]); ctx.scale(1, 0.22);
  const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, S * 0.62);
  sg.addColorStop(0, 'rgba(0,0,0,0.45)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sg; ctx.fillRect(-S * 0.7, -S * 0.7, S * 1.4, S * 1.4);
  ctx.restore();

  if (b.type === 'burlap') {
    const base = [214, 196, 160];
    const K = 90, R0 = 0.5;
    const rim = (phi) => R0 * (1 + 0.07 * Math.sin(phi * 7 + 0.5) + 0.035 * Math.sin(phi * 17));
    projCam(0, floorY + 0.03, 0, tmp2);
    const pts = [];
    for (let i = 0; i <= K; i++) { const phi = (i / K) * TAU; proj(Math.cos(phi) * rim(phi), floorY + 0.004, Math.sin(phi) * rim(phi), tmp); pts.push([tmp[0], tmp[1], tmp[3], phi]); }
    for (let i = 0; i < K; i++) {
      const a = pts[i], c2 = pts[i + 1];
      const fold = Math.sin(a[3] * 7 + 0.5 + Math.PI / 2);
      const shade = (0.7 + 0.22 * fold + 0.22 * (a[2] / R0)) * k;
      ctx.fillStyle = rgba(mulC(base, shade));
      ctx.beginPath(); ctx.moveTo(tmp2[0], tmp2[1]); ctx.lineTo(a[0], a[1]); ctx.lineTo(c2[0], c2[1]); ctx.closePath(); ctx.fill();
    }
    // woven texture + frayed hem
    ctx.save();
    ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); ctx.clip();
    ctx.strokeStyle = rgba(mulC([120, 100, 70], k), 0.18); ctx.lineWidth = 1;
    for (let q = 0; q < 26; q++) { const rr = R0 * (q / 26); projCam(-rr * 1.1, floorY, 0, tmp); const ey = tmp[1]; projCam(0, floorY, 0, tmp); ctx.beginPath(); ctx.ellipse(tmp[0], tmp[1], rr * P.S * 1.08, rr * P.S * TILT * 1.1, 0, 0, TAU); ctx.stroke(); void ey; }
    ctx.restore();
    ctx.strokeStyle = rgba(mulC([236, 224, 196], k), 0.9); ctx.lineWidth = Math.max(1, P.S * 0.004);
    ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.stroke();
    return;
  }
  if (b.type === 'skirt') {
    const base = hexToRgb(SKIRT_COLORS[b.color] || SKIRT_COLORS.red);
    const K = 72, R0 = 0.52;
    const pts = [];
    for (let i = 0; i <= K; i++) {
      const phi = (i / K) * TAU;
      const r = R0 * (1 + 0.045 * Math.sin(phi * 9) + 0.02 * Math.sin(phi * 23));
      proj(Math.cos(phi) * r, floorY + 0.004, Math.sin(phi) * r, tmp);
      pts.push([tmp[0], tmp[1], tmp[3], phi]);
    }
    projCam(0, floorY + 0.03, 0, tmp2);
    for (let i = 0; i < K; i++) {
      const a = pts[i], c2 = pts[i + 1];
      const camA = Math.atan2(a[2], 1);
      const fold = Math.sin(a[3] * 9 + 1.3);
      const shade = (0.72 + 0.2 * fold + 0.25 * (a[2] / R0)) * k;
      ctx.fillStyle = rgba(mulC(base, shade));
      ctx.beginPath(); ctx.moveTo(tmp2[0], tmp2[1]); ctx.lineTo(a[0], a[1]); ctx.lineTo(c2[0], c2[1]); ctx.closePath(); ctx.fill();
      void camA;
    }
    // faux-fur trim: a soft white band made of many small overlapping puffs
    const fur = mulC([255, 253, 250], k);
    const furK = 3;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < K * furK; i++) {
        const phi = (i / (K * furK)) * TAU;
        const r = R0 * (1 + 0.045 * Math.sin(phi * 9) + 0.02 * Math.sin(phi * 23));
        proj(Math.cos(phi) * r, floorY + 0.006, Math.sin(phi) * r, tmp);
        if ((pass === 0) !== (tmp[3] <= 0)) continue;
        const rr = 0.017 * S * tmp[2] * (0.85 + 0.3 * Math.abs(Math.sin(i * 12.9898)));
        const sh = 0.84 + 0.18 * (tmp[3] / R0);
        ctx.fillStyle = rgba(mulC(fur, sh * 0.8));
        ctx.beginPath(); ctx.arc(tmp[0], tmp[1] + rr * 0.25, rr, 0, TAU); ctx.fill();
        ctx.fillStyle = rgba(mulC(fur, sh));
        ctx.beginPath(); ctx.arc(tmp[0] - rr * 0.15, tmp[1] - rr * 0.1, rr * 0.75, 0, TAU); ctx.fill();
      }
    }
    return;
  }
  // cylinders in camera space
  projCam(0, floorY, 0, tmp);
  const bx = tmp[0], by = tmp[1];
  const ell = (y, r) => { projCam(0, y, 0, tmp2); return [tmp2[0], tmp2[1], r * S, r * S * TILT * 1.1]; };
  if (b.type === 'stand') {
    const col = mulC([34, 74, 44], k);
    const [x1, y1, rx1, ry1] = ell(floorY + 0.045, 0.1);
    ctx.fillStyle = rgba(mulC(col, 0.6));
    for (const a of [0.6, 2.5, 4.0, 5.4]) { ctx.beginPath(); ctx.moveTo(bx, by - S * 0.02); ctx.lineTo(bx + Math.cos(a) * S * 0.2, by + Math.sin(a) * S * 0.04 + S * 0.01); ctx.lineTo(bx + Math.cos(a) * S * 0.2 + 4, by + Math.sin(a) * S * 0.04 + S * 0.01); ctx.closePath(); ctx.fill(); }
    const gr = ctx.createLinearGradient(x1 - rx1, 0, x1 + rx1, 0);
    gr.addColorStop(0, rgba(mulC(col, 0.6))); gr.addColorStop(0.4, rgba(mixC(col, [255, 255, 255], 0.25))); gr.addColorStop(1, rgba(mulC(col, 0.5)));
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.ellipse(x1, y1, rx1, ry1, 0, 0, Math.PI); ctx.lineTo(bx - rx1 * 0.7, by); ctx.ellipse(bx, by, rx1 * 0.7, ry1 * 0.7, 0, Math.PI, 0, true); ctx.closePath(); ctx.fill();
    ctx.fillStyle = rgba(mulC(col, 0.45)); ctx.beginPath(); ctx.ellipse(x1, y1, rx1, ry1, 0, 0, TAU); ctx.fill();
    return;
  }
  const H2 = 0.14;
  const rTop = b.type === 'bucket' ? 0.2 : b.type === 'collar' ? 0.21 : 0.2;
  const rBot = b.type === 'bucket' ? 0.165 : b.type === 'collar' ? 0.17 : 0.17;
  const [tx, ty, trx, try_] = ell(floorY + H2, rTop);
  const [lx, ly, lrx, lry] = ell(floorY, rBot);
  let gr;
  if (b.type === 'basket') {
    gr = ctx.createLinearGradient(tx - trx, 0, tx + trx, 0);
    gr.addColorStop(0, rgba(mulC([120, 78, 36], k))); gr.addColorStop(0.42, rgba(mulC([214, 160, 92], k))); gr.addColorStop(1, rgba(mulC([96, 60, 28], k)));
  } else if (b.type === 'bucket') {
    gr = ctx.createLinearGradient(tx - trx, 0, tx + trx, 0);
    gr.addColorStop(0, rgba(mulC([96, 104, 112], k))); gr.addColorStop(0.35, rgba(mulC([236, 240, 244], k))); gr.addColorStop(0.55, rgba(mulC([150, 158, 166], k))); gr.addColorStop(1, rgba(mulC([84, 90, 98], k)));
  } else {
    gr = ctx.createLinearGradient(tx - trx, 0, tx + trx, 0);
    gr.addColorStop(0, rgba(mulC([140, 92, 14], k))); gr.addColorStop(0.3, rgba(mulC([255, 236, 150], k))); gr.addColorStop(0.5, rgba(mulC([230, 170, 40], k))); gr.addColorStop(0.75, rgba(mulC([255, 214, 90], k))); gr.addColorStop(1, rgba(mulC([120, 80, 10], k)));
  }
  // inside (back rim)
  ctx.fillStyle = rgba(mulC([30, 20, 12], k));
  ctx.beginPath(); ctx.ellipse(tx, ty, trx, try_, 0, 0, TAU); ctx.fill();
  // body
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.moveTo(tx - trx, ty);
  ctx.lineTo(lx - lrx, ly);
  ctx.ellipse(lx, ly, lrx, lry, 0, Math.PI, 0, true);
  ctx.lineTo(tx + trx, ty);
  ctx.ellipse(tx, ty, trx, try_, 0, 0, Math.PI, false);
  ctx.closePath(); ctx.fill();
  // texture
  ctx.save(); ctx.clip();
  if (b.type === 'basket') {
    ctx.strokeStyle = rgba(mulC([70, 42, 18], k), 0.55); ctx.lineWidth = Math.max(1, S * 0.004);
    for (let q = 1; q < 8; q++) { const yy = lerp(ty, ly, q / 8); ctx.beginPath(); ctx.ellipse(tx, yy, lerp(trx, lrx, q / 8), lerp(try_, lry, q / 8), 0, 0.05, Math.PI - 0.05); ctx.stroke(); }
    for (let q = -7; q <= 7; q++) { const xx = tx + (q / 7.5) * trx; ctx.beginPath(); ctx.moveTo(xx, ty); ctx.lineTo(lx + (q / 7.5) * lrx, ly + lry * 0.9); ctx.stroke(); }
  } else if (b.type === 'bucket') {
    ctx.fillStyle = rgba(mulC([60, 66, 72], k), 0.45);
    for (const q of [0.25, 0.72]) { const yy = lerp(ty, ly, q); ctx.beginPath(); ctx.ellipse(tx, yy + try_ * 0.9, lerp(trx, lrx, q), lerp(try_, lry, q), 0, 0, Math.PI); ctx.ellipse(tx, yy + try_ * 0.9 + S * 0.006, lerp(trx, lrx, q), lerp(try_, lry, q), 0, Math.PI, 0, true); ctx.fill(); }
  } else {
    ctx.strokeStyle = 'rgba(120,80,10,0.35)'; ctx.lineWidth = Math.max(1, S * 0.005);
    for (let q = -9; q <= 9; q++) { const xx = tx + (q / 9.5) * trx; ctx.beginPath(); ctx.moveTo(xx, ty); ctx.lineTo(lx + (q / 9.5) * lrx, ly + lry); ctx.stroke(); }
  }
  ctx.restore();
  // rim
  ctx.strokeStyle = b.type === 'collar' ? rgba(mulC([255, 238, 170], k)) : b.type === 'bucket' ? rgba(mulC([230, 235, 240], k)) : rgba(mulC([150, 100, 50], k));
  ctx.lineWidth = Math.max(2, S * 0.009);
  ctx.beginPath(); ctx.ellipse(tx, ty, trx, try_, 0, 0, TAU); ctx.stroke();
}

export function drawPresent(ctx, pr, rl) {
  const k = lerp(0.22, 1, rl);
  const spill = (1 - rl) * 0.35;
  const y0 = -TRUNK_H, y1 = -TRUNK_H + pr.h;
  const cy = Math.cos(pr.yaw), sy = Math.sin(pr.yaw);
  const hw = pr.w / 2, hd = pr.d / 2;
  const corner = (u, w) => [pr.x + u * cy - w * sy, pr.z + u * sy + w * cy];
  const cs = [corner(-hw, -hd), corner(hw, -hd), corner(hw, hd), corner(-hw, hd)];
  const B = cs.map(([x, z]) => projCam(x, y0, z, [0, 0, 0, 0]));
  const Tp = cs.map(([x, z]) => projCam(x, y1, z, [0, 0, 0, 0]));
  const kraft = state.base.wrap === 'kraft';
  const wrap = mixC(mulC(kraft ? pr.kraft : pr.wrap, k), lights.avg, spill * 0.3);
  const rib = mixC(mulC(kraft ? pr.kraftRib : pr.rib, k), lights.avg, spill * 0.3);
  const faces = [];
  for (let e = 0; e < 4; e++) {
    const a = cs[e], b2 = cs[(e + 1) % 4];
    const mx = (a[0] + b2[0]) / 2, mz = (a[1] + b2[1]) / 2;
    let nx = b2[1] - a[1], nz = -(b2[0] - a[0]);
    const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
    if ((mx - pr.x) * nx + (mz - pr.z) * nz < 0) { nx = -nx; nz = -nz; }
    const vis = (-mx) * nx + (CAM_D - mz) * nz;
    if (vis > 0) faces.push({ e, nx, nz });
  }
  for (const f of faces) {
    const e = f.e, e2 = (e + 1) % 4;
    const shade = 0.62 + 0.4 * clamp(f.nx * -0.45 + f.nz * 0.9, 0, 1);
    ctx.fillStyle = rgba(mulC(wrap, shade));
    ctx.beginPath(); ctx.moveTo(B[e][0], B[e][1]); ctx.lineTo(B[e2][0], B[e2][1]); ctx.lineTo(Tp[e2][0], Tp[e2][1]); ctx.lineTo(Tp[e][0], Tp[e][1]); ctx.closePath(); ctx.fill();
    if (pr.stripes && !kraft) {
      ctx.save(); ctx.clip();
      ctx.strokeStyle = rgba(mulC(mixC(wrap, [255, 255, 255], 0.55), shade), 0.5); ctx.lineWidth = Math.max(1.5, P.S * 0.008);
      for (let q = 0; q < 6; q++) { const u = q / 6; const xa = lerp(B[e][0], B[e2][0], u), ya = lerp(B[e][1], B[e2][1], u); ctx.beginPath(); ctx.moveTo(xa, ya); ctx.lineTo(xa + P.S * 0.04, ya - P.S * 0.12); ctx.stroke(); }
      ctx.restore();
    }
    // vertical ribbon band
    const u0 = 0.44, u1 = 0.56;
    const q = (A, Bv, u) => [lerp(A[0], Bv[0], u), lerp(A[1], Bv[1], u)];
    const p0 = q(B[e], B[e2], u0), p1 = q(B[e], B[e2], u1), p2 = q(Tp[e], Tp[e2], u1), p3 = q(Tp[e], Tp[e2], u0);
    ctx.fillStyle = rgba(mulC(rib, shade * 1.05));
    ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]); ctx.closePath(); ctx.fill();
  }
  // top
  ctx.fillStyle = rgba(mulC(mixC(wrap, [255, 255, 255], 0.08), 1.08));
  ctx.beginPath(); ctx.moveTo(Tp[0][0], Tp[0][1]); for (let e = 1; e < 4; e++) ctx.lineTo(Tp[e][0], Tp[e][1]); ctx.closePath(); ctx.fill();
  if (pr.dots && !kraft) {
    ctx.fillStyle = rgba(mulC([255, 255, 255], k), 0.55);
    for (let q2 = 0; q2 < 5; q2++) { const u = 0.2 + (q2 % 3) * 0.3, w = 0.25 + Math.floor(q2 / 3) * 0.5; const x = lerp(lerp(Tp[0][0], Tp[1][0], u), lerp(Tp[3][0], Tp[2][0], u), w); const y = lerp(lerp(Tp[0][1], Tp[1][1], u), lerp(Tp[3][1], Tp[2][1], u), w); ctx.beginPath(); ctx.arc(x, y, P.S * 0.006, 0, TAU); ctx.fill(); }
  }
  // ribbons across the top
  const mid = (A, Bv, u) => [lerp(A[0], Bv[0], u), lerp(A[1], Bv[1], u)];
  ctx.fillStyle = rgba(mulC(rib, 1.12));
  for (const [a1, a2, b1, b2] of [[0, 1, 3, 2], [1, 2, 0, 3]]) {
    const s0 = mid(Tp[a1], Tp[a2], 0.44), s1 = mid(Tp[a1], Tp[a2], 0.56), s2 = mid(Tp[b1], Tp[b2], 0.56), s3 = mid(Tp[b1], Tp[b2], 0.44);
    ctx.beginPath(); ctx.moveTo(s0[0], s0[1]); ctx.lineTo(s1[0], s1[1]); ctx.lineTo(s2[0], s2[1]); ctx.lineTo(s3[0], s3[1]); ctx.closePath(); ctx.fill();
  }
  // bow
  const tc = [(Tp[0][0] + Tp[2][0]) / 2, (Tp[0][1] + Tp[2][1]) / 2];
  const bs = Math.min(pr.w, pr.d) * P.S * 0.36;
  ctx.fillStyle = rgba(mulC(rib, 0.95));
  ctx.beginPath(); ctx.ellipse(tc[0] - bs * 0.55, tc[1] - bs * 0.3, bs * 0.6, bs * 0.34, -0.5, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(tc[0] + bs * 0.55, tc[1] - bs * 0.3, bs * 0.6, bs * 0.34, 0.5, 0, TAU); ctx.fill();
  ctx.fillStyle = rgba(mulC(mixC(rib, [255, 255, 255], 0.3), 1));
  ctx.beginPath(); ctx.arc(tc[0], tc[1] - bs * 0.15, bs * 0.22, 0, TAU); ctx.fill();
}

/* =====================================================================
   Ornament bookkeeping
   ===================================================================== */
export function placedList() {
  const out = [];
  const pl = state.placed || {};
  for (const id in pl) {
    const si = tree.slotIndex.get(id);
    if (si === undefined) continue;
    const o = pl[id], sp = ornSpec(o);
    out.push({ si, id, t: sp.t, f: sp.f, c: o.c, s: o.s });
  }
  return out;
}
export let randomColorKey = 'red';
export function currentOrnColor(peek) {
  if (state.orn.color !== 'random') return ORN_COLORS[state.orn.color] || ORN_COLORS.red;
  if (!peek) {
    const keys = Object.keys(ORN_COLORS);
    randomColorKey = keys[Math.floor(Math.random() * keys.length)];
  }
  return ORN_COLORS[randomColorKey];
}
