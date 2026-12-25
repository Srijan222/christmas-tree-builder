// Small building blocks of the builder panel. Class names match styles.css.
import { useEffect, useRef } from 'react';
import { LIGHT_PALETTES } from '../engine/core.js';

export const cap = (s) => s[0].toUpperCase() + s.slice(1);

export function Group({ label, val, children }) {
  return (
    <div className="group">
      <div className="label"><span>{label}</span>{val != null && <span className="val">{val}</span>}</div>
      {children}
    </div>
  );
}

export function SecHead({ title, val }) {
  return <div className="sec-head"><h3>{title}</h3>{val != null && <span className="val">{val}</span>}</div>;
}

// segmented buttons: options = [[key, label], ...]
export function Seg({ cols, options, value, onPick }) {
  return (
    <div className={`seg c${cols}`}>
      {options.map(([k, label]) => (
        <button key={k} className={'opt' + (k === value ? ' sel' : '')} type="button" aria-pressed={k === value} onClick={() => onPick(k)}>{label}</button>
      ))}
    </div>
  );
}

// colour dots: map = { key: '#hex' | 'rainbow' }
export function Swatches({ map, value, onPick, names = {} }) {
  return (
    <div className="swatches">
      {Object.keys(map).map((k) => (
        <button key={k} type="button" title={names[k] || cap(k)} aria-label={names[k] || cap(k)} aria-pressed={k === value} onClick={() => onPick(k)}
          className={'swatch' + (k === value ? ' sel' : '') + (map[k] === 'rainbow' ? ' rand' : '')}
          style={map[k] === 'rainbow' ? undefined : { background: `radial-gradient(circle at 35% 30%, #fff9, ${map[k]} 55%)` }} />
      ))}
    </div>
  );
}

// range input: onInput while dragging, onCommit once on release
export function Slider({ min, max, step, value, onInput, onCommit, fmt }) {
  const ref = useRef(null), commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  useEffect(() => {
    const el = ref.current, fn = () => commitRef.current && commitRef.current(+el.value);
    el.addEventListener('change', fn);
    return () => el.removeEventListener('change', fn);
  }, []);
  return (
    <input ref={ref} type="range" min={min} max={max} step={step} value={value}
      style={{ '--p': `${((value - min) / (max - min)) * 100}%` }}
      aria-valuetext={fmt ? fmt(value) : String(value)}
      onChange={(e) => onInput(+e.target.value)} />
  );
}

export function ToggleRow({ label, sub, on, onToggle }) {
  return (
    <div className={'row-toggle' + (on ? ' on' : '')} role="switch" aria-checked={on} tabIndex={0}
      onClick={() => onToggle(!on)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(!on); } }}>
      <div>{label}{sub && <small>{sub}</small>}</div>
      <div className="switch" />
    </div>
  );
}

// 88 x 88 canvas drawn by `draw(ctx)` whenever `deps` change (shown at 44 x 44)
export function Preview({ draw, deps }) {
  const ref = useRef(null);
  useEffect(() => {
    const g = ref.current.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 88, 88);
    draw(g);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} width={88} height={88} />;
}

// four bulbs showing a light palette
export function BulbRow({ palette, custom }) {
  const p = LIGHT_PALETTES[palette];
  const cols = p.rainbow ? ['#ff2442', '#ffc21a', '#22ff66', '#2bb8ff'] : p.custom ? [custom, custom, custom, custom] : [0, 1, 2, 3].map((i) => p.colors[i % p.colors.length]);
  return <div className="bulbs">{cols.map((c, i) => <i key={i} style={{ '--c': c }} />)}</div>;
}
