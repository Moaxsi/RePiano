package com.ica.repiano.modelo;

import jakarta.persistence.*;

@Entity
@Table(name = "configuraciones")
public class Configuracion {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false) @JoinColumn(name = "cancion_id", nullable = false)
    private Cancion cancion;

    @Column(nullable = false)
    private String nombre;

    private Integer transpose;

    @Column(name = "octava_superior")
    private Integer octavaSuperior;

    private Boolean layer;

    private Boolean split;

    @Column(name = "punto_division")
    private String puntoDivision;

    @Column(name = "vinculacion_k1_k2")
    private Boolean vinculacionK1K2;

    private Integer tempo;

    @Column(columnDefinition = "text")
    private String notas;

    public Configuracion() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Cancion getCancion() { return cancion; }
    public void setCancion(Cancion cancion) { this.cancion = cancion; }

    public String getNombre() { return nombre; }
    public void setNombre(String nombre) { this.nombre = nombre; }

    public Integer getTranspose() { return transpose; }
    public void setTranspose(Integer transpose) { this.transpose = transpose; }

    public Integer getOctavaSuperior() { return octavaSuperior; }
    public void setOctavaSuperior(Integer octavaSuperior) { this.octavaSuperior = octavaSuperior; }

    public Boolean getLayer() { return layer; }
    public void setLayer(Boolean layer) { this.layer = layer; }

    public Boolean getSplit() { return split; }
    public void setSplit(Boolean split) { this.split = split; }

    public String getPuntoDivision() { return puntoDivision; }
    public void setPuntoDivision(String puntoDivision) { this.puntoDivision = puntoDivision; }

    public Boolean getVinculacionK1K2() { return vinculacionK1K2; }
    public void setVinculacionK1K2(Boolean vinculacionK1K2) { this.vinculacionK1K2 = vinculacionK1K2; }

    public Integer getTempo() { return tempo; }
    public void setTempo(Integer tempo) { this.tempo = tempo; }

    public String getNotas() { return notas; }
    public void setNotas(String notas) { this.notas = notas; }

}
