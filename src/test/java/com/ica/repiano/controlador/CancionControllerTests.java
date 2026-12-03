package com.ica.repiano.controlador;

import com.ica.repiano.modelo.Cancion;
import com.ica.repiano.modelo.Configuracion;
import com.ica.repiano.repositorio.CancionRepository;
import com.ica.repiano.repositorio.ConfiguracionRepository;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class CancionControllerTests {
    private final CancionRepository canciones = mock(CancionRepository.class);
    private final ConfiguracionRepository configuraciones = mock(ConfiguracionRepository.class);
    private final CancionController controller = new CancionController(canciones, configuraciones);

    @Test
    void listaCancionesEnOrdenDeRegistroAunqueLosNombresTenganOtroOrden() {
        Cancion segunda = new Cancion(); segunda.setId(2L); segunda.setNombre("Auto Rojo");
        Cancion primera = new Cancion(); primera.setId(1L); primera.setNombre("Californication");
        when(canciones.findAll()).thenReturn(List.of(segunda, primera));
        assertEquals(List.of(primera, segunda), controller.listar());
        verify(canciones).findAll();
        verifyNoMoreInteractions(canciones);
    }

    @Test
    void bibliotecaVaciaNoInventaCanciones() {
        when(canciones.findAll()).thenReturn(List.of());
        assertTrue(controller.listar().isEmpty());
    }

    @Test
    void cancionInexistenteDevuelve404SinConsultarConfiguraciones() {
        when(canciones.existsById(9L)).thenReturn(false);
        ResponseStatusException error = assertThrows(ResponseStatusException.class, () -> controller.configuraciones(9L));
        assertEquals(404, error.getStatusCode().value());
        verifyNoInteractions(configuraciones);
    }

    @Test
    void configuracionesConservanValoresDesconocidos() {
        when(canciones.existsById(1L)).thenReturn(true);
        Configuracion configuracion = new Configuracion();
        configuracion.setId(3L); configuracion.setNombre("Introducción"); configuracion.setTranspose(-2);
        when(configuraciones.findByCancionIdOrderByIdAsc(1L)).thenReturn(List.of(configuracion));
        var resultado = controller.configuraciones(1L).getFirst();
        assertEquals("Introducción", resultado.nombre());
        assertEquals(-2, resultado.transpose());
        assertNull(resultado.tempo()); assertNull(resultado.layer());
    }
}
