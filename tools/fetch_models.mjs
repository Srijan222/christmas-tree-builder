#!/usr/bin/env node
/* Download the CC0 room props from Poly Haven and pack them for the single-file build.
   Run once (needs internet):  node tools/fetch_models.mjs [name ...]
   Each model's 1k glTF is cached in tools/.cache/models/, its textures shrunk to JPEG and the
   result written as one GLB to assets/models/<name>.glb (the app inlines these at build time).
   All models are CC0 (public domain) from https://polyhaven.com. */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, textureCompress } from '@gltf-transform/functions';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'models');
const OUT = path.join(ROOT, 'assets', 'models');
// name in the app: Poly Haven id, texture size
export const MODELS = {
  clock:    { id: 'mantel_clock_01',           tex: 512 },
  lantern:  { id: 'wooden_lantern_01',         tex: 512 },
  sidetable:{ id: 'side_table_tall_01',        tex: 512 },
  oillamp:  { id: 'vintage_oil_lamp',          tex: 512 },
  frame:    { id: 'standing_picture_frame_01', tex: 256 },
  basket:   { id: 'wicker_basket_02',          tex: 512 },
  ottoman:  { id: 'Ottoman_01',                tex: 512 },
};
const UA = { 'User-Agent': 'christmas-tree-builder model fetch' };

async function download(url, file) {
  try { await fs.access(file); return; } catch { /* not cached yet */ }
  console.log('  download', url);
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, Buffer.from(await r.arrayBuffer()));
}

async function main() {
  const only = process.argv.slice(2);
  await fs.mkdir(OUT, { recursive: true });
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), credits = [];
  for (const [name, m] of Object.entries(MODELS)) {
    credits.push(`| ${name} | [${m.id}](https://polyhaven.com/a/${m.id}) |`);
    if (only.length && !only.includes(name)) continue;
    console.log(name, '<-', m.id);
    const files = await (await fetch(`https://api.polyhaven.com/files/${m.id}`, { headers: UA })).json();
    const g = files.gltf['1k'].gltf, dir = path.join(CACHE, m.id), main = path.join(dir, path.basename(g.url));
    await download(g.url, main);
    for (const [rel, f] of Object.entries(g.include)) await download(f.url, path.join(dir, rel));
    const doc = await io.read(main);
    // textures to JPEG; ones a material reads alpha from keep their format and are only resized
    await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [m.tex, m.tex], quality: 80 }),
      textureCompress({ encoder: sharp, resize: [m.tex, m.tex], quality: 80 }));
    const glb = await io.writeBinary(doc);
    const out = path.join(OUT, `${name}.glb`);
    await fs.writeFile(out, glb);
    console.log('   ', path.basename(out), `${Math.round(glb.byteLength / 1024)} KB`);
  }
  await fs.writeFile(path.join(OUT, 'CREDITS.md'),
    '# Model credits\n\nAll room props are CC0 (public domain) from [Poly Haven](https://polyhaven.com).\n'
    + 'Textures are resized by `tools/fetch_models.mjs`.\n\n| Used for | Poly Haven asset |\n|---|---|\n' + credits.join('\n') + '\n');
}
main().catch((e) => { console.error(e); process.exit(1); });
