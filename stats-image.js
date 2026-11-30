'use strict';
const fs = require('fs');
const path = require('path');
const stats = require('./stats');

let lib = null;
try {
  lib = require('@napi-rs/canvas');
  console.log('[stats-image] canvas OK');
} catch (e) {
  console.error('[stats-image] canvas NO disponible:', e.message);
}

const FONT_FILE = path.join(__dirname, 'fonts', 'determination.ttf');
let FAMILY = 'DejaVu Sans Mono, monospace';
if (lib && fs.existsSync(FONT_FILE)) {
  try {
    lib.GlobalFonts.registerFromPath(FONT_FILE, 'Determination');
    FAMILY = 'Determination, monospace';
  } catch (e) {
    console.warn('[stats-image] No pude cargar la fuente:', e.message);
  }
}

const S = 3;
const available = () => !!lib;

// Cuántos stats de habilidad se muestran arriba, junto a AT y DF (en COMBAT, página 1). Máx. recomendado: 2.
const MAX_TOP_STATS = 1;
// Baja las barras de stat respecto al texto (unidades de juego; 1 unidad = 3 px). Súbelo si las ves altas, bájalo si las ves bajas.
const BAR_DY = 2;
// Sangría de la descripción de una habilidad (unidades de juego; 1 unidad = 3 px).
const DESC_INDENT = 10;

function box(ctx, x, y, w, h) {
  ctx.fillStyle = '#fff';
  ctx.fillRect(x * S, y * S, w * S, h * S);
  ctx.fillStyle = '#000';
  ctx.fillRect((x + 3) * S, (y + 3) * S, (w - 6) * S, (h - 6) * S);
}

function text(ctx, str, x, y, size = 12, color = '#fff') {
  ctx.fillStyle = color;
  ctx.font = `${size * S}px ${FAMILY}`;
  ctx.textBaseline = 'top';
  ctx.fillText(String(str), x * S, y * S);
}

function wrapLines(measure, raw, maxW, first = '', rest = '') {
  const lines = [];
  let cur = first;
  let empty = true;
  for (const word of String(raw).split(/\s+/).filter(Boolean)) {
    const sep = empty ? '' : ' ';
    if (measure.measureText(cur + sep + word).width <= maxW) { cur += sep + word; empty = false; continue; }
    if (!empty) { lines.push(cur); cur = rest; empty = true; }
    let w = word;
    while (measure.measureText(cur + w).width > maxW && w.length > 1) {
      let cut = w.length - 1;
      while (cut > 1 && measure.measureText(cur + w.slice(0, cut)).width > maxW) cut--;
      lines.push(cur + w.slice(0, cut));
      w = w.slice(cut);
      cur = rest;
    }
    cur += w;
    empty = false;
  }
  lines.push(cur);
  return lines;
}

const measureCtx = (size) => {
  const m = lib.createCanvas(10, 10).getContext('2d');
  m.font = `${size * S}px ${FAMILY}`;
  return m;
};

// ── Alma (corazón, corazón roto, mitad, estrella) ────────────
const HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
const STAR = ['...X...', '...X...', 'XXXXXXX', '.XXXXX.', '..XXX..', '.XX.XX.', '.X...X.'];
const HEART_DY = 2; // baja el alma respecto al texto (1 unidad = 3 px)

function soulCells(soul) {
  if (soul.shape === 'star') {
    const cells = [];
    STAR.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === 'X') cells.push({ c, r }); }));
    return cells;
  }
  const rows = soul.key === 'monstruo' ? [...HEART].reverse() : HEART; // monstruo: boca abajo
  let cells = [];
  rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === 'X') cells.push({ c, r }); }));
  if (soul.shape === 'broken') {
    const crack = [3, 3, 2, 3, 4, 4];
    cells = cells.filter(({ c, r }) => c !== crack[r]).map(({ c, r }) => ({ c: c > crack[r] ? c + 1 : c, r }));
  }
  return cells;
}

function heart(ctx, x, y, sheet) {
  const soul = stats.soulOf(sheet);
  const cells = soulCells(soul);
  const top = y + HEART_DY;
  if (soul.outline) {
    ctx.fillStyle = soul.outline;
    for (const { c, r } of cells) {
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        ctx.fillRect((x + c + dx) * S, (top + r + dy) * S, S, S);
      }
    }
  }
  for (const { c, r } of cells) {
    ctx.fillStyle = soul.shape === 'half' && c >= 4 ? soul.color2 : soul.color;
    ctx.fillRect((x + c) * S, (top + r) * S, S, S);
  }
}

// ── Columna izquierda ────────────────────────────────────────
const PAGE_INDEX = { item: 0, stat: 1, stat2: 1, calc: 2, cell: 3 };

/** Nombre del cuadro pequeño: máx. 10 letras por línea. 2+ palabras: la 1.ª y la 2.ª cortada. */
function nameLines(name) {
  const n = String(name).toUpperCase().trim();
  if (n.length <= 10) return [n];
  const words = n.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return [words[0].slice(0, 10), words.slice(1).join(' ').slice(0, 10)];
  return [n.slice(0, 10), n.slice(10, 20)];
}

function leftColumn(ctx, s, page, cell) {
  box(ctx, 4, 4, 88, 64);
  const lines = nameLines(s.name);
  if (lines.length === 1) {
    text(ctx, lines[0], 12, 10, 12);
    text(ctx, `LV ${s.lv}`, 12, 26, 9);
    text(ctx, `HP ${s.hp}/${s.maxHp}`, 12, 38, 9);
    text(ctx, `G  ${s.gold}`, 12, 50, 9);
  } else {
    text(ctx, lines[0], 12, 8, 10);
    text(ctx, lines[1], 12, 19, 10);
    text(ctx, `LV ${s.lv}`, 12, 31, 9);
    text(ctx, `HP ${s.hp}/${s.maxHp}`, 12, 41, 9);
    text(ctx, `G  ${s.gold}`, 12, 51, 9);
  }

  const entries = ['ITEM', 'STAT', 'COMBAT'];
  if (cell) entries.push('CELL');
  box(ctx, 4, 74, 88, 14 + entries.length * 16);
  entries.forEach((e, n) => text(ctx, e, 36, 82 + n * 16, 12));
  heart(ctx, 21, 84 + PAGE_INDEX[page] * 16, s);
}

// ── Páginas ──────────────────────────────────────────────────
function pageStat(ctx, s) {
  const next = stats.expToNext(s);
  box(ctx, 100, 4, 200, 192);
  text(ctx, `"${s.name}"`, 112, 14, 13);
  text(ctx, `LV ${s.lv}`, 112, 38, 13);
  text(ctx, `HP ${s.hp} / ${s.maxHp}`, 112, 54, 13);
  text(ctx, `AT ${s.atk} (${stats.atkBonus(s)})`, 112, 82, 12);
  text(ctx, `DF ${s.def} (${stats.defBonus(s)})`, 112, 98, 12);
  text(ctx, `EXP: ${s.exp}`, 204, 82, 12);
  text(ctx, `NEXT: ${next === null ? '-' : next}`, 204, 98, 12);
  text(ctx, `WEAPON: ${stats.equippedName(s, 'weapon')}`, 112, 128, 12);
  text(ctx, `ARMOR: ${stats.equippedName(s, 'armor')}`, 112, 144, 12);
  text(ctx, `GOLD: ${s.gold}`, 112, 168, 12);
  text(ctx, `KILLS: ${s.kills ?? 0}`, 204, 168, 12);
}

function pageStat2(ctx, s) {
  box(ctx, 100, 4, 200, 192);
  text(ctx, `RC: ${s.rc ?? 0}`, 112, 12, 13);
  text(ctx, `RP: ${stats.rpTotal(s)}`, 204, 12, 13);
  stats.RULES.ZONES.forEach((z, n) => {
    text(ctx, `-${z.label}`, 112, 36 + n * 14, 11);
    text(ctx, String(stats.rpOf(s, z.key)), 196, 36 + n * 14, 11);
  });
  stats.RULES.ATTRS.forEach((a, n) => {
    const t = stats.attrOf(s, a.key);
    const col = n % 2;
    const row = Math.floor(n / 2);
    text(ctx, `${a.label}: ${t.v} ${stats.fmtBonus(t.b)}`, 112 + col * 92, 114 + row * 16, 11);
  });
}

// COMBAT: stats de habilidad arriba (junto a AT y DF) y páginas de habilidades.
// Nunca se corta una habilidad: si no cabe, pasa entera a la página siguiente.
const CB = { x: 112, w: 176, firstCap: 96, nextCap: 134, rowH: 16 };

const topStatsOf = (s) => stats.orderedAbilities(s).filter((a) => a.stat).slice(0, MAX_TOP_STATS);

/** Encabezado de una habilidad: "* TP | PASIVA" (las sub-habilidades llevan "- "). */
const abilityHeader = (a) => `${a.parent ? '- ' : '* '}${a.name.slice(0, 18)} | ${stats.kindLabel(a)}`;

function layoutCombat(s) {
  const mDesc = measureCtx(9);
  const top = new Set(topStatsOf(s));
  const firstCap = CB.firstCap - CB.rowH * top.size;
  const blocks = stats.orderedAbilities(s).map((a) => {
    const indent = a.parent ? 8 : 0;
    const showStat = !!a.stat && !top.has(a);
    const maxW = (CB.w - DESC_INDENT - indent) * S;
    const meta = stats.abilityMeta(a);
    const metaLines = meta ? wrapLines(mDesc, meta, maxW).slice(0, 2) : [];
    const fixed = 12 + metaLines.length * 10 + (showStat ? 12 : 0) + 4;
    const maxDesc = Math.max(1, Math.floor((firstCap - fixed) / 10));
    const descLines = a.desc ? wrapLines(mDesc, a.desc, maxW).slice(0, Math.min(6, maxDesc)) : [];
    return { a, indent, metaLines, descLines, showStat, h: fixed + descLines.length * 10 };
  });
  const pages = [];
  let cur = [];
  let used = 0;
  for (const b of blocks) {
    const cap = pages.length === 0 ? firstCap : CB.nextCap;
    if (cur.length && used + b.h > cap) { pages.push(cur); cur = []; used = 0; }
    cur.push(b);
    used += b.h;
  }
  pages.push(cur);
  return pages;
}

const combatPageCount = (s) => (lib ? layoutCombat(s).length : 1);

function squares(ctx, st, x, y) {
  const filled = st.value <= 0 ? 0 : Math.max(1, Math.ceil((st.value / st.max) * 10));
  for (let k = 0; k < 10; k++) {
    const sx = x + k * 7;
    ctx.fillStyle = '#fff';
    ctx.fillRect(sx * S, y * S, 6 * S, 6 * S);
    if (k >= filled) {
      ctx.fillStyle = '#000';
      ctx.fillRect((sx + 1) * S, (y + 1) * S, 4 * S, 4 * S);
    }
  }
}

// Stat en el encabezado (tamaño 12, como AT y DF), con "* " delante.
function drawTopStat(ctx, st, y) {
  if (st.type === 'bar') {
    text(ctx, `* ${st.label}`, 112, y, 12);
    squares(ctx, st, 214, y + 3 + BAR_DY);
  } else if (st.type === 'ratio') {
    text(ctx, `* ${st.label}: ${st.value} ${st.op === 'mul' ? 'x' : '/'} ${st.factor} = ${stats.statResult(st)}`, 112, y, 11);
  } else {
    text(ctx, `* ${st.label}: ${st.value}`, 112, y, 12);
  }
}

// Stat dentro de una habilidad (los que no caben arriba).
function drawAbilityStat(ctx, st, x, y) {
  if (st.type === 'bar') {
    text(ctx, st.label, x, y, 10);
    squares(ctx, st, 214, y + 2 + BAR_DY);
  } else if (st.type === 'ratio') {
    text(ctx, `${st.label}: ${st.value} ${st.op === 'mul' ? 'x' : '/'} ${st.factor} = ${stats.statResult(st)}`, x, y, 10);
  } else {
    text(ctx, `${st.label}: ${st.value}`, x, y, 10);
  }
}

function pageCalc(ctx, s, sub) {
  const pages = layoutCombat(s);
  const idx = Math.max(0, Math.min(sub || 0, pages.length - 1));
  box(ctx, 100, 4, 200, 192);
  text(ctx, `"${s.name}"`, 112, 14, 13);
  let y;
  if (idx === 0) {
    text(ctx, `AT ${stats.atkTotal(s)} / ${stats.RULES.ATK_DIVISOR}`, 112, 40, 12);
    text(ctx, `DAMAGE: ${stats.damageOut(s)}`, 204, 40, 12);
    text(ctx, `DF ${stats.defTotal(s)} / ${stats.RULES.DEF_DIVISOR}`, 112, 56, 12);
    text(ctx, `REDUCE: -${stats.reduction(s)}`, 204, 56, 12);
    const tops = topStatsOf(s);
    tops.forEach((a, n) => drawTopStat(ctx, a.stat, 72 + n * CB.rowH));
    const shift = tops.length * CB.rowH;
    text(ctx, pages.length > 1 ? `SKILLS 1/${pages.length}` : 'SKILLS', 112, 76 + shift, 12);
    y = 92 + shift;
  } else {
    text(ctx, `SKILLS ${idx + 1}/${pages.length}`, 112, 38, 12);
    y = 54;
  }
  if (!pages[idx].length) text(ctx, '* ---', 112, y, 10);
  for (const b of pages[idx]) {
    const x = CB.x + b.indent;
    text(ctx, abilityHeader(b.a), x, y, 11);
    y += 12;
    for (const ln of b.metaLines) { text(ctx, ln, x + DESC_INDENT, y, 9); y += 10; }
    // La descripción entera lleva sangría (no solo la primera línea).
    for (const ln of b.descLines) { text(ctx, ln, x + DESC_INDENT, y, 9); y += 10; }
    if (b.showStat) { drawAbilityStat(ctx, b.a.stat, x + DESC_INDENT, y); y += 12; }
    y += 4;
  }
}

function pageItem(ctx, s, sel) {
  box(ctx, 100, 4, 200, 192);
  const items = s.items;
  if (!items.length) text(ctx, '(empty)', 128, 14, 12);
  items.forEach((it, n) => {
    const q = stats.qtyOf(it);
    text(ctx, `* ${it.name}${q > 1 ? ` x${q}` : ''}`.slice(0, 24), 128, 14 + n * 16, 12);
    if (it.equipped) text(ctx, 'E', 282, 15 + n * 16, 11);
    if (n === sel) heart(ctx, 111, 16 + n * 16, s);
  });
  ctx.fillStyle = '#fff';
  ctx.fillRect(108 * S, 146 * S, 184 * S, 1 * S);
  if (sel !== null && items[sel]) {
    const it = items[sel];
    const bits = [];
    if (it.desc) bits.push(it.desc);
    const eq = [];
    if (it.atk) eq.push(`AT ${it.atk > 0 ? '+' : ''}${it.atk}`);
    if (it.def) eq.push(`DF ${it.def > 0 ? '+' : ''}${it.def}`);
    if (it.slot) bits.push(`[${stats.RULES.SLOTS[it.slot]}${it.equipped ? ', equipped' : ''}] ${eq.join(' ')}`.trim());
    if (it.heal) bits.push(`Heals ${it.heal} HP.`);
    if (it.unlock) bits.push(`Unlocks ${stats.RULES.UNLOCKS[it.unlock]}.`);
    const lines = wrapLines(measureCtx(10), bits.join(' ') || '...', 176 * S).slice(0, 3);
    lines.forEach((ln, n) => text(ctx, ln, 112, 151 + n * 12, 10));
  } else if (items.length) {
    text(ctx, 'Select an item.', 112, 151, 10);
  }
}

function pageCell(ctx, s, status) {
  box(ctx, 100, 4, 200, 192);
  text(ctx, 'CELL', 112, 12, 13);
  text(ctx, `NO. ${s.phone ?? '----'}`, 204, 12, 12);
  const list = s.contacts || [];
  if (!list.length) text(ctx, '(no contacts)', 112, 44, 11);
  list.slice(0, 8).forEach((c, n) => {
    text(ctx, `* ${c.alias}`.slice(0, 20), 112, 40 + n * 15, 11);
    text(ctx, c.phone, 248, 40 + n * 15, 11);
  });
  if (status) text(ctx, status.slice(0, 30), 112, 176, 10);
}

/** opts: { page: 'stat'|'stat2'|'item'|'calc'|'cell', cell, sel, sub, status } */
function renderSheetImage(s, opts = {}) {
  if (!lib) throw new Error('@napi-rs/canvas no está instalado');
  const page = opts.page || 'stat';
  const W = 304, H = 200;
  const canvas = lib.createCanvas(W * S, H * S);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W * S, H * S);
  leftColumn(ctx, s, page, !!opts.cell);
  if (page === 'item') pageItem(ctx, s, Number.isInteger(opts.sel) ? opts.sel : null);
  else if (page === 'calc') pageCalc(ctx, s, opts.sub);
  else if (page === 'cell') pageCell(ctx, s, opts.status);
  else if (page === 'stat2') pageStat2(ctx, s);
  else pageStat(ctx, s);
  return canvas.toBuffer('image/png');
}

/** Cuadro de diálogo estilo Undertale ("* texto"). */
function renderTextbox(raw) {
  if (!lib) throw new Error('@napi-rs/canvas no está instalado');
  const W = 300, PAD = 14, LH = 18, SIZE = 13, MAX_LINES = 10;
  const lines = wrapLines(measureCtx(SIZE), raw, (W - PAD * 2) * S, '* ', '  ').slice(0, MAX_LINES);
  const H = PAD * 2 + lines.length * LH;
  const canvas = lib.createCanvas(W * S, H * S);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W * S, H * S);
  box(ctx, 0, 0, W, H);
  lines.forEach((ln, i) => text(ctx, ln, PAD, PAD + i * LH - 2, SIZE));
  return canvas.toBuffer('image/png');
}

module.exports = { available, renderSheetImage, renderTextbox, combatPageCount };
