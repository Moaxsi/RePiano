import { request } from "../api.js";

export const liveKeys = "awsedftgyhujk";
export const zoneColors = [
  "#7fd4b4",
  "#f1b67c",
  "#aca4e7",
  "#7fbde2",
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
  };
}
export function splitZones(zones, count) {
  return Array.from({ length: count }, (_, i) => ({
    ...(zones[i] || zone(i)),
    channel: i,
    low: 21 + Math.floor((i * 88) / count),
    high: 20 + Math.floor(((i + 1) * 88) / count),
  }));
}
export function sustainLevel(value) {
  if (typeof value === "boolean") return value ? 3 : 0;
  return value;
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
        Number.isInteger(z.low) &&
        Number.isInteger(z.high) &&
        z.low >= 0 &&
        z.high <= 127 &&
        z.low <= z.high &&
        typeof z.plugin === "string" &&
        typeof z.state === "string" &&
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
let pendingClose = Promise.resolve();
export class LiveKeyboard {
  constructor(onError) {
    this.onError = onError;
    this.remote = usesLocalCompanion();
    this.url = (this.remote ? companion : "") + direct;
    this.options = this.remote
      ? { credentials: "omit", targetAddressSpace: "loopback" }
      : {};
    this.queue = Promise.resolve();
    this.zones = [];
    this.held = new Map();
    this.notes = new Map();
    this.pedals = new Set();
    this.batch = [];
  }
  async connect() {
    await pendingClose;
    if (this.closed) return [];
    let motor;
    try {
      motor = await request(this.url, {
        ...this.options,
        method: "POST",
        body: {},
      });
    } catch (error) {
      if (this.remote && error instanceof TypeError) {
        throw Error(
          "Abre el motor local, permite el acceso en Chrome y vuelve a conectar.",
        );
      }
      throw error;
    }
    this.id = motor.id;
    if (this.closed) {
      await this.close();
      return [];
    }
    if (motor.protocolo !== 2) {
      this.disconnect();
      this.id = null;
      throw Error(
        "Esta instancia de RePiano es anterior. Reinicia el servidor local y recarga la página.",
      );
    }
    this.timer = setInterval(
      () => this.send("ping").catch(this.onError),
      20000,
    );
    return motor.instrumentos;
  }
  send(accion, canal = 0, valor = "") {
    if (!this.id) return Promise.reject(Error("Conecta el motor de audio."));
    const url = this.url + "/" + this.id;
    const task = this.queue.then(() =>
      request(url, {
        ...this.options,
        method: "POST",
        body: { accion, canal, valor },
      }),
    );
    this.queue = task.catch(() => {});
    return task;
  }
  configure(zones, replace = true) {
    return this.send(
      replace ? "configure" : "patch",
      0,
      JSON.stringify(
        zones.map(({ channel, plugin, state, volume, sustain }) => [
          channel,
          plugin,
          state,
          volume,
          sustainLevel(sustain),
        ]),
      ),
    );
  }
  flush() {
    clearTimeout(this.flushTimer);
    if (this.batch.length)
      this.send("midi", 0, this.batch.splice(0).join(";")).catch(this.onError);
  }
  midi(status, p, v) {
    this.batch.push([status, p, v].join(","));
    if (this.batch.length === 1)
      this.flushTimer = setTimeout(() => this.flush(), 2);
    if (this.batch.length >= 200) this.flush();
  }
  press(source, p, v = 92) {
    if (this.held.has(source)) return;
    const routes = this.zones.filter(
      (z) => z.plugin && p >= z.low && p <= z.high,
    );
    this.held.set(
      source,
      routes.map((z) => [z.channel, p]),
    );
    for (const z of routes) {
      const key = z.channel + "/" + p;
      const count = this.notes.get(key) || 0;
      if (!count) this.midi(144 + z.channel, p, v);
      this.notes.set(key, count + 1);
    }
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
    if (previous !== this.pedals.size > 0)
      for (const z of this.zones.filter(
        (z) => z.plugin && sustainLevel(z.sustain) > 0,
      ))
        this.midi(176 + z.channel, 64, on ? 127 : 0);
  }
  panic() {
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
    }).catch(() => {});
  }
  async close() {
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.flushTimer);
    this.batch.length = 0;
    if (this.id) {
      pendingClose = this.disconnect();
      this.id = null;
      await pendingClose;
    }
  }
}
