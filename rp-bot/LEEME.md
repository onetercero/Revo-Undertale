# Bot de RP: quick time events

Añade el comando `/qte` a tu servidor. Un admin lo escribe, el bot pide a tu página un enlace de un solo uso para el jugador y, cuando el jugador termina, publica el resultado en el mismo canal. El bot registra el comando solo cada vez que arranca.

## 1. Subir el bot a GitHub (se puede hacer desde el navegador)
1. En github.com crea un repositorio nuevo, mejor **privado**.
2. Pulsa "uploading an existing file" y sube TODOS los archivos de esta carpeta: `index.js`, `commands.js`, `deploy-commands.js`, `package.json`, `.gitignore` y `.env.example`.
3. **No subas nunca un archivo `.env` ni escribas el token en ningún archivo.** El token va solo en el panel del servicio de alojamiento.

## 2. Datos que necesitarás
- `DISCORD_TOKEN`: portal de desarrolladores > tu aplicación > Bot > Reset Token. Da control total del bot.
- `CLIENT_ID`: 1537661229487628288 (el ID de tu aplicación).
- `GUILD_ID`: en Discord activa el modo desarrollador (Ajustes > Avanzado), clic derecho en tu servidor > Copiar ID del servidor.
- `SITE_URL`: https://creator-madness.base44.app
- `BOT_API_KEY`: la clave que tiene guardada tu página.
- Opcional: `STAFF_ROLE_ID` (rol del staff que también puede usar `/qte`) y `POLL_SECONDS`.

## 3. Invitar al bot al servidor
Portal > OAuth2 > URL Generator. Scopes: `bot` y `applications.commands`. Permisos: Ver canales y Enviar mensajes. Abre la dirección, elige tu servidor y, en canales privados, dale acceso al bot.

## 4. Conectar el alojamiento
En el servicio que elijas (por ejemplo uno con despliegue desde GitHub para bots de Node.js):
1. Crea un servidor o proyecto de tipo **Node.js** (versión 18 o superior) y conecta tu repositorio de GitHub.
2. Comando de instalación: `npm install`. Comando de arranque: `npm start`.
3. En el apartado de variables de entorno, añade las del paso 2.
4. Arranca. En los registros debe verse "Bot conectado como ..." y "Comando /qte registrado".
Los nombres de los menús cambian según el servicio.

## Cómo se usa
`/qte jugador:@alguien dificultad:3 duracion:60`

El bot responde mencionando al jugador con el enlace y, al terminar, publica el resultado en ese canal. La opción `verificar` exige que el jugador confirme su cuenta de Discord en la página.

## Cosas a tener en cuenta
- Si el servicio reinicia o vuelve a desplegar el bot, puede borrar la lista de QTE pendientes (`pending.json`). Los que estuvieran en juego en ese momento no se publicarían solos.
- No configures el webhook de RP en la página: el resultado saldría dos veces.
- Error 401: la `BOT_API_KEY` no coincide con la de la página. Error 404 o "respuesta inesperada": compara los nombres de las funciones con la pestaña "Documentación del bot" del panel de admin y corrige `index.js`.
- Si el token llegara a subirse a GitHub o a compartirse, vuelve a generarlo en el portal ("Reset Token").
