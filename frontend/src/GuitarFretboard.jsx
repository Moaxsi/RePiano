import { useId } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { GUITAR_TUNING, MAX_FRET, guitarBarres, firstVisibleFret, toggleGuitarFret, toggleGuitarMute } from './guitar-chords.js';
import { keyName } from './chords.js';
import './guitar-chords.css';

export default function GuitarFretboard({ strings, capo = 0, start = Math.min(firstVisibleFret(strings), MAX_FRET - capo - 4), onChange }) {
  const reduced = useReducedMotion();
  const helpId = useId();
  const interactive = !!onChange;
  const barres = guitarBarres(strings).filter(b => b.fret >= start && b.fret < start + 5);
  const arrow = (event, string, row) => {
    const directions = { ArrowLeft: [string - 1, row], ArrowRight: [string + 1, row], ArrowUp: [string, row - 1], ArrowDown: [string, row + 1] };
    if (!directions[event.key]) return;
    event.preventDefault();
    const [s, r] = directions[event.key];
    event.currentTarget.closest('.guitar-diagram').querySelector(`[data-string="${s}"][data-row="${r}"]`)?.focus();
  };
  return <div className={`guitar-diagram${interactive ? ' is-interactive' : ' is-preview'}`}>
    <div className="guitar-string-heads" role="group" aria-label="Cuerdas al aire o silenciadas">
      {strings.map((fret, i) => {
        const label = `Cuerda ${6 - i}, ${keyName(GUITAR_TUNING[i] + capo)}: ${fret < 0 ? 'silenciada' : fret === 0 ? 'al aire' : `traste ${fret + capo}`}`;
        return interactive ? <button key={i} type="button" className="guitar-string-state" data-string={i} data-row={-1}
          onKeyDown={e => arrow(e, i, -1)} aria-label={`${label}. ${fret < 0 ? 'Activar cuerda al aire' : 'Silenciar cuerda'}`} aria-pressed={fret < 0}
          onClick={() => onChange(toggleGuitarMute(strings, i))}><span aria-hidden="true">{fret < 0 ? '×' : fret === 0 ? '○' : '·'}</span></button>
          : <span key={i} className="guitar-string-state" role="img" aria-label={label}>{fret < 0 ? '×' : fret === 0 ? '○' : '·'}</span>;
      })}
    </div>
    <div className="guitar-neck" role={interactive ? 'group' : 'img'} aria-label={interactive ? 'Mástil de guitarra. Selecciona una posición por cuerda.' : `Posición de guitarra: ${strings.map(f => f < 0 ? 'silenciada' : f + capo).join(', ')}. Capotraste ${capo}.`} aria-describedby={interactive ? helpId : undefined}>
      <svg viewBox="0 0 300 300" preserveAspectRatio="none" className="guitar-neck-lines" aria-hidden="true">
        {[0,1,2,3,4,5].map(i => <line key={`f${i}`} x1="25" y1={i * 60} x2="275" y2={i * 60} className={i === 0 && start === 1 ? 'guitar-nut' : 'guitar-fret-line'} />)}
        {[0,1,2,3,4,5].map(i => <line key={`s${i}`} x1={25 + i * 50} y1="0" x2={25 + i * 50} y2="300" className="guitar-wire" style={{ strokeWidth: 2.8 - i * .32 }} />)}
        {[0,1,2,3,4].filter(row => [3,5,7,9,12,15,17,19,21,24].includes(start + row + capo)).map(row => <circle key={row} cx="150" cy={row * 60 + 30} r="5" className="guitar-inlay" />)}
      </svg>
      {capo > 0 && <div className="guitar-capo" role="img" aria-label={`Capotraste en el traste ${capo}`}><span>{capo}</span></div>}
      {Array.from({ length: 5 }, (_, row) => <span key={row} className="guitar-fret-number" style={{ top: `${row * 20 + 10}%` }} aria-hidden="true">{start + row + capo}</span>)}
      <div className="guitar-fret-targets">
        {Array.from({ length: 5 }, (_, row) => strings.map((fret, i) => {
          const position = start + row, selected = fret === position;
          const covered = barres.some(b => b.fret === position && i >= b.from && i <= b.to);
          const content = selected && !covered ? <motion.span className="guitar-dot" initial={reduced ? false : { scale: .75, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 550, damping: 30 }} /> : null;
          return interactive ? <button key={`${row}-${i}`} type="button" className={`guitar-fret-target${selected ? ' is-selected' : ''}`}
            data-string={i} data-row={row} aria-label={`Cuerda ${6 - i}, traste ${position + capo}, ${keyName(GUITAR_TUNING[i] + position + capo)}`}
            aria-pressed={selected} onKeyDown={e => arrow(e, i, row)} onClick={() => onChange(toggleGuitarFret(strings, i, position))}>{content}</button>
            : <span key={`${row}-${i}`} className="guitar-fret-target" aria-hidden="true">{content}</span>;
        }))}
      </div>
      {barres.map(b => <div className="guitar-barre" key={`${b.fret}-${b.from}`} aria-hidden="true" style={{ left: `${(b.from + .5) / 6 * 100}%`, width: `${(b.to - b.from) / 6 * 100}%`, top: `${(b.fret - start + .5) * 20}%` }} />)}
    </div>
    <div className="guitar-tuning" aria-hidden="true">{['E','A','D','G','B','E'].map((note, i) => <span key={i}>{note}</span>)}</div>
    {interactive && <p id={helpId} className="guitar-diagram-help">6.ª cuerda a la izquierda · 1.ª a la derecha<br />○ al aire · × silenciada · flechas para recorrer el mástil</p>}
  </div>;
}
