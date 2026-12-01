# Bracket Brawl: integración de datos Brawl Stars

La vista **Resultado de prueba** usa la plantilla `assets/resultado-plantilla.jpeg`, la tipografía `assets/spray-letters.otf`, los retratos de `assets/brawlers/` y los iconos de modo guardados en `assets/modes/` y la corona estelar transparente `assets/corona-estelar.png`. `assets/brawlers.json` enumera los 108 retratos disponibles. Los iconos de modo se obtuvieron del CDN público de Brawlify. Los recursos se sirven desde el mismo origen y se pueden empaquetar junto con la web al publicarla o convertirla en app.

El proxy de `server.js` se ejecuta en el mismo ordenador que la web. La página permite pegar el token en un campo de contraseña, lo conserva solo en la memoria de esa pestaña y lo envía al proxy local en cada consulta. No hace falta Render ni GitHub Pages para los torneos locales.

## Configuración local

1. Crea una clave en el portal oficial de desarrolladores: https://developer.brawlstars.com/ . No la guardes en `index.html`, en el repositorio ni en el almacenamiento del navegador. El campo de la web solo la conserva en memoria durante esa sesión.
2. El token se introduce en la página **Brawl Stars API** y permanece solo en la memoria de esa pestaña. El proxy no guarda tokens ni usa un token de servidor: cada consulta debe incluir el token de esa pestaña. `.env.example` solo muestra el puerto y los orígenes permitidos; Node no lee archivos `.env` automáticamente.
3. Ejecuta `node server.js` con Node 18 o posterior y abre `http://localhost:3000/`. El mismo servidor sirve la página y la API para evitar problemas de CORS locales. Las rutas del proxy son `GET /api/brawl-stars/players/{tag}` para consultar el perfil y `GET /api/brawl-stars/players/{tag}/battlelog` para el historial.
4. Entra al torneo y abre el menú **Brawl Stars API**. Pega el token, elige uno de los tags de prueba y pulsa **Probar conexión**. La web muestra el nombre si la API encuentra el jugador, o un error claro si rechaza el token/IP o no encuentra el tag. El token se conserva solo mientras la pestaña siga abierta. Desde **Vista de bracket**, pulsa **Iniciar torneo y seguimiento** para consultar los historiales cada 60 segundos.

`loadPlayerBattleLog` devuelve partidas normalizadas y publica el evento `brawlstars:battlelog` con `{ playerTag, battles }`. También acepta `onData(battles)` como punto de entrega a código consumidor. Cada batalla conserva los datos ausentes como `null`, expone `dataAvailable` y marca `isStarPlayer` solo si la API entrega un tag estelar que coincide con el tag del participante. Admite participantes bajo `battle.teams` o `battle.players`.

Los nombres se obtienen del perfil oficial de cada tag, y los tags se guardan con cada equipo. La consulta se asocia por tag oficial, no por nombre. El seguimiento recupera el historial de batalla de cada tag y deduplica las partidas por cuenta y hora. El proxy mantiene una caché en memoria de 30 segundos por tag y traduce errores de autenticación, tags inválidos, jugador no encontrado, límite de peticiones y fallos de conexión. Ejecuta la web y `server.js` en este mismo ordenador; abrir `index.html` con `file://` no es compatible con CORS.
## Verificación

Ejecuta `npm test` para comprobar validación de tags, estructuras de batalla, datos incompletos, detección del jugador estelar, el motor de competición (BYE, avance, bronce, bloqueo de edición y clasificación) y el proxy (token obligatorio, CORS, rutas fuera de assets y métodos). Las pruebas usan fixtures estructurales; no sustituyen una consulta real. Para confirmar datos reales hace falta una clave privada válida y un tag de jugador.

## Almacenamiento local

Cada torneo se guarda con la clave `bracket-brawl-tournament:<id>` y `bracket-brawl-index` conserva el orden de la lista. La versión anterior en `bracket-brawl-tournaments` se migra automáticamente y **no se borra**. Si un dato no se puede leer, se conserva una copia en `bracket-brawl-conflict:<nombre>:<marca de tiempo>` y se muestra un aviso en la portada. El fondo multimedia sigue en IndexedDB (`bracket-brawl-media`). Si dos pestañas modifican el mismo torneo, se guarda una copia de la otra versión y se avisa antes de continuar.

Se conservan como máximo 120 batallas por torneo y 25 por jugador. El seguimiento no consulta la API mientras la pestaña está oculta y limita las consultas simultáneas.

## Límites del proxy

- Solo funciona en `localhost`; en GitHub Pages la conexión con la API está desactivada.
- Máximo 60 peticiones por minuto y por equipo; responde `429 RATE_LIMITED`.
- No usa token de servidor: sin `Authorization: Bearer` responde `401 TOKEN_REQUIRED`.
- Caché de 30 segundos y 200 entradas, separada por token.
- Los orígenes permitidos se configuran en `ALLOWED_ORIGINS`; el despliegue público no está soportado.

## Limitaciones pendientes

- El partido por el bronce suma en la clasificación general; falta decidir si debe puntuar.
- Los recursos gráficos (texturas de 4,1 MB y 1,9 MB, y retratos de hasta 696 KB mostrados a unos 123 px) siguen sin convertir: el entorno no dispone de `cwebp`, ImageMagick ni PIL, y el cambio necesita revisión visual.

## Bracket y detalles de partido

El bracket mezcla al azar a los equipos al preparar la primera ronda. Si el total no es potencia de dos, algunos pasan directamente para completar el cuadro. Al abrir un cruce se puede elegir manualmente el ganador provisional; la selección actualiza la clasificación y tacha al equipo perdedor con un trazo semitransparente. Cuando todos los cruces de una ronda tienen ganador, aparece «Mezclar equipos y pasar a la siguiente ronda»; solo al pulsarlo se mezclan los ganadores y se genera la ronda siguiente. Tras las semifinales también se crean la final y el partido por el bronce. La vista Resultado de prueba usa modos competitivos clásicos de 3 contra 3 y omite Supervivencia, Duelos y sus variantes. Al pulsar un cruce se abre su ficha con los equipos, los jugadores, brawlers, modo, mapa y jugador estelar encontrados en el historial.

La API oficial ofrece el historial de batalla de cada tag, no las selecciones en directo de una partida futura. Por eso, los brawlers, el modo y el estelar aparecen cuando Brawl Stars ya ha registrado una batalla en la que coinciden participantes de ambos equipos. La ficha indica cuando aún no existe esa coincidencia.
