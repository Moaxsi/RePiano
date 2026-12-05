import { newSession, note } from "./session.js";
export const presets = {
  House: [124, [0, 4, 8, 12], [2, 6, 10, 14], 0],
  Techno: [132, [0, 4, 8, 12], [2, 4, 6, 10, 12, 14], -5],
  Trap: [142, [0, 5, 11, 14], [0, 2, 4, 6, 8, 10, 12, 13, 14, 15], -3],
  "Lo-Fi": [82, [0, 7, 10], [0, 3, 6, 8, 11, 14], 2],
  "Drum & Bass": [172, [0, 10], [0, 2, 4, 6, 8, 10, 12, 14], -2],
  "Future Bass": [152, [0, 6, 11], [2, 4, 7, 10, 12, 15], 5],
  Synthwave: [99, [0, 8, 12], [0, 2, 4, 6, 8, 10, 12, 14], 0],
};
export function preset(name) {
  const [bpm, kick, hat, shift] = presets[name],
    d = newSession();
  d.name = name;
  d.bpm = bpm;
  d.swing = name === "Lo-Fi" ? 0.24 : 0;
  for (const t of d.tracks)
    for (const p of t.patterns) {
      if (t.voice === "Kick" || t.voice === "Hat")
        p.notes = (t.voice === "Kick" ? kick : hat).map((s) =>
          note(s, 60, 1, s % 4 ? 0.65 : 0.88),
        );
      else if (!["Snare", "Clap", "Noise"].includes(t.voice))
        p.notes = p.notes.map((n) => ({ ...n, p: n.p + shift }));
    }
  return d;
}
