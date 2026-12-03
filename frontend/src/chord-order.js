export function moveChord(order, from, to) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= order.length || to >= order.length) return order;
  const next = [...order];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

export function restoreChordOrder(chords, stored) {
  const original = chords.map((_, index) => index);
  if (stored?.signature !== JSON.stringify(chords) || !Array.isArray(stored.order) || stored.order.length !== chords.length || new Set(stored.order).size !== chords.length || stored.order.some(i => !Number.isInteger(i) || i < 0 || i >= chords.length)) return original;
  return stored.order;
}
