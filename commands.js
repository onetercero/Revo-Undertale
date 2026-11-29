// Definición del comando /qte (la usan index.js y deploy-commands.js).
// Minijuego, dificultad y chart se completan solos con el catálogo de la página.
const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

function buildCommands(staffRoleId) {
  const qte = new SlashCommandBuilder()
    .setName('qte')
    .setDescription('Lanza un minijuego de RP para un jugador')
    .addUserOption((o) =>
      o.setName('jugador').setDescription('Quién lo va a hacer').setRequired(true)
    )
    .addStringOption((o) =>
      o
        .setName('minijuego')
        .setDescription('Qué minijuego')
        .setRequired(true)
        .setAutocomplete(true)
    )
    .addStringOption((o) =>
      o
        .setName('dificultad')
        .setDescription('Categoría de dificultad')
        .setRequired(true)
        .setAutocomplete(true)
    )
    .addStringOption((o) =>
      o
        .setName('chart')
        .setDescription('Chart concreto (vacío: lo elige el jugador en Osu/FNF; al azar en Memoria)')
        .setAutocomplete(true)
    )
    .addBooleanOption((o) =>
      o
        .setName('verificar')
        .setDescription('Exigir que el jugador confirme su cuenta de Discord en la página')
    );

  if (!staffRoleId) qte.setDefaultMemberPermissions(PermissionFlagsBits.Administrator);
  return [
    qte.toJSON(),
    ...require('./stats-commands').commandData,
  ];
}

module.exports = { buildCommands };
