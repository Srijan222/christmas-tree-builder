import { createRoot } from 'react-dom/client';
import './styles.css';
import { chooseMode } from './runtime.js';
import { initDesign } from './store.js';
import { bootSet, bootHide } from './boot.js';
import { App } from './ui/App.jsx';
// StrictMode is left out on purpose: it mounts effects twice in development, which would build the
// whole 3D scene (and its GPU resources) twice.
performance.mark('boot:script');               // (the loading stages are marked too; tools/cdp-shoot.mjs reads them)
const noIntro = /[?&]nointro/.test(location.search);
// ?nointro (the test harness): no loading screen, no opening shot
if (noIntro) bootHide(); else bootSet(8, 'Unpacking the boxes');
chooseMode();
const fromLink = initDesign();
// one frame for the loading screen to show its progress before the scene build takes the page
const start = () => createRoot(document.getElementById('root')).render(<App noIntro={noIntro} fromLink={fromLink} />);
if (noIntro) start(); else requestAnimationFrame(() => setTimeout(start, 0));
