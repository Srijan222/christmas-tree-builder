// The canvas behind the UI. In 3D it is a PlayCanvas <Application> from @playcanvas/react;
// the scene itself is procedural (instanced needles, custom shaders), so <SceneRoot> hands the
// engine app to the renderer in engine/pc-main.js and drives it from the engine's update event.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { FILLMODE_NONE, RESOLUTION_FIXED } from 'playcanvas';
import { Application } from '@playcanvas/react';
import { useApp, useAppEvent } from '@playcanvas/react/hooks';
import { R3, DEVICE_OPTIONS } from '../engine/pc-main.js';
import { sim } from '../engine/render2d.js';
import { drag } from '../engine/view.js';
import { rt, tick, draw2D, rebuildView, pickSlot, overTree, setZoom, zoomGoalValue, dragRate } from '../runtime.js';
import { hangAt, deselect } from '../store.js';
import { clamp } from '../engine/core.js';
import { bootActive, boot2D, boot3D } from '../boot.js';
import { prewarmThumbs } from './Panel.jsx';

export function Viewport() {
  const wrap = useRef(null);

  // pointer: drag turns the tree, a click hangs (right-click removes) an ornament, wheel zooms
  useEffect(() => {
    const el = wrap.current;
    // touch: two fingers pinch to zoom (toward the point between them); a double tap zooms in on
    // the spot, or back out to the room. One finger still turns the tree and taps hang ornaments.
    const touches = new Map();
    let pinch = null, lastTap = null;
    const pinchState = () => {
      const [a, b] = [...touches.values()];
      return { d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    const down = (e) => {
      if (e.pointerType === 'touch') {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
        if (touches.size === 2) {
          // a second finger: no turn, no tap; the pinch starts where the fingers are
          drag.down = false; drag.active = false; drag.moved = true; el.classList.remove('dragging'); sim.omega = 0;
          const p = pinchState();
          pinch = { d0: p.d, z0: zoomGoalValue() };
          setZoom(zoomGoalValue() * 1.0001, p.x, p.y);           // (aims the zoom at the point between them)
          return;
        }
        if (touches.size > 2) return;
      }
      drag.down = true; drag.active = false; drag.moved = false;
      drag.x0 = e.clientX; drag.y0 = e.clientY; drag.lastX = e.clientX; drag.lastT = performance.now(); drag.button = e.button;
      sim.omega = 0;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
    };
    const move = (e) => {
      if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch && touches.size >= 2) { const p = pinchState(); setZoom(pinch.z0 * (p.d / pinch.d0)); return; }
      }
      if (drag.down) {
        if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 6) { drag.moved = true; drag.active = true; el.classList.add('dragging'); sim.hover = -1; }
        if (drag.active) {
          const now = performance.now(), d = (e.clientX - drag.lastX) * dragRate();
          sim.theta += d;
          sim.omega = clamp(d / (Math.max(1, now - drag.lastT) / 1000), -8, 8);
          drag.lastX = e.clientX; drag.lastT = now;
        }
        return;
      }
      if (e.pointerType === 'touch') return;
      sim.pointerOverTree = overTree(e.clientX, e.clientY);
      const si = sim.pointerOverTree ? pickSlot(e.clientX, e.clientY, false) : -1;
      sim.hover = si; sim.hoverValid = si >= 0;
      el.classList.toggle('hovering', si >= 0);
    };
    const end = (e) => {
      if (e.pointerType === 'touch') {
        touches.delete(e.pointerId);
        if (pinch) { if (touches.size < 2) { pinch = null; sim.interactUntil = performance.now() + 2500; } return; }
      }
      if (!drag.down) return;
      const wasDrag = drag.active;
      drag.down = false; drag.active = false;
      el.classList.remove('dragging');
      sim.interactUntil = performance.now() + 2500;
      if (!wasDrag && e.type === 'pointerup') {
        // a double tap (two taps within 300 ms, close together): zoom in there, or back out
        if (e.pointerType === 'touch') {
          const now = performance.now();
          if (lastTap && now - lastTap.t < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
            lastTap = null;
            if (zoomGoalValue() > 1.3) setZoom(1); else setZoom(2.6, e.clientX, e.clientY);
            return;
          }
          lastTap = { t: now, x: e.clientX, y: e.clientY };
        }
        const si = pickSlot(e.clientX, e.clientY, e.pointerType === 'touch');
        if (si >= 0) hangAt(si, drag.button === 2);
        else if (drag.button === 0) deselect();          // a click on the room lets go of the selected ornament
      }
      if (performance.now() - drag.lastT > 90) sim.omega = 0;
    };
    const leave = () => { sim.pointerOverTree = false; sim.hover = -1; el.classList.remove('hovering'); };
    // zoom by the scroll distance, not per event: browsers merge fast wheel ticks into one event and
    // touchpads send many small ones. One 100-120 px mouse notch is about x1.12.
    const wheel = (e) => {
      e.preventDefault();
      const px = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1);
      const f = Math.exp(-Math.max(-600, Math.min(600, px)) * 0.00099);
      setZoom(zoomGoalValue() * f, e.clientX, e.clientY);
    };
    const menu = (e) => e.preventDefault();
    // (Safari on iPhone and iPad zooms the whole page on a pinch unless its gesture events are stopped)
    const gesture = (e) => e.preventDefault();
    for (const t of ['gesturestart', 'gesturechange']) el.addEventListener(t, gesture, { passive: false });
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('contextmenu', menu);
    return () => {
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end);
      el.removeEventListener('pointerleave', leave); el.removeEventListener('wheel', wheel); el.removeEventListener('contextmenu', menu);
      for (const t of ['gesturestart', 'gesturechange']) el.removeEventListener(t, gesture);
    };
  }, []);

  return (
    <div className="scene" ref={wrap} aria-label="Your Christmas tree">
      {rt.mode === '3d'
        ? <Application fillMode={FILLMODE_NONE} resolutionMode={RESOLUTION_FIXED} graphicsDeviceOptions={DEVICE_OPTIONS}><SceneRoot /></Application>
        : <Canvas2D />}
    </div>
  );
}

function SceneRoot() {
  const app = useApp();
  useLayoutEffect(() => {
    R3.attach(app);
    rebuildView();
    if (bootActive()) boot3D({ prewarmThumbs });
    return () => R3.detach();
  }, [app]);
  useAppEvent('update', (dt) => { tick(dt); R3.update(); });
  return null;
}

function Canvas2D() {
  const ref = useRef(null);
  useEffect(() => {
    rt.canvas = ref.current; rt.ctx = ref.current.getContext('2d');
    rebuildView();
    if (bootActive()) boot2D();
    let last = performance.now(), raf = 0;
    const loop = (t) => { tick((t - last) / 1000); last = t; draw2D(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} />;
}
