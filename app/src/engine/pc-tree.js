import * as pc from 'playcanvas';
import { GARLAND_COLORS, ORN_COLORS, SKIRT_COLORS, TAU, TOPPER_COLORS, TREE_R, TREE_STYLES, TRUNK_H, clamp, coneR, garland, hexToRgb, hslToRgb, lerp, lights, mixC, mulC, mulberry32, presents, state, tree } from './core.js';
import { FX_STRIDE, SH_BULB_FS, SH_BULB_VS, fxFormat, fxMaterial } from './pc-fx.js';
import { Geo, M4, MatBuf, PTEX, R3, V, WR, canvasTex, catmull, gFacetStar, gLathe, gPuffy, gRoundBox, gSphere, gTube, heartOutline, instanced, kept, keptAll, meshEntity, pcCol, perp, rotAxis, srgbToLin, starOutline, stdMat, texFromCanvas, toMesh, treeK } from './pc-util.js';
import { placedList, sim } from './render2d.js';
import { topperSprite } from './sprites2d.js';

/* =====================================================================
   PlayCanvas renderer, part 4: the tree and everything on it.
   Tree layout (branches, tufts, ornament slots, lights, garland path, presents) comes from
   01-core.js and is shared with the 2D renderer. Here each tuft becomes a needle spray: a brown
   twig with ~60 individual needles, instanced ~5000 times.
   ===================================================================== */
export const SPRAY = { back: 0.45, front: 0.55, scale: 2.1 * 0.92 };   // spray spans -0.45..0.55 of its length along the tuft direction

/* ---------- needle spray template ---------- */
// A fir spray: a main twig with three pairs of side shoots, all clothed in needles. Spray space:
// x along the tuft direction (-SPRAY.back..SPRAY.front), y up, z to the side. Each needle is a
// two-triangle kite (pointed at both ends) with a slight crease in its normals.
export function frondGeo(seed, nN, st, lite) {
  const g = new Geo(), rnd = mulberry32(seed), K = 1.06;
  // real fir needles are a dusty blue-green: the 3D needles take the 2D palette a little toward grey
  const ds = st.desat3d || 0, tone = (c) => { const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; return [lerp(c[0], l, ds), lerp(c[1], l, ds), lerp(c[2], l, ds) * (1 + ds * 0.12)]; };
  const dark = tone(mulC(st.dark, K)), mid = tone(mulC(st.mid, K)), tip = tone(mulC(st.tip, K)), under = tone(st.under);
  const tc = mixC([80, 52, 38], [106, 70, 50], rnd());
  // twig bark: mottled light and dark along its length (the leaf scars of a real fir twig)
  const bark = (t, base) => mulC(tc, base * (0.78 + 0.34 * rnd()) * (0.85 + 0.3 * t));
  const line = (p0, dir, len, arch, segs) => {
    const s = V.norm(V.cross(dir, [0, 1, 0])), up = V.norm(V.cross(s, dir)), pts = [];
    for (let k = 0; k <= segs; k++) { const t = k / segs; pts.push(V.add(V.add(p0, V.mul(dir, len * t)), V.mul(up, arch * Math.sin(Math.PI * t * 0.9) + (k ? (rnd() - 0.5) * 0.005 : 0)))); }
    return pts;
  };
  const at = (pts, t) => { const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)); return [V.lerp(pts[i], pts[i + 1], f - i), V.norm(V.sub(pts[i + 1], pts[i]))]; };
  // needles along one twig; tAge shifts the colour toward the light new-growth green
  const needles = (pts, count, scale, tAge0, tAge1) => {
    for (let k = 0; k < count; k++) {
      const t = 0.03 + (0.95 * (k + rnd() * 0.7)) / count, [b, T] = at(pts, t);
      let S = V.cross(T, [0, 1, 0]); S = V.len(S) < 0.2 ? [0, 0, 1] : V.norm(S);
      const U = V.norm(V.cross(S, T));
      const phi = k * 2.39996 + rnd() * 0.6;
      let py = Math.sin(phi); const pz = Math.cos(phi), isUnder = py < -0.2;
      if (py < 0) py *= 0.62;                                      // all round the twig (bottle-brush), a little thinner underneath
      const pv = V.norm(V.add(V.mul(U, py + 0.14), V.mul(S, pz)));
      const lean = 0.68 + rnd() * 0.42;                            // angle from the twig, leaning toward its tip
      const dir = V.norm(V.add(V.mul(V.add(T, [0, 0.05, 0]), Math.cos(lean)), V.mul(pv, Math.sin(lean))));
      const len = (0.07 + rnd() * 0.04) * scale * (t > 0.88 ? 0.68 : 1) * (t < 0.1 ? 0.8 : 1);
      const hw = (0.0064 + rnd() * 0.002) / 2 * Math.sqrt(scale);
      let side = V.cross(dir, [0, 1, 0]); if (V.len(side) < 0.2) side = V.cross(dir, [0, 0, 1]); side = V.norm(side);
      let up = V.norm(V.cross(side, dir)); if (up[1] < 0) up = V.mul(up, -1);
      const m = V.add(V.add(b, V.mul(dir, len * 0.42)), V.mul(up, len * 0.05));
      const tp = V.add(V.add(b, V.mul(dir, len)), V.mul(up, len * 0.12));
      const age = lerp(tAge0, tAge1, t);
      let c0 = mixC(dark, mid, 0.45 + rnd() * 0.4), c1 = mixC(mid, tip, Math.min(1, 0.2 + rnd() * 0.45 + age * 0.3));
      if (isUnder) { c0 = mixC(c0, under, 0.25); c1 = mixC(c1, under, 0.4); }
      if (st.snow && up[1] > 0.3 && rnd() < 0.7) { c1 = [246, 248, 252]; c0 = mixC(c0, [232, 236, 242], 0.55); }
      const n0 = V.norm(V.add(up, V.mul(pv, 0.6))), cm = mixC(c0, c1, 0.45);
      const a = g.v(b, n0, 0.5, 0, c0);
      const l = g.v(V.sub(m, V.mul(side, hw)), V.norm(V.sub(n0, V.mul(side, 0.35))), 0, 0.42, cm);
      const r = g.v(V.add(m, V.mul(side, hw)), V.norm(V.add(n0, V.mul(side, 0.35))), 1, 0.42, cm);
      const e = g.v(tp, n0, 0.5, 1, c1);
      g.tri(a, r, l); g.tri(l, r, e);
    }
  };
  const main = line([-SPRAY.back, 0, 0], [1, 0, 0], 1, 0.03, lite ? 6 : 12);
  // the radius wobbles a little per ring: a lumpy twig instead of a smooth rod
  g.add(gTube(main, (t) => (0.0078 * (1 - t) + 0.003) * (0.88 + 0.24 * rnd()), lite ? 4 : 5, { col: (t) => bark(t, 0.8) }));
  needles(main, nN, 1, 0, 1);
  // side shoots, flat-ish like a fir, shorter toward the tip
  // (lite: the deep, dark sprays inside the crown get one pair of shoots and fewer needles)
  for (const [t0, L] of lite ? [[0.32, 0.34]] : [[0.2, 0.36], [0.4, 0.31], [0.6, 0.23]]) for (const sd of [-1, 1]) {
    const [b] = at(main, t0 + (rnd() - 0.5) * 0.06), ang = sd * (0.72 + rnd() * 0.3);
    const dir = V.norm([Math.cos(ang), 0.06 + rnd() * 0.12, Math.sin(ang)]), len = L * (0.85 + rnd() * 0.3);
    const pts = line(b, dir, len, 0.012, lite ? 3 : 6);
    g.add(gTube(pts, (t) => (0.0046 * (1 - t) + 0.0023) * (0.88 + 0.24 * rnd()), lite ? 3 : 4, { col: (t) => bark(t, 0.86) }));
    needles(pts, Math.round(nN * 0.56 * len / 0.3), 0.86, t0, t0 + 0.5);
  }
  return g;
}

// sprays deeper in the crown get darker materials: the light never reaches them (cheap occlusion)
export const NEEDLE_TIERS = [0.2, 0.34, 0.52, 0.76, 1.0];
export function needleTier(depth) { return depth < 0.5 ? 0 : depth < 0.64 ? 1 : depth < 0.77 ? 2 : depth < 0.89 ? 3 : 4; }
export function needleMats() {
  if (R3.needleMats) return R3.needleMats;
  // inner, middle and outer sprays: darker deeper in the crown (cheap ambient occlusion)
  R3.needleMats = NEEDLE_TIERS.map((k) => {
    const m = stdMat({ vcol: true, diffuse: [255 * k, 255 * k, 255 * k], gloss: 0.27, twoSided: true });
    m.emissive = new pc.Color(0.001, 0.001, 0.001); m.emissiveVertexColor = true;
    // thin needles let light through: lit from behind (a bulb or the lamp) they glow yellow-green
    m.diffuseTransmission = 0.3;
    m.diffuseTransmissionColor = new pc.Color(Math.min(1, 1.25 * k), Math.min(1, 1.45 * k), Math.min(1, 0.7 * k));
    m.diffuseTransmissionColorVertexColor = true;
    glowMaterial(m); swayMaterial(m);
    m.glowK = k;
    return m;
  });
  return R3.needleMats;
}

/* ---------- sprays sway when the tree turns ---------- */
// The instance matrix gets a shear along the spray, so each spray bends about its base sideways
// (tangent to the trunk) by about uSway radians, a little more or less per spray. The depth prepass
// uses the same code so both passes stay identical. uSway comes from a spring in R3.update.
const SWAY_VS = `
attribute vec4 instance_line1;
attribute vec4 instance_line2;
attribute vec4 instance_line3;
attribute vec4 instance_line4;
uniform float uSway;
mat4 getModelMatrix() {
	vec3 t = instance_line4.xyz;
	float r2 = max(dot(t.xz, t.xz), 1e-4);
	vec3 tg = vec3(-t.z, 0.0, t.x) * inversesqrt(r2);
	float sv = 0.6 + 0.8 * fract(sin(dot(t, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
	vec3 d = tg * (uSway * length(instance_line1.xyz) * sv * min(1.0, 0.25 + sqrt(r2) * 1.5));
	return matrix_model * mat4(instance_line1 + vec4(d, 0.0), instance_line2, instance_line3, instance_line4 + vec4(d * ${SPRAY.back.toFixed(3)}, 0.0));
}
`;
export function swayMaterial(m) {
  m.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('transformInstancingVS', SWAY_VS);
  m.shaderChunksVersion = pc.CHUNKAPI_2_8;
  // with the chunk replaced the engine no longer maps the instance attributes itself (same slots as its own)
  m.setAttribute('instance_line1', pc.SEMANTIC_ATTR11); m.setAttribute('instance_line2', pc.SEMANTIC_ATTR12);
  m.setAttribute('instance_line3', pc.SEMANTIC_ATTR14); m.setAttribute('instance_line4', pc.SEMANTIC_ATTR15);
  m.update();
  return m;
}

/* ---------- bulb light on the needles ---------- */
// 800 bulbs can't all be real lights. Their light is splatted into a 3D texture around the tree
// (tree-local space, ~3 cm cells) and the needle shader adds it as emission times the needle colour,
// so every bulb lights the needles next to it, as it does up close in real life.
export const GLOW_RES = [64, 72, 64];
const GLOW_EMISSIVE_PS = `
#ifndef MESH_COLOR
	uniform vec3 material_emissive;
#endif
uniform float material_emissiveIntensity;
uniform highp sampler3D uGlowVol;
uniform highp sampler3D uGlowAnim;
uniform mat4 uGlowM;
uniform vec3 uGlowK;
uniform vec3 uGlowTint;
void getEmission() {
	#ifdef MESH_COLOR
		dEmission = mesh_color.rgb * material_emissiveIntensity;
	#else
		dEmission = material_emissive * material_emissiveIntensity;
	#endif
	#ifdef STD_EMISSIVE_TEXTURE
	dEmission *= {STD_EMISSIVE_TEXTURE_DECODE}(texture2DBias({STD_EMISSIVE_TEXTURE_NAME}, {STD_EMISSIVE_TEXTURE_UV}, {STD_TEXTURE_BIAS})).{STD_EMISSIVE_TEXTURE_CHANNEL};
	#endif
	#ifdef STD_EMISSIVE_VERTEX
	dEmission *= saturate(vVertexColor.{STD_EMISSIVE_VERTEX_CHANNEL});
	#endif
	vec3 uvw = (uGlowM * vec4(vPositionW, 1.0)).xyz;
	vec3 g = texture(uGlowVol, uvw).rgb;
	// how bright the bulbs around here are right now relative to steady (twinkle, chase, cascade...)
	float a = texture(uGlowAnim, uvw).r * 2.0;
	dEmission += g * g * uGlowK * a * (dAlbedo + uGlowTint);
}
`;
// The animated part: a coarse 16 x 18 x 16 volume (about 13 cm cells) holding, per cell, the current
// brightness of its bulbs over their steady brightness. Rebuilt every frame from the bulb levels (a
// few thousand texels), so a chase or a cascade runs through the needle glow as well as the bulbs.
export const GLOW_ANIM_RES = [16, 18, 16];
export function glowAnimTexture() {
  if (R3.glowAnimTex) return R3.glowAnimTex;
  const [NX, NY, NZ] = GLOW_ANIM_RES;
  const t = (R3.glowAnimTex = new pc.Texture(R3.device, {
    name: 'bulb-glow-anim', width: NX, height: NY, depth: NZ, volume: true, format: pc.PIXELFORMAT_RGBA8, mipmaps: false,
    minFilter: pc.FILTER_LINEAR, magFilter: pc.FILTER_LINEAR, addressU: pc.ADDRESS_CLAMP_TO_EDGE, addressV: pc.ADDRESS_CLAMP_TO_EDGE, addressW: pc.ADDRESS_CLAMP_TO_EDGE,
  }));
  t.lock().fill(128); t.unlock();
  R3.glowAnimSteady = true;
  return t;
}
export function updateGlowAnim() {
  const B = R3.glowB, I = R3.bulbI, tex = R3.glowAnimTex; if (!B || !tex) return;
  const steady = state.lights.mode === 'steady' || !lights.n || !I || I.length !== lights.n;
  if (steady) { if (!R3.glowAnimSteady) { tex.lock().fill(128); tex.unlock(); R3.glowAnimSteady = true; } return; }
  const [NX, NY, NZ] = GLOW_ANIM_RES, N = NX * NY * NZ;
  const num = R3.glowAnimNum && R3.glowAnimNum.length === N ? R3.glowAnimNum.fill(0) : (R3.glowAnimNum = new Float32Array(N));
  const den = R3.glowAnimDen && R3.glowAnimDen.length === N ? R3.glowAnimDen.fill(0) : (R3.glowAnimDen = new Float32Array(N));
  for (let i = 0; i < lights.n; i++) {
    // trilinear splat onto the 8 texel centres around the bulb
    const fx = ((R3.bulbPos[i * 3] - B.min[0]) / B.size[0]) * NX - 0.5, fy = ((R3.bulbPos[i * 3 + 1] - B.min[1]) / B.size[1]) * NY - 0.5, fz = ((R3.bulbPos[i * 3 + 2] - B.min[2]) / B.size[2]) * NZ - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz), ux = fx - x0, uy = fy - y0, uz = fz - z0, v = I[i];
    for (let c = 0; c < 8; c++) {
      const x = x0 + (c & 1), y = y0 + ((c >> 1) & 1), z = z0 + (c >> 2);
      if (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NZ) continue;
      const w = (c & 1 ? ux : 1 - ux) * ((c >> 1) & 1 ? uy : 1 - uy) * (c >> 2 ? uz : 1 - uz), o = (z * NY + y) * NX + x;
      num[o] += w * v; den[o] += w;
    }
  }
  const data = tex.lock();
  for (let o = 0; o < N; o++) data[o * 4] = den[o] > 0.02 ? Math.min(255, Math.round((num[o] / den[o]) * 127.5)) : 128;
  tex.unlock();
  R3.glowAnimSteady = false;
}
export function glowTexture() {
  if (R3.glowTex) return R3.glowTex;
  const [NX, NY, NZ] = GLOW_RES;
  const t = (R3.glowTex = new pc.Texture(R3.device, {
    name: 'bulb-glow', width: NX, height: NY, depth: NZ, volume: true, format: pc.PIXELFORMAT_RGBA8, mipmaps: false,
    minFilter: pc.FILTER_LINEAR, magFilter: pc.FILTER_LINEAR, addressU: pc.ADDRESS_CLAMP_TO_EDGE, addressV: pc.ADDRESS_CLAMP_TO_EDGE, addressW: pc.ADDRESS_CLAMP_TO_EDGE,
  }));
  t.lock(); t.unlock();                          // zeros until the bulbs are placed
  return t;
}
// a material whose emission picks up the bulb glow; tint is added to its albedo (for unlit surfaces)
export function glowMaterial(m, tint) {
  m.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('emissivePS', GLOW_EMISSIVE_PS);
  m.shaderChunksVersion = pc.CHUNKAPI_2_8;
  m.setParameter('uGlowVol', glowTexture());
  m.setParameter('uGlowAnim', glowAnimTexture());
  m.setParameter('uGlowTint', new Float32Array(tint || [0, 0, 0]));
  m.setParameter('uGlowK', new Float32Array(3));
  m.setParameter('uGlowM', new Float32Array(16));
  (R3.glowMats || (R3.glowMats = new Set())).add(m);
  m.update();
  return m;
}
export function buildGlowVolume(k) {
  const [NX, NY, NZ] = GLOW_RES, tex = glowTexture(), r = TREE_R * 1.22 * k, n = lights.n, s3 = k / 1.95;
  const B = (R3.glowB = { min: [-r, 0, -r], size: [2 * r, (1.12 + TRUNK_H) * k, 2 * r], vmax: 0 });
  const acc = new Float32Array(NX * NY * NZ * 3);
  const R = 0.1 * s3, R2 = R * R, d02 = (0.022 * s3) ** 2, vx = B.size[0] / NX, vy = B.size[1] / NY, vz = B.size[2] / NZ;
  for (let i = 0; i < n; i++) {
    const px = R3.bulbPos[i * 3] - B.min[0], py = R3.bulbPos[i * 3 + 1] - B.min[1], pz = R3.bulbPos[i * 3 + 2] - B.min[2];
    // bulb light on needles reads paler than the bulb itself (lit foliage should stay green, not turn yellow)
    const cb = R3.bulbLin[lights.ci[i]] || R3.bulbLin[0], cl = (cb[0] + cb[1] + cb[2]) / 3, c = [lerp(cb[0], cl, 0.45), lerp(cb[1], cl, 0.45), lerp(cb[2], cl, 0.45)];
    const x0 = Math.max(0, Math.floor((px - R) / vx)), x1 = Math.min(NX - 1, Math.ceil((px + R) / vx));
    const y0 = Math.max(0, Math.floor((py - R) / vy)), y1 = Math.min(NY - 1, Math.ceil((py + R) / vy));
    const z0 = Math.max(0, Math.floor((pz - R) / vz)), z1 = Math.min(NZ - 1, Math.ceil((pz + R) / vz));
    for (let z = z0; z <= z1; z++) {
      const dz = (z + 0.5) * vz - pz;
      for (let y = y0; y <= y1; y++) {
        const dy = (y + 0.5) * vy - py, dyz = dy * dy + dz * dz;
        if (dyz >= R2) continue;
        for (let x = x0; x <= x1; x++) {
          const dx = (x + 0.5) * vx - px, d2 = dx * dx + dyz;
          if (d2 >= R2) continue;
          const q = 1 - d2 / R2, w = (q * q) / (1 + d2 / d02), o = ((z * NY + y) * NX + x) * 3;
          acc[o] += c[0] * w; acc[o + 1] += c[1] * w; acc[o + 2] += c[2] * w;
        }
      }
    }
  }
  let vmax = 0;
  for (let j = 0; j < acc.length; j++) if (acc[j] > vmax) vmax = acc[j];
  // 8 bits per channel, square-root encoded (the shader squares it back) so faint glow keeps its precision
  const data = tex.lock(), inv = vmax > 0 ? 1 / vmax : 0;
  for (let j = 0, o = 0; j < acc.length; j += 3, o += 4) {
    data[o] = Math.round(Math.sqrt(acc[j] * inv) * 255); data[o + 1] = Math.round(Math.sqrt(acc[j + 1] * inv) * 255); data[o + 2] = Math.round(Math.sqrt(acc[j + 2] * inv) * 255); data[o + 3] = 255;
  }
  tex.unlock();
  B.vmax = vmax;
}
// per frame: world -> volume coordinates (the tree turns) and the brightness of the glow
export function updateGlow(gain) {
  const B = R3.glowB; if (!R3.glowMats || !B) return;
  const inv = (R3.glowInv || (R3.glowInv = new pc.Mat4())).copy(R3.treeRoot.getWorldTransform()).invert();
  const A = (R3.glowA || (R3.glowA = new pc.Mat4())).setTRS(new pc.Vec3(-B.min[0] / B.size[0], -B.min[1] / B.size[1], -B.min[2] / B.size[2]), pc.Quat.IDENTITY, new pc.Vec3(1 / B.size[0], 1 / B.size[1], 1 / B.size[2]));
  const M = (R3.glowM4 || (R3.glowM4 = new pc.Mat4())).mul2(A, inv);
  const K = (R3.glowKv || (R3.glowKv = new Float32Array(3)));
  K[0] = K[1] = K[2] = B.vmax * gain;
  for (const m of R3.glowMats) { m.setParameter('uGlowM', M.data); m.setParameter('uGlowK', K); }
}
export function sprayMeshes(styleKey) {
  R3.sprayCache = R3.sprayCache || {};
  if (!R3.sprayCache[styleKey]) {
    const st = TREE_STYLES[styleKey] || TREE_STYLES.fir;
    R3.sprayCache[styleKey] = keptAll([toMesh(frondGeo(101, 52, st)), toMesh(frondGeo(202, 48, st)), toMesh(frondGeo(303, 28, st, true)), toMesh(frondGeo(404, 26, st, true))]);
  }
  return R3.sprayCache[styleKey];
}
// basis for a spray at tuft i (tree units in, metres out)
export function sprayMatrix(T, i, k) {
  const d = [T.dx[i], T.dy[i], T.dz[i]];
  let s = V.norm([-d[2], 0, d[0]]); if (!isFinite(s[0])) s = [1, 0, 0];
  let u = V.cross(s, d);
  const r = T.rot[i];
  u = rotAxis(u, d, r); s = rotAxis(s, d, r);
  const sz = T.size[i] * k * SPRAY.scale;
  return M4.basis(V.mul(d, sz), V.mul(u, sz), V.mul(s, sz), [T.x[i] * k, (T.y[i] + TRUNK_H) * k, T.z[i] * k]);
}
// 3D-only sprays on the outside of the crown, between the branch tiers, so the inner cone never
// shows through. Spread evenly over the cone surface (more near the wide bottom).
export function fillerTufts() {
  if (R3.fillers) return R3.fillers;
  const rnd = mulberry32(4242), out = { x: [], y: [], z: [], dx: [], dy: [], dz: [], size: [], rot: [], varI: [] };
  let phi = 0;
  while (out.x.length < 1500) {
    const y = 0.03 + rnd() * 0.86;
    if (rnd() > coneR(y) / TREE_R) continue;
    phi += 2.39996;
    const r = coneR(y) * (0.7 + 0.22 * rnd()), a = phi + (rnd() - 0.5) * 0.3, yaw = a + (rnd() - 0.5) * 1.1;
    const dy = rnd() < 0.3 ? 0.15 + rnd() * 0.3 : -0.2 - rnd() * 0.35;
    const l = Math.hypot(1, dy);
    out.x.push(Math.cos(a) * r); out.y.push(y); out.z.push(Math.sin(a) * r);
    out.dx.push(Math.cos(yaw) / l); out.dy.push(dy / l); out.dz.push(Math.sin(yaw) / l);
    out.size.push((0.048 + 0.03 * (coneR(y) / TREE_R)) * (0.8 + 0.3 * rnd()));
    out.rot.push((rnd() - 0.5) * 0.8); out.varI.push(rnd() < 0.5 ? 0 : 1);
  }
  out.n = out.x.length;
  return (R3.fillers = out);
}

export function clearParts(list) { if (list) for (const e of list) e.destroy(); return []; }

export function buildTree3D() {
  R3.treeParts = clearParts(R3.treeParts);
  const k = treeK(), T = tree.tufts, root = R3.treeRoot;
  const sm = sprayMeshes(state.tree.style), mats = needleMats();
  const bufs = NEEDLE_TIERS.map(() => [new MatBuf(1024), new MatBuf(1024)]);
  for (const S of [T, fillerTufts()]) {
    const n = S === T ? tree.nTufts : S.n;
    for (let i = 0; i < n; i++) {
      const depth = Math.hypot(S.x[i], S.z[i]) / Math.max(0.025, coneR(S.y[i]));
      if (depth < 0.4 && i % 2) continue;                  // next to the trunk nobody sees them; keep half
      bufs[needleTier(depth)][S.varI[i]].push(sprayMatrix(S, i, k));
    }
  }
  // the two deepest tiers use the lite sprays
  bufs.forEach((pair, b) => pair.forEach((mb, v) => { if (mb.n) R3.treeParts.push(instanced(sm[(b < 2 ? 2 : 0) + v], mats[b], mb.d, mb.n, root, { name: 'needles', prepass: true }).e); }));

  // limbs from the trunk out to the sprays, trunk, and a dark inner cone so the wall doesn't show through
  const st = TREE_STYLES[state.tree.style] || TREE_STYLES.fir;
  const limbs = new Geo();
  for (const br of tree.branches) {
    const pts = [];
    for (let j = 0; j <= 8; j++) {
      const s = 0.02 + (j / 8) * 0.98, rho = br.L * s;
      pts.push([rho * Math.cos(br.phi) * k, (br.y - br.droop * Math.pow(s, 1.7) + 0.012 * Math.sin(Math.PI * s) + TRUNK_H) * k, rho * Math.sin(br.phi) * k]);
    }
    const r0 = (0.0035 + 0.006 * (br.L / TREE_R)) * k;
    limbs.add(gTube(pts, (t) => r0 * (1 - 0.82 * t), 6, { col: () => [112, 86, 66], vScale: 3 }));
  }
  const H = (1 + TRUNK_H) * k;
  limbs.add(gLathe([[0.004 * k, H * 0.93], [0.012 * k, H * 0.6], [0.022 * k, H * 0.3], [0.03 * k, 0.12], [0.032 * k, 0]], 12, { col: () => [120, 90, 70], vScale: 6, uScale: 2 }));
  R3.treeParts.push(meshEntity(toMesh(limbs, { tangents: true }), R3.M.bark, root, { name: 'limbs' }));
  const ic = [];
  // stops well below the top: up there the crown is too thin to hide it and its tip would poke out
  for (let j = 0; j <= 12; j++) { const y = 0.03 + (j / 12) * 0.8; ic.push([coneR(y) * (0.78 - 0.2 * (j / 12) ** 3) * k + 0.002, (y + TRUNK_H) * k]); }
  ic.reverse(); ic[0][0] = 0.002;
  // unlit: it only has to read as deep shade between the sprays, never catch a reflection. A texture of
  // dark needle strokes and the bulb glow keep it from reading as a black hole in close-ups.
  if (!R3.innerMat) {
    const m = (R3.innerMat = new pc.StandardMaterial());
    m.useLighting = false; m.useSkybox = false; m.diffuse = new pc.Color(0, 0, 0);
    m.emissiveMap = R3.clutterTex || (R3.clutterTex = clutterTex()); m.emissiveMapTiling = new pc.Vec2(18, 9);
    glowMaterial(m);
  }
  R3.innerMat.emissive = pcCol(mulC(st.dark, 1.15));
  R3.innerMat.setParameter('uGlowTint', new Float32Array(srgbToLin(mulC(st.mid, 0.32))));
  R3.innerMat.update();
  R3.treeParts.push(meshEntity(toMesh(gLathe(ic, 24, { uScale: 1, vScale: 1 })), R3.innerMat, root, { name: 'inner' }));
  R3.shell = null; R3.seats = null;
}

/* ---------- where the needles end: bulbs, beads and ornaments sit on this shell ---------- */
export function foliageShell() {
  if (R3.shell && R3.shell.n === tree.nTufts) return R3.shell;
  const NY = 40, NA = 48, Y0 = -0.15, Y1 = 1.05, T = tree.tufts;
  const cell = (y, x, z) => Math.floor(clamp((y - Y0) / (Y1 - Y0), 0, 0.9999) * NY) * NA + (Math.floor(((((Math.atan2(z, x) / TAU) % 1) + 1) % 1) * NA) % NA);
  const g = new Float32Array(NY * NA);
  const put = (x, y, z) => { const o = cell(y, x, z), r = Math.hypot(x, z); if (r > g[o]) g[o] = r; };
  for (let i = 0; i < tree.nTufts; i++) {
    const sz = T.size[i] * SPRAY.scale, dx = T.dx[i], dy = T.dy[i], dz = T.dz[i];
    let sx = -dz, sz2 = dx; const sl = Math.hypot(sx, sz2) || 1; sx /= sl; sz2 /= sl;
    const x = T.x[i], y = T.y[i], z = T.z[i];
    for (const q of [0, 0.5, 1]) put(x + dx * sz * SPRAY.front * q, y + dy * sz * SPRAY.front * q, z + dz * sz * SPRAY.front * q);
    for (const w of [-1, 1]) put(x + dx * sz * 0.4 + sx * sz * 0.1 * w, y + dy * sz * 0.4, z + dz * sz * 0.4 + sz2 * sz * 0.1 * w);
  }
  const out = new Float32Array(NY * NA);
  for (let yi = 0; yi < NY; yi++) for (let ai = 0; ai < NA; ai++) {
    let m = 0;
    for (const ddy of [0, 1, 2]) for (const da of [-1, 0, 1]) m = Math.max(m, g[Math.min(NY - 1, yi + ddy) * NA + ((ai + da + NA) % NA)]);
    out[yi * NA + ai] = m;
  }
  R3.shell = { n: tree.nTufts, g: out, raw: g, cell };
  return R3.shell;
}
export function shellR(y, x, z) { const S = foliageShell(); return S.g[S.cell(y, x, z)]; }
export function bulbSeats() {
  if (R3.seats && R3.seats.n === tree.nTufts) return R3.seats;
  const T = tree.tufts, S = foliageShell(), x = [], y = [], z = [], phi = [];
  for (let i = 0; i < tree.nTufts; i++) {
    const h = T.size[i] * SPRAY.scale * 0.42;
    const px = T.x[i] + T.dx[i] * h, py = T.y[i] + T.dy[i] * h, pz = T.z[i] + T.dz[i] * h;
    if (Math.hypot(px, pz) < 0.9 * S.raw[S.cell(py, px, pz)] || py > 0.93) continue;
    x.push(px); y.push(py); z.push(pz); phi.push(Math.atan2(pz, px));
  }
  R3.seats = { n: tree.nTufts, x, y, z, phi };
  return R3.seats;
}
export function outward(x, z, add) { const r = Math.hypot(x, z) || 1e-6; const f = (r + add) / r; return [x * f, z * f]; }

/* ---------- bulbs ---------- */
export const BULB_GEO = {
  mini: { glass: [[0.0001, 0.0142], [0.0014, 0.0136], [0.0027, 0.0112], [0.0033, 0.0078], [0.0031, 0.004], [0.0025, 0.001], [0.0024, 0]],
    socket: [[0.0001, 0.0012], [0.0025, 0.0011], [0.0037, 0], [0.0039, -0.003], [0.0039, -0.0135], [0.0035, -0.0165], [0.0021, -0.0195], [0.0001, -0.02]], base: 0.0062, wire: 0.00105 },
  c9: { glass: [[0.0001, 0.034], [0.004, 0.0325], [0.0085, 0.026], [0.0108, 0.017], [0.0098, 0.009], [0.0062, 0.003], [0.0055, 0]],
    socket: [[0.0001, 0.0015], [0.0056, 0.0014], [0.0075, 0], [0.008, -0.004], [0.008, -0.022], [0.0068, -0.026], [0.003, -0.029], [0.0001, -0.03]], base: 0.012, wire: 0.0015 },
  fairy: { glass: [[0.0001, 0.0036], [0.0013, 0.0033], [0.0019, 0.0022], [0.0019, 0.0012], [0.0013, 0.0003], [0.0006, 0]],
    socket: null, base: 0.0016, wire: 0.00045 },
};
export function bulbMeshes(kind) {
  R3.bulbMeshCache = R3.bulbMeshCache || {};
  if (!R3.bulbMeshCache[kind]) {
    const B = BULB_GEO[kind];
    R3.bulbMeshCache[kind] = keptAll({
      glass: toMesh(gLathe(B.glass, 14), { colors: false }),
      socket: B.socket ? toMesh(gLathe(B.socket, 14, { rmod: (phi, t) => (t > 0.25 && t < 0.75 ? 1 + 0.05 * Math.cos(phi * 8) : 1) })) : null,
    });
  }
  return R3.bulbMeshCache[kind];
}
export function buildBulbs(k, parts) {
  const n = lights.n, s3 = k / 1.95, kind = BULB_GEO[state.lights.bulb] ? state.lights.bulb : 'mini', B = BULB_GEO[kind];
  R3.bulbPos = new Float32Array(n * 3);
  R3.bulbLin = lights.colors.map((c) => srgbToLin(c));
  R3.bulbKind = kind;
  if (!n) { R3.glass = null; buildGlowVolume(k); return; }
  const seats = bulbSeats(), taken = new Uint8Array(seats.x.length), rnd = mulberry32(606);
  const axis = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let lx = lights.x[i], ly = lights.y[i], lz = lights.z[i];
    if (lights.ph[i] >= 0.22) {
      const phi = Math.atan2(lz, lx), rr = coneR(ly) + 0.03;
      let best = -1, bd = 1e9;
      for (let j = 0; j < seats.x.length; j++) {
        const dy = seats.y[j] - ly;
        if (taken[j] || dy > 0.07 || dy < -0.07) continue;
        let da = Math.abs(seats.phi[j] - phi); if (da > Math.PI) da = TAU - da;
        const d = dy * dy + da * rr * da * rr;
        if (d < bd) { bd = d; best = j; }
      }
      if (best >= 0) { taken[best] = 1; lx = seats.x[best]; ly = seats.y[best] + 0.006; lz = seats.z[best]; }
      const r0 = Math.hypot(lx, lz), rs = shellR(ly, lx, lz) || coneR(ly) + 0.04;
      [lx, lz] = outward(lx, lz, Math.max(0.008, rs - 0.004 - r0));
    }
    R3.bulbPos.set([lx * k, (ly + TRUNK_H) * k, lz * k], i * 3);
    const out = V.norm([lx, 0, lz]);
    const a = V.norm([out[0] * 0.75 + (rnd() - 0.5) * 0.9, 0.45 + (rnd() - 0.3) * 0.9, out[2] * 0.75 + (rnd() - 0.5) * 0.9]);
    axis.set(a, i * 3);
  }
  // instance matrices: glass base at the bulb position, socket behind it
  const glassData = new Float32Array(n * FX_STRIDE), sock = new MatBuf(n), ends = [];
  for (let i = 0; i < n; i++) {
    const a = [axis[i * 3], axis[i * 3 + 1], axis[i * 3 + 2]], p = [R3.bulbPos[i * 3], R3.bulbPos[i * 3 + 1], R3.bulbPos[i * 3 + 2]];
    const o = V.sub(p, V.mul(a, B.base * s3 * 0.5)), X = perp(a), Zv = V.cross(X, a);
    const m = M4.basis(V.mul(X, s3), V.mul(a, s3), V.mul(Zv, s3), o);
    glassData.set(m, i * FX_STRIDE);
    if (B.socket) sock.push(m);
    ends.push(V.sub(o, V.mul(a, (B.socket ? 0.02 : 0.001) * s3 * (kind === 'c9' ? 1.5 : 1))));
  }
  const bm = bulbMeshes(kind);
  // uGlass: how much room light the glass of a dark bulb catches (set per frame in updateBulbs)
  if (!R3.glassMat) { R3.glassMat = fxMaterial('ctb-bulb', SH_BULB_VS, SH_BULB_FS, 0); R3.glassMat.setParameter('uPull', 0.003); R3.glassMat.setParameter('uGlass', 1); }
  const mi = new pc.MeshInstance(bm.glass, R3.glassMat);
  const vb = new pc.VertexBuffer(R3.device, fxFormat(), n, { usage: pc.BUFFER_DYNAMIC, data: glassData });
  mi.setInstancing(vb); mi.cull = false;
  const e = new pc.Entity('bulbs'); e.addComponent('render', { meshInstances: [mi], castShadows: false }); R3.treeRoot.addChild(e);
  parts.push(e);
  R3.glass = { vb, d: glassData, n };
  if (!R3.socketMat) { R3.socketMat = stdMat({ diffuse: '#22462a', gloss: 0.55 }); R3.copperMat = stdMat({ diffuse: '#b8743a', metal: 1, gloss: 0.6 }); }
  if (bm.socket) parts.push(instanced(bm.socket, R3.socketMat, sock.d, sock.n, R3.treeRoot, { name: 'sockets', shadows: false }).e);
  // twisted two-wire cord through the bulbs in string order, dipping into the foliage between them
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => lights.ord[a] - lights.ord[b]);
  const path = [];
  for (let j = 0; j < n; j++) {
    const i = order[j], p = ends[i];
    path.push(p);
    if (j < n - 1) {
      const q = ends[order[j + 1]], mid = V.lerp(p, q, 0.5), r = Math.hypot(mid[0], mid[2]) || 1;
      // between bulbs the cord is wound in under the needles, the way a string is hung on a real tree
      const inK = V.len(V.sub(q, p)) > 0.3 * s3 ? 0.55 : 0.8;
      path.push([mid[0] * inK, mid[1] - 0.012 * s3, mid[2] * inK]);
      void r;
    }
  }
  const pts = catmull(path, 3), wr = B.wire * s3, wire = new Geo();
  if (kind === 'fairy') wire.add(gTube(pts, wr, 4));
  else {
    // two strands spiralling around the path
    const Tn = [], Nn = []; let N = null;
    for (let i = 0; i < pts.length; i++) {
      const t = V.norm(V.sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]));
      if (!N) N = perp(t); else { N = V.norm(V.sub(N, V.mul(t, V.dot(N, t)))); }
      Tn.push(t); Nn.push(N);
    }
    for (const ph of [0, Math.PI]) {
      let acc = 0; const sp = [];
      for (let i = 0; i < pts.length; i++) {
        if (i) acc += V.len(V.sub(pts[i], pts[i - 1]));
        const a = acc / (0.012 * s3) * TAU + ph, Bv = V.cross(Tn[i], Nn[i]);
        sp.push(V.add(pts[i], V.add(V.mul(Nn[i], Math.cos(a) * wr * 1.05), V.mul(Bv, Math.sin(a) * wr * 1.05))));
      }
      wire.add(gTube(catmull(sp, 2), wr, 4));
    }
  }
  // dark green PVC cord: darker than the sockets so it doesn't draw bright lines across the needles
  R3.cordMat = R3.cordMat || stdMat({ diffuse: '#15281a', gloss: 0.5 });
  parts.push(meshEntity(toMesh(wire, { colors: false }), kind === 'fairy' ? R3.copperMat : R3.cordMat, R3.treeRoot, { name: 'wire', shadows: false }));
  buildGlowVolume(k);
}

// deep foliage seen between the sprays: overlapping needle strokes (emissive map of the inner cone, tiles)
export function clutterTex() {
  return canvasTex(256, 256, (g, w, h) => {
    const rnd = mulberry32(57);
    g.fillStyle = 'rgb(64,64,64)'; g.fillRect(0, 0, w, h);
    g.lineCap = 'round';
    for (let i = 0; i < 2400; i++) {
      const v = Math.round(50 + rnd() * rnd() * 205), x = rnd() * w, y = rnd() * h, a = -0.5 + (rnd() - 0.5) * 2.4 + (rnd() < 0.5 ? Math.PI : 0), l = 7 + rnd() * 14;
      g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 1 + rnd() * 1.4;
      for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke(); }
    }
  });
}

/* ---------- ornaments ---------- */
export function ornMeshes() {
  if (R3.ornMesh) return R3.ornMesh;
  const finial = gLathe([[0.0001, 1], [0.16, 0.95], [0.62, 0.62], [0.72, 0.38], [0.3, 0.1], [0.42, -0.1], [0.16, -0.55], [0.04, -1.25], [0.0001, -1.35]], 32);
  const bell = gLathe([[0.0001, 1.05], [0.32, 1.0], [0.5, 0.7], [0.62, 0.2], [0.95, -0.25], [1.0, -0.36], [0.9, -0.38], [0.8, -0.3], [0.0001, -0.3]], 32);
  const flake = new Geo();
  for (let a = 0; a < 6; a++) {
    const m = M4.trs(0, 0, 0, 0, 0, (a / 6) * TAU);
    flake.add(gRoundBox(0.09, 1.0, 0.05, 0.02, 1), M4.mul(m, M4.trs(0, 0.5, 0)));
    for (const [y, l] of [[0.45, 0.32], [0.72, 0.22]]) for (const s of [-1, 1]) flake.add(gRoundBox(0.06, l, 0.04, 0.015, 1), M4.mul(m, M4.trs(s * l * 0.32, y + l * 0.3, 0, 0, 0, -s * 0.8)));
  }
  // candy cane: stripes as vertex colours (white material x colour)
  const cane = [];
  for (let j = 0; j <= 10; j++) cane.push([0, -1.1 + j * 0.16, 0]);
  for (let j = 1; j <= 12; j++) { const a = (j / 12) * Math.PI; cane.push([0.32 - Math.cos(a) * 0.32, 0.5 + Math.sin(a) * 0.32, 0]); }
  cane.push([0.64, 0.32, 0]);
  const caneG = gTube(catmull(cane, 3), 0.11, 14, { caps: true, col: (t, u) => (((t * 14 + u) % 1) < 0.5 ? [220, 16, 34] : [250, 246, 240]) });
  const cap = gLathe([[0.0001, 1], [0.8, 1], [1, 0.92], [1, 0.1], [0.92, 0]], 20, { rmod: (phi, t) => (t > 0.15 ? 1 + 0.06 * Math.cos(phi * 14) : 1) });
  const loop = []; for (let j = 0; j <= 16; j++) { const a = (j / 16) * TAU; loop.push([Math.sin(a) * 0.5, 0.5 - Math.cos(a) * 0.5, 0]); }
  // teardrop: narrow neck under the cap, full belly, a drawn-out point at the bottom
  const teardrop = gLathe([[0.0001, 1.02], [0.17, 1.0], [0.24, 0.86], [0.36, 0.62], [0.55, 0.26], [0.71, -0.1], [0.79, -0.4], [0.76, -0.68], [0.61, -0.94], [0.38, -1.15], [0.16, -1.33], [0.06, -1.47], [0.0001, -1.58]], 40);
  // diamond-quilted ball: a lattice of cushions with grooves between them, fading out at the poles
  const quilt = (phi, t) => {
    const th = Math.PI * t, p = Math.abs(Math.sin(phi * 4 + th * 4)), q = Math.abs(Math.sin(phi * 4 - th * 4));
    return 0.975 + 0.05 * Math.pow(p * q, 0.35) * Math.pow(Math.sin(th), 0.6);
  };
  R3.ornMesh = keptAll({
    sphere: toMesh(gSphere(40, 26)),
    ribbed: toMesh(gSphere(64, 30, (phi, t) => 1 + 0.045 * Math.pow(Math.abs(Math.cos(phi * 8)), 0.6) * Math.sin(Math.PI * t))),
    quilted: toMesh(gSphere(96, 56, quilt)), teardrop: toMesh(teardrop),
    finial: toMesh(finial), bell: toMesh(bell), star5: toMesh(gPuffy(starOutline(5, 0.45), 0.3, 0.07)),
    star6: toMesh(flake), candy: toMesh(caneG), heart: toMesh(gPuffy(heartOutline(), 0.42, 0.14)),
    cap: toMesh(cap), loop: toMesh(gTube(loop, 0.08, 6)), hook: toMesh(gTube([[0, 0, 0], [0, 1, 0]], 1, 4)),
  });
  return R3.ornMesh;
}
// The shape of each ornament type (mesh, cap size, how strongly it shows bulb glints) ...
export const ORN_LOOK = {
  bauble: { mesh: 'sphere', mercury: true, glint: 1, cap: 0.22 },
  matte: { mesh: 'sphere', glint: 1, cap: 0.22 },
  ribbed: { mesh: 'ribbed', glint: 0.8, cap: 0.22 },
  quilted: { mesh: 'quilted', glint: 0.85, cap: 0.22 },
  teardrop: { mesh: 'teardrop', glint: 0.9, cap: 0.17 },
  finial: { mesh: 'finial', glint: 0.9 },
  star: { mesh: 'star5', glint: 0.4 },
  snowflake: { mesh: 'star6', glint: 0.25 },
  candy: { mesh: 'candy', vcol: true, glint: 0.5 },
  bell: { mesh: 'bell', glint: 0.6 },
  heart: { mesh: 'heart', glint: 0.8 },
};
// ... and the surface each finish gives it. Mirror: silvered glass under a clear coat. Satin: a
// softer, pearly sheen. Glitter: sparkling grit. Frosted: matte paint with a broad soft highlight.
export const ORN_FINISH = {
  mirror: { metal: 1, gloss: 0.93, cc: 0.7, glint: 1 },
  satin: { metal: 0.6, gloss: 0.62, cc: 0.35, ccGloss: 0.72, glint: 0.55 },
  glitter: { metal: 0.85, gloss: 0.62, glitter: true, glint: 0.35 },
  frosted: { metal: 0.04, gloss: 0.42, cc: 0, glint: 0.18 },
};
export function ornColor(hex, look) {
  const h = String(hex).toLowerCase();
  if (h === ORN_COLORS.gold && look.metal > 0.5) return [214, 160, 76];
  if (h === ORN_COLORS.silver && look.metal > 0.5) return [214, 218, 224];
  if (h === ORN_COLORS.champagne && look.metal > 0.5) return [222, 196, 150];
  return hexToRgb(hex);
}
export function ornMat(type, hex, finish = 'mirror') {
  R3.ornMats = R3.ornMats || {};
  const key = type + hex + finish;
  if (R3.ornMats[key]) return R3.ornMats[key];
  const L = ORN_LOOK[type] || ORN_LOOK.bauble, F = ORN_FINISH[finish] || ORN_FINISH.mirror;
  // candy canes are striped paint (vertex colours), never metal
  const metal = L.vcol ? 0 : F.metal, col = L.vcol ? [255, 255, 255] : ornColor(hex, { metal });
  const o = { diffuse: col, metal, gloss: F.gloss, cc: L.vcol && finish === 'mirror' ? 1 : F.cc, ccGloss: F.ccGloss || 0.95, vcol: L.vcol };
  const merc = L.mercury && (finish === 'mirror' || finish === 'satin');
  if (merc) { R3.mercTex = R3.mercTex || PTEX.mercury(); Object.assign(o, { metalMap: R3.mercTex, metalCh: 'r', glossMap: R3.mercTex, glossCh: 'g', tile: [2, 1] }); }
  if (F.glitter) { R3.glitTex = R3.glitTex || PTEX.glitter(); Object.assign(o, { normalMap: R3.glitTex, tile: [5, 3], bump: 1.4 }); }
  if (finish === 'frosted') Object.assign(o, { sheen: mixC(col, [255, 255, 255], 0.35), sheenGloss: 0.35 });
  const m = stdMat(o);
  if (merc) { m.metalness = finish === 'satin' ? 0.75 : 1; m.gloss = finish === 'satin' ? 0.7 : 0.96; }
  // silvered glass shows the room brighter than a plain metal would (the reflection is off the
  // silvering behind the glass, and the captured room is dimmer than a real one up by the ceiling)
  if (finish === 'mirror' || finish === 'satin') m.reflectivity = finish === 'mirror' ? 1.5 : 1.25;
  m.update();
  return (R3.ornMats[key] = m);
}
// Where an ornament's parts go for a hang point H (tree-local metres): the ornament's own matrix,
// its centre, the top of its body (where cap and loop go, null for candy canes) and the cap matrix.
export function ornPose(L, H, r, hook, yaw, face) {
  let top, c, m, cap = null;
  if (L.mesh === 'finial') { c = [H[0], H[1] - hook - r * 1.0, H[2]]; m = M4.trs(c[0], c[1], c[2], yaw, 0, 0, r * 0.9, r * 0.9, r * 0.9); top = c[1] + r * 0.9; }
  else if (L.mesh === 'candy') { c = [H[0], H[1] - hook * 0.4 - r * 0.85, H[2]]; m = M4.trs(c[0], c[1], c[2], yaw, 0, 0, r, r, r); top = null; }
  else if (L.mesh === 'star5' || L.mesh === 'star6' || L.mesh === 'heart') { c = [H[0], H[1] - hook - r * 1.05, H[2]]; m = M4.trs(c[0], c[1], c[2], face, 0, 0, r * 1.1, r * 1.1, r * 1.1); top = c[1] + r * 1.05; }
  else if (L.mesh === 'bell') { c = [H[0], H[1] - hook - r * 1.0, H[2]]; m = M4.trs(c[0], c[1], c[2], yaw, 0, 0, r, r, r); top = c[1] + r * 1.02; }
  else if (L.mesh === 'teardrop') { c = [H[0], H[1] - hook - r * 1.04, H[2]]; m = M4.trs(c[0], c[1], c[2], yaw, 0, 0, r * 0.95, r * 0.95, r * 0.95); top = c[1] + r * 0.95; }
  else { c = [H[0], H[1] - hook - r * 1.12, H[2]]; m = M4.trs(c[0], c[1], c[2], yaw, 0, 0, r, r, r); top = c[1] + r * 0.97; }
  if (L.cap && top !== null) { const k = L.cap; cap = M4.trs(c[0], top - r * 0.05, c[2], yaw, 0, 0, r * k, r * k * 0.9, r * k); }
  // the loop sits on the cap (or straight on the ornament if it has none)
  const loopY = top === null ? null : top + (L.cap ? r * 0.15 : 0);
  return { m, c, top, cap, loopY };
}
export function ornRadius(o) { return 0.041 * (o.s || 1) * (treeK() / 1.95); }
// hang point of a slot in tree-local metres (on the outside of the foliage)
export function slotHang(si) {
  const sl = tree.slots[si], k = treeK();
  let [ox, oz] = outward(sl.x, sl.z, 0.03);
  const rs = shellR(sl.y, ox, oz), r = Math.hypot(ox, oz);
  if (rs && r < rs * 0.93) [ox, oz] = outward(ox, oz, rs * 0.93 - r);
  return [ox * k, (sl.y + TRUNK_H) * k, oz * k];
}

export function buildOrnaments(k, parts) {
  const M = ornMeshes(), bufs = new Map(), glints = [], items = [];
  const list = placedList(), s3 = k / 1.95, rnd = mulberry32(77);
  R3.ornCount = list.length;
  // one instance buffer per mesh + material; each ornament remembers where its parts went, so the
  // drop and swing animation can rewrite just their matrices
  const put = (key, mesh, mat, opts, m) => {
    if (!bufs.has(key)) bufs.set(key, { mesh, mat, opts, b: new MatBuf(32) });
    const B = bufs.get(key); B.b.push(m); return [B, B.b.n - 1];
  };
  for (const o of list) {
    const L = ORN_LOOK[o.t] || ORN_LOOK.bauble, F = ORN_FINISH[o.f] || ORN_FINISH.mirror, r = ornRadius(o), H = slotHang(o.si);
    const hook = 0.018 * s3 + rnd() * 0.012 * s3, yaw = rnd() * TAU, face = Math.atan2(H[0], H[2]) + (rnd() - 0.5) * 0.6;
    const P = ornPose(L, H, r, hook, yaw, face), refs = [];
    refs.push(put('o|' + o.t + '|' + o.c + '|' + o.f, M[L.mesh], () => ornMat(o.t, o.c, o.f), { name: 'orn' }, P.m));
    if (P.cap) refs.push(put('cap', M.cap, () => R3.capMat, { name: 'caps' }, P.cap));
    if (P.loopY !== null) {
      refs.push(put('loop', M.loop, () => R3.wireMat, { name: 'loops', shadows: false }, M4.trs(P.c[0], P.loopY, P.c[2], yaw, 0, 0, r * 0.14, r * 0.14, r * 0.14)));
      refs.push(put('hook', M.hook, () => R3.wireMat, { name: 'hooks', shadows: false }, M4.trs(P.c[0], P.loopY + r * 0.12, P.c[2], 0, 0, 0, 0.0006 * s3, Math.max(0.002, H[1] - P.loopY - r * 0.12), 0.0006 * s3)));
    }
    const metal = L.vcol ? 0 : F.metal, lin = srgbToLin(ornColor(o.c, { metal })), mx = Math.max(lin[0], lin[1], lin[2], 1e-3), tm = 0.6 * metal;
    const g = { x: P.c[0], y: P.c[1], z: P.c[2], r: L.mesh === 'sphere' || L.mesh === 'ribbed' || L.mesh === 'quilted' ? r : r * 0.8, k: L.glint * F.glint, tint: lin.map((v) => 1 - tm + (tm * v) / mx), near: [] };
    glints.push(g);
    // swing: about the hang point; `sw` is the direction a fresh drop swings in, `k` how much it trails a turn
    const rl = Math.hypot(H[0], H[2]) || 1;
    items.push({ id: o.id, H, c: P.c, refs, g, rad: [H[0] / rl, 0, H[2] / rl], tan: [-H[2] / rl, 0, H[0] / rl], sw: (rnd() - 0.5) * 1.6, k: 0.8 + 0.4 * rnd() * (0.6 + r / (0.041 * s3) * 0.4), rest: true });
  }
  ornHardware();
  for (const B of bufs.values()) {
    const n = B.b.n, inst = instanced(B.mesh, B.mat(), B.b.d, n, R3.treeRoot, B.opts);
    B.vb = inst.vb; B.base = B.b.d.slice(0, n * 16); B.cur = B.base.slice(); B.dirty = false;
    parts.push(inst.e);
  }
  R3.ornAnim = { items, bufs: [...bufs.values()] };
  // which bulbs each ornament reflects
  const maxD2 = (0.33 * s3) ** 2;
  for (const g of glints) {
    const cand = [];
    for (let i = 0; i < lights.n; i++) {
      const dx = R3.bulbPos[i * 3] - g.x, dy = R3.bulbPos[i * 3 + 1] - g.y, dz = R3.bulbPos[i * 3 + 2] - g.z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < maxD2 && d2 > g.r * g.r * 1.3) cand.push([d2, i]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    g.near = cand.slice(0, 6).map((q) => q[1]);
  }
  R3.glints = glints.filter((g) => g.near.length && g.k > 0);
}

// brass caps and the wire loops and hooks
export function ornHardware() {
  if (!R3.capMat) { R3.capMat = stdMat({ diffuse: [196, 160, 96], metal: 1, gloss: 0.62 }); R3.wireMat = stdMat({ diffuse: [200, 200, 200], metal: 1, gloss: 0.5 }); }
}

/* ---------- ornaments drop in and swing ---------- */
// A freshly hung ornament falls the last few centimetres onto its branch, bounces on its hook and
// swings out, dying away over a few seconds. When the tree turns they all trail behind the motion
// like pendulums (driven by the same spring as the needles). Each ornament turns about its hang point.
const FALL = 0.26, DROP_H = 0.16;
export function updateOrnaments(t, still) {
  const A = R3.ornAnim; if (!A || !A.items.length) return;
  const sway = still || !R3.sway ? 0 : R3.sway.x, s3 = treeK() / 1.95, R = new Float32Array(9);
  for (const it of A.items) {
    let a1 = -sway * it.k * 3.2, a2 = 0, dy = 0, hide = false;   // a1: about the radial axis (sideways swing), a2: in and out
    const t0 = sim.drops.get(it.id);
    if (t0 !== undefined) {
      const e = t - t0;
      if (e < 0) hide = true;                                  // staggered fills: not hung yet
      else if (e < FALL) { const q = 1 - e / FALL; dy = DROP_H * s3 * q * q; }
      else if (e < 4.5) {
        const e2 = e - FALL, sw = 0.32 * Math.exp(-e2 * 1.5) * Math.sin(e2 * 7.2);
        a1 += sw * Math.cos(it.sw); a2 += sw * Math.sin(it.sw) * 0.6;
        // a2 > 0 swings it out from the tree; inward the needles stop it after a little
        if (a2 < 0) a2 *= 0.2;
        dy = -0.007 * s3 * Math.exp(-e2 * 7) * Math.sin(e2 * 24);
      } else sim.drops.delete(it.id);
    }
    const moving = hide || dy !== 0 || Math.abs(a1) > 2e-4 || Math.abs(a2) > 2e-4;
    if (!moving && it.rest) continue;                            // already uploaded at rest
    it.rest = !moving;
    // rotation a1 about the radial axis, then a2 about the tangent (small angles: compose as one axis-angle)
    const ax = [it.rad[0] * a1 + it.tan[0] * a2, 0, it.rad[2] * a1 + it.tan[2] * a2], ang = Math.hypot(ax[0], ax[2]);
    rodrigues(R, ang > 1e-7 ? [ax[0] / ang, 0, ax[2] / ang] : [1, 0, 0], ang);
    const H = it.H;
    for (const [B, idx] of it.refs) {
      const o = idx * 16, s = B.base, d = B.cur;
      B.dirty = true;
      if (hide) { d.fill(0, o, o + 16); continue; }
      for (let col = 0; col < 3; col++) {                        // rotate the basis vectors
        const x = s[o + col * 4], y = s[o + col * 4 + 1], z = s[o + col * 4 + 2];
        d[o + col * 4] = R[0] * x + R[3] * y + R[6] * z; d[o + col * 4 + 1] = R[1] * x + R[4] * y + R[7] * z; d[o + col * 4 + 2] = R[2] * x + R[5] * y + R[8] * z; d[o + col * 4 + 3] = 0;
      }
      const px = s[o + 12] - H[0], py = s[o + 13] - H[1], pz = s[o + 14] - H[2];
      d[o + 12] = R[0] * px + R[3] * py + R[6] * pz + H[0]; d[o + 13] = R[1] * px + R[4] * py + R[7] * pz + H[1] + dy; d[o + 14] = R[2] * px + R[5] * py + R[8] * pz + H[2]; d[o + 15] = 1;
    }
    // the glints in it follow its centre
    const c = it.c, px = c[0] - H[0], py = c[1] - H[1], pz = c[2] - H[2];
    it.g.x = R[0] * px + R[3] * py + R[6] * pz + H[0]; it.g.y = R[1] * px + R[4] * py + R[7] * pz + H[1] + dy; it.g.z = R[2] * px + R[5] * py + R[8] * pz + H[2];
    if (hide) it.g.y = -10;
  }
  for (const B of A.bufs) if (B.dirty) { B.vb.setData(B.cur); B.dirty = false; }
}
// 3x3 rotation (column-major) about a unit axis
function rodrigues(R, a, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c, [x, y, z] = a;
  R[0] = t * x * x + c; R[1] = t * x * y + s * z; R[2] = t * x * z - s * y;
  R[3] = t * x * y - s * z; R[4] = t * y * y + c; R[5] = t * y * z + s * x;
  R[6] = t * x * z + s * y; R[7] = t * y * z - s * x; R[8] = t * z * z + c;
}

// faux pearls: a thin interference layer gives the pink-green lustre that shifts round each bead
export function pearlMat(m, on) {
  if (!on) return m;
  m.useIridescence = true; m.iridescence = 0.7; m.iridescenceRefractionIndex = 1.45;
  m.iridescenceThicknessMin = 260; m.iridescenceThicknessMax = 420;
  m.update();
  return m;
}

/* ---------- garland ---------- */
export function garlandPath(k) {
  return garland.pts.map((p) => {
    const rs = shellR(p[1], p[0], p[2]), r = Math.hypot(p[0], p[2]);
    const [x, z] = rs && r < rs + 0.006 ? outward(p[0], p[2], rs + 0.006 - r) : [p[0], p[2]];
    return [x * k, (p[1] + TRUNK_H) * k, z * k];
  });
}
export function resample(pts, step) {
  const out = []; let acc = 0;
  for (let j = 1; j < pts.length; j++) {
    const a = pts[j - 1], b = pts[j], seg = V.len(V.sub(b, a));
    acc += seg;
    while (acc >= step) { acc -= step; out.push(V.lerp(a, b, 1 - acc / seg)); }
  }
  return out;
}
export function buildGarland3D(k, parts) {
  const G = state.garland; if (G.type === 'none' || !garland.pts.length) return;
  const s3 = k / 1.95, path = catmull(garlandPath(k), 3);
  const col = (j) => (G.color === 'rainbow' ? hslToRgb(j * 7, 0.9, 0.55) : hexToRgb(GARLAND_COLORS[G.color] || '#f4f1ea'));
  const metal = G.color === 'gold' || G.color === 'silver';
  R3.garMats = R3.garMats || {};
  const mat = (c, kind) => {
    const key = kind + c.join(',');
    if (!R3.garMats[key]) {
      // pearls: a darker body under a mirror-smooth coat, so each bead shows a sharp highlight and the
      // room in its reflection instead of reading as chalk
      R3.garMats[key] = kind === 'beads' ? pearlMat(stdMat({ diffuse: metal ? c : mulC(c, 0.56), metal: metal ? 1 : 0, gloss: metal ? 0.8 : 0.9, cc: metal ? 0 : 1, ccGloss: 0.97, sheen: metal ? null : [96, 92, 86], sheenGloss: 0.75 }), !metal)
        : kind === 'tinsel' ? stdMat({ diffuse: c, metal: 1, gloss: 0.78, twoSided: true })
          : stdMat({ diffuse: c, gloss: 0.5, sheen: mulC(c, 0.8), sheenGloss: 0.6, twoSided: true });
    }
    return R3.garMats[key];
  };
  if (G.type === 'beads') {
    const r = 0.0098 * s3, beads = resample(path, r * 2.3), groups = new Map();   // 2 cm pearls, a little apart on the string
    if (!R3.beadMesh) R3.beadMesh = kept(toMesh(gSphere(16, 10)));
    beads.forEach((p, j) => {
      const c = G.color === 'rainbow' ? hslToRgb(Math.floor(j / 6) * 30, 0.9, 0.55) : col(j), key = c.join(',');
      if (!groups.has(key)) groups.set(key, { c, b: new MatBuf(256) });
      groups.get(key).b.push(M4.trs(p[0], p[1], p[2], 0, 0, 0, r, r, r));
    });
    for (const g of groups.values()) parts.push(instanced(R3.beadMesh, mat(g.c, 'beads'), g.b.d, g.b.n, R3.treeRoot, { name: 'beads' }).e);
  } else if (G.type === 'tinsel') {
    if (!R3.tinselMesh) R3.tinselMesh = kept(toMesh(gRoundBox(1, 1, 1, 0, 1, 1)));
    const rnd = mulberry32(9), pts = resample(path, 0.006 * s3), groups = new Map();
    pts.forEach((p, j) => {
      const c = col(j), key = c.join(',');
      if (!groups.has(key)) groups.set(key, { c, b: new MatBuf(512) });
      for (let q = 0; q < 2; q++) groups.get(key).b.push(M4.trs(p[0] + (rnd() - 0.5) * 0.02 * s3, p[1] + (rnd() - 0.5) * 0.02 * s3, p[2] + (rnd() - 0.5) * 0.02 * s3, rnd() * TAU, rnd() * TAU, rnd() * TAU, 0.0035 * s3, 0.0004, 0.05 * s3));
    });
    for (const g of groups.values()) parts.push(instanced(R3.tinselMesh, mat(g.c, 'tinsel'), g.b.d, g.b.n, R3.treeRoot, { name: 'tinsel', shadows: false }).e);
  } else {
    // satin ribbon: a flat band following the swags, slightly twisted
    const pts = resample(path, 0.01 * s3), g = new Geo(), w = 0.045 * s3;
    for (let j = 0; j < pts.length; j++) {
      const p = pts[j], q = pts[Math.min(pts.length - 1, j + 1)], o = pts[Math.max(0, j - 1)];
      const t = V.norm(V.sub(q, o)), out = V.norm([p[0], 0, p[2]]);
      let side = V.norm(V.cross(t, out)); side = rotAxis(side, t, 0.35 * Math.sin(j * 0.07));
      const n = V.norm(V.cross(side, t)), c = col(j);
      g.v(V.add(p, V.mul(side, w / 2)), n, 0, j * 0.1, c); g.v(V.sub(p, V.mul(side, w / 2)), n, 1, j * 0.1, c);
    }
    for (let j = 0; j < pts.length - 1; j++) { const a = j * 2; g.i.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    const m = mat([255, 255, 255], 'ribbon'); m.diffuseVertexColor = true; m.vertexColorGamma = true; m.update();
    parts.push(meshEntity(toMesh(g), m, R3.treeRoot, { name: 'ribbon' }));
  }
}

/* ---------- topper (always faces the room) ---------- */
export function buildTopper(k, parts) {
  const tp = state.topper, top = [WR.treeX, (1.02 + TRUNK_H) * k, WR.treeZ];
  R3.topPos = top; R3.topperSprite = null; R3.topperE = null;
  if (tp.type === 'none') return;
  const hex = TOPPER_COLORS[tp.color] || '#d9a441';
  if (tp.type === 'star' || tp.type === 'north' || tp.type === 'snowflake') {
    // cut-metal stars: flat facets that each flash as the tree turns
    R3.topMesh = R3.topMesh || keptAll({ star: toMesh(gFacetStar(5, 0.42, 0.22, 0.035)), north: toMesh(gFacetStar(4, 0.22, 0.2, 0.03)) });
    R3.topMesh.snowflake = ornMeshes().star6;
    R3.topMats = R3.topMats || {};
    let m = R3.topMats[hex];
    if (!m) {
      // the star sits up by the ceiling where the room is dim: reflections boosted, and a faint glow
      // from the tree lights below it so it never reads as a black cut-out
      m = R3.topMats[hex] = stdMat({ diffuse: hexToRgb(hex), metal: 1, gloss: 0.66, emissive: mulC(hexToRgb(hex), 0.42) });
      m.reflectivity = 2.2; m.update();
    }
    const s = 0.085 * k * (tp.type === 'north' ? 1.2 : 1);
    const cy = top[1] + s * (tp.type === 'snowflake' ? 0.9 : 0.66);
    const e = meshEntity(R3.topMesh[tp.type], m, R3.app.root, { name: 'topper', shadows: false });
    e.setLocalPosition(top[0], cy, top[2]);
    e.setLocalEulerAngles(0, 12, 0);
    e.setLocalScale(s * (tp.type === 'north' ? 0.8 : 1), s, s);
    parts.push(e);
    R3.topperE = e;                             // turned slowly on its stem every frame (R3.update)
    // the mount: a gold sleeve slid over the top leader into the star
    if (!R3.topMesh.sleeve) R3.topMesh.sleeve = kept(toMesh(gLathe([[0.0001, 1], [0.55, 1], [0.7, 0.85], [1, 0.1], [0.9, 0], [0.0001, 0]], 16, { rmod: (phi, t) => 1 + 0.06 * Math.sin(t * 40) })));
    const sl = meshEntity(R3.topMesh.sleeve, m, R3.app.root, { name: 'topper-sleeve', shadows: false });
    sl.setLocalPosition(top[0], top[1] - 0.06 * k / 1.95, top[2]); sl.setLocalScale(0.012 * k / 1.95, cy - top[1] + 0.06 * k / 1.95 - s * 0.2, 0.012 * k / 1.95);
    parts.push(sl);
    // below the sleeve, the topper's spring coil wound round the leader down to the top needles
    const c0 = top[1] - 0.06 * k / 1.95, c1 = (0.91 + TRUNK_H) * k, coil = [], cr = 0.0105 * k / 1.95, turns = 12;
    for (let j = 0; j <= turns * 14; j++) { const a = (j / 14) * TAU, t = j / (turns * 14); coil.push([top[0] + Math.cos(a) * cr * (1 - 0.15 * t), lerp(c0, c1, t), top[2] + Math.sin(a) * cr * (1 - 0.15 * t)]); }
    parts.push(meshEntity(toMesh(gTube(coil, 0.0016 * k / 1.95, 6, { caps: true })), m, R3.app.root, { name: 'topper-coil', shadows: false }));
    // the tip of the leader the coil grips, running on up into the sleeve (only there with a topper on)
    const H = (1 + TRUNK_H) * k, tip = gLathe([[0.0025 * k, H], [0.0041 * k, H * 0.925]], 10, { col: () => [120, 90, 70] });
    parts.push(meshEntity(toMesh(new Geo().add(tip, M4.trs(top[0], 0, top[2])), { tangents: true }), R3.M.bark, R3.app.root, { name: 'leader-tip', shadows: false }));
    R3.topGlowY = cy;
  } else {
    const spr = topperSprite(tp.type, hex);
    R3.topperSprite = { tex: texFromCanvas(spr.lit, { clamp: true }), x: top[0], y: top[1] + 0.1 * k, z: top[2], s: 0.26 * k };
    R3.topGlowY = R3.topperSprite.y;
  }
}

/* ---------- base: skirt / stand / basket / bucket / collar ---------- */
export function skirtGeo(R0, kind) {
  const g = new Geo(), nr = 10, na = 120;
  for (let r = 0; r <= nr; r++) for (let a = 0; a <= na; a++) {
    const t = r / nr, phi = (a / na) * TAU, wave = Math.sin(phi * 9) * 0.6 + Math.sin(phi * 4 + 1) * 0.4;
    const rr = 0.06 + t * (R0 - 0.06) * (1 + 0.05 * wave);
    const y = 0.006 + (kind === 'velvet' ? 0.035 : 0.028) * (0.5 + 0.5 * wave) * Math.sin(Math.PI * t) + 0.05 * (1 - t) * (1 - t);
    g.v([Math.cos(phi) * rr, y, Math.sin(phi) * rr], [0, 1, 0], Math.cos(phi) * rr * 2 + 0.5, Math.sin(phi) * rr * 2 + 0.5);
  }
  for (let r = 0; r < nr; r++) for (let a = 0; a < na; a++) { const i = r * (na + 1) + a, j = i + na + 1; g.i.push(i, i + 1, j, j, i + 1, j + 1); }   // counter-clockwise seen from above
  g.smoothNormals();
  for (let i = 0; i < g.nv; i++) if (g.n[i * 3 + 1] < 0) for (let q = 0; q < 3; q++) g.n[i * 3 + q] *= -1;
  return g;
}
export function buildBase(k, parts) {
  const b = state.base, R = 0.5 * k * 1.02;
  R3.baseMats = R3.baseMats || {
    burlap: stdMat({ map: 'hessian', tile: [3, 3], diffuse: [236, 220, 196], sheen: [120, 104, 80], sheenGloss: 0.3, gloss: 0.08, bump: 1.2 }),
    velvet: (c) => stdMat({ diffuse: c, gloss: 0.25, sheen: mixC(c, [255, 255, 255], 0.35), sheenGloss: 0.55 }),
    fur: stdMat({ map: 'knit', tile: [10, 1], diffuse: [250, 250, 250], sheen: [200, 200, 200], sheenGloss: 0.4, gloss: 0.05 }),
    stand: stdMat({ diffuse: '#1d4a28', metal: 0.6, gloss: 0.55 }),
    wicker: stdMat({ diffuse: [210, 170, 120], vcol: true, gloss: 0.3 }),
    bucket: stdMat({ diffuse: [180, 184, 188], metal: 1, gloss: 0.48 }),
    collar: stdMat({ diffuse: [214, 160, 76], metal: 1, gloss: 0.72 }),
  };
  const M = R3.baseMats, add = (g, m, o) => parts.push(meshEntity(toMesh(g, { tangents: true }), m, R3.treeRoot, o || { name: 'base' }));
  if (b.type === 'burlap' || b.type === 'skirt') {
    add(skirtGeo(R, b.type === 'skirt' ? 'velvet' : 'burlap'), b.type === 'burlap' ? M.burlap : M.velvet(hexToRgb(SKIRT_COLORS[b.color] || '#d0102e')));
    if (b.type === 'skirt') {
      const ring = []; for (let a = 0; a <= 120; a++) { const phi = (a / 120) * TAU; ring.push([Math.cos(phi) * R * 1.0, 0.03, Math.sin(phi) * R * 1.0]); }
      add(gTube(ring, 0.035, 10, { vScale: 6 }), M.fur);
    }
  } else if (b.type === 'stand') {
    const g = gLathe([[0.0001, 0.14], [0.06, 0.14], [0.1, 0.12], [0.13, 0.04], [0.14, 0], [0.0001, 0]], 24);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.6; g.add(gTube([[Math.cos(a) * 0.1, 0.03, Math.sin(a) * 0.1], [Math.cos(a) * 0.34, 0.012, Math.sin(a) * 0.34]], 0.016, 8, { caps: true })); }
    add(g, M.stand);
  } else if (b.type === 'basket') {
    add(gLathe([[0.0001, 0.3 * k * 0.5], [0.24 * k, 0.3 * k * 0.5], [0.25 * k, 0.28 * k * 0.5], [0.2 * k, 0], [0.0001, 0]], 48,
      { rmod: (phi, t) => 1 + 0.02 * Math.sin(phi * 40 + t * 30), col: (t, phi) => { const v = (Math.sin(phi * 40) * Math.sin(t * 60)) > 0 ? 255 : 200; return [v, v * 0.92, v * 0.8]; } }), M.wicker);
  } else if (b.type === 'bucket') {
    add(gLathe([[0.0001, 0.32 * k * 0.5], [0.22 * k, 0.32 * k * 0.5], [0.23 * k, 0.3 * k * 0.5], [0.22 * k, 0.29 * k * 0.5], [0.18 * k, 0.02], [0.17 * k, 0], [0.0001, 0]], 48), M.bucket);
  } else {
    add(gLathe([[0.0001, 0.15 * k], [0.2 * k, 0.15 * k], [0.21 * k, 0.14 * k], [0.18 * k, 0], [0.0001, 0]], 48, { rmod: (phi) => 1 + 0.03 * Math.cos(phi * 24) }), M.collar);
  }
}

/* ---------- presents (fixed on the floor around the tree) ---------- */
export function bowGeo(s, w) {
  const g = new Geo();
  const strip = (pts, wv) => {
    const b = g.nv;
    pts.forEach((p, j) => { const t = V.norm(V.sub(pts[Math.min(pts.length - 1, j + 1)], pts[Math.max(0, j - 1)])); const n = V.norm(V.cross(wv, t)); g.v(V.add(p, V.mul(wv, w / 2)), n, 0, j / pts.length); g.v(V.sub(p, V.mul(wv, w / 2)), n, 1, j / pts.length); });
    for (let j = 0; j < pts.length - 1; j++) { const a = b + j * 2; g.i.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  };
  for (const sgn of [-1, 1]) {
    const loop = []; for (let j = 0; j <= 20; j++) { const a = (j / 20) * TAU; loop.push([sgn * (0.5 - Math.cos(a) * 0.5) * s, Math.sin(a) * 0.32 * s + 0.12 * s * Math.sin(a / 2), 0]); }
    strip(loop, [0, 0, 1]);
    strip([[0, 0, 0], [sgn * 0.25 * s, -0.02 * s, 0.25 * s], [sgn * 0.42 * s, -0.04 * s, 0.5 * s]], V.norm([1, 0.3, -sgn * 0.6]));
  }
  g.add(gRoundBox(0.18 * s, 0.16 * s, w * 1.05, 0.03 * s, 2, 1));
  return g;
}
export function buildPresents3D(k, parts) {
  const b = state.base, n = clamp(b.presents | 0, 0, presents.length);
  if (!n) return;
  R3.kraftTex = R3.kraftTex || PTEX.kraft();
  R3.ribbonMats = R3.ribbonMats || {};
  const ribMat = (c) => R3.ribbonMats[c] || (R3.ribbonMats[c] = stdMat({ diffuse: rgbToHex(mulC(hexToRgb(c), 0.8)), gloss: 0.38, sheen: mulC(hexToRgb(c), 0.45), sheenGloss: 0.5, twoSided: true }));
  for (let i = 0; i < n; i++) {
    const p = presents[i], kraft = b.wrap === 'kraft';
    const x = WR.treeX + p.x * k * 0.95, z = WR.treeZ + p.z * k * 0.95, w = p.w * k, d = p.d * k, h = p.h * k;
    const e = new pc.Entity('present'); R3.app.root.addChild(e); parts.push(e);
    e.setLocalPosition(x, 0, z); e.setLocalEulerAngles(0, (p.yaw * 180) / Math.PI, 0);
    const box = gRoundBox(w, h, d, 0.004, 2, 3);
    const paper = kraft ? stdMat({ diffuseMap: R3.kraftTex, gloss: 0.22, diffuse: rgbToHex(mixC(p.kraft, [236, 232, 224], 0.55)) })
      : stdMat({ diffuseMap: paperTex(p.wrap, p.stripes ? 1 : p.dots ? 2 : 0, i + 1), gloss: 0.45, cc: 0.3 });
    meshEntity(toMesh(new Geo().add(box, M4.trs(0, h / 2, 0))), paper, e, { name: 'box' });
    const rc = rgbToHex(kraft ? p.kraftRib : p.rib), rib = new Geo(), rw = Math.min(w, d) * 0.16;
    rib.add(gRoundBox(w + 0.004, h + 0.003, rw, 0.0015, 1, 1), M4.trs(0, h / 2, 0));
    rib.add(gRoundBox(rw, h + 0.004, d + 0.004, 0.0015, 1, 1), M4.trs(0, h / 2, 0));
    rib.add(bowGeo(Math.min(w, d) * 0.55, rw * 0.9), M4.trs(0, h + 0.004, 0, 0.4));
    meshEntity(toMesh(rib), ribMat(rc), e, { name: 'ribbon' });
  }
}
// wrapping-paper textures are reused across rebuilds (every design change rebuilds the presents)
export function paperTex(col, kind, seed) {
  const key = col.join(',') + '|' + kind + '|' + seed;
  R3.paperTex = R3.paperTex || {};
  return R3.paperTex[key] || (R3.paperTex[key] = PTEX.paper(col, kind, seed));
}
export function rgbToHex(c) { return '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join(''); }

/* ---------- everything that depends on the design ---------- */
// Rebuilds only the parts whose settings changed (all of them when the tree did): rebuilding
// everything for one hung ornament or a new topper cost 0.2 to 0.4 s a click.
export function buildDecor3D() {
  const k = treeK(), T = JSON.stringify(state.tree), L = state.lights;
  const keys = {
    bulbs: JSON.stringify([L.count, L.palette, L.custom, L.layout, L.bulb]),
    orn: JSON.stringify(state.placed || {}),
    garland: JSON.stringify(state.garland),
    topper: JSON.stringify(state.topper),
    base: JSON.stringify(state.base),
  };
  if (R3.decorTree !== T || !R3.decorBy) {
    if (R3.decorBy) for (const p in R3.decorBy) clearParts(R3.decorBy[p].parts);
    R3.decorBy = {}; R3.decorTree = T;
  }
  const D = R3.decorBy;
  foliageShell();
  const run = (p, fn) => {
    if (D[p] && D[p].key === keys[p]) return;
    if (D[p]) clearParts(D[p].parts);
    const parts = []; fn(k, parts); D[p] = { key: keys[p], parts };
  };
  run('bulbs', buildBulbs);
  run('orn', buildOrnaments);
  run('garland', buildGarland3D);
  run('topper', buildTopper);
  run('base', (kk, parts) => { buildBase(kk, parts); buildPresents3D(kk, parts); });
  R3.decorParts = Object.values(D).flatMap((d) => d.parts);
}
