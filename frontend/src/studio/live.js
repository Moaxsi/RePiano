import { request } from "../api.js";

export const liveKeys = "awsedftgyhujk";
const fixedVelocity = 112;
export const zoneColors = [
  "#a1e393",
  "#efad39",
  "#bb91e7",
  "#58c7e1",
  "#e49ea8",
  "#ccca7d",
];
export function zone(channel = 0, low = 21, high = 108) {
  return {
    channel,
    low,
    high,
    plugin: "",
    state: ";",
    volume: 0.7,
    sustain: 3,
    octave: 0,
    bendRange: 2,
  };
}
const bipolar = [-150, 150];
const unipolar = [0, 300];
const maxAttackMs = 7000;
const legacyMaxAttackMs = 20000;

export const toneEffectGroups = [
  ["Filter & Envelope", [
    ["cutoff", "Cutoff", bipolar],
    ["resonance", "Resonance", unipolar],
    ["attackMs", "Attack Time", [0, maxAttackMs], "s"],
    ["release", "Release Time", bipolar],
  ]],
  ["Modulation", [
    ["portamento", "Portamento Time", unipolar],
    ["modulation", "Modulation", unipolar],
    ["modulationRange", "Modulation Range", unipolar],
    ["vibratoRate", "Vibrato Rate", bipolar],
    ["vibratoDepth", "Vibrato Depth", bipolar],
    ["vibratoDelay", "Vibrato Delay", bipolar],
  ]],
  ["Mix & Sends", [
    ["partVolume", "Part Volume", unipolar],
    ["pan", "Pan", bipolar],
    ["reverb", "Reverb Send", unipolar],
    ["chorus", "Chorus Send", unipolar],
    ["delay", "Delay Send", unipolar],
  ]],
  ["Equalizer", [
    ["eqLow", "EQ Low Gain", bipolar],
    ["eqMid1", "EQ Mid1 Gain", bipolar],
    ["eqMid2", "EQ Mid2 Gain", bipolar],
    ["eqHigh", "EQ High Gain", bipolar],
    ["eqIn", "EQ Input Level", unipolar],
    ["eqOut", "EQ Output Level", unipolar],
  ]],
];
export const effectRanges = new Map(toneEffectGroups.flatMap(([, controls]) =>
  controls.map(([id, , range]) => [id, range]),
));

// Older presets stored attack as a bipolar offset with a quadratic time curve.
effectRanges.set("attack", bipolar);

export function normalizeToneEffects(effects) {
  if (!effects || !("attack" in effects || "attackMs" in effects)) return effects;
  const { attack = 0, attackMs, ...remaining } = effects;
  const duration = attackMs === undefined
    ? Math.min(300, Math.round(1350 * (Math.max(0, attack) / 64) ** 2))
    : Math.min(maxAttackMs, attackMs);
  if (duration) remaining.attackMs = duration;
  return remaining;
}

function validToneEffects(effects) {
  return effects === undefined || (
    effects && typeof effects === "object" && !Array.isArray(effects) &&
    Object.entries(effects).every(([id, value]) => {
      const range = effectRanges.get(id);
      return range && Number.isInteger(value) && value >= range[0]
        && value <= (id === "attackMs" ? legacyMaxAttackMs : range[1]);
    })
  );
}

export const liveOctaves = [-2, -1, 0, 1, 2];

export function resizeLayers(zones, count) {
  return Array.from({ length: count }, (_, i) => zones[i] || zone(i));
}
export function sustainLevel(value) {
  if (typeof value === "boolean") return value ? 3 : 0;
  return value;
}
export function resizeZone(z, edge, pitch) {
  const minimum = edge === "low" ? 0 : z.low;
  const maximum = edge === "low" ? z.high : 127;
  return Math.min(maximum, Math.max(minimum, Math.round(pitch)));
}
export function validZones(zones) {
  return (
    Array.isArray(zones) &&
    zones.length >= 1 &&
    zones.length <= 16 &&
    zones.every(
      (z, i) =>
        z &&
        z.channel === i &&
        (z.octave === undefined || liveOctaves.includes(z.octave)) &&
        (z.bendRange === undefined || (Number.isInteger(z.bendRange) && z.bendRange >= 0 && z.bendRange <= 24)) &&
        Number.isInteger(z.low) &&
        Number.isInteger(z.high) &&
        z.low >= 0 &&
        z.high <= 127 &&
        z.low <= z.high &&
        typeof z.plugin === "string" &&
        typeof z.state === "string" &&
        validToneEffects(z.effects) &&
        Number.isFinite(z.volume) &&
        z.volume >= 0 &&
        z.volume <= 1 &&
        Number.isInteger(sustainLevel(z.sustain)) &&
        sustainLevel(z.sustain) >= 0 &&
        sustainLevel(z.sustain) <= 9,
    )
  );
}
const direct = "/api/studio/directo";
const companion = "http://127.0.0.1:18765";
export function usesLocalCompanion(
  hostname = globalThis.location?.hostname ?? "localhost",
) {
  return !["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}
export class LiveKeyboard {
  constructor(onError, onMidi) {
    this.onError = onError;
    this.onMidi = onMidi;
    this.remote = usesLocalCompanion();
    this.url = (this.remote ? companion : "") + direct;
    this.options = this.remote
      ? { credentials: "omit", targetAddressSpace: "loopback" }
      : {};
    this.queue = Promise.resolve();
    this.zones = [];
    this.touch = false;
    this.masterLevel = 1;
    this.held = new Map();
    this.notes = new Map();
    this.pedals = new Set();
    this.batch = [];
    this.bend = 8192;
    this.wheelMessages = new Map();
    this.knobChanges = new Map();
    this.stageSequence = 0;
  }
  async connect() {
    if (this.closed) return [];
    let motor;
    try {
      motor = await request(this.url, {
        ...this.options,
        method: "POST",
        body: {},
        signal: AbortSignal.timeout(80000),
      });
    } catch (error) {
      if (this.remote && error instanceof TypeError) {
        throw Error(
          "Esperando el motor de esta computadora y el permiso de acceso local de Chrome.",
        );
      }
      throw error;
    }
    this.id = motor.id;
    if (this.closed) {
      await this.close();
      return [];
    }
    if (!Number.isInteger(motor.protocolo) || motor.protocolo < 2) {
      this.disconnect();
      this.id = null;
      throw Error(
        "El motor instalado requiere la versión actual de RePiano.",
      );
    }
    this.supportsEffects = motor.protocolo >= 3;
    this.wideEffects = motor.protocolo >= 4;
    this.attackMilliseconds = motor.protocolo >= 5;
    this.liveControls = motor.protocolo >= 6;
    this.stagedPresets = motor.protocolo >= 7;
    this.cachedStages = motor.protocolo >= 8;
    this.nativeMeters = motor.protocolo >= 9;
    const id = this.id;
    let checking = false, missed = 0;
    this.timer = setInterval(async () => {
      if (checking || this.id !== id) return;
      checking = true;
      try {
        await this.sideRequest("ping", "", id);
        missed = 0;
      } catch (error) {
        if (++missed >= 3 && this.id === id) this.connectionLost(error);
      } finally {
        checking = false;
      }
    }, 5000);
    return motor.instrumentos;
  }
  send(accion, canal = 0, valor = "") {
    if (!this.id) return Promise.reject(Error("Esperando el motor de audio."));
    this.flush(true);
    return this.enqueue(accion, canal, () => valor);
  }
  adjust(accion, canal, valor) {
    if (!this.id) return Promise.reject(Error("Esperando el motor de audio."));
    this.flush(true);
    if (this.adjustment?.accion === accion && this.adjustment.canal === canal) {
      this.adjustment.valor = valor;
      return this.adjustment.task;
    }
    const change = { accion, canal, valor };
    change.task = this.enqueue(accion, canal, () => {
      if (this.adjustment === change) this.adjustment = null;
      return change.valor;
    });
    this.adjustment = change;
    return change.task;
  }
  enqueue(accion, canal, value) {
    this.adjustment = null;
    const id = this.id;
    const task = this.queue.then(() => {
      if (this.id !== id) throw Error("El motor de audio está recuperando la conexión.");
      return request(this.url + "/" + id, {
        ...this.options,
        method: "POST",
        body: { accion, canal, valor: value() },
        ...(accion === "midi"
          ? { signal: AbortSignal.timeout(3500) }
          : {}),
      });
    });
    this.queue = task.catch((error) => {
      if (this.id === id && (error.status === 410 || error.status === 503))
        this.connectionLost(error);
    });
    return task;
  }
  compatibleEffects(effects) {
    const normalized = normalizeToneEffects(effects);
    if (this.attackMilliseconds === false && "attackMs" in normalized) {
      const { attackMs, ...legacy } = normalized;
      if (attackMs) legacy.attack = Math.round(64 * Math.sqrt(Math.min(attackMs, 300) / 1350));
      effects = legacy;
    } else {
      effects = normalized;
    }
    if (this.wideEffects !== false) {
      return !this.nativeMeters && effects.attackMs > 300 ? { ...effects, attackMs: 300 } : effects;
    }
    return Object.fromEntries(Object.entries(effects).map(([id, value]) => {
      const [min] = effectRanges.get(id);
      const limit = /^eq(Low|Mid[12]|High)$/.test(id) ? 12
        : min < 0 ? 64 : id === "modulationRange" ? 63 : 127;
      return [id, Math.max(min < 0 ? -limit : 0, Math.min(limit, value))];
    }));
  }
  scaledLevel(volume) {
    return Number((volume * this.masterLevel).toFixed(8));
  }
  setZoneLevel(channel, volume) {
    return this.adjust("level", channel, String(this.scaledLevel(volume)));
  }
  setMasterLevel(level) {
    this.masterLevel = level;
    if (!this.id || this.masterTask) return this.masterTask;
    const id = this.id;
    const apply = async () => {
      let target;
      do {
        target = this.masterLevel;
        this.flush(true);
        await Promise.all(this.zones.filter((zone) => zone.plugin).map(({ channel, volume }) =>
          this.enqueue("level", channel, () => String(this.scaledLevel(volume))),
        ));
      } while (this.id === id && target !== this.masterLevel);
    };
    const task = apply().finally(() => {
      if (this.masterTask === task) this.masterTask = null;
    });
    this.masterTask = task;
    return task;
  }
  configuration(zones, master = this.masterLevel) {
    return zones.map(({ channel, plugin, state, volume, sustain, effects, bendRange }) => [
      channel,
      plugin,
      state,
      Number((volume * master).toFixed(8)),
      sustainLevel(sustain),
      ...(this.supportsEffects && (effects || this.liveControls) ? [this.compatibleEffects(effects || {})] : []),
      ...(this.liveControls ? [bendRange ?? 2] : []),
    ]);
  }
  configure(zones, replace = true) {
    return this.send(replace ? "configure" : "patch", 0, JSON.stringify(this.configuration(zones)));
  }
  async sideRequest(accion, valor = "", id = this.id) {
    if (!id || this.id !== id) throw Error("Esperando el motor de audio.");
    try {
      return await request(this.url + "/" + id, {
        ...this.options,
        method: "POST",
        body: { accion, canal: 0, valor },
        signal: AbortSignal.timeout(accion === "stage" ? 18000 : 4000),
      });
    } catch (error) {
      if (this.id === id && (error.status === 410 || error.status === 503))
        this.connectionLost(error);
      throw error;
    }
  }
  async inventory(refresh = false) {
    const { valor } = await this.sideRequest(refresh ? "refresh-inventory" : "inventory");
    return JSON.parse(valor);
  }
  async stage(zones, wanted = () => true, replace = true, preparedKey) {
    if (!this.stagedPresets) return null;
    if (!wanted()) return;
    const id = this.id, token = String(++this.stageSequence);
    let valor = "missing";
    if (this.cachedStages && preparedKey) {
      const stage = [token, preparedKey, replace];
      if (this.nativeMeters) stage.push(this.masterLevel);
      ({ valor } = await this.sideRequest("stage", JSON.stringify(stage), id));
    }
    if (valor === "missing" && wanted()) {
      const states = new Map();
      const config = this.configuration(zones);
      for (const entry of config) {
        if (!states.has(entry[2])) states.set(entry[2], states.size);
        entry[2] = states.get(entry[2]);
      }
      ({ valor } = await this.sideRequest("stage", JSON.stringify([token, config, replace, [...states.keys()]]), id));
    }
    const deadline = performance.now() + 120000;
    let missed = 0;
    while (wanted() && valor === "loading" && performance.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 40));
      if (!wanted()) return;
      try {
        ({ valor } = await this.sideRequest("stage-status", token, id));
        missed = 0;
      } catch (error) {
        if (this.id !== id || error.status || ++missed >= 3) throw error;
      }
    }
    if (!wanted()) return;
    if (valor !== "ready" || this.id !== id) throw Error("El instrumento no pudo terminar de cargar.");
    return token;
  }
  activate(token, zones, replace = true) {
    const pending = this.knobTask;
    this.resetKnobs();
    return Promise.resolve(pending).catch(() => {}).then(() =>
      token === null ? this.configure(zones, replace)
        : this.send(replace ? "activate" : "activate-patch", 0, token),
    );
  }
  prepare(zones, cacheKey) {
    if (!this.id || !this.liveControls || !zones.length) return Promise.resolve();
    const config = this.configuration(zones, this.nativeMeters ? 1 : this.masterLevel);
    return this.sideRequest("prepare", JSON.stringify(this.cachedStages && cacheKey ? [cacheKey, config] : config));
  }
  async meterLevels() {
    const { valor } = await this.sideRequest("meters");
    return JSON.parse(valor);
  }
  async recentPreset(id = "") {
    const { valor } = await this.sideRequest("recent-preset", id);
    return valor;
  }
  pitchBend(value) {
    this.bend = value;
    if (!this.liveControls) return;
    for (const zone of this.zones) {
      if (zone.plugin && (zone.bendRange ?? 2)) this.queueMidi(224 + zone.channel, value & 127, value >> 7, true);
    }
  }
  setBendRange(channel, range) {
    if (this.liveControls) {
      this.flush(true);
      return this.enqueue("bend-range", channel, () => String(range));
    }
    return Promise.resolve();
  }
  knobs(effectsByChannel) {
    if (!this.id || !this.liveControls) return Promise.resolve();
    for (const [channel, effects] of effectsByChannel) this.knobChanges.set(channel, effects);
    if (this.knobTask) return this.knobTask;
    const id = this.id;
    const task = (async () => {
      try {
        do {
          await new Promise((resolve) => setTimeout(resolve, 30));
          if (this.id !== id || this.knobTask !== task) return;
          const changes = [...this.knobChanges];
          this.knobChanges.clear();
          if (changes.length) {
            await this.sideRequest("controls", JSON.stringify(changes.map(
              ([channel, effects]) => [channel, this.compatibleEffects(effects)],
            )), id);
          }
        } while (this.knobTask === task && this.knobChanges.size);
      } finally {
        if (this.knobTask === task) this.resetKnobs();
      }
    })();
    this.knobTask = task;
    return task;
  }
  resetKnobs() {
    this.knobChanges = new Map();
    this.knobTask = null;
  }
  flush(seal = false) {
    const id = this.id, batch = this.batch;
    if (!id || !batch.length) return;
    if (seal) {
      this.batch = [];
      this.wheelMessages.clear();
    }
    if (this.pendingBatch === batch) return;
    this.pendingBatch = batch;
    // Accumulate notes while a local request is in flight. A control order
    // seals the batch so later notes cannot overtake it.
    this.enqueue("midi", 0, () => {
      if (this.batch === batch) {
        this.batch = [];
        this.wheelMessages.clear();
      }
      if (this.pendingBatch === batch) this.pendingBatch = null;
      return batch.join(";");
    }).catch(() => {});
  }
  midi(status, p, v) {
    this.wheelMessages.clear();
    this.queueMidi(status, p, v);
    if (this.id) this.onMidi?.(status, p, v);
  }
  queueMidi(status, p, v, wheel = false) {
    if (!this.id) return;
    const message = [status, p, v].join(",");
    if (wheel) {
      const index = this.wheelMessages.get(status);
      if (index !== undefined) {
        this.batch[index] = message;
        return;
      }
      this.wheelMessages.set(status, this.batch.length);
    }
    this.batch.push(message);
    if (this.batch.length === 1)
      queueMicrotask(() => this.flush());
    if (this.batch.length >= 200) this.flush(true);
  }
  press(source, p, v = 92) {
    if (this.held.has(source) || v <= 0) return;
    const velocity = this.touch ? v : fixedVelocity;
    const routes = [];
    for (const z of this.zones) {
      if (!z.plugin || p < z.low || p > z.high) continue;
      const pitch = p + 12 * (z.octave ?? 0);
      if (pitch < 0 || pitch > 127) continue;
      routes.push([z.channel, pitch]);
      const key = z.channel + "/" + pitch;
      const count = this.notes.get(key) || 0;
      if (!count) this.midi(144 + z.channel, pitch, velocity);
      this.notes.set(key, count + 1);
    }
    this.held.set(source, routes);
  }
  release(source) {
    for (const [ch, p] of this.held.get(source) || []) {
      const key = ch + "/" + p,
        count = this.notes.get(key);
      if (count > 1) this.notes.set(key, count - 1);
      else {
        this.notes.delete(key);
        this.midi(128 + ch, p, 0);
      }
    }
    this.held.delete(source);
  }
  pedal(source, on) {
    const previous = this.pedals.size > 0;
    if (on) this.pedals.add(source);
    else this.pedals.delete(source);
    if (previous !== (this.pedals.size > 0))
      for (const z of this.zones) {
        if (z.plugin) this.midi(176 + z.channel, 64, on ? 127 : 0);
      }
  }
  panic() {
    this.pitchBend(8192);
    for (const key of this.held.keys()) this.release(key);
    this.pedals.clear();
    for (const z of this.zones.filter((z) => z.plugin)) {
      this.midi(176 + z.channel, 64, 0);
      this.midi(176 + z.channel, 120, 0);
    }
    this.flush();
  }
  disconnect() {
    if (!this.id) return Promise.resolve();
    return fetch(this.url + "/" + this.id, {
      ...this.options,
      method: "DELETE",
      keepalive: true,
      signal: AbortSignal.timeout(2000),
    }).catch(() => {});
  }
  detach(release = true) {
    if (!this.id) return;
    const released = release ? this.disconnect() : undefined;
    this.id = null;
    this.queue = Promise.resolve();
    clearInterval(this.timer);
    this.batch = [];
    this.pendingBatch = null;
    this.wheelMessages.clear();
    this.resetKnobs();
    this.bend = 8192;
    this.adjustment = null;
    this.masterTask = null;
    this.held.clear();
    this.notes.clear();
    this.pedals.clear();
    return released;
  }
  connectionLost(error) {
    if (!this.id || this.closed) return;
    this.detach(error.status !== 410 && error.status !== 503);
    this.onError(error);
  }
  async close() {
    this.closed = true;
    clearInterval(this.timer);
    this.batch.length = 0;
    await this.detach();
  }
}
