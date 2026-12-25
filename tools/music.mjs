// "Jingle Bells" (James Lord Pierpont, 1857, public domain), synthesised for the promo: celesta
// melody, warm pad, bass, sleigh bells, a soft kick in the choruses, and a reverb. 120 bpm, so a
// bar is exactly 2 s and the video's cuts can land on bars.
// Usage: node tools/music.mjs <out.wav>
// Form: intro 2 bars | verse 16 | chorus 16 | chorus (second half) 8 | outro 2 = 44 bars, 88 s.
import { writeFileSync } from 'node:fs';
const SR = 44100, BPM = 120, BEAT = 60 / BPM, BAR = 4 * BEAT;
const OUT = process.argv[2] || 'music.wav';
const BARS = 44, LEN = Math.ceil((BARS * BAR + 3) * SR);
const L = new Float32Array(LEN), R = new Float32Array(LEN);
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const hz = (n) => { const m = /^([A-G])(#|b)?(\d)$/.exec(n); const s = NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (+m[3] + 1); return 440 * Math.pow(2, (s - 69) / 12); };
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---- the score ----
const VERSE = [
  [['G4', 1], ['E5', 1], ['D5', 1], ['C5', 1]], [['G4', 3], ['G4', 0.5], ['G4', 0.5]], [['G4', 1], ['E5', 1], ['D5', 1], ['C5', 1]], [['A4', 4]],
  [['A4', 1], ['F5', 1], ['E5', 1], ['D5', 1]], [['B4', 4]], [['G5', 1], ['G5', 1], ['F5', 1], ['D5', 1]], [['E5', 4]],
  [['G4', 1], ['E5', 1], ['D5', 1], ['C5', 1]], [['G4', 4]], [['G4', 1], ['E5', 1], ['D5', 1], ['C5', 1]], [['A4', 3], ['A4', 1]],
  [['A4', 1], ['F5', 1], ['E5', 1], ['D5', 1]], [['G5', 1], ['G5', 1], ['G5', 1], ['G5', 1]], [['A5', 1], ['G5', 1], ['F5', 1], ['D5', 1]], [['C5', 2], ['G5', 2]],
];
const VERSE_CH = ['C', 'C', 'C', 'F', 'F', 'G', 'G', 'C', 'C', 'C', 'C', 'F', 'F', 'G', 'G7', 'C'];
const CH_A = [[['E5', 1], ['E5', 1], ['E5', 2]], [['E5', 1], ['E5', 1], ['E5', 2]], [['E5', 1], ['G5', 1], ['C5', 1.5], ['D5', 0.5]], [['E5', 4]]];
const CHORUS = [
  ...CH_A,
  [['F5', 1], ['F5', 1], ['F5', 1.5], ['F5', 0.5]], [['F5', 1], ['E5', 1], ['E5', 1], ['E5', 0.5], ['E5', 0.5]], [['E5', 1], ['D5', 1], ['D5', 1], ['E5', 1]], [['D5', 2], ['G5', 2]],
  ...CH_A,
  [['F5', 1], ['F5', 1], ['F5', 1], ['F5', 1]], [['F5', 1], ['E5', 1], ['E5', 1], ['E5', 0.5], ['E5', 0.5]], [['G5', 1], ['G5', 1], ['F5', 1], ['D5', 1]], [['C5', 4]],
];
const CHORUS_CH = ['C', 'C', 'C', 'C', 'F', 'C', 'D7', 'G', 'C', 'C', 'C', 'C', 'F', 'C', 'G7', 'C'];
const CHORD = { C: ['C3', 'E3', 'G3', 'C4'], F: ['F2', 'A3', 'C4', 'F3'], G: ['G2', 'B3', 'D4', 'G3'], G7: ['G2', 'B3', 'F4', 'D4'], D7: ['D3', 'F#3', 'A3', 'C4'] };
const ROOT = { C: ['C2', 'G2'], F: ['F2', 'C3'], G: ['G2', 'D3'], G7: ['G2', 'D3'], D7: ['D2', 'A2'] };
// [bar index, melody bar or null, chord, section]
const plan = [];
plan.push([null, 'C', 'intro'], [null, 'G7', 'intro']);
VERSE.forEach((m, i) => plan.push([m, VERSE_CH[i], 'verse']));
CHORUS.forEach((m, i) => plan.push([m, CHORUS_CH[i], 'chorus']));
CHORUS.slice(8).forEach((m, i) => plan.push([m, CHORUS_CH[8 + i], 'chorus2']));
plan.push([null, 'C', 'outro'], [null, 'C', 'outro']);

// ---- instruments (mono voices added with a pan) ----
const add = (t0, buf, pan = 0, gain = 1) => {
  const i0 = Math.round(t0 * SR), gl = Math.cos((pan + 1) * Math.PI / 4) * gain, gr = Math.sin((pan + 1) * Math.PI / 4) * gain;
  for (let i = 0; i < buf.length && i0 + i < LEN; i++) { if (i0 + i < 0) continue; L[i0 + i] += buf[i] * gl; R[i0 + i] += buf[i] * gr; }
};
// celesta / music box: a few partials (one inharmonic, like a struck bar), quick attack, long decay
function celesta(f, dur, vel = 1) {
  const n = Math.round((dur + 1.6) * SR), b = new Float32Array(n);
  const parts = [[1, 1, 0.9], [2, 0.38, 0.45], [3, 0.12, 0.3], [4.16, 0.1, 0.12], [5.43, 0.04, 0.08]];
  for (let i = 0; i < n; i++) {
    const t = i / SR, a = Math.min(1, t / 0.004);
    let v = 0; for (const [k, g, tau] of parts) v += g * Math.sin(2 * Math.PI * f * k * t) * Math.exp(-t / (tau * (1 + 220 / f)));
    const rel = t > dur + 0.25 ? Math.exp(-(t - dur - 0.25) / 0.25) : 1;
    b[i] = v * a * rel * vel;
  }
  return b;
}
// warm pad: detuned soft saw (a few harmonics), slow swell
function pad(f, dur, vel = 1) {
  const n = Math.round((dur + 0.8) * SR), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR, a = Math.min(1, t / 0.35), rel = t > dur ? Math.exp(-(t - dur) / 0.3) : 1;
    let v = 0; for (const d of [-0.004, 0.004]) for (let k = 1; k <= 5; k++) v += Math.sin(2 * Math.PI * f * (1 + d) * k * t + k) / (k * k);
    b[i] = v * a * rel * vel * 0.5;
  }
  return b;
}
function bass(f, dur, vel = 1) {
  const n = Math.round((dur + 0.3) * SR), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / SR, e = Math.min(1, t / 0.006) * Math.exp(-t / 0.5) * (t > dur ? Math.exp(-(t - dur) / 0.08) : 1); b[i] = (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)) * e * vel; }
  return b;
}
function kick(vel = 1) {
  const n = Math.round(0.4 * SR), b = new Float32Array(n); let ph = 0;
  for (let i = 0; i < n; i++) { const t = i / SR, f = 45 + 90 * Math.exp(-t / 0.04); ph += 2 * Math.PI * f / SR; b[i] = Math.sin(ph) * Math.exp(-t / 0.16) * vel; }
  return b;
}
// sleigh bells: bright noise with shimmering partials, a short shake
function bells(vel = 1) {
  const n = Math.round(0.22 * SR), b = new Float32Array(n); let prev = 0;
  const fr = [5200, 6900, 8300, 9700].map((f) => f * (0.97 + rnd() * 0.06));
  for (let i = 0; i < n; i++) {
    const t = i / SR, e = Math.min(1, t / 0.003) * Math.exp(-t / 0.05), x = rnd() * 2 - 1, hp = x - prev; prev = x;
    let v = hp * 0.5; for (const f of fr) v += 0.25 * Math.sin(2 * Math.PI * f * t) * (rnd() * 0.6 + 0.4);
    b[i] = v * e * vel;
  }
  return b;
}

// ---- perform ----
plan.forEach(([mel, ch, sec], bar) => {
  const t0 = bar * BAR, big = sec === 'chorus' || sec === 'chorus2';
  // pad chord
  for (const n of CHORD[ch]) add(t0, pad(hz(n), BAR * 0.98, big ? 0.06 : 0.05), (rnd() - 0.5) * 0.6);
  // bass on beats 1 and 3 (root, fifth); not in the first intro bar
  if (!(sec === 'intro' && bar === 0) && !(sec === 'outro' && bar === BARS - 1)) {
    add(t0, bass(hz(ROOT[ch][0]), BEAT * 1.6, 0.22), 0); add(t0 + 2 * BEAT, bass(hz(ROOT[ch][1]), BEAT * 1.6, 0.18), 0);
  }
  // sleigh bells: quarters in the verse, eighths in the choruses, accents on 2 and 4
  if (sec !== 'outro' || bar === BARS - 2) {
    const step = big || sec === 'intro' ? 0.5 : 1;
    for (let b = 0; b < 4; b += step) add(t0 + b * BEAT + (rnd() - 0.5) * 0.006, bells((b % 2 === 1 ? 0.55 : 0.32) * (big ? 1 : 0.75)), 0.35);
  }
  if (big) { add(t0, kick(0.5)); add(t0 + 2 * BEAT, kick(0.4)); }
  // intro and outro: rising arpeggios on the celesta
  if (sec === 'intro' || sec === 'outro') {
    const ar = ch === 'G7' ? ['G4', 'B4', 'D5', 'F5', 'G5', 'F5', 'D5', 'B4'] : ['C5', 'E5', 'G5', 'C6', 'E6', 'C6', 'G5', 'E5'];
    const last = sec === 'outro' && bar === BARS - 1;
    (last ? ['C5', 'E5', 'G5', 'C6'] : ar).forEach((n, i) => add(t0 + i * (last ? 0.12 : BEAT / 2), celesta(hz(n), last ? 3 : 0.4, last ? 0.32 : 0.22), (i % 2 ? 0.3 : -0.3)));
  }
  // melody: celesta, doubled an octave down softly in the choruses
  if (mel) {
    let b = 0;
    for (const [n, d] of mel) {
      const f = hz(n), acc = b === 0 ? 1 : b === 2 ? 0.9 : 0.8;
      add(t0 + b * BEAT, celesta(f, d * BEAT * 0.95, 0.34 * acc), -0.1);
      if (big) add(t0 + b * BEAT, celesta(f / 2, d * BEAT * 0.95, 0.14 * acc), 0.15);
      b += d;
    }
  }
});

// ---- reverb (Schroeder/Freeverb style), per channel with slightly different lengths ----
function reverb(x, spread) {
  const combs = [1557, 1617, 1491, 1422, 1277, 1356].map((d) => ({ d: d + spread, buf: new Float32Array(d + spread), i: 0, lp: 0 }));
  const aps = [556, 441, 341, 225].map((d) => ({ d: d + spread, buf: new Float32Array(d + spread), i: 0 }));
  const y = new Float32Array(x.length), fb = 0.83, damp = 0.25;
  for (let n = 0; n < x.length; n++) {
    let s = 0; const inp = x[n] * 0.015;
    for (const c of combs) { const o = c.buf[c.i]; c.lp = o * (1 - damp) + c.lp * damp; c.buf[c.i] = inp + c.lp * fb; c.i = (c.i + 1) % c.d; s += o; }
    for (const a of aps) { const o = a.buf[a.i]; const v = -s + o; a.buf[a.i] = s + o * 0.5; a.i = (a.i + 1) % a.d; s = v; }
    y[n] = s;
  }
  return y;
}
const wl = reverb(L, 0), wr = reverb(R, 23);
let peak = 0;
for (let i = 0; i < LEN; i++) { L[i] = L[i] * 0.82 + wl[i] * 1.1; R[i] = R[i] * 0.82 + wr[i] * 1.1; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
// normalise to -1 dB, soft-clip for safety, fade the tail
const g = 0.89 / peak, fadeAt = LEN - 1.5 * SR;
const pcm = Buffer.alloc(LEN * 4);
for (let i = 0; i < LEN; i++) {
  const f = i > fadeAt ? Math.max(0, 1 - (i - fadeAt) / (1.5 * SR)) : 1;
  pcm.writeInt16LE(Math.round(Math.tanh(L[i] * g) * f * 32767), i * 4); pcm.writeInt16LE(Math.round(Math.tanh(R[i] * g) * f * 32767), i * 4 + 2);
}
const h = Buffer.alloc(44);
h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
writeFileSync(OUT, Buffer.concat([h, pcm]));
console.log(`${OUT}: ${(LEN / SR).toFixed(1)} s, peak gain ${g.toFixed(2)}`);
