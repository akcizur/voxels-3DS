export const LAYER_HEIGHT = 0.5;
export const CELL_LIMIT = 512;

export const PARTS = {
  brick1x1: { id: 'brick1x1', label: 'Kostka 1×1', short: '1 × 1', width: 1, depth: 1, height: 2, color: '#d8e0e8', category: 'Základní' },
  brick2x1: { id: 'brick2x1', label: 'Dlouhý blok 2×1', short: '2 × 1', width: 2, depth: 1, height: 2, color: '#c5d3df', category: 'Základní' },
  brick2x2: { id: 'brick2x2', label: 'Blok 2×2', short: '2 × 2', width: 2, depth: 2, height: 2, color: '#b7c8d7', category: 'Základní' },
  plate2x2: { id: 'plate2x2', label: 'Deska 2×2', short: '2 × 2', width: 2, depth: 2, height: 1, color: '#9eafbf', category: 'Desky' },
  plate1x2: { id: 'plate1x2', label: 'Deska 1×2', short: '1 × 2', width: 1, depth: 2, height: 1, color: '#adbbc8', category: 'Desky' },
};

export const PALETTE = [
  { name: 'Beton', value: '#c9d0d5' },
  { name: 'Písková', value: '#c9b99c' },
  { name: 'Cihlová', value: '#b7654d' },
  { name: 'Antracit', value: '#525b63' },
  { name: 'Bílá', value: '#e8e9e5' },
  { name: 'Olivová', value: '#78836a' },
  { name: 'Modrá', value: '#809bae' },
  { name: 'Černá', value: '#252a2d' },
];

export function effectiveSize(partId, rotation = 0) {
  const part = PARTS[partId];
  if (!part) throw new Error(`Neznámý typ dílu: ${partId}`);
  const quarter = ((rotation % 4) + 4) % 4;
  return quarter % 2 === 0
    ? { width: part.width, depth: part.depth, height: part.height }
    : { width: part.depth, depth: part.width, height: part.height };
}

export function snapAnchor(worldCenter, size) {
  return Math.round(worldCenter - size / 2);
}

export function packCell(x, y, z) {
  const ix = x + CELL_LIMIT;
  const iy = y + CELL_LIMIT;
  const iz = z + CELL_LIMIT;
  if ([ix, iy, iz].some((v) => !Number.isInteger(v) || v < 0 || v > 1023)) return null;
  return ((ix << 20) | (iy << 10) | iz) >>> 0;
}

export function cellsForBlock(block) {
  const { width, depth, height } = effectiveSize(block.part, block.rotation);
  const cells = [];
  for (let x = block.grid[0]; x < block.grid[0] + width; x += 1) {
    for (let y = block.grid[1]; y < block.grid[1] + height; y += 1) {
      for (let z = block.grid[2]; z < block.grid[2] + depth; z += 1) {
        cells.push([x, y, z]);
      }
    }
  }
  return cells;
}

export function buildOccupancy(blocks) {
  const occupancy = new Map();
  for (const block of blocks) {
    for (const [x, y, z] of cellsForBlock(block)) {
      const key = packCell(x, y, z);
      if (key !== null) occupancy.set(key, block.id);
    }
  }
  return occupancy;
}

export function validatePlacement(candidate, blocks, occupancy = buildOccupancy(blocks), ignoreId = null, requireSupport = true) {
  const size = effectiveSize(candidate.part, candidate.rotation);
  if (!Number.isInteger(candidate.grid[0]) || !Number.isInteger(candidate.grid[1]) || !Number.isInteger(candidate.grid[2])) {
    return { valid: false, reason: 'Poloha není zarovnaná na mřížku.' };
  }
  if (candidate.grid.some((n) => Math.abs(n) >= CELL_LIMIT - 1) || candidate.grid[1] < 0) {
    return { valid: false, reason: 'Mimo pracovní rozsah.' };
  }

  const footprint = [];
  for (let x = candidate.grid[0]; x < candidate.grid[0] + size.width; x += 1) {
    for (let z = candidate.grid[2]; z < candidate.grid[2] + size.depth; z += 1) footprint.push([x, z]);
  }

  for (const [x, y, z] of cellsForBlock(candidate)) {
    const key = packCell(x, y, z);
    if (key === null) return { valid: false, reason: 'Mimo pracovní rozsah.' };
    const occupiedBy = occupancy.get(key);
    if (occupiedBy && occupiedBy !== ignoreId) return { valid: false, reason: 'Kolize s jiným dílem.' };
  }

  if (requireSupport && candidate.grid[1] > 0) {
    const supportY = candidate.grid[1] - 1;
    const supported = footprint.some(([x, z]) => {
      const key = packCell(x, supportY, z);
      const owner = key === null ? null : occupancy.get(key);
      return Boolean(owner && owner !== ignoreId);
    });
    if (!supported) return { valid: false, reason: 'Díl nemá oporu.' };
  }
  return { valid: true, reason: '' };
}

export function makeBlock(part = 'brick1x1', grid = [0, 0, 0], rotation = 0, color = null) {
  const definition = PARTS[part] ?? PARTS.brick1x1;
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `b-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type: 'block',
    parentId: null,
    part: definition.id,
    grid: [...grid],
    rotation: ((rotation % 4) + 4) % 4,
    color: color || definition.color,
    visible: true,
    locked: false,
    name: definition.label,
  };
}

export function cloneBlock(block) {
  return { ...block, grid: [...block.grid] };
}

export function rotateBlock90(block) {
  // Grid-aligned corner pivot: four quarter turns return to the exact same cells.
  return { ...cloneBlock(block), rotation: (block.rotation + 1) % 4 };
}
