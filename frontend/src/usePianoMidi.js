import { useEffect, useRef, useState } from 'react';
import { midiEvent, midiTime } from './piano-take.js';

export function usePianoMidi(session, editable) {
  const [ports, setPorts] = useState([]);
  const [selected, select] = useState('');
  const [status, setStatus] = useState('');
  const access = useRef(null), input = useRef(null), generation = useRef(0);
  const preferred = useRef('');

  function detach() {
    if (input.current) input.current.onmidimessage = null;
    input.current = null;
    session.silence();
  }

  function refresh() {
    if (!access.current) return;
    const list = [...access.current.inputs.values()].filter(p => p.state === 'connected');
    const choice = list.find(p => p.id === preferred.current) ?? list.find(p => /casio/i.test(p.name)) ?? list[0];
    if (input.current !== (choice ?? null)) {
      detach();
      if (choice) {
        input.current = choice;
        choice.onmidimessage = event => session.midiInput(midiEvent(event.data), midiTime(event.timeStamp, performance.now()));
      }
    }
    setPorts(list);
    select(choice?.id ?? '');
    setStatus(choice ? '' : 'Esperando un teclado USB. Conecta el Casio y enciéndelo.');
  }

  async function connect() {
    session.audio();
    if (!navigator.requestMIDIAccess) {
      setStatus('Abre RePiano en Chrome o Edge desde localhost o HTTPS para usar MIDI.');
      return;
    }
    const version = generation.current;
    setStatus('Buscando entradas MIDI…');
    try {
      const result = await navigator.requestMIDIAccess({ sysex: false });
      if (generation.current !== version) return;
      access.current = result;
      result.onstatechange = refresh;
      refresh();
    } catch {
      if (generation.current === version) setStatus('Revisa el permiso MIDI de este sitio y vuelve a conectar.');
    }
  }

  useEffect(() => {
    if (!editable) return;
    const version = generation.current;
    navigator.permissions?.query({ name: 'midi', sysex: false }).then(result => {
      if (version === generation.current && result.state === 'granted') connect();
    }).catch(() => {});
    return () => {
      generation.current++;
      if (access.current) access.current.onstatechange = null;
      access.current = null;
      detach();
    };
  }, [session, editable]);
  return { ports, selected, status, connect, choose(id) { preferred.current = id; refresh(); } };
}
