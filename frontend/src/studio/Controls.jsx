import { useEffect, useRef } from "react";

const paths = {
  play: "M8 4l12 8-12 8z",
  stop: "M6 6h12v12H6z",
  record: "M12 5a7 7 0 1 0 .01 0z",
  loop: "M4 9a5 5 0 0 1 5-5h9l3 3-3 3M20 15a5 5 0 0 1-5 5H6l-3-3 3-3",
  rack: "M3 4h18v4H3z M3 10h18v4H3z M3 16h18v4H3z",
  piano: "M2 5h20v14H2z M7 5v14m5-14v14m5-14v14 M5 6v6m5-6v6m10-6v6",
  mix: "M5 3v8m0 4v6m7-18v3m0 4v11m7-18v12m0 4v2 M2 11h6v4H2zm7-5h6v4H9zm7 9h6v4h-6z",
  list: "M3 4h18M4 8h7v3H4zm6 5h9v3h-9zm-7 5h6v3H3z",
  save: "M3 3h14l4 4v14H3z M7 3v6h9V3M7 21v-8h10v8",
  folder: "M2 6h7l2 2h11v12H2z",
  plug: "M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0z M12 18v4",
  undo: "M8 4L3 9l5 5M4 9h10a6 6 0 0 1 0 12",
  redo: "M16 4l5 5-5 5m4-5h-10a6 6 0 0 0 0 12",
  plus: "M12 4v16M4 12h16",
  minus: "M4 12h16",
  close: "M5 5l14 14M19 5L5 19",
  pen: "M3 21l2-7L16 3l5 5L10 19z M13 6l5 5",
  erase: "M3 14L15 2l7 7-12 12H8z M7 10l7 7",
  pointer: "M5 3l14 10-7 1-3 7z",
  expand: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  wave: "M1 12h3l2-6 4 13 4-16 4 15 2-6h3",
  fx: "M3 13h4l3-9 4 16 3-10h4",
  down: "M6 9l6 6 6-6",
  key: "M2 5h20v14H2z M5 9h2m2 0h2m2 0h2m2 0h2M6 14h12",
  scan: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M2 12h20",
  load: "M12 2v13m-5-5 5 5 5-5M3 16v5h18v-5",
  search: "M16 16l6 6M11 3a8 8 0 1 0 .01 0z",
  metronome: "M8 3h7l6 18H3z M11 16l7-12",
  clock: "M12 3a9 9 0 1 0 .01 0zM12 6v6l4 2",
  speaker: "M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8m3-11q7 7 0 14",
  note: "M9 16V5l11-2v11M9 8l11-2M6 15a3 3 0 1 0 .1 0m11-2a3 3 0 1 0 .1 0",
  layers: "M2 8l10-5 10 5-10 5z M2 13l10 5 10-5M2 17l10 5 10-5",
  book: "M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3z",
  file: "M5 2h9l5 5v15H5z M14 2v6h5",
  filePlus: "M5 2h9l5 5v15H5z M14 2v6h5M12 11v7m-3.5-3.5h7",
  copy: "M8 8h12v12H8z M16 4H4v12",
  trash: "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  sliders: "M3 6h18M3 12h18M3 18h18M7 3v6m9 0v6m-6 0v6",
};
export function Icon({ name, size = 16 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={["play", "stop", "record"].includes(name) ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Tool({
  icon,
  label,
  active,
  onClick,
  disabled = false,
  children,
}) {
  return (
    <button
      className={"ds-tool" + (active ? " lit" : "")}
      title={label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} />
      {children}
    </button>
  );
}
export function Scope({ player, track }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current,
      ctx = canvas.getContext("2d"),
      data = new Uint8Array(256);
    let timer;
    const draw = () => {
      const w = canvas.width,
        h = canvas.height,
        g = player.g,
        a = track ? g?.strips.get(track)?.meter : g?.meter;
      data.fill(128);
      a?.getByteTimeDomainData(data);
      ctx.clearRect(0, 0, w, h);
      if (track) {
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
        for (let i = 0; i < 20; i++) {
          ctx.fillStyle =
            i / 20 < Math.sqrt(peak)
              ? i > 15
                ? "#edbe6b"
                : "#a6cf8d"
              : "#334147";
          ctx.fillRect(0, h - ((i + 1) * h) / 20, w, h / 20 - 1);
        }
      } else {
        ctx.strokeStyle = "#a9c3ac";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < data.length; i++) {
          const y = (data[i] / 255) * h;
          i ? ctx.lineTo((i * w) / 255, y) : ctx.moveTo(0, y);
        }
        ctx.stroke();
      }
    };
    draw();
    timer = setInterval(draw, 80);
    return () => clearInterval(timer);
  }, [player, track]);
  return (
    <canvas
      className={track ? "ds-vu" : "ds-scope"}
      ref={ref}
      width={track ? 10 : 160}
      height={track ? 96 : 32}
      aria-label={track ? "Nivel de canal" : "Forma de onda de salida"}
    />
  );
}
export function MiniNotes({ notes, steps = 16 }) {
  return (
    <svg
      aria-hidden="true"
      viewBox={"0 0 " + steps * 4 + " 11"}
      preserveAspectRatio="none"
    >
      {notes.map((n, i) => (
        <rect
          key={i}
          x={n.s * 4}
          y={9 - (n.p % 24) * 0.36}
          width={Math.max(1, n.l * 4 - 1)}
          height="1.4"
          fill="currentColor"
        />
      ))}
    </svg>
  );
}
