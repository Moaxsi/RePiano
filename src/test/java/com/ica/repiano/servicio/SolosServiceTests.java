package com.ica.repiano.servicio;

import com.ica.repiano.dto.CancionSolicitud;
import com.ica.repiano.modelo.*;
import com.ica.repiano.repositorio.CancionRepository;
import jakarta.persistence.EntityManager;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@Transactional
class SolosServiceTests {
    @Autowired SolosService solos;
    @Autowired RepertorioService repertorio;
    @Autowired CancionRepository canciones;
    @Autowired EntityManager em;

    private Cancion crear(String instrumento) {
        var config = new CancionSolicitud.ConfiguracionDatos("Principal", 2, null, null, null, null, null, 80,
                "Conservar", List.of(), List.of(), List.of());
        return repertorio.guardar(new CancionSolicitud("Persistencia QA", null, "covers", "No cambiar",
                List.of(config), null, "Letra original", List.of(), instrumento, null, List.of()));
    }
    private SoloPiano piano(String id, String nombre) {
        var links = List.of(new SoloPiano.Enlace("audio-1", "Referencia", "https://example.com/audio.mp3", 12000),
                new SoloPiano.Enlace("audio-2", "Otra versión", "https://youtu.be/35UTD2Sm4NU", 0));
        var settings = new SoloPiano.Ajustes(true, "https://example.com/audio.mp3", true, true, 12000, 4, links, "audio-1");
        return new SoloPiano(nombre, 10000, List.of(new SoloPiano.Nota(64, 2, 0, 3000, 90)), Map.of(), Map.of(), settings, id, List.of(3000, 7000));
    }
    @Test void pianoRoundTripsSolosWithEditorialSettingsWithoutTouchingSongSettings() {
        var song = crear("piano"); var other = crear("piano");
        var a = piano("intro", "Intro");
        var original = piano("outro", "Final");
        var b = new SoloPiano(original.nombre(), original.duracion(),
                List.of(new SoloPiano.Nota(64, 2, 0, 3000, 90, true, "#69b8ff")),
                Map.of(2, new SoloPiano.Estilo("Melodía", "#a68aff", null, true)),
                original.teclas(), original.ajustes(), original.id(), original.reemplazos());
        var saved = solos.guardar(song.getId(), new SolosService.Estado(song.getRevisionSolos(), "piano", List.of(), List.of(a,b), b.id()));
        em.flush(); em.clear();
        var loaded = repertorio.detalle(song.getId());
        assertEquals(List.of(a,b), loaded.cancion().getSolosPiano());
        assertEquals(b, loaded.cancion().getSoloPiano());
        assertEquals("outro", loaded.cancion().getSoloPianoPredeterminado());
        assertEquals(saved.revision(), loaded.cancion().getRevisionSolos());
        assertEquals("No cambiar", loaded.cancion().getNotas());
        assertEquals(2, loaded.configuraciones().getFirst().transpose());
        assertTrue(repertorio.detalle(other.getId()).cancion().getSolosPiano().isEmpty());
        var error = assertThrows(ResponseStatusException.class, () -> solos.guardar(song.getId(),
                new SolosService.Estado(saved.revision() - 1, "piano", List.of(), List.of(), null)));
        assertEquals(409, error.getStatusCode().value());
        assertEquals(List.of(a,b), canciones.findById(song.getId()).orElseThrow().getSolosPiano());
    }
    @Test void guitarAutosavesAndRejectsAnotherInstrumentOrMalformedCollection() {
        var song = crear("guitarra");
        var strings = java.util.stream.IntStream.range(0,6).mapToObj(i -> java.util.stream.IntStream.range(0,12)
                .mapToObj(j -> j == i ? 3 : null).toList()).toList();
        var score = new Solo("beyond", "beyond", strings);
        var saved = solos.guardar(song.getId(), new SolosService.Estado(song.getRevisionSolos(), "guitarra", List.of(score), List.of(), null));
        em.flush(); em.clear();
        assertEquals(List.of(score), repertorio.detalle(song.getId()).cancion().getSolos());
        assertThrows(RepertorioService.DatosInvalidos.class, () -> solos.guardar(song.getId(),
                new SolosService.Estado(saved.revision(), "piano", List.of(), List.of(piano("p", "Piano")), "p")));
        assertThrows(RepertorioService.DatosInvalidos.class, () -> solos.guardar(song.getId(),
                new SolosService.Estado(saved.revision(), "guitarra", null, List.of(), null)));
        assertEquals(List.of(score), canciones.findById(song.getId()).orElseThrow().getSolos());
    }
    @Test void deletingTheLastPianoSoloClearsBothTheCollectionAndLegacyDefault() {
        var song = crear("piano");
        var take = piano("intro", "Intro");
        var saved = solos.guardar(song.getId(), new SolosService.Estado(
                song.getRevisionSolos(), "piano", List.of(), List.of(take), take.id()));

        var deleted = solos.guardar(song.getId(), new SolosService.Estado(
                saved.revision(), "piano", List.of(), List.of(), null));
        em.clear();

        var loaded = repertorio.detalle(song.getId()).cancion();
        assertTrue(loaded.getSolosPiano().isEmpty());
        assertNull(loaded.getSoloPianoPredeterminado());
        assertNull(loaded.getSoloPiano());
        assertEquals(deleted.revision(), loaded.getRevisionSolos());
    }
    @Test void staleLegacyEmptyDraftCannotEraseAnExistingScore() {
        var song = crear("guitarra");
        var strings = java.util.stream.IntStream.range(0,6).mapToObj(i -> java.util.stream.IntStream.range(0,12)
                .mapToObj(j -> j == i ? 3 : null).toList()).toList();
        var score = new Solo("saved", "Guardado", strings);
        solos.guardar(song.getId(), new SolosService.Estado(song.getRevisionSolos(), "guitarra", List.of(score), List.of(), null));
        var error = assertThrows(ResponseStatusException.class, () -> repertorio.actualizar(song.getId(),
                new CancionSolicitud("Borrador vacío antiguo", null, "covers", null, List.of(), null, null, List.of(), "guitarra", null, List.of())));
        assertEquals(409, error.getStatusCode().value());
        assertEquals(List.of(score), canciones.findById(song.getId()).orElseThrow().getSolos());
    }
    @Test void invalidDefaultDuplicateIdentitiesAndUnsafeLinksAreRejected() {
        var song = crear("piano"); var a = piano("a", "Intro");
        for (var state : List.of(
                new SolosService.Estado(song.getRevisionSolos(), "piano", List.of(), List.of(a), "missing"),
                new SolosService.Estado(song.getRevisionSolos(), "piano", List.of(), List.of(a,a), "a"))) {
            assertThrows(RepertorioService.DatosInvalidos.class, () -> solos.guardar(song.getId(), state));
        }
        var unsafe = new SoloPiano.Ajustes(false, "", false, false, 0, 0,
                List.of(new SoloPiano.Enlace("bad", "Bad", "javascript:alert(1)", 0)), "bad");
        assertFalse(new SoloPiano("Bad", 100, List.of(), Map.of(), Map.of(), unsafe, "bad", List.of()).valido());
        assertFalse(new SoloPiano("Bad", null, List.of(), Map.of(), Map.of(), null, "bad", List.of(1)).valido());
    }
}
