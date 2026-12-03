import { useEffect, useRef } from 'react';

export default function MediaLinksEditor({ value, onChange, error }) {
  const root = useRef(null);
  const pendingFocus = useRef(null);
  const links = (value || '').split(/\r?\n/);
  useEffect(() => {
    if (pendingFocus.current === null) return;
    root.current?.querySelectorAll('input')[pendingFocus.current]?.focus();
    pendingFocus.current = null;
  }, [value]);
  const update = (next) => onChange(next.join('\n'));
  return <fieldset ref={root} className="media-links-editor field-wide">
    <legend>Audio y videos · opcional</legend>
    <p id="media-links-help" className="field-help">Añade enlaces de YouTube, Google Drive, SoundCloud, Spotify o Apple Music. Se mostrarán en este orden, uno debajo de otro.</p>
    {error && <p id="field-videoUrl-error" className="field-error" role="alert">{error}</p>}
    <div className="media-link-rows">
      {links.map((link, index) => <div className="media-link-row" key={index}>
        <label className="field" htmlFor={`field-videoUrl-${index}`}>
          <span>Enlace {index + 1}</span>
          <input id={`field-videoUrl-${index}`} name={`videoUrl.${index}`} type="url"
            value={link} maxLength={2048} placeholder="https://…" aria-invalid={!!error}
            aria-describedby={error ? 'field-videoUrl-error media-links-help' : 'media-links-help'}
            onChange={event => update(links.map((item, i) => i === index ? event.target.value : item))} />
        </label>
        <button type="button" className="media-link-remove" disabled={links.length === 1 && !link}
          aria-label={`Quitar enlace ${index + 1}`} onClick={() => {
            pendingFocus.current = Math.max(0, index - 1);
            update(links.length === 1 ? [''] : links.filter((_, i) => i !== index));
          }}>Quitar</button>
      </div>)}
    </div>
    <button type="button" className="media-link-add" disabled={links.length >= 20} onClick={() => {
      pendingFocus.current = links.length;
      update([...links, '']);
    }}>+ Añadir enlace</button>
  </fieldset>;
}
