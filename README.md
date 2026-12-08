# RePiano

Base para guardar configuraciones del Casio CT-S1000V por canción. Java 21, Maven, Spring Boot, JPA y PostgreSQL. Las clases están en `modelo` y sus repositorios en `repositorio`. Incluye una interfaz React con un piano de partículas, navegación animada y una API para guardar y consultar canciones con sus configuraciones completas.

## Iniciar en Windows

Abre la carpeta que contiene `pom.xml`, `frontend/` y `mvnw.cmd`.
Necesitas Java 21 o superior, Node.js y `.env.supabase` en esa carpeta con
`DB_PASSWORD` configurado (consulta `.env.supabase.example`).

Desde PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\run-supabase.ps1
```

El script instala las dependencias de React si faltan, compila la interfaz y Java,
y arranca Spring Boot con Supabase. Abre <http://localhost:8080/> cuando termine
el inicio y deja la terminal abierta. Para detenerlo, pulsa Ctrl+C.
En VS Code, usa **RePiano: Chrome (desarrollo)** en Ejecutar y depurar. Inicia la API y abre Chrome con recarga automática de React y CSS.

## Subir cambios desde Windows

Trabaja desde la carpeta clonada de GitHub y en la rama `main`. Antes de editar,
actualiza la copia con `git pull --ff-only`. Para publicar los cambios:

```powershell
git status
git diff
git add .
git diff --cached
git commit -m "Describe el cambio realizado"
git push origin main
```

`git add .` prepara los archivos; el envío a GitHub ocurre con `git push`.
Si Render está conectado a `main` con despliegue automático, ese envío inicia
el despliegue. `.env.supabase`, los entornos de Python, `node_modules` y `target`
se preparan en cada computadora y quedan excluidos de Git.

## Supabase y VS Code


1. Abre la raíz del repositorio en VS Code e instala las dependencias con `npm --prefix frontend ci`.
2. Crea `.env.supabase` en esta carpeta y define `DB_PASSWORD` con la contraseña de PostgreSQL del proyecto RePiano (`jwtddxyufvpuzbjdrgxn`), sin comillas. El archivo y los respaldos están excluidos de Git.
3. Selecciona **RePiano: Chrome (desarrollo)** en Ejecutar y depurar. La API de desarrollo usa el puerto 8082 y Chrome abre Vite en el 5173. Para servir una compilación estática desde Spring, ejecuta `npm --prefix frontend run build && ./scripts/run-supabase.sh` desde la terminal.
4. Abre [RePiano en esta Mac](http://127.0.0.1:8080).

Spring Boot se conecta a Supabase mediante JDBC y el Session pooler (puerto 5432, SSL obligatorio). React usa las rutas `/api` del mismo servidor. El perfil `supabase` valida el esquema de la base al arrancar. Los cambios de esquema se aplican mediante `supabase/migrations/`.

Las siete tablas tienen RLS y el acceso de `anon` y `authenticated` está revocado. Spring Boot y React se ejecutan en esta Mac. Los borradores, preferencias y proyectos que el navegador conserva en su almacenamiento local se usan desde el mismo navegador y dirección.

Para una copia inicial, usa `python3 scripts/migrate-to-supabase.py` con PostgreSQL local disponible y `psql`, `pg_dump`, Python 3 y Node instalados. El script guarda respaldos privados, aplica las migraciones y verifica el contenido de cada tabla y las secuencias de la copia. Si el destino ya tiene datos distintos, detiene la importación de filas.

[Guía oficial de Spring Boot con Supabase](https://supabase.com/docs/guides/getting-started/quickstarts/spring-boot).

## Teclado de STUDIO en otro equipo

### Probar en esta computadora

En Windows, el inicio con `scripts/run-supabase.ps1` instala el motor de teclado
si falta `.venv-audio`. Requiere Python 3.12. Para instalarlo o repararlo manualmente:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\audio\preparar-motor.ps1
```

Este instalador prepara el teclado y los instrumentos VST3. La transcripcion de
archivos usa ademas los modelos descritos en su seccion de instalacion.


Abre **STUDIO → PRESETS**. El motor local se conecta automáticamente y reutiliza los instrumentos ya detectados. Arrastra los extremos de una zona para delimitar sus notas. Cada zona activa el sustain automáticamente entre 1 y 9.

Instala Python 3.12, crea `.venv-audio` con `python3.12 -m venv .venv-audio` e instala `pedalboard==0.9.26` y `sounddevice==0.5.3` con el Python del entorno. En macOS/Linux esa ruta es `.venv-audio/bin/python`. En Windows, el inicio local prepara el entorno `.venv-audio\Scripts\python.exe` y el motor usa WASAPI cuando está disponible. En Linux, SoundDevice requiere PortAudio del sistema. El motor encuentra los instrumentos VST3 y, en macOS, Audio Units de la cuenta y del sistema. **Volver a detectar** actualiza la lista. Puedes añadir carpetas mediante `REPIANO_PLUGIN_PATHS` antes de abrir el motor, separadas por dos puntos en macOS/Linux o por punto y coma en Windows.

### Usar la web de Render desde otra laptop

1. Instala y activa los instrumentos AU o VST3 y sus bibliotecas en esa laptop. En Windows utiliza VST3.
2. En Chrome, abre la web HTTPS de RePiano y entra a **STUDIO > PRESETS**. Pulsa **Descargar motor local** y extrae el ZIP.
3. En la carpeta extraída, ejecuta `python3.12 motor_local.py --instalar https://tu-repiano.onrender.com` con la dirección exacta de tu despliegue. En Windows usa `py -3.12 motor_local.py --instalar https://tu-repiano.onrender.com`. Para abrirlo otras veces basta el Python del entorno `.venv-motor` y puedes omitir `--instalar`.
4. Deja el motor abierto y permite el acceso local la primera vez que Chrome te lo solicite. **PRESETS** se conectará automáticamente. Usa **Abrir editor** para ajustar el instrumento en su propia ventana.

El motor escucha en `127.0.0.1:18765` y acepta órdenes únicamente del origen HTTPS elegido. El audio sale por el dispositivo de la laptop. **Guardar preset** envía a Supabase el nombre y formato del instrumento, los rangos, el volumen, el sustain y sus ajustes. El estado nativo se comprime y se limita a 96 KiB comprimidos por instrumento. Cuando pesa más, se guardan los parámetros que el plugin expone y RePiano lo indica. Los presets anteriores se pueden seguir abriendo. El sustain se activa con CC64, CC67, la barra espaciadora o el botón **Pedal**.

Usa el runtime Docker en Render. El Dockerfile escucha en `PORT` y mantiene el perfil Supabase. Configura `DB_PASSWORD` en las variables privadas del servicio y aplica las migraciones de Supabase. El build web predeterminado prescinde de Python y de los modelos de transcripción y desactiva las rutas de plugins del servidor. La transcripción en el propio contenedor se puede habilitar en un build dedicado con `INSTALL_AUDIO=true`.

## Preparar PostgreSQL en pgAdmin 4

1. Conéctate al servidor y abre Query Tool sobre la base `postgres`. Ejecuta `sql/01_crear_base.sql` una sola vez.
2. Actualiza la lista de bases, selecciona `repiano` y abre un nuevo Query Tool para esa base. Ejecuta completo `sql/02_tablas_y_catalogos.sql` una sola vez. No ejecutes la segunda parte conectado a `postgres`.
3. Ejecuta `sql/03_categoria_canciones.sql` para añadir la categoría Covers/Propias. Esta migración también se aplica a bases existentes, conserva sus registros y se puede repetir. Las canciones anteriores se clasifican inicialmente como Covers.
4. Ejecuta los scripts `sql/04_acordes.sql` a `sql/09_solos_permanentes.sql` en orden numérico. El paso anterior también añade el sustain independiente por parte, de 0 a 9, y conserva los valores existentes.
5. Se crean siete tablas y se cargan 802 tonos instrumentales y de batería de la guía, incluidos los espacios de muestreo 801 y 802. Los nombres siguen la lista ES-288 a ES-306. Los tonos de letras tienen otra numeración y no están en el catálogo de tonos.

El SQL está pensado para una base nueva y no sobrescribe tablas existentes. No usa `repiano.` como prefijo de tablas.

## Configuración y ejecución

En una terminal situada en esta carpeta, configura los datos de tu PostgreSQL. Sustituye el texto de ejemplo por tu contraseña real, sin guardarla en el proyecto:

```sh
export DB_USER=postgres
export DB_PASSWORD='tu_contraseña'
./mvnw spring-boot:run
```

La URL predeterminada es `jdbc:postgresql://localhost:5432/repiano`. Si usas otro servidor o puerto, define `DB_URL` en esa misma terminal. El proyecto valida que las tablas existan; no las crea automáticamente. La API permite crear y editar canciones y consultar todos sus ajustes. El formulario guarda la canción y sus configuraciones en una sola transacción.

## Interpretación de los datos

Una canción puede tener varias configuraciones, por ejemplo introducción y coro. Las partes UPPER1, UPPER2 y LOWER guardan su tono, octava y sustain independiente (0 a 9). En `ajustes_perilla`, `orden` permite anotar modificaciones anteriores y `asignacion_actual` señala la función que queda asignada. `parametros_adicionales` permite anotar efectos, ritmo y otros ajustes por nombre, valor y parte.

La guía enumera funciones de perilla instrumentales en ES-94 y ES-95, pero esa tabla no indica sus rangos. Por eso `minimo` y `maximo` quedan NULL para ellas, sin validación de rango. Las tres funciones específicas de letras tienen rango 0 a 127 según ES-44. Los rangos de parámetros del vocalista no se han supuesto para todos los tonos instrumentales. Los parámetros DSP y los tonos de letras no tienen catálogo completo todavía; pueden anotarse como parámetros adicionales hasta verificarlos.

Los datos NULL representan un valor desconocido o no anotado. No se han añadido configuraciones de canciones de ejemplo. La tabla permite registrar un valor de perilla sin validarlo contra un rango no confirmado.


## Interfaz web

Desde `frontend/`:

```sh
npm ci
npm run dev
```

Abre la URL local que muestra Vite (normalmente `http://127.0.0.1:5173`). El frontend envía `/api` al backend de Spring Boot en el puerto 8080. Inicia el backend en otra terminal con las variables de PostgreSQL descritas arriba.

El recorrido es Inicio → Covers o Propias → biblioteca → detalle. Las categorías se guardan en PostgreSQL y cada biblioteca muestra sus propias canciones en orden de registro. La búsqueda funciona por nombre y artista, sin distinguir tildes, y la lista se pagina en grupos de cuatro canciones. El detalle abre en Principal, con el número y nombre del tono de UPPER 1, UPPER 2 y LOWER y sus octavas y sustain independientes debajo. Los valores positivos de OCT y sustain muestran el signo +.

«Editar canciones», junto a «Agregar canción», permite seleccionar una canción para abrir el formulario con sus datos actuales. «Guardar cambios» actualiza la canción completa, conservando su ID y posición en la lista. Los borradores de edición se guardan por canción, separados de los borradores de canciones nuevas.

«Agregar canción» abre seis pasos: canción, ajustes, tonos, knobs, extras y guardar. Permite varias configuraciones con transpose, U OCT, tempo, layer, split, punto de división, vínculo K1/K2, las partes UPPER1/UPPER2/LOWER con tono, octava, sustain y volumen, historial y asignación actual de perillas K1/K2/K3, y parámetros adicionales. Cada nivel permite anotar observaciones. Los tonos y las funciones se cargan del catálogo real. Los campos vacíos se conservan como valores desconocidos, no como ceros ni como desactivados.

El borrador se conserva en `sessionStorage` mientras la pestaña exista y se elimina al guardar correctamente. Si falla el guardado se mantiene y se muestran los campos que hay que corregir. Ante un corte de conexión después de enviar, comprueba la biblioteca antes de reenviar: el servidor podría haber confirmado la operación.

Puedes entrar directamente mediante `/#repertorio`, `/#covers`, `/#propias`, `/#covers/nueva`, `/#propias/nueva` y `/#acerca`. En escritorio la página ocupa una sola pantalla; los formularios usan pasos y las listas paginación. Las notas extensas y los formularios que excedan el espacio disponible tienen desplazamiento interno. En móvil la página conserva su desplazamiento normal.

### Compilación integrada

```sh
npm --prefix frontend ci
npm --prefix frontend run build
./mvnw package -DskipTests
```

La compilación de Vite genera `src/main/resources/static/`. Spring Boot sirve esa interfaz desde `http://localhost:8080/` al ejecutarse con la base configurada. El directorio generado está excluido de Git; compila el frontend antes de empaquetar el backend.

### Consultas y comprobaciones

- `GET /api/canciones`: canciones guardadas en orden de registro, con las nuevas al final y su categoría.
- `POST /api/canciones`: crea canción y todas sus relaciones; responde 201 o 400 con errores por campo.
- `PUT /api/canciones/{id}`: actualiza canción y configuraciones en una transacción; responde 404 si no existe y 400 si los datos son inválidos.
- `GET /api/catalogos`: 802 tonos y 24 funciones de perilla.
- `GET /api/canciones/{id}/detalle`: canción y configuraciones completas, incluidas partes, perillas y parámetros.
- `GET /api/canciones/{id}/configuraciones`: configuraciones de una canción; devuelve 404 si no existe.
- `./mvnw -Dtest=CancionControllerTests test`: cuatro pruebas sin PostgreSQL para orden, biblioteca vacía, canción inexistente y valores desconocidos.
- `./mvnw test`: ejecuta la suite de Java; incluye persistencia, edición, octavas y sustain independientes, validación de sustain entre 0 y 9 y rollback. Requiere PostgreSQL configurado y los scripts SQL aplicados.

La interfaz utiliza Motion para el viaje del piano de derecha a izquierda, los cambios de cámara, los pasos del formulario y los cambios de pantalla; React ViewTransition para identidad de canciones, búsqueda y detalle. La versión instalada de React exporta ViewTransition. Las fuentes Inter se sirven localmente. El piano se dibuja con Canvas, se detiene cuando la pestaña está oculta y respeta movimiento reducido. También hay un control manual para pausar la animación.

## Guitarra

Inicio permite elegir Piano o Guitarra, con bibliotecas Covers y Propias independientes. La guitarra tiene los pasos Canción, Letras, Volumen, Efectos, Solo, Notas y Guardar. Volume, Treble, Bass y Middle se configuran en Volumen con deslizadores verticales. Efectos conserva ocho perillas independientes. Todos usan escala de 0 a 10 y admiten teclado y entrada numérica. El detalle y el resumen muestran solo los valores mayores que cero. Se guardan en los parámetros de la configuración Amplificador, reutilizando las tablas existentes. Al editar se recuperan esos valores. Son anotaciones del equipo, no procesamiento de audio.

La migración `sql/05_instrumento_canciones.sql` también puede ejecutarse manualmente. Es equivalente al recurso del arranque y a `supabase/migrations/20261105065000_song_instrument.sql`.

### Acordes de guitarra

En Notas puedes construir posiciones sobre seis cuerdas en afinación estándar E2–A2–D3–G3–B3–E4. Los símbolos superiores alternan entre cuerda al aire y silenciada; pulsar un traste añade o retira el punto. Las cuerdas empiezan al aire y quitar un punto las devuelve al aire; la equis solo aparece al silenciarlas expresamente. La cejilla se dibuja a partir de cuatro puntos en el mismo traste, siempre que las cuerdas intermedias permitan esa digitación. El capotraste admite posiciones de 0 a 12 y el mástil llega al traste 24. El número del capotraste aparece junto a la barra, sin texto sobre ella.

La biblioteca incluye 264 posiciones abiertas y móviles. La detección compara alturas reales con las fórmulas armónicas, reconoce inversiones y ofrece lecturas alternativas. Las séptimas, sextas y extensiones admiten posiciones sin quinta, indicadas en pantalla. El capotraste transpone el sonido; el nombre detectado conserva la posición sin capotraste, de modo que una posición A sigue llamándose A. Cada acorde conserva nombre, notas MIDI, seis posiciones de cuerda y capotraste en el JSONB existente; no requiere migración. El sonido de guitarra es una síntesis de cuerda pulsada con rasgueo, generada localmente con Web Audio.

Las fórmulas y familias se contrastaron con el PDF aportado, [Yamaha: construcción y extensiones de acordes](https://hub.yamaha.com/guitars/g-how-to/constructing-chords-part-2/), [JustinGuitar: biblioteca de acordes](https://www.justinguitar.com/classes/chords) y [D’Addario: transposición con capotraste](https://www.daddario.com/globalassets/pdfs/accessories/daddario_capo_guide.pdf). Las posiciones son datos propios del proyecto; no se importan diagramas de terceros. La biblioteca contiene posiciones habituales, no todas las digitaciones físicamente posibles.

El editor de guitarra reserva el mástil de 300 px de alto y coloca los controles y las acciones a su lado en escritorio. La biblioteca usa búsqueda y páginas de cuatro posiciones. El capotraste se escribe directamente y se retira borrando el número. Al abrir el editor, la cámara de partículas hace un acercamiento rápido y se estabiliza en un encuadre próximo; movimiento reducido y pausa desactivan ese impulso.

Las letras de guitarra comparten las siete velocidades del piano, de 0.25x a 1.5x, y muestran los diagramas guardados en una guía lateral en escritorio. El desplazamiento automático usa el contenedor de lectura visible, sin limitar la letra a un panel interior de poca altura.

### Solos de guitarra

En Solo, entre Efectos y Notas, «Agregar solo» crea una tablatura de seis cuerdas y doce posiciones. Haz clic en una posición y escribe un traste del 0 al 24; las flechas cambian de posición y Retroceso o Suprimir borran el número. Cada solo tiene un nombre único y puede deshacerse el último cambio mientras el editor esté abierto. «Continuar debajo» añade otro compás al mismo solo, conservando el ancho y enfocando la nueva fila.

En Letras, escribe `[solo]`, `[solo2]` o el nombre que hayas elegido. También puedes usar «Insertar en Letras». Cada referencia muestra toda su tablatura, incluidas las continuaciones, dentro de la columna de letras; las referencias consecutivas continúan debajo. Renombrar un solo actualiza sus referencias. Los solos se conservan en el borrador, la edición y la duplicación, y se guardan en `canciones.solos` como JSONB. El arranque añade la columna si hace falta; `sql/07_solos_canciones.sql` permite aplicarla manualmente.

El compás (2/4, 3/4, 4/4, 6/8, 9/8 o 12/8) y el tempo (30–240 BPM) se ajustan por separado. En 4/4 hay cuatro pulsos por compás; a 44 BPM cada pulso dura aproximadamente 1,36 segundos. Los números superiores identifican las líneas de compás y continúan en las filas siguientes. La indicación de compás aparece al principio. Un clic derecho en un número abre «Mover con acordes» y «Eliminar». La primera opción desplaza esa línea y todas las notas y líneas posteriores; arrastra el número o pulsa el destino en la franja de compases. Si hace falta, se añade espacio al final. Eliminar retira solo la línea. Un clic derecho en un espacio vacío ofrece «Agregar línea». Arrastrar directamente un número ajusta solo su línea, sin mover notas. «Continuar debajo» añade espacio en una fila nueva. «Volver al inicio» regresa al comienzo de la tablatura; «Volver a los pasos» recupera la navegación del formulario. «Distribución de notas por pulso» permite elegir de una a ocho posiciones por pulso; antes de reducir hay que borrar las notas de las posiciones que se quitarán. Las posiciones vacías no disparan notas y los números alineados suenan juntos.

Command + clic (Ctrl + clic en otros teclados) añade o retira notas de la selección. También puedes arrastrar desde un espacio vacío para dibujar un rectángulo de selección. Durante el arrastre, las notas seleccionadas flotan junto al cursor hasta soltarlas. Acerca el cursor al borde superior o inferior de la tablatura para desplazarla continuamente, o usa la rueda mientras mantienes la selección. Al soltar, las notas se ajustan a posiciones y cuerdas; conservan sus distancias y reemplazan únicamente los números de destino. Las demás notas y las líneas permanecen en su sitio. Alt + flechas y el menú de clic derecho sobre las notas seleccionadas ofrecen el mismo movimiento sin arrastrar. En escritorio, el editor queda centrado y solo la tablatura se desplaza, con los controles y las acciones siempre visibles. «Deshacer» o Command/Ctrl + Z recupera cada edición, incluida una selección movida o las notas reemplazadas, en un solo paso por arrastre.

«Reproducir», «Pausar», «Reanudar» y «Detener» controlan un sonido de cuerda sintetizado con Web Audio, también en las tablaturas de Letras. La línea dorada sigue el reloj del audio y acompaña cada cambio de fila. Haz clic o arrastra en la franja dorada para elegir desde dónde escuchar; también puedes arrastrar la punta de la línea. Durante la reproducción, el audio salta a la posición elegida. La franja admite flechas, Inicio y Fin con el teclado. El capo eleva el sonido sin cambiar la digitación escrita. Para añadir vibrato, activa el botón de línea ondulada y elige inicio y final en la franja superior; para una sola posición, pulsa dos veces en ella. Un clic en una marca existente la elimina. El efecto actúa también sobre las cuerdas que siguen resonando al entrar en el tramo. Editar la partitura detiene su reproducción para mantener sincronizados notas, efectos y cursor.

«Cargar ejemplo» recupera la transcripción de las dieciséis notas visibles de la imagen de referencia: cinco compases completos y el inicio del sexto, con vibrato sobre el 7 del cuarto compás. Conserva el nombre, la identidad, el tempo y el capotraste del solo.

### Guardado automático de solos y versiones de piano

Los solos de una canción existente se guardan automáticamente en PostgreSQL mediante `PUT /api/canciones/{id}/solos`, de forma independiente de las configuraciones del instrumento. El pie indica si están guardados, pendientes o sin conexión. Una cola serializa las escrituras y una revisión por canción rechaza cambios de otra pestaña con HTTP 409. La copia local pendiente se conserva y se reintenta al recuperar conexión mientras el editor sigue abierto. Al volver a una canción se abre la versión del servidor. Un borrador antiguo vacío ya no oculta los solos guardados. «Descargar respaldo», en Ajustes del piano o en el paso Guardar, exporta la canción del editor a JSON. Las canciones nuevas requieren su primer Guardar para obtener un ID y activar el guardado automático.

La migración idempotente `sql/09_solos_permanentes.sql`, también incluida en el arranque local y en `supabase/migrations/`, añade `solos_piano`, `solo_piano_predeterminado` y `revision_solos`. Convierte el solo de piano anterior en el primer elemento de la colección sin borrar sus notas. `solo_piano` se mantiene como reflejo del predeterminado para compatibilidad. Los solos de guitarra continúan en `canciones.solos`. No hay caducidad programada para estas partituras ni para sus enlaces.

Junto a «Eliminar todo», el selector muestra los solos de la canción y permite «Agregar solo». En Ajustes se elige el solo predeterminado al abrir la canción. Cada solo conserva sus canales, teclas, sustain, enlaces y líneas de reemplazo. Los enlaces tienen nombre y desfase propio; «Solo sonido MIDI» reproduce el piano sin acompañamiento. YouTube, SoundCloud y los archivos de audio admitidos usan el mismo minuto MIDI más el desfase del enlace. Spotify y Apple Music conservan sus restricciones de sincronización indicadas en la interfaz.

La rueda sobre el MIDI recorre las notas anteriores con el teclado fijo, sin paneles ni avisos de historial. Sin notas seleccionadas, las flechas arriba/abajo, Re Pág/Av Pág e Inicio/Fin ofrecen una alternativa de teclado. Clic derecho en el rollo ofrece «Reemplazo»: dos líneas rojas delimitan un intervalo; una línea sola delimita desde su posición hasta el final. Colocarlas, unirlas y moverlas no borra notas. Al pulsar Reproducir, si el tramo pendiente afecta notas, un diálogo permite cancelar o confirmar «Reemplazar y reproducir». Se conserva la música anterior a la posición de inicio de reproducción y los extremos de las notas que cruzan el tramo. Deshacer recupera el borrado.

Las líneas flotan al mantenerlas pulsadas, siguen el punto de agarre al arrastrarlas y desplazan continuamente la vista al sostenerlas en los bordes superior o inferior del rollo. Escape cancela el movimiento. El menú contextual permite subir, bajar o quitar una línea; Ajustes contiene sus campos de segundos. La vista principal conserva únicamente el piano, la línea de tiempo y los controles de interpretación. En reproducción aparecen avisos rojos «3, 2, 1 · Toca» y «3, 2, 1 · Fin». En el editor se puede tocar durante ese intervalo para grabar el reemplazo; las notas quedan limitadas a sus extremos. Las grabaciones emiten copias de avance cada 1,5 segundos y se consolidan al pausar.

Validación: `npm --prefix frontend test`, `./mvnw -Dspring.profiles.active=supabase test` y `python3 frontend/tests/solo-persistence-browser.py` con Vite de pruebas en el puerto 5174. Las pruebas de base de datos son transaccionales y revierten sus canciones de prueba. El navegador usa una API simulada y almacenamiento aislado para probar recarga, conexión interrumpida y recuperación sin modificar canciones del usuario.

## Transcripción desde el editor de piano

Desde **Crear**, elige **Piano** o **Guitarra**, escribe un nombre y guarda el proyecto. La biblioteca de proyectos usa IndexedDB en el navegador. El estudio reúne los acordes, la letra con marcas como `[Am]` y, para piano, el editor MIDI. **Piano Essence III** se incluye como proyecto de ejemplo editable.

En el editor de piano, elige el modo y pulsa **Convertir audio a MIDI** para cargar un MP3 o MP4. **Piano a dos manos** distribuye los ataques detectados entre una izquierda de hasta tres notas y una derecha de hasta dos. **Piano con pedal original** conserva la transcripción completa y el pedal detectado. **Pop · piano** y **Pop · sintetizador** separan primero la mezcla y transcriben el acompañamiento de teclados. Otros instrumentos pueden filtrarse si tienen un timbre parecido. **Todos los instrumentos** conserva la conversión multipista. Para quitar una pista, abre los ajustes de su canal con clic derecho y pulsa **Eliminar canal**. Puedes recuperar la edición con **Deshacer**.

El modelo de piano de Qiuqiang Kong, Bochen Li, Xuchen Song, Yuan Wan y Yuxuan Wang se distribuye con licencia CC BY 4.0. La instalación usa la conversión ONNX de LanOss. [Modelo original](https://zenodo.org/records/4034264) · [Conversión y licencia](https://huggingface.co/LanOss/mobimml-piano-transcription).

Para preparar otro servidor con Python 3.12, ejecuta desde la raíz de `repiano`:

```sh
PYTHON=python3.12 ./scripts/audio/preparar.sh
```

El instalador crea `.venv-audio` y descarga los modelos para la cuenta que ejecutará Spring. Inicia la aplicación desde esta carpeta. Las conversiones posteriores funcionan sin conexión a los proveedores de modelos. El límite por archivo es de 10 minutos y 128 MB. El audio y las pistas intermedias se eliminan al terminar o cancelar. [Separación con Demucs](https://huggingface.co/StemSplitio/htdemucs-6s-onnx) y [transcripción con Basic Pitch](https://github.com/spotify/basic-pitch).

En **Guitarra > Solo**, el conteo encima de las cuerdas marca los pulsos. En 6/8, 9/8 y 12/8 el tempo cuenta negras con puntillo. Escribe `0` para una cuerda al aire, un traste del 1 al 24 o `r` para cortar esa cuerda. Selecciona una posición vacía y pulsa **Silencio** para cortar todas las cuerdas. **Agregar compás** extiende la tablatura con las subdivisiones del último compás.
