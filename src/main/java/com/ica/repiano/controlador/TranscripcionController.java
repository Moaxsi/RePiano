package com.ica.repiano.controlador;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Base64;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

@RestController
public class TranscripcionController {
    private static final long MAX_BYTES = 128L * 1024 * 1024;
    private final Semaphore disponible = new Semaphore(1);

    @PostMapping(value = "/api/transcribir", consumes = {"audio/mpeg", "video/mp4"})
    public void transcribir(HttpServletRequest request, HttpServletResponse response) throws IOException, InterruptedException {
        if (request.getContentLengthLong() > MAX_BYTES) {
            response.sendError(413);
            return;
        }
        String mode = request.getParameter("modo");
        if (mode == null) mode = "piano";
        if (!java.util.Set.of("piano", "piano-fiel", "pop-piano", "pop-synth", "todos").contains(mode)) {
            response.sendError(400);
            return;
        }
        Path python = Path.of(System.getProperty("os.name").startsWith("Windows")
                ? ".venv-audio/Scripts/python.exe" : ".venv-audio/bin/python").toAbsolutePath();
        Path script = Path.of("scripts/audio/transcribir.py").toAbsolutePath();
        if (!Files.isExecutable(python) || !Files.isRegularFile(script)) {
            response.sendError(503);
            return;
        }
        if (!disponible.tryAcquire()) {
            response.sendError(429);
            return;
        }
        Path folder = null;
        Process process = null;
        try {
            folder = Files.createTempDirectory("repiano-audio-");
            Path entrada = folder.resolve(request.getContentType().startsWith("audio/mpeg") ? "entrada.mp3" : "entrada.mp4");
            try (var out = Files.newOutputStream(entrada)) {
                var input = request.getInputStream();
                byte[] buffer = new byte[65536];
                long size = 0;
                int n;
                while ((n = input.read(buffer)) != -1) {
                    size += n;
                    if (size > MAX_BYTES) { response.sendError(413); return; }
                    out.write(buffer, 0, n);
                }
            }
            var builder = new ProcessBuilder(python.toString(), script.toString(), folder.toString(), mode);
            builder.environment().put("HF_HUB_OFFLINE", "1");
            builder.redirectError(ProcessBuilder.Redirect.INHERIT);
            builder.redirectOutput(ProcessBuilder.Redirect.DISCARD);
            process = builder.start();
            response.setContentType("application/x-ndjson");
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            response.setHeader("Cache-Control", "no-store");
            var out = response.getOutputStream();
            out.println("{\"estado\":\"Leyendo la pista de audio...\"}");
            out.flush();
            Path status = folder.resolve("estado.json");
            String previous = "";
            long start = System.nanoTime();
            while (!process.waitFor(2, TimeUnit.SECONDS)) {
                if (System.nanoTime() - start > Duration.ofMinutes(45).toNanos()) {
                    out.println("{\"error\":\"El procesamiento ha tardado demasiado. Elige un fragmento mas corto.\"}");
                    return;
                }
                String current = Files.exists(status) ? Files.readString(status) : "";
                // Flush a heartbeat so closing the editor also stops an expensive inference.
                out.write(((current.equals(previous) ? "" : current) + "\n").getBytes(StandardCharsets.UTF_8));
                out.flush();
                previous = current;
            }
            if (process.exitValue() != 0) {
                String error = Files.exists(status) ? Files.readString(status) : "";
                out.write((error.contains("\"error\"") ? error :
                        "{\"error\":\"El motor de audio no pudo iniciar. Revisa scripts/audio/preparar.sh.\"}").getBytes(StandardCharsets.UTF_8));
            } else {
                out.print("{\"midi\":\"");
                out.print(Base64.getEncoder().encodeToString(Files.readAllBytes(folder.resolve("solo.mid"))));
                out.print("\"}");
            }
            out.println();
            out.flush();
        } finally {
            try {
                if (process != null && process.isAlive()) {
                    process.descendants().forEach(ProcessHandle::destroyForcibly);
                    process.destroyForcibly().waitFor();
                }
                if (folder != null) {
                    try (var files = Files.list(folder)) {
                        for (Path file : files.toList()) Files.deleteIfExists(file);
                    }
                    Files.deleteIfExists(folder);
                }
            } finally {
                disponible.release();
            }
        }
    }
}
