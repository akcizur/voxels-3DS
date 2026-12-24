import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  PARTS, LAYER_HEIGHT, PALETTE, effectiveSize, snapAnchor, buildOccupancy,
  validatePlacement, makeBlock, cloneBlock, rotateBlock90, cellsForBlock, packCell,
} from './GridMath.js';
import { CommandHistory } from './CommandHistory.js';
import { HapticBridge } from './HapticBridge.js';

const EDGE_COLOR = 0x758391;
const SELECT_COLOR = 0xe27b32;
const INVALID_COLOR = 0xd9534f;

export class EditorCore {
  constructor(host, callbacks = {}) {
    this.host = host;
    this.callbacks = callbacks;
    this.haptics = new HapticBridge((kind) => this.callbacks.onHaptic?.(kind));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0b1118');
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 500);
    this.camera.position.set(8.5, 8.2, 10.5);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.16;
    this.renderer.domElement.className = 'editor-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'Interaktivní 3D scéna');
    this.host.appendChild(this.renderer.domElement);

    this.blocks = new Map();
    this.blockMeshes = new Map();
    this.geometryCache = new Map();
    this.materialCache = new Map();
    this.edgeGeometryCache = new Map();
    this.edgeMaterial = new THREE.LineBasicMaterial({ color: 0x294154, transparent: true, opacity: 0.78 });
    this.selectedEdgeMaterial = new THREE.LineBasicMaterial({ color: SELECT_COLOR, transparent: true, opacity: 1, depthTest: false });
    this.ghostMaterial = new THREE.MeshStandardMaterial({ color: '#64d8ba', transparent: true, opacity: 0.48, depthWrite: false, roughness: 0.62, metalness: 0.02 });
    this.ghostEdgeMaterial = new THREE.LineBasicMaterial({ color: '#8af0d5', transparent: true, opacity: 1 });
    this.invalidDragMaterial = new THREE.MeshStandardMaterial({ color: INVALID_COLOR, roughness: 0.8 });
    this.selectedId = null;
    this.currentPart = 'brick1x1';
    this.currentColor = PARTS.brick1x1.color;
    this.addMode = false;
    this.ghostGroup = null;
    this.ghostBlock = null;
    this.ghostValid = false;
    this.ghostReason = '';
    this.occupancy = new Map();
    this.pointerMap = new Map();
    this.pointerSession = null;
    this.renderQueued = false;
    this.disposed = false;

    this.setupScene();
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.minDistance = 2.8;
    this.controls.maxDistance = 65;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.target.set(0, 0.8, 0);
    this.controls.addEventListener('change', () => this.invalidate());

    this.history = new CommandHistory((command, direction) => this.applyCommand(command, direction), () => {
      this.callbacks.onHistoryChange?.(this.history);
      this.callbacks.onChange?.(this.getState());
    });

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);
    this.resize();
    this.invalidate();
  }

  setupScene() {
    const hemi = new THREE.HemisphereLight(0xb9d7ee, 0x152536, 1.75);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffdfc5, 3.35);
    key.position.set(-7, 12, 8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -18;
    key.shadow.camera.right = 18;
    key.shadow.camera.top = 18;
    key.shadow.camera.bottom = -18;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 45;
    key.shadow.bias = -0.00015;
    key.shadow.normalBias = 0.028;
    key.shadow.intensity = 0.82;
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x75b9e8, 1.35);
    fill.position.set(8, 5, -8);
    this.scene.add(fill);

    this.floorMaterial = new THREE.ShadowMaterial({ color: 0x02070d, opacity: 0.48 });
    const floorShadow = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), this.floorMaterial);
    floorShadow.rotation.x = -Math.PI / 2;
    floorShadow.position.y = -0.018;
    floorShadow.receiveShadow = true;
    floorShadow.userData.isFloor = true;
    this.scene.add(floorShadow);

    const gridMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uFocusXZ: { value: new THREE.Vector2(0, 0) },
        uFadeInner: { value: 9.0 },
        uFadeOuter: { value: 32.0 },
        uMinor: { value: new THREE.Color('#2a4052') },
        uMajor: { value: new THREE.Color('#49647a') },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorldPos = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldPos;
        uniform vec2 uFocusXZ;
        uniform float uFadeInner;
        uniform float uFadeOuter;
        uniform vec3 uMinor;
        uniform vec3 uMajor;
        float gridLine(vec2 coord, float scale) {
          vec2 scaled = coord / scale;
          vec2 deriv = max(fwidth(scaled), vec2(0.0001));
          vec2 grid = abs(fract(scaled - 0.5) - 0.5) / deriv;
          return 1.0 - min(min(grid.x, grid.y), 1.0);
        }
        void main() {
          float minorLine = gridLine(vWorldPos.xz, 1.0) * 0.30;
          float majorLine = gridLine(vWorldPos.xz, 5.0) * 0.66;
          float dist = length(vWorldPos.xz - uFocusXZ);
          float fade = 1.0 - smoothstep(uFadeInner, uFadeOuter, dist);
          float alpha = max(minorLine, majorLine) * fade;
          if (alpha < 0.007) discard;
          vec3 color = mix(uMinor, uMajor, step(0.02, majorLine));
          float axisX = 1.0 - min(abs(vWorldPos.z) / max(fwidth(vWorldPos.z) * 1.5, 0.001), 1.0);
          float axisZ = 1.0 - min(abs(vWorldPos.x) / max(fwidth(vWorldPos.x) * 1.5, 0.001), 1.0);
          color = mix(color, vec3(0.22, 0.48, 0.54), max(axisX, axisZ) * 0.28);
          gl_FragColor = vec4(color, alpha);
        }
      `,
    });
    const grid = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), gridMaterial);
    grid.rotation.x = -Math.PI / 2;
    grid.position.y = 0.001;
    grid.userData.isGrid = true;
    this.scene.add(grid);
    this.gridMaterial = gridMaterial;

    this.originMaterial = new THREE.MeshBasicMaterial({ color: '#ff9863', transparent: true, opacity: 0.92 });
    const origin = new THREE.Mesh(new THREE.CircleGeometry(0.035, 24), this.originMaterial);
    origin.rotation.x = -Math.PI / 2;
    origin.position.y = 0.008;
    this.scene.add(origin);
  }

  bindEvents() {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (event) => this.onPointerDown(event));
    el.addEventListener('pointermove', (event) => this.onPointerMove(event));
    el.addEventListener('pointerup', (event) => this.onPointerUp(event));
    el.addEventListener('pointercancel', (event) => this.onPointerCancel(event));
    el.addEventListener('contextmenu', (event) => event.preventDefault());
    el.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.notify('Grafický kontext byl přerušen. Zkuste obnovit stránku.');
    });
    el.addEventListener('webglcontextrestored', () => this.invalidate());
    this._onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        event.shiftKey ? this.history.redo() : this.history.undo();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        this.history.redo();
      } else if (event.key.toLowerCase() === 'r' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName)) {
        if (this.addMode) this.rotateGhost();
        else if (this.selectedId) this.rotateSelected();
      } else if (event.key === 'Escape') {
        this.setAddMode(false);
      }
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  resize() {
    if (this.disposed) return;
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.invalidate();
  }

  invalidate() {
    if (this.renderQueued || this.disposed) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      if (this.disposed) return;
      const dampingActive = this.controls?.update?.() || false;
      this.renderer.render(this.scene, this.camera);
      if (dampingActive) this.invalidate();
    });
  }

  getState() {
    return {
      blocks: this.blocks.size,
      selectedId: this.selectedId,
      selected: this.selectedId ? this.blocks.get(this.selectedId) || null : null,
      addMode: this.addMode,
      currentPart: this.currentPart,
      ghostValid: this.ghostValid,
      canUndo: this.history?.canUndo || false,
      canRedo: this.history?.canRedo || false,
    };
  }

  getBlocks() { return [...this.blocks.values()].map(cloneBlock); }
  getSelected() { return this.selectedId ? this.blocks.get(this.selectedId) || null : null; }

  applyCommand(command, direction) {
    const block = direction === 'do' ? command.after : command.before;
    const id = command.id || command.after?.id || command.before?.id;
    if (!block) {
      this.blocks.delete(id);
      this.removeBlockMesh(id);
    } else {
      const copy = cloneBlock(block);
      this.blocks.set(copy.id, copy);
      this.createOrUpdateBlockMesh(copy);
    }
    this.rebuildOccupancy();
    if (this.selectedId === id && !this.blocks.has(id)) this.selectedId = null;
    this.updateSelectionVisuals();
    this.invalidate();
    this.callbacks.onChange?.(this.getState());
  }

  rebuildOccupancy() { this.occupancy = buildOccupancy([...this.blocks.values()]); }

  commandUpsert(before, after) {
    this.history.execute({ type: 'block-change', id: after?.id || before?.id, before: before ? cloneBlock(before) : null, after: after ? cloneBlock(after) : null });
  }

  addBlock(part = this.currentPart, grid = [0, 0, 0], rotation = 0, color = this.currentColor) {
    const block = makeBlock(part, grid, rotation, color);
    const check = validatePlacement(block, [...this.blocks.values()], this.occupancy, null, true);
    if (!check.valid) {
      this.notify(check.reason);
      return null;
    }
    this.commandUpsert(null, block);
    this.selectBlock(block.id);
    this.setAddMode(false);
    this.haptic('success');
    return block;
  }

  removeSelected() {
    const current = this.getSelected();
    if (!current) return;
    if (current.locked) return this.notify('Tento díl je uzamčený.');
    this.commandUpsert(current, null);
    this.selectBlock(null);
    this.haptic('warning');
  }

  duplicateSelected() {
    const current = this.getSelected();
    if (!current) return;
    if (current.locked) return this.notify('Odemkněte díl před duplikováním.');
    const copy = makeBlock(current.part, [...current.grid], current.rotation, current.color);
    const size = effectiveSize(copy.part, copy.rotation);
    const positions = [
      [current.grid[0] + size.width, current.grid[1], current.grid[2]],
      [current.grid[0], current.grid[1], current.grid[2] + size.depth],
      [current.grid[0] - size.width, current.grid[1], current.grid[2]],
      [current.grid[0], current.grid[1], current.grid[2] - size.depth],
    ];
    const free = positions.find((grid) => validatePlacement({ ...copy, grid }, [...this.blocks.values()], this.occupancy, null, true).valid);
    if (!free) return this.notify('V okolí není volné místo.');
    copy.grid = free;
    this.commandUpsert(null, copy);
    this.selectBlock(copy.id);
    this.haptic('selection');
  }

  rotateSelected() {
    const current = this.getSelected();
    if (!current || current.locked) return;
    const next = rotateBlock90(current);
    const check = validatePlacement(next, [...this.blocks.values()], this.occupancy, current.id, true);
    if (!check.valid) return this.notify(check.reason);
    this.commandUpsert(current, next);
    this.haptic('selection');
  }

  toggleSelectedLock() {
    const current = this.getSelected();
    if (!current) return;
    const next = { ...cloneBlock(current), locked: !current.locked };
    this.commandUpsert(current, next);
    this.haptic('selection');
  }

  toggleVisibility(id) {
    const current = this.blocks.get(id);
    if (!current) return;
    const next = { ...cloneBlock(current), visible: current.visible === false };
    this.commandUpsert(current, next);
    if (this.selectedId === id && !next.visible) this.selectBlock(null);
  }

  selectBlock(id) {
    this.selectedId = id && this.blocks.has(id) ? id : null;
    this.updateSelectionVisuals();
    this.callbacks.onSelection?.(this.getSelected());
    this.callbacks.onChange?.(this.getState());
    this.invalidate();
  }

  updateSelectionVisuals() {
    for (const [id, group] of this.blockMeshes) {
      const outline = group.userData.selectedOutline;
      if (outline) outline.visible = id === this.selectedId;
    }
  }

  geometryFor(size) {
    const key = `${size.width}:${size.height}:${size.depth}`;
    if (!this.geometryCache.has(key)) this.geometryCache.set(key, new THREE.BoxGeometry(size.width, size.height * LAYER_HEIGHT, size.depth));
    return this.geometryCache.get(key);
  }

  edgesFor(size) {
    const key = `${size.width}:${size.height}:${size.depth}`;
    if (!this.edgeGeometryCache.has(key)) this.edgeGeometryCache.set(key, new THREE.EdgesGeometry(this.geometryFor(size), 18));
    return this.edgeGeometryCache.get(key);
  }

  materialFor(color) {
    const key = color.toLowerCase();
    if (!this.materialCache.has(key)) {
      this.materialCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.64, metalness: 0.035 }));
    }
    return this.materialCache.get(key);
  }

  blockWorldPosition(block) {
    const size = effectiveSize(block.part, block.rotation);
    return new THREE.Vector3(
      block.grid[0] + size.width / 2,
      block.grid[1] * LAYER_HEIGHT + (size.height * LAYER_HEIGHT) / 2,
      block.grid[2] + size.depth / 2,
    );
  }

  createOrUpdateBlockMesh(block) {
    this.removeBlockMesh(block.id);
    const size = effectiveSize(block.part, block.rotation);
    const group = new THREE.Group();
    group.position.copy(this.blockWorldPosition(block));
    group.userData.blockId = block.id;
    const mesh = new THREE.Mesh(this.geometryFor(size), this.materialFor(block.color));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.blockId = block.id;
    group.add(mesh);
    const edges = new THREE.LineSegments(this.edgesFor(size), this.edgeMaterial);
    edges.userData.blockId = block.id;
    group.add(edges);
    const selection = new THREE.LineSegments(this.edgesFor(size), this.selectedEdgeMaterial);
    selection.scale.setScalar(1.004);
    selection.visible = false;
    selection.renderOrder = 5;
    group.add(selection);
    group.userData.selectedOutline = selection;
    group.userData.mesh = mesh;
    group.userData.edge = edges;
    group.visible = block.visible !== false;
    this.scene.add(group);
    this.blockMeshes.set(block.id, group);
    this.renderer.shadowMap.needsUpdate = true;
    this.updateSelectionVisuals();
  }

  removeBlockMesh(id) {
    const group = this.blockMeshes.get(id);
    if (!group) return;
    this.scene.remove(group);
    this.blockMeshes.delete(id);
    this.renderer.shadowMap.needsUpdate = true;
    // Shared geometries/materials are released once in dispose().
  }

  setAddMode(active, part = this.currentPart) {
    this.addMode = Boolean(active);
    if (part && PARTS[part]) this.currentPart = part;
    if (this.addMode) this.showGhost(); else this.hideGhost();
    this.callbacks.onChange?.(this.getState());
    this.callbacks.onModeChange?.(this.addMode);
    this.invalidate();
  }

  setCurrentPart(part) {
    if (!PARTS[part]) return;
    this.currentPart = part;
    if (this.addMode) this.showGhost();
    this.callbacks.onChange?.(this.getState());
    this.invalidate();
  }

  setCurrentColor(color) {
    if (!PALETTE.some((entry) => entry.value.toLowerCase() === color.toLowerCase())) return;
    this.currentColor = color;
    if (this.addMode) this.updateGhostColor();
    const selected = this.getSelected();
    if (selected && !selected.locked) {
      const next = { ...cloneBlock(selected), color };
      this.commandUpsert(selected, next);
    }
    this.invalidate();
  }

  showGhost() {
    this.hideGhost();
    const size = effectiveSize(this.currentPart, 0);
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(this.geometryFor(size), this.ghostMaterial);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
    const edges = new THREE.LineSegments(this.edgesFor(size), this.ghostEdgeMaterial);
    group.add(edges);
    this.ghostGroup = group;
    this.scene.add(group);
    const candidate = makeBlock(this.currentPart, [0, 0, 0], 0, this.currentColor);
    this.ghostBlock = candidate;
    const check = validatePlacement(candidate, [...this.blocks.values()], this.occupancy, null, true);
    this.updateGhostPosition(candidate, check.valid, check.reason);
    this.updateGhostColor();
    this.callbacks.onGhostChange?.({ valid: check.valid, reason: check.reason, grid: candidate.grid });
  }

  rotateGhost() {
    if (!this.addMode || !this.ghostBlock || !this.ghostGroup) return;
    const next = rotateBlock90(this.ghostBlock);
    const size = effectiveSize(next.part, next.rotation);
    this.ghostGroup.children[0].geometry = this.geometryFor(size);
    this.ghostGroup.children[1].geometry = this.edgesFor(size);
    const check = validatePlacement(next, [...this.blocks.values()], this.occupancy, null, true);
    this.ghostBlock = next;
    this.updateGhostPosition(next, check.valid, check.reason);
    this.callbacks.onGhostChange?.({ valid: check.valid, reason: check.reason, grid: next.grid });
    this.haptic('selection');
  }

  hideGhost() {
    if (this.ghostGroup) this.scene.remove(this.ghostGroup);
    this.ghostGroup = null;
    this.ghostBlock = null;
    this.ghostValid = false;
  }

  updateGhostColor() {
    if (!this.ghostGroup) return;
    this.ghostGroup.children[0].material = this.ghostMaterial;
    this.ghostMaterial.color.set(this.currentColor);
  }

  updateGhostPosition(candidate, valid, reason = '') {
    if (!this.ghostGroup) return;
    const size = effectiveSize(candidate.part, candidate.rotation);
    this.ghostGroup.position.set(
      candidate.grid[0] + size.width / 2,
      candidate.grid[1] * LAYER_HEIGHT + (size.height * LAYER_HEIGHT) / 2,
      candidate.grid[2] + size.depth / 2,
    );
    this.ghostValid = valid;
    this.ghostReason = reason;
    this.ghostMaterial.color.set(valid ? this.currentColor : INVALID_COLOR);
    this.ghostMaterial.opacity = valid ? 0.42 : 0.28;
    this.ghostEdgeMaterial.color.set(valid ? '#328465' : '#c33e3b');
    this.invalidate();
  }

  getPointer(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
  }

  setRay(event) {
    this.raycaster ||= new THREE.Raycaster();
    this.pointerNdc = this.getPointer(event);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
  }

  hitBlock(event) {
    this.setRay(event);
    const meshes = [...this.blockMeshes.values()]
      .filter((group) => group.visible && group.userData.mesh?.visible)
      .map((group) => group.userData.mesh);
    return this.raycaster.intersectObjects(meshes, false)[0] || null;
  }

  groundIntersection(event, y = 0) {
    this.setRay(event);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
    const point = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(plane, point) ? point : null;
  }

  candidateFromPointer(event, preferredY = 0) {
    const hit = this.hitBlock(event);
    const part = this.currentPart;
    const rotation = this.ghostBlock?.rotation ?? 0;
    const size = effectiveSize(part, rotation);
    let grid;
    if (!hit) {
      const point = this.groundIntersection(event, preferredY * LAYER_HEIGHT) || this.groundIntersection(event, 0);
      if (!point) return null;
      grid = [snapAnchor(point.x, size.width), preferredY, snapAnchor(point.z, size.depth)];
    } else {
      const blockId = hit.object.userData.blockId;
      const target = this.blocks.get(blockId);
      const targetSize = effectiveSize(target.part, target.rotation);
      const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      normal.set(Math.round(normal.x), Math.round(normal.y), Math.round(normal.z));
      const x = snapAnchor(hit.point.x, size.width);
      const z = snapAnchor(hit.point.z, size.depth);
      let y = target.grid[1];
      let gx = x;
      let gz = z;
      if (normal.y > 0.5) y = target.grid[1] + targetSize.height;
      else if (normal.y < -0.5) y = Math.max(0, target.grid[1] - size.height);
      else if (normal.x > 0.5) gx = target.grid[0] + targetSize.width;
      else if (normal.x < -0.5) gx = target.grid[0] - size.width;
      else if (normal.z > 0.5) gz = target.grid[2] + targetSize.depth;
      else if (normal.z < -0.5) gz = target.grid[2] - size.depth;
      grid = [gx, y, gz];
    }
    const candidate = makeBlock(part, grid, rotation, this.currentColor);
    const validation = validatePlacement(candidate, [...this.blocks.values()], this.occupancy, null, true);
    return { candidate, ...validation };
  }

  updateGhostFromPointer(event) {
    if (!this.ghostGroup) return;
    const result = this.candidateFromPointer(event, 0);
    if (!result) return;
    const previousGrid = this.ghostBlock?.grid;
    if (previousGrid && result.candidate.grid.some((value, index) => value !== previousGrid[index])) this.haptic('selection');
    this.ghostBlock = result.candidate;
    this.updateGhostPosition(result.candidate, result.valid, result.reason);
    this.callbacks.onGhostChange?.({ valid: result.valid, reason: result.reason, grid: result.candidate.grid });
  }

  onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    this.pointerMap.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY });
    if (this.pointerMap.size > 1) {
      this.cancelDragPreview();
      this.pointerSession = { mode: 'multi', startTime: performance.now(), moved: false };
      if (this.controls) this.controls.enabled = true;
      return;
    }
    const hit = this.hitBlock(event);
    const blockId = hit?.object?.userData?.blockId || null;
    const selected = blockId && blockId === this.selectedId ? this.blocks.get(blockId) : null;
    this.pointerSession = {
      mode: this.addMode ? 'place-pending' : (selected && !selected.locked ? 'drag-pending' : 'tap-pending'),
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startTime: performance.now(),
      hitBlockId: blockId,
      original: selected ? cloneBlock(selected) : null,
      lastCandidate: null,
      lastValid: false,
      hit,
    };
    if (this.addMode || selected) {
      this.controls.enabled = false;
      try { this.renderer.domElement.setPointerCapture(event.pointerId); } catch { /* optional */ }
      if (this.addMode) this.updateGhostFromPointer(event);
    }
  }

  onPointerMove(event) {
    const pointer = this.pointerMap.get(event.pointerId);
    if (pointer) { pointer.x = event.clientX; pointer.y = event.clientY; }
    if (!this.pointerSession || this.pointerSession.pointerId !== event.pointerId) return;
    const session = this.pointerSession;
    const distance = Math.hypot(event.clientX - session.startX, event.clientY - session.startY);
    if (session.mode === 'drag-pending' && distance >= 8) {
      session.mode = 'dragging';
      this.haptic('selection');
    }
    if (session.mode === 'place-pending' && distance >= 8) session.mode = 'placing';
    if (session.mode === 'dragging' && session.original) {
      const size = effectiveSize(session.original.part, session.original.rotation);
      const point = this.groundIntersection(event, session.original.grid[1] * LAYER_HEIGHT);
      if (!point) return;
      const candidate = {
        ...cloneBlock(session.original),
        grid: [snapAnchor(point.x, size.width), session.original.grid[1], snapAnchor(point.z, size.depth)],
      };
      if (session.lastCandidate && candidate.grid.some((value, index) => value !== session.lastCandidate.grid[index])) this.haptic('selection');
      const result = validatePlacement(candidate, [...this.blocks.values()], this.occupancy, candidate.id, true);
      session.lastCandidate = candidate;
      session.lastValid = result.valid;
      const group = this.blockMeshes.get(candidate.id);
      if (group) {
        const candidatePosition = this.blockWorldPosition(candidate);
        group.position.copy(candidatePosition);
        this.renderer.shadowMap.needsUpdate = true;
        const mesh = group.userData.mesh;
        mesh.material = result.valid ? this.materialFor(candidate.color) : this.invalidDragMaterial;
      }
      session.lastReason = result.reason;
      this.invalidate();
    } else if (session.mode === 'place-pending' || session.mode === 'placing') {
      this.updateGhostFromPointer(event);
    }
  }

  onPointerUp(event) {
    this.pointerMap.delete(event.pointerId);
    const session = this.pointerSession;
    if (!session || session.pointerId !== event.pointerId) {
      if (this.pointerMap.size === 0 && this.controls) this.controls.enabled = true;
      return;
    }
    const distance = Math.hypot(event.clientX - session.startX, event.clientY - session.startY);
    if (session.mode === 'dragging' && session.original) {
      const current = this.blocks.get(session.original.id);
      if (session.lastCandidate && session.lastValid && current) {
        const moved = { ...cloneBlock(current), grid: [...session.lastCandidate.grid] };
        moved.color = session.original.color;
        this.commandUpsert(session.original, moved);
        this.selectBlock(moved.id);
        this.haptic('snap');
      } else {
        this.restoreBlockVisual(session.original);
        if (session.lastCandidate && !session.lastValid) this.notify(session.lastReason || 'Toto umístění není možné.');
      }
    } else if (session.mode === 'place-pending' || session.mode === 'placing') {
      if (this.ghostBlock && this.ghostValid) this.addBlock(this.ghostBlock.part, this.ghostBlock.grid, this.ghostBlock.rotation, this.ghostBlock.color);
      else if (this.ghostBlock) this.notify(this.ghostReason || 'Vyberte volné místo.');
    } else if (distance < 8 && session.mode === 'tap-pending') {
      if (session.hitBlockId) this.selectBlock(session.hitBlockId);
      else this.selectBlock(null);
    }
    this.pointerSession = null;
    this.controls.enabled = true;
    this.invalidate();
  }

  onPointerCancel(event) {
    this.pointerMap.delete(event.pointerId);
    this.cancelDragPreview();
    this.pointerSession = null;
    if (this.controls) this.controls.enabled = true;
    this.invalidate();
  }

  cancelDragPreview() {
    const session = this.pointerSession;
    if (session?.mode === 'dragging' && session.original) this.restoreBlockVisual(session.original);
  }

  restoreBlockVisual(block) {
    const group = this.blockMeshes.get(block.id);
    if (!group) return;
    group.position.copy(this.blockWorldPosition(block));
    group.userData.mesh.material = this.materialFor(block.color);
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  setView(view) {
    const target = this.controls.target.clone();
    const distance = Math.max(8, this.camera.position.distanceTo(target));
    const positions = {
      top: new THREE.Vector3(0, distance, 0.001),
      front: new THREE.Vector3(0, distance * 0.24, distance),
      side: new THREE.Vector3(distance, distance * 0.24, 0),
      iso: new THREE.Vector3(1, 0.8, 1).normalize().multiplyScalar(distance),
    };
    const offset = positions[view] || positions.iso;
    this.camera.position.copy(target).add(offset);
    this.camera.up.set(0, 1, 0);
    if (view === 'top') this.camera.up.set(0, 0, -1);
    this.camera.lookAt(target);
    this.controls.update();
    this.invalidate();
  }

  fitView() {
    if (!this.blocks.size) {
      this.controls.target.set(0, 0.7, 0);
      this.camera.position.set(8.5, 8.2, 10.5);
      this.controls.update();
      return;
    }
    const box = new THREE.Box3();
    for (const group of this.blockMeshes.values()) {
      if (!group.visible) continue;
      box.expandByObject(group);
    }
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 2);
    const distance = maxDim * 1.85 + 3;
    this.controls.target.copy(center);
    this.camera.position.set(center.x + distance * 0.68, center.y + distance * 0.56, center.z + distance * 0.86);
    this.camera.near = Math.max(0.05, distance / 100);
    this.camera.far = Math.max(500, distance * 20);
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.invalidate();
  }

  loadProject(project) {
    for (const id of [...this.blockMeshes.keys()]) this.removeBlockMesh(id);
    this.blocks.clear();
    this.occupancy.clear();
    const allNodes = Array.isArray(project.nodes) ? [...project.nodes] : [];
    const maxImportedBlocks = 5000;
    let skipped = Math.max(0, allNodes.length - maxImportedBlocks);
    const nodes = allNodes.slice(0, maxImportedBlocks);
    nodes.sort((a, b) => (Number(a?.grid?.[1]) || 0) - (Number(b?.grid?.[1]) || 0));
    for (const raw of nodes) {
      if (raw?.type !== 'block' || !PARTS[raw.part]) { skipped += 1; continue; }
      const fallback = PARTS[raw.part].color;
      const grid = Array.isArray(raw.grid) && raw.grid.length === 3 && raw.grid.every(Number.isInteger)
        ? raw.grid.map((value, index) => Math.max(index === 1 ? 0 : -510, Math.min(510, value)))
        : [0, 0, 0];
      const importedColor = typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : fallback;
      const importedId = typeof raw.id === 'string' && /^[a-z0-9_-]{1,80}$/i.test(raw.id) && !this.blocks.has(raw.id)
        ? raw.id : makeBlock(raw.part).id;
      const block = {
        ...makeBlock(raw.part, grid, Number.isInteger(raw.rotation) ? raw.rotation : 0, importedColor),
        id: importedId,
        name: typeof raw.name === 'string' ? raw.name.slice(0, 80) : PARTS[raw.part].label,
        parentId: null,
        visible: raw.visible !== false,
        locked: raw.locked === true,
        part: raw.part,
        grid,
        rotation: Number.isInteger(raw.rotation) ? ((raw.rotation % 4) + 4) % 4 : 0,
        color: importedColor,
      };
      const check = validatePlacement(block, [...this.blocks.values()], this.occupancy, null, true);
      if (!check.valid) { skipped += 1; continue; }
      this.blocks.set(block.id, block);
      this.createOrUpdateBlockMesh(block);
      for (const [x, y, z] of cellsForBlock(block)) {
        const key = packCell(x, y, z);
        if (key !== null) this.occupancy.set(key, block.id);
      }
    }
    this.history.clear();
    this.selectBlock(null);
    this.setAddMode(false);
    this.fitView();
    if (skipped) this.notify(`${skipped} dílů bylo přeskočeno kvůli kolizi nebo chybějící opoře.`);
    this.callbacks.onChange?.(this.getState());
  }

  serialize(name = 'Nový projekt') {
    return {
      schemaVersion: 2,
      id: this.projectId || 'main',
      name,
      modifiedAt: new Date().toISOString(),
      unitScaleMm: 8,
      layerHeight: LAYER_HEIGHT,
      handedness: this.handedness || 'right',
      nodes: this.getBlocks(),
    };
  }

  notify(message) { this.callbacks.onToast?.(message); }

  haptic(kind = 'selection') {
    this.haptics.trigger(kind);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObserver?.disconnect();
    window.removeEventListener('keydown', this._onKeyDown);
    this.controls?.dispose();
    for (const group of this.blockMeshes.values()) this.scene.remove(group);
    this.blockMeshes.clear();
    this.scene.traverse((object) => {
      if (object.isMesh || object.isLineSegments) {
        if (object.geometry && ![...this.geometryCache.values(), ...this.edgeGeometryCache.values()].includes(object.geometry)) object.geometry.dispose();
      }
    });
    for (const geometry of this.geometryCache.values()) geometry.dispose();
    for (const geometry of this.edgeGeometryCache.values()) geometry.dispose();
    for (const material of this.materialCache.values()) material.dispose();
    this.edgeMaterial.dispose();
    this.selectedEdgeMaterial.dispose();
    this.ghostMaterial.dispose();
    this.ghostEdgeMaterial.dispose();
    this.invalidDragMaterial.dispose();
    this.gridMaterial?.dispose();
    this.floorMaterial?.dispose();
    this.originMaterial?.dispose();
    this.renderer.renderLists?.dispose?.();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
