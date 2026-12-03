package com.ica.repiano.modelo;

import jakarta.persistence.*;

@Entity
@Table(name = "parametros_adicionales")
public class ParametroAdicional {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false) @JoinColumn(name = "configuracion_id", nullable = false)
    private Configuracion configuracion;

    @Column(nullable = false)
    private String nombre;

    @Column(nullable = false)
    private String valor;

    private String parte;

    @Column(columnDefinition = "text")
    private String notas;

    public ParametroAdicional() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Configuracion getConfiguracion() { return configuracion; }
    public void setConfiguracion(Configuracion configuracion) { this.configuracion = configuracion; }

    public String getNombre() { return nombre; }
    public void setNombre(String nombre) { this.nombre = nombre; }

    public String getValor() { return valor; }
    public void setValor(String valor) { this.valor = valor; }

    public String getParte() { return parte; }
    public void setParte(String parte) { this.parte = parte; }

    public String getNotas() { return notas; }
    public void setNotas(String notas) { this.notas = notas; }

}
