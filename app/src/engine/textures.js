// Room photo textures (CC0, Poly Haven, see assets/CREDITS.md), bundled into the page as data URIs.
// Browsers refuse to upload file:// images to WebGL, so the single-file build must carry them inline.
const files = import.meta.glob('../../../assets/tex/*.jpg', { eager: true, query: '?inline', import: 'default' });

export const TEXTURES = {};
for (const path in files) TEXTURES[path.split('/').pop().replace(/\.jpg$/, '')] = files[path];
