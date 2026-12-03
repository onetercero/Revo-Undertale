'use strict';
/**
 * stats-menu.js — Menú interactivo estilo Undertale (ITEM / STAT / COMBAT / CELL / CORRUPT),
 * habilidades (/usar), pilas de objetos (/dar), llamadas con contactos y loot.
 * Incluye modo combate: COMBAT / ITEMS / STATUS.
 */
const {
  SlashCommandBuilder, EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
  PermissionFlagsBits, MessageFlags,
} = require('discord.js');
const stats = require('./stats');
const statsImage = require('./stats-image');
const battle = require('./stats-battle');
const { StatsError, RULES } = stats;





const EPHEMERAL = MessageFlags.Ephemeral;
const NO_PINGS = { parse: [] };
const COLOR = { sheet: 0xffd800, calc: 0x3498db, item: 0xe67e22, cell: 0x2ecc71, loot: 0x9b59b6, skill: 0xe91e63, corrupt: 0x8e44ad };





const commandData = [
  new SlashCommandBuilder().setName('buscar').setDescription('Busca objetos tirados en este canal')
    .addStringOption((o) => o.setName('personaje').setDescription('Personaje (si lo omites, el tuyo)').setAutocomplete(true)).toJSON(),
  new SlashCommandBuilder().setName('decir').setDescription('Habla por la llamada activa (cuadro de texto)')
    .addStringOption((o) => o.setName('texto').setDescription('Lo que dices').setRequired(true).setMaxLength(300)).toJSON(),
  new SlashCommandBuilder().setName('colgar').setDescription('Cuelga tu llamada activa').toJSON(),
  new SlashCommandBuilder().setName('usar').setDescription('Usa una habilidad activa (paga su coste y arranca su cooldown)')
    .addStringOption((o) => o.setName('habilidad').setDescription('Habilidad o "Padre > Sub"').setRequired(true).setAutocomplete(true))
    .addStringOption((o) => o.setName('objetivo').setDescription('Sobre quién (si la habilidad puede afectar a otros)').setAutocomplete(true))
    .addStringOption((o) => o.setName('personaje').setDescription('Quien la usa (si lo omites, el tuyo)').setAutocomplete(true))
    .addBooleanOption((o) => o.setName('apagar').setDescription('Apaga el efecto (% de ATK/DEF) en vez de usarla')).toJSON(),
  new SlashCommandBuilder().setName('dar').setDescription('Da objetos a otro personaje que esté en este canal')
    .addStringOption((o) => o.setName('item').setDescription('Objeto').setRequired(true).setAutocomplete(true))
    .addStringOption((o) => o.setName('destinatario').setDescription('Personaje que lo recibe').setRequired(true).setAutocomplete(true))
    .addIntegerOption((o) => o.setName('cantidad').setDescription('Unidades (por defecto 1)').setMinValue(1).setMaxValue(RULES.MAX_STACK))
    .addStringOption((o) => o.setName('personaje').setDescription('Quien da (si lo omites, el tuyo)').setAutocomplete(true)).toJSON(),
];





// ── Utilidades ───────────────────────────────────────────────
function isStaff(i) {
  if (i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  const roleId = process.env.STAFF_ROLE_ID;
  const roles = i.member?.roles;
  if (!roleId || !roles) return false;
  return Array.isArray(roles) ? roles.includes(roleId) : roles.cache.has(roleId);
}





const canControl = (i, sheet) => (sheet.owner ? sheet.owner === i.user.id : isStaff(i));





function needSheet(id) {
  const s = stats.getById(id);
  if (!s) throw new StatsError('Esa hoja ya no existe.');
  return s;
}





function sheetFor(i) {
  const q = i.options.getString('personaje');
  if (q) return stats.mustResolve(q);
  const mine = stats.sheetsOwnedBy(i.user.id);
  if (mine.length === 1) return mine[0];
  if (!mine.length) throw new StatsError('No tienes ninguna hoja de personaje. Pídele al staff que te cree una.');
  throw new StatsError(`Tienes varios personajes (${mine.map((s) => s.name).join(', ')}). Indica cuál con la opción \`personaje\`.`);
}





async function fail(i, err) {
  if (!(err instanceof StatsError)) console.error('[stats-menu]', err);
  const payload = {
    content: err instanceof StatsError ? `⚠️ ${err.message}` : '⚠️ Error interno. Revisa la consola del bot.',
    flags: EPHEMERAL, allowedMentions: NO_PINGS,
  };
  try {
    if (i.replied || i.deferred) await i.followUp(payload); else await i.reply(payload);
  } catch (e) { console.error('[stats-menu] no pude responder:', e.message); }
}





const lastChannel = new Map();
function touch(i) {
  if (i.user?.id && i.channelId) lastChannel.set(i.user.id, i.channelId);
}





async function sendTo(client, channelId, payload) {
  try {
    const ch = await client.channels.fetch(channelId);
    return await ch.send(payload);
  } catch (e) {
    console.error('[stats-menu] no pude enviar a', channelId, '-', e.message);
    return null;
  }
}





async function userInChannel(i, userId) {
  try {
    const member = await i.guild.members.fetch(userId);
    const perms = i.channel?.permissionsFor?.(member);
    if (perms) return perms.has(PermissionFlagsBits.ViewChannel);
  } catch { /* sin acceso: se usa el último canal conocido */ }
  return lastChannel.get(userId) === i.channelId;
}





const calls = new Map();
const callOf = (sheetId) => [...calls.values()].find((c) => c.a === sheetId || c.b === sheetId) || null;
const newCallId = () => Math.random().toString(36).slice(2, 8);
const channelsOf = (call, except) => [...new Set([call.chA, call.chB])].filter((c) => c !== except);
const cid = (...parts) => parts.join('|');





function speakerFor(call, i) {
  const sheets = [stats.getById(call.a), stats.getById(call.b)].filter(Boolean);
  return sheets.find((s) => canControl(i, s)) || null;
}





function findCallFor(i) {
  for (const c of calls.values()) if (c.state === 'active' && speakerFor(c, i)) return c;
  return null;
}





function endCall(call) {
  clearTimeout(call.timer);
  calls.delete(call.id);
}





function cleanSpeech(raw) {
  const text = String(raw ?? '').replace(/\s+/g, ' ').replace(/`/g, "'").trim();
  if (!text) throw new StatsError('Escribe algo para decir.');
  if (text.length > 300) throw new StatsError('Máximo 300 caracteres.');
  return text;
}





function textboxPayload(speaker, text) {
  const content = `📞 **${speaker.name}**`;
  if (statsImage.available()) {
    return { content, files: [new AttachmentBuilder(statsImage.renderTextbox(text), { name: 'textbox.png' })], allowedMentions: NO_PINGS };
  }
  return { content: `${content}\n\`\`\`\n* ${text}\n\`\`\``, allowedMentions: NO_PINGS };
}





async function resolveTarget(i, sheet, ab, query) {
  const scope = ab.scope || 'self';
  const q = String(query ?? '').trim();
  if (scope === 'self' || (!q && scope === 'any')) return sheet;
  if (!q) throw new StatsError(`${ab.name} se usa sobre otro personaje: indica el objetivo.`);
  const target = stats.resolve(q);
  if (!target) throw new StatsError(`No encuentro al personaje "${q}". Usa \`/stats listar\`.`);
  if (target.id !== sheet.id && target.owner && target.owner !== i.user.id) {
    if (!(await userInChannel(i, target.owner))) throw new StatsError(`El dueño de **${target.name}** no está en este canal.`);
  }
  return target;
}





function abilityPayload(sheet, r) {
  const line = stats.abilityMessage(sheet, r.ab, r.target);
  const extra = [];
  if (r.paid) extra.push(r.paid);
  if (r.gained) extra.push(r.gained);
  if (r.ab.cd) extra.push(`CD ${Math.max(0, r.ab.cd - (r.ab.upgrades?.cdReduce || 0))} turno(s)`);
  if (r.ab.boost) {
    const turns = (r.ab.boost.turns || 0) + (r.ab.upgrades?.buffTurns || 0);
    extra.push(`efecto${turns ? ` ${turns} turno(s)` : ' activo'}${r.target.id !== sheet.id ? ` en ${r.target.name}` : ''}`);
  }
  const ping = r.target.id !== sheet.id && r.target.owner ? `<@${r.target.owner}> ` : '';
  const note = `${ping}${extra.length ? `-# ${extra.join(' · ')}` : ''}`.trim();
  const p = { content: note, embeds: [], components: [], files: [], allowedMentions: ping ? { users: [r.target.owner] } : NO_PINGS };
  if (statsImage.available()) {
    p.files.push(new AttachmentBuilder(statsImage.renderTextbox(line), { name: `skill-${Date.now()}.png` }));
  } else {
    p.content = `\`\`\`\n* ${line}\n\`\`\`${note ? `\n${note}` : ''}`;
  }
  return p;
}





async function speak(i, call, raw) {
  const speaker = speakerFor(call, i);
  if (!speaker) throw new StatsError('No participas en esta llamada.');
  const text = cleanSpeech(raw);
  await i.reply(textboxPayload(speaker, text));
  for (const ch of channelsOf(call, i.channelId)) await sendTo(i.client, ch, textboxPayload(speaker, text));
}





function callButtons(call) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(cid('call', 'talk', call.id)).setLabel('Hablar').setEmoji('💬').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(cid('call', 'end', call.id)).setLabel('Colgar').setEmoji('📵').setStyle(ButtonStyle.Danger),
  );
}





async function startCall(i, A, phone) {
  if (!canControl(i, A)) throw new StatsError('Solo el dueño del personaje puede llamar con él.');
  if (!stats.hasCell(A)) throw new StatsError(`${A.name} no tiene teléfono.`);
  stats.ensureAllPhones();
  const B = stats.findByPhone(phone);
  if (!B) throw new StatsError('Ese número no existe o está fuera de servicio.');
  if (B.id === A.id) throw new StatsError('No puedes llamarte a ti mismo.');
  if (!stats.hasCell(B)) throw new StatsError(`${B.name} no tiene teléfono: no hay señal.`);
  if (callOf(A.id)) throw new StatsError('Ya estás en una llamada. Cuelga primero con `/colgar`.');
  if (callOf(B.id)) throw new StatsError('La línea está ocupada.');





  let chB = (B.owner && lastChannel.get(B.owner)) || i.channelId;
  try { await i.client.channels.fetch(chB); } catch { chB = i.channelId; }





  const call = { id: newCallId(), a: A.id, b: B.id, chA: i.channelId, chB, state: 'ringing', timer: null, ring: null };
  calls.set(call.id, call);
  await i.reply({ content: `📞 Llamando a **${B.name}**…${chB !== i.channelId ? ' (el aviso le llegó donde estaba jugando)' : ''}`, allowedMentions: NO_PINGS });





  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(cid('call', 'acc', call.id)).setLabel('Contestar').setEmoji('📞').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(cid('call', 'rej', call.id)).setLabel('Rechazar').setEmoji('📵').setStyle(ButtonStyle.Danger),
  );
  const ringPayload = {
    content: `📞 ${B.owner ? `<@${B.owner}> ` : ''}**${A.name}** te está llamando…`,
    components: [row],
    allowedMentions: B.owner ? { users: [B.owner] } : NO_PINGS,
  };
  if (statsImage.available()) {
    ringPayload.files = [new AttachmentBuilder(statsImage.renderTextbox(`Ring... ring... ${A.name} te está llamando.`), { name: 'ring.png' })];
  }
  call.ring = await sendTo(i.client, chB, ringPayload);
  if (!call.ring) {
    endCall(call);
    throw new StatsError('No pude avisar a la otra persona (¿el bot no ve ese canal?).');
  }
  call.timer = setTimeout(async () => {
    if (calls.get(call.id)?.state !== 'ringing') return;
    calls.delete(call.id);
    try { await call.ring.edit({ content: `📵 **${B.name}** no contestó a **${A.name}**.`, components: [], attachments: [] }); } catch { /* borrado */ }
    if (call.chA !== call.chB) await sendTo(i.client, call.chA, { content: `📵 **${B.name}** no contestó la llamada de **${A.name}**.`, allowedMentions: NO_PINGS });
  }, 60 * 1000);
}





// ── Modo combate ─────────────────────────────────────────────
function fightOf(sheet) {
  return sheet.fightChannelId ? stats.getFight(sheet.fightChannelId) : null;
}


function combatMenuPayload(sheet, page, opts = {}) {
  const userId = opts.userId;
  const tabs = ['combat', 'items', 'status'];
  const current = tabs.includes(page) ? page : 'combat';




  const p = {
    content: opts.note || '',
    embeds: [],
    files: [],
    components: [],
    allowedMentions: opts.ping ? { users: [opts.ping] } : NO_PINGS,
  };




  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(cid('m', 'cnav', sheet.id, userId, 'combat')).setLabel('COMBAT').setStyle(current === 'combat' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(cid('m', 'cnav', sheet.id, userId, 'items')).setLabel('ITEMS').setStyle(current === 'items' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(cid('m', 'cnav', sheet.id, userId, 'status')).setLabel('STATUS').setStyle(current === 'status' ? ButtonStyle.Primary : ButtonStyle.Secondary),
  );




  p.components.push(row);




  if (current === 'combat') {
    const fight = fightOf(sheet);
    const lines = [
      `* DAMAGE: ${stats.damageOut(sheet)}`,
      `* REDUCE: -${stats.reduction(sheet)}`,
    ];
    if ((sheet.style || 'undertale') === 'deltarune') {
      const tp = Math.max(0, Math.min(100, fight?.tp?.[sheet.id] || 0));
      lines.push(`* TP: ${tp}%`);
    }
    const text = lines.join('\n');




    if (statsImage.available()) {
      p.files.push(new AttachmentBuilder(statsImage.renderTextbox(text), { name: 'combat.png' }));
    } else {
      p.content += `\n\`\`\`\n${text}\n\`\`\``;
    }
  }




  if (current === 'items') {
    const items = sheet.items;
    const text = items.length
      ? items.map((it, n) => `* ${n + 1}. ${it.name}${stats.qtyOf(it) > 1 ? ` x${stats.qtyOf(it)}` : ''}`).join('\n')
      : '* No tienes objetos.';




    if (statsImage.available()) {
      p.files.push(new AttachmentBuilder(statsImage.renderTextbox(text), { name: 'items.png' }));
    } else {
      p.content += `\n\`\`\`\n${text}\n\`\`\``;
    }
  }




  if (current === 'status') {
    const fight = fightOf(sheet);
    if (fight && statsImage.available()) {
      p.files.push(new AttachmentBuilder(statsImage.renderStatus(fight, sheet), { name: 'status.png' }));
    } else {
      const text = fight ? battle.statusLines(fight, sheet) : '* No estás en una batalla activa.';
      if (statsImage.available()) {
        p.files.push(new AttachmentBuilder(statsImage.renderTextbox(text), { name: 'status.png' }));
      } else {
        p.content += `\n\`\`\`\n${text}\n\`\`\``;
      }
    }
  }




  return p;
}





// ── Páginas del menú ─────────────────────────────────────────
function navRow(sheet, userId, page, sub, calcPages) {
  const onStat = page === 'stat' || page === 'stat2';
  const onCalc = page === 'calc';
  const statTarget = page === 'stat' ? 'stat2' : 'stat';
  const calcTarget = onCalc ? `calc:${(sub + 1) % calcPages}` : 'calc:0';
  const mk = (target, label, active) => new ButtonBuilder()
    .setCustomId(cid('m', 'nav', sheet.id, userId, target))
    .setLabel(label)
    .setStyle(active ? ButtonStyle.Primary : ButtonStyle.Secondary);




  const row = new ActionRowBuilder().addComponents(
    mk('item', 'ITEM', page === 'item'),
    mk(statTarget, onStat ? `STAT ${page === 'stat' ? '1/2' : '2/2'}` : 'STAT', onStat),
    mk(calcTarget, onCalc && calcPages > 1 ? `COMBAT ${sub + 1}/${calcPages}` : 'COMBAT', onCalc),
  );




  if (stats.hasCell(sheet)) row.addComponents(mk('cell', 'CELL', page === 'cell'));
  row.addComponents(mk('corrupt', 'CORRUPT', page === 'corrupt'));
  return row;
}





function itemLabel(it) {
  const eq = [];
  if (it.atk) eq.push(`AT ${it.atk > 0 ? '+' : ''}${it.atk}`);
  if (it.def) eq.push(`DF ${it.def > 0 ? '+' : ''}${it.def}`);
  const q = stats.qtyOf(it);
  return `${it.equipped ? '✅ ' : ''}${it.name}${q > 1 ? ` x${q}` : ''}${it.slot ? ` [${RULES.SLOTS[it.slot]}${eq.length ? ' ' + eq.join(' ') : ''}]` : ''}${it.heal ? ` (+${it.heal} HP)` : ''}${it.unlock ? ` 🔓 ${RULES.UNLOCKS[it.unlock]}` : ''}${it.desc ? `\n   ↳ ${it.desc}` : ''}`;
}





const usableAbilities = (sheet) => stats.orderedAbilities(sheet).filter((a) => a.kind === 'active').slice(0, 25);





function menuPayload(sheet, page, opts = {}) {
  if (sheet.state === 'fight') {
    return combatMenuPayload(sheet, page, opts);
  }




  const userId = opts.userId;
  const cellOn = stats.hasCell(sheet);
  if (page === 'cell' && !cellOn) page = 'stat';
  const sel = Number.isInteger(opts.sel) && sheet.items[opts.sel] ? opts.sel : null;
  const call = callOf(sheet.id);
  const other = call ? stats.getById(call.a === sheet.id ? call.b : call.a) : null;
  const status = call ? (call.state === 'ringing' ? `CALLING ${other?.name}...` : `ON CALL: ${other?.name}`) : null;
  if (page === 'cell') stats.ensurePhone(sheet);





  const useImg = statsImage.available();
  const calcPages = useImg ? statsImage.combatPageCount(sheet) : 1;
  const sub = Math.max(0, Math.min(Number(opts.sub) || 0, calcPages - 1));





  // Efectos de la batalla activa, para mostrarlos en STAT.
  const fight = fightOf(sheet);
  const effects = (fight?.effects?.[sheet.id] || []).slice(0, 4);





  const p = { content: opts.note || '', embeds: [], files: [], components: [], allowedMentions: opts.ping ? { users: [opts.ping] } : NO_PINGS };
  if (useImg) {
    p.files.push(new AttachmentBuilder(statsImage.renderSheetImage(sheet, { page, cell: cellOn, sel, sub, status, effects, tp: fight?.tp?.[sheet.id] || 0 }), { name: 'menu.png' }));
  }





  if (page === 'stat') {
    if (!useImg) p.embeds.push(new EmbedBuilder().setColor(COLOR.sheet).setDescription('```\n' + stats.renderSheetText(sheet) + '\n```'));
  } else if (page === 'stat2') {
    if (!useImg) p.embeds.push(new EmbedBuilder().setColor(COLOR.sheet).setDescription('```\n' + stats.renderPage2Text(sheet) + '\n```'));
  } else if (page === 'corrupt') {
    const max = sheet.corruptedMax || RULES.DEFAULT_CORRUPTED_MAX;
    const text = `* CORRUPTED ${sheet.corrupted}/${max}\n${stats.hpBar(sheet.corrupted, max)}`;




    if (!useImg) {
      p.embeds.push(new EmbedBuilder().setColor(COLOR.corrupt).setTitle(`🧿 ${sheet.name} — CORRUPTED`).setDescription('```\n' + text + '\n```'));
    }
  } else if (page === 'calc') {
    if (!useImg) {
      const abil = stats.orderedAbilities(sheet).map((a) => {
        const meta = stats.abilityMeta(a);
        return `${a.parent ? '   ↳ ' : '• '}**${a.name}** | ${stats.kindLabel(a)}${meta ? ` \`${meta}\`` : ''}${a.desc ? `\n      ${a.desc}` : ''}${a.stat ? `\n      ${stats.statText(a.stat)}` : ''}`;
      }).join('\n').slice(0, 1000) || '*(ninguna)*';
      p.embeds.push(new EmbedBuilder().setColor(COLOR.calc).setTitle(`⚔️ ${sheet.name} — Combate`).addFields(
        { name: 'Daño que causa', value: `**${stats.damageOut(sheet)}** (ATK ${stats.atkTotal(sheet)} ÷ ${RULES.ATK_DIVISOR})`, inline: true },
        { name: 'Reducción', value: `**−${stats.reduction(sheet)}** (DEF ${stats.defTotal(sheet)} ÷ ${RULES.DEF_DIVISOR})`, inline: true },
        { name: 'Habilidades', value: abil },
      ));
    }
    const usable = usableAbilities(sheet);
    if (usable.length) {
      const absel = usable.find((a) => a.id === opts.absel) || null;
      p.components.push(new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId(cid('m', 'asel', sheet.id, userId, sub)).setPlaceholder('Usar una habilidad activa')
          .addOptions(usable.map((a) => ({ label: stats.abilityPath(sheet, a).slice(0, 100), description: (stats.abilityMeta(a) || stats.kindLabel(a)).slice(0, 100), value: a.id, default: absel?.id === a.id }))),
      ));
      if (absel) {
        const left = stats.cdLeftTurns(absel);
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(cid('m', 'ause', sheet.id, userId, absel.id)).setLabel(left ? `En CD (${left} turno(s))` : stats.needsTarget(absel) ? 'Usar sobre...' : 'Usar').setStyle(ButtonStyle.Success).setDisabled(left > 0),
        );
        if (absel.boost && stats.boostOn(absel)) {
          row.addComponents(new ButtonBuilder().setCustomId(cid('m', 'aoff', sheet.id, userId, absel.id)).setLabel('Apagar efecto').setStyle(ButtonStyle.Secondary));
        }
        p.components.push(row);
      }
    }
  } else if (page === 'item') {
    const items = sheet.items;
    if (!useImg) {
      p.embeds.push(new EmbedBuilder().setColor(COLOR.item).setTitle(`🎒 ${sheet.name} — ITEM (${items.length}/${RULES.MAX_ITEMS})`)
        .setDescription(items.length ? items.map((it, n) => `${n + 1}. ${itemLabel(it)}`).join('\n') : '*(vacío)*'));
    }
    if (items.length) {
      p.components.push(new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId(cid('m', 'isel', sheet.id, userId)).setPlaceholder('Elige un objeto')
          .addOptions(items.map((it, n) => ({ label: `${it.equipped ? '✅ ' : ''}${n + 1}. ${it.name}${stats.qtyOf(it) > 1 ? ` x${stats.qtyOf(it)}` : ''}`.slice(0, 100), description: (it.desc || '').slice(0, 100) || undefined, value: String(n), default: n === sel }))),
      ));
    }
    if (sel !== null) {
      const it = items[sel];
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(cid('m', 'iuse', sheet.id, userId, sel)).setLabel('Usar').setStyle(ButtonStyle.Success).setDisabled(!!it.unlock || !!it.slot),
      );
      if (it.slot) {
        row.addComponents(new ButtonBuilder().setCustomId(cid('m', 'iequip', sheet.id, userId, sel)).setLabel(it.equipped ? 'Desequipar' : 'Equipar').setStyle(ButtonStyle.Primary));
      }
      row.addComponents(
        new ButtonBuilder().setCustomId(cid('m', 'igive', sheet.id, userId, sel)).setLabel('Dar').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(cid('m', 'idrop', sheet.id, userId, sel)).setLabel('Tirar').setStyle(ButtonStyle.Danger),
      );
      p.components.push(row);
    }
  } else if (page === 'cell') {
    const contacts = sheet.contacts || [];
    if (!useImg) {
      p.embeds.push(new EmbedBuilder().setColor(COLOR.cell).setTitle(`📱 ${sheet.name} — CELL`).setDescription(
        `Tu número: **${sheet.phone}**\n` + (contacts.length ? contacts.map((c) => `• ${c.alias} — ${c.phone}`).join('\n') : '*(sin contactos)*') + (status ? `\n\n${status}` : '')));
    }
    if (contacts.length && !call) {
      p.components.push(new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId(cid('m', 'csel', sheet.id, userId)).setPlaceholder('Llamar a un contacto')
          .addOptions(contacts.slice(0, 25).map((c) => ({ label: c.alias.slice(0, 100), description: `Nº ${c.phone}`, value: c.phone }))),
      ));
    }
    const row = new ActionRowBuilder();
    const btn = (id, label, emoji, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);
    if (!call) row.addComponents(btn(cid('m', 'dial', sheet.id, userId), 'Marcar', '📞', ButtonStyle.Success));
    row.addComponents(btn(cid('m', 'addc', sheet.id, userId), 'Contacto', '➕', ButtonStyle.Secondary));
    if (contacts.length) row.addComponents(btn(cid('m', 'delc', sheet.id, userId), 'Contacto', '➖', ButtonStyle.Secondary));
    if (call?.state === 'active') {
      row.addComponents(btn(cid('call', 'talk', call.id), 'Hablar', '💬', ButtonStyle.Primary), btn(cid('call', 'end', call.id), 'Colgar', '📵', ButtonStyle.Danger));
    }
    p.components.push(row);
  }





  p.components.unshift(navRow(sheet, userId, page, sub, calcPages));
  return p;
}





function lootPayload(sheet, channelId, userId, note) {
  const loot = stats.listLoot(channelId);
  const embed = new EmbedBuilder().setColor(COLOR.loot).setTitle('🔎 Buscas por el suelo…')
    .setDescription(loot.length
      ? loot.map((l) => `• **${l.item.name}**${stats.qtyOf(l.item) > 1 ? ` x${stats.qtyOf(l.item)}` : ''}${l.item.heal ? ` (+${l.item.heal} HP)` : ''} — tirado por ${l.from}${l.item.desc ? `\n   ↳ ${l.item.desc}` : ''}`).join('\n')
      : 'No hay nada por aquí.')
    .setFooter({ text: `${sheet.name} · inventario ${sheet.items.length}/${RULES.MAX_ITEMS}` });
  const p = { content: note || '', embeds: [embed], components: [], allowedMentions: NO_PINGS };
  if (loot.length) {
    p.components.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(cid('loot', 'pick', sheet.id, userId)).setPlaceholder('Recoger un objeto')
        .addOptions(loot.map((l) => ({ label: `${l.item.name}${stats.qtyOf(l.item) > 1 ? ` x${stats.qtyOf(l.item)}` : ''}`.slice(0, 100), description: `Tirado por ${l.from}`.slice(0, 100), value: l.id }))),
    ));
  }
  return p;
}





async function doGive(i, from, query, destQuery, qty) {
  const dest = stats.resolve(destQuery);
  if (!dest) throw new StatsError(`No encuentro al personaje "${destQuery}". Usa \`/stats listar\`.`);
  if (dest.id === from.id) throw new StatsError('No puedes darte un objeto a ti mismo.');
  if (dest.owner) {
    if (!(await userInChannel(i, dest.owner))) throw new StatsError(`El dueño de **${dest.name}** no está en este canal.`);
  } else if (!isStaff(i)) {
    throw new StatsError('Solo se puede dar objetos a personajes con dueño.');
  }
  const part = stats.giveItem(from, query, dest, qty);
  return { dest, part };
}





const giveNote = (from, r) => `🎁 **${from.name}** da **${r.part.name}${stats.qtyOf(r.part) > 1 ? ` x${stats.qtyOf(r.part)}` : ''}** a **${r.dest.name}**${r.dest.owner ? ` (<@${r.dest.owner}>)` : ''}.`;





async function handleComponent(i) {
  if (!i.isButton() && !i.isStringSelectMenu() && !i.isModalSubmit()) return false;
  const [prefix, action, p1, p2, p3] = String(i.customId).split('|');





  if (prefix === 'stats' && action === 'pick') {
    const sheet = stats.getById(i.values[0]);
    if (!sheet) throw new StatsError('Esa hoja ya no existe.');
    await i.update(menuPayload(sheet, 'stat', { userId: i.user.id }));
    return true;
  }





  if (!['m', 'call', 'loot'].includes(prefix)) return false;
  try {
    if (prefix === 'm') await onMenu(i, action, p1, p2, p3);
    else if (prefix === 'call') await onCall(i, action, p1, p2);
    else await onLoot(i, p1, p2);
  } catch (err) {
    await fail(i, err);
  }
  return true;
}





const modalInput = (id, label, style = TextInputStyle.Short, max = 20, required = true) =>
  new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max));





const NOT_YOURS = 'Este menú lo abrió otra persona. Abre el tuyo con `/stats ver`.';
const optQty = (v) => { const n = parseInt(String(v ?? '').trim(), 10); return Number.isFinite(n) ? n : null; };





async function onMenu(i, action, sheetId, userId, arg) {
  if (i.user.id !== userId) throw new StatsError(NOT_YOURS);
  const sheet = needSheet(sheetId);
  const update = (page, o = {}) => i.update({ ...menuPayload(sheet, page, { userId, ...o }), attachments: [] });





  if (action === 'cnav') {
    return update(String(arg), {});
  }




  if (action === 'nav') {
    const [pg, sub] = String(arg).split(':');
    return update(pg, { sub: Number(sub) || 0 });
  }
  if (action === 'isel') return update('item', { sel: Number(i.values[0]) });
  if (action === 'asel') return update('calc', { sub: Number(arg) || 0, absel: i.values[0] });





  if (!canControl(i, sheet)) throw new StatsError('Solo el dueño del personaje puede hacer eso.');





  if (action === 'ause') {
    const ab = stats.findAbility(sheet, arg);
    if (stats.needsTarget(ab)) {
      return i.showModal(new ModalBuilder().setCustomId(cid('m', 'usem', sheet.id, userId, ab.id)).setTitle(`Usar ${ab.name}`.slice(0, 45))
        .addComponents(modalInput('target', ab.scope === 'any' ? 'Objetivo (vacío = tú mismo)' : 'Personaje objetivo', TextInputStyle.Short, 32, ab.scope === 'other')));
    }
    const r = stats.useAbility(sheet, arg);
    return i.update({ ...abilityPayload(sheet, r), attachments: [] });
  }
  if (action === 'usem') {
    const ab = stats.findAbility(sheet, arg);
    const target = await resolveTarget(i, sheet, ab, i.fields.getTextInputValue('target'));
    const r = stats.useAbility(sheet, arg, target);
    return i.update({ ...abilityPayload(sheet, r), attachments: [] });
  }
  if (action === 'aoff') {
    const ab = stats.deactivateAbility(sheet, arg);
    return update('calc', { absel: ab.id, note: `➖ **${sheet.name}** apaga **${ab.name}**.` });
  }
  if (action === 'iuse') {
    const { item, healing } = stats.useItem(sheet, String(Number(arg) + 1));
    const note = healing
      ? `🍬 **${sheet.name}** usa **${item.name}**: +${healing.healed} HP (${healing.hpAfter}/${sheet.maxHp})`
      : `🍬 **${sheet.name}** usa **${item.name}**.`;
    return update('item', { note });
  }
  if (action === 'iequip') {
    const idx = Number(arg);
    const r = stats.equipItem(sheet, String(idx + 1));
    return update('item', { sel: idx, note: `${r.equipped ? '🛡️' : '➖'} **${sheet.name}** ${r.equipped ? 'equipa' : 'desequipa'} **${r.item.name}**.` });
  }
  if (action === 'idrop') {
    const idx = Number(arg);
    const it = sheet.items[idx];
    if (!it) throw new StatsError('Ese objeto ya no está.');
    if (stats.qtyOf(it) > 1) {
      return i.showModal(new ModalBuilder().setCustomId(cid('m', 'dropm', sheet.id, userId, idx)).setTitle(`Tirar ${it.name}`.slice(0, 45))
        .addComponents(modalInput('qty', `Cantidad (vacío = todas: ${stats.qtyOf(it)})`, TextInputStyle.Short, 2, false)));
    }
    const part = stats.dropItem(sheet, String(idx + 1), i.channelId);
    return update('item', { note: `🗑️ **${sheet.name}** tira **${part.name}** al suelo. Se puede recoger con \`/buscar\`.` });
  }
  if (action === 'dropm') {
    const idx = Number(arg);
    const part = stats.dropItem(sheet, String(idx + 1), i.channelId, optQty(i.fields.getTextInputValue('qty')));
    return update('item', { note: `🗑️ **${sheet.name}** tira **${part.name}${stats.qtyOf(part) > 1 ? ` x${stats.qtyOf(part)}` : ''}** al suelo. Se puede recoger con \`/buscar\`.` });
  }
  if (action === 'igive') {
    const idx = Number(arg);
    const it = sheet.items[idx];
    if (!it) throw new StatsError('Ese objeto ya no está.');
    return i.showModal(new ModalBuilder().setCustomId(cid('m', 'givem', sheet.id, userId, idx)).setTitle(`Dar ${it.name}`.slice(0, 45))
      .addComponents(
        modalInput('dest', 'Personaje que lo recibe (debe estar aquí)', TextInputStyle.Short, 32),
        modalInput('qty', `Cantidad (vacío = 1, máx. ${stats.qtyOf(it)})`, TextInputStyle.Short, 2, false),
      ));
  }
  if (action === 'givem') {
    const idx = Number(arg);
    const r = await doGive(i, sheet, String(idx + 1), i.fields.getTextInputValue('dest'), optQty(i.fields.getTextInputValue('qty')) ?? 1);
    return update('item', { note: giveNote(sheet, r), ping: r.dest.owner || undefined });
  }
  if (action === 'csel') return startCall(i, sheet, i.values[0]);
  if (action === 'dial') {
    if (!stats.hasCell(sheet)) throw new StatsError('Este personaje no tiene teléfono.');
    return i.showModal(new ModalBuilder().setCustomId(cid('call', 'dial', sheet.id, userId)).setTitle('Marcar número')
      .addComponents(modalInput('num', 'Número a marcar', TextInputStyle.Short, 8)));
  }
  if (action === 'addc') {
    return i.showModal(new ModalBuilder().setCustomId(cid('call', 'addc', sheet.id, userId)).setTitle('Añadir contacto')
      .addComponents(modalInput('num', 'Número', TextInputStyle.Short, 8), modalInput('alias', 'Nombre del contacto (opcional)', TextInputStyle.Short, 20, false)));
  }
  if (action === 'delc') {
    return i.showModal(new ModalBuilder().setCustomId(cid('call', 'delc', sheet.id, userId)).setTitle('Quitar contacto')
      .addComponents(modalInput('q', 'Nombre o número del contacto', TextInputStyle.Short, 20)));
  }
  throw new StatsError('Acción desconocida.');
}





async function onCall(i, action, p1, p2) {
  if (['dial', 'addc', 'delc'].includes(action)) {
    if (i.user.id !== p2) throw new StatsError(NOT_YOURS);
    const sheet = needSheet(p1);
    if (!canControl(i, sheet)) throw new StatsError('Solo el dueño del personaje puede hacer eso.');
    if (action === 'dial') return startCall(i, sheet, i.fields.getTextInputValue('num'));
    let note;
    if (action === 'addc') {
      const c = stats.addContact(sheet, i.fields.getTextInputValue('num'), i.fields.getTextInputValue('alias'));
      note = `➕ Contacto guardado: **${c.alias}** (${c.phone})`;
    } else {
      const c = stats.removeContact(sheet, i.fields.getTextInputValue('q'));
      note = `➖ Contacto eliminado: **${c.alias}**`;
    }
    const payload = menuPayload(sheet, 'cell', { userId: p2, note });
    return i.isFromMessage() ? i.update({ ...payload, attachments: [] }) : i.reply({ ...payload, flags: EPHEMERAL });
  }





  const call = calls.get(p1);
  if (!call) throw new StatsError('Esa llamada ya terminó.');
  const A = stats.getById(call.a);
  const B = stats.getById(call.b);
  if (!A || !B) { endCall(call); throw new StatsError('Una de las hojas ya no existe.'); }





  if (action === 'acc' || action === 'rej') {
    if (call.state !== 'ringing') throw new StatsError('Esa llamada ya no está sonando.');
    if (!canControl(i, B)) throw new StatsError('Solo quien recibe la llamada puede contestar.');
    clearTimeout(call.timer);
    if (action === 'rej') {
      endCall(call);
      await i.update({ content: `📵 **${B.name}** rechazó la llamada de **${A.name}**.`, components: [], attachments: [] });
      for (const ch of channelsOf(call, i.channelId)) await sendTo(i.client, ch, { content: `📵 **${B.name}** rechazó la llamada de **${A.name}**.`, allowedMentions: NO_PINGS });
      return;
    }
    call.state = 'active';
    call.timer = setTimeout(() => calls.delete(call.id), 3 * 60 * 60 * 1000);
    const info = `📞 Llamada en curso: **${A.name}** ↔ **${B.name}**\nUsad **Hablar** o \`/decir\`. Para terminar: **Colgar** o \`/colgar\`.`;
    await i.update({ content: info, components: [callButtons(call)], attachments: [] });
    for (const ch of channelsOf(call, i.channelId)) await sendTo(i.client, ch, { content: info, components: [callButtons(call)], allowedMentions: NO_PINGS });
    return;
  }





  if (call.state !== 'active') throw new StatsError('La llamada todavía no ha sido contestada.');
  const speaker = speakerFor(call, i);
  if (!speaker) throw new StatsError('No participas en esta llamada.');





  if (action === 'talk') {
    return i.showModal(new ModalBuilder().setCustomId(cid('call', 'say', call.id)).setTitle(`Hablar como ${speaker.name}`.slice(0, 45))
      .addComponents(modalInput('msg', 'Lo que dices', TextInputStyle.Paragraph, 300)));
  }
  if (action === 'say') return speak(i, call, i.fields.getTextInputValue('msg'));
  if (action === 'end') {
    endCall(call);
    const text = `📵 La llamada entre **${A.name}** y **${B.name}** terminó.`;
    if (i.isButton() && String(i.message?.content).startsWith('📞 Llamada en curso')) await i.update({ content: text, components: [] });
    else await i.reply({ content: text, allowedMentions: NO_PINGS });
    for (const ch of channelsOf(call, i.channelId)) await sendTo(i.client, ch, { content: text, allowedMentions: NO_PINGS });
    return;
  }
  throw new StatsError('Acción desconocida.');
}





async function onLoot(i, sheetId, userId) {
  if (!i.isStringSelectMenu()) return;
  if (i.user.id !== userId) throw new StatsError('Esta búsqueda la abrió otra persona. Usa `/buscar`.');
  const sheet = needSheet(sheetId);
  if (!canControl(i, sheet)) throw new StatsError('Solo el dueño del personaje puede recoger objetos.');
  const item = stats.pickLoot(sheet, i.channelId, i.values[0]);
  await i.update(lootPayload(sheet, i.channelId, userId, `✅ **${sheet.name}** recoge **${item.name}${stats.qtyOf(item) > 1 ? ` x${stats.qtyOf(item)}` : ''}**.`));
}





const OWN_COMMANDS = ['buscar', 'decir', 'colgar', 'usar', 'dar'];





async function autocomplete(i) {
  try {
    const f = i.options.getFocused(true);
    const q = String(f.value ?? '').toLowerCase();
    let names;
    if (f.name === 'habilidad' || f.name === 'item') {
      const picked = i.options.getString('personaje');
      let sheet = picked ? stats.resolve(picked) : null;
      if (!picked) {
        const mine = stats.sheetsOwnedBy(i.user.id);
        if (mine.length === 1) sheet = mine[0];
      }
      names = !sheet ? [] : f.name === 'item'
        ? [...new Set(sheet.items.map((it) => it.name))]
        : stats.orderedAbilities(sheet).filter((a) => i.commandName !== 'usar' || a.kind === 'active').map((a) => stats.abilityPath(sheet, a));
    } else {
      names = stats.listSheets().map((s) => s.name);
    }
    await i.respond(names.filter((n) => n.toLowerCase().includes(q)).slice(0, 25).map((n) => ({ name: n.slice(0, 100), value: n.slice(0, 100) })));
  } catch { /* caducó */ }
}





async function handleCommand(i) {
  if (!i.isChatInputCommand() && !i.isAutocomplete()) return false;
  if (!OWN_COMMANDS.includes(i.commandName)) return false;
  if (i.isAutocomplete()) { await autocomplete(i); return true; }





  try {
    const name = i.commandName;
    if (name === 'buscar') {
      const sheet = sheetFor(i);
      if (!canControl(i, sheet)) throw new StatsError('Ese personaje no es tuyo.');
      await i.reply(lootPayload(sheet, i.channelId, i.user.id));
    } else if (name === 'usar') {
      const sheet = sheetFor(i);
      if (!canControl(i, sheet)) throw new StatsError('Solo el dueño del personaje puede usar sus habilidades.');
      const query = i.options.getString('habilidad', true);
      if (i.options.getBoolean('apagar')) {
        const ab = stats.deactivateAbility(sheet, query);
        await i.reply({ content: `➖ **${sheet.name}** apaga **${ab.name}**.`, allowedMentions: NO_PINGS });
      } else {
        const ab = stats.findAbility(sheet, query);
        const target = await resolveTarget(i, sheet, ab, i.options.getString('objetivo'));
        await i.reply(abilityPayload(sheet, stats.useAbility(sheet, query, target)));
      }
    } else if (name === 'dar') {
      const sheet = sheetFor(i);
      if (!canControl(i, sheet)) throw new StatsError('Ese personaje no es tuyo.');
      const r = await doGive(i, sheet, i.options.getString('item', true), i.options.getString('destinatario', true), i.options.getInteger('cantidad') ?? 1);
      await i.reply({ content: giveNote(sheet, r), allowedMentions: r.dest.owner ? { users: [r.dest.owner] } : NO_PINGS });
    } else {
      const call = findCallFor(i);
      if (!call) throw new StatsError('No estás en una llamada activa.');
      if (name === 'decir') {
        await speak(i, call, i.options.getString('texto', true));
      } else {
        const A = stats.getById(call.a), B = stats.getById(call.b);
        endCall(call);
        const text = `📵 La llamada entre **${A?.name}** y **${B?.name}** terminó.`;
        await i.reply({ content: text, allowedMentions: NO_PINGS });
        for (const ch of channelsOf(call, i.channelId)) await sendTo(i.client, ch, { content: text, allowedMentions: NO_PINGS });
      }
    }
  } catch (err) {
    await fail(i, err);
  }
  return true;
}





module.exports = { commandData, menuPayload, handleComponent, handleCommand, touch };
