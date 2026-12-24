import { PARTS, PALETTE, effectiveSize } from '../core/GridMath.js';
import { icon, hydrateIcons } from './icons.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

export class AppUI {
  constructor(editor, persistence, exportService) {
    this.editor = editor;
    this.persistence = persistence;
    this.exportService = exportService;
    this.projectId = 'main';
    this.projectName = 'Nový projekt';
    this.handedness = localStorage.getItem('real3d:handedness') || 'right';
    this.saveTimer = null;
    this.toastTimer = null;
    this.activePanel = null;
    this.references = [];
    this.applyHandedness();
    hydrateIcons();
    this.bind();
    this.update(this.editor.getState());
    this.updateHistory(this.editor.history);
    this.referencePromise = this.loadReferences();
    this.loadInitialProject();
  }

  bind() {
    $('#undo-btn').addEventListener('click', () => this.editor.history.undo());
    $('#redo-btn').addEventListener('click', () => this.editor.history.redo());
    $('#settings-btn').addEventListener('click', () => this.openDrawer('settings'));
    $('#close-drawer').addEventListener('click', () => this.closeDrawer());
    $('#drawer-backdrop').addEventListener('click', () => this.closeDrawer());
    $('#add-mode-btn').addEventListener('click', () => this.toggleAddMode());
    $('#empty-add').addEventListener('click', () => this.openDrawer('parts'));
    $('#confirm-placement').addEventListener('click', () => {
      if (this.editor.ghostBlock && this.editor.ghostValid) this.editor.addBlock(this.editor.ghostBlock.part, this.editor.ghostBlock.grid, this.editor.ghostBlock.rotation, this.editor.ghostBlock.color);
      else this.showToast('Vyberte platné místo bez kolize a s oporou.');
    });
    $('#rotate-ghost').addEventListener('click', () => this.editor.rotateGhost());
    $('#project-name').addEventListener('input', (event) => {
      this.projectName = event.target.value.trim() || 'Nový projekt';
      this.scheduleSave();
    });
    $('#fit-view').addEventListener('click', () => this.editor.fitView());
    $$('.viewcube button').forEach((button) => button.addEventListener('click', () => {
      $$('.viewcube button').forEach((el) => el.classList.toggle('active', el === button));
      this.editor.setView(button.dataset.view);
    }));
    $$('[data-panel]').forEach((button) => button.addEventListener('click', () => this.openDrawer(button.dataset.panel)));
    $('#duplicate-btn').addEventListener('click', () => this.editor.duplicateSelected());
    $('#rotate-btn').addEventListener('click', () => this.editor.rotateSelected());
    $('#lock-btn').addEventListener('click', () => this.editor.toggleSelectedLock());
    $('#delete-btn').addEventListener('click', () => this.confirmDelete());
    $('#project-file').addEventListener('change', (event) => this.importProjectFile(event));
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.activePanel) this.closeDrawer();
    });
    window.addEventListener('beforeunload', () => this.saveNow());
  }

  async loadReferences() {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}reference/index.json`);
      if (!response.ok) throw new Error('Reference list is unavailable.');
      this.references = await response.json();
    } catch {
      this.references = [];
    }
  }

  async loadInitialProject() {
    try {
      const saved = await this.persistence.load(this.projectId);
      if (saved && saved.schemaVersion) {
        this.projectName = saved.name || this.projectName;
        if (saved.handedness === 'left' || saved.handedness === 'right') {
          this.handedness = saved.handedness;
          localStorage.setItem('real3d:handedness', this.handedness);
          this.applyHandedness();
        }
        $('#project-name').value = this.projectName;
        this.editor.loadProject(saved);
        this.showSaveStatus('Uloženo');
      } else {
        this.showSaveStatus('Nový projekt');
      }
    } catch {
      this.showSaveStatus('Lokální projekt');
    }
  }

  update(state) {
    const count = state.blocks || 0;
    $('#block-count').textContent = `${count} ${count === 1 ? 'díl' : count >= 2 && count <= 4 ? 'díly' : 'dílů'}`;
    $('#mode-label').textContent = state.addMode ? 'VKLÁDÁNÍ' : (state.selected ? 'VÝBĚR' : 'PŘIPRAVENO');
    $('#empty-hint').hidden = count > 0;
    $('#context-bar').hidden = !state.selected;
    $('#add-mode-btn').classList.toggle('active', state.addMode);
    $('#placement-hint').hidden = !state.addMode;
    if (state.selected) {
      const part = PARTS[state.selected.part];
      const size = effectiveSize(state.selected.part, state.selected.rotation);
      $('#selected-title').textContent = part?.label || 'Blok';
      $('#selected-meta').textContent = `Vrstva ${state.selected.grid[1]} · ${state.selected.locked ? 'Uzamčeno' : 'Odemčeno'} · ${size.width}×${size.depth}`;
      $('#selected-swatch').style.background = state.selected.color;
      $('#lock-btn').classList.toggle('active', state.selected.locked);
      $('#lock-btn').innerHTML = icon(state.selected.locked ? 'lock' : 'unlock', 18, 'ui-icon');
      $('#lock-btn').setAttribute('aria-label', state.selected.locked ? 'Odemknout' : 'Zamknout');
      $('#lock-btn').title = state.selected.locked ? 'Odemknout' : 'Zamknout';
    }
    if (this.activePanel === 'scene') this.renderScenePanel();
  }

  updateSelection(block) {
    this.update(this.editor.getState());
    if (!block) return;
    if (this.activePanel === 'scene') this.renderScenePanel();
  }

  updateHistory(history) {
    $('#undo-btn').disabled = !history.canUndo;
    $('#redo-btn').disabled = !history.canRedo;
  }

  toggleAddMode() {
    const next = !this.editor.addMode;
    this.closeDrawer();
    this.editor.setAddMode(next);
    if (next) this.showToast('Přidávání: klepnutím vložte díl, tažením zvolte místo.');
  }

  openDrawer(panel) {
    this.activePanel = panel;
    $('#drawer').classList.add('open');
    $('#drawer').setAttribute('aria-hidden', 'false');
    $('#drawer-backdrop').classList.add('visible');
    $$('.dock-item').forEach((button) => button.classList.toggle('selected', button.dataset.panel === panel));
    const meta = {
      parts: ['KNIHOVNA', 'Díly'],
      scene: ['DOKUMENT', 'Scéna'],
      export: ['VÝSTUP', 'Exportovat'],
      settings: ['PŘIZPŮSOBENÍ', 'Nastavení'],
    }[panel] || ['REÁL 3D', 'Nástroje'];
    $('#drawer-eyebrow').textContent = meta[0];
    $('#drawer-title').textContent = meta[1];
    if (panel === 'parts') this.renderPartsPanel();
    if (panel === 'scene') this.renderScenePanel();
    if (panel === 'export') this.renderExportPanel();
    if (panel === 'settings') this.renderSettingsPanel();
  }

  closeDrawer() {
    this.activePanel = null;
    $('#drawer').classList.remove('open');
    $('#drawer').setAttribute('aria-hidden', 'true');
    $('#drawer-backdrop').classList.remove('visible');
    $$('.dock-item').forEach((button) => button.classList.remove('selected'));
  }

  renderPartsPanel() {
    const categories = ['Základní', 'Desky'];
    const parts = Object.values(PARTS);
    $('#drawer-content').innerHTML = `
      <div class="drawer-section-label">KOSTKY A BLOKY</div>
      <label class="part-search"><span data-icon="search"></span><input id="part-search" type="search" placeholder="Hledat díl…" autocomplete="off" /></label>
      ${categories.map((category) => `
        <section class="part-section"><h3>${category}</h3><div class="part-grid">
          ${parts.filter((part) => part.category === category).map((part) => `
            <button class="part-card ${this.editor.currentPart === part.id ? 'chosen' : ''}" data-part="${part.id}">
              <span class="part-visual part-${part.id}"><i></i><i></i><i></i></span>
              <strong>${part.label}</strong><small>${part.short} · ${part.height === 1 ? '½ výšky' : '1 výška'}</small>
            </button>`).join('')}
        </div></section>`).join('')}
      <div class="drawer-section-label color-label">BARVA DÍLU</div>
      <div class="color-palette">${PALETTE.map((color) => `<button class="color-dot ${this.editor.currentColor.toLowerCase() === color.value.toLowerCase() ? 'chosen' : ''}" style="--swatch:${color.value}" data-color="${color.value}" aria-label="${color.name}" title="${color.name}"></button>`).join('')}</div>
      <div class="drawer-note">Díly se přichytávají na jednotkovou mřížku. Otočení mění půdorys po 90°.</div>
      <button class="drawer-primary" id="start-placement"><span data-icon="plus"></span> Vložit vybraný díl</button>
    `;
    hydrateIcons($('#drawer-content'));
    $('#part-search').addEventListener('input', (event) => {
      const query = event.target.value.trim().toLocaleLowerCase('cs');
      $$('.part-section', $('#drawer-content')).forEach((section) => {
        const cards = $$('.part-card', section);
        let visible = 0;
        cards.forEach((card) => {
          const text = card.textContent.toLocaleLowerCase('cs');
          const match = !query || text.includes(query);
          card.hidden = !match;
          if (match) visible += 1;
        });
        section.hidden = visible === 0;
      });
    });
    $$('[data-part]', $('#drawer-content')).forEach((button) => button.addEventListener('click', () => {
      this.editor.setCurrentPart(button.dataset.part);
      $$('.part-card').forEach((el) => el.classList.toggle('chosen', el === button));
    }));
    $$('[data-color]', $('#drawer-content')).forEach((button) => button.addEventListener('click', () => {
      this.editor.setCurrentColor(button.dataset.color);
      $$('.color-dot').forEach((el) => el.classList.toggle('chosen', el === button));
    }));
    $('#start-placement').addEventListener('click', () => {
      this.editor.setAddMode(true, this.editor.currentPart);
      this.closeDrawer();
      this.showToast('Klepněte nebo táhněte pro umístění dílu.');
    });
  }

  renderScenePanel() {
    const blocks = this.editor.getBlocks();
    const list = blocks.slice().reverse();
    $('#drawer-content').innerHTML = `
      <div class="scene-overview"><div><strong>${blocks.length}</strong><span>objektů ve scéně</span></div><div><strong>${new Set(blocks.map((b) => b.color)).size}</strong><span>barev</span></div></div>
      <div class="scene-list-heading"><span>OBJEKTY</span><button id="scene-fit">Zaměřit vše</button></div>
      <div class="scene-list">${list.length ? list.map((block, index) => `
        <div class="scene-row ${this.editor.selectedId === block.id ? 'selected' : ''}" data-scene-id="${block.id}">
          <span class="scene-row-swatch" style="background:${block.color}"></span>
          <button class="scene-select"><strong>${escapeHTML(block.name || PARTS[block.part]?.label || `Díl ${index + 1}`)}</strong><small>${block.grid[0]}, ${block.grid[1]}, ${block.grid[2]} · ${block.rotation * 90}°</small></button>
          <button class="scene-eye" data-visibility="${block.id}" aria-label="${block.visible === false ? 'Zobrazit' : 'Skrýt'}"><span data-icon="${block.visible === false ? 'eye' : 'eyeOff'}"></span></button>
          <button class="scene-lock" data-lock="${block.id}" aria-label="${block.locked ? 'Odemknout' : 'Zamknout'}"><span data-icon="${block.locked ? 'lock' : 'unlock'}"></span></button>
        </div>`).join('') : '<div class="scene-empty">Zatím zde nejsou žádné díly.<br>Začněte výběrem z knihovny.</div>'}</div>
      <div class="drawer-subheading">REFERENCE</div>
      <p class="drawer-note">Fotografie dodané v archivu jsou dostupné v samostatné galerii.</p>
      <button class="secondary-wide" id="open-references"><span data-icon="image"></span> Otevřít galerii (41 obrázků)</button>
      <div id="reference-mini" class="reference-mini"></div>
      <div class="scene-footer-actions"><button class="secondary-wide" id="download-json"><span data-icon="download"></span> Exportovat JSON</button><button class="secondary-wide" id="import-json"><span data-icon="upload"></span> Importovat JSON</button></div>
    `;
    hydrateIcons($('#drawer-content'));
    $$('[data-scene-id]', $('#drawer-content')).forEach((row) => row.querySelector('.scene-select').addEventListener('click', () => {
      this.editor.selectBlock(row.dataset.sceneId);
      this.editor.setAddMode(false);
      this.renderScenePanel();
    }));
    $$('[data-visibility]', $('#drawer-content')).forEach((button) => button.addEventListener('click', () => this.editor.toggleVisibility(button.dataset.visibility)));
    $$('[data-lock]', $('#drawer-content')).forEach((button) => button.addEventListener('click', () => {
      const block = this.editor.blocks.get(button.dataset.lock);
      if (!block) return;
      this.editor.commandUpsert(block, { ...block, locked: !block.locked });
      this.renderScenePanel();
    }));
    $('#scene-fit').addEventListener('click', () => this.editor.fitView());
    $('#open-references').addEventListener('click', async () => { await this.referencePromise; this.renderReferenceGallery(); });
    $('#download-json').addEventListener('click', () => this.downloadJSON());
    $('#import-json').addEventListener('click', () => $('#project-file').click());
  }

  renderReferenceGallery() {
    const content = $('#drawer-content');
    content.innerHTML = `
      <div class="gallery-toolbar"><button id="back-to-scene" class="back-link"><span data-icon="chevronLeft"></span> Scéna</button><span>41 REFERENČNÍCH OBRÁZKŮ</span></div>
      <p class="drawer-note">Vizuální inspirace pro fasády, městské prostředí, interiéry a materiály.</p>
      <div class="reference-grid">${this.references.map((file, index) => `
        <button class="reference-tile" data-image="${file}" aria-label="Otevřít referenci ${index + 1}">
          <img src="${import.meta.env.BASE_URL}reference/${file}" alt="Architektonická reference ${index + 1}" loading="lazy" />
          <span>${String(index + 1).padStart(2, '0')}</span>
        </button>`).join('')}</div>
    `;
    hydrateIcons(content);
    $('#back-to-scene').addEventListener('click', () => this.renderScenePanel());
    $$('[data-image]', content).forEach((button) => button.addEventListener('click', () => this.openImage(button.dataset.image)));
  }

  openImage(file) {
    const overlay = document.createElement('div');
    overlay.className = 'image-viewer';
    overlay.innerHTML = `<button class="image-viewer-close" aria-label="Zavřít"><span data-icon="close"></span></button><img src="${import.meta.env.BASE_URL}reference/${file}" alt="Architektonická reference" />`;
    overlay.addEventListener('click', (event) => { if (event.target === overlay || event.target.closest('.image-viewer-close')) overlay.remove(); });
    document.body.appendChild(overlay);
    hydrateIcons(overlay);
  }

  renderExportPanel() {
    $('#drawer-content').innerHTML = `
      <div class="export-intro"><div class="export-symbol"><span data-icon="box3d" data-icon-size="25"></span></div><strong>Připravit model pro další použití</strong><p>Export zahrnuje pouze viditelné díly a počítá se mimo hlavní vlákno, aby pracovní plocha zůstala plynulá.</p></div>
      <div class="export-options">
        <button class="export-card" data-export="glb"><span class="export-file-icon"><span data-icon="box3d"></span></span><span><strong>GLB</strong><small>Prohlížeče, Blender, 3D aplikace</small></span><i data-icon="download"></i></button>
        <button class="export-card" data-export="stl"><span class="export-file-icon stl">STL</span><span><strong>STL</strong><small>3D tisk · jednotky v milimetrech</small></span><i data-icon="download"></i></button>
        <button class="export-card" id="export-json"><span class="export-file-icon json"><span data-icon="fileJson"></span></span><span><strong>JSON</strong><small>Projekt pro další úpravy v editoru</small></span><i data-icon="download"></i></button>
      </div>
      <div class="export-scale"><label for="unit-scale">Velikost modulu</label><select id="unit-scale"><option value="8">1 jednotka = 8 mm</option><option value="10">1 jednotka = 10 mm</option><option value="20">1 jednotka = 20 mm</option><option value="100">1 jednotka = 100 mm</option></select></div>
      <div class="export-note"><strong>Osa STL</strong><span>Model bude převeden z +Y nahoru na +Z nahoru a položen na tiskovou podložku.</span></div>
      <div id="export-status" class="export-status" aria-live="polite"></div>
    `;
    hydrateIcons($('#drawer-content'));
    $$('[data-export]', $('#drawer-content')).forEach((button) => button.addEventListener('click', () => this.doExport(button.dataset.export)));
    $('#export-json').addEventListener('click', () => this.downloadJSON());
  }

  async doExport(format) {
    const status = $('#export-status');
    const buttons = $$('[data-export]', $('#drawer-content'));
    buttons.forEach((button) => { button.disabled = true; });
    status.textContent = `Připravuji ${format.toUpperCase()}…`;
    try {
      const unitScale = Number($('#unit-scale').value || 8);
      const result = await this.exportService.export(this.editor.getBlocks(), format, unitScale);
      this.downloadBlob(result.blob, result.filename);
      status.textContent = `${format.toUpperCase()} připraven. Soubor byl stažen.`;
      this.showToast(`Export ${format.toUpperCase()} dokončen.`);
    } catch (error) {
      status.textContent = `Export se nezdařil: ${error.message}`;
      this.showToast(error.message);
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  renderSettingsPanel() {
    $('#drawer-content').innerHTML = `
      <div class="settings-group"><div class="settings-label">ROZLOŽENÍ OVLÁDÁNÍ</div><div class="handedness-choice">
        <button id="hand-right" class="hand-card ${this.handedness === 'right' ? 'selected' : ''}"><span data-icon="hand"></span><strong>Pravák</strong><small>Dok vpravo</small></button>
        <button id="hand-left" class="hand-card ${this.handedness === 'left' ? 'selected' : ''}"><span data-icon="hand"></span><strong>Levák</strong><small>Dok vlevo</small></button>
      </div></div>
      <div class="settings-group theme-status-group"><div class="settings-label">VZHLED EDITORU</div><div class="setting-row"><div><strong>Dark Studio</strong><small>Kontrastní pracovní plocha · tlumené panely</small></div><span class="setting-value theme-value"><span data-icon="moon"></span> ACTIVE</span></div></div>
      <div class="settings-group"><div class="settings-label">PRACOVNÍ MŘÍŽKA</div><div class="setting-row"><div><strong>Jednotková mřížka</strong><small>Rozteč 1 × 1 · výška vrstvy 0,5</small></div><span class="setting-value">1u</span></div></div>
      <div class="settings-group"><div class="settings-label">OVLÁDÁNÍ</div><div class="shortcut-row"><kbd>Ctrl</kbd><span>+</span><kbd>Z</kbd><small>Zpět</small></div><div class="shortcut-row"><kbd>Ctrl</kbd><span>+</span><kbd>Shift</kbd><span>+</span><kbd>Z</kbd><small>Znovu</small></div><div class="shortcut-row"><kbd>R</kbd><small>Otočit vybraný díl</small></div><div class="shortcut-row"><kbd>Esc</kbd><small>Ukončit vkládání</small></div></div>
      <div class="settings-group"><div class="settings-label">PROJEKT</div><button class="secondary-wide" id="save-project"><span data-icon="save"></span> Uložit projekt</button><button class="secondary-wide" id="load-project-file"><span data-icon="upload"></span> Importovat projekt JSON</button></div>
      <div class="settings-footnote">Reál 3D Builder · Dark Studio<br>Lokální ukládání v tomto prohlížeči.</div>
    `;
    hydrateIcons($('#drawer-content'));
    $('#hand-right').addEventListener('click', () => this.setHandedness('right'));
    $('#hand-left').addEventListener('click', () => this.setHandedness('left'));
    $('#save-project').addEventListener('click', () => this.saveNow(true));
    $('#load-project-file').addEventListener('click', () => $('#project-file').click());
  }

  setHandedness(value) {
    this.handedness = value;
    localStorage.setItem('real3d:handedness', value);
    this.applyHandedness();
    this.renderSettingsPanel();
    this.scheduleSave();
  }

  applyHandedness() {
    document.body.classList.toggle('hand-left', this.handedness === 'left');
    this.editor.handedness = this.handedness;
  }

  confirmDelete() {
    const block = this.editor.getSelected();
    if (!block) return;
    this.showConfirm(`Smazat „${block.name}“?`, 'Tuto změnu lze vrátit pomocí Zpět.', () => this.editor.removeSelected());
  }

  showConfirm(title, detail, action) {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `<div class="confirm-card"><div class="confirm-mark"><span data-icon="alert"></span></div><strong data-confirm-title></strong><p data-confirm-detail></p><div class="confirm-actions"><button class="secondary-button" data-cancel>Nechat</button><button class="danger-button" data-confirm><span data-icon="trash"></span> Smazat</button></div></div>`;
    overlay.querySelector('[data-confirm-title]').textContent = title;
    overlay.querySelector('[data-confirm-detail]').textContent = detail;
    document.body.appendChild(overlay);
    hydrateIcons(overlay);
    overlay.querySelector('[data-cancel]').addEventListener('click', () => overlay.remove());
    overlay.querySelector('[data-confirm]').addEventListener('click', () => { overlay.remove(); action(); });
    overlay.addEventListener('click', (event) => { if (event.target === overlay) overlay.remove(); });
  }

  showToast(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => toast.classList.remove('visible'), 2600);
  }

  showSaveStatus(text, error = false) {
    const element = $('#save-status');
    element.innerHTML = `<i></i> ${text}`;
    element.classList.toggle('error', error);
  }

  scheduleSave() {
    this.showSaveStatus('Ukládám…');
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), 1000);
  }

  async saveNow(showToast = false) {
    clearTimeout(this.saveTimer);
    try {
      const project = this.editor.serialize(this.projectName);
      project.id = this.projectId;
      project.handedness = this.handedness;
      await this.persistence.save(project);
      this.showSaveStatus('Uloženo');
      if (showToast) this.showToast('Projekt je uložen v tomto prohlížeči.');
      return true;
    } catch (error) {
      this.showSaveStatus('Neuloženo', true);
      if (showToast) this.showToast(error.message);
      return false;
    }
  }

  downloadJSON() {
    const project = this.editor.serialize(this.projectName);
    project.id = this.projectId;
    this.downloadBlob(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }), `${this.slug(this.projectName)}.json`);
  }

  async importProjectFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Soubor je příliš velký (limit 10 MB).');
      const project = JSON.parse(await file.text());
      if (!project || !Array.isArray(project.nodes) || ![1, 2].includes(project.schemaVersion)) throw new Error('Soubor nemá podporovaný formát Reál 3D Builderu.');
      this.editor.loadProject(project);
      if (project.handedness === 'left' || project.handedness === 'right') {
        this.handedness = project.handedness;
        localStorage.setItem('real3d:handedness', this.handedness);
        this.applyHandedness();
      }
      this.projectName = String(project.name || file.name.replace(/\.json$/i, '')).slice(0, 60);
      $('#project-name').value = this.projectName;
      this.scheduleSave();
      this.closeDrawer();
      this.showToast('Projekt byl načten.');
    } catch (error) {
      this.showToast(`Import se nezdařil: ${error.message}`);
    } finally {
      event.target.value = '';
    }
  }

  downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  slug(value) {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'real3d-projekt';
  }
}
