import { useEffect, useRef, useState } from 'react';
import { animate, useMotionValue } from 'motion/react';
import { computerBindings } from './piano-computer.js';
import { deletePianoNotes, keyStyle, noteColor, noteMuted, movePianoNotes, pitchName, clockLabel, setReplacementLines, replacementRanges, replacementDragTime } from './piano-take.js';

import { createSpatialScene, drawSpatialNote, drawSpatialKey } from './piano-spatial.js';

const black = pitch => [1, 3, 6, 8, 10].includes(pitch % 12);
const windowMs = 6000;
const minNoteHeight = 20;
const arrowScrollSpeed = .42;
const arrowTapTime = 85;

function geometry(low, high, width) {
  let whites = 0;
  for (let p = low; p <= high; p++) if (!black(p)) whites++;
  const unit = width / whites;
  let slot = 0;
  const keys = Array.from({ length: high - low + 1 }, (_, i) => {
    const pitch = low + i;
    if (black(pitch)) return { pitch, dark: true, x: (slot - .30) * unit, w: .60 * unit };
    return { pitch, dark: false, x: slot++ * unit, w: unit };
  });
  const center = k => k.x + k.w / 2;
  for (const [i, k] of keys.entries()) {
    const left = i ? center(k) - center(keys[i - 1]) : unit;
    const right = i + 1 < keys.length ? center(keys[i + 1]) - center(k) : unit;
    k.barWidth = Math.max(1, Math.min(k.w, left, right) * .88);
  }
  return keys;
}

export default function PianoRoll({ session, design = 'default', editable, listening = false, onClock, low, high, editorRef, onSelection, computerOctave = null, bindings, onToneActions, onToggleTone, projectEditor = false, transportShortcuts = projectEditor }) {
  const canvas = useRef(null), root = useRef(null), layout = useRef({ keys: [], bars: [] });
  const rail = useRef(null);
  const pointers = useRef(new Map()), gesture = useRef(null), selected = useRef([]);
  const revision = useRef(0), viewEnd = useRef(null), selectedMarker = useRef(null);
  const arrowScroll = useRef(null);
  const markerLift = useMotionValue(0), liftAnimation = useRef(null);
  const [selection, setSelection] = useState([]), [menu, setMenu] = useState(null);
  const touchSelection = notes => {
    selected.current = notes; revision.current++;
    setSelection(notes); onSelection?.(notes.length);
  };
  const closeMenu = () => { setMenu(null); requestAnimationFrame(() => canvas.current?.focus({ preventScroll: true })); };
  const remove = () => {
    if (!editable || session.mode !== 'idle') return;
    session.edit(deletePianoNotes(session.take, selected.current));
    touchSelection([]); closeMenu();
  };
  const move = (dt, dp) => {
    if (!editable || session.mode !== 'idle') return;
    const result = movePianoNotes(session.take, selected.current, dt, dp);
    session.edit(result.take); touchSelection(result.selection);
  };
  const defaultView = pos => listening || session.mode === 'record' || session.mode === 'play'
    ? pos : session.cursor || Math.min(windowMs, session.take.duracion) || windowMs;
  function scrollView(delta) {
    const pos = session.time(), duration = session.take.duracion;
    if (!duration && session.mode !== 'record') return false;
    const start = viewEnd.current ?? defaultView(pos);
    const limit = listening || session.mode === 'play' ? duration : Math.max(windowMs, duration, pos);
    const next = Math.max(0, Math.min(limit, start + delta));
    if (next === start) return false;
    viewEnd.current = next;
    if (gesture.current?.type === 'marker') updateMarker(gesture.current, next);
    revision.current++;
    return true;
  }
  useEffect(() => {
    touchSelection(selected.current.filter(n => session.take.notas.includes(n)));
  }, [session.take]);
  useEffect(() => {
    viewEnd.current = null; revision.current++;
  }, [session.cursor, session.mode, low, high]);
  useEffect(() => {
    const node = canvas.current;
    const wheel = e => {
      const r = node.getBoundingClientRect();
      if (e.clientY - r.top >= layout.current.line || e.ctrlKey || !e.deltaY) return;
      if (!projectEditor && (listening || session.mode !== 'idle')) return;
      const moved = scrollView(e.deltaY * (e.deltaMode === 1 ? 180 : e.deltaMode === 2 ? windowMs : 12));
      if (moved || session.take.duracion && (!projectEditor || e.shiftKey)) {
        e.preventDefault(); e.stopPropagation();
      }
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }, [session, listening, projectEditor]);
  useEffect(() => {
    if (!editorRef) return;
    editorRef.current = {
      startArrowScroll: direction => { arrowScroll.current = { direction, held: true, tapTime: arrowTapTime }; },
      releaseArrowScroll: direction => {
        if (arrowScroll.current?.direction === direction) arrowScroll.current.held = false;
      },
      cancelArrowScroll: () => { arrowScroll.current = null; },
      focus: () => canvas.current?.focus({ preventScroll: true }),
      remove, move, selectNote: note => touchSelection(note ? [note] : []),
      selectAll: () => touchSelection(session.take.notas), clear: () => touchSelection([]) };
    return () => { editorRef.current = null; };
  });
  useEffect(() => {
    if (!menu) return;
    root.current.querySelector('[role=menuitem]')?.focus();
    const dismiss = e => { if (!e.target.closest('.piano-context')) setMenu(null); };
    window.addEventListener('pointerdown', dismiss);
    return () => window.removeEventListener('pointerdown', dismiss);
  }, [menu]);

  useEffect(() => {
    const node = canvas.current, ctx = node.getContext('2d');
    const labels = new Map((bindings ?? (computerOctave === null ? [] : computerBindings('default', computerOctave))).map(key => [key.pitch, key.label]));
    let frame, width = 0, height = 0, kb = 0, scale = 0, visibleMs = windowMs;
    let geometryId = '', nextClock = 0, lastRevision = -1;
    let lastTake, lastCursor, lastMode, lastFrameTime = performance.now();
    const spatial = design === 'spatial' ? createSpatialScene(rail.current) : null;
    const depths = new Map();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const resize = new ResizeObserver(([entry]) => {
      ({ width, height } = entry.contentRect);
      const extraGridHeight = parseFloat(getComputedStyle(node).getPropertyValue('--piano-extra-grid-height')) || 0;
      const baseHeight = height - extraGridHeight;
      kb = spatial ? height * .224 : Math.max(84, Math.min(146, baseHeight * .27));
      if (spatial && width > 0 && height > 0) spatial.resize(width, height - kb);
      scale = Math.max(1, baseHeight - kb) / windowMs;
      visibleMs = (height - kb) / scale;
      const dpr = Math.min(2, devicePixelRatio);
      node.width = Math.round(width * dpr); node.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); revision.current++;
    });
    resize.observe(node);
    const paint = () => {
      frame = requestAnimationFrame(paint);
      if (width <= 0 || height <= 0) return;
      const now = performance.now(), pos = session.time(now), elapsed = Math.min(40, now - lastFrameTime);
      lastFrameTime = now;
      const line = height - kb;
      const falling = listening || session.mode === 'play';
      if (spatial) {
        scale = Math.max(1, line) / (falling ? 2800 : windowMs);
        visibleMs = line / scale;
      }
      const scroll = arrowScroll.current;
      if (scroll) {
        const step = scroll.held ? elapsed : Math.min(elapsed, scroll.tapTime);
        const direction = falling ? -scroll.direction : scroll.direction;
        scrollView(direction * step * arrowScrollSpeed / scale);
        scroll.tapTime = Math.max(0, scroll.tapTime - step);
        if (!scroll.held && !scroll.tapTime) arrowScroll.current = null;
      }
      const dragging = gesture.current;
      if (dragging?.type === 'marker' && dragging.lifted) {
        const edge = 36;
        const direction = dragging.py < edge ? -1 : dragging.py > layout.current.line - edge ? 1 : 0;
        if (direction) {
          viewEnd.current = Math.max(0, Math.min(Math.max(windowMs, session.take.duracion), (viewEnd.current ?? layout.current.end) + direction * elapsed * 2.5));
          updateMarker(dragging, viewEnd.current);
        }
      }
      if (now > nextClock) { onClock(pos); nextClock = now + 65; }
      while (session.trail.length && session.trail[0].endWall < now - visibleMs) session.trail.shift();
      const idle = session.mode === 'idle' && !session.active.size && !session.midiKeys.size && !depths.size && !spatial?.fading && !session.trail.length && !gesture.current && markerLift.get() < .001;
      if (idle && lastRevision === revision.current && session.take === lastTake && session.cursor === lastCursor && session.mode === lastMode) return;
      lastRevision = revision.current; lastTake = session.take; lastCursor = session.cursor; lastMode = session.mode;
      const id = [width, low, high].join('/');
      if (id !== geometryId) { layout.current.keys = geometry(low, high, width); geometryId = id; }
      const keys = layout.current.keys;
      const end = viewEnd.current ?? defaultView(pos);
      Object.assign(layout.current, { line, kb, scale, end, width, height, bars: [] });
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, height);
      ctx.font = '11px Inter, sans-serif';
      if (spatial) spatial.background(ctx, width, line, now, reduced.matches || (session.mode === 'idle' && !session.active.size && !session.midiKeys.size));
      else for (const k of keys) {
        if (k.dark) continue;
        ctx.fillStyle = k.pitch % 12 === 0 ? '#35313e' : '#1e1c23';
        ctx.fillRect(k.x, 0, 1, line);
      }
      const lit = new Map(), chosen = new Set(selected.current), g = gesture.current;
      function bar(note, start, finish, active, ghost = false) {
        const k = keys[note.tecla - low];
        if (!k) return;
        const muted = noteMuted(session.take, note);
        const color = noteColor(session.take, note);
        if (active && !muted) lit.set(note.tecla, { channel: note.canal, color, age: Math.max(0, falling ? pos - start : end - start) });
        const bottom = falling ? line - (start - end) * scale : line - (end - finish) * scale;
        const h = Math.max(minNoteHeight, (finish - start) * scale - 1), y = bottom - h;
        if (bottom < 0 || y > line) return;
        const w = spatial ? Math.max(1, k.w * .94) : k.barWidth, x = k.x + (k.w - w) / 2;
        const isSelected = chosen.has(note), moving = g?.type === 'move' && g.lifted && isSelected;
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, width, line); ctx.clip();
        ctx.globalAlpha = muted ? .25 : moving && !ghost ? .18 : 1;
        if (ghost) {
          const progress = reduced.matches ? 0 : Math.min(1, (now - (g.liftedAt || now)) / 160);
          const lift = 1 - (1 - progress) ** 3;
          ctx.shadowColor = '#b99cff'; ctx.shadowBlur = 18 * lift;
          ctx.translate(x + w / 2, y + h / 2 - 8 * lift);
          ctx.scale(1 + .06 * lift, 1 + .06 * lift);
          ctx.translate(-x - w / 2, -y - h / 2);
        }
        if (spatial) {
          const travelTime = note.velocidad == null ? now : end;
          const phase = note.tecla * 1.73 + (reduced.matches ? 0 : travelTime / 270);
          drawSpatialNote(ctx, x, y, w, h, color, k.dark, falling, phase);
        }
        else {
          ctx.fillStyle = color;
          ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.min(4, w / 3)); ctx.fill();
          ctx.fillStyle = '#ffffff88'; ctx.fillRect(x + .5, falling ? bottom - Math.min(2, h) : y, Math.max(1, w - 1), Math.min(2, h));
        }
        if (isSelected || ghost) {
          ctx.strokeStyle = '#f0e8ff'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.roundRect(x + .5, y + .5, w - 1, h - 1, Math.min(4, w / 3)); ctx.stroke();
        }
        ctx.restore();
        if ((editable || onToneActions) && !ghost && note.velocidad != null) layout.current.bars.push({ note, x, y: Math.max(0, y), w, h: Math.min(line, bottom) - Math.max(0, y) });
      }
      // Black-key bars overlap their neighbours just as the keys do.
      const blackBars = spatial ? [] : null;
      session.visit(falling ? end : end - visibleMs - 400, falling ? end + visibleMs : end,
        n => {
          if (spatial && black(n.tecla)) blackBars.push(n);
          else bar(n, n.inicio, n.fin, falling && n.inicio <= pos && n.fin > pos);
        });
      if (spatial) for (const n of blackBars) bar(n, n.inicio, n.fin, falling && n.inicio <= pos && n.fin > pos);
      if (falling && viewEnd.current !== null) session.visit(pos, pos, note => {
        if (!noteMuted(session.take, note)) lit.set(note.tecla, { channel: note.canal, color: noteColor(session.take, note), age: pos - note.inicio });
      });
      if (session.mode === 'record') {
        for (const n of session.pass) bar(n, n.inicio, n.fin, false);
        for (const v of session.active.values()) bar({ tecla: v.pitch, canal: v.channel }, v.start, pos, true);
      } else {
        for (const v of session.trail) bar({ tecla: v.pitch, canal: v.channel }, end - (now - v.wall), end - (now - v.endWall), false);
        for (const v of session.active.values()) bar({ tecla: v.pitch, canal: v.channel }, end - (now - v.wall), end, true);
      }
      if (session.mode === 'play' && session.livePass) for (const n of session.livePass) bar(n, n.inicio, n.fin, false);
      if (g?.type === 'move' && g.lifted) {
        const result = movePianoNotes(session.take, g.notes, g.dt || 0, g.dp || 0);
        for (const n of result.selection) bar(n, n.inicio, n.fin, false, true);
      }
      if (g?.type === 'box' && g.lifted) {
        ctx.fillStyle = '#a68aff22'; ctx.strokeStyle = '#bda7ff'; ctx.lineWidth = 1;
        const x = Math.min(g.x, g.px), y = Math.min(g.y, g.py), w = Math.abs(g.px - g.x), h = Math.abs(g.py - g.y);
        ctx.fillRect(x, y, w, h); ctx.strokeRect(x + .5, y + .5, w, h);
      }
      const lineTime = t => session.mode === 'play' ? line - (t - end) * scale : line - (end - t) * scale;
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, width, line); ctx.clip();
      const markers = listening ? [] : g?.type === 'marker' ? g.preview : session.take.reemplazos || [];
      for (const [from, to] of replacementRanges({ ...session.take, reemplazos: markers })) {
        const a = lineTime(from), b = lineTime(to);
        ctx.fillStyle = '#ff536018'; ctx.fillRect(0, Math.min(a, b), width, Math.abs(b - a));
        ctx.fillStyle = '#ff6677'; ctx.fillRect(width - 3, Math.min(a, b), 3, Math.abs(b - a));
      }
      ctx.font = '12px Inter, sans-serif'; ctx.textAlign = 'left';
      for (let i = 0; i < markers.length; i++) {
        const y = lineTime(markers[i]);
        if (y < 0 || y > line) continue;
        const lifted = markers[i] === selectedMarker.current ? markerLift.get() : 0;
        ctx.save();
        ctx.fillStyle = '#ff667744'; ctx.fillRect(0, y - 1, width, 2);
        ctx.translate(0, reduced.matches ? 0 : -4 * lifted);
        ctx.shadowColor = '#ff6677'; ctx.shadowBlur = reduced.matches ? 0 : lifted * 20;
        ctx.fillStyle = '#ff8b99'; ctx.fillRect(0, y - 1 - lifted / 2, width, 2 + lifted);
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#24080df0'; ctx.fillRect(6, y - 21, 176, 20);
        ctx.fillStyle = '#ff9aa7'; ctx.fillText(`${i % 2 ? 'Fin' : 'Reemplazo'} · ${clockLabel(markers[i])}`, 12, y - 7);
        ctx.restore();
      }
      ctx.restore();
      for (const key of session.midiKeys.values()) {
        if (!session.take.canales[key.channel]?.desactivado) lit.set(key.pitch, { channel: key.channel,
          color: spatial ? keyStyle(session.take, key.channel, key.pitch).color : undefined, age: now - key.wall });
      }
      for (const dark of [false, true]) for (const k of keys) {
        if (k.dark !== dark) continue;
        const hit = lit.get(k.pitch);
        const previous = depths.get(k.pitch);
        const depth = hit ? (reduced.matches ? 1 : Math.min(1, .55 + hit.age / 55))
          : Math.max(0, (previous?.depth || 0) - (reduced.matches ? 1 : elapsed / 85));
        const channel = hit?.channel ?? previous?.channel;
        if (depth) depths.set(k.pitch, { depth, channel, color: hit?.color ?? previous?.color });
        else depths.delete(k.pitch);
        const travel = reduced.matches ? 0 : depth * (dark ? 2 : 3);
        const h = (dark ? kb * .64 : kb) - travel, y = line + (spatial ? 1 : 2 + travel), w = k.w - (dark ? .5 : 1);
        if (spatial) {
          drawSpatialKey(ctx, k.x, y, w, h, dark, hit?.color ?? previous?.color, depth);
        } else {
          const gradient = ctx.createLinearGradient(0, y, 0, y + h);
          gradient.addColorStop(0, dark ? '#242329' : '#faf9fc');
          gradient.addColorStop(1, dark ? '#09090b' : '#dcd9e3');
          ctx.fillStyle = gradient; ctx.fillRect(k.x, y, w, h);
          ctx.fillStyle = dark ? '#000' : '#9d98a8'; ctx.fillRect(k.x, y + h - 5, w, 5);
          if (depth) {
            const accent = hit?.color ?? keyStyle(session.take, channel, k.pitch).color;
            ctx.save();
            ctx.globalAlpha = depth;
            ctx.fillStyle = accent;
            ctx.fillRect(k.x, y, w, h);
            ctx.fillStyle = '#14111d88';
            ctx.fillRect(k.x, y + 3, w, h - 6);
            ctx.fillStyle = '#ffffffaa';
            ctx.fillRect(k.x + w * .25, y + h - 7, w * .5, 2);
            ctx.restore();
          }
        }
        if (labels.has(k.pitch) && w >= 10) {
          ctx.fillStyle = depth > .4 || dark ? '#fff' : '#514959'; ctx.textAlign = 'center';
          ctx.font = `${Math.min(11, w * .65)}px Inter, sans-serif`;
          ctx.fillText(labels.get(k.pitch), k.x + w / 2, dark ? y + h - 12 : height - 32, Math.max(8, w - 2));
          ctx.font = '11px Inter, sans-serif';
        }
        if (!dark && k.pitch % 12 === 0) {
          ctx.fillStyle = depth > .4 ? '#fff' : '#514959'; ctx.textAlign = 'center'; ctx.fillText('C' + (k.pitch / 12 - 1), k.x + k.w / 2, height - 14);
        }
      }
      if (spatial) {
        spatial.impact(ctx, keys, low, lit, line, now, reduced.matches || (listening && session.mode !== 'play' && !session.midiKeys.size));
      } else {
        ctx.fillStyle = '#8e738f'; ctx.fillRect(0, line, width, 2);
      }
    };
    paint();
    return () => { resize.disconnect(); cancelAnimationFrame(frame); };
  }, [session, design, editable, listening, onClock, low, high, computerOctave, bindings, markerLift, !!onToneActions]);

  const point = e => {
    const r = canvas.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pitchAt = x => layout.current.keys.reduce((best, k) => !best || Math.abs(k.x + k.w / 2 - x) < Math.abs(best.x + best.w / 2 - x) ? k : best, null)?.pitch;
  const hit = (x, y) => {
    if (y >= layout.current.line) return;
    const bars = layout.current.bars;
    for (let i = bars.length - 1; i >= 0; i--) {
      const { note, x: left, y: top, w, h } = bars[i];
      if (x >= left && x <= left + w && y >= top - 3 && y <= top + h + 3) return note;
    }
  };
  function releaseKey(e) {
    const pitch = pointers.current.get(e.pointerId);
    if (pitch != null) { session.input({ type: 'off', channel: 1, pitch }); pointers.current.delete(e.pointerId); }
  }
  function liftMarker(g) {
    g.lifted = true; g.liftedAt = performance.now();
    selectedMarker.current = g.time;
    canvas.current?.setAttribute('data-marker-floating', '');
    liftAnimation.current?.stop();
    liftAnimation.current = animate(markerLift, 1, { type: 'spring', stiffness: 420, damping: 28 });
    revision.current++;
  }
  function updateMarker(g, end = layout.current.end) {
    g.time = replacementDragTime(session.take, g.index, g.origin, g.py - g.y, g.scale, end - g.end);
    g.preview = session.take.reemplazos.map((t, i) => i === g.index ? g.time : t);
    selectedMarker.current = g.time;
    revision.current++;
  }
  function markerAt(x, y) {
    const { line, end, scale } = layout.current;
    let found = -1, nearest = Infinity;
    for (let i = 0; i < (session.take.reemplazos || []).length; i++) {
      const position = line - (end - session.take.reemplazos[i]) * scale;
      if (position < 0 || position > line) continue;
      const distance = Math.abs(y - position);
      if ((distance <= 12 || x < 190 && y >= position - 25 && y <= position + 12) && distance < nearest) { found = i; nearest = distance; }
    }
    return found;
  }
  function cancel(keepTime = false) {
    const g = gesture.current;
    if (g?.type === 'marker' && !keepTime) selectedMarker.current = g.origin;
    clearTimeout(g?.hold); gesture.current = null; revision.current++;
    canvas.current?.removeAttribute('data-marker-floating');
    liftAnimation.current?.stop();
    liftAnimation.current = animate(markerLift, 0, { type: 'spring', stiffness: 480, damping: 32 });
  }
  useEffect(() => {
    const stop = () => { cancel(); pointers.current.clear(); };
    window.addEventListener('blur', stop);
    return () => { clearTimeout(gesture.current?.hold); liftAnimation.current?.stop(); window.removeEventListener('blur', stop); };
  }, []);
  function updateGesture(e) {
    const g = gesture.current;
    if (!g) return;
    const { x, y } = point(e);
    g.px = Math.max(0, Math.min(layout.current.width, x));
    g.py = g.type === 'marker'
      ? Math.max(Math.max(0, g.grabOffset), Math.min(Math.min(layout.current.line, layout.current.line + g.grabOffset), y))
      : Math.max(0, Math.min(layout.current.line, y));
    if (!g.lifted && Math.hypot(x - g.x, y - g.y) < 5) return;
    if (!g.lifted) g.liftedAt = performance.now();
    if (g.type === 'marker' && !g.lifted) liftMarker(g);
    g.lifted = true; clearTimeout(g.hold);
    if (g.type === 'marker') {
      updateMarker(g);
    } else if (g.type === 'move') {
      g.dt = Math.round((g.py - g.y) / layout.current.scale / 25) * 25;
      g.dp = pitchAt(g.px) - g.pitch;
    } else {
      const notes = layout.current.bars.filter(b => b.x + b.w >= Math.min(g.x, g.px) && b.x <= Math.max(g.x, g.px)
        && b.y + b.h >= Math.min(g.y, g.py) && b.y <= Math.max(g.y, g.py)).map(b => b.note);
      touchSelection([...new Set([...g.notes, ...notes])]);
    }
  }
  return <div ref={root} className="piano-roll-area">
    <canvas className="piano-roll" data-listen-edit={onToneActions ? "" : undefined} ref={canvas} tabIndex={0} role="group"
      aria-label={`${listening ? 'Visualización MIDI' : 'Editor de piano'}, de ${pitchName(low)} a ${pitchName(high)}. ${session.take.notas.length} notas.`}
      aria-keyshortcuts={transportShortcuts ? 'Space ArrowLeft ArrowRight ArrowUp ArrowDown' : undefined}
      aria-description={transportShortcuts
        ? `Espacio para pausar o reproducir. Izquierda y derecha saltan cinco segundos. Mantén arriba o abajo para desplazar la vista.${onToneActions ? ' Alt con izquierda o derecha selecciona una nota visible y Enter abre sus acciones.' : editable ? ' Alt con las flechas mueve las notas seleccionadas. Clic derecho abre las opciones de edición.' : ''}`
        : editable ? 'Usa las flechas para recorrer el tiempo. Clic derecho para agregar líneas de reemplazo. Selecciona notas con clic o arrastre. Usa las flechas para moverlas, Suprimir para eliminar y Control o Comando más Z para deshacer.' : onToneActions ? 'Clic para activar o silenciar una nota y clic derecho para abrir sus ajustes. Con el teclado, usa izquierda o derecha para elegir una nota visible y Enter para abrir sus acciones.' : undefined}
      onPointerDown={e => {
        if (e.button !== 0) return;
        if (listening && !transportShortcuts) return;
        canvas.current.focus({ preventScroll: true }); setMenu(null);
        if (listening) return;
        const { x, y } = point(e), { keys, line, kb } = layout.current;
        const marker = editable && session.mode === 'idle' ? markerAt(x, y) : -1;
        if (marker >= 0) {
          touchSelection([]);
          const origin = session.take.reemplazos[marker];
          const g = { type: 'marker', index: marker, x, y, px: x, py: y, time: origin, origin,
            grabOffset: y - (line - (layout.current.end - origin) * layout.current.scale),
            end: layout.current.end, scale: layout.current.scale, preview: session.take.reemplazos, lifted: false };
          gesture.current = g; selectedMarker.current = origin;
          g.hold = setTimeout(() => { if (gesture.current === g) liftMarker(g); }, 180);
          e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); return;
        }
        if (y >= line) {
          if (!editable || !['idle', 'record', 'play'].includes(session.mode)) return;
          const inside = k => x >= k.x && x < k.x + k.w;
          const k = (y < line + .64 * kb && keys.find(k => k.dark && inside(k))) || keys.find(k => !k.dark && inside(k));
          if (!k) return;
          e.currentTarget.setPointerCapture(e.pointerId); pointers.current.set(e.pointerId, k.pitch);
          session.audio(); session.input({ type: 'on', channel: 1, pitch: k.pitch, velocity: 100 }); return;
        }
        if (!editable || session.mode !== 'idle') return;
        const note = hit(x, y), additive = e.metaKey || e.ctrlKey || e.shiftKey;
        const wasSelected = selected.current.includes(note);
        const notes = note ? additive ? wasSelected ? selected.current.filter(n => n !== note) : [...selected.current, note]
          : wasSelected ? selected.current : [note] : additive ? selected.current : [];
        touchSelection(notes);
        const g = { x, y, px: x, py: y, pitch: pitchAt(x), notes, type: note ? 'move' : 'box', lifted: false };
        gesture.current = g;
        if (note && !additive) g.hold = setTimeout(() => { if (gesture.current === g) { g.lifted = true; g.liftedAt = performance.now(); revision.current++; } }, 180);
        e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault();
      }}
      onClick={e => {
        if (!onToggleTone) return;
        const { x, y } = point(e), note = hit(x, y);
        if (note) onToggleTone(note);
      }}
      onPointerMove={e => {
        if (onToneActions) {
          const { x, y } = point(e);
          e.currentTarget.toggleAttribute('data-over-note', !!hit(x, y));
        } else updateGesture(e);
      }}
      onPointerUp={e => {
        releaseKey(e);
        const g = gesture.current;
        if (g?.lifted && g.type === 'move') { updateGesture(e); move(g.dt || 0, g.dp || 0); }
        if (g?.lifted && g.type === 'marker') {
          updateGesture(e);
          if (g.time !== g.origin) session.edit(setReplacementLines(session.take, g.preview));
        }
        cancel(true);
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      }}
      onPointerCancel={e => { releaseKey(e); cancel(); }}
      onLostPointerCapture={e => { releaseKey(e); cancel(); }}
      onContextMenu={e => {
        if (onToneActions) {
          const { x, y } = point(e), note = hit(x, y);
          if (note) { e.preventDefault(); onToneActions(note, e.currentTarget, { x, y }); }
          return;
        }
        if (!editable || session.mode !== 'idle') return;
        const { x, y } = point(e), note = hit(x, y);
        e.preventDefault();
        if (y >= layout.current.line) return;
        if (note && !selected.current.includes(note)) touchSelection([note]);
        if (!note) touchSelection([]);
        const time = Math.max(0, Math.min(session.take.duracion, Math.round((layout.current.end - (layout.current.line - y) / layout.current.scale) / 25) * 25));
        const marker = markerAt(x, y);
        setMenu({ x: Math.max(0, Math.min(x, layout.current.width - 210)), y: Math.min(y, layout.current.line - 270), time, marker });
      }}
      onKeyDown={e => {
        const arrow = e.key.startsWith('Arrow');
        if (transportShortcuts && arrow && !e.altKey) return;
        if (transportShortcuts && e.key === 'Escape') {
          arrowScroll.current = null; viewEnd.current = null; revision.current++;
        }
        if (listening) {
          if (!onToneActions || !['ArrowLeft', 'ArrowRight', 'Enter', 'ContextMenu', 'F10'].includes(e.key) || (e.key === 'F10' && !e.shiftKey)) return;
          const bars = layout.current.bars;
          if (!bars.length) return;
          e.preventDefault();
          const index = bars.findIndex(bar => bar.note === selected.current[0]);
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            const next = index < 0 ? (e.key === 'ArrowLeft' ? bars.length - 1 : 0)
              : (index + bars.length + (e.key === 'ArrowLeft' ? -1 : 1)) % bars.length;
            touchSelection([bars[next].note]);
          } else {
            const bar = bars[Math.max(0, index)];
            onToneActions(bar.note, e.currentTarget, { x: bar.x, y: bar.y + bar.h / 2 });
          }
          return;
        }
        if (e.key === 'Escape') { cancel(); touchSelection([]); closeMenu(); }
        if (session.mode === 'idle' && !selected.current.length && !(transportShortcuts && arrow) && ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) {
          e.preventDefault();
          const delta = ['ArrowUp', 'PageUp'].includes(e.key) ? -1000 : 1000;
          viewEnd.current = e.key === 'Home' ? Math.min(windowMs, session.take.duracion) : e.key === 'End' ? session.take.duracion : Math.max(1, Math.min(session.take.duracion, layout.current.end + delta));
          revision.current++;
        }
        if (!editable || session.mode !== 'idle') return;
        if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') {
          e.preventDefault(); setMenu({ x: 12, y: 70, time: session.cursor, marker: -1 });
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); touchSelection(session.take.notas); }
        if (['Delete', 'Backspace'].includes(e.key) && selected.current.length) { e.preventDefault(); remove(); }
        if (e.key === 'Enter' && !selected.current.length && session.take.notas.length) { e.preventDefault(); touchSelection([session.take.notas[0]]); }
        if (selected.current.length && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault(); move(e.key === 'ArrowUp' ? -(e.shiftKey ? 500 : 100) : e.key === 'ArrowDown' ? (e.shiftKey ? 500 : 100) : 0,
            e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0);
        }
      }} />
    {design === 'spatial' && <div ref={rail} className="piano-spatial-rail" aria-hidden="true" />}
    {menu && <div className="piano-context" role="menu" aria-label="Editar selección" style={{ left: menu.x, top: Math.max(0, menu.y) }}
      onKeyDown={e => {
        const items = [...e.currentTarget.querySelectorAll('button:not(:disabled)')];
        if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(); }
        if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
          e.preventDefault(); items[(items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
        }
      }}>
      <button type="button" role="menuitem" onClick={() => { viewEnd.current = null; revision.current++; closeMenu(); }}>Volver a la posición actual</button>
      <button type="button" role="menuitem" disabled={!session.take.duracion || (session.take.reemplazos || []).length >= 128} onClick={() => { session.edit(setReplacementLines(session.take, [...(session.take.reemplazos || []), menu.time])); closeMenu(); }}>Reemplazo · {clockLabel(menu.time)}</button>
      {menu.marker >= 0 && <>
        <button type="button" role="menuitem" onClick={() => { const time = session.take.reemplazos[menu.marker]; const next = replacementDragTime(session.take, menu.marker, time, -1, .01); session.edit(setReplacementLines(session.take, session.take.reemplazos.map((t, i) => i === menu.marker ? next : t))); closeMenu(); }}>Subir línea 0,1 s</button>
        <button type="button" role="menuitem" onClick={() => { const time = session.take.reemplazos[menu.marker]; const next = replacementDragTime(session.take, menu.marker, time, 1, .01); session.edit(setReplacementLines(session.take, session.take.reemplazos.map((t, i) => i === menu.marker ? next : t))); closeMenu(); }}>Bajar línea 0,1 s</button>
        <button type="button" role="menuitem" onClick={() => { session.edit({ ...session.take, reemplazos: session.take.reemplazos.filter((_, i) => i !== menu.marker) }); closeMenu(); }}>Quitar línea de reemplazo</button></>}
      {selection.length > 0 && <><span>{selection.length} {selection.length === 1 ? 'nota seleccionada' : 'notas seleccionadas'}</span>
      <button type="button" role="menuitem" onClick={() => { move(-100, 0); closeMenu(); }}>Adelantar 0,1 s</button>
      <button type="button" role="menuitem" onClick={() => { move(100, 0); closeMenu(); }}>Retrasar 0,1 s</button>
      <button type="button" role="menuitem" onClick={() => { move(0, 1); closeMenu(); }}>Subir un semitono</button>
      <button type="button" role="menuitem" onClick={() => { move(0, -1); closeMenu(); }}>Bajar un semitono</button>
      <button type="button" role="menuitem" className="piano-danger" onClick={remove}>Eliminar selección <kbd>⌫</kbd></button></>}
    </div>}
  </div>;
}
