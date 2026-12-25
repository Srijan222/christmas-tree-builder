import { TAU, TRUNK_H, lerp, makeCanvas, mixC, mulC, mulberry32, rgba } from './core.js';

/* =====================================================================
   Views: a view is a canvas + layout + pre-rendered room.
   The room is composed around the tree (fireplace left, window right):
   the "Fireside Living Room".
   ===================================================================== */
export function computeLayout(W, H, panelL, panelB, topInset) {
  const x0 = panelL;
  const stageW = Math.max(200, W - panelL);
  const stageH = Math.max(200, H - panelB);
  const L = { W, H, x0, stageW, stageH };
  const top = topInset;
  const fullH = 1.13 + TRUNK_H;                       // trunk base → topper tip, in tree units
  let S = (stageH * 0.93 - top) / (fullH + 0.24);
  S = Math.min(S, (stageW * 0.86) / 1.25);
  L.S = S;
  L.cx = x0 + stageW * (stageW > 760 ? 0.6 : 0.5);
  const baseY = top + S * fullH;
  L.baseY = baseY;
  L.cy = baseY - (0.5 + TRUNK_H) * S;
  L.floorY = baseY - S * 0.2;                         // where the back wall meets the floor
  L.ceilY = Math.max(0, L.floorY - S * 1.62);
  // stone chimney breast with the fireplace
  const fw = S * 0.78;
  const fx = L.cx - S * 1.02;
  L.chimney = { x: fx - fw / 2, w: fw, cx: fx };
  L.mantelY = L.floorY - S * 0.6;
  const bw = S * 0.44, bh = S * 0.4;
  L.firebox = { x: fx - bw / 2, y: L.floorY - S * 0.045 - bh, w: bw, h: bh };
  L.firebox.logTop = L.firebox.y + bh * 0.78;
  // window to the right of the tree
  const ww = S * 0.42;
  L.win = { x: L.cx + S * 0.64, y: L.floorY - S * 1.2, w: ww, h: S * 0.98 };
  L.chair = { x: L.cx + S * 1.24, y: L.floorY + S * 0.02 };
  return L;
}

export function createView(cssW, cssH, dpr, panelL, panelB, topInset) {
  const v = { W: cssW, H: cssH, dpr, zoom: 1 };
  v.L = computeLayout(cssW, cssH, panelL, panelB, topInset);
  v.bg = makeCanvas(cssW * dpr, cssH * dpr);
  v.lightScale = 0.25;
  v.light = makeCanvas(Math.ceil(cssW * v.lightScale), Math.ceil(cssH * v.lightScale));
  v.vignette = null;
  renderRoom(v);
  return v;
}

/* ---------- drawing helpers ---------- */
export function stoneWall(g, x, y, w, h, S, rnd) {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = '#3e372f'; g.fillRect(x, y, w, h);           // mortar
  const rowH = S * 0.075;
  const palette = [[148, 136, 117], [166, 154, 134], [124, 113, 97], [182, 170, 148], [110, 100, 86], [140, 124, 104], [158, 140, 112]];
  for (let yy = y - rowH * 0.3, row = 0; yy < y + h; row++) {
    const rh = rowH * (0.75 + rnd() * 0.5);
    let xx = x - rnd() * rowH;
    while (xx < x + w) {
      const sw = S * (0.07 + rnd() * 0.11);
      const c = palette[Math.floor(rnd() * palette.length)];
      const gap = Math.max(1.5, S * 0.006);
      const sx = xx + gap, sy = yy + gap, sW = sw - gap * 2, sH = rh - gap * 2;
      const r = Math.min(sW, sH) * (0.25 + rnd() * 0.2);
      const gr = g.createLinearGradient(sx, sy, sx + sW * 0.3, sy + sH);
      gr.addColorStop(0, rgba(mulC(c, 1.12))); gr.addColorStop(1, rgba(mulC(c, 0.8)));
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(sx + r, sy + rnd() * 2);
      g.lineTo(sx + sW - r, sy + rnd() * 2);
      g.quadraticCurveTo(sx + sW, sy, sx + sW - rnd() * 2, sy + r);
      g.lineTo(sx + sW - rnd() * 3, sy + sH - r);
      g.quadraticCurveTo(sx + sW, sy + sH, sx + sW - r, sy + sH - rnd() * 2);
      g.lineTo(sx + r, sy + sH);
      g.quadraticCurveTo(sx, sy + sH, sx + rnd() * 2, sy + sH - r);
      g.lineTo(sx + rnd() * 2, sy + r);
      g.quadraticCurveTo(sx, sy, sx + r, sy + rnd() * 2);
      g.closePath(); g.fill();
      // speckle texture
      for (let k = 0; k < 6; k++) {
        g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
        g.fillRect(sx + rnd() * sW, sy + rnd() * sH, 2 + rnd() * 5, 1 + rnd() * 2);
      }
      g.fillStyle = 'rgba(255,245,225,0.1)'; g.fillRect(sx + r * 0.6, sy + 1, sW - r * 1.2, Math.max(1, sH * 0.08));
      xx += sw;
    }
    yy += rh;
  }
  g.restore();
}

export function bookshelf(g, x, y, w, h, S, rnd) {
  if (w < 10) return;
  const wood = [44, 36, 30];
  g.fillStyle = rgba(wood); g.fillRect(x, y, w, h);
  const frame = Math.max(4, S * 0.022);
  const cabH = h * 0.27;
  const shelfTop = y + frame, shelfBot = y + h - cabH;
  const nShelves = Math.max(3, Math.round((shelfBot - shelfTop) / (S * 0.2)));
  const sh = (shelfBot - shelfTop) / nShelves;
  const bookCols = [[110, 34, 30], [36, 50, 74], [47, 74, 53], [160, 128, 96], [90, 60, 40], [200, 184, 150], [30, 28, 26], [128, 52, 40], [70, 86, 96], [150, 100, 50]];
  for (let i = 0; i < nShelves; i++) {
    const sy = shelfTop + i * sh;
    // shelf back (darker), lit from the room
    const gr = g.createLinearGradient(0, sy, 0, sy + sh);
    gr.addColorStop(0, 'rgba(12,9,7,1)'); gr.addColorStop(1, 'rgba(34,27,22,1)');
    g.fillStyle = gr; g.fillRect(x + frame, sy, w - frame * 2, sh - frame * 0.6);
    // books
    let bx = x + frame + rnd() * S * 0.02;
    const end = x + w - frame;
    while (bx < end - 4) {
      if (rnd() < 0.08) { bx += S * (0.03 + rnd() * 0.05); continue; }
      const bw = S * (0.014 + rnd() * 0.022);
      if (bx + bw > end) break;
      const bh = (sh - frame) * (0.62 + rnd() * 0.32);
      const c = bookCols[Math.floor(rnd() * bookCols.length)];
      const by = sy + sh - frame * 0.6 - bh;
      const lean = rnd() < 0.06 ? (rnd() - 0.5) * 0.3 : 0;
      g.save(); g.translate(bx + bw / 2, by + bh); g.rotate(lean);
      const bg = g.createLinearGradient(-bw / 2, 0, bw / 2, 0);
      bg.addColorStop(0, rgba(mulC(c, 0.7))); bg.addColorStop(0.4, rgba(mulC(c, 1.08))); bg.addColorStop(1, rgba(mulC(c, 0.6)));
      g.fillStyle = bg; g.fillRect(-bw / 2, -bh, bw, bh);
      g.fillStyle = 'rgba(220,190,120,0.35)';
      if (rnd() < 0.6) { g.fillRect(-bw / 2 + 1, -bh * 0.82, bw - 2, Math.max(1, bh * 0.02)); g.fillRect(-bw / 2 + 1, -bh * 0.22, bw - 2, Math.max(1, bh * 0.02)); }
      g.restore();
      bx += bw + 0.5;
    }
    // shelf board
    g.fillStyle = rgba(mulC(wood, 1.25)); g.fillRect(x + frame, sy + sh - frame * 0.6, w - frame * 2, frame * 0.6);
    g.fillStyle = 'rgba(255,230,190,0.08)'; g.fillRect(x + frame, sy + sh - frame * 0.6, w - frame * 2, 1);
  }
  // lower cabinet doors
  const cy = y + h - cabH;
  g.fillStyle = rgba(mulC(wood, 1.15)); g.fillRect(x, cy, w, cabH);
  const doors = Math.max(1, Math.round(w / (S * 0.32)));
  const dw = (w - frame * 2) / doors;
  for (let d = 0; d < doors; d++) {
    const dx = x + frame + d * dw;
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2; g.strokeRect(dx + 3, cy + frame, dw - 6, cabH - frame * 2);
    g.strokeStyle = 'rgba(255,220,180,0.07)'; g.lineWidth = 1; g.strokeRect(dx + 8, cy + frame + 5, dw - 16, cabH - frame * 2 - 10);
    g.fillStyle = '#b8924a'; g.beginPath(); g.arc(dx + (d % 2 ? 10 : dw - 10), cy + cabH * 0.25, Math.max(2, S * 0.006), 0, TAU); g.fill();
  }
  // side frame
  g.fillStyle = rgba(mulC(wood, 0.8)); g.fillRect(x, y, frame, h); g.fillRect(x + w - frame, y, frame, h);
}

export function renderRoom(v) {
  const { W, H, L } = v;
  const g = v.bg.getContext('2d');
  g.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const S = L.S;
  const rnd = mulberry32(77);

  /* ---- ceiling + wall ---- */
  g.fillStyle = '#e9dfcc'; g.fillRect(0, 0, W, L.ceilY);
  let gr = g.createLinearGradient(0, L.ceilY, 0, L.floorY);
  gr.addColorStop(0, '#cdbd9f'); gr.addColorStop(0.5, '#ddd0b6'); gr.addColorStop(1, '#cbbb9c');
  g.fillStyle = gr; g.fillRect(0, L.ceilY, W, L.floorY - L.ceilY);
  // warm lamp wash across the wall
  gr = g.createRadialGradient(L.cx - S * 0.3, L.floorY - S * 0.9, S * 0.1, L.cx - S * 0.3, L.floorY - S * 0.9, S * 2.2);
  gr.addColorStop(0, 'rgba(255,228,180,0.28)'); gr.addColorStop(1, 'rgba(255,228,180,0)');
  g.fillStyle = gr; g.fillRect(0, L.ceilY, W, L.floorY - L.ceilY);
  // crown molding
  const cm = Math.max(6, S * 0.03);
  gr = g.createLinearGradient(0, L.ceilY, 0, L.ceilY + cm);
  gr.addColorStop(0, '#f4ecdd'); gr.addColorStop(1, '#bfae90');
  g.fillStyle = gr; g.fillRect(0, L.ceilY, W, cm);
  // baseboard
  const bb = Math.max(6, S * 0.045);
  g.fillStyle = '#2f2722'; g.fillRect(0, L.floorY - bb, W, bb);

  /* ---- dark glossy hardwood ---- */
  gr = g.createLinearGradient(0, L.floorY, 0, H);
  gr.addColorStop(0, '#2a1a10'); gr.addColorStop(0.45, '#45291a'); gr.addColorStop(1, '#5c3722');
  g.fillStyle = gr; g.fillRect(0, L.floorY, W, H - L.floorY);
  g.save(); g.beginPath(); g.rect(0, L.floorY, W, H - L.floorY); g.clip();
  const vpx = L.cx - S * 0.2, vpy = L.floorY - S * 2.4;
  for (let i = -40; i <= 40; i++) {
    const bx = vpx + i * S * 0.16;
    const t0 = (L.floorY - vpy) / (H - vpy);
    g.strokeStyle = 'rgba(10,5,2,0.5)'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(vpx + (bx - vpx) * t0, L.floorY); g.lineTo(bx, H); g.stroke();
  }
  for (let i = 0; i < 220; i++) {
    const yy = L.floorY + Math.pow(rnd(), 0.9) * (H - L.floorY);
    const k = (yy - vpy) / (H - vpy);
    const xx = vpx + (rnd() * 2 - 1) * W * 1.3 * k;
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,200,150,0.05)' : 'rgba(0,0,0,0.12)';
    g.fillRect(xx, yy, 70 * k + 12, 1.5 + 2.5 * k);
  }
  // window reflection streaks on the floor
  gr = g.createLinearGradient(0, L.floorY, 0, H);
  gr.addColorStop(0, 'rgba(120,150,200,0.0)'); gr.addColorStop(0.2, 'rgba(120,150,200,0.12)'); gr.addColorStop(1, 'rgba(120,150,200,0)');
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(L.win.x, L.floorY); g.lineTo(L.win.x + L.win.w, L.floorY); g.lineTo(L.win.x + L.win.w * 1.6, H); g.lineTo(L.win.x + L.win.w * 0.4, H); g.closePath(); g.fill();
  g.restore();
  gr = g.createLinearGradient(0, L.floorY, 0, L.floorY + S * 0.08);
  gr.addColorStop(0, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, L.floorY, W, S * 0.08);

  /* ---- built-in bookshelves ---- */
  const C = L.chimney;
  const shelfTop = L.ceilY + cm;
  const shelfH = L.floorY - shelfTop;
  bookshelf(g, Math.max(-10, C.x - S * 0.95), shelfTop, Math.min(S * 0.95, C.x + 10), shelfH, S, rnd);
  const rsX = C.x + C.w, rsW = Math.max(0, L.cx - S * 0.12 - rsX);
  bookshelf(g, rsX, shelfTop + S * 0.03, rsW, shelfH - S * 0.03, S, rnd);

  /* ---- stone chimney breast ---- */
  stoneWall(g, C.x, L.ceilY, C.w, L.floorY - L.ceilY + 2, S, rnd);
  // side shading for depth
  gr = g.createLinearGradient(C.x, 0, C.x + C.w, 0);
  gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(0.12, 'rgba(0,0,0,0)'); gr.addColorStop(0.88, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.4)');
  g.fillStyle = gr; g.fillRect(C.x, L.ceilY, C.w, L.floorY - L.ceilY);

  /* ---- firebox (brick) ---- */
  const B = L.firebox;
  g.fillStyle = '#2b1610'; g.fillRect(B.x - S * 0.02, B.y - S * 0.02, B.w + S * 0.04, B.h + S * 0.02);
  g.save();
  g.beginPath(); g.rect(B.x, B.y, B.w, B.h); g.clip();
  g.fillStyle = '#5a2a1a'; g.fillRect(B.x, B.y, B.w, B.h);
  const brH = Math.max(5, B.h / 12), brW = brH * 2.6;
  for (let row = 0, yy = B.y; yy < B.y + B.h; row++, yy += brH) {
    for (let xx = B.x - (row % 2) * brW / 2; xx < B.x + B.w; xx += brW) {
      const c = mixC([150, 62, 38], [110, 44, 28], rnd());
      g.fillStyle = rgba(c); g.fillRect(xx + 1, yy + 1, brW - 2, brH - 2);
    }
  }
  // inner side walls (perspective)
  g.fillStyle = 'rgba(20,8,4,0.55)';
  g.beginPath(); g.moveTo(B.x, B.y); g.lineTo(B.x + B.w * 0.16, B.y + B.h * 0.12); g.lineTo(B.x + B.w * 0.16, B.y + B.h); g.lineTo(B.x, B.y + B.h); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(B.x + B.w, B.y); g.lineTo(B.x + B.w * 0.84, B.y + B.h * 0.12); g.lineTo(B.x + B.w * 0.84, B.y + B.h); g.lineTo(B.x + B.w, B.y + B.h); g.closePath(); g.fill();
  gr = g.createLinearGradient(0, B.y, 0, B.y + B.h);
  gr.addColorStop(0, 'rgba(0,0,0,0.88)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0.15)');
  g.fillStyle = gr; g.fillRect(B.x, B.y, B.w, B.h);
  // grate + logs
  const lt = B.logTop;
  g.fillStyle = '#121212';
  g.fillRect(B.x + B.w * 0.18, lt + B.h * 0.12, B.w * 0.64, Math.max(3, B.h * 0.03));
  for (let k = 0; k < 6; k++) g.fillRect(B.x + B.w * (0.2 + k * 0.12), lt + B.h * 0.02, Math.max(2, B.w * 0.015), B.h * 0.12);
  const logs = [[0.24, 0.76, 0.07, -0.05], [0.3, 0.7, 0.0, 0.07], [0.38, 0.64, -0.07, -0.02]];
  for (const [a, b, dy, rot] of logs) {
    g.save();
    g.translate(B.x + B.w * (a + b) / 2, lt + B.h * dy + B.h * 0.05); g.rotate(rot);
    const lw = B.w * (b - a), lh = B.h * 0.1;
    gr = g.createLinearGradient(0, -lh / 2, 0, lh / 2);
    gr.addColorStop(0, '#3a2a1e'); gr.addColorStop(0.5, '#22170f'); gr.addColorStop(1, '#0e0906');
    g.fillStyle = gr; g.beginPath(); g.roundRect ? g.roundRect(-lw / 2, -lh / 2, lw, lh, lh / 2) : g.rect(-lw / 2, -lh / 2, lw, lh); g.fill();
    g.fillStyle = '#8a6a48'; g.beginPath(); g.ellipse(lw / 2 - lh * 0.15, 0, lh * 0.22, lh * 0.46, 0, 0, TAU); g.fill();
    g.restore();
  }
  g.restore();

  /* ---- hearth slab ---- */
  const hx = C.x - S * 0.05, hw = C.w + S * 0.1, hy = L.floorY;
  g.fillStyle = '#4e4840';
  g.beginPath(); g.moveTo(hx, hy - S * 0.045); g.lineTo(hx + hw, hy - S * 0.045); g.lineTo(hx + hw + S * 0.06, hy + S * 0.08); g.lineTo(hx - S * 0.06, hy + S * 0.08); g.closePath(); g.fill();
  g.fillStyle = '#665e54'; g.fillRect(hx - S * 0.06, hy + S * 0.08, hw + S * 0.12, S * 0.025);
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(hx - S * 0.06, hy + S * 0.105, hw + S * 0.12, S * 0.01);
  // fire tools (black iron) on the right of the firebox
  g.strokeStyle = '#151515'; g.lineWidth = Math.max(2, S * 0.007);
  const tx = B.x + B.w + S * 0.04;
  for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(tx + k * S * 0.012, B.y + B.h * 0.1); g.lineTo(tx + k * S * 0.012, hy - S * 0.05); g.stroke(); }
  g.beginPath(); g.moveTo(tx - S * 0.01, B.y + B.h * 0.08); g.lineTo(tx + S * 0.035, B.y + B.h * 0.08); g.stroke();
  // firewood stack at the hearth corner
  const fwx = hx - S * 0.02, fwy = hy + S * 0.06;
  for (let r = 0; r < 3; r++) for (let c2 = 0; c2 < 4 - r; c2++) {
    const lx = fwx + c2 * S * 0.032 + r * S * 0.016, ly = fwy - r * S * 0.028;
    g.fillStyle = '#7a5a3c'; g.beginPath(); g.ellipse(lx, ly, S * 0.016, S * 0.014, 0, 0, TAU); g.fill();
    g.strokeStyle = '#a3825c'; g.lineWidth = 1; g.beginPath(); g.ellipse(lx, ly, S * 0.009, S * 0.007, 0, 0, TAU); g.stroke();
  }

  /* ---- reclaimed-wood mantel beam with pine and candles ---- */
  const my = L.mantelY, mh = S * 0.06, mx = C.x - S * 0.06, mw = C.w + S * 0.12;
  gr = g.createLinearGradient(0, my, 0, my + mh);
  gr.addColorStop(0, '#8a6444'); gr.addColorStop(0.5, '#6a4a30'); gr.addColorStop(1, '#3f2a1a');
  g.fillStyle = gr; g.fillRect(mx, my, mw, mh);
  g.strokeStyle = 'rgba(30,18,10,0.45)'; g.lineWidth = 1;
  for (let k = 0; k < 7; k++) { const yy = my + mh * (0.15 + k * 0.12); g.beginPath(); g.moveTo(mx, yy); g.bezierCurveTo(mx + mw * 0.3, yy + 2, mx + mw * 0.6, yy - 2, mx + mw, yy + 1); g.stroke(); }
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(mx + 4, my + mh, mw - 8, S * 0.012);
  // pine garland on the mantel
  for (let i = 0; i < 70; i++) {
    const t = i / 69;
    const x = mx + mw * 0.05 + t * mw * 0.9;
    const y = my - S * 0.004 + (rnd() - 0.5) * S * 0.014;
    const len = S * (0.035 + rnd() * 0.03), ang = (rnd() - 0.5) * 1.2;
    g.strokeStyle = rgba(mixC([16, 40, 24], [44, 80, 46], rnd())); g.lineWidth = Math.max(1, S * 0.004);
    for (let n = 0; n < 6; n++) { const a = ang + (n - 2.5) * 0.35; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len * 0.5); g.stroke(); }
  }
  // candle bodies (flames are animated per frame)
  v.candles = [];
  const candleXs = [0.16, 0.3, 0.66, 0.8];
  candleXs.forEach((q, i) => {
    const cw = S * 0.032, ch = S * (0.06 + (i % 2) * 0.035);
    const cx = mx + mw * q, cyb = my;
    gr = g.createLinearGradient(cx - cw / 2, 0, cx + cw / 2, 0);
    gr.addColorStop(0, '#d9cfbd'); gr.addColorStop(0.45, '#fbf6ea'); gr.addColorStop(1, '#c9bda7');
    g.fillStyle = gr; g.fillRect(cx - cw / 2, cyb - ch, cw, ch);
    g.fillStyle = '#efe6d4'; g.beginPath(); g.ellipse(cx, cyb - ch, cw / 2, cw * 0.14, 0, 0, TAU); g.fill();
    g.strokeStyle = '#222'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx, cyb - ch); g.lineTo(cx, cyb - ch - S * 0.008); g.stroke();
    v.candles.push({ x: cx, y: cyb - ch - S * 0.008, s: S });
  });

  /* ---- window with linen curtains ---- */
  const Wn = L.win;
  if (Wn.x < W) {
    const fr = Math.max(5, Wn.w * 0.06);
    // frame + sill
    g.fillStyle = '#2a201a'; g.fillRect(Wn.x - fr, Wn.y - fr, Wn.w + fr * 2, Wn.h + fr * 2);
    g.fillStyle = '#3a2e25'; g.fillRect(Wn.x - fr * 1.8, Wn.y + Wn.h + fr * 0.5, Wn.w + fr * 3.6, fr * 0.9);
    // night sky
    gr = g.createLinearGradient(0, Wn.y, 0, Wn.y + Wn.h);
    gr.addColorStop(0, '#08142e'); gr.addColorStop(0.55, '#123a78'); gr.addColorStop(1, '#2b5aa0');
    g.fillStyle = gr; g.fillRect(Wn.x, Wn.y, Wn.w, Wn.h);
    gr = g.createRadialGradient(Wn.x + Wn.w * 0.5, Wn.y + Wn.h * 0.7, 0, Wn.x + Wn.w * 0.5, Wn.y + Wn.h * 0.7, Wn.w);
    gr.addColorStop(0, 'rgba(120,170,255,0.25)'); gr.addColorStop(1, 'rgba(120,170,255,0)');
    g.fillStyle = gr; g.fillRect(Wn.x, Wn.y, Wn.w, Wn.h);
    // muntins: 3 columns × 4 rows
    g.fillStyle = '#2a201a';
    const mt = Math.max(2.5, fr * 0.5);
    for (const k of [1 / 3, 2 / 3]) g.fillRect(Wn.x + Wn.w * k - mt / 2, Wn.y, mt, Wn.h);
    for (const k of [0.25, 0.5, 0.75]) g.fillRect(Wn.x, Wn.y + Wn.h * k - mt / 2, Wn.w, mt);
    g.fillRect(Wn.x, Wn.y + Wn.h * 0.5 - mt, Wn.w, mt * 2);
    // curtains on a black rod
    const rodY = Wn.y - fr * 3.2;
    g.fillStyle = '#141414'; g.fillRect(Wn.x - Wn.w * 0.55, rodY, Wn.w * 2.1, Math.max(3, S * 0.008));
    for (const ex of [Wn.x - Wn.w * 0.55, Wn.x + Wn.w * 1.55]) { g.beginPath(); g.arc(ex, rodY + 1.5, Math.max(3, S * 0.012), 0, TAU); g.fill(); }
    for (const sd of [-1, 1]) {
      const cw = Wn.w * 0.42;
      const x0c = sd < 0 ? Wn.x - cw - fr * 0.3 : Wn.x + Wn.w + fr * 0.3;
      const folds = 7;
      for (let f = 0; f < folds; f++) {
        const fx0 = x0c + (f / folds) * cw, fx1 = x0c + ((f + 1) / folds) * cw;
        const gg = g.createLinearGradient(fx0, 0, fx1, 0);
        gg.addColorStop(0, '#b9ad98'); gg.addColorStop(0.45, '#ece3d2'); gg.addColorStop(1, '#c7bba6');
        g.fillStyle = gg; g.fillRect(fx0, rodY, fx1 - fx0 + 0.5, L.floorY - rodY + S * 0.02);
      }
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(sd < 0 ? x0c + cw - 3 : x0c, rodY, 3, L.floorY - rodY);
    }
  }

  /* ---- leather armchair with a knit throw ---- */
  const ch = L.chair;
  if (ch.x < W + S * 0.2) {
    const cx = ch.x, cy = ch.y, s = S;
    const leather = [104, 56, 32];
    const lg = (x0, y0, x1, y1, k) => { const q = g.createLinearGradient(x0, y0, x1, y1); q.addColorStop(0, rgba(mulC(leather, 1.25 * k))); q.addColorStop(1, rgba(mulC(leather, 0.6 * k))); return q; };
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(cx + s * 0.12, cy + s * 0.11, s * 0.36, s * 0.05, 0, 0, TAU); g.fill();
    g.fillStyle = lg(cx, cy - s * 0.5, cx, cy, 1);       // back
    g.beginPath(); g.roundRect ? g.roundRect(cx - s * 0.02, cy - s * 0.52, s * 0.42, s * 0.42, s * 0.06) : g.rect(cx - s * 0.02, cy - s * 0.52, s * 0.42, s * 0.42); g.fill();
    g.fillStyle = lg(cx, cy - s * 0.2, cx, cy + s * 0.05, 1.05);  // seat
    g.beginPath(); g.roundRect ? g.roundRect(cx - s * 0.06, cy - s * 0.2, s * 0.5, s * 0.26, s * 0.05) : g.rect(cx - s * 0.06, cy - s * 0.2, s * 0.5, s * 0.26); g.fill();
    g.fillStyle = lg(cx - s * 0.12, cy - s * 0.3, cx, cy + s * 0.08, 1.15); // arm
    g.beginPath(); g.roundRect ? g.roundRect(cx - s * 0.13, cy - s * 0.32, s * 0.14, s * 0.4, s * 0.06) : g.rect(cx - s * 0.13, cy - s * 0.32, s * 0.14, s * 0.4); g.fill();
    g.fillStyle = 'rgba(255,220,180,0.18)'; g.fillRect(cx - s * 0.11, cy - s * 0.3, s * 0.03, s * 0.3);
    // throw
    g.fillStyle = '#d8d0c2';
    g.beginPath(); g.moveTo(cx + s * 0.12, cy - s * 0.5); g.lineTo(cx + s * 0.4, cy - s * 0.48); g.lineTo(cx + s * 0.42, cy - s * 0.12); g.quadraticCurveTo(cx + s * 0.28, cy - s * 0.06, cx + s * 0.16, cy - s * 0.16); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(120,110,95,0.5)'; g.lineWidth = Math.max(1, s * 0.004);
    for (let k = 0; k < 8; k++) { const xx = cx + s * (0.15 + k * 0.032); g.beginPath(); g.moveTo(xx, cy - s * 0.49); g.lineTo(xx + s * 0.01, cy - s * 0.14); g.stroke(); }
    g.fillStyle = '#1a1410'; g.fillRect(cx - s * 0.1, cy + s * 0.06, s * 0.02, s * 0.05); g.fillRect(cx + s * 0.38, cy + s * 0.06, s * 0.02, s * 0.05);
  }

  /* ---- Persian rug (front right) ---- */
  const rugCx = L.cx + S * 0.7, rugY = L.baseY + S * 0.1;
  const rw = S * 1.5, rh = S * 0.3;
  const quad = (k) => [[rugCx - rw * 0.42 * k, rugY - rh * 0.5 * k], [rugCx + rw * 0.42 * k, rugY - rh * 0.5 * k], [rugCx + rw * 0.55 * k, rugY + rh * 0.5 * k], [rugCx - rw * 0.55 * k, rugY + rh * 0.5 * k]];
  const poly = (pts) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); };
  // Persian rug: border bands, repeating motifs, central medallion (all in floor perspective)
  const lerpQ = (k) => quad(k);
  poly(lerpQ(1)); g.fillStyle = '#5a1416'; g.fill();
  poly(lerpQ(0.93)); g.fillStyle = '#1b2238'; g.fill();
  poly(lerpQ(0.86)); g.fillStyle = '#7a1e1e'; g.fill();
  const onRug = (u, w) => { const q = quad(1); const top = [lerp(q[0][0], q[1][0], u), lerp(q[0][1], q[1][1], u)], bot = [lerp(q[3][0], q[2][0], u), lerp(q[3][1], q[2][1], u)]; return [lerp(top[0], bot[0], w), lerp(top[1], bot[1], w)]; };
  // border motifs
  for (let k = 0; k < 28; k++) {
    for (const w of [0.035, 0.965]) {
      const [x, y] = onRug((k + 0.5) / 28, w);
      g.fillStyle = k % 2 ? '#d4b27a' : '#c24a32';
      g.beginPath(); g.moveTo(x, y - S * 0.006); g.lineTo(x + S * 0.012, y); g.lineTo(x, y + S * 0.006); g.lineTo(x - S * 0.012, y); g.closePath(); g.fill();
    }
  }
  // field pattern
  for (let a = 0; a < 9; a++) for (let b = 0; b < 3; b++) {
    const [x, y] = onRug(0.1 + a * 0.1, 0.25 + b * 0.25);
    g.fillStyle = (a + b) % 2 ? 'rgba(214,178,122,0.75)' : 'rgba(40,58,92,0.85)';
    g.beginPath(); g.ellipse(x, y, S * 0.02, S * 0.007, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(236,220,186,0.6)'; g.beginPath(); g.ellipse(x, y, S * 0.006, S * 0.0025, 0, 0, TAU); g.fill();
  }
  // medallion
  const [mcx, mcy] = onRug(0.5, 0.5);
  for (const [rx, col] of [[0.16, '#1b2238'], [0.12, '#c9a86a'], [0.08, '#8a2420'], [0.035, '#e8d6b0']]) {
    g.fillStyle = col; g.beginPath(); g.moveTo(mcx, mcy - S * rx * 0.3); g.lineTo(mcx + S * rx, mcy); g.lineTo(mcx, mcy + S * rx * 0.3); g.lineTo(mcx - S * rx, mcy); g.closePath(); g.fill();
  }
  g.strokeStyle = '#d8c39a'; g.lineWidth = Math.max(1, S * 0.004); poly(quad(0.86)); g.stroke();

  /* ---- vignette ---- */
  gr = g.createRadialGradient(L.cx, L.cy, S * 0.3, L.cx, L.cy, Math.max(W, H) * 0.9);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(10,5,0,0.45)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);

  const vg = makeCanvas(W * v.lightScale, H * v.lightScale);
  const vgg = vg.getContext('2d');
  const vs = v.lightScale;
  const rg = vgg.createRadialGradient(L.cx * vs, L.cy * vs, S * 0.3 * vs, L.cx * vs, L.cy * vs, Math.max(W, H) * 0.8 * vs);
  rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(0.6, 'rgba(0,0,0,0.12)'); rg.addColorStop(1, 'rgba(0,0,0,0.6)');
  vgg.fillStyle = rg; vgg.fillRect(0, 0, vg.width, vg.height);
  v.vignette = vg;
}
