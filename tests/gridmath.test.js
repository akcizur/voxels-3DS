import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, effectiveSize, snapAnchor, makeBlock, buildOccupancy, validatePlacement, packCell, rotateBlock90 } from '../src/core/GridMath.js';
import { buildVoxelSurface } from '../src/core/VoxelSurface.js';

test('90° rotation swaps rectangular footprints', () => {
  assert.deepEqual(effectiveSize('brick2x1', 0), { width: 2, depth: 1, height: 2 });
  assert.deepEqual(effectiveSize('brick2x1', 1), { width: 1, depth: 2, height: 2 });
  assert.deepEqual(effectiveSize('brick2x2', 1), { width: 2, depth: 2, height: 2 });
});

test('parity-aware anchor snapping keeps block edges on integer grid lines', () => {
  assert.equal(snapAnchor(0.5, 1), 0);
  assert.equal(snapAnchor(1.0, 2), 0);
  assert.equal(snapAnchor(-0.5, 1), -1);
  assert.equal(snapAnchor(-1.0, 2), -2);
});

test('packed cell keys are stable, unsigned and distinct', () => {
  const a = packCell(0, 0, 0);
  const b = packCell(0, 0, 1);
  assert.equal(Number.isInteger(a), true);
  assert.equal(a >= 0, true);
  assert.notEqual(a, b);
  assert.equal(packCell(512, 0, 0), null);
});

test('placement detects occupied cells and requires at least one support cell', () => {
  const base = makeBlock('brick2x2', [0, 0, 0]);
  const blocks = [base];
  const occupancy = buildOccupancy(blocks);
  const overlap = makeBlock('brick1x1', [0, 0, 0]);
  assert.equal(validatePlacement(overlap, blocks, occupancy).valid, false);
  const floating = makeBlock('brick1x1', [5, 2, 5]);
  assert.equal(validatePlacement(floating, blocks, occupancy).reason, 'Díl nemá oporu.');
  const supported = makeBlock('brick2x1', [1, 2, 0]);
  assert.equal(validatePlacement(supported, blocks, occupancy).valid, true);
});

test('plate height is half a full block in layer units', () => {
  assert.equal(PARTS.plate2x2.height, 1);
  assert.equal(PARTS.brick1x1.height, 2);
});

test('four quarter turns preserve the anchored grid footprint', () => {
  const original = makeBlock('brick2x1', [4, 2, -3]);
  let rotated = original;
  for (let i = 0; i < 4; i += 1) rotated = rotateBlock90(rotated);
  assert.deepEqual(rotated.grid, original.grid);
  assert.equal(rotated.rotation, original.rotation);
  assert.deepEqual(effectiveSize('brick2x1', 1), { width: 1, depth: 2, height: 2 });
});

test('1×1, 2×1, rotated 2×1 and 2×2 footprints report cell collisions', () => {
  const occupied = makeBlock('brick1x1', [0, 0, 1]);
  const list = [occupied];
  const map = buildOccupancy(list);
  const oneByOne = makeBlock('brick1x1', [0, 0, 1]);
  const twoByOne = makeBlock('brick2x1', [0, 0, 0]);
  const rotatedTwoByOne = makeBlock('brick2x1', [0, 0, 0], 1);
  const twoByTwo = makeBlock('brick2x2', [0, 0, 0]);
  assert.equal(validatePlacement(oneByOne, list, map).valid, false);
  assert.equal(validatePlacement(twoByOne, list, map).valid, true);
  assert.equal(validatePlacement(rotatedTwoByOne, list, map).valid, false);
  assert.equal(validatePlacement(twoByTwo, list, map).valid, false);
});

test('snapping maps integer-aligned anchors exactly on positive and negative axes', () => {
  for (let anchor = -12; anchor <= 12; anchor += 1) {
    for (const size of [1, 2]) {
      assert.equal(snapAnchor(anchor + size / 2, size), anchor);
    }
  }
});

test('STL voxel surface removes internal faces between adjacent cells', () => {
  const one = buildVoxelSurface([{ gx: 0, gy: 0, gz: 0, width: 1, heightLayers: 1, depth: 1 }]);
  const two = buildVoxelSurface([
    { gx: 0, gy: 0, gz: 0, width: 1, heightLayers: 1, depth: 1 },
    { gx: 1, gy: 0, gz: 0, width: 1, heightLayers: 1, depth: 1 },
  ]);
  assert.equal(one.length / 18, 6);
  assert.equal(two.length / 18, 10);
  assert.equal(Math.max(...two.filter((_, index) => index % 3 === 1)), 0.5);
  assert.equal(Math.max(...two.filter((_, index) => index % 3 === 0)), 2);
});

test('STL voxel surface merges touching logical blocks and rejects an empty scene', () => {
  const joined = buildVoxelSurface([{ gx: 0, gy: 0, gz: 0, width: 2, heightLayers: 1, depth: 1 }]);
  assert.equal(joined.length / 18, 10);
  assert.throws(() => buildVoxelSurface([]), /tisknutelný objem/);
});
