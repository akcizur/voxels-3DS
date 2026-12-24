import { LAYER_HEIGHT, effectiveSize } from './GridMath.js';

let taskSequence = 0;

export class ExportService {
  constructor() {
    this.worker = null;
    this.pending = new Map();
  }

  getWorker() {
    if (this.worker) return this.worker;
    this.worker = new Worker(new URL('./export.worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event) => {
      const { id, ok, buffer, error } = event.data;
      const task = this.pending.get(id);
      if (!task) return;
      this.pending.delete(id);
      ok ? task.resolve(buffer) : task.reject(new Error(error || 'Export selhal.'));
    };
    this.worker.onerror = (error) => {
      for (const task of this.pending.values()) task.reject(error);
      this.pending.clear();
    };
    return this.worker;
  }

  prepare(blocks) {
    return blocks.filter((block) => block.visible !== false).map((block) => {
      const size = effectiveSize(block.part, block.rotation);
      return {
        id: block.id,
        x: block.grid[0],
        y: block.grid[1] * LAYER_HEIGHT,
        z: block.grid[2],
        gx: block.grid[0],
        gy: block.grid[1],
        gz: block.grid[2],
        width: size.width,
        height: size.height * LAYER_HEIGHT,
        heightLayers: size.height,
        depth: size.depth,
        color: block.color,
      };
    });
  }

  async export(blocks, format, unitScaleMm = 8) {
    if (!['glb', 'stl'].includes(format)) throw new Error('Neznámý formát.');
    const payload = this.prepare(blocks);
    if (!payload.length) throw new Error('Scéna neobsahuje žádné viditelné díly k exportu.');
    const worker = this.getWorker();
    const id = ++taskSequence;
    const buffer = await new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ id, format, blocks: payload, unitScaleMm });
    });
    const mime = format === 'glb' ? 'model/gltf-binary' : 'model/stl';
    const extension = format;
    return { blob: new Blob([buffer], { type: mime }), filename: `real3d-stavba.${extension}` };
  }

  terminate() {
    this.worker?.terminate();
    this.worker = null;
    for (const task of this.pending.values()) task.reject(new Error('Export byl přerušen.'));
    this.pending.clear();
  }
}
