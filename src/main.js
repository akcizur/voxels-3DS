import './styles.css';
import { EditorCore } from './core/EditorCore.js';
import { Persistence } from './core/Persistence.js';
import { ExportService } from './core/ExportService.js';
import { AppUI } from './ui/AppUI.js';

const viewport = document.getElementById('viewport');
let ui = null;

const editor = new EditorCore(viewport, {
  onChange: (state) => { ui?.update(state); ui?.scheduleSave(); },
  onSelection: (block) => ui?.updateSelection(block),
  onHistoryChange: (history) => ui?.updateHistory(history),
  onToast: (message) => ui?.showToast(message),
  onModeChange: () => ui?.update(editor.getState()),
  onHaptic: (kind) => {
    if (!('vibrate' in navigator)) {
      document.body.classList.remove('haptic-pulse');
      void document.body.offsetWidth;
      document.body.classList.add('haptic-pulse');
    }
  },
});

const persistence = new Persistence();
const exportService = new ExportService();
ui = new AppUI(editor, persistence, exportService);

window.addEventListener('pagehide', () => {
  exportService.terminate();
  editor.dispose();
});
