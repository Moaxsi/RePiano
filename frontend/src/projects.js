let connection;

function database() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const open = indexedDB.open('repiano-proyectos', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('projects', { keyPath: 'id' });
    open.onerror = () => { connection = null; reject(open.error); };
    open.onsuccess = () => {
      open.result.onversionchange = () => { open.result.close(); connection = null; };
      resolve(open.result);
    };
  });
  return connection;
}

export async function readProject(id) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const read = db.transaction('projects').objectStore('projects').get(id);
    read.onsuccess = () => resolve(read.result);
    read.onerror = () => reject(read.error);
  });
}

export async function listProjects() {
  const db = await database();
  return new Promise((resolve, reject) => {
    const rows = [];
    const cursor = db.transaction('projects').objectStore('projects').openCursor();
    cursor.onerror = () => reject(cursor.error);
    cursor.onsuccess = () => {
      if (!cursor.result) { resolve(rows.sort((a, b) => b.updated - a.updated)); return; }
      const { id, nombre, instrumento, updated } = cursor.result.value;
      rows.push({ id, nombre, instrumento, updated });
      cursor.result.continue();
    };
  });
}

export async function saveProject(project) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('projects', 'readwrite');
    const store = tx.objectStore('projects');
    const read = store.get(project.id);
    const next = { ...project, revision: project.revision + 1, updated: Date.now() };
    let conflict = false;
    read.onsuccess = () => {
      if ((read.result?.revision || 0) !== project.revision) {
        conflict = true;
        tx.abort();
      } else store.put(next);
    };
    tx.oncomplete = () => resolve(next);
    tx.onabort = () => reject(new Error(conflict
      ? 'Otra pestaña guardó cambios. Abre el proyecto de nuevo para ver esa versión.'
      : 'No se pudo guardar. Comprueba el espacio disponible en este navegador.'));
  });
}
