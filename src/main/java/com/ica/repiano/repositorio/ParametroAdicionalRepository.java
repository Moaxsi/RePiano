package com.ica.repiano.repositorio;

import com.ica.repiano.modelo.ParametroAdicional;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface ParametroAdicionalRepository extends JpaRepository<ParametroAdicional, Long> {
    List<ParametroAdicional> findByConfiguracionIdOrderByIdAsc(Long configuracionId);
}
