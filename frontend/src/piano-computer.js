export const pianoComputerKeys = [
  { code: 'KeyA', label: 'A', offset: 0 },
  { code: 'KeyW', label: 'W', offset: 1, black: true },
  { code: 'KeyS', label: 'S', offset: 2 },
  { code: 'KeyE', label: 'E', offset: 3, black: true },
  { code: 'KeyD', label: 'D', offset: 4 },
  { code: 'KeyF', label: 'F', offset: 5 },
  { code: 'KeyT', label: 'T', offset: 6, black: true },
  { code: 'KeyG', label: 'G', offset: 7 },
  { code: 'KeyY', label: 'Y', offset: 8, black: true },
  { code: 'KeyH', label: 'H', offset: 9 },
  { code: 'KeyU', label: 'U', offset: 10, black: true },
  { code: 'KeyJ', label: 'J', offset: 11 },
  { code: 'KeyK', label: 'K', offset: 12 },
  { code: 'KeyO', label: 'O', offset: 13, black: true },
  { code: 'KeyL', label: 'L', offset: 14 },
  { code: 'KeyP', label: 'P', offset: 15, black: true },
  { code: 'Semicolon', label: 'Ñ / ;', offset: 16 },
  { code: 'Quote', label: '´ / ’', offset: 17 },
];
const offsets = new Map(pianoComputerKeys.map(key => [key.code, key.offset]));
export const pianoTransportCodes = ['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
export function computerBindings(mode = 'default', octave = 4, custom = {}) {
  if (mode === 'disabled') return [];
  if (mode === 'custom') return Object.entries(custom || {}).filter(([code, key]) =>
    validComputerCode(code) && Number.isInteger(key?.pitch) && key.pitch >= 21 && key.pitch <= 108 && typeof key.label === 'string'
  ).map(([code, key]) => ({ code, pitch: key.pitch, label: key.label.slice(0, 16) }));
  return pianoComputerKeys.map(key => ({ ...key, pitch: computerPitch(key.code, octave),
    label: key.code === 'Semicolon' ? 'Ñ' : key.code === 'Quote' ? '´' : key.label }));
}
export function validComputerCode(code) {
  return typeof code === 'string' && !!code && !['Unidentified', 'Tab', 'Escape', 'CapsLock', 'Fn', 'FnLock'].includes(code)
    && !/^(Meta|Control|Alt|Shift)/.test(code);
}
export function computerKeyLabel(event) {
  const special = { ' ': 'Espacio', Backspace: '⌫', Delete: '⌦', Enter: '↵', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
  if (event.key === 'Dead') return event.code === 'Quote' ? '´' : event.code === 'BracketLeft' ? '`' : event.code;
  return (special[event.key] || (event.key?.length === 1 ? event.key.toLocaleUpperCase() : event.key) || event.code).slice(0, 16);
}
export function assignComputerKey(mapping, pitch, event) {
  if (!validComputerCode(event.code) || !Number.isInteger(pitch) || pitch < 21 || pitch > 108) return mapping;
  const next = Object.fromEntries(Object.entries(mapping).filter(([code, key]) => code !== event.code && key.pitch !== pitch));
  next[event.code] = { pitch, label: computerKeyLabel(event) };
  return next;
}
export function computerPitch(code, octave) {
  const offset = offsets.get(code);
  if (offset === undefined || !Number.isInteger(octave) || octave < 0 || octave > 8) return null;
  return (octave + 1) * 12 + offset;
}
export function computerInputBlocked(target) {
  return !!target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="menu"], [role="dialog"]');
}
export function bindPianoComputer(target, session, { octave, bindings, channel = 1, blocked = () => false }) {
  const held = new Map();
  const mapping = new Map((bindings ?? computerBindings('default', octave)).map(key => [key.code, key.pitch]));
  const release = () => {
    for (const pitch of held.values()) session.input({ type: 'off', channel, pitch });
    held.clear();
  };
  const down = event => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || computerInputBlocked(event.target) || blocked()) return;
    const pitch = mapping.get(event.code);
    if (pitch == null || held.has(event.code) || (!['idle', 'record', 'countdown'].includes(session.mode) && !(session.mode === 'play' && session.punchEnabled))) return;
    event.preventDefault();
    session.audio();
    held.set(event.code, pitch);
    session.input({ type: 'on', channel, pitch, velocity: 100 });
  };
  const up = event => {
    if (!held.has(event.code)) return;
    event.preventDefault();
    session.input({ type: 'off', channel, pitch: held.get(event.code) });
    held.delete(event.code);
  };
  const focus = event => { if (computerInputBlocked(event.target) || blocked()) release(); };
  const hidden = () => { if (target.hidden) release(); };
  target.addEventListener('keydown', down);
  target.addEventListener('keyup', up);
  target.addEventListener('focusin', focus);
  target.addEventListener('visibilitychange', hidden);
  target.defaultView?.addEventListener('blur', release);
  return () => {
    release();
    target.removeEventListener('keydown', down);
    target.removeEventListener('keyup', up);
    target.removeEventListener('focusin', focus);
    target.removeEventListener('visibilitychange', hidden);
    target.defaultView?.removeEventListener('blur', release);
  };
}
