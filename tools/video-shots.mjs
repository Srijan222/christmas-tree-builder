// The promo video's shots, for tools/video.mjs. Each shot: dur (s), kind ('app' default, 'loader',
// 'html'), ui (keep the interface), setup (async page code, R = __ctbR3, C = __ctb, F = helpers),
// frame: '(u, t, R, C) => {...}' run before each frame (u 0..1 over the shot, t seconds; called once
// with t = -1 before the settle frames, to put the camera in place).

// helpers in the page: the tree's position, easing, orbit cameras, world positions of bulbs and ornaments
export const PRELUDE = `
  const core = await import('/src/engine/core.js');
  const R = window.__ctbR3, C = window.__ctb, tp = R.treeRoot.getPosition();
  const T = [tp.x, tp.y, tp.z];
  const lerp = (a, b, u) => a + (b - a) * u, L3 = (a, b, u) => a.map((v, i) => lerp(v, b[i], u));
  const ease = (u) => u * u * (3 - 2 * u), easeIO = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  const orbit = (c, yaw, pitch, dist) => [c[0] + Math.sin(yaw) * Math.cos(pitch) * dist, c[1] + Math.sin(pitch) * dist, c[2] + Math.cos(yaw) * Math.cos(pitch) * dist];
  const cam = (eye, tgt, fov, o = {}) => { R.camOverride = Object.assign({ eye, tgt, fov }, o); };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const toWorld = (p) => { const th = C.sim.theta, c = Math.cos(-th), s = Math.sin(-th); return [T[0] + p[0] * c + p[2] * s, T[1] + p[1], T[2] - p[0] * s + p[2] * c]; };
  const bulbs = () => { const b = R.bulbPos, out = []; for (let i = 0; i < b.length / 3; i++) out.push(toWorld([b[i * 3], b[i * 3 + 1], b[i * 3 + 2]])); return out; };
  // hung ornaments: slot, world centre, outward direction, the ornament's settings
  const orns = () => { const out = []; core.tree.slots.forEach((sl, si) => { const o = (C.state.placed || {})[sl.id]; if (!o) return;
    const h = R.slotWorld(si), r = 0.041 * (o.s || 1), c = [h[0], h[1] - r * 1.5, h[2]], d = [c[0] - T[0], 0, c[2] - T[2]], l = Math.hypot(d[0], d[2]) || 1;
    out.push({ si, c, r, out: [d[0] / l, 0, d[2] / l], o }); }); return out; };
  // the one most facing direction dir (unit, xz), between heights y0 and y1, passing test
  const facing = (list, dir, y0, y1, test = () => true) => list.filter((x) => x.c[1] > y0 && x.c[1] < y1 && test(x)).sort((a, b) => (b.out[0] * dir[0] + b.out[2] * dir[2]) - (a.out[0] * dir[0] + a.out[2] * dir[2]))[0];
  const rgb = (h) => { const n = parseInt(String(h || '#000').slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  window.F = { rgb, core, T, lerp, L3, ease, easeIO, orbit, cam, dist, toWorld, bulbs, orns, facing };
`;

import { readFileSync } from 'node:fs';
const PT = 'data:image/jpeg;base64,' + readFileSync(new URL('../media/photoreal.jpg', import.meta.url)).toString('base64');
const spinOff = `C.apply({ room: { spin: false } }); C.sim.theta = 0;`;

export const SHOTS = {
  // the loading screen: the strand of lights winding up the tree, then the fade
  loader: {
    kind: 'loader', dur: 6.2, settle: 4, setup: `document.documentElement.style.background = '#0b0806'; document.body.style.background = '#0b0806';`,
    frame: `(u, t) => { if (t < 0) return;
      const st = [[0, 'Unpacking the boxes'], [0.6, 'Building the room'], [1.3, 'Shaping the branches'], [2.0, 'Stringing the lights'], [2.7, 'Lighting the fire'], [3.4, 'Polishing the ornaments'], [4.0, 'Warming up the room']];
      if (t < 4.4) { let s = st[0][1]; for (const x of st) if (t >= x[0]) s = x[1]; window.__boot.set(6 + 92 * Math.pow(Math.min(1, t / 4.4), 0.85), s); }
      else if (!window.__dn) { window.__dn = 1; window.__boot.done(); } }`,
  },
  // the opening: macro of a branch pulling back to the room, and the greeting
  opening: {
    dur: 7.4, settle: 90,
    setup: `C.apply({ room: { spin: true } });`,
    frame: `(u, t, R, C) => { if (t < 0) return; if (!window.__a) { window.__a = 1; R.camOverride = null; C.flyIn(); } if (t >= 0.45 && !window.__g) { window.__g = 1; window.__ctbGreet(); } }`,
  },
  // the room, the tree turning by the fire, the camera drifting round
  room: {
    dur: 5,
    setup: `C.apply({ room: { spin: true } });`,
    frame: `(u) => { const { cam, orbit, lerp, easeIO, T } = F, e = easeIO(u), tg = [lerp(-0.95, -0.7, e), 1.08, -0.75];
      cam(orbit(tg, lerp(0.5, 0.08, e), lerp(0.1, 0.05, e), lerp(4.3, 3.7, e)), tg, 0.8); }`,
  },
  // macro of the warm bulbs in the needles; the colour changes twice
  bulbs: {
    dur: 4.2,
    setup: `${spinOff} C.apply({ lights: { palette: 'warm', mode: 'steady' } });`,
    frame: `(u, t, R, C) => { const { cam, bulbs, T, L3, dist, ease } = F;
      if (!window.__b) { const d = [0.25, 0, 0.97]; const list = bulbs().filter((b) => b[1] > 1.0 && b[1] < 1.25);
        list.sort((a, b) => ((b[0] - T[0]) * d[0] + (b[2] - T[2]) * d[2]) - ((a[0] - T[0]) * d[0] + (a[2] - T[2]) * d[2]));
        window.__b = list[2] || list[0]; }
      const b = window.__b, e = ease(Math.max(0, u)), out = [0.25, 0, 0.97];
      const eye = [b[0] + out[0] * 0.34 + (e - 0.5) * 0.12, b[1] + 0.05 - e * 0.02, b[2] + out[2] * 0.34];
      const tgt = [b[0] + (e - 0.5) * 0.05, b[1] - 0.01, b[2]];
      cam(eye, tgt, 0.62, { zoom: 6, near: 0.01, dof: { focus: dist(eye, b), range: 0.06, radius: 5 } });
      if (t >= 1.4 && !window.__p1) { window.__p1 = 1; C.set('lights', 'palette', 'multi'); }
      if (t >= 2.8 && !window.__p2) { window.__p2 = 1; C.set('lights', 'palette', 'neon'); } }`,
  },
  // the panel: the lights step, palettes picked one after another
  uilights: {
    dur: 4, ui: true,
    setup: `C.apply({ room: { spin: true }, lights: { palette: 'warm' } }); C.setTab('lights');`,
    frame: `(u, t, R, C) => { R.camOverride = null; if (t < 0) return;
      for (const [at, p] of [[0.7, 'cool'], [1.5, 'multi'], [2.3, 'candy'], [3.1, 'gold']]) if (t >= at && !window['__l' + p]) { window['__l' + p] = 1; C.set('lights', 'palette', p); } }`,
  },
  // macro of a red glass bauble among the needles, the camera easing in
  redball: {
    dur: 4,
    setup: `${spinOff} C.apply({ lights: { palette: 'warm' } });`,
    frame: `(u, t, R, C) => { const { cam, orns, facing, dist, ease, lerp } = F;
      if (!window.__o) window.__o = facing(orns(), [0.3, 0, 0.95], 0.9, 1.5, (x) => F.rgb(x.o.c)[0] > 0.7 && F.rgb(x.o.c)[1] < 0.25 && /bauble|ribbed|quilted/.test(x.o.t) && x.o.f === 'mirror') || facing(orns(), [0.3, 0, 0.95], 0.9, 1.5);
      const o = window.__o, e = ease(Math.max(0, u)), d = lerp(0.42, 0.3, e), side = lerp(-0.12, 0.08, e);
      const eye = [o.c[0] + o.out[0] * d + side * o.out[2], o.c[1] + 0.04, o.c[2] + o.out[2] * d - side * o.out[0]];
      cam(eye, o.c, 0.6, { zoom: 5, near: 0.01, dof: { focus: dist(eye, o.c), range: 0.09, radius: 4 } }); }`,
  },
  // the ornament step: Fill tree, ornaments dropping in
  uiorn: {
    dur: 4.2, ui: true,
    setup: `C.apply({ room: { spin: true } }); C.setTab('ornaments'); C.pickType('bauble'); C.pickColor('red'); C.pickFinish('mirror');`,
    frame: `(u, t, R, C) => { R.camOverride = null; if (t < 0) { C.state.placed = {}; C.apply({}); return; } if (t >= 0.5 && !window.__f) { window.__f = 1; C.fillTree(); } }`,
  },
  // low, looking up the garlands to the turning star
  star: {
    dur: 4.6,
    setup: `C.apply({ room: { spin: true } });`,
    frame: `(u) => { const { cam, T, L3, easeIO } = F, e = easeIO(u);
      const eye = L3([T[0] + 0.55, 0.45, T[2] + 1.75], [T[0] + 0.35, 1.55, T[2] + 1.45], e);
      const tgt = L3([T[0], 1.05, T[2]], [T[0], 2.05, T[2]], e);
      cam(eye, tgt, 0.78); }`,
  },
  // a gold bauble with the fire in its glass
  goldball: {
    dur: 4,
    setup: `${spinOff}`,
    frame: `(u, t, R, C) => { const { cam, orns, facing, dist, ease, lerp } = F;
      if (!window.__o) { const L = orns(); window.__o = facing(L, [-0.55, 0, 0.83], 0.7, 1.4, (x) => { const c = F.rgb(x.o.c); return c[0] > 0.8 && c[1] > 0.55 && c[2] < 0.45 && x.o.f === 'mirror' && /bauble|ribbed|quilted/.test(x.o.t); }) || facing(L, [-0.55, 0, 0.83], 0.7, 1.4); }
      const o = window.__o, e = ease(Math.max(0, u)), d = lerp(0.36, 0.27, e), side = lerp(0.1, -0.06, e);
      const eye = [o.c[0] + o.out[0] * d + side * o.out[2], o.c[1] + 0.03, o.c[2] + o.out[2] * d - side * o.out[0]];
      cam(eye, o.c, 0.6, { zoom: 5, near: 0.01, dof: { focus: dist(eye, o.c), range: 0.08, radius: 4 } }); }`,
  },
  // round the presents under the tree
  presents: {
    dur: 4.6,
    setup: `${spinOff}`,
    frame: `(u) => { const { cam, orbit, T, lerp, easeIO } = F, e = easeIO(u), tg = [T[0], 0.32, T[2]];
      cam(orbit(tg, lerp(1.0, 0.2, e), lerp(0.08, 0.04, e), lerp(1.95, 1.55, e)), [tg[0], 0.24, tg[2]], 0.85); }`,
  },
  // closer on the tree while the lights change colour: frost blue, neon, multicolour
  colours: {
    dur: 4.4,
    setup: `C.apply({ room: { spin: true }, lights: { palette: 'frost' } });`,
    frame: `(u, t, R, C) => { const { cam, T, L3, easeIO } = F, e = easeIO(u);
      cam(L3([T[0] - 0.25, 1.35, T[2] + 1.75], [T[0] - 0.05, 1.3, T[2] + 1.45], e), [T[0], 1.25, T[2]], 0.78);
      if (t >= 1.5 && !window.__c1) { window.__c1 = 1; C.set('lights', 'palette', 'neon'); }
      if (t >= 2.9 && !window.__c2) { window.__c2 = 1; C.set('lights', 'palette', 'multi'); } }`,
  },
  // lights out, macro: baubles and coloured bulbs in the dark
  darkmacro: {
    dur: 3.8,
    setup: `${spinOff} C.apply({ room: { lightsOn: false }, lights: { palette: 'multi' } }); C.sim.roomLight = 0;`,
    frame: `(u, t, R, C) => { const { cam, orns, facing, dist, ease, lerp } = F;
      if (!window.__o) window.__o = facing(orns(), [0.75, 0, 0.66], 1.0, 1.7);
      const o = window.__o, e = ease(Math.max(0, u)), d = 0.55, side = lerp(0.14, -0.1, e);
      const eye = [o.c[0] + o.out[0] * d + side * o.out[2], o.c[1] + 0.06, o.c[2] + o.out[2] * d - side * o.out[0]];
      cam(eye, o.c, 0.62, { zoom: 4, near: 0.01, dof: { focus: dist(eye, o.c), range: 0.12, radius: 4 } }); }`,
  },
  // along the bookshelf: the titled spines, vases, the globe
  shelf: {
    dur: 4.2,
    setup: `${spinOff}`,
    frame: `(u) => { const { cam, L3, easeIO } = F, e = easeIO(u);
      cam(L3([-1.55, 1.4, -0.35], [-0.95, 1.5, -0.45], e), L3([-1.3, 1.25, -1.45], [-1.15, 1.55, -1.45], e), 0.62); }`,
  },
  // the fire, close
  fire: {
    dur: 3.6,
    setup: `${spinOff}`,
    frame: `(u, t, R) => { const { cam, L3, easeIO } = F, e = easeIO(u), f = R.fire;
      cam(L3([f.x + 0.55, 0.62, f.front + 1.55], [f.x + 0.3, 0.55, f.front + 1.15], e), [f.x, f.ob + 0.28, f.front - 0.05], 0.7); }`,
  },
  // the whole room as the lights go out: the fire and the tree carry it
  lightsout: {
    dur: 6.2,
    setup: `C.apply({ room: { spin: true, lightsOn: true }, lights: { palette: 'warm' } }); C.sim.roomLight = 1;`,
    frame: `(u, t, R, C) => { const { cam, orbit, lerp, easeIO } = F, e = easeIO(u), tg = [lerp(-0.8, -0.55, e), 1.05, -0.7];
      cam(orbit(tg, lerp(-0.12, 0.22, e), 0.06, lerp(4.0, 3.5, e)), tg, 0.8);
      if (t >= 1.2 && !window.__lo) { window.__lo = 1; C.toggleLights(); } }`,
  },
  // the photo: the path-traced render (Photoreal) developing in a polaroid, after a camera flash
  photo: {
    kind: 'html', dur: 4.2, settle: 1,
    html: `<!doctype html><html><head><style>
      html,body{margin:0;height:100%;background:#0b0806;overflow:hidden}
      .bg{position:fixed;inset:-40px;background:url(${PT}) center/cover;filter:blur(26px) brightness(.32) saturate(1.2)}
      .flash{position:fixed;inset:0;background:#fff;opacity:0;animation:flash .7s .25s ease-out both}
      @keyframes flash{0%{opacity:0}12%{opacity:.85}100%{opacity:0}}
      .p{position:fixed;left:50%;top:47%;width:1180px;padding:30px 30px 112px;background:#f7f3ea;box-shadow:0 40px 90px rgba(0,0,0,.6),0 6px 18px rgba(0,0,0,.4);
        transform:translate(-50%,-50%) rotate(-2.4deg);animation:drop 1.3s .35s cubic-bezier(.2,.8,.25,1) both}
      @keyframes drop{from{opacity:0;transform:translate(-50%,-44%) rotate(3deg) scale(1.12)}to{opacity:1;transform:translate(-50%,-50%) rotate(-2.4deg) scale(1)}}
      .p img{display:block;width:100%;animation:dev 2.6s .5s ease-out both}
      @keyframes dev{from{filter:brightness(1.9) saturate(0) contrast(.6)}to{filter:none}}
      .cap{position:absolute;left:0;right:0;bottom:30px;text-align:center;font:40px "Segoe Print","Bradley Hand","Comic Sans MS",cursive;color:#3a2f25;animation:fade 1s 1.6s both}
      .tag{position:fixed;left:0;right:0;bottom:46px;text-align:center;font:600 18px Inter,"Segoe UI",sans-serif;letter-spacing:.42em;color:#d4a95a;text-transform:uppercase;animation:fade 1s 1.9s both}
      @keyframes fade{from{opacity:0}to{opacity:1}}
    </style></head><body><div class="bg"></div><div class="p"><img src="${PT}"><div class="cap">Our Fraser Fir &middot; Christmas 2026</div></div>
      <div class="tag">Photoreal &middot; path traced in your browser</div><div class="flash"></div></body></html>`,
  },  // the end card
  title: {
    kind: 'html', dur: 4.8, settle: 1,
    html: `<!doctype html><html><head><style>
      html,body{margin:0;height:100%;background:#0b0806;overflow:hidden}
      body{display:grid;place-items:center;font-family:Inter,"Segoe UI",system-ui,sans-serif;color:#f3e6cc}
      .bg{position:fixed;inset:0;background:radial-gradient(ellipse 70% 60% at 50% 55%,#2a1a0c 0%,#120b06 55%,#070504 100%)}
      .b{position:fixed;border-radius:50%;background:radial-gradient(circle,rgba(255,196,110,.55),rgba(255,170,80,.12) 55%,transparent 70%);filter:blur(2px);animation:drift var(--d) ease-in-out infinite alternate;opacity:var(--o)}
      @keyframes drift{from{transform:translate(0,0) scale(1)}to{transform:translate(var(--x),var(--y)) scale(1.15)}}
      .c{position:relative;text-align:center;animation:rise 1.6s cubic-bezier(.2,.7,.2,1) both}
      @keyframes rise{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
      .eye{font-size:17px;letter-spacing:.55em;color:#d4a95a;text-transform:uppercase;margin-bottom:26px;animation:fade 1.4s .2s both}
      h1{font-family:Didot,"Bodoni 72","Bodoni MT","Playfair Display","Cormorant Garamond","Big Caslon","Book Antiqua","Palatino Linotype",Georgia,serif;font-weight:400;font-size:124px;margin:0;letter-spacing:.01em;
        background:linear-gradient(100deg,#e9d7b0 20%,#fff6dc 45%,#e9c27a 55%,#e9d7b0 80%);background-size:250% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:shine 4.5s 0.6s ease-in-out both}
      @keyframes shine{from{background-position:100% 0}to{background-position:0 0}}
      .ln{width:0;height:1px;margin:30px auto 26px;background:linear-gradient(90deg,transparent,#d4a95a,transparent);animation:line 1.6s .7s cubic-bezier(.2,.7,.2,1) forwards}
      @keyframes line{to{width:340px}}
      .sub{font-size:26px;color:#cdbb98;letter-spacing:.04em;animation:fade 1.4s 1s both}
      .url{margin-top:44px;font-size:21px;letter-spacing:.18em;color:#9c8a6a;animation:fade 1.4s 1.6s both}
      @keyframes fade{from{opacity:0}to{opacity:1}}
    </style></head><body><div class="bg"></div><div id="bk"></div>
      <div class="c"><div class="eye">&#10022; Merry Christmas &#10022;</div><h1>Decorate Your Tree</h1><div class="ln"></div>
      <div class="sub">Pick a tree. Dress it. Turn the lights out.</div><div class="url">christmas-tree-builder.pages.dev</div></div></body></html>`,
    setup: `(() => { let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647); const bk = document.getElementById('bk');
      for (let i = 0; i < 34; i++) { const e = document.createElement('i'), z = 30 + rnd() * 170; e.className = 'b';
        e.style.cssText = 'left:' + (rnd() * 100) + '%;top:' + (rnd() * 100) + '%;width:' + z + 'px;height:' + z + 'px;margin:-' + z / 2 + 'px;--o:' + (0.15 + rnd() * 0.45).toFixed(2) + ';--d:' + (5 + rnd() * 6).toFixed(1) + 's;--x:' + ((rnd() - 0.5) * 120).toFixed(0) + 'px;--y:' + ((rnd() - 0.5) * 80).toFixed(0) + 'px;animation-delay:-' + (rnd() * 5).toFixed(1) + 's';
        bk.appendChild(e); } })()`,
  },
  // ---------- v2: the opening close-up, the room's details, the swoop, Surprise me ----------
  // macro along a branch, warm bulbs drifting past in shallow focus
  treeclose: {
    setup: `${spinOff} C.apply({ lights: { palette: 'warm', mode: 'steady' } });`,
    frame: `(u, t, R, C) => { const { cam, bulbs, T, dist, easeIO } = F;
      if (!window.__b) { const d = [0.2, 0, 0.98]; const list = bulbs().filter((b) => b[1] > 1.15 && b[1] < 1.4);
        list.sort((a, b) => ((b[0] - T[0]) * d[0] + (b[2] - T[2]) * d[2]) - ((a[0] - T[0]) * d[0] + (a[2] - T[2]) * d[2]));
        window.__b = list[1] || list[0]; }
      const b = window.__b, e = easeIO(Math.max(0, u)), out = [0.2, 0, 0.98];
      const eye = [b[0] + out[0] * 0.3 + (0.5 - e) * 0.34, b[1] + 0.09 - e * 0.07, b[2] + out[2] * (0.36 - e * 0.1)];
      const tgt = [b[0] + (0.5 - e) * 0.16, b[1] - 0.02, b[2]];
      cam(eye, tgt, 0.6, { zoom: 6, near: 0.008, dof: { focus: dist(eye, tgt) * 0.96, range: 0.05, radius: 6 } }); }`,
  },
  // along the mantel: stockings, the wreath, candles
  mantel: {
    setup: `${spinOff}`,
    frame: `(u, t, R) => { const { cam, L3, easeIO } = F, e = easeIO(u), m = R.mantel;
      cam(L3([m.x - 0.75, 1.2, m.z + 1.15], [m.x + 0.55, 1.42, m.z + 0.9], e), L3([m.x - 0.3, 1.25, m.z], [m.x + 0.2, 1.42, m.z], e), 0.72); }`,
  },
  // the window: snow falling outside, the lamp's glow
  window: {
    setup: `${spinOff}`,
    frame: `(u, t, R) => { const { cam, L3, easeIO } = F, e = easeIO(u);
      cam(L3([0.35, 1.15, 0.55], [0.8, 1.3, 0.05], e), L3([1.45, 1.1, -1.5], [1.6, 1.35, -1.5], e), 0.72); }`,
  },
  // the reveal: from the branch back to the whole room, "Merry Christmas"
  reveal: {
    settle: 90,
    setup: `C.apply({ room: { spin: true } });`,
    frame: `(u, t, R, C) => { if (t < 0) return; if (!window.__a) { window.__a = 1; R.camOverride = null; C.flyIn(); } if (t >= 0.35 && !window.__g) { window.__g = 1; window.__ctbGreet(); } }`,
  },
  // a fast low orbit round the turning tree
  swoop: {
    setup: `C.apply({ room: { spin: true, spinSpeed: 0.3 } });`,
    frame: `(u) => { const { cam, orbit, T, lerp, easeIO } = F, e = easeIO(u), tg = [T[0], lerp(0.85, 1.15, e), T[2]];
      cam(orbit(tg, lerp(0.95, -0.75, e), lerp(-0.08, 0.1, e), lerp(2.5, 2.15, e)), tg, 0.98); }`,
  },
  // Surprise me, four times, the tree turning; the camera eases in a little
  surprise: {
    ui: true,
    setup: `C.apply({ room: { spin: true, spinSpeed: 0.42 } }); C.setTab('tree');`,
    frame: `(u, t, R, C) => { const { cam, L3, easeIO } = F, e = easeIO(u), b = R.cameraRoom(R.W, R.H);
      const tg = L3(b.tgt, [b.tgt[0] + 0.1, b.tgt[1], b.tgt[2]], e);
      cam(L3(b.eye, L3(b.tgt, b.eye, 0.9), e), tg, b.fov);
      if (t < 0) return;
      for (const at of [0.3, 3.3, 6.3, 9.3]) if (t >= at && !window['__s' + at]) { window['__s' + at] = 1; document.getElementById('btnSurprise').click(); C.apply({ room: { spin: true, spinSpeed: 0.42 } }); } }`,
  },
};
// the cut: [shot, start (s), crossfade into it (s)]; at 120 bpm a bar is 2 s, so the cuts land on bars
// of the music (tools/music.mjs: intro 0-4, verse 4-36, chorus from 36)
export const CUT = [
  ['treeclose', 0, 0], ['redball', 6, 0.6], ['goldball', 10, 0.6], ['presents', 14, 0.6], ['shelf', 18, 0.6], ['mantel', 22, 0.6], ['fire', 26, 0.6], ['window', 30, 0.6],
  ['reveal', 36, 0.3], ['star', 44, 0.25], ['swoop', 48, 0.25], ['colours', 52, 0.25], ['uilights', 56, 0.25], ['uiorn', 60, 0.25], ['surprise', 64, 0.25],
  ['lightsout', 76, 0.4], ['title', 82, 0.8],
];
export const END = 88;
CUT.forEach(([n, at, x], i) => { SHOTS[n].dur = (i + 1 < CUT.length ? CUT[i + 1][1] : END) - at + x; });