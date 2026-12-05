package com.ica.repiano.controlador;

import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.net.InetAddress;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.*;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import tools.jackson.databind.ObjectMapper;
import org.springframework.http.ResponseEntity;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@ConditionalOnProperty(name = "repiano.local-audio", havingValue = "true", matchIfMissing = true)
public class StudioPluginsController {
    public record Plugin(String nombre, String formato) {}
    public record Inventario(Set<Plugin> plugins, int carpetas, int omitidas) {}

    private final Semaphore render = new Semaphore(1);
    private final ObjectMapper json;
    public StudioPluginsController(ObjectMapper json) { this.json = json; }

    static void soloLocal(HttpServletRequest request) throws IOException {
        if (!InetAddress.getByName(request.getRemoteAddr()).isLoopbackAddress()
                || !Set.of("localhost","127.0.0.1","[::1]","::1").contains(request.getServerName())
                || request.getHeader("Forwarded") != null || request.getHeader("X-Forwarded-For") != null)
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    @GetMapping("/api/studio/plugins")
    public Inventario escanear(HttpServletRequest request) throws IOException {
        soloLocal(request);
        return inventario(new HashMap<>());
    }

    private Inventario inventario(Map<Plugin, Path> archivos) throws IOException {
        var roots = new ArrayList<Path>();
        String os = System.getProperty("os.name").toLowerCase(Locale.ROOT);
        Path home = Path.of(System.getProperty("user.home"));
        if (os.contains("mac")) {
            for (Path base : List.of(Path.of("/Library/Audio/Plug-Ins"), home.resolve("Library/Audio/Plug-Ins")))
                for (String folder : List.of("Components","VST3","VST","CLAP")) roots.add(base.resolve(folder));
        } else if (os.contains("win")) {
            for (String key : List.of("ProgramFiles","ProgramFiles(x86)")) {
                String base = System.getenv(key);
                if (base != null) for (String folder : List.of("Common Files/VST3","Common Files/CLAP","VstPlugins","Steinberg/VstPlugins"))
                    roots.add(Path.of(base, folder));
            }
        } else {
            for (String format : List.of("vst3","vst","clap","lv2")) {
                roots.add(home.resolve("." + format));
                roots.add(Path.of("/usr/lib",format));
                roots.add(Path.of("/usr/local/lib",format));
            }
        }
        var plugins = new TreeSet<Plugin>(Comparator.comparing(Plugin::nombre).thenComparing(Plugin::formato));
        int count = 0;
        int[] skipped = {0};
        for (Path root : roots) {
            if (!Files.isDirectory(root)) continue;
            count++;
            Files.walkFileTree(root, Set.of(), 6, new SimpleFileVisitor<>() {
                private boolean plugin(Path path) {
                    String file = path.getFileName().toString();
                    int dot = file.lastIndexOf('.');
                    if (dot <= 0 || file.startsWith(".")) return false;
                    String ext = file.substring(dot + 1).toLowerCase(Locale.ROOT);
                    String format = switch (ext) {
                        case "component" -> "AU";
                        case "vst", "so", "dll" -> "VST";
                        case "vst3", "lv2", "clap" -> ext.toUpperCase(Locale.ROOT);
                        default -> null;
                    };
                    if (format != null) {
                        Plugin item = new Plugin(file.substring(0,dot), format);
                        plugins.add(item);
                        if (!Files.isSymbolicLink(path)) archivos.putIfAbsent(item, path);
                    }
                    return format != null;
                }
                @Override public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes attrs) {
                    return !dir.equals(root) && plugin(dir) ? FileVisitResult.SKIP_SUBTREE : FileVisitResult.CONTINUE;
                }
                @Override public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) {
                    plugin(file);
                    return FileVisitResult.CONTINUE;
                }
                @Override public FileVisitResult visitFileFailed(Path file, IOException failure) {
                    skipped[0]++;
                    return FileVisitResult.CONTINUE;
                }
            });
        }
        return new Inventario(plugins, count, skipped[0]);
    }

    public record Nota(int s, int p, double l, double v) {}
    public record Render(Plugin plugin, double bpm, List<Nota> notes, String pcm) {}

    @PostMapping(value = "/api/studio/plugins/render", consumes = "application/json")
    public ResponseEntity<?> procesar(HttpServletRequest request, @RequestBody Render datos) throws IOException, InterruptedException {
        soloLocal(request);
        if (datos.plugin() == null || !Set.of("VST3", "AU").contains(datos.plugin().formato())
                || !Double.isFinite(datos.bpm()) || datos.bpm() < 40 || datos.bpm() > 300
                || datos.notes() == null || datos.notes().size() > 2048
                || datos.notes().stream().anyMatch(n -> n == null || n.s() < 0 || n.s() > 127 || n.p() < 0 || n.p() > 127
                    || !(n.l() >= 0.1 && n.l() <= 128 && n.v() > 0 && n.v() <= 1))
                || (datos.pcm() != null && datos.pcm().length() > 1764000))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var archivos = new HashMap<Plugin, Path>();
        inventario(archivos);
        Path plugin = archivos.get(datos.plugin());
        if (plugin == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        Path python = Path.of(System.getProperty("os.name").startsWith("Windows") ? ".venv-audio/Scripts/python.exe" : ".venv-audio/bin/python");
        if (!Files.isExecutable(python)) return ResponseEntity.status(503).body(Map.of("message", "Prepara el entorno de audio local para renderizar plugins."));
        if (!render.tryAcquire()) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        Path input = null, output = null;
        Process process = null;
        try {
            input = Files.createTempFile("studio-notas-", ".json");
            output = Files.createTempFile("studio-audio-", ".wav");
            Files.writeString(input, json.writeValueAsString(datos));
            process = new ProcessBuilder(python.toString(), "scripts/audio/studio_plugin.py", plugin.toString(), input.toString(), output.toString())
                    .redirectError(ProcessBuilder.Redirect.DISCARD).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
            if (!process.waitFor(35, TimeUnit.SECONDS))
                return ResponseEntity.status(504).body(Map.of("message", "El plugin no respondió. Comprueba su licencia y vuelve a probar."));
            if (process.exitValue() != 0) {
                String mensaje = switch (process.exitValue()) {
                    case 3 -> "Este módulo es un efecto. Selecciona un canal con una muestra de audio.";
                    case 4 -> "El plugin devolvió silencio. Comprueba el preset y la activación del instrumento.";
                    default -> "No se pudo abrir el plugin. Comprueba el entorno de audio, su formato y su activación.";
                };
                return ResponseEntity.unprocessableEntity().body(Map.of("message", mensaje));
            }
            return ResponseEntity.ok().header("Content-Type", "audio/wav").body(Files.readAllBytes(output));
        } finally {
            if (process != null && process.isAlive()) process.destroyForcibly().waitFor();
            render.release();
            if (input != null) Files.deleteIfExists(input);
            if (output != null) Files.deleteIfExists(output);
        }
    }
}
