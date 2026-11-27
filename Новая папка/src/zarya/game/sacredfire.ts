/* ───────────── Священный Огонь: тёплый круг зимой ─────────────
 * Вокруг горящей главной Стоянки и Костров в радиусе 5–6 клеток зимой остаётся оттаявшая
 * зелёная трава с цветами, а кромка снега тает плавно. Жители в мороз греются у кромки.
 */
import { TH, TW } from './data';
import type { Game } from './game';
import { hash2 } from './rng';
import { iceK } from './seasons';
import { mk, type Cv } from './sprites';

type Ctx = CanvasRenderingContext2D;

export interface SacredFire {
  /** центр круга в клетках */
  x: number;
  y: number;
  /** радиус в клетках */
  r: number;
  bid: number;
}

/** все горящие очаги, греющие землю: главная Стоянка (6 клеток) и костры (5 клеток) */
export function sacredFires(g: Game): SacredFire[] {
  const out: SacredFire[] = [];
  for (const b of g.buildings) {
    if (!b.done) continue;
    if (b.type !== 'camp' && b.type !== 'campfire') continue;
    out.push({ x: b.x + b.w / 2, y: b.y + b.h * 0.62, r: b.type === 'camp' ? 6 : 5, bid: b.id });
  }
  return out;
}

/** 0..1 — насколько сейчас «зима» для тёплого круга */
export const coldK = (g: Game) => (g.mode === 'play' ? iceK(g) : 0);

let tmp: Cv | null = null;

function noisyRing(c: Ctx, cx: number, cy: number, rx: number, ry: number, seed: number, t: number) {
  const N = 28;
  c.beginPath();
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const j = 1 + 0.09 * Math.sin(a * 3 + seed) + 0.06 * Math.sin(a * 5 + seed * 2.3 + t * 0.2) + (hash2(i % N, seed | 0, 31) - 0.5) * 0.08;
    const x = cx + Math.cos(a) * rx * j;
    const y = cy + Math.sin(a) * ry * j;
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.closePath();
}

/**
 * Рисует снежный слой с «вытаявшими» кругами вокруг очагов.
 * Возвращает false, если в области нет очагов (тогда снег рисуется обычным способом).
 */
export function drawSnowThawed(ctx: Ctx, g: Game, snow: Cv, k: number, sx: number, sy: number, sw: number, sh: number): boolean {
  const list = sacredFires(g).filter((f) => {
    const px = f.x * TW;
    const py = f.y * TH;
    const rx = f.r * TW * 1.15;
    const ry = f.r * TH * 1.15;
    return px + rx > sx && px - rx < sx + sw && py + ry > sy && py - ry < sy + sh;
  });
  if (!list.length) return false;
  const w = Math.ceil(sw);
  const h = Math.ceil(sh);
  if (!tmp) tmp = mk(w, h);
  if (tmp.width !== w || tmp.height !== h) {
    tmp.width = w;
    tmp.height = h;
  }
  const c = tmp.getContext('2d')!;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.clearRect(0, 0, w, h);
  c.imageSmoothingEnabled = false;
  c.globalAlpha = Math.min(0.94, k);
  c.drawImage(snow, sx, sy, sw, sh, 0, 0, sw, sh);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'destination-out';
  const t = g.waterT;
  for (const f of list) {
    const cx = f.x * TW - sx;
    const cy = f.y * TH - sy;
    const pulse = 1 + 0.015 * Math.sin(t * 0.8 + f.bid);
    const rx = f.r * TW * pulse;
    const ry = f.r * TH * pulse;
    // ядро: полностью оттаявшая земля, дальше — плавно тающая кромка
    c.save();
    c.translate(cx, cy);
    c.scale(1, ry / rx);
    const gr = c.createRadialGradient(0, 0, 0, 0, 0, rx);
    gr.addColorStop(0, 'rgba(0,0,0,1)');
    gr.addColorStop(0.62, 'rgba(0,0,0,1)');
    gr.addColorStop(0.82, 'rgba(0,0,0,0.62)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = gr;
    c.beginPath();
    c.arc(0, 0, rx * 1.02, 0, Math.PI * 2);
    c.fill();
    c.restore();
    // рваная кромка: неровные «проталины»
    c.fillStyle = 'rgba(0,0,0,0.3)';
    noisyRing(c, cx, cy, rx * 0.93, ry * 0.93, f.bid * 1.7, t);
    c.fill();
    c.fillStyle = 'rgba(0,0,0,0.18)';
    noisyRing(c, cx, cy, rx * 1.02, ry * 1.02, f.bid * 2.9 + 1, t);
    c.fill();
    // отдельные талые пятна у края
    for (let i = 0; i < 12; i++) {
      const a = hash2(f.bid, i, 51) * Math.PI * 2;
      const rr = 0.9 + hash2(f.bid, i, 52) * 0.2;
      const bx = cx + Math.cos(a) * rx * rr;
      const by = cy + Math.sin(a) * ry * rr;
      c.fillStyle = 'rgba(0,0,0,0.4)';
      c.beginPath();
      c.ellipse(bx, by, 4 + hash2(f.bid, i, 53) * 5, 3 + hash2(f.bid, i, 54) * 3, 0, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.globalCompositeOperation = 'source-over';
  ctx.drawImage(tmp, 0, 0, w, h, sx, sy, w, h);
  return true;
}

const FLOWERS = ['#ff6a8a', '#ffd84a', '#fff4e0', '#a58aff', '#ff9a4a'];

/** цветы и свежая трава внутри тёплого круга + лёгкий пар над кромкой */
export function drawThawLife(ctx: Ctx, g: Game, c0: number, c1: number, r0: number, r1: number) {
  const k = coldK(g);
  if (k < 0.08) return;
  const t = g.waterT;
  const list = sacredFires(g);
  for (const f of list) {
    const x0 = Math.max(c0, Math.floor(f.x - f.r - 1));
    const x1 = Math.min(c1, Math.ceil(f.x + f.r + 1));
    const y0 = Math.max(r0, Math.floor(f.y - f.r - 1));
    const y1 = Math.min(r1, Math.ceil(f.y + f.r + 1));
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const d = Math.hypot(tx + 0.5 - f.x, ty + 0.5 - f.y) / f.r;
        if (d > 0.92 || d < 0.2) continue;
        const i = ty * g.world.w + tx;
        if (g.world.blocked[i] || g.world.objs[i]) continue;
        const edge = d < 0.62 ? 1 : Math.max(0, 1 - (d - 0.62) / 0.3);
        const a = Math.min(1, k * 1.4) * edge;
        const h = hash2(tx, ty, 601);
        const px = tx * TW + 2 + Math.floor(hash2(tx, ty, 602) * 12);
        const py = ty * TH + 4 + Math.floor(hash2(tx, ty, 603) * 7);
        const bob = Math.sin(t * 2 + tx + ty) > 0.6 ? 1 : 0;
        ctx.globalAlpha = a;
        if (h < 0.34) {
          ctx.fillStyle = '#7fd04a';
          ctx.fillRect(px, py - 2, 1, 3);
          ctx.fillRect(px + 2, py - 1, 1, 2);
          ctx.fillStyle = '#a6e460';
          ctx.fillRect(px + 1, py - 3 + bob, 1, 3);
        } else if (h > 0.78) {
          ctx.fillStyle = '#4a9a30';
          ctx.fillRect(px, py - 1, 1, 2);
          ctx.fillStyle = FLOWERS[Math.floor(hash2(tx, ty, 604) * FLOWERS.length)];
          ctx.fillRect(px - 1, py - 2, 3, 1);
          ctx.fillRect(px, py - 3 + bob, 1, 3);
          ctx.fillStyle = '#ffe9a0';
          ctx.fillRect(px, py - 2, 1, 1);
        }
      }
    }
    // пар над тающей кромкой
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 9; i++) {
      const ph = (t * 0.22 + hash2(f.bid, i, 611)) % 1;
      const a = hash2(f.bid, i, 612) * Math.PI * 2;
      const x = f.x * TW + Math.cos(a) * f.r * TW * 0.86 + Math.sin(t + i) * 2;
      const y = f.y * TH + Math.sin(a) * f.r * TH * 0.86 - ph * 14;
      ctx.globalAlpha = Math.min(1, k * 1.5) * 0.28 * Math.sin(ph * Math.PI);
      ctx.fillRect(Math.round(x), Math.round(y), 2, 1);
    }
  }
  ctx.globalAlpha = 1;
}

/** позиция у кромки круга для жителя номер i из n (клетки) */
export function rimSpot(f: SacredFire, i: number, n: number): { x: number; y: number } {
  const a = (i / Math.max(1, n)) * Math.PI * 2 + hash2(f.bid, 7, 3) * 2;
  return { x: f.x + Math.cos(a) * f.r * 0.9, y: f.y + Math.sin(a) * f.r * 0.9 };
}
