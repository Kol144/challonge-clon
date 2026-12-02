# Bracket Brawl: integración de datos Brawl Stars

La vista **Resultado de prueba** usa la plantilla `assets/resultado-plantilla.jpeg`, la tipografía `assets/spray-letters.otf`, los retratos de `assets/brawlers/` y los iconos de modo guardados en `assets/modes/` y la corona estelar transparente `assets/corona-estelar.png`. `assets/brawlers.json` enumera los 108 retratos disponibles. Los iconos de modo se obtuvieron del CDN público de Brawlify. Los recursos se sirven desde el mismo origen y se pueden empaquetar junto con la web al publicarla o convertirla en app.

La web conecta con Brawl Stars mediante una Edge Function de Supabase. Sigue [la guía de instalación y acceso](SUPABASE.md) para publicar la función, autorizar cuentas y activar el seguimiento. El servidor Node es opcional y solo sirve archivos estáticos para vista local.

## Verificación

Ejecuta `npm test`. La conexión a Supabase y a Brawl Stars se simula en las pruebas; la prueba con credenciales se describe en la guía.

## Almacenamiento local

Cada torneo se guarda con la clave `bracket-brawl-tournament:<id>` y `bracket-brawl-index` conserva el orden de la lista. La versión anterior en `bracket-brawl-tournaments` se migra automáticamente y **no se borra**. Si un dato no se puede leer, se conserva una copia en `bracket-brawl-conflict:<nombre>:<marca de tiempo>` y se muestra un aviso en la portada. El fondo multimedia sigue en IndexedDB (`bracket-brawl-media`). Si dos pestañas modifican el mismo torneo, se guarda una copia de la otra versión y se avisa antes de continuar.

Se conservan como máximo 120 batallas por torneo y 25 por jugador. El seguimiento no consulta la API mientras la pestaña está oculta y limita las consultas simultáneas.

## Bracket y detalles de partido

El bracket mezcla al azar a los equipos al preparar la primera ronda. Si el total no es potencia de dos, algunos pasan directamente para completar el cuadro. Al abrir un cruce se puede elegir manualmente el ganador provisional; la selección actualiza la clasificación y tacha al equipo perdedor con un trazo semitransparente. Cuando todos los cruces de una ronda tienen ganador, aparece «Mezclar equipos y pasar a la siguiente ronda»; solo al pulsarlo se mezclan los ganadores y se genera la ronda siguiente. Tras las semifinales también se crean la final y el partido por el bronce. La vista Resultado de prueba usa modos competitivos clásicos de 3 contra 3 y omite Supervivencia, Duelos y sus variantes. Al pulsar un cruce se abre su ficha con los equipos, los jugadores, brawlers, modo, mapa y jugador estelar encontrados en el historial.

La API oficial ofrece el historial de batalla de cada tag, no las selecciones en directo de una partida futura. Por eso, los brawlers, el modo y el estelar aparecen cuando Brawl Stars ya ha registrado una batalla en la que coinciden participantes de ambos equipos. La ficha muestra coincidencias posteriores al inicio del cruce con las dos alineaciones completas. El árbitro confirma las partidas individuales y conserva el control del marcador de la serie.

## Series, simulación y sesiones privadas

Puedes elegir BO1, BO3, BO5 o BO7 en las reglas del torneo, en cada ronda y en la ficha de cada enfrentamiento. Una serie iniciada conserva su formato aunque cambien los valores heredados. Los marcadores parciales no deciden el ganador hasta alcanzar las victorias necesarias. En liga, suizo y grupos se puede declarar un empate con un marcador igualado por debajo de ese umbral.

Desde el inicio puedes abrir **Modo simulación** para generar entre 2 y 32 equipos ficticios y simular cruces, rondas o un torneo completo. La simulación se guarda por separado en el navegador y usa el mismo motor de competición.

Para crear o unirte a una sesión de árbitros, sigue la [configuración de sesiones privadas](SUPABASE.md#sesiones-privadas).
