const keyOf = (x, y, z) => `${x},${y},${z}`;

/**
 * Builds a watertight voxel surface from integer grid cells.
 * Input blocks use grid-cell dimensions: gx/gy/gz, width/depth and heightLayers.
 * Output is a flat Float32Array of non-indexed triangle positions.
 */
export function buildVoxelSurface(blocks, cellHeight = 0.5) {
  const occupied = new Set();
  for (const block of blocks) {
    for (let x = block.gx; x < block.gx + block.width; x += 1) {
      for (let y = block.gy; y < block.gy + block.heightLayers; y += 1) {
        for (let z = block.gz; z < block.gz + block.depth; z += 1) occupied.add(keyOf(x, y, z));
      }
    }
  }

  const faces = [
    { direction: [1, 0, 0], points: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
    { direction: [-1, 0, 0], points: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]] },
    { direction: [0, 1, 0], points: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
    { direction: [0, -1, 0], points: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
    { direction: [0, 0, 1], points: [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]] },
    { direction: [0, 0, -1], points: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
  ];
  const positions = [];
  const emit = (point, x, y, z) => {
    positions.push(x + point[0], (y + point[1]) * cellHeight, z + point[2]);
  };

  for (const key of occupied) {
    const [x, y, z] = key.split(',').map(Number);
    for (const face of faces) {
      const neighbor = keyOf(x + face.direction[0], y + face.direction[1], z + face.direction[2]);
      if (occupied.has(neighbor)) continue;
      const [a, b, c, d] = face.points;
      emit(a, x, y, z); emit(b, x, y, z); emit(c, x, y, z);
      emit(a, x, y, z); emit(c, x, y, z); emit(d, x, y, z);
    }
  }

  if (!positions.length) throw new Error('Scéna neobsahuje tisknutelný objem.');
  return new Float32Array(positions);
}
