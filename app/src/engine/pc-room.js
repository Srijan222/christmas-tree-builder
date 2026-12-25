import * as pc from 'playcanvas';
import { TAU, clamp, mulberry32 } from './core.js';
import { buildFire, endGrainTex } from './pc-fire.js';
import { buildProps } from './pc-props.js';
import { Geo, M4, PTEX, R3, V, WR, catmull, gGrid, gLathe, gQuad, gRoundBox, gSphere, gTube, meshEntity, perp, photoTex, stdMat, toMesh } from './pc-util.js';

/* =====================================================================
   PlayCanvas renderer, part 3: the fireside living room (static) and its lights.
   Layout: stone chimney + built-in shelves on the left, tree in the
   middle, tall window with snow and linen curtains on the right, leather armchair, Persian rug.
   ===================================================================== */
export function roomMats() {
  const M = {};
  M.floor = stdMat({ map: 'floor', arm: true, tile: [1 / 1.9, 1 / 1.9], diffuse: [150, 112, 88], cc: 0.35, ccGloss: 0.66, bump: 0.8 });
  // walls a neutral warm grey-beige: the lamps and the fire bring the warmth (cream walls under warm
  // light, bounced again through the captured ambient, went salmon-pink)
  M.wall = stdMat({ map: 'plaster', tile: [1 / 1.6, 1 / 1.6], diffuse: [222, 216, 204], gloss: 0.12, bump: 0.6 });
  M.ceil = stdMat({ map: 'plaster', tile: [1 / 1.6, 1 / 1.6], diffuse: [222, 218, 210], gloss: 0.08 });
  // light bounced up off the floor and walls (no light points at the ceiling, so it went brown-black,
  // and so did the top of every mirror ornament reflecting it); scaled with the room lights per frame
  M.ceil.emissive = new pc.Color(0.3, 0.27, 0.23); M.ceil.emissiveIntensity = 0.6; M.ceil.update();
  // fieldstone is matte: low gloss and specular so the bumps don't read wet
  M.stone = stdMat({ map: 'stone', arm: true, tile: [1 / 1.6, 1 / 1.6], diffuse: [226, 220, 212], gloss: 0.24, spec: 0.6, bump: 1.2 });
  M.hearth = stdMat({ map: 'stone', arm: true, tile: [1 / 0.9, 1 / 0.9], diffuse: [170, 162, 150], bump: 0.9 });
  M.brick = stdMat({ map: 'brick', arm: true, tile: [1 / 0.75, 1 / 0.75], diffuse: [226, 196, 160], vcol: true, bump: 1 });
  M.beam = stdMat({ map: 'beam', arm: true, tile: [1 / 0.9, 1 / 0.9], diffuse: [200, 150, 110], rot: 90 });
  M.dark = stdMat({ map: 'darkwood', tile: [1 / 0.8, 1 / 0.8], diffuse: [92, 88, 86], gloss: 0.42 });
  M.trim = stdMat({ diffuse: '#2a2019', gloss: 0.45 });
  M.frame = stdMat({ diffuse: '#1c1613', gloss: 0.5 });
  M.linen = stdMat({ map: 'linen', tile: [1 / 0.35, 1 / 0.35], twoSided: true, sheen: [120, 112, 100], sheenGloss: 0.35, gloss: 0.1, bump: 0.7 });
  M.leather = stdMat({ map: 'leather', arm: true, tile: [1 / 0.55, 1 / 0.55], diffuse: [255, 214, 190], cc: 0.25, ccGloss: 0.6 });
  M.knit = stdMat({ map: 'knit', tile: [1 / 0.28, 1 / 0.28], sheen: [110, 100, 88], sheenGloss: 0.3, gloss: 0.05, twoSided: true, bump: 1.4 });
  M.bark = stdMat({ map: 'bark', tile: [1 / 0.35, 1 / 0.35], vcol: true, gloss: 0.2 });
  M.metal = stdMat({ diffuse: '#1a1a1a', metal: 0.9, gloss: 0.45 });
  M.brass = stdMat({ diffuse: '#b8862f', metal: 1, gloss: 0.7 });
  M.wax = stdMat({ diffuse: '#f2ead8', gloss: 0.4, sheen: [80, 70, 50], vcol: true });
  M.ash = stdMat({ diffuse: '#1c1714', gloss: 0.1, vcol: true });
  M.books = stdMat({ diffuseMap: PTEX.books(), diffuse: [190, 186, 182], gloss: 0.3, vcol: true });
  M.sky = new pc.StandardMaterial(); M.sky.useLighting = false; M.sky.diffuse = new pc.Color(0, 0, 0);
  M.sky.emissiveMap = PTEX.sky(); M.sky.emissive = new pc.Color(1, 1, 1); M.sky.emissiveIntensity = 1.1; M.sky.update();
  // rug: painted pattern + fibre normal from the hessian scan
  M.rug = stdMat({ diffuseMap: PTEX.rug(), diffuse: [176, 168, 164], gloss: 0.05, sheen: [90, 60, 50], sheenGloss: 0.25 });
  photoTex('hessian_nor_gl', true, (t) => { M.rug.normalMap = t; M.rug.normalMapTiling = new pc.Vec2(14, 9); M.rug.bumpiness = 0.6; M.rug.update(); });
  const fr = PTEX.fringe();
  M.fringe = stdMat({ diffuseMap: fr, alphaTest: 0.4, twoSided: true, gloss: 0.05 });
  return M;
}

export function addMesh(g, mat, o = {}) {
  const e = meshEntity(toMesh(g, { tangents: true }), mat, o.parent, o);
  if (o.m) { const t = new pc.Mat4(); t.set(o.m); e.setLocalPosition(t.getTranslation()); e.setLocalRotation(new pc.Quat().setFromMat4(t)); e.setLocalScale(t.getScale()); }
  return e;
}
export function boxG(cx, cy, cz, w, h, d, r = 0.004, uvk = 1, col) { return new Geo().add(gRoundBox(w, h, d, r, r > 0.001 ? 2 : 1, uvk, col), M4.trs(cx, cy, cz)); }
// flat disc facing n, UVs mapped across it (end grain, clock faces, plates); rmod(angle) shapes the rim
export function gDisc(c, n, r, segs, rmod) {
  const g = new Geo(), u = perp(n), w = V.cross(n, u), mid = g.v(c, n, 0.5, 0.5);
  for (let k = 0; k <= segs; k++) {
    const a = (k / segs) * TAU, rr = r * (rmod ? rmod(a) : 1), ca = Math.cos(a), sa = Math.sin(a);
    g.v(V.add(c, V.add(V.mul(u, ca * rr), V.mul(w, sa * rr))), n, 0.5 + 0.5 * ca, 0.5 + 0.5 * sa);
    if (k) g.tri(mid, mid + k, mid + k + 1);
  }
  return g;
}

export function buildRoom() {
  const M = (R3.M = roomMats());
  const Z = WR.wallZ, C = WR.ceilY;
  const root = (R3.roomRoot = new pc.Entity('room')); R3.app.root.addChild(root);
  const P = { parent: root };

  /* ---------- shell: floor, walls with a window opening, ceiling, trim ---------- */
  const wx = 1.78, ww = 1.06, wy0 = 0.78, wh = 1.56, wdepth = 0.16;
  R3.win = { x: wx, w: ww, y0: wy0, h: wh, z: Z };
  addMesh(gQuad([-6, 0, 7], [6, 0, 7], [6, 0, Z], [-6, 0, Z], [0, 1, 0], [[-6, 7], [6, 7], [6, Z], [-6, Z]]), M.floor, P);
  const wall = new Geo(), wq = (x0, y0, x1, y1) => wall.add(gQuad([x0, y0, Z], [x1, y0, Z], [x1, y1, Z], [x0, y1, Z], [0, 0, 1], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]));
  wq(-6, 0, wx - ww / 2, C); wq(wx + ww / 2, 0, 6, C); wq(wx - ww / 2, 0, wx + ww / 2, wy0); wq(wx - ww / 2, wy0 + wh, wx + ww / 2, C);
  wall.add(gQuad([6, 0, Z], [6, 0, 7], [6, C, 7], [6, C, Z], [-1, 0, 0], [[Z, 0], [7, 0], [7, C], [Z, C]]));
  wall.add(gQuad([-6, 0, 7], [-6, 0, Z], [-6, C, Z], [-6, C, 7], [1, 0, 0], [[7, 0], [Z, 0], [Z, C], [7, C]]));
  addMesh(wall, M.wall, P);
  // The fourth wall, behind the camera. It faces into the room only, so from outside (phone camera
  // further back) it's culled. The camera never sees it, but reflections do: without it the baubles
  // and the floor mirror a black void. Two lit wall lamps give the baubles their bright highlights.
  const FZ = 4.5;
  addMesh(gQuad([6, 0, FZ], [-6, 0, FZ], [-6, C, FZ], [6, C, FZ], [0, 0, -1], [[6, 0], [-6, 0], [-6, C], [6, C]]), M.wall, P);
  M.sconce = new pc.StandardMaterial(); M.sconce.diffuse = new pc.Color(0, 0, 0); M.sconce.emissive = new pc.Color(1, 0.78, 0.52); M.sconce.emissiveIntensity = 5; M.sconce.update();
  const sc = new Geo();
  for (const x of [-1.4, 1.9]) sc.add(gLathe([[0.0001, 0.2], [0.09, 0.2], [0.12, 0.05], [0.06, 0], [0.0001, 0]], 20), M4.trs(x, 1.75, FZ - 0.1));
  sc.add(gLathe([[0.0001, 0.06], [0.26, 0.06], [0.2, 0], [0.0001, -0.02]], 24), M4.trs(0.4, C - 0.1, 2.2));   // ceiling light over the key lamp
  addMesh(sc, M.sconce, { parent: root, shadows: false });
  // window reveal (the wall's thickness around the opening)
  const rev = new Geo(), zb = Z - wdepth, x0 = wx - ww / 2, x1 = wx + ww / 2, y1 = wy0 + wh;
  rev.add(gQuad([x0, wy0, zb], [x0, wy0, Z], [x0, y1, Z], [x0, y1, zb], [1, 0, 0], [[0, 0], [wdepth, 0], [wdepth, wh], [0, wh]]));
  rev.add(gQuad([x1, wy0, Z], [x1, wy0, zb], [x1, y1, zb], [x1, y1, Z], [-1, 0, 0], [[0, 0], [wdepth, 0], [wdepth, wh], [0, wh]]));
  rev.add(gQuad([x0, y1, Z], [x1, y1, Z], [x1, y1, zb], [x0, y1, zb], [0, -1, 0], [[0, 0], [ww, 0], [ww, wdepth], [0, wdepth]]));
  addMesh(rev, M.wall, P);
  addMesh(gQuad([-6, C, Z], [6, C, Z], [6, C, 7], [-6, C, 7], [0, -1, 0], [[-6, Z], [6, Z], [6, 7], [-6, 7]]), M.ceil, P);
  const trim = new Geo();
  trim.add(boxG(-1.0, 0.07, Z + 0.012, 10, 0.14, 0.024, 0.004)); trim.add(boxG(0, C - 0.06, Z + 0.03, 12, 0.12, 0.06, 0.01));
  addMesh(trim, M.trim, P);
  // night sky far behind the glass, so the falling snow has depth
  addMesh(gQuad([wx - 1.4, wy0 - 0.9, Z - 1.6], [wx + 1.4, wy0 - 0.9, Z - 1.6], [wx + 1.4, y1 + 0.9, Z - 1.6], [wx - 1.4, y1 + 0.9, Z - 1.6], [0, 0, 1], [[0, 1], [1, 1], [1, 0], [0, 0]]), M.sky, { parent: root, shadows: false });
  // window: frame, sashes (3 x 4 panes), sill
  const fr = new Geo(), f = 0.05;
  const zf = Z - wdepth * 0.55;
  fr.add(boxG(wx, wy0 + f / 2, zf, ww, f, 0.07, 0.006)); fr.add(boxG(wx, y1 - f / 2, zf, ww, f, 0.07, 0.006));
  fr.add(boxG(x0 + f / 2, wy0 + wh / 2, zf, f, wh, 0.07, 0.006)); fr.add(boxG(x1 - f / 2, wy0 + wh / 2, zf, f, wh, 0.07, 0.006));
  fr.add(boxG(wx, wy0 + wh / 2, zf + 0.01, ww, 0.055, 0.05, 0.006));                                 // meeting rail
  for (const k of [1 / 3, 2 / 3]) fr.add(boxG(x0 + ww * k, wy0 + wh / 2, zf, 0.022, wh, 0.035, 0.004));
  for (const k of [0.25, 0.75]) fr.add(boxG(wx, wy0 + wh * k, zf, ww, 0.022, 0.035, 0.004));
  fr.add(boxG(wx, wy0 - 0.02, Z + 0.04, ww + 0.22, 0.04, 0.22, 0.008));                             // sill
  fr.add(boxG(wx, wy0 - 0.08, Z + 0.015, ww + 0.14, 0.08, 0.03, 0.006));                            // apron
  for (const s of [-1, 1]) fr.add(boxG(wx + s * (ww / 2 + 0.04), wy0 + wh / 2, Z + 0.012, 0.08, wh + 0.1, 0.024, 0.006));   // casing
  fr.add(boxG(wx, y1 + 0.06, Z + 0.012, ww + 0.24, 0.1, 0.028, 0.006));
  addMesh(fr, M.frame, P);

  /* ---------- stone chimney with brick firebox ---------- */
  const fx = -2.35, cw = 1.5, cd = 0.45, fz = Z + cd, ow = 0.84, oh = 0.74, ob = 0.14;
  const st = new Geo();
  st.add(boxG(fx - (cw / 2 + ow / 2) / 2, C / 2, Z + cd / 2, cw / 2 - ow / 2, C, cd, 0.02));
  st.add(boxG(fx + (cw / 2 + ow / 2) / 2, C / 2, Z + cd / 2, cw / 2 - ow / 2, C, cd, 0.02));
  st.add(boxG(fx, ob + oh + (C - ob - oh) / 2, Z + cd / 2, ow + 0.02, C - ob - oh, cd, 0.02));
  st.add(boxG(fx, ob / 2, Z + cd / 2, ow + 0.02, ob, cd, 0.01));
  addMesh(st, M.stone, P);
  // firebox: soot darkens toward the top and the back
  const fb = new Geo(), soot = (y, back) => { const k = clamp(1 - (y - ob) / oh, 0, 1) * (back ? 0.75 : 1); const v = 34 + 120 * k * k; return [v, v * 0.93, v * 0.9]; };
  const fq = (a, b, c, d, n, uv, back) => fb.add(gQuad(a, b, c, d, n, uv).tint((k) => soot([a, b, c, d][k][1], back)));
  const zi = Z + 0.03;
  fq([fx - ow / 2 + 0.12, ob, zi], [fx + ow / 2 - 0.12, ob, zi], [fx + ow / 2 - 0.12, ob + oh, zi], [fx - ow / 2 + 0.12, ob + oh, zi], [0, 0, 1], [[0, 0], [ow - 0.24, 0], [ow - 0.24, oh], [0, oh]], true);
  fq([fx - ow / 2, ob, fz], [fx - ow / 2 + 0.12, ob, zi], [fx - ow / 2 + 0.12, ob + oh, zi], [fx - ow / 2, ob + oh, fz], V.norm([0.94, 0, 0.34]), [[0, 0], [0.45, 0], [0.45, oh], [0, oh]]);
  fq([fx + ow / 2 - 0.12, ob, zi], [fx + ow / 2, ob, fz], [fx + ow / 2, ob + oh, fz], [fx + ow / 2 - 0.12, ob + oh, zi], V.norm([-0.94, 0, 0.34]), [[0, 0], [0.45, 0], [0.45, oh], [0, oh]]);
  fq([fx - ow / 2, ob + oh, zi], [fx + ow / 2, ob + oh, zi], [fx + ow / 2, ob + oh, fz], [fx - ow / 2, ob + oh, fz], [0, -1, 0], [[0, 0], [ow, 0], [ow, cd], [0, cd]]);
  addMesh(fb, M.brick, P);
  const ash = gQuad([fx - ow / 2, ob + 0.002, fz], [fx + ow / 2, ob + 0.002, fz], [fx + ow / 2, ob + 0.002, zi], [fx - ow / 2, ob + 0.002, zi], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]).tint(() => [90, 80, 72]);
  addMesh(ash, M.ash, P);
  addMesh(boxG(fx, 0.05, fz + 0.25, cw + 0.34, 0.1, 0.52, 0.018), M.hearth, P);
  // mantel beam + pine garland + candles
  R3.mantel = { x: fx, y: 1.32, z: fz + 0.12, w: cw + 0.25 };
  addMesh(boxG(fx, 1.32, fz + 0.12, cw + 0.25, 0.15, 0.3, 0.02), M.beam, P);
  const cand = new Geo(); R3.candles = [];
  [[-0.6, 0.2], [-0.46, 0.13], [0.42, 0.16], [0.6, 0.24]].forEach(([dx, hgt]) => {
    const x = fx + dx, y = 1.395, z = fz + 0.14, r = 0.035;
    const g = gLathe([[0.001, hgt - 0.006], [r * 0.7, hgt - 0.004], [r * 0.95, hgt - 0.012], [r, hgt - 0.03], [r, 0.004], [r * 0.98, 0]], 24, { col: (t) => { const v = 255 - 30 * t; return [v, v * 0.97, v * 0.92]; } });
    cand.add(g, M4.trs(x, y, z));
    cand.add(gTube([[x, y + hgt - 0.008, z], [x, y + hgt + 0.012, z]], 0.0012, 4, { col: () => [30, 24, 20] }));
    R3.candles.push([x, y + hgt + 0.026, z]);
  });
  addMesh(cand, M.wax, P);
  // fire: grate, logs, embers
  R3.fire = { x: fx, y: ob + 0.2, z: fz - 0.18, w: ow * 0.6, ob, front: fz };
  const grate = new Geo();
  for (let i = 0; i < 7; i++) { const x = fx - 0.24 + i * 0.08; grate.add(gTube([[x, ob + 0.1, fz - 0.06], [x, ob + 0.05, fz - 0.06], [x, ob + 0.05, fz - 0.3], [x, ob + 0.12, fz - 0.32]], 0.007, 6)); }
  grate.add(gTube([[fx - 0.28, ob + 0.05, fz - 0.06], [fx + 0.28, ob + 0.05, fz - 0.06]], 0.008, 6));
  grate.add(gTube([[fx - 0.28, ob + 0.05, fz - 0.3], [fx + 0.28, ob + 0.05, fz - 0.3]], 0.008, 6));
  for (const s of [-1, 1]) grate.add(gTube([[fx + s * 0.26, ob, fz - 0.08], [fx + s * 0.26, ob + 0.06, fz - 0.08]], 0.01, 6));
  addMesh(grate, M.metal, P);
  buildFire(root);                                       // charred logs, coal bed, flames (pc-fire.js)
  const logCol = (t) => [150 + 40 * t, 120 + 20 * t, 100];
  // firewood stack beside the hearth: bark on the sides, sawn end grain on the ends
  const fw = new Geo(), ends = new Geo(), rw = mulberry32(77);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4 - r; c++) {
    const x = fx + cw / 2 + 0.16 + c * 0.105 + r * 0.052, y = 0.055 + r * 0.092, z = fz + 0.16, rr = 0.046 + rw() * 0.008, len = 0.2 + rw() * 0.03;
    const wob = rw() * 10;
    fw.add(gTube([[x, y, z - len], [x, y, z], [x, y, z + len]], rr, 18, { col: logCol, vScale: 2 }));
    for (const s of [-1, 1]) ends.add(gDisc([x, y, z + s * len], [0, 0, s], rr * 1.005, 18, (a) => 1 + 0.03 * Math.sin(a * 3 + wob)));
  }
  addMesh(fw, M.bark, P);
  M.endGrain = M.endGrain || stdMat({ diffuseMap: endGrainTex(), gloss: 0.2 });
  addMesh(ends, M.endGrain, P);

  /* ---------- built-in bookshelves with lower cabinets ---------- */
  const sh = new Geo(), bk = new Geo(), rnd = mulberry32(5), knobs = new Geo();
  // between the books: glazed vases, a globe on a brass stand, little brass candlesticks
  const vaseW = new Geo(), vaseG = new Geo(), vaseR = new Geo(), globe = new Geo(), brassBits = new Geo(), candles = new Geo();
  M.glazeW = M.glazeW || stdMat({ diffuse: '#ece6da', gloss: 0.8, cc: 0.6, ccGloss: 0.92 });
  M.glazeG = M.glazeG || stdMat({ diffuse: '#1d4a3a', gloss: 0.82, cc: 0.6, ccGloss: 0.92 });
  M.glazeR = M.glazeR || stdMat({ diffuse: '#7a1e22', gloss: 0.82, cc: 0.6, ccGloss: 0.92 });
  M.globe = M.globe || stdMat({ diffuseMap: PTEX.globe(), gloss: 0.62, cc: 0.4, ccGloss: 0.85 });
  M.candle = M.candle || stdMat({ diffuse: '#f3ead6', gloss: 0.35, sheen: [90, 80, 60], sheenGloss: 0.4 });
  const vase = (x, y, z) => {
    const h = 0.1 + rnd() * 0.09, r = 0.026 + rnd() * 0.016, tall = rnd() < 0.5;
    const prof = tall ? [[r * 0.5, h], [r * 0.42, h * 0.86], [r * 0.72, h * 0.62], [r, h * 0.34], [r * 0.8, 0.012], [r * 0.62, 0], [0, 0]]
      : [[r * 0.7, h * 0.7], [r * 0.6, h * 0.64], [r * 1.12, h * 0.38], [r * 0.95, 0.012], [r * 0.7, 0], [0, 0]];
    const pick = rnd();
    (pick < 0.45 ? vaseW : pick < 0.75 ? vaseG : vaseR).add(gLathe(prof, 28), M4.trs(x, y, z, 0, 0, 0, 1, 1, 1));
    return 2 * r * 1.12;
  };
  const globeOn = (x, y, z) => {
    const R = 0.05;
    brassBits.add(gLathe([[0.004, 0.03], [0.006, 0.02], [0.012, 0.012], [0.032, 0.006], [0.034, 0], [0, 0]], 24), M4.trs(x, y, z, 0, 0, 0, 1, 1, 1));
    brassBits.add(gTube([[x - R - 0.004, y + 0.035 + R, z], [x, y + 0.035 + 2 * R + 0.006, z], [x + R + 0.004, y + 0.035 + R, z]].map((p) => p), () => 0.0025, 6));
    globe.add(gSphere(24, 16), M4.trs(x, y + 0.035 + R, z, 0.41, 0, 0, R, R, R));
    return 2 * R + 0.02;
  };
  const candlestick = (x, y, z) => {
    brassBits.add(gLathe([[0.012, 0.12], [0.01, 0.112], [0.006, 0.1], [0.007, 0.05], [0.005, 0.03], [0.022, 0.012], [0.026, 0], [0, 0]], 20), M4.trs(x, y, z, 0, 0, 0, 1, 1, 1));
    candles.add(gLathe([[0.0001, 0.205], [0.007, 0.2], [0.008, 0.112], [0.0001, 0.112]], 14), M4.trs(x, y, z, 0, 0, 0, 1, 1, 1));
    return 0.06;
  };
  for (const [sx0, sx1] of [[-4.9, -3.12], [-1.58, -0.88]]) {
    const w = sx1 - sx0, cx = (sx0 + sx1) / 2, d = 0.36, zc = Z + d / 2;
    sh.add(boxG(cx, C / 2, Z + 0.01, w, C, 0.02, 0));
    sh.add(boxG(sx0 + 0.025, C / 2, zc, 0.05, C, d, 0.004)); sh.add(boxG(sx1 - 0.025, C / 2, zc, 0.05, C, d, 0.004));
    sh.add(boxG(cx, 0.42, zc + 0.01, w, 0.84, d + 0.02, 0.006));
    const nd = Math.max(1, Math.round(w / 0.45));
    for (let k = 0; k < nd; k++) {
      const dw = (w - 0.06) / nd, dx = sx0 + 0.03 + dw * (k + 0.5);
      sh.add(boxG(dx, 0.43, zc + d / 2 + 0.018, dw - 0.012, 0.72, 0.02, 0.004));
      sh.add(boxG(dx, 0.43, zc + d / 2 + 0.03, dw - 0.12, 0.6, 0.012, 0.003));
      knobs.add(gSphere(12, 8), M4.trs(dx + (k % 2 ? -1 : 1) * (dw / 2 - 0.05), 0.62, zc + d / 2 + 0.045, 0, 0, 0, 0.012, 0.012, 0.012));
    }
    sh.add(boxG(cx, 0.86, zc + 0.02, w + 0.02, 0.04, d + 0.06, 0.006));
    for (let s = 0; s < 6; s++) {
      const y = 0.88 + s * 0.33;
      if (s) sh.add(boxG(cx, y + 0.014, zc, w - 0.08, 0.028, d, 0.004));
      if (s === 5) break;
      let bx = sx0 + 0.06 + rnd() * 0.05;
      while (bx < sx1 - 0.09) {
        const r0 = rnd(), room = sx1 - 0.06 - bx;
        if (r0 < 0.04) { bx += 0.05 + rnd() * 0.1; continue; }
        // a stack of books lying flat, sometimes with a vase or a candlestick on top
        if (r0 < 0.1 && room > 0.3) {
          const n = 2 + Math.floor(rnd() * 3), L = 0.21 + rnd() * 0.06; let yy = y + 0.03;
          for (let i = 0; i < n; i++) {
            const t = 0.022 + rnd() * 0.022, dd = 0.15 + rnd() * 0.06, l = L - i * 0.014 - rnd() * 0.01;
            addBook(bk, bx + L / 2 + (rnd() - 0.5) * 0.012, yy + t / 2, zc + 0.02 - (0.24 - dd) / 2, t, l, dd, Math.floor(rnd() * 48), Math.PI / 2, rnd);
            yy += t;
          }
          if (s < 4 && rnd() < 0.55) { if (rnd() < 0.6) vase(bx + L / 2, yy, zc + 0.02); else candlestick(bx + L / 2, yy, zc + 0.02); }
          bx += L + 0.02; continue;
        }
        if (r0 < 0.135 && room > 0.12) { bx += vase(bx + 0.04, y + 0.03, zc + 0.02) + 0.02; continue; }
        if (r0 < 0.15 && room > 0.14 && s >= 1 && s <= 3) { bx += globeOn(bx + 0.055, y + 0.03, zc + 0.02) + 0.02; continue; }
        if (r0 < 0.165 && room > 0.1 && s >= 1) { bx += candlestick(bx + 0.03, y + 0.03, zc + 0.03) + 0.01; continue; }
        const bw = 0.024 + rnd() * 0.036, bh = 0.19 + rnd() * 0.1, bd = 0.17 + rnd() * 0.07;
        const lean = rnd() < 0.05 ? 0.2 : 0;
        addBook(bk, bx + bw / 2, y + 0.03, zc + 0.02 - (0.24 - bd) / 2, bw, bh, bd, Math.floor(rnd() * 48), lean, rnd);
        bx += bw + 0.002 + (lean ? 0.05 : 0);
      }
    }
  }
  addMesh(sh, M.dark, P); addMesh(bk, M.books, P); addMesh(knobs, M.brass, P);
  for (const [g, m] of [[vaseW, M.glazeW], [vaseG, M.glazeG], [vaseR, M.glazeR], [globe, M.globe], [brassBits, M.brass], [candles, M.candle]]) if (g.i.length) addMesh(g, m, P);

  /* ---------- curtains on a black rod ---------- */
  const cw2 = 0.56, chh = 2.5;
  for (const [x, seed] of [[x0 - 0.52, 3], [x1 - 0.04, 4]]) {
    const rr = mulberry32(seed);
    const ph = rr() * 3;
    const g = gGrid(cw2, chh, 56, 24, (u, v) => {
      const a = u * 6 * TAU + ph, amp = 0.03 + 0.018 * (1 - v);
      return Math.sin(a) * amp + Math.sin(u * 23 + v * 3) * 0.004 + 0.02;
    }, 1);
    addMesh(g, M.linen, { parent: root, m: M4.trs(x, 0.02, Z + 0.1) });
  }
  const rod = new Geo();
  rod.add(gTube([[x0 - 0.62, 2.6, Z + 0.13], [x1 + 0.62, 2.6, Z + 0.13]], 0.012, 10, { caps: true }));
  for (const s of [-1, 1]) rod.add(gSphere(12, 8), M4.trs(wx + s * (ww / 2 + 0.66), 2.6, Z + 0.13, 0, 0, 0, 0.026, 0.026, 0.026));
  for (const s of [-1, 1]) rod.add(boxG(wx + s * (ww / 2 + 0.5), 2.6, Z + 0.06, 0.016, 0.03, 0.12, 0.004));
  addMesh(rod, M.metal, P);

  /* ---------- leather club chair + knit throw ---------- */
  const chair = new pc.Entity('chair'); root.addChild(chair);
  chair.setLocalPosition(3.12, 0, 0.55); chair.setLocalEulerAngles(0, -40, 0);
  const lc = new Geo();
  lc.add(boxG(0, 0.27, 0, 0.9, 0.34, 0.86, 0.06, 1));                 // base
  lc.add(boxG(0, 0.66, -0.34, 0.9, 0.62, 0.2, 0.08, 1));               // back
  for (const s of [-1, 1]) lc.add(boxG(s * 0.37, 0.5, 0.02, 0.18, 0.34, 0.86, 0.075, 1));   // arms
  lc.add(boxG(0, 0.48, 0.05, 0.56, 0.12, 0.66, 0.05, 1));              // seat cushion
  lc.add(new Geo().add(gRoundBox(0.56, 0.46, 0.12, 0.05, 3, 1), M4.trs(0, 0.74, -0.2, 0, -0.16)));   // back cushion
  addMesh(lc, M.leather, { parent: chair });
  const legs = new Geo();
  for (const [x, z] of [[-0.38, -0.36], [0.38, -0.36], [-0.38, 0.36], [0.38, 0.36]]) legs.add(gTube([[x, 0, z], [x, 0.11, z]], 0.022, 10, { caps: true }));
  addMesh(legs, M.trim, { parent: chair });
  // throw blanket draped over the back
  const path = [[0, 0.55, 0.05], [0, 0.56, -0.12], [0, 0.82, -0.22], [0, 0.99, -0.3], [0, 1.0, -0.4], [0, 0.88, -0.47], [0, 0.6, -0.48]];
  const pathS = catmull(path, 6);
  const tg = new Geo(), nu = 18, nv = pathS.length - 1, W = 0.6;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, p = pathS[j];
    const fold = Math.sin(u * TAU * 2.2 + j * 0.3) * 0.012 * (j < 4 || j > nv - 6 ? 1 : 0.35);
    tg.v([-0.05 + (u - 0.5) * W, p[1] + fold, p[2] + fold * 0.6], [0, 1, 0], u * W, j * 0.06);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; tg.i.push(a, b, a + 1, a + 1, b, b + 1); }
  tg.smoothNormals();
  addMesh(tg, M.knit, { parent: chair });

  /* ---------- Persian rug with fringe ---------- */
  const rug = new pc.Entity('rug'); root.addChild(rug);
  rug.setLocalPosition(1.8, 0, 1.08); rug.setLocalEulerAngles(0, -7, 0);
  const ra = (-7 * Math.PI) / 180;
  R3.rugRect = { x: 1.8, z: 1.08, c: Math.cos(ra), s: Math.sin(ra), hw: 1.3, hd: 0.865 };      // matte: no floor reflections on it
  const rg = boxG(0, 0.005, 0, 2.6, 0.01, 1.73, 0.004);
  for (let i = 0; i < rg.nv; i++) { rg.uv[i * 2] = rg.p[i * 3] / 2.6 + 0.5; rg.uv[i * 2 + 1] = rg.p[i * 3 + 2] / 1.73 + 0.5; }   // whole top = painted rug
  addMesh(rg, M.rug, { parent: rug });
  const fg = new Geo();
  for (const s of [-1, 1]) fg.add(gQuad([s * 1.3, 0.003, -0.865], [s * 1.3 + s * 0.07, 0.002, -0.865], [s * 1.3 + s * 0.07, 0.002, 0.865], [s * 1.3, 0.003, 0.865], [0, 1, 0], [[0, 0], [0, 1], [8, 1], [8, 0]]));
  addMesh(fg, M.fringe, { parent: rug, shadows: false });

  /* ---------- lights, then the props (some of which carry their own lights) ---------- */
  buildRoomLights(root);
  buildProps(root);
}

// one book: spine (+z) mapped to atlas cell k, other faces to the cell's plain band, top to the page strip
export function addBook(g, x, y0, z, w, h, d, k, lean, rnd) {
  // atlas: 16 x 3 spines of 128 x 512 px, page edges below (PTEX.books)
  const cx = (k % 16) * 128, cy = Math.floor(k / 16) * 512;
  const u = (px) => px / 2048, v = (py) => py / 2048;            // canvas textures are not flipped: v = 0 is the top row
  const box = gRoundBox(w, h, d, 0.0015, 1, 1);
  const col = R3.bookCols ? R3.bookCols[k] : [120, 40, 30];
  for (let i = 0; i < box.nv; i++) {
    const nx = box.n[i * 3], ny = box.n[i * 3 + 1], nz = box.n[i * 3 + 2];
    const px = box.p[i * 3], py = box.p[i * 3 + 1];
    if (nz > 0.7) { box.uv[i * 2] = u(cx + 4 + ((px / w) + 0.5) * 120); box.uv[i * 2 + 1] = v(cy + 4 + (0.5 - py / h) * 504); }
    else if (ny > 0.7 || nz < -0.7) { box.uv[i * 2] = u(1024); box.uv[i * 2 + 1] = v(1800); }     // pages
    else { box.uv[i * 2] = u(cx + 64); box.uv[i * 2 + 1] = v(cy + 300); }                           // cover
    void nx;
  }
  box.tint((i) => (box.n[i * 3 + 1] > 0.7 || box.n[i * 3 + 2] < -0.7 ? [236, 226, 200] : [255, 255, 255]));
  g.add(box, M4.trs(x, y0 + h / 2 * Math.cos(lean), z, 0, 0, lean));
  void col; void rnd;
}

export function buildRoomLights(root) {
  const L = (R3.L = {});
  const mk = (name, o) => {
    const e = new pc.Entity(name);
    e.addComponent('light', Object.assign({ falloffMode: pc.LIGHTFALLOFF_INVERSESQUARED, castShadows: false }, o));
    root.addChild(e);
    return e;
  };
  // warm overhead key light (in front of the tree, off screen) with soft shadows
  L.lamp = mk('lamp', { type: 'spot', color: new pc.Color(1, 0.94, 0.87), intensity: 6, range: 9, innerConeAngle: 25, outerConeAngle: 62,
    castShadows: true, shadowResolution: 2048, shadowBias: 0.12, normalOffsetBias: 0.04, shadowUpdateMode: pc.SHADOWUPDATE_THISFRAME });
  L.lamp.setPosition(0.4, 2.72, 2.2); L.lamp.lookAt(new pc.Vec3(-0.6, 0.7, -1.0)); L.lamp.rotateLocal(90, 0, 0);
  L.fill = mk('fill', { type: 'omni', color: new pc.Color(1, 0.96, 0.92), intensity: 2.2, range: 6 });
  L.fill.setPosition(-0.6, 2.4, 2.6);                // one broad fill (each light costs every pixel it reaches)
  // The fire lights the room through the opening: a wide spot in the opening facing out, so it never
  // reaches the chimney face from behind (a light behind a wall still lights its normal-mapped mortar).
  // A short-range light inside lights the firebox bricks.
  L.fire = mk('fire', { type: 'spot', color: new pc.Color(1, 0.62, 0.32), intensity: 2.4, range: 5, innerConeAngle: 40, outerConeAngle: 84 });
  L.fire.setPosition(R3.fire.x, R3.fire.ob + 0.3, R3.fire.front + 0.02); L.fire.lookAt(new pc.Vec3(R3.fire.x + 0.2, 0.15, R3.fire.front + 2)); L.fire.rotateLocal(90, 0, 0);
  L.fireIn = mk('fireIn', { type: 'spot', color: new pc.Color(1, 0.58, 0.28), intensity: 0.8, range: 0.95, innerConeAngle: 50, outerConeAngle: 86 });
  L.fireIn.setPosition(R3.fire.x, R3.fire.ob + 0.3, R3.fire.front - 0.03); L.fireIn.lookAt(new pc.Vec3(R3.fire.x, R3.fire.ob + 0.25, R3.fire.front - 1)); L.fireIn.rotateLocal(90, 0, 0);
  L.moon = mk('moon', { type: 'spot', color: new pc.Color(0.45, 0.6, 1), intensity: 0.5, range: 4, innerConeAngle: 30, outerConeAngle: 70 });
  L.moon.setPosition(R3.win.x, R3.win.y0 + R3.win.h * 0.7, WR.wallZ - 0.1); L.moon.lookAt(new pc.Vec3(R3.win.x - 0.6, 0, 1.2)); L.moon.rotateLocal(90, 0, 0);
}
