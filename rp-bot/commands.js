// Definición del comando /qte (la usan index.js y deploy-commands.js).
const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

function buildCommands(staffRoleId) {
  const qte = new SlashCommandBuilder()
    .setName('qte')
    .setDescription('Lanza un quick time event para un jugador')
    .addUserOption((o) =>
      o.setName('jugador').setDescription('Quién lo va a hacer').setRequired(true)
    )
    .addIntegerOption((o) =>
      o
        .setName('dificultad')
        .setDescription('De 1 (fácil) a 5 (difícil)')
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(5)
    )
    .addIntegerOption((o) =>
      o
        .setName('duracion')
        .setDescription('Duración en segundos (de 10 a 300)')
        .setRequired(true)
        .setMinValue(10)
        .setMaxValue(300)
    )
    .addBooleanOption((o) =>
      o
        .setName('verificar')
        .setDescription('Exigir que el jugador confirme su cuenta de Discord en la página')
    );

  // Con rol de staff, la comprobación se hace dentro del bot; sin él, solo administradores.
  if (!staffRoleId) qte.setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

  return [qte.toJSON()];
}

module.exports = { buildCommands };
