import { useEffect } from 'react';
import { useStore, ui, undo, redo, set, toggleLights, togglePanel, takePhoto, surprise, hideHint, deselect, deleteSel } from '../store.js';
import { rebuildView } from '../runtime.js';
import { Viewport } from './Viewport.jsx';
import { Intro } from './Intro.jsx';
import { Panel } from './Panel.jsx';
import { Toolbar, ShowPanelButton, Status, Zoom, Hint, Toast, Polaroid, OrnTools } from './Chrome.jsx';

export function App({ noIntro, fromLink }) {
  const s = useStore();

  // page-wide classes the stylesheet keys off
  useEffect(() => {
    document.body.classList.toggle('dark', !s.room.lightsOn);
    document.body.classList.toggle('panel-hidden', !s.room.panel);
  });
  // the panel covers part of the canvas, so the view is laid out again when it opens or closes
  useEffect(() => { rebuildView(); }, [s.room.panel]);
  useEffect(() => {
    let t = 0;
    const onResize = () => { clearTimeout(t); t = setTimeout(rebuildView, 120); };
    window.addEventListener('resize', onResize);
    const hint = setTimeout(hideHint, 14000);
    return () => { window.removeEventListener('resize', onResize); clearTimeout(hint); };
  }, []);

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || ui.photo) return;
      if (k === 'escape') { deselect(); return; }
      if ((k === 'delete' || k === 'backspace') && ui.sel) { e.preventDefault(); deleteSel(); return; }
      if (k === 'l') toggleLights();
      else if (k === ' ') { e.preventDefault(); set('room', 'spin', !s.room.spin); }
      else if (k === 's') takePhoto();
      else if (k === 'h') togglePanel();
      else if (k === 'r') surprise();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s]);

  return (
    <>
      <Viewport />
      <Intro noIntro={noIntro} fromLink={fromLink} />
      <Panel />
      <ShowPanelButton />
      <Toolbar />
      <OrnTools />
      <Status />
      <Zoom />
      <Hint />
      <Toast />
      <Polaroid />
    </>
  );
}
