// Films the promo video's shots, frame by frame, in local Chrome via the DevTools protocol (Node 22+).
// Usage: node tools/video.mjs <outDir> probe            what the scene looks like (coordinates, DOM)
//        node tools/video.mjs <outDir> film [shot ...]  <outDir>/<shot>/00000.jpg ... at 30 fps
// The page runs on a virtual clock: performance.now, requestAnimationFrame, setTimeout and the CSS
// animations only move when the script steps them (1/30 s a frame), so every frame is rendered at
// full quality however long it takes, and the motion is still exactly 30 fps.
// VIDEO_PAGE: the app (default the dev server, http://127.0.0.1:5173/). VIDEO_W/H: 1920 x 1080.
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const OUT = resolve(process.argv[2] || 'video');
const MODE = process.argv[3] || 'probe';
const ONLY = process.argv.slice(4);
const W = +(process.env.VIDEO_W || 1920), H = +(process.env.VIDEO_H || 1080), FPS = 30;
const PAGE = process.env.VIDEO_PAGE || 'http://127.0.0.1:5173/';
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = 9800 + Math.floor(Math.random() * 150);
const PROFILE = `${OUT}/.profile`;
const proc = spawn(CHROME, ['--headless=new', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--hide-scrollbars',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  ...(process.env.VIDEO_CHROME_ARGS || '').split(' ').filter(Boolean),   // e.g. --use-adapter-luid=0,<luid> for a given GPU
  `--remote-debugging-port=${port}`, `--window-size=${W},${H}`, `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });
const killChrome = () => {
  try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  for (let i = 0; i < 5; i++) { try { rmSync(PROFILE, { recursive: true, force: true }); break; } catch { spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},300)']); } }
};
process.on('exit', killChrome);
process.on('SIGINT', () => process.exit(130));
setTimeout(() => { console.error('timeout'); process.exit(2); }, 60 * 60 * 1000).unref();
let targets;
for (let i = 0; i < 160; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch {} await sleep(250); }
if (!targets) { console.error('Chrome did not start'); process.exit(1); }
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const logs = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split('\n').slice(0, 4).join(' | '));
  if (m.method === 'Runtime.consoleAPICalled' && ['error'].includes(m.params.type)) logs.push(m.params.type + ' ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error('page: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text).split('\n').slice(0, 3).join(' | '));
  return r.result?.result?.value;
};

// the virtual clock, installed before any of the page's scripts run
const CLOCK = `(() => {
  try { localStorage.clear(); } catch {}   // every shot opens on the default design (the last one saved it)
  const realRAF = window.requestAnimationFrame.bind(window), realCancel = window.cancelAnimationFrame.bind(window);
  const realNow = performance.now.bind(performance), realST = window.setTimeout.bind(window), realCT = window.clearTimeout.bind(window);
  const realSI = window.setInterval.bind(window), realCI = window.clearInterval.bind(window);
  const V = window.__vc = { on: false, t: 0, raf: new Map(), timers: new Map(), seq: 1e6, realRAF, realST, realNow };
  performance.now = () => (V.on ? V.t : realNow());
  const dn = Date.now.bind(Date), d0 = dn(); Date.now = () => (V.on ? d0 + V.t : dn());
  window.requestAnimationFrame = (cb) => { if (!V.on) return realRAF(cb); const i = ++V.seq; V.raf.set(i, cb); return i; };
  window.cancelAnimationFrame = (i) => { if (V.raf.has(i)) V.raf.delete(i); else realCancel(i); };
  window.setTimeout = (cb, ms = 0, ...a) => { if (!V.on || typeof cb !== 'function') return realST(cb, ms, ...a); const i = ++V.seq; V.timers.set(i, { at: V.t + Math.max(0, +ms || 0), cb, a }); return i; };
  window.clearTimeout = (i) => { if (V.timers.has(i)) V.timers.delete(i); else realCT(i); };
  window.setInterval = (cb, ms = 0, ...a) => { if (!V.on || typeof cb !== 'function') return realSI(cb, ms, ...a); const i = ++V.seq; V.timers.set(i, { at: V.t + Math.max(1, +ms || 0), cb, a, every: Math.max(1, +ms || 0) }); return i; };
  window.clearInterval = (i) => { if (V.timers.has(i)) V.timers.delete(i); else realCI(i); };
  V.start = () => { if (V.on) return; V.t = realNow(); V.on = true; };
  const anims = () => { for (const a of document.getAnimations()) { if (!a.__vc) { a.__vc = 1; a.pause(); } } };
  // one frame: timers due, CSS animations, then the frame callbacks (the engine draws), then wait for
  // the compositor to show it
  V.step = async (ms) => {
    anims();
    const t1 = V.t + ms;
    for (let guard = 0; guard < 200; guard++) {
      let next = null; for (const [i, x] of V.timers) if (x.at <= t1 && (!next || x.at < next[1].at)) next = [i, x];
      if (!next) break;
      const [i, x] = next; V.t = Math.max(V.t, x.at);
      if (x.every) x.at += x.every; else V.timers.delete(i);
      try { x.cb(...x.a); } catch (e) { console.error(e); }
      await Promise.resolve();
    }
    V.t = t1;
    for (const a of document.getAnimations()) { if (!a.__vc) { a.__vc = 1; a.pause(); } else if (a.playState === 'paused') a.currentTime = (a.currentTime || 0) + ms; }
    const cbs = [...V.raf.values()]; V.raf.clear();
    for (const cb of cbs) { try { cb(V.t); } catch (e) { console.error(e); } }
    await new Promise((r) => realST(r, 0));
    await new Promise((r) => realRAF(() => realRAF(r)));
  };
})();`;

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK });

const shotJpg = async (file, q = 94) => { const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: q }); writeFileSync(file, Buffer.from(r.result.data, 'base64')); };
const step = (n = 1) => js(`(async () => { for (let i = 0; i < ${n}; i++) await window.__vc.step(${1000 / FPS}); return true; })()`);

// the app with no loading screen, settled, the camera ours, the interface hidden (FILM_UI keeps it)
async function openApp(extra = '') {
  await send('Network.setBlockedURLs', { urls: [] });
  await send('Page.navigate', { url: PAGE + '?nointro&noadapt&nothrottle' + extra });
  for (let i = 0; i < 120; i++) { await sleep(500); if (await js(`!!(window.__ctbR3 && window.__ctbR3.ok && window.__ctb)`)) break; }
  await js(`localStorage.clear(); true`);
  await sleep(4000);
  // sharpest live quality: 1.5x supersampling, the 4096 shadow atlas
  await js(`(() => { const R = window.__ctbR3; R.ssaa = 1.5; R.app.scene.lighting.shadowAtlasResolution = 4096; R.resize(R.cssW, R.cssH, R.dpr); return true; })()`);
  await js(`(() => { const s = document.createElement('style'); s.id = 'filmcss'; s.textContent = 'body.film #root > *:not(.scene):not(.greet) { visibility: hidden !important; } body.film .scene > *:not(canvas) { visibility: hidden !important; } body.photo #root > *:not(.scene):not(#polaroid) { visibility: hidden !important; } body.film .greet { left: 0 !important; top: 33vh !important; } body.film .greet-title { font-size: 136px !important; }'; document.head.appendChild(s); return true; })()`);
}

if (MODE === 'probe') {
  await openApp();
  const info = await js(`(() => {
    const R = window.__ctbR3, C = window.__ctb, r = (a) => Array.isArray(a) || (a && a.length) ? [...a].map((v) => +(+v).toFixed(3)) : a;
    const root = document.getElementById('root');
    const tree = (el, d) => d > 3 ? '' : [...el.children].map((c) => '  '.repeat(d) + c.tagName.toLowerCase() + (c.id ? '#' + c.id : '') + (c.className && typeof c.className === 'string' ? '.' + c.className.split(' ').join('.') : '') + '\\n' + tree(c, d + 1)).join('');
    return JSON.stringify({
      r3keys: Object.keys(R).join(' '),
      cam: R.cam, lastCam: R.lastCam && { eye: r(R.lastCam.eye), tgt: r(R.lastCam.tgt) },
      fire: R.fire, topPos: r(R.topPos), topGlowY: R.topGlowY, mantel: R.mantel,
      wr: R.WR || null, slots: C.tree ? C.tree.slots.length : null,
      placed: Object.keys(C.state.placed || {}).length, state: { tree: C.state.tree, lights: C.state.lights, garland: C.state.garland, topper: C.state.topper, base: C.state.base, room: C.state.room },
      ctbkeys: Object.keys(C).join(' '),
      slot0: R.slotWorld ? [0, 50, 100, 150, 200].map((i) => r(R.slotWorld(i))) : null,
      dom: tree(root, 0).slice(0, 2500), body: [...document.body.children].map((c) => c.tagName + '#' + c.id + '.' + c.className).join(' '),
      font: getComputedStyle(document.body).fontFamily, h1: [...document.querySelectorAll('h1,h2,.brand,.title')].slice(0, 4).map((e) => e.className + ':' + getComputedStyle(e).fontFamily),
    }, null, 1);
  })()`);
  writeFileSync(`${OUT}/probe.json`, info); console.log(info.slice(0, 6000));
  await js(`document.body.classList.add('film'); true`); await step(3); await shotJpg(`${OUT}/probe-film.jpg`);
  await js(`document.body.classList.remove('film'); true`); await step(3); await shotJpg(`${OUT}/probe-ui.jpg`);
  console.log(logs.slice(0, 20).join('\n'));
  ws.close(); process.exit(0);
}

// ---------- film ----------
const { SHOTS, PRELUDE, CUT } = await import('./video-shots.mjs');
const PREVIEW = !!process.env.VIDEO_PREVIEW;   // only the first, middle and last frames, to check the framing
const list = ONLY.length ? ONLY : CUT.map((c) => c[0]);
for (const name of list) {
  const S = SHOTS[name]; if (!S) { console.log('no shot', name); continue; }
  const dir = `${OUT}/${name}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  logs.length = 0;
  const t0 = Date.now();
  if (S.kind === 'loader') {
    // the loading screen on its own: the app's script blocked, the progress driven by the shot
    await send('Network.setBlockedURLs', { urls: ['*main.jsx*'] });
    await send('Page.navigate', { url: PAGE + '?boot' });
    await sleep(2500);
    await js(`window.__vc.start(); true`);
  } else if (S.kind === 'html') {
    await send('Page.navigate', { url: 'about:blank' }); await sleep(500);
    await js(`window.__vc.start(); document.open(); document.write(${JSON.stringify(S.html)}); document.close(); true`);
  } else {
    await openApp(S.query || '');
    await js(`(async () => { ${PRELUDE}; return true; })()`);
    await js(`window.__vc.start(); document.body.classList.toggle('film', ${!S.ui}); document.body.classList.toggle('photo', ${S.ui === 'photo'}); true`);
  }
  // setup (in page), then let it settle in virtual time: rebuilds, environment captures, falls
  if (S.setup) await js(`(async () => { const R = window.__ctbR3, C = window.__ctb; ${S.setup}; return true; })()`);
  await js(`window.__shotFn = ${S.frame || '() => {}'}; true`);
  // (the first frame's camera, before settling, so the shadows and captures are of this view)
  await js(`(() => { const R = window.__ctbR3, C = window.__ctb; window.__shotFn(0, -1, R, C); return true; })()`);
  await step(S.settle ?? 60);
  const n = Math.round(S.dur * FPS);
  for (let f = 0; f < n; f++) {
    await js(`(async () => { const R = window.__ctbR3, C = window.__ctb; window.__shotFn(${f / Math.max(1, n - 1)}, ${f / FPS}, R, C); await window.__vc.step(${1000 / FPS}); return true; })()`);
    if (!PREVIEW || f === 0 || f === Math.floor(n / 2) || f === n - 1) await shotJpg(`${dir}/${String(f).padStart(5, '0')}.jpg`);
  }
  if (process.env.VIDEO_EVAL) console.log('   eval:', await js(process.env.VIDEO_EVAL));
  console.log(`${name.padEnd(12)} ${n} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`, logs.length ? '\n   ' + [...new Set(logs)].slice(0, 12).join('\n   ') : '');
}
ws.close(); process.exit(0);