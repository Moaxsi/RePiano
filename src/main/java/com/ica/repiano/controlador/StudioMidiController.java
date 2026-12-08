package com.ica.repiano.controlador;

import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/studio/atajos-midi")
public class StudioMidiController {
    private static final Set<String> BUTTONS = Set.of("TONE", "RHYTHM", "REGISTRATION", "TEMPO");
    private final JdbcClient db;
    private final ObjectMapper json;

    public StudioMidiController(JdbcClient db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    @GetMapping
    public JsonNode abrir() {
        return db.sql("select documento::text from studio_midi_settings where id")
            .query(String.class).optional().map(json::readTree).orElseGet(json::createObjectNode);
    }

    @PatchMapping
    public JsonNode guardar(@RequestBody JsonNode changes,
                            @RequestParam(defaultValue = "false") boolean importar) {
        if (!changes.isObject() || changes.toString().length() > 8192)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        for (var field : changes.properties()) {
            if (!BUTTONS.contains(field.getKey()) || !validShortcut(field.getValue()))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (changes.isEmpty()) return abrir();
        // Import old browser settings only where the database has no record yet.
        String merge = importar ? "excluded.documento || studio_midi_settings.documento"
            : "studio_midi_settings.documento || excluded.documento";
        return db.sql("""
                insert into studio_midi_settings (documento) values (cast(? as jsonb))
                on conflict (id) do update set documento =
                """ + merge + " returning documento::text")
            .param(changes.toString()).query(String.class).optional().map(json::readTree).orElseThrow();
    }

    private static boolean validShortcut(JsonNode entry) {
        if (!entry.isObject() || !entry.path("target").isString()) return false;
        String target = entry.path("target").asString();
        if (!target.isEmpty()) {
            try {
                if (!UUID.fromString(target).toString().equals(target)) return false;
            } catch (IllegalArgumentException error) {
                return false;
            }
        }
        JsonNode binding = entry.path("binding");
        if (binding.isMissingNode() || binding.isNull()) return true;
        if (!binding.isObject() || !binding.path("source").isString()
                || binding.path("source").asString().length() > 256 || !binding.path("number").isIntegralNumber())
            return false;
        String type = binding.path("type").asString("");
        if ("transport".equals(type)) {
            return inRange(binding.path("number"), 250, 250) || inRange(binding.path("number"), 252, 252);
        }
        if (!inRange(binding.path("channel"), 0, 15) || !inRange(binding.path("number"), 0, 127))
            return false;
        return switch (type) {
            case "cc" -> inRange(binding.path("value"), 0, 127);
            case "pc" -> binding.path("bank").asString("").matches("[0-9]{1,3}/[0-9]{1,3}");
            case "note" -> true;
            default -> false;
        };
    }

    private static boolean inRange(JsonNode value, int min, int max) {
        return value.isIntegralNumber() && value.canConvertToInt() && value.asInt() >= min && value.asInt() <= max;
    }
}
