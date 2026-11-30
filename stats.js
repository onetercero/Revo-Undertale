'use strict';
/**
 * stats.js — Núcleo de las hojas de personaje (sin dependencias de Discord).
 * Guarda todo en DATA_DIR/stats.json (por defecto ./data/stats.json).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ════════════════════════════════════════════════════════════
//  REGLAS — todo lo que quieras ajustar está aquí
// ════════════════════════════════════════════════════════════
const RULES = {
  ATK_DIVISOR: 2,       // daño que causa = ATK total ÷ 2
  ATK_ROUND: 'ceil',    // 'ceil' (arriba) | 'floor' (abajo) | 'round'
  DEF_DIVISOR: 3,       // reducción de daño = DEF total ÷ 3
  DEF_ROUND: 'ceil',    // redondeo hacia arriba
  MIN_DAMAGE: 1,        // un golpe con daño > 0 nunca baja de esto (salvo "ignorar DEF")
  MAX_ITEMS: 8,         // como el menú ITEM de Undertale
  MAX_LV: 20,
  MAX_LOOT: 25,       // objetos en el suelo por canal
  MAX_ABILITIES: 20,  // incluye sub-habilidades
  MAX_CONTACTS: 20,
  MAX_STACK: 99,      // objetos por pila
  DEFAULT_USE_MSG: '{personaje} usó {habilidad}!', // mensaje al usar una habilidad ({objetivo} también vale)
  SCOPES: { self: 'Solo yo', any: 'Yo u otro', other: 'Solo otro' }, // a quién puede afectar una habilidad
  SLOTS: { weapon: 'Arma', armor: 'Armadura', accessory: 'Accesorio' }, // un objeto equipado por ranura
  UNLOCKS: { cell: 'CELL' }, // lo que un objeto puede desbloquear en el menú
  // Página 2 de la hoja. Cambia aquí los nombres o añade/quita zonas y atributos.
  ZONES: [
    { key: 'ruins', label: 'Ruins' },
    { key: 'snowdin', label: 'Snowdin' },
    { key: 'waterfall', label: 'Waterfall' },
    { key: 'hotland', label: 'Hotland' },
    { key: 'newhome', label: 'New Home' },
  ],
  ATTRS: [ // orden = como se dibujan (2 columnas)
    { key: 'val', label: 'VAL' }, { key: 'per', label: 'PER' },
    { key: 'ref', label: 'REF' }, { key: 'int', label: 'INT' },
    { key: 'inv', label: 'INV' }, { key: 'esp', label: 'ESP' },
    { key: 'per2', label: 'PER' }, { key: 'hui', label: 'HUI' },
  ],
  // Almas: color del corazón del menú. `outline` = contorno (el relleno va en `color`).
  DEFAULT_SOUL: 'determinacion',
  SOULS: [
    { key: 'amor', label: 'Amor', color: '#ff7eb6' },
    { key: 'determinacion', label: 'Determinación', color: '#ff0000' },
    { key: 'monstruo', label: 'Monstruo', color: '#ffffff' },
    { key: 'amabilidad', label: 'Amabilidad', color: '#00c000' },
    { key: 'valentia', label: 'Valentía', color: '#ff7f27' },
    { key: 'justicia', label: 'Justicia', color: '#ffff00' },
    { key: 'odio', label: 'Odio', color: '#000000', outline: '#ff0000' },
    { key: 'miedo', label: 'Miedo', color: '#b0125f' },
    { key: 'paciencia', label: 'Paciencia', color: '#00ffff' },
    { key: 'integridad', label: 'Integridad', color: '#1a3cff' },
    { key: 'perseverancia', label: 'Perseverancia', color: '#b040e0' },
    { key: 'rota', label: 'Rota', color: '#ff0000', shape: 'broken' },
    { key: 'mitad', label: 'Mitad (blanca y roja)', color: '#ffffff', color2: '#ff0000', shape: 'half' },
    { key: 'estrella', label: 'Estrella (amarilla)', color: '#ffff00', shape: 'star' },
  ],
  MAX_GOLD: 999999,
  DEFAULTS: { lv: 1, maxHp: 20, atk: 10, def: 10 },
  DEFAULT_WEAPON: { name: '', atk: 0 },
  DEFAULT_ARMOR: { name: '', def: 0 },
};

const MAX_STAT = 99999;
const MAX_EXP = 999999;

// EXP necesaria para ALCANZAR cada LV (índice 0 = LV1, índice 1 = LV2...). Tabla de Undertale.
const EXP_TABLE = [0, 10, 30, 70, 120, 200, 300, 500, 800, 1200, 1700, 2500, 3500, 5000, 7000, 10000, 15000, 25000, 50000, 99999];

class StatsError extends Error {}

// ════════════════════════════════════════════════════════════
//  Utilidades
// ════════════════════════════════════════════════════════════
const ROUNDERS = { ceil: Math.ceil, floor: Math.floor, round: Math.round };
const norm = (s) => String(s ?? '').trim().toLowerCase();

function cleanText(value, max, label) {
  const t = String(value ?? '').replace(/[`\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) throw new StatsError(`${label} no puede estar vacío.`);
  if (t.length > max) throw new StatsError(`${label} es demasiado largo (máx. ${max} caracteres).`);
  return t;
}

function int(value, label, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n)) throw new StatsError(`${label} debe ser un número entero.`);
  if (n < min || n > max) throw new StatsError(`${label} debe estar entre ${min} y ${max}.`);
  return n;
}

const has = (v) => v !== undefined && v !== null;

// ════════════════════════════════════════════════════════════
//  Almacenamiento (JSON con escritura atómica + copia .bak)
// ════════════════════════════════════════════════════════════
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const FILE = path.join(DATA_DIR, 'stats.json');
const BACKUP = FILE + '.bak';
let db = null;

function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const file of [FILE, BACKUP]) {
    if (!fs.existsSync(file)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed.sheets === 'object') {
        if (file === BACKUP) console.warn('[stats] stats.json dañado: recuperado desde stats.json.bak');
        return parsed;
      }
    } catch (err) {
      console.error(`[stats] No pude leer ${path.basename(file)}: ${err.message}`);
      try { fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`); } catch { /* nada */ }
    }
  }
  return { version: 1, sheets: {} };
}

function getDb() {
  if (!db) {
    db = load();
    db.loot = db.loot || {};
    for (const sh of Object.values(db.sheets)) {
      // Ya no hay arma/armadura por defecto (Stick / Bandage con bono 0).
      if (sh.weapon && sh.weapon.name === 'Stick' && !sh.weapon.atk) sh.weapon.name = '';
      if (sh.armor && sh.armor.name === 'Bandage' && !sh.armor.def) sh.armor.name = '';
      for (const it of sh.items || []) if (!it.qty) it.qty = 1;
      for (const ab of sh.abilities || []) {
        if (!ab.id) ab.id = crypto.randomBytes(3).toString('hex');
        if (!ab.kind) ab.kind = 'passive';
        if (!ab.scope) ab.scope = 'self';
      }
    }
  }
  return db;
}

function save() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(getDb(), null, 2));
  // Solo se actualiza la copia .bak si el archivo actual es válido (así nunca se pisa una copia buena con una dañada)
  try { JSON.parse(fs.readFileSync(FILE, 'utf8')); fs.copyFileSync(FILE, BACKUP); } catch { /* sin archivo previo */ }
  fs.renameSync(tmp, FILE);
}

function commit(sheet) {
  sheet.updatedAt = Date.now();
  save();
}

function exportJson() {
  return JSON.stringify(getDb(), null, 2);
}

// ════════════════════════════════════════════════════════════
//  Búsqueda
// ════════════════════════════════════════════════════════════
function listSheets() {
  return Object.values(getDb().sheets).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

const findByName = (name) => listSheets().find((s) => norm(s.name) === norm(name)) || null;
const sheetsOwnedBy = (discordId) => listSheets().filter((s) => s.owner === discordId);

function resolve(query) {
  const q = norm(query);
  if (!q) return null;
  const all = listSheets();
  const exact = all.find((s) => norm(s.name) === q || s.id === q);
  if (exact) return exact;
  const partial = all.filter((s) => norm(s.name).includes(q));
  return partial.length === 1 ? partial[0] : null;
}

function mustResolve(query) {
  const s = resolve(query);
  if (!s) throw new StatsError(`No encuentro al personaje "${query}". Usa \`/stats listar\` para ver los que existen.`);
  return s;
}

// ════════════════════════════════════════════════════════════
//  Fórmulas derivadas
// ════════════════════════════════════════════════════════════
const equipped = (s) => s.items.filter((it) => it.equipped);
const atkFixed = (s) => s.weapon.atk + equipped(s).reduce((n, it) => n + (it.atk || 0), 0);
const defFixed = (s) => s.armor.def + equipped(s).reduce((n, it) => n + (it.def || 0), 0);
// % de aumento: pasivas propias siempre; activas mientras estén encendidas (propias o lanzadas por otro sobre este personaje)
const boostPct = (s, key) => {
  let n = 0;
  for (const owner of listSheets()) {
    for (const ab of owner.abilities || []) {
      if (!boostOn(ab)) continue;
      const to = ab.kind === 'active' && ab.boostTarget ? ab.boostTarget : owner.id;
      if (to === s.id) n += ab.boost[key] || 0;
    }
  }
  return n;
};
const atkTotal = (s) => Math.max(0, Math.ceil((s.atk + atkFixed(s)) * (1 + boostPct(s, 'atk') / 100)));
const defTotal = (s) => Math.max(0, Math.ceil((s.def + defFixed(s)) * (1 + boostPct(s, 'def') / 100)));
const atkBonus = (s) => atkTotal(s) - s.atk; // lo que se muestra entre paréntesis en AT
const defBonus = (s) => defTotal(s) - s.def;
const equippedName = (s, slot) => equipped(s).find((it) => it.slot === slot)?.name || (slot === 'weapon' ? s.weapon.name : slot === 'armor' ? s.armor.name : '') || '---';
const damageOut = (s) => ROUNDERS[RULES.ATK_ROUND](atkTotal(s) / RULES.ATK_DIVISOR);
const reduction = (s) => ROUNDERS[RULES.DEF_ROUND](defTotal(s) / RULES.DEF_DIVISOR);
const expToNext = (s) => (s.lv >= RULES.MAX_LV ? null : Math.max(0, EXP_TABLE[s.lv] - s.exp));

// ════════════════════════════════════════════════════════════
//  Crear / editar / borrar
// ════════════════════════════════════════════════════════════
function createSheet(input) {
  const d = RULES.DEFAULTS;
  const name = cleanText(input.name, 32, 'El nombre');
  if (findByName(name)) throw new StatsError(`Ya existe un personaje llamado "${name}".`);
  const lv = int(input.lv ?? d.lv, 'LV', 1, RULES.MAX_LV);
  const maxHp = int(input.maxHp ?? d.maxHp, 'HP', 1, MAX_STAT);
  const sheet = {
    id: crypto.randomBytes(4).toString('hex'),
    name,
    owner: input.owner || null,
    lv,
    hp: maxHp,
    maxHp,
    atk: int(input.atk ?? d.atk, 'ATK', 0, MAX_STAT),
    def: int(input.def ?? d.def, 'DEF', 0, MAX_STAT),
    exp: EXP_TABLE[lv - 1],
    gold: 0,
    kills: 0,
    phone: null,
    abilities: [],
    contacts: [],
    rc: 0,
    rp: {},
    attrs: {},
    soul: RULES.DEFAULT_SOUL,
    weapon: { ...RULES.DEFAULT_WEAPON },
    armor: { ...RULES.DEFAULT_ARMOR },
    items: [],
    image: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  getDb().sheets[sheet.id] = sheet;
  save();
  return sheet;
}

/** Los campos con null/undefined no se tocan. */
function updateSheet(sheet, p) {
  // Primero se valida todo y luego se aplica, para no dejar la hoja a medias si algo falla.
  const next = {};
  if (has(p.name)) {
    next.name = cleanText(p.name, 32, 'El nombre');
    const other = findByName(next.name);
    if (other && other.id !== sheet.id) throw new StatsError(`Ya existe un personaje llamado "${next.name}".`);
  }
  if (has(p.lv)) next.lv = int(p.lv, 'LV', 1, RULES.MAX_LV);
  if (has(p.maxHp)) next.maxHp = int(p.maxHp, 'HP máximo', 1, MAX_STAT);
  if (has(p.hp)) next.hp = int(p.hp, 'HP', 0, MAX_STAT);
  if (has(p.atk)) next.atk = int(p.atk, 'ATK', 0, MAX_STAT);
  if (has(p.def)) next.def = int(p.def, 'DEF', 0, MAX_STAT);
  if (has(p.exp)) next.exp = int(p.exp, 'EXP', 0, MAX_EXP);
  if (has(p.gold)) next.gold = int(p.gold, 'G', 0, RULES.MAX_GOLD);
  if (has(p.weaponName)) next.weaponName = cleanText(p.weaponName, 32, 'El nombre del arma');
  if (has(p.weaponAtk)) next.weaponAtk = int(p.weaponAtk, 'ATK del arma', -MAX_STAT, MAX_STAT);
  if (has(p.armorName)) next.armorName = cleanText(p.armorName, 32, 'El nombre de la armadura');
  if (has(p.armorDef)) next.armorDef = int(p.armorDef, 'DEF de la armadura', -MAX_STAT, MAX_STAT);
  if (has(p.image)) {
    const url = String(p.image).trim();
    if (['-', 'quitar'].includes(url.toLowerCase())) next.image = null;
    else if (/^https?:\/\/\S+$/i.test(url) && url.length <= 512) next.image = url;
    else throw new StatsError('La imagen debe ser un enlace http(s) válido, o escribe `quitar` para borrarla.');
  }

  if (has(next.name)) sheet.name = next.name;
  if (has(p.owner)) sheet.owner = p.owner;
  if (has(next.lv)) {
    sheet.lv = next.lv;
    // Si cambias el LV a mano y no indicas EXP, la EXP pasa al inicio de ese LV para que NEXT tenga sentido.
    if (!has(next.exp)) sheet.exp = EXP_TABLE[next.lv - 1];
  }
  if (has(next.exp)) sheet.exp = next.exp;
  if (has(next.maxHp)) sheet.maxHp = next.maxHp;
  if (has(next.hp)) sheet.hp = next.hp;
  sheet.hp = Math.min(sheet.hp, sheet.maxHp); // el HP nunca supera al máximo
  if (has(next.atk)) sheet.atk = next.atk;
  if (has(next.def)) sheet.def = next.def;
  if (has(next.gold)) sheet.gold = next.gold;
  if (has(next.weaponName)) sheet.weapon.name = next.weaponName;
  if (has(next.weaponAtk)) sheet.weapon.atk = next.weaponAtk;
  if (has(next.armorName)) sheet.armor.name = next.armorName;
  if (has(next.armorDef)) sheet.armor.def = next.armorDef;
  if (next.image !== undefined) sheet.image = next.image;
  commit(sheet);
  return sheet;
}

function deleteSheet(sheet) {
  delete getDb().sheets[sheet.id];
  save();
}

// ════════════════════════════════════════════════════════════
//  HP: daño y curación
// ════════════════════════════════════════════════════════════
/** Calcula sin modificar nada (sirve para "solo calcular"). */
function calcDamage(sheet, rawInput, { ignoreDef = false } = {}) {
  const raw = int(rawInput, 'El daño', 0, MAX_EXP);
  const red = ignoreDef ? 0 : reduction(sheet);
  let dealt = raw - red;
  if (!ignoreDef && raw > 0) dealt = Math.max(RULES.MIN_DAMAGE, dealt);
  dealt = Math.max(0, dealt);
  const hpAfter = Math.max(0, sheet.hp - dealt);
  return { raw, reduction: red, ignoreDef, dealt, hpBefore: sheet.hp, hpAfter, down: hpAfter === 0 };
}

function applyDamage(sheet, raw, opts) {
  const r = calcDamage(sheet, raw, opts);
  sheet.hp = r.hpAfter;
  commit(sheet);
  return r;
}

function healInner(sheet, amount) {
  const hpBefore = sheet.hp;
  const want = has(amount) ? int(amount, 'La curación', 0, MAX_STAT) : sheet.maxHp; // sin cantidad = curación completa
  sheet.hp = Math.min(sheet.maxHp, sheet.hp + want);
  return { hpBefore, hpAfter: sheet.hp, healed: sheet.hp - hpBefore };
}

function heal(sheet, amount) {
  const r = healInner(sheet, amount);
  commit(sheet);
  return r;
}

// ════════════════════════════════════════════════════════════
//  EXP y G
// ════════════════════════════════════════════════════════════
function addExp(sheet, amount) {
  const n = int(amount, 'La EXP', 1, MAX_EXP);
  const before = sheet.exp;
  const lvBefore = sheet.lv;
  sheet.exp = Math.min(MAX_EXP, sheet.exp + n);
  while (sheet.lv < RULES.MAX_LV && sheet.exp >= EXP_TABLE[sheet.lv]) sheet.lv++;
  commit(sheet);
  return { before, after: sheet.exp, lvBefore, lv: sheet.lv, levelsGained: sheet.lv - lvBefore };
}

function addGold(sheet, delta) {
  const n = int(delta, 'La cantidad de G', -RULES.MAX_GOLD, RULES.MAX_GOLD);
  const before = sheet.gold;
  if (before + n < 0) throw new StatsError(`${sheet.name} solo tiene ${before} G.`);
  sheet.gold = Math.min(RULES.MAX_GOLD, before + n);
  commit(sheet);
  return { before, after: sheet.gold, delta: sheet.gold - before };
}

// ════════════════════════════════════════════════════════════
//  Inventario (8 espacios)
// ════════════════════════════════════════════════════════════
function findItemIndex(sheet, query) {
  const q = norm(query);
  let i = sheet.items.findIndex((it) => norm(it.name) === q);
  if (i >= 0) return i;
  if (/^\d+$/.test(q) && Number(q) >= 1 && Number(q) <= sheet.items.length) return Number(q) - 1;
  const partial = sheet.items.map((it, idx) => [it, idx]).filter(([it]) => norm(it.name).includes(q));
  if (partial.length >= 1 && q) return partial[0][1];
  throw new StatsError(`${sheet.name} no tiene ningún objeto llamado "${query}".`);
}

const sameStack = (a, b) => ['name', 'desc', 'heal', 'unlock', 'atk', 'def', 'slot'].every((k) => (a[k] ?? null) === (b[k] ?? null));
const qtyOf = (it) => it.qty || 1;

function addItem(sheet, name, healAmount, unlock, desc, extra = {}) {
  const item = {
    name: cleanText(name, 32, 'El nombre del objeto'),
    heal: int(healAmount ?? 0, 'La curación', 0, MAX_STAT),
    unlock: null,
    desc: has(desc) && String(desc).trim() ? cleanText(desc, 150, 'La descripción') : '',
    atk: has(extra.atk) ? int(extra.atk, 'El bono de ATK', -MAX_STAT, MAX_STAT) : 0,
    def: has(extra.def) ? int(extra.def, 'El bono de DEF', -MAX_STAT, MAX_STAT) : 0,
    slot: null,
    equipped: false,
    qty: has(extra.qty) ? int(extra.qty, 'La cantidad', 1, RULES.MAX_STACK) : 1,
  };
  if (extra.slot) {
    if (!RULES.SLOTS[extra.slot]) throw new StatsError('Ranura de equipo desconocida.');
    item.slot = extra.slot;
  } else if (item.atk || item.def) {
    item.slot = 'accessory';
  }
  if (unlock) {
    if (!RULES.UNLOCKS[unlock]) throw new StatsError('Desbloqueo desconocido.');
    item.unlock = unlock;
  }
  const twin = sheet.items.find((it) => sameStack(it, item));
  if (twin) {
    if (qtyOf(twin) + item.qty > RULES.MAX_STACK) throw new StatsError(`Una pila admite como máximo ${RULES.MAX_STACK}.`);
    twin.qty = qtyOf(twin) + item.qty;
    commit(sheet);
    return twin;
  }
  if (sheet.items.length >= RULES.MAX_ITEMS) {
    throw new StatsError(`El inventario de ${sheet.name} está lleno (${RULES.MAX_ITEMS}/${RULES.MAX_ITEMS}).`);
  }
  sheet.items.push(item);
  if (unlock === 'cell') ensurePhone(sheet);
  commit(sheet);
  return item;
}

function removeItem(sheet, query) {
  const [item] = sheet.items.splice(findItemIndex(sheet, query), 1);
  commit(sheet);
  return item;
}

function useItem(sheet, query) {
  const idx = findItemIndex(sheet, query);
  const item = sheet.items[idx];
  if (item.slot) throw new StatsError(`${item.name} se equipa desde el menú ITEM.`);
  if (item.unlock) throw new StatsError(`${item.name} no se puede gastar.`);
  const used = { ...item, qty: 1 };
  item.qty = qtyOf(item) - 1;
  if (item.qty <= 0) sheet.items.splice(idx, 1);
  const healing = used.heal > 0 ? healInner(sheet, used.heal) : null;
  commit(sheet);
  return { item: used, healing };
}

// ════════════════════════════════════════════════════════════
//  Presentación (texto estilo menú STATS de Undertale)
// ════════════════════════════════════════════════════════════
function renderSheetText(s) {
  const next = expToNext(s);
  const col = (left, right) => left.padEnd(16) + right;
  return [
    `"${s.name}"`,
    '',
    `LV  ${s.lv}`,
    `HP  ${s.hp} / ${s.maxHp}`,
    '',
    col(`AT  ${s.atk} (${atkBonus(s)})`, `EXP: ${s.exp}`),
    col(`DF  ${s.def} (${defBonus(s)})`, `NEXT: ${next === null ? '—' : next}`),
    '',
    `WEAPON: ${equippedName(s, 'weapon')}`,
    `ARMOR: ${equippedName(s, 'armor')}`,
    col(`GOLD: ${s.gold}`, `KILLS: ${s.kills ?? 0}`),
  ].join('\n');
}


// ════════════════════════════════════════════════════════════
//  Extras: equipo, pilas, habilidades, kills, alma, página 2, teléfono, contactos, loot
// ════════════════════════════════════════════════════════════
const getById = (id) => getDb().sheets[id] || null;
const hasCell = (s) => s.items.some((it) => it.unlock === 'cell');

/** Equipa o desequipa (alterna). Solo hay un objeto equipado por ranura. */
function equipItem(sheet, query) {
  const item = sheet.items[findItemIndex(sheet, query)];
  if (!item.slot) throw new StatsError(`${item.name} no se puede equipar.`);
  if (item.equipped) {
    item.equipped = false;
  } else {
    for (const it of sheet.items) if (it.slot === item.slot) it.equipped = false;
    item.equipped = true;
  }
  commit(sheet);
  return { item, equipped: item.equipped };
}

// ── Pilas: separar y dar ──
function takeFromStack(sheet, idx, qty) {
  const it = sheet.items[idx];
  const n = has(qty) ? int(qty, 'La cantidad', 1, qtyOf(it)) : qtyOf(it);
  const part = { ...it, qty: n, equipped: false };
  it.qty = qtyOf(it) - n;
  if (it.qty <= 0) sheet.items.splice(idx, 1);
  return part;
}

function mergeInto(sheet, part) {
  const twin = sheet.items.find((it) => sameStack(it, part));
  if (twin) {
    if (qtyOf(twin) + part.qty > RULES.MAX_STACK) throw new StatsError(`Una pila admite como máximo ${RULES.MAX_STACK}.`);
    twin.qty = qtyOf(twin) + part.qty;
    return twin;
  }
  if (sheet.items.length >= RULES.MAX_ITEMS) throw new StatsError(`El inventario de ${sheet.name} está lleno (${RULES.MAX_ITEMS}/${RULES.MAX_ITEMS}).`);
  sheet.items.push(part);
  if (part.unlock === 'cell') ensurePhone(sheet);
  return part;
}

/** Pasa `qty` unidades (todas si se omite) de un objeto a otro personaje. */
function giveItem(from, query, to, qty) {
  if (from.id === to.id) throw new StatsError('No puedes darte un objeto a ti mismo.');
  const idx = findItemIndex(from, query);
  const probe = { ...from.items[idx], qty: has(qty) ? int(qty, 'La cantidad', 1, qtyOf(from.items[idx])) : qtyOf(from.items[idx]), equipped: false };
  // se comprueba antes de quitar nada, para no perder el objeto si el otro no puede recibirlo
  const twin = to.items.find((it) => sameStack(it, probe));
  if (!twin && to.items.length >= RULES.MAX_ITEMS) throw new StatsError(`El inventario de ${to.name} está lleno (${RULES.MAX_ITEMS}/${RULES.MAX_ITEMS}).`);
  if (twin && qtyOf(twin) + probe.qty > RULES.MAX_STACK) throw new StatsError(`La pila de ${to.name} no admite tantas unidades.`);
  const part = takeFromStack(from, idx, probe.qty);
  mergeInto(to, part);
  commit(to);
  commit(from);
  return part;
}

// ── Stats creados por habilidades (número, barra o razón ÷/×) ──
function buildStat(input) {
  if (!input || !has(input.label) || !String(input.label).trim()) return null;
  const label = cleanText(input.label, 12, 'El nombre del stat');
  const type = input.type || 'number';
  if (!['number', 'bar', 'ratio'].includes(type)) throw new StatsError('Tipo de stat desconocido.');
  const stat = { label, type, value: int(input.value ?? 0, 'El valor', 0, MAX_STAT) };
  if (type === 'bar') {
    stat.max = int(input.max ?? 10, 'El máximo', 1, MAX_STAT);
    stat.value = Math.min(stat.value, stat.max);
  }
  if (type === 'ratio') {
    stat.op = input.op === 'mul' ? 'mul' : 'div';
    stat.factor = int(input.factor ?? 2, 'El factor', 1, 99);
  }
  return stat;
}

const statResult = (st) => (st.op === 'mul' ? st.value * st.factor : Math.ceil(st.value / st.factor));

function statText(st) {
  if (st.type === 'bar') {
    const filled = st.value <= 0 ? 0 : Math.max(1, Math.ceil((st.value / st.max) * 10));
    return `${st.label}: ${'■'.repeat(filled)}${'□'.repeat(10 - filled)} ${st.value}/${st.max}`;
  }
  if (st.type === 'ratio') return `${st.label}: ${st.value} ${st.op === 'mul' ? '×' : '÷'} ${st.factor} = ${statResult(st)}`;
  return `${st.label}: ${st.value}`;
}

// ── Habilidades: tipo, coste, efecto sobre un stat, alcance, cooldown, % de ATK/DEF, mensaje y sub-habilidades ──
const now = () => Date.now();
const cdLeftMs = (ab) => Math.max(0, (ab.cdUntil || 0) - now());
const cdLeftMin = (ab) => Math.ceil(cdLeftMs(ab) / 60000);
function boostOn(ab) {
  if (!ab || !ab.boost) return false;
  if (ab.kind !== 'active') return true; // las pasivas siempre aplican
  return !!ab.on && (!ab.onUntil || ab.onUntil > now());
}

/** Padres seguidos de sus sub-habilidades. */
function orderedAbilities(s) {
  const all = s.abilities || [];
  return all.filter((a) => !a.parent).flatMap((a) => [a, ...all.filter((b) => b.parent === a.id)]);
}
const parentOf = (s, ab) => (ab.parent ? (s.abilities || []).find((a) => a.id === ab.parent) || null : null);
const abilityPath = (s, ab) => (ab.parent ? `${parentOf(s, ab)?.name ?? '?'} > ${ab.name}` : ab.name);
const kindLabel = (ab) => (ab.kind === 'active' ? 'ACTIVA' : 'PASIVA');
const needsTarget = (ab) => (ab.scope || 'self') !== 'self' && ab.kind === 'active';

/** Mensaje al usar la habilidad ({personaje}, {habilidad} y {objetivo} se sustituyen). */
const abilityMessage = (sheet, ab, target) => String(ab.msg || RULES.DEFAULT_USE_MSG)
  .split('{personaje}').join(sheet.name)
  .split('{habilidad}').join(ab.name)
  .split('{objetivo}').join((target || sheet).name);

function findAbility(sheet, query) {
  const list = sheet.abilities || [];
  const raw = String(query ?? '').trim();
  const byId = list.find((a) => a.id === raw);
  if (byId) return byId;
  const parts = raw.split('>').map((p) => norm(p));
  const q = parts[parts.length - 1];
  const wantParent = parts.length > 1 ? parts[0] : null;
  const fits = (a) => !wantParent || norm(parentOf(sheet, a)?.name) === wantParent;
  const ab = list.find((a) => norm(a.name) === q && fits(a)) || list.find((a) => norm(a.name).includes(q) && fits(a));
  if (!ab || !q) throw new StatsError(`${sheet.name} no tiene la habilidad "${query}".`);
  return ab;
}

function resourceStat(sheet, res) {
  const r = norm(res);
  for (const ab of sheet.abilities || []) {
    if (ab.stat && ab.stat.type !== 'ratio' && norm(ab.stat.label) === r) return ab.stat;
  }
  return null;
}

function buildCost(sheet, res, amount) {
  if (!has(res) || !String(res).trim() || !has(amount)) return null;
  const n = int(amount, 'El coste', 0, MAX_STAT);
  if (n === 0) return null;
  const r = norm(res);
  if (r === 'hp') return { res: 'hp', amount: n };
  const st = resourceStat(sheet, res);
  if (!st) throw new StatsError(`No existe el stat "${res}" (usa "hp" o el nombre de un stat número/barra de otra habilidad).`);
  return { res: st.label, amount: n };
}

/** Efecto: suma (o resta, si es negativo) un stat de quien la reciba: "hp" o un stat especial (el que tenga ese nombre). */
function buildGain(res, amount) {
  if (!has(res) || !String(res).trim() || !has(amount)) return null;
  const n = int(amount, 'El efecto', -MAX_STAT, MAX_STAT);
  if (n === 0) return null;
  return { res: norm(res) === 'hp' ? 'hp' : cleanText(res, 12, 'El stat'), amount: n };
}

function buildBoost(input) {
  const atk = has(input?.atk) ? int(input.atk, 'El % de ATK', -100, 1000) : 0;
  const def = has(input?.def) ? int(input.def, 'El % de DEF', -100, 1000) : 0;
  if (!atk && !def) return null;
  return { atk, def, minutes: has(input?.minutes) ? int(input.minutes, 'La duración', 0, 100000) : 0 };
}

const buildScope = (v) => (RULES.SCOPES[v] ? v : 'self');

/** Línea de detalles (sin el tipo: ese va junto al nombre, p. ej. "TP | PASIVA"). */
function abilityMeta(ab) {
  const p = [];
  if (ab.cost) p.push(`COST ${ab.cost.amount} ${String(ab.cost.res).toUpperCase()}`);
  if (ab.gain) p.push(`GIVE ${ab.gain.amount > 0 ? '+' : ''}${ab.gain.amount} ${String(ab.gain.res).toUpperCase()}`);
  if (ab.cd) { const left = cdLeftMin(ab); p.push(`CD ${ab.cd}m${left ? ` (${left}m left)` : ''}`); }
  if (ab.boost) {
    const b = [];
    if (ab.boost.atk) b.push(`${ab.boost.atk > 0 ? '+' : ''}${ab.boost.atk}% AT`);
    if (ab.boost.def) b.push(`${ab.boost.def > 0 ? '+' : ''}${ab.boost.def}% DF`);
    p.push(b.join(' ') + (ab.kind === 'active' ? (boostOn(ab) ? ' ON' : ' OFF') : ''));
  }
  if (needsTarget(ab) && (ab.gain || ab.boost)) p.push(ab.scope === 'other' ? 'TARGET: OTHER' : 'TARGET: ANY');
  return p.join(' | ');
}

const cleanMsg = (v) => cleanText(v, 100, 'El mensaje');

function addAbility(sheet, input) {
  sheet.abilities = sheet.abilities || [];
  if (sheet.abilities.length >= RULES.MAX_ABILITIES) throw new StatsError(`${sheet.name} ya tiene ${RULES.MAX_ABILITIES} habilidades (con sub-habilidades).`);
  let parent = null;
  if (has(input.parent) && String(input.parent).trim()) {
    parent = findAbility(sheet, input.parent);
    if (parent.parent) throw new StatsError('Una sub-habilidad no puede tener sub-habilidades.');
  }
  const stat = buildStat(input.stat);
  const ab = {
    id: crypto.randomBytes(3).toString('hex'),
    name: cleanText(input.name, 32, 'El nombre de la habilidad'),
    desc: has(input.desc) && String(input.desc).trim() ? cleanText(input.desc, 150, 'La descripción') : '',
    msg: has(input.msg) && String(input.msg).trim() ? cleanMsg(input.msg) : '',
    kind: input.kind === 'active' ? 'active' : 'passive',
    scope: buildScope(input.scope),
    parent: parent ? parent.id : null,
    stat,
    cost: null, gain: buildGain(input.gainRes, input.gainAmount),
    cd: null, cdUntil: 0, boost: buildBoost(input.boost), on: false, onUntil: 0, boostTarget: null,
  };
  sheet.abilities.push(ab); // el stat propio ya cuenta como recurso para el coste
  if (has(input.costRes)) ab.cost = buildCost(sheet, input.costRes, input.costAmount);
  if (has(input.cdMin) && input.cdMin > 0) ab.cd = int(input.cdMin, 'El cooldown', 1, 100000);
  if ((ab.cost || ab.cd || ab.gain || ab.scope !== 'self') && ab.kind !== 'active') ab.kind = 'active';
  commit(sheet);
  return ab;
}

/** patch: { name, desc, msg, kind, scope, costRes, costAmount, gainRes, gainAmount, cdMin, boost:{atk,def,minutes} } (null/undefined = no tocar; 0 quita; "-" borra texto) */
function editAbility(sheet, query, patch) {
  const ab = findAbility(sheet, query);
  if (has(patch.name)) ab.name = cleanText(patch.name, 32, 'El nombre de la habilidad');
  if (has(patch.desc)) ab.desc = String(patch.desc).trim() === '-' ? '' : cleanText(patch.desc, 150, 'La descripción');
  if (has(patch.msg)) ab.msg = String(patch.msg).trim() === '-' ? '' : cleanMsg(patch.msg);
  if (has(patch.kind)) ab.kind = patch.kind === 'active' ? 'active' : 'passive';
  if (has(patch.scope)) ab.scope = buildScope(patch.scope);
  if (has(patch.costAmount) || has(patch.costRes)) {
    if (has(patch.costAmount) && int(patch.costAmount, 'El coste', 0, MAX_STAT) === 0) ab.cost = null;
    else ab.cost = buildCost(sheet, patch.costRes ?? ab.cost?.res, patch.costAmount ?? ab.cost?.amount);
  }
  if (has(patch.gainAmount) || has(patch.gainRes)) {
    if (has(patch.gainAmount) && int(patch.gainAmount, 'El efecto', -MAX_STAT, MAX_STAT) === 0) ab.gain = null;
    else ab.gain = buildGain(patch.gainRes ?? ab.gain?.res, patch.gainAmount ?? ab.gain?.amount);
  }
  if (has(patch.cdMin)) ab.cd = int(patch.cdMin, 'El cooldown', 0, 100000) || null;
  if (patch.boost && (has(patch.boost.atk) || has(patch.boost.def) || has(patch.boost.minutes))) {
    const cur = ab.boost || { atk: 0, def: 0, minutes: 0 };
    ab.boost = buildBoost({
      atk: has(patch.boost.atk) ? patch.boost.atk : cur.atk,
      def: has(patch.boost.def) ? patch.boost.def : cur.def,
      minutes: has(patch.boost.minutes) ? patch.boost.minutes : cur.minutes,
    });
    if (!ab.boost) { ab.on = false; ab.onUntil = 0; ab.boostTarget = null; }
  }
  if ((ab.cost || ab.cd || ab.gain || ab.scope !== 'self') && ab.kind !== 'active') ab.kind = 'active';
  commit(sheet);
  return ab;
}

function removeAbility(sheet, query) {
  const ab = findAbility(sheet, query);
  sheet.abilities = sheet.abilities.filter((a) => a.id !== ab.id && a.parent !== ab.id);
  commit(sheet);
  return ab;
}

function setAbilityStat(sheet, query, value, max) {
  const ab = findAbility(sheet, query);
  if (!ab.stat) throw new StatsError(`${ab.name} no tiene ningún stat.`);
  if (has(max)) {
    if (ab.stat.type !== 'bar') throw new StatsError('Solo las barras tienen máximo.');
    ab.stat.max = int(max, 'El máximo', 1, MAX_STAT);
  }
  ab.stat.value = int(value, 'El valor', 0, MAX_STAT);
  if (ab.stat.type === 'bar') ab.stat.value = Math.min(ab.stat.value, ab.stat.max);
  commit(sheet);
  return ab;
}

/**
 * Usa una habilidad activa. Orden: comprueba cooldown, alcance, coste y efecto (sin tocar nada);
 * después cobra el coste, aplica el efecto sobre el objetivo, enciende el % y arranca el cooldown.
 * `targetSheet` = a quién afecta (por defecto, quien la usa).
 */
function useAbility(sheet, query, targetSheet) {
  const ab = findAbility(sheet, query);
  if (ab.kind !== 'active') throw new StatsError(`${ab.name} es pasiva: no se usa.`);
  if (cdLeftMs(ab) > 0) throw new StatsError(`${ab.name} está en cooldown: faltan ${cdLeftMin(ab)} min.`);

  const scope = ab.scope || 'self';
  const target = targetSheet || sheet;
  if (scope === 'self' && target.id !== sheet.id) throw new StatsError(`${ab.name} solo se puede usar sobre quien la lanza.`);
  if (scope === 'other' && target.id === sheet.id) throw new StatsError(`${ab.name} se usa sobre otro personaje: indica el objetivo.`);

  let costStat = null;
  if (ab.cost) {
    if (ab.cost.res === 'hp') {
      if (sheet.hp <= ab.cost.amount) throw new StatsError(`${sheet.name} no tiene HP suficiente (${sheet.hp}) para pagar ${ab.cost.amount}.`);
    } else {
      costStat = resourceStat(sheet, ab.cost.res);
      if (!costStat) throw new StatsError(`Ya no existe el stat "${ab.cost.res}" que paga esta habilidad.`);
      if (costStat.value < ab.cost.amount) throw new StatsError(`${costStat.label} insuficiente: tienes ${costStat.value} y cuesta ${ab.cost.amount}.`);
    }
  }
  let gainStat = null;
  if (ab.gain && ab.gain.res !== 'hp') {
    gainStat = resourceStat(target, ab.gain.res);
    if (!gainStat) throw new StatsError(`${target.name} no tiene el stat "${ab.gain.res}".`);
  }

  let paid = null;
  if (ab.cost) {
    if (ab.cost.res === 'hp') sheet.hp -= ab.cost.amount;
    else costStat.value -= ab.cost.amount;
    paid = `−${ab.cost.amount} ${String(ab.cost.res).toUpperCase()}`;
  }
  let gained = null;
  if (ab.gain) {
    const n = ab.gain.amount;
    if (ab.gain.res === 'hp') target.hp = Math.max(0, Math.min(target.maxHp, target.hp + n));
    else gainStat.value = Math.max(0, Math.min(gainStat.type === 'bar' ? gainStat.max : MAX_STAT, gainStat.value + n));
    gained = `${n > 0 ? '+' : '−'}${Math.abs(n)} ${String(ab.gain.res).toUpperCase()}${target.id !== sheet.id ? ` a ${target.name}` : ''}`;
  }
  if (ab.cd) ab.cdUntil = now() + ab.cd * 60000;
  if (ab.boost) {
    ab.on = true;
    ab.onUntil = ab.boost.minutes ? now() + ab.boost.minutes * 60000 : 0;
    ab.boostTarget = target.id;
  }
  commit(sheet);
  if (target.id !== sheet.id) commit(target);
  return { ab, paid, gained, target };
}

function deactivateAbility(sheet, query) {
  const ab = findAbility(sheet, query);
  if (!ab.boost || ab.kind !== 'active') throw new StatsError(`${ab.name} no tiene un efecto que apagar.`);
  ab.on = false;
  ab.onUntil = 0;
  ab.boostTarget = null;
  commit(sheet);
  return ab;
}

function addKills(sheet, delta) {
  const n = int(delta, 'Las kills', -MAX_EXP, MAX_EXP);
  const before = sheet.kills ?? 0;
  sheet.kills = Math.max(0, before + n);
  commit(sheet);
  return { before, after: sheet.kills };
}

const soulOf = (s) => RULES.SOULS.find((x) => x.key === s?.soul) || RULES.SOULS.find((x) => x.key === RULES.DEFAULT_SOUL);

function setSoul(sheet, key) {
  const soul = RULES.SOULS.find((x) => x.key === key);
  if (!soul) throw new StatsError('Alma desconocida.');
  sheet.soul = soul.key;
  commit(sheet);
  return soul;
}

const rpOf = (s, key) => s.rp?.[key] ?? 0;
const rpTotal = (s) => RULES.ZONES.reduce((sum, z) => sum + rpOf(s, z.key), 0);
const attrOf = (s, key) => ({ v: s.attrs?.[key]?.v ?? 0, b: s.attrs?.[key]?.b ?? 0 });
const fmtBonus = (b) => `(${b >= 0 ? '+' : ''}${b})`;

function setRc(sheet, value) {
  sheet.rc = int(value, 'RC', 0, MAX_EXP);
  commit(sheet);
  return sheet.rc;
}

function addRp(sheet, zone, delta) {
  if (!RULES.ZONES.some((z) => z.key === zone)) throw new StatsError('Zona desconocida.');
  const n = int(delta, 'La cantidad de RP', -MAX_EXP, MAX_EXP);
  const before = rpOf(sheet, zone);
  sheet.rp = sheet.rp || {};
  sheet.rp[zone] = Math.max(0, before + n);
  commit(sheet);
  return { before, after: sheet.rp[zone], total: rpTotal(sheet) };
}

function setAttr(sheet, key, value, bonus) {
  if (!RULES.ATTRS.some((a) => a.key === key)) throw new StatsError('Atributo desconocido.');
  if (!has(value) && !has(bonus)) throw new StatsError('Indica el valor y/o el bono.');
  const cur = attrOf(sheet, key);
  if (has(value)) cur.v = int(value, 'El valor', -999, 999);
  if (has(bonus)) cur.b = int(bonus, 'El bono', -999, 999);
  sheet.attrs = sheet.attrs || {};
  sheet.attrs[key] = cur;
  commit(sheet);
  return cur;
}

function renderPage2Text(s) {
  const lines = [`RC: ${s.rc ?? 0}   RP: ${rpTotal(s)}`];
  for (const z of RULES.ZONES) lines.push(`-${z.label} ${rpOf(s, z.key)}`);
  lines.push('');
  for (let i = 0; i < RULES.ATTRS.length; i += 2) {
    lines.push(RULES.ATTRS.slice(i, i + 2).map((a) => {
      const t = attrOf(s, a.key);
      return `${a.label}: ${t.v} ${fmtBonus(t.b)}`.padEnd(16);
    }).join(''));
  }
  return lines.join('\n');
}

const digits = (v) => String(v ?? '').replace(/\D/g, '');
const findByPhone = (number) => {
  const n = digits(number);
  return n ? listSheets().find((s) => s.phone === n) || null : null;
};

function ensurePhone(sheet) {
  if (sheet.phone) return sheet.phone;
  let n;
  do { n = String(Math.floor(Math.random() * 10000)).padStart(4, '0'); } while (findByPhone(n));
  sheet.phone = n;
  commit(sheet);
  return n;
}

function ensureAllPhones() {
  for (const s of listSheets()) if (hasCell(s)) ensurePhone(s);
}

function setPhone(sheet, number) {
  const n = digits(number);
  if (!/^\d{3,8}$/.test(n)) throw new StatsError('El número debe tener entre 3 y 8 dígitos.');
  const other = findByPhone(n);
  if (other && other.id !== sheet.id) throw new StatsError(`Ese número ya lo tiene ${other.name}.`);
  sheet.phone = n;
  commit(sheet);
  return n;
}

function addContact(sheet, number, alias) {
  ensureAllPhones();
  const target = findByPhone(number);
  if (!target) throw new StatsError('Ese número no existe o está fuera de servicio.');
  if (target.id === sheet.id) throw new StatsError('Ese es tu propio número.');
  sheet.contacts = sheet.contacts || [];
  const name = has(alias) && String(alias).trim() ? cleanText(alias, 20, 'El nombre del contacto') : cleanText(target.name.slice(0, 20), 20, 'El nombre');
  const existing = sheet.contacts.find((c) => c.phone === target.phone);
  if (existing) existing.alias = name;
  else {
    if (sheet.contacts.length >= RULES.MAX_CONTACTS) throw new StatsError(`Máximo ${RULES.MAX_CONTACTS} contactos.`);
    sheet.contacts.push({ phone: target.phone, alias: name });
  }
  commit(sheet);
  return { phone: target.phone, alias: name };
}

function removeContact(sheet, query) {
  const q = norm(query);
  const list = sheet.contacts || [];
  let i = list.findIndex((c) => norm(c.alias) === q || c.phone === digits(query));
  if (i < 0) i = list.findIndex((c) => norm(c.alias).includes(q));
  if (i < 0 || !q) throw new StatsError(`No tienes ningún contacto "${query}".`);
  const [c] = list.splice(i, 1);
  commit(sheet);
  return c;
}

const listLoot = (channelId) => [...(getDb().loot[channelId] || [])];

/** Tira `qty` unidades (todas si se omite) al suelo del canal. */
function dropItem(sheet, query, channelId, qty) {
  const idx = findItemIndex(sheet, query);
  const loot = getDb().loot[channelId] || (getDb().loot[channelId] = []);
  if (loot.length >= RULES.MAX_LOOT) throw new StatsError(`Ya hay demasiados objetos en el suelo de este canal (${RULES.MAX_LOOT}).`);
  const part = takeFromStack(sheet, idx, qty);
  loot.push({ id: crypto.randomBytes(3).toString('hex'), item: part, from: sheet.name, at: Date.now() });
  commit(sheet);
  return part;
}

function pickLoot(sheet, channelId, lootId) {
  const loot = getDb().loot[channelId] || [];
  const idx = loot.findIndex((l) => l.id === lootId);
  if (idx < 0) throw new StatsError('Ese objeto ya no está en el suelo.');
  const entry = loot[idx];
  const twin = sheet.items.find((it) => sameStack(it, entry.item));
  if (!twin && sheet.items.length >= RULES.MAX_ITEMS) throw new StatsError(`El inventario de ${sheet.name} está lleno (${RULES.MAX_ITEMS}/${RULES.MAX_ITEMS}).`);
  mergeInto(sheet, { ...entry.item, equipped: false });
  loot.splice(idx, 1);
  if (!loot.length) delete getDb().loot[channelId];
  commit(sheet);
  return entry.item;
}

/** Barra de HP como en Undertale: amarillo = HP actual, rojo = HP perdido. */
function hpBar(hp, maxHp, len = 10) {
  let filled = hp <= 0 ? 0 : Math.ceil((hp / maxHp) * len);
  if (hp < maxHp) filled = Math.min(filled, len - 1); // nunca se ve llena si falta HP
  return '🟨'.repeat(filled) + '🟥'.repeat(len - filled);
}

module.exports = {
  RULES, EXP_TABLE, MAX_STAT, StatsError,
  listSheets, findByName, sheetsOwnedBy, resolve, mustResolve,
  atkTotal, defTotal, atkBonus, defBonus, equippedName, equipItem, giveItem, qtyOf, buildStat, statResult, statText, setAbilityStat,
  orderedAbilities, parentOf, abilityPath, findAbility, editAbility, useAbility, deactivateAbility, abilityMeta, abilityMessage, kindLabel, needsTarget, boostOn, cdLeftMin,
  damageOut, reduction, expToNext,
  createSheet, updateSheet, deleteSheet,
  calcDamage, applyDamage, heal,
  addExp, addGold,
  getById, hasCell, addKills, soulOf, setSoul, findByPhone, ensurePhone, ensureAllPhones, setPhone,
  rpOf, rpTotal, attrOf, fmtBonus, setRc, addRp, setAttr, renderPage2Text,
  addContact, removeContact, addAbility, removeAbility, listLoot, dropItem, pickLoot,
  addItem, removeItem, useItem,
  renderSheetText, hpBar, exportJson,
};
