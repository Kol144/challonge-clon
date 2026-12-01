# Activar Brawl Stars en Bracket Brawl

## Supabase Dashboard

1. Abre el [proyecto de Supabase](https://supabase.com/dashboard/project/idypfbtaplzykcnftosz). En **SQL Editor → New query**, pega y ejecuta el contenido de `supabase/migrations/202612020001_brawl_api_access.sql`. Crea la lista privada de acceso y la cuota.
2. En **Authentication → Users**, abre la cuenta que vas a usar. Si aún no existe, créala desde el panel con correo y contraseña. Copia su **User UID**. En **SQL Editor → New query**, ejecuta el siguiente SQL sustituyendo `UUID_DE_LA_CUENTA` por ese identificador:

   ```sql
   insert into bracket_brawl_private.api_members (user_id, role)
   values ('UUID_DE_LA_CUENTA'::uuid, 'admin')
   on conflict (user_id) do update set role = excluded.role;
   ```

   Usa `referee` para otra cuenta autorizada. Ambos roles pueden consultar la API. Para revocar el acceso, elimina la fila de esa cuenta en la tabla. El torneo y los resultados siguen guardándose en el navegador; estos roles todavía no sincronizan torneos ni arbitraje entre dispositivos.
3. En **Edge Functions → Secrets**, comprueba que existe `BRAWL_STARS_API_TOKEN`. Conserva su valor. RoyaleAPI documenta el host `bsproxy.royaleapi.dev` y la IP autorizada `45.79.218.79`. [Documentación de RoyaleAPI](https://docs.royaleapi.com/proxy.html).
4. En **Edge Functions → brawl-api → Code**, cambia el contenido de `index.ts` por `supabase/functions/brawl-api/index.ts`. En el mismo editor, añade `handler.mjs` junto a `index.ts` y copia el código de `supabase/functions/brawl-api/handler.mjs`. Publica desde el editor. En los ajustes de la función habilita **Verify JWT**. El código reemplaza el modo de acceso por clave secreta por el de sesión de usuario. Para instalar los mismos archivos con Supabase CLI desde la raíz, el comando equivalente es `supabase functions deploy brawl-api --project-ref idypfbtaplzykcnftosz`. [Autenticación de Edge Functions](https://supabase.com/docs/guides/functions/auth).
5. En **Project Settings → API Keys**, copia la clave **Publishable** (`sb_publishable_…`). Colócala una sola vez en la constante `configuredPublicKey` de `brawl-connection.js` y publica el archivo en GitHub Pages. Los navegadores que ya tenían la clave pública guardada pueden seguir usándola. En **Bracket Brawl → torneo → Equipos → Probar tag**, inicia sesión con la cuenta del paso 2 y prueba con `#8PJRRG2C`. El token de Brawl Stars permanece en Supabase Secrets.

## Seguir un torneo

Registra los jugadores por tag. Pulsa **Iniciar torneo y seguimiento**, abre un enfrentamiento y pulsa **Empezar seguimiento del cruce** antes de jugar. El modo opcional usa el identificador de la API, por ejemplo `brawlBall`. El mapa se contrasta con el nombre del historial. Cada coincidencia se presenta para revisión. Confirma la partida solo si corresponde al torneo y usa el editor manual para guardar el marcador de la serie. Las victorias confirmadas que se muestran en la ficha son partidas individuales.

El historial se consulta desde una pestaña abierta y visible. El ordenador que alojaba el proxy antiguo ya no tiene que estar encendido. Cuando vuelvas a abrir la página, inicia sesión de nuevo para retomar el seguimiento. La app solo puede recuperar partidas que todavía estén en el historial disponible.

La cuota tiene un tope de 60 consultas por cuenta y minuto y 6.000 diarias para el proyecto mediante esta función. La web rota hasta 12 tags por turno con un máximo de 3 consultas simultáneas. El cliente respeta la pausa de un 429 y reanuda en el siguiente turno o al recuperar la conexión. Consulta el consumo en el panel antes de subir esos límites. No se requiere Facturación, Firebase ni Render.

Si el proxy anterior sigue activo con un token configurado en Render o Fly, retira ese token del servicio anterior o detén ese servicio desde su panel después de probar Supabase. Si necesitas restaurar la función anterior, conserva una copia de su código antes de sustituirlo.

## Verificación

Ejecuta `npm test` con Node 18 o posterior. Las pruebas usan respuestas simuladas y no requieren una clave. Para la prueba real, consulta un perfil y su historial con una cuenta autorizada y verifica que una cuenta sin fila en la lista de acceso recibe un 403.
