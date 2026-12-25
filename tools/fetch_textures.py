#!/usr/bin/env python3
"""Download the CC0 room textures from Poly Haven and prepare them for the app.

Run once (needs internet and Pillow):  python tools/fetch_textures.py
Raw downloads are cached in tools/.cache/; processed JPGs go to assets/tex/.
build.py packs assets/tex/*.jpg into assets/textures.js so index.html works offline by double-click.
All textures are CC0 (public domain) from https://polyhaven.com.
"""
import io, json, sys, urllib.request
from pathlib import Path
from PIL import Image, ImageEnhance, ImageOps

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / 'tools' / '.cache'
OUT = ROOT / 'assets' / 'tex'
UA = {'User-Agent': 'christmas-tree-builder texture fetch'}

# name: (poly haven id, {map: resolution}, output size, tint/colour processing)
TEXTURES = {
    # big rounded fieldstones with dark recessed mortar, for the chimney (a little greyer)
    'stone':    ('stone_wall',           {'diff': '2k', 'nor_gl': '2k', 'arm': '1k'}, 2048, ('desat', 0.7)),
    'brick':    ('red_brick',            {'diff': '1k', 'nor_gl': '1k', 'arm': '1k'}, 1024, None),
    'floor':    ('wood_floor',           {'diff': '2k', 'nor_gl': '2k', 'arm': '1k'}, 2048, None),
    'plaster':  ('painted_plaster_wall', {'diff': '1k', 'nor_gl': '1k'},              1024, None),
    'leather':  ('brown_leather',        {'diff': '1k', 'nor_gl': '1k', 'arm': '1k'}, 1024, None),
    'linen':    ('rough_linen',          {'diff': '1k', 'nor_gl': '1k'},              1024, ('gray', (232, 222, 204))),
    'hessian':  ('hessian_230',          {'diff': '1k', 'nor_gl': '1k'},              1024, None),
    'knit':     ('knitted_fleece',       {'diff': '1k', 'nor_gl': '1k'},              1024, ('gray', (226, 214, 192))),
    'beam':     ('rough_wood',           {'diff': '1k', 'nor_gl': '1k', 'arm': '1k'}, 1024, ('warm', (1.18, 0.98, 0.78))),
    'darkwood': ('dark_wood',            {'diff': '1k', 'nor_gl': '1k'},              1024, None),
    'bark':     ('pine_bark',            {'diff': '1k', 'nor_gl': '1k'},              1024, None),
}


def get(url):
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / url.rsplit('/', 1)[-1]
    if not f.exists():
        print('  download', url)
        f.write_bytes(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read())
    return Image.open(io.BytesIO(f.read_bytes()))


def process(img, kind, tint):
    img = img.convert('RGB')
    if kind != 'diff' or not tint:
        return img
    mode, val = tint
    if mode == 'gray':      # keep the weave detail, replace the hue
        g = ImageOps.grayscale(img)
        g = ImageOps.autocontrast(g, cutoff=1)
        g = ImageEnhance.Contrast(g).enhance(0.55)
        return ImageOps.colorize(g, black=tuple(int(c * 0.55) for c in val), white=val)
    if mode == 'desat':     # keep the colour, just less of it
        return ImageEnhance.Color(img).enhance(val)
    if mode == 'warm':      # per-channel gain
        r, gch, b = img.split()
        r = r.point(lambda v: min(255, int(v * val[0])))
        gch = gch.point(lambda v: min(255, int(v * val[1])))
        b = b.point(lambda v: min(255, int(v * val[2])))
        return Image.merge('RGB', (r, gch, b))
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    credits = []
    for name, (pid, maps, size, tint) in TEXTURES.items():
        print(name, '<-', pid)
        files = json.loads(urllib.request.urlopen(urllib.request.Request(f'https://api.polyhaven.com/files/{pid}', headers=UA), timeout=60).read())
        key = {'diff': 'Diffuse', 'nor_gl': 'nor_gl', 'arm': 'arm'}
        for m, res in maps.items():
            url = files[key[m]][res]['jpg']['url']
            img = process(get(url), m, tint)
            s = min(size if m != 'arm' else 1024, img.width)
            if img.width != s:
                img = img.resize((s, s), Image.LANCZOS)
            out = OUT / f'{name}_{m}.jpg'
            img.save(out, 'JPEG', quality=84 if m == 'diff' else 90, optimize=True, progressive=False)
            print('   ', out.name, f'{out.stat().st_size // 1024} KB')
        credits.append(f'| {name} | [{pid}](https://polyhaven.com/a/{pid}) |')
    (ROOT / 'assets' / 'CREDITS.md').write_text(
        '# Texture credits\n\nAll room textures are CC0 (public domain) from [Poly Haven](https://polyhaven.com).\n'
        'Some are resized or re-tinted by `tools/fetch_textures.py`.\n\n| Used for | Poly Haven asset |\n|---|---|\n'
        + '\n'.join(credits) + '\n', encoding='utf-8')
    total = sum(f.stat().st_size for f in OUT.glob('*.jpg'))
    print(f'total {total / 1e6:.1f} MB in {OUT}')


if __name__ == '__main__':
    sys.exit(main())
