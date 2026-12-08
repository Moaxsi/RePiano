package com.ica.repiano.controlador;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@Transactional
class StudioControllerTests {
    @Autowired StudioController studio;
    @Autowired ObjectMapper json;

    @Test
    void losPresetsGuardanElEstadoDelInstrumentoSeparadoDelArreglo() {
        var id = UUID.randomUUID();
        var document = json.readTree("{\"version\":1,\"zones\":[{\"plugin\":\"Sintetizador\",\"state\":\"ajustes\",\"low\":48,\"high\":72}]}");
        var first = new StudioController.Proyecto("Ensayo", 0, document);
        assertEquals(1, studio.guardar("presets", id, first).revision());
        assertEquals(document, studio.abrir("presets", id).documento());
        assertThrows(ResponseStatusException.class, () -> studio.abrir("proyectos", id));
        assertEquals(409, assertThrows(ResponseStatusException.class, () -> studio.guardar("presets", id, first)).getStatusCode().value());
    }

    @Test
    void eliminaSoloElPresetQueCoincideConLaRevision() {
        var id = UUID.randomUUID();
        var document = json.readTree("{\"version\":1,\"zones\":[]}");
        studio.guardar("presets", id, new StudioController.Proyecto("Ensayo", 0, document));
        studio.guardar("presets", id, new StudioController.Proyecto("Toma nueva", 1, document));

        var stale = assertThrows(ResponseStatusException.class, () -> studio.eliminarPreset("presets", id, 1));
        assertEquals(409, stale.getStatusCode().value());
        studio.eliminarPreset("presets", id, 2);
        var missing = assertThrows(ResponseStatusException.class, () -> studio.abrir("presets", id));
        assertEquals(404, missing.getStatusCode().value());
    }

    @Test
    void abreElDocumentoYConservaLaVersionSiDosSesionesGuardanALaVez() {
        var id = UUID.randomUUID();
        var document = json.readTree("{\"version\":1,\"tracks\":[{\"name\":\"Bajo\"}]}");
        var first = new StudioController.Proyecto("Sesión de prueba", 0, document);
        assertEquals(1, studio.guardar("proyectos", id, first).revision());
        assertEquals(document, studio.abrir("proyectos", id).documento());
        assertTrue(studio.proyectos("proyectos").stream().anyMatch(p -> p.id().equals(id)));
        var update = new StudioController.Proyecto("Toma dos", 1, document);
        assertEquals(2, studio.guardar("proyectos", id, update).revision());
        for (var stale : new StudioController.Proyecto[]{first, update}) {
            var conflict = assertThrows(ResponseStatusException.class, () -> studio.guardar("proyectos", id, stale));
            assertEquals(409, conflict.getStatusCode().value());
        }
        assertEquals("Toma dos", studio.abrir("proyectos", id).nombre());
    }
}
