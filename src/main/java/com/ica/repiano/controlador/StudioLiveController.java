package com.ica.repiano.controlador;

import jakarta.annotation.PreDestroy;
import jakarta.servlet.http.HttpServletRequest;
import java.io.BufferedWriter;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/** Runs the local instrument host in an isolated process for the active keyboard. */
@RestController
@ConditionalOnProperty(name = "repiano.local-audio", havingValue = "true", matchIfMissing = true)
@RequestMapping("/api/studio/directo")
public class StudioLiveController {
    public record Motor(UUID id, List<String> instrumentos, int protocolo) {}
    public record Orden(String accion, int canal, String valor) {}
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private Process process;
    private BufferedWriter commands;
    private BlockingQueue<String> responses;
    private UUID owner;
    private long used;
    private List<String> instruments = List.of();
    private final ObjectMapper json;
    @Value("${repiano.local-audio-prewarm:true}")
    private boolean prewarm;

    public StudioLiveController(ObjectMapper json) {
        this.json = json;
        timer.scheduleWithFixedDelay(this::expire, 2, 2, TimeUnit.SECONDS);
    }
    private synchronized void expire() {
        if (process != null && !process.isAlive()) close();
        else if (owner != null && System.nanoTime() - used > Duration.ofSeconds(90).toNanos()) release();
    }
    @EventListener(ApplicationReadyEvent.class)
    public void prepareAudio() {
        if (prewarm) timer.execute(() -> {
            synchronized (this) {
                try { warm(); } catch (Exception ignored) { /* The next tab can retry. */ }
            }
        });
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
        if (owner != null) release();
        warm();
        used = System.nanoTime();
        owner = UUID.randomUUID();
        return new Motor(owner, instruments, 9);
    }
    private void warm() throws Exception {
        if (process != null && process.isAlive()) return;
        close();
        Path python = Path.of(System.getProperty("os.name").startsWith("Windows")
                ? ".venv-audio/Scripts/python.exe" : ".venv-audio/bin/python");
        if (!Files.isExecutable(python)) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "El motor de audio local de RePiano no está instalado.");
        try {
            var builder = new ProcessBuilder(python.toString(), "scripts/audio/studio_live.py");
            process = builder.redirectError(ProcessBuilder.Redirect.DISCARD).start();
            commands = process.outputWriter(StandardCharsets.UTF_8);
            responses = new LinkedBlockingQueue<>();
            var child = process;
            var inbox = responses;
            Thread.ofVirtual().start(() -> receive(child, inbox));
            String reply = response(75);
            if (!reply.startsWith("READY ")) throw motorUnavailable();
            String plugins = reply.substring(6);
            instruments = plugins.isEmpty() ? List.of() : List.of(plugins.split("\t"));
        } catch (Exception e) { close(); throw e; }
    }
    private static void receive(Process child, BlockingQueue<String> inbox) {
        try (var reader = child.inputReader(StandardCharsets.UTF_8)) {
            for (String line; (line = reader.readLine()) != null;) {
                if (line.startsWith("REPIANO ")) inbox.add(line.substring(8));
            }
        } catch (IOException ignored) {
            // EOF and a broken command pipe both end this session.
        } finally {
            inbox.add("");
        }
    }
    private String response(int seconds) throws InterruptedException {
        String result = responses.poll(seconds, TimeUnit.SECONDS);
        if (result == null || result.isEmpty()) throw motorUnavailable();
        return result;
    }
    private static ResponseStatusException motorUnavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "El motor local de RePiano no respondió. Comprueba la instalación de audio y la salida del equipo.");
    }
    @PostMapping("/{id}")
    public synchronized Map<String,String> send(@PathVariable UUID id, @RequestBody Orden data, HttpServletRequest request) throws Exception {
        local(request);
        if (owner == null) throw motorUnavailable();
        if (!id.equals(owner)) throw new ResponseStatusException(HttpStatus.GONE, "Recuperando la sesión de audio.");
        String action = Objects.toString(data.accion(), ""), value = Objects.toString(data.valor(), "");
        boolean valid = switch (action) {
            case "configure", "patch", "prepare", "stage" -> value.length() <= 14_000_000 && value.startsWith("[")
                && value.indexOf('\t') < 0 && value.indexOf('\n') < 0 && value.indexOf('\r') < 0;
            case "stage-status", "activate", "activate-patch" -> value.matches("[0-9]{1,12}");
            case "controls" -> value.length() <= 16_384 && value.startsWith("[")
                && value.indexOf('\t') < 0 && value.indexOf('\n') < 0 && value.indexOf('\r') < 0;
            case "bend-range" -> value.matches("(?:[0-9]|1[0-9]|2[0-4])");
            case "midi" -> validMidi(value);
            case "level" -> value.matches("(?:0(?:\\.\\d{1,8})?|1(?:\\.0{1,8})?)");
            case "sustain" -> value.matches("[0-9]");
            case "effects" -> value.length() <= 1024 && value.startsWith("{")
                && value.indexOf('\t') < 0 && value.indexOf('\n') < 0 && value.indexOf('\r') < 0;
            case "recent-preset" -> value.isEmpty() || value.matches("[a-f0-9-]{36}");
            case "meters" -> value.isEmpty();
            case "edited" -> value.isEmpty() || value.equals("zone");
            case "open-editor", "close-editor", "snapshot", "saved", "rescan", "ping",
                "inventory", "refresh-inventory" -> value.isEmpty();
            default -> false;
        };
        if (!valid || data.canal()<0 || data.canal()>15)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        String result = forward(action, data.canal(), value);
        if (action.equals("rescan")) {
            // Keep the warm process inventory in sync with the scanned instruments.
            instruments = List.of(json.readValue(result, String[].class));
        } else if (action.equals("inventory") || action.equals("refresh-inventory")) {
            var updated = json.readTree(result).path("instrumentos");
            var labels = new ArrayList<String>(updated.size());
            updated.forEach(node -> labels.add(node.asString()));
            instruments = List.copyOf(labels);
        }
        used = System.nanoTime();
        return Map.of("valor", result);
    }
    private String forward(String action, int channel, String value) throws InterruptedException {
        String result;
        try {
            String verb = action.equals("midi") ? "midi-queue" : action;
            commands.write(String.join("\t", verb, Integer.toString(channel), value));
            commands.newLine();
            commands.flush();
            if (action.equals("midi")) return "";
            int timeout = switch (action) {
                case "configure", "patch", "rescan" -> 75;
                default -> 25;
            };
            result = response(timeout);
        } catch (IOException e) {
            close();
            throw motorUnavailable();
        } catch (InterruptedException | ResponseStatusException e) {
            close();
            throw e;
        }
        if (!result.startsWith("OK ")) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, result.startsWith("ERROR ") ? result.substring(6) : "El instrumento no respondió.");
        return result.substring(3);
    }
    private boolean validMidi(String input) {
        if (input.isEmpty() || input.length()>8192) return false;
        for (String m : input.split(";", -1)) {
            if (!m.matches("\\d{1,3},\\d{1,3},\\d{1,3}")) return false;
            String[] fields = m.split(",");
            int status = Integer.parseInt(fields[0]) >> 4;
            if (!(status == 8 || status == 9 || status == 11 || status == 14) || Integer.parseInt(fields[1])>127 || Integer.parseInt(fields[2])>127) return false;
        }
        return true;
    }
    @DeleteMapping("/{id}")
    public synchronized void stop(@PathVariable UUID id, HttpServletRequest request) throws IOException {
        local(request);
        if (id.equals(owner)) release();
    }
    private void release() {
        owner = null;
        try { forward("configure", 0, "[]"); }
        catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            close();
        } catch (ResponseStatusException e) { close(); }
    }
    private void close() {
        if (process != null) {
            process.destroyForcibly();
            try { process.waitFor(3,TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }
        owner = null; process = null; commands = null; responses = null;
        instruments = List.of();
    }
    @PreDestroy
    public synchronized void shutdown() { timer.shutdownNow(); close(); }
}
