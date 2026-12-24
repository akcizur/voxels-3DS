import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { buildVoxelSurface } from './VoxelSurface.js';

self.onmessage = async (event) => {
  const { id, format, blocks, unitScaleMm = 8 } = event.data;
  const geometries = [];
  const materials = new Map();
  try {
    const group = new THREE.Group();
    if (format === 'glb') {
      for (const block of blocks) {
        const geometry = new THREE.BoxGeometry(block.width, block.height, block.depth);
        geometries.push(geometry);
        const color = block.color || '#c9d0d5';
        if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
        const mesh = new THREE.Mesh(geometry, materials.get(color));
        mesh.position.set(block.x + block.width / 2, block.y + block.height / 2, block.z + block.depth / 2);
        group.add(mesh);
      }
      group.scale.setScalar(unitScaleMm / 1000);
      group.updateMatrixWorld(true);
      const exporter = new GLTFExporter();
      const output = await exporter.parseAsync(group, { binary: true, onlyVisible: true, trs: false });
      self.postMessage({ id, ok: true, buffer: output }, [output]);
    } else if (format === 'stl') {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(buildVoxelSurface(blocks), 3));
      geometry.computeVertexNormals();
      geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
      materials.set('stl', mesh.material);
      group.add(mesh);
      // Convert Three.js +Y-up to slicer +Z-up, scale to millimetres and sit on Z=0.
      group.rotation.x = Math.PI / 2;
      group.scale.setScalar(unitScaleMm);
      group.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(group);
      group.position.z -= bounds.min.z;
      group.updateMatrixWorld(true);
      const exporter = new STLExporter();
      const output = exporter.parse(group, { binary: true });
      const buffer = output instanceof ArrayBuffer ? output : output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength);
      self.postMessage({ id, ok: true, buffer }, [buffer]);
    } else {
      throw new Error('Nepodporovaný formát exportu.');
    }
  } catch (error) {
    self.postMessage({ id, ok: false, error: error?.message || String(error) });
  } finally {
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials.values()) material.dispose();
  }
};
