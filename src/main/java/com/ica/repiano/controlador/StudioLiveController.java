package com.ica.repiano.controlador;

import jakarta.annotation.PreDestroy;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Runs the local instrument host in an isolated process for the active keyboard. */
@RestController
@ConditionalOnProperty(name = "repiano.local-audio", havingValue = "true", matchIfMissing = true)
@RequestMapping("/api/studio/directo")
public class StudioLiveController {
    public record Motor(UUID id, List<String> instrumentos, int protocolo) {}
    public record Orden(String accion, int canal, String valor) {}
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private Process process;
    private Path dir;
    private UUID owner;
    private long used;
    private int sequence;

    public StudioLiveController() {
        timer.scheduleWithFixedDelay(this::expire, 15, 15, TimeUnit.SECONDS);
    }
    private synchronized void expire() {
        if (process != null && (!process.isAlive() || System.nanoTime()-used > Duration.ofSeconds(90).toNanos())) close();
    }
    private void local(HttpServletRequest request) throws IOException {
        StudioPluginsController.soloLocal(request);
        if ("cross-site".equals(request.getHeader("Sec-Fetch-Site"))) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }
    @ExceptionHandler(ResponseStatusException.class)
    public org.springframework.http.ResponseEntity<Map<String,String>> error(ResponseStatusException e) {
        return org.springframework.http.ResponseEntity.status(e.getStatusCode())
            .body(Map.of("message",Objects.toString(e.getReason(),"Petición de audio no válida.")));
    }
    @PostMapping
    public synchronized Motor start(HttpServletRequest request) throws Exception {
        local(request);
        expire();
        if (owner != null) throw new ResponseStatusException(HttpStatus.CONFLICT, "El teclado está abierto en otra pestaña.");
        Path python = Path.of(System.getProperty("os.name").startsWith("Windows")
                ? ".venv-audio/Scripts/python.exe" : ".venv-audio/bin/python");
        if (!Files.isExecutable(python)) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "El motor de audio local de RePiano no está instalado.");
        dir = Files.createTempDirectory("repiano-teclado-");
        try {
            var builder = new ProcessBuilder(python.toString(), "scripts/audio/studio_live.py", dir.toString());
            process = builder.redirectOutput(ProcessBuilder.Redirect.DISCARD).redirectError(ProcessBuilder.Redirect.DISCARD).start();
            waitFor(dir.resolve("instruments"), 75);
            var instruments = Files.readAllLines(dir.resolve("instruments"));
            sequence = 0;
            used = System.nanoTime();
            owner = UUID.randomUUID();
            return new Motor(owner, instruments, 2);
        } catch (Exception e) { close(); throw e; }
    }
    private void waitFor(Path file, int seconds) throws InterruptedException {
        long until = System.nanoTime() + Duration.ofSeconds(seconds).toNanos();
        while (!Files.isRegularFile(file)) {
            if (!process.isAlive() || System.nanoTime() >= until)
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "El motor local de RePiano no respondió. Comprueba la instalación de audio y la salida del equipo.");
            Thread.sleep(5);
        }
    }
    @PostMapping("/{id}")
    public synchronized Map<String,String> send(@PathVariable UUID id, @RequestBody Orden data, HttpServletRequest request) throws Exception {
        local(request);
        if (!id.equals(owner)) throw new ResponseStatusException(HttpStatus.GONE,"El motor de audio se cerró. Vuelve a conectar.");
        used = System.nanoTime();
        String action = Objects.toString(data.accion(), ""), value = Objects.toString(data.valor(), "");
        boolean valid = switch (action) {
            case "configure", "patch" -> value.length() <= 14_000_000 && value.startsWith("[")
                && value.indexOf('\t') < 0 && value.indexOf('\n') < 0 && value.indexOf('\r') < 0;
            case "midi" -> validMidi(value);
            case "level" -> value.matches("(?:0(?:\\.\\d{1,8})?|1(?:\\.0{1,8})?)");
            case "sustain" -> value.matches("[0-9]");
            case "edited" -> value.isEmpty() || value.equals("zone");
            case "open-editor", "close-editor", "snapshot", "saved", "rescan", "ping" -> value.isEmpty();
            default -> false;
        };
        if (!valid || data.canal()<0 || data.canal()>15)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        String key = Integer.toString(++sequence);
        Path temp = dir.resolve("orden.tmp"), out = dir.resolve(key + ".out");
        try {
            Files.writeString(temp, String.join("\t",action,Integer.toString(data.canal()),value));
            Files.move(temp,dir.resolve(key + ".in"),StandardCopyOption.ATOMIC_MOVE);
            try { waitFor(out, action.equals("rescan") ? 75 : 25); } catch (ResponseStatusException e) { close(); throw e; }
            String result = Files.readString(out);
            Files.delete(out);
            if (!result.startsWith("OK ")) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, result.startsWith("ERROR ") ? result.substring(6) : "El instrumento no respondió.");
            return Map.of("valor",result.substring(3));
        } catch (IOException e) { close(); throw e; }
    }
    private boolean validMidi(String input) {
        if (input.isEmpty() || input.length()>8192) return false;
        for (String m : input.split(";")) {
            if (!m.matches("\\d{1,3},\\d{1,3},\\d{1,3}")) return false;
            String[] fields = m.split(",");
            int status = Integer.parseInt(fields[0]) >> 4;
            if (!(status == 8 || status == 9 || status == 11) || Integer.parseInt(fields[1])>127 || Integer.parseInt(fields[2])>127) return false;
        }
        return true;
    }
    @DeleteMapping("/{id}")
    public synchronized void stop(@PathVariable UUID id, HttpServletRequest request) throws IOException {
        local(request);
        if (id.equals(owner)) close();
    }
    private void close() {
        if (process != null) {
            process.destroyForcibly();
            try { process.waitFor(3,TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }
        if (dir != null) try (var paths = Files.walk(dir)) {
            for (Path file : paths.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(file);
        } catch (IOException ignored) {}
        owner = null; process = null; dir = null;
    }
    @PreDestroy
    public synchronized void shutdown() { timer.shutdownNow(); close(); }
}
