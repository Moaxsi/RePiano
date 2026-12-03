import { useId, useRef } from "react";
import { EFFECTS, settingValue, visibleSettings } from "./guitar-settings.js";
import "./guitar-effects.css";
export default function GuitarEffects({ value = {}, onChange, controls = EFFECTS, showZero = false }) {
  const drag = useRef(null);
  const id = useId();
  const names = visibleSettings(controls, value, !!onChange || showZero);
  const set = (name, next) => onChange?.({ ...value, [name]: settingValue(next) });
  return <section className="guitar-effects" aria-label="Efectos de guitarra">
    {onChange && <p className="field-help">Anota los ajustes de tu amplificador y pedales. Escala de 0 a 10. Arrastra cada perilla hacia arriba o abajo, usa las flechas o escribe el valor.</p>}
    {!names.length && <p className="field-help">No hay efectos configurados.</p>}
    <div className="effect-knobs">{names.map(name => {
      const number = settingValue(value[name]);
      return <div className="effect-control" key={name}>
        <label htmlFor={onChange ? `${id}-${name}` : undefined}>{name}</label>
        <div className="effect-dial" role={onChange ? "slider" : "img"} tabIndex={onChange ? 0 : undefined}
          aria-label={onChange ? name : `${name}: ${number}`} aria-valuemin={onChange ? 0 : undefined} aria-valuemax={onChange ? 10 : undefined} aria-valuenow={onChange ? number : undefined}
          onPointerDown={e => { if (!onChange || e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { name, y: e.clientY, value: number }; }}
          onPointerMove={e => { if (drag.current?.name === name) set(name, drag.current.value + (drag.current.y - e.clientY) / 12); }}
          onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}
          onKeyDown={e => { const delta = {ArrowUp: .1, ArrowRight: .1, ArrowDown: -.1, ArrowLeft: -.1, PageUp: 1, PageDown: -1}[e.key]; if (delta != null || e.key === "Home" || e.key === "End") { e.preventDefault(); set(name, e.key === "Home" ? 0 : e.key === "End" ? 10 : number + delta); } }}>
          <span style={{ transform: `rotate(${-135 + number * 27}deg)` }}><i /></span>
        </div>
        {onChange ? <input id={`${id}-${name}`} aria-label={`${name}, valor`} type="number" min="0" max="10" step="0.1" value={number} onChange={e => set(name, Number(e.target.value))} /> : <output>{number.toFixed(1)}</output>}
      </div>;
    })}</div>
  </section>;
}
