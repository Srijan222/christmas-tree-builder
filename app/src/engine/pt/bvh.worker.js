// Builds one geometry's BVH off the main thread (5 M triangles froze the page for 7 s or more).
// The same protocol as three-mesh-bvh's generateMeshBVH.worker.js (MIT), bundled inline by Vite so
// it also runs from the single-file page opened from disk.
import { BufferGeometry, BufferAttribute } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

self.onmessage = ({ data }) => {
  const { index, position, normalized, options } = data;
  let last = -Infinity;
  try {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3, normalized));
    if (index) geometry.setIndex(new BufferAttribute(index, 1, false));
    for (const g of options.groups || []) geometry.addGroup(g.start, g.count, g.materialIndex);
    if (options.includedProgressCallback) {
      options.onProgress = (p) => {
        const now = performance.now();
        if (now - last >= 50 && p < 1) { self.postMessage({ progress: Math.min(1, p) }); last = now; }
      };
    }
    const bvh = new MeshBVH(geometry, options);
    const serialized = MeshBVH.serialize(bvh, { cloneBuffers: false });
    const transfer = [position.buffer, ...serialized.roots];
    if (serialized.index) transfer.push(serialized.index.buffer);
    if (serialized.indirectBuffer) transfer.push(serialized.indirectBuffer.buffer);
    self.postMessage({ serialized, progress: 1 }, transfer.filter((b) => typeof SharedArrayBuffer === 'undefined' || !(b instanceof SharedArrayBuffer)));
  } catch (error) {
    self.postMessage({ error: String(error && error.message || error), progress: 1 });
  }
};
self.postMessage({ type: 'ready' });
