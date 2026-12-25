import * as pc from 'playcanvas';
import { TEXTURES } from './textures.js';
import { TAU, clamp, hexToRgb, makeCanvas, mixC, mulC, mulberry32, rgba, state } from './core.js';
import { HEIGHT_SCALE } from './render2d.js';

/* =====================================================================
   PlayCanvas renderer, part 1: maths, procedural geometry, textures, materials.
   World units = metres, +y up. Only src/3d talks to the GPU; the app calls the R3 functions
   defined in 24-pc-main.js.
   ===================================================================== */
export const WR = { wallZ: -1.7, ceilY: 2.8, treeX: 0, treeZ: -0.45 };
export const R3 = { ok: false };
export function treeK() { return 1.95 * (HEIGHT_SCALE[state.tree.height] || 1); }

/* ---------- small vector / matrix helpers (plain arrays, column-major 4x4) ---------- */
export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};
export const M4 = {
  ident: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  // basis columns x, y, z (already scaled) + translation
  basis: (x, y, z, t) => [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, t[0], t[1], t[2], 1],
  mul: (a, b) => {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  },
  // T * Ry(yaw) * Rx(pitch) * Rz(roll) * S
  trs: (tx, ty, tz, yaw = 0, pitch = 0, roll = 0, sx = 1, sy = 1, sz = 1) => {
    const cy = Math.cos(yaw), sy_ = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const Ry = [cy, 0, -sy_, 0, 0, 1, 0, 0, sy_, 0, cy, 0, 0, 0, 0, 1];
    const Rx = [1, 0, 0, 0, 0, cp, sp, 0, 0, -sp, cp, 0, 0, 0, 0, 1];
    const Rz = [cr, sr, 0, 0, -sr, cr, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const m = M4.mul(M4.mul(Ry, Rx), Rz);
    for (let i = 0; i < 4; i++) { m[i] *= sx; m[4 + i] *= sy; m[8 + i] *= sz; }
    m[12] = tx; m[13] = ty; m[14] = tz;
    return m;
  },
  xform: (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14], m[3] * x + m[7] * y + m[11] * z + m[15]],
  lookAt: (eye, tgt, up) => {
    const z = V.norm(V.sub(eye, tgt)), x = V.norm(V.cross(up, z)), y = V.cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V.dot(x, eye), -V.dot(y, eye), -V.dot(z, eye), 1];
  },
  persp: (fovy, aspect, n, f) => {
    const t = 1 / Math.tan(fovy / 2);
    return [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0];
  },
};
// unit vector perpendicular to a (any)
export function perp(a) { return Math.abs(a[1]) < 0.9 ? V.norm(V.cross(a, [0, 1, 0])) : V.norm(V.cross(a, [1, 0, 0])); }
// rotate v around unit axis k by angle a (Rodrigues)
export function rotAxis(v, k, a) {
  const c = Math.cos(a), s = Math.sin(a), d = V.dot(k, v), x = V.cross(k, v);
  return [v[0] * c + x[0] * s + k[0] * d * (1 - c), v[1] * c + x[1] * s + k[1] * d * (1 - c), v[2] * c + x[2] * s + k[2] * d * (1 - c)];
}
export const hexLin = (h) => srgbToLin(hexToRgb(h));
export function srgbToLin(c) { return c.map((v) => Math.pow(v / 255, 2.2)); }
export function pcCol(rgb255, k = 1) { return new pc.Color(clamp((rgb255[0] / 255) * k, 0, 1), clamp((rgb255[1] / 255) * k, 0, 1), clamp((rgb255[2] / 255) * k, 0, 1)); }
export function pcHex(h, k = 1) { return pcCol(hexToRgb(h), k); }

/* ---------- procedural geometry ---------- */
// Vertex colours are 8-bit sRGB (materials set vertexColorGamma).
export class Geo {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  get nv() { return this.p.length / 3; }
  v(p, n, u, v, col) {
    this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.uv.push(u, v);
    if (col) this.c.push(col[0] | 0, col[1] | 0, col[2] | 0, col[3] === undefined ? 255 : col[3] | 0); else this.c.push(255, 255, 255, 255);
    return this.nv - 1;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  // append another Geo transformed by a column-major matrix (normals by its rotation part, renormalised)
  add(g, m) {
    const b = this.nv;
    for (let k = 0; k < g.nv; k++) {
      const x = g.p[k * 3], y = g.p[k * 3 + 1], z = g.p[k * 3 + 2];
      const nx = g.n[k * 3], ny = g.n[k * 3 + 1], nz = g.n[k * 3 + 2];
      if (m) {
        this.p.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
        const n = V.norm([m[0] * nx + m[4] * ny + m[8] * nz, m[1] * nx + m[5] * ny + m[9] * nz, m[2] * nx + m[6] * ny + m[10] * nz]);
        this.n.push(n[0], n[1], n[2]);
      } else { this.p.push(x, y, z); this.n.push(nx, ny, nz); }
    }
    for (let k = 0; k < g.uv.length; k++) this.uv.push(g.uv[k]);
    for (let k = 0; k < g.c.length; k++) this.c.push(g.c[k]);
    for (let k = 0; k < g.i.length; k++) this.i.push(g.i[k] + b);
    return this;
  }
  tint(fn) { for (let k = 0; k < this.nv; k++) { const c = fn(k, [this.c[k * 4], this.c[k * 4 + 1], this.c[k * 4 + 2], this.c[k * 4 + 3]]); for (let j = 0; j < 4; j++) this.c[k * 4 + j] = clamp(c[j] === undefined ? 255 : c[j], 0, 255) | 0; } return this; }
  smoothNormals() {
    const n = new Float32Array(this.p.length);
    for (let k = 0; k < this.i.length; k += 3) {
      const a = this.i[k] * 3, b = this.i[k + 1] * 3, c = this.i[k + 2] * 3;
      const u = [this.p[b] - this.p[a], this.p[b + 1] - this.p[a + 1], this.p[b + 2] - this.p[a + 2]];
      const w = [this.p[c] - this.p[a], this.p[c + 1] - this.p[a + 1], this.p[c + 2] - this.p[a + 2]];
      const f = V.cross(u, w);
      for (const q of [a, b, c]) { n[q] += f[0]; n[q + 1] += f[1]; n[q + 2] += f[2]; }
    }
    for (let k = 0; k < n.length; k += 3) { const v = V.norm([n[k], n[k + 1], n[k + 2]]); this.n[k] = v[0]; this.n[k + 1] = v[1]; this.n[k + 2] = v[2]; }
    return this;
  }
}

// Meshes kept in a cache are shared by entities that get destroyed and rebuilt; PlayCanvas frees a
// mesh when its last mesh instance goes, so cached meshes hold one extra reference.
export function kept(m) { m.incRefCount(); return m; }
export function keptAll(o) { for (const k in o) if (o[k] && o[k].incRefCount) o[k].incRefCount(); return o; }
export function toMesh(g, opts = {}) {
  const m = new pc.Mesh(R3.device);
  m.setPositions(new Float32Array(g.p));
  m.setNormals(new Float32Array(g.n));
  m.setUvs(0, new Float32Array(g.uv));
  if (opts.colors !== false) m.setColors32(new Uint8Array(g.c));
  if (opts.tangents) m.setVertexStream(pc.SEMANTIC_TANGENT, pc.calculateTangents(g.p, g.n, g.uv, g.i), 4);
  m.setIndices(g.nv > 65535 ? new Uint32Array(g.i) : new Uint16Array(g.i));
  m.update(pc.PRIMITIVE_TRIANGLES);
  return m;
}

// Surface of revolution around +y. prof = [[r, y], ...] from top to bottom. Smooth normals.
// opt.rmod(phi, t) multiplies the radius (ribs, quilting), opt.col(t, phi) gives a vertex colour.
export function gLathe(prof, segs, opt = {}) {
  const g = new Geo(), n = prof.length;
  // arc length for v
  const s = [0]; for (let j = 1; j < n; j++) s.push(s[j - 1] + Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]));
  const L = s[n - 1] || 1;
  for (let j = 0; j < n; j++) {
    const a = prof[Math.max(0, j - 1)], b = prof[Math.min(n - 1, j + 1)];
    const tr = b[0] - a[0], ty = b[1] - a[1];               // profile tangent (top to bottom)
    for (let k = 0; k <= segs; k++) {
      const phi = (k / segs) * TAU, cs = Math.cos(phi), sn = Math.sin(phi);
      const t = s[j] / L, rm = opt.rmod ? opt.rmod(phi, t) : 1, r = prof[j][0] * rm;
      // outward normal of the profile: rotate the tangent by -90deg in (r, y)
      let nr = -ty, ny = tr; const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l;
      if (nr < 0 && prof[j][0] > 1e-4 && opt.flip !== false) { /* keep as is: profiles go top->bottom */ }
      g.v([cs * r, prof[j][1], sn * r], [cs * nr, ny, sn * nr], (k / segs) * (opt.uScale || 1), t * (opt.vScale || 1), opt.col ? opt.col(t, phi) : null);
    }
  }
  for (let j = 0; j < n - 1; j++) for (let k = 0; k < segs; k++) {
    const a = j * (segs + 1) + k, b = a + segs + 1;
    g.i.push(a, a + 1, b, b, a + 1, b + 1);
  }
  if (opt.rmod) g.smoothNormals();
  return g;
}

// Tube along a polyline with parallel-transport frames. rad(t) radius, sides, optional colour fn.
export function gTube(pts, rad, sides, opt = {}) {
  const g = new Geo(), n = pts.length;
  if (n < 2) return g;
  const T = [];
  for (let i = 0; i < n; i++) T.push(V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let N = perp(T[0]);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const ax = V.cross(T[i - 1], T[i]), s = V.len(ax);
      if (s > 1e-6) N = rotAxis(N, V.mul(ax, 1 / s), Math.asin(Math.min(1, s)));
      acc += V.len(V.sub(pts[i], pts[i - 1]));
    }
    const B = V.cross(T[i], N), t = i / (n - 1), r = typeof rad === 'function' ? rad(t) : rad;
    const tw = (opt.twist || 0) * acc;
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * TAU + tw, d = V.add(V.mul(N, Math.cos(a)), V.mul(B, Math.sin(a)));
      g.v(V.add(pts[i], V.mul(d, r)), d, k / sides, acc * (opt.vScale || 1), opt.col ? opt.col(t, k / sides) : null);
    }
  }
  // counter-clockwise seen from outside (B = T x N, so (along, around) would face inward)
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) {
    const a = i * (sides + 1) + k, b = a + sides + 1;
    g.i.push(a, a + 1, b, a + 1, b + 1, b);
  }
  if (opt.caps) {
    const capCol = opt.capCol || opt.col;
    for (const [i, sgn] of [[0, -1], [n - 1, 1]]) {
      const c = g.v(pts[i], V.mul(T[i], sgn), 0.5, 0.5, capCol ? capCol(i ? 1 : 0, 0) : null);
      const B = V.cross(T[i], N);
      const r = typeof rad === 'function' ? rad(i / (n - 1)) : rad;
      const first = g.nv;
      for (let k = 0; k <= sides; k++) { const a = (k / sides) * TAU; g.v(V.add(pts[i], V.add(V.mul(N, Math.cos(a) * r), V.mul(B, Math.sin(a) * r))), V.mul(T[i], sgn), 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5, capCol ? capCol(i ? 1 : 0, 0) : null); }
      for (let k = 0; k < sides; k++) sgn > 0 ? g.tri(c, first + k, first + k + 1) : g.tri(c, first + k + 1, first + k);
    }
  }
  return g;
}

// Box with rounded edges (radius r), centred at the origin. UVs are planar per face in metres * uvk.
export function gRoundBox(w, h, d, r, q = 3, uvk = 1, col) {
  const g = new Geo(), hx = w / 2, hy = h / 2, hz = d / 2;
  r = Math.min(r, hx * 0.99, hy * 0.99, hz * 0.99);
  const axisPts = (a) => {
    const o = [];
    for (let k = 0; k <= q; k++) o.push(-a + r * (1 - Math.cos((k / q) * Math.PI / 2)));
    for (let k = q; k >= 0; k--) o.push(a - r * (1 - Math.cos((k / q) * Math.PI / 2)));
    return o.filter((v, i, arr) => i === 0 || Math.abs(v - arr[i - 1]) > 1e-6);
  };
  const X = axisPts(hx), Y = axisPts(hy), Z = axisPts(hz);
  const faces = [
    [[0, 0, 1], (u, v) => [u, v, hz], X, Y, (p) => [p[0], p[1]]], [[0, 0, -1], (u, v) => [-u, v, -hz], X, Y, (p) => [-p[0], p[1]]],
    [[1, 0, 0], (u, v) => [hx, v, -u], Z, Y, (p) => [-p[2], p[1]]], [[-1, 0, 0], (u, v) => [-hx, v, u], Z, Y, (p) => [p[2], p[1]]],
    [[0, 1, 0], (u, v) => [u, hy, -v], X, Z, (p) => [p[0], -p[2]]], [[0, -1, 0], (u, v) => [u, -hy, v], X, Z, (p) => [p[0], p[2]]],
  ];
  for (const [fn, map, U, W, uvf] of faces) {
    const base = g.nv;
    for (const v of W) for (const u of U) {
      const p0 = map(u, v);
      const inner = [clamp(p0[0], -hx + r, hx - r), clamp(p0[1], -hy + r, hy - r), clamp(p0[2], -hz + r, hz - r)];
      let nn = V.sub(p0, inner); const l = V.len(nn); nn = l > 1e-7 ? V.mul(nn, 1 / l) : fn;
      const p = r > 0 && l > 1e-7 ? V.add(inner, V.mul(nn, r)) : p0;
      const uv = uvf(p);
      g.v(p, nn, uv[0] * uvk, uv[1] * uvk, col);
    }
    const nu = U.length;
    for (let j = 0; j < W.length - 1; j++) for (let i = 0; i < nu - 1; i++) {
      const a = base + j * nu + i;
      g.i.push(a, a + 1, a + nu + 1, a, a + nu + 1, a + nu);
    }
  }
  return g;
}

export function gQuad(a, b, c, d, n, uvs, col) {
  const g = new Geo();
  const i0 = g.v(a, n, uvs[0][0], uvs[0][1], col), i1 = g.v(b, n, uvs[1][0], uvs[1][1], col), i2 = g.v(c, n, uvs[2][0], uvs[2][1], col), i3 = g.v(d, n, uvs[3][0], uvs[3][1], col);
  g.quad(i0, i1, i2, i3);
  return g;
}
// Plane in x/y facing +z, subdivided, with an optional displacement fn(u, v) -> z.
export function gGrid(w, h, nu, nv, disp, uvk = 1) {
  const g = new Geo();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    g.v([u * w, v * h, disp ? disp(u, v) : 0], [0, 0, 1], u * w * uvk, v * h * uvk);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; g.i.push(a, a + 1, b + 1, a, b + 1, b); }
  if (disp) g.smoothNormals();
  return g;
}
// Puffy 2D outline (star, heart) extruded with a raised centre on both faces. Outline in x/y, unit size.
export function gPuffy(outline, depth, rim) {
  const g = new Geo(), n = outline.length;
  for (const s of [1, -1]) {
    const c = g.v([0, 0, depth * s], [0, 0, s], 0.5, 0.5);
    const ring = outline.map((p) => g.v([p[0], p[1], rim * s], [0, 0, s], 0.5 + p[0] * 0.5, 0.5 + p[1] * 0.5));
    for (let k = 0; k < n; k++) s > 0 ? g.tri(c, ring[k], ring[(k + 1) % n]) : g.tri(c, ring[(k + 1) % n], ring[k]);
  }
  // rim band
  const base = g.nv;
  for (let k = 0; k <= n; k++) {
    const p = outline[k % n], q = outline[(k + 1) % n], o = outline[(k - 1 + n) % n];
    const e = V.norm([q[1] - o[1], -(q[0] - o[0]), 0]);
    g.v([p[0], p[1], rim], e, k / n, 0); g.v([p[0], p[1], -rim], e, k / n, 1);
  }
  for (let k = 0; k < n; k++) { const a = base + k * 2; g.i.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  return g.smoothNormals();
}
export function starOutline(points, inner) {
  const o = [];
  for (let k = 0; k < points * 2; k++) { const a = Math.PI / 2 + (k / (points * 2)) * TAU, r = k % 2 ? inner : 1; o.push([Math.cos(a) * r, Math.sin(a) * r]); }
  return o;
}
export function heartOutline(n = 48) {
  const o = [];
  for (let k = 0; k < n; k++) { const t = (k / n) * TAU; o.push([(16 * Math.pow(Math.sin(t), 3)) / 17, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17 + 0.1]); }
  return o.reverse();
}
// Faceted 3D star (a cut-metal topper): every point is a ridge from a raised centre on each face to
// the tip, so each point has two flat facets per side that catch the light separately.
export function gFacetStar(points, inner, depth, rim) {
  const g = new Geo(), o = starOutline(points, inner), n = o.length;
  for (const s of [1, -1]) {
    const apex = [0, 0, depth * s];
    for (let k = 0; k < n; k++) {
      const a = [o[k][0], o[k][1], rim * s], b = [o[(k + 1) % n][0], o[(k + 1) % n][1], rim * s];
      let nrm = V.norm(V.cross(V.sub(a, apex), V.sub(b, apex))); if (nrm[2] * s < 0) nrm = V.mul(nrm, -1);
      // each facet's normals lean toward a rounded shape, so a flat facet still sweeps across the
      // room in reflections (a perfectly flat mirror facet would show one dark patch of wall)
      const vn = (p) => V.norm(V.add(V.mul(nrm, 0.6), V.mul(V.norm([p[0], p[1], p[2] * 2.5]), 0.4)));
      const i0 = g.v(apex, vn(apex), 0.5, 0.5), i1 = g.v(a, vn(a), 0.5 + a[0] * 0.5, 0.5 + a[1] * 0.5), i2 = g.v(b, vn(b), 0.5 + b[0] * 0.5, 0.5 + b[1] * 0.5);
      s > 0 ? g.tri(i0, i1, i2) : g.tri(i0, i2, i1);
    }
  }
  // thin flat band around the edge
  for (let k = 0; k < n; k++) {
    const p = o[k], q = o[(k + 1) % n], e = V.norm([q[1] - p[1], -(q[0] - p[0]), 0]);
    const a = g.v([p[0], p[1], rim], e, 0, 0), b = g.v([q[0], q[1], rim], e, 1, 0), c = g.v([q[0], q[1], -rim], e, 1, 1), d = g.v([p[0], p[1], -rim], e, 0, 1);
    g.quad(a, d, c, b);
  }
  return g;
}
export function gSphere(segs = 32, rings = 20, rmod) {
  const prof = []; for (let j = 0; j <= rings; j++) { const a = (j / rings) * Math.PI; prof.push([Math.sin(a), Math.cos(a)]); }
  prof[0][0] = 1e-4; prof[rings][0] = 1e-4;
  return gLathe(prof, segs, { rmod });
}
// catmull-rom resample of a polyline
export function catmull(pts, per) {
  const out = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1, 2].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  out.push(pts[n - 1]);
  return out;
}

/* ---------- instancing ---------- */
// One draw for many copies of a mesh. mats = Float32Array of column-major 4x4 matrices.
export function instanced(mesh, mat, mats, n, parent, o = {}) {
  const mi = new pc.MeshInstance(mesh, mat);
  const vb = new pc.VertexBuffer(R3.device, pc.VertexFormat.getDefaultInstancingFormat(R3.device), Math.max(1, n), { data: n ? mats.slice(0, n * 16) : new Float32Array(16) });
  mi.setInstancing(vb);
  mi.instancingCount = n;
  mi.cull = false;
  const e = new pc.Entity(o.name || 'inst');
  e.addComponent('render', { meshInstances: [mi], castShadows: o.shadows !== false, receiveShadows: true });
  (parent || R3.app.root).addChild(e);
  if (o.prepass && R3.preLayer) {
    // same instances again, depth only, in the layer that renders before World (see R3.init)
    const pm = new pc.MeshInstance(mesh, R3.depthMat);
    pm.setInstancing(vb); pm.instancingCount = n; pm.cull = false;
    const pe = new pc.Entity((o.name || 'inst') + '-depth');
    pe.addComponent('render', { meshInstances: [pm], castShadows: false, receiveShadows: false, layers: [R3.preLayer.id] });
    e.addChild(pe);
  }
  return { e, mi, vb };
}
export function meshEntity(mesh, mat, parent, o = {}) {
  const e = new pc.Entity(o.name || 'mesh');
  const mi = new pc.MeshInstance(mesh, mat);
  e.addComponent('render', { meshInstances: [mi], castShadows: o.shadows !== false, receiveShadows: true });
  (parent || R3.app.root).addChild(e);
  return e;
}
export class MatBuf {            // growable Float32Array of 4x4 matrices
  constructor(n = 16) { this.d = new Float32Array(n * 16); this.n = 0; }
  push(m) {
    if ((this.n + 1) * 16 > this.d.length) { const nd = new Float32Array(this.d.length * 2); nd.set(this.d); this.d = nd; }
    this.d.set(m, this.n * 16); this.n++;
  }
}

/* ---------- textures ---------- */
export function texFromCanvas(cv, o = {}) {
  const t = new pc.Texture(R3.device, {
    name: o.name || 'canvas', width: cv.width, height: cv.height, format: o.linear ? pc.PIXELFORMAT_RGBA8 : pc.PIXELFORMAT_SRGBA8,
    mipmaps: o.mipmaps !== false, minFilter: o.mipmaps === false ? pc.FILTER_LINEAR : pc.FILTER_LINEAR_MIPMAP_LINEAR, magFilter: pc.FILTER_LINEAR,
    addressU: o.clamp ? pc.ADDRESS_CLAMP_TO_EDGE : pc.ADDRESS_REPEAT, addressV: o.clamp ? pc.ADDRESS_CLAMP_TO_EDGE : pc.ADDRESS_REPEAT, anisotropy: 8,
  });
  t.setSource(cv);
  return t;
}
// Packed photo textures (assets/textures.js). Loads asynchronously; cb(texture) when ready.
R3.pending = 0;
export function photoTex(name, linear, cb) {
  const src = TEXTURES[name];
  if (!src) return false;
  R3.pending++;
  const img = new Image();
  // decode() decodes off the main thread before the texture is made, so the upload in a frame later
  // copies pixels instead of decoding a 2K photo there and then
  const t0 = performance.now();
  const ready = () => {
    (R3.loadLog || (R3.loadLog = [])).push(['tex ' + name, Math.round(t0), Math.round(performance.now())]);   // (for tools/cdp-shoot.mjs)
    const t = new pc.Texture(R3.device, {
      name, width: img.width, height: img.height, format: linear ? pc.PIXELFORMAT_RGBA8 : pc.PIXELFORMAT_SRGBA8, mipmaps: true,
      minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR, magFilter: pc.FILTER_LINEAR, addressU: pc.ADDRESS_REPEAT, addressV: pc.ADDRESS_REPEAT, anisotropy: 8,
    });
    t.setSource(img);
    cb(t);
    R3.pending--;
    if (!R3.pending && R3.onTexturesReady) R3.onTexturesReady();
  };
  const failed = () => { R3.pending--; if (!R3.pending && R3.onTexturesReady) R3.onTexturesReady(); };
  let settled = false;
  const once = (fn) => () => { if (!settled) { settled = true; fn(); } };
  img.onload = img.decode ? null : once(ready);
  img.onerror = once(failed);
  img.src = src;
  // (decode() can refuse an image that still loads; then the load event finishes the job)
  if (img.decode) img.decode().then(once(ready), () => { if (img.complete && img.naturalWidth) once(ready)(); else img.onload = once(ready); });
  return true;
}
// Standard PBR material. o: diffuse (hex or [r,g,b] 0-255), metal, gloss, map (photo texture base name),
// tile [u, v], vcol (multiply vertex colours), cc (clear coat), sheen, emissive, opacity...
export function stdMat(o = {}) {
  const m = new pc.StandardMaterial();
  m.useMetalness = true;
  m.metalness = o.metal || 0;
  m.gloss = o.gloss === undefined ? 0.35 : o.gloss;
  m.diffuse = typeof o.diffuse === 'string' ? pcHex(o.diffuse) : o.diffuse ? pcCol(o.diffuse) : new pc.Color(1, 1, 1);
  if (o.vcol) { m.diffuseVertexColor = true; m.vertexColorGamma = true; }
  if (o.cc) { m.clearCoat = o.cc; m.clearCoatGloss = o.ccGloss || 0.9; }
  if (o.sheen) { m.useSheen = true; m.sheen = typeof o.sheen === 'string' ? pcHex(o.sheen) : pcCol(o.sheen); m.sheenGloss = o.sheenGloss || 0.3; }
  if (o.emissive) { m.emissive = typeof o.emissive === 'string' ? pcHex(o.emissive) : pcCol(o.emissive); m.emissiveIntensity = o.emissiveK || 1; }
  if (o.twoSided) { m.cull = pc.CULLFACE_NONE; m.twoSidedLighting = true; }
  if (o.spec !== undefined) { m.specularityFactor = o.spec; }
  if (o.bump !== undefined) m.bumpiness = o.bump;
  const tile = o.tile ? new pc.Vec2(o.tile[0], o.tile[1]) : null;
  const setTile = (key) => { if (tile) m[key + 'Tiling'] = tile; if (o.rot) m[key + 'Rotation'] = o.rot; };
  if (o.map) {
    photoTex(o.map + '_diff', false, (t) => { m.diffuseMap = t; setTile('diffuseMap'); m.update(); });
    photoTex(o.map + '_nor_gl', true, (t) => { m.normalMap = t; setTile('normalMap'); m.update(); });
    if (o.arm) photoTex(o.map + '_arm', true, (t) => {
      m.glossMap = t; m.glossMapChannel = 'g'; m.glossInvert = true; setTile('glossMap');
      if (o.ao !== false) { m.aoMap = t; m.aoMapChannel = 'r'; setTile('aoMap'); }
      m.update();
    });
  }
  if (o.diffuseMap) { m.diffuseMap = o.diffuseMap; setTile('diffuseMap'); }
  if (o.normalMap) { m.normalMap = o.normalMap; setTile('normalMap'); }
  if (o.glossMap) { m.glossMap = o.glossMap; m.glossMapChannel = o.glossCh || 'g'; setTile('glossMap'); }
  if (o.metalMap) { m.metalnessMap = o.metalMap; m.metalnessMapChannel = o.metalCh || 'r'; setTile('metalnessMap'); }
  if (o.alphaTest) { m.opacityMap = o.diffuseMap; m.opacityMapChannel = 'a'; m.alphaTest = o.alphaTest; m.alphaToCoverage = true; }
  if (o.blend) { m.blendType = pc.BLEND_NORMAL; m.opacity = o.opacity === undefined ? 1 : o.opacity; m.depthWrite = false; }
  m.update();
  return m;
}

/* ---------- procedural canvas textures ---------- */
export function canvasTex(w, h, draw, o) { const c = makeCanvas(w, h); draw(c.getContext('2d'), w, h); return texFromCanvas(c, o); }
export const PTEX = {
  // soft round sprite for halos and fire glow
  halo: () => canvasTex(128, 128, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (x + 0.5) / w * 2 - 1, dy = (y + 0.5) / h * 2 - 1, r2 = dx * dx + dy * dy;
      const a = Math.max(0, Math.exp(-r2 * 4.2) - Math.exp(-4.2)) / (1 - Math.exp(-4.2)) * 0.75 + Math.max(0, Math.exp(-r2 * 40)) * 0.25;
      const o = (y * w + x) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = 255; img.data[o + 3] = Math.round(clamp(a, 0, 1) * 255);
    }
    g.putImageData(img, 0, 0);
  }, { clamp: true, linear: true }),
  flame: () => canvasTex(64, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h * 0.75, 0, w / 2, h * 0.66, h * 0.58);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(w / 2, 1); g.bezierCurveTo(w * 0.66, h * 0.34, w, h * 0.6, w * 0.9, h * 0.8); g.bezierCurveTo(w * 0.76, h, w * 0.24, h, w * 0.1, h * 0.8); g.bezierCurveTo(0, h * 0.6, w * 0.34, h * 0.34, w / 2, 1); g.fill();
  }, { clamp: true, linear: true }),
  snow: () => canvasTex(32, 32, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }, { clamp: true, linear: true }),
  // night sky seen through the window: deep blue with a faint snowy ground and tree line
  sky: () => canvasTex(512, 768, (g, w, h) => {
    const rnd = mulberry32(22);
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#020a1e'); gr.addColorStop(0.55, '#08204f'); gr.addColorStop(0.8, '#123a7a'); gr.addColorStop(1, '#1d4f96');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) { const x = rnd() * w, y = h * (0.78 + rnd() * 0.06), s = 50 + rnd() * 90; g.fillStyle = 'rgba(6,18,40,0.85)'; g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.3, y + 4); g.lineTo(x - s * 0.3, y + 4); g.fill(); }
    const gg = g.createLinearGradient(0, h * 0.84, 0, h); gg.addColorStop(0, '#5c79a8'); gg.addColorStop(1, '#8fa6cc');
    g.fillStyle = gg; g.beginPath(); g.moveTo(0, h * 0.86); g.quadraticCurveTo(w * 0.5, h * 0.82, w, h * 0.85); g.lineTo(w, h); g.lineTo(0, h); g.fill();
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(220,232,255,${0.15 + rnd() * 0.5})`; const s = 0.6 + rnd() * rnd() * 3.5; g.beginPath(); g.arc(rnd() * w, rnd() * h, s, 0, TAU); g.fill(); }
  }),
  // mercury glass: mottled silvering with dark specks. R = metalness, G = gloss
  mercury: () => canvasTex(512, 256, (g, w, h) => {
    const rnd = mulberry32(31);
    g.fillStyle = 'rgb(255,235,0)'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 380; i++) { const r = 0.5 + rnd() * rnd() * 2.4; g.fillStyle = `rgba(${40 + rnd() * 80 | 0},${90 + rnd() * 70 | 0},0,${0.5 + rnd() * 0.5})`; g.beginPath(); g.ellipse(rnd() * w, rnd() * h, r * 1.6, r, rnd() * 3, 0, TAU); g.fill(); }
    for (let i = 0; i < 60; i++) { const x = rnd() * w, y = rnd() * h, r = 6 + rnd() * 18; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(160,170,0,0.5)'); gr.addColorStop(1, 'rgba(160,170,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  }, { linear: true }),
  // glitter: random micro-facet normals (tangent space)
  glitter: () => canvasTex(256, 256, (g, w, h) => {
    const rnd = mulberry32(32), img = g.createImageData(w, h);
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const a = rnd() * TAU, t = Math.pow(rnd(), 0.7) * 0.85;
      const nx = Math.cos(a) * t, ny = Math.sin(a) * t, nz = Math.sqrt(Math.max(0, 1 - t * t));
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const o = ((y + dy) * w + x + dx) * 4; img.data[o] = (nx * 0.5 + 0.5) * 255; img.data[o + 1] = (ny * 0.5 + 0.5) * 255; img.data[o + 2] = (nz * 0.5 + 0.5) * 255; img.data[o + 3] = 255; }
    }
    g.putImageData(img, 0, 0);
  }, { linear: true, mipmaps: true }),
  // kraft paper: warm brown fibres + faint creases
  kraft: () => canvasTex(512, 512, (g, w, h) => {
    const rnd = mulberry32(18);
    g.fillStyle = '#b48a5c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { g.strokeStyle = `rgba(${rnd() < 0.5 ? '120,86,52' : '214,180,136'},${0.08 + rnd() * 0.18})`; g.lineWidth = 0.6 + rnd(); const x = rnd() * w, y = rnd() * h, a = rnd() * TAU, l = 2 + rnd() * 7; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
    for (let i = 0; i < 7; i++) { g.strokeStyle = 'rgba(90,62,36,0.12)'; g.lineWidth = 1.5; g.beginPath(); const y = rnd() * h; g.moveTo(0, y); g.lineTo(w, y + (rnd() - 0.5) * 80); g.stroke(); }
  }),
  // wrapping paper for the "bright" style (seeded per present)
  paper: (col, kind, seed) => canvasTex(256, 256, (g, w, h) => {
    const rnd = mulberry32(seed), c = rgba(col), lite = rgba(mixC(col, [255, 255, 255], 0.75));
    g.fillStyle = c; g.fillRect(0, 0, w, h);
    if (kind === 1) { g.strokeStyle = lite; g.lineWidth = 14; for (let x = -h; x < w + h; x += 48) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + h, h); g.stroke(); } }
    if (kind === 2) { g.fillStyle = lite; for (let y = 16; y < h; y += 42) for (let x = 16 + ((y / 42) % 2) * 21; x < w; x += 42) { g.beginPath(); g.arc(x, y, 7, 0, TAU); g.fill(); } }
    for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.04})`; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
  }),
  // book spines: atlas of 16 x 3 spines, each 128 x 512 (a spine is about four times as tall as it is
  // wide), with real titles and authors (public-domain classics and Christmas books), in four
  // bindings: gilt leather, cloth with a paper label, a modern jacket with a colour band, two-tone
  books: () => {
    const W = 2048, CW = 128, CH = 512, c = makeCanvas(W, W), g = c.getContext('2d'), rnd = mulberry32(51);
    const cols = [[118, 22, 26], [150, 28, 34], [72, 18, 24], [22, 70, 48], [16, 48, 34], [24, 40, 86], [34, 72, 140], [22, 86, 94], [176, 128, 36], [196, 160, 64], [84, 34, 76], [112, 40, 60],
      [226, 214, 186], [160, 132, 96], [30, 28, 30], [70, 78, 90], [188, 92, 96], [118, 140, 104], [96, 104, 46], [204, 88, 40]];
    const TITLES = [
      ['A Christmas Carol', 'Dickens'], ['Little Women', 'Alcott'], ['The Night Before Christmas', 'Moore'], ['Pride and Prejudice', 'Austen'], ['Moby-Dick', 'Melville'],
      ['Great Expectations', 'Dickens'], ['Jane Eyre', 'Brontë'], ['The Nutcracker', 'Hoffmann'], ['Treasure Island', 'Stevenson'], ['Emma', 'Austen'], ['Dracula', 'Stoker'],
      ['Peter Pan', 'Barrie'], ['Wuthering Heights', 'Brontë'], ['The Odyssey', 'Homer'], ['Hamlet', 'Shakespeare'], ['Walden', 'Thoreau'], ['Frankenstein', 'Shelley'],
      ['Persuasion', 'Austen'], ['The Snow Queen', 'Andersen'], ['Anna Karenina', 'Tolstoy'], ['Middlemarch', 'Eliot'], ['Robinson Crusoe', 'Defoe'], ['The Iliad', 'Homer'],
      ['Les Misérables', 'Hugo'], ['War and Peace', 'Tolstoy'], ['Heidi', 'Spyri'], ['The Gift of the Magi', 'O. Henry'], ['Winter Tales', 'Andersen'], ['Alice in Wonderland', 'Carroll'],
      ['The Secret Garden', 'Burnett'], ['Sense and Sensibility', 'Austen'], ['Don Quixote', 'Cervantes'], ['The Jungle Book', 'Kipling'], ['Oliver Twist', 'Dickens'],
      ['Ivanhoe', 'Scott'], ['The Three Musketeers', 'Dumas'], ['Anne of Green Gables', 'Montgomery'], ['Black Beauty', 'Sewell'], ['The Wind in the Willows', 'Grahame'],
      ['Twelfth Night', 'Shakespeare'], ['Kidnapped', 'Stevenson'], ['Christmas Stories', 'Dickens'], ['Bleak House', 'Dickens'], ['Northanger Abbey', 'Austen'],
      ['The Time Machine', 'Wells'], ['Silas Marner', 'Eliot'], ['Gulliver\u2019s Travels', 'Swift'], ['Poems of Winter', 'Frost'],
    ];
    R3.bookCols = [];
    g.fillStyle = '#ece2c8'; g.fillRect(0, CH * 3 + 24, W, W - CH * 3 - 24);           // page edges strip
    for (let y = CH * 3 + 28; y < W; y += 3) { g.fillStyle = `rgba(120,100,70,${0.08 + rnd() * 0.1})`; g.fillRect(0, y, W, 1); }
    const serif = '"Book Antiqua", "Palatino Linotype", Georgia, serif', sans = '"Segoe UI", Arial, sans-serif';
    // a title along the spine, read top to bottom, shrunk to fit
    const spineText = (txt, cx, cy, len, size, font, col, weight = '600') => {
      g.save(); g.translate(cx, cy); g.rotate(Math.PI / 2);
      let s = size; g.font = `${weight} ${s}px ${font}`;
      while (g.measureText(txt).width > len && s > 14) { s -= 2; g.font = `${weight} ${s}px ${font}`; }
      g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 0, 0);
      g.restore();
    };
    for (let k = 0; k < 48; k++) {
      const x = (k % 16) * CW, y = Math.floor(k / 16) * CH, base = cols[Math.floor(rnd() * cols.length)].map((v) => Math.min(255, v * (0.85 + rnd() * 0.3)));
      const [title, author] = TITLES[k % TITLES.length], style = Math.floor(rnd() * 4), light = base[0] + base[1] + base[2] > 480;
      R3.bookCols.push(base);
      // binding: a rounded spine, darker at both edges
      const gr = g.createLinearGradient(x, 0, x + CW, 0);
      gr.addColorStop(0, rgba(mulC(base, 0.55))); gr.addColorStop(0.22, rgba(mulC(base, 1.12))); gr.addColorStop(0.7, rgba(base)); gr.addColorStop(1, rgba(mulC(base, 0.55)));
      g.fillStyle = gr; g.fillRect(x, y, CW, CH);
      const gold = 'rgba(226,188,112,0.96)', ivory = 'rgba(240,232,212,0.94)', dark = 'rgba(28,22,18,0.9)';
      const ink = light ? dark : style === 2 ? ivory : gold;
      if (style === 0) {
        // gilt leather: raised bands, gold rules, title between them
        for (const yy of [52, 64, CH - 70, CH - 58]) { g.fillStyle = rgba(mulC(base, 0.6)); g.fillRect(x, y + yy - 4, CW, 10); g.fillStyle = gold; g.fillRect(x + 6, y + yy, CW - 12, 2); }
        spineText(title, x + CW / 2, y + CH / 2 - 10, CH - 190, 46, serif, ink);
        spineText(author.toUpperCase(), x + CW / 2, y + CH - 100, 80, 20, serif, ink, '500');
      } else if (style === 1) {
        // cloth with a paper label
        g.fillStyle = 'rgba(236,224,196,0.95)'; g.fillRect(x + 14, y + 90, CW - 28, CH - 200);
        g.strokeStyle = 'rgba(60,40,24,0.6)'; g.lineWidth = 2; g.strokeRect(x + 19, y + 95, CW - 38, CH - 210);
        spineText(title, x + CW / 2, y + 90 + (CH - 200) / 2, CH - 230, 40, serif, dark);
        spineText(author, x + CW / 2, y + CH - 60, 70, 18, serif, light ? dark : ivory, '500');
      } else if (style === 2) {
        // modern jacket: a colour band and a bold sans title
        const band = cols[Math.floor(rnd() * cols.length)];
        g.fillStyle = rgba(band); g.fillRect(x, y + CH - 130, CW, 70);
        g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(x, y + CH - 134, CW, 4);
        spineText(title.toUpperCase(), x + CW / 2, y + (CH - 140) / 2 + 10, CH - 180, 40, sans, light ? dark : ivory, '700');
        spineText(author.toUpperCase(), x + CW / 2, y + CH - 95, 60, 18, sans, band[0] + band[1] + band[2] > 480 ? dark : ivory, '600');
        g.fillStyle = light ? dark : ivory; g.beginPath(); g.arc(x + CW / 2, y + CH - 30, 9, 0, TAU); g.fill();
      } else {
        // two-tone: a dark head and tail, gold title on the middle panel
        g.fillStyle = rgba(mulC(base, 0.45)); g.fillRect(x, y, CW, 70); g.fillRect(x, y + CH - 70, CW, 70);
        g.fillStyle = gold; g.fillRect(x + 4, y + 70, CW - 8, 3); g.fillRect(x + 4, y + CH - 73, CW - 8, 3);
        spineText(title, x + CW / 2, y + CH / 2, CH - 170, 44, serif, ink, '600');
        g.fillStyle = gold; g.font = `600 22px ${serif}`; g.textAlign = 'center'; g.fillText('\u2726', x + CW / 2, y + 44);
      }
      // wear: scuffs and a little sheen
      for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,240,220'},${rnd() * 0.06})`; g.fillRect(x + rnd() * CW, y + rnd() * CH, 2, 3); }
    }
    return texFromCanvas(c);
  },
  // an old library globe: teal-blue seas, parchment continents, meridians and parallels
  globe: () => canvasTex(512, 256, (g, w, h) => {
    const rnd = mulberry32(88);
    const sea = g.createLinearGradient(0, 0, 0, h); sea.addColorStop(0, '#2f5a66'); sea.addColorStop(0.5, '#3d7482'); sea.addColorStop(1, '#2f5a66');
    g.fillStyle = sea; g.fillRect(0, 0, w, h);
    // continents: clusters of soft blobs in old-map tans and greens
    const land = [[0.12, 0.3, 0.09], [0.2, 0.62, 0.08], [0.48, 0.32, 0.1], [0.52, 0.6, 0.09], [0.72, 0.36, 0.12], [0.84, 0.66, 0.06]];
    for (const [cx, cy, r] of land) for (let i = 0; i < 26; i++) {
      const a = rnd() * TAU, d = rnd() * r * w * 0.9, x = cx * w + Math.cos(a) * d, y = cy * h + Math.sin(a) * d * 0.6, s = (0.25 + rnd() * 0.5) * r * w * 0.5;
      g.fillStyle = rnd() < 0.7 ? '#d9c08c' : '#b7a873'; g.beginPath(); g.ellipse(x, y, s, s * 0.7, rnd(), 0, TAU); g.fill();
    }
    g.strokeStyle = 'rgba(60,40,20,0.45)'; g.lineWidth = 1;
    for (let k = 1; k < 12; k++) { g.beginPath(); g.moveTo((k * w) / 12, 0); g.lineTo((k * w) / 12, h); g.stroke(); }
    for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo(0, (k * h) / 6); g.lineTo(w, (k * h) / 6); g.stroke(); }
    for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,240,210'},${rnd() * 0.06})`; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
  }),
  // Persian rug: borders, guard stripes, lattice field and a central medallion
  rug: () => canvasTex(2048, 1365, (g, w, h) => {
    const rnd = mulberry32(21);
    const red = '#7a1c1a', navy = '#1b2440', cream = '#d9c49a', gold = '#b8893e', rust = '#a3442a', teal = '#2e5560', dark = '#3a1210';
    g.fillStyle = red; g.fillRect(0, 0, w, h);
    const rect = (m, col) => { g.fillStyle = col; g.fillRect(m, m, w - 2 * m, h - 2 * m); };
    rect(0, navy); rect(30, cream); rect(40, dark);
    // main border with repeating rosettes
    rect(46, navy);
    for (const [len, horiz] of [[w, true], [h, false]]) {
      const n = Math.round(len / 120);
      for (let k = 0; k < n; k++) for (const side of [0, 1]) {
        const t = (k + 0.5) / n * len, off = 46 + 62;
        const x = horiz ? t : (side ? w - off : off), y = horiz ? (side ? h - off : off) : t;
        g.save(); g.translate(x, y);
        g.fillStyle = k % 2 ? gold : rust; for (let p = 0; p < 8; p++) { g.rotate(Math.PI / 4); g.beginPath(); g.ellipse(18, 0, 16, 7, 0, 0, TAU); g.fill(); }
        g.fillStyle = cream; g.beginPath(); g.arc(0, 0, 9, 0, TAU); g.fill();
        g.fillStyle = red; g.beginPath(); g.arc(0, 0, 4, 0, TAU); g.fill();
        g.restore();
      }
    }
    rect(170, cream); rect(178, red); rect(186, dark); rect(192, red);
    // field lattice of small boteh / diamonds
    g.save(); g.beginPath(); g.rect(192, 192, w - 384, h - 384); g.clip();
    for (let y = 200; y < h - 190; y += 70) for (let x = 200 + ((y / 70) % 2) * 45; x < w - 190; x += 90) {
      g.fillStyle = (x + y) % 3 < 1 ? navy : (x + y) % 3 < 2 ? rust : teal;
      g.beginPath(); g.moveTo(x, y - 18); g.lineTo(x + 14, y); g.lineTo(x, y + 18); g.lineTo(x - 14, y); g.fill();
      g.fillStyle = cream; g.beginPath(); g.arc(x, y, 4, 0, TAU); g.fill();
    }
    // medallion
    const cx = w / 2, cy = h / 2;
    for (const [rx, ry, col] of [[520, 360, navy], [490, 335, cream], [470, 318, rust], [400, 270, navy], [300, 200, gold], [240, 160, red], [150, 100, navy], [80, 54, cream], [36, 24, rust]]) {
      g.fillStyle = col; g.beginPath();
      for (let k = 0; k <= 64; k++) { const a = (k / 64) * TAU, wob = 1 + 0.07 * Math.cos(a * 8); g.lineTo(cx + Math.cos(a) * rx * wob, cy + Math.sin(a) * ry * wob); }
      g.fill();
    }
    for (let p = 0; p < 16; p++) { const a = (p / 16) * TAU; g.fillStyle = p % 2 ? gold : cream; g.beginPath(); g.ellipse(cx + Math.cos(a) * 360, cy + Math.sin(a) * 240, 34, 14, a, 0, TAU); g.fill(); }
    // corner spandrels
    for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const x = sx ? w - 192 : 192, y = sy ? h - 192 : 192;
      g.fillStyle = navy; g.beginPath(); g.ellipse(x, y, 300, 200, 0, 0, TAU); g.fill();
      g.fillStyle = gold; g.beginPath(); g.ellipse(x, y, 230, 150, 0, 0, TAU); g.fill();
      g.fillStyle = rust; g.beginPath(); g.ellipse(x, y, 150, 100, 0, 0, TAU); g.fill();
    }
    g.restore();
    // wool texture: knots, abrash (colour banding) and wear
    for (let i = 0; i < 160000; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,236,200'},${rnd() * 0.1})`; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
    for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.06})`; g.fillRect(0, rnd() * h, w, 10 + rnd() * 40); }
  }),
  // short fringe threads (alpha)
  fringe: () => canvasTex(256, 32, (g, w, h) => {
    const rnd = mulberry32(23);
    for (let x = 0; x < w; x += 3) { g.strokeStyle = `rgba(${230 + rnd() * 20 | 0},${216 + rnd() * 20 | 0},${186 + rnd() * 20 | 0},1)`; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (rnd() - 0.5) * 4, h * (0.75 + rnd() * 0.25)); g.stroke(); }
  }, { linear: false }),
};
