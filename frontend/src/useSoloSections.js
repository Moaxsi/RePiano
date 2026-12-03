import { useEffect, useRef, useState } from 'react';
import { moveSoloSection, resizeSoloSection } from './guitar-solos.js';

export default function useSoloSections({ root, sections, score, update, clearSelection, setNotice }) {
  const gesture = useRef(null);
  const nodeAt = index => root.current?.querySelector(`.solo-score-rows > [data-tab-section="${index}"]`);
  const identities = useRef([]), nextIdentity = useRef(0);
  while (identities.current.length < sections.length) identities.current.push(nextIdentity.current++);
  if (identities.current.length > sections.length) identities.current.length = sections.length;
  const [order, setOrder] = useState(null), [source, setSource] = useState(null), [width, setWidth] = useState(null);
  const cancel = () => {
    const g = gesture.current;
    clearTimeout(g?.hold); cancelAnimationFrame(g?.frame); g?.ghost?.remove();
    gesture.current = null; setOrder(null); setSource(null); setWidth(null);
  };
  useEffect(() => {
    const escape = e => { if (e.key === 'Escape') cancel(); };
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('keydown', escape); window.removeEventListener('blur', cancel); clearTimeout(gesture.current?.hold); cancelAnimationFrame(gesture.current?.frame); gesture.current?.ghost?.remove(); };
  }, []);
  const move = (from, to) => {
    const next = moveSoloSection(score, from, to);
    if (next !== score) { const [id] = identities.current.splice(from, 1); identities.current.splice(to, 0, id); clearSelection(); update(next); setNotice('Sección movida con sus notas y líneas. Puedes deshacerlo.'); }
  };
  const tick = () => {
    const g = gesture.current;
    if (!g?.ghost) return;
    const scroll = root.current.querySelector('.solo-score-rows'), area = scroll.getBoundingClientRect();
    const top = Math.max(0, area.top), bottom = Math.min(innerHeight, area.bottom);
    if (scroll.scrollHeight > scroll.clientHeight) scroll.scrollTop += Math.max(-12, Math.min(12, (g.y < top + 40 ? g.y - top - 40 : g.y > bottom - 40 ? g.y - bottom + 40 : 0) / 3));
    g.ghost.style.transform = `translate3d(${g.x - g.startX}px, ${g.y - g.startY}px, 0)`;
    const y = g.y + g.centerOffset + scroll.scrollTop - g.startScroll;
    const to = g.slots.reduce((best, r, i) => Math.abs(y - r.center) < Math.abs(y - g.slots[best].center) ? i : best, 0);
    if (to !== g.to) {
      g.to = to;
      const next = sections.map((_, i) => i); next.splice(g.index, 1); next.splice(to, 0, g.index); setOrder(next);
    }
    g.frame = requestAnimationFrame(tick);
  };
  const lift = g => {
    if (gesture.current !== g || g.ghost) return;
    clearSelection();
    const node = nodeAt(g.index), bounds = node.getBoundingClientRect();
    const ghost = document.createElement('div'); ghost.className = 'solo-editor guitar-tab is-editable solo-floating-section';
    ghost.setAttribute('aria-hidden', 'true'); ghost.inert = true;
    Object.assign(ghost.style, { left: `${bounds.left}px`, top: `${bounds.top}px`, width: `${bounds.width}px` });
    const clone = node.cloneNode(true);
    if (node.closest('.composer-solo')) { ghost.classList.add('composer-solo'); clone.classList.add('guitar-tab', 'is-editable'); }
    clone.style.width = '100%'; clone.classList.remove('is-section-source');
    clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    ghost.append(clone); document.body.append(ghost); g.ghost = ghost;
    setSource(g.index); g.frame = requestAnimationFrame(tick);
  };
  const handlers = (index, resizing = false) => ({
    onPointerDown: e => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation(); cancel();
      const bounds = nodeAt(index).getBoundingClientRect(), parent = nodeAt(index).parentElement.getBoundingClientRect();
      const scroll = root.current.querySelector('.solo-score-rows');
      const g = { index, to: index, resizing, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, centerOffset: bounds.top + bounds.height / 2 - e.clientY, startWidth: bounds.width, parentWidth: parent.width, startScroll: scroll.scrollTop,
        slots: sections.map((_, i) => { const r = nodeAt(i).getBoundingClientRect(); return { center: r.top + r.height / 2 }; }) };
      gesture.current = g;
      e.currentTarget.setPointerCapture(e.pointerId);
      if (!resizing) g.hold = setTimeout(() => lift(g), 180);
    },
    onPointerMove: e => {
      const g = gesture.current;
      if (!g) return;
      e.preventDefault(); e.stopPropagation(); g.x = e.clientX; g.y = e.clientY;
      if (g.resizing) {
        g.width = Math.max(20, Math.min(100, (g.startWidth + g.x - g.startX) / g.parentWidth * 100));
        setWidth({ index, value: g.width });
      } else if (Math.hypot(g.x - g.startX, g.y - g.startY) >= 5) lift(g);
    },
    onPointerUp: e => {
      const g = gesture.current;
      if (!g) return;
      e.preventDefault(); e.stopPropagation();
      if (g.resizing && g.width !== undefined) { update(resizeSoloSection(score, index, g.width)); setNotice('Ancho ajustado. Las notas conservan su posición y ritmo.'); }
      else if (g.ghost) move(index, g.to);
      cancel();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    },
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
    onClick: e => { e.preventDefault(); e.stopPropagation(); },
  });
  return { nodeAt, source, width, key: index => identities.current[index], removeIdentity: index => { if (identities.current.length > 1) identities.current.splice(index, 1); }, order: order ?? sections.map((_, i) => i), handlers, cancel, move };
}
