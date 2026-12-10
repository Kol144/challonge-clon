# Bracket Brawl — actualización integral

Base de comparación `83c722c`. La actualización conserva la identidad y la ruta `/challonge-clon/`.

## Cambios y compatibilidad

- El cuadro de eliminación mantiene las conexiones y el ajuste a pantalla. Conserva los nodos de cruces sin cambios, ofrece zoom y arrastre y presenta la liga y los grupos grandes por jornada.
- Free For All añade posiciones, empates, puntuaciones y clasificación acumulada. Los formatos tradicionales mantienen sus series BO1, BO3, BO5 y BO7. Los torneos anteriores conservan sus identificadores y datos.
- La biblioteca guarda copias y papelera en IndexedDB, conserva una copia antes de restaurar, importa el JSON anterior y el nuevo formato versionado y permite copiar equipos, formato, reglas, resultados, horarios y tema. Se conservó el almacenamiento de los torneos activos para leerlos en instalaciones anteriores. El JSON portátil excluye las credenciales de las salas.
- La PWA usa HTTPS o localhost, prepara sus recursos en la primera visita y aplica las actualizaciones al cerrar las pestañas de la versión anterior. Los recursos que controla se verifican por SHA-256. Se extrajeron los estilos de la página y se localizó el lector de hojas 0.20.3, el juego de iconos y la fuente Bangers con sus licencias.
- La API de sesiones mantiene PIN antiguos, valida permisos y revisiones, registra acciones y admite PIN con caducidad, rotación y revocación. El organizador puede generar un código de recuperación de un solo uso. La gestión remota y la cola de sincronización se habilitan según las capacidades que anuncia el servidor. Los registros de sesión, los resultados y las credenciales se tratan como datos distintos.
- Brawl Stars conserva su integración Supabase. Se pueden consultar perfiles e historiales recientes almacenados y calcular porcentajes sobre los resultados conocidos. La función de Supabase conserva la cuota para consultas externas y comparte las respuestas idénticas obtenidas de la caché.

## Medición y pruebas

El escenario reproducible de `verification/performance.cjs` mide generación, dibujo inicial, una edición, persistencia y exportación SVG para 8, 16, 32, 64, 128, 256 y 512 equipos en eliminación directa. Las medidas siguientes son muestras de Chromium en este entorno. El heap es el agregado del proceso de la página en el momento de la lectura. No se usó como medida de memoria específica del cuadro.

| Eliminación directa | Base | Actualización |
| --- | ---: | ---: |
| Generar 512 equipos | 0,8 ms | 0,4 ms |
| Dibujar 512 equipos | 76,5 ms | 88,8 ms |
| Editar y dibujar 512 equipos | 67,6 ms | 38,2 ms |
| Persistir 512 equipos | 1,5 ms | 0,2 ms |
| Exportar SVG de 512 equipos | 3,1 ms | 3,2 ms |
| Heap al finalizar la muestra de 512 | 4,40 MB | 4,86 MB |

El navegador comprobó el cuadro a 390, 768 y 1440 px, la corrección con historial, la simulación aislada, seis descargas y el flujo de PIN con asignación, marcador y expulsión. Las pruebas sin red cubren la recarga de la PWA, Free For All, duplicación, restauración de la papelera y la importación real de hojas CSV, XLS, XLSX y ODS. Node ejecutó 74 pruebas. Una prueba de Supabase con respuestas simuladas confirmó una reserva de cuota y una consulta externa para dos solicitudes simultáneas del mismo perfil.

La compilación del Worker y los recorridos de árbitros se verificaron localmente. Se comprobó que la API de producción responde a salud y devuelve 404 en el punto de capacidades nuevas. El flujo de sesión pasó en Chromium contra Node, el Worker local y el servidor de la versión anterior. Las nuevas capacidades de árbitros requieren desplegar el Worker. Supabase necesita desplegar la función `brawl-api` para activar la nueva gestión de la cuota en producción. Este entorno carece de credenciales para ambos servicios. Las migraciones anteriores de Supabase siguen siendo válidas.

## Alcance por mejora

| ID | Estado | Implementación o pendiente |
| --- | --- | --- |
| 01 | Parcial | Hash, caducidad en nuevos accesos, recuperación y almacenamiento de pestaña si se activa la recuperación. Se conservan credenciales de organizador ya emitidas. |
| 02 | Completa en local | PIN de seis cifras con caducidad, rotación, revocación, QR y compatibilidad alfanumérica. Despliegue del Worker pendiente. |
| 06 | Parcial | Se comprobó cuota, respuestas simuladas y caché compartida. Despliegue de Supabase pendiente. |
| 07 | Completa | Revisión heurística de archivos e historial y exclusiones de entorno en Git. |
| 09 | Completa en local | Código de recuperación de un uso y rotación de credencial. Despliegue del Worker pendiente. |
| 11–12 | Parcial | Se retiraron las dependencias externas de hojas y fuentes y se redujeron duplicaciones. Queda una revisión más amplia del módulo principal. |
| 13–14 | Parcial | Se separaron el CSS, las reglas de competición, Free For All, datos, biblioteca y opciones. |
| 15 | Completa | Node 22 como mínimo y entorno de contenedor sin instalación de paquetes de producción. |
| 18 | Parcial | Errores de sincronización, recuperación y almacenamiento muestran mensajes específicos. |
| 19 | Parcial | La aplicación conserva módulos JavaScript estáticos. Persisten responsabilidades de UI y almacenamiento en el controlador principal. |
| 20 | Parcial | Menos llamadas y reconstrucciones del cuadro. El heap no mostró una reducción concluyente. |
| 21 | Completa en local | Consultas fusionadas y cuota externa verificada con mocks. Las sesiones adaptan el sondeo a la actividad. |
| 23 | Completa | Reutilización de cruces y presentación de una jornada para calendarios de más de 1024 cruces. |
| 24 | Parcial | Carga diferida del lector Excel y QR. Los motores de simulación y exportación siguen incluidos en el inicio. |
| 26 | Parcial | Medición de siete tamaños hasta 512 en eliminación directa. Falta cobertura equivalente por formato y dispositivo. |
| 27 | Parcial | Copias y operaciones pendientes transaccionales, menos escrituras redundantes y errores de espacio visibles. Los torneos activos conservan localStorage. |
| 28–29 | Completa en local | Manifiesto, iconos, Service Worker, caché verificada, indicador de red y uso sin conexión. El cuadro de instalación nativo depende del navegador. |
| 32 | Completa | Importación de hojas locales probada con Chromium sin red. |
| 33–34 | Completa en local | Cola persistente, idempotencia, revisiones y conflictos resueltos mediante revisión del usuario. Despliegue del Worker pendiente. |
| 35 | Completa | Copias manuales y previas a cambios de riesgo, restauración y JSON portátil. |
| 36 | Completa | Conserva la segunda oportunidad y permite configurar la final de reinicio. |
| 37 | Completa | Cruces suizos por rendimiento o al azar y rotación de descansos comprobada. |
| 38 | Completa | Calendario todos contra todos, fixtures sin duplicados y clasificación. |
| 39 | Completa | Grupos configurables y avance cruzado a playoffs. |
| 40 | Completa | Orden configurable con enfrentamiento directo, diferencias, Buchholz, Median Buchholz, Sonneborn Berger y siembra. |
| 41 | Completa | Validación de identificadores, duplicados y participantes en archivos y sesiones. |
| 42 | Completa | Distribución de descansos por formato y orden de siembra. |
| 43 | Completa | Corrección con confirmación, historial, copia anterior y conservación de rondas cuando el ganador sigue siendo válido. |
| 44 | Completa | Orden de siembra editable y vista previa. |
| 45 | Completa en local | Free For All con posiciones y clasificaciones. La sincronización requiere el Worker actualizado. |
| 46 | Parcial | Elo por torneo con K e inicio configurables e historial recalculable. No hay un registro Elo agregado entre torneos. |
| 47 | Parcial | Horario individual o por ronda, zona horaria del dispositivo, conflictos y próximos cruces. |
| 48 | Completa en local | Historial de acciones con retención acotada. Despliegue del Worker pendiente. |
| 50–51 | Completa en local | Aprobación opcional y estado de acceso y reconexión. Despliegue del Worker pendiente. |
| 52 | Completa en local | Asignación por ronda, grupo o cruces pendientes. |
| 53 | Parcial | Lectura, acceso, asignación, revocación y marcador. El árbitro no corrige marcadores ya confirmados. |
| 56 | Completa en local | Verificado en Chromium con dimensiones móvil, tableta y escritorio. |
| 58 | Completa | Botones, rueda con modificador, gesto táctil y arrastre del cuadro. |
| 61 | Completa | Se conserva el diseño visual y se respeta la preferencia de movimiento reducido. |
| 62 | Parcial | Etiquetas, navegación con teclado, estados y diálogos nativos. Falta una auditoría de lectores de pantalla en dispositivos reales. |
| 66–69 | Completa | Duplicación, plantillas, papelera recuperable y JSON portátil compatible con el anterior. |
| 70 | Parcial | Métricas por jugador y equipo sobre la muestra disponible. Faltan comparaciones dedicadas e historial cruzado entre torneos. |
| 73 | Completa | Color, fondo, logo y estilo por torneo con restauración del tema predeterminado. |
| 74 | Completa en local | Pruebas automatizadas de sesión, secreto de recuperación, permisos, caché privada e importación. |

## Inventario, migraciones y reversión

- Nuevos módulos `competition-rules.js`, `free-for-all.js`, `tournament-data.js`, `tournament-library.js`, `tournament-options.js`, `bracket.css`, `pwa.js`, `sw.js`, `offline-assets.js`, `manifest.webmanifest`, sus recursos locales y las pruebas de biblioteca, caché, modo offline y rendimiento.
- Se modificaron `index.html`, `bracket-app.js`, los motores de cuadro, exportación y simulación, la importación en `team-import.js`, los módulos Brawl Stars, sesiones y servidores, el Worker, la función Supabase, el contenedor, las pruebas correspondientes y la documentación.
- No se eliminaron archivos. Se quitaron las referencias a CDN para fuentes y lectura de hojas, además de estilos incrustados trasladados a la hoja de estilos.
- IndexedDB crea los almacenes de copias y operaciones pendientes al actualizar la aplicación. La migración preserva los datos anteriores. El Worker amplía los registros existentes sin recrear sus tablas.
- Commits de implementación `f894c17`, `04bb9ab`, `4dba636` y `d012682`. El historial de Git incluye también las verificaciones y correcciones posteriores.
- El punto de reversión del sitio es `83c722c`. Si surge una regresión, aplica un commit de reversión en Git, conserva las exportaciones JSON y vuelve a comprobar GitHub Pages. Evita borrar el almacenamiento de los navegadores. Cada servicio conserva su historial de despliegues.
- La rama de trabajo se publicó en GitHub. La comprobación de `main` y de GitHub Pages se hace contra el commit final. Cloudflare y Supabase quedan pendientes de autenticación autorizada.
