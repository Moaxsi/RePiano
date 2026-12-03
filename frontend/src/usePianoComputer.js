import { useEffect } from 'react';
import { bindPianoComputer } from './piano-computer.js';

export function usePianoComputer(session, { editable, studio, bindings, channel, fullscreen, panel }) {
  useEffect(() => {
    if (!editable) return;
    return bindPianoComputer(document, session, { bindings, channel,
      blocked: () => !!panel || !studio.current?.getClientRects().length || !!document.querySelector('dialog[open], .piano-popover'),
    });
  }, [session, editable, studio, bindings, channel, fullscreen, panel]);
}
