import { useEffect, useState } from "react";
import { request } from "./api.js";
import SongComposer from "./SongComposer.jsx";

export default function SongEditor({ songId, duplicate = false, ...props }) {
  const [song, setSong] = useState(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setSong(null);
    setError("");
    request(`/api/canciones/${songId}/detalle`, { signal: abort.signal })
      .then((detail) => {
        if ((detail.cancion.instrumento || "piano") !== props.instrument) throw new Error("Esta canción pertenece a otro instrumento. Vuelve a su repertorio para editarla.");
        setSong({ ...detail.cancion, configuraciones: detail.configuraciones });
      })
      .catch((e) => { if (e.name !== "AbortError") setError(e.message); });
    return () => abort.abort();
  }, [songId, retry, props.instrument]);
  if (error) return <div role="alert" className="connection-state">
    <p>{error}</p>
    <button className="text-link" onClick={() => setRetry((r) => r + 1)}>Reintentar</button>
  </div>;
  if (!song) return <p role="status" className="catalog-status">{duplicate ? "Cargando canción para duplicar…" : "Cargando canción para editar…"}</p>;
  const initialSong = duplicate ? {
    instrumento: song.instrumento,
    nombre: song.nombre,
    artista: song.artista,
    categoria: song.categoria,
    notas: song.notas,
    videoUrl: song.videoUrl,
    letra: song.letra,
    rasgueo: song.rasgueo,
    acordes: song.acordes,
    solos: song.solos,
    soloPiano: song.soloPiano,
    solosPiano: song.solosPiano,
    soloPianoPredeterminado: song.soloPianoPredeterminado,
    configuraciones: song.configuraciones,
  } : song;
  return <SongComposer key={`${song.id}-${duplicate}`} {...props} initialSong={initialSong} duplicateOf={duplicate ? songId : undefined} />;
}
