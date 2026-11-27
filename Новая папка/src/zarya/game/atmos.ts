/** Атмосфера: тёплые многослойные огни ночью, пыльца и пылинки днём, падающие листья в осеннем и дубовом лесу. */
import { B, BUILDINGS, TH, TW } from './data';
import type { Game } from './game';
import { WIND_DX, WIND_DY, lightOf, windAt } from './fx';
import { hash2, ValueNoise } from './rng';
import { mk, type Cv } from './sprites';
import { rainK } from './seasons';
import { plazaLanterns } from './plaza';

type Ctx = CanvasRenderingContext2D;

function glow(ctx: Ctx, x: number, y: number, r: number, k: number) {
  if (r <= 0 || k <= 0) return;
  // оранжевое ядро → жёлтый ореол → мягкая тёплая дымка
  const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(255,150,50,${0.42 * k})`);
  gr.addColorStop(0.18, `rgba(255,168,64,${0.3 * k})`);
  gr.addColorStop(0.45, `rgba(255,205,110,${0.13 * k})`);
  gr.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = gr;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Многослойное тёплое свечение от окон, костров, горнов и факелов. Вызывается в экранных координатах. */
export function drawWarmLights(ctx: Ctx, g: Game, left: number, top: number, s: number, night: number) {
  if (night < 0.04) return;
  const t = g.waterT;
  ctx.globalCompositeOperation = 'lighter';
  const flick = (id: number, sp = 9) => 0.88 + 0.12 * Math.sin(t * sp + id * 1.9) + 0.04 * Math.sin(t * 23 + id * 5.1);
  for (const b of g.buildings) {
    if (!b.done) continue;
    const d = BUILDINGS[b.type];
    const cx = (b.x + b.w / 2) * TW;
    const by = (b.y + b.h) * TH;
    if (d.light) {
      const big = b.type === 'camp' ? 1.5 : b.type === 'campfire' ? 1.05 : 1;
      glow(ctx, (cx - left) * s, (by - 0.6 * TH - top) * s, (46 + (b.type === 'camp' ? 40 : 0)) * big * s * flick(b.id), night * 0.9);
    }
    if (d.housing > 0 && b.type !== 'camp') {
      // окна жилых домов: два тёплых пятна на фасаде и дорожка света на землю
      for (const sx of [-0.27, 0.27]) {
        const wx = cx + sx * b.w * TW;
        const wy = by - 13;
        glow(ctx, (wx - left) * s, (wy - top) * s, 15 * s * flick(b.id + sx * 10, 5), night * 0.75);
        ctx.fillStyle = `rgba(255,214,120,${0.7 * night})`;
        ctx.fillRect(Math.round((wx - 1.5 - left) * s), Math.round((wy - 1 - top) * s), Math.round(3 * s), Math.round(3 * s));
      }
      const gx = (cx - left) * s;
      const gy = (by + 2 - top) * s;
      const gr = ctx.createRadialGradient(gx, gy, 0, gx, gy, 18 * s);
      gr.addColorStop(0, `rgba(255,190,90,${0.2 * night})`);
      gr.addColorStop(1, 'rgba(255,170,70,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(gx - 18 * s, gy - 9 * s, 36 * s, 18 * s);
    }
    const fire = g.bspr.fire[b.type];
    if (fire && b.type !== 'camp') {
      const sp = g.bspr.cv[b.type];
      const fx = b.x * TW + (b.w * TW) / 2 - sp.width / 2 + fire.x;
      const fy = by - sp.height + fire.y;
      glow(ctx, (fx - left) * s, (fy - top - 4) * s, 34 * s * flick(b.id, 12), night);
    }
  }
  // фонари на площади
  for (const l of plazaLanterns(g)) glow(ctx, (l.x - left) * s, (l.y - 17 - top) * s, 30 * s * flick(l.tx * 7 + l.ty, 8), night * 0.8);
  // факелы жителей
  if (g.done.has('fire')) {
    for (const u of g.units) {
      if (u.sleeping || u.child) continue;
      glow(ctx, (u.x * TW + (u.dir === 3 ? -4 : 4) - left) * s, (u.y * TH - 10 - top) * s, 15 * s * flick(u.id, 11), night * 0.55);
    }
  }
  for (const u of g.guards) {
    if (u.sleeping) continue;
    glow(ctx, (u.x * TW + 4 - left) * s, (u.y * TH - 10 - top) * s, 20 * s * flick(u.id, 11), night * 0.6);
  }
  ctx.globalCompositeOperation = 'source-over';
}

/** Пыльца и пылинки днём, падающие листья над осенними и дубовыми лесами. */
export function drawAirParticles(ctx: Ctx, g: Game, left: number, top: number, vw: number, vh: number) {
  const t = g.waterT;
  const day = Math.max(0, Math.min(1, (lightOf(g) - 0.35) / 0.4));
  const wd = g.world;
  const wind = windAt(g, left + vw / 2, top + vh / 2);
  if (day > 0.05) {
    for (let i = 0; i < 26; i++) {
      const sp = 2 + (i % 5) * 1.3 + wind * 7;
      const x = left + ((((i * 97.1 + t * sp + Math.sin(t * 0.45 + i) * 12) % (vw + 16)) + vw + 16) % (vw + 16)) - 8;
      const y = top + ((((i * 61.7 + Math.sin(t * 0.3 + i * 1.7) * 18 + t * ((i % 3) - 1) * 1.6) % vh) + vh) % vh);
      const tw = Math.sin(t * 1.4 + i * 2.3);
      const a = day * (0.12 + 0.4 * tw * tw);
      if (a < 0.05) continue;
      ctx.globalAlpha = a;
      ctx.fillStyle = i % 4 === 0 ? '#ffe9a0' : '#fff6d8';
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
      if (i % 7 === 0 && tw > 0.8) {
        ctx.globalAlpha = a * 0.5;
        ctx.fillRect(Math.round(x) - 1, Math.round(y), 3, 1);
        ctx.fillRect(Math.round(x), Math.round(y) - 1, 1, 3);
      }
    }
    ctx.globalAlpha = 1;
  }
  // листопад
  const AUT = ['#e8821e', '#c8501c', '#e8c030', '#b83a1c', '#f09a30'];
  const OAKC = ['#6cb446', '#92cc58', '#e0b038', '#4a9a4a'];
  for (let i = 0; i < 90; i++) {
    const fall = 8 + (i % 5) * 2.2;
    const y = top + ((((i * 53.7 + t * fall) % (vh + 30)) + vh + 30) % (vh + 30)) - 15;
    const x = left + ((((i * 131.3 + t * (4 + wind * 22) + Math.sin(t * 1.7 + i) * 5) % (vw + 40)) + vw + 40) % (vw + 40)) - 20 + Math.sin(t * 2.3 + i * 1.3) * 5;
    const tx = Math.floor(x / TW);
    const ty = Math.floor(y / TH);
    if (tx < 0 || ty < 0 || tx >= wd.w || ty >= wd.h) continue;
    const b = wd.biome[ty * wd.w + tx];
    let col: string | null = null;
    if (b === B.AUTUMN) col = AUT[i % AUT.length];
    else if ((b === B.OAK || b === B.BIRCH) && i % 3 === 0) col = OAKC[i % OAKC.length];
    if (!col) continue;
    const fr = Math.floor(t * 5 + i) & 3;
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = col;
    if (fr === 0) ctx.fillRect(Math.round(x), Math.round(y), 2, 1);
    else if (fr === 1) {
      ctx.fillRect(Math.round(x), Math.round(y), 1, 2);
      ctx.fillRect(Math.round(x) + 1, Math.round(y) + 1, 1, 1);
    } else if (fr === 2) {
      ctx.fillRect(Math.round(x), Math.round(y), 2, 2);
      ctx.fillStyle = '#3a2412';
      ctx.fillRect(Math.round(x) + 1, Math.round(y) + 1, 1, 1);
    } else {
      ctx.fillRect(Math.round(x) + 1, Math.round(y), 1, 2);
      ctx.fillRect(Math.round(x), Math.round(y) + 1, 1, 1);
    }
  }
  ctx.globalAlpha = 1;
}


/* ═════════════ Облачные тени: большие мягкие пятна, плывущие по диагонали вдоль ветра ═════════════ */

const CLOUD_W = 150;
const CLOUD_H = 96;
const CLOUD_ZOOM = 4.2;
let cloudCv: Cv[] | null = null;

function cloudSprites(): Cv[] {
  if (cloudCv) return cloudCv;
  cloudCv = [];
  for (let k = 0; k < 5; k++) {
    const n = new ValueNoise(310 + k * 13);
    const c = mk(CLOUD_W, CLOUD_H);
    const cx = c.getContext('2d')!;
    const img = cx.createImageData(CLOUD_W, CLOUD_H);
    for (let y = 0; y < CLOUD_H; y++)
      for (let x = 0; x < CLOUD_W; x++) {
        const dx = (x - CLOUD_W / 2) / (CLOUD_W / 2);
        const dy = (y - CLOUD_H / 2) / (CLOUD_H / 2);
        const v = n.fbm(x / 22 + k * 5, y / 17, 4) - (dx * dx + dy * dy) * 0.62;
        // мягкий край: плавный переход от 0.22 до 0.5
        const a = Math.max(0, Math.min(1, (v - 0.2) / 0.3));
        const i = (y * CLOUD_W + x) * 4;
        img.data[i] = 10;
        img.data[i + 1] = 20;
        img.data[i + 2] = 52;
        img.data[i + 3] = Math.round(a * a * (3 - 2 * a) * 255);
      }
    cx.putImageData(img, 0, 0);
    cloudCv.push(c);
  }
  return cloudCv;
}

/** позиция центра облачной тени (в мировых пикселях) — общая для рисования и для «света/тени» */
export function cloudShadowSpots(g: Game): { x: number; y: number; w: number; h: number; i: number }[] {
  const W = g.world.w * TW;
  const H = g.world.h * TH;
  const along = W * WIND_DX + H * WIND_DY;
  const perpMin = -W * WIND_DY;
  const perpSpan = W * WIND_DY + H * WIND_DX;
  const margin = CLOUD_W * CLOUD_ZOOM;
  const span = along + margin * 1.6;
  const n = Math.max(5, Math.round((W * H) / 300000) + 2);
  const out: { x: number; y: number; w: number; h: number; i: number }[] = [];
  for (let i = 0; i < n; i++) {
    const sp = 6 + hash2(i, 3, 901) * 4;
    const a = ((((i / n) * span + hash2(i, 1, 902) * span * 0.3 + g.waterT * sp) % span) + span) % span - margin * 0.8;
    const q = perpMin + hash2(i, 2, 903) * perpSpan;
    const x = a * WIND_DX - q * WIND_DY;
    const y = a * WIND_DY + q * WIND_DX;
    const sc = 0.8 + hash2(i, 4, 904) * 0.8;
    out.push({ x, y, w: CLOUD_W * CLOUD_ZOOM * sc, h: CLOUD_H * CLOUD_ZOOM * sc * (0.85 + hash2(i, 5, 905) * 0.4), i });
  }
  return out;
}

/** 0..1: насколько точка мира сейчас в тени облака (грубо — по эллипсам) */
export function cloudShade(g: Game, wx: number, wy: number): number {
  let m = 0;
  for (const c of cloudShadowSpots(g)) {
    const dx = (wx - c.x) / (c.w * 0.36);
    const dy = (wy - c.y) / (c.h * 0.36);
    m = Math.max(m, 1 - Math.min(1, dx * dx + dy * dy));
  }
  return m;
}

export function drawCloudShadows(ctx: CanvasRenderingContext2D, g: Game, left: number, top: number, vw: number, vh: number) {
  const light = lightOf(g);
  const day = Math.max(0, Math.min(1, (light - 0.3) / 0.45));
  const a = (0.07 + day * 0.2) * (1 + rainK(g) * 0.5);
  if (a < 0.02) return;
  const sprites = cloudSprites();
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = Math.min(0.34, a);
  for (const c of cloudShadowSpots(g)) {
    const x = c.x - c.w / 2;
    const y = c.y - c.h / 2;
    if (x > left + vw || x + c.w < left || y > top + vh || y + c.h < top) continue;
    ctx.drawImage(sprites[c.i % sprites.length], x, y, c.w, c.h);
  }
  ctx.restore();
}

/* ───────────── Художественный свет: виньетка, тёплое солнце на закате и рассвете, bloom ночных огней ───────────── */

/** мягкая виньетка по краям экрана — чуть темнее и теплее ночью и на закате */
export function drawSoftVignette(ctx: Ctx, cw: number, ch: number, strength: number, warm: number) {
  const cx = cw / 2;
  const cy = ch / 2;
  const r = Math.hypot(cx, cy);
  const gr = ctx.createRadialGradient(cx, cy * 1.02, r * 0.5, cx, cy, r * 1.02);
  gr.addColorStop(0, 'rgba(20,12,24,0)');
  gr.addColorStop(0.62, `rgba(26,14,20,${0.07 * strength})`);
  gr.addColorStop(1, `rgba(${Math.round(30 + warm * 14)},12,${Math.round(24 - warm * 8)},${0.42 * strength})`);
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, cw, ch);
}

/** тёплый солнечный свет с низкого солнца: сияние с края экрана, медовая дымка и длинные золотые блики */
export function drawSunWarmth(ctx: Ctx, g: Game, cw: number, ch: number, golden: number) {
  if (golden < 0.02) return;
  const morning = g.dayT < 0.5;
  const sx = morning ? 0 : cw;
  const sy = ch * 0.25;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const r = Math.max(cw, ch) * 0.95;
  const gr = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
  gr.addColorStop(0, `rgba(255,170,70,${0.3 * golden})`);
  gr.addColorStop(0.35, `rgba(255,150,60,${0.13 * golden})`);
  gr.addColorStop(1, 'rgba(255,140,50,0)');
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, cw, ch);
  ctx.restore();
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  ctx.fillStyle = `rgba(255,176,92,${0.28 * golden})`;
  ctx.fillRect(0, 0, cw, ch);
  ctx.restore();
}

/** мягкий тёплый bloom вокруг костров, фонарей и светящихся окон ночью (экранные координаты) */
export function drawLightBloom(ctx: Ctx, g: Game, left: number, top: number, s: number, night: number) {
  if (night < 0.05) return;
  const t = g.waterT;
  const cw = g.cw;
  const ch = g.ch;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const bloomAt = (x: number, y: number, r: number, a: number, cool = false) => {
    if (x < -r || y < -r || x > cw + r || y > ch + r) return;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, cool ? `rgba(255,230,170,${a})` : `rgba(255,190,100,${a})`);
    gr.addColorStop(0.4, `rgba(255,150,60,${a * 0.38})`);
    gr.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  const flick = (id: number) => 0.9 + 0.1 * Math.sin(t * 8 + id * 1.7) + 0.03 * Math.sin(t * 21 + id * 4.3);
  for (const b of g.buildings) {
    if (!b.done) continue;
    const d = BUILDINGS[b.type];
    const cx = (b.x + b.w / 2) * TW;
    const by = (b.y + b.h) * TH;
    if (b.type === 'camp' || b.type === 'campfire' || (d.light && d.housing <= 0)) {
      bloomAt((cx - left) * s, (by - 6 - top) * s, (b.type === 'camp' ? 120 : 82) * s * flick(b.id), 0.26 * night);
    } else if (d.housing > 0) {
      bloomAt((cx - left) * s, (by - 12 - top) * s, 44 * s * flick(b.id + 3), 0.14 * night, true);
    }
  }
  for (const l of plazaLanterns(g)) bloomAt((l.x - left) * s, (l.y - 17 - top) * s, 54 * s * flick(l.tx * 7 + l.ty), 0.22 * night, true);
  ctx.restore();
}

/** общий «ламповый» проход: золотой час + виньетка (после основной цветокоррекции) */
export function drawArtLight(ctx: Ctx, g: Game, cw: number, ch: number, golden: number, night: number, light: number) {
  drawSunWarmth(ctx, g, cw, ch, golden);
  const dusk = Math.max(0, 1 - Math.abs(light - 0.45) / 0.3);
  drawSoftVignette(ctx, cw, ch, 0.7 + night * 0.5 + dusk * 0.2, Math.max(golden, dusk));
}
