# Memoria de RePiano para continuar en otro chat

**Corte de esta memoria:** 7 de noviembre de 2026. Documento elaborado a partir del código y los archivos locales disponibles. Describe el estado observado, no una garantía de que la base de datos remota tenga unos datos concretos ni una transcripción de conversaciones anteriores que no están disponibles aquí. Antes de modificar una función, leer sus archivos actuales: el código puede cambiar después de esta fecha.

## 1. Qué es y para qué sirve

RePiano es una aplicación personal para organizar repertorios de piano y guitarra. Permite guardar canciones, letras, acordes, material multimedia y notas de interpretación. Para piano registra además configuraciones del teclado Casio CT-S1000V; para guitarra registra ajustes del amplificador, rasgueos y tablaturas de solos. El propósito es consultar y recuperar cómo tocar una canción y cómo configurar el equipo.

La carpeta del proyecto ejecutable es `repiano/`, dentro del espacio de trabajo RePiano. La aplicación combina React en el navegador, una API Java con Spring Boot y PostgreSQL. Existe un perfil para usar una base de datos en Supabase; la interfaz y el backend se ejecutan localmente en la configuración documentada. No hay que confundir tener la base en la nube con tener la aplicación publicada en Internet.

### Instrucciones para el próximo chat

1. Usar este documento como mapa inicial y verificar los archivos relevantes antes de editar. No asumir que todas las decisiones históricas o deseos del usuario están reflejados aquí.
2. Preservar las canciones y configuraciones existentes. Evitar operaciones destructivas, importaciones o migraciones de datos sin entender primero la base de destino.
3. Mantener la distinción entre un dato vacío o desconocido y un valor cero o desactivado, especialmente en piano.
4. El frontend y el backend validan y representan datos relacionados: al cambiar acordes, solos, letras o configuraciones hay que revisar ambos lados y la compatibilidad con datos guardados.
5. Las contraseñas no pertenecen a este documento ni al código del navegador. Los respaldos y `.env.supabase` son privados.

## 2. Recorrido general

En Inicio se elige **Piano** o **Guitarra** y después una biblioteca: **Covers** o **Propias**. Las canciones se filtran por instrumento y categoría. La biblioteca permite buscar por nombre o artista sin distinguir tildes y presenta resultados paginados. Desde ella se consulta el detalle y se puede agregar, editar o duplicar una canción.

Cada canción tiene nombre, artista, categoría, instrumento, notas generales, enlaces multimedia, letra, acordes y, para guitarra, rasgueo y solos. Las configuraciones de piano y los parámetros de guitarra se guardan en estructuras relacionadas. La pantalla de detalle organiza la información según el instrumento.

Las rutas usan el fragmento de URL. Ejemplos: `/#repertorio`, `/#covers`, `/#propias`, `/#covers/nueva`, `/#covers/123/editar`, `/#covers/123/duplicar` y `/#acerca`. Guitarra usa el prefijo `guitarra/`, por ejemplo `/#guitarra/covers/nueva`. La interpretación exacta está en `frontend/src/routes.js`.

## 3. Agregar, editar, duplicar y guardar

`SongComposer.jsx` es el formulario por pasos compartido, adaptado al instrumento. `SongEditor.jsx` carga el detalle existente y lo transforma en datos iniciales del mismo formulario.

- **Piano:** Canción, Ajustes, Tonos, Knobs, Extras, Letras, Notas y Guardar.
- **Guitarra:** Canción, Letras, Volumen, Efectos, Solo, Notas y Guardar.
- **Agregar** envía `POST /api/canciones` con la canción y sus configuraciones.
- **Editar** carga `GET /api/canciones/{id}/detalle` y envía `PUT /api/canciones/{id}`. Se conserva el ID de la canción y, por tanto, su posición por ID. El backend sustituye sus configuraciones y relaciones internas dentro de una transacción: no debe suponerse que los IDs internos de configuración se conservan.
- **Duplicar** utiliza los datos de una canción como punto de partida y crea una nueva. Incluye letra, acordes, solos y demás datos preparados por `SongEditor.jsx`.
- El paso Guardar permite revisar antes de enviar. Si el servidor devuelve errores de validación, el formulario los asocia a sus campos y lleva al paso correspondiente.

Los borradores actuales se guardan en `localStorage`, separados por categoría e instrumento para canciones nuevas, por ID para edición y por ID de origen para duplicación. El código también intenta recuperar datos anteriores de `sessionStorage`. Tras un guardado correcto elimina ambas copias de la clave. **El README todavía habla solo de `sessionStorage`; el código es la referencia actual.** Si una conexión se corta después de enviar, conviene comprobar la biblioteca antes de volver a crear, porque el servidor podría haber guardado la canción.

## 4. Piano y Casio CT-S1000V

Una canción de piano tiene una o varias configuraciones, como Principal, introducción o coro. Una configuración reúne:

- Nombre, transpose, octava superior, tempo, layer, split, punto de división, vinculación K1/K2 y notas.
- Las partes `UPPER1`, `UPPER2` y `LOWER`, cada una con tono, octava, sustain, volumen y notas propios. Sustain se valida entre 0 y 9; las octavas entre -3 y 3. Transpose admite -12 a 12.
- Ajustes de las perillas K1, K2 y K3: función del catálogo, valor, partes afectadas, orden, asignación actual y notas. Puede existir historial, pero solo una asignación actual por perilla y configuración.
- Parámetros adicionales de nombre, valor, parte y notas para ajustes que no tienen un catálogo específico, como efectos, ritmo, DSP o tonos de letras.

El catálogo inicial documenta 802 tonos instrumentales y de batería y 24 funciones de perilla. Los rangos que no fueron confirmados quedan desconocidos; no se deben inventar. Un campo vacío se convierte en `null` cuando corresponde y no significa cero ni falso. La aplicación anota ajustes: no programa físicamente el teclado.

En el detalle se muestran las configuraciones y sus partes, tonos, perillas, extras y notas. Para cambiar las reglas o rangos, consultar `RepertorioService.java`, los modelos y las migraciones, además de comprobar el manual del equipo cuando haga falta.

## 5. Guitarra: volumen y efectos

La guitarra utiliza el mismo modelo general de canción. Sus controles de equipo se guardan como parámetros de una configuración llamada **Amplificador**. Volumen contiene `Volume`, `Treble`, `Bass` y `Middle`. Efectos contiene `Gain`, `Presence`, `Reverb`, `Chorus`, `Delay`, `Feedback`, `Compression` y `Tremolo`. Los controles trabajan en escala de 0 a 10, permiten decimales y en la vista de consulta se muestran los valores mayores que cero.

Estos valores son apuntes para ajustar un amplificador o equipo; no procesan el audio de la guitarra. Al editar se recuperan de los parámetros guardados. Archivos principales: `GuitarVolume.jsx`, `GuitarEffects.jsx` y `guitar-settings.js`.

## 6. Letras, acordes en línea y rasgueo

La letra es texto guardado en la canción. Un acorde escrito entre corchetes se coloca sobre el texto que sigue, por ejemplo `[C]Hola [G]mundo`. El analizador conserva espacios y separa las líneas; los corchetes se interpretan como marcas de acorde, excepto cuando coinciden con el nombre de un solo de guitarra guardado: en ese caso se inserta la tablatura correspondiente. La vista incluye desplazamiento automático con velocidades ajustables y una guía lateral de acordes guardados cuando existen.

En guitarra, el rasgueo es opcional. `D` representa movimiento hacia abajo y `U` hacia arriba; se admiten espacios, `|`, `·` y guiones como separadores. Se guarda normalizado a mayúsculas y se muestra como patrón. El backend limita el campo a 120 caracteres y valida sus símbolos.

La guía lateral se puede reordenar; ese orden es una preferencia local del navegador asociada a la canción y a la firma de los acordes, no una modificación del orden guardado en la base. Código: `Lyrics.jsx`, `lyrics.js` y `chord-order.js`.

## 7. Notas y acordes de piano

**Notas** es un campo de texto libre para indicaciones de la canción. Es diferente de las notas musicales que forman un acorde y de las notas particulares de una configuración o parte.

En el editor de acordes de piano se seleccionan teclas en un teclado visual de 30 notas MIDI, del 48 al 77. El sistema compara las clases de altura con fórmulas de acordes y propone nombres, incluidas alternativas; también permite asignar un nombre propio. Las tarjetas guardadas muestran las teclas y sus notas y permiten escuchar, editar o quitar el acorde. El límite general es 64 acordes por canción. El sonido de demostración se genera en el navegador con Web Audio.

Un acorde de piano se representa esencialmente como `{ nombre, notas }`, donde `notas` son números MIDI. El reconocimiento es una ayuda basada en las fórmulas presentes en `chords.js`, no una promesa de identificar cualquier interpretación armónica posible. Archivos: `ChordKeyboard.jsx`, `chords.js` y `useChordSound.js`.

## 8. Acordes de guitarra

El editor visual usa seis cuerdas en afinación estándar E2, A2, D3, G3, B3 y E4. Cada cuerda puede estar silenciada, al aire o pisada; se puede elegir traste y capotraste. El mástil llega al traste 24 y el capo va de 0 a 12. El sistema dibuja una cejilla cuando la posición cumple las condiciones implementadas. La biblioteca incluye posiciones abiertas y móviles, búsqueda y paginación. El README documenta 264 posiciones.

La detección compara las alturas con fórmulas armónicas, contempla inversiones y alternativas, y admite algunas extensiones sin quinta. El nombre detectado describe la posición sin transponer por el capo; el capo sí eleva las notas que suenan. Se pueden escuchar los acordes con una síntesis local de cuerda pulsada y rasgueo.

Un acorde de guitarra guarda `nombre`, `notas` MIDI, `cuerdas` y `capotraste`. En `cuerdas`, `-1` indica silenciada, `0` al aire y un número positivo la posición respecto del capo. El backend recalcula las notas esperadas a partir de afinación, posiciones y capo y exige que coincidan con las notas guardadas. No modificar una representación sin actualizar la otra. Archivos: `GuitarChordEditor.jsx`, `GuitarFretboard.jsx`, `guitar-chords.js` y `RepertorioService.java`.

## 9. Solos de guitarra y tablatura

Solo es una sección propia entre Efectos y Notas. Un solo tiene identidad y nombre únicos, seis cuerdas y una secuencia de posiciones. Se escribe seleccionando una celda y colocando un traste de 0 a 24. Las flechas desplazan el foco y Retroceso o Suprimir borran. Se pueden crear varios solos por canción, renombrarlos, quitarlos y deshacer cambios mientras se edita. El backend admite hasta 32, con nombres e IDs únicos y capo entre 0 y 12.

El editor comienza con 12 posiciones y permite añadir espacio con **Continuar debajo**. Se configuran tempo de 30 a 240 BPM, compás de 2, 3 o 4 pulsos y de una a ocho posiciones por pulso. Las notas alineadas en una columna suenan juntas; una posición vacía no dispara una nota. Antes de reducir divisiones hay que retirar las notas que se perderían. Las líneas de compás pueden añadirse, moverse o eliminarse; la opción de mover con acordes desplaza también el contenido posterior. El editor permite distintos anchos de las filas.

Se seleccionan notas con Command/Ctrl + clic o con un rectángulo arrastrado desde un espacio vacío. Se pueden mover juntas por arrastre, con Alt + flechas o desde el menú contextual. Se conservan las distancias y solo se sustituyen notas en los destinos ocupados. Deshacer recupera la operación. El cursor cerca de un borde desplaza la tablatura durante el arrastre.

**Reproducir, pausar, reanudar y detener** usan una síntesis de cuerda con Web Audio. La línea de reproducción se sincroniza con el reloj del audio; se puede buscar una posición en la franja superior. El capo modifica el sonido sin cambiar los trastes escritos. El vibrato se define por un tramo y afecta también a cuerdas que siguen resonando. Editar la partitura detiene la reproducción para mantener la sincronización.

Para insertar un solo en Letras, escribir su nombre entre corchetes, por ejemplo `[solo]`, o usar **Insertar en Letras**. El analizador encuentra los nombres guardados y muestra la tablatura completa, incluidas continuaciones. Al renombrar, el editor actualiza sus referencias. La tablatura también se puede consultar en la sección Solo de la canción. Hay una opción de cargar un ejemplo concreto incluido en el proyecto; no representa automáticamente la transcripción de cualquier canción.

Los solos se guardan en `canciones.solos` como JSONB. La estructura `Solo` incluye `id`, `nombre`, `cuerdas`, `capotraste`, `tempo`, `pulsos`, `divisiones`, `vibratos`, `saltos`, `barras` y `anchos`. Algunos campos pueden faltar en datos anteriores; existen valores por defecto y constructores de compatibilidad. `cuerdas` contiene seis listas y el número de columnas debe coincidir con la suma de divisiones. `saltos` describe continuaciones, `barras` líneas y `anchos` el ancho de las filas. Ver la validación real en `modelo/Solo.java` antes de transformar datos.

Archivos clave: `GuitarSolo.jsx`, `guitar-solos.js`, `useSoloSections.js`, `useTabSelection.js`, `useSoloPlayback.js`, `solo-audio.js` y `guitar-solos.test.js`. Hay pruebas de navegador específicas en `frontend/tests/`.

## 10. Enlaces y material multimedia

Una canción admite una lista ordenada de enlaces, almacenada en `videoUrl` como texto separado por saltos de línea. El editor ofrece vista previa. Según la URL, el frontend reconoce contenido compatible de YouTube, Google Drive, SoundCloud, Spotify y Apple Music. Los enlaces cortos de SoundCloud se resuelven mediante oEmbed; el código valida el origen del reproductor resultante. La disponibilidad y reproducción de contenido externo dependen del proveedor y de los permisos del contenido. Archivos: `video.js`, `MediaLinksEditor.jsx`, `MediaPlayer.jsx` y `servicio/VideoEnlace.java`.

## 11. Arquitectura, persistencia y API

**Frontend:** React con Vite, JavaScript, Motion y estilos CSS. `App.jsx` organiza la navegación; `Library.jsx` lista y muestra el detalle; `SongComposer.jsx` concentra el formulario; `api.js` centraliza peticiones y reutiliza la carga de catálogos. Vite redirige `/api` al backend en desarrollo. En compilación genera recursos estáticos en `src/main/resources/static/`, servidos por Spring Boot.

**Backend:** Java 21, Maven, Spring Boot, Spring Data JPA y controlador PostgreSQL. Los controladores exponen HTTP, `RepertorioService` valida y guarda transaccionalmente, los repositorios acceden a las entidades. El DTO `CancionSolicitud` representa la entrada completa. Las entidades están en `src/main/java/com/ica/repiano/modelo/`.

**Base:** `canciones` se relaciona con `configuraciones`; cada configuración puede tener `partes_configuracion`, `ajustes_perilla` y `parametros_adicionales`. `tonos` y `funciones_perilla` son catálogos. Letra, enlaces, instrumento y rasgueo son campos de canción; acordes y solos usan JSONB. Las migraciones de Supabase están en `supabase/migrations/` y también hay scripts SQL locales en `sql/`. El arranque ejecuta `db/instrumento.sql`; no asumir que sustituye a todas las migraciones versionadas.

| Método y ruta | Uso |
| --- | --- |
| `GET /api/canciones` | Lista canciones ordenadas por ID. |
| `GET /api/canciones/{id}/detalle` | Canción con configuraciones, partes, perillas y parámetros. |
| `GET /api/canciones/{id}/configuraciones` | Resumen de configuraciones de la canción. |
| `POST /api/canciones` | Crea canción y relaciones; responde 201. |
| `PUT /api/canciones/{id}` | Actualiza la canción y reconstruye sus relaciones en una transacción. |
| `GET /api/catalogos` | Devuelve tonos y funciones de perilla. |

Errores de validación: HTTP 400 con mensaje y, cuando corresponde, mapa `campos`; canción inexistente: 404. No se observa un endpoint de eliminación en los controladores revisados. El backend impide cambiar el instrumento de una canción existente.

## 12. Ejecución y pruebas

Desde `repiano/`, con Java 21, Node, PostgreSQL accesible y credenciales configuradas:

```sh
npm --prefix frontend ci
npm --prefix frontend run build
./mvnw spring-boot:run
```

El perfil local usa por defecto `jdbc:postgresql://localhost:5432/repiano`, `DB_USER=postgres` y requiere `DB_PASSWORD`. Se puede configurar `DB_URL`. La estructura debe existir: `spring.jpa.hibernate.ddl-auto=validate` valida, no crea automáticamente todo el esquema.

Para el perfil Supabase, el README indica configurar `.env.supabase` con `DB_PASSWORD`, compilar y ejecutar `./scripts/run-supabase.sh`; el perfil escucha en `127.0.0.1`, usa SSL y un pool pequeño. No incluir credenciales en chats ni en archivos versionados. Revisar la configuración y migraciones vigentes antes de conectar o modificar una base real. La importación inicial fue documentada en `supabase/IMPORTACION.md`; sus conteos son históricos, no datos actuales. No volver a importar un respaldo local encima de datos de nube que ya evolucionaron.

Para desarrollo del frontend: `npm --prefix frontend run dev`, con backend disponible en el puerto 8080. Las pruebas unitarias frontend se ejecutan con `npm --prefix frontend test`; las Java con `./mvnw test`, teniendo presente que algunas requieren base de datos configurada. Los archivos de `frontend/tests/` contienen comprobaciones de navegador para el editor de solos; revisar sus requisitos antes de ejecutarlas. Este documento no afirma que se hayan ejecutado pruebas durante su creación.

## 13. Mapa rápido de archivos

| Necesidad | Archivos iniciales |
| --- | --- |
| Navegación e instrumento | `frontend/src/App.jsx`, `routes.js` |
| Biblioteca y detalle | `frontend/src/Library.jsx` |
| Crear y editar | `frontend/src/SongComposer.jsx`, `SongEditor.jsx` |
| Letras, rasgueo y guía | `frontend/src/Lyrics.jsx`, `lyrics.js`, `chord-order.js` |
| Acordes de piano | `frontend/src/ChordKeyboard.jsx`, `chords.js` |
| Acordes de guitarra | `frontend/src/GuitarChordEditor.jsx`, `GuitarFretboard.jsx`, `guitar-chords.js` |
| Solos y reproducción | `frontend/src/GuitarSolo.jsx`, `guitar-solos.js`, hooks de selección y audio |
| API y reglas | `controlador/`, `servicio/RepertorioService.java`, `dto/CancionSolicitud.java` |
| Entidades y base | `modelo/`, `repositorio/`, `supabase/migrations/`, `sql/` |
| Guía previa e importación | `README.md`, `supabase/IMPORTACION.md` |

## 14. Límites y precauciones para trabajo futuro

- Esta memoria procede de los archivos disponibles; no recupera conversaciones anteriores ni conoce intenciones no escritas. Si el comportamiento deseado y el código difieren, confirmar el objetivo con el usuario.
- El README contiene información histórica y al menos una diferencia comprobada sobre los borradores. Contrastar siempre con el código y las migraciones vigentes. También referencia un script `sql/04_sustain_partes.sql` que no aparece en la lista actual de `sql/`; verificar el esquema real antes de seguir instrucciones antiguas.
- El JSONB de acordes y solos ya puede contener datos de versiones anteriores. Conservar compatibilidad y comprobar tanto lectura como edición, duplicación y guardado al cambiar su formato.
- Guardar una edición reconstruye relaciones internas; cualquier integración futura que dependa de sus IDs debe contemplarlo.
- Los ajustes de amplificador son anotaciones y el audio de acordes y solos es sintético; no confundirlos con una grabación o simulación fiel del equipo.
- No se verificó el estado actual de Supabase, despliegues ni contenido de canciones. Los ejemplos y conteos históricos no deben tratarse como datos vivos.
