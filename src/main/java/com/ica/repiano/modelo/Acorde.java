package com.ica.repiano.modelo;
import java.util.List;
public record Acorde(String nombre, List<Integer> notas, List<Integer> cuerdas, Integer capotraste) {
    public Acorde(String nombre, List<Integer> notas) {
        this(nombre, notas, null, null);
    }
}
