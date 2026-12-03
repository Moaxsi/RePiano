package com.ica.repiano.modelo;

import jakarta.persistence.*;

@Entity
@Table(name = "tonos")
public class Tono {
    @Id
    private Integer numero;

    @Column(nullable = false)
    private String nombre;

    public Tono() {}

    public Integer getNumero() { return numero; }
    public void setNumero(Integer numero) { this.numero = numero; }

    public String getNombre() { return nombre; }
    public void setNombre(String nombre) { this.nombre = nombre; }

}
