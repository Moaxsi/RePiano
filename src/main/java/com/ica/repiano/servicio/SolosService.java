package com.ica.repiano.servicio;

import com.ica.repiano.modelo.*;
import com.ica.repiano.repositorio.CancionRepository;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class SolosService {
    private final CancionRepository canciones;
    public SolosService(CancionRepository canciones) { this.canciones = canciones; }
    public record Estado(Long revision, String instrumento, List<Solo> solos, List<SoloPiano> solosPiano,
                         String soloPianoPredeterminado) {}

    @Transactional
    public Estado guardar(Long id, Estado estado) {
        Cancion cancion = canciones.bloquear(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canción no encontrada"));
        if (estado.revision() == null || estado.revision() != cancion.getRevisionSolos())
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Otra pestaña cambió estos solos. Tu copia local se conserva. Vuelve a abrir la canción para comparar las versiones.");
        var errores = new LinkedHashMap<String, String>();
        if (!cancion.getInstrumento().equals(estado.instrumento())) errores.put("instrumento", "Estos solos pertenecen a otro instrumento.");
        if (estado.solos() == null || estado.solosPiano() == null) errores.put("solos", "Envía la colección completa de solos de esta canción.");
        RepertorioService.validarSolos(errores, cancion.getInstrumento(), estado.solos(), null, estado.solosPiano(), estado.soloPianoPredeterminado());
        if (!errores.isEmpty()) throw new RepertorioService.DatosInvalidos(errores);
        cancion.setSolos(List.copyOf(estado.solos()));
        cancion.setSolosPiano(estado.solosPiano().stream().map(SoloPiano::ordenado).toList());
        cancion.setSoloPianoPredeterminado(estado.soloPianoPredeterminado());
        if (!"guitarra".equals(cancion.getInstrumento())) cancion.setSoloPiano(cancion.getSolosPiano().stream()
                .filter(s -> s.id().equals(estado.soloPianoPredeterminado())).findFirst().orElse(null));
        cancion.setRevisionSolos(cancion.getRevisionSolos() + 1);
        canciones.saveAndFlush(cancion);
        return new Estado(cancion.getRevisionSolos(), cancion.getInstrumento(), cancion.getSolos(), cancion.getSolosPiano(), cancion.getSoloPianoPredeterminado());
    }
}
