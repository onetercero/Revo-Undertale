"use strict";
/**
 * stats.js — Núcleo de las hojas de personaje (sin dependencias de Discord).
 * Guarda todo en DATA_DIR/stats.json (por defecto ./data/stats.json).
 *
 * Incluye:
 *  - Habilidades: daño base o fijo, proyectiles (con tope), coste/suma unificados, Malfunction.
 *  - Stats especiales: las barras pueden subir su MÁXIMO con puntos de mejora.
 *  - Objetos: munición, categorías de arma ([Closed]/[Ranged]/[Heavy]) y objetos sin uso que no se consumen.
 *  - Catálogo de habilidades predefinidas + /darhabilidad.
 *  - Estados persistentes (Cansancio, Nocherniego, Somni-condena, Embriagado, Enfermo, Desangrado, Inconsciente, Malfunction).
 *  - Efectos de combate (En llamas, Congelamiento, Helado, Náuseas, Envenenamiento, Miedo, Parálisis).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');




// ════════════════════════════════════════════════════════════
//  REGLAS — todo lo que quieras ajustar está aquí
// ════════════════════════════════════════════════════════════
const RULES = {
  ATK_DIVISOR: 2,
  ATK_ROUND: 'ceil',
  DEF_DIVISOR: 3,
  DEF_ROUND: 'ceil',
  MIN_DAMAGE: 1,
  MAX_ITEMS: 8,
  MAX_LV: 20,
  MAX_LOOT: 25,
  MAX_ABILITIES: 20,
  MAX_CONTACTS: 20,
  MAX_STACK: 99,
  DEFAULT_USE_MSG: '{personaje} usó {habilidad}!',
  SCOPES: { self: 'Solo yo', any: 'Yo u otro', other: 'Solo otro' },
  SLOTS: { weapon: 'Arma', armor: 'Armadura', accessory: 'Accesorio' },
  UNLOCKS: { cell: 'CELL' },
  WEAPON_CATS: { closed: '[Closed]', ranged: '[Ranged]', heavy: '[Heavy]' },
  ITEM_KINDS: { normal: 'Objeto', ammo: 'Munición', weapon: 'Arma' },
  ZONES: [
    { key: 'ruins', label: 'Ruins' },
    { key: 'snowdin', label: 'Snowdin' },
    { key: 'waterfall', label: 'Waterfall' },
    { key: 'hotland', label: 'Hotland' },
    { key: 'newhome', label: 'New Home' },
  ],
  ATTRS: [
    { key: 'val', label: 'VAL' }, { key: 'per', label: 'PER' },
    { key: 'ref', label: 'REF' }, { key: 'int', label: 'INT' },
    { key: 'inv', label: 'INV' }, { key: 'esp', label: 'ESP' },
    { key: 'per2', label: 'PER' }, { key: 'hui', label: 'HUI' },
  ],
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
  DEFAULT_CORRUPTED_MAX: 5,
  ABILITY_KINDS: { act: 'ACTUAR', active: 'ACTIVA', passive: 'PASIVA' },
  UPGRADE_COSTS: {
    buffTurns: 3,
    cdReduce: 4,
    difficulty: 6,
    damage: 1,
    heal: 1,
    costReduce: 2,
    stat: 1,
    statMax: 1,
    projectiles: 2,
  },
  // ── Estados persistentes (en la hoja, dentro y fuera de combate) ──
  CONDITIONS: {
    cansancio: { label: 'Cansancio', atkPct: -30, defPct: -30, dodge: -4, per: -4, int: -4, str: -8, checkEvery: 2, checkDc: 10 },
    nocherniego: { label: 'Nocherniego', dodge: -12, per: -12, int: -12, str: -12, cdMult: 2, checkEvery: 3, checkDc: 10 },
    somni_condena: { label: 'Somni-condena', atkPct: -80, defPct: -80, checkEvery: 3, checkDc: 10 },
    embriagado: { label: 'Embriagado', dodge: -3, int: -3, dialogo: -3 },
    enfermo: { label: 'Enfermo', atkPct: -60, defPct: -60, checkEvery: 2, checkDc: 10 },
    desangrado: { label: 'Desangrado', hpPctPerMove: 1 },
    inconsciente: { label: 'Inconsciente' },
    malfunction: { label: 'Malfunction', defPct: -50 },
  },
  // ── Efectos de combate (por turno, dentro de la batalla) ──
  COMBAT_EFFECTS: {
    en_llamas: { label: 'En llamas', dmgPerTurn: 10, turns: 3 },
    congelamiento: { label: 'Congelamiento', turns: 3, dmgReduce: 10 },
    helado: { label: 'Helado', turns: 4, dodge: -2 },
    nauseas: { label: 'Náuseas', turns: 4 },
    envenenamiento: { label: 'Envenenamiento', dmgPerTurn: 5 },
    miedo: { label: 'Miedo', turns: 2, atkPct: -50 },
    paralisis: { label: 'Parálisis', turns: 1 },
  },
  MALFUNCTION_TURNS: 3, // Turnos que dura Malfunction tras abusar de una habilidad
};




const MAX_STAT = 99999;
const MAX_EXP = 999999;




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
//  Almacenamiento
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
    db.fights = db.fights || {};
    for (const sh of Object.values(db.sheets)) {
      if (sh.weapon && sh.weapon.name === 'Stick' && !sh.weapon.atk) sh.weapon.name = '';
      if (sh.armor && sh.armor.name === 'Bandage' && !sh.armor.def) sh.armor.name = '';
      sh.conditions = sh.conditions || {};
      for (const it of sh.items || []) {
        if (!it.qty) it.qty = 1;
        if (!it.kind) it.kind = 'normal';
        if (!it.cat) it.cat = null;
        if (!it.ammoFor) it.ammoFor = null;
      }




      if (!Number.isInteger(sh.corrupted)) sh.corrupted = 0;
      if (!Number.isInteger(sh.corruptedMax)) sh.corruptedMax = RULES.DEFAULT_CORRUPTED_MAX;




      for (const ab of sh.abilities || []) {
        if (!ab.id) ab.id = crypto.randomBytes(3).toString('hex');
        if (!['act', 'active', 'passive'].includes(ab.kind)) ab.kind = 'passive';
        if (!ab.scope) ab.scope = 'self';
        if (!Number.isInteger(ab.xp)) ab.xp = 0;
        if (!Number.isInteger(ab.level)) ab.level = 0;
        if (!Number.isInteger(ab.points)) ab.points = 0;
        if (!ab.upgrades) ab.upgrades = {};
        if (!Number.isInteger(ab.cdLeft)) ab.cdLeft = 0;
        if (!Number.isInteger(ab.boostTurnsLeft)) ab.boostTurnsLeft = 0;
        if (!Number.isInteger(ab.damage)) ab.damage = 0;
        if (!ab.damageType) ab.damageType = 'base';
        if (!Number.isInteger(ab.projectiles)) ab.projectiles = 0;
        if (!Number.isInteger(ab.maxProjectiles)) ab.maxProjectiles = 0;
        ab.costPerProjectile = !!ab.costPerProjectile;
        ab.malfunction = !!ab.malfunction;
        if (!Number.isInteger(ab.usesStreak)) ab.usesStreak = 0;
        if (ab.boost && !has(ab.boost.turns)) ab.boost.turns = 0;
        if (ab.on && !ab.boostTurnsLeft && ab.boost) ab.on = false;
      }
      if (!sh.style) sh.style = 'undertale';
      if (!sh.state) sh.state = 'overworld';
    }
  }
  return db;
}




function save() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(getDb(), null, 2));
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




const boostPct = (s, key) => {
  let n = 0;
  for (const owner of listSheets()) {
    for (const ab of owner.abilities || []) {
      if (!boostOn(ab)) continue;
      const to = ab.kind !== 'passive' && ab.boostTarget ? ab.boostTarget : owner.id;
      if (to === s.id) n += ab.boost[key] || 0;
    }
  }
  return n;
};




// Porcentaje total por estados persistentes (Cansancio, Enfermo, Malfunction, etc.)
const conditionPct = (s, key) => {
  let n = 0;
  for (const k of Object.keys(s.conditions || {})) {
    const def = RULES.CONDITIONS[k];
    if (def && def[key]) n += def[key];
  }
  return n;
};




const atkTotal = (s) => Math.max(0, Math.ceil((s.atk + atkFixed(s)) * (1 + (boostPct(s, 'atk') + conditionPct(s, 'atk')) / 100)));
const defTotal = (s) => Math.max(0, Math.ceil((s.def + defFixed(s)) * (1 + (boostPct(s, 'def') + conditionPct(s, 'def')) / 100)));
const atkBonus = (s) => atkTotal(s) - s.atk;
const defBonus = (s) => defTotal(s) - s.def;
const equippedName = (s, slot) => equipped(s).find((it) => it.slot === slot)?.name || (slot === 'weapon' ? s.weapon.name : slot === 'armor' ? s.armor.name : '') || '---';
const damageOut = (s) => ROUNDERS[RULES.ATK_ROUND](atkTotal(s) / RULES.ATK_DIVISOR);
const reduction = (s) => ROUNDERS[RULES.DEF_ROUND](defTotal(s) / RULES.DEF_DIVISOR);
const expToNext = (s) => (s.lv >= RULES.MAX_LV ? null : Math.max(0, EXP_TABLE[s.lv] - s.exp));




// ════════════════════════════════════════════════════════════
//  Bonos de atributos y dados
// ════════════════════════════════════════════════════════════
const ATTR_THRESHOLDS = {
  val: 6, per: 5, ref: 8, int: 5,
  inv: 5, esp: 6, per2: 6, hui: 6,
};




function conditionAdjust(sheet) {
  const out = { dodge: 0, per: 0, int: 0, str: 0, dialogo: 0, cdMult: 1 };
  for (const k of Object.keys(sheet.conditions || {})) {
    const def = RULES.CONDITIONS[k];
    if (!def) continue;
    out.dodge += def.dodge || 0;
    out.per += def.per || 0;
    out.int += def.int || 0;
    out.str += def.str || 0;
    out.dialogo += def.dialogo || 0;
    if (def.cdMult) out.cdMult = Math.max(out.cdMult, def.cdMult);
  }
  return out;
}




function attrBonus(sheet, key) {
  const attr = attrOf(sheet, key);
  const threshold = ATTR_THRESHOLDS[key] || 6;
  if (!attr.v || attr.v <= 0) return 0;
  let bonus = Math.ceil(attr.v / threshold);
  const cond = conditionAdjust(sheet);
  if (key === 'ref' || key === 'hui') bonus += cond.dodge;
  if (key === 'per' || key === 'per2') bonus += cond.per;
  if (key === 'int') bonus += cond.int;
  if (key === 'val') bonus += cond.str;
  return bonus;
}




function rollD20() {
  return 1 + Math.floor(Math.random() * 20);
}




function dodgeRoll(sheet) {
  return rollD20() + attrBonus(sheet, 'ref');
}




function attackDifficulty(attacker) {
  return 10 + attrBonus(attacker, 'per');
}




function chaseRoll(sheet, key) {
  return rollD20() + attrBonus(sheet, key);
}




// ════════════════════════════════════════════════════════════
//  Estados persistentes
// ════════════════════════════════════════════════════════════
function addCondition(sheet, key, turns = 0) {
  const def = RULES.CONDITIONS[key];
  if (!def) throw new StatsError('Estado desconocido.');
  sheet.conditions = sheet.conditions || {};
  const cur = sheet.conditions[key] || { turns: 0 };
  if (turns > 0) cur.turns = Math.max(cur.turns || 0, turns);
  sheet.conditions[key] = cur;
  commit(sheet);
  return cur;
}




function removeCondition(sheet, key) {
  if (!sheet.conditions || !sheet.conditions[key]) return false;
  delete sheet.conditions[key];
  commit(sheet);
  return true;
}




function hasCondition(sheet, key) {
  return !!(sheet.conditions && sheet.conditions[key]);
}




function tickConditions(sheet) {
  if (!sheet.conditions) return;
  for (const k of Object.keys(sheet.conditions)) {
    const c = sheet.conditions[k];
    if ((c.turns || 0) > 0) {
      c.turns--;
      if (c.turns <= 0) delete sheet.conditions[k];
    }
  }
  commit(sheet);
}




function conditionsText(sheet) {
  const keys = Object.keys(sheet.conditions || {});
  if (!keys.length) return '* Sin estados persistentes.';
  return keys.map((k) => {
    const def = RULES.CONDITIONS[k];
    const c = sheet.conditions[k];
    const dur = (c.turns || 0) > 0 ? ` (${c.turns}T)` : '';
    return `* ${def ? def.label : k}${dur}`;
  }).join('\n');
}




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
    style: 'undertale',
    state: 'overworld',
    corrupted: 0,
    corruptedMax: RULES.DEFAULT_CORRUPTED_MAX,
    weapon: { ...RULES.DEFAULT_WEAPON },
    armor: { ...RULES.DEFAULT_ARMOR },
    items: [],
    conditions: {},
    image: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  getDb().sheets[sheet.id] = sheet;
  save();
  return sheet;
}




function updateSheet(sheet, p) {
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
  if (has(p.corruptedMax)) next.corruptedMax = int(p.corruptedMax, 'Corrupted máximo', 1, MAX_STAT);
  if (has(p.corrupted)) next.corrupted = int(p.corrupted, 'Corrupted', 0, MAX_STAT);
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
    if (!has(next.exp)) sheet.exp = EXP_TABLE[next.lv - 1];
  }
  if (has(next.exp)) sheet.exp = next.exp;
  if (has(next.maxHp)) sheet.maxHp = next.maxHp;
  if (has(next.hp)) sheet.hp = next.hp;
  sheet.hp = Math.min(sheet.hp, sheet.maxHp);
  if (has(next.atk)) sheet.atk = next.atk;
  if (has(next.def)) sheet.def = next.def;
  if (has(next.gold)) sheet.gold = next.gold;
  if (has(next.corruptedMax)) sheet.corruptedMax = next.corruptedMax;
  if (has(next.corrupted)) sheet.corrupted = next.corrupted;
  sheet.corrupted = Math.min(sheet.corrupted, sheet.corruptedMax);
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
//  HP
// ════════════════════════════════════════════════════════════
function calcDamage(sheet, rawInput, opts = {}) {
  const ignoreDef = typeof opts === 'boolean' ? opts : !!opts.ignoreDef;
  const extra = (typeof opts === 'object' && opts !== null) ? Math.max(0, opts.extraReduction | 0) : 0;
  const raw = int(rawInput, 'El daño', 0, MAX_EXP);
  const red = ignoreDef ? 0 : reduction(sheet) + extra;
  let dealt = raw - red;
  if (!ignoreDef && raw > 0) dealt = Math.max(RULES.MIN_DAMAGE, dealt);
  dealt = Math.max(0, dealt);
  const hpAfter = Math.max(0, sheet.hp - dealt);
  return { raw, reduction: red, ignoreDef, dealt, hpBefore: sheet.hp, hpAfter, down: hpAfter === 0 };
}




function applyDamage(sheet, raw, opts = {}) {
  const r = calcDamage(sheet, raw, opts);
  sheet.hp = r.hpAfter;
  commit(sheet);
  return r;
}




function healInner(sheet, amount) {
  const hpBefore = sheet.hp;
  const want = has(amount) ? int(amount, 'La curación', 0, MAX_STAT) : sheet.maxHp;
  sheet.hp = Math.min(sheet.maxHp, sheet.hp + want);
  return { hpBefore, hpAfter: sheet.hp, healed: sheet.hp - hpBefore };
}




function heal(sheet, amount) {
  // Envenenamiento bloquea curaciones.
  if (hasCondition(sheet, 'envenenamiento')) {
    throw new StatsError(`${sheet.name} está envenenado: las curaciones no funcionan.`);
  }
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
//  Inventario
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




const sameStack = (a, b) => ['name', 'desc', 'heal', 'unlock', 'atk', 'def', 'slot', 'kind', 'cat', 'ammoFor']
  .every((k) => (a[k] ?? null) === (b[k] ?? null));
const qtyOf = (it) => it.qty || 1;




function addItem(sheet, name, healAmount, unlock, desc, extra = {}) {
  const kind = ['normal', 'ammo', 'weapon'].includes(extra.kind) ? extra.kind : 'normal';
  const item = {
    name: cleanText(name, 32, 'El nombre del objeto'),
    kind,
    cat: null,
    ammoFor: null,
    heal: int(healAmount ?? 0, 'La curación', 0, MAX_STAT),
    unlock: null,
    desc: has(desc) && String(desc).trim() ? cleanText(desc, 150, 'La descripción') : '',
    atk: has(extra.atk) ? int(extra.atk, 'El bono de ATK', -MAX_STAT, MAX_STAT) : 0,
    def: has(extra.def) ? int(extra.def, 'El bono de DEF', -MAX_STAT, MAX_STAT) : 0,
    slot: null,
    equipped: false,
    qty: has(extra.qty) ? int(extra.qty, 'La cantidad', 1, RULES.MAX_STACK) : 1,
  };
  if (kind === 'weapon' && extra.cat) {
    if (!RULES.WEAPON_CATS[extra.cat]) throw new StatsError('Categoría de arma desconocida.');
    item.cat = extra.cat;
  }
  if (kind === 'weapon' && has(extra.ammoFor) && String(extra.ammoFor).trim()) {
    item.ammoFor = cleanText(extra.ammoFor, 32, 'La munición requerida');
  }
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
  if (item.kind === 'ammo') throw new StatsError(`${item.name} es munición: se gasta al disparar un arma.`);
  if (item.slot) throw new StatsError(`${item.name} se equipa desde el menú ITEM.`);
  if (item.unlock) throw new StatsError(`${item.name} no se puede gastar.`);
  // Objetos sin uso (sin curación, sin stats, sin desbloqueo) NO se consumen.
  if (!(item.heal > 0) && !item.atk && !item.def) {
    return { item: { ...item, qty: qtyOf(item) }, healing: null, consumed: false };
  }
  // Náuseas bloquea objetos curativos.
  if (item.heal > 0 && hasCondition(sheet, 'nauseas')) {
    throw new StatsError(`${sheet.name} tiene náuseas: no puede consumir objetos curativos.`);
  }
  const used = { ...item, qty: 1 };
  item.qty = qtyOf(item) - 1;
  if (item.qty <= 0) sheet.items.splice(idx, 1);
  const healing = used.heal > 0 ? healInner(sheet, used.heal) : null;
  commit(sheet);
  return { item: used, healing, consumed: true };
}




// ── Munición ──
function findAmmo(sheet, name) {
  const q = norm(name);
  return sheet.items.find((it) => it.kind === 'ammo' && norm(it.name) === q) || null;
}




function consumeAmmo(sheet, name, qty = 1) {
  const it = findAmmo(sheet, name);
  if (!it) throw new StatsError(`* No hay munición (${name}).`);
  if (qtyOf(it) < qty) throw new StatsError(`* No hay munición suficiente (${name}): tienes ${qtyOf(it)} y necesitas ${qty}.`);
  it.qty = qtyOf(it) - qty;
  if (it.qty <= 0) sheet.items.splice(sheet.items.indexOf(it), 1);
  commit(sheet);
  return it;
}




function addAmmo(sheet, name, qty = 1) {
  const it = sheet.items.find((x) => x.kind === 'ammo' && norm(x.name) === norm(name));
  if (it) {
    if (qtyOf(it) + qty > RULES.MAX_STACK) throw new StatsError(`La pila de ${name} no admite tantas unidades.`);
    it.qty = qtyOf(it) + qty;
    commit(sheet);
    return it;
  }
  if (sheet.items.length >= RULES.MAX_ITEMS) throw new StatsError(`El inventario de ${sheet.name} está lleno (${RULES.MAX_ITEMS}/${RULES.MAX_ITEMS}).`);
  const item = { name: cleanText(name, 32, 'La munición'), kind: 'ammo', cat: null, ammoFor: null, heal: 0, unlock: null, desc: '', atk: 0, def: 0, slot: null, equipped: false, qty: int(qty, 'La cantidad', 1, RULES.MAX_STACK) };
  sheet.items.push(item);
  commit(sheet);
  return item;
}




// ════════════════════════════════════════════════════════════
//  Presentación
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
//  Extras
// ════════════════════════════════════════════════════════════
const getById = (id) => getDb().sheets[id] || null;
const hasCell = (s) => s.items.some((it) => it.unlock === 'cell');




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
    if (qtyOf(twin) + part.qty > RULES.MAX_STACK) throw new StatsError(`La pila de ${sheet.name} no admite tantas unidades.`);
    twin.qty = qtyOf(twin) + part.qty;
    return twin;
  }
  if (sheet.items.length >= RULES.MAX_ITEMS) throw new StatsError(`El inventario de ${sheet.name} está lleno (${RULES.MAX_ITEMS}/${RULES.MAX_ITEMS}).`);
  sheet.items.push(part);
  if (part.unlock === 'cell') ensurePhone(sheet);
  return part;
}




function giveItem(from, query, to, qty) {
  if (from.id === to.id) throw new StatsError('No puedes darte un objeto a ti mismo.');
  const idx = findItemIndex(from, query);
  const probe = { ...from.items[idx], qty: has(qty) ? int(qty, 'La cantidad', 1, qtyOf(from.items[idx])) : qtyOf(from.items[idx]), equipped: false };
  const twin = to.items.find((it) => sameStack(it, probe));
  if (!twin && to.items.length >= RULES.MAX_ITEMS) throw new StatsError(`El inventario de ${to.name} está lleno (${RULES.MAX_ITEMS}/${RULES.MAX_ITEMS}).`);
  if (twin && qtyOf(twin) + probe.qty > RULES.MAX_STACK) throw new StatsError(`La pila de ${to.name} no admite tantas unidades.`);
  const part = takeFromStack(from, idx, probe.qty);
  mergeInto(to, part);
  commit(to);
  commit(from);
  return part;
}




// ── Stats de habilidades ──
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




// ── Habilidades (cooldown y buffs en TURNOS) ──
const now = () => Date.now();
const cdLeftTurns = (ab) => Math.max(0, ab.cdLeft || 0);
const cdLeftMin = (ab) => cdLeftTurns(ab);




function boostOn(ab) {
  if (!ab || !ab.boost) return false;
  if (ab.kind === 'passive') return true;
  return !!ab.on && (ab.boostTurnsLeft || 0) > 0;
}




function orderedAbilities(s) {
  const all = s.abilities || [];
  return all.filter((a) => !a.parent).flatMap((a) => [a, ...all.filter((b) => b.parent === a.id)]);
}




const parentOf = (s, ab) => (ab.parent ? (s.abilities || []).find((a) => a.id === ab.parent) || null : null);
const abilityPath = (s, ab) => (ab.parent ? `${parentOf(s, ab)?.name ?? '?'} > ${ab.name}` : ab.name);
const kindLabel = (ab) => RULES.ABILITY_KINDS[ab.kind] || 'PASIVA';
const needsTarget = (ab) => ab.kind !== 'passive' && (ab.scope || 'self') !== 'self';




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




// ── Coste/suma unificados: "+3 MANA" suma, "-2 MANA" cuesta ──
function parseResource(str) {
  const m = /^([+-])\s*(\d+)\s+(.+)$/.exec(String(str ?? '').trim());
  if (!m) throw new StatsError('Formato de recurso inválido. Usa por ejemplo `+3 MANA` o `-2 MANA`.');
  const sign = m[1] === '-' ? -1 : 1;
  const amount = int(m[2], 'La cantidad', 1, MAX_STAT);
  const res = cleanText(m[3], 12, 'El stat');
  return { sign, amount, res };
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




function buildGain(res, amount) {
  if (!has(res) || !String(res).trim() || !has(amount)) return null;
  const n = int(amount, 'El efecto', -MAX_STAT, MAX_STAT);
  if (n === 0) return null;
  return { res: norm(res) === 'hp' ? 'hp' : cleanText(res, 12, 'El stat'), amount: n };
}




function applyResource(sheet, str) {
  const p = parseResource(str);
  if (p.sign > 0) return { gain: buildGain(p.res, p.amount), cost: null };
  return { gain: null, cost: buildCost(sheet, p.res, p.amount) };
}




function buildBoost(input) {
  const atk = has(input?.atk) ? int(input.atk, 'El % de ATK', -100, 1000) : 0;
  const def = has(input?.def) ? int(input.def, 'El % de DEF', -100, 1000) : 0;
  if (!atk && !def) return null;
  return { atk, def, turns: has(input?.turns) ? int(input.turns, 'La duración', 0, 100000) : 0 };
}




const buildScope = (v) => (RULES.SCOPES[v] ? v : 'self');




function xpNeed(ab) {
  return 10 * (2 ** (ab.level || 0));
}




function abilityMeta(ab) {
  const p = [];
  const up = ab.upgrades || {};




  if (ab.cost) {
    const amount = Math.max(0, ab.cost.amount - (up.costReduce || 0));
    p.push(`COST ${amount} ${String(ab.cost.res).toUpperCase()}${ab.costPerProjectile ? ' /PROY' : ''}`);
  }
  if (ab.gain) {
    const amount = ab.gain.amount + (ab.gain.res === 'hp' ? (up.heal || 0) : 0);
    p.push(`GIVE ${amount > 0 ? '+' : ''}${amount} ${String(ab.gain.res).toUpperCase()}`);
  }
  if (ab.cd) {
    const turns = Math.max(0, ab.cd - (up.cdReduce || 0));
    const left = cdLeftTurns(ab);
    p.push(`CD ${turns}T${left ? ` (${left}T left)` : ''}`);
  }
  if (ab.boost) {
    const b = [];
    const turns = (ab.boost.turns || 0) + (up.buffTurns || 0);
    if (ab.boost.atk) b.push(`${ab.boost.atk > 0 ? '+' : ''}${ab.boost.atk}% AT`);
    if (ab.boost.def) b.push(`${ab.boost.def > 0 ? '+' : ''}${ab.boost.def}% DF`);
    if (turns && ab.kind !== 'passive') b.push(`${turns}T`);
    p.push(b.join(' ') + (ab.kind !== 'passive' ? (boostOn(ab) ? ' ON' : ' OFF') : ''));
  }
  if (needsTarget(ab) && (ab.gain || ab.boost)) p.push(ab.scope === 'other' ? 'TARGET: OTHER' : 'TARGET: ANY');
  if (ab.kind === 'active') {
    if (ab.damageType === 'fixed') p.push(`DMG FIX ${ab.damage || 0}`);
    else {
      const extra = (up.damage || 0) + (ab.damage || 0);
      p.push(extra ? `DMG +${extra}` : 'DMG BASE');
    }
  }
  if (ab.projectiles > 0) p.push(`PROJ ${ab.projectiles}/${ab.maxProjectiles || ab.projectiles}`);
  if (ab.malfunction) p.push('MALFUNCTION x3');
  if (ab.kind !== 'passive') p.push(`XP ${ab.xp || 0}/${xpNeed(ab)}${ab.pending ? ' (LISTA)' : ''}`);
  if (ab.points) p.push(`PTS ${ab.points}`);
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
  const kind = ['act', 'active', 'passive'].includes(input.kind) ? input.kind : 'passive';
  const damageType = input.damageType === 'fixed' ? 'fixed' : 'base';
  const ab = {
    id: crypto.randomBytes(3).toString('hex'),
    name: cleanText(input.name, 32, 'El nombre de la habilidad'),
    desc: has(input.desc) && String(input.desc).trim() ? cleanText(input.desc, 150, 'La descripción') : '',
    msg: has(input.msg) && String(input.msg).trim() ? cleanMsg(input.msg) : '',
    kind,
    scope: buildScope(input.scope),
    parent: parent ? parent.id : null,
    stat,
    cost: null,
    gain: buildGain(input.gainRes, input.gainAmount),
    cd: null,
    cdLeft: 0,
    boost: buildBoost(input.boost),
    on: false,
    boostTurnsLeft: 0,
    boostTarget: null,
    damageType,
    damage: has(input.damage) ? int(input.damage, 'El daño', 0, MAX_STAT) : 0,
    projectiles: has(input.projectiles) ? int(input.projectiles, 'Los proyectiles', 0, 99) : 0,
    maxProjectiles: has(input.maxProjectiles) ? int(input.maxProjectiles, 'El máximo de proyectiles', 0, 99) : 0,
    costPerProjectile: !!input.costPerProjectile,
    malfunction: !!input.malfunction,
    usesStreak: 0,
    xp: 0,
    level: 0,
    points: 0,
    pending: false,
    upgrades: {},
  };
  if (ab.projectiles > 0 && ab.maxProjectiles < ab.projectiles) ab.maxProjectiles = ab.projectiles;




  sheet.abilities.push(ab);




  if (has(input.resource) && String(input.resource).trim()) {
    const r = applyResource(sheet, input.resource);
    if (r.cost) ab.cost = r.cost;
    if (r.gain) ab.gain = r.gain;
  }




  if (has(input.costRes)) {
    ab.cost = buildCost(sheet, input.costRes, input.costAmount);
  }




  if (has(input.cdTurns) && input.cdTurns > 0) {
    ab.cd = int(input.cdTurns, 'El cooldown', 1, 100000);
  }




  commit(sheet);
  return ab;
}




function editAbility(sheet, query, patch) {
  const ab = findAbility(sheet, query);
  if (has(patch.name)) ab.name = cleanText(patch.name, 32, 'El nombre de la habilidad');
  if (has(patch.desc)) ab.desc = String(patch.desc).trim() === '-' ? '' : cleanText(patch.desc, 150, 'La descripción');
  if (has(patch.msg)) ab.msg = String(patch.msg).trim() === '-' ? '' : cleanMsg(patch.msg);
  if (has(patch.kind)) {
    if (!['act', 'active', 'passive'].includes(patch.kind)) throw new StatsError('Tipo de habilidad desconocido.');
    ab.kind = patch.kind;
  }
  if (has(patch.scope)) ab.scope = buildScope(patch.scope);
  if (has(patch.damageType)) ab.damageType = patch.damageType === 'fixed' ? 'fixed' : 'base';
  if (has(patch.damage)) ab.damage = int(patch.damage, 'El daño', 0, MAX_STAT);
  if (has(patch.projectiles)) {
    ab.projectiles = int(patch.projectiles, 'Los proyectiles', 0, 99);
    if (ab.projectiles > ab.maxProjectiles) ab.maxProjectiles = ab.projectiles;
  }
  if (has(patch.maxProjectiles)) {
    ab.maxProjectiles = int(patch.maxProjectiles, 'El máximo de proyectiles', 0, 99);
    if (ab.projectiles > ab.maxProjectiles) ab.projectiles = ab.maxProjectiles;
  }
  ab.costPerProjectile = has(patch.costPerProjectile) ? !!patch.costPerProjectile : ab.costPerProjectile;
  ab.malfunction = has(patch.malfunction) ? !!patch.malfunction : ab.malfunction;
  if (has(patch.resource) && String(patch.resource).trim()) {
    const r = applyResource(sheet, patch.resource);
    if (r.cost) ab.cost = r.cost;
    if (r.gain) ab.gain = r.gain;
  }
  if (has(patch.costAmount) || has(patch.costRes)) {
    if (has(patch.costAmount) && int(patch.costAmount, 'El coste', 0, MAX_STAT) === 0) ab.cost = null;
    else ab.cost = buildCost(sheet, patch.costRes ?? ab.cost?.res, patch.costAmount ?? ab.cost?.amount);
  }
  if (has(patch.gainAmount) || has(patch.gainRes)) {
    if (has(patch.gainAmount) && int(patch.gainAmount, 'El efecto', -MAX_STAT, MAX_STAT) === 0) ab.gain = null;
    else ab.gain = buildGain(patch.gainRes ?? ab.gain?.res, patch.gainAmount ?? ab.gain?.amount);
  }
  if (has(patch.cdTurns)) {
    const turns = int(patch.cdTurns, 'El cooldown', 0, 100000);
    ab.cd = turns > 0 ? turns : null;
    ab.cdLeft = 0;
  }
  if (patch.boost && (has(patch.boost.atk) || has(patch.boost.def) || has(patch.boost.turns))) {
    const cur = ab.boost || { atk: 0, def: 0, turns: 0 };
    ab.boost = buildBoost({
      atk: has(patch.boost.atk) ? patch.boost.atk : cur.atk,
      def: has(patch.boost.def) ? patch.boost.def : cur.def,
      turns: has(patch.boost.turns) ? patch.boost.turns : cur.turns,
    });
    if (!ab.boost) { ab.on = false; ab.boostTurnsLeft = 0; ab.boostTarget = null; }
  }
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




function useAbility(sheet, query, targetSheet) {
  const ab = findAbility(sheet, query);
  if (ab.kind === 'passive') throw new StatsError(`${ab.name} es pasiva: no se usa manualmente.`);
  const cond = conditionAdjust(sheet);
  const cdBase = ab.cd ? Math.max(0, ab.cd - ((ab.upgrades || {}).costReduce || 0)) : 0;
  const cdEff = Math.ceil(cdBase * (cond.cdMult || 1));
  if (cdLeftTurns(ab) > 0) throw new StatsError(`${ab.name} está en cooldown: faltan ${cdLeftTurns(ab)} turno(s).`);




  const scope = ab.scope || 'self';
  const target = targetSheet || sheet;
  if (scope === 'self' && target.id !== sheet.id) throw new StatsError(`${ab.name} solo se puede usar sobre quien la lanza.`);
  if (scope === 'other' && target.id === sheet.id) throw new StatsError(`${ab.name} se usa sobre otro personaje: indica el objetivo.`);




  const up = ab.upgrades || {};
  const costAmount = ab.cost ? Math.max(0, ab.cost.amount - (up.costReduce || 0)) : 0;
  const projectiles = Math.max(1, ab.projectiles || 1);
  const totalCost = ab.costPerProjectile ? costAmount * projectiles : costAmount;




  let costStat = null;
  if (ab.cost) {
    if (ab.cost.res === 'hp') {
      if (sheet.hp <= totalCost) throw new StatsError(`${sheet.name} no tiene HP suficiente (${sheet.hp}) para pagar ${totalCost}.`);
    } else {
      costStat = resourceStat(sheet, ab.cost.res);
      if (!costStat) throw new StatsError(`Ya no existe el stat "${ab.cost.res}" que paga esta habilidad.`);
      if (costStat.value < totalCost) throw new StatsError(`${costStat.label} insuficiente: tienes ${costStat.value} y cuesta ${totalCost}.`);
    }
  }
  let gainStat = null;
  if (ab.gain && ab.gain.res !== 'hp') {
    gainStat = resourceStat(target, ab.gain.res);
    if (!gainStat) throw new StatsError(`${target.name} no tiene el stat "${ab.gain.res}".`);
  }




  let paid = null;
  if (ab.cost) {
    if (ab.cost.res === 'hp') sheet.hp -= totalCost;
    else costStat.value -= totalCost;
    paid = `−${totalCost} ${String(ab.cost.res).toUpperCase()}${ab.costPerProjectile ? ` (${projectiles} proyectiles)` : ''}`;
  }
  let gained = null;
  if (ab.gain) {
    const n = ab.gain.amount + (ab.gain.res === 'hp' ? (up.heal || 0) : 0);
    if (ab.gain.res === 'hp') target.hp = Math.max(0, Math.min(target.maxHp, target.hp + n));
    else gainStat.value = Math.max(0, Math.min(gainStat.type === 'bar' ? gainStat.max : MAX_STAT, gainStat.value + n));
    gained = `${n > 0 ? '+' : '−'}${Math.abs(n)} ${String(ab.gain.res).toUpperCase()}${target.id !== sheet.id ? ` a ${target.name}` : ''}`;
  }
  if (ab.cd) ab.cdLeft = Math.max(0, cdEff - (up.cdReduce || 0));
  if (ab.boost) {
    ab.on = true;
    ab.boostTurnsLeft = (ab.boost.turns || 0) + (up.buffTurns || 0);
    ab.boostTarget = target.id;
  }
  // Malfunction: 3 usos seguidos sin descanso → DEF -50%.
  let malfunctioned = false;
  if (ab.malfunction) {
    ab.usesStreak = (ab.usesStreak || 0) + 1;
    if (ab.usesStreak >= 3) {
      addCondition(sheet, 'malfunction', RULES.MALFUNCTION_TURNS);
      ab.usesStreak = 0;
      malfunctioned = true;
    }
  }
  commit(sheet);
  if (target.id !== sheet.id) commit(target);
  return { ab, paid, gained, target, projectiles, malfunctioned };
}




function deactivateAbility(sheet, query) {
  const ab = findAbility(sheet, query);
  if (!ab.boost || ab.kind === 'passive') throw new StatsError(`${ab.name} no tiene un efecto que apagar.`);
  ab.on = false;
  ab.boostTurnsLeft = 0;
  ab.boostTarget = null;
  commit(sheet);
  return ab;
}




// ── XP y mejoras de habilidades ──
function addAbilityXp(sheet, query, amount, channelId) {
  const ab = findAbility(sheet, query);
  if (ab.kind === 'passive') throw new StatsError(`${ab.name} es pasiva y no recibe XP.`);
  const n = int(amount, 'La XP', 1, MAX_EXP);
  const need = xpNeed(ab);
  ab.xp = Math.min(need, (ab.xp || 0) + n);
  const leveled = ab.xp >= need && !ab.pending;
  if (ab.xp >= need) ab.pending = true;
  commit(sheet);
  return { ab, leveled, channelId };
}




function acceptAbilityLevel(sheet, query) {
  const ab = findAbility(sheet, query);
  if (!ab.pending) throw new StatsError(`${ab.name} no tiene una mejora pendiente.`);
  ab.pending = false;
  ab.xp = 0;
  ab.level = (ab.level || 0) + 1;
  ab.points = (ab.points || 0) + 6;
  commit(sheet);
  return ab;
}




function upgradeAbility(sheet, query, targetQuery, key, amount = 1) {
  const ab = findAbility(sheet, query);
  const target = targetQuery ? findAbility(sheet, targetQuery) : ab;
  if (target.id !== ab.id && target.parent !== ab.id) {
    throw new StatsError('Solo puedes mejorar la habilidad principal o una de sus sub-habilidades.');
  }
  const cost = RULES.UPGRADE_COSTS[key];
  if (!cost) throw new StatsError('Mejora desconocida.');
  const n = int(amount, 'La cantidad', 1, 100);
  const total = cost * n;
  if ((ab.points || 0) < total) throw new StatsError(`${ab.name} solo tiene ${ab.points || 0} punto(s); esta mejora cuesta ${total}.`);
  ab.points -= total;
  target.upgrades = target.upgrades || {};
  target.upgrades[key] = (target.upgrades[key] || 0) + n;
  if (key === 'stat' && target.stat) target.stat.value = Math.min(target.stat.type === 'bar' ? target.stat.max : MAX_STAT, target.stat.value + n);
  if (key === 'statMax' && target.stat) {
    if (target.stat.type !== 'bar') throw new StatsError('Solo las barras pueden subir su máximo.');
    target.stat.max = Math.min(MAX_STAT, target.stat.max + n);
  }
  if (key === 'projectiles') {
    if (!(target.maxProjectiles > 0)) throw new StatsError(`${target.name} no tiene proyectiles configurados.`);
    target.projectiles = Math.min(target.maxProjectiles, (target.projectiles || 0) + n);
  }
  commit(sheet);
  return { ab, target, spent: total };
}




// ── Catálogo de habilidades predefinidas ──
const ABILITY_CATALOG = {
  adrenalina: {
    name: 'Adrenaline Overdrive',
    kind: 'active',
    desc: 'Obliga a su cuerpo a segregar adrenalina: +ATK y dificultad para esquivar durante 3T. CD 5T. Malfunction al abusar.',
    damage: 5,
    boost: { atk: 20, def: 0, turns: 3 },
    cdTurns: 5,
    malfunction: true,
  },
  curar: {
    name: 'Curar',
    kind: 'active',
    desc: 'Recupera HP.',
    gainRes: 'hp',
    gainAmount: 10,
  },
  escudo: {
    name: 'Escudo',
    kind: 'active',
    desc: 'Aumenta la DEF durante 2T.',
    boost: { atk: 0, def: 33, turns: 2 },
  },
  bola_fuego: {
    name: 'Bola de fuego',
    kind: 'active',
    desc: 'Lanza una bola de fuego.',
    damageType: 'fixed',
    damage: 8,
    projectiles: 1,
    maxProjectiles: 3,
    costRes: 'MANA',
    costAmount: 2,
    costPerProjectile: true,
  },
};




function grantAbility(sheet, catalogKey) {
  const tpl = ABILITY_CATALOG[catalogKey];
  if (!tpl) throw new StatsError(`No existe la habilidad "${catalogKey}" en el catálogo.`);
  return addAbility(sheet, { ...tpl, name: tpl.name, parent: null });
}




// ── Corrupted ──
function addCorrupted(sheet, amount) {
  const n = int(amount, 'El Corrupted', -MAX_STAT, MAX_STAT);
  sheet.corrupted = Math.max(0, (sheet.corrupted || 0) + n);
  if (sheet.corrupted >= sheet.corruptedMax) {
    sheet.corrupted = sheet.corruptedMax;
    sheet.hp = 0;
  }
  commit(sheet);
  return sheet;
}




function reprogram(sheet) {
  sheet.corrupted = 0;
  commit(sheet);
  return sheet;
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
      return `${a.label}: ${t.v} ${fmtBonus(attrBonus(s, a.key))}`.padEnd(16);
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
  if (!target) throw new StatsError('Ese número existe o está fuera de servicio.');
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




// ── Barras de texto (sin emojis, compatibles con pixel art) ──
function hpBar(hp, maxHp, len = 10) {
  const filled = hp <= 0 ? 0 : Math.max(1, Math.min(len, Math.ceil((hp / maxHp) * len)));
  return `[${'■'.repeat(filled)}${'□'.repeat(len - filled)}]`;
}




function tpBar(tp, max = 100, len = 10) {
  const value = Math.max(0, Math.min(max, tp || 0));
  const filled = value <= 0 ? 0 : Math.max(1, Math.min(len, Math.ceil((value / max) * len)));
  const pct = Math.round((value / max) * 100);
  return `[${'■'.repeat(filled)}${'□'.repeat(len - filled)}] ${pct}%`;
}




// ════════════════════════════════════════════════════════════
//  Estilo y batallas
// ════════════════════════════════════════════════════════════
function setStyle(sheet, style) {
  if (!['undertale', 'deltarune'].includes(style)) throw new StatsError('Estilo desconocido.');
  sheet.style = style;
  commit(sheet);
  return sheet;
}




const getFight = (channelId) => getDb().fights[channelId] || null;
const saveFight = (fight) => { getDb().fights[fight.channelId] = fight; save(); };
const deleteFight = (channelId) => { delete getDb().fights[channelId]; save(); };




module.exports = {
  RULES, EXP_TABLE, MAX_STAT, StatsError, ABILITY_CATALOG,
  listSheets, findByName, sheetsOwnedBy, resolve, mustResolve,
  atkTotal, defTotal, atkBonus, defBonus, equippedName, equipItem, giveItem, qtyOf, buildStat, statResult, statText, setAbilityStat,
  orderedAbilities, parentOf, abilityPath, findAbility, editAbility, useAbility, deactivateAbility, abilityMeta, abilityMessage, kindLabel, needsTarget, boostOn, cdLeftMin, cdLeftTurns,
  damageOut, reduction, expToNext,
  createSheet, updateSheet, deleteSheet,
  calcDamage, applyDamage, heal,
  addExp, addGold,
  getById, hasCell, addKills, soulOf, setSoul, findByPhone, ensurePhone, ensureAllPhones, setPhone,
  rpOf, rpTotal, attrOf, fmtBonus, setRc, addRp, setAttr, renderPage2Text,
  addContact, removeContact, addAbility, removeAbility, listLoot, dropItem, pickLoot,
  addItem, removeItem, useItem, findAmmo, consumeAmmo, addAmmo,
  parseResource, applyResource, grantAbility,
  addCondition, removeCondition, hasCondition, tickConditions, conditionsText, conditionAdjust, conditionPct,
  renderSheetText, hpBar, tpBar, exportJson, setStyle, getFight, saveFight, deleteFight,
  attrBonus, rollD20, dodgeRoll, attackDifficulty, chaseRoll,
  commit, save,
  addAbilityXp, acceptAbilityLevel, upgradeAbility, xpNeed,
  addCorrupted, reprogram,
};
