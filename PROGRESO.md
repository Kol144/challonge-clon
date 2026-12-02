# Bracket Brawl — estado de trabajo

- Rama local `feature/private-tournament-sessions`, basada en `29b6d38`. La rama `freebuff-development` ya está incorporada en el historial de base. Se recuperaron de `4725bfc` la construcción compartida de rondas, el índice de equipos para recalcular resultados y las mejoras de gestión de equipos y clasificación por grupos, adaptadas a la versión actual. Se conservaron las tarjetas, efectos y plantillas de resultados vigentes.
- Fases de desarrollo implementadas localmente: auditoría y endurecimiento, sesiones y roles, sincronización, BO, simulación y animaciones. `bracket-app.js` contiene el script antes incluido en el HTML; `tournament-sessions.js`, `sessions-config.js` y la migración 003 definen el flujo compartido; `tournament-simulation.js`, `tournament-bracket.js` y `tournament-extras.css` contienen el motor y la interfaz.
- Supabase guarda los torneos compartidos, y las revisiones transaccionales impiden sobrescrituras. El navegador conserva por separado los torneos locales y la simulación. Se mantienen los archivos de la Edge Function de Brawl Stars.
- Verificación reproducible en `verification/` y las pruebas integradas en `npm test`. La integración de Brawl Stars usa datos simulados en la suite. El lector externo de hojas está simulado en el flujo de Chromium.
- La rama se prepara para subir a GitHub por petición del usuario. La integración en la rama de publicación queda pendiente de aplicar y verificar la configuración autorizada de Supabase remoto. Ver `SUPABASE.md`.

## Verificación completada

- 41 pruebas de Node aprobadas. Cubren los cinco formatos, reglas BO, resultados parciales, correcciones, repesca, simulación y regresiones de Brawl Stars.
- Migraciones aplicadas a PostgreSQL local. Pruebas contra Auth y PostgREST locales para códigos, RLS, permisos, asignaciones, límites, confirmación de partidas, carreras de escritura, revocación y cierre.
- Playwright con Chromium y tres perfiles separados verificó acceso anónimo, QR, aprobación y rechazo, marcador en tiempo real, reconexión y expulsión. También se comprobó el diseño móvil, movimiento reducido, almacenamiento de simulación y la ruta de GitHub Pages mediante un prefijo local simulado.
- La CLI completa de Supabase Local superó el espacio del daemon de Docker. Para probar se usaron los servicios oficiales GoTrue, PostgREST y Realtime con PostgreSQL 16 local. El lector de archivos de hojas de cálculo se simuló en Chromium porque Cloud bloqueó su CDN. La integración con Brawl Stars en vivo requiere una prueba desde el origen autorizado.
- Web de revisión en el puerto 3000 del entorno. La verificación local no modificó Supabase remoto.
