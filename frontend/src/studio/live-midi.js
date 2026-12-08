import { request } from "../api.js";

const shortcutRoot = "/api/studio/atajos-midi";

export const presetButtons = ["TONE", "RHYTHM", "REGISTRATION", "TEMPO"];
export const knobNames = ["K1", "K2", "K3"];
// CC 1 also comes from the physical modulation wheel, so K3 uses MIDI Learn.
export const knobControllers = { K1: 74, K2: 71 };

export function knobForMessage(knobs, message) {
  if (message?.type !== "cc") return;
  return knobNames.find((name) => midiMatches(knobs[name]?.binding, message, true))
    ?? knobNames.find((name) => !knobs[name]?.binding && knobControllers[name] === message.number);
}

// Keep single-unit precision around zero, with the full effect range at both ends.
export function knobEffectValue([min, max], raw) {
  const bipolar = min < 0;
  const steps = bipolar ? (raw < 64 ? 64 : 63) : 127;
  const distance = bipolar ? Math.abs(raw - 64) : raw;
  const limit = bipolar && raw < 64 ? -min : max;
  const fine = Math.min(32, limit);
  const value = distance <= fine ? distance : fine + Math.round((distance - fine) * (limit - fine) / (steps - fine));
  return bipolar && raw < 64 ? -value : value;
}

const shortcutStorage = "repiano.live.midi-shortcuts";
const reservedCC = new Set([0, 6, 32, 38, 64, 67, 96, 97, 98, 99, 100, 101, 120, 121, 122, 123, 124, 125, 126, 127]);

export function midiMessage(input, data, banks) {
  const [status, number, value] = data;
  const channel = status & 15;
  const source = input.name ? [input.manufacturer, input.name].filter(Boolean).join(" / ") : input.id;
  const port = input.id + "/" + channel;
  const kind = status & 240;
  if (kind === 176 && (number === 0 || number === 32)) {
    const bank = banks.get(port) ?? [0, 0];
    bank[number === 0 ? 0 : 1] = value;
    banks.set(port, bank);
  }
  if (kind === 192) return { type: "pc", source, channel, number, bank: (banks.get(port) ?? [0, 0]).join("/") };
  if (kind === 176 && !reservedCC.has(number)) return { type: "cc", source, channel, number, value };
  if (kind === 144 && value) return { type: "note", source, channel, number };
  if (status === 250 || status === 252) return { type: "transport", source, number: status };
  return null;
}

export function midiMatches(binding, message, knob = false) {
  return Boolean(binding && message && binding.type === message.type && binding.source === message.source
    && binding.channel === message.channel && binding.number === message.number
    && binding.bank === message.bank && (knob || binding.value === message.value));
}

export function midiLabel(binding) {
  if (!binding) return "Sin señal asignada";
  const { source, type, channel, number, bank, value } = binding;
  if (type === "transport") return source + " · " + (number === 250 ? "Inicio MIDI" : "Parada MIDI");
  const signal = type === "pc" ? "PC " + number + " · Banco " + bank
    : type === "cc" ? "CC " + number + (value === undefined ? "" : " · Valor " + value)
      : "Nota " + number;
  return source + " · " + signal + " · Canal " + (channel + 1);
}

export async function loadShortcuts() {
  let legacy;
  try {
    const settings = JSON.parse(localStorage.getItem(shortcutStorage));
    legacy = Object.fromEntries(presetButtons.filter((name) => {
      const target = settings?.[name]?.target;
      return target === "" || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(target);
    }).map((name) => [name, settings[name]]));
  } catch {
    legacy = {};
  }
  if (!Object.keys(legacy).length) return request(shortcutRoot);
  const saved = await request(shortcutRoot + "?importar=true", { method: "PATCH", body: legacy });
  try { localStorage.removeItem(shortcutStorage); } catch { /* The import is idempotent. */ }
  return saved;
}

export function storeShortcut(name, settings) {
  return request(shortcutRoot, { method: "PATCH", body: { [name]: settings } });
}

export function knobReading(knob, zones, ranges) {
  const range = ranges.get(knob?.effect);
  if (!range) return { amount: 0, label: "–" };
  const [min, max] = range;
  const values = zones.filter(({ channel, plugin }) => plugin && knob.zones.includes(channel))
    .map(({ effects }) => effects?.[knob.effect] ?? 0);
  const value = values[0] ?? 0;
  return {
    amount: (value - min) / (max - min),
    label: values.some((entry) => entry !== value) ? "Varios" : (min < 0 && value > 0 ? "+" : "") + value,
  };
}

export function normalizeKnobs(knobs, zones, effects) {
  return Object.fromEntries(knobNames.flatMap((name) => {
    const knob = knobs?.[name];
    if (!knob || typeof knob !== "object") return [];
    const binding = knob.binding;
    return [[name, {
      effect: effects.has(knob.effect) ? knob.effect : "",
      zones: Array.isArray(knob.zones) ? [...new Set(knob.zones.filter((channel) =>
        Number.isInteger(channel) && zones.some((zone) => zone.channel === channel)))] : [],
      binding: binding?.type === "cc" && typeof binding.source === "string"
        && Number.isInteger(binding.channel) && binding.channel >= 0 && binding.channel < 16
        && Number.isInteger(binding.number) && binding.number >= 0 && binding.number < 128
        && !reservedCC.has(binding.number)
        ? { type: "cc", source: binding.source, channel: binding.channel, number: binding.number }
        : null,
    }]];
  }));
}

export function shortcutPreset(library, target) {
  return library.find(({ id }) => id === target);
}

// Each unlearned shortcut also has a usable Program Change slot.
export function matchesShortcut(name, entry, message) {
  if (!entry?.target || !message) return false;
  return entry.binding ? midiMatches(entry.binding, message)
    : message.type === "pc" && message.number === presetButtons.indexOf(name);
}
