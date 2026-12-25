// Screen layout facts the renderers need from the UI: the pointer drag state and where the panel
// covers the canvas. Sizes match styles.css. Three layouts:
//   desktop   the side panel, 432 px, and the fixed room composition
//   sheet     phones and tablets held upright (narrower than 900 px): a bottom sheet
//   side      phones held sideways (wider than tall, under 600 px high): a slim side panel
// The sheet and side layouts frame the tree in the space the panel leaves (R3.cameraFit).
import { state } from './core.js';

export const drag = { active: false, down: false, x0: 0, y0: 0, lastX: 0, lastT: 0, moved: false, button: 0 };

export function layout() {
  const W = window.innerWidth, H = window.innerHeight;
  if (W > H && H < 600) return 'side';
  return W < 900 ? 'sheet' : 'desktop';
}
export function isMobile() { return layout() !== 'desktop'; }
// the slim side panel's width (styles.css: --side-w)
export function sideWidth() { return Math.min(300, window.innerWidth * 0.4); }

// [left, bottom]: how much of the canvas the panel covers
export function panelGeometry() {
  if (!state.room.panel) return [0, 0];
  const L = layout();
  if (L === 'desktop') return [432 + 28, 0];
  if (L === 'side') return [sideWidth() + 12, 0];
  return [0, Math.min(window.innerHeight * 0.48, 440) + 6];
}
