package com.ica.repiano.modelo;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;
import java.util.Map;

public record SoloPiano(String nombre, Integer duracion, List<Nota> notas,
                        Map<Integer, Estilo> canales, Map<String, Estilo> teclas, Ajustes ajustes, String id, List<Integer> reemplazos) {
    public SoloPiano(String nombre, Integer duracion, List<Nota> notas,
                     Map<Integer, Estilo> canales, Map<String, Estilo> teclas, Ajustes ajustes) {
        this(nombre, duracion, notas, canales, teclas, ajustes, null, null);
    }
    public SoloPiano(String nombre, Integer duracion, List<Nota> notas,
                     Map<Integer, Estilo> canales, Map<String, Estilo> teclas) {
        this(nombre, duracion, notas, canales, teclas, null);
    }
    public record Ajustes(Boolean sustain, String audioUrl, Boolean escucharAlGrabar,
                          Boolean escucharAlReproducir, Integer inicioAudioMs, Integer nivelSustain,
                          List<Enlace> enlaces, String enlaceActivo) {
        public Ajustes(Boolean sustain, String audioUrl, Boolean escucharAlGrabar,
                       Boolean escucharAlReproducir, Integer inicioAudioMs, Integer nivelSustain) {
            this(sustain, audioUrl, escucharAlGrabar, escucharAlReproducir, inicioAudioMs, nivelSustain, null, null);
        }
        public Ajustes(Boolean sustain, String audioUrl, Boolean escucharAlGrabar,
                       Boolean escucharAlReproducir, Integer inicioAudioMs) {
            this(sustain, audioUrl, escucharAlGrabar, escucharAlReproducir, inicioAudioMs, null);
        }
        boolean valido() {
            if (enlaces != null) {
                var ids = new java.util.HashSet<String>();
                if (enlaces.size() > 32 || enlaces.stream().anyMatch(e -> e == null || e.id() == null || e.id().isBlank()
                        || e.id().length() > 60 || !ids.add(e.id()) || e.nombre() == null || e.nombre().length() > 80
                        || e.url() == null || e.url().isBlank()
                        || !new Ajustes(false, e.url(), false, false, e.inicioAudioMs()).valido())) return false;
                if (enlaceActivo != null && !enlaceActivo.isEmpty() && !ids.contains(enlaceActivo)) return false;
            }
            if (nivelSustain != null && !entre(nivelSustain, 0, 9)) return false;
            if (inicioAudioMs != null && !entre(inicioAudioMs, 0, 3_600_000)) return false;
            if (audioUrl == null || audioUrl.isBlank()) return true;
            if (audioUrl.length() > 2048) return false;
            try {
                var url = java.net.URI.create(audioUrl);
                if (!java.util.Set.of("https", "http").contains(url.getScheme()) || url.getHost() == null || url.getUserInfo() != null) return false;
                String host = url.getHost().toLowerCase(java.util.Locale.ROOT);
                return java.util.Set.of("youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be",
                    "youtube-nocookie.com", "www.youtube-nocookie.com", "soundcloud.com", "www.soundcloud.com",
                    "m.soundcloud.com", "on.soundcloud.com", "open.spotify.com", "music.apple.com", "embed.music.apple.com").contains(host)
                    || url.getPath().toLowerCase(java.util.Locale.ROOT).matches(".*\\.(mp3|wav|ogg|m4a|aac|flac)$");
            } catch (IllegalArgumentException e) { return false; }
        }
    }
    public record Enlace(String id, String nombre, String url, Integer inicioAudioMs) {}
    public record Nota(Integer tecla, Integer canal, Integer inicio, Integer fin, Integer velocidad,
                       @JsonInclude(JsonInclude.Include.NON_NULL) Boolean desactivada,
                       @JsonInclude(JsonInclude.Include.NON_NULL) String color) {
        public Nota(Integer tecla, Integer canal, Integer inicio, Integer fin, Integer velocidad) {
            this(tecla, canal, inicio, fin, velocidad, null, null);
        }
    }
    public record Estilo(String nombre, String color, Integer programa,
                         @JsonInclude(JsonInclude.Include.NON_NULL) Boolean desactivado) {
        public Estilo(String nombre, String color, Integer programa) { this(nombre, color, programa, null); }
        public Estilo(String nombre, String color) { this(nombre, color, null); }
        boolean valido() {
            return (programa == null || entre(programa, 0, 127)) && nombre != null && nombre.length() <= 60 && color != null && color.matches("#[0-9a-fA-F]{6}");
        }
    }

    public SoloPiano ordenado() {
        return new SoloPiano(nombre, duracion, notas.stream()
                .sorted(java.util.Comparator.comparingInt(Nota::inicio)).toList(), canales, teclas, ajustes, id, reemplazos);
    }

    private static boolean entre(Integer valor, int minimo, int maximo) {
        return valor != null && valor >= minimo && valor <= maximo;
    }

    public boolean valido() {
        if (!entre(duracion, 0, 3_600_000)) return false;
        if (id != null && (id.isBlank() || id.length() > 60)) return false;
        if (reemplazos != null && (reemplazos.size() > 128 || reemplazos.stream().anyMatch(t -> !entre(t, 0, duracion))
                || reemplazos.stream().distinct().count() != reemplazos.size())) return false;
        if (nombre == null || nombre.length() > 80 || !entre(duracion, 0, 3_600_000)
                || notas == null || notas.size() > 100_000 || canales == null || canales.size() > 16
                || teclas == null || teclas.size() > 2048 || ajustes != null && !ajustes.valido()) return false;
        return notas.stream().allMatch(n -> n != null && entre(n.tecla(), 0, 127) && entre(n.canal(), 1, 16)
                && entre(n.velocidad(), 1, 127) && entre(n.inicio(), 0, duracion)
                && entre(n.fin(), n.inicio() + 1, duracion)
                && (n.color() == null || n.color().matches("#[0-9a-fA-F]{6}")))
                && canales.entrySet().stream().allMatch(e -> entre(e.getKey(), 1, 16)
                        && e.getValue() != null && e.getValue().valido())
                && teclas.entrySet().stream().allMatch(e -> e.getKey() != null
                        && e.getKey().matches("(?:[1-9]|1[0-6]):(?:[0-9]|[1-9][0-9]|1[01][0-9]|12[0-7])")
                        && e.getValue() != null && e.getValue().valido());
    }
}
