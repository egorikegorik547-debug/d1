/** Отрисовка новых элементов мира: сундуки трофеев, обелиски героев, значки гарнизонов башен, всплески нереста, свет пира. */
import { B, TH, TW } from './data';
import type { Game } from './game';
import { hash2 } from './rng';
import { feastActive, garrisonOf, isTowerType, nx, spawningNow } from './boost';

type Ctx = CanvasRenderingContext2D;
const R = (ctx: Ctx, col: string, x: number, y: number, w: number, h: number) => {
  ctx.fillStyle = col;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
};

function drawChest(ctx: Ctx, x: number, y: number, t: number, open: number | undefined) {
  const bob = open === undefined ? Math.round(Math.sin(t * 3) * 0.8) : 0;
  const o = open !== undefined ? Math.min(1, open * 3) : 0;
  // сияние
  const gr = ctx.createRadialGradient(x, y - 6, 0, x, y - 6, 20);
  gr.addColorStop(0, `rgba(255,220,110,${0.35 * (1 - o * 0.6)})`);
  gr.addColorStop(1, 'rgba(255,200,80,0)');
  ctx.fillStyle = gr;
  ctx.fillRect(x - 20, y - 26, 40, 40);
  R(ctx, 'rgba(20,16,40,0.35)', x - 7, y - 1, 15, 2);
  const by = y - 9 + bob;
  R(ctx, '#6a4424', x - 6, by + 3, 13, 7);
  R(ctx, '#8c6234', x - 6, by + 3, 13, 2);
  R(ctx, '#3c3a40', x - 6, by + 6, 13, 1);
  R(ctx, '#3c3a40', x - 1, by + 3, 3, 7);
  R(ctx, '#f0c850', x, by + 6, 1, 2);
  if (open === undefined) {
    R(ctx, '#7c5230', x - 6, by, 13, 3);
    R(ctx, '#a07840', x - 5, by, 11, 1);
    R(ctx, '#3c3a40', x - 1, by, 3, 3);
  } else {
    R(ctx, '#7c5230', x - 6, by - 4 - Math.round(o * 3), 13, 3);
    R(ctx, '#ffe27a', x - 4, by + 1, 9, 2);
    R(ctx, '#fff6c0', x - 2, by, 2, 1);
  }
}

function drawObelisk(ctx: Ctx, x: number, y: number, t: number, seed: number) {
  R(ctx, 'rgba(20,16,40,0.35)', x - 6, y - 1, 13, 2);
  R(ctx, '#5a5852', x - 5, y - 3, 11, 3);
  R(ctx, '#8a867c', x - 5, y - 3, 11, 1);
  R(ctx, '#7c7a76', x - 3, y - 6, 7, 3);
  // шпиль-обелиск
  R(ctx, '#b4b0a2', x - 2, y - 24, 4, 18);
  R(ctx, '#d4d0c0', x - 2, y - 24, 1, 18);
  R(ctx, '#8a867a', x + 1, y - 24, 1, 18);
  R(ctx, '#c4c0b0', x - 1, y - 27, 2, 3);
  R(ctx, '#d8d4c4', x, y - 28, 1, 1);
  // знамя
  const sway = Math.round(Math.sin(t * 2.4 + seed) * 1.2);
  R(ctx, '#3a2a1a', x + 3, y - 30, 1, 14);
  R(ctx, '#b02a2a', x + 4, y - 30, 6 + sway, 4);
  R(ctx, '#e04848', x + 4, y - 30, 6 + sway, 1);
  R(ctx, '#e8c050', x + 5, y - 28, 3, 1);
  R(ctx, '#b02a2a', x + 4, y - 26, 4 + sway, 2);
  // золотая звезда на камне
  R(ctx, '#f0c850', x - 1, y - 15, 2, 2);
  R(ctx, '#fff0a0', x - 1, y - 16, 2, 1);
}

export function drawBoostWorld(ctx: Ctx, g: Game, c0: number, c1: number, r0: number, r1: number) {
  const t = g.waterT;
  const N = nx(g);
  // обелиски
  for (const m of N.monuments) {
    if (m.x < c0 - 2 || m.x > c1 + 2 || m.y < r0 - 3 || m.y > r1 + 2) continue;
    drawObelisk(ctx, Math.round(m.x * TW), Math.round(m.y * TH), t, m.id);
  }
  // сундуки
  for (const c of N.chests) {
    if (c.x < c0 - 2 || c.x > c1 + 2 || c.y < r0 - 2 || c.y > r1 + 2) continue;
    drawChest(ctx, Math.round(c.x * TW), Math.round(c.y * TH), t, c.open);
  }
  // значки гарнизонов на башнях
  for (const b of g.buildings) {
    if (!b.done || !isTowerType(b.type)) continue;
    const n = garrisonOf(g, b.id).length;
    if (!n || b.x + b.w < c0 || b.x > c1 || b.y + b.h < r0 || b.y > r1 + 4) continue;
    const x = Math.round((b.x + b.w / 2) * TW);
    const y = Math.round(b.y * TH - 6);
    R(ctx, 'rgba(20,16,30,0.75)', x - 8, y - 6, 17, 8);
    R(ctx, '#e8c050', x - 7, y - 5, 15, 1);
    ctx.fillStyle = '#ffe9a8';
    ctx.font = '7px "Pixelify Sans", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`🏹${n}`, x, y + 1);
  }
  // свет и хоровод у Трактира во время пира
  if (feastActive(g)) {
    const F = N.feast!;
    const b = g.buildings.find((q) => q.id === F.bid);
    if (b) {
      const x = (b.x + b.w / 2) * TW;
      const y = (b.y + b.h) * TH;
      const gr = ctx.createRadialGradient(x, y - 6, 0, x, y - 6, 52);
      gr.addColorStop(0, `rgba(255,190,90,${F.state === 'on' ? 0.38 : 0.16})`);
      gr.addColorStop(1, 'rgba(255,170,70,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(x - 52, y - 58, 104, 104);
    }
  }
  // всплески рыбы весеннего нереста
  if (spawningNow(g)) {
    const w = g.world;
    const sh = w.shore;
    for (let ty = Math.max(1, r0); ty <= Math.min(w.h - 2, r1 - 4); ty++) {
      for (let tx = Math.max(1, c0); tx <= Math.min(w.w - 2, c1); tx++) {
        const i = ty * w.w + tx;
        if (w.biome[i] !== B.WATER || !sh || sh[i] > 5 || sh[i] < 1) continue;
        if (hash2(tx, ty, 8801) > 0.2) continue;
        const per = 1.6 + hash2(tx, ty, 8802) * 1.6;
        const ph = ((t + hash2(tx, ty, 8803) * 9) % per) / per;
        if (ph > 0.55) continue;
        const k = ph / 0.55;
        const cx = tx * TW + 3 + hash2(tx, ty, 8804) * 10;
        const cy = ty * TH + 4 + hash2(tx, ty, 8805) * 8;
        ctx.strokeStyle = `rgba(230,250,255,${0.75 * (1 - k)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 2 + k * 6, 1 + k * 2.6, 0, 0, Math.PI * 2);
        ctx.stroke();
        if (k < 0.5) {
          const jump = Math.sin(k * 2 * Math.PI) * 5;
          R(ctx, '#d8e8f0', cx - 2, cy - jump - 2, 4, 1);
          R(ctx, '#8fb4c8', cx - 1, cy - jump - 1, 3, 1);
          R(ctx, '#f0f8ff', cx + 2, cy - jump - 3, 1, 1);
        }
      }
    }
  }
  ctx.textAlign = 'left';
}
