/* ───────────── Живые мелочи деревни: вспышки горна, указатели на развилках, лодки у пристаней ───────────── */
import { B, TH, TW } from './data';
import type { Building, Game } from './game';
import { hash2 } from './rng';
import { iceK } from './seasons';
import { PATH_T1 } from './paths';

type Ctx = CanvasRenderingContext2D;

/* ───────────── Горн кузницы и литейной ───────────── */

const FORGE_RE = /forge|smelter|kiln|foundry/;
const lastCycle = new Map<number, number>();

function flamePos(g: Game, b: Building): { x: number; y: number } | null {
  const s = g.bspr.cv[b.type];
  const fire = g.bspr.fire[b.type];
  if (!s || !fire) return null;
  const dx = b.x * TW + (b.w * TW) / 2 - s.width / 2;
  const dy = (b.y + b.h) * TH - s.height;
  return { x: dx + fire.x, y: dy + fire.y };
}

/** периодическая оранжевая вспышка горна, освещающая стены рядом */
export function drawForgeFlares(ctx: Ctx, g: Game, left: number, top: number, vw: number, vh: number) {
  const t = g.waterT;
  const night = g.nightK;
  for (const b of g.buildings) {
    if (!b.done || !FORGE_RE.test(b.type)) continue;
    const f = flamePos(g, b);
    if (!f) continue;
    if (f.x < left - 50 || f.x > left + vw + 50 || f.y < top - 50 || f.y > top + vh + 50) continue;
    const per = 4.2 + (b.id % 5) * 0.6;
    const m = (t + b.id * 1.7) % per;
    const cyc = Math.floor((t + b.id * 1.7) / per);
    const staffed = (b.staff?.length ?? 0) > 0;
    const k = m < 0.7 ? Math.sin((m / 0.7) * Math.PI) : 0;
    if (lastCycle.get(b.id) !== cyc) {
      lastCycle.set(b.id, cyc);
      if (staffed || Math.random() < 0.5) {
        for (let i = 0; i < 6; i++) {
          g.particles.push({ x: f.x + (Math.random() - 0.5) * 4, y: f.y - 4, vx: (Math.random() - 0.5) * 22, vy: -16 - Math.random() * 20, life: 0.8, max: 0.8, color: i % 2 ? '#ffd060' : '#ff8a2a', size: 1, grav: 18 });
        }
      }
    }
    if (k <= 0.02) continue;
    const power = k * (staffed ? 1 : 0.55) * (0.65 + night * 0.5);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const R = 30;
    const gr = ctx.createRadialGradient(f.x, f.y - 3, 0, f.x, f.y - 3, R);
    gr.addColorStop(0, `rgba(255,190,90,${0.75 * power})`);
    gr.addColorStop(0.4, `rgba(255,120,40,${0.32 * power})`);
    gr.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(f.x - R, f.y - R - 3, R * 2, R * 2);
    // свет ложится на стены: вытянутое по горизонтали пятно у основания здания
    const wx = (b.x + b.w / 2) * TW;
    const wy = (b.y + b.h) * TH - 8;
    const gr2 = ctx.createRadialGradient(wx, wy, 0, wx, wy, b.w * TW * 0.8);
    gr2.addColorStop(0, `rgba(255,150,60,${0.2 * power})`);
    gr2.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = gr2;
    ctx.fillRect(wx - b.w * TW, wy - b.w * TW * 0.8, b.w * TW * 2, b.w * TW * 1.6);
    ctx.restore();
  }
}

/* ───────────── Указатели на развилках дорог ───────────── */

let forkCache: { key: number; world: unknown; list: { tx: number; ty: number; e: boolean; w: boolean; n: boolean; s: boolean }[] } | null = null;

function forks(g: Game) {
  const key = Math.floor(g.time / 6);
  if (forkCache && forkCache.key === key && forkCache.world === g.world) return forkCache.list;
  const w = g.world;
  const a = g.trample;
  const cand: { tx: number; ty: number; sc: number; e: boolean; w: boolean; n: boolean; s: boolean }[] = [];
  if (a && a.length === w.w * w.h) {
    for (let ty = 2; ty < w.h - 3; ty++) {
      for (let tx = 2; tx < w.w - 3; tx++) {
        const i = ty * w.w + tx;
        if (a[i] < PATH_T1 + 1) continue;
        const n = a[i - w.w] >= PATH_T1;
        const e = a[i + 1] >= PATH_T1;
        const s = a[i + w.w] >= PATH_T1;
        const ww = a[i - 1] >= PATH_T1;
        if ((+n + +e + +s + +ww) < 3) continue;
        if (w.objs[i] || w.blocked[i] || g.buildingAt(tx, ty) || g.buildingAt(tx + 1, ty)) continue;
        cand.push({ tx, ty, sc: a[i], e, w: ww, n, s });
      }
    }
  }
  cand.sort((p, q) => q.sc - p.sc);
  const list: typeof cand = [];
  for (const c of cand) {
    if (list.length >= 14) break;
    if (list.some((q) => Math.hypot(q.tx - c.tx, q.ty - c.ty) < 8)) continue;
    list.push(c);
  }
  forkCache = { key, world: g.world, list };
  return list;
}

function drawSignpost(ctx: Ctx, g: Game, f: { tx: number; ty: number; e: boolean; w: boolean; n: boolean; s: boolean }) {
  const x = f.tx * TW + 12;
  const y = f.ty * TH + 9;
  const snow = iceK(g) > 0.4;
  ctx.fillStyle = 'rgba(10,10,28,0.26)';
  ctx.fillRect(x - 1, y, 6, 2);
  // столб
  ctx.fillStyle = '#2a1c10';
  ctx.fillRect(x - 1, y - 13, 4, 14);
  ctx.fillStyle = '#6a4524';
  ctx.fillRect(x, y - 12, 2, 13);
  ctx.fillStyle = '#8a5e36';
  ctx.fillRect(x, y - 12, 1, 13);
  const board = (bx: number, by: number, right: boolean, col: string) => {
    ctx.fillStyle = '#2a1c10';
    ctx.fillRect(bx - 1, by - 1, 9, 5);
    ctx.fillStyle = col;
    ctx.fillRect(bx, by, 7, 3);
    ctx.fillStyle = '#d8aa72';
    ctx.fillRect(bx, by, 7, 1);
    // остриё стрелки
    ctx.fillStyle = '#2a1c10';
    if (right) {
      ctx.fillRect(bx + 8, by, 1, 3);
      ctx.fillRect(bx + 9, by + 1, 1, 1);
      ctx.fillStyle = col;
      ctx.fillRect(bx + 7, by + 1, 2, 1);
    } else {
      ctx.fillRect(bx - 2, by, 1, 3);
      ctx.fillRect(bx - 3, by + 1, 1, 1);
      ctx.fillStyle = col;
      ctx.fillRect(bx - 1, by + 1, 2, 1);
    }
  };
  const r1 = f.e || (!f.w && hash2(f.tx, f.ty, 71) < 0.5);
  const r2 = f.w ? false : true;
  board(r1 ? x - 2 : x - 5, y - 12, r1, '#a47848');
  board(r2 ? x - 2 : x - 5, y - 7, r2, '#8f6a40');
  // тёплая точка-фонарик/вырез на столбе
  ctx.fillStyle = '#2a1c10';
  ctx.fillRect(x, y - 15, 2, 3);
  if (snow) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 1, y - 16, 4, 1);
    ctx.fillRect(x - 2, y - 13, 3, 1);
  }
}

/** в ряду клеток r: указатели на развилках протоптанных дорог */
export function drawVillageDetailsRow(ctx: Ctx, g: Game, r: number) {
  if (g.mode !== 'play') return;
  for (const f of forks(g)) if (f.ty === r) drawSignpost(ctx, g, f);
}

/* ───────────── Лодки у пристаней и верфей ───────────── */

const DOCK_RE = /^(dock|tb_harbor|tb_shipyard)$/;
const waterSpot = new Map<number, { x: number; y: number } | null>();

function spotFor(g: Game, b: Building): { x: number; y: number } | null {
  if (waterSpot.has(b.id)) return waterSpot.get(b.id) ?? null;
  const w = g.world;
  let best: { x: number; y: number } | null = null;
  let bd = 1e9;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  for (let ty = b.y - 4; ty <= b.y + b.h + 4; ty++)
    for (let tx = b.x - 4; tx <= b.x + b.w + 4; tx++) {
      if (tx < 1 || ty < 1 || tx >= w.w - 1 || ty >= w.h - 1) continue;
      if (w.biome[ty * w.w + tx] > B.WATER) continue;
      const d = Math.hypot(tx + 0.5 - cx, ty + 0.5 - cy);
      if (d < bd) {
        bd = d;
        best = { x: tx + 0.5, y: ty + 0.5 };
      }
    }
  waterSpot.set(b.id, best);
  return best;
}

function drawBoat(ctx: Ctx, g: Game, x: number, y: number, seed: number, frozen: boolean, big: boolean) {
  const t = g.waterT;
  const bob = frozen ? 0 : Math.sin(t * 1.7 + seed) * 1.2;
  const tilt = frozen ? 0 : Math.sin(t * 1.3 + seed * 1.7) * 0.07;
  // круги на воде
  if (!frozen) {
    const p = (t * 0.5 + seed) % 1;
    ctx.globalAlpha = 0.35 * (1 - p);
    ctx.fillStyle = '#e8f8ff';
    const rw = Math.round(8 + p * 6);
    ctx.fillRect(Math.round(x - rw), Math.round(y + 4), rw * 2, 1);
    ctx.globalAlpha = 1;
  }
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y + bob));
  ctx.rotate(tilt);
  const L = big ? 9 : 7;
  // корпус
  ctx.fillStyle = '#2a1c10';
  ctx.fillRect(-L - 1, -2, L * 2 + 2, 5);
  ctx.fillRect(-L - 2, -3, 2, 2);
  ctx.fillRect(L, -3, 3, 2);
  ctx.fillStyle = '#8a5a30';
  ctx.fillRect(-L, -2, L * 2, 4);
  ctx.fillStyle = '#b07a44';
  ctx.fillRect(-L, -2, L * 2, 1);
  ctx.fillStyle = '#5a3a1a';
  ctx.fillRect(-L + 1, 1, L * 2 - 2, 1);
  // полоса по борту и банка
  ctx.fillStyle = '#c0392b';
  ctx.fillRect(-L + 2, 0, L * 2 - 4, 1);
  ctx.fillStyle = '#d8aa72';
  ctx.fillRect(-2, -3, 4, 1);
  if (big) {
    // мачта с небольшим парусом
    ctx.fillStyle = '#4a3220';
    ctx.fillRect(0, -12, 1, 10);
    ctx.fillStyle = '#f0e6cc';
    const sw = Math.round(Math.sin(t * 2 + seed) * 1);
    ctx.fillRect(1, -11, 5 + sw, 6);
    ctx.fillStyle = '#d8ccae';
    ctx.fillRect(1, -7, 5 + sw, 1);
  } else {
    // вёсла
    ctx.fillStyle = '#6a4524';
    ctx.fillRect(-4, -4, 1, 3);
    ctx.fillRect(3, -4, 1, 3);
  }
  if (frozen) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-L, -3, L * 2, 1);
    ctx.fillRect(-L + 2, -4, L * 2 - 4, 1);
  }
  ctx.restore();
}

/** покачивающиеся на волнах лодки у пристаней и верфей */
export function drawVillageDetails(ctx: Ctx, g: Game, c0: number, c1: number, r0: number, r1: number) {
  const frozen = iceK(g) > 0.6;
  for (const b of g.buildings) {
    if (!b.done || !DOCK_RE.test(b.type)) continue;
    if (b.x + b.w < c0 - 3 || b.x > c1 + 3 || b.y + b.h < r0 - 4 || b.y > r1 + 3) continue;
    const sp = spotFor(g, b);
    if (!sp) continue;
    drawBoat(ctx, g, sp.x * TW, sp.y * TH + 3, b.id * 1.3, frozen, b.type === 'tb_shipyard');
    if (b.type === 'tb_shipyard') {
      // вторая, маленькая лодка рядом
      drawBoat(ctx, g, (sp.x + 1.6) * TW, (sp.y + 0.7) * TH, b.id * 2.9 + 1, frozen, false);
    }
  }
}
