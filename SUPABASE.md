# Activar Brawl Stars en Bracket Brawl

## Supabase Dashboard

1. En el [proyecto de Supabase](https://supabase.com/dashboard/project/idypfbtaplzykcnftosz), abre **SQL Editor → New query**. Pega y ejecuta `supabase/migrations/202612020002_public_brawl_quota.sql`. Crea la cuota privada compartida. Este archivo se puede ejecutar por sí solo si no aplicaste la migración anterior.
2. En **Edge Functions → Secrets**, comprueba que existe `BRAWL_STARS_API_TOKEN`. Si ya existe, conserva su valor. RoyaleAPI documenta el host `bsproxy.royaleapi.dev` y la IP autorizada `45.79.218.79`. [Documentación de RoyaleAPI](https://docs.royaleapi.com/proxy.html).
3. En **Edge Functions → brawl-api → Code**, reemplaza `index.ts` y `handler.mjs` por los archivos del mismo nombre de `supabase/functions/brawl-api/`. Publica los cambios y desactiva **Verify JWT** para esta función. Si usas la CLI, desde la raíz ejecuta `supabase functions deploy brawl-api --project-ref idypfbtaplzykcnftosz --no-verify-jwt`. La función usa la clave de servicio que Supabase proporciona en el servidor para consultar la cuota. [Documentación de Edge Functions](https://supabase.com/docs/guides/functions/auth).
4. En **Bracket Brawl → torneo → Equipos → Probar tag**, escribe `#8PJRRG2C` y pulsa **Probar conexión**. Puedes usarlo sin cuenta ni claves en el navegador.

## Seguir un torneo

Registra los jugadores por tag. Pulsa **Iniciar torneo y seguimiento**, abre un enfrentamiento y pulsa **Empezar seguimiento del cruce** antes de jugar. El modo opcional usa el identificador de la API, por ejemplo `brawlBall`. El mapa se contrasta con el nombre del historial. Cada coincidencia se presenta para revisión. Confirma la partida solo si corresponde al torneo y usa el editor manual para guardar el marcador de la serie. Las victorias confirmadas que se muestran en la ficha son partidas individuales.

El historial se consulta desde una pestaña abierta y visible. El ordenador que alojaba el proxy antiguo ya no tiene que estar encendido. La app solo puede recuperar partidas que todavía estén en el historial disponible.

La cuota tiene un tope de 60 consultas por minuto y 6.000 al día, compartidas por todos los visitantes. La función limita los métodos y los tipos de consulta. CORS permite el origen de GitHub Pages; el límite compartido también se aplica a solicitudes fuera del navegador que imiten ese origen. La web rota hasta 12 tags por turno con un máximo de 3 consultas simultáneas. El cliente respeta la pausa de un 429 y reanuda en el siguiente turno o al recuperar la conexión. Consulta el consumo en el panel antes de subir esos límites. No se requiere Facturación, Firebase ni Render.

Si el proxy anterior sigue activo con un token configurado en Render o Fly, retira ese token del servicio anterior o detén ese servicio desde su panel después de probar Supabase. Si necesitas restaurar la función anterior, conserva una copia de su código antes de sustituirlo.

## Verificación

Ejecuta `npm test` con Node 18 o posterior. Las pruebas usan respuestas simuladas y no requieren una clave. Para la prueba real, consulta un perfil desde Probar tag sin iniciar sesión y abre un cruce activo para comprobar el historial.
