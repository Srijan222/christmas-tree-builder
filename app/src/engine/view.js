// Screen layout facts the renderers need from the UI: the pointer drag state and where the panel
// covers the canvas (desktop side panel, phone bottom sheet). Sizes match styles.css.
import { state } from './core.js';

export const drag = { active: false, down: false, x0: 0, y0: 0, lastX: 0, lastT: 0, moved: false, button: 0 };

export function isMobile() { return window.innerWidth < 900; }

export function panelGeometry() {
  if (!state.room.panel) return [0, 0];
  if (!isMobile()) return [432 + 28, 0];
  return [0, Math.min(window.innerHeight * 0.48, 440) + 6];
}
