package com.ica.repiano.repositorio;

import com.ica.repiano.modelo.Configuracion;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface ConfiguracionRepository extends JpaRepository<Configuracion, Long> {
    List<Configuracion> findByCancionIdOrderByIdAsc(Long cancionId);
}
