import * as pc from 'playcanvas';
import * as THREE from 'three/webgpu';
import { PhysicalCamera } from 'three-gpu-pathtracer';
import { TREE_STYLES, state } from '../core.js';

/* =====================================================================
   Path-traced photo, part 1: the live PlayCanvas scene as a three.js scene.
   Everything the room and tree are made of is read back from the engine: meshes (CPU copies of
   their vertex buffers), instance matrices (the 5,800 needle sprays stay instances, so the path
   tracer builds one BVH per spray shape), materials (StandardMaterial -> MeshPhysicalMaterial),
   lights and the photo camera. The real-time fakes are dropped or swapped for the real thing:
   bulbs become emissive glass that lights the needles itself, flames become emissive cards, the
   needle glow, the ceiling's fake bounce and the glow lights inside the tree are left out because
   the path tracer computes that light.
   ===================================================================== */

// PlayCanvas lights the diffuse term without the 1/pi of a Lambert surface, and its inverse-square
// falloff is 16 / (d^2 + 1); the path tracer is physical (1/pi, 1 / d^2). So a light needs 16 pi
// times its PlayCanvas intensity to land at the same brightness (pi for linear falloff).
const LIGHT_K = Math.PI;

const srgb = (c, k = 1) => new THREE.Color().setRGB(c.r * k, c.g * k, c.b * k, THREE.SRGBColorSpace);
const toLin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

export function buildPTScene(R3, W, H, dbg = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0, 0, 0);
  const world = R3.app.scene.layers.getLayerByName('World').id;
  const geoCache = new Map(), matCache = new Map(), texCache = new Map(), stats = { objects: 0, instances: 0, tris: 0, lights: 0, skipped: [] };
  const skipMat = new Set([R3.innerMat].filter(Boolean));

  /* ---------- textures ---------- */
  const imgOf = (t) => { try { return t && t.getSource && t.getSource(); } catch (e) { return null; } };
  // a texture slot of a material, with that slot's tiling (several materials share an image with different tiling)
  const tex = (pm, slot, colorSpace, convert) => {
    const t = pm[slot], img = imgOf(t); if (!img || !img.width) return null;
    const tl = pm[slot + 'Tiling'], of = pm[slot + 'Offset'], rot = pm[slot + 'Rotation'] || 0;
    const key = [t.id, slot, convert ? convert.key : '', colorSpace, tl ? tl.x + ',' + tl.y : '', of ? of.x + ',' + of.y : '', rot].join('|');
    if (texCache.has(key)) return texCache.get(key);
    const src = convert ? converted(t, img, convert) : img;
    const tx = new THREE.Texture(src);
    tx.colorSpace = colorSpace; tx.flipY = false;
    tx.wrapS = t.addressU === pc.ADDRESS_CLAMP_TO_EDGE ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tx.wrapT = t.addressV === pc.ADDRESS_CLAMP_TO_EDGE ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    if (tl) tx.repeat.set(tl.x, tl.y);
    if (of) tx.offset.set(of.x, of.y);
    if (rot) tx.rotation = (-rot * Math.PI) / 180;
    tx.anisotropy = 8; tx.needsUpdate = true;
    texCache.set(key, tx);
    return tx;
  };
  // per-pixel channel rearrangement (three reads roughness from G, metalness from B, alpha maps from G)
  const convCache = new Map();
  const converted = (t, img, conv) => {
    const key = t.id + '|' + conv.key;
    if (convCache.has(key)) return convCache.get(key);
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height), a = d.data;
    for (let i = 0; i < a.length; i += 4) conv.fn(a, i);
    g.putImageData(d, 0, 0);
    convCache.set(key, c);
    return c;
  };
  const CH = { r: 0, g: 1, b: 2, a: 3 };

  /* ---------- materials ---------- */
  const material = (pm, name) => {
    if (matCache.has(pm)) return matCache.get(pm);
    const m = new THREE.MeshPhysicalMaterial({ name: pm.name || name });
    const unlit = pm.useLighting === false;
    if (pm.cull === pc.CULLFACE_NONE) m.side = THREE.DoubleSide;
    if (unlit) {
      // emissive surfaces drawn without lighting: the night sky through the window
      m.color.setRGB(0, 0, 0); m.roughness = 1; m.metalness = 0;
      m.emissive = srgb(pm.emissive); m.emissiveIntensity = pm.emissiveIntensity || 1;
      if (pm.emissiveMap) m.emissiveMap = tex(pm, 'emissiveMap', THREE.SRGBColorSpace);
      matCache.set(pm, m);
      return m;
    }
    m.color = srgb(pm.diffuse);
    if (pm.diffuseMap) m.map = tex(pm, 'diffuseMap', THREE.SRGBColorSpace);
    m.vertexColors = !!pm.diffuseVertexColor;
    m.metalness = pm.useMetalness ? pm.metalness : 0;
    if (pm.metalnessMap) {
      const ch = CH[pm.metalnessMapChannel] ?? 0;
      m.metalnessMap = tex(pm, 'metalnessMap', THREE.NoColorSpace, { key: 'metal' + ch, fn: (a, i) => { a[i + 2] = a[i + ch]; } });
    }
    if (pm.glossMap) {
      const ch = CH[pm.glossMapChannel] ?? 1, k = pm.gloss;
      // PlayCanvas: gloss = material.gloss * texel (then 1 - that when inverted); three: roughness = roughness * G
      if (pm.glossInvert) { m.roughness = k; m.roughnessMap = tex(pm, 'glossMap', THREE.NoColorSpace, ch === 1 ? null : { key: 'rough' + ch, fn: (a, i) => { a[i + 1] = a[i + ch]; } }); }
      else { m.roughness = 1; m.roughnessMap = tex(pm, 'glossMap', THREE.NoColorSpace, { key: 'gloss' + ch + k, fn: (a, i) => { a[i + 1] = 255 - a[i + ch] * k; } }); }
    } else m.roughness = Math.min(1, Math.max(0.02, 1 - pm.gloss));
    if (pm.normalMap) { m.normalMap = tex(pm, 'normalMap', THREE.NoColorSpace); const b = pm.bumpiness ?? 1; m.normalScale.set(b, b); }
    if (pm.specularityFactor !== undefined && pm.specularityFactor !== 1) m.specularIntensity = pm.specularityFactor;
    if (pm.clearCoat > 0) { m.clearcoat = pm.clearCoat; m.clearcoatRoughness = Math.max(0.02, 1 - pm.clearCoatGloss); }
    // PlayCanvas' sheen is a faint rim; three's is a full layer, so the colour comes down (or velvet goes white)
    if (pm.useSheen) { m.sheen = 1; m.sheenColor = srgb(pm.sheen, 0.12); m.sheenRoughness = Math.max(0.05, 1 - pm.sheenGloss); }
    if (pm.useIridescence) { m.iridescence = pm.iridescence; m.iridescenceIOR = pm.iridescenceRefractionIndex; m.iridescenceThicknessMinimum = pm.iridescenceThicknessMin; m.iridescenceThicknessMaximum = pm.iridescenceThicknessMax; }
    const e = pm.emissive, ei = pm.emissiveIntensity || 0;
    if (e && ei > 0 && (e.r + e.g + e.b) > 0 && !pm.emissiveVertexColor) {
      m.emissive = srgb(e); m.emissiveIntensity = ei;
      if (pm.emissiveMap) m.emissiveMap = tex(pm, 'emissiveMap', THREE.SRGBColorSpace);
    }
    if (pm.blendType === pc.BLEND_ADDITIVE) {
      // additive glow (the oil lamp's flame): pure emission, casting no shadow
      m.color.setRGB(0, 0, 0); m.transparent = true; m.opacity = 0.75; m.userData.noShadow = true;
    } else if (pm.blendType !== pc.BLEND_NONE && pm.blendType !== undefined) {
      if (!pm.opacityMap && pm.opacity <= 0.35) {
        // clear glass (lamp chimneys, lantern panes): real refraction instead of see-through alpha
        m.transmission = 1; m.roughness = 0.02; m.metalness = 0; m.ior = 1.5; m.thickness = 0.002; m.color.setRGB(1, 1, 1); m.map = null;
      } else {
        m.transparent = true; m.opacity = pm.opacity ?? 1;
        if (pm.opacityMap) { const ch = CH[pm.opacityMapChannel] ?? 3; m.alphaMap = tex(pm, 'opacityMap', THREE.NoColorSpace, { key: 'alpha' + ch, fn: (a, i) => { a[i + 1] = a[i + ch]; } }); }
      }
    }
    if (pm.alphaTest > 0) {
      m.alphaTest = pm.alphaTest;
      if (pm.opacityMap && !m.alphaMap) { const ch = CH[pm.opacityMapChannel] ?? 3; m.alphaMap = tex(pm, 'opacityMap', THREE.NoColorSpace, { key: 'alpha' + ch, fn: (a, i) => { a[i + 1] = a[i + ch]; } }); }
    }
    matCache.set(pm, m);
    return m;
  };
  // the fakes of the live view, fixed up for the path tracer
  const fixups = (pm, m) => {
    if (pm === R3.M.ceil) { m.emissiveIntensity = 0; m.emissive = new THREE.Color(0, 0, 0); }   // the real bounce is traced
    if (pm === R3.M.sconce) m.emissiveIntensity = 4;                                               // the room's lamps behind the camera
    if (R3.needleMats && R3.needleMats.includes(pm)) { m.emissiveIntensity = 0; m.emissive = new THREE.Color(0, 0, 0); m.roughness = Math.max(m.roughness, 0.55); }
  };

  /* ---------- geometry ---------- */
  const geometry = (mesh, withColor, colorGamma) => {
    const key = mesh.id + '|' + (withColor ? (colorGamma ? 'cg' : 'cl') : 'n');
    if (geoCache.has(key)) return geoCache.get(key);
    const vb = mesh.vertexBuffer; if (!vb) return null;
    const n = vb.numVertices, g = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3); if (!mesh.getPositions(pos)) return null;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const nor = new Float32Array(n * 3); if (mesh.getNormals(nor)) g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    const uv = new Float32Array(n * 2); mesh.getUvs(0, uv); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (withColor) {
      const raw = new Float32Array(n * 4), got = mesh.getColors(raw), col = new Float32Array(n * 3);
      let mx = 0; for (let i = 0; i < raw.length; i++) if (raw[i] > mx) mx = raw[i];
      const s = mx > 1.001 ? 1 / 255 : 1;
      for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { const v = got ? raw[i * 4 + j] * s : 1; col[i * 3 + j] = colorGamma ? toLin(v) : v; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    const prim = mesh.primitive[0], ib = mesh.indexBuffer && mesh.indexBuffer[0];
    if (ib) {
      const all = new Uint32Array(ib.numIndices); mesh.getIndices(all);
      const base = prim.base || 0, count = prim.count || all.length;
      g.setIndex(new THREE.BufferAttribute(all.slice(base, base + count), 1));
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    sanitize(g);
    geoCache.set(key, g);
    return g;
  };
  // Lathe poles and seams leave zero-length normals and degenerate uv triangles; their tangents come
  // out NaN, and one NaN ray poisons its pixel and slows the whole render. Normals are repaired and
  // tangents computed here, with any that fail rebuilt from the normal.
  const sanitize = (g) => {
    const n = g.getAttribute('normal').array;
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]);
      if (!(l > 1e-8) || !isFinite(l)) { n[i] = 0; n[i + 1] = 1; n[i + 2] = 0; } else { n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
    }
    const p = g.getAttribute('position').array;
    for (let i = 0; i < p.length; i++) if (!isFinite(p[i])) p[i] = 0;
    if (g.index && g.getAttribute('uv')) {
      try { g.computeTangents(); } catch (e) { /* computed below */ }
    }
    let t = g.getAttribute('tangent');
    if (!t) { t = new THREE.BufferAttribute(new Float32Array((n.length / 3) * 4), 4); g.setAttribute('tangent', t); }
    const a = t.array;
    for (let i = 0, j = 0; j < n.length; i += 4, j += 3) {
      const l = Math.hypot(a[i], a[i + 1], a[i + 2]);
      if (l > 1e-6 && isFinite(l) && isFinite(a[i + 3])) { a[i] /= l; a[i + 1] /= l; a[i + 2] /= l; if (a[i + 3] === 0) a[i + 3] = 1; continue; }
      // any vector perpendicular to the normal
      const nx = n[j], ny = n[j + 1], nz = n[j + 2], ux = Math.abs(ny) < 0.9 ? 0 : 1, uy = Math.abs(ny) < 0.9 ? 1 : 0;
      let tx = uy * nz, ty = -ux * nz, tz = ux * ny - uy * nx; const tl = Math.hypot(tx, ty, tz) || 1;
      a[i] = tx / tl; a[i + 1] = ty / tl; a[i + 2] = tz / tl; a[i + 3] = 1;
    }
  };
  // instances with a collapsed matrix (an ornament hidden until its drop) can't be inverted
  const validInstances = (m) => {
    const out = [];
    for (let i = 0; i < m.length; i += 16) {
      const det = m[i] * (m[i + 5] * m[i + 10] - m[i + 6] * m[i + 9]) - m[i + 4] * (m[i + 1] * m[i + 10] - m[i + 2] * m[i + 9]) + m[i + 8] * (m[i + 1] * m[i + 6] - m[i + 2] * m[i + 5]);
      let ok = Math.abs(det) > 1e-15;
      for (let k = 0; k < 16 && ok; k++) if (!isFinite(m[i + k])) ok = false;
      if (ok) for (let k = 0; k < 16; k++) out.push(m[i + k]);
    }
    return new Float32Array(out);
  };
  // triangles of a mesh whose emission comes from vertex colours (logs, coals), sorted into a few
  // brightness bands, each band its own emissive copy
  const heatBands = (mesh, pm, base, mat, matrixWorld, instMats) => {
    const vb = mesh.vertexBuffer, n = vb.numVertices, raw = new Float32Array(n * 4); mesh.getColors(raw);
    let mx = 0; for (let i = 0; i < raw.length; i++) if (raw[i] > mx) mx = raw[i];
    const s = mx > 1.001 ? 1 / 255 : 1, idx = base.index.array, bands = [[], [], [], [], []];
    for (let t = 0; t < idx.length; t += 3) {
      const h = (raw[idx[t] * 4] + raw[idx[t + 1] * 4] + raw[idx[t + 2] * 4]) * s / 3;
      bands[h < 0.04 ? 0 : h < 0.15 ? 1 : h < 0.35 ? 2 : h < 0.65 ? 3 : 4].push(idx[t], idx[t + 1], idx[t + 2]);
    }
    const level = [0, 0.09, 0.25, 0.5, 0.85];
    bands.forEach((tris, b) => {
      if (!tris.length) return;
      const g = base.clone(); g.setIndex(new THREE.BufferAttribute(new Uint32Array(tris), 1));
      let m2 = mat;
      if (b > 0) {
        m2 = mat.clone(); m2.emissive = srgb(pm.emissive); m2.emissiveIntensity = (pm.emissiveIntensity || 1) * toLin(level[b]) * 1.6;
        if (pm.emissiveMap) m2.emissiveMap = tex(pm, 'emissiveMap', THREE.SRGBColorSpace);
      }
      add(g, m2, matrixWorld, instMats);
    });
  };

  /* ---------- objects ---------- */
  const add = (geo, mat, matrixWorld, instMats) => {
    let o;
    if (instMats) {
      const count = instMats.length / 16;
      o = new THREE.InstancedMesh(geo, mat, count);
      o.instanceMatrix.array.set(instMats); o.instanceMatrix.needsUpdate = true;
      stats.instances += count;
      stats.tris += (geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3) * count;
    } else {
      o = new THREE.Mesh(geo, mat);
      stats.tris += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
    }
    o.matrixAutoUpdate = false; o.matrix.fromArray(matrixWorld); o.frustumCulled = false;
    if (mat.userData.noShadow) o.visibleToShadowRays = false;
    if (mat.emissiveIntensity > 0 && mat.emissive && mat.emissive.getHex()) stats.emissiveTris = (stats.emissiveTris || 0) + (geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3) * (instMats ? instMats.length / 16 : 1);
    scene.add(o); stats.objects++;
    return o;
  };

  for (const r of R3.app.root.findComponents('render')) {
    if (!r.enabled || !r.entity.enabled || !r.layers.includes(world)) continue;
    const name = r.entity.name;
    for (const mi of r.meshInstances) {
      if (mi.visible === false) continue;
      const pm = mi.material;
      if (name === 'bulbs') continue;                                       // done below from the bulb data
      if (dbg.noNeedles && name === 'needles') continue;
      if (!(pm instanceof pc.StandardMaterial)) { stats.skipped.push(name); continue; }   // sprites and effect shaders
      const wt = mi.node.getWorldTransform().data;
      let mat;
      if (skipMat.has(pm)) {
        // the inner cone of the crown: deep needle shade, lit by the bulbs like everything else
        const st = TREE_STYLES[state.tree.style] || TREE_STYLES.fir;
        mat = matCache.get('inner') || new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(st.dark[0] / 255 * 1.6, st.dark[1] / 255 * 1.6, st.dark[2] / 255 * 1.6, THREE.SRGBColorSpace), roughness: 0.95 });
        if (pm.emissiveMap && !mat.map) { mat.map = tex(pm, 'emissiveMap', THREE.SRGBColorSpace); }
        matCache.set('inner', mat);
      } else { mat = material(pm, name); fixups(pm, mat); }
      if (dbg.listGlow && (mat.emissiveIntensity > 0 && mat.emissive && mat.emissive.getHex() || mat.transparent)) (stats.glow = stats.glow || []).push(`${name}:${pm.name}:${mat.transparent ? 'T' : ''}${mat.emissiveIntensity > 0 && mat.emissive.getHex() ? 'E' + (+mat.emissiveIntensity.toFixed(2)) : ''}`);
      const withColor = !!(pm.diffuseVertexColor || pm.emissiveVertexColor);
      const geo = geometry(mi.mesh, withColor && !!pm.diffuseVertexColor, pm.vertexColorGamma);
      if (!geo) { stats.skipped.push(name); continue; }
      let inst = null;
      if (mi.instancingData) {
        const vb = mi.instancingData.vertexBuffer, count = mi.instancingCount ?? vb.numVertices;
        if (!count) continue;
        inst = validInstances(new Float32Array(vb.storage, 0, count * 16));
        if (!inst.length) continue;
      }
      // Only real heat (logs, coals) becomes emission. The needles carry a token emissive colour for
      // the live view's glow shader: as emitters they put millions of triangles into the light tree,
      // which took 5 s to build on the main thread, for no visible light.
      const e = pm.emissive, glowing = pm.emissiveVertexColor && e && (e.r + e.g + e.b) * (pm.emissiveIntensity || 1) > 0.01;
      if (glowing) heatBands(mi.mesh, pm, geo, mat, wt, inst);
      else add(geo, mat, wt, inst);
    }
  }

  /* ---------- tree lights: emissive glass bulbs, grouped by colour and brightness ---------- */
  const G = R3.glass, bulbsE = R3.treeRoot && R3.treeRoot.findByName('bulbs');
  if (G && G.n && bulbsE && !dbg.noBulbs) {
    const mesh = bulbsE.render.meshInstances[0].mesh, geo = geometry(mesh, false), wt = bulbsE.getWorldTransform().data, groups = new Map();
    for (let i = 0; i < G.n; i++) {
      const o = i * (G.d.length / G.n), r = G.d[o + 16], g = G.d[o + 17], b = G.d[o + 18], e = G.d[o + 19];
      if (e <= 0.01) continue;
      const key = [Math.round(r * 24), Math.round(g * 24), Math.round(b * 24), Math.round(e * 1.5)].join(',');
      if (!groups.has(key)) groups.set(key, { r, g, b, e, m: [] });
      const grp = groups.get(key); for (let k = 0; k < 16; k++) grp.m.push(G.d[o + k]);
    }
    for (const grp of groups.values()) {
      const c = new THREE.Color(grp.r, grp.g, grp.b);   // already linear
      const m = new THREE.MeshPhysicalMaterial({ color: c.clone().multiplyScalar(0.4), emissive: c, emissiveIntensity: grp.e * 3.2, roughness: 0.25 });
      const inst = validInstances(grp.m);
      if (inst.length) add(geo, m, wt, inst);
    }
  }

  /* ---------- flames: emissive cards facing the camera ---------- */
  const cam = R3.camera(W, H, true);
  const flameTex = new THREE.Texture(flameCanvas()); flameTex.colorSpace = THREE.SRGBColorSpace; flameTex.flipY = false; flameTex.needsUpdate = true;
  const flameAlpha = new THREE.Texture(flameCanvas(true)); flameAlpha.colorSpace = THREE.NoColorSpace; flameAlpha.flipY = false; flameAlpha.needsUpdate = true;
  const card = new THREE.PlaneGeometry(1, 1);
  const flameMat = (k) => {
    const m = new THREE.MeshPhysicalMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: flameTex, emissiveIntensity: k, alphaMap: flameAlpha, transparent: true, side: THREE.DoubleSide, roughness: 1 });
    m.userData.noShadow = true; return m;
  };
  const putCard = (x, y, z, w, h, mat) => {
    const yaw = Math.atan2(cam.eye[0] - x, cam.eye[2] - z), M = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(w, h, 1));
    add(card, mat, M.elements);
  };
  const F = R3.fireFx;
  if (state.room.fire && F && F.sheets) for (const s of F.sheets) putCard(s.x, s.y + s.h * 0.5, s.z, s.w, s.h, flameMat(5.5 * s.k));
  if (R3.candles) { const cm = flameMat(7); for (const c of R3.candles) putCard(c[0], c[1] + 0.008, c[2] + 0.002, 0.017, 0.034, cm); }
  // a sprite topper (angel, bow): a card with its picture
  if (R3.topperSprite && R3.topperSprite.tex) {
    const s = R3.topperSprite, img = imgOf(s.tex);
    if (img) {
      const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.needsUpdate = true;
      const a = new THREE.Texture(alphaToGreen(img)); a.flipY = false; a.needsUpdate = true;
      putCard(s.x, s.y, s.z, s.s, s.s, new THREE.MeshPhysicalMaterial({ map: t, alphaMap: a, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.5 }));
    }
  }

  /* ---------- lights ---------- */
  for (const lc of R3.app.root.findComponents('light')) {
    const e = lc.entity;
    if (!lc.enabled || !e.enabled || lc.intensity <= 0.001) continue;
    if (e.name === 'tree-glow' || e.name === 'thumb-light') continue;     // fakes for the bulbs' light / the panel studio
    if (dbg.offLights && dbg.offLights.includes(e.name)) continue;
    if (!lc.layers.includes(world)) continue;
    const wt = e.getWorldTransform(), p = wt.getTranslation(new pc.Vec3()), y = wt.getY(new pc.Vec3()).normalize();
    // 16 / (d^2 + 1) against 1 / d^2 only agree far from the light, so match them at the distance the
    // light mostly works at (a third of its range): the candles light stone a few tens of cm away
    const d = lc.range * 0.33, inv = lc.falloffMode === pc.LIGHTFALLOFF_INVERSESQUARED ? (16 * d * d) / (d * d + 1) : 1;
    // the fire's flames are emissive in the path tracer, so its stand-in light can be weaker
    // The fire's flames and the candles are emissive in the path tracer, so their stand-in lights can be
    // weaker (a candle 30 cm from the wreath otherwise outshone the room lamp there)
    const col = srgb(lc.color), I = lc.intensity * LIGHT_K * inv * ({ fire: 0.55, 'candle-light': 0.3 }[e.name] || 1);
    let l;
    if (lc.type === 'spot') {
      const outer = (lc.outerConeAngle * Math.PI) / 180, inner = (lc.innerConeAngle * Math.PI) / 180;
      l = new THREE.SpotLight(col, I, lc.range, outer, Math.min(1, Math.max(0, 1 - inner / outer)), 2);
      l.target.position.set(p.x - y.x, p.y - y.y, p.z - y.z); scene.add(l.target);
      // the size of the source, for soft shadows: a lampshade, the bed of flames, a window's worth of moonlight
      l.radius = { lamp: 0.14, fire: 0.22, fireIn: 0.18, moon: 0.4 }[e.name] || 0.04;
    } else if (lc.type === 'directional') {
      l = new THREE.DirectionalLight(col, lc.intensity * LIGHT_K);
      l.target.position.set(p.x - y.x, p.y - y.y, p.z - y.z); scene.add(l.target);
    } else {
      l = new THREE.PointLight(col, I, lc.range, 2);
    }
    l.position.set(p.x, p.y, p.z);
    if (!(I > 0 && isFinite(I))) continue;
    scene.add(l); stats.lights++;
    (stats.lightList || (stats.lightList = [])).push(`${e.name}:${lc.type}:${I.toFixed(1)}`);
  }

  /* ---------- camera: the photo's composition, with a little depth of field ---------- */
  const fovY = (2 * Math.atan(1 / cam.proj[5]) * 180) / Math.PI;
  const camera = new PhysicalCamera(fovY, W / H, 0.03, 40);
  camera.position.set(cam.eye[0], cam.eye[1], cam.eye[2]);
  camera.lookAt(cam.tgt[0], cam.tgt[1], cam.tgt[2]);
  const tree = [R3.treeRoot.getPosition().x, 1.0, R3.treeRoot.getPosition().z];
  camera.focusDistance = Math.hypot(cam.eye[0] - tree[0], cam.eye[1] - tree[1], cam.eye[2] - tree[2]) - 0.25;
  camera.fStop = 7;
  camera.updateMatrixWorld();
  scene.updateMatrixWorld(true);
  return { scene, camera, stats };
}

// a flame: white-hot core, yellow, orange, red tips, ragged tongues (or its alpha, in G)
function flameCanvas(alpha) {
  const w = 64, h = 128, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w * 2 - 1, v = 1 - (y + 0.5) / h;            // v: 0 at the bottom (flipY is off: row 0 is v = 0)
    const vv = 1 - v, wid = 0.85 * Math.pow(Math.sin(Math.PI * Math.min(1, vv * 1.15)), 0.7) * (1 - 0.65 * vv) + 0.02;
    const tongue = 0.18 * Math.sin(vv * 13 + u * 3) * vv;
    const d = Math.abs(u + tongue) / wid, k = Math.max(0, 1 - d * d) * Math.pow(Math.max(0, 1 - vv), 0.45) * Math.min(1, v * 8 + 0.2);
    const o = (y * w + x) * 4, core = Math.pow(k, 2.2);
    if (alpha) { const a = Math.min(255, k * 330); img.data[o] = img.data[o + 1] = img.data[o + 2] = a; img.data[o + 3] = 255; }
    else { img.data[o] = 255 * Math.min(1, 0.6 + k); img.data[o + 1] = 255 * Math.min(1, 0.18 + 0.75 * core + 0.2 * k); img.data[o + 2] = 255 * Math.min(1, 0.03 + 0.55 * core * core); img.data[o + 3] = 255; }
  }
  g.putImageData(img, 0, 0);
  return c;
}
function alphaToGreen(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) { d.data[i + 1] = d.data[i + 3]; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0);
  return c;
}
