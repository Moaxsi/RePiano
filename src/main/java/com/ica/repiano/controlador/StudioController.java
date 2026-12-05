package com.ica.repiano.controlador;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/studio/{coleccion:proyectos|presets}")
public class StudioController {
    private final JdbcClient db;
    private final ObjectMapper json;
    public StudioController(JdbcClient db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    public record Resumen(UUID id, String nombre, long revision) {}
    public record Proyecto(String nombre, long revision, JsonNode documento) {}

    private String tabla(String coleccion) { return "presets".equals(coleccion) ? "studio_presets" : "studio_projects"; }

    @GetMapping
    public List<Resumen> proyectos(@PathVariable String coleccion) {
        return db.sql("select id, nombre, revision from " + tabla(coleccion) + " order by actualizado desc")
            .query(Resumen.class).list();
    }

    @GetMapping("/{id}")
    public Proyecto abrir(@PathVariable String coleccion, @PathVariable UUID id) {
        return db.sql("select nombre, revision, documento::text from " + tabla(coleccion) + " where id = ?")
            .param(id).query((rs, row) -> new Proyecto(rs.getString(1), rs.getLong(2), json.readTree(rs.getString(3))))
            .optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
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
        long revision = query.query(Long.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
        return new Resumen(id, name, revision);
    }
}
