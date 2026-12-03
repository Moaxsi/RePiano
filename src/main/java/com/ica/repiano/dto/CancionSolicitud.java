package com.ica.repiano.dto;

import java.util.List;
import com.ica.repiano.modelo.Acorde;
import com.ica.repiano.modelo.Solo;
import com.ica.repiano.modelo.SoloPiano;

public record CancionSolicitud(String nombre, String artista, String categoria, String notas,
                               List<ConfiguracionDatos> configuraciones, String videoUrl, String letra, List<Acorde> acordes, String instrumento, String rasgueo, List<Solo> solos, SoloPiano soloPiano,
                               List<SoloPiano> solosPiano, String soloPianoPredeterminado, Long revisionSolos) {
    public CancionSolicitud(String nombre, String artista, String categoria, String notas,
            List<ConfiguracionDatos> configuraciones, String videoUrl, String letra, List<Acorde> acordes,
            String instrumento, String rasgueo, List<Solo> solos, SoloPiano soloPiano) {
        this(nombre, artista, categoria, notas, configuraciones, videoUrl, letra, acordes, instrumento, rasgueo, solos, soloPiano, null, null, null);
    }
    public CancionSolicitud(String nombre, String artista, String categoria, String notas,
            List<ConfiguracionDatos> configuraciones, String videoUrl, String letra, List<Acorde> acordes, String instrumento, String rasgueo, List<Solo> solos) {
        this(nombre, artista, categoria, notas, configuraciones, videoUrl, letra, acordes, instrumento, rasgueo, solos, null);
    }
    public CancionSolicitud(String nombre, String artista, String categoria, String notas,
            List<ConfiguracionDatos> configuraciones, String videoUrl, String letra, List<Acorde> acordes, String instrumento, String rasgueo) {
        this(nombre, artista, categoria, notas, configuraciones, videoUrl, letra, acordes, instrumento, rasgueo, null);
    }
    public CancionSolicitud(String nombre, String artista, String categoria, String notas,
            List<ConfiguracionDatos> configuraciones, String videoUrl, String letra, List<Acorde> acordes, String instrumento) {
        this(nombre, artista, categoria, notas, configuraciones, videoUrl, letra, acordes, instrumento, null);
    }
    public CancionSolicitud(String nombre, String artista, String categoria, String notas,
            List<ConfiguracionDatos> configuraciones, String videoUrl, String letra, List<Acorde> acordes) {
        this(nombre, artista, categoria, notas, configuraciones, videoUrl, letra, acordes, null);
    }
    public CancionSolicitud(String nombre, String artista, String categoria, String notas, List<ConfiguracionDatos> configuraciones, String videoUrl, String letra) {
        this(nombre, artista, categoria, notas, configuraciones, videoUrl, letra, null);
    }
    public CancionSolicitud(String nombre, String artista, String categoria, String notas,
            List<ConfiguracionDatos> configuraciones) {
        this(nombre, artista, categoria, notas, configuraciones, null, null);
    }
    public record ConfiguracionDatos(String nombre, Integer transpose, Integer octavaSuperior,
            Boolean layer, Boolean split, String puntoDivision, Boolean vinculacionK1K2,
            Integer tempo, String notas, List<ParteDatos> partes, List<KnobDatos> knobs,
            List<ParametroDatos> parametros) {}
    public record ParteDatos(String parte, Integer tonoNumero, Integer octava, Integer sustain, Integer volumen, String notas) {}
    public record KnobDatos(String perilla, Long funcionId, Integer valor, Boolean upper1,
            Boolean upper2, Boolean lower, Integer orden, Boolean asignacionActual, String notas) {}
    public record ParametroDatos(String nombre, String valor, String parte, String notas) {}
}
