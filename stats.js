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
  MAX_GOLD: 999999,
  DEFAULTS: { lv: 1, maxHp: 20, atk: 10, def: 10 },
  DEFAULT_WEAPON: { name: 'Stick', atk: 0 },
  DEFAULT_ARMOR: { name: 'Bandage', def: 0 },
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
  if (!db) db = load();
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
const atkTotal = (s) => Math.max(0, s.atk + s.weapon.atk);
const defTotal = (s) => Math.max(0, s.def + s.armor.def);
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

function addItem(sheet, name, healAmount) {
  if (sheet.items.length >= RULES.MAX_ITEMS) {
    throw new StatsError(`El inventario de ${sheet.name} está lleno (${RULES.MAX_ITEMS}/${RULES.MAX_ITEMS}).`);
  }
  const item = {
    name: cleanText(name, 32, 'El nombre del objeto'),
    heal: int(healAmount ?? 0, 'La curación', 0, MAX_STAT),
  };
  sheet.items.push(item);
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
  const [item] = sheet.items.splice(idx, 1);
  const healing = item.heal > 0 ? healInner(sheet, item.heal) : null;
  commit(sheet);
  return { item, healing };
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
    col(`AT  ${s.atk} (${s.weapon.atk})`, `EXP: ${s.exp}`),
    col(`DF  ${s.def} (${s.armor.def})`, `NEXT: ${next === null ? '—' : next}`),
    '',
    `WEAPON: ${s.weapon.name}`,
    `ARMOR: ${s.armor.name}`,
    col(`GOLD: ${s.gold}`, `KILLS: ${s.kills ?? 0}`),
  ].join('\n');
}

function addKills(sheet, delta) {
  const n = int(delta, 'Las kills', -MAX_EXP, MAX_EXP);
  const before = sheet.kills ?? 0;
  sheet.kills = Math.max(0, before + n);
  commit(sheet);
  return { before, after: sheet.kills };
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
  atkTotal, defTotal, damageOut, reduction, expToNext,
  createSheet, updateSheet, deleteSheet,
  calcDamage, applyDamage, heal,
  addExp, addGold, addKills,
  addItem, removeItem, useItem,
  renderSheetText, hpBar, exportJson,
};
