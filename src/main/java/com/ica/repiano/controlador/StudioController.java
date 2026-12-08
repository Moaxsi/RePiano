package com.ica.repiano.controlador;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/studio/{coleccion:proyectos|presets}")
public class StudioController {
    private static final long PRESET_CACHE_TTL = Duration.ofSeconds(30).toNanos();
    private final Object presetCacheLock = new Object();
    private final Map<UUID, CachedPreset> presetCache = new LinkedHashMap<>(24, 0.75f, true);
    private List<Resumen> presetList;
    private long presetListAt;
    private long presetChanges;
    private final JdbcClient db;
    private final ObjectMapper json;
    public StudioController(JdbcClient db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    public record Resumen(UUID id, String nombre, long revision) {}
    public record Proyecto(String nombre, long revision, JsonNode documento) {}

    private record CachedPreset(Proyecto preset, long at) {}
    private record PresetCompleto(UUID id, Proyecto preset) {}

    @EventListener(ApplicationReadyEvent.class)
    public void precargarPresets() {
        Thread.ofVirtual().start(() -> {
            try {
                proyectos("presets");
                final long version;
                synchronized (presetCacheLock) { version = presetChanges; }
                var recent = db.sql("""
                    select id, nombre, revision, documento::text from studio_presets
                    order by actualizado desc limit 8
                    """).query((rs, row) -> new PresetCompleto(rs.getObject(1, UUID.class),
                    new Proyecto(rs.getString(2), rs.getLong(3), json.readTree(rs.getString(4))))).list();
                synchronized (presetCacheLock) {
                    if (presetChanges == version) recent.forEach(row -> cache(row.id(), row.preset()));
                }
            } catch (DataAccessException ignored) {
                // The first library request can retry if the database was unavailable at startup.
            }
        });
    }

    private void cache(UUID id, Proyecto preset) {
        presetCache.put(id, new CachedPreset(preset, System.nanoTime()));
        if (presetCache.size() > 16) presetCache.remove(presetCache.keySet().iterator().next());
    }

    private void invalidarPreset(UUID id) {
        Runnable invalidate = () -> {
            synchronized (presetCacheLock) {
                presetChanges++;
                presetList = null;
                presetCache.remove(id);
            }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCommit() { invalidate.run(); }
            });
        } else {
            invalidate.run();
        }
    }

    private static boolean fresh(long fetched) {
        return System.nanoTime() - fetched < PRESET_CACHE_TTL;
    }

    private String tabla(String coleccion) { return "presets".equals(coleccion) ? "studio_presets" : "studio_projects"; }

    @GetMapping
    public List<Resumen> proyectos(@PathVariable String coleccion) {
        if (!"presets".equals(coleccion) || TransactionSynchronizationManager.isActualTransactionActive())
            return listar(coleccion);
        final long version;
        synchronized (presetCacheLock) {
            if (presetList != null && fresh(presetListAt)) return presetList;
            version = presetChanges;
        }
        List<Resumen> rows = List.copyOf(listar(coleccion));
        synchronized (presetCacheLock) {
            if (presetChanges == version) {
                presetList = rows;
                presetListAt = System.nanoTime();
            }
        }
        return rows;
    }

    private List<Resumen> listar(String coleccion) {
        return db.sql("select id, nombre, revision from " + tabla(coleccion) + " order by actualizado desc")
            .query(Resumen.class).list();
    }

    @GetMapping("/{id}")
    public Proyecto abrir(@PathVariable String coleccion, @PathVariable UUID id) {
        if (!"presets".equals(coleccion) || TransactionSynchronizationManager.isActualTransactionActive())
            return leer(coleccion, id);
        final long version;
        synchronized (presetCacheLock) {
            var cached = presetCache.get(id);
            if (cached != null && fresh(cached.at())) return cached.preset();
            version = presetChanges;
        }
        Proyecto preset = leer(coleccion, id);
        synchronized (presetCacheLock) {
            if (presetChanges == version) cache(id, preset);
        }
        return preset;
    }

    private Proyecto leer(String coleccion, UUID id) {
        return db.sql("select nombre, revision, documento::text from " + tabla(coleccion) + " where id = ?")
            .param(id).query((rs, row) -> new Proyecto(rs.getString(1), rs.getLong(2), json.readTree(rs.getString(3))))
            .optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void eliminarPreset(@PathVariable String coleccion, @PathVariable UUID id,
                               @RequestParam long revision) {
        if (!"presets".equals(coleccion))
            throw new ResponseStatusException(HttpStatus.METHOD_NOT_ALLOWED);
        if (revision < 1)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        int deleted = db.sql("delete from studio_presets where id = ? and revision = ?")
            .param(id).param(revision).update();
        invalidarPreset(id);
        if (deleted == 0)
            throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    @PutMapping("/{id}")
    public Resumen guardar(@PathVariable String coleccion, @PathVariable UUID id, @RequestBody Proyecto proyecto) {
        if (proyecto.nombre() == null || proyecto.nombre().isBlank() || proyecto.nombre().length() > 120
                || proyecto.documento() == null || !proyecto.documento().isObject()
                || !proyecto.documento().path("presets".equals(coleccion) ? "zones" : "tracks").isArray() || proyecto.documento().path("version").asInt() != 1
                || proyecto.revision() < 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        String document = proyecto.documento().toString();
        int limit = "presets".equals(coleccion) ? 3_000_000 : 12_000_000;
        if (document.getBytes(StandardCharsets.UTF_8).length > limit)
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        String name = proyecto.nombre().strip();
        var query = proyecto.revision() == 0
            ? db.sql("insert into " + tabla(coleccion) + " (id, nombre, documento) values (?, ?, cast(? as jsonb)) on conflict do nothing returning revision")
                .param(id).param(name).param(document)
            : db.sql("update " + tabla(coleccion) + " set nombre=?, documento=cast(? as jsonb), revision=revision+1, actualizado=now() where id=? and revision=? returning revision")
                .param(name).param(document).param(id).param(proyecto.revision());
        var savedRevision = query.query(Long.class).optional();
        if ("presets".equals(coleccion)) invalidarPreset(id);
        long revision = savedRevision.orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
        return new Resumen(id, name, revision);
    }
}
