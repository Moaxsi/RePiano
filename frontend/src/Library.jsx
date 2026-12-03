import GuitarEffects from "./GuitarEffects.jsx";
import GuitarVolume from "./GuitarVolume.jsx";
import { effectsFrom } from "./guitar-settings.js";
import RevealWords from "./RevealWords.jsx";
import Select from "./Select.jsx";
import {
  useEffect,
  useState,
  useDeferredValue,
  startTransition,
  ViewTransition,
  addTransitionType,
} from "react";
import { motion } from "motion/react";
import { videoEmbed, mediaLinks } from "./video.js";
import { catalogos, request } from "./api.js";
import { ChordCards } from "./ChordKeyboard.jsx";
import PianoSoloLibrary from "./PianoSoloLibrary.jsx";
import Lyrics from "./Lyrics.jsx";
import { SoloBlock } from './GuitarSolo.jsx';
import { MediaPlayers } from "./MediaPlayer.jsx";
import SearchField, { normalizeSearch } from "./SearchField.jsx";

const show = (value) =>
  value == null || value === ""
    ? "Sin anotar"
    : typeof value === "boolean"
      ? value
        ? "Activado"
        : "Desactivado"
      : value;
const PARTS = [["UPPER1", "UPPER 1"], ["UPPER2", "UPPER 2"], ["LOWER", "LOWER"]];
const octaveLabel = (value) => value == null ? null : value > 0 ? `+${value}` : value;
const SONG_EFFECTS = ["Chorus", "Reverb", "Gain", "Tremolo"];
function Values({ values }) {
  return (
    <dl className="detail-values">
      {values.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{show(value)}</dd>
        </div>
      ))}
    </dl>
  );
}
function Notes({ value }) {
  return value ? <p className="detail-notes">{value}</p> : null;
}
function SongDetail({ song, onEdit, onDuplicate, instrument }) {
  const guitar = instrument === "guitarra";
  const [data, setData] = useState(null),
    [catalog, setCatalog] = useState(null),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
  const [configIndex, setConfigIndex] = useState(0),
    [section, setSection] = useState(guitar ? "Canción" : "Principal"),
    [index, setIndex] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setError(false);
    Promise.all([
      request(`/api/canciones/${song.id}/detalle`, { signal: abort.signal }),
      guitar ? Promise.resolve(null) : catalogos(),
    ])
      .then(([detail, cat]) => {
        setData(detail);
        setCatalog(cat);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(true);
      });
    return () => abort.abort();
  }, [song.id, retry, guitar]);
  const video = mediaLinks(data?.cancion.videoUrl).some(link => videoEmbed(link));
  const letra = data?.cancion.letra;
  const hasMaterial = guitar ? section === "Canción" && (video || letra) : video || letra || !!(data?.cancion.solosPiano?.some(s => s.notas?.length) || data?.cancion.soloPiano?.notas?.length);
  const config = data?.configuraciones[configIndex];
  const primaryTone = config?.partes.find((p) => p.parte === "UPPER1");
  const toneLabel = (numero) => {
    if (numero == null) return null;
    const name = catalog?.tonos.find((t) => t.numero === numero)?.nombre;
    return name ? `${numero} · ${name}` : numero;
  };
  const items = config
    ? section === "Tonos"
      ? config.partes
      : section === "Knobs"
        ? config.knobs
        : section === "Extras"
          ? config.parametros
          : []
    : [];
  const item = items[index];
  return (
    <div className={`song-detail${guitar ? ' guitar-detail' : ''}${guitar && section === "Canción" ? ' is-song' : ''}${guitar && section === "Letras" ? ' is-lyrics' : ''}${hasMaterial ? " has-material" : ""}`}>
      <div className="song-overview">
      <p className="eyebrow">TU SONIDO, NOTA POR NOTA</p>
      <ViewTransition name={`song-${song.id}`} default="song-title">
        <h1 className="detail-title" data-focus-heading tabIndex={-1}><RevealWords key={song.id}>
          {song.nombre}
        </RevealWords></h1>
      </ViewTransition>
      <p className="artist">{song.artista || "Sin artista anotado"}</p>
      <div className="detail-actions" role="group" aria-label="Acciones de la canción">
        <button type="button" onClick={() => onEdit(song)}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15l-1 6Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Editar
        </button>
        <button type="button" onClick={() => onDuplicate(song)}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none">
            <rect x="8" y="8" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" />
            <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          Duplicar
        </button>
      </div>
      {error ? (
        <div className="connection-state" role="alert">
          <p>No pudimos cargar los ajustes.</p>
          <button className="text-link" onClick={() => setRetry((r) => r + 1)}>
            Reintentar
          </button>
        </div>
      ) : !data ? (
        <p className="catalog-status" role="status">
          Cargando tu sonido…
        </p>
      ) : (
        <>
          {guitar ? (
            <>
              <div className="sub-tabs" aria-label="Contenido de la canción">
                {["Canción", "Letras", "Volumen", "Efectos", "Solo", "Notas"].map((name) => <button key={name}
                  aria-pressed={section === name}
                  onClick={() => startTransition(() => setSection(name))}>{name}</button>)}
              </div>
              <ViewTransition update="content-in">
                <div className="detail-pane" key={section}>
                  {section === "Canción" && <>
                    <Values values={[["Instrumento", "Guitarra acústica"], ["Repertorio", song.categoria === "propias" ? "Propias" : "Covers"]]} />
                    <div className="song-sound">
                      <div className="song-sound-grid">
                        <div className="song-sound-group">
                          <h2>Efectos</h2>
                          <GuitarEffects value={effectsFrom(data.configuraciones)} controls={SONG_EFFECTS} showZero />
                        </div>
                        <div className="song-sound-group">
                          <h2>Volumen y tono</h2>
                          <GuitarVolume value={effectsFrom(data.configuraciones)} showZero />
                        </div>
                      </div>
                    </div>
                  </>}
                  {section === "Letras" && <Lyrics instrument={instrument} value={letra || "Aún no hay letra anotada."} rasgueo={data.cancion.rasgueo} solos={data.cancion.solos || []} chords={data.cancion.acordes || []} songId={song.id} />}
                  {section === "Volumen" && <GuitarVolume value={effectsFrom(data.configuraciones)} />}
                  {section === "Efectos" && <GuitarEffects value={effectsFrom(data.configuraciones)} />}
                  {section === 'Solo' && ((data.cancion.solos || []).length ? data.cancion.solos.map((solo, i) => <SoloBlock key={solo.id || i} solo={solo} />) : <p className="field-help">Aún no hay solos. En Editar, abre Solo para crear tu primera tablatura.</p>)}
                  {section === "Notas" && <><Notes value={data.cancion.notas || "Sin notas anotadas."} /><ChordCards chords={data.cancion.acordes || []} /></>}
                </div>
              </ViewTransition>
            </>
          ) : config ? (
            <>
              <div className="config-toolbar">
                <label>
                  Configuración
                  <Select
                    value={configIndex}
                    onChange={(e) => {
                      setConfigIndex(Number(e.target.value));
                      setIndex(0);
                    }}
                  >
                    {data.configuraciones.map((c, i) => (
                      <option key={i} value={i}>
                        {c.nombre}
                      </option>
                    ))}
                  </Select>
                </label>
                <span className="muted">
                  {data.configuraciones.length} en esta canción
                </span>
              </div>
              <div className="sub-tabs">
                {["Principal", "Ajustes", "Tonos", "Knobs", "Extras", "Notas"].map(
                  (name) => (
                    <button
                      key={name}
                      aria-pressed={section === name}
                      onClick={() => {
                        setSection(name);
                        setIndex(0);
                      }}
                    >
                      {name}
                    </button>
                  ),
                )}
              </div>
              <ViewTransition update="content-in">
                <div
                  className="detail-pane"
                  key={`${section}-${configIndex}-${index}`}
                >
                  {section === "Principal" && (
                    <div className="principal-tones">
                      {PARTS.map(([key, label]) => {
                        const part = config.partes.find((p) => p.parte === key);
                        return (
                          <div key={key}>
                            <Values values={[
                              [label, toneLabel(part?.tonoNumero)],
                              ["OCT", octaveLabel(part?.octava)],
                              ["Sustain", octaveLabel(part?.sustain)],
                            ]} />
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {section === "Ajustes" && (
                    <>
                      <Values
                        values={[
                          ["Transpose", config.transpose],
                          ["Tono", primaryTone?.tonoNumero],
                          ["U OCT", config.octavaSuperior],
                          ["Tempo · BPM", config.tempo],
                          ["Layer", config.layer],
                          ["Split", config.split],
                          ["Punto de división", config.puntoDivision],
                          ["Vincular K1 y K2", config.vinculacionK1K2],
                        ]}
                      />
                      <Notes value={config.notas} />
                    </>
                  )}
                  {["Tonos", "Knobs", "Extras"].includes(section) && (
                    <>
                      <div className="item-toolbar">
                        <label>
                          {section === "Tonos"
                            ? "Parte"
                            : section === "Knobs"
                              ? "Ajuste de perilla"
                              : "Parámetro"}
                          <Select
                            value={item ? index : ""}
                            onChange={(e) => setIndex(Number(e.target.value))}
                            disabled={!items.length}
                          >
                            {!items.length && (
                              <option value="">Sin registros</option>
                            )}
                            {items.map((p, i) => (
                              <option key={i} value={i}>
                                {section === "Tonos"
                                  ? p.parte
                                  : section === "Knobs"
                                    ? `${i + 1} · ${p.perilla}`
                                    : p.nombre}
                              </option>
                            ))}
                          </Select>
                        </label>
                      </div>
                      {!item ? (
                        <p className="no-results">
                          No hay ajustes anotados en esta sección.
                        </p>
                      ) : section === "Tonos" ? (
                        <>
                          <Values
                            values={[
                              [
                                "Tono",
                                toneLabel(item.tonoNumero),
                              ],
                              ["OCT", octaveLabel(item.octava)],
                              ["Sustain", octaveLabel(item.sustain)],
                              ["Volumen", item.volumen],
                            ]}
                          />
                          <Notes value={item.notas} />
                        </>
                      ) : section === "Knobs" ? (
                        <>
                          <Values
                            values={[
                              [
                                "Función",
                                catalog.funciones.find(
                                  (f) => f.id === item.funcionId,
                                )?.nombre,
                              ],
                              ["Valor", item.valor],
                              ["UPPER1", item.upper1],
                              ["UPPER2", item.upper2],
                              ["LOWER", item.lower],
                              ["Orden", item.orden],
                              ["Asignación actual", item.asignacionActual],
                            ]}
                          />
                          <Notes value={item.notas} />
                        </>
                      ) : (
                        <>
                          <Values
                            values={[
                              ["Valor", item.valor],
                              ["Parte / ámbito", item.parte],
                            ]}
                          />
                          <Notes value={item.notas} />
                        </>
                      )}
                    </>
                  )}
                  {section === "Notas" && (
                    <>
                      <h2 className="notes-heading">Notas de la canción</h2>
                      <Notes value={song.notas || "Sin notas anotadas."} />
                      <ChordCards chords={song.acordes || []} />
                      <h2 className="notes-heading">
                        Notas de la configuración
                      </h2>
                      <Notes value={config.notas || "Sin notas anotadas."} />
                    </>
                  )}
                </div>
              </ViewTransition>
            </>
          ) : (
            <p className="no-results">
              Esta canción aún no tiene configuraciones.
            </p>
          )}
        </>
      )}
      </div>
      {hasMaterial && <div className="song-material">
        {!guitar && !!(data?.cancion.solosPiano?.some(s => s.notas?.length) || data?.cancion.soloPiano?.notas?.length) && <PianoSoloLibrary key={song.id} song={data.cancion} transportShortcuts />}
        {video && <MediaPlayers value={data.cancion.videoUrl} songName={song.nombre} />}
        {letra && <Lyrics instrument={instrument} value={letra} rasgueo={data.cancion.rasgueo} solos={data.cancion.solos || []} chords={data.cancion.acordes || []} songId={song.id} />}
      </div>}
    </div>
  );
}
export default function Library({
  instrument = "piano",
  category,
  setCategory,
  selected,
  setSelected,
  onAdd,
  onEdit,
  onDuplicate,
  notice,
}) {
  const [songs, setSongs] = useState(null),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0),
    [query, setQuery] = useState(""),
    [editing, setEditing] = useState(false);
  const deferred = useDeferredValue(query);
  useEffect(() => {
    const abort = new AbortController();
    setError(false);
    setSongs(null);
    request("/api/canciones", { signal: abort.signal })
      .then(setSongs)
      .catch((e) => {
        if (e.name !== "AbortError") setError(true);
      });
    return () => abort.abort();
  }, [retry]);
  useEffect(() => {
    setQuery("");
  }, [category]);
  const filtered = (songs || []).filter(
    (s) =>
      (s.instrumento || "piano") === instrument &&
      (s.categoria || "covers") === category &&
      normalizeSearch(`${s.nombre} ${s.artista || ""}`).includes(normalizeSearch(deferred)),
  );
  if (selected) return <SongDetail key={selected.id} instrument={instrument} song={selected} onEdit={onEdit} onDuplicate={onDuplicate} />;
  return (
    <>
      <p className="eyebrow">ENCUENTRA TU PRÓXIMA CANCIÓN</p>
      <div className="library-heading">
        <h1 className="library-title" data-focus-heading tabIndex={-1}><RevealWords key={category}>
          {category === "covers" ? "Covers" : "Propias"}
          <span>.</span>
        </RevealWords></h1>
        <div className="library-actions">
        <button className="edit-songs" aria-pressed={editing} onClick={() => setEditing((value) => !value)}>
          {editing ? "Terminar edición" : "Editar canciones"}
        </button>
        <motion.button
          className="primary add-song"
          onClick={onAdd}
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.96 }}
        >
          + Agregar canción
        </motion.button>
        </div>
      </div>
      <div className="library-toolbar">
        <div className="sub-tabs">
          {["covers", "propias"].map((c) => (
            <button
              key={c}
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
            >
              {c === "covers" ? "Covers" : "Propias"}
            </button>
          ))}
        </div>
        <span className="song-count">
          {filtered.length} {filtered.length === 1 ? "CANCIÓN" : "CANCIONES"}
        </span>
      </div>
      {notice && (
        <p className="save-notice" role="status">
          {notice}
        </p>
      )}
      {editing && <p className="catalog-status" role="status">Selecciona la canción que quieres editar.</p>}
      {error ? (
        <div className="library-empty" role="alert">
          <h2>No pudimos conectar.</h2>
          <p>Comprueba que el servidor esté disponible.</p>
          <button className="text-link" onClick={() => setRetry((r) => r + 1)}>
            Reintentar conexión →
          </button>
        </div>
      ) : !songs ? (
        <p className="catalog-status" role="status">
          Cargando tu repertorio…
        </p>
      ) : (
        <>
          <SearchField label="Buscar canción o artista" value={query} onChange={setQuery} />
          {!filtered.length ? (
            <div className="library-empty">
              <h2>
                {query ? "Ninguna coincidencia." : "Tu música empieza aquí."}
              </h2>
              <p>
                {query
                  ? "Prueba con otro nombre o artista."
                  : "Guarda tu primera canción y cada detalle de su sonido."}
              </p>
              {!query && (
                <button className="text-link" onClick={onAdd}>
                  Agregar mi primera canción →
                </button>
              )}
            </div>
          ) : (
            <>
              <ViewTransition update="content-in">
                <ul className="song-list" key={`${category}-${deferred}`} aria-label="Lista de canciones" tabIndex={0}>
                  {filtered.map((song, i) => (
                      <li key={song.id} style={{ "--arrival-delay": `${Math.min(i, 8) * 45 + 120}ms` }}>
                        <button
                          className="song-row"
                          aria-label={editing ? `Editar ${song.nombre}` : undefined}
                          onClick={() =>
                            startTransition(() => {
                              addTransitionType("nav-forward");
                              if (editing) onEdit(song);
                              else setSelected(song);
                            })
                          }
                        >
                          <span className="song-number">
                            {String(i + 1).padStart(2, "0")}
                          </span>
                          <span className="song-info">
                            <ViewTransition
                              name={`song-${song.id}`}
                              default="song-title"
                            >
                              <span className="song-name">{song.nombre}</span>
                            </ViewTransition>
                            <span className="song-artist">
                              {song.artista || "Sin artista anotado"}
                            </span>
                          </span>
                          <span className="song-arrow" aria-hidden="true">
                            ↗
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
              </ViewTransition>

            </>
          )}
        </>
      )}
    </>
  );
}
