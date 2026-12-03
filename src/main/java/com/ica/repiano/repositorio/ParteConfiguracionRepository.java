package com.ica.repiano.repositorio;

import com.ica.repiano.modelo.ParteConfiguracion;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface ParteConfiguracionRepository extends JpaRepository<ParteConfiguracion, Long> {
    List<ParteConfiguracion> findByConfiguracionIdOrderByIdAsc(Long configuracionId);
}
