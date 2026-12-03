import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export default function PianoPopover({ anchor, title, onClose, children, compact = false, offset }) {
  const panel = useRef(null), close = useRef(onClose);
  const [position, setPosition] = useState({ visibility: 'hidden' });
  close.current = onClose;
  useLayoutEffect(() => {
    const trigger = anchor.current, node = panel.current;
    node.showPopover();
    const place = () => {
      const r = trigger.getBoundingClientRect(), height = node.offsetHeight;
      const y = offset ? r.top + offset.y : r.bottom;
      const above = offset ? y : r.top;
      const width = Math.min(compact ? 320 : 420, innerWidth - 24);
      const below = y + 8;
      const top = below + Math.min(height, 320) <= innerHeight - 12 ? below : Math.max(12, above - height - 8);
      setPosition({ top, left: Math.max(12, Math.min(offset ? r.left + offset.x + 8 : r.right - width, innerWidth - width - 12)), width, maxHeight: innerHeight - top - 12 });
    };
    place();
    const focus = requestAnimationFrame(() => node.querySelector('button, input, select')?.focus({ preventScroll: true }));
    const outside = e => { if (!node.contains(e.target) && !trigger.contains(e.target)) close.current(false); };
    const key = e => { if (e.key === 'Escape' && !node.querySelector('[data-select-menu]:popover-open')) { e.preventDefault(); e.stopPropagation(); close.current(true); } };
    const resize = new ResizeObserver(place); resize.observe(node);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
    document.addEventListener('focusin', outside);
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
    return () => {
      cancelAnimationFrame(focus); resize.disconnect(); document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key, true); document.removeEventListener('focusin', outside);
      window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true);
    };
  }, [anchor, compact, offset]);
  return createPortal(<div className={`piano-studio piano-popover${compact ? ' piano-popover-compact' : ''}`} popover="manual" ref={panel} role="dialog" aria-label={title} style={position}>
    <header><h3>{title}</h3><button type="button" aria-label={`Cerrar ${title.toLowerCase()}`} onClick={() => onClose(true)}>Cerrar</button></header>
    {children}
  </div>, document.body);
}
