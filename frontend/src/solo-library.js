import { emptyTake } from './piano-take.js';

export function pianoSolos(song = {}) {
  if (song.solosPiano?.length) return song.solosPiano;
  if (!song.soloPiano) return [];
  return [{ ...emptyTake, ...song.soloPiano, id: song.soloPiano.id || `legacy-${song.id || 'nuevo'}` }];
}
export function selectedPianoSolo(solos, selected, defaultId) {
  return solos.find(solo => solo.id === selected) || solos.find(solo => solo.id === defaultId) || solos[0];
}
export function pianoSoloState(solosPiano, preferred) {
  const soloPiano = selectedPianoSolo(solosPiano, preferred) || null;
  return { solosPiano, soloPiano, soloPianoPredeterminado: soloPiano?.id ?? null };
}
export function soloState(song = {}, instrumento = song.instrumento || 'piano') {
  const solosPiano = instrumento === 'piano' ? pianoSolos(song) : [];
  const { soloPianoPredeterminado } = pianoSoloState(solosPiano, song.soloPianoPredeterminado);
  return { solos: song.solos || [], solosPiano, soloPianoPredeterminado };
}
export function soloSignature(value) { return JSON.stringify(soloState(value, value.instrumento)); }
export const soloStorageKey = (instrument, id) => `repiano-solos-${instrument}-${id}`;

export function restoreSolos(song, stored, snapshot) {
  const server = soloState(song);
  const matching = snapshot?.instrumento === song.instrumento && snapshot?.songId === song.id;
  const candidate = snapshot?.pending && matching ? snapshot.data : stored;
  const differs = candidate && JSON.stringify(soloState(candidate, song.instrumento)) !== JSON.stringify(server);
  const archived = stored?.soloRecovery;
  const recovery = differs ? soloState(candidate, song.instrumento)
    : archived && JSON.stringify(soloState(archived, song.instrumento)) !== JSON.stringify(server) ? archived : null;
  return { ...server, recovery };
}

export class SoloSaveQueue {
  constructor({ revision = 0, send, persist, status }) {
    Object.assign(this, { revision, send, persist, status });
    this.pending = null; this.inflight = null; this.conflict = false;
  }
  enqueue(data) {
    this.pending = data;
    this.persist({ data, revision: this.revision, pending: true });
    this.status(this.conflict ? 'conflict' : 'pending');
  }
  async flush() {
    if (this.inflight) { await this.inflight; return this.flush(); }
    if (this.conflict) throw new Error('Otra pestaña modificó los solos. Tu copia local se conserva. Vuelve a abrir la canción para comparar.');
    if (!this.pending) return this.revision;
    const data = this.pending;
    this.status('saving');
    this.inflight = (async () => {
      try {
        const saved = await this.send(data, this.revision);
        this.revision = saved.revision;
        if (this.pending === data) this.pending = null;
        this.persist({ data: this.pending || data, revision: this.revision, pending: !!this.pending });
        this.status(this.pending ? 'pending' : 'saved');
      } catch (error) {
        this.conflict = error.status === 409;
        this.status(this.conflict ? 'conflict' : 'error', error);
        throw error;
      }
    })();
    try { await this.inflight; } finally { this.inflight = null; }
    return this.flush();
  }
}
