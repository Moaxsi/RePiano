export const VOLUME_CONTROLS = ['Volume', 'Treble', 'Bass', 'Middle'];
export const EFFECTS = ['Gain', 'Presence', 'Reverb', 'Chorus', 'Delay', 'Feedback', 'Compression', 'Tremolo'];
export const GUITAR_SETTINGS = [...VOLUME_CONTROLS, ...EFFECTS];

export function settingValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(10, Math.round(number * 10) / 10)) : 0;
}

export function effectsFrom(configs) {
  return Object.fromEntries((configs?.[0]?.parametros || []).map(p => [p.nombre, settingValue(p.valor)]));
}

export function visibleSettings(names, values, editing = false) {
  return editing ? names : names.filter(name => settingValue(values[name]) > 0);
}

export function guitarParameters(values) {
  return GUITAR_SETTINGS.map(nombre => ({ nombre, valor: String(settingValue(values[nombre])), parte: 'Guitarra', notas: null }));
}
