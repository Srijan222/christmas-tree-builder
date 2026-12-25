// Screenshots of the app on phones and tablets (touch, mobile viewport, DPR 2) via the DevTools protocol.
// Usage: node tools/mobile-shoot.mjs <outDir> [device ...]   devices: phone, android, landscape, tablet
// MOBILE_PAGE: the app (default the dev server). Per device: loader, greeting, room, each panel step,
// the panel collapsed, lights out; and the console errors.
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
const OUT = resolve(process.argv[2] || 'mobile-shots');
const PAGE = process.env.MOBILE_PAGE || 'http://127.0.0.1:5173/';
const DEVICES = {
  phone: { w: 390, h: 844, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
  android: { w: 360, h: 780, ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36' },
  landscape: { w: 844, h: 390, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
  wide: { w: 932, h: 430, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
  tablet: { w: 820, h: 1180, ua: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
};
const ONLY = process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(DEVICES);
const STEPS = (process.env.MOBILE_STEPS || 'loader,greet,room,tree,lights,ornaments,garland,topper,base,room-tab,collapsed,pinch,dark').split(',');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = 9300 + Math.floor(Math.random() * 90);
const PROFILE = `${OUT}/.profile`;
const proc = spawn(CHROME, ['--headless=new', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--hide-scrollbars',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  ...(process.env.MOBILE_CHROME_ARGS || '').split(' ').filter(Boolean),
  `--remote-debugging-port=${port}`, '--window-size=900,1200', `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => {
  try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  for (let i = 0; i < 5; i++) { try { rmSync(PROFILE, { recursive: true, force: true }); break; } catch { spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},300)']); } }
});
setTimeout(() => { console.error('timeout'); process.exit(2); }, 20 * 60 * 1000).unref();
let targets;
for (let i = 0; i < 160; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch {} await sleep(250); }
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const logs = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split('\n').slice(0, 3).join(' | '));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push('error ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description; };
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
// what overflows the screen: elements wider or taller than the viewport, or poking out of it
const overflow = `JSON.stringify((() => { const W = innerWidth, H = innerHeight, out = [];
  for (const e of document.querySelectorAll('#root *, #boot *')) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) continue;
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
    if ((r.right > W + 1 || r.left < -1) && !e.closest('.greet-burst') && s.position !== 'absolute') out.push((e.id ? '#' + e.id : e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : e.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right)); }
  return { W, H, scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight, out: [...new Set(out)].slice(0, 12) }; })())`;
for (const dev of ONLY) {
  const D = DEVICES[dev]; logs.length = 0;
  await send('Emulation.setDeviceMetricsOverride', { width: D.w, height: D.h, deviceScaleFactor: 2, mobile: true, screenOrientation: D.w > D.h ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setUserAgentOverride', { userAgent: D.ua, platform: dev === 'android' ? 'Linux armv8l' : 'iPhone' });
  if (STEPS.includes('loader')) {
    // the loading screen on its own (the app's script blocked), at 60%
    await send('Network.setBlockedURLs', { urls: ['*main.jsx*'] });
    await send('Page.navigate', { url: PAGE + '?boot' }); await sleep(2000);
    await js(`window.__boot.set(62, 'Lighting the fire'); true`); await sleep(2200);
    await shot(`${dev}-loader`); console.log(dev, 'loader', await js(overflow));
    await send('Network.setBlockedURLs', { urls: [] });
  }
  await send('Page.navigate', { url: PAGE + '?nointro' }); await sleep(1500); await js(`localStorage.clear(); true`);
  await send('Page.navigate', { url: PAGE + '?nointro' });
  for (let i = 0; i < 120; i++) { await sleep(500); if (await js(`!!(window.__ctbR3 && window.__ctbR3.ok && window.__ctb) || window.__ctbMode === '2d'`)) break; }
  await sleep(5000);
  console.log(dev, 'mode', await js(`JSON.stringify({ mode: window.__ctbMode, fps: window.__ctbFps && +window.__ctbFps.toFixed(1), gpu: window.__ctbR3 && window.__ctbR3.device && window.__ctbR3.device.unmaskedRenderer, q: window.__ctbR3 && window.__ctbR3.q && window.__ctbR3.q.level, dpr: devicePixelRatio, canvas: (() => { const c = document.querySelector('canvas'); return c && [c.width, c.height]; })() })`));
  if (STEPS.includes('greet')) { await js(`window.__ctbGreet && window.__ctbGreet(); true`); await sleep(2600); await shot(`${dev}-greet`); console.log(dev, 'greet', await js(overflow)); await sleep(4200); }
  if (STEPS.includes('room')) { await shot(`${dev}-room`); console.log(dev, 'room', await js(overflow)); }
  for (const tab of ['tree', 'lights', 'ornaments', 'garland', 'topper', 'base', 'room-tab']) {
    if (!STEPS.includes(tab)) continue;
    await js(`window.__ctb.setTab('${tab === 'room-tab' ? 'room' : tab}'); true`); await sleep(1600);
    await shot(`${dev}-${tab}`); console.log(dev, tab, await js(overflow));
  }
  if (STEPS.includes('collapsed')) { await js(`(document.getElementById('btnCollapse') || {}).click && document.getElementById('btnCollapse').click(); true`); await sleep(1500); await shot(`${dev}-collapsed`); console.log(dev, 'collapsed', await js(overflow)); await js(`(document.getElementById('btnShowPanel') || {}).click && document.getElementById('btnShowPanel').click(); true`); await sleep(800); }
  if (STEPS.includes('pinch')) {
    // two fingers on the tree moving apart, then a double tap back out
    const cx = D.w > D.h ? Math.round(D.w * 0.62) : Math.round(D.w / 2), cy = Math.round(D.h * (D.w > D.h ? 0.5 : 0.3));
    const pts = (s) => [{ x: cx - s, y: cy, id: 1 }, { x: cx + s, y: cy, id: 2 }];
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(30) });
    for (let s = 30; s <= 150; s += 10) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(s) }); await sleep(30); }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(2500);
    const z1 = await js('document.getElementById(\"zoomVal\") && document.getElementById(\"zoomVal\").textContent');
    await shot(`${dev}-pinch`);
    for (let i = 0; i < 2; i++) { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 3 }] }); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(120); }
    await sleep(2200);
    console.log(dev, 'pinch zoom', z1, '-> after double tap', await js('document.getElementById(\"zoomVal\") && document.getElementById(\"zoomVal\").textContent'));
  }
  if (STEPS.includes('dark')) { await js(`window.__ctb.toggleLights(); true`); await sleep(2500); await shot(`${dev}-dark`); }
  if (logs.length) console.log(dev, 'logs:\n   ' + [...new Set(logs)].slice(0, 12).join('\n   '));
}
ws.close(); process.exit(0);
