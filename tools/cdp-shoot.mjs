// Screenshot + error check of index.html in local headless Chrome via the DevTools protocol (Node 22+, no npm deps).
// Usage: node tools/cdp-shoot.mjs <outDir> [scenario ...]
// Scenarios: lit dark close closedark bare mobile export macro
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(process.argv[2] || 'shots');
const ONLY = process.argv.slice(3);
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(existsSync);
// CTB_PAGE: another copy of the page, or a URL such as http://127.0.0.1:5173/ (the dev server)
const PAGE = process.env.CTB_PAGE || resolve(root, 'index.html');
const URL = (/^(https?|chrome):/.test(PAGE) ? PAGE : pathToFileURL(PAGE).href) + '?nointro' + (process.env.CTB_ADAPT ? '' : '&noadapt') + (process.env.CTB_QUERY || '');   // CTB_QUERY='&2d' forces the 2D renderer   // CTB_ADAPT=1: let quality step down
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = 9400 + Math.floor(Math.random() * 400);
const proc = spawn(CHROME, ['--headless=new', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--hide-scrollbars', '--allow-file-access-from-files',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',   // the probe tab must not pause the app's tab
  // CTB_CHROME_ARGS: extra switches, e.g. --use-adapter-luid=0x0,0xe031 to run on a given GPU
  ...(process.env.CTB_CHROME_ARGS ? process.env.CTB_CHROME_ARGS.split(' ') : []),
  `--remote-debugging-port=${port}`, '--window-size=1600,900', `--user-data-dir=${OUT}/.profile`, 'about:blank'], { stdio: 'ignore' });
// Chrome starts many child processes; on Windows killing the parent alone leaves them running
// (and its profile goes too: each run left 50 to 100 MB of caches, which once filled the disk)
const killChrome = () => {
  try { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); else proc.kill(); } catch {}
  // (CTB_KEEP_PROFILE=1 keeps it, e.g. to time a second visit with the browser's caches warm)
  if (!process.env.CTB_KEEP_PROFILE) for (let i = 0; i < 5; i++) { try { rmSync(`${OUT}/.profile`, { recursive: true, force: true }); break; } catch { spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},300)']); } }
};
process.on('exit', killChrome);
setTimeout(() => { console.error('timeout'); process.exit(2); }, 10 * 60 * 1000).unref();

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
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(m.params.type + ' ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 400));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description; };
// load the page with its loading screen (no ?nointro) and wait until it says it is ready
async function bootLoad(shots) {
  const t0 = Date.now(), seen = [];
  const prof = !!process.env.CTB_BOOT_PROFILE;
  if (prof) { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 2000 }); await send('Profiler.start'); }
  await send('Page.navigate', { url: URL.replace('?nointro', '?boot') });
  let ready = null, shot1 = false, shot2 = false;
  while (Date.now() - t0 < 120000) {
    await sleep(250);
    const s = await js(`JSON.stringify(window.__boot ? { pct: (document.getElementById('bootPct') || {}).textContent, stage: (document.getElementById('bootStage') || {}).textContent, ready: window.__boot.tReady ? Math.round(window.__boot.tReady) : 0 } : null)`);
    if (!s || s === 'null' || !s.startsWith('{')) continue;
    const o = JSON.parse(s), t = ((Date.now() - t0) / 1000).toFixed(1);
    if (!seen.length || seen[seen.length - 1].stage !== o.stage) seen.push({ t, stage: o.stage, pct: o.pct });
    if (shots && !shot1 && Date.now() - t0 > 1200) { shot1 = true; await shot('boot-1'); }
    if (shots && !shot2 && +o.pct >= 70) { shot2 = true; await shot('boot-2'); }
    if (o.ready) { ready = o.ready; break; }
  }
  if (prof) { const p = profileTop((await send('Profiler.stop')).result.profile, 30, 12); logs.push('boot profile, total:\n      ' + p.total.join('\n      ') + '\n   self:\n      ' + p.self.join('\n      ')); }
  logs.push('loading stages: ' + seen.map((x) => `${x.t}s ${x.pct}% ${x.stage}`).join(' | '));
  logs.push(`ready after ${ready ? (ready / 1000).toFixed(1) + ' s (page clock)' : 'NOT READY within 120 s'}`);
  if (process.env.CTB_LOADLOG) logs.push('loads [name, start, done]: ' + await js(`JSON.stringify((window.__ctbR3 && window.__ctbR3.loadLog || []).map(([n, a, b]) => n + ' ' + (a / 1000).toFixed(1) + '-' + (b / 1000).toFixed(1)))`));
  logs.push('page clock: ' + await js(`(() => { const n = performance.getEntriesByType('navigation')[0] || {}, r = (v) => (v / 1000).toFixed(1);
    return ['html ' + r(n.responseEnd), 'parsed ' + r(n.domInteractive), ...performance.getEntriesByType('mark').filter((m) => m.name.startsWith('boot:')).map((m) => m.name.slice(5) + ' ' + r(m.startTime))].join(', '); })()`));
  await sleep(1400);
  if (shots) await shot('boot-fade');
}
// a CPU profile summarised by function: inclusive time (once per stack) and self time, in seconds
function profileTop({ nodes, samples, timeDeltas }, nTotal, nSelf) {
  const byId = new Map(nodes.map((n) => [n.id, n])), self = new Map();
  samples.forEach((s, i) => self.set(s, (self.get(s) || 0) + (timeDeltas[i] || 0)));
  const key = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/').split('?')[0]}:${n.callFrame.lineNumber + 1}`;
  const skip = /^\((idle|program|root|garbage collector)\)/;
  const tot = new Map(), selfK = new Map();
  for (const n of nodes) { const k = key(n); if (!skip.test(k)) selfK.set(k, (selfK.get(k) || 0) + (self.get(n.id) || 0)); }
  const walk = (n, stack) => {
    const k = key(n), inner = new Set(stack).add(k);
    let t = self.get(n.id) || 0;
    for (const c of n.children || []) t += walk(byId.get(c), inner);
    if (!skip.test(k) && !stack.has(k)) tot.set(k, (tot.get(k) || 0) + t);
    return t;
  };
  walk(byId.get(nodes[0].id), new Set());
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / 1e6).toFixed(2)}s ${k}`);
  return { total: top(tot, nTotal), self: top(selfK, nSelf) };
}
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 90 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };

await send('Page.enable'); await send('Runtime.enable');
// a headless page never has focus, and the app draws at 20 fps without it: pretend it has
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
const load = async (w, h, mobile, extra = '') => {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
  await send('Page.navigate', { url: URL + extra });
  await sleep(1500);
  await js('localStorage.clear(); true');
  await send('Page.navigate', { url: URL + extra });
  await sleep(6500);
};
const S = {
  lit: async () => {},
  dark: async () => { await js(`window.__ctb.apply({ room: { lightsOn: false } }); window.__ctb.sim.roomLight = 0; true`); await sleep(2500); },
  close: async () => { await js(`document.getElementById('btnCollapse').click(); for (let i = 0; i < 6; i++) document.getElementById('btnZoomIn').click(); true`); await sleep(3500); },
  closedark: async () => { await js(`window.__ctb.apply({ room: { lightsOn: false } }); window.__ctb.sim.roomLight = 0; document.getElementById('btnCollapse').click(); for (let i = 0; i < 6; i++) document.getElementById('btnZoomIn').click(); true`); await sleep(3500); },
  macro: async () => { await js(`document.getElementById('btnCollapse').click(); for (let i = 0; i < 14; i++) document.getElementById('btnZoomIn').click(); true`); await sleep(4000); },
  bare: async () => { await js(`window.__ctb.state.placed = {}; window.__ctb.apply({ garland: { type: 'none' }, topper: { type: 'none' }, base: { type: 'stand', presents: 0 } }); true`); await sleep(2500); },
  // close-up of the fireplace (the zoom focus moved onto the fire), room lit and lights out
  fire: async () => {
    await js(`document.getElementById('btnCollapse').click(); for (let i = 0; i < 5; i++) document.getElementById('btnZoomIn').click(); true`); await sleep(300);
    await js(`const R = window.__ctbR3; R.focusGoal = [R.fire.x, R.fire.ob + 0.3, R.fire.front + 0.05]; true`); await sleep(3500);
  },
  firedark: async () => {
    await js(`window.__ctb.apply({ room: { lightsOn: false } }); window.__ctb.sim.roomLight = 0; document.getElementById('btnCollapse').click(); for (let i = 0; i < 5; i++) document.getElementById('btnZoomIn').click(); true`); await sleep(300);
    await js(`const R = window.__ctbR3; R.focusGoal = [R.fire.x, R.fire.ob + 0.3, R.fire.front + 0.05]; true`); await sleep(3500);
  },
  // close-ups of the topper, and of the mantel (stockings, wreath, clock) and the oil lamp
  star: async () => {
    await js(`document.getElementById('btnCollapse').click(); for (let i = 0; i < 7; i++) document.getElementById('btnZoomIn').click(); true`); await sleep(300);
    await js(`const R = window.__ctbR3; R.focusGoal = [R.topPos[0], R.topGlowY, R.topPos[2] + 0.05]; true`); await sleep(3500);
  },
  mantel: async () => {
    await js(`document.getElementById('btnCollapse').click(); for (let i = 0; i < 4; i++) document.getElementById('btnZoomIn').click(); true`); await sleep(300);
    await js(`const R = window.__ctbR3; R.focusGoal = [R.mantel.x, R.mantel.y + 0.2, R.mantel.z + 0.2]; true`); await sleep(3500);
  },
  // close-up of the bookcase beside the chimney: the spines, a stack, vases, a globe (not in the default run)
  shelf: async () => {
    await js(`document.getElementById('btnCollapse').click(); for (let i = 0; i < 5; i++) document.getElementById('btnZoomIn').click(); true`); await sleep(300);
    await js(`const R = window.__ctbR3; R.focusGoal = [-1.23, 1.55, -1.45]; true`); await sleep(3500);
  },
  lamp: async () => {
    await js(`document.getElementById('btnCollapse').click(); for (let i = 0; i < 4; i++) document.getElementById('btnZoomIn').click(); true`); await sleep(300);
    await js(`const R = window.__ctbR3; R.focusGoal = [1.2, 0.9, -1.25]; true`); await sleep(3500);
  },
  // close-up while the tree is turning fast: the sprays should lean back against the motion
  spin: async () => {
    await js(`document.getElementById('btnCollapse').click(); for (let i = 0; i < 6; i++) document.getElementById('btnZoomIn').click(); true`); await sleep(3500);
    await js(`(() => { let i = 0; const id = setInterval(() => { window.__ctb.sim.theta += 0.12; if (++i > 16) clearInterval(id); }, 30); return true; })()`);
    await sleep(420);
  },
  // zoom with the mouse wheel toward a point on the tree (right of centre, two thirds up)
  wheel: async () => {
    await js(`document.getElementById('btnCollapse').click(); true`); await sleep(600);
    for (let i = 0; i < 22; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 900, y: 420, deltaX: 0, deltaY: -120 }); await sleep(60); }
    await sleep(3500);
  },
  // every rebuild path: garlands, bulbs, toppers, bases, wraps, tree styles and heights, themes
  edit: async () => {
    const steps = [
      { garland: { type: 'tinsel', color: 'gold' } }, { garland: { type: 'ribbon', color: 'red' } }, { garland: { type: 'beads', color: 'rainbow' } },
      { lights: { bulb: 'c9', palette: 'multi' } }, { lights: { bulb: 'fairy', palette: 'rainbow', mode: 'chase' } }, { lights: { bulb: 'mini', palette: 'warm', mode: 'twinkle', count: 300 } },
      { topper: { type: 'north' } }, { topper: { type: 'angel' } }, { topper: { type: 'bow' } }, { topper: { type: 'snowflake' } },
      { base: { type: 'skirt', color: 'green' } }, { base: { type: 'basket' } }, { base: { type: 'bucket' } }, { base: { type: 'collar', wrap: 'bright', presents: 9 } },
      { tree: { style: 'spruce' } }, { tree: { style: 'flocked', height: '6' } }, { tree: { style: 'pink', height: '9' } },
      { tree: { style: 'fir', height: '7.5' }, lights: { count: 800 }, topper: { type: 'star' }, base: { type: 'burlap', wrap: 'kraft', presents: 5 } },
    ];
    for (const s of steps) { await js(`window.__ctb.apply(${JSON.stringify(s)}); true`); await sleep(700); }
    for (const th of ['jewel', 'frost', 'candy', 'rainbow', 'festive']) { await js(`window.__ctb.apply({}, '${th}'); true`); await sleep(700); }
    await sleep(1500);
  },
  // the ornament step (rendered tiles, finishes) with one ornament selected: toolbar and label over it
  ornpanel: async () => {
    await js(`window.__ctb.setTab('ornaments'); true`); await sleep(3000);
    await js(`window.__ctb.selectNear(1010, 470); true`); await sleep(1500);
  },
  // the shaped section, a teardrop picked in gold glitter
  ornshaped: async () => {
    await js(`window.__ctb.setTab('ornaments'); window.__ctb.pickType('teardrop'); window.__ctb.pickColor('gold'); window.__ctb.pickFinish('glitter'); true`); await sleep(3500);
  },
  // Fill tree from bare: ornaments dropping in from the top, caught mid-fall
  fill: async () => {
    await js(`window.__ctb.state.placed = {}; window.__ctb.apply({}); window.__ctb.setTab('ornaments'); window.__ctb.pickType('quilted'); window.__ctb.pickColor('champagne'); true`); await sleep(1800);
    await js(`window.__ctb.fillTree(); true`); await sleep(700);
  },
  // the opening shot: macro of a branch, then the pull-back to the room
  flyin: async () => {
    await js(`document.getElementById('btnCollapse').click(); window.__ctb.flyIn(); true`); await sleep(500); await shot('flyin-0');
    await sleep(2700); await shot('flyin-1'); await sleep(1700); await shot('flyin-2'); await sleep(2600);
  },
  // the path-traced photo (WebGPU): CTB_PT_SAMPLES samples (default 48) at 960 x 540
  pathtrace: async () => {
    const t0 = Date.now();
    await js(`window.__ctbR3.ptDebug = ${process.env.CTB_PT_DBG || '{}'}; true`);   // e.g. {"noNeedles":true,"bounces":3}
    if (process.env.CTB_PT_DARK) { await js(`window.__ctb.apply({ room: { lightsOn: false } }); window.__ctb.sim.roomLight = 0; true`); await sleep(2500); }
    await js(`document.getElementById('btnSnap').click(); true`); await sleep(800);   // as a user does: the photo first
    // A second window animating a canvas stands in for the user's other tabs: its frame gaps show
    // whether the render freezes the rest of the browser, not just the app's page.
    let other = null;
    try {
      const t = (await send('Target.createTarget', { url: 'about:blank', newWindow: true, background: true })).result.targetId;
      const info = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.id === t);
      const ws2 = new WebSocket(info.webSocketDebuggerUrl); await new Promise((r) => ws2.addEventListener('open', r));
      let id2 = 0; const pend2 = new Map();
      ws2.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend2.has(m.id)) { pend2.get(m.id)(m); pend2.delete(m.id); } });
      const js2 = (expression) => new Promise((r) => { const i = ++id2; pend2.set(i, (m) => r(m.result?.result?.value)); ws2.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); });
      await js2(`(() => { document.body.innerHTML = '<canvas id=c width=480 height=270></canvas>'; const g = document.getElementById('c').getContext('2d'), P = window.P = { gaps: [] };
        let last = performance.now(), x = 0; const f = (t) => { P.gaps.push(t - last); last = t; g.fillStyle = '#123'; g.fillRect(0, 0, 480, 270); g.fillStyle = '#fc0'; g.fillRect((x += 6) % 480, 110, 50, 50); if (!P.stop) requestAnimationFrame(f); }; requestAnimationFrame(f); return true; })()`);
      other = { js2, close: () => { ws2.close(); send('Target.closeTarget', { targetId: t }); } };
    } catch (e) { logs.push('   (no second window for the probe: ' + e.message + ')'); }
    // responsiveness probe: main-thread long tasks, and gaps between display frames (a GPU kept
    // busy for seconds stalls the browser's compositor, which shows up as long frame gaps)
    await js(`(() => { const P = window.__ctbProbe = { longMax: 0, longSum: 0, longN: 0, gaps: [] };
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { P.longN++; P.longSum += e.duration; P.longMax = Math.max(P.longMax, e.duration); } }).observe({ entryTypes: ['longtask'] }); } catch (e) { /* no long tasks API */ }
      let last = performance.now(); const f = (t) => { P.gaps.push(t - last); last = t; if (!P.stop) requestAnimationFrame(f); }; requestAnimationFrame(f); return true; })()`);
    if (process.env.CTB_PT_SHOT) setTimeout(() => shot('pathtrace-progress'), +process.env.CTB_PT_SHOT * 1000);   // the frame mid-render
    // gives up after CTB_PT_LIMIT seconds (default 420), reporting the stage it was stuck in
    const limit = (+process.env.CTB_PT_LIMIT || 420) * 1000;
    // CTB_PT_SAMPLES=0: the app's own default (a time budget, full photo size)
    const ptOpts = +process.env.CTB_PT_SAMPLES === 0 && process.env.CTB_PT_SAMPLES !== undefined ? '{}' : `{ samples: ${+process.env.CTB_PT_SAMPLES || 48}, w: ${+process.env.CTB_PT_W || 960}, h: ${+process.env.CTB_PT_H || 540} }`;
    // CTB_PT_PROFILE=1: a CPU profile of the page during the render, summarised by function
    if (process.env.CTB_PT_PROFILE) { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 2000 }); await send('Profiler.start'); }
    const d = await js(`(() => { const C = window.__ctb; let stuck = '';
      const run = C.photoreal(${ptOpts}).then((u) => u || 'null');
      ${process.env.CTB_PT_STOP ? `setTimeout(() => C.finishPhotoreal(), ${+process.env.CTB_PT_STOP * 1000});` : ''}   // presses "Finish now"
      const lim = new Promise((r) => setTimeout(() => { stuck = 'timed out at: ' + JSON.stringify(C.ui.pt && { stage: C.ui.pt.stage, samples: C.ui.pt.samples, max: C.ui.pt.max }); r(stuck); }, ${limit}));
      return Promise.race([run, lim]); })()`);
    if (process.env.CTB_PT_PROFILE) {
      const p = profileTop((await send('Profiler.stop')).result.profile, 28, 15);
      logs.push('   profile, total time:\n      ' + p.total.join('\n      '));
      logs.push('   profile, self time:\n      ' + p.self.join('\n      '));
    }
    if (typeof d === 'string' && d.startsWith('data:')) writeFileSync(`${OUT}/pathtrace-photo.jpg`, Buffer.from(d.split(',')[1], 'base64'));
    else logs.push('pathtrace failed: ' + String(d).slice(0, 300));
    await sleep(1500);                                     // the frame shows the finished photo
    logs.push(`pathtrace ${((Date.now() - t0) / 1000).toFixed(1)} s, ` + await js(`JSON.stringify(window.__ctbR3.ptStats)`));
    logs.push('   responsiveness: ' + await js(`(() => { const P = window.__ctbProbe; P.stop = true; const g = P.gaps.slice(1).sort((a, b) => a - b), q = (k) => Math.round(g[Math.min(g.length - 1, Math.floor(k * g.length))] || 0);
      return JSON.stringify({ longestTaskMs: Math.round(P.longMax), longTasks: P.longN, longTaskS: +(P.longSum / 1000).toFixed(1), frames: g.length, gapP50: q(0.5), gapP95: q(0.95), gapMax: q(1), gapsOver250ms: g.filter((v) => v > 250).length, gapsOver1s: g.filter((v) => v > 1000).length }); })()`));
    if (other) {
      logs.push('   other window: ' + await other.js2(`(() => { const P = window.P; P.stop = true; const g = P.gaps.slice(1).sort((a, b) => a - b), q = (k) => Math.round(g[Math.min(g.length - 1, Math.floor(k * g.length))] || 0);
        return JSON.stringify({ frames: g.length, gapP50: q(0.5), gapP95: q(0.95), gapP99: q(0.99), gapMax: q(1), gapsOver100ms: g.filter((v) => v > 100).length, gapsOver250ms: g.filter((v) => v > 250).length, gapsOver1s: g.filter((v) => v > 1000).length }); })()`));
      other.close();
    }
  },
  // copy, move and delete on a selected ornament
  ornedit: async () => {
    await js(`window.__ctb.setTab('ornaments'); window.__ctb.selectNear(1010, 470); window.__ctb.copySel(); window.__ctb.copySel(); window.__ctb.pickFinish('frosted'); window.__ctb.pickColor('navy'); true`); await sleep(2500);
  },
  // lights out, Chase: the bulb glow on the needles should run with the bulbs (two moments)
  chase: async () => {
    await js(`window.__ctb.apply({ room: { lightsOn: false }, lights: { mode: 'cascade', speed: 0.6 } }); window.__ctb.sim.roomLight = 0; document.getElementById('btnCollapse').click(); for (let i = 0; i < 4; i++) document.getElementById('btnZoomIn').click(); true`);
    await sleep(3500); await shot('chase-0'); await sleep(900);
  },
  mobile: null,
  // how smooth browsing is: each panel action as the UI does it, then the longest frame gap and
  // the frames over 100 ms in the 1.5 s after it (not part of the default run)
  // the loading screen as a visitor sees it: screenshots on the way, the stages it showed and the
  // time until it was ready (CTB_ADAPT=1 for a visitor's adaptive quality)
  boot: async () => { await bootLoad(true); await sleep(1600); await shot('boot-greet'); await sleep(5000); await shot('boot-after'); },
  smooth: async () => {
    // CTB_SMOOTH_BOOT=1: through the loading screen first, as a visitor gets it
    if (process.env.CTB_SMOOTH_BOOT) await bootLoad(false); else await sleep(3000);
    await js(`(() => { const P = window.__sm = { gaps: [] }; let last = performance.now(); const f = (t) => { P.gaps.push([t, t - last]); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f); return true; })()`);
    const steps = [
      ['tab tree', `C.setTab('tree')`], ['tree spruce', `C.set('tree', 'style', 'spruce')`], ['tree flocked', `C.set('tree', 'style', 'flocked')`], ['tree fir', `C.set('tree', 'style', 'fir')`], ['height 9 ft', `C.set('tree', 'height', '9')`], ['height 7.5 ft', `C.set('tree', 'height', '7.5')`],
      ['tab lights', `C.setTab('lights')`], ['lights multi', `C.set('lights', 'palette', 'multi')`], ['lights twinkle', `C.set('lights', 'mode', 'twinkle')`], ['bulbs c9', `C.set('lights', 'bulb', 'c9')`], ['lights spiral', `C.set('lights', 'layout', 'spiral')`], ['lights warm', `C.set('lights', 'palette', 'warm')`],
      ['tab ornaments', `C.setTab('ornaments')`], ['orn shaped', `C.pickType('bell')`], ['orn glitter', `C.pickFinish('glitter')`], ['orn navy', `C.pickColor('navy')`], ['hang one', `C.hangAt(C.state && Object.keys(C.state.placed || {}).length ? 5 : 5)`], ['fill tree', `C.fillTree()`],
      ['tab garland', `C.setTab('garland')`], ['garland tinsel', `C.set('garland', 'type', 'tinsel')`], ['garland ribbon', `C.set('garland', 'type', 'ribbon')`],
      ['tab topper', `C.setTab('topper')`], ['topper angel', `C.set('topper', 'type', 'angel')`], ['topper bow', `C.set('topper', 'type', 'bow')`],
      ['tab base', `C.setTab('base')`], ['base basket', `C.set('base', 'type', 'basket')`], ['base skirt', `C.set('base', 'type', 'skirt')`],
      ['tab room', `C.setTab('room')`], ['lights out', `C.toggleLights()`], ['lights on', `C.toggleLights()`], ['surprise me', `C.surprise()`],
    ];
    // CTB_PROFILE=1: also the functions that took the time after each action
    const prof = !!process.env.CTB_PROFILE;
    if (prof) { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 1000 }); }
    for (const [label, code] of (process.env.CTB_STEPS ? steps.filter((s) => process.env.CTB_STEPS.split(',').includes(s[0])) : steps)) {
      if (prof) await send('Profiler.start');
      const r0 = await js(`(() => { const C = window.__ctb, t = performance.now(); ${code}; return JSON.stringify([t, performance.now() - t]); })()`);
      const [t, syncMs] = JSON.parse(r0);
      await sleep(1500);
      const r = await js(`(() => { const g = window.__sm.gaps.filter(([at]) => at >= ${t}).map((x) => x[1]); return JSON.stringify({ worst: Math.round(Math.max(0, ...g)), over100: g.filter((v) => v > 100).length }); })()`);
      const o = JSON.parse(r);
      logs.push(`${label.padEnd(15)} sync ${String(Math.round(syncMs)).padStart(4)} ms, worst frame ${String(o.worst).padStart(4)} ms, frames over 100 ms: ${o.over100}`);
      if (prof) logs.push('      ' + profileTop((await send('Profiler.stop')).result.profile, 14, 0).total.filter((l) => !/ (tick|update|render|frame|(anon)) /.test(l) || /pc-|store|runtime|ui\//.test(l)).slice(0, 9).join('\n      '));
    }
  },
  // where the live view's frame time goes: frame rate and engine CPU time with features switched off
  // one at a time (not part of the default run)
  perf: async () => {
    await sleep(4000);
    const R = 'window.__ctbR3', CF = `${R}.cf`;
    const needles = (on) => `${R}.app.root.findComponents('render').forEach((r) => { if (r.entity.name === 'needles') r.enabled = ${on}; })`;
    const runs = [
      ['full', '', ''],
      ['msaa 1', `${CF}.rendering.samples = 1; ${CF}.update()`, `${CF}.rendering.samples = 4; ${CF}.update()`],
      ['no ssao', `${CF}.ssao.type = 'none'; ${CF}.update()`, `${CF}.ssao.type = 'lighting'; ${CF}.update()`],
      ['scale 0.75', `${CF}.rendering.renderTargetScale = 0.75; ${CF}.update()`, `${CF}.rendering.renderTargetScale = 1; ${CF}.update()`],
      ['no needles', needles(false), needles(true)],
      ['lowest tier', `${CF}.rendering.samples = 1; ${CF}.ssao.type = 'none'; ${CF}.rendering.renderTargetScale = 0.8; ${CF}.update()`, `${CF}.rendering.samples = 4; ${CF}.ssao.type = 'lighting'; ${CF}.rendering.renderTargetScale = 1; ${CF}.update()`],
      ['lowest, no needles', `${needles(false)}; ${CF}.rendering.samples = 1; ${CF}.ssao.type = 'none'; ${CF}.rendering.renderTargetScale = 0.8; ${CF}.update()`, `${needles(true)}; ${CF}.rendering.samples = 4; ${CF}.ssao.type = 'lighting'; ${CF}.rendering.renderTargetScale = 1; ${CF}.update()`],
    ];
    for (const [label, setup, undo] of (process.env.CTB_PERF ? runs.filter((r) => process.env.CTB_PERF.split(',').includes(r[0])) : runs)) {
      if (setup) await js(`(() => { ${setup}; return true; })()`);
      await sleep(1500);
      const r = await js(`new Promise((res) => { const g = [], st = ${R}.app.stats, n0 = (${R}.pace && ${R}.pace.n) || 0; let last = performance.now(), up = 0, rn = 0, n = 0, tris = 0, dc = 0; const t0 = last;
        const f = (t) => { g.push(t - last); last = t; up += st.frame.updateTime || 0; rn += st.frame.renderTime || 0; tris += st.frame.triangles || 0; dc += (st.drawCalls && st.drawCalls.total) || 0; n++;
          if (t - t0 < 4000) requestAnimationFrame(f); else { g.shift(); const s = [...g].sort((a, b) => a - b), drawn = ((${R}.pace && ${R}.pace.n) || 0) - n0; res(JSON.stringify({ drawnFps: +(drawn * 1000 / (t - t0)).toFixed(1), tickFps: +(1000 * g.length / g.reduce((a, b) => a + b, 0)).toFixed(1), tickP95: Math.round(s[Math.floor(s.length * 0.95)]), cpuUpdateMs: +(up / n).toFixed(1), cpuRenderMs: +(rn / n).toFixed(1), draws: Math.round(dc / n) })); } };
        requestAnimationFrame(f); })`);
      logs.push(`${label.padEnd(19)} ${r}`);
      if (undo) await js(`(() => { ${undo}; return true; })()`);
    }
  },
  export: async () => { const d = await js(`window.__ctb.renderToDataURL(1920, 1080)`); if (typeof d === 'string' && d.startsWith('data:')) writeFileSync(`${OUT}/export-1920x1080.jpg`, Buffer.from(d.split(',')[1], 'base64')); else logs.push('export failed: ' + String(d).slice(0, 200)); },
};
const list = ONLY.length ? ONLY : Object.keys(S).filter((k) => !['perf', 'smooth', 'boot', 'shelf'].includes(k));
for (const name of list) {
  logs.length = 0;
  // (boot, and smooth through the loading screen, load the page themselves: a first visit)
  if (name === 'boot' || (name === 'smooth' && process.env.CTB_SMOOTH_BOOT)) await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  else if (name === 'mobile') await load(390, 844, true); else await load(1600, 900, false);
  if (S[name]) await S[name]();
  await shot(name);
  const info = await js(`JSON.stringify({ mode: window.__ctbMode, fps: window.__ctbFps && +window.__ctbFps.toFixed(1), gpu: (() => { try { const gl = document.createElement('canvas').getContext('webgl2'); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; } catch (e) { return 'n/a'; } })(), orn: document.getElementById('stOrn').textContent, q: window.__ctbR3 && window.__ctbR3.q && window.__ctbR3.q.level })`);
  console.log(name.padEnd(10), info, logs.length ? `\n   ${[...new Set(logs)].slice(0, 60).join('\n   ')}` : '');
  if (process.env.CTB_EVAL) console.log('   eval:', await js(process.env.CTB_EVAL));
}
ws.close(); process.exit(0);
