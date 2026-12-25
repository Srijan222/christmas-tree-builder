# Texture credits

All room textures are CC0 (public domain) from [Poly Haven](https://polyhaven.com).
Some are resized or re-tinted by `tools/fetch_textures.py`.

| Used for | Poly Haven asset |
|---|---|
| stone | [stone_wall](https://polyhaven.com/a/stone_wall) |
| brick | [red_brick](https://polyhaven.com/a/red_brick) |
| floor | [wood_floor](https://polyhaven.com/a/wood_floor) |
| plaster | [painted_plaster_wall](https://polyhaven.com/a/painted_plaster_wall) |
| leather | [brown_leather](https://polyhaven.com/a/brown_leather) |
| linen | [rough_linen](https://polyhaven.com/a/rough_linen) |
| hessian | [hessian_230](https://polyhaven.com/a/hessian_230) |
| knit | [knitted_fleece](https://polyhaven.com/a/knitted_fleece) |
| beam | [rough_wood](https://polyhaven.com/a/rough_wood) |
| darkwood | [dark_wood](https://polyhaven.com/a/dark_wood) |
| bark | [pine_bark](https://polyhaven.com/a/pine_bark) |

# Path tracer credits

The Photoreal render bundles these libraries and weights into `index.html`:

| What | Source | Licence |
|---|---|---|
| denoiser weights `weights/rt_hdr_alb_nrm_small.tza` | [Intel Open Image Denoise](https://github.com/RenderKit/oidn), copied from [oidn-webgpu](https://github.com/pissang/oidn-webgpu/tree/main/weights) | Apache-2.0, Copyright Intel Corporation |
| denoiser runtime | [oidn-webgpu](https://github.com/pissang/oidn-webgpu) 0.7.1 | MIT |
| path tracer | [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer) 0.0.31 | MIT |
| ray acceleration | [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) 0.10.1 | MIT |
| renderer | [three.js](https://threejs.org) 0.188.0 (WebGPU build) | MIT |
