package com.ica.repiano.servicio;

import com.ica.repiano.dto.CancionSolicitud;
import com.ica.repiano.dto.CancionSolicitud.*;
import com.ica.repiano.modelo.*;
import com.ica.repiano.repositorio.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@Service
public class RepertorioService {
    private final CancionRepository canciones;
    private final ConfiguracionRepository configuraciones;
    private final ParteConfiguracionRepository partes;
    private final AjustePerillaRepository knobs;
    private final ParametroAdicionalRepository parametros;
    private final TonoRepository tonos;
    private final FuncionPerillaRepository funciones;

    public RepertorioService(CancionRepository canciones, ConfiguracionRepository configuraciones,
            ParteConfiguracionRepository partes, AjustePerillaRepository knobs,
            ParametroAdicionalRepository parametros, TonoRepository tonos, FuncionPerillaRepository funciones) {
        this.canciones = canciones; this.configuraciones = configuraciones; this.partes = partes;
        this.knobs = knobs; this.parametros = parametros; this.tonos = tonos; this.funciones = funciones;
    }

    public static class DatosInvalidos extends RuntimeException {
        private final Map<String, String> campos;
        public DatosInvalidos(Map<String, String> campos) { super("Revisa los campos indicados."); this.campos = campos; }
        public Map<String, String> getCampos() { return campos; }
    }
    private static <T> List<T> lista(List<T> valor) { return valor == null ? List.of() : valor; }
    private static String limpiar(String valor) { return valor == null || valor.isBlank() ? null : valor.trim(); }
    private static void texto(Map<String, String> errores, String campo, String valor, boolean requerido, int maximo) {
        if (requerido && limpiar(valor) == null) errores.put(campo, "Este campo es obligatorio.");
        else if (valor != null && valor.length() > maximo) errores.put(campo, "Usa como máximo " + maximo + " caracteres.");
    }
    private static void rango(Map<String, String> errores, String campo, Integer valor, int minimo, int maximo) {
        if (valor != null && (valor < minimo || valor > maximo)) errores.put(campo, "El valor debe estar entre " + minimo + " y " + maximo + ".");
    }

    private void validar(CancionSolicitud solicitud) {
        Map<String, String> errores = new LinkedHashMap<>();
        texto(errores, "nombre", solicitud.nombre(), true, 255);
        texto(errores, "artista", solicitud.artista(), false, 255);
        texto(errores, "notas", solicitud.notas(), false, 10000);
        texto(errores, "videoUrl", solicitud.videoUrl(), false, 41000);
        texto(errores, "letra", solicitud.letra(), false, 50000);
        texto(errores, "rasgueo", solicitud.rasgueo(), false, 120);
        if (solicitud.rasgueo() != null && !solicitud.rasgueo().matches("[DUdu\\s|·-]*"))
            errores.put("rasgueo", "Usa D para abajo y U para arriba. Separa grupos con espacios, |, · o guiones.");
        if (solicitud.acordes() != null) {
            if (solicitud.acordes().size() > 64) errores.put("acordes", "Guarda como máximo 64 acordes.");
            for (var acorde : solicitud.acordes()) {
                if (!acordeValido(acorde, solicitud.instrumento()))
                    errores.put("acordes", "Revisa el nombre, las notas y la posición de tus acordes.");
            }
        }
        String errorEnlaces = VideoEnlace.errorLista(solicitud.videoUrl());
        if (errorEnlaces != null) errores.put("videoUrl", errorEnlaces);
        if (!List.of("covers", "propias").contains(Objects.toString(solicitud.categoria(), ""))) errores.put("categoria", "Elige Covers o Propias.");
        String instrumento = Objects.toString(solicitud.instrumento(), "piano");
        boolean guitarra = instrumento.equals("guitarra");
        validarSolos(errores, instrumento, solicitud.solos(), solicitud.soloPiano(), solicitud.solosPiano(), solicitud.soloPianoPredeterminado());
        if (!List.of("piano", "guitarra").contains(instrumento)) errores.put("instrumento", "Elige Piano o Guitarra.");
        List<ConfiguracionDatos> configs = lista(solicitud.configuraciones());
        if (guitarra) for (var c : configs) {
            if (c == null) continue;
            if (!lista(c.partes()).isEmpty() || !lista(c.knobs()).isEmpty()) errores.put("configuraciones", "La guitarra no utiliza partes de teclado.");
            for (var p : lista(c.parametros())) {
                if (p == null) continue;
                try {
                    double valor = Double.parseDouble(p.valor());
                    if (!Double.isFinite(valor) || valor < 0 || valor > 10) throw new NumberFormatException();
                } catch (Exception e) { errores.put("configuraciones.0.parametros", "Los efectos deben estar entre 0 y 10."); }
            }
        }
        if ((!guitarra && configs.isEmpty()) || configs.size() > 20) errores.put("configuraciones", "Añade entre 1 y 20 configuraciones.");
        for (int i = 0; i < configs.size(); i++) {
            ConfiguracionDatos c = configs.get(i); String base = "configuraciones." + i;
            if (c == null) { errores.put(base, "La configuración no puede estar vacía."); continue; }
            texto(errores, base + ".nombre", c.nombre(), true, 255);
            texto(errores, base + ".notas", c.notas(), false, 10000);
            texto(errores, base + ".puntoDivision", c.puntoDivision(), false, 255);
            rango(errores, base + ".transpose", c.transpose(), -12, 12);
            rango(errores, base + ".octavaSuperior", c.octavaSuperior(), -3, 3);
            if (c.tempo() != null && c.tempo() <= 0) errores.put(base + ".tempo", "El tempo debe ser positivo.");
            Set<String> usadas = new HashSet<>();
            if (lista(c.partes()).size() > 3) errores.put(base + ".partes", "Solo existen UPPER1, UPPER2 y LOWER.");
            for (int j = 0; j < lista(c.partes()).size(); j++) {
                ParteDatos p = c.partes().get(j); String key = base + ".partes." + j;
                if (p == null) { errores.put(key, "Parte vacía."); continue; }
                if (!List.of("UPPER1", "UPPER2", "LOWER").contains(Objects.toString(p.parte(), "")) || !usadas.add(p.parte())) errores.put(key + ".parte", "Selecciona una parte válida y no repetida.");
                rango(errores, key + ".octava", p.octava(), -3, 3);
                rango(errores, key + ".sustain", p.sustain(), 0, 9);
                if (p.tonoNumero() != null && !tonos.existsById(p.tonoNumero())) errores.put(key + ".tonoNumero", "Ese tono no existe en el catálogo.");
                texto(errores, key + ".notas", p.notas(), false, 10000);
            }
            if (lista(c.knobs()).size() > 100) errores.put(base + ".knobs", "Máximo 100 ajustes por configuración.");
            Set<String> actuales = new HashSet<>();
            for (int j = 0; j < lista(c.knobs()).size(); j++) {
                KnobDatos k = c.knobs().get(j); String key = base + ".knobs." + j;
                if (k == null) { errores.put(key, "Ajuste vacío."); continue; }
                if (!List.of("K1", "K2", "K3").contains(Objects.toString(k.perilla(), ""))) errores.put(key + ".perilla", "Elige K1, K2 o K3.");
                if (Boolean.TRUE.equals(k.asignacionActual()) && !actuales.add(k.perilla())) errores.put(key + ".asignacionActual", "Solo puede haber una asignación actual por perilla.");
                FuncionPerilla f = k.funcionId() == null ? null : funciones.findById(k.funcionId()).orElse(null);
                if (f == null) errores.put(key + ".funcionId", "Elige una función del catálogo.");
                if (k.valor() == null) errores.put(key + ".valor", "Anota el valor de la perilla.");
                else if (f != null && ((f.getMinimo() != null && k.valor() < f.getMinimo()) || (f.getMaximo() != null && k.valor() > f.getMaximo()))) errores.put(key + ".valor", "El valor está fuera del rango documentado de esta función.");
                texto(errores, key + ".notas", k.notas(), false, 10000);
            }
            if (lista(c.parametros()).size() > 100) errores.put(base + ".parametros", "Máximo 100 parámetros por configuración.");
            for (int j = 0; j < lista(c.parametros()).size(); j++) {
                ParametroDatos p = c.parametros().get(j); String key = base + ".parametros." + j;
                if (p == null) { errores.put(key, "Parámetro vacío."); continue; }
                texto(errores, key + ".nombre", p.nombre(), true, 255);
                texto(errores, key + ".valor", p.valor(), true, 255);
                texto(errores, key + ".parte", p.parte(), false, 255);
                texto(errores, key + ".notas", p.notas(), false, 10000);
            }
        }
        if (!errores.isEmpty()) throw new DatosInvalidos(errores);
    }

    public static void validarSolos(Map<String, String> errores, String instrumento, List<Solo> solos,
            SoloPiano soloPiano, List<SoloPiano> solosPiano, String predeterminado) {
        boolean guitarra = "guitarra".equals(instrumento);
        if (soloPiano != null && (guitarra || !soloPiano.valido()))
            errores.put("soloPiano", "Revisa las notas, los canales y los colores del solo de piano (máximo una hora y 100 000 notas).");
        if (solos != null) {
            Set<String> nombresSolos = new HashSet<>();
            Set<String> idsSolos = new HashSet<>();
            if ((!guitarra && !solos.isEmpty()) || solos.size() > 32)
                errores.put("solos", "Guarda hasta 32 solos por canción de guitarra.");
            for (Solo solo : solos) {
                if (solo == null || solo.nombre() == null || solo.nombre().isBlank() || solo.nombre().length() > 60
                        || solo.nombre().matches("(?s).*[\\[\\]\\r\\n].*")
                        || !nombresSolos.add(solo.nombre().trim().toLowerCase(Locale.ROOT))
                        || solo.id() == null || solo.id().isBlank() || solo.id().length() > 60 || !idsSolos.add(solo.id())
                        || (solo.capotraste() != null && (solo.capotraste() < 0 || solo.capotraste() > 12))
                        || !solo.partituraValida())
                    errores.put("solos", "Revisa el nombre único, las seis cuerdas, los trastes de 0 a 24, el tempo y las divisiones del solo.");
            }
        }
        if (solosPiano != null) {
            Set<String> ids = new HashSet<>();
            Set<String> nombres = new HashSet<>();
            if (solosPiano.size() > 32 || guitarra && !solosPiano.isEmpty()) errores.put("solosPiano", "Guarda hasta 32 solos por canción de piano.");
            for (var solo : solosPiano) {
                if (solo == null || !solo.valido() || solo.id() == null || !ids.add(solo.id())
                        || solo.nombre().isBlank() || !nombres.add(solo.nombre().trim().toLowerCase(Locale.ROOT)))
                    errores.put("solosPiano", "Revisa los nombres únicos, las notas, los enlaces y las líneas de reemplazo de tus solos.");
            }
            if (!solosPiano.isEmpty() && !ids.contains(predeterminado) || solosPiano.isEmpty() && predeterminado != null)
                errores.put("soloPianoPredeterminado", "Selecciona un solo predeterminado de esta canción.");
        }
    }

    private static boolean acordeValido(Acorde acorde, String instrumento) {
        if (acorde == null || acorde.nombre() == null || acorde.nombre().isBlank() || acorde.nombre().length() > 60
                || acorde.notas() == null || acorde.notas().isEmpty()) return false;
        if (acorde.cuerdas() == null) {
            return acorde.capotraste() == null && acorde.notas().size() <= 30
                    && acorde.notas().stream().noneMatch(n -> n == null || n < 48 || n > 77)
                    && acorde.notas().stream().distinct().count() == acorde.notas().size();
        }
        if (!"guitarra".equals(instrumento) || acorde.cuerdas().size() != 6 || acorde.capotraste() == null
                || acorde.capotraste() < 0 || acorde.capotraste() > 12 || acorde.notas().size() > 6) return false;
        int capo = acorde.capotraste();
        if (acorde.cuerdas().stream().anyMatch(f -> f == null || f < -1 || f + capo > 24)) return false;
        int[] afinacion = {40, 45, 50, 55, 59, 64};
        List<Integer> esperadas = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            int traste = acorde.cuerdas().get(i);
            if (traste >= 0) esperadas.add(afinacion[i] + capo + traste);
        }
        Collections.sort(esperadas);
        return esperadas.equals(acorde.notas());
    }

    @Transactional
    public Cancion guardar(CancionSolicitud solicitud) {
        validar(solicitud);
        Cancion cancion = new Cancion();
        return guardarDatos(cancion, solicitud);
    }

    @Transactional
    public Cancion actualizar(Long id, CancionSolicitud solicitud) {
        Cancion cancion = canciones.bloquear(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canción no encontrada"));
        validar(solicitud);
        boolean cambiaSolosGuardados = solicitud.solos() != null && !cancion.getSolos().isEmpty()
                && !Objects.equals(solicitud.solos(), cancion.getSolos())
                || solicitud.solosPiano() != null && !cancion.getSolosPiano().isEmpty()
                && !Objects.equals(solicitud.solosPiano(), cancion.getSolosPiano())
                || solicitud.solosPiano() == null && solicitud.soloPiano() != null && cancion.getSoloPiano() != null
                && !Objects.equals(solicitud.soloPiano(), cancion.getSoloPiano());
        if (solicitud.revisionSolos() == null && cambiaSolosGuardados)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Actualiza RePiano antes de sustituir solos guardados. Tu borrador se conserva.");
        if (solicitud.revisionSolos() != null && solicitud.revisionSolos() != cancion.getRevisionSolos())
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Otra pestaña modificó los solos. Conserva tu copia y vuelve a abrir la canción.");
        if (solicitud.instrumento() != null && !solicitud.instrumento().equals(cancion.getInstrumento()))
            throw new DatosInvalidos(Map.of("instrumento", "Conserva el instrumento original de la canción."));
        for (Configuracion config : configuraciones.findByCancionIdOrderByIdAsc(id)) {
            partes.deleteAll(partes.findByConfiguracionIdOrderByIdAsc(config.getId()));
            knobs.deleteAll(knobs.findByConfiguracionIdOrderByIdAsc(config.getId()));
            parametros.deleteAll(parametros.findByConfiguracionIdOrderByIdAsc(config.getId()));
            configuraciones.delete(config);
        }
        configuraciones.flush();
        return guardarDatos(cancion, solicitud);
    }

    private Cancion guardarDatos(Cancion cancion, CancionSolicitud solicitud) {
        cancion.setNombre(limpiar(solicitud.nombre())); cancion.setArtista(limpiar(solicitud.artista()));
        if (solicitud.instrumento() != null) cancion.setInstrumento(solicitud.instrumento());
        cancion.setCategoria(solicitud.categoria()); cancion.setNotas(limpiar(solicitud.notas()));
        cancion.setVideoUrl(limpiar(String.join("\n", VideoEnlace.lista(solicitud.videoUrl()))));
        cancion.setLetra(limpiar(solicitud.letra()));
        cancion.setRasgueo(solicitud.rasgueo() == null ? null : limpiar(solicitud.rasgueo().toUpperCase(Locale.ROOT)));
        if (solicitud.soloPiano() != null) cancion.setSoloPiano(solicitud.soloPiano().ordenado());
        if (solicitud.acordes() != null) cancion.setAcordes(List.copyOf(solicitud.acordes()));
        if (solicitud.solos() != null) cancion.setSolos(solicitud.solos().stream()
                .map(solo -> new Solo(solo.id(), solo.nombre().trim(), solo.cuerdas(), solo.capotraste(), solo.tempo(), solo.pulsos(), solo.divisiones(), solo.vibratos(), solo.saltos(), solo.barras(), solo.anchos(), solo.denominador())).toList());
        if (solicitud.solosPiano() != null) {
            cancion.setSolosPiano(solicitud.solosPiano().stream().map(SoloPiano::ordenado).toList());
            cancion.setSoloPianoPredeterminado(solicitud.soloPianoPredeterminado());
            cancion.setSoloPiano(cancion.getSolosPiano().stream().filter(s -> s.id().equals(cancion.getSoloPianoPredeterminado())).findFirst().orElse(null));
        }
        cancion.setRevisionSolos(cancion.getRevisionSolos() + 1);
        canciones.save(cancion);
        for (ConfiguracionDatos c : lista(solicitud.configuraciones())) {
            Configuracion config = new Configuracion();
            config.setCancion(cancion); config.setNombre(limpiar(c.nombre())); config.setTranspose(c.transpose());
            config.setOctavaSuperior(c.octavaSuperior()); config.setLayer(c.layer()); config.setSplit(c.split());
            config.setPuntoDivision(limpiar(c.puntoDivision())); config.setVinculacionK1K2(c.vinculacionK1K2());
            config.setTempo(c.tempo()); config.setNotas(limpiar(c.notas())); configuraciones.save(config);
            for (ParteDatos p : lista(c.partes())) {
                ParteConfiguracion parte = new ParteConfiguracion(); parte.setConfiguracion(config); parte.setParte(p.parte());
                parte.setTono(p.tonoNumero() == null ? null : tonos.getReferenceById(p.tonoNumero()));
                parte.setOctava(p.octava()); parte.setSustain(p.sustain()); parte.setVolumen(p.volumen()); parte.setNotas(limpiar(p.notas())); partes.save(parte);
            }
            for (KnobDatos k : lista(c.knobs())) {
                AjustePerilla knob = new AjustePerilla(); knob.setConfiguracion(config); knob.setPerilla(k.perilla());
                knob.setFuncion(funciones.getReferenceById(k.funcionId())); knob.setValor(k.valor());
                knob.setUpper1(k.upper1()); knob.setUpper2(k.upper2()); knob.setLower(k.lower());
                knob.setOrden(k.orden()); knob.setAsignacionActual(k.asignacionActual()); knob.setNotas(limpiar(k.notas())); knobs.save(knob);
            }
            for (ParametroDatos p : lista(c.parametros())) {
                ParametroAdicional parametro = new ParametroAdicional(); parametro.setConfiguracion(config);
                parametro.setNombre(limpiar(p.nombre())); parametro.setValor(limpiar(p.valor()));
                parametro.setParte(limpiar(p.parte())); parametro.setNotas(limpiar(p.notas())); parametros.save(parametro);
            }
        }
        return cancion;
    }

    public record Detalle(Cancion cancion, List<ConfiguracionDatos> configuraciones) {}
    @Transactional(readOnly = true)
    public Detalle detalle(Long id) {
        Cancion cancion = canciones.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canción no encontrada"));
        return new Detalle(cancion, configuraciones.findByCancionIdOrderByIdAsc(id).stream().map(c -> new ConfiguracionDatos(
                c.getNombre(), c.getTranspose(), c.getOctavaSuperior(), c.getLayer(), c.getSplit(), c.getPuntoDivision(),
                c.getVinculacionK1K2(), c.getTempo(), c.getNotas(),
                partes.findByConfiguracionIdOrderByIdAsc(c.getId()).stream().map(p -> new ParteDatos(p.getParte(), p.getTono() == null ? null : p.getTono().getNumero(), p.getOctava(), p.getSustain(), p.getVolumen(), p.getNotas())).toList(),
                knobs.findByConfiguracionIdOrderByIdAsc(c.getId()).stream().map(k -> new KnobDatos(k.getPerilla(), k.getFuncion().getId(), k.getValor(), k.getUpper1(), k.getUpper2(), k.getLower(), k.getOrden(), k.getAsignacionActual(), k.getNotas())).toList(),
                parametros.findByConfiguracionIdOrderByIdAsc(c.getId()).stream().map(p -> new ParametroDatos(p.getNombre(), p.getValor(), p.getParte(), p.getNotas())).toList()
        )).toList());
    }
}
