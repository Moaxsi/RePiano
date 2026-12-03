package com.ica.repiano.modelo;

import jakarta.persistence.*;

@Entity
@Table(name = "funciones_perilla")
public class FuncionPerilla {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String nombre;

    @Column(nullable = false)
    private String modo;

    private Integer minimo;

    private Integer maximo;

    private String fuente;

    public FuncionPerilla() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getNombre() { return nombre; }
    public void setNombre(String nombre) { this.nombre = nombre; }

    public String getModo() { return modo; }
    public void setModo(String modo) { this.modo = modo; }

    public Integer getMinimo() { return minimo; }
    public void setMinimo(Integer minimo) { this.minimo = minimo; }

    public Integer getMaximo() { return maximo; }
    public void setMaximo(Integer maximo) { this.maximo = maximo; }

    public String getFuente() { return fuente; }
    public void setFuente(String fuente) { this.fuente = fuente; }

}
