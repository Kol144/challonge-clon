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

## Sesiones privadas

Las sesiones reutilizan este proyecto de Supabase y la clave **publicable** de navegador de `sessions-config.js`. Las invitaciones solo sirven para solicitar acceso. El administrador entra con una cuenta de Supabase Auth con correo y contraseña. Los árbitros usan una identidad anónima de Auth que conserva el navegador y que el propietario aprueba para esa sesión.

Antes de habilitar las sesiones en GitHub Pages:

1. Revisa y, tras autorizar el cambio, aplica únicamente la migración nueva `supabase/migrations/202612020003_private_tournaments.sql` al proyecto existente. Las migraciones anteriores y el despliegue de `brawl-api` se gestionan por separado.
2. En **Authentication**, habilita el acceso anónimo y verifica el acceso por correo y contraseña para las cuentas de los administradores. Crea o invita a esas cuentas desde el panel, con correo confirmado. Mantén activados los límites de Auth para el alta anónima, además de los límites SQL por identidad y global. Las invitaciones de árbitro no crean cuentas de administrador.
3. Verifica que la publicación **supabase_realtime** incluya `public.bb_session_notices`. La migración la añade. El canal solo lleva un aviso de cambio para la identidad autenticada. El cliente solicita los datos vigentes mediante RPC y el servidor vuelve a verificar el permiso.
4. Prueba en perfiles independientes antes de publicar. Desde el menú de un torneo local, **Compartir torneo** crea una copia independiente en Supabase. **Sesiones privadas** en el inicio permite volver a abrirla. Los árbitros pueden guardar marcadores en cruces asignados y confirmar partidas que el administrador haya detectado mediante el seguimiento existente. La confirmación de una partida individual no cambia el marcador de la serie.
5. Conserva las credenciales privadas de la función en Supabase. La clave publicable es la única que utiliza el navegador. La verificación con Brawl Stars en vivo requiere el origen permitido por la Edge Function (actualmente GitHub Pages).

Los propietarios pueden corregir resultados confirmados. Cuando ya se generó una ronda a partir de ese resultado, se puede corregir el marcador manteniendo el ganador o empate. Finalizar la sesión invalida el código y deja el torneo en modo de consulta. Si se regeneró un código, comparte el nuevo con los árbitros que aún estaban pendientes.

### Verificación local

En un proyecto Supabase **local** con Docker, ejecuta `supabase start` y aplica las migraciones a la base local. Activa `enable_anonymous_sign_ins = true` en la sección `[auth]` de la configuración local. Reinicia el servicio local tras cambiar esa configuración. Se utiliza la API local estándar en `127.0.0.1:54321`.

- Arranca la web con `PORT=3000 BRACKET_LOCAL_PUBLIC_KEY=<clave pública local> npm start`. El servidor acepta una clave publicable o JWT con rol `anon` y utiliza la URL de bucle local. Importa o crea un torneo, y crea una cuenta de administrador en Auth local antes de compartirlo.
- Ejecuta `npm test` para probar el motor, la simulación, el servidor y la integración simulada de Brawl Stars.
- Ejecuta `node verification/sessions-api.cjs` con `BRACKET_LOCAL_PUBLIC_KEY` y `BRACKET_LOCAL_SERVICE_KEY` del proyecto **local** en el entorno de la prueba. La segunda variable se usa exclusivamente en el proceso de verificación para aprovisionar cuentas de prueba. No se sirve al navegador.
- Para la prueba de Chromium, instala `playwright-core` fuera del proyecto y ejecuta `node verification/browser.cjs` con esas variables y `NODE_PATH` apuntando a la instalación. Puedes pasar `--local-only` para omitir Supabase o `--sessions-only` para verificar únicamente las sesiones. `CHROMIUM` permite indicar la ruta del ejecutable.
