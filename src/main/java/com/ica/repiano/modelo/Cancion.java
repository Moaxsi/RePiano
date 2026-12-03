package com.ica.repiano.modelo;

import jakarta.persistence.*;
import java.util.List;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "canciones")
public class Cancion {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String nombre;

    private String artista;

    @Column(nullable = false)
    private String categoria = "covers";

    @Column(nullable = false)
    private String instrumento = "piano";

    public String getInstrumento() { return instrumento; }
    public void setInstrumento(String instrumento) { this.instrumento = instrumento; }

    @Column(columnDefinition = "text")
    private String notas;

    @Column(name = "video_url", columnDefinition = "text")
    private String videoUrl;

    @Column(columnDefinition = "text")
    private String letra;

    @Column(length = 120)
    private String rasgueo;

    public String getRasgueo() { return rasgueo; }
    public void setRasgueo(String rasgueo) { this.rasgueo = rasgueo; }

    public String getVideoUrl() { return videoUrl; }
    public void setVideoUrl(String videoUrl) { this.videoUrl = videoUrl; }
    public String getLetra() { return letra; }
    public void setLetra(String letra) { this.letra = letra; }

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private List<Acorde> acordes = List.of();
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private List<Solo> solos = List.of();
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "solo_piano", columnDefinition = "jsonb")
    private SoloPiano soloPiano;
    public SoloPiano getSoloPiano() { return soloPiano; }
    public void setSoloPiano(SoloPiano soloPiano) { this.soloPiano = soloPiano; }

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "solos_piano", columnDefinition = "jsonb")
    private List<SoloPiano> solosPiano = List.of();
    @Column(name = "solo_piano_predeterminado", length = 60)
    private String soloPianoPredeterminado;
    @Column(name = "revision_solos", nullable = false)
    private long revisionSolos;
    public List<SoloPiano> getSolosPiano() { return solosPiano; }
    public void setSolosPiano(List<SoloPiano> value) { solosPiano = value; }
    public String getSoloPianoPredeterminado() { return soloPianoPredeterminado; }
    public void setSoloPianoPredeterminado(String value) { soloPianoPredeterminado = value; }
    public long getRevisionSolos() { return revisionSolos; }
    public void setRevisionSolos(long value) { revisionSolos = value; }

    public List<Solo> getSolos() { return solos; }
    public void setSolos(List<Solo> solos) { this.solos = solos; }
    public List<Acorde> getAcordes() { return acordes; }
    public void setAcordes(List<Acorde> acordes) { this.acordes = acordes; }
    public Cancion() {}

    public String getCategoria() { return categoria; }
    public void setCategoria(String categoria) { this.categoria = categoria; }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getNombre() { return nombre; }
    public void setNombre(String nombre) { this.nombre = nombre; }

    public String getArtista() { return artista; }
    public void setArtista(String artista) { this.artista = artista; }

    public String getNotas() { return notas; }
    public void setNotas(String notas) { this.notas = notas; }

}
