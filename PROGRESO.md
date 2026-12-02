# Bracket Brawl — estado de trabajo

- Rama local `feature/private-tournament-sessions`, basada en `29b6d38`. La rama `freebuff-development` ya está incorporada en el historial de base. Se recuperaron de `4725bfc` la construcción compartida de rondas, el índice de equipos para recalcular resultados y las mejoras de gestión de equipos y clasificación por grupos, adaptadas a la versión actual. Se conservaron las tarjetas, efectos y plantillas de resultados vigentes.
- Las salas de árbitros usan el servidor Node de Bracket Brawl. El organizador genera el PIN de seis dígitos desde el torneo abierto y puede asignar enfrentamientos. Los árbitros entran solo con el PIN. El servidor les asigna un nombre automático. El servidor guarda las sesiones en disco y usa permisos y revisiones para proteger los resultados.
- Se retiraron el cliente Supabase Auth y la configuración de acceso anónimo para árbitros. La integración con Brawl Stars conserva sus archivos y su servicio original. El trabajo no modifica el proyecto remoto de Supabase.
- GitHub Pages puede mantenerse como interfaz pública. Para habilitar los códigos entre dispositivos por Internet se preparó un Cloudflare Worker con almacenamiento SQLite. Falta autenticar Wrangler, desplegar el Worker y conectar su URL HTTPS. La [guía de códigos](README.md#códigos-de-árbitro) describe el enlace.
- Pasaron 45 pruebas de Node. Chromium verificó el flujo de árbitro con dos perfiles, incluido el caso de la web estática en un origen distinto al de la API. Se comprobó el código incorrecto, el QR, los permisos, la sincronización de marcadores y la expulsión.
- La revisión local está disponible en el puerto 3013 del escritorio Cloud. La publicación y el alojamiento público del servidor quedan pendientes.

- Cloudflare validado con la compilación de Wrangler, 45 pruebas de Node y una prueba en Chromium con la web estática y el Worker local en orígenes distintos. El acceso a Cloudflare en producción sigue pendiente de autenticación.
