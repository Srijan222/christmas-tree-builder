import * as pc from 'playcanvas';
import { Geo, R3, kept, toMesh } from './pc-util.js';

/* =====================================================================
   PlayCanvas renderer, part 2: custom shaders for things the standard material can't do cheaply:
   - bulb glass: 800 instanced bulbs whose colour and brightness change every frame (twinkle modes)
   - sprites: camera-facing quads for halos, reflected glints, flames, embers, snow
   Both write linear HDR colour; CameraFrame does bloom + tone mapping afterwards.
   ===================================================================== */

// per-instance layout: 4 x vec4 matrix columns (or sprite data) + 1 x vec4 colour = 20 floats
export const FX_STRIDE = 20;
export function fxFormat() {
  if (!R3.fxFormat) {
    R3.fxFormat = new pc.VertexFormat(R3.device, [
      { semantic: pc.SEMANTIC_ATTR11, components: 4, type: pc.TYPE_FLOAT32 },
      { semantic: pc.SEMANTIC_ATTR12, components: 4, type: pc.TYPE_FLOAT32 },
      { semantic: pc.SEMANTIC_ATTR14, components: 4, type: pc.TYPE_FLOAT32 },
      { semantic: pc.SEMANTIC_ATTR15, components: 4, type: pc.TYPE_FLOAT32 },
      { semantic: pc.SEMANTIC_ATTR10, components: 4, type: pc.TYPE_FLOAT32 },
    ]);
  }
  return R3.fxFormat;
}
// (built on first use: nothing at the top level may touch `pc`, so the page still runs in 2D without the engine)
export function fxAttr() {
  return R3.fxAttr || (R3.fxAttr = {
    aPosition: pc.SEMANTIC_POSITION, aNormal: pc.SEMANTIC_NORMAL, aUv: pc.SEMANTIC_TEXCOORD0,
    i0: pc.SEMANTIC_ATTR11, i1: pc.SEMANTIC_ATTR12, i2: pc.SEMANTIC_ATTR14, i3: pc.SEMANTIC_ATTR15, iCol: pc.SEMANTIC_ATTR10,
  });
}

export const SH_BULB_VS = `
attribute vec3 aPosition; attribute vec3 aNormal; attribute vec2 aUv;
attribute vec4 i0; attribute vec4 i1; attribute vec4 i2; attribute vec4 i3; attribute vec4 iCol;
uniform mat4 matrix_model; uniform mat4 matrix_viewProjection; uniform vec3 view_position; uniform float uPull;
varying vec3 vN; varying vec3 vV; varying vec4 vCol; varying float vY;
void main(void) {
  mat4 im = mat4(i0, i1, i2, i3);
  vec4 wp = matrix_model * (im * vec4(aPosition, 1.0));
  vN = normalize(mat3(matrix_model) * (mat3(im) * aNormal));
  vV = normalize(view_position - wp.xyz);
  wp.xyz += vV * uPull;
  vCol = iCol; vY = aUv.y;
  gl_Position = matrix_viewProjection * wp;
}`;
export const SH_BULB_FS = `
varying vec3 vN; varying vec3 vV; varying vec4 vCol; varying float vY;
uniform float uGlass;
void main(void) {
  float f = abs(dot(normalize(vN), normalize(vV)));
  // tinted glass body, a hot filament core in the middle, and a clear rim when the bulb is off
  float core = pow(f, 4.0) * smoothstep(0.15, 0.45, vY) * (1.0 - smoothstep(0.62, 0.95, vY));
  vec3 lit = vCol.rgb * vCol.a * (0.28 + 0.9 * pow(f, 2.0)) + mix(vCol.rgb, vec3(1.0, 0.94, 0.82), 0.6) * vCol.a * core * 2.6;
  vec3 off = vec3(0.04, 0.045, 0.04) * uGlass * (0.3 + pow(1.0 - f, 3.0) * 2.0);
  gl_FragColor = vec4(lit + off, 1.0);
}`;

// sprite: i0 = centre.xyz + size, i1 = (sx, sy, rotation, pull), iCol = rgb (HDR) + alpha
export const SH_SPRITE_VS = `
attribute vec3 aPosition; attribute vec2 aUv;
attribute vec4 i0; attribute vec4 i1; attribute vec4 iCol;
uniform mat4 matrix_model; uniform mat4 matrix_viewProjection; uniform mat4 matrix_view; uniform vec3 view_position;
varying vec2 vUv; varying vec4 vCol;
void main(void) {
  vec3 c = (matrix_model * vec4(i0.xyz, 1.0)).xyz;
  vec3 right = vec3(matrix_view[0][0], matrix_view[1][0], matrix_view[2][0]);
  vec3 up = vec3(matrix_view[0][1], matrix_view[1][1], matrix_view[2][1]);
  float cr = cos(i1.z), sr = sin(i1.z);
  vec2 q = vec2(aPosition.x * i1.x, aPosition.y * i1.y) * i0.w;
  q = vec2(q.x * cr - q.y * sr, q.x * sr + q.y * cr);
  vec3 wp = c + right * q.x + up * q.y;
  wp += normalize(view_position - c) * i1.w;
  vUv = aUv; vCol = iCol;
  gl_Position = matrix_viewProjection * vec4(wp, 1.0);
}`;
export const SH_SPRITE_ADD_FS = `
varying vec2 vUv; varying vec4 vCol; uniform sampler2D uTex;
void main(void) { float a = texture2D(uTex, vUv).a; gl_FragColor = vec4(vCol.rgb * a, 1.0); }`;
export const SH_SPRITE_ALPHA_FS = `
varying vec2 vUv; varying vec4 vCol; uniform sampler2D uTex;
void main(void) { vec4 t = texture2D(uTex, vUv); gl_FragColor = vec4(vCol.rgb * t.rgb, vCol.a * t.a); }`;

export function fxMaterial(name, vs, fs, blend) {
  const m = new pc.ShaderMaterial({ uniqueName: name, vertexGLSL: vs, fragmentGLSL: fs, attributes: fxAttr() });
  m.cull = pc.CULLFACE_NONE;
  if (blend) { m.blendType = blend; m.depthWrite = false; }
  m.update();
  return m;
}

/* ---------- sprite batches ---------- */
export class SpriteBatch {
  // o.fs / o.key: a custom fragment shader (and a unique shader name for it), e.g. the flame shader
  constructor(name, tex, additive, parent, cap = 256, o = {}) {
    if (!R3.quadMesh) {
      const g = new Geo();
      const a = g.v([-0.5, -0.5, 0], [0, 0, 1], 0, 0), b = g.v([0.5, -0.5, 0], [0, 0, 1], 1, 0), c = g.v([0.5, 0.5, 0], [0, 0, 1], 1, 1), d = g.v([-0.5, 0.5, 0], [0, 0, 1], 0, 1);
      g.quad(a, b, c, d);
      R3.quadMesh = kept(toMesh(g, { colors: false }));
    }
    this.mat = fxMaterial('ctb-sprite-' + (o.key || (additive ? 'add' : 'alpha')), SH_SPRITE_VS, o.fs || (additive ? SH_SPRITE_ADD_FS : SH_SPRITE_ALPHA_FS), additive ? pc.BLEND_ADDITIVE : pc.BLEND_NORMAL);
    this.mat.setParameter('uTex', tex);
    this.cap = 0; this.n = 0; this.d = null;
    this.mi = new pc.MeshInstance(R3.quadMesh, this.mat);
    this.mi.cull = false;
    this.e = new pc.Entity(name);
    this.e.addComponent('render', { meshInstances: [this.mi], castShadows: false, receiveShadows: false });
    (parent || R3.app.root).addChild(this.e);
    this.grow(cap);
  }
  grow(cap) {
    const old = this.d;
    this.cap = cap; this.d = new Float32Array(cap * FX_STRIDE);
    if (old) this.d.set(old.subarray(0, Math.min(old.length, this.d.length)));
    if (this.vb) this.vb.destroy();
    this.vb = new pc.VertexBuffer(R3.device, fxFormat(), cap, { usage: pc.BUFFER_DYNAMIC, data: this.d });
    this.mi.setInstancing(this.vb);
    this.mi.cull = false;
  }
  begin() { this.n = 0; }
  // x, y, z, size (metres), sx, sy (aspect), rot, pull (metres toward the camera), r, g, b (linear HDR), a
  push(x, y, z, size, sx, sy, rot, pull, r, g, b, a = 1) {
    if (this.n >= this.cap) this.grow(this.cap * 2);
    const o = this.n * FX_STRIDE, d = this.d;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = size;
    d[o + 4] = sx; d[o + 5] = sy; d[o + 6] = rot; d[o + 7] = pull;
    d[o + 16] = r; d[o + 17] = g; d[o + 18] = b; d[o + 19] = a;
    this.n++;
  }
  end() {
    if (this.n) this.vb.setData(this.d);
    this.mi.instancingCount = this.n;
    this.e.enabled = this.n > 0;
  }
}
