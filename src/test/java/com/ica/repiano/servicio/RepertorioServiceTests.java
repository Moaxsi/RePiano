package com.ica.repiano.servicio;

import com.ica.repiano.dto.CancionSolicitud;
import com.ica.repiano.dto.CancionSolicitud.*;
import com.ica.repiano.repositorio.*;
import com.ica.repiano.modelo.Solo;
import jakarta.persistence.EntityManager;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@Transactional
class RepertorioServiceTests {
    @Autowired RepertorioService service;
    @Autowired CancionRepository canciones;
    @Autowired TonoRepository tonos;
    @Autowired FuncionPerillaRepository funciones;
    @Autowired EntityManager em;

    @Test void pianoPreservaNotasYAjustesDeAudioAlGuardarYRecargar() {
        var settings = new com.ica.repiano.modelo.SoloPiano.Ajustes(true, "https://example.com/song.mp3", true, true, 1200);
        var take = new com.ica.repiano.modelo.SoloPiano("Piano QA", 500,
            List.of(new com.ica.repiano.modelo.SoloPiano.Nota(60, 2, 100, 300, 90)),
            java.util.Map.of(2, new com.ica.repiano.modelo.SoloPiano.Estilo("Guitarra", "#ffc056", 25)), java.util.Map.of(), settings);
        var config = new ConfiguracionDatos("Principal", null, null, null, null, null, null, null, null, List.of(), List.of(), List.of());
        var saved = service.guardar(new CancionSolicitud("Piano QA", null, "covers", null, List.of(config),
            null, "", List.of(), "piano", null, List.of(), take));
        em.flush(); em.clear();
        var loaded = service.detalle(saved.getId()).cancion().getSoloPiano();
        assertEquals(settings, loaded.ajustes());
        assertEquals(take.notas(), loaded.notas());
        assertEquals(take.canales(), loaded.canales());
    }

    private Solo solo(String nombre, Integer traste) {
        return new Solo(nombre, nombre, java.util.stream.IntStream.range(0, 6)
                .mapToObj(i -> java.util.stream.IntStream.range(0, 12).mapToObj(j -> j == i ? traste : null).toList()).toList());
    }

    @Test void solosSeGuardanEditanYEliminanConLaCancion() {
        var base = solo("solo", 0);
        var first = new Solo(base.id(), base.nombre(), base.cuerdas(), 5);
        var second = solo("solo2", 24);
        var saved = service.guardar(new CancionSolicitud("Solo QA", null, "covers", null, List.of(),
                null, "[D]Verso\n[solo]\n[solo2]", List.of(), "guitarra", "DU", List.of(first, second)));
        em.flush(); em.clear();
        assertEquals(List.of(first, second), service.detalle(saved.getId()).cancion().getSolos());
        service.actualizar(saved.getId(), new CancionSolicitud("Solo QA", null, "covers", null, List.of(),
                null, "[solo]", List.of(), "guitarra", "DU"));
        em.flush(); em.clear();
        assertEquals(List.of(first, second), service.detalle(saved.getId()).cancion().getSolos());
        var edited = solo("Puente", 12);
        service.actualizar(saved.getId(), new CancionSolicitud("Solo QA", null, "covers", null, List.of(),
                null, "[Puente]", List.of(), "guitarra", "DU", List.of(edited), null, null, null,
                canciones.findById(saved.getId()).orElseThrow().getRevisionSolos()));
        em.flush(); em.clear();
        assertEquals(List.of(edited), service.detalle(saved.getId()).cancion().getSolos());
        service.actualizar(saved.getId(), new CancionSolicitud("Solo QA", null, "covers", null, List.of(),
                null, "[D]Verso", List.of(), "guitarra", "DU", List.of(), null, null, null,
                canciones.findById(saved.getId()).orElseThrow().getRevisionSolos()));
        em.flush(); em.clear();
        assertTrue(service.detalle(saved.getId()).cancion().getSolos().isEmpty());
    }

    @Test void conservaTempoContinuacionYVibratoAlGuardarYEditar() {
        var strings = java.util.stream.IntStream.range(0, 6).mapToObj(i ->
                java.util.stream.IntStream.range(0, 24).mapToObj(j -> j == 23 ? Integer.valueOf(-1) : (j == i || j == 12 + i ? Integer.valueOf(7) : null)).toList()).toList();
        var score = new Solo("beyond", "beyond", strings, 3, 44, 4,
                List.of(4, 2, 3, 3, 3, 3, 3, 3), List.of(new Solo.Vibrato(2, 5), new Solo.Vibrato(12, 14)), List.of(1), List.of(7, 12), List.of(75, 40), 8);
        var saved = service.guardar(new CancionSolicitud("Partitura QA", null, "covers", null, List.of(),
                null, "[beyond]", List.of(), "guitarra", null, List.of(score)));
        em.flush(); em.clear();
        assertEquals(List.of(score), service.detalle(saved.getId()).cancion().getSolos());
        service.actualizar(saved.getId(), new CancionSolicitud("Partitura editada QA", null, "covers", null, List.of(),
                null, "[beyond]\n[beyond]", List.of(), "guitarra", null, List.of(score)));
        em.flush(); em.clear();
        assertEquals(List.of(score), service.detalle(saved.getId()).cancion().getSolos());
        for (var invalid : List.of(
                new Solo("a", "a", strings, 0, 29, 4, score.divisiones(), null),
                new Solo("a", "a", strings, 0, 80, 4, List.of(3, 3, 3, 3), null),
                new Solo("a", "a", strings, 0, 80, 4, score.divisiones(), List.of(new Solo.Vibrato(0, 24))))) {
            assertFalse(invalid.partituraValida());
        }
    }

    @Test void rechazaSolosAmbiguosTrastesFueraDeRangoYCuerdasInvalidas() {
        long before = canciones.count();
        for (var solos : List.of(List.of(solo("solo", 25)), List.of(solo("solo", -2)),
                List.of(solo("solo", 1), solo(" SOLO ", 2)), List.of(solo("[solo]", 1)),
                List.of(new Solo("solo", "solo", List.of(List.of(1)))),
                java.util.stream.IntStream.range(0, 33).mapToObj(i -> solo("solo" + i, 1)).toList())) {
            var error = assertThrows(RepertorioService.DatosInvalidos.class, () -> service.guardar(
                    new CancionSolicitud("Solo inválido", null, "covers", null, List.of(), null, null,
                            List.of(), "guitarra", null, solos)));
            assertTrue(error.getCampos().containsKey("solos"));
        }
        assertEquals(before, canciones.count());
    }

    private ConfiguracionDatos configuracion(int transpose, int tono, long funcion) {
        return new ConfiguracionDatos("Introducción", transpose, 1, true, false, "F#3", false, 86, "Entrada suave",
            List.of(new ParteDatos("UPPER1", tono, -1, 9, 96, "Melodía"), new ParteDatos("UPPER2", null, null, null, null, null)),
            List.of(new KnobDatos("K1", funcion, 42, true, false, null, 1, false, "Anterior"),
                    new KnobDatos("K1", funcion, 64, true, false, null, 2, true, "Actual")),
            List.of(new ParametroDatos("Reverb", "Hall", "Global", "Final largo")));
    }
    @Test void rasgueoSeGuardaEditaYEliminaSinAlterarLaLetra() {
        var saved = service.guardar(new CancionSolicitud("Rasgueo QA", null, "covers", null,
                List.of(), null, "[D]Mi canción", List.of(), "guitarra", " ddudud | ddu "));
        em.flush(); em.clear();
        assertEquals("DDUDUD | DDU", service.detalle(saved.getId()).cancion().getRasgueo());
        service.actualizar(saved.getId(), new CancionSolicitud("Rasgueo QA", null, "covers", null,
                List.of(), null, "[D]Mi canción", List.of(), "guitarra", "DU-DU"));
        em.flush(); em.clear();
        assertEquals("DU-DU", service.detalle(saved.getId()).cancion().getRasgueo());
        service.actualizar(saved.getId(), new CancionSolicitud("Rasgueo QA", null, "covers", null,
                List.of(), null, "[D]Mi canción", List.of(), "guitarra", ""));
        em.flush(); em.clear();
        assertNull(service.detalle(saved.getId()).cancion().getRasgueo());
        assertEquals("[D]Mi canción", service.detalle(saved.getId()).cancion().getLetra());
    }

    @Test void rechazaRasgueoInvalidoSinCrearCanciones() {
        long before = canciones.count();
        for (String pattern : List.of("D".repeat(121), "DDXU", "<script>")) {
            var error = assertThrows(RepertorioService.DatosInvalidos.class, () -> service.guardar(
                    new CancionSolicitud("Rasgueo inválido", null, "covers", null,
                            List.of(), null, null, List.of(), "guitarra", pattern)));
            assertTrue(error.getCampos().containsKey("rasgueo"));
        }
        assertEquals(before, canciones.count());
    }
    @Test void guardaYRecuperaTodasLasRelacionesYValoresDesconocidos() {
        int tono = tonos.findAll().getFirst().getNumero();
        long funcion = funciones.findAll().getFirst().getId();
        var config = configuracion(-2, tono, funcion);
        var segunda = new ConfiguracionDatos("Coro", 0, null, null, null, null, null, null, null, List.of(), List.of(), List.of());
        var saved = service.guardar(new CancionSolicitud("QA transacción", "Prueba", "propias", "Nota canción", List.of(config, segunda)));
        em.flush(); em.clear();
        var detail = service.detalle(saved.getId());
        assertEquals("propias", detail.cancion().getCategoria());
        assertEquals("Nota canción", detail.cancion().getNotas());
        assertEquals(List.of(config, segunda), detail.configuraciones());
    }
    @Test void rechazaUnaConfiguracionInvalidaSinGuardarLaCancion() {
        long before = canciones.count();
        var config = configuracion(13, 999999, funciones.findAll().getFirst().getId());
        var ex = assertThrows(RepertorioService.DatosInvalidos.class, () -> service.guardar(new CancionSolicitud("No guardar", "QA", "covers", null, List.of(config))));
        assertTrue(ex.getCampos().containsKey("configuraciones.0.transpose"));
        assertTrue(ex.getCampos().containsKey("configuraciones.0.partes.0.tonoNumero"));
        assertEquals(before, canciones.count());
    }
    @Test void exigeNombreCategoriaYConfiguracion() {
        var ex = assertThrows(RepertorioService.DatosInvalidos.class, () -> service.guardar(new CancionSolicitud(" ", null, "otra", null, List.of())));
        assertEquals(3, ex.getCampos().size());
    }
    @Test void impideDosAsignacionesActualesDeLaMismaPerilla() {
        long f = funciones.findAll().getFirst().getId();
        var k = new KnobDatos("K2", f, 42, null, null, null, 1, true, null);
        var c = new ConfiguracionDatos("Principal", null, null, null, null, null, null, null, null, List.of(), List.of(k, k), List.of());
        var ex = assertThrows(RepertorioService.DatosInvalidos.class, () -> service.guardar(new CancionSolicitud("QA", null, "covers", null, List.of(c))));
        assertTrue(ex.getCampos().containsKey("configuraciones.0.knobs.1.asignacionActual"));
    }

    @Test void editarConservaIdYReemplazaRelacionesConOctavasIndependientes() {
        int tono = tonos.findAll().getFirst().getNumero();
        long funcion = funciones.findAll().getFirst().getId();
        var saved = service.guardar(new CancionSolicitud("Antes", "QA", "covers", null,
                List.of(configuracion(-2, tono, funcion), configuracion(0, tono, funcion))));
        em.flush(); em.clear();
        long cantidad = canciones.count();
        var nueva = new ConfiguracionDatos("Principal editada", 0, -1, true, true, "G#4", false, 120, "Cambio",
                List.of(new ParteDatos("UPPER1", tono, 1, 0, 90, null),
                        new ParteDatos("UPPER2", tono, -2, 5, 80, null),
                        new ParteDatos("LOWER", tono, -3, 9, 70, null)), List.of(), List.of());
        var updated = service.actualizar(saved.getId(), new CancionSolicitud("Después", "Editado", "propias", "Notas", List.of(nueva)));
        em.flush(); em.clear();
        assertEquals(saved.getId(), updated.getId());
        assertEquals(cantidad, canciones.count());
        var detail = service.detalle(saved.getId());
        assertEquals("Después", detail.cancion().getNombre());
        assertEquals("propias", detail.cancion().getCategoria());
        assertEquals(List.of(nueva), detail.configuraciones());
    }

    @Test void edicionInvalidaConservaLosDatosAnteriores() {
        var config = configuracion(-2, tonos.findAll().getFirst().getNumero(), funciones.findAll().getFirst().getId());
        var saved = service.guardar(new CancionSolicitud("Conservar", null, "covers", null, List.of(config)));
        em.flush(); em.clear();
        assertThrows(RepertorioService.DatosInvalidos.class, () -> service.actualizar(saved.getId(),
                new CancionSolicitud(" ", null, "covers", null, List.of())));
        em.flush(); em.clear();
        assertEquals("Conservar", service.detalle(saved.getId()).cancion().getNombre());
        assertEquals(List.of(config), service.detalle(saved.getId()).configuraciones());
    }

    @Test void editarCancionInexistenteDevuelve404() {
        var error = assertThrows(ResponseStatusException.class, () -> service.actualizar(-1L,
                new CancionSolicitud("No existe", null, "covers", null, List.of())));
        assertEquals(404, error.getStatusCode().value());
    }

    @Test void rechazaSustainFueraDelRangoSinCrearCanciones() {
        long cantidad = canciones.count();
        for (int sustain : List.of(-1, 10)) {
            var config = new ConfiguracionDatos("Principal", null, null, null, null, null, null, null, null,
                    List.of(new ParteDatos("LOWER", null, null, sustain, null, null)), List.of(), List.of());
            var error = assertThrows(RepertorioService.DatosInvalidos.class, () -> service.guardar(
                    new CancionSolicitud("Sustain inválido", null, "covers", null, List.of(config))));
            assertTrue(error.getCampos().containsKey("configuraciones.0.partes.0.sustain"));
        }
        assertEquals(cantidad, canciones.count());
    }
    @Test void guardaEditaYEliminaVideoYLetra() {
        var config = new ConfiguracionDatos("Principal", null, null, null, null, null, null, null, null, List.of(), List.of(), List.of());
        var saved = service.guardar(new CancionSolicitud("QA material", null, "covers", null,
                List.of(config), "https://youtu.be/M7lc1UVf-VE", "Verso uno\n\nEstribillo áéí"));
        em.flush(); em.clear();
        var detail = service.detalle(saved.getId());
        assertEquals("https://youtu.be/M7lc1UVf-VE", detail.cancion().getVideoUrl());
        assertEquals("Verso uno\n\nEstribillo áéí", detail.cancion().getLetra());
        service.actualizar(saved.getId(), new CancionSolicitud("QA material", null, "covers", null,
                List.of(config), "https://drive.google.com/file/d/example_file/view", "Nueva letra"));
        em.flush(); em.clear();
        assertEquals("Nueva letra", service.detalle(saved.getId()).cancion().getLetra());
        service.actualizar(saved.getId(), new CancionSolicitud("QA material", null, "covers", null,
                List.of(config), " ", " "));
        em.flush(); em.clear();
        assertNull(service.detalle(saved.getId()).cancion().getVideoUrl());
        assertNull(service.detalle(saved.getId()).cancion().getLetra());
    }

    @Test void guardaEditaYRecuperaVariosEnlacesEnOrden() {
        var config = new ConfiguracionDatos("Principal", null, null, null, null, null, null, null, null, List.of(), List.of(), List.of());
        String youtube = "https://youtu.be/M7lc1UVf-VE";
        String drive = "https://drive.google.com/file/d/example/view?resourcekey=abc";
        String sound = "https://soundcloud.com/artist/song/s-secret?si=abc";
        var saved = service.guardar(new CancionSolicitud("QA varios enlaces", null, "covers", null,
                List.of(config), " " + youtube + "\r\n\n" + drive + "\n" + sound + " ", "Letra"));
        Long id = saved.getId();
        em.flush(); em.clear();
        assertEquals(youtube + "\n" + drive + "\n" + sound, service.detalle(id).cancion().getVideoUrl());
        service.actualizar(id, new CancionSolicitud("QA varios enlaces", null, "covers", null,
                List.of(config), drive + "\n" + youtube, "Letra"));
        em.flush(); em.clear();
        assertEquals(drive + "\n" + youtube, service.detalle(id).cancion().getVideoUrl());
        assertEquals("Letra", service.detalle(id).cancion().getLetra());
    }

    @Test void rechazaEnlacesAjenosYLetraDemasiadoLarga() {
        var config = new ConfiguracionDatos("Principal", null, null, null, null, null, null, null, null, List.of(), List.of(), List.of());
        var ex = assertThrows(RepertorioService.DatosInvalidos.class, () -> service.guardar(
                new CancionSolicitud("QA inválida", null, "covers", null, List.of(config),
                        "https://youtube.com.evil.test/watch?v=M7lc1UVf-VE", "a".repeat(50001))));
        assertTrue(ex.getCampos().containsKey("videoUrl"));
        assertTrue(ex.getCampos().containsKey("letra"));
    }

    @Test void guardaYEditaEnlacesMusicalesSinPerderLaLetra() {
        var config = new ConfiguracionDatos("Principal", null, null, null, null, null, null, null, null, List.of(), List.of(), List.of());
        var saved = service.guardar(new CancionSolicitud("QA audio", null, "covers", null, List.of(config),
                "https://on.soundcloud.com/NMdW5HVohpSpe6cThm", "Letra de referencia"));
        for (String link : List.of("https://on.soundcloud.com/NMdW5HVohpSpe6cThm",
                "https://open.spotify.com/track/0Lr4kGOYn9l83EjuK6cZFQ",
                "https://music.apple.com/pe/album/example/123456?i=789")) {
            service.actualizar(saved.getId(), new CancionSolicitud("QA audio", null, "covers", null, List.of(config), link, "Letra de referencia"));
            em.flush(); em.clear();
            var detail = service.detalle(saved.getId()).cancion();
            assertEquals(link, detail.getVideoUrl());
            assertEquals("Letra de referencia", detail.getLetra());
        }
    }
    @Test void conservaTeclasExactasDeAcordesYPermiteQuitarlos() {
        var config = new ConfiguracionDatos("Principal", null, null, null, null, null, null, null, null, List.of(), List.of(), List.of());
        var acorde = new com.ica.repiano.modelo.Acorde("C7", List.of(52,55,58,60));
        var saved = service.guardar(new CancionSolicitud("QA acordes", null, "covers", null, List.of(config), null, null, List.of(acorde)));
        em.flush(); em.clear();
        assertEquals(List.of(acorde), service.detalle(saved.getId()).cancion().getAcordes());
        service.actualizar(saved.getId(), new CancionSolicitud("QA acordes", null, "covers", null, List.of(config), null, null, List.of()));
        em.flush(); em.clear();
        assertTrue(service.detalle(saved.getId()).cancion().getAcordes().isEmpty());
        var bad = new com.ica.repiano.modelo.Acorde("C", List.of(200));
        assertThrows(RepertorioService.DatosInvalidos.class, () -> service.guardar(new CancionSolicitud("Inválido", null, "covers", null, List.of(config), null, null, List.of(bad))));
    }
    @Test void conservaDigitacionCapotrasteYUnisonosDeGuitarraAlEditar() {
        var fa = new com.ica.repiano.modelo.Acorde("F", List.of(41,48,53,57,60,65), List.of(1,3,3,2,1,1), 0);
        var saved = service.guardar(new CancionSolicitud("Mástil QA", null, "covers", null,
                List.of(), null, null, List.of(fa), "guitarra"));
        em.flush(); em.clear();
        assertEquals(List.of(fa), service.detalle(saved.getId()).cancion().getAcordes());
        var capo = new com.ica.repiano.modelo.Acorde("C", List.of(48,55,60,64,67), List.of(-1,0,2,2,2,0), 3);
        var unisono = new com.ica.repiano.modelo.Acorde("Unísono", List.of(64,64,64), List.of(-1,-1,-1,9,5,0), 0);
        service.actualizar(saved.getId(), new CancionSolicitud("Mástil editado", null, "covers", null,
                List.of(), null, null, List.of(capo, unisono), "guitarra"));
        em.flush(); em.clear();
        assertEquals(List.of(capo, unisono), service.detalle(saved.getId()).cancion().getAcordes());
        service.actualizar(saved.getId(), new CancionSolicitud("Mástil vacío", null, "covers", null,
                List.of(), null, null, List.of(), "guitarra"));
        em.flush(); em.clear();
        assertTrue(service.detalle(saved.getId()).cancion().getAcordes().isEmpty());
    }

    @Test void rechazaDigitacionesCapotrasteYNotasIncoherentes() {
        var invalidos = List.of(
            new com.ica.repiano.modelo.Acorde("E", List.of(40), List.of(0,2), 0),
            new com.ica.repiano.modelo.Acorde("E", List.of(40), List.of(0,-1,-1,-1,-1,-1), 13),
            new com.ica.repiano.modelo.Acorde("E", List.of(40), List.of(-2,-1,-1,-1,-1,-1), 0),
            new com.ica.repiano.modelo.Acorde("E", List.of(65), List.of(24,-1,-1,-1,-1,-1), 1),
            new com.ica.repiano.modelo.Acorde("E", List.of(41), List.of(0,-1,-1,-1,-1,-1), 0),
            new com.ica.repiano.modelo.Acorde("E", List.of(40), List.of(0,-1,-1,-1,-1,-1), null)
        );
        long cantidad = canciones.count();
        for (var acorde : invalidos) assertThrows(RepertorioService.DatosInvalidos.class, () -> service.guardar(
            new CancionSolicitud("Inválida QA", null, "covers", null, List.of(), null, null, List.of(acorde), "guitarra")));
        assertEquals(cantidad, canciones.count());
    }

    @Test void guitarraGuardaLetraYNotasSinConfiguracionesYConservaInstrumento() {
        var saved = service.guardar(new CancionSolicitud("Guitarra QA", "Prueba", "covers", "Afinación estándar",
                List.of(), null, "[Am]Mi canción", List.of(), "guitarra"));
        em.flush(); em.clear();
        var detail = service.detalle(saved.getId());
        assertEquals("guitarra", detail.cancion().getInstrumento());
        assertEquals("[Am]Mi canción", detail.cancion().getLetra());
        assertTrue(detail.configuraciones().isEmpty());
        service.actualizar(saved.getId(), new CancionSolicitud("Guitarra editada", "Prueba", "propias", "Capo 2",
                List.of(), null, "[D]Nueva letra", List.of(), "guitarra"));
        em.flush(); em.clear();
        assertEquals("Capo 2", service.detalle(saved.getId()).cancion().getNotas());
        assertEquals("propias", service.detalle(saved.getId()).cancion().getCategoria());
    }

    @Test void conservaPianoPorDefectoYRechazaCambiarSuInstrumento() {
        var config = new ConfiguracionDatos("Principal", null, null, null, null, null, null, null, null, List.of(), List.of(), List.of());
        var saved = service.guardar(new CancionSolicitud("Piano QA", null, "covers", null, List.of(config)));
        assertEquals("piano", saved.getInstrumento());
        assertThrows(RepertorioService.DatosInvalidos.class, () -> service.actualizar(saved.getId(),
                new CancionSolicitud("No cambiar", null, "covers", null, List.of(), null, null, List.of(), "guitarra")));
        em.flush(); em.clear();
        assertEquals("piano", service.detalle(saved.getId()).cancion().getInstrumento());
        assertEquals(List.of(config), service.detalle(saved.getId()).configuraciones());
    }

    @Test void rechazaInstrumentoDesconocidoYConfiguracionDeTecladoEnGuitarra() {
        var config = new ConfiguracionDatos("Principal", null, null, null, null, null, null, null, null, List.of(), List.of(), List.of());
        assertThrows(RepertorioService.DatosInvalidos.class, () -> service.guardar(
                new CancionSolicitud("QA", null, "covers", null, List.of(config), null, null, List.of(), "otro")));
        assertThrows(RepertorioService.DatosInvalidos.class, () -> service.guardar(
                new CancionSolicitud("QA", null, "covers", null, List.of(configuracion(0, 1, 1)), null, null, List.of(), "guitarra")));
    }

    @Test void guardaYRecuperaEfectosDeGuitarra() {
        var config = new ConfiguracionDatos("Amplificador", null, null, null, null, null, null, null, null,
            List.of(), List.of(), List.of(new ParametroDatos("Reverb", "4.5", "Guitarra", null), new ParametroDatos("Gain", "7.2", "Guitarra", null)));
        var saved = service.guardar(new CancionSolicitud("Efectos QA", null, "covers", null, List.of(config), null, null, List.of(), "guitarra"));
        em.flush(); em.clear();
        assertEquals(List.of(config), service.detalle(saved.getId()).configuraciones());
    }

}
