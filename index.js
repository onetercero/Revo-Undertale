// Bot de RP: /qte crea una sesión de minijuego en la página y publica el resultado al terminar.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  Events,
  PermissionFlagsBits,
  REST,
  Routes,
} = require('discord.js');
const { buildCommands } = require('./commands');

const { DISCORD_TOKEN, SITE_URL, BOT_API_KEY, STAFF_ROLE_ID, CLIENT_ID, GUILD_ID } = process.env;
const POLL_SECONDS = Number(process.env.POLL_SECONDS || 5);
const MAX_AGE_MS = 24 * 60 * 60 * 1000; // deja de esperar una sesión tras 24 h
const STATE_FILE = path.join(__dirname, 'pending.json');

for (const [k, v] of Object.entries({ DISCORD_TOKEN, SITE_URL, BOT_API_KEY })) {
  if (!v) {
    console.error(`Falta la variable ${k}`);
    process.exit(1);
  }
}
const BASE = SITE_URL.replace(/\/+$/, '');

// ---------- Llamadas a la página ----------
async function callSite(fn, { method = 'POST', body = {}, query = {} } = {}) {
  const url = new URL(`${BASE}/functions/${fn}`);
  if (method === 'GET') {
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  }
  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': BOT_API_KEY,
      Authorization: `Bearer ${BOT_API_KEY}`,
    },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = {};
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`${fn} respondió ${res.status}: ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// Prueba GET y, si la función espera el cuerpo, reintenta con POST.
async function callFlexible(fn, params) {
  try {
    return await callSite(fn, { method: 'GET', query: params });
  } catch (e) {
    if (e.status === 404 || e.status === 405) {
      return await callSite(fn, { method: 'POST', body: params });
    }
    throw e;
  }
}

const getResult = (sessionId) => callFlexible('rpGetQTEResult', { session_id: sessionId });

// Catálogo (minijuegos > dificultades > charts), con caché de 30 s para el autocompletado.
let catalogCache = { at: 0, data: null };
async function getCatalog() {
  if (catalogCache.data && Date.now() - catalogCache.at < 30000) return catalogCache.data;
  const data = await callFlexible('rpListCatalog', {});
  catalogCache = { at: Date.now(), data };
  return data;
}

// ---------- Sesiones pendientes (se guardan en disco por si el bot se reinicia) ----------
let pending = {};
try {
  pending = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
} catch {
  pending = {};
}
const save = () => fs.writeFileSync(STATE_FILE, JSON.stringify(pending, null, 2));

const isDone = (s) => ['completada', 'completed', 'done'].includes(String(s || '').toLowerCase());
const isExpired = (s) => ['expirada', 'expired'].includes(String(s || '').toLowerCase());

async function send(client, channelId, content) {
  const channel = await client.channels.fetch(channelId);
  await channel.send({ content, allowedMentions: { parse: [] } });
}

let polling = false;
async function pollOnce(client) {
  if (polling) return;
  polling = true;
  try {
    for (const [id, p] of Object.entries(pending)) {
      if (Date.now() - p.createdAt > MAX_AGE_MS) {
        delete pending[id];
        save();
        continue;
      }
      try {
        const r = await getResult(id);
        const status = r.status ?? r.session?.status;
        if (isDone(status)) {
          const message = r.message ?? r.session?.message;
          await send(client, p.channelId, message || `**${p.playerName}** ha terminado el minijuego.`);
          delete pending[id];
          save();
        } else if (isExpired(status)) {
          await send(
            client,
            p.channelId,
            `El minijuego de **${p.playerName}** ha caducado sin completarse.`
          );
          delete pending[id];
          save();
        }
      } catch (e) {
        console.error('Error al consultar la sesión', id, '-', e.message);
      }
    }
  } finally {
    polling = false;
  }
}

// ---------- Bot ----------
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
require('./stats-commands').attach(client);

async function registerCommands() {
  if (!CLIENT_ID || !GUILD_ID) {
    console.warn('Faltan CLIENT_ID o GUILD_ID: no se registró el comando /qte.');
    return;
  }
  try {
    const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);
    await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), {
      body: buildCommands(STAFF_ROLE_ID),
    });
    console.log('Comando /qte registrado en tu servidor.');
  } catch (e) {
    console.error('No se pudo registrar el comando /qte:', e.message);
  }
}

client.once(Events.ClientReady, async (c) => {
  console.log(`Bot conectado como ${c.user.tag}`);
  await registerCommands();
  setInterval(() => pollOnce(client), POLL_SECONDS * 1000);
});

async function handleAutocomplete(i) {
  try {
    const focused = i.options.getFocused(true);
    const cat = await getCatalog();
    const minigames = cat.minigames ?? [];
    const mgId = i.options.getString('minijuego');
    const dfId = i.options.getString('dificultad');
    const mg = minigames.find((m) => String(m.id) === mgId);
    const df = (mg?.difficulties ?? []).find((d) => String(d.id) === dfId);

    let items = [];
    if (focused.name === 'minijuego') {
      items = minigames.map((m) => ({ name: m.name, value: m.id }));
    } else if (focused.name === 'dificultad') {
      items = (mg?.difficulties ?? []).map((d) => ({ name: d.name, value: d.id }));
    } else if (focused.name === 'chart') {
      items = (df?.charts ?? []).map((c) => ({ name: c.name, value: c.id }));
    }

    const q = String(focused.value || '').toLowerCase();
    await i.respond(
      items
        .filter((x) => String(x.name).toLowerCase().includes(q))
        .slice(0, 25)
        .map((x) => ({ name: String(x.name).slice(0, 100), value: String(x.value).slice(0, 100) }))
    );
  } catch (e) {
    console.error('Autocompletado:', e.message);
    try {
      await i.respond([]);
    } catch {}
  }
}

async function handleQte(i) {
  const member = i.member;
  const allowed =
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    (STAFF_ROLE_ID && member.roles.cache.has(STAFF_ROLE_ID));
  if (!allowed) {
    return i.reply({ content: 'No tienes permiso para usar este comando.', flags: 64 });
  }

  const target = i.options.getUser('jugador', true);
  const minigame = i.options.getString('minijuego', true);
  const difficultyId = i.options.getString('dificultad', true);
  const chartId = i.options.getString('chart');
  const verify = i.options.getBoolean('verificar') ?? false;
  const targetMember = i.options.getMember('jugador');
  const playerName = targetMember?.displayName ?? target.globalName ?? target.username;
  const startedBy = member.displayName ?? i.user.username;

  await i.deferReply();
  try {
    const s = await callSite('rpCreateQTE', {
      body: {
        player_discord_id: target.id,
        player_name: playerName,
        minigame,
        difficulty_id: difficultyId,
        chart_id: chartId ?? undefined,
        started_by: startedBy,
        verify_discord: verify,
      },
    });
    const sessionId = s.session_id ?? s.id;
    const link = s.url ?? s.link;
    if (!sessionId || !link) {
      throw new Error('Respuesta inesperada de la página: ' + JSON.stringify(s).slice(0, 300));
    }

    pending[sessionId] = { channelId: i.channelId, playerName, createdAt: Date.now() };
    save();

    const exp = s.expires_at ? Math.floor(new Date(s.expires_at).getTime() / 1000) : NaN;
    const mgName = s.minigame_name ?? minigame;
    const dfName = s.difficulty_name ?? difficultyId;
    await i.editReply(
      `${target}, tienes un minijuego.\n` +
        `${mgName} · ${dfName}` +
        (s.duration_seconds ? ` · ${s.duration_seconds} s` : '') +
        (Number.isFinite(exp) ? ` · Caduca <t:${exp}:R>` : '') +
        `\n${link}`
    );
  } catch (e) {
    console.error(e);
    await i.editReply(
      'No se pudo crear el minijuego. Comprueba que el minijuego, la dificultad y el chart existan y estén publicados.'
    );
  }
}

client.on(Events.InteractionCreate, async (i) => {
  if (i.isAutocomplete() && i.commandName === 'qte') return handleAutocomplete(i);
  if (i.isChatInputCommand() && i.commandName === 'qte') return handleQte(i);
});

client.login(DISCORD_TOKEN);
