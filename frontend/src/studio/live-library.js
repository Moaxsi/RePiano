import { request } from "../api.js";

export const presetRoot = "/api/studio/presets";
export const presetDocuments = new Map();
let rows = [];
let version = 0;
let pendingLibrary;
let database;
const pendingDocuments = new Map();

function store(mode, action) {
  database ??= new Promise((resolve, reject) => {
    const open = indexedDB.open("repiano-presets", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("presets");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  }).catch(() => null);
  return database.then((db) => {
    if (!db) return;
    return new Promise((resolve, reject) => {
      const tx = db.transaction("presets", mode);
      const result = action(tx.objectStore("presets"));
      tx.oncomplete = () => resolve(result.result);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  }).catch(() => undefined);
}

export function cachedPresets() {
  return rows;
}

export async function loadCachedPresets() {
  const original = rows;
  if (original.length) return original;
  const cached = await store("readonly", (db) => db.get("library"));
  if (rows === original && Array.isArray(cached)) rows = cached;
  return rows;
}

export function updatePresets(update) {
  rows = update(rows);
  version++;
  void store("readwrite", (db) => db.put(rows, "library"));
  return rows;
}

export function refreshPresets() {
  if (!pendingLibrary) {
    const original = version;
    pendingLibrary = request(presetRoot).then((fresh) => {
      // A save or delete may have completed while the list was in flight.
      if (version === original) updatePresets(() => fresh);
      return rows;
    }).finally(() => { pendingLibrary = null; });
  }
  return pendingLibrary;
}

export function cachePreset(id, data, persist = true) {
  presetDocuments.delete(id);
  presetDocuments.set(id, data);
  if (presetDocuments.size > 24)
    presetDocuments.delete(presetDocuments.keys().next().value);
  if (persist) {
    void store("readwrite", (db) => {
      const put = db.put(data, id);
      const keys = db.getAllKeys();
      keys.onsuccess = () => {
        const docs = keys.result.filter((key) => key !== "library");
        if (docs.length <= 24) return;
        // Active entries are the most recently accessed in this session.
        for (const key of docs.filter((key) => !presetDocuments.has(key)).slice(0, docs.length - 24)) {
          db.delete(key);
        }
      };
      return put;
    });
  }
}

export function forgetPreset(id) {
  presetDocuments.delete(id);
  void store("readwrite", (db) => db.delete(id));
}

export function presetDocument(row) {
  const cached = presetDocuments.get(row.id);
  if (cached?.revision === row.revision) {
    cachePreset(row.id, cached, false);
    return Promise.resolve(cached);
  }
  const key = row.id + "/" + row.revision;
  if (!pendingDocuments.has(key)) {
    pendingDocuments.set(key, store("readonly", (db) => db.get(row.id))
      .then((local) => {
        if (local?.revision === row.revision) {
          cachePreset(row.id, local, false);
          return local;
        }
        return request(presetRoot + "/" + row.id);
      })
      .then((data) => {
        const previous = presetDocuments.get(row.id);
        if (previous !== data && data.revision >= (previous?.revision ?? 0))
          cachePreset(row.id, data);
        return data;
      })
      .finally(() => pendingDocuments.delete(key)));
  }
  return pendingDocuments.get(key);
}

export const presetNameLimit = 120;

export function duplicatePresetName(name, presets) {
  const base = name.trim().replace(/ \(copia(?: \d+)?\)$/i, "");
  const used = new Set(presets.map(({ nombre }) => nombre.toLowerCase()));
  for (let copy = 1; ; copy++) {
    const suffix = copy === 1 ? " (copia)" : " (copia " + copy + ")";
    const candidate = base.slice(0, presetNameLimit - suffix.length).replace(/[\uD800-\uDBFF]$/, "").trimEnd() + suffix;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

const recentPresetKey = "repiano.live.last-preset";

export function lastPresetId() {
  try { return localStorage.getItem(recentPresetKey); } catch { return null; }
}

export function rememberPreset(id) {
  try {
    if (id) localStorage.setItem(recentPresetKey, id);
    else localStorage.removeItem(recentPresetKey);
  } catch {
    // Selecting presets still works when storage is unavailable.
  }
}

export function preloadPresetLibrary() {
  const preload = (presets) => {
    const recent = presets.find(({ id }) => id === lastPresetId());
    const priority = recent ? [recent, ...presets.filter((preset) => preset !== recent)] : presets;
    for (const row of priority.slice(0, 8)) void presetDocument(row).catch(() => {});
  };
  void loadCachedPresets().then(preload);
  void refreshPresets().then(preload).catch(() => {});
}
