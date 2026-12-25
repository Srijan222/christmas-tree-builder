// Everything drawn over the scene except the panel: toolbar, status pill, zoom, hint, toast, photo.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { ORN_FINISHES, ORN_TYPE_NAMES, ornSpec } from '../engine/core.js';
import { sim } from '../engine/render2d.js';
import { useStore, ui, hist, undo, redo, toggleLights, togglePanel, takePhoto, share, closePhoto, downloadPhoto, selected, moveSel, copySel, deleteSel, colorName, canPhotoreal, photoreal, finishPhotoreal } from '../store.js';
import { subscribeZoom, getZoom, zoomStep, ornScreen } from '../runtime.js';
import { Icon } from './icons.jsx';

export function Toolbar() {
  const s = useStore(), out = !s.room.lightsOn;
  const full = () => { if (document.fullscreenElement) document.exitFullscreen(); else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); };
  return (
    <div className="toolbar" id="toolbar">
      <div className="tgroup">
        <button className="tbtn" id="btnUndo" type="button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!hist.undo.length} onClick={undo}><Icon name="undo" /></button>
        <button className="tbtn" id="btnRedo" type="button" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!hist.redo.length} onClick={redo}><Icon name="redo" /></button>
      </div>
      <button className={'tgroup lightsout' + (out ? ' on' : '')} id="btnLightsOut" type="button" role="switch" aria-checked={out} title="Lights out (L)" onClick={toggleLights}>
        <Icon name="moon" /><span>Lights out</span><i className="sw" />
      </button>
      <div className="tgroup">
        <button className="tbtn" id="btnSnap" type="button" title="Take a photo (S)" aria-label="Take a photo" onClick={takePhoto}><Icon name="camera" /></button>
        <button className="tbtn" id="btnShare" type="button" title="Copy a link to this tree" aria-label="Share" onClick={share}><Icon name="share" /></button>
        <button className="tbtn" id="btnFull" type="button" title="Full screen" aria-label="Full screen" onClick={full}><Icon name="full" /></button>
      </div>
    </div>
  );
}

export function ShowPanelButton() {
  return <button id="btnShowPanel" className="show-panel" type="button" title="Show panel (H)" aria-label="Show panel" onClick={togglePanel}><Icon name="forward" /><span>Decorate</span></button>;
}

export function Status() {
  const s = useStore(), n = Object.keys(s.placed || {}).length;
  return (
    <div className="status" id="status">
      <Icon name="ornaments" /><span id="stOrn">{n} ornament{n === 1 ? '' : 's'}</span><i />
      <Icon name="bulb" /><span id="stLights">{s.lights.count} lights</span>
    </div>
  );
}

// Over the selected ornament: move, copy and delete buttons above it, its name and finish below.
// They follow the ornament every frame (the tree turns, the camera glides) by writing their
// transforms directly, and fade out while it is round the back of the tree.
export function OrnTools() {
  useStore();
  const bar = useRef(null), tip = useRef(null), o = selected();
  useEffect(() => {
    if (!o) return undefined;
    let raf = 0;
    const loop = () => {
      const p = ornScreen(sim.sel), b = bar.current, t = tip.current;
      if (b && t) {
        const show = !!p && p.facing > 0.12;
        b.style.opacity = t.style.opacity = show ? '1' : '0';
        b.style.pointerEvents = show ? 'auto' : 'none';
        if (p) {
          b.style.transform = `translate(${p.x}px, ${p.y - p.r * 1.35 - 10}px) translate(-50%, -100%)`;
          t.style.transform = `translate(${p.x}px, ${p.y + p.r * 1.2 + 10}px) translate(-50%, 0)`;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [o]);
  if (!o) return null;
  const sp = ornSpec(o), fin = (ORN_FINISHES.find((f) => f[0] === sp.f) || ORN_FINISHES[0])[1].toLowerCase();
  return (
    <>
      <div className="orn-tools" ref={bar} role="toolbar" aria-label="Selected ornament">
        <button type="button" className={ui.moving ? 'on' : ''} title="Move it: click another branch" aria-label="Move" aria-pressed={ui.moving} onClick={moveSel}><Icon name="move" /></button>
        <button type="button" title="Copy it onto the next branch" aria-label="Copy" onClick={copySel}><Icon name="copy" /></button>
        <button type="button" title="Remove it (Delete)" aria-label="Delete" onClick={deleteSel}><Icon name="trash" /></button>
      </div>
      <div className="orn-tip" ref={tip}><b>{ORN_TYPE_NAMES[sp.t]}</b>{colorName(o.c)}, {fin} finish</div>
    </>
  );
}

export function Zoom() {
  const z = useSyncExternalStore(subscribeZoom, getZoom);
  return (
    <div className="zoom" id="zoomCtl">
      <button type="button" id="btnZoomOut" aria-label="Zoom out" onClick={() => zoomStep(-1)}>&minus;</button>
      <span id="zoomVal">{z.toFixed(1)}x</span>
      <button type="button" id="btnZoomIn" aria-label="Zoom in" onClick={() => zoomStep(1)}>+</button>
    </div>
  );
}

export function Hint() {
  useStore();
  // (touch screens: tap, drag, pinch)
  if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)
    return <div id="hint" className={'hint' + (ui.hintHidden ? ' gone' : '')}>Tap a branch to hang an ornament &middot; Drag to turn &middot; Pinch to zoom</div>;
  return <div id="hint" className={'hint' + (ui.hintHidden ? ' gone' : '')}>Click a branch to hang an ornament<span className="hint-extra"> &middot; Click one to move or copy it</span> &middot; Drag to turn the tree</div>;
}

export function Toast() {
  useStore();
  const t = ui.toast;
  return <div id="toast" className={'toast' + (t && t.show ? ' show' : '')} role="status" aria-live="polite">{t ? t.msg : ''}</div>;
}

// the path tracer's own canvas, shown in the frame while the image converges
function LiveCanvas({ canvas }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current; if (!el || !canvas) return undefined;
    el.appendChild(canvas);
    return () => { if (canvas.parentNode === el) el.removeChild(canvas); };
  }, [canvas]);
  return <div className="pt-live" ref={ref} style={{ aspectRatio: canvas ? `${canvas.width} / ${canvas.height}` : '16 / 9' }} />;
}
const PT_LIVE = new Set(['Rendering', 'Denoising', 'Finishing the photo']);   // stages with samples to show
const fmtEta = (s) => (s == null ? '' : s < 60 ? ' · under a minute left' : ` · about ${Math.round(s / 60)} min left`);

export function Polaroid() {
  useStore();
  const p = ui.photo, pt = ui.pt, open = !!(p || pt);
  useEffect(() => {
    if (!open) return;
    const k = (e) => { if (e.key === 'Escape') closePhoto(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open]);
  return (
    <div id="polaroid" className={open ? 'show' : ''} aria-hidden={!open} onClick={(e) => { if (e.target.id === 'polaroid' && !pt) closePhoto(); }}>
      {/* keyed so the camera flash replays for every photo */}
      <div className="flash" key={p ? p.id : 0} />
      <figure className="photo">
        {/* the snapshot stays up while the scene is built and the GPU measured; the trace replaces it once samples arrive */}
        {pt && pt.canvas && (PT_LIVE.has(pt.stage) || !(p && p.url))
          ? <LiveCanvas canvas={pt.canvas} />
          : p && p.url && <img id="photoImg" src={p.url} alt="Snapshot of your tree" />}
        <figcaption id="photoCap">{p ? p.cap : ''}{p && p.pt && !pt ? <span className="pt-badge">path traced</span> : null}</figcaption>
      </figure>
      {pt && (
        <div className="pt-status" role="status" aria-live="polite">
          {/* the total is unknown (null) until the render has measured how many fit its time */}
          <span>{pt.stage}{pt.stage === 'Rendering' ? ` · ${pt.samples}${pt.max ? ` / ${pt.max}` : ''} samples${fmtEta(pt.eta)}` : ''}</span>
          <i style={{ '--p': `${pt.max ? Math.min(100, (100 * pt.samples) / pt.max) : 0}%` }} />
        </div>
      )}
      <div className="photo-actions">
        {pt ? (
          <>
            <button className="btn-gold" id="btnPtFinish" type="button" onClick={finishPhotoreal} disabled={pt.stage !== 'Rendering'}>Finish now</button>
            <button className="btn-outline" id="btnPtCancel" type="button" onClick={closePhoto}>Cancel</button>
          </>
        ) : (
          <>
            <button className="btn-gold" id="btnPhotoSave" type="button" onClick={downloadPhoto}>Download JPG</button>
            {canPhotoreal() && !(p && p.pt) && (
              <button className="btn-outline" id="btnPhotoreal" type="button" title="Render this photo with full light simulation (path tracing). Takes a few minutes." onClick={() => photoreal()}>Photoreal render</button>
            )}
            <button className="btn-outline" id="btnPhotoClose" type="button" onClick={closePhoto}>Close</button>
          </>
        )}
      </div>
    </div>
  );
}
