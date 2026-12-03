'use strict';
/**
 * stats-commands.js — Comando /stats (hojas de personaje estilo Undertale).
 */
const {
  SlashCommandBuilder, EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle,
  PermissionFlagsBits, MessageFlags, Events,
} = require('discord.js');
const stats = require('./stats');
const menu = require('./stats-menu');
const battle = require('./stats-battle');



const { StatsError, RULES, MAX_STAT } = stats;
const EPHEMERAL = MessageFlags.Ephemeral;
const NO_PINGS = { parse: [] };
const STAFF_CHANNEL_DEFAULT = '1577493276552855683';



const personaje = (o, desc = 'Personaje', required = true) =>
  o.setName('personaje').setDescription(desc).setRequired(required).setAutocomplete(true);
const ignorarDef = (o) => o.setName('ignorar_def').setDescription('Daño real: ignora la DEF');
const intOpt = (o, name, desc, min, max) =>
  o.setName(name).setDescription(desc).setMinValue(min).setMaxValue(max);



const build = (name, desc) => new SlashCommandBuilder().setName(name).setDescription(desc);
const nameOpt = (o) => o.setName('nombre').setDescription('Nombre').setMaxLength(32);
const abilityOpt = (o) => o.setName('habilidad').setDescription('Habilidad (o "Padre > Sub")').setRequired(true).setMaxLength(70).setAutocomplete(true);



const COMMANDS = [
  build('stats', 'Hojas de personaje estilo Undertale')
    .addSubcommand((s) => s.setName('ver').setDescription('Abre el menú de una hoja de personaje')
      .addStringOption((o) => personaje(o, 'Personaje (si lo omites, el tuyo)', false)))
    .addSubcommand((s) => s.setName('listar').setDescription('Lista todos los personajes'))
    .addSubcommand((s) => s.setName('xp').setDescription('(Staff) Da XP a una habilidad Actuar o Activa')
      .addStringOption((o) => personaje(o))
      .addStringOption(abilityOpt)
      .addIntegerOption((o) => intOpt(o, 'cantidad', 'XP a dar', 1, 999999).setRequired(true)))
    .addSubcommand((s) => s.setName('aceptar').setDescription('(Staff) Acepta la mejora pendiente de una habilidad')
      .addStringOption((o) => personaje(o))
      .addStringOption(abilityOpt))
    .addSubcommand((s) => s.setName('mejora').setDescription('Gasta puntos de mejora de una habilidad')
      .addStringOption((o) => personaje(o))
      .addStringOption(abilityOpt)
      .addStringOption((o) => o.setName('mejora').setDescription('Mejora').setRequired(true)
        .addChoices(
          { name: '+1 turno de buff (3 puntos)', value: 'buffTurns' },
          { name: '-1 turno de cooldown (4 puntos)', value: 'cdReduce' },
          { name: '+1 dificultad (6 puntos)', value: 'difficulty' },
          { name: '+1 daño adicional (1 punto)', value: 'damage' },
          { name: '+2 curación (1 punto)', value: 'heal' },
          { name: '-1 coste (2 puntos)', value: 'costReduce' },
          { name: '+1 stat (1 punto)', value: 'stat' },
        ))
      .addStringOption((o) => o.setName('objetivo').setDescription('Habilidad o sub-habilidad a mejorar').setAutocomplete(true))
      .addIntegerOption((o) => intOpt(o, 'cantidad', 'Cantidad de mejoras', 1, 100)))
    .addSubcommand((s) => s.setName('corrupted').setDescription('(Staff) Cambia el Corrupted de un personaje')
      .addStringOption((o) => personaje(o))
      .addIntegerOption((o) => intOpt(o, 'cantidad', 'Cantidad a sumar o restar', -999999, 999999).setRequired(true))
      .addIntegerOption((o) => intOpt(o, 'maximo', 'Nuevo máximo de Corrupted', 1, MAX_STAT)))
    .addSubcommand((s) => s.setName('reprogramar').setDescription('Elimina todo el Corrupted de un personaje')
      .addStringOption((o) => personaje(o)))
    .addSubcommand((s) => s.setName('estilo').setDescription('(Staff) Cambia el estilo de combate')
      .addStringOption((o) => personaje(o))
      .addStringOption((o) => o.setName('estilo').setDescription('Estilo').setRequired(true)
        .addChoices({ name: 'Undertale', value: 'undertale' }, { name: 'Deltarune', value: 'deltarune' }))),



  build('objeto', 'Inventario (8 espacios, con pilas)')
    .addSubcommand((s) => s.setName('usar').setDescription('Usa un objeto (cura si tiene curación)')
      .addStringOption((o) => o.setName('item').setDescription('Objeto').setRequired(true).setAutocomplete(true))
      .addStringOption((o) => personaje(o, 'Personaje (si lo omites, el tuyo)', false)))
    .addSubcommand((s) => s.setName('agregar').setDescription('(Staff) Añade un objeto al inventario')
      .addStringOption((o) => personaje(o))
      .addStringOption((o) => nameOpt(o).setDescription('Nombre del objeto').setRequired(true))
      .addIntegerOption((o) => intOpt(o, 'cantidad', 'Unidades (se apilan con las iguales)', 1, RULES.MAX_STACK))
      .addIntegerOption((o) => intOpt(o, 'curacion', 'HP que cura al usarlo (0 = nada)', 0, MAX_STAT))
      .addStringOption((o) => o.setName('descripcion').setDescription('Descripción del objeto (se ve en el menú ITEM)').setMaxLength(150))
      .addIntegerOption((o) => intOpt(o, 'atk', 'Bonus de ATK al equiparlo', -MAX_STAT, MAX_STAT))
      .addIntegerOption((o) => intOpt(o, 'def', 'Bonus de DEF al equiparlo', -MAX_STAT, MAX_STAT))
      .addStringOption((o) => o.setName('equipo').setDescription('Ranura donde se equipa')
        .addChoices(...Object.entries(RULES.SLOTS).map(([value, name]) => ({ name, value }))))
      .addStringOption((o) => o.setName('desbloquea').setDescription('Qué desbloquea en el menú mientras lo tengas')
        .addChoices({ name: 'CELL (teléfono)', value: 'cell' })))
    .addSubcommand((s) => s.setName('quitar').setDescription('(Staff) Quita un objeto (la pila entera) sin usarlo')
      .addStringOption((o) => personaje(o))
      .addStringOption((o) => o.setName('item').setDescription('Objeto').setRequired(true).setAutocomplete(true))),



  build('crearficha', '(Staff) Crea una hoja de personaje')
    .addStringOption((o) => nameOpt(o).setDescription('Nombre del personaje').setRequired(true))
    .addUserOption((o) => o.setName('jugador').setDescription('Dueño de la hoja (vacío = NPC)'))
    .addIntegerOption((o) => intOpt(o, 'lv', 'LV inicial', 1, RULES.MAX_LV))
    .addIntegerOption((o) => intOpt(o, 'hp', 'HP máximo', 1, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'atk', 'ATK base', 0, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'def', 'DEF base', 0, MAX_STAT)),



  build('editarficha', '(Staff) Edita cualquier dato de una hoja')
    .addStringOption((o) => personaje(o))
    .addStringOption((o) => nameOpt(o).setDescription('Nuevo nombre'))
    .addUserOption((o) => o.setName('jugador').setDescription('Nuevo dueño de la hoja'))
    .addIntegerOption((o) => intOpt(o, 'lv', 'LV (la EXP pasa al inicio de ese LV)', 1, RULES.MAX_LV))
    .addIntegerOption((o) => intOpt(o, 'hp_max', 'HP máximo', 1, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'hp', 'HP actual', 0, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'atk', 'ATK base', 0, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'def', 'DEF base', 0, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'exp', 'EXP total', 0, 999999))
    .addIntegerOption((o) => intOpt(o, 'oro', 'G (fija la cantidad exacta)', 0, RULES.MAX_GOLD))
    .addIntegerOption((o) => intOpt(o, 'corrupted', 'Corrupted actual', 0, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'corrupted_max', 'Corrupted máximo', 1, MAX_STAT))
    .addStringOption((o) => o.setName('arma').setDescription('Nombre del arma base').setMaxLength(32))
    .addIntegerOption((o) => intOpt(o, 'arma_atk', 'Bonus de ATK del arma base', -MAX_STAT, MAX_STAT))
    .addStringOption((o) => o.setName('armadura').setDescription('Nombre de la armadura base').setMaxLength(32))
    .addIntegerOption((o) => intOpt(o, 'armadura_def', 'Bonus de DEF de la armadura base', -MAX_STAT, MAX_STAT))
    .addStringOption((o) => o.setName('imagen').setDescription('Enlace de imagen (o "quitar")').setMaxLength(512)),



  build('borrarficha', '(Staff) Elimina una hoja para siempre')
    .addStringOption((o) => personaje(o))
    .addBooleanOption((o) => o.setName('confirmar').setDescription('Pon True para confirmar').setRequired(true)),



  build('exportar', '(Staff) Descarga una copia de seguridad (JSON)'),



  build('dano', '(Staff) Aplica daño a un personaje (la DEF lo reduce)')
    .addStringOption((o) => personaje(o))
    .addIntegerOption((o) => intOpt(o, 'cantidad', 'Daño bruto, antes de la DEF', 1, 999999).setRequired(true))
    .addBooleanOption(ignorarDef),



  build('curar', '(Staff) Cura HP (sin cantidad = curación completa)')
    .addStringOption((o) => personaje(o))
    .addIntegerOption((o) => intOpt(o, 'cantidad', 'HP a recuperar', 1, MAX_STAT)),



  build('atacar', '(Staff) Un personaje ataca a otro: ATK ÷ 2, menos la DEF del objetivo')
    .addStringOption((o) => o.setName('atacante').setDescription('Quien ataca').setRequired(true).setAutocomplete(true))
    .addStringOption((o) => o.setName('objetivo').setDescription('Quien recibe el golpe').setRequired(true).setAutocomplete(true))
    .addIntegerOption((o) => intOpt(o, 'bonus', 'Bonus (o penalización) al daño, p. ej. por un QTE', -9999, 9999))
    .addBooleanOption(ignorarDef)
    .addBooleanOption((o) => o.setName('solo_calcular').setDescription('Solo muestra el resultado, sin aplicar el daño')),



  build('oro', '(Staff) Suma o resta G (usa negativo para gastar)')
    .addStringOption((o) => personaje(o))
    .addIntegerOption((o) => intOpt(o, 'cantidad', 'G a sumar (negativo = restar)', -RULES.MAX_GOLD, RULES.MAX_GOLD).setRequired(true)),



  build('exp', '(Staff) Da EXP; sube de LV automáticamente')
    .addStringOption((o) => personaje(o))
    .addIntegerOption((o) => intOpt(o, 'cantidad', 'EXP a dar', 1, 999999).setRequired(true)),



  build('kills', '(Staff) Suma o resta kills')
    .addStringOption((o) => personaje(o))
    .addIntegerOption((o) => intOpt(o, 'cantidad', 'Kills a sumar (negativo = restar)', -9999, 9999).setRequired(true)),



  build('alma', '(Staff) Elige el alma (color y forma del corazón del menú)')
    .addStringOption((o) => personaje(o))
    .addStringOption((o) => o.setName('alma').setDescription('Tipo de alma').setRequired(true)
      .addChoices(...RULES.SOULS.map((x) => ({ name: x.label, value: x.key })))),



  build('rc', '(Staff) Fija el RC de la página 2')
    .addStringOption((o) => personaje(o))
    .addIntegerOption((o) => intOpt(o, 'valor', 'Nuevo RC', 0, 999999).setRequired(true)),



  build('rp', '(Staff) Suma o resta RP de una zona')
    .addStringOption((o) => personaje(o))
    .addStringOption((o) => o.setName('zona').setDescription('Zona').setRequired(true)
      .addChoices(...RULES.ZONES.map((z) => ({ name: z.label, value: z.key }))))
    .addIntegerOption((o) => intOpt(o, 'cantidad', 'RP a sumar (negativo = restar)', -999999, 999999).setRequired(true)),



  build('atributo', '(Staff) Fija un atributo de la página 2 (VAL, REF...)')
    .addStringOption((o) => personaje(o))
    .addStringOption((o) => o.setName('atributo').setDescription('Atributo').setRequired(true)
      .addChoices(...RULES.ATTRS.map((a) => ({ name: a.key === 'per2' ? `${a.label} (2)` : a.label, value: a.key }))))
    .addIntegerOption((o) => intOpt(o, 'valor', 'Valor base', -999, 999))
    .addIntegerOption((o) => intOpt(o, 'bono', 'Bono (+)', -999, 999)),



  build('telefono', '(Staff) Fija el número de teléfono de un personaje')
    .addStringOption((o) => personaje(o))
    .addStringOption((o) => o.setName('numero').setDescription('3 a 8 dígitos').setRequired(true).setMaxLength(8)),

  build('narrar', '(Staff) Haz que el bot narre un texto')
    .addStringOption((o) => o.setName('texto')
      .setDescription('Texto que dirá el bot')
      .setRequired(true)
      .setMaxLength(2000)),



  build('habilidad', '(Staff) Habilidades de la sección COMBAT')
    .addSubcommand((s) => s.setName('agregar').setDescription('Añade una habilidad (o sub-habilidad con "padre")')
      .addStringOption((o) => personaje(o))
      .addStringOption((o) => nameOpt(o).setDescription('Nombre de la habilidad').setRequired(true))
      .addStringOption((o) => o.setName('descripcion').setDescription('Qué hace').setMaxLength(150))
      .addStringOption((o) => o.setName('mensaje').setDescription('Texto al usarla: {personaje} {habilidad} {objetivo} (- = por defecto)').setMaxLength(100))
      .addStringOption((o) => o.setName('tipo').setDescription('Actuar, Activa o Pasiva')
        .addChoices(
          { name: 'Actuar', value: 'act' },
          { name: 'Activa', value: 'active' },
          { name: 'Pasiva', value: 'passive' },
        ))
      .addStringOption((o) => o.setName('alcance').setDescription('A quién afecta al usarla')
        .addChoices(...Object.entries(RULES.SCOPES).map(([value, name]) => ({ name, value }))))
      .addStringOption((o) => o.setName('suma_recurso').setDescription('Qué stat suma/resta al objetivo: "hp" o un stat especial').setMaxLength(12))
      .addIntegerOption((o) => intOpt(o, 'suma_cantidad', 'Cuánto suma (negativo = resta; 0 = quitar)', -MAX_STAT, MAX_STAT))
      .addStringOption((o) => o.setName('padre').setDescription('Si es sub-habilidad: la habilidad de la que depende').setAutocomplete(true))
      .addStringOption((o) => o.setName('coste_recurso').setDescription('Qué paga al usarla: "hp" o el nombre de un stat').setMaxLength(12))
      .addIntegerOption((o) => intOpt(o, 'coste_cantidad', 'Cuánto cuesta', 1, MAX_STAT))
      .addIntegerOption((o) => intOpt(o, 'cd_turnos', 'Cooldown en turnos', 1, 100000))
      .addIntegerOption((o) => intOpt(o, 'dano_adicional', 'Daño adicional de una habilidad Activa', 0, MAX_STAT))
      .addIntegerOption((o) => intOpt(o, 'boost_atk', '% de aumento de ATK', -100, 1000))
      .addIntegerOption((o) => intOpt(o, 'boost_def', '% de aumento de DEF', -100, 1000))
      .addIntegerOption((o) => intOpt(o, 'boost_turnos', 'Turnos que dura el % al usarla (0 = hasta apagarlo)', 0, 100000))
      .addStringOption((o) => o.setName('stat_nombre').setDescription('Nombre del stat extra (máx. 12)').setMaxLength(12))
      .addStringOption((o) => o.setName('stat_tipo').setDescription('Tipo de stat')
        .addChoices({ name: 'Número', value: 'number' }, { name: 'Barra (cuadros blancos)', value: 'bar' }, { name: 'Razón (÷ o ×)', value: 'ratio' }))
      .addIntegerOption((o) => intOpt(o, 'stat_valor', 'Valor inicial del stat', 0, MAX_STAT))
      .addIntegerOption((o) => intOpt(o, 'stat_max', 'Máximo (solo barra)', 1, MAX_STAT))
      .addStringOption((o) => o.setName('stat_op').setDescription('Operación (solo razón)')
        .addChoices({ name: 'Dividir (redondea hacia arriba)', value: 'div' }, { name: 'Multiplicar', value: 'mul' }))
      .addIntegerOption((o) => intOpt(o, 'stat_factor', 'Divisor o multiplicador (solo razón)', 1, 99)))
    .addSubcommand((s) => s.setName('editar').setDescription('Edita una habilidad (descripción, mensaje, tipo, alcance, efecto, coste, cooldown, daño o %)')
      .addStringOption((o) => personaje(o))
      .addStringOption(abilityOpt)
      .addStringOption((o) => nameOpt(o).setDescription('Nuevo nombre'))
      .addStringOption((o) => o.setName('descripcion').setDescription('Nueva descripción (usa - para borrarla)').setMaxLength(150))
      .addStringOption((o) => o.setName('mensaje').setDescription('Texto al usarla: {personaje} {habilidad} {objetivo} (- = por defecto)').setMaxLength(100))
      .addStringOption((o) => o.setName('tipo').setDescription('Actuar, Activa o Pasiva')
        .addChoices(
          { name: 'Actuar', value: 'act' },
          { name: 'Activa', value: 'active' },
          { name: 'Pasiva', value: 'passive' },
        ))
      .addStringOption((o) => o.setName('alcance').setDescription('A quién afecta al usarla')
        .addChoices(...Object.entries(RULES.SCOPES).map(([value, name]) => ({ name, value }))))
      .addStringOption((o) => o.setName('suma_recurso').setDescription('Qué stat suma/resta al objetivo: "hp" o un stat especial').setMaxLength(12))
      .addIntegerOption((o) => intOpt(o, 'suma_cantidad', 'Cuánto suma (negativo = resta; 0 = quitar)', -MAX_STAT, MAX_STAT))
      .addStringOption((o) => o.setName('coste_recurso').setDescription('Qué paga al usarla: "hp" o el nombre de un stat').setMaxLength(12))
      .addIntegerOption((o) => intOpt(o, 'coste_cantidad', 'Cuánto cuesta (0 = sin coste)', 0, MAX_STAT))
      .addIntegerOption((o) => intOpt(o, 'cd_turnos', 'Cooldown en turnos (0 = sin cooldown)', 0, 100000))
      .addIntegerOption((o) => intOpt(o, 'dano_adicional', 'Daño adicional de una habilidad Activa', 0, MAX_STAT))
      .addIntegerOption((o) => intOpt(o, 'boost_atk', '% de aumento de ATK (0 = quitar)', -100, 1000))
      .addIntegerOption((o) => intOpt(o, 'boost_def', '% de aumento de DEF (0 = quitar)', -100, 1000))
      .addIntegerOption((o) => intOpt(o, 'boost_turnos', 'Turnos que dura el % al usarla (0 = hasta apagarlo)', 0, 100000)))
    .addSubcommand((s) => s.setName('stat').setDescription('Cambia el valor del stat de una habilidad')
      .addStringOption((o) => personaje(o))
      .addStringOption(abilityOpt)
      .addIntegerOption((o) => intOpt(o, 'valor', 'Nuevo valor', 0, MAX_STAT).setRequired(true))
      .addIntegerOption((o) => intOpt(o, 'max', 'Nuevo máximo (solo barra)', 1, MAX_STAT)))
    .addSubcommand((s) => s.setName('quitar').setDescription('Quita una habilidad (y sus sub-habilidades)')
      .addStringOption((o) => personaje(o))
      .addStringOption(abilityOpt)),
];



const ROUTES = {
  stats: (sub) => sub,
  objeto: (sub) => `item.${sub}`,
  narrar: () => 'narrar',
  habilidad: (sub) => `habilidad_${sub}`,
  crearficha: () => 'crear', editarficha: () => 'editar', borrarficha: () => 'borrar', exportar: () => 'exportar',
  dano: () => 'dano', combate: (sub) => `combate_${sub}`, curar: () => 'curar', atacar: () => 'atacar', oro: () => 'oro', exp: () => 'exp', kills: () => 'kills',
  alma: () => 'alma', rc: () => 'rc', rp: () => 'rp', atributo: () => 'atributo', telefono: () => 'telefono',
};



const commandData = [...COMMANDS.map((x) => x.toJSON()), ...menu.commandData, ...battle.commandData];



function isStaff(interaction) {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  const roleId = process.env.STAFF_ROLE_ID;
  const roles = interaction.member?.roles;
  if (!roleId || !roles) return false;
  return Array.isArray(roles) ? roles.includes(roleId) : roles.cache.has(roleId);
}



const STAFF_ONLY = new Set([
  'crear', 'editar', 'dano', 'curar', 'atacar', 'oro', 'exp', 'kills', 'alma', 'telefono',
  'habilidad_agregar', 'habilidad_editar', 'habilidad_quitar', 'habilidad_stat', 'rc', 'rp', 'atributo',
  'item.agregar', 'item.quitar', 'borrar', 'exportar',
  'xp', 'aceptar', 'corrupted', 'estilo', 'narrar',
]);



const COLOR = { sheet: 0xffd800, damage: 0xe74c3c, heal: 0x2ecc71, info: 0x3498db, corrupt: 0x8e44ad, proposal: 0xf1c40f };



function hpLine(before, after, max) {
  const arrow = before === after ? `${after}` : `${before} → ${after}`;
  return `**HP** ${arrow} / ${max}\n${stats.hpBar(after, max)}`;
}



function sheetEmbed(s) {
  const items = s.items.length
    ? s.items.map((i) => `* ${i.name}${i.heal ? ` (+${i.heal} HP)` : ''}`).join('\n')
    : '*(vacío)*';
  const embed = new EmbedBuilder()
    .setColor(COLOR.sheet)
    .setDescription('```\n' + stats.renderSheetText(s) + '\n```')
    .addFields(
      { name: 'HP', value: `${stats.hpBar(s.hp, s.maxHp)} **${s.hp}/${s.maxHp}**${s.hp === 0 ? '  *(Caído)*' : ''}` },
      { name: 'Daño que causa', value: `**${stats.damageOut(s)}**  (ATK ${stats.atkTotal(s)} ÷ ${RULES.ATK_DIVISOR})`, inline: true },
      { name: 'Reducción de daño', value: `**−${stats.reduction(s)}**  (DEF ${stats.defTotal(s)} ÷ ${RULES.DEF_DIVISOR})`, inline: true },
      { name: `ITEM (${s.items.length}/${RULES.MAX_ITEMS})`, value: items },
      { name: 'CORRUPTED', value: `${s.corrupted}/${s.corruptedMax}` },
    );
  if (s.owner) embed.addFields({ name: 'Jugador', value: `<@${s.owner}>`, inline: true });
  if (s.image) embed.setThumbnail(s.image);
  return embed;
}



function damageEmbed(title, lines, sheet, r, footer) {
  const embed = new EmbedBuilder()
    .setColor(COLOR.damage)
    .setTitle(title)
    .setDescription([...lines, '', hpLine(r.hpBefore, r.hpAfter, sheet.maxHp)].join('\n'));
  if (r.down) embed.addFields({ name: '\u200b', value: `**${sheet.name}** ha caído.` });
  if (footer) embed.setFooter({ text: footer });
  return embed;
}



const reply = (interaction, payload) => interaction.reply({ allowedMentions: NO_PINGS, ...payload });


function fightDefendBonus(interaction, sheet) {
  const f = stats.getFight(interaction.channelId);
  if (!f) return 0;

  const pct = (f.effects?.[sheet.id] || [])
    .filter((e) => e.key === 'defend')
    .reduce((n, e) => n + (e.def || 0), 0);

  if (!pct) return 0;
  return Math.ceil((sheet.def || 0) * pct / 100);
}



function getSheet(interaction, optName = 'personaje') {
  const q = interaction.options.getString(optName);
  if (q) return stats.mustResolve(q);
  const mine = stats.sheetsOwnedBy(interaction.user.id);
  if (mine.length === 1) return mine[0];
  if (mine.length === 0) throw new StatsError('No tienes ninguna hoja de personaje. Pídele al staff que te cree una con `/crearficha`.');
  throw new StatsError(`Tienes varios personajes (${mine.map((s) => s.name).join(', ')}). Indica cuál con la opción \`personaje\`.`);
}



// ── Propuestas de mejora de habilidades ──────────────────────
const pid = (...parts) => ['prop', ...parts].join('|');
const staffChannelId = () => process.env.STAFF_CHANNEL_ID || STAFF_CHANNEL_DEFAULT;



function proposalEmbed(sheet, ab, data = {}) {
  const e = new EmbedBuilder()
    .setColor(COLOR.proposal)
    .setTitle(`Propuesta de mejora: ${sheet.name} · ${ab.name}`)
    .setDescription(data.text ? String(data.text).slice(0, 1500) : '*(sin propuesta todavía)*')
    .addFields(
      { name: 'Habilidad', value: `${stats.abilityPath(sheet, ab)} | ${stats.kindLabel(ab)} | Nivel ${ab.level || 0}`, inline: false },
      { name: 'XP', value: `${ab.xp || 0}/${stats.xpNeed(ab)}${ab.pending ? ' (lista)' : ''}`, inline: true },
      { name: 'Puntos al aceptar', value: '6', inline: true },
    );
  if (data.subName) {
    e.addFields({ name: 'Sub-habilidad propuesta', value: `**${String(data.subName).slice(0, 32)}**${data.subDesc ? `\n${String(data.subDesc).slice(0, 150)}` : ''}` });
  }
  if (sheet.owner) e.addFields({ name: 'Jugador', value: `<@${sheet.owner}>`, inline: true });
  return e;
}



function proposalButtons(sheet, ab, state = 'open') {
  const row = new ActionRowBuilder();
  if (state === 'ask') {
    row.addComponents(new ButtonBuilder().setCustomId(pid('ask', sheet.id, ab.id)).setLabel('Proponer mejora').setStyle(ButtonStyle.Primary));
    return row;
  }
  const done = state === 'done';
  row.addComponents(
    new ButtonBuilder().setCustomId(pid('edit', sheet.id, ab.id)).setLabel('Editar / sub-habilidad').setStyle(ButtonStyle.Secondary).setDisabled(done),
    new ButtonBuilder().setCustomId(pid('ok', sheet.id, ab.id)).setLabel(done ? 'Aceptada' : 'Aceptar mejora').setStyle(ButtonStyle.Success).setDisabled(done),
  );
  return row;
}



const field = (id, label, style, max, required = true, value) => {
  const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(required);
  if (value) t.setValue(String(value).slice(0, max));
  return new ActionRowBuilder().addComponents(t);
};



async function sendToStaff(client, payload) {
  try {
    const ch = await client.channels.fetch(staffChannelId());
    return await ch.send(payload);
  } catch (e) {
    console.error('[stats] No pude enviar al canal privado:', e.message);
    return null;
  }
}



async function handleProposal(i) {
  if (!i.isButton() && !i.isModalSubmit()) return false;
  const [prefix, action, sheetId, abId] = String(i.customId).split('|');
  if (prefix !== 'prop') return false;
  try {
    const sheet = stats.getById(sheetId);
    if (!sheet) throw new StatsError('Esa hoja ya no existe.');
    const ab = (sheet.abilities || []).find((a) => a.id === abId);
    if (!ab) throw new StatsError('Esa habilidad ya no existe.');

    if (action === 'ask') {
      if (sheet.owner !== i.user.id) throw new StatsError('Solo el dueño del personaje puede proponer la mejora.');
      if (!ab.pending) throw new StatsError('Esta habilidad no tiene una mejora pendiente.');
      await i.showModal(new ModalBuilder().setCustomId(pid('askm', sheet.id, ab.id)).setTitle(`Mejora: ${ab.name}`.slice(0, 45))
        .addComponents(
          field('text', '¿Cómo mejora tu habilidad?', TextInputStyle.Paragraph, 1000),
          field('sub', 'Sub-habilidad nueva (opcional)', TextInputStyle.Short, 32, false),
          field('subdesc', 'Descripción de la sub-habilidad', TextInputStyle.Paragraph, 150, false),
        ));
      return true;
    }

    if (action === 'askm') {
      if (sheet.owner !== i.user.id) throw new StatsError('Solo el dueño del personaje puede proponer la mejora.');
      const data = {
        text: i.fields.getTextInputValue('text'),
        subName: i.fields.getTextInputValue('sub') || '',
        subDesc: i.fields.getTextInputValue('subdesc') || '',
      };
      const sent = await sendToStaff(i.client, {
        content: `Nueva propuesta de <@${sheet.owner}> para **${sheet.name}**.`,
        embeds: [proposalEmbed(sheet, ab, data)],
        components: [proposalButtons(sheet, ab)],
        allowedMentions: NO_PINGS,
      });
      if (!sent) throw new StatsError('No pude enviar la propuesta al canal privado. Avisa al staff.');
      await i.reply({ content: 'Tu propuesta fue enviada al staff.', flags: EPHEMERAL });
      return true;
    }

    if (!isStaff(i)) throw new StatsError('Solo el staff puede hacer eso.');

    if (action === 'edit') {
      await i.showModal(new ModalBuilder().setCustomId(pid('editm', sheet.id, ab.id)).setTitle(`Editar: ${ab.name}`.slice(0, 45))
        .addComponents(
          field('desc', 'Nueva descripción (vacío = no cambiar)', TextInputStyle.Paragraph, 150, false, ab.desc),
          field('sub', 'Crear sub-habilidad (nombre, opcional)', TextInputStyle.Short, 32, false),
          field('subdesc', 'Descripción de la sub-habilidad', TextInputStyle.Paragraph, 150, false),
        ));
      return true;
    }

    if (action === 'editm') {
      const desc = i.fields.getTextInputValue('desc').trim();
      const sub = i.fields.getTextInputValue('sub').trim();
      const subDesc = i.fields.getTextInputValue('subdesc').trim();
      const notes = [];
      if (desc) { stats.editAbility(sheet, ab.id, { desc }); notes.push('descripción actualizada'); }
      if (sub) {
        if (ab.parent) throw new StatsError('Una sub-habilidad no puede tener sub-habilidades.');
        const created = stats.addAbility(sheet, { name: sub, desc: subDesc || null, kind: ab.kind, scope: ab.scope, parent: ab.id });
        notes.push(`sub-habilidad creada: ${created.name}`);
      }
      if (!notes.length) throw new StatsError('No indicaste nada que cambiar.');
      await i.reply({ content: `Editado: ${notes.join(', ')}.`, flags: EPHEMERAL });
      return true;
    }

    if (action === 'ok') {
      const done = stats.acceptAbilityLevel(sheet, ab.id);
      await i.update({
        embeds: [proposalEmbed(sheet, done, { text: `Mejora aceptada por <@${i.user.id}>. Nivel ${done.level}, ${done.points} punto(s) disponibles.` })],
        components: [proposalButtons(sheet, done, 'done')],
      });
      if (sheet.owner) {
        await i.channel?.send({
          content: `<@${sheet.owner}> Tu habilidad **${done.name}** subió a nivel **${done.level}** y recibió **6 puntos**. Usa \`/stats mejora\`.`,
          allowedMentions: { users: [sheet.owner] },
        }).catch(() => {});
      }
      return true;
    }
    return false;
  } catch (err) {
    if (!(err instanceof StatsError)) console.error('[stats] Propuesta:', err);
    const payload = { content: err instanceof StatsError ? `⚠️ ${err.message}` : '⚠️ Error interno.', flags: EPHEMERAL };
    try {
      if (i.replied || i.deferred) await i.followUp(payload); else await i.reply(payload);
    } catch { /* nada */ }
    return true;
  }
}



const HANDLERS = {
  async ver(i) {
    const open = (sheet) => menu.menuPayload(sheet, sheet.state === 'fight' ? 'status' : 'stat', { userId: i.user.id });
    const q = i.options.getString('personaje');
    if (q) {
      await reply(i, open(stats.mustResolve(q)));
      return;
    }
    const mine = stats.sheetsOwnedBy(i.user.id);
    if (mine.length === 0) throw new StatsError('No tienes ninguna hoja de personaje.');
    if (mine.length === 1) {
      await reply(i, open(mine[0]));
      return;
    }
    const { ActionRowBuilder: Row, StringSelectMenuBuilder } = require('discord.js');
    const row = new Row().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId('stats|pick|ver')
        .setPlaceholder('Elige uno de tus personajes')
        .addOptions(mine.map((s) => ({ label: s.name, value: s.id }))),
    );
    await reply(i, { content: 'Selecciona un personaje:', components: [row], flags: EPHEMERAL });
  },

  

  

  async listar(i) {
    const all = stats.listSheets();
    if (!all.length) throw new StatsError('Todavía no hay personajes. Crea uno con `/crearficha`.');
    const lines = all.slice(0, 40).map((s) =>
      `**${s.name}** — LV ${s.lv} · HP ${s.hp}/${s.maxHp} · ${s.owner ? `<@${s.owner}>` : 'NPC'}`);
    if (all.length > 40) lines.push(`…y ${all.length - 40} más.`);
    await reply(i, {
      flags: EPHEMERAL,
      embeds: [new EmbedBuilder().setColor(COLOR.info).setTitle(`Personajes (${all.length})`).setDescription(lines.join('\n'))],
    });
  },



  async xp(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const query = i.options.getString('habilidad', true);
    const amount = i.options.getInteger('cantidad', true);
    const r = stats.addAbilityXp(sheet, query, amount, i.channelId);
    const need = stats.xpNeed(r.ab);

    await reply(i, {
      content: `**${sheet.name}** · **${r.ab.name}**: XP ${r.ab.xp}/${need}${r.ab.pending ? ' — mejora pendiente' : ''}`,
      flags: EPHEMERAL,
    });

    if (r.leveled) {
      const link = `https://discord.com/channels/${i.guildId}/${staffChannelId()}`;
      const ping = process.env.STAFF_PING_USER_ID ? `<@${process.env.STAFF_PING_USER_ID}> ` : '';
      const users = [sheet.owner, process.env.STAFF_PING_USER_ID].filter(Boolean);
      await i.channel.send({
        content: `${sheet.owner ? `<@${sheet.owner}> ` : ''}Tu habilidad **${r.ab.name}** mejoro hasta un punto remarcable, ¿Crees saber cómo?\n${ping}${link}`,
        components: [proposalButtons(sheet, r.ab, 'ask')],
        allowedMentions: { users, roles: [] },
      });
      await sendToStaff(i.client, {
        content: `**${sheet.name}** puede mejorar **${r.ab.name}**. Esperando propuesta del jugador.`,
        embeds: [proposalEmbed(sheet, r.ab)],
        components: [proposalButtons(sheet, r.ab)],
        allowedMentions: NO_PINGS,
      });
    }
  },



  async aceptar(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const ab = stats.acceptAbilityLevel(sheet, i.options.getString('habilidad', true));
    await reply(i, {
      content: `**${sheet.name}** · **${ab.name}** subió a nivel **${ab.level}** y recibió **6 puntos**.`,
    });
  },



  async mejora(i) {
    const sheet = getSheet(i);
    const query = i.options.getString('habilidad', true);
    const targetQuery = i.options.getString('objetivo');
    const key = i.options.getString('mejora', true);
    const amount = i.options.getInteger('cantidad') ?? 1;
    const r = stats.upgradeAbility(sheet, query, targetQuery, key, amount);
    await reply(i, {
      content: `Mejoraste **${r.target.name}** (${key}) x${amount}.\nCoste: **${r.spent} punto(s)**.\nPuntos restantes de **${r.ab.name}**: **${r.ab.points}**.`,
      flags: EPHEMERAL,
    });
  },



  async corrupted(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const amount = i.options.getInteger('cantidad', true);
    const max = i.options.getInteger('maximo');
    if (max !== null) stats.updateSheet(sheet, { corruptedMax: max });
    stats.addCorrupted(sheet, amount);
    await reply(i, {
      embeds: [new EmbedBuilder().setColor(COLOR.corrupt).setTitle(`${sheet.name} — CORRUPTED`)
        .setDescription(`${stats.hpBar(sheet.corrupted, sheet.corruptedMax)}\n**${sheet.corrupted}/${sheet.corruptedMax}**`)],
    });
  },



  async reprogramar(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    stats.reprogram(sheet);
    await reply(i, {
      content: `**${sheet.name}**: Todo tu codigo fue re hecho, te sientes bien aun si antes no lo estabas.`,
    });
  },



  async estilo(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const style = i.options.getString('estilo', true);
    stats.setStyle(sheet, style);
    await reply(i, {
      content: `**${sheet.name}** ahora usa estilo **${style === 'deltarune' ? 'DELTARUNE' : 'UNDERTALE'}**.`,
    });
  },



  async crear(i) {
    const o = i.options;
    const sheet = stats.createSheet({
      name: o.getString('nombre', true),
      owner: o.getUser('jugador')?.id,
      lv: o.getInteger('lv'),
      maxHp: o.getInteger('hp'),
      atk: o.getInteger('atk'),
      def: o.getInteger('def'),
    });
    const note = `Hoja creada: **${sheet.name}** — ${sheet.owner ? `dueño: <@${sheet.owner}>` : 'NPC (sin dueño)'}`;
    await reply(i, {
      ...menu.menuPayload(sheet, 'stat', { userId: i.user.id, note }),
      allowedMentions: sheet.owner ? { users: [sheet.owner] } : NO_PINGS,
    });
  },



  async editar(i) {
    const o = i.options;
    const sheet = stats.mustResolve(o.getString('personaje', true));
    const patch = {
      name: o.getString('nombre'),
      owner: o.getUser('jugador')?.id,
      lv: o.getInteger('lv'),
      maxHp: o.getInteger('hp_max'),
      hp: o.getInteger('hp'),
      atk: o.getInteger('atk'),
      def: o.getInteger('def'),
      exp: o.getInteger('exp'),
      gold: o.getInteger('oro'),
      corrupted: o.getInteger('corrupted'),
      corruptedMax: o.getInteger('corrupted_max'),
      weaponName: o.getString('arma'),
      weaponAtk: o.getInteger('arma_atk'),
      armorName: o.getString('armadura'),
      armorDef: o.getInteger('armadura_def'),
      image: o.getString('imagen'),
    };
    if (Object.values(patch).every((v) => v === null || v === undefined)) {
      throw new StatsError('No indicaste nada que cambiar.');
    }
    stats.updateSheet(sheet, patch);
    await reply(i, { content: `**${sheet.name}** actualizado.`, embeds: [sheetEmbed(sheet)] });
  },



  async combate_cancelar(i) {
    const f = stats.getFight(i.channelId);
    if (!f) throw new StatsError('No hay ninguna batalla activa en este canal.');

    const mine = stats.sheetsOwnedBy(i.user.id);
    const isParticipant = mine.some((s) => f.players.includes(s.id));
    if (!isParticipant && !isStaff(i)) {
      throw new StatsError('Solo los participantes de la batalla o el staff pueden cancelarla.');
    }

    await battle.endFight(i, f, 'cancelada');
    await reply(i, { content: '⚔️ La batalla fue cancelada.' });
  },




  async dano(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const extraReduction = fightDefendBonus(i, sheet);
    const r = stats.applyDamage(sheet, i.options.getInteger('cantidad', true), {
      ignoreDef: i.options.getBoolean('ignorar_def') ?? false,
      extraReduction,
    });
    const lines = [
      `Daño bruto: **${r.raw}**`,
      `Reducción por DEF: **−${r.reduction}**${r.ignoreDef ? ' *(ignorada)*' : ''}`,
      `Daño final: **${r.dealt}**`,
    ];
    await reply(i, { embeds: [damageEmbed(`${sheet.name} recibe ${r.dealt} de daño`, lines, sheet, r)] });
  },




  async curar(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const r = stats.heal(sheet, i.options.getInteger('cantidad'));
    const title = r.healed > 0 ? `${sheet.name} recupera ${r.healed} HP` : `${sheet.name} ya tenía el HP al máximo`;
    await reply(i, {
      embeds: [new EmbedBuilder().setColor(COLOR.heal).setTitle(title).setDescription(hpLine(r.hpBefore, r.hpAfter, sheet.maxHp))],
    });
  },



  async atacar(i) {
    const o = i.options;
    const att = stats.mustResolve(o.getString('atacante', true));
    const tgt = stats.mustResolve(o.getString('objetivo', true));
    const bonus = o.getInteger('bonus') ?? 0;
    const ignoreDef = o.getBoolean('ignorar_def') ?? false;
    const preview = o.getBoolean('solo_calcular') ?? false;
    const base = stats.damageOut(att);
    const raw = Math.max(0, base + bonus);
    const opts = { ignoreDef, extraReduction: fightDefendBonus(i, tgt) };
    const r = preview ? stats.calcDamage(tgt, raw, opts) : stats.applyDamage(tgt, raw, opts);
    const bonusText = bonus ? ` ${bonus > 0 ? '+' : '−'} ${Math.abs(bonus)} (bonus)` : '';
    const lines = [
      `ATK de ${att.name}: ${stats.atkTotal(att)} ÷ ${RULES.ATK_DIVISOR} = **${base}**${bonusText}`,
      `Reducción por DEF de ${tgt.name}: **−${r.reduction}**${ignoreDef ? ' *(ignorada)*' : ''}`,
      `Daño final: **${r.dealt}**`,
    ];
    await reply(i, {
      embeds: [damageEmbed(`${att.name} ataca a ${tgt.name}`, lines, tgt, r, preview ? 'Solo cálculo: no se aplicó el daño.' : null)],
    });
  },




  async oro(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const r = stats.addGold(sheet, i.options.getInteger('cantidad', true));
    await reply(i, { content: `**${sheet.name}**: ${r.before} G → **${r.after} G** (${r.delta >= 0 ? '+' : ''}${r.delta})` });
  },



  async exp(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const r = stats.addExp(sheet, i.options.getInteger('cantidad', true));
    let msg = `**${sheet.name}** gana ${r.after - r.before} EXP (${r.before} → ${r.after}).`;
    if (r.levelsGained > 0) {
      msg += `\n*Tu LOVE aumentó.* LV ${r.lvBefore} → **LV ${r.lv}**. Ajusta sus stats con \`/editarficha\` si hace falta.`;
    }
    await reply(i, { content: msg });
  },



  async kills(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const r = stats.addKills(sheet, i.options.getInteger('cantidad', true));
    await reply(i, { content: `**${sheet.name}**: ${r.before} → **${r.after}** kills` });
  },



  async alma(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const soul = stats.setSoul(sheet, i.options.getString('alma', true));
    await reply(i, menu.menuPayload(sheet, 'stat', { userId: i.user.id, note: `El alma de **${sheet.name}** ahora es de **${soul.label}**.` }));
  },



  async rc(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const v = stats.setRc(sheet, i.options.getInteger('valor', true));
    await reply(i, { content: `**${sheet.name}**: RC = **${v}**` });
  },



  async rp(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const zone = i.options.getString('zona', true);
    const r = stats.addRp(sheet, zone, i.options.getInteger('cantidad', true));
    const label = RULES.ZONES.find((z) => z.key === zone)?.label ?? zone;
    await reply(i, { content: `**${sheet.name}** · ${label}: ${r.before} → **${r.after}** RP (total ${r.total})` });
  },



  async atributo(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const key = i.options.getString('atributo', true);
    const t = stats.setAttr(sheet, key, i.options.getInteger('valor'), i.options.getInteger('bono'));
    const label = RULES.ATTRS.find((a) => a.key === key)?.label ?? key;
    await reply(i, { content: `**${sheet.name}** · ${label}: **${t.v}** ${stats.fmtBonus(stats.attrBonus(sheet, key))}` });
  },



  async telefono(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const n = stats.setPhone(sheet, i.options.getString('numero', true));
    await reply(i, { content: `Número de **${sheet.name}**: **${n}**`, flags: EPHEMERAL });
  },



  async habilidad_agregar(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const o = i.options;
    const ab = stats.addAbility(sheet, {
      name: o.getString('nombre', true),
      desc: o.getString('descripcion'),
      msg: o.getString('mensaje'),
      kind: o.getString('tipo') || 'passive',
      scope: o.getString('alcance'),
      parent: o.getString('padre'),
      costRes: o.getString('coste_recurso'),
      costAmount: o.getInteger('coste_cantidad'),
      gainRes: o.getString('suma_recurso'),
      gainAmount: o.getInteger('suma_cantidad'),
      cdTurns: o.getInteger('cd_turnos'),
      damage: o.getInteger('dano_adicional'),
      boost: { atk: o.getInteger('boost_atk'), def: o.getInteger('boost_def'), turns: o.getInteger('boost_turnos') },
      stat: {
        label: o.getString('stat_nombre'), type: o.getString('stat_tipo') || 'number', value: o.getInteger('stat_valor'),
        max: o.getInteger('stat_max'), op: o.getString('stat_op'), factor: o.getInteger('stat_factor'),
      },
    });
    const meta = stats.abilityMeta(ab);
    await reply(i, { content: `**${sheet.name}** aprende **${stats.abilityPath(sheet, ab)}** | ${stats.kindLabel(ab)}${meta ? ` \`${meta}\`` : ''}${ab.desc ? ` — ${ab.desc}` : ''}${ab.stat ? `\n${stats.statText(ab.stat)}` : ''}` });
  },



  async habilidad_editar(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const o = i.options;
    const ab = stats.editAbility(sheet, o.getString('habilidad', true), {
      name: o.getString('nombre'),
      desc: o.getString('descripcion'),
      msg: o.getString('mensaje'),
      kind: o.getString('tipo'),
      scope: o.getString('alcance'),
      costRes: o.getString('coste_recurso'),
      costAmount: o.getInteger('coste_cantidad'),
      gainRes: o.getString('suma_recurso'),
      gainAmount: o.getInteger('suma_cantidad'),
      cdTurns: o.getInteger('cd_turnos'),
      damage: o.getInteger('dano_adicional'),
      boost: { atk: o.getInteger('boost_atk'), def: o.getInteger('boost_def'), turns: o.getInteger('boost_turnos') },
    });
    const meta = stats.abilityMeta(ab);
    await reply(i, { content: `**${sheet.name}** · **${stats.abilityPath(sheet, ab)}** | ${stats.kindLabel(ab)}${meta ? ` \`${meta}\`` : ''}${ab.desc ? ` — ${ab.desc}` : ''}\n${stats.abilityMessage(sheet, ab)}` });
  },



  async habilidad_stat(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const ab = stats.setAbilityStat(sheet, i.options.getString('habilidad', true), i.options.getInteger('valor', true), i.options.getInteger('max'));
    await reply(i, { content: `**${sheet.name}** · ${ab.name}: ${stats.statText(ab.stat)}` });
  },



  async habilidad_quitar(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const ab = stats.removeAbility(sheet, i.options.getString('habilidad', true));
    await reply(i, { content: `**${sheet.name}** ya no tiene **${ab.name}**.` });
  },



  async 'item.agregar'(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const item = stats.addItem(sheet, i.options.getString('nombre', true), i.options.getInteger('curacion'),
      i.options.getString('desbloquea'), i.options.getString('descripcion'),
      { atk: i.options.getInteger('atk'), def: i.options.getInteger('def'), slot: i.options.getString('equipo'), qty: i.options.getInteger('cantidad') });
    await reply(i, {
      content: `**${sheet.name}** obtiene **${item.name}${stats.qtyOf(item) > 1 ? ` x${stats.qtyOf(item)}` : ''}**${item.heal ? ` (cura ${item.heal} HP)` : ''}${item.slot ? ` — equipable (${RULES.SLOTS[item.slot]}): AT ${item.atk} / DF ${item.def}` : ''}${item.unlock ? ` — desbloquea ${RULES.UNLOCKS[item.unlock]}` : ''}. [${sheet.items.length}/${RULES.MAX_ITEMS}]`,
    });
  },



  async 'item.quitar'(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const item = stats.removeItem(sheet, i.options.getString('item', true));
    await reply(i, { content: `**${sheet.name}** ya no tiene **${item.name}**. [${sheet.items.length}/${RULES.MAX_ITEMS}]` });
  },



  async 'item.usar'(i) {
    const sheet = getSheet(i);
    if (sheet.owner ? sheet.owner !== i.user.id : !isStaff(i)) {
      throw new StatsError('Solo el dueño del personaje o el staff pueden usar sus objetos.');
    }
    const { item, healing } = stats.useItem(sheet, i.options.getString('item', true));
    const embed = new EmbedBuilder().setColor(COLOR.heal).setTitle(`${sheet.name} usa ${item.name}`);
    if (healing) {
      embed.setDescription(`+${healing.healed} HP\n${hpLine(healing.hpBefore, healing.hpAfter, sheet.maxHp)}`);
    } else {
      embed.setDescription('Este objeto no tiene curación registrada.');
    }
    await reply(i, { embeds: [embed] });
  },



  async borrar(i) {
    if (!i.options.getBoolean('confirmar', true)) throw new StatsError('Pon `confirmar: True` para borrar la hoja.');
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    stats.deleteSheet(sheet);
    await reply(i, { content: `Hoja de **${sheet.name}** eliminada.` });
  },



    async exportar(i) {
    const file = new AttachmentBuilder(Buffer.from(stats.exportJson(), 'utf8'), {
      name: `stats-${new Date().toISOString().slice(0, 10)}.json`,
    });
    await reply(i, { flags: EPHEMERAL, content: 'Copia de seguridad de todas las hojas:', files: [file] });
  },




  async narrar(i) {
    const texto = i.options.getString('texto', true);

    const embed = new EmbedBuilder()
      .setColor(COLOR.info)
      .setDescription(texto);

    await reply(i, { embeds: [embed] });
  },
};




async function autocomplete(interaction) {
  try {
    const focused = interaction.options.getFocused(true);
    const q = String(focused.value ?? '').trim().toLowerCase();
    let choices;
    if (focused.name === 'habilidad' || focused.name === 'padre' || focused.name === 'objetivo') {
      const picked = interaction.options.getString('personaje');
      const sheet = picked ? stats.resolve(picked) : null;
      choices = (sheet ? stats.orderedAbilities(sheet).filter((a) => focused.name !== 'padre' || !a.parent) : [])
        .map((a) => stats.abilityPath(sheet, a))
        .filter((n) => n.toLowerCase().includes(q))
        .map((n) => ({ name: n.slice(0, 100), value: n.slice(0, 100) }));
    } else if (focused.name === 'item') {
      const picked = interaction.options.getString('personaje');
      let sheet = picked ? stats.resolve(picked) : null;
      if (!picked) {
        const mine = stats.sheetsOwnedBy(interaction.user.id);
        if (mine.length === 1) sheet = mine[0];
      }
      const seen = new Set();
      choices = (sheet?.items ?? [])
        .filter((it) => it.name.toLowerCase().includes(q) && !seen.has(it.name) && seen.add(it.name))
        .map((it) => ({ name: it.name, value: it.name }));
    } else {
      choices = stats.listSheets()
        .filter((s) => s.name.toLowerCase().includes(q))
        .map((s) => ({ name: `${s.name} (LV ${s.lv} · ${s.hp}/${s.maxHp} HP)`.slice(0, 100), value: s.name }));
    }
    await interaction.respond(choices.slice(0, 25));
  } catch { /* caducó */ }
}




async function handle(interaction) {
  if (!interaction.isChatInputCommand() && !interaction.isAutocomplete()) return false;
  const route = ROUTES[interaction.commandName];
  if (!route) return false;
  if (interaction.isAutocomplete()) {
    await autocomplete(interaction);
    return true;
  }
  try {
    const key = route(interaction.options.getSubcommand(false));
    const fn = HANDLERS[key];
    if (!fn) throw new StatsError('Subcomando desconocido.');
    if (STAFF_ONLY.has(key) && !isStaff(interaction)) throw new StatsError('Solo el staff puede usar este subcomando.');
    await fn(interaction);
  } catch (err) {
    if (!(err instanceof StatsError)) console.error('[stats] Error inesperado:', err);
    const payload = {
      content: err instanceof StatsError ? `⚠️ ${err.message}` : '⚠️ Error interno con las stats. Revisa la consola del bot.',
      flags: EPHEMERAL,
      allowedMentions: NO_PINGS,
    };
    try {
      if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
      else await interaction.reply(payload);
    } catch (e) {
      console.error('[stats] No pude responder:', e.message);
    }
  }
  return true;
}




function attach(client) {
  client.on('interactionCreate', async (interaction) => {
    try {
      menu.touch(interaction);
      if (await handleProposal(interaction)) return;
      if (await battle.handleComponent(interaction)) return;
      if (await battle.handleCommand(interaction)) return;
      if (await menu.handleComponent(interaction)) return;
      if (await menu.handleCommand(interaction)) return;
      await handle(interaction);
    } catch (err) {
      console.error('[stats]', err);
    }
  });
}




module.exports = { commandData, handle, attach };