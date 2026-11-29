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

const FONT_FILE = path.join(__dirname, 'fonts', 'DeterminationMono.ttf');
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

function renderSheetImage(s) {
  if (!lib) throw new Error('@napi-rs/canvas no está instalado');
  const W = 304, H = 200;
  const canvas = lib.createCanvas(W * S, H * S);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W * S, H * S);

  box(ctx, 4, 4, 88, 64);
  text(ctx, s.name.toUpperCase().slice(0, 10), 12, 10, 12);
  text(ctx, `LV ${s.lv}`, 12, 26, 9);
  text(ctx, `HP ${s.hp}/${s.maxHp}`, 12, 38, 9);
  text(ctx, `G  ${s.gold}`, 12, 50, 9);

  box(ctx, 4, 74, 88, 62);
  text(ctx, 'ITEM', 36, 82, 12);
  text(ctx, 'STAT', 36, 98, 12);
  text(ctx, 'CELL', 36, 114, 12);
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(22 * S, 101 * S, 6 * S, 6 * S);

  const next = stats.expToNext(s);
  box(ctx, 100, 4, 200, 192);
  text(ctx, `"${s.name}"`, 112, 14, 13);
  text(ctx, `LV ${s.lv}`, 112, 38, 13);
  text(ctx, `HP ${s.hp} / ${s.maxHp}`, 112, 54, 13);

  text(ctx, `AT ${s.atk} (${s.weapon.atk})`, 112, 82, 12);
  text(ctx, `DF ${s.def} (${s.armor.def})`, 112, 98, 12);
  text(ctx, `EXP: ${s.exp}`, 204, 82, 12);
  text(ctx, `NEXT: ${next === null ? '-' : next}`, 204, 98, 12);

  text(ctx, `WEAPON: ${s.weapon.name}`, 112, 128, 12);
  text(ctx, `ARMOR: ${s.armor.name}`, 112, 144, 12);
  text(ctx, `GOLD: ${s.gold}`, 112, 168, 12);
  text(ctx, `KILLS: ${s.kills ?? 0}`, 204, 168, 12);

  return canvas.toBuffer('image/png');
}

module.exports = { available, renderSheetImage };
