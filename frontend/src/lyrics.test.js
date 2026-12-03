import test from "node:test";
import assert from "node:assert/strict";
import { parseLyrics } from "./lyrics.js";

const parts = (line) => line.words.flatMap((word) => word.parts || []);
const text = (line) => line.words.map((word) => word.space ?? word.parts.map((part) => part.text).join("")).join("");

test("anchors chords to the following word or syllable without removing lyric text", () => {
  const [line] = parseLyrics("Me verás [D]volar en una can[Am]ción");
  assert.equal(text(line), "Me verás volar en una canción");
  assert.deepEqual(parts(line).filter((part) => part.chord), [
    { chord: "D", text: "volar" }, { chord: "Am", text: "ción" },
  ]);
});

test("supports altered, extended, suspended and slash chords", () => {
  for (const chord of ["D", "Em7", "F#m7/C#", "Bbmaj7", "C7(b9)", "Gsus4", "Bø7", "Cadd9", "A7#11", "D♭/F"]) {
    assert.equal(parts(parseLyrics(`[${chord}]voz`)[0])[0].chord, chord);
  }
});

test("renders any bracketed text as an annotation", () => {
  for (const value of ["Coro", "Estribillo", "Verso 2", "Tocar suavemente", "", "<script>alert(1)</script>"]) {
    const [line] = parseLyrics(`Me [${value}]verás`);
    assert.deepEqual(parts(line).at(-1), { chord: value, text: "verás" });
    assert.equal(line.hasChords, true);
  }
});

test("preserves malformed brackets and literal markup", () => {
  for (const value of ["[D", "<script>alert(1)</script>"]) {
    const [line] = parseLyrics(value);
    assert.equal(text(line), value);
    assert.equal(line.hasChords, false);
  }
});

test("preserves stanza breaks and whitespace from pasted lyrics", () => {
  const lines = parseLyrics("  Primera  línea\r\n\r\nSegunda\rTercera\n");
  assert.deepEqual(lines.map(text), ["  Primera  línea", "", "Segunda", "Tercera", ""]);
});

test("keeps consecutive and trailing chords for instrumental passages", () => {
  const [line] = parseLyrics("[D][A]voz [G]");
  assert.deepEqual(parts(line), [
    { chord: "D", text: "" }, { chord: "A", text: "voz" }, { chord: "G", text: "" },
  ]);
});

test("handles maximum-length plain text and annotations without length restrictions", () => {
  const value = `[D${"1".repeat(49996)}?]`;
  assert.equal(parts(parseLyrics(value)[0])[0].chord, value.slice(1, -1));
  assert.equal(text(parseLyrics("a".repeat(50000))[0]).length, 50000);
});
