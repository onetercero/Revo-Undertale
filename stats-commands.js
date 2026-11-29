'use strict';
/**
 * stats-commands.js — Comando /stats (hojas de personaje estilo Undertale).
 *
 * Integración (2 líneas, ver LEEME_STATS.md):
 *   1) Añade `...require('./stats-commands').commandData` a la lista de comandos que registras al arrancar.
 *   2) Después de crear el client:  require('./stats-commands').attach(client);
 */
const {
  SlashCommandBuilder, EmbedBuilder, AttachmentBuilder,
  PermissionFlagsBits, MessageFlags,
} = require('discord.js');
const stats = require('./stats');
const statsImage = require('./stats-image');

const { StatsError, RULES, MAX_STAT } = stats;
const EPHEMERAL = MessageFlags.Ephemeral;
const NO_PINGS = { parse: [] };

// ════════════════════════════════════════════════════════════
//  Definición del comando
// ════════════════════════════════════════════════════════════
const personaje = (o, desc = 'Personaje', required = true) =>
  o.setName('personaje').setDescription(desc).setRequired(required).setAutocomplete(true);
const ignorarDef = (o) => o.setName('ignorar_def').setDescription('Daño real: ignora la DEF');
const intOpt = (o, name, desc, min, max) =>
  o.setName(name).setDescription(desc).setMinValue(min).setMaxValue(max);

const command = new SlashCommandBuilder()
  .setName('stats')
  .setDescription('Hojas de personaje estilo Undertale')
  .addSubcommand((s) => s.setName('ver').setDescription('Muestra una hoja de personaje')
    .addStringOption((o) => personaje(o, 'Personaje (si lo omites, el tuyo)', false)))
  .addSubcommand((s) => s.setName('listar').setDescription('Lista todos los personajes'))
  .addSubcommand((s) => s.setName('crear').setDescription('(Staff) Crea una hoja de personaje')
    .addStringOption((o) => o.setName('nombre').setDescription('Nombre del personaje').setRequired(true).setMaxLength(32))
    .addUserOption((o) => o.setName('jugador').setDescription('Dueño de la hoja (vacío = NPC)'))
    .addIntegerOption((o) => intOpt(o, 'lv', 'LV inicial', 1, RULES.MAX_LV))
    .addIntegerOption((o) => intOpt(o, 'hp', 'HP máximo', 1, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'atk', 'ATK base', 0, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'def', 'DEF base', 0, MAX_STAT)))
  .addSubcommand((s) => s.setName('editar').setDescription('(Staff) Edita cualquier dato de una hoja')
    .addStringOption((o) => personaje(o))
    .addStringOption((o) => o.setName('nombre').setDescription('Nuevo nombre').setMaxLength(32))
    .addUserOption((o) => o.setName('jugador').setDescription('Nuevo dueño de la hoja'))
    .addIntegerOption((o) => intOpt(o, 'lv', 'LV (la EXP pasa al inicio de ese LV)', 1, RULES.MAX_LV))
    .addIntegerOption((o) => intOpt(o, 'hp_max', 'HP máximo', 1, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'hp', 'HP actual', 0, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'atk', 'ATK base', 0, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'def', 'DEF base', 0, MAX_STAT))
    .addIntegerOption((o) => intOpt(o, 'exp', 'EXP total', 0, 999999))
    .addIntegerOption((o) => intOpt(o, 'oro', 'G (fija la cantidad exacta)', 0, RULES.MAX_GOLD))
    .addStringOption((o) => o.setName('arma').setDescription('Nombre del arma').setMaxLength(32))
    .addIntegerOption((o) => intOpt(o, 'arma_atk', 'Bonus de ATK del arma', -MAX_STAT, MAX_STAT))
    .addStringOption((o) => o.setName('armadura').setDescription('Nombre de la armadura').setMaxLength(32))
    .addIntegerOption((o) => intOpt(o, 'armadura_def', 'Bonus de DEF de la armadura', -MAX_STAT, MAX_STAT))
    .addStringOption((o) => o.setName('imagen').setDescription('Enlace de imagen (o "quitar")').setMaxLength(512)))
  .addSubcommand((s) => s.setName('dano').setDescription('(Staff) Aplica daño a un personaje (la DEF lo reduce)')
    .addStringOption((o) => personaje(o))
    .addIntegerOption((o) => intOpt(o, 'cantidad', 'Daño bruto, antes de la DEF', 1, 999999).setRequired(true))
    .addBooleanOption(ignorarDef))
  .addSubcommand((s) => s.setName('curar').setDescription('(Staff) Cura HP (sin cantidad = curación completa)')
    .addStringOption((o) => personaje(o))
    .addIntegerOption((o) => intOpt(o, 'cantidad', 'HP a recuperar', 1, MAX_STAT)))
  .addSubcommand((s) => s.setName('atacar').setDescription('(Staff) Un personaje ataca a otro: ATK ÷ 2, menos la DEF del objetivo')
    .addStringOption((o) => o.setName('atacante').setDescription('Quien ataca').setRequired(true).setAutocomplete(true))
    .addStringOption((o) => o.setName('objetivo').setDescription('Quien recibe el golpe').setRequired(true).setAutocomplete(true))
    .addIntegerOption((o) => intOpt(o, 'bonus', 'Bonus (o penalización) al daño, p. ej. por un QTE', -9999, 9999))
    .addBooleanOption(ignorarDef)
    .addBooleanOption((o) => o.setName('solo_calcular').setDescription('Solo muestra el resultado, sin aplicar el daño')))
  .addSubcommand((s) => s.setName('oro').setDescription('(Staff) Suma o resta G (usa negativo para gastar)')
    .addStringOption((o) => personaje(o))
    .addIntegerOption((o) => intOpt(o, 'cantidad', 'G a sumar (negativo = restar)', -RULES.MAX_GOLD, RULES.MAX_GOLD).setRequired(true)))
  .addSubcommand((s) => s.setName('exp').setDescription('(Staff) Da EXP; sube de LV automáticamente')
    .addStringOption((o) => personaje(o))
    .addIntegerOption((o) => intOpt(o, 'cantidad', 'EXP a dar', 1, 999999).setRequired(true)))
  .addSubcommand((s) => s.setName('kills').setDescription('(Staff) Suma o resta kills')
    .addStringOption((o) => personaje(o))
    .addIntegerOption((o) => intOpt(o, 'cantidad', 'Kills a sumar (negativo = restar)', -9999, 9999).setRequired(true)))
  .addSubcommandGroup((g) => g.setName('item').setDescription('Inventario (8 espacios)')
    .addSubcommand((s) => s.setName('agregar').setDescription('(Staff) Añade un objeto al inventario')
      .addStringOption((o) => personaje(o))
      .addStringOption((o) => o.setName('nombre').setDescription('Nombre del objeto').setRequired(true).setMaxLength(32))
      .addIntegerOption((o) => intOpt(o, 'curacion', 'HP que cura al usarlo (0 = nada)', 0, MAX_STAT)))
    .addSubcommand((s) => s.setName('quitar').setDescription('(Staff) Quita un objeto sin usarlo')
      .addStringOption((o) => personaje(o))
      .addStringOption((o) => o.setName('item').setDescription('Objeto').setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName('usar').setDescription('Usa un objeto (cura si tiene curación)')
      .addStringOption((o) => o.setName('item').setDescription('Objeto').setRequired(true).setAutocomplete(true))
      .addStringOption((o) => personaje(o, 'Personaje (si lo omites, el tuyo)', false))))
  .addSubcommand((s) => s.setName('borrar').setDescription('(Staff) Elimina una hoja para siempre')
    .addStringOption((o) => personaje(o))
    .addBooleanOption((o) => o.setName('confirmar').setDescription('Pon True para confirmar').setRequired(true)))
  .addSubcommand((s) => s.setName('exportar').setDescription('(Staff) Descarga una copia de seguridad (JSON)'));

const commandData = [command.toJSON()];

// ════════════════════════════════════════════════════════════
//  Permisos (mismo criterio que /qte: administrador o STAFF_ROLE_ID)
// ════════════════════════════════════════════════════════════
function isStaff(interaction) {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  const roleId = process.env.STAFF_ROLE_ID;
  const roles = interaction.member?.roles;
  if (!roleId || !roles) return false;
  return Array.isArray(roles) ? roles.includes(roleId) : roles.cache.has(roleId);
}

const STAFF_ONLY = new Set([
  'crear', 'editar', 'dano', 'curar', 'atacar', 'oro', 'exp', 'kills',
  'item.agregar', 'item.quitar', 'borrar', 'exportar',
]);

// ════════════════════════════════════════════════════════════
//  Embeds
// ════════════════════════════════════════════════════════════
const COLOR = { sheet: 0xffd800, damage: 0xe74c3c, heal: 0x2ecc71, info: 0x3498db };

function hpLine(before, after, max) {
  const arrow = before === after ? `${after}` : `${before} → ${after}`;
  return `❤️ **HP** ${arrow} / ${max}\n${stats.hpBar(after, max)}`;
}

function sheetEmbed(s) {
  const items = s.items.length
    ? s.items.map((i) => `* ${i.name}${i.heal ? ` (+${i.heal} HP)` : ''}`).join('\n')
    : '*(vacío)*';
  const embed = new EmbedBuilder()
    .setColor(COLOR.sheet)
    .setDescription('```\n' + stats.renderSheetText(s) + '\n```')
    .addFields(
      { name: '❤️ HP', value: `${stats.hpBar(s.hp, s.maxHp)} **${s.hp}/${s.maxHp}**${s.hp === 0 ? '  💀 *Caído*' : ''}` },
      { name: '⚔️ Daño que causa', value: `**${stats.damageOut(s)}**  (ATK ${stats.atkTotal(s)} ÷ ${RULES.ATK_DIVISOR})`, inline: true },
      { name: '🛡️ Reducción de daño', value: `**−${stats.reduction(s)}**  (DEF ${stats.defTotal(s)} ÷ ${RULES.DEF_DIVISOR})`, inline: true },
      { name: `🎒 ITEM (${s.items.length}/${RULES.MAX_ITEMS})`, value: items },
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
  if (r.down) embed.addFields({ name: '\u200b', value: `💀 **${sheet.name}** ha caído.` });
  if (footer) embed.setFooter({ text: footer });
  return embed;
}

// ════════════════════════════════════════════════════════════
//  Utilidades de comando
// ════════════════════════════════════════════════════════════
const reply = (interaction, payload) => interaction.reply({ allowedMentions: NO_PINGS, ...payload });

/** Hoja indicada en `personaje`; si se omite, la única hoja del que escribe el comando. */
function getSheet(interaction, optName = 'personaje') {
  const q = interaction.options.getString(optName);
  if (q) return stats.mustResolve(q);
  const mine = stats.sheetsOwnedBy(interaction.user.id);
  if (mine.length === 1) return mine[0];
  if (mine.length === 0) throw new StatsError('No tienes ninguna hoja de personaje. Pídele al staff que te cree una con `/stats crear`.');
  throw new StatsError(`Tienes varios personajes (${mine.map((s) => s.name).join(', ')}). Indica cuál con la opción \`personaje\`.`);
}

// ════════════════════════════════════════════════════════════
//  Subcomandos
// ════════════════════════════════════════════════════════════
const HANDLERS = {
  async ver(i) {
    const sheet = getSheet(i);
    if (statsImage.available()) {
      const file = new AttachmentBuilder(statsImage.renderSheetImage(sheet), { name: 'stats.png' });
      return reply(i, { files: [file] });
    }
    await reply(i, { embeds: [sheetEmbed(sheet)] });
  },

  async listar(i) {
    const all = stats.listSheets();
    if (!all.length) throw new StatsError('Todavía no hay personajes. Crea uno con `/stats crear`.');
    const lines = all.slice(0, 40).map((s) =>
      `**${s.name}** — LV ${s.lv} · HP ${s.hp}/${s.maxHp} · ${s.owner ? `<@${s.owner}>` : 'NPC'}`);
    if (all.length > 40) lines.push(`…y ${all.length - 40} más.`);
    await reply(i, {
      flags: EPHEMERAL,
      embeds: [new EmbedBuilder().setColor(COLOR.info).setTitle(`Personajes (${all.length})`).setDescription(lines.join('\n'))],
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
    await reply(i, { content: `✅ Hoja creada: **${sheet.name}**`, embeds: [sheetEmbed(sheet)] });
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
    await reply(i, { content: `✏️ **${sheet.name}** actualizado.`, embeds: [sheetEmbed(sheet)] });
  },

  async dano(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const r = stats.applyDamage(sheet, i.options.getInteger('cantidad', true), {
      ignoreDef: i.options.getBoolean('ignorar_def') ?? false,
    });
    const lines = [
      `Daño bruto: **${r.raw}**`,
      `Reducción por DEF: **−${r.reduction}**${r.ignoreDef ? ' *(ignorada)*' : ''}`,
      `Daño final: **${r.dealt}**`,
    ];
    await reply(i, { embeds: [damageEmbed(`💥 ${sheet.name} recibe ${r.dealt} de daño`, lines, sheet, r)] });
  },

  async curar(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const r = stats.heal(sheet, i.options.getInteger('cantidad'));
    const title = r.healed > 0 ? `💚 ${sheet.name} recupera ${r.healed} HP` : `💚 ${sheet.name} ya tenía el HP al máximo`;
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
    const opts = { ignoreDef };
    const r = preview ? stats.calcDamage(tgt, raw, opts) : stats.applyDamage(tgt, raw, opts);

    const bonusText = bonus ? ` ${bonus > 0 ? '+' : '−'} ${Math.abs(bonus)} (bonus)` : '';
    const lines = [
      `ATK de ${att.name}: ${stats.atkTotal(att)} ÷ ${RULES.ATK_DIVISOR} = **${base}**${bonusText}`,
      `Reducción por DEF de ${tgt.name}: **−${r.reduction}**${ignoreDef ? ' *(ignorada)*' : ''}`,
      `Daño final: **${r.dealt}**`,
    ];
    await reply(i, {
      embeds: [damageEmbed(`⚔️ ${att.name} ataca a ${tgt.name}`, lines, tgt, r, preview ? 'Solo cálculo: no se aplicó el daño.' : null)],
    });
  },

  async oro(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const r = stats.addGold(sheet, i.options.getInteger('cantidad', true));
    await reply(i, { content: `💰 **${sheet.name}**: ${r.before} G → **${r.after} G** (${r.delta >= 0 ? '+' : ''}${r.delta})` });
  },

  async exp(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const r = stats.addExp(sheet, i.options.getInteger('cantidad', true));
    let msg = `✨ **${sheet.name}** gana ${r.after - r.before} EXP (${r.before} → ${r.after}).`;
    if (r.levelsGained > 0) {
      msg += `\n🔺 *Tu LOVE aumentó.* LV ${r.lvBefore} → **LV ${r.lv}**. Ajusta sus stats con \`/stats editar\` si hace falta.`;
    }
    await reply(i, { content: msg });
  },

  async kills(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const r = stats.addKills(sheet, i.options.getInteger('cantidad', true));
    await reply(i, { content: `☠️ **${sheet.name}**: ${r.before} → **${r.after}** kills` });
  },

  async 'item.agregar'(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const item = stats.addItem(sheet, i.options.getString('nombre', true), i.options.getInteger('curacion'));
    await reply(i, {
      content: `🎒 **${sheet.name}** obtiene **${item.name}**${item.heal ? ` (cura ${item.heal} HP)` : ''}. [${sheet.items.length}/${RULES.MAX_ITEMS}]`,
    });
  },

  async 'item.quitar'(i) {
    const sheet = stats.mustResolve(i.options.getString('personaje', true));
    const item = stats.removeItem(sheet, i.options.getString('item', true));
    await reply(i, { content: `🗑️ **${sheet.name}** ya no tiene **${item.name}**. [${sheet.items.length}/${RULES.MAX_ITEMS}]` });
  },

  async 'item.usar'(i) {
    const sheet = getSheet(i);
    if (!isStaff(i) && sheet.owner !== i.user.id) {
      throw new StatsError('Solo el dueño del personaje o el staff pueden usar sus objetos.');
    }
    const { item, healing } = stats.useItem(sheet, i.options.getString('item', true));
    const embed = new EmbedBuilder().setColor(COLOR.heal).setTitle(`🍬 ${sheet.name} usa ${item.name}`);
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
    await reply(i, { content: `🗑️ Hoja de **${sheet.name}** eliminada.` });
  },

  async exportar(i) {
    const file = new AttachmentBuilder(Buffer.from(stats.exportJson(), 'utf8'), {
      name: `stats-${new Date().toISOString().slice(0, 10)}.json`,
    });
    await reply(i, { flags: EPHEMERAL, content: '📦 Copia de seguridad de todas las hojas:', files: [file] });
  },
};

// ════════════════════════════════════════════════════════════
//  Autocompletado
// ════════════════════════════════════════════════════════════
async function autocomplete(interaction) {
  try {
    const focused = interaction.options.getFocused(true);
    const q = String(focused.value ?? '').trim().toLowerCase();
    let choices;

    if (focused.name === 'item') {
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
  } catch {
    /* la interacción puede haber caducado: no pasa nada */
  }
}

// ════════════════════════════════════════════════════════════
//  Despacho
// ════════════════════════════════════════════════════════════
/** Devuelve true si la interacción era de /stats (y ya se atendió). */
async function handle(interaction) {
  if (!interaction.isChatInputCommand() && !interaction.isAutocomplete()) return false;
  if (interaction.commandName !== 'stats') return false;

  if (interaction.isAutocomplete()) {
    await autocomplete(interaction);
    return true;
  }

  try {
    const group = interaction.options.getSubcommandGroup(false);
    const key = group ? `${group}.${interaction.options.getSubcommand()}` : interaction.options.getSubcommand();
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
  client.on('interactionCreate', (interaction) => {
    handle(interaction).catch((err) => console.error('[stats]', err));
  });
}

module.exports = { commandData, handle, attach };
