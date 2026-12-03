import Select from "./Select.jsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { parseLyrics } from "./lyrics.js";
import { SoloBlock } from './GuitarSolo.jsx';
import { ChordCards } from "./ChordKeyboard.jsx";
import { moveChord, restoreChordOrder } from "./chord-order.js";
import "./lyrics.css";

const SPEEDS = [0.25, 0.35, 0.5, 0.75, 1, 1.25, 1.5];

export function LyricsText({ value, solos = [] }) {
  const lines = useMemo(() => parseLyrics(value, solos), [value, solos]);
  return <div className="lyrics-text">
    {lines.map((line, i) => line.solo ? <SoloBlock solo={line.solo} lyrics key={i} /> : <div className={`lyrics-line${line.hasChords ? " has-chords" : ""}`} key={i}>
      {line.words.length ? line.words.map((word, j) => word.space ? word.space : (
        <span className="lyrics-word" key={j}>
          {word.parts.map((part, k) => <span className="lyrics-syllable" key={k}>
            {line.hasChords && <span className="lyrics-chord">{part.chord}</span>}
            <span className="lyrics-syllable-text">{part.text || "\u200b"}</span>
          </span>)}
        </span>
      )) : <br />}
    </div>)}
  </div>;
}

function ChordGuide({ chords, songId }) {
  const storageKey = songId == null ? null : `repiano-chord-order:${songId}`;
  const [order, setOrder] = useState(() => {
    let stored;
    try { stored = storageKey ? JSON.parse(localStorage.getItem(storageKey)) : null; } catch {}
    return restoreChordOrder(chords, stored);
  });
  const [notice, setNotice] = useState('');
  const save = next => {
    setOrder(next);
    try { if (storageKey) localStorage.setItem(storageKey, JSON.stringify({ signature: JSON.stringify(chords), order: next })); } catch {}
  };
  return <>
    <div className="chord-order-toolbar">{order.some((value, index) => value !== index) && <button type="button" className="chord-order-reset" onClick={() => { save(chords.map((_, i) => i)); setNotice('Orden original restaurado.'); }}>Restablecer orden</button>}</div>
    <ChordCards chords={order.map(index => chords[index])} chordIds={order} onOrderChange={next => {
      save(next);
      setNotice('Orden de acordes actualizado.');
    }} onReorder={(from, to) => {
      save(moveChord(order, from, to));
      setNotice(`${chords[order[from]].nombre}, posición ${to + 1} de ${order.length}.`);
    }} />
    <span className="sr-only" role="status">{notice}</span>
  </>;
}

export function StrummingPattern({ value }) {
  if (!value?.trim()) return null;
  return <div className="strumming-pattern" role="group" aria-label={`Rasgueo: ${value}. D: abajo. U: arriba.`}>
    <span className="strumming-label">Rasgueo</span>
    <div className="strumming-strokes" aria-hidden="true">
      {Array.from(value.toUpperCase()).map((stroke, index) => /[DU]/.test(stroke) ?
        <span className={`strumming-stroke${stroke === 'U' ? ' is-up' : ''}`} key={index}>
          <svg width="18" height="22" viewBox="0 0 24 24" fill="none"><path d={stroke === 'D' ? 'M12 4v16m-6-6 6 6 6-6' : 'M12 20V4m-6 6 6-6 6 6'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span>{stroke}</span>
        </span> : <span className="strumming-separator" key={index}>{stroke.trim() ? stroke : '\u00a0'}</span>)}
    </div>
    <span className="strumming-legend" aria-hidden="true">D abajo · U arriba</span>
  </div>;
}

export default function Lyrics({ value, chords = [], solos = [], songId, rasgueo, instrument = "piano" }) {
  const guitar = instrument === "guitarra";
  const guideRef = useRef(null);
  const guideInteraction = useRef(false);
  const sectionRef = useRef(null);
  const controlsRef = useRef(null);
  const scroller = useRef(null);
  const [belowTop, setBelowTop] = useState(false);
  const [visible, setVisible] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced) setPlaying(false);
  }, [reduced]);

  useEffect(() => {
    const section = sectionRef.current;
    let observer;
    const observe = () => {
      observer?.disconnect();
      let root = section.parentElement;
      while (root && root !== document.body && !/auto|scroll/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
      if (root === document.body) root = null;
      scroller.current = root || document.scrollingElement;
      observer = new IntersectionObserver(([entry]) => {
        setVisible(entry.isIntersecting);
      }, { root, rootMargin: "-24px 0px -96px 0px", threshold: 0 });
      observer.observe(section);
      const updateTop = () => {
        const top = root ? root.getBoundingClientRect().top : 0;
        setBelowTop(section.getBoundingClientRect().top < top - 80);
      };
      const target = root || window;
      target.addEventListener('scroll', updateTop, { passive: true });
      updateTop();
      return () => target.removeEventListener('scroll', updateTop);
    };
    let cleanup = observe();
    const resize = () => { cleanup?.(); cleanup = observe(); };
    window.addEventListener("resize", resize);
    return () => {
      observer?.disconnect();
      cleanup?.();
      window.removeEventListener("resize", resize);
    };
  }, []);

  useEffect(() => {
    if (!visible && !playing) return;
    const keyboard = (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      if (event.target.closest('input, textarea, select, button:not(.lyrics-play), a, [contenteditable="true"], [role="combobox"], [role="listbox"], [data-piano-interaction], [role="dialog"]')) return;
      if (event.key === " ") {
        if (event.target.closest(".lyrics-play")) return;
        event.preventDefault();
        if (!event.repeat) setPlaying((current) => !current);
      } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        setSpeed((current) => SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1,
          SPEEDS.indexOf(current) + (event.key === "ArrowUp" ? 1 : -1)))]);
      }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [visible, playing]);

  useEffect(() => {
    if (!playing) return;
    const root = scroller.current;
    const section = sectionRef.current;
    const isPage = root === document.scrollingElement;
    let limit = 0;
    const measure = () => {
      const bottom = isPage ? window.innerHeight : root.getBoundingClientRect().bottom;
      limit = Math.max(0, Math.min(root.scrollHeight - root.clientHeight,
        root.scrollTop + section.getBoundingClientRect().bottom - bottom + 96));
    };
    measure();
    if (root.scrollTop >= limit - 1) {
      const top = isPage ? 0 : root.getBoundingClientRect().top;
      root.scrollTop = Math.max(0, root.scrollTop + section.getBoundingClientRect().top - top - 24);
    }
    let position = root.scrollTop;
    let lastWritten = root.scrollTop;
    let previous = null;
    let frame;
    const resize = new ResizeObserver(measure);
    resize.observe(root);
    resize.observe(section);
    const tick = (time) => {
      if (root.scrollTop !== lastWritten) position = root.scrollTop;
      if (previous !== null) position += Math.min(time - previous, 64) * 0.028 * speed;
      previous = time;
      position = Math.min(position, limit);
      root.scrollTo({ top: position, behavior: "instant" });
      lastWritten = root.scrollTop;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [playing, speed]);

  useEffect(() => {
    const guide = guideRef.current;
    if (!guitar || !playing || reduced || !guide) return;
    let frame, previous = null, phase = 'down', elapsed = 0, returnFrom = 0;
    let position = guide.scrollTop, written = guide.scrollTop;
    const tick = time => {
      const delta = previous === null ? 0 : Math.min(time - previous, 64);
      previous = time;
      if (!guideInteraction.current && !guide.contains(document.activeElement) && !document.hidden) {
        const limit = Math.max(0, guide.scrollHeight - guide.clientHeight);
        if (guide.scrollTop !== written) { position = guide.scrollTop; phase = 'down'; elapsed = 0; }
        if (limit > 1) {
          if (phase === 'down') {
            position = Math.min(limit, position + delta * .024 * speed);
            if (position >= limit) { phase = 'bottom'; elapsed = 0; }
          } else if (phase === 'bottom') {
            elapsed += delta;
            if (elapsed >= 800) { phase = 'up'; elapsed = 0; returnFrom = position; }
          } else if (phase === 'up') {
            elapsed += delta;
            const progress = Math.min(1, elapsed / Math.min(1800, 900 + returnFrom));
            position = returnFrom * (1 - progress * progress * (3 - 2 * progress));
            if (progress === 1) { phase = 'top'; elapsed = 0; }
          } else {
            elapsed += delta;
            if (elapsed >= 600) { phase = 'down'; elapsed = 0; }
          }
          guide.scrollTo({ top: position, behavior: 'instant' });
          written = guide.scrollTop;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [guitar, playing, reduced, speed, chords]);

  const toggle = () => setPlaying((current) => !current);

  return <>
    <section ref={sectionRef} className={`song-lyrics${guitar ? " guitar-lyrics" : ""}${visible || playing ? " is-in-view" : ""}`} aria-labelledby="lyrics-title">
      <p className="eyebrow">VERSO A VERSO</p>
      <h2 id="lyrics-title">Letras</h2>
      {createPortal(<div className="lyrics-top-anchor"><AnimatePresence>
        {guitar && belowTop && visible && <motion.button type="button" className="lyrics-back-top"
          initial={{ opacity: 0, y: reduced ? 0 : -8 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduced ? 0 : -6 }} transition={{ duration: reduced ? 0 : .18 }}
          onClick={() => {
            setPlaying(false);
            const root = scroller.current;
            const top = root === document.scrollingElement ? 0 : root.getBoundingClientRect().top;
            root.scrollTo({ top: Math.max(0, root.scrollTop + sectionRef.current.getBoundingClientRect().top - top - 16), behavior: reduced ? 'instant' : 'smooth' });
          }}>Volver arriba</motion.button>}
      </AnimatePresence></div>, document.body)}
      <div className={`lyrics-layout${chords.length ? " has-chord-guide" : ""}`}>
        <div className="lyrics-sheet"><StrummingPattern value={rasgueo} /><LyricsText value={value} solos={guitar ? solos : []} /></div>
        {chords.length > 0 && <motion.aside ref={guideRef} onPointerEnter={() => { guideInteraction.current = true; }} onPointerLeave={() => { guideInteraction.current = false; }} layoutScroll className="lyrics-chord-guide" aria-label="Guía de acordes de la canción"
          tabIndex={0}>
          <ChordGuide key={`${songId}:${JSON.stringify(chords)}`} chords={chords} songId={songId} />
        </motion.aside>}
      </div>
    </section>
    {createPortal(<div className="lyrics-controls-position">
      <AnimatePresence>
        {(visible || playing) && <motion.div key="lyrics-controls" className="lyrics-controls" ref={controlsRef}
          role="group" aria-label="Desplazamiento de letras"
          initial={{ opacity: 0, y: reduced ? 0 : 18 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduced ? 0 : 10, transition: { duration: 0.15 } }}
          transition={{ type: "spring", stiffness: 360, damping: 30 }}>
          <button type="button" className="lyrics-play" onClick={toggle} aria-pressed={playing}
            aria-keyshortcuts="Space" title="Espacio: iniciar o pausar"
            aria-label={playing ? "Pausar desplazamiento" : "Desplazar letras automáticamente"}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none">
              {playing ? <path d="M8 5v14M16 5v14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> :
                <path d="m8 5 11 7-11 7V5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />}
            </svg>
            {playing ? "Pausar" : "Desplazar"}
          </button>
          <label className="lyrics-speed">
            <span>Velocidad <output aria-live="polite" className="lyrics-speed-status">{speed}x</output></span>
            <Select aria-label="Velocidad de desplazamiento" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
              {SPEEDS.map((rate) => <option key={rate} value={rate}>{rate}x</option>)}
            </Select>
          </label>
        </motion.div>}
      </AnimatePresence>
    </div>, document.body)}
  </>;
}
