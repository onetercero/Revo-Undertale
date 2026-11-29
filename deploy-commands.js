// Registra el comando /qte a mano (opcional: el bot ya lo registra solo al arrancar).
require('dotenv').config();
const { REST, Routes } = require('discord.js');
const { buildCommands } = require('./commands');

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID, STAFF_ROLE_ID } = process.env;
for (const [k, v] of Object.entries({ DISCORD_TOKEN, CLIENT_ID, GUILD_ID })) {
  if (!v) {
    console.error(`Falta la variable ${k}`);
    process.exit(1);
  }
}

(async () => {
  try {
    const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);
    await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), {
      body: buildCommands(STAFF_ROLE_ID),
    });
    console.log('Comando /qte registrado en tu servidor.');
  } catch (err) {
    console.error('No se pudo registrar el comando:', err.message);
    process.exit(1);
  }
})();
