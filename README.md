# Bracket Brawl: integración de datos Brawl Stars

La vista **Resultado de prueba** usa la plantilla `assets/resultado-plantilla.jpeg`, la tipografía `assets/spray-letters.otf`, los retratos de `assets/brawlers/` y los iconos de modo guardados en `assets/modes/` y la corona estelar transparente `assets/corona-estelar.png`. `assets/brawlers.json` enumera los 108 retratos disponibles. Los iconos de modo se obtuvieron del CDN público de Brawlify. Los recursos se sirven desde el mismo origen y se pueden empaquetar junto con la web al publicarla o convertirla en app.

La web conecta con Brawl Stars mediante una Edge Function de Supabase. Sigue [la guía de instalación y acceso](SUPABASE.md) para publicar la función y activar el seguimiento.

## Verificación

Ejecuta `npm test`. Las respuestas de Brawl Stars se simulan en la suite. Las pruebas de árbitros usan el servidor Node real.

## Almacenamiento local

Cada torneo se guarda con la clave `bracket-brawl-tournament:<id>` y `bracket-brawl-index` conserva el orden de la lista. La versión anterior en `bracket-brawl-tournaments` se migra automáticamente y **no se borra**. Si un dato no se puede leer, se conserva una copia en `bracket-brawl-conflict:<nombre>:<marca de tiempo>` y se muestra un aviso en la portada. El fondo multimedia sigue en IndexedDB (`bracket-brawl-media`). Si dos pestañas modifican el mismo torneo, se guarda una copia de la otra versión y se avisa antes de continuar.

Se conservan como máximo 120 batallas por torneo y 25 por jugador. El seguimiento no consulta la API mientras la pestaña está oculta y limita las consultas simultáneas.

## Bracket y detalles de partido

El bracket mezcla al azar a los equipos al preparar la primera ronda. Si el total no es potencia de dos, algunos pasan directamente para completar el cuadro. Al abrir un cruce se puede elegir manualmente el ganador provisional; la selección actualiza la clasificación y tacha al equipo perdedor con un trazo semitransparente. Cuando todos los cruces de una ronda tienen ganador puedes generar la siguiente. En **Opciones del torneo → Emparejamiento de las próximas rondas** puedes elegir el sorteo **Al azar** o **Por puntos de la clasificación** para cruzar a los equipos que tengan puntuaciones próximas. El criterio se aplica cuando se generan nuevos cruces entre los equipos que han avanzado o se han clasificado. Tras las semifinales también se crean la final y el partido por el bronce. La vista Resultado de prueba usa modos competitivos clásicos de 3 contra 3 y omite Supervivencia, Duelos y sus variantes. Al pulsar un cruce se abre su ficha con los equipos, los jugadores, brawlers, modo, mapa y jugador estelar encontrados en el historial.

La API oficial ofrece el historial de batalla de cada tag, no las selecciones en directo de una partida futura. Por eso, los brawlers, el modo y el estelar aparecen cuando Brawl Stars ya ha registrado una batalla en la que coinciden participantes de ambos equipos. La ficha muestra coincidencias posteriores al inicio del cruce con las dos alineaciones completas. El árbitro confirma las partidas individuales y conserva el control del marcador de la serie.

## Series, simulación y sesiones privadas

Puedes elegir BO1, BO3, BO5 o BO7 en las reglas del torneo, en cada ronda y en la ficha de cada enfrentamiento. Una serie iniciada conserva su formato aunque cambien los valores heredados. Los marcadores parciales no deciden el ganador hasta alcanzar las victorias necesarias. En liga, suizo y grupos se puede declarar un empate con un marcador igualado por debajo de ese umbral.

Desde el inicio puedes abrir **Modo simulación** para generar entre 2 y 32 equipos ficticios y simular cruces, rondas o un torneo completo. La simulación se guarda por separado en el navegador y usa el mismo motor de competición.

### Códigos de árbitro

Al abrir un torneo, el servidor le asigna un PIN fijo de seis dígitos. Puedes copiarlo o mostrar su QR en **☰ → Códigos de árbitro**. El árbitro entra con el PIN desde **Unirse a una sesión** y puede añadir su nombre de forma opcional. Los códigos de torneos anteriores siguen funcionando. En el mismo panel, el organizador puede asignar enfrentamientos, expulsar árbitros, bloquear nuevas conexiones o finalizar el torneo. Expulsar a un árbitro revoca el acceso de su navegador y conserva el código del torneo. El acceso de organizador se guarda en el navegador donde se abrió el torneo.

- **Servidor de Bracket Brawl.** Arranca con `npm start`. Si ambos dispositivos están en la misma red, accede desde ellos a la dirección del equipo que ejecuta Node. El servidor guarda las salas en `.bracket-sessions/` o en `BRACKET_SESSION_DIR`. En contenedores, usa una carpeta persistente y una sola instancia de Node.
- **GitHub Pages.** Para el acceso por Internet desde la web pública hace falta un servidor de Bracket Brawl accesible por HTTPS. Configura su URL terminada en `/api/sessions/` en `sessions-config.js`, añade su origen a `connect-src` en `index.html` y autoriza el origen de Pages con `ALLOWED_ORIGINS` en el servidor.
- **Verificación.** Con el servidor iniciado, ejecuta `node verification/browser.cjs` con `playwright-core` disponible y `CHROMIUM` si necesitas indicar el ejecutable. `BRACKET_SITE` permite usar un puerto de prueba distinto.

#### Publicar el servidor de árbitros con Cloudflare

El Worker usa un Durable Object con SQLite para almacenar las salas y proteger las escrituras simultáneas. Funciona con Workers Free. GitHub Pages continúa sirviendo los archivos de la web. El organizador y los árbitros pueden usarla desde redes distintas sin instalar nada.

1. Desde la raíz del proyecto, autoriza Wrangler en la cuenta de Cloudflare que administrará el proyecto con `npx wrangler@4.170.0 login`.
2. Ejecuta `npx wrangler@4.170.0 deploy`. El archivo `wrangler.toml` configura el servidor y permite solicitudes desde `https://kol144.github.io`.
3. Usa la URL HTTPS devuelta por Cloudflare. Añade `/api/sessions/` para el valor `url` de `sessions-config.js` y añade el origen HTTPS sin la ruta a `connect-src` en `index.html`.
4. Publica esos cambios en GitHub Pages y prueba el flujo con dos perfiles. Verifica que el árbitro puede entrar con el PIN del torneo y que el organizador ve su marcador.

Para probar el servidor en local, usa `npx wrangler@4.170.0 dev --port 3020 --var ALLOWED_ORIGINS:http://127.0.0.1:3000`. Sirve la web en el puerto 3000 con `npm start` y usa `http://127.0.0.1:3020/api/sessions/` en la configuración local. En la copia local del HTML, añade `http://127.0.0.1:3020` a `connect-src`.
