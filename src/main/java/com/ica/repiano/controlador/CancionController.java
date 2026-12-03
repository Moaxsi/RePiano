package com.ica.repiano.controlador;

import com.ica.repiano.modelo.Cancion;
import com.ica.repiano.modelo.Configuracion;
import com.ica.repiano.repositorio.CancionRepository;
import com.ica.repiano.repositorio.ConfiguracionRepository;
import java.util.Comparator;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/canciones")
public class CancionController {
    private final CancionRepository canciones;
    private final ConfiguracionRepository configuraciones;

    public CancionController(CancionRepository canciones, ConfiguracionRepository configuraciones) {
        this.canciones = canciones;
        this.configuraciones = configuraciones;
    }

    @GetMapping
    public List<Cancion> listar() {
        return canciones.findAll().stream()
                .sorted(Comparator.comparing(Cancion::getId))
                .toList();
    }

    @GetMapping("/{id}/configuraciones")
    public List<ConfiguracionVista> configuraciones(@PathVariable Long id) {
        if (!canciones.existsById(id)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Canción no encontrada");
        }
        return configuraciones.findByCancionIdOrderByIdAsc(id).stream()
                .map(ConfiguracionVista::desde).toList();
    }

    public record ConfiguracionVista(Long id, String nombre, Integer tempo, Integer transpose,
                                     Boolean layer, Boolean split, String notas) {
        static ConfiguracionVista desde(Configuracion configuracion) {
            return new ConfiguracionVista(configuracion.getId(), configuracion.getNombre(),
                    configuracion.getTempo(), configuracion.getTranspose(), configuracion.getLayer(),
                    configuracion.getSplit(), configuracion.getNotas());
        }
    }
}
