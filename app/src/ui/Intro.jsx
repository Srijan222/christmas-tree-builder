// The opening: when the loading screen (index.html, boot.js) fades, the camera starts on a macro of
// a branch and pulls back to the room (a shared design link opens straight on the room), and a
// "Merry Christmas" greeting rises, bursts into sparks and fades after a few seconds.
import { useEffect, useState } from 'react';
import { pullBack } from '../runtime.js';
import { onBootDone } from '../boot.js';
import { mulberry32, TAU } from '../engine/core.js';

export function Intro({ noIntro, fromLink }) {
  const [greet, setGreet] = useState(false);
  useEffect(() => {
    // (tools/video.mjs replays the greeting on a page opened with ?nointro)
    window.__ctbGreet = () => { setGreet(true); setTimeout(() => setGreet(false), 6450); };
    if (noIntro) return undefined;
    const timers = [];
    onBootDone(() => {
      if (!fromLink) pullBack();
      timers.push(setTimeout(() => setGreet(true), 450));
      timers.push(setTimeout(() => setGreet(false), 6900));
    });
    return () => timers.forEach(clearTimeout);
  }, [noIntro, fromLink]);
  return greet ? <Greeting /> : null;
}

const WORDS = 'Merry Christmas';
const COLS = ['#ffd46e', '#ff5a64', '#58e094', '#7cc0ff', '#fff1c8', '#ff9ad8'];
// sparks bursting out from behind the words: angle, distance, size, colour, delay
const SPARKS = (() => {
  const rnd = mulberry32(12), out = [];
  for (let i = 0; i < 44; i++) {
    const a = rnd() * TAU, d = 120 + rnd() * 260;
    out.push({ x: Math.cos(a) * d * 1.6, y: Math.sin(a) * d * 0.7, s: 3 + rnd() * 6, c: COLS[i % COLS.length], dl: 0.55 + rnd() * 0.5 });
  }
  return out;
})();

function Greeting() {
  return (
    <div className="greet" role="status" aria-live="polite">
      <div className="greet-glow" />
      <div className="greet-burst" aria-hidden="true">
        {SPARKS.map((p, i) => <i key={i} style={{ '--x': `${p.x.toFixed(0)}px`, '--y': `${p.y.toFixed(0)}px`, '--s': `${p.s.toFixed(1)}px`, '--c': p.c, animationDelay: `${p.dl.toFixed(2)}s` }} />)}
      </div>
      <div className="greet-eyebrow">&#10022; Your tree is ready &#10022;</div>
      <h2 className="greet-title" aria-label={WORDS}>
        {[...WORDS].map((ch, i) => <span key={i} aria-hidden="true" style={{ '--i': i }}>{ch === ' ' ? '\u00a0' : ch}</span>)}
      </h2>
      <div className="greet-line" aria-hidden="true" />
      <div className="greet-sub">Wishing you warmth, light and joy</div>
    </div>
  );
}
