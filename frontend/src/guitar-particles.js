export function createGuitar() {
  let seed = 6143;
  const random = () => ((seed = seed * 16807 % 2147483647) - 1) / 2147483646;
  const points = [];
  const lean = 0.58, c = Math.cos(lean), s = Math.sin(lean);
  const add = (x, y, z, color = 1, size = 0.85) => {
    x *= 1.22;
    const jitter = () => (random() - 0.5) * 0.006;
    points.push({ x: (x * c + y * s) + jitter(),
      y: (y * c - x * s) - 0.12 + jitter(), z: z + jitter(), color,
      size, phase: random() * Math.PI * 2, alpha: 0.55 + random() * 0.45 });
  };
  const line = (a, b, color = 2, density = 90, size = 0.8) => {
    const count = Math.max(1, Math.ceil(Math.hypot(...a.map((v, i) => v - b[i])) * density));
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      add(...a.map((v, j) => v + (b[j] - v) * t), color, size);
    }
  };
  const ring = (x, y, radius, z, color, size = 0.8) => {
    const count = Math.ceil(radius * 650);
    for (let i = 0; i < count; i++) {
      const a = i / count * Math.PI * 2;
      add(x + Math.cos(a) * radius, y + Math.sin(a) * radius, z, color, size);
    }
  };
  const curves = [
    [[0, 0.49], [0.42, 0.52], [0.72, 0.35], [0.68, 0.06]],
    [[0.68, 0.06], [0.67, -0.15], [0.60, -0.22], [0.62, -0.42]],
    [[0.62, -0.42], [0.67, -0.65], [0.91, -0.69], [0.88, -1.05]],
    [[0.88, -1.05], [0.85, -1.43], [0.46, -1.58], [0, -1.57]],
  ];
  const half = [];
  for (const [a, b, c, d] of curves) {
    for (let i = 0; i < 110; i++) {
      const t = i / 110, u = 1 - t;
      half.push([u ** 3 * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t ** 3 * d[0],
        u ** 3 * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t ** 3 * d[1]]);
    }
  }
  half.push([0, -1.57]);
  const contour = [...half, ...half.slice().reverse().map(([x, y]) => [-x, y])];
  const inside = (x, y) => {
    let result = false;
    for (let i = 0, j = contour.length - 1; i < contour.length; j = i++) {
      const [xi, yi] = contour[i], [xj, yj] = contour[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) result = !result;
    }
    return result;
  };
  for (const [x, y] of contour) {
    add(x, y, 0.19, 1, 1.05);
    add(x * 0.976, y * 0.976 - 0.012, 0.195, 2, 0.7);
    add(x, y, -0.19, 0, 0.95);
    for (let z = -0.14; z < 0.17; z += 0.07) add(x, y, z, random() < 0.6 ? 0 : 1, 0.65);
  }
  for (let i = 0; i < 6200; i++) {
    const x = (random() - 0.5) * 1.8, y = random() * 2.1 - 1.58;
    if (!inside(x, y) || Math.hypot(x, y + 0.02) < 0.265) continue;
    const front = i % 4 !== 0;
    add(x, y, front ? 0.19 : -0.19, front ? (random() < 0.48 ? 1 : random() < 0.65 ? 0 : 2) : 4,
      front ? 0.65 + random() * 0.35 : 0.55);
  }
  for (const [r, color] of [[0.265, 2], [0.28, 1], [0.305, 0], [0.325, 1]]) ring(0, -0.02, r, 0.205, color);
  const box = (x0, x1, y0, y1, z0, z1, color) => {
    for (const z of [z0, z1]) {
      line([x0, y0, z], [x1, y0, z], color);
      line([x0, y1, z], [x1, y1, z], color);
      line([x0, y0, z], [x0, y1, z], color);
      line([x1, y0, z], [x1, y1, z], color);
    }
    for (const x of [x0, x1]) for (const y of [y0, y1]) line([x, y, z0], [x, y, z1], color);
  };
  box(-0.12, 0.12, 0.28, 1.72, 0.08, 0.235, 0);
  for (let x = -0.10; x <= 0.10; x += 0.025) line([x, 0.3, 0.20], [x, 1.72, 0.20], 4, 55, 0.55);
  for (let fret = 1; fret <= 20; fret++) {
    const y = 1.72 - 2.16 * (1 - 2 ** (-fret / 12));
    line([-0.12, y, 0.245], [0.12, y, 0.245], 2, 95, 0.65);
    if ([3, 5, 7, 9, 12, 15, 17].includes(fret)) {
      const previous = 1.72 - 2.16 * (1 - 2 ** (-(fret - 1) / 12));
      for (const x of fret === 12 ? [-0.055, 0.055] : [0]) ring(x, (y + previous) / 2, 0.013, 0.25, 2, 0.8);
    }
  }
  box(-0.18, 0.18, 1.76, 2.28, 0.02, 0.16, 1);
  for (let i = 0; i < 420; i++) add((random() - 0.5) * 0.34, 1.77 + random() * 0.5, 0.16, i % 3 ? 0 : 1, 0.65);
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
    const y = 1.86 + i * 0.16;
    line([side * 0.13, y, 0.16], [side * 0.26, y, 0.16], 2, 120);
    box(side * 0.25 - 0.045, side * 0.25 + 0.045, y - 0.03, y + 0.03, 0.10, 0.19, 2);
    ring(side * 0.105, y, 0.023, 0.18, 1);
  }
  box(-0.31, 0.31, -0.90, -0.72, 0.20, 0.26, 0);
  line([-0.22, -0.75, 0.28], [0.22, -0.75, 0.28], 2, 150, 1);
  line([-0.12, 1.72, 0.26], [0.12, 1.72, 0.26], 2, 150, 1);
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 0.038;
    line([x * 1.65, -0.83, 0.29], [x, 1.72, 0.27], i < 3 ? 1 : 2, 135, 0.55 + (5 - i) * 0.035);
    const side = i < 3 ? -1 : 1, y = 1.86 + (i < 3 ? i : 5 - i) * 0.16;
    line([x, 1.72, 0.27], [side * 0.105, y, 0.19], 2, 100, 0.55);
    ring(x * 1.65, -0.84, 0.018, 0.28, 2);
  }
  return points;
}
