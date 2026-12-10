# Actualización integral de Bracket Brawl

Base de recuperación `83c722c`, rama `feature/bracket-brawl-improvements`. El árbol inicial estaba limpio y coincidía con GitHub. Node ejecutó 62 pruebas en 284 ms. La búsqueda local en los parches de Git de cabeceras de claves privadas, tokens de proveedores conocidos y JWT no encontró coincidencias. Su alcance es heurístico.

## Orden de trabajo

1. Proteger las sesiones y mantener la compatibilidad con el Worker anterior.
2. Preparar recursos locales, respaldo, caché y recuperación de conexión.
3. Revisar reglas, interfaz y operaciones del organizador.
4. Ejecutar regresiones, medir y verificar el estado de cada publicación.

## Sesiones

La API comprueba caducidad, aprobación, asignaciones y permiso para puntuar. Permite rotar el PIN con caducidad y revocación opcionales, y recuperar el acceso de organizador con un código de un solo uso. Solo los hashes de recuperación se guardan en el servidor. Las salas finalizadas siguen disponibles y liberan capacidad. El cliente solicita una sala al abrir Códigos de árbitro. El Worker anuncia sus nuevas capacidades antes de que la interfaz muestre los controles. Se ejecutaron 64 pruebas con éxito.

## Historial anterior al punto de recuperación

# Bracket Brawl — estado de trabajo

- Rama local `feature/private-tournament-sessions`, basada en `29b6d38`. La rama `freebuff-development` ya está incorporada en el historial de base. Se recuperaron de `4725bfc` la construcción compartida de rondas, el índice de equipos para recalcular resultados y las mejoras de gestión de equipos y clasificación por grupos, adaptadas a la versión actual. Se conservaron las tarjetas, efectos y plantillas de resultados vigentes.
- Las salas de árbitros usan el servidor Node de Bracket Brawl. El organizador genera el PIN de seis dígitos desde el torneo abierto y puede asignar enfrentamientos. Los árbitros entran solo con el PIN. El servidor les asigna un nombre automático. El servidor guarda las sesiones en disco y usa permisos y revisiones para proteger los resultados.
- Se retiraron el cliente Supabase Auth y la configuración de acceso anónimo para árbitros. La integración con Brawl Stars conserva sus archivos y su servicio original. El trabajo no modifica el proyecto remoto de Supabase.
- GitHub Pages puede mantenerse como interfaz pública. Para habilitar los códigos entre dispositivos por Internet se preparó un Cloudflare Worker con almacenamiento SQLite. Falta autenticar Wrangler, desplegar el Worker y conectar su URL HTTPS. La [guía de códigos](README.md#códigos-de-árbitro) describe el enlace.
- Pasaron 45 pruebas de Node. Chromium verificó el flujo de árbitro con dos perfiles, incluido el caso de la web estática en un origen distinto al de la API. Se comprobó el código incorrecto, el QR, los permisos, la sincronización de marcadores y la expulsión.
- La revisión local está disponible en el puerto 3013 del escritorio Cloud. La publicación y el alojamiento público del servidor quedan pendientes.

- Cloudflare validado con la compilación de Wrangler, 45 pruebas de Node y una prueba en Chromium con la web estática y el Worker local en orígenes distintos. El acceso a Cloudflare en producción sigue pendiente de autenticación.

## Aplicación sin conexión

Se extrajeron los estilos a `bracket.css`. Los recursos esenciales se validan por SHA-256 antes de activar la caché. Chromium se desconectó de la red, recargó el sitio, creó un torneo y leyó archivos reales XLSX, XLS, ODS y CSV. Se corrigió la navegación con fragmentos al recargar sin conexión. El lector conserva la versión y la integridad SHA-384 originales y su licencia Apache 2.0. Las fuentes y los iconos también son locales.

## Almacenamiento y biblioteca

Normalización y validación separadas en `tournament-data.js`. Las exportaciones JSON pasan por una lista permitida de campos y las copias recuperables se guardan mediante transacciones de IndexedDB. La papelera conserva el torneo completo. La interfaz incluye duplicación, plantillas y restauración con confirmación y copia previa. Se conserva el formato local anterior. Las pruebas detectan claves privadas en la exportación de prueba, identificadores repetidos y archivos dañados.

## Motor, organización y sincronización

Se incorporaron encuentros Free For All con posiciones y empates, cruces multiequipo, acumulación de puntos, simulación y validación de árbitros. Se añadieron desempates, Elo, siembra, grupos configurables, horarios y personalización por torneo. La cola de cambios pendientes usa IndexedDB, conserva propuestas en conflicto y exige revisión y permisos en el servidor. El adaptador de Supabase agrupa las reservas de cuota con la consulta y comparte las respuestas almacenadas. 73 pruebas de Node superadas. Wrangler compila el Worker, pero el entorno no tiene sesión de Cloudflare.

## Preparación de la publicación

La rama de trabajo se subió a GitHub. Node ejecutó 74 pruebas. Chromium verificó el flujo de árbitros contra Node, el Worker local y la versión anterior. Se midió el cuadro de eliminación directa de 8 a 512 participantes. El inventario, las medidas, el alcance por identificador y el procedimiento de reversión están en [CHANGELOG.md](CHANGELOG.md). El servidor público anuncia las capacidades anteriores. Cloudflare y Supabase requieren una sesión de despliegue autorizada.
