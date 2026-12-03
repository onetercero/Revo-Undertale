'use strict';
/**
 * stats-battle.js — Batallas por turnos con dados internos, esquiva manual,
 * persecución como ACT, huida, estados, cooldowns por turnos, textbox por turno
 * y tablero que avanza hacia abajo.
 */
const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, AttachmentBuilder, MessageFlags,
} = require('discord.js');
const stats = require('./stats');
const statsImage = require('./stats-image');
const { StatsError } = stats;




const EPHEMERAL = MessageFlags.Ephemeral;
const NO_PINGS = { parse: [] };
const CID = 'sbattle';
const FLEE_DIFFICULTY = 16;
const FLEE_COOLDOWN = 3;




const commandData = [
  new SlashCommandBuilder().setName('batalla').setDescription('Crea una batalla por turnos')
    .addStringOption((o) => o.setName('modo').setDescription('Modo de combate').setRequired(true)
      .addChoices({ name: 'Equipos', value: 'teams' }, { name: 'Todos contra todos', value: 'ffa' }))
    .addIntegerOption((o) => o.setName('jugadores').setDescription('Límite de participantes (2-20)').setMinValue(2).setMaxValue(20))
    .addBooleanOption((o) => o.setName('sin_matar').setDescription('Nadie muere: quedan caídos con 1 HP'))
    .toJSON(),




  new SlashCommandBuilder().setName('dado').setDescription('Tira un dado')
    .addIntegerOption((o) => o.setName('caras').setDescription('Número de caras (por defecto 20)').setMinValue(2).setMaxValue(1000))
    .addIntegerOption((o) => o.setName('bono').setDescription('Bono o penalización').setMinValue(-999).setMaxValue(999))
    .addIntegerOption((o) => o.setName('cantidad').setDescription('Cantidad de dados (por defecto 1)').setMinValue(1).setMaxValue(20))
    .toJSON(),




  new SlashCommandBuilder().setName('combate').setDescription('Gestiona la batalla de este canal')
    .addSubcommand((s) => s.setName('cancelar')
      .setDescription('Cancela la batalla activa de este canal'))
    .toJSON(),
];




const shuffle = (arr) => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};




const rollDie = (faces) => 1 + Math.floor(Math.random() * faces);




const alive = (id) => {
  const s = stats.getById(id);
  if (!s) return null;
  if (s.corrupted >= s.corruptedMax) return null;
  return s.hp > 0 && !s.downed ? s : null;
};




const canControl = (interaction, sheet) =>
  sheet.owner ? sheet.owner === interaction.user.id : false;




function fx(f, sheetId) {
  f.effects = f.effects || {};
  f.effects[sheetId] = f.effects[sheetId] || [];
  return f.effects[sheetId];
}




function cooldowns(f, sheetId) {
  f.cooldowns = f.cooldowns || {};
  f.cooldowns[sheetId] = f.cooldowns[sheetId] || {};
  return f.cooldowns[sheetId];
}




function log(f, text) {
  f.log = f.log || [];
  f.turnLog = f.turnLog || [];
  f.log.push(text);
  f.turnLog.push(text);
  stats.saveFight(f);
}




function setLastEvent(f, text) {
  f.lastEvent = text;
  f.actionText = text ? `* ${text}\n* Elige una acción.` : '* Elige una acción.';
  stats.saveFight(f);
}




function addEffect(f, sheet, effect) {
  const list = fx(f, sheet.id);
  const existing = list.find((e) => e.key === effect.key);




  if (existing) {
    existing.turns = Math.max(existing.turns, effect.turns || 0);
    existing.atk = effect.atk || existing.atk || 0;
    existing.def = effect.def || existing.def || 0;
  } else {
    list.push({
      key: effect.key,
      label: effect.label,
      turns: effect.turns || 0,
      atk: effect.atk || 0,
      def: effect.def || 0,
    });
  }




  stats.saveFight(f);
}




function effectBonus(f, sheet, key, excludeKey = null) {
  return fx(f, sheet.id)
    .filter((e) => !excludeKey || e.key !== excludeKey)
    .reduce((n, e) => n + (e[key] || 0), 0);
}




function defendPercent(f, sheet) {
  return fx(f, sheet.id)
    .filter((e) => e.key === 'defend')
    .reduce((n, e) => n + (e.def || 0), 0);
}


// DEFEND solo aumenta la DEF base del personaje (no armadura ni accesorios).
function defendBonusFlat(f, sheet) {
  const pct = defendPercent(f, sheet);
  if (!pct) return 0;
  return Math.ceil((sheet.def || 0) * pct / 100);
}



function statusLines(f, sheet) {
  const effects = fx(f, sheet.id);
  const cds = cooldowns(f, sheet.id);
  const lines = [];




  lines.push(`* HP: ${sheet.hp}/${sheet.maxHp}`);
  lines.push(stats.hpBar(sheet.hp, sheet.maxHp));




  if ((sheet.style || 'undertale') === 'deltarune') {
    lines.push(`* TP: ${f.tp?.[sheet.id] || 0}%`);
    lines.push(stats.tpBar(f.tp?.[sheet.id] || 0));
  }




  if (effects.length) {
    for (const e of effects) lines.push(`* ${e.label}: ${e.turns} turno(s) restante(s)`);
  } else {
    lines.push('* Sin efectos activos.');
  }




  if (cds.ref24 > 0) lines.push(`* Esquiva automática (REF 24): lista en ${cds.ref24} turno(s).`);
  if ((f.escapeCooldowns?.[sheet.id] || 0) > 0) {
    lines.push(`* No puedes escapar durante ${f.escapeCooldowns[sheet.id]} turno(s).`);
  }




  return lines.join('\n');
}




function tickEffects(f) {
  f.effects = f.effects || {};


  for (const id of Object.keys(f.effects)) {
    f.effects[id] = f.effects[id]
      .map((e) => ({ ...e, turns: Math.max(0, e.turns - 1) }))
      .filter((e) => e.turns > 0);


    if (!f.effects[id].length) delete f.effects[id];
  }
}




function tickOwnerTimers(f, sheetId) {
  f.cooldowns = f.cooldowns || {};
  f.escapeCooldowns = f.escapeCooldowns || {};


  const cds = f.cooldowns[sheetId];
  if (cds) {
    for (const key of Object.keys(cds)) {
      cds[key] = Math.max(0, cds[key] - 1);
      if (cds[key] <= 0) delete cds[key];
    }


    if (!Object.keys(cds).length) delete f.cooldowns[sheetId];
  }


  const flee = f.escapeCooldowns[sheetId];
  if (flee > 0) {
    f.escapeCooldowns[sheetId] = Math.max(0, flee - 1);
    if (f.escapeCooldowns[sheetId] <= 0) delete f.escapeCooldowns[sheetId];
  }


  stats.saveFight(f);
}




function tickAbilityTurns(sheet) {
  for (const ab of stats.orderedAbilities(sheet)) {
    if ((ab.cdLeft || 0) > 0) ab.cdLeft--;



    if (ab.kind !== 'passive' && ab.on && (ab.boostTurnsLeft || 0) > 0) {
      ab.boostTurnsLeft--;



      if (ab.boostTurnsLeft <= 0) {
        ab.on = false;
        ab.boostTarget = null;
      }
    }
  }



  stats.commit(sheet);
}




function fightEmbed(f) {
  const e = new EmbedBuilder().setColor(0x000000)
    .setTitle(`⚔️ BATALLA — ${f.mode === 'teams' ? 'EQUIPOS' : 'TODOS CONTRA TODOS'}`);




  const lines = f.order.map((id, i) => {
    const s = stats.getById(id);
    if (!s) return `${i + 1}. *(fuera)*`;




    const mark = f.started && f.turn === i ? '▶️' : '·';
    const down = s.downed ? ' 💤' : (s.hp <= 0 ? ' 💀' : '');




    return `${mark} **${s.name}** — ${stats.hpBar(s.hp, s.maxHp)} ${s.hp}/${s.maxHp}${down}`;
  });




  e.setDescription(lines.join('\n') || '*(sin participantes)*');
  e.addFields(
    { name: '👥 Participantes', value: `${f.players.length}/${f.limit}`, inline: true },
    { name: '🕊️ Sin matar', value: f.noKill ? 'Sí' : 'No', inline: true },
    { name: '🎯 Turno', value: f.started ? (stats.getById(f.order[f.turn])?.name || '—') : 'Esperando inicio', inline: true },
  );




  return e;
}




function components(f, sheetId) {
  const rows = [];




  if (!f.started) {
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`${CID}|join|${f.channelId}`).setLabel('Unirse').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`${CID}|start|${f.channelId}`).setLabel('Empezar').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`${CID}|cancel|${f.channelId}`).setLabel('Cancelar').setStyle(ButtonStyle.Danger),
    ));




    return rows;
  }




  if (f.order[f.turn] !== sheetId) return rows;




  const sheet = stats.getById(sheetId);
  const menu = f.menu || 'main';
  const resolved = f.turnPhase === 'resolved';
  const back = new ButtonBuilder().setCustomId(`${CID}|back|${f.channelId}`)
    .setLabel('Volver')
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(resolved);




  if (menu === 'fight') {
    const actives = stats.orderedAbilities(sheet).filter((a) => a.kind === 'active' && (a.cdLeft || 0) <= 0);
    const targets = f.order.map(alive).filter((s) => s && s.id !== sheetId);




    if (actives.length && targets.length) {
      rows.push(new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId(`${CID}|activeability|${f.channelId}`)
          .setPlaceholder('Elige una habilidad ACTIVA')
          .addOptions(actives.slice(0, 24).map((a) => ({
            label: stats.abilityPath(sheet, a).slice(0, 100),
            description: (a.desc || stats.abilityMeta(a) || 'Habilidad activa').slice(0, 100),
            value: a.id,
          }))),
      ));
    }




    if (targets.length) {
      rows.push(new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId(`${CID}|target|${f.channelId}`)
          .setPlaceholder('Ataque normal: elige a quién atacar')
          .addOptions(targets.map((t) => ({
            label: `${t.name} — ${t.hp}/${t.maxHp} HP`.slice(0, 100),
            value: t.id,
          }))),
      ));
    }




    rows.push(new ActionRowBuilder().addComponents(back));
    return rows;
  }




  if (menu === 'acts') {
    const acts = stats.orderedAbilities(sheet).filter((a) => a.kind === 'act' && (a.cdLeft || 0) <= 0);
    const options = acts.slice(0, 24).map((a) => ({
      label: stats.abilityPath(sheet, a).slice(0, 100),
      description: (a.desc || stats.abilityMeta(a) || 'ACT').slice(0, 100),
      value: a.id,
    }));




    if (f.escape && f.escape.sheetId !== sheetId) {
      options.unshift({
        label: 'Perseguir',
        description: `Persigue a quien intenta escapar. Dificultad: ${f.escape.difficulty}`,
        value: '__chase__',
      });
    }




    if (options.length) {
      rows.push(new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId(`${CID}|ability|${f.channelId}`)
          .setPlaceholder('Elige un ACT')
          .addOptions(options),
      ));
    }




    rows.push(new ActionRowBuilder().addComponents(back));
    return rows;
  }




  if (menu === 'item') {
    if (sheet.items.length) {
      rows.push(new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId(`${CID}|useitem|${f.channelId}`)
          .setPlaceholder('Elige un objeto')
          .addOptions(sheet.items.slice(0, 25).map((it, i) => ({
            label: `${it.name}${stats.qtyOf(it) > 1 ? ` x${stats.qtyOf(it)}` : ''}`.slice(0, 100),
            value: String(i),
          }))),
      ));
    }




    rows.push(new ActionRowBuilder().addComponents(back));
    return rows;
  }




  if (menu === 'mercy') {
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`${CID}|mercy|${f.channelId}`)
        .setLabel('Perdonar')
        .setStyle(ButtonStyle.Success)
        .setDisabled(resolved),
      new ButtonBuilder().setCustomId(`${CID}|flee|${f.channelId}`)
        .setLabel('Escapar')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(resolved),
      back,
    ));




    return rows;
  }




  const btns = [
    new ButtonBuilder().setCustomId(`${CID}|fight|${f.channelId}`).setLabel('FIGHT').setStyle(ButtonStyle.Danger).setDisabled(resolved),
    new ButtonBuilder().setCustomId(`${CID}|act|${f.channelId}`).setLabel('ACT').setStyle(ButtonStyle.Primary).setDisabled(resolved),
    new ButtonBuilder().setCustomId(`${CID}|item|${f.channelId}`).setLabel('ITEM').setStyle(ButtonStyle.Success).setDisabled(resolved),
  ];




  if ((sheet.style || 'undertale') === 'undertale') {
    btns.push(new ButtonBuilder().setCustomId(`${CID}|mercymenu|${f.channelId}`).setLabel('MERCY').setStyle(ButtonStyle.Secondary).setDisabled(resolved));
  } else {
    btns.push(new ButtonBuilder().setCustomId(`${CID}|mercymenu|${f.channelId}`).setLabel('SPARE').setStyle(ButtonStyle.Secondary).setDisabled(resolved));
    btns.push(new ButtonBuilder().setCustomId(`${CID}|defend|${f.channelId}`).setLabel('DEFEND').setStyle(ButtonStyle.Secondary).setDisabled(resolved));
  }




  rows.push(new ActionRowBuilder().addComponents(...btns));
  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${CID}|end|${f.channelId}`)
      .setLabel('Terminar turno')
      .setStyle(ButtonStyle.Secondary),
  ));




  return rows;
}




function boardPayload(f, extra = {}) {
  const current = f.started ? stats.getById(f.order[f.turn]) : null;




  const content = !f.started
    ? '⚔️ Pulsa **Unirse** para participar.'
    : current
      ? `🎯 Es el turno de **${current.name}**. Una acción por turno.`
      : '⚔️ Batalla terminada.';




  const rows = components(f, current?.id ?? null);
  const files = [];




  if (f.started && statsImage.available()) {
    try {
      files.push(new AttachmentBuilder(
        statsImage.renderBattleScreen(f, current),
        { name: 'battle.png' },
      ));
    } catch (err) {
      console.error('[stats-battle] No pude generar la pantalla de combate:', err.message);
    }
  }




  return {
    content,
    embeds: [fightEmbed(f)],
    components: rows,
    files,
    allowedMentions: NO_PINGS,
    ...extra,
  };
}




function textboxPayload(text) {
  if (statsImage.available()) {
    return {
      files: [new AttachmentBuilder(statsImage.renderTextbox(text), { name: 'narrative.png' })],
      components: [],
      allowedMentions: NO_PINGS,
    };
  }




  return {
    content: `\`\`\`\n${text}\n\`\`\``,
    components: [],
    allowedMentions: NO_PINGS,
  };
}




function createFight(channelId, mode, limit, noKill) {
  const f = {
    channelId,
    mode,
    limit: limit || 6,
    noKill: !!noKill,
    players: [],
    order: [],
    teams: {},
    turn: 0,
    started: false,
    turnPhase: 'choosing',
    actionTaken: false,
    menu: 'main',
    actionText: '',
    lastEvent: '',
    log: [],
    turnLog: [],
    effects: {},
    cooldowns: {},
    escape: null,
    escapeCooldowns: {},
    tp: {},
    pendingDodge: null,
    pendingHuida: null,
    createdAt: Date.now(),
  };




  stats.saveFight(f);
  return f;
}




function getFight(channelId) {
  const f = stats.getFight(channelId);
  if (!f) throw new StatsError('No hay ninguna batalla activa en este canal.');
  return f;
}




function join(f, sheet) {
  if (f.started) throw new StatsError('La batalla ya empezó.');
  if (f.players.includes(sheet.id)) throw new StatsError('Ya estás en esta batalla.');
  if (f.players.length >= f.limit) throw new StatsError('La batalla está llena.');




  f.teams = f.teams || {};
  f.teams[sheet.id] = f.mode === 'teams'
    ? (f.players.length % 2 === 0 ? 'a' : 'b')
    : `own:${sheet.id}`;




  f.players.push(sheet.id);
  stats.saveFight(f);
}




function start(f) {
  if (f.started) throw new StatsError('La batalla ya empezó.');
  if (f.players.length < 2) throw new StatsError('Se necesitan al menos 2 participantes.');




  f.order = shuffle([...f.players]);
  f.turn = 0;
  f.started = true;
  f.turnPhase = 'choosing';
  f.actionTaken = false;
  f.menu = 'main';
  f.log = [];
  f.turnLog = [];
  f.effects = {};
  f.cooldowns = {};
  f.escape = null;
  f.escapeCooldowns = {};
  f.tp = {};
  f.pendingDodge = null;
  f.pendingHuida = null;
  f.lastEvent = '¡Comienza la batalla!';
  f.actionText = '* ¡Comienza la batalla!\n* Elige una acción.';




  for (const id of f.players) {
    const s = stats.getById(id);
    if (s) {
      s.state = 'fight';
      s.downed = false;
      s.defending = false;
      s.fightChannelId = f.channelId;
      stats.commit(s);
    }
  }




  stats.saveFight(f);
}




async function refresh(interaction, f, extra = {}) {
  const msg = f.messageId
    ? await interaction.channel.messages.fetch(f.messageId).catch(() => null)
    : null;




  if (msg) {
    await msg.edit({
      ...boardPayload(f, extra),
      attachments: [],
    });
  }
}




async function convertBoardToTextbox(interaction, f) {
  const msg = f.messageId
    ? await interaction.channel.messages.fetch(f.messageId).catch(() => null)
    : null;




  const text = f.turnLog.length ? f.turnLog.join('\n') : '* La batalla continúa.';




  if (msg) {
    await msg.edit({
      ...textboxPayload(text),
      embeds: [],
      attachments: [],
    });
  }
}




async function sendNewBoard(interaction, f, extra = {}) {
  const msg = await interaction.channel.send(boardPayload(f, extra));
  f.messageId = msg.id;
  stats.saveFight(f);
  return msg;
}




function nextTurn(f) {
  if (!f.started || !f.order.length) return;




  const previous = stats.getById(f.order[f.turn]);
  if (previous) {
    tickAbilityTurns(previous);
    stats.commit(previous);
  }




  const previousLog = f.turnLog.length ? f.turnLog.join(' ') : 'La batalla continúa.';
  tickEffects(f);




  f.turn = (f.turn + 1) % f.order.length;
  f.turnPhase = 'choosing';
  f.actionTaken = false;
  f.menu = 'main';
  f.turnLog = [];




  const next = stats.getById(f.order[f.turn]);


  if (next) {
    next.defending = false;
    stats.commit(next);
  }


  if (next) tickOwnerTimers(f, next.id);
  f.lastEvent = previousLog;
  f.actionText = next
    ? `* ${previousLog}\n* Elige una acción.`
    : '* Elige una acción.';




  stats.saveFight(f);
}




async function endFight(interaction, f, reason) {
  const msg = f.messageId
    ? await interaction.channel.messages.fetch(f.messageId).catch(() => null)
    : null;




  if (msg) {
    await msg.edit({
      content: '⚔️ La batalla terminó.',
      embeds: [],
      components: [],
      files: [],
      attachments: [],
    });
  }




  f.tp = {};




  for (const id of f.players) {
    const s = stats.getById(id);
    if (s) {
      s.state = 'overworld';
      s.fightChannelId = null;
      s.downed = false;
      s.defending = false;
      stats.commit(s);
    }
  }




  stats.deleteFight(f.channelId);
  return reason;
}




function autoDodgeAvailable(f, target) {
  const attr = stats.attrOf(target, 'ref');
  if (attr.v < 24) return false;




  const cds = cooldowns(f, target.id);
  return !(cds.ref24 > 0);
}




function useAutoDodge(f, target) {
  const cds = cooldowns(f, target.id);
  cds.ref24 = 9;
  stats.saveFight(f);
}




function addTp(f, sheet, amount) {
  if (!sheet || (sheet.style || 'undertale') !== 'deltarune') return;
  f.tp = f.tp || {};
  f.tp[sheet.id] = Math.max(0, Math.min(100, (f.tp[sheet.id] || 0) + amount));
  stats.saveFight(f);
}




function tpOf(f, sheet) {
  return Math.max(0, Math.min(100, f.tp?.[sheet.id] || 0));
}




function applyDamage(f, attacker, target, dealt, fleeing) {
  target.hp = Math.max(0, target.hp - dealt);
  stats.commit(target);




  let text = `* ${target.name} recibió ${dealt} de daño.`;
  if (fleeing) text += ' (daño aumentado por intentar escapar)';
  text += `\n* HP de ${target.name}: ${target.hp}/${target.maxHp}.`;




  if (target.corrupted >= target.corruptedMax) {
    target.hp = 0;
    target.downed = false;
    stats.commit(target);



    f.order = f.order.filter((id) => id !== target.id);
    if (f.turn >= f.order.length) f.turn = 0;
    if (f.escape && f.escape.sheetId === target.id) f.escape = null;
    stats.saveFight(f);



    text += '\n* 💀 La corrupción consumió su código: sale de la batalla.';
    return text;
  }



  if (target.hp <= 0) {
    const staysDown = f.noKill || (target.style || 'undertale') === 'deltarune';



    if (staysDown) {
      target.hp = 1;
      target.downed = true;
      stats.commit(target);
      text += '\n* 💤 Queda caído con 1 HP.';
    } else {
      target.hp = 0;
      target.downed = false;
      stats.commit(target);



      f.order = f.order.filter((id) => id !== target.id);
      if (f.turn >= f.order.length) f.turn = 0;
      if (f.escape && f.escape.sheetId === target.id) f.escape = null;
      stats.saveFight(f);



      text += '\n* 💀 Game over: sale de la batalla.';
    }
  }



  return text;
}



function resolveDodge(f, attacker, target, roll, extraDamage = 0) {
  const dodgeTotal = roll + stats.attrBonus(target, 'ref');
  const difficulty = f.pendingDodge.difficulty;
  const dodged = dodgeTotal >= difficulty;



  let text = `* ${attacker.name} atacó a ${target.name}.`;
  text += `\n* ${target.name} tiró 1d20: ${roll}.`;
  text += `\n* Esquiva total: ${dodgeTotal} contra dificultad ${difficulty}.`;



  const fleeing = f.escape && f.escape.sheetId === target.id;



  if (dodged) {
    addTp(f, attacker, 2);
    text += '\n* ¡' + target.name + ' esquivó el ataque!';


    if (fleeing) {
      f.escape.difficulty = Math.max(1, f.escape.difficulty - 1);
      text += `\n* La dificultad de huida de ${target.name} baja a ${f.escape.difficulty}.`;
    }



    log(f, text);
    return { dodged: true, dealt: 0 };
  }


  let raw = stats.damageOut(attacker) + effectBonus(f, attacker, 'atk') + extraDamage;
  if (fleeing) raw = Math.ceil(raw * 1.5);



  const defendBonus = defendBonusFlat(f, target);
  const reduction = Math.ceil(
    (stats.defTotal(target) + defendBonus) / stats.RULES.DEF_DIVISOR
  ) + effectBonus(f, target, 'def', 'defend');
  const dealt = Math.max(stats.RULES.MIN_DAMAGE, raw - reduction);



  addTp(f, attacker, 5);
  text += `\n* Daño bruto: ${raw}.`;
  if (extraDamage) text += ` (+${extraDamage} por habilidad)`;
  if (fleeing) text += ' (+50% por intentar escapar)';
  text += `\n* Reducción por DEF: ${reduction}.`;
  text += `\n${applyDamage(f, attacker, target, dealt, fleeing)}`;



  if (fleeing) {
    f.escape.difficulty = Math.max(1, f.escape.difficulty - 1);
    text += `\n* La dificultad de huida de ${target.name} baja a ${f.escape.difficulty}.`;
  }



  log(f, text);
  return { dodged: false, dealt };
}



function useActiveAbility(f, current, ab, target) {
  const extra = ((ab.upgrades?.damage || 0) + (ab.damage || 0));


  if (extra > 0) {
    const r = stats.useAbility(current, ab.id, target);
    const base = stats.damageOut(current) + effectBonus(f, current, 'atk');
    const raw = Math.ceil((base + extra) * 1.0);
    const defendBonus = defendBonusFlat(f, target);
    const reduction = Math.ceil(
      (stats.defTotal(target) + defendBonus) / stats.RULES.DEF_DIVISOR
    ) + effectBonus(f, target, 'def', 'defend');
    const dealt = Math.max(stats.RULES.MIN_DAMAGE, raw - reduction);
    const damageText = applyDamage(f, current, target, dealt, f.escape && f.escape.sheetId === target.id);



    log(f, `* ${current.name} usó ${ab.name}.${r.paid ? `\n* ${r.paid}` : ''}${r.gained ? `\n* ${r.gained}` : ''}`);
    log(f, damageText);


    return `* ${current.name} usó ${ab.name}.\n${damageText}`;
  }



  const r = stats.useAbility(current, ab.id, target);
  log(f, `* ${current.name} usó ${ab.name}.${r.paid ? `\n* ${r.paid}` : ''}${r.gained ? `\n* ${r.gained}` : ''}`);



  return `* ${current.name} usó ${ab.name}.${r.paid ? `\n* ${r.paid}` : ''}${r.gained ? `\n* ${r.gained}` : ''}`;
}



function useActAbility(f, current, ab, target) {
  const r = stats.useAbility(current, ab.id, target);
  log(f, `* ${current.name} usó ${ab.name}.${r.paid ? `\n* ${r.paid}` : ''}${r.gained ? `\n* ${r.gained}` : ''}`);



  return `* ${current.name} usó ${ab.name}.${r.paid ? `\n* ${r.paid}` : ''}${r.gained ? `\n* ${r.gained}` : ''}`;
}



async function handleCommand(interaction) {
  if (!interaction.isChatInputCommand()) return false;



  if (interaction.commandName === 'dado') {
    const f = stats.getFight(interaction.channelId);



    if (f?.pendingDodge) {
      try {
        const pending = f.pendingDodge;
        const target = stats.getById(pending.targetId);
        const attacker = stats.getById(pending.attackerId);



        if (!target || !attacker) {
          delete f.pendingDodge;
          stats.saveFight(f);
          throw new StatsError('El ataque ya no es válido.');
        }



        if (!target.owner || target.owner !== interaction.user.id) {
          throw new StatsError(`Solo el dueño de **${target.name}** puede tirar para esquivar.`);
        }



        const faces = interaction.options.getInteger('caras') ?? 20;
        const bonus = interaction.options.getInteger('bono') ?? 0;
        const amount = interaction.options.getInteger('cantidad') ?? 1;



        if (faces !== 20 || amount !== 1 || bonus !== 0) {
          throw new StatsError('Para esquivar usa `/dado` normal: 1d20 sin bono ni cantidad extra.');
        }



        const roll = rollDie(20);
        const result = resolveDodge(f, attacker, target, roll, pending.extraDamage || 0);



        delete f.pendingDodge;
        f.turnPhase = 'resolved';
        f.actionTaken = true;
        f.menu = 'main';
        stats.saveFight(f);



        await interaction.reply({
          content: `🎲 **${interaction.user.username}** tiró 1d20: **${roll}**`,
          allowedMentions: NO_PINGS,
        });



        if (f.order.length <= 1) {
          const winner = f.order.length === 1 ? stats.getById(f.order[0]) : null;



          log(f, winner
            ? `* ${winner.name} gana la batalla.`
            : '* La batalla terminó.');



          await convertBoardToTextbox(interaction, f);
          await endFight(interaction, f, 'terminada');
          return true;
        }



        setLastEvent(f, result.dodged
          ? `${target.name} esquivó el ataque de ${attacker.name}.`
          : `${attacker.name} golpeó a ${target.name}: ${result.dealt} de daño.`);



        await refresh(interaction, f);
        return true;
      } catch (err) {
        const payload = { content: `⚠️ ${err.message}`, flags: EPHEMERAL, allowedMentions: NO_PINGS };



        if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
        else await interaction.reply(payload);



        return true;
      }
    }



    if (f?.pendingHuida) {
      try {
        const pending = f.pendingHuida;
        const fugitive = stats.getById(pending.sheetId);



        if (!fugitive) {
          delete f.pendingHuida;
          stats.saveFight(f);
          throw new StatsError('El personaje que intentaba escapar ya no está en la batalla.');
        }



        if (!fugitive.owner || fugitive.owner !== interaction.user.id) {
          throw new StatsError(`Solo el dueño de **${fugitive.name}** puede tirar para escapar.`);
        }



        const faces = interaction.options.getInteger('caras') ?? 20;
        const bonus = interaction.options.getInteger('bono') ?? 0;
        const amount = interaction.options.getInteger('cantidad') ?? 1;



        if (faces !== 20 || amount !== 1 || bonus !== 0) {
          throw new StatsError('Para escapar usa `/dado` normal: 1d20 sin bono ni cantidad extra.');
        }



        const roll = rollDie(20);
        const total = roll + stats.attrBonus(fugitive, 'hui');
        const success = total >= pending.difficulty;



        log(f, `* ${fugitive.name} tiró 1d20 + ${stats.attrBonus(fugitive, 'hui')} = ${total}.`);
        log(f, `* Dificultad de huida: ${pending.difficulty}.`);



        delete f.pendingHuida;
        f.turnPhase = 'resolved';
        f.actionTaken = true;
        f.menu = 'main';
        stats.saveFight(f);



        await interaction.reply({
          content: `🎲 **${interaction.user.username}** tiró 1d20: **${roll}**`,
          allowedMentions: NO_PINGS,
        });



        if (success) {
          log(f, `* ¡${fugitive.name} escapó!`);



          f.order = f.order.filter((id) => id !== fugitive.id);
          if (f.turn >= f.order.length) f.turn = 0;
          f.escape = null;
          stats.saveFight(f);



          if (f.order.length <= 1) {
            const winner = f.order.length === 1 ? stats.getById(f.order[0]) : null;



            log(f, winner
              ? `* ${winner.name} gana la batalla.`
              : '* La batalla terminó.');



            await convertBoardToTextbox(interaction, f);
            await endFight(interaction, f, 'terminada');
            return true;
          }



          setLastEvent(f, `${fugitive.name} escapó de la batalla.`);
        } else {
          log(f, `* ${fugitive.name} no logró escapar.`);
          f.escapeCooldowns[fugitive.id] = FLEE_COOLDOWN;
          stats.saveFight(f);
          setLastEvent(f, `${fugitive.name} sigue intentando escapar. Dificultad: ${f.escape.difficulty}.`);
        }



        await refresh(interaction, f);
        return true;
      } catch (err) {
        const payload = { content: `⚠️ ${err.message}`, flags: EPHEMERAL, allowedMentions: NO_PINGS };



        if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
        else await interaction.reply(payload);



        return true;
      }
    }



    try {
      const faces = interaction.options.getInteger('caras') ?? 20;
      const bonus = interaction.options.getInteger('bono') ?? 0;
      const amount = interaction.options.getInteger('cantidad') ?? 1;



      const rolls = [];
      for (let i = 0; i < amount; i++) rolls.push(rollDie(faces));



      const total = rolls.reduce((a, b) => a + b, 0) + bonus;
      const detail = rolls.length > 1 ? ` (${rolls.join(' + ')})` : '';



      await interaction.reply({
        content: `🎲 **${interaction.user.username}** tiró ${amount}d${faces}${bonus ? ` ${bonus > 0 ? '+' : '−'} ${Math.abs(bonus)}` : ''}${detail} = **${total}**`,
        allowedMentions: NO_PINGS,
      });
    } catch (err) {
      await interaction.reply({ content: `⚠️ ${err.message}`, flags: EPHEMERAL, allowedMentions: NO_PINGS });
    }



    return true;
  }



  if (interaction.commandName !== 'batalla') return false;



  try {
    await interaction.deferReply();



    const f = createFight(
      interaction.channelId,
      interaction.options.getString('modo', true),
      interaction.options.getInteger('jugadores'),
      interaction.options.getBoolean('sin_matar'),
    );



    const msg = await interaction.fetchReply();
    f.messageId = msg.id;
    stats.saveFight(f);



    await interaction.editReply(boardPayload(f));
  } catch (err) {
    const payload = { content: `⚠️ ${err.message}`, flags: EPHEMERAL, allowedMentions: NO_PINGS };



    if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
    else await interaction.reply(payload);
  }



  return true;
}



async function handleComponent(interaction) {
  if (!interaction.isButton() && !interaction.isStringSelectMenu()) return false;



  const parts = String(interaction.customId).split('|');
  if (parts[0] !== CID) return false;



  const [, action, channelId] = parts;
  const f = stats.getFight(channelId);



  if (!f) {
    await interaction.reply({ content: '⚠️ Esta batalla ya no existe.', flags: EPHEMERAL, allowedMentions: NO_PINGS });
    return true;
  }



  const mine = stats.sheetsOwnedBy(interaction.user.id);



  try {
    if (action === 'join') {
      if (mine.length === 0) throw new StatsError('No tienes ninguna hoja de personaje.');



      if (mine.length === 1) {
        join(f, mine[0]);
        await interaction.deferUpdate();
        await refresh(interaction, f);
      } else {
        const row = new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`${CID}|pickjoin|${channelId}`)
            .setPlaceholder('Elige uno de tus personajes')
            .addOptions(mine.map((s) => ({ label: s.name, value: s.id }))),
        );



        await interaction.reply({
          content: 'Selecciona un personaje para unirte:',
          components: [row],
          flags: EPHEMERAL,
          allowedMentions: NO_PINGS,
        });
      }



      return true;
    }



    if (action === 'pickjoin') {
      const sheet = stats.getById(interaction.values[0]);
      if (!sheet) throw new StatsError('Esa hoja ya no existe.');



      join(f, sheet);
      await interaction.deferUpdate();
      await refresh(interaction, f);
      return true;
    }



    if (action === 'start') {
      start(f);



      await interaction.deferUpdate();
      await refresh(interaction, f, {
        content: `🎯 Empieza **${stats.getById(f.order[f.turn]).name}**.`,
      });



      return true;
    }



    if (action === 'cancel') {
      await interaction.deferUpdate();
      await endFight(interaction, f, 'cancelada');
      return true;
    }



    if (action === 'mercyaccept' || action === 'mercydeny') {
      const targetId = parts[3];
      const target = stats.getById(targetId);



      if (!target) throw new StatsError('Ese personaje ya no existe.');
      if (!canControl(interaction, target)) {
        throw new StatsError(`Solo el dueño de **${target.name}** puede responder.`);
      }



      if (action === 'mercyaccept') {
        log(f, `* ${target.name} aceptó el perdón.\n* La batalla terminó.`);



        await interaction.deferUpdate();
        await convertBoardToTextbox(interaction, f);
        await endFight(interaction, f, 'perdonada');
        return true;
      }



      log(f, `* ${target.name} rechazó el perdón.\n* La batalla continúa.`);
      stats.saveFight(f);



      await interaction.deferUpdate();
      await refresh(interaction, f, {
        content: `⚔️ **${target.name}** rechazó el perdón. La batalla continúa.`,
      });



      return true;
    }



    const current = stats.getById(f.order[f.turn]);
    if (!current) throw new StatsError('No hay turno válido.');



    if (!canControl(interaction, current)) {
      throw new StatsError(`No es tu turno: ahora juega **${current.name}**.`);
    }



    if (current.downed) {
      throw new StatsError('Tu personaje está caído y no puede actuar.');
    }



    if (current.corrupted >= current.corruptedMax) {
      throw new StatsError('Tu personaje fue consumido por la corrupción y no puede actuar.');
    }



    if (f.turnPhase === 'resolved' && !['end', 'back'].includes(action)) {
      throw new StatsError('Ya realizaste una acción este turno. Pulsa **Terminar turno**.');
    }



    if (action === 'back') {
      f.menu = 'main';
      f.actionText = f.lastEvent
        ? `* ${f.lastEvent}\n* Elige una acción.`
        : '* Elige una acción.';
      stats.saveFight(f);



      await interaction.deferUpdate();
      await refresh(interaction, f);
      return true;
    }



    if (action === 'fight') {
      const targets = f.order.map(alive).filter((s) => s && s.id !== current.id);



      if (!targets.length) throw new StatsError('No hay objetivos disponibles.');



      f.menu = 'fight';
      f.actionText = '* Elige una habilidad ACTIVA o un objetivo para el ataque normal:\n' + targets.map((t) => `* ${t.name} — ${t.hp}/${t.maxHp} HP`).join('\n');
      stats.saveFight(f);



      await interaction.deferUpdate();
      await refresh(interaction, f);
      return true;
    }



    if (action === 'activeability') {
      const ab = stats.findAbility(current, interaction.values[0]);
      const targets = f.order.map(alive).filter((s) => s && s.id !== current.id);



      if (!targets.length) throw new StatsError('No hay objetivos disponibles.');



      f.pendingActive = { abilityId: ab.id };
      f.menu = 'fight';
      f.actionText = `* Elige objetivo para ${ab.name}.`;
      stats.saveFight(f);



      const row = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId(`${CID}|activetarget|${channelId}|${ab.id}`)
          .setPlaceholder('Elige objetivo')
          .addOptions(targets.map((t) => ({ label: t.name.slice(0, 100), value: t.id }))),
      );



      await interaction.deferUpdate();
      await refresh(interaction, f, { components: [row] });
      return true;
    }



    if (action === 'activetarget') {
      const abId = parts[3];
      const target = stats.getById(interaction.values[0]);
      if (!target) throw new StatsError('Ese objetivo ya no existe.');



      const ab = stats.findAbility(current, abId);
      const extra = ((ab.upgrades?.damage || 0) + (ab.damage || 0));



      if (extra > 0) {
        const text = useActiveAbility(f, current, ab, target);
        f.turnPhase = 'resolved';
        f.actionTaken = true;
        f.menu = 'main';
        stats.saveFight(f);
        setLastEvent(f, `${current.name} usó ${ab.name} sobre ${target.name}.`);



        await interaction.deferUpdate();
        await refresh(interaction, f, { content: text, components: [] });
        return true;
      }



      if (autoDodgeAvailable(f, target)) {
        useAutoDodge(f, target);



        log(f, `* ${current.name} usó ${ab.name} contra ${target.name}.`);
        log(f, `* ${target.name} usó su esquiva automática por REF 24.`);
        log(f, `* ¡El ataque fue esquivado!`);



        f.turnPhase = 'resolved';
        f.actionTaken = true;
        f.menu = 'main';
        stats.saveFight(f);



        setLastEvent(f, `${target.name} esquivó automáticamente el ataque de ${current.name}.`);



        await interaction.deferUpdate();
        await refresh(interaction, f);
        return true;
      }



      f.pendingDodge = {
        attackerId: current.id,
        targetId: target.id,
        difficulty: 10 + stats.attrBonus(current, 'per'),
        extraDamage: 0,
      };
      stats.saveFight(f);



      await interaction.deferUpdate();
      await refresh(interaction, f, {
        content: `🎲 **${target.owner ? `<@${target.owner}> ` : ''}${target.name}**, usa **/dado** para intentar esquivar el ataque de **${current.name}**.\nDificultad: **${f.pendingDodge.difficulty}**.`,
      });



      return true;
    }



    if (action === 'target') {
      const target = stats.getById(interaction.values[0]);
      if (!target) throw new StatsError('Ese objetivo ya no existe.');



      if (autoDodgeAvailable(f, target)) {
        useAutoDodge(f, target);



        log(f, `* ${current.name} atacó a ${target.name}.`);
        log(f, `* ${target.name} usó su esquiva automática por REF 24.`);
        log(f, `* ¡El ataque fue esquivado!`);



        f.turnPhase = 'resolved';
        f.actionTaken = true;
        f.menu = 'main';
        stats.saveFight(f);



        setLastEvent(f, `${target.name} esquivó automáticamente el ataque de ${current.name}.`);



        await interaction.deferUpdate();
        await refresh(interaction, f);
        return true;
      }



      f.pendingDodge = {
        attackerId: current.id,
        targetId: target.id,
        difficulty: 10 + stats.attrBonus(current, 'per'),
        extraDamage: 0,
      };
      stats.saveFight(f);



      await interaction.deferUpdate();
      await refresh(interaction, f, {
        content: `🎲 **${target.owner ? `<@${target.owner}> ` : ''}${target.name}**, usa **/dado** para intentar esquivar el ataque de **${current.name}**.\nDificultad: **${f.pendingDodge.difficulty}**.`,
      });



      return true;
    }



    if (action === 'act') {
      f.menu = 'acts';
      f.actionText = '* Elige un ACT.';
      stats.saveFight(f);



      await interaction.deferUpdate();
      await refresh(interaction, f);
      return true;
    }



    if (action === 'ability') {
      const value = interaction.values[0];



      if (value === '__chase__') {
        if (!f.escape || f.escape.sheetId === current.id) {
          throw new StatsError('Nadie está intentando escapar.');
        }



        const fugitive = stats.getById(f.escape.sheetId);
        if (!fugitive) {
          f.escape = null;
          stats.saveFight(f);
          throw new StatsError('El personaje que intentaba escapar ya no está en la batalla.');
        }



        const roll = rollDie(20);
        const bonus = stats.attrBonus(current, 'per2');
        const total = roll + bonus;
        const success = total >= f.escape.difficulty;



        log(f, `* ${current.name} usó Perseguir contra ${fugitive.name}.`);
        log(f, `* ${current.name} tiró 1d20 + ${bonus} = ${total}.`);
        log(f, `* Dificultad de persecución: ${f.escape.difficulty}.`);



        if (success) {
          log(f, `* ¡${current.name} alcanzó a ${fugitive.name}!`);
          log(f, `* El intento de huida de ${fugitive.name} termina.`);
          log(f, `* ${fugitive.name} no puede volver a intentar escapar durante ${FLEE_COOLDOWN} turno(s).`);



          f.escapeCooldowns[fugitive.id] = FLEE_COOLDOWN;
          f.escape = null;
          f.turnPhase = 'resolved';
          f.actionTaken = true;
          f.menu = 'main';
          stats.saveFight(f);



          setLastEvent(f, `${current.name} alcanzó a ${fugitive.name}. El intento de huida terminó.`);



          await interaction.deferUpdate();
          await refresh(interaction, f);
          return true;
        }



        log(f, `* ${current.name} no logró alcanzar a ${fugitive.name}.`);
        f.pendingHuida = {
          sheetId: fugitive.id,
          difficulty: f.escape.difficulty,
        };
        stats.saveFight(f);



        await interaction.deferUpdate();
        await refresh(interaction, f, {
          content: `🎲 **${fugitive.owner ? `<@${fugitive.owner}> ` : ''}${fugitive.name}**, usa **/dado** para intentar escapar.\nDificultad: **${f.escape.difficulty}**.`,
        });



        return true;
      }



      const ab = stats.findAbility(current, value);



      if (stats.needsTarget(ab)) {
        const targets = f.order.map(alive).filter(Boolean);



        if (!targets.length) throw new StatsError('No hay objetivos disponibles.');



        f.menu = 'acts';
        f.actionText = `* Elige objetivo para ${ab.name}.`;
        stats.saveFight(f);



        const row = new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder().setCustomId(`${CID}|abilitytarget|${channelId}|${ab.id}`)
            .setPlaceholder('Elige objetivo')
            .addOptions(targets.map((t) => ({ label: t.name.slice(0, 100), value: t.id }))),
        );



        await interaction.deferUpdate();
        await refresh(interaction, f, { components: [row] });
        return true;
      }



      const text = useActAbility(f, current, ab, current);
      f.turnPhase = 'resolved';
      f.actionTaken = true;
      f.menu = 'main';
      stats.saveFight(f);
      setLastEvent(f, `${current.name} usó ${ab.name}.`);



      await interaction.deferUpdate();
      await refresh(interaction, f, { content: text, components: [] });
      return true;
    }



    if (action === 'abilitytarget') {
      const abId = parts[3];
      const target = stats.getById(interaction.values[0]);
      if (!target) throw new StatsError('Ese objetivo ya no existe.');



      const ab = stats.findAbility(current, abId);
      const text = useActAbility(f, current, ab, target);



      f.turnPhase = 'resolved';
      f.actionTaken = true;
      f.menu = 'main';
      stats.saveFight(f);
      setLastEvent(f, `${current.name} usó ${ab.name} sobre ${target.name}.`);



      await interaction.deferUpdate();
      await refresh(interaction, f, { content: text, components: [] });
      return true;
    }



    if (action === 'item') {
      if (!current.items.length) throw new StatsError('No tienes objetos.');



      f.menu = 'item';
      f.actionText = '* Elige un objeto.';
      stats.saveFight(f);



      await interaction.deferUpdate();
      await refresh(interaction, f);
      return true;
    }



    if (action === 'useitem') {
      const item = current.items[Number(interaction.values[0])];
      if (!item) throw new StatsError('Ese objeto ya no está.');



      const r = stats.useItem(current, item.name);



      log(f, r.healing
        ? `* ${current.name} usó ${r.item.name}.\n* Recuperó ${r.healing.healed} HP.`
        : `* ${current.name} usó ${r.item.name}.`);



      f.turnPhase = 'resolved';
      f.actionTaken = true;
      f.menu = 'main';
      stats.saveFight(f);



      setLastEvent(f, r.healing
        ? `${current.name} usó ${r.item.name} y recuperó ${r.healing.healed} HP.`
        : `${current.name} usó ${r.item.name}.`);



      await interaction.deferUpdate();
      await refresh(interaction, f);
      return true;
    }



    if (action === 'mercymenu') {
      f.menu = 'mercy';
      f.actionText = '* ¿Quieres perdonar o escapar?';
      stats.saveFight(f);



      await interaction.deferUpdate();
      await refresh(interaction, f);
      return true;
    }



    if (action === 'mercy') {
      const targets = f.order.map(alive).filter((s) => s && s.id !== current.id);



      if (!targets.length) throw new StatsError('No hay objetivos disponibles.');



      f.menu = 'mercy';
      f.actionText = '* Elige a quién perdonar.';
      stats.saveFight(f);



      const row = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId(`${CID}|mercytarget|${channelId}`)
          .setPlaceholder('Elige a quién perdonar')
          .addOptions(targets.map((t) => ({ label: t.name.slice(0, 100), value: t.id }))),
      );



      await interaction.deferUpdate();
      await refresh(interaction, f, { components: [row] });
      return true;
    }



    if (action === 'mercytarget') {
      const target = stats.getById(interaction.values[0]);
      if (!target) throw new StatsError('Ese objetivo ya no existe.');



      log(f, `* ${current.name} intenta perdonar a ${target.name}.`);



      f.turnPhase = 'resolved';
      f.actionTaken = true;
      f.menu = 'main';
      stats.saveFight(f);



      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`${CID}|mercyaccept|${channelId}|${target.id}`)
          .setLabel('Aceptar perdón')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`${CID}|mercydeny|${channelId}|${target.id}`)
          .setLabel('Rechazar')
          .setStyle(ButtonStyle.Danger),
      );



      await interaction.deferUpdate();
      await refresh(interaction, f, {
        content: `🕊️ **${current.name}** intenta perdonar a **${target.name}**. ${target.owner ? `<@${target.owner}>` : ''}`,
        components: [row],
      });



      return true;
    }



    if (action === 'flee') {
      if ((f.escapeCooldowns?.[current.id] || 0) > 0) {
        throw new StatsError('Su guardia aun esta alta, no puedes escapar aun.');
      }



      if (f.escape && f.escape.sheetId === current.id) {
        const roll = rollDie(20);
        const total = roll + stats.attrBonus(current, 'hui');
        const success = total >= f.escape.difficulty;



        log(f, `* ${current.name} intenta escapar otra vez.`);
        log(f, `* ${current.name} tiró 1d20 + ${stats.attrBonus(current, 'hui')} = ${total}.`);
        log(f, `* Dificultad de huida: ${f.escape.difficulty}.`);



        f.turnPhase = 'resolved';
        f.actionTaken = true;
        f.menu = 'main';
        stats.saveFight(f);



        if (success) {
          log(f, `* ¡${current.name} escapó!`);
          f.order = f.order.filter((id) => id !== current.id);
          if (f.turn >= f.order.length) f.turn = 0;
          f.escape = null;
          stats.saveFight(f);
          setLastEvent(f, `${current.name} escapó de la batalla.`);
        } else {
          log(f, `* ${current.name} no logró escapar.`);
          f.escapeCooldowns[current.id] = FLEE_COOLDOWN;
          stats.saveFight(f);
          setLastEvent(f, `${current.name} no logró escapar. No puede intentarlo durante ${FLEE_COOLDOWN} turno(s).`);
        }



        await interaction.deferUpdate();
        await refresh(interaction, f);
        return true;
      }



      f.escape = {
        sheetId: current.id,
        difficulty: FLEE_DIFFICULTY,
      };



      log(f, `* ${current.name} intenta escapar de la batalla.`);
      log(f, `* Dificultad de huida: ${FLEE_DIFFICULTY}.`);



      f.turnPhase = 'resolved';
      f.actionTaken = true;
      f.menu = 'main';
      stats.saveFight(f);



      setLastEvent(f, `${current.name} está intentando escapar. El enemigo puede atacar o usar el ACT Perseguir.`);



      await interaction.deferUpdate();
      await refresh(interaction, f);
      return true;
    }



    if (action === 'defend') {
      current.defending = true;
      addEffect(f, current, {
        key: 'defend',
        label: 'DEF +33%',
        turns: 2,
        def: 33,
      });
      addTp(f, current, 16);
      stats.commit(current);



      log(f, `* ${current.name} se prepara para defenderse.`);



      f.turnPhase = 'resolved';
      f.actionTaken = true;
      f.menu = 'main';
      stats.saveFight(f);



      setLastEvent(f, `${current.name} se está defendiendo.`);



      await interaction.deferUpdate();
      await refresh(interaction, f);
      return true;
    }



    if (action === 'end') {
      await interaction.deferUpdate();



      await convertBoardToTextbox(interaction, f);
      nextTurn(f);



      await sendNewBoard(interaction, f, {
        content: `🎯 Es el turno de **${stats.getById(f.order[f.turn])?.name || '—'}**.`,
      });



      return true;
    }
  } catch (err) {
    const payload = { content: `⚠️ ${err.message}`, flags: EPHEMERAL, allowedMentions: NO_PINGS };



    if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
    else await interaction.reply(payload);
  }



  return false;
}



module.exports = {
  commandData, handleCommand, handleComponent,
  createFight, getFight, join, start, endFight,
  addEffect, effectBonus, defendPercent, defendBonusFlat, statusLines,
};
