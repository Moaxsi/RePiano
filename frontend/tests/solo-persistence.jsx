import React from 'react';
import { createRoot } from 'react-dom/client';
import SongComposer from '../src/SongComposer.jsx';
import { emptyTake } from '../src/piano-take.js';
import { createSolo } from '../src/guitar-solos.js';
import '../src/styles.css';
import '../src/workspace.css';
const instrument = new URLSearchParams(location.search).get('instrument') || 'piano';
const id = instrument === 'piano' ? 91001 : 91002;
const key = `qa-server-${id}`;
const config = { nombre:'Principal', partes:['UPPER1','UPPER2','LOWER'].map(parte => ({ parte })), knobs:[], parametros:[] };
const seed = { id, instrumento:instrument, categoria:'covers', nombre:'Canción QA', letra:'[beyond]', configuraciones:[config],
  revisionSolos:0, solos:instrument === 'guitarra' ? [{ ...createSolo([]), nombre:'beyond' }] : [],
  solosPiano:instrument === 'piano' ? [{ ...emptyTake, nombre:'Intro QA', id:'intro', duracion:16000,
    notas:Array.from({ length:8 }, (_,i) => ({ tecla:60+i, canal:1, velocidad:80, inicio:i*2000, fin:i*2000+1500 })) }] : [],
  soloPianoPredeterminado:instrument === 'piano' ? 'intro' : null };
const song = JSON.parse(localStorage.getItem(key)) || seed;
song.soloPiano = song.solosPiano[0];
window.qaSong = song; window.qaOffline = false; window.qaConflict = false;
const nativeFetch = window.fetch.bind(window);
window.fetch = async (url, options = {}) => {
  if (url === '/api/catalogos') return Response.json({ tonos:[], funciones:[] });
  if (String(url).endsWith('/solos')) {
    if (window.qaOffline) throw new TypeError('Network failed');
    const data = JSON.parse(options.body);
    if (window.qaConflict || data.revision !== (window.qaSong.revisionSolos || 0)) return Response.json({ message:'Conflicto QA' }, { status:409 });
    window.qaSong = { ...window.qaSong, ...data, revisionSolos:data.revision + 1 };
    localStorage.setItem(key, JSON.stringify(window.qaSong));
    return Response.json({ ...data, revision:data.revision + 1 });
  }
  if (!String(url).startsWith('/api/')) return nativeFetch(url, options);
  throw new Error(`Unexpected request: ${url}`);
};
createRoot(document.getElementById('root')).render(<div style={{maxWidth:1200,margin:'24px auto',padding:16,height:'calc(100dvh - 80px)'}}><SongComposer instrument={instrument} category="covers" initialSong={song} onSaved={() => {}} onCancel={() => {}} /></div>);
