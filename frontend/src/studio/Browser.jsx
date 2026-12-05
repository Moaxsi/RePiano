import { useRef, useState } from "react";
import { fxNames, effectNames, voiceNames, voices } from "./session.js";
import { Icon, Tool } from "./Controls.jsx";
import { scanFiles } from "./files.js";

export default function Browser({
  doc,
  t,
  select,
  open,
  add,
  toggleFx,
  cloud,
  remoteProjects,
  loadRemote,
  notify,
  renderNative,
}) {
  const [tab, setTab] = useState("All"),
    [query, setQuery] = useState(""),
    [plugins, setPlugins] = useState(null),
    [busy, setBusy] = useState(false),
    [local, setLocal] = useState(false),
    [detail, setDetail] = useState("");
  const folder = useRef(null);
  const matches = (n) => n.toLowerCase().includes(query.toLowerCase());
  async function scan() {
    setBusy(true);
    setDetail("");
    try {
      if (!["localhost", "127.0.0.1", "[::1]"].includes(location.hostname))
        throw Error();
      const res = await fetch("/api/studio/plugins");
      if (!res.ok) throw Error();
      const data = await res.json();
      setLocal(true);
      setPlugins(data.plugins);
      setDetail(
        data.carpetas +
          " carpetas revisadas" +
          (data.omitidas ? ", " + data.omitidas + " omitidas" : ""),
      );
    } catch {
      setDetail("Elige una carpeta VST, VST3 o Components de este equipo.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <aside className="ds-browser">
      <div className="ds-caption">
        <Icon name="folder" />
        <strong>Biblioteca</strong>
        <div className="ds-fill" />
        <Icon name="layers" size={13} />
      </div>
      <div className="ds-tabs">
        {["All", "Project", "Plugins", "Sounds"].map((x) => (
          <button
            key={
              {
                All: "Todo",
                Project: "Proyecto",
                Sounds: "Sonidos",
                Plugins: "Plugins",
              }[x]
            }
            className={x === tab ? "selected" : ""}
            onClick={() => {
              setTab(x);
              if (x === "Project") cloud();
            }}
          >
            {
              {
                All: "Todo",
                Project: "Proyecto",
                Sounds: "Sonidos",
                Plugins: "Plugins",
              }[x]
            }
          </button>
        ))}
      </div>
      <div className="ds-tree">
        <label className="ds-search">
          <Icon name="search" size={13} />
          <input
            value={query}
            placeholder="Buscar en la biblioteca"
            aria-label="Buscar en la biblioteca"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {["All", "Project"].includes(tab) && (
          <>
            <details open={tab === "Project"}>
              <summary>
                <Icon name="file" />
                Proyecto actual
              </summary>
              {doc.tracks
                .filter((tr) => matches(tr.name))
                .map((tr) => (
                  <button
                    key={tr.id}
                    onClick={() => {
                      select(tr.id);
                      open("channel");
                    }}
                  >
                    <Icon name="note" size={13} />
                    {tr.name}
                  </button>
                ))}
            </details>
            <details
              onToggle={(e) => {
                if (e.currentTarget.open) cloud();
              }}
            >
              <summary>
                <Icon name="folder" />
                Proyectos guardados
              </summary>
              {remoteProjects === null ? (
                <p>Consulta tus proyectos en Supabase.</p>
              ) : !remoteProjects.length ? (
                <p>Sin proyectos guardados.</p>
              ) : (
                remoteProjects
                  .filter((r) => matches(r.nombre))
                  .map((r) => (
                    <button key={r.id} onClick={() => loadRemote(r.id)}>
                      {r.nombre}
                    </button>
                  ))
              )}
            </details>
          </>
        )}
        {["All", "Plugins"].includes(tab) && (
          <details open>
            <summary>
              <Icon name="plug" />
              Catálogo de efectos
            </summary>
            <details open>
              <summary>
                <Icon name="fx" />
                Efectos
              </summary>
              <details open>
                <summary>
                  <Icon name="sliders" />
                  Distorsión y dinámica
                </summary>
                {fxNames
                  .slice(0, 5)
                  .filter(matches)
                  .map((f) => (
                    <button
                      key={f}
                      className={
                        "ds-plugin" + (t.fx.includes(f) ? " enabled" : "")
                      }
                      aria-pressed={t.fx.includes(f)}
                      title={"Activar o quitar " + f + " en " + t.name}
                      onClick={() => toggleFx(f)}
                    >
                      <span>
                        <Icon name="fx" size={14} />
                        {effectNames[f] || f}
                      </span>
                    </button>
                  ))}
              </details>
              {fxNames
                .slice(5)
                .filter(matches)
                .map((f) => (
                  <button
                    key={f}
                    aria-pressed={t.fx.includes(f)}
                    onClick={() => toggleFx(f)}
                  >
                    <Icon name="fx" />
                    {effectNames[f] || f}
                  </button>
                ))}
            </details>
          </details>
        )}
        {["All", "Plugins"].includes(tab) && (
          <details open={tab === "Plugins"}>
            <summary>
              <Icon name="scan" />
              Plugins instalados
            </summary>
            <button disabled={busy} onClick={scan}>
              <Icon name="scan" />
              {busy ? "Buscando…" : "Detectar en este equipo"}
            </button>
            <button onClick={() => folder.current.click()}>
              <Icon name="folder" />
              Elegir carpeta
            </button>
            <input
              hidden
              ref={folder}
              type="file"
              webkitdirectory=""
              multiple
              onChange={(e) => {
                setLocal(false);
                setPlugins(scanFiles(e.target.files));
                setDetail("Carpeta seleccionada");
                e.target.value = "";
              }}
            />
            {detail && <p role="status">{detail}</p>}
            {plugins && (
              <>
                <p>{plugins.length} plugins detectados · Inventario local</p>
                {plugins
                  .filter((p) => matches(p.nombre))
                  .map((p) => (
                    <div className="ds-found" key={p.nombre + p.formato}>
                      <span>{p.nombre}</span>
                      <small>{p.formato}</small>
                      {local && ["AU", "VST3"].includes(p.formato) && (
                        <button
                          disabled={busy}
                          title={"Renderizar con " + p.nombre}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await renderNative(p);
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          Renderizar
                        </button>
                      )}
                    </div>
                  ))}
              </>
            )}
          </details>
        )}
        {["All", "Sounds"].includes(tab) && (
          <details open={tab === "Sounds"}>
            <summary>
              <Icon name="piano" />
              Instrumentos
            </summary>
            {voices.filter(matches).map((v) => (
              <button key={v} onClick={() => add(v)}>
                <Icon name="plus" size={12} />
                {voiceNames[v] || v}
              </button>
            ))}
          </details>
        )}
      </div>
    </aside>
  );
}
