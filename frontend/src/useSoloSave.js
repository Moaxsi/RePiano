import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { request } from './api.js';
import { SoloSaveQueue, soloState, soloStorageKey } from './solo-library.js';

export default function useSoloSave({ draft, initialSong, instrument, editing }) {
  const [status, setStatus] = useState(editing ? 'saved' : 'new');
  const [error, setError] = useState('');
  const [storageError, setStorageError] = useState(false);
  const state = soloState(draft, instrument), signature = JSON.stringify(state);
  const queue = useRef(null), previous = useRef(signature), timer = useRef();
  if (!queue.current) queue.current = new SoloSaveQueue({
    revision: initialSong?.revisionSolos || 0,
    send: (data, revision) => request(`/api/canciones/${initialSong.id}/solos`, { method: 'PUT', body: { ...data, instrumento: instrument, revision } }),
    persist: snapshot => {
      if (!editing) return;
      try {
        localStorage.setItem(soloStorageKey(instrument, initialSong.id), JSON.stringify({ ...snapshot, songId: initialSong.id, instrumento: instrument }));
        setStorageError(false);
      } catch { setStorageError(true); }
    },
    status: (value, cause) => { setStatus(value); setError(cause?.campos && Object.keys(cause.campos).length ? Object.values(cause.campos).join(' ') : cause?.message || ''); },
  });
  const flush = () => queue.current.flush();
  useLayoutEffect(() => {
    if (!editing) return;
    if (signature !== previous.current) {
      previous.current = signature;
      queue.current.enqueue(state);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => flush().catch(() => {}), 700);
    }
  }, [signature, editing]);
  useEffect(() => {
    if (!editing) return;
    const sync = () => flush().catch(() => {});
    const hidden = () => { if (document.hidden) sync(); };
    window.addEventListener('online', sync); document.addEventListener('visibilitychange', hidden);
    const retry = setInterval(() => { if (!queue.current.conflict && queue.current.pending) sync(); }, 12000);
    return () => {
      clearTimeout(timer.current); clearInterval(retry);
      window.removeEventListener('online', sync); document.removeEventListener('visibilitychange', hidden);
      sync();
    };
  }, [editing]);
  const labels = { new: 'Borrador local. Guarda la canción para activar el guardado automático de solos.', saved: 'Solos guardados en la base de datos',
    saving: 'Guardando solos…', pending: 'Cambios de solos pendientes de sincronizar', error: 'Sin sincronizar. Tu copia local se conserva.', conflict: 'Otra pestaña cambió los solos. Tu copia local se conserva.' };
  return { queue: value => queue.current.enqueue(soloState(value, instrument)), status, message: error || labels[status], storageError, flush, revision: () => queue.current.revision,
    retry: () => flush().catch(() => {}) };
}
