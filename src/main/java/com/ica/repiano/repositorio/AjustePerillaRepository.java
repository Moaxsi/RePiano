package com.ica.repiano.repositorio;

import com.ica.repiano.modelo.AjustePerilla;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface AjustePerillaRepository extends JpaRepository<AjustePerilla, Long> {
    List<AjustePerilla> findByConfiguracionIdOrderByIdAsc(Long configuracionId);
}
