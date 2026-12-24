const DB_NAME = 'real3d-builder';
const DB_VERSION = 1;
const STORE = 'projects';

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('IndexedDB není dostupná.'));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Databázi nelze otevřít.'));
  });
}

export class Persistence {
  constructor() {
    this.dbPromise = null;
  }

  async getDb() {
    if (!this.dbPromise) this.dbPromise = openDatabase();
    return this.dbPromise;
  }

  async save(project) {
    try {
      const db = await this.getDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(project);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      return 'indexeddb';
    } catch (error) {
      try {
        localStorage.setItem(`real3d:${project.id}`, JSON.stringify(project));
        localStorage.setItem('real3d:lastProject', project.id);
        return 'localstorage';
      } catch {
        throw new Error(`Projekt se nepodařilo uložit: ${error.message}`);
      }
    }
  }

  async load(id) {
    try {
      const db = await this.getDb();
      const record = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const request = tx.objectStore(STORE).get(id);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });
      if (record) return record;
    } catch { /* localStorage fallback below */ }
    try {
      const raw = localStorage.getItem(`real3d:${id}`);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  async list() {
    try {
      const db = await this.getDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const request = tx.objectStore(STORE).getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
      });
    } catch {
      const projects = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (!key?.startsWith('real3d:') || key === 'real3d:lastProject') continue;
        try { projects.push(JSON.parse(localStorage.getItem(key))); } catch { /* ignore corrupt rows */ }
      }
      return projects.filter(Boolean);
    }
  }
}
