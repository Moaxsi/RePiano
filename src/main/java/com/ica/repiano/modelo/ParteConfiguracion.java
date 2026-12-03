package com.ica.repiano.modelo;

import jakarta.persistence.*;

@Entity
@Table(name = "partes_configuracion")
public class ParteConfiguracion {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false) @JoinColumn(name = "configuracion_id", nullable = false)
    private Configuracion configuracion;

    @Column(nullable = false)
    private String parte;

    @ManyToOne @JoinColumn(name = "tono_numero")
    private Tono tono;

    private Integer octava;

    private Integer sustain;

    private Integer volumen;

    @Column(columnDefinition = "text")
    private String notas;

    public ParteConfiguracion() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Configuracion getConfiguracion() { return configuracion; }
    public void setConfiguracion(Configuracion configuracion) { this.configuracion = configuracion; }

    public String getParte() { return parte; }
    public void setParte(String parte) { this.parte = parte; }

    public Tono getTono() { return tono; }
    public void setTono(Tono tono) { this.tono = tono; }

    public Integer getOctava() { return octava; }
    public void setOctava(Integer octava) { this.octava = octava; }

    public Integer getSustain() { return sustain; }
    public void setSustain(Integer sustain) { this.sustain = sustain; }

    public Integer getVolumen() { return volumen; }
    public void setVolumen(Integer volumen) { this.volumen = volumen; }

    public String getNotas() { return notas; }
    public void setNotas(String notas) { this.notas = notas; }

}
