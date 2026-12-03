package com.ica.repiano.modelo;

import jakarta.persistence.*;

@Entity
@Table(name = "ajustes_perilla")
public class AjustePerilla {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false) @JoinColumn(name = "configuracion_id", nullable = false)
    private Configuracion configuracion;

    @ManyToOne(optional = false) @JoinColumn(name = "funcion_id", nullable = false)
    private FuncionPerilla funcion;

    @Column(nullable = false)
    private String perilla;

    @Column(nullable = false)
    private Integer valor;

    private Boolean upper1;

    private Boolean upper2;

    @Column(name = "parte_lower")
    private Boolean lower;

    private Integer orden;

    @Column(name = "asignacion_actual")
    private Boolean asignacionActual;

    @Column(columnDefinition = "text")
    private String notas;

    public AjustePerilla() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Configuracion getConfiguracion() { return configuracion; }
    public void setConfiguracion(Configuracion configuracion) { this.configuracion = configuracion; }

    public FuncionPerilla getFuncion() { return funcion; }
    public void setFuncion(FuncionPerilla funcion) { this.funcion = funcion; }

    public String getPerilla() { return perilla; }
    public void setPerilla(String perilla) { this.perilla = perilla; }

    public Integer getValor() { return valor; }
    public void setValor(Integer valor) { this.valor = valor; }

    public Boolean getUpper1() { return upper1; }
    public void setUpper1(Boolean upper1) { this.upper1 = upper1; }

    public Boolean getUpper2() { return upper2; }
    public void setUpper2(Boolean upper2) { this.upper2 = upper2; }

    public Boolean getLower() { return lower; }
    public void setLower(Boolean lower) { this.lower = lower; }

    public Integer getOrden() { return orden; }
    public void setOrden(Integer orden) { this.orden = orden; }

    public Boolean getAsignacionActual() { return asignacionActual; }
    public void setAsignacionActual(Boolean asignacionActual) { this.asignacionActual = asignacionActual; }

    public String getNotas() { return notas; }
    public void setNotas(String notas) { this.notas = notas; }

}
