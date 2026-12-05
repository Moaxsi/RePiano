const limit = 64 * 1024 * 1024;
let database;
function open() {
  if (!database)
    database = new Promise((resolve, reject) => {
      const r = indexedDB.open("repiano-studio-audio", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("archivos");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => {
        database = null;
        reject(r.error);
      };
    });
  return database;
}
async function local(id, bytes) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("archivos", bytes ? "readwrite" : "readonly"),
      store = tx.objectStore("archivos");
    const r = bytes ? store.put(bytes, id) : store.get(id);
    tx.oncomplete = () => resolve(r.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
async function hash(bytes) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
}
const url = (id) => "/api/studio/audio/" + id;
async function bytesFor(id) {
  const existing = await local(id);
  if (existing) return existing;
  const res = await fetch(url(id));
  if (!res.ok) throw Error("No se pudo recuperar la pista de audio.");
  const bytes = await res.arrayBuffer();
  if ((await hash(bytes)) !== id)
    throw Error("La pista de audio está incompleta.");
  await local(id, bytes);
  return bytes;
}
export async function importStem(file) {
  if (file.size > limit)
    throw Error("Cada pista de audio admite hasta 64 MiB.");
  const bytes = await file.arrayBuffer(),
    id = await hash(bytes);
  const ctx = new AudioContext();
  try {
    const buffer = await ctx.decodeAudioData(bytes.slice(0));
    await local(id, bytes);
    return { id, seconds: buffer.duration };
  } finally {
    await ctx.close();
  }
}
export async function prepareStems(doc, ctx, cache) {
  await Promise.all(
    doc.tracks
      .filter((t) => t.asset)
      .map(async (t) => {
        if (!cache.has(t.asset.id))
          cache.set(
            t.asset.id,
            await ctx.decodeAudioData(await bytesFor(t.asset.id)),
          );
      }),
  );
}
const ids = (doc) => [
  ...new Set(doc.tracks.filter((t) => t.asset).map((t) => t.asset.id)),
];
export async function uploadStems(doc) {
  for (const id of ids(doc)) {
    const probe = await fetch(url(id), { method: "HEAD" });
    if (probe.ok) continue;
    if (probe.status !== 404)
      throw Error("No se pudo consultar el audio en Supabase.");
    const r = await fetch(url(id), {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: await bytesFor(id),
    });
    if (!r.ok) throw Error("No se pudo guardar la pista de audio en Supabase.");
  }
}
export async function portable(doc) {
  const media = {};
  for (const id of ids(doc)) {
    const bytes = new Uint8Array(await bytesFor(id)),
      parts = [];
    for (let i = 0; i < bytes.length; i += 8192)
      parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
    media[id] = btoa(parts.join(""));
  }
  return { ...doc, media };
}
export async function unpack(doc) {
  for (const id of ids(doc)) {
    const encoded = doc.media?.[id];
    if (typeof encoded !== "string") continue;
    if (encoded.length > Math.ceil(limit / 3) * 4)
      throw Error("La pista supera 64 MiB.");
    const bytes = Uint8Array.from(atob(encoded), (ch) =>
      ch.charCodeAt(0),
    ).buffer;
    if ((await hash(bytes)) !== id)
      throw Error("La pista de audio está dañada.");
    await local(id, bytes);
  }
  const { media, ...project } = doc;
  return project;
}
