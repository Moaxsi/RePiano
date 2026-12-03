import { soloKey } from './guitar-solos.js';

export function parseLyrics(value, solos = []) {
  const byName = new Map(solos.map(solo => [soloKey(solo.nombre), solo]));
  return value.replace(/\r\n?/g, "\n").split("\n").flatMap(line => {
    if (!byName.size) return [parseLine(line)];
    const result = [];
    let start = 0;
    for (const match of line.matchAll(/\[([^\]\n]*)\]/gu)) {
      const solo = byName.get(soloKey(match[1]));
      if (!solo) continue;
      const before = line.slice(start, match.index);
      if (before.trim()) result.push(parseLine(before));
      result.push({ solo });
      start = match.index + match[0].length;
    }
    if (!result.length) return [parseLine(line)];
    const after = line.slice(start);
    if (after.trim()) result.push(parseLine(after));
    return result;
  });
}

function parseLine(line) {
    const words = [];
    let word = null;
    let hasChords = false;
    for (const token of line.split(/(\[[^\]\n]*\]|\s+)/u).filter(Boolean)) {
      if (/^\s+$/u.test(token)) {
        words.push({ space: token });
        word = null;
        continue;
      }
      if (!word) {
        word = { parts: [] };
        words.push(word);
      }
      const chord = token.startsWith("[") && token.endsWith("]") ? token.slice(1, -1) : null;
      if (chord !== null) {
        word.parts.push({ chord, text: "" });
        hasChords = true;
      } else {
        const last = word.parts.at(-1);
        if (last) last.text += token;
        else word.parts.push({ chord: null, text: token });
      }
    }
    return { words, hasChords };
}
