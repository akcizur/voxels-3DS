import test from 'node:test';
import assert from 'node:assert/strict';
import { ExportService } from '../src/core/ExportService.js';
import { makeBlock } from '../src/core/GridMath.js';

test('export payload contains only visible blocks with matching world dimensions', () => {
  const service = new ExportService();
  const visible = makeBlock('brick2x1', [2, 4, -1], 1, '#123456');
  const hidden = { ...makeBlock('brick1x1'), visible: false };

  assert.deepEqual(service.prepare([visible, hidden]), [{
    id: visible.id,
    x: 2,
    y: 2,
    z: -1,
    gx: 2,
    gy: 4,
    gz: -1,
    width: 1,
    height: 1,
    heightLayers: 2,
    depth: 2,
    color: '#123456',
  }]);
});

test('export rejects an empty or fully hidden scene before starting a worker', async () => {
  const service = new ExportService();
  const hidden = { ...makeBlock('brick1x1'), visible: false };

  await assert.rejects(service.export([], 'glb'), /žádné viditelné díly/);
  await assert.rejects(service.export([hidden], 'stl'), /žádné viditelné díly/);
  assert.equal(service.worker, null);
});
