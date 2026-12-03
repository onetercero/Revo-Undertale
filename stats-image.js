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
const MAX_TOP_STATS = 1;
const BAR_DY = 2;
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




function centerText(ctx, str, cx, y, size = 12, color = '#fff') {
  ctx.fillStyle = color;
  ctx.font = `${size * S}px ${FAMILY}`;
  ctx.textBaseline = 'top';
  const w = ctx.measureText(String(str)).width / S;
  ctx.fillText(String(str), Math.round((cx - w / 2) * S), y * S);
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




const HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
const STAR = ['...X...', '...X...', 'XXXXXXX', '.XXXXX.', '..XXX..', '.XX.XX.', '.X...X.'];
const HEART_DY = 2;




function soulCells(soul) {
  if (soul.shape === 'star') {
    const cells = [];
    STAR.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === 'X') cells.push({ c, r }); }));
    return cells;
  }
  const rows = soul.key === 'monstruo' ? [...HEART].reverse() : HEART;
  let cells = [];
  rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === 'X') cells.push({ c, r }); }));
  if (soul.shape === 'broken') {
    const crack = [3, 3, 2, 3, 4, 4];
    cells = cells.filter(({ c, r }) => c !== crack[r]).map(({ c, r }) => ({ c: c > crack[r] ? c + 1 : c, r }));
  }
  return cells;
}




function heart(ctx, x, y, sheet) {
  const soul = { ...stats.soulOf(sheet) };
  if (soul.key === 'monstruo' && !soul.outline) soul.outline = '#000000';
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




const PAGE_INDEX = { item: 0, stat: 1, stat2: 1, calc: 2, cell: 3, corrupt: 4 };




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
  entries.push('CORRUPT');
  box(ctx, 4, 74, 88, 14 + entries.length * 16);
  entries.forEach((e, n) => text(ctx, e, 36, 82 + n * 16, 12));
  heart(ctx, 21, 84 + PAGE_INDEX[page] * 16, s);




  const styleLabel = s.style === 'undertale' ? 'UNDERTALE' : s.style === 'deltarune' ? 'DELTARUNE' : 'N/T';
  box(ctx, 4, 174, 88, 22);
  text(ctx, styleLabel, 10, 179, 11);
}




// Convierte efectos de batalla + defensa + huida en una lista para STAT/STATUS.
function battleEffects(sheet, fight) {
  const list = [...(fight?.effects?.[sheet.id] || [])];
  const hasDef = list.some((e) => String(e.label || '').toUpperCase().includes('DEF'));
  if (sheet.defending && !hasDef) list.unshift({ label: 'DEF +33%', turns: 0 });
  const flee = fight?.escapeCooldowns?.[sheet.id] || 0;
  if (flee > 0) list.push({ label: `Huida: ${flee} turno(s)`, turns: 0 });
  return list.slice(0, 4);
}




function pageStat(ctx, s, fight = null) {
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


  const list = battleEffects(s, fight);
  if (list.length) {
    text(ctx, `GOLD: ${s.gold}`, 112, 160, 10);
    text(ctx, `KILLS: ${s.kills ?? 0}`, 204, 160, 10);
    text(ctx, 'EFECTOS', 112, 174, 10);
    list.forEach((e, n) => {
      const label = `${e.label}${e.turns ? ` (${e.turns})` : ''}`;
      text(ctx, `* ${label}`.slice(0, 30), 112, 184 + n * 8, 8);
    });
  } else {
    text(ctx, `GOLD: ${s.gold}`, 112, 168, 12);
    text(ctx, `KILLS: ${s.kills ?? 0}`, 204, 168, 12);
  }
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
    text(ctx, `${a.label}: ${t.v} ${stats.fmtBonus(stats.attrBonus(s, a.key))}`, 112 + col * 92, 114 + row * 16, 11);
  });
}




const CB = { x: 112, w: 176, firstCap: 96, nextCap: 134, rowH: 16 };
const topStatsOf = (s) => stats.orderedAbilities(s).filter((a) => a.stat).slice(0, MAX_TOP_STATS);
const abilityHeader = (a) => `${a.parent ? '- ' : '* '}${a.name.slice(0, 18)} | ${stats.kindLabel(a)}`;
const isDelta = (s) => (s.style || 'undertale') === 'deltarune';




function layoutCombat(s) {
  const mDesc = measureCtx(9);
  const top = new Set(topStatsOf(s));
  const firstCap = CB.firstCap - CB.rowH * top.size - 18;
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




function miniBar(ctx, x, y, value, max) {
  const filled = value <= 0 ? 0 : Math.max(1, Math.min(10, Math.ceil((value / max) * 10)));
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




// REDUCE real de un personaje: DEFEND solo aumenta la DEF base (Opción B),
// y se suman los demás bonos de DEF de efectos de batalla.
function effectiveReduction(f, sheet) {
  const effects = f?.effects?.[sheet.id] || [];

  const defendPct = effects
    .filter((e) => e.key === 'defend')
    .reduce((n, e) => n + (e.def || 0), 0);

  const otherDef = effects
    .filter((e) => e.key !== 'defend')
    .reduce((n, e) => n + (e.def || 0), 0);

  const defendBonus = defendPct
    ? Math.ceil((sheet.def || 0) * defendPct / 100)
    : 0;

  return Math.ceil(
    (stats.defTotal(sheet) + defendBonus) / stats.RULES.DEF_DIVISOR
  ) + otherDef;
}




// COMBAT de /stats ver: DAMAGE, REDUCE y TP para ambos estilos.
function pageCalc(ctx, s, sub, tp = 0, fight = null) {
  const pages = layoutCombat(s);
  const idx = Math.max(0, Math.min(sub || 0, pages.length - 1));
  box(ctx, 100, 4, 200, 192);
  text(ctx, `"${s.name}"`, 112, 14, 13);
  let y;
  if (idx === 0) {
    text(ctx, `AT ${stats.atkTotal(s)} / ${stats.RULES.ATK_DIVISOR}`, 112, 40, 12);
    text(ctx, `DAMAGE: ${stats.damageOut(s)}`, 204, 40, 12);
    text(ctx, `DF ${stats.defTotal(s)} / ${stats.RULES.DEF_DIVISOR}`, 112, 56, 12);
    text(ctx, `REDUCE: -${fight ? effectiveReduction(fight, s) : stats.reduction(s)}`, 204, 56, 12);
    const pct = Math.max(0, Math.min(100, tp || 0));
    text(ctx, `TP ${pct}%`, 112, 72, 11);
    miniBar(ctx, 170, 74, pct, 100);
    const tops = topStatsOf(s);
    tops.forEach((a, n) => drawTopStat(ctx, a.stat, 90 + n * CB.rowH));
    const shift = 18 + tops.length * CB.rowH;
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
    for (const ln of b.descLines) { text(ctx, ln, x + DESC_INDENT, y, 9); y += 10; }
    if (b.showStat) { drawAbilityStat(ctx, b.a.stat, x + DESC_INDENT, y); y += 12; }
    y += 4;
  }
}




function itemPageHeight(s, sel) {
  const items = s.items;
  const measure = measureCtx(10);
  let descLines = 1;
  let infoLines = 0;




  if (Number.isInteger(sel) && items[sel]) {
    const it = items[sel];
    descLines = it.desc ? wrapLines(measure, it.desc, 176 * S).length : 1;
    if (it.slot) infoLines++;
    if (it.heal) infoLines++;
    if (it.unlock) infoLines++;
  }




  const listHeight = 14 + Math.max(items.length, 1) * 16;
  const descHeight = 10 + descLines * 12;
  const gapHeight = 12;
  const infoHeight = infoLines * 12;
  const needed = Math.max(200, 10 + listHeight + descHeight + gapHeight + infoHeight + 14);
  return Math.min(needed, 420);
}




function pageItem(ctx, s, sel) {
  const H = itemPageHeight(s, sel);
  box(ctx, 100, 4, 200, H - 8);
  const items = s.items;
  if (!items.length) {
    text(ctx, '(empty)', 128, 14, 12);
    return;
  }
  items.forEach((it, n) => {
    const q = stats.qtyOf(it);
    text(ctx, `* ${it.name}${q > 1 ? ` x${q}` : ''}`.slice(0, 24), 128, 14 + n * 16, 12);
    if (it.equipped) text(ctx, 'E', 282, 15 + n * 16, 11);
    if (n === sel) heart(ctx, 111, 16 + n * 16, s);
  });




  const dividerY = 14 + items.length * 16 + 8;
  ctx.fillStyle = '#fff';
  ctx.fillRect(108 * S, dividerY * S, 184 * S, 1 * S);




  if (!Number.isInteger(sel) || !items[sel]) {
    text(ctx, 'Select an item.', 112, dividerY + 8, 10);
    return;
  }




  const it = items[sel];
  let y = dividerY + 12;
  const descLines = it.desc ? wrapLines(measureCtx(10), it.desc, 176 * S) : ['...'];
  descLines.forEach((ln) => {
    text(ctx, ln, 112, y, 10);
    y += 12;
  });
  y += 12;
  const eq = [];
  if (it.atk) eq.push(`AT ${it.atk > 0 ? '+' : ''}${it.atk}`);
  if (it.def) eq.push(`DF ${it.def > 0 ? '+' : ''}${it.def}`);
  if (it.slot) {
    text(ctx, `[${stats.RULES.SLOTS[it.slot]}${it.equipped ? ', EQUIPPED' : ''}] ${eq.join(' ')}`.trim(), 112, y, 10);
    y += 12;
  }
  if (it.heal) {
    text(ctx, `Heals ${it.heal} HP.`, 112, y, 10);
    y += 12;
  }
  if (it.unlock) {
    text(ctx, `Unlocks ${stats.RULES.UNLOCKS[it.unlock]}.`, 112, y, 10);
    y += 12;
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




function glitchRect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x * S, y * S, w * S, h * S);
}




function pageCorrupt(ctx, s, status) {
  box(ctx, 100, 4, 200, 192);
  const max = s.corruptedMax || stats.RULES.DEFAULT_CORRUPTED_MAX;
  const value = Math.min(s.corrupted || 0, max);
  const filled = value <= 0 ? 0 : Math.max(1, Math.ceil((value / max) * 10));
  text(ctx, 'CORRUPTED', 112, 20, 15);
  for (let k = 0; k < 10; k++) {
    const x = 118 + k * 13;
    ctx.fillStyle = '#fff';
    ctx.fillRect(x * S, 56 * S, 10 * S, 10 * S);
    if (k >= filled) {
      ctx.fillStyle = '#000';
      ctx.fillRect((x + 2) * S, 58 * S, 6 * S, 6 * S);
    }
  }
  text(ctx, `${value}/${max}`, 112, 78, 13);
  if (value >= max) {
    const colors = ['#ff0040', '#00ffff', '#ffff00', '#ff00ff', '#00ff40'];
    for (let i = 0; i < 26; i++) {
      const gx = 100 + Math.floor(Math.random() * 190);
      const gy = 4 + Math.floor(Math.random() * 184);
      const gw = 8 + Math.floor(Math.random() * 70);
      const gh = 1 + Math.floor(Math.random() * 3);
      glitchRect(ctx, gx, gy, gw, gh, colors[Math.floor(Math.random() * colors.length)]);
    }
    for (let i = 0; i < 5; i++) {
      const gy = 20 + Math.floor(Math.random() * 160);
      const offset = Math.floor(Math.random() * 8) - 4;
      glitchRect(ctx, 100 + offset, gy, 200, 2, '#ffffff');
    }
    text(ctx, 'CODE CORRUPTED', 116, 110, 13, '#ff4040');
    text(ctx, 'CHARACTER DOWN', 112, 130, 11, '#ff4040');
  } else if (status) {
    const lines = wrapLines(measureCtx(10), status, 176 * S).slice(0, 4);
    lines.forEach((ln, n) => text(ctx, ln, 112, 108 + n * 12, 10));
  }
}




function renderSheetImage(s, opts = {}) {
  if (!lib) throw new Error('@napi-rs/canvas no está instalado');
  const page = opts.page || 'stat';
  const W = 304;
  const H = page === 'item' ? itemPageHeight(s, Number.isInteger(opts.sel) ? opts.sel : null) : 200;
  const canvas = lib.createCanvas(W * S, H * S);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W * S, H * S);
  leftColumn(ctx, s, page, !!opts.cell);
  if (page === 'item') pageItem(ctx, s, Number.isInteger(opts.sel) ? opts.sel : null);
  else if (page === 'calc') pageCalc(ctx, s, opts.sub, opts.tp || 0, opts.fight || null);
  else if (page === 'cell') pageCell(ctx, s, opts.status);
  else if (page === 'corrupt') pageCorrupt(ctx, s, opts.status);
  else if (page === 'stat2') pageStat2(ctx, s);
  else pageStat(ctx, s, opts.fight || null);
  return canvas.toBuffer('image/png');
}




function renderTextbox(raw) {
  if (!lib) throw new Error('@napi-rs/canvas no está instalado');
  const W = 300, PAD = 14, LH = 18, SIZE = 13, MAX_LINES = 12;
  const measure = measureCtx(SIZE);
  const rawLines = String(raw).split('\n');
  const lines = [];
  for (const rawLine of rawLines) {
    const clean = String(rawLine).trim();
    if (!clean) { lines.push('*'); continue; }
    let line = clean;
    if (line.startsWith('**')) line = line.slice(1);
    if (!line.startsWith('*')) line = `* ${line}`;
    const wrapped = wrapLines(measure, line, (W - PAD * 2) * S, '', '');
    lines.push(...wrapped);
  }
  const shown = lines.slice(0, MAX_LINES);
  const H = PAD * 2 + shown.length * LH;
  const canvas = lib.createCanvas(W * S, H * S);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W * S, H * S);
  box(ctx, 0, 0, W, H);
  shown.forEach((line, i) => text(ctx, line, PAD, PAD + i * LH - 2, SIZE));
  return canvas.toBuffer('image/png');
}




// ── Undertale ────────────────────────────────────────────────
function battleButton(ctx, x, y, label, selected, sheet) {
  const w = 62, h = 18;
  ctx.fillStyle = selected ? '#ffff00' : '#ff7f27';
  ctx.fillRect(x * S, y * S, w * S, h * S);
  ctx.strokeStyle = selected ? '#ffffff' : '#000000';
  ctx.lineWidth = 2 * S;
  ctx.strokeRect(x * S, y * S, w * S, h * S);
  if (selected && sheet) heart(ctx, x + 3, y + 4, sheet);
  ctx.fillStyle = '#000';
  ctx.font = `${10 * S}px ${FAMILY}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, (selected && sheet ? x + 14 : x + 6) * S, (y + 9) * S);
  ctx.textBaseline = 'top';
}




function actionLines(actionText, maxLines = 6, maxW = 260) {
  const raw = String(actionText || '* Elige una acción.').split('\n');
  const lines = [];
  raw.forEach((rawLine, i) => {
    const clean = String(rawLine).trim();
    if (!clean) return;
    let line = clean;
    if (i === 0 && line.startsWith('**')) line = line.slice(1);
    if (!line.startsWith('*')) line = `* ${line}`;
    lines.push(...wrapLines(measureCtx(11), line, maxW * S, '', ''));
  });
  return lines.slice(0, maxLines);
}




function drawActionBox(ctx, f, current, maxY) {
  const lines = actionLines(f.actionText);
  const h = Math.min(maxY - 12, 40 + lines.length * 13);
  box(ctx, 8, 8, 288, h);
  if (current) {
    text(ctx, current.name.toUpperCase(), 20, 16, 13);
    if (current.defending) text(ctx, 'DEFENDIENDO', 210, 16, 10, '#00ffff');
    if (current.downed) text(ctx, 'CAIDO', 210, 28, 10, '#ff4040');
  } else {
    text(ctx, 'ESPERANDO...', 20, 16, 13);
  }
  lines.forEach((line, i) => text(ctx, line, 20, 34 + i * 13, 11));
}




function actItems(f, current) {
  const acts = stats.orderedAbilities(current).filter((a) => a.kind === 'act');
  const canChase = f.escape && f.escape.sheetId !== current.id && !(f.escapeCooldowns?.[f.escape.sheetId] > 0);
  const items = [];
  if (canChase) items.push('* PERSEGUIR');
  acts.slice(0, 7).forEach((a) => items.push(`* ${a.name}`));
  if (!items.length) items.push('* No tienes ACT disponibles.');
  return items;
}




function drawActsMenu(ctx, f, current) {
  const items = actItems(f, current);
  const h = Math.min(112, 40 + items.length * 12);
  box(ctx, 8, 8, 288, h);
  text(ctx, 'ACT', 20, 16, 13);
  items.forEach((line, i) => text(ctx, line, 20, 34 + i * 12, 10));
}




// ── Deltarune ────────────────────────────────────────────────
function drawTpBar(ctx, x, y, tp) {
  const w = 48, h = 12, skew = 8;
  ctx.beginPath();
  ctx.moveTo((x + skew) * S, y * S);
  ctx.lineTo((x + w + skew) * S, y * S);
  ctx.lineTo((x + w) * S, (y + h) * S);
  ctx.lineTo(x * S, (y + h) * S);
  ctx.closePath();
  ctx.fillStyle = '#101028';
  ctx.fill();
  ctx.strokeStyle = '#00d0ff';
  ctx.lineWidth = 1 * S;
  ctx.stroke();



  const pct = Math.max(0, Math.min(100, tp || 0));
  const fillW = Math.round((w - 4) * (pct / 100));
  if (fillW > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo((x + skew + 2) * S, (y + 2) * S);
    ctx.lineTo((x + skew + 2 + fillW) * S, (y + 2) * S);
    ctx.lineTo((x + 2 + fillW) * S, (y + h - 2) * S);
    ctx.lineTo((x + 2) * S, (y + h - 2) * S);
    ctx.closePath();
    ctx.fillStyle = '#00d0ff';
    ctx.fill();
    ctx.restore();
  }
  centerText(ctx, `TP ${pct}%`, x + (w + skew) / 2, y + 2, 7, '#ffffff');
}




function drawCombatantBox(ctx, x, y, s, active) {
  const w = 72, h = 28;
  const fg = active ? '#ffff00' : '#ffffff';
  ctx.fillStyle = active ? '#ffff00' : '#00c8ff';
  ctx.fillRect(x * S, y * S, w * S, h * S);
  ctx.fillStyle = active ? '#20140a' : '#001020';
  ctx.fillRect((x + 2) * S, (y + 2) * S, (w - 4) * S, (h - 4) * S);
  centerText(ctx, s.name.slice(0, 10).toUpperCase(), x + w / 2, y + 4, 9, fg);
  centerText(ctx, `${s.hp}/${s.maxHp}`, x + w / 2, y + 15, 9, fg);
}




function deltaTeam(f, current) {
  if (!current) return [];
  const teams = f.teams || {};
  const team = teams[current.id];
  return f.order.map(stats.getById).filter((s) => s && (
    s.id === current.id || (team && !String(team).startsWith('own:') && teams[s.id] === team)
  )).slice(0, 4);
}




function deltaButton(ctx, x, y, label, selected, sheet) {
  const w = 46, h = 16;
  ctx.fillStyle = selected ? '#ffff00' : '#ff7f27';
  ctx.fillRect(x * S, y * S, w * S, h * S);
  ctx.strokeStyle = selected ? '#ffffff' : '#000000';
  ctx.lineWidth = 2 * S;
  ctx.strokeRect(x * S, y * S, w * S, h * S);
  if (selected && sheet) heart(ctx, x + 3, y + 3, sheet);
  ctx.fillStyle = '#000';
  ctx.font = `${8 * S}px ${FAMILY}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, (x + 14) * S, (y + 8) * S);
  ctx.textBaseline = 'top';
}




// COMBAT durante la pelea: DAMAGE, REDUCE (con DEFEND sobre DEF base) y TP si es Deltarune.
function battleCombatLines(f, current) {
  const lines = [
    `* DAMAGE: ${stats.damageOut(current)}`,
  ];

  lines.push(`* REDUCE: -${effectiveReduction(f, current)}`);


  if (isDelta(current)) {
    const tp = Math.max(0, Math.min(100, f.tp?.[current.id] || 0));
    lines.push(`* TP: ${tp}%`);
  }


  const effects = battleEffects(current, f);
  effects.forEach((e) => {
    lines.push(`* ${e.label}${e.turns ? ` (${e.turns})` : ''}`);
  });


  return lines;
}




function renderDelta(f, current) {
  const W = 304;
  const LINE_TOP = 8, LINE_BOT = 88;
  const BOX_W = 72, GAP = 10;
  const TEXT_X = 14, TEXT_W = 276;



  let lines;
  let title = null;
  const menu = String(f.menu || '').toLowerCase();
  if (menu === 'acts' && current) { title = 'ACT'; lines = actItems(f, current); }
  else if (current) { title = 'COMBAT'; lines = battleCombatLines(f, current); }
  else lines = actionLines(f.actionText, 12, TEXT_W - 20);



  const LH = 12;
  const textBoxY = LINE_BOT + 12;
  const textBoxH = Math.max(36, 14 + (title ? 14 : 0) + lines.length * LH);
  const btnY = textBoxY + textBoxH + 8;
  const H = btnY + 16 + 8;



  const canvas = lib.createCanvas(W * S, H * S);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W * S, H * S);



  ctx.fillStyle = '#3a2f4a';
  ctx.fillRect(0, LINE_TOP * S, W * S, 2 * S);
  ctx.fillRect(0, LINE_BOT * S, W * S, 2 * S);



  const members = deltaTeam(f, current);
  const groupH = 12 + 4 + 28;
  const innerTop = LINE_TOP + 2, innerBot = LINE_BOT;
  const tpY = Math.round(innerTop + (innerBot - innerTop - groupH) / 2);
  const boxY = tpY + 12 + 4;
  const totalW = members.length * BOX_W + Math.max(0, members.length - 1) * GAP;
  let x = Math.round((W - totalW) / 2);
  members.forEach((s) => {
    drawTpBar(ctx, x + 12, tpY, f.tp?.[s.id] || 0);
    drawCombatantBox(ctx, x, boxY, s, current && s.id === current.id);
    x += BOX_W + GAP;
  });



  box(ctx, TEXT_X - 6, textBoxY, TEXT_W, textBoxH);
  let ty = textBoxY + 8;
  if (title) { text(ctx, title, TEXT_X + 4, ty, 11); ty += 14; }
  lines.forEach((line, i) => text(ctx, line, TEXT_X + 4, ty + i * LH, 10));



  const menuToBtn = { fight: 'FIGHT', combat: 'FIGHT', acts: 'ACT', item: 'ITEM', mercy: 'SPARE' };
  const selected = f.turnPhase === 'resolved' ? null : (menuToBtn[menu] || 'FIGHT');
  const labels = ['FIGHT', 'ACT', 'ITEM', 'SPARE', 'DEFND'];
  const bw = 46, bgap = 4;
  const bTotal = labels.length * bw + (labels.length - 1) * bgap;
  let bx = Math.round((W - bTotal) / 2);
  labels.forEach((label) => {
    deltaButton(ctx, bx, btnY, label, selected === label, current);
    bx += bw + bgap;
  });



  return canvas.toBuffer('image/png');
}




function renderStatus(f, sheet) {
  if (!lib) throw new Error('@napi-rs/canvas no está instalado');
  const effects = battleEffects(sheet, f);
  const cds = f.cooldowns?.[sheet.id] || {};
  const rows = [];
  if (effects.length) effects.forEach((e) => rows.push(`* ${e.label}${e.turns ? `: ${e.turns} turno(s)` : ''}`));
  else rows.push('* Sin efectos activos.');
  if (cds.ref24 > 0) rows.push(`* Esquiva automática (REF 24): lista en ${cds.ref24} turno(s).`);



  const W = 300, PAD = 14, LH = 14, SIZE = 10;
  const measure = measureCtx(SIZE);
  const textLines = [];
  for (const raw of rows) textLines.push(...wrapLines(measure, raw, (W - PAD * 2) * S));
  const hasTp = isDelta(sheet);
  const H = PAD * 2 + 30 + (hasTp ? 24 : 0) + 6 + textLines.length * LH;
  const canvas = lib.createCanvas(W * S, H * S);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W * S, H * S);
  box(ctx, 0, 0, W, H);
  text(ctx, sheet.name.toUpperCase(), PAD, PAD, 12);
  text(ctx, `HP ${sheet.hp}/${sheet.maxHp}`, PAD, PAD + 16, 10);
  miniBar(ctx, 150, PAD + 18, sheet.hp, sheet.maxHp);
  let y = PAD + 32;
  if (hasTp) {
    const tp = f.tp?.[sheet.id] || 0;
    text(ctx, `TP ${tp}%`, PAD, y, 10);
    miniBar(ctx, 150, y + 2, tp, 100);
    y += 24;
  }
  y += 6;
  textLines.forEach((ln, i) => text(ctx, ln, PAD, y + i * LH, SIZE));
  return canvas.toBuffer('image/png');
}




function renderBattleScreen(f, current) {
  if (!lib) throw new Error('@napi-rs/canvas no está instalado');
  const style = (current?.style || 'undertale') === 'deltarune' ? 'deltarune' : 'undertale';
  if (style === 'deltarune') return renderDelta(f, current);


  const W = 304, H = 200;
  const canvas = lib.createCanvas(W * S, H * S);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W * S, H * S);



  if (String(f.menu || '').toLowerCase() === 'acts' && current) drawActsMenu(ctx, f, current);
  else drawActionBox(ctx, f, current, 122);



  const selected = f.turnPhase === 'resolved' ? null : 'FIGHT';
  battleButton(ctx, 8, 132, 'FIGHT', selected === 'FIGHT', current);
  battleButton(ctx, 82, 132, 'ACT', selected === 'ACT', current);
  battleButton(ctx, 156, 132, 'ITEM', selected === 'ITEM', current);
  battleButton(ctx, 230, 132, 'MERCY', selected === 'MERCY', current);
  text(ctx, f.turnPhase === 'resolved' ? '* Ya realizaste una accion. Termina tu turno.' : '* Elige una accion.', 20, 156, 11);



  return canvas.toBuffer('image/png');
}




module.exports = {
  available, renderSheetImage, renderTextbox, combatPageCount,
  renderBattleScreen, renderStatus, itemPageHeight,
};
