package com.ica.repiano.controlador;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class StudioMotorController {
    @GetMapping("/api/studio/motor-local.zip")
    public ResponseEntity<byte[]> descargar() throws IOException {
        var archive = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(archive)) {
            for (String file : List.of("motor_local.py", "studio_live.py", "studio_window.py")) {
                zip.putNextEntry(new ZipEntry(file));
                try (var script = new ClassPathResource("motor-local/" + file).getInputStream()) {
                    script.transferTo(zip);
                }
                zip.closeEntry();
            }
        }
        return ResponseEntity.ok()
            .header("Content-Disposition", "attachment; filename=repiano-motor-local.zip")
            .contentType(MediaType.parseMediaType("application/zip"))
            .body(archive.toByteArray());
    }
}
