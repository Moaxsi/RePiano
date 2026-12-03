package com.ica.repiano.modelo;

import java.util.List;

public record Solo(String id, String nombre, List<List<Integer>> cuerdas, Integer capotraste,
                   Integer tempo, Integer pulsos, List<Integer> divisiones, List<Vibrato> vibratos, List<Integer> saltos, List<Integer> barras, List<Integer> anchos, Integer denominador) {
    public Solo(String id, String nombre, List<List<Integer>> cuerdas, Integer capotraste,
                Integer tempo, Integer pulsos, List<Integer> divisiones, List<Vibrato> vibratos, List<Integer> saltos, List<Integer> barras, List<Integer> anchos) {
        this(id, nombre, cuerdas, capotraste, tempo, pulsos, divisiones, vibratos, saltos, barras, anchos, null);
    }
    public Solo(String id, String nombre, List<List<Integer>> cuerdas, Integer capotraste,
                Integer tempo, Integer pulsos, List<Integer> divisiones, List<Vibrato> vibratos, List<Integer> saltos, List<Integer> barras) {
        this(id, nombre, cuerdas, capotraste, tempo, pulsos, divisiones, vibratos, saltos, barras, null);
    }
    public Solo(String id, String nombre, List<List<Integer>> cuerdas, Integer capotraste,
                Integer tempo, Integer pulsos, List<Integer> divisiones, List<Vibrato> vibratos, List<Integer> saltos) {
        this(id, nombre, cuerdas, capotraste, tempo, pulsos, divisiones, vibratos, saltos, null);
    }
    public record Vibrato(Integer inicio, Integer fin) {}

    public Solo(String id, String nombre, List<List<Integer>> cuerdas, Integer capotraste,
                Integer tempo, Integer pulsos, List<Integer> divisiones, List<Vibrato> vibratos) {
        this(id, nombre, cuerdas, capotraste, tempo, pulsos, divisiones, vibratos, null);
    }

    public Solo(String id, String nombre, List<List<Integer>> cuerdas, Integer capotraste) {
        this(id, nombre, cuerdas, capotraste, null, null, null, null);
    }
    public Solo(String id, String nombre, List<List<Integer>> cuerdas) {
        this(id, nombre, cuerdas, null);
    }

    public boolean partituraValida() {
        if (denominador != null && denominador != 4 && denominador != 8) return false;
        int beats = pulsos == null ? 4 : pulsos;
        if (beats < 2 || beats > 4 || (tempo != null && (tempo < 30 || tempo > 240))) return false;
        int columns = 12;
        if (divisiones != null) {
            if (divisiones.isEmpty() || divisiones.size() > 1024 || divisiones.size() % beats != 0
                    || divisiones.stream().anyMatch(n -> n == null || n < 1 || n > 8)) return false;
            columns = divisiones.stream().mapToInt(Integer::intValue).sum();
        } else if (pulsos != null && beats != 4) return false;
        if (cuerdas == null || cuerdas.size() != 6) return false;
        for (var cuerda : cuerdas) {
            if (cuerda == null || cuerda.size() != columns
                    || cuerda.stream().anyMatch(n -> n != null && (n < -1 || n > 24))) return false;
        }
        if (saltos != null) {
            int measures = (divisiones == null ? 4 : divisiones.size()) / beats;
            if (saltos.size() >= measures || saltos.stream().distinct().count() != saltos.size()) return false;
            for (var salto : saltos) if (salto == null || salto < 1 || salto >= measures) return false;
        }
        if (anchos != null && (anchos.size() > (saltos == null ? 1 : saltos.size() + 1)
                || anchos.stream().anyMatch(n -> n != null && (n < 20 || n > 100)))) return false;
        if (barras != null) {
            int previous = 0;
            for (var bar : barras) {
                if (bar == null || bar <= previous || bar >= columns) return false;
                previous = bar;
            }
        }
        if (vibratos != null) {
            if (vibratos.size() > 1024) return false;
            for (var effect : vibratos) if (effect == null || effect.inicio() == null || effect.fin() == null
                    || effect.inicio() < 0 || effect.fin() < effect.inicio() || effect.fin() >= columns) return false;
        }
        return true;
    }
}
