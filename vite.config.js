// npm run dev   -> local dev server with hot reload (http://localhost:5173)
// npm run build -> one self-contained index.html in this folder (engine, code and textures inlined)
//                  that opens by double-click, no server needed
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

const here = import.meta.dirname, tmp = resolve(here, '.build');

// Vite builds into .build/ (what `npm run preview` serves), then the single file is copied next to
// this config
// The inlined app script (about 20 MB) lands in <head>; nothing on the page shows until a browser has
// read past it. Moved to the end of <body> (module scripts run after parsing either way), the
// loading screen in index.html paints from the first few kilobytes instead.
const scriptLast = {
  name: 'script-last',
  apply: 'build',
  enforce: 'post',
  closeBundle() {
    const file = resolve(tmp, 'index.html');
    let html = readFileSync(file, 'utf8');
    const a = html.indexOf('<script type="module"'), b = a < 0 ? -1 : html.indexOf('</script>', a);
    if (a >= 0 && b > a && a < html.indexOf('</head>')) {
      const tag = html.slice(a, b + 9);
      html = html.slice(0, a) + html.slice(b + 9);
      html = html.replace('</body>', () => tag + '\n</body>');
      writeFileSync(file, html);
    }
    copyFileSync(file, resolve(here, 'index.html'));
    // deploy/: what Cloudflare Pages serves (npx wrangler pages deploy deploy). One file, under the
    // 25 MiB a Pages file may be; Cloudflare compresses it (about 14 MB on the wire).
    const out = resolve(here, 'deploy');
    mkdirSync(out, { recursive: true });
    copyFileSync(file, resolve(out, 'index.html'));
    writeFileSync(resolve(out, '_headers'), [
      '/*',
      '  X-Content-Type-Options: nosniff',
      '  Referrer-Policy: strict-origin-when-cross-origin',
      '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
      '  Cache-Control: public, max-age=300, must-revalidate',
      '',
    ].join('\n'));
  },
};

export default defineConfig({
  root: 'app',
  base: './',
  plugins: [react(), viteSingleFile({ removeViteModuleLoader: true }), scriptLast],
  // CC0 room props (assets/models) and the denoiser weights (assets/weights), inlined like the textures
  assetsInclude: ['**/*.glb', '**/*.tza'],
  build: {
    outDir: tmp,
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 40_000,
    reportCompressedSize: false,
  },
});
