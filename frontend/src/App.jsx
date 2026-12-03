import RevealWords from "./RevealWords.jsx";
import {
  useEffect,
  useRef,
  useState,
  startTransition,
  addTransitionType,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Piano from "./Piano.jsx";
import { parseRoute } from "./routes.js";
import { ProjectChooser, ProjectStudio } from "./ProjectStudio.jsx";
import Library from "./Library.jsx";
import SongComposer from "./SongComposer.jsx";
import SongEditor from "./SongEditor.jsx";

const readRoute = () => parseRoute(window.location.hash.slice(1));
const spring = { type: "spring", stiffness: 110, damping: 24, mass: 1.1 };
function Arrow({ back = false, diagonal = false }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      style={{
        transform: back
          ? "rotate(180deg)"
          : diagonal
            ? "rotate(-45deg)"
            : undefined,
      }}
    >
      <path
        d="M4 12h15M12 5l7 7-7 7"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function Mark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 36" width="27" height="31">
      <path d="M3 6h7v25H3zm10-4h7v29h-7zm10 7h7v22h-7z" fill="currentColor" />
      <path d="M8 6h5v14H8zm10-4h5v18h-5z" fill="#000" />
    </svg>
  );
}
export default function App() {
  const [route, setRoute] = useState(readRoute);
  const [previewInstrument, setPreviewInstrument] = useState("piano");
  const [particlePulse, setParticlePulse] = useState(0);
  const [projectSearch, setProjectSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [paused, setPaused] = useState(false);
  const [guitarChordOpen, setGuitarChordOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const reduced = useReducedMotion();
  const mainRef = useRef(null);
  const first = useRef(true);
  const savedSelection = useRef(null);
  const { stage, category, songId, duplicate, instrument } = route;
  const visibleInstrument = ["home", "create"].includes(stage) ? previewInstrument : instrument;
  const preview = value => {
    setPreviewInstrument(value);
    setParticlePulse(pulse => pulse + 1);
  };
  const instrumentRoute = (hash) => instrument === "guitarra" ? `guitarra/${hash}` : hash;
  const Composer = songId ? SongEditor : SongComposer;
  useEffect(() => {
    const onHash = () => {
      setSelected(savedSelection.current);
      savedSelection.current = null;
      setRoute(readRoute());
      setPreviewInstrument("piano");
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const navigate = (hash, song = null) => {
    savedSelection.current = song;
    setSelected(song);
    if (window.location.hash.slice(1) !== hash) window.location.hash = hash;
    else savedSelection.current = null;
    setRoute(parseRoute(hash));
  };
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = setTimeout(
      () =>
        mainRef.current
          ?.querySelector("[data-focus-heading]")
          ?.focus({ preventScroll: true }),
      reduced ? 0 : 450,
    );
    return () => clearTimeout(id);
  }, [stage, selected, reduced]);
  useEffect(() => {
    if (!selected || stage !== "library") return;
    const wheel = (event) => {
      if (event.defaultPrevented || event.ctrlKey || !window.matchMedia("(min-width: 901px)").matches) return;
      if (event.target.closest(".content, .piano-interaction, .lyrics-controls, [data-select-menu]")) return;
      const content = mainRef.current?.querySelector(".content");
      if (!content || !event.deltaY) return;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? content.clientHeight : 1);
      content.scrollTop += delta;
      event.preventDefault();
    };
    window.addEventListener("wheel", wheel, { passive: false });
    return () => window.removeEventListener("wheel", wheel);
  }, [selected, stage]);
  useEffect(() => {
    if (stage !== 'compose' || instrument !== 'piano') return;
    const wheel = event => {
      if (event.defaultPrevented || event.ctrlKey || event.target.closest('.composer-scroll, .piano-popover, .piano-roll, .piano-reference, [role=dialog]')) return;
      const content = mainRef.current?.querySelector('.composer-scroll');
      if (!content || content.scrollHeight <= content.clientHeight) return;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? content.clientHeight : 1);
      content.scrollTop += delta; event.preventDefault();
    };
    window.addEventListener('wheel', wheel, { passive: false });
    return () => window.removeEventListener('wheel', wheel);
  }, [stage, instrument]);
  return (
    <div
      className={`app stage-${stage} instrument-${visibleInstrument}${selected ? " song-selected" : ""}`}

    >
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          mainRef.current?.focus();
        }}
      >
        Saltar al contenido
      </a>
      <header className="header">
        <button
          className="brand"
          onClick={() => navigate("inicio")}
          aria-label="RePiano, ir al inicio"
        >
          <span className="brand-mark">
            <Mark />
          </span>
          <span>
            RePiano<span className="brand-dot">.</span>
          </span>
        </button>
        <nav aria-label="Navegación principal">
          <button
            className={stage === "home" ? "active" : ""}
            onClick={() => navigate("inicio")}
            aria-current={stage === "home" ? "page" : undefined}
          >
            Inicio
          </button>
          <button
            className={
              stage === "choose" || stage === "library" ? "active" : ""
            }
            onClick={() => navigate(instrumentRoute("repertorio"))}
          >
            Mi repertorio
          </button>
          <button className={["create", "project"].includes(stage) ? "active" : ""}
            aria-current={["create", "project"].includes(stage) ? "page" : undefined}
            onClick={() => {
              if (stage === "create") setParticlePulse(pulse => pulse + 1);
              else navigate("crear");
            }}>Crear</button>
          <button className="about-link" onClick={() => navigate("acerca")}>
            Acerca de <Arrow diagonal />
          </button>
        </nav>
      </header>
      {stage !== "project" && <div className="piano-scene" data-scene={selected ? "song" : stage === "library" ? category : stage}>
        <Piano paused={paused} reduced={reduced} pulse={particlePulse} instrument={visibleInstrument} interactive={stage !== 'compose' || visibleInstrument !== 'piano'}
          scene={visibleInstrument === "guitarra" && stage === "compose" && guitarChordOpen ? "chord" : selected ? "song" : stage === "library" ? category : stage} />
      </div>}
      <main id="main" tabIndex={-1} ref={mainRef} className="main">
        {stage !== "home" && (
          <button
            className="back-link page-back"
            onClick={() => {
              if (selected)
                startTransition(() => {
                  addTransitionType("nav-back");
                  setSelected(null);
                });
              else
                navigate(
                  stage === "project" ? "crear" : stage === "compose"
                    ? instrumentRoute(category)
                    : stage === "library"
                      ? instrumentRoute("repertorio")
                      : "inicio",
                );
            }}
          >
            <Arrow back />
            {stage === "project" ? "Volver a Crear" : stage === "compose"
              ? "Volver a canciones"
              : stage === "library"
                ? selected
                  ? "Canciones"
                  : "Elegir repertorio"
                : "Volver al inicio"}
          </button>
        )}
        <AnimatePresence mode="wait" initial={false}>
          <motion.section
            key={stage}
            className={`content content-${stage}`}
            initial={{ opacity: 0, y: reduced ? 0 : 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduced ? 0 : -12 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          >
            {stage === "home" && (
              <>
                <motion.p
                  className="eyebrow"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.15 }}
                >
                  MENOS AJUSTES. MÁS MÚSICA.
                </motion.p>
                <motion.h1
                  className="hero-title"
                  data-focus-heading
                  tabIndex={-1}
                  initial={{ opacity: 0, y: reduced ? 0 : 22 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...spring, delay: 0.12 }}
                ><RevealWords key={stage}>
                  RePiano<span>.</span>
                </RevealWords></motion.h1>
                <motion.div
                  initial={{ opacity: 0, y: reduced ? 0 : 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...spring, delay: 0.25 }}
                >
                  <p className="hero-statement">
                    Tu sonido,
                    <br />
                    siempre contigo.
                  </p>
                  <div className="choices instrument-choices" aria-label="Elige tu instrumento">
                    {[{ key: "piano", name: "Piano" }, { key: "guitarra", name: "Guitarra" }].map((choice, index) => (
                      <motion.button key={choice.key}
                        className={`choice${previewInstrument === choice.key ? " instrument-preview" : ""}`}
                        onHoverStart={() => preview(choice.key)}
                        onFocus={event => { if (event.currentTarget.matches(":focus-visible")) preview(choice.key); }}
                        onClick={() => navigate(choice.key === "guitarra" ? "guitarra/repertorio" : "repertorio")}
                        whileHover={{ x: reduced ? 0 : 8 }} whileTap={{ scale: 0.985 }}>
                        <span className="choice-index">0{index + 1}</span>
                        <span className="choice-title">{choice.name}</span>
                        <Arrow diagonal />
                      </motion.button>
                    ))}
                  </div>
                  <p className="cta-note">
                    Tu repertorio. Tus configuraciones. Tu esencia.
                  </p>
                </motion.div>
              </>
            )}
            {stage === "create" && <ProjectChooser navigate={navigate} instrument={visibleInstrument} onPreview={preview} reduced={reduced}
              query={projectSearch} onSearch={setProjectSearch} />}
            {stage === "project" && <ProjectStudio key={instrument + (route.projectId || "")}
              instrument={instrument} projectId={route.projectId} navigate={navigate} />}
            {stage === "choose" && (
              <>
                <p className="eyebrow">ELIGE POR DÓNDE EMPEZAR</p>
                <h1 className="section-title" tabIndex={-1} data-focus-heading><RevealWords key={stage}>
                  ¿Qué vas a<br />
                  tocar hoy?
                </RevealWords></h1>
                <p className="description choice-description">
                  Las canciones que te inspiran.
                  <br />
                  Las que solo tú podrías crear.
                </p>
                <div className="choices">
                  {[
                    {
                      key: "covers",
                      name: "Covers",
                      text: "Grandes canciones, con tu propia voz.",
                    },
                    {
                      key: "propias",
                      name: "Propias",
                      text: "Ideas que se convierten en tu música.",
                    },
                  ].map((choice, index) => (
                    <motion.button
                      key={choice.key}
                      className="choice"
                      onClick={() => navigate(instrumentRoute(choice.key))}
                      whileHover={{ x: reduced ? 0 : 8 }}
                      whileTap={{ scale: 0.985 }}
                    >
                      <span className="choice-index">0{index + 1}</span>
                      <span>
                        <span className="choice-title">{choice.name}</span>
                        <span className="choice-copy">{choice.text}</span>
                      </span>
                      <Arrow diagonal />
                    </motion.button>
                  ))}
                </div>
              </>
            )}
            {stage === "library" && (
              <Library
                instrument={instrument}
                category={category}
                setCategory={(value) => navigate(instrumentRoute(value))}
                selected={selected}
                setSelected={setSelected}
                onAdd={() => {
                  setNotice("");
                  navigate(instrumentRoute(`${category}/nueva`));
                }}
                notice={notice}
                onEdit={(song) => {
                  setNotice("");
                  navigate(instrumentRoute(`${category}/${song.id}/editar`));
                }}
                onDuplicate={(song) => {
                  setNotice("");
                  try {
                    localStorage.removeItem(`repiano-duplicado-${song.id}`);
                    sessionStorage.removeItem(`repiano-duplicado-${song.id}`);
                  } catch {}
                  navigate(instrumentRoute(`${category}/${song.id}/duplicar`));
                }}
              />
            )}
            {stage === "compose" && (
              <Composer
                key={`${instrument}-${category}-${songId || "nueva"}-${duplicate ? "duplicar" : "editar"}`}
                instrument={instrument}
                category={category}
                songId={songId}
                duplicate={duplicate}
                onChordEditorChange={setGuitarChordOpen}
                onCancel={() => navigate(instrumentRoute(category))}
                onSaved={(song) => {
                  setNotice(
                    instrument === "guitarra" ? `«${song.nombre}» se guardó en tu repertorio de guitarra.` : `«${song.nombre}» se guardó con todas sus configuraciones.`,
                  );
                  navigate(instrumentRoute(song.categoria), song);
                }}
              />
            )}
            {stage === "about" && (
              <>
                <p className="eyebrow">HECHO PARA VOLVER A TOCAR</p>
                <h1 className="section-title" tabIndex={-1} data-focus-heading><RevealWords key={stage}>
                  La memoria
                  <br />
                  de tu sonido.
                </RevealWords></h1>
                <p className="description">
                  RePiano es tu biblioteca de configuraciones para el Casio
                  CT-S1000V. Un lugar para recordar cómo suena cada canción: sus
                  tonos, efectos, capas y ajustes de perillas.
                </p>
                <p className="description">
                  Encuentra tu repertorio, consulta tus notas y dedica más
                  tiempo a lo que importa: hacer música.
                </p>
                <button
                  className="primary"
                  onClick={() => navigate(instrumentRoute("repertorio"))}
                >
                  Explorar mi repertorio <Arrow />
                </button>
              </>
            )}
          </motion.section>
        </AnimatePresence>
      </main>
      {stage !== "project" && <footer className="footer">
        {stage !== "create" && <div className="journey" aria-label="Progreso">
          <span
            className={stage === "home" || stage === "about" ? "current" : ""}
          >
            01 <span>Descubre</span>
          </span>
          <i />
          <span className={stage === "choose" ? "current" : ""}>
            02 <span>Elige</span>
          </span>
          <i />
          <span className={stage === "library" ? "current" : ""}>
            03 <span>Toca</span>
          </span>
        </div>}
        <span className="instrument">{visibleInstrument === "guitarra" ? "GUITARRA ACÚSTICA" : "CASIO CT-S1000V"}</span>
        <button
          className="motion-toggle"
          aria-pressed={paused || !!reduced}
          onClick={() => setPaused((p) => !p)}
          disabled={!!reduced}
        >
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
          >
            {paused || reduced ? (
              <path d="m5 3 7 5-7 5V3Z" stroke="currentColor" />
            ) : (
              <path
                d="M5 3v10M11 3v10"
                stroke="currentColor"
                strokeWidth="1.5"
              />
            )}
          </svg>
          {reduced
            ? "Movimiento reducido"
            : paused
              ? "Reanudar animación"
              : "Pausar animación"}
        </button>
      </footer>}
    </div>
  );
}
