import { useEffect, useRef, useState } from 'react';
import { copySelectedNotes, pasteSelectedNotes, moveSelectedNotes, deleteSelectedNotes } from './guitar-solos.js';

let clipboard = [];

const key = n => `${n.string}:${n.column}`;

export default function useTabSelection({ root, score, update, enabled, setNotice }) {
  const [selection, select] = useState([]), [rectangle, setRectangle] = useState(null), [preview, setPreview] = useState([]);
  const [floating, setFloating] = useState(null), floatingRef = useRef(null);
  const gesture = useRef(null), suppressClick = useRef(false);
  useEffect(() => () => { clearTimeout(gesture.current?.hold); cancelAnimationFrame(gesture.current?.frame); gesture.current = null; }, []);
  const selected = new Set(selection.map(key)), destinations = new Set(preview.map(key));
  const move = (dx, dy) => {
    const result = moveSelectedNotes(score, selection, dx, dy);
    if (result.score !== score) {
      update(result.score); select(result.selection);
      setNotice('Notas movidas. Se reemplazaron solo las notas de destino. Puedes deshacerlo.');
    }
  };
  const copy = (notes = selection) => {
    clipboard = copySelectedNotes(score, notes);
    setNotice(clipboard.length ? 'Notas copiadas con sus posiciones relativas.' : 'Selecciona al menos una nota para copiar.');
  };
  const paste = target => {
    const result = pasteSelectedNotes(score, clipboard, target, selected.has(key(target)) ? selection : []);
    if (result.score === score) {
      setNotice(clipboard.length ? 'El grupo no cabe aquí. Elige una posición con espacio para todas sus notas.' : 'Primero copia una o varias notas.');
      return;
    }
    update(result.score); select(result.selection);
    setNotice('Notas pegadas conservando sus posiciones. Puedes deshacerlo.');
  };
  const remove = () => {
    const next = deleteSelectedNotes(score, selection);
    if (next !== score) update(next);
    select([]); setNotice('Notas seleccionadas eliminadas. Puedes deshacerlo.');
  };
  const cellAt = (x, y) => {
    const rows = [...root.current.querySelectorAll('.guitar-tab-staff')];
    const staff = rows.reduce((best, node) => {
      const r = node.getBoundingClientRect(), distance = Math.max(r.top - y, 0, y - r.bottom);
      return !best || distance < best.distance ? { node, distance } : best;
    }, null)?.node;
    if (!staff) return null;
    const first = staff.querySelector('[data-tab-cell]'), bounds = first.getBoundingClientRect();
    const count = first.parentElement.children.length - 1;
    return {
      string: Math.max(0, Math.min(5, Math.floor((y - bounds.top) / bounds.height))),
      column: Number(first.dataset.column) + Math.max(0, Math.min(count - 1, Math.floor((x - bounds.left) / bounds.width))),
    };
  };
  const refresh = g => {
    const scroll = root.current.querySelector('.solo-score-rows'), area = scroll.getBoundingClientRect();
    const top = Math.max(0, area.top), bottom = Math.min(innerHeight, area.bottom);
    const y = Math.max(top + 1, Math.min(bottom - 1, g.pointerY));
    if (g.type === 'move') {
      if (floatingRef.current) floatingRef.current.style.transform = `translate3d(${g.pointerX}px, ${g.pointerY}px, 0)`;
      const target = cellAt(g.pointerX, y);
      if (!target) return;
      const dx = target.column - g.source.column, dy = target.string - g.source.string;
      if (dx !== g.dx || dy !== g.dy) {
        g.dx = dx; g.dy = dy;
        setPreview(moveSelectedNotes(score, g.notes, dx, dy).selection);
      }
    } else {
      const startY = g.y - (scroll.scrollTop - g.startScroll);
      const box = { left: Math.min(g.x, g.pointerX), top: Math.min(startY, y), right: Math.max(g.x, g.pointerX), bottom: Math.max(startY, y) };
      const bounds = root.current.getBoundingClientRect();
      setRectangle({ left: box.left - bounds.left, top: Math.max(top, box.top) - bounds.top, width: box.right - box.left, height: Math.min(bottom, box.bottom) - Math.max(top, box.top) });
      const found = [...scroll.querySelectorAll('.has-note[data-tab-cell]')].filter(node => {
        const r = node.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
      }).map(node => ({ string: Number(node.dataset.string), column: Number(node.dataset.column) }));
      select([...new Map([...(g.additive ? g.notes : []), ...found].map(n => [key(n), n])).values()]);
    }
  };
  const tick = now => {
    const g = gesture.current;
    if (!g?.moved) return;
    const scroll = root.current.querySelector('.solo-score-rows'), area = scroll.getBoundingClientRect();
    const top = Math.max(0, area.top), bottom = Math.min(innerHeight, area.bottom), edge = Math.min(52, (bottom - top) / 4);
    const elapsed = Math.min(32, now - (g.lastFrame ?? now)); g.lastFrame = now;
    if (scroll.scrollHeight > scroll.clientHeight) {
      const down = Math.max(0, Math.min(1, (g.pointerY - bottom + edge) / edge));
      const up = Math.max(0, Math.min(1, (top + edge - g.pointerY) / edge));
      scroll.scrollTop += (down - up) * elapsed * .7;
    }
    refresh(g);
    g.frame = requestAnimationFrame(tick);
  };
  const lift = g => {
    if (gesture.current !== g || g.moved) return;
    clearTimeout(g.hold);
    g.moved = true;
    if (g.type === 'move') {
      g.input?.blur();
      setFloating({ x: g.pointerX, y: g.pointerY, notes: g.ghosts });
    }
    g.frame = requestAnimationFrame(tick);
  };
  const cancel = () => { clearTimeout(gesture.current?.hold); cancelAnimationFrame(gesture.current?.frame); gesture.current = null; setRectangle(null); setPreview([]); setFloating(null); };
  useEffect(() => {
    const escape = e => {
      if (e.key === 'Escape' && gesture.current) { e.preventDefault(); suppressClick.current = true; cancel(); select([]); }
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, []);
  return {
    selection, selected, destinations, rectangle, floating, floatingRef, move, copy, paste, remove, selectNote: note => { cancel(); if (!selected.has(key(note))) select([note]); return selected.has(key(note)) ? selection : [note]; }, clear: () => { cancel(); select([]); },
    handlers: {
      onPointerDownCapture: e => {
        if (!enabled || e.button !== 0 || e.target.closest('button, .solo-context-menu, .solo-seek-lane')) { suppressClick.current = false; return; }
        const cell = e.target.closest('[data-tab-cell]');
        if (!cell && !e.target.closest('.guitar-tab-staff')) return;
        const n = cell ? { string: Number(cell.dataset.string), column: Number(cell.dataset.column) } : null;
        const occupied = n && score.cuerdas[n.string][n.column] != null, additive = e.metaKey || e.ctrlKey;
        let next = selection;
        if (occupied) {
          if (additive) next = selected.has(key(n)) ? selection : [...selection, n];
          else if (!selected.has(key(n))) next = [n];
          next = next.filter(note => score.cuerdas[note.string]?.[note.column] != null);
          select(next);
        } else if (!additive) { next = []; select([]); }
        const scroll = root.current.querySelector('.solo-score-rows');
        const ghosts = occupied ? next.map(note => {
          const bounds = scroll.querySelector(`[data-string="${note.string}"][data-column="${note.column}"]`).getBoundingClientRect();
          return { fret: score.cuerdas[note.string][note.column], x: bounds.left + bounds.width / 2 - e.clientX, y: bounds.top + bounds.height / 2 - e.clientY };
        }) : [];
        gesture.current = { x: e.clientX, y: e.clientY, pointerX: e.clientX, pointerY: e.clientY, startScroll: scroll.scrollTop, ghosts, source: n, notes: next, type: occupied ? 'move' : 'box', additive, deselectOnClick: additive && occupied && selected.has(key(n)), moved: false, input: cell?.querySelector('input') };
        if (occupied && !additive) {
          const g = gesture.current;
          g.hold = setTimeout(() => lift(g), 180);
        }
        e.preventDefault();
        root.current.setPointerCapture(e.pointerId);
      },
      onPointerMove: e => {
        const g = gesture.current;
        if (!g) return;
        if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
        e.preventDefault(); g.pointerX = e.clientX; g.pointerY = e.clientY;
        lift(g);
      },
      onPointerUp: e => {
        const g = gesture.current;
        if (!g) return;
        if (g.moved && g.type === 'move') {
          g.pointerX = e.clientX; g.pointerY = e.clientY; refresh(g);
          const result = moveSelectedNotes(score, g.notes, g.dx || 0, g.dy || 0);
          if (result.score !== score) { update(result.score); select(result.selection); setNotice('Selección movida. Puedes deshacerlo.'); }
        }
        suppressClick.current = g.moved || e.metaKey || e.ctrlKey;
        if (!g.moved && g.deselectOnClick) select(g.notes.filter(n => key(n) !== key(g.source)));
        if (!g.moved) g.input?.focus({ preventScroll: true });
        cancel();
        if (root.current.hasPointerCapture(e.pointerId)) root.current.releasePointerCapture(e.pointerId);
      },
      onDragStartCapture: e => { if (e.target.closest('[data-tab-cell]')) e.preventDefault(); },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
      onClickCapture: e => { if (suppressClick.current) { suppressClick.current = false; if (!e.target.closest('.solo-context-menu')) { e.preventDefault(); e.stopPropagation(); } } },
      onKeyDownCapture: e => {
        if (e.key === 'Escape') { cancel(); select([]); }
        const cell = e.target.closest('[data-tab-cell]');
        if (enabled && cell && selection.length && ['Delete', 'Backspace'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); remove(); return; }
        if (enabled && cell && (e.metaKey || e.ctrlKey) && ['c', 'v'].includes(e.key.toLowerCase())) {
          e.preventDefault(); e.stopPropagation();
          if (e.key.toLowerCase() === 'c') copy();
          else paste({ string: Number(cell.dataset.string), column: Number(cell.dataset.column) });
        }
        if (selection.length && e.altKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault(); e.stopPropagation();
          move(e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0, e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0);
        }
      },
    },
  };
}
