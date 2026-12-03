import { useEffect, useRef } from "react";
import { useSpring } from "motion/react";
import { createGuitar } from "./guitar-particles.js";
import { GUITAR_SHOTS, guitarZoomPulse } from "./guitar-camera.js";

const COLORS = [
  "#a888ff",
  "#ffbd38",
  "#eeeaff",
  "#38ab99",
  "#8052ff",
  "#e8a1d2",
];

function createPiano() {
  let seed = 2718;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const points = [];
  const add = (x, y, z, color, size = 1) =>
    points.push({
      x: x + (random() - 0.5) * 0.009,
      y: y + (random() - 0.5) * 0.009,
      z: z + (random() - 0.5) * 0.009,
      color: random() < 0.22 ? Math.floor(random() * COLORS.length) : color,
      size,
      phase: random() * Math.PI * 2,
      alpha: 0.48 + random() * 0.52,
    });
  const line = (a, b, color = 0, density = 65, size = 1) => {
    const steps = Math.ceil(Math.hypot(...a.map((v, i) => v - b[i])) * density);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      add(...a.map((v, j) => v + (b[j] - v) * t), color, size);
    }
  };
  const outline = [
    [-1.5, 1],
    [1.5, 1],
    [1.5, 0.65],
    [1.42, 0.3],
    [1.15, 0.03],
    [0.83, -0.2],
    [0.73, -0.65],
    [0.72, -1.18],
    [0.6, -1.6],
    [0.32, -1.94],
    [-0.12, -2.16],
    [-0.69, -2.22],
    [-1.14, -2.06],
    [-1.43, -1.7],
    [-1.5, -1.3],
  ];
  const inside = (x, z) => {
    let result = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [xi, zi] = outline[i],
        [xj, zj] = outline[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)
        result = !result;
    }
    return result;
  };
  const lid = (x, z) => [x, 0.37 + (x + 1.5) * 0.66, z - 0.04];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i],
      b = outline[(i + 1) % outline.length];
    line([a[0], 0.15, a[1]], [b[0], 0.15, b[1]], 1, 110, 1.15);
    line([a[0], -0.1, a[1]], [b[0], -0.1, b[1]], 0, 85);
    line(lid(...a), lid(...b), 1, 110, 1.2);
    for (let t = 0; t < 1; t += 0.025) {
      const x = a[0] + (b[0] - a[0]) * t,
        z = a[1] + (b[1] - a[1]) * t;
      for (let y = -0.1; y < 0.15; y += 0.065)
        add(x, y, z, random() < 0.5 ? 0 : 2, 0.9);
    }
  }
  for (let i = 0; i < 7600; i++) {
    const x = random() * 3 - 1.5,
      z = random() * 3.25 - 2.24;
    if (!inside(x, z)) continue;
    if (i % 2 === 0)
      add(
        ...lid(x, z),
        random() < 0.35 ? 0 : Math.floor(random() * COLORS.length),
        0.85 + random() * 0.6,
      );
    else add(x, 0.16, z, random() < 0.7 ? 1 : 2, 0.7 + random() * 0.65);
  }
  for (let x = -1.36; x < 0.64; x += 0.055) {
    for (let z = -0.0; z > -2.1; z -= 0.045)
      if (inside(x, z)) add(x, 0.19, z, 1, 0.52);
  }
  for (let i = 0; i < 52; i++) {
    const firstPoint = points.length;
    const x = -1.45 + (i * 2.9) / 52,
      w = 2.9 / 52;
    line([x, 0.1, 1.03], [x, 0.1, 1.65], 2, 50, 0.78);
    line([x, 0.1, 1.65], [x + w * 0.9, 0.1, 1.65], 2, 100, 0.8);
    line([x, 0.1, 1.65], [x, -0.05, 1.65], 0, 45, 0.6);
    const black = ![2, 6].includes(i % 7) && i < 51;
    if (black) {
      line([x + w * 0.75, 0.23, 1.04], [x + w * 0.75, 0.23, 1.4], 0, 50, 0.9);
      line([x + w * 1.22, 0.23, 1.04], [x + w * 1.22, 0.23, 1.4], 0, 50, 0.9);
      line([x + w * 0.75, 0.23, 1.4], [x + w * 1.22, 0.23, 1.4], 1, 70, 0.8);
    }
    for (let j = firstPoint; j < points.length; j++) points[j].key = i;
  }
  line([-1.55, -0.07, 1.7], [1.55, -0.07, 1.7], 1, 95);
  line([-1.55, 0.16, 1.7], [-1.55, 0.16, 1], 0, 80);
  line([1.55, 0.16, 1.7], [1.55, 0.16, 1], 0, 80);
  for (const [x, z] of [
    [-1.37, 1.17],
    [1.36, 1.17],
    [-0.8, -1.75],
  ]) {
    for (let edge = 0; edge < 4; edge++) {
      const dx = edge < 2 ? -0.055 : 0.055,
        dz = edge % 2 ? -0.055 : 0.055;
      line(
        [x + dx, -0.1, z + dz],
        [x + dx * 0.6, -1.52, z + dz * 0.6],
        edge % 2 ? 0 : 1,
        90,
        1,
      );
    }
    line([x - 0.07, -1.52, z], [x + 0.07, -1.52, z], 2, 60);
  }
  line([1.1, 0.18, 0.35], [1.1, 2.08, 0.35], 2, 65, 0.8);
  line([0, -0.1, 1.1], [0, -1.05, 1.2], 0, 70);
  for (let x = -0.17; x <= 0.17; x += 0.17)
    line([x, -1.06, 1.2], [x, -1.09, 1.48], 1, 90, 1.1);
  return points;
}

const POINTS = createPiano();
const guitarPoints = createGuitar();
const GUITAR = POINTS.map((_, i) => guitarPoints[Math.floor(i * guitarPoints.length / POINTS.length)]);

const SHOTS = {
  home: { angle: -0.13, pitch: 0.32, zoom: 1, x: 0.71, y: 0.53, focus: 0, energy: 0.15 },
  create: { angle: -.40, pitch: .39, zoom: 1.05, x: .66, y: .54, focus: .08, energy: .34 },
  choose: { angle: -0.72, pitch: 0.44, zoom: 1.12, x: 0.26, y: 0.55, focus: 0, energy: 0.25 },
  covers: { angle: -0.38, pitch: 0.62, zoom: 1.08, x: 0.24, y: 0.54, focus: 0.2, energy: 0.4 },
  propias: { angle: 0.38, pitch: 0.5, zoom: 1.15, x: 0.23, y: 0.55, focus: 0.3, energy: 0.5 },
  song: { angle: -0.12, pitch: 0.48, zoom: 1.85, x: 0.24, y: 0.6, focus: 1.35, energy: 1 },
  compose: { angle: 0.55, pitch: 0.72, zoom: 0.92, x: 0.16, y: 0.55, focus: 0.1, energy: 0.2 },
  about: { angle: -1.12, pitch: 0.22, zoom: 1.12, x: 0.25, y: 0.54, focus: -0.15, energy: 0.15 },
};
const SPRING = { stiffness: 28, damping: 12, mass: 1.2 };
const GUITAR_SPRING = { stiffness: 115, damping: 22, mass: .8 };

export default function Piano({ paused, reduced, scene = "home", instrument = "piano", interactive = true, pulse = 0 }) {
  const canvasRef = useRef(null);
  const interaction = useRef({ x: 0, y: 0 });
  const orbit = useRef({ yaw: 0, pitch: 0, visibleYaw: 0, visiblePitch: 0, pointer: null, lastX: 0, lastY: 0, hold: 0 });
  const clock = useRef(0);
  const burst = useRef(0);
  const previousShot = useRef(null);
  const previousPulse = useRef(pulse);
  const cameraCut = useRef(1);
  const guitar = instrument === "guitarra";
  const creating = scene === "create";
  const shot = guitar ? GUITAR_SHOTS[scene] || GUITAR_SHOTS.home : SHOTS[scene] || SHOTS.home;
  const spring = guitar ? GUITAR_SPRING : SPRING;
  const morph = useSpring(guitar ? 1 : 0, { stiffness: 38, damping: 16, mass: 1 });
  const angle = useSpring(shot.angle, spring);
  const pitch = useSpring(shot.pitch, spring);
  const zoom = useSpring(shot.zoom, spring);
  const centerX = useSpring(shot.x, spring);
  const centerY = useSpring(shot.y, spring);
  const focus = useSpring(shot.focus, spring);
  const energy = useSpring(shot.energy, spring);
  useEffect(() => {
    orbit.current.hold = 0;
    const method = reduced || paused ? "jump" : "set";
    morph[method](guitar ? 1 : 0);
    angle[method](shot.angle);
    pitch[method](shot.pitch);
    zoom[method](shot.zoom);
    centerX[method](shot.x); centerY[method](shot.y); focus[method](shot.focus); energy[method](shot.energy);
    if ((previousShot.current !== shot || previousPulse.current !== pulse) && !reduced && !paused) {
      burst.current = 1;
      cameraCut.current = guitar && previousShot.current ? 0 : 1;
    } else if (reduced || paused) cameraCut.current = 1;
    previousShot.current = shot; previousPulse.current = pulse;
  }, [shot, guitar, scene, pulse, morph, paused, reduced, angle, pitch, zoom, centerX, centerY, focus, energy]);
  useEffect(() => {
    const canvas = canvasRef.current, ctx = canvas.getContext("2d");
    if (!ctx) return;
    let width = 0, height = 0, raf = 0, previous = 0, time = clock.current;
    let rotation = 0, tilt = 0;
    const keys = new Float32Array(52);
    const ambient = Array.from({ length: 110 }, (_, i) => ({
      x: ((i * 137.508) % 100) / 100,
      y: ((i * 47.1) % 100) / 100,
      size: 2 + (i % 11), color: COLORS[i % COLORS.length],
    }));
    const triangle = (x, y, size, turn) => {
      const c = Math.cos(turn), s = Math.sin(turn);
      ctx.beginPath();
      ctx.moveTo(x + s * size, y - c * size);
      ctx.lineTo(x + (c * 0.866 - s * 0.5) * size, y + (s * 0.866 + c * 0.5) * size);
      ctx.lineTo(x + (-c * 0.866 - s * 0.5) * size, y + (-s * 0.866 + c * 0.5) * size);
      ctx.closePath(); ctx.stroke();
    };
    const render = (stamp = 0) => {
      const delta = previous ? Math.min(stamp - previous, 40) : 16;
      previous = stamp;
      const still = paused || reduced;
      if (!still) time += delta / 1000;
      clock.current = time;
      ctx.clearRect(0, 0, width, height);
      if (!still) burst.current = Math.max(0, burst.current - delta / 1800);
      const blend = Math.max(0, Math.min(1, morph.get()));
      if (!still) cameraCut.current = Math.min(1, cameraCut.current + delta / 680);
      const punch = still ? 0 : guitarZoomPulse(cameraCut.current) * blend;
      const goldPulse = creating && !still ? Math.sin(burst.current * Math.PI) : 0;
      const flare = still ? 0 : Math.sin(burst.current * Math.PI) * (1 - blend * .72);
      const mobile = width <= 900;
      const magnification = (mobile ? 1 + (zoom.get() - 1) * 0.45 : zoom.get()) * (1 + punch * (mobile ? .18 : .4));
      const scale = Math.min(width / (mobile ? 4.8 : 7.8), height / 4.9) * magnification;
      const follow = 1 - Math.exp(-delta / 180);
      const drag = orbit.current;
      if (!still && drag.pointer == null) {
        drag.hold = Math.max(0, drag.hold - delta);
        if (!drag.hold) {
          const decay = Math.exp(-delta / 6500);
          drag.yaw *= decay; drag.pitch *= decay;
        }
      }
      const orbitFollow = still ? 0 : 1 - Math.exp(-delta / 240);
      drag.visibleYaw += (drag.yaw - drag.visibleYaw) * orbitFollow;
      drag.visiblePitch += (drag.pitch - drag.visiblePitch) * orbitFollow;
      rotation += ((still ? 0 : interaction.current.x * 0.055) - rotation) * follow;
      tilt += ((still ? 0 : interaction.current.y * 0.025) - tilt) * follow;
      const yaw = angle.get() + drag.visibleYaw + rotation + punch * .14 + (still ? 0 : Math.sin(time * 0.22) * 0.055);
      const cos = Math.cos(yaw), sin = Math.sin(yaw);
      const elevation = pitch.get() + drag.visiblePitch + tilt;
      const cp = Math.cos(elevation), sp = Math.sin(elevation);
      const cx = width * (mobile ? 0.5 : centerX.get()), cy = height * centerY.get();
      const focusZ = focus.get();
      const performance = energy.get();
      const float = still ? 0 : Math.sin(time * 0.65) * 4;
      const formation = still ? 0 : Math.pow(Math.max(0, 1 - time / 2), 3);
      for (let k = 0; k < 52; k++) {
        const beat = time * (1.8 + performance) - k * 0.31;
        keys[k] = still ? 0 : Math.pow(Math.max(0, Math.sin(beat)), 14) * performance;
      }
      for (let i = 0; i < ambient.length; i++) {
        const p = ambient[i];
        const x = p.x * width + Math.sin(time * 0.16 + i) * 28 + Math.cos(i) * flare * 100;
        const y = p.y * height + Math.cos(time * 0.13 + i) * 25 + Math.sin(i) * flare * 80;
        const distance = Math.abs(x - cx) / width;
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = (0.08 + (i % 3) * 0.035 + flare * 0.08) * (distance > 0.35 ? 0.35 : 1);
        ctx.lineWidth = 0.8;
        triangle(x, y, p.size, i + time * 0.045);
      }
      const stride = mobile ? 2 : 1;
      for (let i = 0; i < POINTS.length; i += stride) {
        const p = POINTS[i];
        const g = GUITAR[i];
        const bx = p.x + (g.x - p.x) * blend;
        const by = p.y + (g.y - p.y) * blend;
        const bz = p.z + (g.z - p.z) * blend;
        const key = p.key == null ? 0 : keys[p.key] * (1 - blend);
        const wave = still ? 0 : Math.sin(time * 1.1 + p.x * 2.4 + p.z * 1.8) * 0.016;
        const release = still ? 0 : Math.pow(Math.max(0, Math.sin(time * 0.4 + p.phase)), 16) * (i % 13 === 0 ? 0.55 : 0.012);
        const scatter = flare * (0.15 + (i % 7 === 0 ? 1.8 : 0.32)) + release + formation * 1.5;
        const orbit = p.phase + time * 0.14 + flare * 1.3;
        const px = bx + Math.cos(orbit) * scatter;
        const pz = bz + Math.sin(orbit) * scatter - focusZ;
        const py = by + wave + Math.sin(p.phase * 2) * scatter - key * 0.085;
        const rx = px * cos - pz * sin, rz = px * sin + pz * cos;
        const depth = rz * cp + py * sp;
        const perspective = 6 / Math.max(3.2, 6 - depth * 0.32);
        const x = cx + (rx * 0.94 + rz * 0.35) * scale * perspective;
        const y = cy + (-py * cp + rz * sp - rx * 0.12) * scale * perspective + float;
        if (x < -20 || x > width + 20 || y < -20 || y > height + 20) continue;
        const shimmer = 0.8 + Math.sin(time * 1.4 + p.phase) * 0.2;
        const size = Math.max(0.6, Math.min(4, (p.size + (g.size - p.size) * blend) * scale * 0.011 * perspective));
        const textSide = mobile ? 1 : sceneSide(x / width, centerX.get());
        const color = key > .35 ? 1 : blend > .5 ? g.color : p.color;
        const gold = creating && color === 1;
        ctx.strokeStyle = gold ? "#ffca54" : COLORS[color];
        ctx.globalAlpha = Math.min(1, p.alpha * shimmer * (gold ? 1.32 + goldPulse * .34 : 1) + key * .35) * textSide;
        ctx.lineWidth = gold ? .86 + goldPulse * .2 : key > .35 ? 1 : .65;
        triangle(x, y, size, p.phase * 0.3 + time * 0.06 + scatter * 0.65);
      }
      ctx.globalAlpha = 1;
      if (!still && !document.hidden) raf = requestAnimationFrame(render);
    };
    const resize = () => {
      width = canvas.clientWidth; height = canvas.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cancelAnimationFrame(raf); previous = 0; render();
    };
    const visibility = () => {
      cancelAnimationFrame(raf); previous = 0;
      if (!document.hidden) render();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const redraw = () => { if (paused || reduced) { cancelAnimationFrame(raf); render(); } };
    const unsubscribe = [angle, pitch, zoom, centerX, centerY, focus, energy, morph].map(value => value.on("change", redraw));
    document.addEventListener("visibilitychange", visibility);
    return () => {
      cancelAnimationFrame(raf); observer.disconnect();
      unsubscribe.forEach(stop => stop());
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [paused, reduced, creating, angle, pitch, zoom, centerX, centerY, focus, energy, morph]);
  const release = (event) => {
    const drag = orbit.current;
    if (drag.pointer !== event.pointerId) return;
    drag.pointer = null; drag.hold = 1200;
    event.currentTarget.removeAttribute("data-dragging");
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return <><canvas ref={canvasRef} aria-hidden="true" />
    <div className="piano-interaction" data-piano-interaction style={!interactive ? { pointerEvents: 'none' } : undefined} tabIndex={!interactive || paused || reduced ? -1 : 0} role="group"
    aria-disabled={!interactive || paused || reduced}
    aria-label={`${guitar ? "Guitarra acústica" : "Piano"} de partículas. Arrastra para girarlo o usa las flechas. Inicio restablece la vista.`}
    onKeyDown={(event) => {
      if (!interactive || paused || reduced || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home"].includes(event.key)) return;
      event.preventDefault();
      const drag = orbit.current;
      if (event.key === "Home") { drag.yaw = 0; drag.pitch = 0; }
      else {
        drag.yaw += event.key === "ArrowLeft" ? -0.065 : event.key === "ArrowRight" ? 0.065 : 0;
        drag.pitch = Math.max(-0.7, Math.min(0.7, drag.pitch + (event.key === "ArrowUp" ? -0.04 : event.key === "ArrowDown" ? 0.04 : 0)));
      }
      drag.hold = 1200;
    }}
    onPointerDown={(event) => {
      if (!interactive || paused || reduced || event.button !== 0 || event.pointerType === "touch") return;
      const drag = orbit.current;
      drag.pointer = event.pointerId; drag.lastX = event.clientX; drag.lastY = event.clientY;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.setAttribute("data-dragging", "true");
    }} onPointerMove={(event) => {
      if (!interactive || event.pointerType === "touch") return;
      const drag = orbit.current;
      if (drag.pointer === event.pointerId) {
        drag.yaw += (event.clientX - drag.lastX) * 0.0022;
        drag.pitch = Math.max(-0.7, Math.min(0.7, drag.pitch + (event.clientY - drag.lastY) * 0.0013));
        drag.lastX = event.clientX; drag.lastY = event.clientY;
      }
      const bounds = event.currentTarget.getBoundingClientRect();
      interaction.current.x = (event.clientX - bounds.left) / bounds.width - 0.5;
      interaction.current.y = (event.clientY - bounds.top) / bounds.height - 0.5;
    }} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
    onPointerLeave={() => { interaction.current.x = 0; interaction.current.y = 0; }} /></>;

}

function sceneSide(x, center) {
  const distance = center > 0.5 ? (0.48 - x) : (x - 0.43);
  return 1 - Math.max(0, Math.min(0.94, distance * 5));
}
