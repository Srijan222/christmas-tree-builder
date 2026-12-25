import { TAU, TREE_STYLES, hexToRgb, lights, makeCanvas, mixC, mulC, mulberry32, rgba } from './core.js';

/* =====================================================================
   Sprites
   ===================================================================== */
export const FROND = 96;          // atlas cell size (px)
export const N_ANG = 32;          // frond rotation steps
export const SHADES = [0.13, 0.22, 0.34, 0.48, 0.64, 0.82, 1.0, 1.16];
export const N_SH = SHADES.length;
export const N_VAR = 2;
export const sprites = { atlas: null, atlasStyle: '', light: [], glint: null, star4: null, flame: [], ember: null, bead: new Map(), orn: new Map(), topper: new Map(), ray: null };

export function drawFrond(g, style, shadeF, variant) {
  // A twig with thin needles, modelled on the macro frames: brown twig, dark needles, lighter new growth at the tip.
  const rnd = mulberry32(31 + variant * 977);
  const c = FROND / 2, len = FROND * 0.4;
  const sag = variant ? 3 : -2;
  const under = style.under || style.mid;
  g.lineCap = 'round';
  const stemAt = (t) => [c + t * len, c + sag * (1 - t * t)];
  const needleCol = (tone, t) => {
    let col = tone < 0.5 ? mixC(style.dark, style.mid, tone * 2) : mixC(style.mid, style.tip, (tone - 0.5) * 2);
    if (t > 0.55) col = mixC(col, style.tip, 0.35 * (t - 0.55) / 0.45);
    return mulC(col, shadeF);
  };
  // side twigs
  const twigs = [];
  for (let k = 0; k < 4; k++) twigs.push([-0.55 + k * 0.32 + rnd() * 0.08, k % 2 ? 1 : -1]);
  // pass 0: underside needles (silvery-green), pass 1: top needles
  for (let pass = 0; pass < 2; pass++) {
    // main twig needles
    const N = 44;
    for (let k = 0; k < N; k++) {
      const t = -1 + (2 * (k + rnd())) / N;
      const [x, y] = stemAt(t);
      const taper = 1 - Math.max(0, t) * 0.45;
      for (const side of [-1, 1]) {
        if (rnd() < 0.12) continue;
        const nl = FROND * (0.12 + rnd() * 0.07) * taper;
        const a = side * (0.5 + rnd() * 0.75) + (rnd() - 0.5) * 0.2;
        const col = pass === 0 ? mulC(mixC(under, style.dark, 0.55 + rnd() * 0.3), shadeF) : needleCol(0.2 + rnd() * 0.8, t);
        g.strokeStyle = rgba(col);
        g.lineWidth = pass ? 1.35 : 1.6;
        const ex = x + Math.cos(a) * nl, ey = y + Math.sin(a) * nl + (pass ? -1 : 1.5);
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo((x + ex) / 2, (y + ey) / 2 + side * 1.2, ex, ey); g.stroke();
      }
    }
    for (const [tw, side] of twigs) {
      const [bx, by] = stemAt(tw);
      const ang = side * (0.6 + rnd() * 0.25);
      const tl = FROND * (0.2 + rnd() * 0.06);
      for (let k = 0; k < 12; k++) {
        const q = (k + 0.5) / 12;
        const x = bx + Math.cos(ang) * tl * q, y = by + Math.sin(ang) * tl * q;
        for (const s2 of [-1, 1]) {
          const nl = FROND * (0.07 + rnd() * 0.05) * (1.1 - q * 0.4);
          const a = ang + s2 * (0.55 + rnd() * 0.6);
          const col = pass === 0 ? mulC(mixC(under, style.dark, 0.6), shadeF) : needleCol(0.25 + rnd() * 0.75, q);
          g.strokeStyle = rgba(col); g.lineWidth = pass ? 1.25 : 1.5;
          g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * nl, y + Math.sin(a) * nl); g.stroke();
        }
      }
      // twig wood
      if (pass === 1) {
        g.strokeStyle = rgba(mulC([118, 74, 44], shadeF)); g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + Math.cos(ang) * tl * 0.85, by + Math.sin(ang) * tl * 0.85); g.stroke();
      }
    }
  }
  // main twig wood on top (visible brown, as in the close-ups)
  g.strokeStyle = rgba(mulC([126, 80, 48], shadeF)); g.lineWidth = 2.1;
  g.beginPath();
  for (let k = 0; k <= 14; k++) { const [x, y] = stemAt(-1 + (2 * k) / 14); k ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
  g.strokeStyle = rgba(mulC([170, 120, 80], shadeF), 0.7); g.lineWidth = 0.8;
  g.beginPath();
  for (let k = 0; k <= 14; k++) { const [x, y] = stemAt(-1 + (2 * k) / 14); k ? g.lineTo(x, y - 0.8) : g.moveTo(x, y - 0.8); }
  g.stroke();
  if (style.snow) {
    for (let k = 0; k < 30; k++) {
      const t = -0.95 + rnd() * 1.9;
      const [x0, y0] = stemAt(t);
      const x = x0 + (rnd() - 0.5) * 18, y = y0 + (rnd() - 0.5) * 16 - 2;
      const r = 2 + rnd() * 3.2;
      g.fillStyle = rgba(mulC([246, 250, 255], 0.35 + shadeF * 0.62), 0.92);
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
  }
}

export function buildFrondAtlas(styleKey) {
  if (sprites.atlasStyle === styleKey && sprites.atlas) return;
  const style = TREE_STYLES[styleKey] || TREE_STYLES.fir;
  const atlas = makeCanvas(FROND * N_ANG, FROND * N_SH * N_VAR);
  const ag = atlas.getContext('2d');
  const base = makeCanvas(FROND, FROND);
  const bg = base.getContext('2d');
  for (let v = 0; v < N_VAR; v++) {
    for (let s = 0; s < N_SH; s++) {
      bg.clearRect(0, 0, FROND, FROND);
      drawFrond(bg, style, SHADES[s], v);
      const row = v * N_SH + s;
      for (let a = 0; a < N_ANG; a++) {
        ag.save();
        ag.beginPath(); ag.rect(a * FROND, row * FROND, FROND, FROND); ag.clip();
        ag.translate(a * FROND + FROND / 2, row * FROND + FROND / 2);
        ag.rotate((a / N_ANG) * TAU);
        ag.drawImage(base, -FROND / 2, -FROND / 2);
        ag.restore();
      }
    }
  }
  sprites.atlas = atlas;
  sprites.atlasStyle = styleKey;
}

/* ---------- lights ---------- */
export function makeHalo(rgb) {
  const S = 128, c = makeCanvas(S, S), g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)');
  gr.addColorStop(0.045, rgba(mixC(rgb, [255, 255, 255], 0.3), 0.95));
  gr.addColorStop(0.13, rgba(rgb, 0.72));
  gr.addColorStop(0.3, rgba(rgb, 0.22));
  gr.addColorStop(0.6, rgba(rgb, 0.05));
  gr.addColorStop(1, rgba(rgb, 0));
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  return c;
}
export function makeCore(rgb) {
  const S = 32, c = makeCanvas(S, S), g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, rgba(mixC(rgb, [255, 255, 255], 0.5), 1));
  gr.addColorStop(0.62, rgba(rgb, 1));
  gr.addColorStop(0.82, rgba(rgb, 0.45));
  gr.addColorStop(1, rgba(rgb, 0));
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  return c;
}
export function makeC9(rgb) {
  const w = 40, h = 60, c = makeCanvas(w, h), g = c.getContext('2d');
  // socket
  g.fillStyle = '#1f4a2a'; g.fillRect(13, 44, 14, 14);
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(14, 45, 4, 12);
  // glass
  g.beginPath();
  g.moveTo(20, 3);
  g.bezierCurveTo(31, 14, 35, 30, 30, 41);
  g.quadraticCurveTo(20, 47, 10, 41);
  g.bezierCurveTo(5, 30, 9, 14, 20, 3);
  const gr = g.createLinearGradient(6, 0, 34, 0);
  gr.addColorStop(0, rgba(mulC(rgb, 0.6)));
  gr.addColorStop(0.45, rgba(mixC(rgb, [255, 255, 255], 0.45)));
  gr.addColorStop(1, rgba(mulC(rgb, 0.55)));
  g.fillStyle = gr; g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2; g.lineCap = 'round';
  g.beginPath(); g.moveTo(15, 14); g.quadraticCurveTo(12, 24, 13, 33); g.stroke();
  return c;
}
export function buildLightSprites() {
  sprites.light = lights.colors.map((rgb) => ({ rgb, halo: makeHalo(rgb), core: makeCore(rgb), c9: makeC9(rgb) }));
}

export function buildFxSprites() {
  // glint: four-point sparkle
  const S = 64;
  let c = makeCanvas(S, S), g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,250,230,0.55)'); gr.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter';
  for (const [w, hh] of [[S, 2.2], [2.2, S]]) {
    const lg = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    lg.addColorStop(0, 'rgba(255,255,255,0.95)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg; g.fillRect(S / 2 - w / 2, S / 2 - hh / 2, w, hh);
  }
  sprites.glint = c;

  // light ray for star toppers
  c = makeCanvas(256, 24); g = c.getContext('2d');
  const rg = g.createLinearGradient(0, 0, 256, 0);
  rg.addColorStop(0, 'rgba(255,240,190,0.9)'); rg.addColorStop(0.5, 'rgba(255,220,140,0.25)'); rg.addColorStop(1, 'rgba(255,210,120,0)');
  g.fillStyle = rg;
  g.beginPath(); g.moveTo(0, 12); g.lineTo(256, 0); g.lineTo(256, 24); g.closePath(); g.fill();
  sprites.ray = c;

  // flames: teardrop tongues, young (yellow) → old (deep red). Kept below white so additive blending stays orange.
  const flameCols = [[[255, 214, 110], [255, 150, 30], [230, 80, 10]], [[255, 170, 60], [245, 100, 18], [200, 50, 8]], [[235, 110, 35], [190, 50, 10], [120, 20, 4]]];
  sprites.flame = flameCols.map((cols) => {
    const w = 48, hgt = 96, cc = makeCanvas(w, hgt), gg = cc.getContext('2d');
    gg.beginPath();
    gg.moveTo(w / 2, 2);
    gg.bezierCurveTo(w * 0.62, hgt * 0.35, w * 0.98, hgt * 0.55, w * 0.9, hgt * 0.76);
    gg.bezierCurveTo(w * 0.82, hgt * 0.97, w * 0.18, hgt * 0.97, w * 0.1, hgt * 0.76);
    gg.bezierCurveTo(w * 0.02, hgt * 0.55, w * 0.38, hgt * 0.35, w / 2, 2);
    gg.closePath();
    const fg = gg.createRadialGradient(w / 2, hgt * 0.74, 0, w / 2, hgt * 0.7, hgt * 0.6);
    fg.addColorStop(0, rgba(cols[0], 0.95)); fg.addColorStop(0.35, rgba(cols[1], 0.7)); fg.addColorStop(0.75, rgba(cols[2], 0.28)); fg.addColorStop(1, rgba(cols[2], 0));
    gg.fillStyle = fg; gg.fill();
    return cc;
  });
  c = makeCanvas(16, 16); g = c.getContext('2d');
  const eg = g.createRadialGradient(8, 8, 0, 8, 8, 8);
  eg.addColorStop(0, 'rgba(255,240,180,1)'); eg.addColorStop(0.4, 'rgba(255,150,40,0.8)'); eg.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = eg; g.fillRect(0, 0, 16, 16);
  sprites.ember = c;
}

export function beadSprite(rgb) {
  const k = rgb.join(',');
  if (sprites.bead.has(k)) return sprites.bead.get(k);
  const S = 32, c = makeCanvas(S, S), g = c.getContext('2d');
  const gr = g.createRadialGradient(11, 10, 1, 16, 16, 15);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.22, rgba(mixC(rgb, [255, 255, 255], 0.55))); gr.addColorStop(0.7, rgba(mulC(rgb, 0.86))); gr.addColorStop(1, rgba(mulC(rgb, 0.42)));
  g.fillStyle = gr; g.beginPath(); g.arc(16, 16, 14, 0, TAU); g.fill();
  sprites.bead.set(k, c);
  return c;
}

/* ---------- ornaments ----------
   Sprite: 128 x 176. Hook at (64, 0). Ball centre at (64, 74), radius 46. */
export const OW = 128, OH = 176, OBR = 46;
export function isMetal(rgb) { return (Math.abs(rgb[0] - rgb[1]) < 18 && Math.abs(rgb[1] - rgb[2]) < 18) || (rgb[0] > 240 && rgb[1] > 180 && rgb[2] < 60); }

export function ballGradient(g, cx, cy, r, rgb, gloss) {
  const gr = g.createRadialGradient(cx - r * 0.38, cy - r * 0.42, r * 0.05, cx, cy, r * 1.02);
  const metal = isMetal(rgb);
  gr.addColorStop(0, gloss ? '#ffffff' : rgba(mixC(rgb, [255, 255, 255], 0.5)));
  gr.addColorStop(gloss ? 0.18 : 0.25, rgba(mixC(rgb, [255, 255, 255], 0.28)));
  gr.addColorStop(0.55, rgba(rgb));
  gr.addColorStop(0.86, rgba(mulC(rgb, metal ? 0.42 : 0.55)));
  gr.addColorStop(1, rgba(mulC(rgb, metal ? 0.6 : 0.4)));
  return gr;
}
export function drawCap(g, x, y, w) {
  const gr = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  gr.addColorStop(0, '#8a6a1e'); gr.addColorStop(0.45, '#ffe9a0'); gr.addColorStop(1, '#9c7420');
  g.fillStyle = gr;
  g.beginPath(); g.roundRect ? g.roundRect(x - w / 2, y, w, 13, 3) : g.rect(x - w / 2, y, w, 13); g.fill();
  g.strokeStyle = 'rgba(80,60,20,0.6)'; g.lineWidth = 1.2;
  for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x - w / 2 + (w * i) / 4, y + 2); g.lineTo(x - w / 2 + (w * i) / 4, y + 11); g.stroke(); }
  g.strokeStyle = '#d9b860'; g.lineWidth = 2.2;
  g.beginPath(); g.arc(x, y - 3, 4.5, Math.PI, 0); g.stroke();
}
export function specular(g, x, y, r) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
}
export function starPath(g, cx, cy, ro, ri, n, rot = -Math.PI / 2) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? ri : ro, a = rot + (i * Math.PI) / n;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.closePath();
}
export function bevelStar(g, cx, cy, ro, ri, n, rgb, rot = -Math.PI / 2) {
  for (let i = 0; i < n * 2; i++) {
    const a0 = rot + (i * Math.PI) / n, a1 = rot + ((i + 1) * Math.PI) / n;
    const r0 = i % 2 ? ri : ro, r1 = (i + 1) % 2 ? ri : ro;
    g.beginPath(); g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0);
    g.lineTo(cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1);
    g.closePath();
    const lightK = 0.75 + 0.45 * Math.cos((a0 + a1) / 2 + 2.2) * (i % 2 ? 1 : -1) * 0.6 + (i % 2 ? 0.1 : 0.32);
    g.fillStyle = rgba(mulC(mixC(rgb, [255, 255, 255], 0.12), lightK));
    g.fill();
  }
}
export function heartPath(g, cx, cy, s) {
  g.beginPath();
  g.moveTo(cx, cy + s * 0.95);
  g.bezierCurveTo(cx - s * 1.25, cy + s * 0.1, cx - s * 1.05, cy - s * 0.95, cx, cy - s * 0.4);
  g.bezierCurveTo(cx + s * 1.05, cy - s * 0.95, cx + s * 1.25, cy + s * 0.1, cx, cy + s * 0.95);
  g.closePath();
}

export function drawOrnament(g, type, rgb) {
  const cx = OW / 2, cy = 74;
  g.lineJoin = 'round'; g.lineCap = 'round';
  switch (type) {
    case 'bauble': {
      drawCap(g, cx, 16, 22);
      g.fillStyle = ballGradient(g, cx, cy, OBR, rgb, true);
      g.beginPath(); g.arc(cx, cy, OBR, 0, TAU); g.fill();
      specular(g, cx - 16, cy - 18, 15);
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(cx, cy, OBR - 5, 0.25 * Math.PI, 0.62 * Math.PI); g.stroke();
      break;
    }
    case 'glitter': {
      drawCap(g, cx, 16, 22);
      g.fillStyle = ballGradient(g, cx, cy, OBR, rgb, false);
      g.beginPath(); g.arc(cx, cy, OBR, 0, TAU); g.fill();
      const rnd = mulberry32(rgb[0] * 7 + rgb[1] * 3 + rgb[2]);
      g.save(); g.beginPath(); g.arc(cx, cy, OBR, 0, TAU); g.clip();
      for (let i = 0; i < 520; i++) {
        const a = rnd() * TAU, rr = Math.sqrt(rnd()) * OBR;
        const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
        const lit = 1 - ((x - cx + 18) ** 2 + (y - cy + 20) ** 2) / (OBR * OBR * 2.2);
        g.fillStyle = rnd() < 0.3 ? `rgba(255,255,255,${0.35 + 0.6 * Math.max(0, lit)})` : rgba(mixC(rgb, [255, 255, 255], 0.4 * Math.max(0, lit)), 0.85);
        g.fillRect(x, y, 1.6 + rnd() * 1.6, 1.6 + rnd() * 1.6);
      }
      // glitter band
      g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(cx - OBR, cy - 6, OBR * 2, 12);
      g.restore();
      break;
    }
    case 'ribbed': {
      drawCap(g, cx, 16, 22);
      g.fillStyle = ballGradient(g, cx, cy, OBR, rgb, true);
      g.beginPath(); g.arc(cx, cy, OBR, 0, TAU); g.fill();
      g.save(); g.beginPath(); g.arc(cx, cy, OBR, 0, TAU); g.clip();
      for (let k = -5; k <= 5; k++) {
        const ex = cx + Math.sin(k / 6 * Math.PI / 2) * OBR * 1.02;
        const w = OBR * 0.08 * Math.cos(k / 6 * Math.PI / 2);
        g.strokeStyle = 'rgba(70,40,5,0.35)'; g.lineWidth = Math.max(1, w * 0.6);
        g.beginPath(); g.moveTo(cx, cy - OBR); g.quadraticCurveTo(ex, cy, cx, cy + OBR); g.stroke();
        g.strokeStyle = 'rgba(255,245,200,0.35)'; g.lineWidth = Math.max(0.8, w * 0.3);
        g.beginPath(); g.moveTo(cx - 1.5, cy - OBR); g.quadraticCurveTo(ex - 2, cy, cx - 1.5, cy + OBR); g.stroke();
      }
      g.restore();
      specular(g, cx - 15, cy - 18, 13);
      break;
    }
    case 'finial': {
      drawCap(g, cx, 10, 18);
      g.beginPath();
      g.moveTo(cx, 22);
      g.bezierCurveTo(cx + 34, 30, cx + 38, 64, cx + 20, 86);
      g.bezierCurveTo(cx + 34, 96, cx + 22, 118, cx + 9, 130);
      g.lineTo(cx, 172);
      g.lineTo(cx - 9, 130);
      g.bezierCurveTo(cx - 22, 118, cx - 34, 96, cx - 20, 86);
      g.bezierCurveTo(cx - 38, 64, cx - 34, 30, cx, 22);
      g.closePath();
      const gr = g.createLinearGradient(cx - 36, 0, cx + 36, 0);
      gr.addColorStop(0, rgba(mulC(rgb, 0.45))); gr.addColorStop(0.32, rgba(mixC(rgb, [255, 255, 255], 0.55)));
      gr.addColorStop(0.5, rgba(rgb)); gr.addColorStop(1, rgba(mulC(rgb, 0.4)));
      g.fillStyle = gr; g.fill();
      g.strokeStyle = 'rgba(255,240,200,0.7)'; g.lineWidth = 3;
      for (const yy of [56, 86, 112]) { g.beginPath(); g.moveTo(cx - 30, yy); g.quadraticCurveTo(cx, yy + 7, cx + 30, yy); g.stroke(); }
      specular(g, cx - 13, 50, 11);
      break;
    }
    case 'star': {
      g.strokeStyle = '#d9b860'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, 22); g.stroke();
      bevelStar(g, cx, cy, 54, 23, 5, rgb);
      g.strokeStyle = rgba(mixC(rgb, [255, 255, 255], 0.6), 0.85); g.lineWidth = 2;
      starPath(g, cx, cy, 54, 23, 5); g.stroke();
      specular(g, cx - 10, cy - 14, 10);
      break;
    }
    case 'snowflake': {
      g.strokeStyle = '#d9d9d9'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, 22); g.stroke();
      const col = mixC(rgb, [255, 255, 255], 0.35);
      for (const [lw, cc] of [[10, mulC(col, 0.55)], [5.5, col]]) {
        g.strokeStyle = rgba(cc); g.lineWidth = lw;
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3 - Math.PI / 2;
          const ex = cx + Math.cos(a) * 50, ey = cy + Math.sin(a) * 50;
          g.beginPath(); g.moveTo(cx, cy); g.lineTo(ex, ey); g.stroke();
          for (const q of [0.45, 0.72]) {
            const bx = cx + Math.cos(a) * 50 * q, by = cy + Math.sin(a) * 50 * q;
            for (const sd of [-1, 1]) {
              const b = a + sd * 0.75, bl = 16 * (1.15 - q);
              g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + Math.cos(b) * bl, by + Math.sin(b) * bl); g.stroke();
            }
          }
        }
      }
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(cx, cy, 7, 0, TAU); g.fill();
      break;
    }
    case 'candy': {
      g.strokeStyle = '#d9d9d9'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - 10, 0); g.lineTo(cx - 10, 22); g.stroke();
      const path = () => { g.beginPath(); g.moveTo(cx + 14, 160); g.lineTo(cx + 14, 52); g.arc(cx - 6, 52, 20, 0, Math.PI, true); g.lineTo(cx - 26, 70); };
      g.lineCap = 'round';
      path(); g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 22; g.stroke();
      path(); g.strokeStyle = '#fbf7f2'; g.lineWidth = 18; g.stroke();
      g.save(); path(); g.lineWidth = 18; g.strokeStyle = rgba(rgb); g.setLineDash([9, 11]); g.stroke(); g.restore();
      g.setLineDash([]);
      path(); g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 4; g.translate(-4, 0); g.stroke(); g.translate(4, 0);
      break;
    }
    case 'bell': {
      // ribbon bow
      g.fillStyle = '#ff2a4a';
      g.beginPath(); g.ellipse(cx - 14, 20, 14, 8, -0.3, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(cx + 14, 20, 14, 8, 0.3, 0, TAU); g.fill();
      g.beginPath(); g.arc(cx, 21, 6, 0, TAU); g.fill();
      g.beginPath();
      g.moveTo(cx, 28);
      g.bezierCurveTo(cx + 30, 30, cx + 30, 70, cx + 36, 104);
      g.quadraticCurveTo(cx + 44, 118, cx + 50, 122);
      g.lineTo(cx - 50, 122);
      g.quadraticCurveTo(cx - 44, 118, cx - 36, 104);
      g.bezierCurveTo(cx - 30, 70, cx - 30, 30, cx, 28);
      g.closePath();
      const gr = g.createLinearGradient(cx - 50, 0, cx + 50, 0);
      gr.addColorStop(0, rgba(mulC(rgb, 0.45))); gr.addColorStop(0.3, rgba(mixC(rgb, [255, 255, 255], 0.6)));
      gr.addColorStop(0.55, rgba(rgb)); gr.addColorStop(1, rgba(mulC(rgb, 0.38)));
      g.fillStyle = gr; g.fill();
      g.fillStyle = rgba(mulC(rgb, 0.45)); g.beginPath(); g.ellipse(cx, 122, 50, 7, 0, 0, TAU); g.fill();
      g.fillStyle = rgba(mulC(rgb, 0.6)); g.beginPath(); g.arc(cx, 128, 9, 0, TAU); g.fill();
      specular(g, cx - 14, 60, 10);
      break;
    }
    case 'heart': {
      drawCap(g, cx, 18, 16);
      heartPath(g, cx, cy + 4, 46);
      g.fillStyle = ballGradient(g, cx, cy, 48, rgb, true); g.fill();
      specular(g, cx - 20, cy - 16, 12);
      break;
    }
    case 'matte': {
      // painted glass: no mirror highlight, a broad soft sheen
      drawCap(g, cx, 16, 22);
      g.fillStyle = ballGradient(g, cx, cy, OBR, mulC(rgb, 0.92), false);
      g.beginPath(); g.arc(cx, cy, OBR, 0, TAU); g.fill();
      const sh = g.createRadialGradient(cx - 14, cy - 16, 0, cx - 14, cy - 16, OBR * 0.8);
      sh.addColorStop(0, 'rgba(255,255,255,0.28)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = sh; g.beginPath(); g.arc(cx, cy, OBR, 0, TAU); g.fill();
      break;
    }
    case 'quilted': {
      // diamond-quilted glass: a lattice of grooves, each cushion with its own small highlight
      drawCap(g, cx, 16, 22);
      g.fillStyle = ballGradient(g, cx, cy, OBR, rgb, true);
      g.beginPath(); g.arc(cx, cy, OBR, 0, TAU); g.fill();
      g.save(); g.beginPath(); g.arc(cx, cy, OBR, 0, TAU); g.clip();
      g.strokeStyle = rgba(mulC(rgb, 0.4), 0.7); g.lineWidth = 1.6;
      for (let k = -6; k <= 6; k++) {
        g.beginPath(); g.moveTo(cx + k * 12 - OBR, cy - OBR); g.lineTo(cx + k * 12 + OBR, cy + OBR); g.stroke();
        g.beginPath(); g.moveTo(cx + k * 12 + OBR, cy - OBR); g.lineTo(cx + k * 12 - OBR, cy + OBR); g.stroke();
      }
      for (let k = -4; k <= 4; k++) for (let j = -4; j <= 4; j++) {
        const x = cx + k * 12 + (j % 2 ? 6 : 0), y = cy + j * 12;
        if ((x - cx) ** 2 + (y - cy) ** 2 > OBR * OBR * 0.8) continue;
        g.fillStyle = `rgba(255,255,255,${0.12 + 0.3 * Math.max(0, 1 - Math.hypot(x - cx + 16, y - cy + 18) / OBR)})`;
        g.beginPath(); g.arc(x - 2, y - 2, 2.2, 0, TAU); g.fill();
      }
      g.restore();
      specular(g, cx - 15, cy - 18, 11);
      break;
    }
    case 'teardrop': {
      drawCap(g, cx, 12, 16);
      g.beginPath();
      g.moveTo(cx, 24);
      g.bezierCurveTo(cx + 14, 30, cx + 46, 74, cx + 40, 104);
      g.bezierCurveTo(cx + 34, 128, cx + 8, 132, cx, 142);
      g.bezierCurveTo(cx - 8, 132, cx - 34, 128, cx - 40, 104);
      g.bezierCurveTo(cx - 46, 74, cx - 14, 30, cx, 24);
      g.closePath();
      g.fillStyle = ballGradient(g, cx, 96, 46, rgb, true); g.fill();
      specular(g, cx - 16, 84, 12);
      g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(cx + 22, 70); g.quadraticCurveTo(cx + 34, 100, cx + 24, 122); g.stroke();
      break;
    }
  }
}

// which drawing stands for a type in a finish (the 2D sprites only tell glitter and matte apart)
function spriteKind(type, finish) {
  const ball = type === 'bauble' || type === 'matte' || type === 'ribbed' || type === 'quilted';
  if (finish === 'glitter' && ball) return 'glitter';
  if (finish === 'frosted' && (type === 'bauble' || type === 'matte')) return 'matte';
  if (type === 'matte' && finish === 'mirror') return 'bauble';
  return type;
}
/* Returns { lit, dark } sprites for an ornament. Dark = room lights off look. */
export function ornamentSprite(type, colorHex, finish) {
  if (type === 'glitter') { type = 'matte'; finish = finish || 'glitter'; }
  const kind = spriteKind(type, finish || 'mirror'), k = kind + colorHex;
  if (sprites.orn.has(k)) return sprites.orn.get(k);
  const rgb = hexToRgb(colorHex);
  const lit = makeCanvas(OW, OH);
  drawOrnament(lit.getContext('2d'), kind, rgb);
  const dark = makeCanvas(OW, OH);
  const dg = dark.getContext('2d');
  dg.drawImage(lit, 0, 0);
  dg.globalCompositeOperation = 'source-atop';
  dg.fillStyle = 'rgba(8,6,12,0.5)'; dg.fillRect(0, 0, OW, OH);
  // warm reflection of the tree lights
  const gr = dg.createRadialGradient(OW / 2 - 14, 56, 0, OW / 2 - 14, 56, 30);
  gr.addColorStop(0, 'rgba(255,214,150,0.75)'); gr.addColorStop(1, 'rgba(255,200,120,0)');
  dg.fillStyle = gr; dg.fillRect(0, 0, OW, OH);
  const v = { lit, dark };
  sprites.orn.set(k, v);
  return v;
}

/* ---------- toppers: 256 x 256, centre (128,128) ---------- */
export function drawTopper(g, type, rgb) {
  const c = 128;
  g.lineJoin = 'round'; g.lineCap = 'round';
  if (type === 'star') {
    // thin brushed-metal star with a subtle bevel
    bevelStar(g, c, c + 6, 104, 40, 5, mulC(rgb, 0.92));
    g.save(); starPath(g, c, c + 6, 104, 40, 5); g.clip();
    const rnd = mulberry32(5);
    for (let k = 0; k < 160; k++) { g.strokeStyle = `rgba(255,240,200,${0.05 + rnd() * 0.08})`; g.lineWidth = 1; const y = rnd() * 256; g.beginPath(); g.moveTo(0, y); g.lineTo(256, y + (rnd() - 0.5) * 6); g.stroke(); }
    g.restore();
    g.strokeStyle = rgba(mulC(rgb, 0.6)); g.lineWidth = 2.5; starPath(g, c, c + 6, 104, 40, 5); g.stroke();
  } else if (type === 'north') {
    bevelStar(g, c, c, 116, 22, 4, rgb, -Math.PI / 2);
    bevelStar(g, c, c, 62, 18, 4, mixC(rgb, [255, 255, 255], 0.3), -Math.PI / 4);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(c, c, 13, 0, TAU); g.fill();
  } else if (type === 'angel') {
    // wings
    for (const sd of [-1, 1]) {
      g.beginPath();
      g.moveTo(c + sd * 8, c - 18);
      g.bezierCurveTo(c + sd * 70, c - 90, c + sd * 112, c - 40, c + sd * 98, c + 30);
      g.bezierCurveTo(c + sd * 70, c + 10, c + sd * 40, c + 20, c + sd * 12, c + 10);
      g.closePath();
      const wg = g.createLinearGradient(c, c - 80, c + sd * 100, c + 30);
      wg.addColorStop(0, rgba(mixC(rgb, [255, 255, 255], 0.65))); wg.addColorStop(1, rgba(mulC(rgb, 0.85)));
      g.fillStyle = wg; g.fill();
      g.strokeStyle = rgba(mulC(rgb, 0.6), 0.6); g.lineWidth = 2;
      for (let k = 1; k <= 3; k++) { g.beginPath(); g.moveTo(c + sd * 14, c - 4 + k * 2); g.quadraticCurveTo(c + sd * (40 + k * 16), c - 50 + k * 18, c + sd * (60 + k * 12), c + k * 4); g.stroke(); }
    }
    // gown
    g.beginPath(); g.moveTo(c, c - 30); g.bezierCurveTo(c + 30, c - 20, c + 46, c + 70, c + 60, c + 118);
    g.quadraticCurveTo(c, c + 128, c - 60, c + 118); g.bezierCurveTo(c - 46, c + 70, c - 30, c - 20, c, c - 30); g.closePath();
    const gg = g.createLinearGradient(c - 60, 0, c + 60, 0);
    gg.addColorStop(0, '#d8d2c6'); gg.addColorStop(0.4, '#ffffff'); gg.addColorStop(1, '#cfc8bb');
    g.fillStyle = gg; g.fill();
    g.strokeStyle = rgba(rgb); g.lineWidth = 5; g.beginPath(); g.moveTo(c - 56, c + 112); g.quadraticCurveTo(c, c + 122, c + 56, c + 112); g.stroke();
    // head + halo
    g.fillStyle = '#ffe2c8'; g.beginPath(); g.arc(c, c - 46, 20, 0, TAU); g.fill();
    g.fillStyle = '#ffd36b'; g.beginPath(); g.arc(c, c - 54, 18, Math.PI, TAU); g.fill();
    g.strokeStyle = rgba(mixC(rgb, [255, 255, 200], 0.3)); g.lineWidth = 6; g.beginPath(); g.ellipse(c, c - 80, 26, 8, 0, 0, TAU); g.stroke();
  } else if (type === 'bow') {
    const col = rgb;
    for (const sd of [-1, 1]) {
      // tails
      g.beginPath(); g.moveTo(c + sd * 6, c + 10); g.quadraticCurveTo(c + sd * 30, c + 70, c + sd * 22, c + 124);
      g.lineTo(c + sd * 44, c + 110); g.quadraticCurveTo(c + sd * 46, c + 60, c + sd * 18, c + 6); g.closePath();
      g.fillStyle = rgba(mulC(col, 0.8)); g.fill();
      // loops
      g.beginPath(); g.moveTo(c, c);
      g.bezierCurveTo(c + sd * 40, c - 90, c + sd * 120, c - 60, c + sd * 104, c - 4);
      g.bezierCurveTo(c + sd * 96, c + 30, c + sd * 40, c + 24, c, c);
      g.closePath();
      const lg = g.createLinearGradient(c, c - 70, c + sd * 110, c + 20);
      lg.addColorStop(0, rgba(mixC(col, [255, 255, 255], 0.35))); lg.addColorStop(0.6, rgba(col)); lg.addColorStop(1, rgba(mulC(col, 0.55)));
      g.fillStyle = lg; g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(c + sd * 20, c - 22); g.quadraticCurveTo(c + sd * 60, c - 66, c + sd * 92, c - 30); g.stroke();
    }
    g.fillStyle = rgba(mulC(col, 0.9)); g.beginPath(); g.roundRect ? g.roundRect(c - 18, c - 18, 36, 34, 10) : g.rect(c - 18, c - 18, 36, 34); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.3)'; g.fillRect(c - 12, c - 14, 8, 26);
  } else if (type === 'snowflake') {
    const col = mixC(rgb, [255, 255, 255], 0.45);
    for (const [lw, cc] of [[16, mulC(col, 0.6)], [8, col]]) {
      g.strokeStyle = rgba(cc); g.lineWidth = lw;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 2;
        g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a) * 112, c + Math.sin(a) * 112); g.stroke();
        for (const q of [0.42, 0.7]) {
          const bx = c + Math.cos(a) * 112 * q, by = c + Math.sin(a) * 112 * q;
          for (const sd of [-1, 1]) { const b = a + sd * 0.8, bl = 36 * (1.2 - q); g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + Math.cos(b) * bl, by + Math.sin(b) * bl); g.stroke(); }
        }
      }
    }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(c, c, 14, 0, TAU); g.fill();
  }
}
export function topperSprite(type, colorHex) {
  const k = type + colorHex;
  if (sprites.topper.has(k)) return sprites.topper.get(k);
  const rgb = hexToRgb(colorHex);
  const lit = makeCanvas(256, 256);
  drawTopper(lit.getContext('2d'), type, rgb);
  const dark = makeCanvas(256, 256);
  const dg = dark.getContext('2d');
  dg.drawImage(lit, 0, 0);
  dg.globalCompositeOperation = 'source-atop';
  dg.fillStyle = 'rgba(10,8,20,0.45)'; dg.fillRect(0, 0, 256, 256);
  const v = { lit, dark };
  sprites.topper.set(k, v);
  return v;
}
