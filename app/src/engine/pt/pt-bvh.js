import { Box3, BufferAttribute } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import BVHWorkerScript from './bvh.worker.js?worker&inline';

/* The worker class three-gpu-pathtracer's setBVHWorker() expects: `generate(geometry, options)`
   resolves with a MeshBVH built in a worker, `dispose()` ends it. Modelled on three-mesh-bvh's
   GenerateMeshBVHWorker (not imported: its fallback loads worker files by URL, which the
   single-file build doesn't have). The geometry's arrays are copied, so it stays usable. */
export class InlineBVHWorker {
  constructor() {
    this.worker = new BVHWorkerScript();
    this.ready = new Promise((resolve, reject) => {
      this.worker.onmessage = ({ data }) => { if (data && data.type === 'ready') resolve(); };
      this.worker.onerror = (e) => { e.preventDefault(); reject(new Error(e.message || 'the BVH worker failed to load')); };
    });
    this.ready.catch(() => {});
  }
  async generate(geometry, options = {}) {
    await this.ready;
    const { onProgress, ...opts } = options;
    const index = geometry.index ? geometry.index.array.slice() : null;
    const position = geometry.attributes.position.array.slice();
    return new Promise((resolve, reject) => {
      const w = this.worker;
      w.onerror = (e) => { e.preventDefault(); reject(new Error(e.message || 'the BVH worker failed')); };
      w.onmessage = ({ data }) => {
        if (data.error) { reject(new Error(data.error)); return; }
        if (!data.serialized) { if (onProgress) onProgress(data.progress); return; }
        const bvh = MeshBVH.deserialize(data.serialized, geometry, { setIndex: false });
        // the build reorders the triangles: write the new order back (an indirect BVH keeps it apart)
        if (data.serialized.index) {
          if (!geometry.index) geometry.setIndex(new BufferAttribute(data.serialized.index, 1, false));
          else if (!bvh.indirect) geometry.index.array.set(data.serialized.index);
        }
        if (opts.setBoundingBox !== false) geometry.boundingBox = bvh.getBoundingBox(new Box3());
        if (onProgress) onProgress(1);
        resolve(bvh);
      };
      w.postMessage({
        index, position, normalized: geometry.attributes.position.normalized,
        options: { ...opts, range: null, onProgress: null, includedProgressCallback: !!onProgress, groups: geometry.groups.map((g) => ({ ...g })) },
      }, index ? [position.buffer, index.buffer] : [position.buffer]);
    });
  }
  dispose() { this.worker.terminate(); }
}

// whether workers start here (a page from disk can refuse them); checked once
let probe = null;
export function bvhWorkersWork() {
  if (!probe) {
    probe = new Promise((resolve) => {
      let w = null;
      const t = setTimeout(() => { if (w) w.dispose(); resolve(false); }, 4000);
      try { w = new InlineBVHWorker(); } catch (e) { clearTimeout(t); resolve(false); return; }
      w.ready.then(() => { clearTimeout(t); w.dispose(); resolve(true); }, () => { clearTimeout(t); w.dispose(); resolve(false); });
    });
  }
  return probe;
}
