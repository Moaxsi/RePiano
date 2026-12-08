const firstNote = 21;
const lastNote = 108;
let whiteIndex = 0;

export const pianoKeys = Array.from({ length: lastNote - firstNote + 1 }, (_, index) => {
  const note = firstNote + index;
  const black = [1, 3, 6, 8, 10].includes(note % 12);
  const position = whiteIndex;
  if (!black) whiteIndex++;
  return { note, black, position };
});

export function instrumentLabel(plugin) {
  return plugin.replace(/^[^:]+:\s*/, "").replace(/\s+\([^()]*\)$/, "");
}

export function ActivityMeter({ master = false, meterRef }) {
  const label = master ? "Master" : "Zona";
  return (
    <div className="live-vu" data-master={master} ref={meterRef}
      title={label + " · Nivel estimado por notas MIDI, sustain y volumen"}
      role="img" aria-label={label + " · Nivel estimado por notas MIDI, sustain y volumen"}>
      <div className="live-vu-track"><i /></div>
      {master && <span aria-hidden="true" className="live-vu-scale" />}
      <div className="live-vu-track"><i /></div>
    </div>
  );
}

const pitchSteps = {
  ArrowUp: 512, ArrowRight: 512, ArrowDown: -512, ArrowLeft: -512,
  PageUp: 2048, PageDown: -2048, Home: -16383, End: 16383,
};

export function ControllerWheel({ label, wheelRef, inputRef, disabled, onPitch }) {
  const center = () => onPitch(8192);
  return (
    <div className="live-wheel" data-centered={Boolean(onPitch)} ref={wheelRef}
      role={onPitch ? undefined : "img"} aria-label={onPitch ? undefined : label}>
      <span className="live-wheel-track" aria-hidden="true"><i /></span>
      {onPitch && <input type="range" ref={inputRef} className="live-wheel-input"
        aria-label={label} aria-orientation="vertical" aria-valuetext="Centro"
        min="0" max="16383" step="1" defaultValue="8192" disabled={disabled}
        onChange={(event) => onPitch(+event.target.value)}
        onPointerUp={center} onPointerCancel={center} onLostPointerCapture={center} onBlur={center}
        onKeyDown={(event) => {
          const step = pitchSteps[event.key];
          if (!Number.isFinite(step)) return;
          event.preventDefault();
          onPitch(Math.min(16383, Math.max(0, +event.currentTarget.value + step)));
        }}
        onKeyUp={(event) => { if (Number.isFinite(pitchSteps[event.key])) center(); }} />}
      <span className="live-wheel-label">{label}</span>
    </div>
  );
}

export function KnobFace({ active, reading, detailed = false }) {
  const { amount, label } = reading;
  return (
    <span className="live-knob-face" data-active={active} data-detailed={detailed}
      style={{ "--angle": 270 * amount - 135 + "deg", "--sweep": 270 * amount + "deg" }}
      aria-hidden={detailed ? undefined : true}>
      <span className="live-knob-ring"><i /></span>
      <span className="live-knob-cap" />
      {detailed && <output className="live-knob-value">{label}</output>}
    </span>
  );
}
