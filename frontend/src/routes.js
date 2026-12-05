export function parseRoute(rawHash) {
  if (rawHash === "studio" || rawHash === "acerca") return { stage: "studio", instrument: "piano" };
  if (rawHash === "crear") return { stage: "create", instrument: "piano" };
  const project = rawHash.match(/^crear\/(piano|guitarra)(?:\/([a-zA-Z0-9-]+))?$/);
  if (project) return { stage: "project", instrument: project[1], projectId: project[2] };
  const instrument = rawHash === "guitarra" || rawHash.startsWith("guitarra/") ? "guitarra" : "piano";
  const hash = instrument === "guitarra" ? rawHash.replace(/^guitarra\/?/, "") || "repertorio" : rawHash;
  const existing = hash.match(/^(covers|propias)\/(\d+)\/(editar|duplicar)$/);
  if (existing) return {
    instrument,
    stage: "compose",
    category: existing[1],
    songId: existing[2],
    duplicate: existing[3] === "duplicar",
  };
  if (/^(covers|propias)\/nueva$/.test(hash))
    return { instrument, stage: "compose", category: hash.split("/")[0] };
  return hash === "covers" || hash === "propias"
    ? { instrument, stage: "library", category: hash }
    : {
        instrument,
        stage:
          hash === "repertorio"
            ? "choose"
            : "home",
        category: "covers",
      };
}
