package com.ica.repiano.repositorio;

import com.ica.repiano.modelo.Cancion;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CancionRepository extends JpaRepository<Cancion, Long> {
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select c from Cancion c where c.id = :id")
    java.util.Optional<Cancion> bloquear(@org.springframework.data.repository.query.Param("id") Long id);
}
