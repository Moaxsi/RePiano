package com.ica.repiano.controlador;

import com.ica.repiano.dto.CancionSolicitud;
import com.ica.repiano.modelo.*;
import com.ica.repiano.repositorio.*;
import com.ica.repiano.servicio.RepertorioService;
import java.net.URI;
import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.converter.HttpMessageNotReadableException;

@RestController
@RequestMapping("/api")
public class RepertorioController {
    private final RepertorioService repertorio;
    private final com.ica.repiano.servicio.SolosService solos;
    private final TonoRepository tonos;
    private final FuncionPerillaRepository funciones;
    public RepertorioController(RepertorioService repertorio, TonoRepository tonos, FuncionPerillaRepository funciones, com.ica.repiano.servicio.SolosService solos) {
        this.repertorio = repertorio; this.solos = solos; this.tonos = tonos; this.funciones = funciones;
    }
    @PostMapping("/canciones")
    public ResponseEntity<Cancion> crear(@RequestBody CancionSolicitud solicitud) {
        Cancion cancion = repertorio.guardar(solicitud);
        return ResponseEntity.created(URI.create("/api/canciones/" + cancion.getId() + "/detalle")).body(cancion);
    }
    @GetMapping("/canciones/{id}/detalle")
    public RepertorioService.Detalle detalle(@PathVariable Long id) { return repertorio.detalle(id); }
    @PutMapping("/canciones/{id}")
    public Cancion actualizar(@PathVariable Long id, @RequestBody CancionSolicitud solicitud) {
        return repertorio.actualizar(id, solicitud);
    }
    @PutMapping("/canciones/{id}/solos")
    public com.ica.repiano.servicio.SolosService.Estado guardarSolos(@PathVariable Long id,
            @RequestBody com.ica.repiano.servicio.SolosService.Estado estado) { return solos.guardar(id, estado); }
    public record Catalogos(List<Tono> tonos, List<FuncionPerilla> funciones) {}
    @GetMapping("/catalogos")
    public Catalogos catalogos() {
        return new Catalogos(tonos.findAll().stream().sorted(Comparator.comparing(Tono::getNumero)).toList(),
                funciones.findAll().stream().sorted(Comparator.comparing(FuncionPerilla::getId)).toList());
    }
    @ExceptionHandler(RepertorioService.DatosInvalidos.class)
    public ResponseEntity<?> invalidos(RepertorioService.DatosInvalidos error) {
        return ResponseEntity.badRequest().body(Map.of("message", error.getMessage(), "campos", error.getCampos()));
    }
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<?> formatoInvalido() {
        return ResponseEntity.badRequest().body(Map.of("message", "Revisa los valores: los campos numéricos deben contener números enteros."));
    }
}
