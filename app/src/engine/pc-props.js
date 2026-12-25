import * as pc from 'playcanvas';
import { TAU, clamp, mulberry32 } from './core.js';
import { addModel } from './pc-models.js';
import { sprayMeshes } from './pc-tree.js';
import { Geo, M4, MatBuf, R3, V, WR, canvasTex, catmull, gLathe, gPuffy, gRoundBox, gSphere, gTube, instanced, meshEntity, stdMat, toMesh } from './pc-util.js';

/* =====================================================================
   PlayCanvas renderer: Christmas props around the room.
   Procedural: stockings on the mantel, a fir wreath on the chimney, fireplace tools, a poinsettia on
   the window sill, frosted window glass. CC0 models (pc-models.js): mantel clock, picture frame,
   wooden lantern with a candle, side table with an oil lamp (a real light), wicker basket.
   ===================================================================== */
const add = (g, mat, parent, o = {}) => meshEntity(toMesh(g, { tangents: true }), mat, parent, o);

/* ---------- hand-knitted wool ---------- */
// Stockinette, 16 x 16 stitches per tile. Each stitch is a "V" of two plump legs that lean in and
// tuck under the next row; the plies of the yarn twist across each leg. H = height, S = which stitch.
const KN = 16, KS = 32, KW = KN * KS;
function knitField() {
  const H = new Float32Array(KW * KW), S = new Uint16Array(KW * KW), rnd = mulberry32(12);
  const jit = Float32Array.from({ length: KN * KN }, () => rnd());
  for (let y = 0; y < KW; y++) for (let x = 0; x < KW; x++) {
    const col = Math.floor(x / KS), fx = x / KS - col, row0 = Math.floor(y / KS);
    let best = 0, who = ((row0 % KN) * KN + col);
    for (let dr = -1; dr <= 1; dr++) {
      const row = row0 + dr, fy = y / KS - row, id = (((row % KN) + KN) % KN) * KN + col;
      for (const side of [-1, 1]) {
        const ang = -side * 0.5, ca = Math.cos(ang), sa = Math.sin(ang), px = fx - (0.5 + side * 0.22), py = fy - 0.5;
        const u = px * ca - py * sa, v = px * sa + py * ca, d = (u / 0.21) ** 2 + (v / 0.62) ** 2;
        if (d >= 1) continue;
        const ply = 0.9 + 0.1 * Math.sin((v * 2.2 + u * 1.4) * TAU * 3);
        const hgt = Math.sqrt(1 - d) * ply * (0.9 + 0.1 * jit[id]);
        if (hgt > best) { best = hgt; who = id; }
      }
    }
    H[y * KW + x] = best; S[y * KW + x] = who;
  }
  return { H, S };
}
// height field -> tangent-space normal map (tiles seamlessly)
function normalTex(H, w, h, k) {
  return canvasTex(w, h, (g) => {
    const img = g.createImageData(w, h), at = (x, y) => H[((y + h) % h) * w + ((x + w) % w)];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const nx = -(at(x + 1, y) - at(x - 1, y)) * k, ny = -(at(x, y + 1) - at(x, y - 1)) * k, l = Math.hypot(nx, ny, 1), o = (y * w + x) * 4;
      img.data[o] = 128 + 127 * nx / l; img.data[o + 1] = 128 + 127 * ny / l; img.data[o + 2] = 128 + 127 / l; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, { linear: true });
}
// colour: each stitch is knitted in one yarn (pattern(col, row) picks base or accent); the gaps
// between the legs fall into shadow, and every stitch is a shade lighter or darker than the next
function knitDiffuse(K, base, accent, pattern) {
  return canvasTex(KW, KW, (g) => {
    const img = g.createImageData(KW, KW), rnd = mulberry32(5), tone = Float32Array.from({ length: KN * KN }, () => 0.93 + rnd() * 0.1);
    for (let i = 0; i < KW * KW; i++) {
      const s = K.S[i], yarn = pattern(s % KN, (s / KN) | 0) ? accent : base, k = (0.4 + 0.6 * Math.pow(K.H[i], 0.55)) * tone[s], o = i * 4;
      img.data[o] = yarn[0] * k; img.data[o + 1] = yarn[1] * k; img.data[o + 2] = yarn[2] * k; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
}
// Fair Isle band: a row, a band of diamonds, a row, then a scatter of snow dots
const NORDIC = (c, r) => r === 0 || r === 10 || (r >= 2 && r <= 8 && [0, 3].includes(Math.abs((c % 8) - 3) + Math.abs(r - 5))) || (r === 13 && c % 4 === 1);
const STRIPES = (c, r) => r === 0 || r === 1 || r === 4;
const PLAIN = () => false;

// A flattened knitted tube along a path in the xy plane (cross-section an ellipse, flat = depth/width).
// rad(s, e) gives the radius at fraction s of the length, e metres from the end. dir = -1 mirrors in x.
function knitTube(pts, rad, flat, dir, vScale, capTop) {
  const g = new Geo(), n = pts.length, sides = 28, len = [0];
  for (let i = 1; i < n; i++) len.push(len[i - 1] + V.len(V.sub(pts[i], pts[i - 1])));
  const L = len[n - 1];
  for (let i = 0; i < n; i++) {
    const T = V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])), N = [-T[1], T[0], 0];
    const r = rad(len[i] / L, L - len[i]);
    // the seam runs down the back (against the chimney), out of sight
    for (let k = 0; k <= sides; k++) {
      const a = -Math.PI / 2 + (k / sides) * TAU, p = V.add(pts[i], V.add(V.mul(N, Math.cos(a) * r), [0, 0, Math.sin(a) * r * flat]));
      g.v([p[0] * dir, p[1], p[2]], [0, 0, 1], k / sides, len[i] * vScale);
    }
  }
  const tri = (a, b, c) => (dir > 0 ? g.i.push(a, b, c) : g.i.push(a, c, b));
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) { const a = i * (sides + 1) + k, b = a + sides + 1; tri(a, a + 1, b); tri(a + 1, b + 1, b); }
  if (capTop) {
    const c = g.v([pts[0][0] * dir, pts[0][1], pts[0][2]], [0, 1, 0], 0.5, 0);
    for (let k = 0; k < sides; k++) tri(c, k + 1, k);
  }
  return g.smoothNormals();
}
// A stocking hanging from its loop, toe to the right for dir = 1: the leg, round the heel, along the
// foot to a rounded toe, plus a knitted cuff folded over the top. Top of the cuff at y = 0.
function stockingGeo(dir) {
  const ctrl = [[0, 0], [0, -0.1], [0, -0.19], [0.008, -0.25], [0.04, -0.293], [0.095, -0.312], [0.16, -0.316], [0.215, -0.306], [0.238, -0.299]];
  const leg = catmull(ctrl.map(([x, y]) => [x, y, 0]), 8);
  const body = knitTube(leg, (s, e) => {
    // a little narrower mid-leg, fuller round the heel, then a rounded toe
    let r = 0.064 - 0.005 * Math.sin(Math.PI * clamp(s / 0.5, 0, 1)) + 0.006 * Math.exp(-(((s - 0.6) / 0.1) ** 2));
    r *= 1 + 0.02 * Math.sin(s * 47) * (1 - s);                                        // soft folds where it hangs
    return e < 0.07 ? r * Math.sqrt(Math.max(0, 1 - (1 - e / 0.07) ** 2)) : r;
  }, 0.44, dir, 9, false);
  const cuffPath = []; for (let j = 0; j <= 8; j++) cuffPath.push([0, 0.004 - j * 0.0115, 0]);
  const cuff = knitTube(cuffPath, (s) => 0.071 * (1.02 + 0.03 * Math.sin(Math.PI * s)) * (s < 0.1 ? 0.88 + 1.2 * s : 1), 0.5, dir, 9, true);
  return { body, cuff };
}
// A leaf or bract: a pointed blade from the stem (x = 0) to the tip (x = 1), half-width up to 0.5 in y,
// folded up along the midrib by `fold` and curling down toward the tip by `curl`, edges a little wavy.
function bladeGeo(fold, curl) {
  const g = new Geo(), NS = 10, NW = 6;
  for (let i = 0; i <= NS; i++) for (let j = 0; j <= NW; j++) {
    const s = i / NS, w = (j / NW) * 2 - 1;
    const hw = 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.72)), 0.85) * (1 - 0.2 * s) + 0.015 * (1 - s);
    g.v([s, w * hw * (1 + 0.05 * Math.sin(s * 19 + w)), Math.abs(w) * hw * fold - curl * s * s + 0.012 * Math.sin(s * 11) * w], [0, 0, 1], s, (w + 1) / 2);
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NW; j++) { const a = i * (NW + 1) + j, b = a + NW + 1; g.i.push(a, b, a + 1, a + 1, b, b + 1); }
  return g.smoothNormals();
}
// leaf colour with its veins: a midrib, and side veins sweeping out toward the tip (u along, v across)
function veinTex(base, vein) {
  return canvasTex(256, 128, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = x / w, t = ((y + 0.5) / h) * 2 - 1, at = Math.abs(t);
      const mid = Math.exp(-((t / (0.035 * (1.2 - s))) ** 2)), side = Math.pow(Math.abs(Math.cos((s * 8 - at * 1.6) * Math.PI)), 60) * (1 - at) * (s > 0.06 ? 0.75 : 0);
      const k = clamp(mid + side, 0, 1), shade = (0.9 + 0.1 * (1 - at)) * (0.96 + 0.04 * Math.sin(x * 0.37) * Math.sin(y * 0.53)), o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) img.data[o + c] = (base[c] + (vein[c] - base[c]) * k) * shade;
      img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
}
// pointed leaf, x from -0.5 (stem) to 0.5 (tip)
function leafOutline(n = 20, fat = 0.22) {
  const o = [];
  for (let k = 0; k < n; k++) { const t = k / n, a = t * TAU, x = -Math.cos(a) * 0.5, w = Math.sin(a) * fat * Math.pow(Math.sin(Math.PI * (x + 0.5)), 0.7); o.push([x, w]); }
  return o;
}
// frost for one window pane: feathery crystals growing in from the bottom edge and the corners
export function frostTex() {
  return canvasTex(256, 256, (g, w, h) => {
    const rnd = mulberry32(91);
    g.fillStyle = 'rgba(235,242,255,0.05)'; g.fillRect(0, 0, w, h);          // the glass itself (keeps a reflection)
    g.lineCap = 'round';
    for (let i = 0; i < 900; i++) {
      // seeds near the bottom and the corners, denser toward the edge
      let x = rnd() * w, y = h - Math.pow(rnd(), 2.2) * h * 0.45;
      if (rnd() < 0.45) { const c = rnd() < 0.5 ? 0 : w; x = c + (c ? -1 : 1) * Math.pow(rnd(), 2) * w * 0.35; y = rnd() < 0.5 ? h - Math.pow(rnd(), 1.5) * h * 0.6 : Math.pow(rnd(), 2) * h * 0.3; }
      const edge = Math.min(x, w - x, h - y, y * 2) / (w * 0.5), a0 = rnd() * TAU, len = 3 + rnd() * 12 * (1 - edge);
      g.strokeStyle = `rgba(240,246,255,${clamp(0.36 - edge * 0.6, 0.03, 0.36) * (0.4 + 0.6 * rnd())})`; g.lineWidth = 0.5 + rnd() * 0.7;
      g.beginPath(); g.moveTo(x, y);
      let px = x, py = y, a = a0;
      for (let s = 0; s < 3; s++) { a += (rnd() - 0.5) * 1.2; px += Math.cos(a) * len / 3; py += Math.sin(a) * len / 3; g.lineTo(px, py); }
      g.stroke();
    }
    // a soft frosted band along the bottom
    const gr = g.createLinearGradient(0, h, 0, h * 0.85); gr.addColorStop(0, 'rgba(235,242,255,0.22)'); gr.addColorStop(1, 'rgba(235,242,255,0)');
    g.fillStyle = gr; g.fillRect(0, h * 0.85, w, h * 0.15);
  });
}

export function buildProps(root) {
  const M = R3.M, rnd = mulberry32(2024), Mt = R3.mantel, F = R3.fire, Wn = R3.win, Z = WR.wallZ;
  const mantelTop = Mt.y + 0.075, mantelFront = Mt.z + 0.15, mantelBottom = Mt.y - 0.075;
  R3.props = R3.props || {};
  // the velvet for the wreath bow
  M.velvetRed = stdMat({ diffuse: [150, 14, 24], sheen: [255, 120, 120], sheenGloss: 0.5, gloss: 0.18 });

  /* ---------- knitted stockings hung from the mantel ---------- */
  const K = knitField(), knitNor = normalTex(K.H, KW, KW, 2.4), cream = [232, 222, 200], red = [168, 20, 28], green = [28, 86, 48];
  const wool = (base, accent, pattern) => stdMat({ diffuseMap: knitDiffuse(K, base, accent, pattern), normalMap: knitNor, tile: [3, 1], gloss: 0.14, sheen: [84, 80, 74], sheenGloss: 0.3, bump: 1 });
  const creamCuff = wool(cream, cream, PLAIN);
  const hooks = new Geo();
  [[-0.5, wool(red, cream, NORDIC), creamCuff, -1], [0, wool(green, cream, STRIPES), creamCuff, 1], [0.5, wool(cream, red, NORDIC), wool(red, red, PLAIN), -1]].forEach(([dx, bodyMat, cuffMat, toe]) => {
    const x = Mt.x + dx, top = mantelBottom - 0.02, z = mantelFront + 0.05, { body, cuff } = stockingGeo(toe);
    // each hangs a little off true: weight of the toe, and how it was hooked on
    const e = new pc.Entity('stocking'); root.addChild(e);
    e.setLocalPosition(x, top, z); e.setLocalEulerAngles((rnd() - 0.5) * 2, 0, (rnd() - 0.5) * 3 - toe * 2);
    add(body, bodyMat, e, { name: 'stocking-body' });
    add(cuff, cuffMat, e, { name: 'stocking-cuff' });
    // loop over a brass hook on the mantel top
    hooks.add(gTube([[x, top, z], [x, mantelTop - 0.004, mantelFront + 0.01], [x, mantelTop + 0.002, mantelFront - 0.03]], 0.004, 6, { caps: true }));
  });
  add(hooks, M.brass, root, { name: 'stocking-hooks', shadows: false });

  /* ---------- fir wreath with a velvet bow on the chimney above the mantel ---------- */
  {
    const cx = Mt.x, cy = mantelTop + 0.62, cz = F.front + 0.05, wr = 0.27, [spray] = sprayMeshes('fir'), buf = new MatBuf(96);
    const mat = stdMat({ vcol: true, diffuse: [176, 186, 176], gloss: 0.35, twoSided: true });
    for (let i = 0; i < 84; i++) {
      const layer = i % 3, a = (i / 84) * TAU + rnd() * 0.08, rr = wr * (0.86 + 0.12 * (layer - 1) + (rnd() - 0.5) * 0.06);
      const radial = [Math.cos(a), Math.sin(a), 0], tang = [-Math.sin(a), Math.cos(a), 0];
      const d = V.norm(V.add(V.add(tang, V.mul(radial, (layer - 1) * 0.5 + (rnd() - 0.5) * 0.3)), [0, 0, 0.15 + 0.2 * rnd()]));
      const up = V.norm(V.sub([0, 0, 1], V.mul(d, d[2]))), side = V.cross(d, up), sz = 0.15 + rnd() * 0.06;
      buf.push(M4.basis(V.mul(d, sz), V.mul(up, sz), V.mul(side, sz), [cx + radial[0] * rr, cy + radial[1] * rr, cz + 0.02 * layer + rnd() * 0.02]));
    }
    instanced(spray, mat, buf.d, buf.n, root, { name: 'wreath' });
    // baubles and berries tucked into the wreath
    const gold = stdMat({ diffuse: [214, 160, 76], metal: 1, gloss: 0.9 }), red = stdMat({ diffuse: [170, 14, 26], metal: 0.6, gloss: 0.9, cc: 1, ccGloss: 0.95 });
    const gb = new Geo(), rb = new Geo();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + 0.4, r = 0.024 + rnd() * 0.01;
      (i % 2 ? gb : rb).add(gSphere(20, 14), M4.trs(cx + Math.cos(a) * wr * 0.95, cy + Math.sin(a) * wr * 0.95, cz + 0.07, 0, 0, 0, r, r, r));
    }
    for (let i = 0; i < 24; i++) { const a = rnd() * TAU, r = 0.008; rb.add(gSphere(10, 7), M4.trs(cx + Math.cos(a) * wr * (0.85 + rnd() * 0.25), cy + Math.sin(a) * wr * (0.85 + rnd() * 0.25), cz + 0.06 + rnd() * 0.02, 0, 0, 0, r, r, r)); }
    add(gb, gold, root, { name: 'wreath-gold' }); add(rb, red, root, { name: 'wreath-red' });
    // bow: two loops, a knot and two tails
    const bow = new Geo(), by = cy - wr - 0.01, bz = cz + 0.09, loop = leafOutline(24, 0.34);
    for (const sd of [-1, 1]) {
      bow.add(gPuffy(loop, 0.25, 0.1), M4.mul(M4.trs(cx + sd * 0.065, by + 0.02, bz, 0, 0, sd * 0.25), M4.trs(0, 0, 0, 0, 0, 0, 0.13 * sd, 0.12, 0.06)));
      bow.add(gRoundBox(0.035, 0.17, 0.008, 0.003, 2), M4.trs(cx + sd * 0.04, by - 0.09, bz - 0.005, 0, 0, sd * 0.35));
    }
    bow.add(gRoundBox(0.045, 0.045, 0.035, 0.015, 3), M4.trs(cx, by + 0.02, bz + 0.012));
    add(bow, M.velvetRed, root, { name: 'wreath-bow' });
  }

  /* ---------- fireplace tool set on the hearth ---------- */
  {
    const x = F.x + 0.68, z = F.front + 0.25, y0 = 0.1, iron = new Geo(), brass = new Geo();
    iron.add(gLathe([[0.0001, 0.02], [0.085, 0.02], [0.095, 0.012], [0.095, 0], [0.0001, 0]], 28), M4.trs(x, y0, z));
    iron.add(gTube([[x, y0 + 0.02, z], [x, y0 + 0.66, z]], 0.008, 10));
    const ring = []; for (let k = 0; k <= 20; k++) { const a = (k / 20) * TAU; ring.push([x + Math.cos(a) * 0.03, y0 + 0.7 + Math.sin(a) * 0.03, z]); }
    iron.add(gTube(ring, 0.005, 6));
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + 0.5, hx = x + Math.cos(a) * 0.05, hz = z + Math.sin(a) * 0.05;
      iron.add(gTube([[x, y0 + 0.58, z], [hx, y0 + 0.58, hz], [hx, y0 + 0.6, hz]], 0.004, 6));
      // the tool hangs from its hook: rod, brass handle, and a head at the bottom
      iron.add(gTube([[hx, y0 + 0.57, hz], [hx, y0 + 0.07, hz]], 0.005, 8));
      brass.add(gLathe([[0.0001, 0.05], [0.01, 0.045], [0.012, 0.02], [0.008, 0], [0.0001, 0]], 14), M4.trs(hx, y0 + 0.52, hz));
      if (k === 0) iron.add(gTube([[hx, y0 + 0.07, hz], [hx, y0 + 0.04, hz], [hx + Math.cos(a) * 0.03, y0 + 0.06, hz + Math.sin(a) * 0.03]], 0.005, 8, { caps: true }));   // poker
      if (k === 1) iron.add(gRoundBox(0.08, 0.09, 0.004, 0.002, 1), M4.trs(hx, y0 + 0.06, hz, a + Math.PI / 2, 0.15, 0));                                                  // shovel
      if (k === 2) brass.add(gLathe([[0.0001, 0.1], [0.012, 0.1], [0.028, 0.03], [0.03, 0], [0.0001, 0]], 16, { rmod: (phi) => 1 + 0.08 * Math.sin(phi * 23) }), M4.trs(hx, y0 + 0.0, hz));   // brush
    }
    add(iron, M.metal, root, { name: 'fire-tools' }); add(brass, M.brass, root, { name: 'fire-tools-brass' });
  }

  /* ---------- poinsettia on the window sill ---------- */
  {
    const px = Wn.x - Wn.w * 0.3, py = Wn.y0, pz = Z + 0.06;
    // glazed white ceramic pot with a rolled rim
    const pot = gLathe([[0.0001, 0.105], [0.066, 0.105], [0.074, 0.101], [0.076, 0.094], [0.068, 0.088], [0.064, 0.08], [0.052, 0.006], [0.046, 0], [0.0001, 0]], 40);
    add(pot, stdMat({ diffuse: [236, 232, 224], gloss: 0.78, cc: 0.6, ccGloss: 0.9 }), root, { name: 'pot' }).setLocalPosition(px, py, pz);
    add(gLathe([[0.0001, 0.096], [0.066, 0.096], [0.0001, 0.095]], 24), stdMat({ diffuse: [56, 40, 30], gloss: 0.1 }), root, { name: 'soil', shadows: false }).setLocalPosition(px, py, pz);
    // Three stems, each ending in a rosette of red bracts in three rings (big and nearly flat, then
    // smaller and more upright), yellow-green flower buds in the middle, green leaves below.
    const blade = bladeGeo(0.22, 0.16), red = new Geo(), green = new Geo(), buds = new Geo(), stems = new Geo();
    const put = (g, c, a, tilt, len, wid) => {
      const rad = [Math.cos(a), 0, Math.sin(a)], Y = [Math.sin(a), 0, -Math.cos(a)];
      const X = V.norm(V.add(V.mul(rad, Math.cos(tilt)), [0, Math.sin(tilt), 0])), Zv = V.cross(X, Y);
      g.add(blade, M4.basis(V.mul(X, len), V.mul(Y, wid), V.mul(Zv, len), c));
    };
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + rnd() * 0.4, r = 0.03 + rnd() * 0.02;
      put(green, [px + Math.cos(a) * r, py + 0.112 + rnd() * 0.02, pz + Math.sin(a) * r], a, -0.3 + rnd() * 0.25, 0.1 + rnd() * 0.025, 0.07);
    }
    for (const [ox, oz, h, sc] of [[0, 0, 0.19, 1], [0.042, -0.03, 0.165, 0.85], [-0.04, -0.022, 0.172, 0.8]]) {
      const c = [px + ox, py + h, pz + oz];
      stems.add(gTube([[px + ox * 0.3, py + 0.096, pz + oz * 0.3], [px + ox * 0.8, py + h * 0.75, pz + oz * 0.8], c], 0.0035, 6));
      const a0 = rnd() * TAU;
      for (let i = 0; i < 6; i++) put(red, c, a0 + (i / 6) * TAU + rnd() * 0.25, -0.05 + rnd() * 0.16, (0.085 + rnd() * 0.015) * sc, 0.05 * sc);
      for (let i = 0; i < 5; i++) put(red, [c[0], c[1] + 0.006, c[2]], a0 + 0.5 + (i / 5) * TAU + rnd() * 0.3, 0.32 + rnd() * 0.15, 0.058 * sc, 0.036 * sc);
      for (let i = 0; i < 4; i++) put(red, [c[0], c[1] + 0.012, c[2]], a0 + 1 + (i / 4) * TAU, 0.75 + rnd() * 0.2, 0.034 * sc, 0.022 * sc);
      for (let i = 0; i < 7; i++) { const a = rnd() * TAU, r = rnd() * 0.007; buds.add(gSphere(8, 6), M4.trs(c[0] + Math.cos(a) * r, c[1] + 0.018, c[2] + Math.sin(a) * r, 0, 0, 0, 0.0035, 0.0042, 0.0035)); }
    }
    add(green, stdMat({ diffuseMap: veinTex([30, 72, 34], [92, 132, 70]), gloss: 0.5, twoSided: true }), root, { name: 'poinsettia-leaves' });
    add(red, stdMat({ diffuseMap: veinTex([142, 8, 18], [104, 4, 12]), gloss: 0.34, sheen: [120, 34, 40], sheenGloss: 0.35, twoSided: true }), root, { name: 'poinsettia-bracts' });
    add(buds, stdMat({ diffuse: [176, 170, 46], gloss: 0.5 }), root, { name: 'poinsettia-buds', shadows: false });
    add(stems, stdMat({ diffuse: [58, 84, 40], gloss: 0.3 }), root, { name: 'poinsettia-stems', shadows: false });
  }

  /* ---------- window glass: faint reflections and frost in the corners of each pane ---------- */
  {
    const x0 = Wn.x - Wn.w / 2, x1 = Wn.x + Wn.w / 2, y0 = Wn.y0, y1 = Wn.y0 + Wn.h, z = Z - 0.16 * 0.55 - 0.004;
    const g = new Geo(), a = g.v([x0, y0, z], [0, 0, 1], 0, 4), b = g.v([x1, y0, z], [0, 0, 1], 3, 4), c = g.v([x1, y1, z], [0, 0, 1], 3, 0), d = g.v([x0, y1, z], [0, 0, 1], 0, 0);
    g.quad(a, b, c, d);
    const ft = frostTex(), m = new pc.StandardMaterial();
    m.useMetalness = true; m.metalness = 0; m.gloss = 0.94; m.diffuse = new pc.Color(1, 1, 1); m.diffuseMap = ft;
    m.opacityMap = ft; m.opacityMapChannel = 'a'; m.blendType = pc.BLEND_NORMAL; m.depthWrite = false; m.opacityFadesSpecular = false;
    m.update();
    meshEntity(toMesh(g), m, root, { name: 'window-glass', shadows: false });
  }

  // the mantel candles light the stone and the wreath above them a little
  const cl = new pc.Entity('candle-light');
  cl.addComponent('light', { type: 'omni', color: new pc.Color(1, 0.7, 0.4), intensity: 0, range: 1.5, falloffMode: pc.LIGHTFALLOFF_INVERSESQUARED, castShadows: false });
  cl.setPosition(Mt.x, mantelTop + 0.22, mantelFront + 0.12); root.addChild(cl); R3.L.candle = cl;

  /* ---------- CC0 models ---------- */
  // Their glass is drawn as clear glass that keeps its reflections (the packed alpha textures read
  // as smoky black here), and the oil lamp's flame glows additively.
  const tune = (e) => {
    for (const r of e.findComponents('render')) for (const mi of r.meshInstances) {
      const m = mi.material, name = (m.name || '').toLowerCase();
      if (name.includes('glass')) {
        m.diffuse = new pc.Color(0.02, 0.02, 0.02); m.diffuseMap = null; m.opacityMap = null; m.opacity = 0.1;
        m.blendType = pc.BLEND_NORMAL; m.depthWrite = false; m.opacityFadesSpecular = false; m.useMetalness = true; m.metalness = 0;
        m.gloss = 0.94; m.glossMap = null; m.metalnessMap = null; m.cull = pc.CULLFACE_NONE; m.update();
      } else if (name.includes('flame')) {
        m.diffuse = new pc.Color(0, 0, 0); m.diffuseMap = null; m.emissiveIntensity = 4; m.blendType = pc.BLEND_ADDITIVE; m.depthWrite = false; m.opacityMap = null; m.update();
        mi.drawOrder = 1;
      }
    }
  };
  const meshCentre = (e, part) => {
    for (const r of e.findComponents('render')) for (const mi of r.meshInstances) if ((mi.material.name || '').toLowerCase().includes(part)) { const c = mi.aabb.center; return [c.x, c.y, c.z]; }
    return null;
  };
  addModel('clock', root, [Mt.x + 0.02, mantelTop, Mt.z - 0.02], 0, { done: tune });
  // the picture frame: turn it so its glass (in front of the artwork) faces the room
  addModel('frame', root, [Mt.x - 0.3, mantelTop, Mt.z - 0.05], 0, {
    done: (e) => {
      tune(e);
      const g = meshCentre(e, 'glass'), a = meshCentre(e, 'artwork');
      if (g && a) { const cur = Math.atan2(g[0] - a[0], g[2] - a[2]) * 180 / Math.PI; e.setLocalEulerAngles(0, 14 - cur, 0); }
    },
  });
  addModel('lantern', root, [F.x - 0.64, 0.1, F.front + 0.24], -18, {
    done: (e, info) => { tune(e); R3.candles.push(info.at(0.5, 0.47, 0.5)); },
  });
  addModel('basket', root, [F.x - 1.08, 0, F.front + 0.32], 30);
  addModel('sidetable', root, [1.12, 0, -1.3], 20, {
    done: (e, info) => addModel('oillamp', root, [1.12, info.size[1], -1.3], -30, {
      done: (lamp, li) => {
        tune(lamp);
        // the lamp's flame is a real light: a warm pool on the curtain, wall and floor
        const p = meshCentre(lamp, 'flame') || li.at(0.5, 0.6, 0.5);
        const L = new pc.Entity('oil-lamp-light');
        L.addComponent('light', { type: 'omni', color: new pc.Color(1, 0.72, 0.42), intensity: 0, range: 2.6, falloffMode: pc.LIGHTFALLOFF_INVERSESQUARED, castShadows: false });
        L.setPosition(p[0], p[1], p[2]); root.addChild(L);
        R3.L.oil = L; R3.oilFlame = p;
      },
    }),
  });
}
