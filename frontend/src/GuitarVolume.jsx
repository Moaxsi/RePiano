import { useId } from 'react';
import { VOLUME_CONTROLS, settingValue, visibleSettings } from './guitar-settings.js';
import './guitar-effects.css';

export default function GuitarVolume({ value = {}, onChange, showZero = false }) {
  const id = useId();
  const names = visibleSettings(VOLUME_CONTROLS, value, !!onChange || showZero);
  const set = (name, next) => onChange?.({ ...value, [name]: settingValue(next) });
  const separated = names.includes('Volume') && names.length > 1;
  return <section className="guitar-volume" aria-label="Volumen y ecualización de guitarra">
    {onChange && <p className="field-help">Ajusta el volumen y el tono de tu amplificador. Desliza el control, usa las flechas o escribe un valor de 0 a 10.</p>}
    {!names.length ? <p className="field-help">No hay volumen ni ecualización configurados.</p> : <div className={`guitar-faders${separated ? ' has-master' : ''}`} style={{ '--channels': names.length }}>
      {names.map(name => {
        const number = settingValue(value[name]);
        return <div className={`guitar-fader${name === 'Volume' ? ' master-fader' : ''}`} key={name} style={{ '--level': number / 10 }}>
          <span className="fader-category">{name === 'Volume' ? 'NIVEL' : 'TONO'}</span>
          <label className="fader-name" htmlFor={onChange ? `${id}-${name}-range` : undefined}>{name}</label>
          <div className={`fader-slot${onChange ? ' is-editable' : ''}`} role={onChange ? undefined : 'img'} aria-label={onChange ? undefined : `${name}: ${number} de 10`}>
            <div className="fader-scale" aria-hidden="true">{[10,8,6,4,2,0].map(n => <span key={n}>{n}</span>)}</div>
            <div className="fader-track" aria-hidden="true"><i /></div>
            <div className="fader-thumb" aria-hidden="true"><i /></div>
            {onChange && <input id={`${id}-${name}-range`} className="fader-range" type="range" min={0} max={10} step={.1} value={number} aria-orientation="vertical" aria-valuetext={`${number} de 10`} onChange={e => set(name, e.target.value)} />}
          </div>
          {onChange ? <input className="fader-number" type="number" min={0} max={10} step={.1} aria-label={`${name}, valor`} value={number} onChange={e => set(name, e.target.value)} /> : <output className="fader-output">{number.toFixed(1)}</output>}
        </div>;
      })}
    </div>}
  </section>;
}
