import * as THREE from 'three/webgpu';
import { OIDNDenoiser, WebGPUPathTracer } from 'three-gpu-pathtracer/webgpu';
import { initUNetFromURL } from 'oidn-webgpu';
import { buildPTScene } from './pt-scene.js';
import { InlineBVHWorker, bvhWorkersWork } from './pt-bvh.js';
// Open Image Denoise weights (Intel, Apache-2.0): the small HDR model guided by albedo and normals,
// inlined so the single-file page needs no server. A blob URL, since the denoiser fetches it.
import weightsData from '../../../../assets/weights/rt_hdr_alb_nrm_small.tza?inline';
let weightsUrl = null;
const weights = async () => weightsUrl || (weightsUrl = URL.createObjectURL(await (await fetch(weightsData)).blob()));

/* =====================================================================
   Path-traced photo, part 2: render the scene from pt-scene.js with three-gpu-pathtracer on
   WebGPU, progressively, into a canvas the photo frame shows while it converges. When it is
   done (or stopped) the accumulated linear image is read back and finished like a photograph:
   bloom around the bright bulbs and flames, the Khronos PBR Neutral tone curve and the same
   grading and vignette as the live view.
   ===================================================================== */
export const ptSupported = () => typeof navigator !== 'undefined' && !!navigator.gpu;

let job = null;
// opts: { W, H, samples, onProgress({ stage, samples, max, eta }), onPreview(canvas) }
// resolves with a JPEG data URL, or null if cancelled
export async function pathTrace(R3, opts) {
  if (job) job.cancel();
  const my = (job = { cancelled: false, stopped: false, cancel() { this.cancelled = true; }, stop() { this.stopped = true; } });
  // samples: the most to take; budgetS: seconds of rendering to aim for (0 = exactly `samples`);
  // minS: never fewer than this, however slow the GPU
  const { W, H, samples = 256, budgetS = 0, minS = 12, onProgress = () => {}, onPreview = () => {} } = opts;
  let tr0 = 0;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  onPreview(canvas);
  onProgress({ stage: 'Preparing the scene', samples: 0, max: samples });
  await new Promise((r) => setTimeout(r, 30));             // let the frame show the message first

  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, alpha: false });
  await renderer.init();
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 0.9;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const tb = performance.now();
  const dbg = R3.ptDebug || {};
  const { scene, camera, stats } = buildPTScene(R3, W, H, dbg);
  my.stats = stats; R3.ptStats = stats; stats.convertMs = Math.round(performance.now() - tb);
  const prof = (stats.prof = { callMs: 0, calls: 0, callMax: 0, callMaxAt: '' });
  const pt = new WebGPUPathTracer(renderer);
  if (dbg.mega) pt.useMegakernel(true);
  // 5 bounces resolve the light bounced round a room; dense foliage makes every extra bounce costly
  pt.maxSamples = samples; pt.maxBounces = dbg.bounces || 5; pt.maxTransparentBounces = 12;
  // clamps keep the 800 tiny bulbs and the fire from throwing white fireflies across the room
  pt.clampIndirect = 4; pt.clampDirect = 24; pt.filterGlossyFactor = 0.6; pt.renderDelay = 0; pt.minSamples = 1; pt.fadeDuration = 0;
  pt.dynamicLowRes = false;
  // The browser shares this GPU for its own drawing. A fixed 2^18 path steps per frame, about 60 to
  // 130 ms of tracing on the integrated GPU: the old 500,000 let other windows stall for over a
  // second, and 2^16 rendered about 30% slower for little gain. Fixed, because the wavefront tracer
  // reallocates its paths whenever the budget changes.
  pt.adaptiveFrameBudget = false; pt.frameBudget = dbg.budget || 2 ** 18;
  const device = renderer.backend && renderer.backend.device, MAX_IN_FLIGHT = dbg.inFlight || 3;
  let stage = 'Building the scene';
  pt.addEventListener('progress', (e) => {
    stage = e.stage === 'building' ? 'Building the scene' : e.stage === 'compiling' ? 'Compiling shaders' : e.stage === 'denoising' ? 'Denoising' : 'Rendering';
    if (e.samples) my.samples = e.samples;
  });
  let done = false;
  pt.addEventListener('complete', () => { done = true; });
  onProgress({ stage, samples: 0, max: samples });
  // with a time budget, a short first pass measures this GPU before the real one is sized
  pt.maxSamples = samples;
  const ts = performance.now();
  // the BVHs (millions of triangles) build in workers, so the page stays responsive meanwhile
  const workers = !dbg.mainBVH && await bvhWorkersWork();
  if (workers) pt.setBVHWorker(InlineBVHWorker);
  try {
    await pt.setScene(scene, camera);
  } catch (e) {
    if (!workers || my.cancelled) throw e;
    console.warn('BVH workers failed, building on the main thread', e);
    pt.setBVHWorker(null); await pt.setScene(scene, camera);
  }
  prof.setSceneMs = Math.round(performance.now() - ts); prof.bvhWorkers = workers;
  stats.buildMs = Math.round(performance.now() - tb) - stats.convertMs;

  // render until every pixel has its samples (and the denoiser, if attached, has run)
  let denoiser = null, dnFailed = false;
  const run = (label, report) => new Promise((resolve) => {
    done = false; my.samples = null; my.t1 = 0; my.sized = false; tr0 = performance.now();
    let lastReport = 0, lastSize = 0, stopApplied = false;
    const loop = () => {
      if (my.cancelled || done) { resolve(); return; }
      // "Finish now": end at the next whole sample; the denoiser still runs on what is there
      if (my.stopped && !stopApplied && my.samples && report) { stopApplied = true; pt.maxSamples = Math.max(1, Math.ceil(my.samples.avg) + 1); }
      if ((dnFailed || !denoiser) && my.samples && my.samples.min >= pt.maxSamples) { resolve(); return; }
      if (!my.t1 && my.samples && my.samples.avg >= 1) { my.t1 = performance.now(); my.a1 = my.samples.avg; }   // the first sample carries the warm-up
      // Time budget: every 2 s, the samples that fit the time left at the rate since the first sample
      // (never fewer than minS, never below what's done)
      // The last sizing is final: re-sizing near the end chased the average up one sample at a time.
      if (budgetS && !my.stopped && !my.sized && my.t1 && my.samples && my.samples.avg >= my.a1 + 0.5 && performance.now() - lastSize > 2000) {
        const now = performance.now(), avg = my.samples.avg;
        lastSize = now;
        const rate = (avg - my.a1) / Math.max(0.05, (now - my.t1) / 1000), left = budgetS - (now - tr0) / 1000;
        const goal = Math.max(minS, Math.ceil(avg) + 1, Math.min(samples, Math.ceil(avg + rate * Math.max(0, left))));
        if (goal !== pt.maxSamples) pt.maxSamples = goal;
        stats.goal = goal; stats.measuredSps = +rate.toFixed(3);
        // once the goal is near, or the budget is nearly spent, keep it
        if (left < 20 || goal - avg < rate * 20) my.sized = true;
      }
      const tc = performance.now(), tracing = stage === 'Rendering';
      pt.renderSample();
      const dc = performance.now() - tc; prof.callMs += dc; prof.calls++;
      if (dc > prof.callMax) { prof.callMax = Math.round(dc); prof.callMaxAt = `${label || 'render'}#${prof.calls}:${stage}`; }
      const now = performance.now();
      if (now - lastReport > 400) {
        lastReport = now;
        // (with a time budget the count is unknown, so no total, until the first sizing)
        const s = my.samples ? my.samples.avg : 0, rate = s / Math.max(0.001, (now - tr0) / 1000), max = budgetS && !stats.goal && !my.stopped ? null : pt.maxSamples;
        const r = stats.measuredSps || rate;
        onProgress({ stage: label || stage, samples: report ? Math.floor(s) : 0, max, eta: max && s > 1 && r > 0 ? Math.max(0, (max - s) / r) : null });
      }
      if (!device || dbg.noGate) { requestAnimationFrame(loop); return; }
      // One frame per display frame, and never more than MAX_IN_FLIGHT queued on the GPU, so work
      // can't pile up behind which every other tab and the browser itself would wait. (Waiting for
      // each frame to finish before the next measured slower here: the completion arrives late.)
      inFlight++;
      const settled = () => {
        inFlight--;
        const dt = performance.now() - tc;
        prof.gpuMax = Math.max(prof.gpuMax || 0, Math.round(dt));
        if (tracing) (prof.dts || (prof.dts = [])).push(dt);
        if (waiting) { waiting = false; next(); }
      };
      device.queue.onSubmittedWorkDone().then(settled, settled);
      if (inFlight < MAX_IN_FLIGHT) next(); else waiting = true;
    };
    let inFlight = 0, waiting = false;
    const next = () => requestAnimationFrame(loop);
    requestAnimationFrame(loop);
  });
  // Open Image Denoise runs once the samples are in, so far fewer are needed for a clean photo
  if (!dbg.noDenoise) {
    try {
      denoiser = new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: await weights() });
      denoiser.addEventListener('error', (e) => { dnFailed = true; console.warn('denoiser', e.error); });
      pt.setDenoiser(denoiser);
    } catch (e) { console.warn('denoiser unavailable', e); denoiser = null; }
  }
  // With a time budget the sample count is sized while rendering (see the loop); a separate
  // measuring pass read far slower than the real render on this GPU and cost a minute itself.
  pt.maxSamples = samples; stats.goal = budgetS ? null : samples;
  await run(null, true);
  if (my.cancelled) { dispose(); return null; }
  try { const sc = await pt.getSampleCountsAsync(); Object.assign(stats, { sps: +sc.samplesPerSecond.toFixed(3), avg: +sc.avg.toFixed(1), renderMs: Math.round(sc.renderTime), frameMs: +(pt.frameTime || 0).toFixed(1), budget: pt.frameBudget }); } catch (e) { /* no counts */ }

  // finish: read the (denoised) linear image, then bloom, tone map, grade. "beauty" is what the
  // tracer presents (the denoised image once the denoiser is done); it blends, so a half-float target.
  onProgress({ stage: 'Finishing the photo', samples: my.samples ? Math.floor(my.samples.avg) : samples, max: samples });
  const useDenoised = !!(denoiser && denoiser.complete && denoiser.texture);
  stats.denoised = useDenoised;
  const target = new THREE.RenderTarget(W, H, { type: useDenoised ? THREE.HalfFloatType : THREE.FloatType, depthBuffer: false });
  // (targets get linear values; drawn twice a frame apart, since the first draw with a new
  // pipeline can be skipped while it compiles)
  const output = useDenoised ? 'beauty' : 'accumulated';
  pt.renderTo(target, { output });
  await new Promise((r) => requestAnimationFrame(r));
  pt.renderTo(target, { output });
  const read = async (tgt) => { let a = await renderer.readRenderTargetPixelsAsync(tgt, 0, 0, W, H); if (a instanceof Uint16Array) a = Float32Array.from(a, THREE.DataUtils.fromHalfFloat); return a; };
  const check = (a) => { let nan = 0, sum = 0, mx = 0; for (let i = 0; i < a.length; i += 4) { const v = a[i + 1]; if (!(v === v)) nan++; else { sum += v; if (v > mx) mx = v; } } return { pxNaN: nan, pxMean: +(sum / (a.length / 4)).toFixed(4), pxMax: +mx.toFixed(2) }; };
  let px = await read(target), q = check(px);
  target.dispose();
  // The denoiser occasionally returns an overflowed image (half-float max everywhere), seen when
  // a render was cut short; then the raw samples are used instead.
  if (useDenoised && (q.pxNaN || q.pxMax >= 60000 || q.pxMean > 50)) {
    const raw = new THREE.RenderTarget(W, H, { type: THREE.FloatType, depthBuffer: false });
    pt.renderTo(raw, { output: 'accumulated' }); await new Promise((r) => requestAnimationFrame(r)); pt.renderTo(raw, { output: 'accumulated' });
    px = await read(raw); raw.dispose(); stats.denoised = false; stats.denoiseFailed = true; q = check(px);
  }
  Object.assign(stats, q);
  const tf = performance.now();
  const url = finishPhoto(px, W, H, renderer.coordinateSystem === THREE.WebGPUCoordinateSystem, opts.outW || W, opts.outH || H, dbg.bloom ?? 1);
  prof.finishMs = Math.round(performance.now() - tf); prof.callMs = Math.round(prof.callMs);
  if (prof.dts) { const d = prof.dts.sort((a, b) => a - b); prof.frameP50 = Math.round(d[d.length >> 1]); prof.frameP90 = Math.round(d[Math.floor(d.length * 0.9)]); prof.frames = d.length; delete prof.dts; }
  dispose();
  return url;

  function dispose() {
    try { pt.dispose(); } catch (e) { /* already gone */ }
    try { if (denoiser && denoiser.dispose) denoiser.dispose(); } catch (e) { /* already gone */ }
    scene.traverse((o) => { if (o.material) { for (const k in o.material) { const v = o.material[k]; if (v && v.isTexture) v.dispose(); } o.material.dispose(); } });
    renderer.dispose();
    if (job === my) job = null;
  }
}
export function stopPathTrace() { if (job) job.stop(); }
export function cancelPathTrace() { if (job) job.cancel(); }

/* ---------- the photographic finish (CPU, once per photo) ---------- */
function finishPhoto(px, W, H, topDown, outW, outH, bloomK = 1) {
  const N = W * H, img = new Float32Array(N * 3);
  for (let y = 0; y < H; y++) {
    const sy = topDown ? y : H - 1 - y;                     // WebGPU reads rows top-down, WebGL bottom-up
    for (let x = 0; x < W; x++) { const s = (sy * W + x) * 4, d = (y * W + x) * 3; img[d] = px[s]; img[d + 1] = px[s + 1]; img[d + 2] = px[s + 2]; }
  }
  // bloom: what is brighter than a white wall spills into a wide soft glow (two radii)
  const bright = (scale) => {
    const w = Math.max(1, Math.round(W / scale)), h = Math.max(1, Math.round(H / scale)), out = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = Math.floor(y * scale); yy < Math.min(H, Math.floor((y + 1) * scale)); yy++) for (let xx = Math.floor(x * scale); xx < Math.min(W, Math.floor((x + 1) * scale)); xx++) {
        // the excess over white feeds the glow, capped so thousands of tiny bulbs can't fog the tree
        const s = (yy * W + xx) * 3, l = 0.2126 * img[s] + 0.7152 * img[s + 1] + 0.0722 * img[s + 2], k = Math.min(Math.max(0, l - 1.0), 2.5) / Math.max(l, 1e-4);
        r += img[s] * k; g += img[s + 1] * k; b += img[s + 2] * k; n++;
      }
      const o = (y * w + x) * 3; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
    }
    return { w, h, d: blur(blur(out, w, h, 3), w, h, 3) };
  };
  const bloomA = bright(4), bloomB = bright(16);
  const sample = (B, x, y) => {
    const fx = Math.min(B.w - 1, Math.max(0, x * B.w - 0.5)), fy = Math.min(B.h - 1, Math.max(0, y * B.h - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(B.w - 1, x0 + 1), y1 = Math.min(B.h - 1, y0 + 1), ux = fx - x0, uy = fy - y0, o = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const a = B.d[(y0 * B.w + x0) * 3 + c] * (1 - ux) + B.d[(y0 * B.w + x1) * 3 + c] * ux, b = B.d[(y1 * B.w + x0) * 3 + c] * (1 - ux) + B.d[(y1 * B.w + x1) * 3 + c] * ux;
      o[c] = a * (1 - uy) + b * uy;
    }
    return o;
  };
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), out = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const s = (y * W + x) * 3, u = (x + 0.5) / W, v = (y + 0.5) / H, a = sample(bloomA, u, v), b = sample(bloomB, u, v);
    // tight halo strong, wide veil faint (a lens scatters a few percent widely, not a fog)
    const ka = 0.4 * bloomK, kb = 0.08 * bloomK;
    let r = img[s] + a[0] * ka + b[0] * kb, gg = img[s + 1] + a[1] * ka + b[1] * kb, bb = img[s + 2] + a[2] * ka + b[2] * kb;
    [r, gg, bb] = neutral(r * 0.9, gg * 0.9, bb * 0.9);
    // grading (saturation 1.04, contrast 1.06) and a gentle vignette, as in the live view
    const l = 0.2126 * r + 0.7152 * gg + 0.0722 * bb;
    r = l + (r - l) * 1.04; gg = l + (gg - l) * 1.04; bb = l + (bb - l) * 1.04;
    const dx = (u - 0.5) * 1.1, dy = v - 0.5, vig = 1 - 0.3 * Math.min(1, Math.max(0, (Math.hypot(dx, dy) - 0.3) / 0.55)) ** 1.6;
    const o = (y * W + x) * 4;
    out.data[o] = enc(((r - 0.18) * 1.06 + 0.18) * vig); out.data[o + 1] = enc(((gg - 0.18) * 1.06 + 0.18) * vig); out.data[o + 2] = enc(((bb - 0.18) * 1.06 + 0.18) * vig); out.data[o + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  if (outW === W && outH === H) return c.toDataURL('image/jpeg', 0.94);
  const big = document.createElement('canvas'); big.width = outW; big.height = outH;
  const bg = big.getContext('2d'); bg.imageSmoothingQuality = 'high'; bg.drawImage(c, 0, 0, outW, outH);
  return big.toDataURL('image/jpeg', 0.94);
}
// separable box blur, three passes approximate a gaussian
function blur(src, w, h, rad) {
  const tmp = new Float32Array(src.length), dst = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) {
    const a = pass === 0 ? src : dst;
    for (let y = 0; y < h; y++) for (let c = 0; c < 3; c++) {
      let acc = 0; for (let x = -rad; x <= rad; x++) acc += a[(y * w + Math.min(w - 1, Math.max(0, x))) * 3 + c];
      for (let x = 0; x < w; x++) { tmp[(y * w + x) * 3 + c] = acc / (2 * rad + 1); acc += a[(y * w + Math.min(w - 1, x + rad + 1)) * 3 + c] - a[(y * w + Math.max(0, x - rad)) * 3 + c]; }
    }
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
      let acc = 0; for (let y = -rad; y <= rad; y++) acc += tmp[(Math.min(h - 1, Math.max(0, y)) * w + x) * 3 + c];
      for (let y = 0; y < h; y++) { dst[(y * w + x) * 3 + c] = acc / (2 * rad + 1); acc += tmp[(Math.min(h - 1, y + rad + 1) * w + x) * 3 + c] - tmp[(Math.max(0, y - rad) * w + x) * 3 + c]; }
    }
  }
  return dst;
}
// Khronos PBR Neutral tone mapping
function neutral(r, g, b) {
  const start = 0.8 - 0.04, desat = 0.15, x = Math.min(r, g, b), off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  r -= off; g -= off; b -= off;
  const peak = Math.max(r, g, b);
  if (peak < start) return [r, g, b];
  const d = 1 - start, np = 1 - (d * d) / (peak + d - start), k = np / peak;
  r *= k; g *= k; b *= k;
  const t = 1 - 1 / (desat * (peak - np) + 1);
  return [r + (np - r) * t, g + (np - g) * t, b + (np - b) * t];
}
const enc = (v) => { v = Math.max(0, Math.min(1, v)); return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); };
