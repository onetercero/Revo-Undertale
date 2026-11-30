# Bot de RP: minijuegos

Comando `/qte`: un admin elige jugador, minijuego, dificultad y (opcional) un chart. El bot pide a tu página un enlace de un solo uso, lo manda al canal donde se escribió el comando y, cuando el jugador termina, publica el resultado en ese mismo canal.

## Uso
`/qte jugador:@alguien minijuego:... dificultad:... chart:... verificar:...`

- Minijuego, dificultad y chart se completan solos con lo que hayas creado en la sección RP de la página (solo salen los publicados).
- Si no eliges chart, se escoge uno al azar de esa dificultad.
- `verificar` exige que el jugador confirme su cuenta de Discord en la página.

## Actualizar el bot (ya lo tienes en funcionamiento)
1. En tu repositorio de GitHub, reemplaza estos archivos por los nuevos: `index.js`, `commands.js`, `deploy-commands.js`, `package.json`.
2. Reinicia el bot desde el panel de Bot-Hosting. Al arrancar vuelve a registrar el comando solo.
3. Si Discord tarda en mostrar las opciones nuevas, espera un minuto o reinicia la aplicación de Discord.

## Variables de entorno
`DISCORD_TOKEN`, `CLIENT_ID`, `GUILD_ID`, `SITE_URL`, `BOT_API_KEY`. Opcionales: `STAFF_ROLE_ID`, `POLL_SECONDS`.

## Si algo falla
- Error 404 al abrir el autocompletado o crear: la página aún no tiene las funciones nuevas (`rpListCatalog`, `rpCreateQTE`). Espera a que termine la actualización de la página.
- Las opciones salen vacías: todavía no hay minijuegos, dificultades o charts publicados.
- Error 401: la `BOT_API_KEY` no coincide con la de la página.
- No configures el webhook de RP en la página: el resultado saldría dos veces.
