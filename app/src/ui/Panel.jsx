// The builder panel: header, step navigation, the active step, footer.
import { useSyncExternalStore } from 'react';
import {
  state, tree, TREE_STYLES, TREE_HEIGHTS, LIGHT_PALETTES, TWINKLE_MODES, BULBS, ORN_COLORS, THEMES,
  ORN_GLASS, ORN_SHAPED, ORN_FINISHES, ORN_FINISH_DEFAULT, ORN_PANEL_COLORS, ORN_COLOR_NAMES, ORN_SIZES, ORN_TYPE_NAMES, ornSpec,
  GARLAND_TYPES, GARLAND_COLORS, TOPPER_TYPES, TOPPER_COLORS, BASE_TYPES, SKIRT_COLORS, WRAP_STYLES, EXPORT_SIZES,
} from '../engine/core.js';
import { FROND, drawFrond, ornamentSprite, topperSprite } from '../engine/sprites2d.js';
import { getThumb, subscribeThumbs, thumbsVersion } from '../engine/pc-thumbs.js';
import { rt } from '../runtime.js';
import {
  useStore, ui, TABS, set, setLive, commit, setTab, nextStep, surprise, startOver, togglePanel, toggleLights,
  autoDecorate, clearOrnaments, rebuildLights, toast, selected, deselect, pickType, pickFinish, pickColor, pickSize, fillTree, setOrnSection,
} from '../store.js';
import { Group, SecHead, Seg, Swatches, Slider, ToggleRow, Preview, BulbRow, cap } from './controls.jsx';
import { Icon } from './icons.jsx';

export function Panel() {
  const s = useStore();
  const i = TABS.findIndex((t) => t[0] === ui.tab);
  return (
    <aside id="panel" aria-label="Tree builder">
      <header className="panel-head">
        <h2>Decorate Your Tree</h2>
        <div className="subtitle" id="subtitle">{TREE_STYLES[s.tree.style].name} · {s.tree.height} ft · Fireside Living Room</div>
        <button className="collapse" id="btnCollapse" type="button" title="Hide panel (H)" aria-label="Hide panel" onClick={togglePanel}><Icon name="back" /></button>
      </header>
      <div className="panel-main">
        <nav className="steps" id="steps" role="tablist">
          {TABS.map(([k, label]) => (
            <button key={k} className={'step' + (k === ui.tab ? ' active' : '')} role="tab" aria-selected={k === ui.tab} type="button" onClick={() => setTab(k)}>
              <span style={{ display: 'flex' }}><Icon name={k} /></span>{label}
            </button>
          ))}
        </nav>
        <div className="step-body" id="stepBody"><div><StepBody tab={ui.tab} /></div></div>
      </div>
      <footer className="panel-foot">
        <button className="startover" id="btnStartOver" type="button" onClick={startOver}><Icon name="restart" />Start over</button>
        <div className="foot-btns">
          {ui.tab === 'ornaments'
            ? <button className="btn-outline" id="btnFill" type="button" title="Hang this ornament on every free branch" onClick={fillTree}>Fill tree</button>
            : <button className="btn-outline" id="btnSurprise" type="button" onClick={surprise}>Surprise me</button>}
          <button className="btn-gold" id="btnNext" type="button" onClick={nextStep}>{i < TABS.length - 1 ? `Next: ${TABS[i + 1][1]}` : 'Take a photo'}</button>
        </div>
      </footer>
    </aside>
  );
}

function StepBody({ tab }) {
  switch (tab) {
    case 'tree': return <TreeStep />;
    case 'lights': return <LightsStep />;
    case 'ornaments': return <OrnamentsStep />;
    case 'garland': return <GarlandStep />;
    case 'topper': return <TopperStep />;
    case 'base': return <BaseStep />;
    default: return <RoomStep />;
  }
}

function TreeStep() {
  const Tr = state.tree;
  return (
    <>
      <SecHead title="Tree" val={TREE_STYLES[Tr.style].name} />
      <Group label="Variety">
        <div className="cards">
          {Object.keys(TREE_STYLES).map((k) => (
            <button key={k} className={'card center' + (k === Tr.style ? ' sel' : '')} type="button" onClick={() => set('tree', 'style', k)}>
              <Preview deps={[k]} draw={(g) => { g.translate(44, 44); g.rotate(-0.5); g.translate(-44, -44); g.scale(88 / FROND, 88 / FROND); drawFrond(g, TREE_STYLES[k], 1, 0); }} />
              <div className="nm">{TREE_STYLES[k].name}</div>
            </button>
          ))}
        </div>
      </Group>
      <Group label="Height"><Seg cols={3} options={TREE_HEIGHTS} value={Tr.height} onPick={(k) => set('tree', 'height', k)} /></Group>
      <p className="lead">Drag the tree to turn it. Scroll or use the zoom buttons to get closer.</p>
    </>
  );
}

function LightsStep() {
  const Ls = state.lights;
  return (
    <>
      <SecHead title="Lights" val={`${Ls.count} lights`} />
      <Group label="Color" val={LIGHT_PALETTES[Ls.palette].name}>
        <div className="cards">
          {Object.keys(LIGHT_PALETTES).map((k) => (
            <button key={k} className={'card' + (k === Ls.palette ? ' sel' : '')} type="button" onClick={() => set('lights', 'palette', k)}>
              <BulbRow palette={k} custom={Ls.custom} /><div className="nm">{LIGHT_PALETTES[k].name}</div>
            </button>
          ))}
        </div>
      </Group>
      {Ls.palette === 'custom' && (
        <div className="swatches" style={{ marginTop: 10, alignItems: 'center' }}>
          <label className="swatch sel" title="Pick a color" style={{ background: Ls.custom }}>
            <input type="color" value={Ls.custom} onChange={(e) => { setLive('lights', 'custom', e.target.value); rebuildLights(); }} onBlur={() => commit()} />
          </label>
          <span className="lead" style={{ margin: '0 0 0 6px' }}>Pick any color</span>
        </div>
      )}
      <Group label="Amount" val={`${Ls.count} lights`}>
        <Slider min={0} max={900} step={10} value={Ls.count} onInput={(v) => setLive('lights', 'count', v)} onCommit={() => commit()} />
        <div className="range-ends"><span>Sparse</span><span>Lavish</span></div>
      </Group>
      <Group label="Motion"><Seg cols={3} options={TWINKLE_MODES} value={Ls.mode} onPick={(k) => set('lights', 'mode', k)} /></Group>
      <Group label="Speed"><Slider min={0.2} max={3} step={0.1} value={Ls.speed} onInput={(v) => setLive('lights', 'speed', v)} onCommit={() => commit()} /></Group>
      <Group label="Brightness"><Slider min={0.4} max={1.8} step={0.05} value={Ls.brightness} onInput={(v) => setLive('lights', 'brightness', v)} onCommit={() => commit()} /></Group>
      <Group label="Bulbs"><Seg cols={3} options={Object.keys(BULBS).map((k) => [k, BULBS[k].name])} value={Ls.bulb} onPick={(k) => set('lights', 'bulb', k)} /></Group>
      <Group label="Stringing"><Seg cols={2} options={[['nestled', 'Nestled in branches'], ['spiral', 'Spiral wrap']]} value={Ls.layout} onPick={(k) => set('lights', 'layout', k)} /></Group>
    </>
  );
}

// Each ornament's tile shows it in its catalogue colour; the finish row shows the chosen ornament
// (balls) in the chosen colour. In 3D the pictures are studio renders (engine/pc-thumbs.js); until
// one is ready, and in 2D, the painted sprite stands in.
const TILE_COLOR = { bauble: 'gold', matte: 'forest', ribbed: 'champagne', quilted: 'silver', teardrop: 'red', finial: 'gold', bell: 'silver', star: 'gold', snowflake: 'white', heart: 'crimson', candy: 'red' };
const BALLS = ['bauble', 'matte', 'ribbed', 'quilted'];
// asked for while the loading screen is up: every type tile, and the finish swatches of the current
// ball in every colour, so the ornament step opens and changes colour without drawing any (others,
// four at a time, take one quick frame)
export function prewarmThumbs() {
  if (rt.mode !== '3d') return;
  const O = state.orn, swatchType = BALLS.includes(O.type) ? O.type : 'matte';
  for (const [k] of [...ORN_GLASS, ...ORN_SHAPED]) getThumb(k, ORN_COLORS[TILE_COLOR[k] || 'red'], ORN_FINISH_DEFAULT[k] || 'mirror');
  for (const c of ORN_PANEL_COLORS) for (const [f] of ORN_FINISHES) getThumb(swatchType, ORN_COLORS[c], f);
}
function OrnPicture({ t, hex, f }) {
  const url = rt.mode === '3d' ? getThumb(t, hex, f) : null;
  if (url) return <img src={url} alt="" draggable={false} />;
  return <Preview deps={[t, hex, f]} draw={(g) => { const spr = ornamentSprite(t, hex, f); g.drawImage(spr.lit, 44 - 31, 1, 62, 86); }} />;
}
function OrnTile({ k, label }) {
  const O = state.orn, c = TILE_COLOR[k] || 'red';
  return (
    <button className={'card orn-tile' + (k === O.type ? ' sel' : '')} type="button" aria-pressed={k === O.type} onClick={() => pickType(k)}>
      <div className="ph"><OrnPicture t={k} hex={ORN_COLORS[c]} f={ORN_FINISH_DEFAULT[k] || 'mirror'} /></div>
      <div className="nm">{label}</div>
    </button>
  );
}
function OrnamentsStep() {
  useSyncExternalStore(subscribeThumbs, thumbsVersion);
  const O = state.orn, n = Object.keys(state.placed || {}).length, sel = selected();
  const hex = O.color === 'random' ? ORN_COLORS.red : ORN_COLORS[O.color] || ORN_COLORS.red;
  // the tabs show the glass balls or the shaped ornaments; by default the group of the one picked
  const section = ui.ornSection || (ORN_SHAPED.some(([k]) => k === O.type) ? 'shaped' : 'glass');
  const swatchType = BALLS.includes(O.type) ? O.type : 'matte';
  const finishName = (ORN_FINISHES.find((f) => f[0] === O.finish) || ORN_FINISHES[0])[1];
  const colorLabel = O.color === 'random' ? 'Random' : ORN_COLOR_NAMES[O.color] || cap(O.color);
  return (
    <>
      <SecHead title="Ornaments" val={`${n} on tree`} />
      <div className="pills" role="tablist">
        {[['glass', 'Glass'], ['shaped', 'Shaped']].map(([k, label]) => (
          <button key={k} className={'pill' + (section === k ? ' sel' : '')} type="button" role="tab" aria-selected={section === k} onClick={() => setOrnSection(k)}>{label}</button>
        ))}
      </div>
      {sel ? (
        <div className="sel-note"><span><b>{ORN_TYPE_NAMES[ornSpec(sel).t]}</b> selected · changes apply to it</span><button type="button" onClick={deselect}>Done</button></div>
      ) : (
        <p className="lead">Pick one, then click a branch tip to hang it. Click a hung ornament to move, copy or remove it.</p>
      )}
      <div className="orn-tiles" role="tabpanel">{(section === 'shaped' ? ORN_SHAPED : ORN_GLASS).map(([k, label]) => <OrnTile key={k} k={k} label={label} />)}</div>
      <Group label="Finish" val={finishName}>
        <div className="finishes">
          {ORN_FINISHES.map(([f, label]) => (
            <button key={f} type="button" title={label} aria-label={label} aria-pressed={f === O.finish} className={'finish' + (f === O.finish ? ' sel' : '')} onClick={() => pickFinish(f)}>
              <OrnPicture t={swatchType} hex={hex} f={f} />
            </button>
          ))}
        </div>
      </Group>
      <Group label="Color" val={colorLabel}>
        <Swatches map={{ ...Object.fromEntries(ORN_PANEL_COLORS.map((k) => [k, ORN_COLORS[k]])), random: 'rainbow' }} names={ORN_COLOR_NAMES} value={O.color} onPick={pickColor} />
      </Group>
      <Group label="Size"><Seg cols={3} options={ORN_SIZES} value={String(O.size)} onPick={(k) => pickSize(+k)} /></Group>
      <Group label="Decorate for me">
        <select value={O.theme} onChange={(e) => set('orn', 'theme', e.target.value, { noCommit: true })}>
          {Object.keys(THEMES).map((k) => <option key={k} value={k}>{THEMES[k].name}</option>)}
        </select>
        <div className="btn-row">
          <button className="btn-gold" type="button" onClick={() => { autoDecorate(O.theme); toast(`Decorated: ${THEMES[O.theme].name}`); }}>Decorate</button>
          <button className="btn-outline" type="button" onClick={clearOrnaments}>Clear all</button>
        </div>
        <div className="count-badge">{n} ornament{n === 1 ? '' : 's'} hung · {tree.slots.length} branch spots</div>
      </Group>
    </>
  );
}

function GarlandStep() {
  const G = state.garland;
  return (
    <>
      <SecHead title="Garland" val={GARLAND_TYPES.find((g) => g[0] === G.type)[1]} />
      <Group label="Style"><Seg cols={2} options={GARLAND_TYPES.map(([k, l]) => [k, k === 'beads' ? 'Bead strand' : l])} value={G.type} onPick={(k) => set('garland', 'type', k)} /></Group>
      {G.type !== 'none' && (
        <>
          <Group label="Color" val={cap(G.color)}><Swatches map={GARLAND_COLORS} value={G.color} onPick={(k) => set('garland', 'color', k)} /></Group>
          <Group label="Swags around the tree"><Slider min={2} max={7} step={1} value={G.wraps} onInput={(v) => setLive('garland', 'wraps', v)} onCommit={() => commit()} /></Group>
        </>
      )}
    </>
  );
}

function TopperStep() {
  const Tp = state.topper;
  return (
    <>
      <SecHead title="Topper" val={TOPPER_TYPES.find((t) => t[0] === Tp.type)[1]} />
      <Group label="Style">
        <div className="cards" style={{ gridTemplateColumns: 'repeat(3,1fr)' }}>
          {TOPPER_TYPES.map(([k, label]) => (
            <button key={k} className={'card center' + (k === Tp.type ? ' sel' : '')} type="button" onClick={() => set('topper', 'type', k)}>
              {k === 'none' ? <div style={{ height: 44 }} /> : <Preview deps={[k, Tp.color]} draw={(g) => { const spr = topperSprite(k, TOPPER_COLORS[Tp.color]); g.drawImage(spr.lit, 4, 4, 80, 80); }} />}
              <div className="nm">{label}</div>
            </button>
          ))}
        </div>
      </Group>
      {Tp.type !== 'none' && (
        <>
          <Group label="Finish" val={cap(Tp.color)}><Swatches map={TOPPER_COLORS} value={Tp.color} onPick={(k) => set('topper', 'color', k)} /></Group>
          <ToggleRow label="Glowing topper" sub="Soft halo and light rays" on={Tp.glow} onToggle={(v) => set('topper', 'glow', v)} />
        </>
      )}
    </>
  );
}

function BaseStep() {
  const Bs = state.base;
  return (
    <>
      <SecHead title="Base" val={BASE_TYPES.find((b) => b[0] === Bs.type)[1]} />
      <Group label="Under the tree"><Seg cols={2} options={BASE_TYPES} value={Bs.type} onPick={(k) => set('base', 'type', k)} /></Group>
      {Bs.type === 'skirt' && <Group label="Skirt color"><Swatches map={SKIRT_COLORS} value={Bs.color} onPick={(k) => set('base', 'color', k)} /></Group>}
      <Group label="Presents" val={String(Bs.presents)}><Slider min={0} max={12} step={1} value={Bs.presents} onInput={(v) => setLive('base', 'presents', v)} onCommit={() => commit()} /></Group>
      <Group label="Wrapping"><Seg cols={2} options={WRAP_STYLES} value={Bs.wrap} onPick={(k) => set('base', 'wrap', k)} /></Group>
    </>
  );
}

function RoomStep() {
  const R = state.room;
  return (
    <>
      <SecHead title="Room" val="Fireside Living Room" />
      <ToggleRow label="Lights out" sub="Dim the room and let the tree glow" on={!R.lightsOn} onToggle={() => toggleLights()} />
      <ToggleRow label="Fireplace" sub="Crackling fire and candles" on={R.fire} onToggle={(v) => set('room', 'fire', v)} />
      <ToggleRow label="Snowfall" sub="Snow outside the window" on={R.snow} onToggle={(v) => set('room', 'snow', v)} />
      <ToggleRow label="Turn the tree slowly" sub="Pauses while you decorate" on={R.spin} onToggle={(v) => set('room', 'spin', v)} />
      <Group label="Photo size">
        <select value={R.exportSize} onChange={(e) => set('room', 'exportSize', e.target.value, { noCommit: true })}>
          {Object.keys(EXPORT_SIZES).map((k) => <option key={k} value={k}>{EXPORT_SIZES[k][2]}</option>)}
        </select>
      </Group>
      <p className="lead">Keys: <b>L</b> lights out · <b>S</b> photo · <b>R</b> surprise · <b>H</b> panel · <b>Ctrl+Z</b> undo</p>
    </>
  );
}
