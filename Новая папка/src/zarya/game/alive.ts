/* ═══════════════════════════════════════════════════════════════════════════
   «Живой пиксельный мир»: мелкие, дешёвые и почти полностью «безсостоятельные»
   анимации зданий, воды, людей, птиц и бабочек. Все функции вызываются только для
   объектов внутри видимой области (проверка вьюпорта делается в вызывающем коде),
   ничего не пишется в сохранения: состояние лежит в WeakMap/модульных массивах.
   ═══════════════════════════════════════════════════════════════════════════ */
import { BUILDINGS, TH, TW } from './data';
import type { Building, Game, Unit } from './game';
import { SPEC_STYLE } from './specbuild';
import { hash2 } from './rng';
import { iceK } from './seasons';
import { goldenK, windAt } from './fx';
import { mk, type Cv } from './sprites';

type Ctx = CanvasRenderingContext2D;

const R = (ctx: Ctx, col: string, x: number, y: number, w: number, h: number) => {
  ctx.fillStyle = col;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
};
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/* ───────────── Классификация построек ───────────── */

interface Cls {
  arch: string;
  home: boolean;
  door: boolean;
  field: boolean;
  garden: boolean;
  bees: boolean;
  steam: boolean;
  temple: boolean;
}
const CLS = new Map<string, Cls>();
const NO_DOOR = new Set(['field', 'garden', 'pasture', 'well', 'palisade', 'stonewall', 'statue', 'dock', 'camp', 'campfire']);
function cls(type: string): Cls {
  let c = CLS.get(type);
  if (c) return c;
  const arch = SPEC_STYLE[type]?.arch ?? BUILDINGS[type]?.arch ?? type;
  const d = BUILDINGS[type];
  c = {
    arch,
    home: (d?.housing ?? 0) > 0 && type !== 'camp',
    door: !NO_DOOR.has(arch) && !NO_DOOR.has(type) && !/bridge|gate|wall|palisade|well|apiary|orchard/.test(type),
    field: type === 'farm' || arch === 'field',
    garden: arch === 'garden' || /orchard|apiary/.test(type),
    bees: /apiary/.test(type) || arch === 'garden',
    steam: arch === 'bath' || /bath|bakery/.test(type),
    temple: arch === 'temple' || /shrine|temple|cathedral/.test(type),
  };
  CLS.set(type, c);
  return c;
}

/** цвет и размер дыма по типу производства */
export function smokeStyle(type: string): { color: string; size: number; grow: number; life: number; vy: number; dark: boolean } {
  const c = cls(type);
  if (c.steam) return { color: 'rgba(250,250,255,0.78)', size: 2, grow: 5, life: 2.6, vy: -8.5, dark: false };
  if (/foundry|smelter|kiln|brickyard|glass/.test(type) || /^(foundry|smelter)$/.test(c.arch)) return { color: 'rgba(118,118,128,0.82)', size: 3, grow: 5.5, life: 3.2, vy: -6.5, dark: false };
  if (/forge|factory|steamsaw|coalpit|drillrig/.test(type) || /^(forge|factory)$/.test(c.arch)) return { color: 'rgba(52,48,56,0.8)', size: 2, grow: 5, life: 3, vy: -7.5, dark: true };
  return { color: 'rgba(214,214,226,0.65)', size: 2, grow: 4, life: 2.8, vy: -7, dark: false };
}

/* ───────────── Состояние зданий ───────────── */

interface BS {
  done: boolean;
  born: number;
  landed: boolean;
  wave: number;
  door: number;
  smokeT: number;
  pulse: number;
}
const BST = new WeakMap<Building, BS>();
function bs(g: Game, b: Building): BS {
  let s = BST.get(b);
  if (!s) {
    s = { done: b.done, born: !b.done && b.progress < 0.06 ? g.waterT : -99, landed: false, wave: -99, door: 0, smokeT: b.smokeT, pulse: 0 };
    BST.set(b, s);
  }
  return s;
}

const goldCache = new WeakMap<Cv, Cv>();
function goldOf(sp: Cv): Cv {
  let c = goldCache.get(sp);
  if (!c) {
    c = mk(sp.width, sp.height);
    const x = c.getContext('2d')!;
    x.drawImage(sp as CanvasImageSource, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = '#ffd95a';
    x.fillRect(0, 0, sp.width, sp.height);
    goldCache.set(sp, c);
  }
  return c;
}

function dust(g: Game, b: Building) {
  const cx = (b.x + b.w / 2) * TW;
  const y = (b.y + b.h) * TH - 1;
  for (let i = 0; i < 9; i++) {
    const x = b.x * TW + Math.random() * b.w * TW;
    g.particles.push({ x, y, vx: (x - cx) * 0.7 + (Math.random() - 0.5) * 3, vy: -2 - Math.random() * 3, life: 0.8, max: 0.8, color: 'rgba(206,190,150,0.7)', size: 2, grav: 0, grow: 3 });
  }
}

/** смещение здания вверх: «падение» с высоты 6 px и пружинистый отскок при закладке */
export function aliveLift(g: Game, b: Building): number {
  const s = bs(g, b);
  if (b.done && !s.done) {
    s.done = true;
    s.wave = g.waterT;
  }
  if (s.born < -50) return 0;
  const u = (g.waterT - s.born) / 0.75;
  if (u >= 1) return 0;
  if (u < 0) return 6;
  let off: number;
  if (u < 0.45) {
    const q = u / 0.45;
    off = 6 * (1 - q * q);
  } else {
    if (!s.landed) {
      s.landed = true;
      dust(g, b);
    }
    const v = (u - 0.45) / 0.55;
    off = 1.7 * Math.sin(v * Math.PI) * (1 - v);
  }
  return Math.round(off);
}

/* ───────────── Двери и общие «кадровые» хуки ───────────── */

const DOORS = new Map<number, Building>();
const ZONE = new WeakMap<Unit, Building | null>();
const SLEEP = new WeakMap<Unit, boolean>();
const NEAR: [number, number][] = [[0, 0], [-1, 0], [1, 0], [0, 1], [0, -1]];
const CHOP_SW = new WeakMap<Unit, number>();
const CHOP_CD = new Map<number, number>();

function openDoor(g: Game, b: Building) {
  bs(g, b).door = 0.4;
}

export function aliveFrame(g: Game, left: number, top: number, vw: number, vh: number) {
  const t = g.waterT;
  DOORS.clear();
  for (const b of g.buildings) {
    if (!b.done) continue;
    const px = b.x * TW;
    if (px + b.w * TW < left - 8 || px > left + vw + 8) continue;
    const py = b.y * TH;
    if (py + b.h * TH < top - 8 || py > top + vh + 12) continue;
    if (!cls(b.type).door) continue;
    const dxT = b.x + (b.w >> 1);
    const dyT = b.y + b.h;
    for (const [ax, ay] of NEAR) DOORS.set((dyT + ay) * 4096 + dxT + ax, b);
  }
  const lists = [g.units, g.guards];
  for (const list of lists) {
    for (const u of list) {
      if (u.spawn > 0) continue;
      if (DOORS.size) {
        const cur = u.sleeping ? null : (DOORS.get(Math.floor(u.y) * 4096 + Math.floor(u.x)) ?? null);
        const prev = ZONE.get(u);
        if (prev !== cur) {
          ZONE.set(u, cur);
          if (cur && (u.moving || prev === undefined ? u.moving : true)) openDoor(g, cur);
          else if (prev) openDoor(g, prev);
        }
      }
      const sl = !!u.sleeping;
      const ps = SLEEP.get(u);
      if (ps !== sl) {
        SLEEP.set(u, sl);
        if (ps !== undefined && u.home !== undefined) {
          const hb = g.buildings.find((q) => q.id === u.home);
          if (hb) openDoor(g, hb);
        }
      }
      // лесоруб начал стучать по дереву — птицы взлетают с кроны
      if (u.phase === 'work' && u.task?.type === 'chop') {
        const sw = u.swing;
        const ps2 = CHOP_SW.get(u);
        CHOP_SW.set(u, sw);
        if (ps2 !== undefined && Math.floor(sw) !== Math.floor(ps2)) {
          const key = u.task.ty * 4096 + u.task.tx;
          const last = CHOP_CD.get(key) ?? -99;
          if (t - last > 28 && hash2(u.task.tx, u.task.ty, Math.floor(t / 28)) < 0.55) {
            CHOP_CD.set(key, t);
            flushBirds(g, u.task.tx * TW + TW / 2, u.task.ty * TH - 6);
          }
        }
      }
    }
  }
  if (CHOP_CD.size > 200) CHOP_CD.clear();
}

/* ───────────── Здания ───────────── */

const wob = (t: number, ph: number, sp = 1) => Math.sin(t * sp + ph);

export function aliveBuilding(ctx: Ctx, g: Game, b: Building, dx: number, dy: number, s: Cv) {
  const st = bs(g, b);
  const t = g.waterT;
  if (!b.done) return;
  const c = cls(b.type);
  const w = s.width;
  const h = s.height;
  const cx = dx + w / 2;
  const base = dy + h;
  const night = g.nightK;
  const ice = iceK(g);
  const hh = hash2(b.x, b.y, 301);

  // золотая волна сияния по готовому зданию снизу вверх
  const wu = (t - st.wave) / 1.15;
  if (wu >= 0 && wu < 1) {
    const yy = Math.round(h * (1 - wu));
    ctx.globalAlpha = 0.8 * Math.sin(wu * Math.PI);
    const y0 = Math.max(0, yy - 4);
    ctx.drawImage(goldOf(s) as CanvasImageSource, 0, y0, w, Math.min(8, h - y0), dx, dy + y0, w, Math.min(8, h - y0));
    ctx.globalAlpha = 1;
    for (let i = 0; i < 3; i++) {
      const a = (wu * 5 + i * 0.7) % 1;
      R(ctx, a < 0.5 ? '#fff6c0' : '#ffd95a', dx + 2 + ((i * 7 + Math.floor(wu * 20)) % Math.max(4, w - 4)), dy + yy - 2 - a * 6, 1, 1);
    }
  }

  // трубы «дышат» в такт выходу клуба дыма
  const sm = g.bspr.smoke[b.type];
  if (sm) {
    if (b.smokeT > st.smokeT + 0.05) st.pulse = 0.36;
    st.smokeT = b.smokeT;
    if (st.pulse > 0) {
      const k = st.pulse / 0.36;
      st.pulse -= g.fdt;
      const x = dx + sm.x;
      const y = dy + sm.y;
      R(ctx, '#6a5048', x - 1, y + 1, 3, 1);
      if (k > 0.45) R(ctx, '#b48a74', x - 1, y + 1, 3, 1);
      R(ctx, '#4a3830', x - 1, y + 2, 1, 1);
      R(ctx, '#4a3830', x + 1, y + 2, 1, 1);
    }
  }

  // пар над баней и пекарней
  if (c.steam) {
    const sx = sm ? dx + sm.x + 0.5 : cx;
    const sy = sm ? dy + sm.y : dy + 4;
    for (let i = 0; i < 7; i++) {
      const ph = (t * 0.36 + i / 7 + hh) % 1;
      const x = sx + Math.sin(ph * 6 + i * 2.1) * 2.5 + ph * 7 * (0.3 + windAt(g, sx, sy));
      const y = sy - ph * 24;
      const sz = 2 + Math.round(ph * 4);
      ctx.globalAlpha = 0.55 * Math.sin(Math.min(1, ph * 1.15) * Math.PI) * (1 - night * 0.3);
      R(ctx, '#ffffff', x - sz / 2, y - sz / 2, sz, Math.max(1, sz - 1));
      R(ctx, '#e6eefc', x - sz / 2, y + sz / 2 - 1, sz, 1);
    }
    ctx.globalAlpha = 1;
  }

  // благословение: золотые искры над святилищем и храмом
  if (c.temple) {
    for (let i = 0; i < 8; i++) {
      const ph = (t * 0.11 + i * 0.125 + hh) % 1;
      const x = cx + Math.sin(ph * 5 + i * 1.7) * (5 + w * 0.12);
      const y = dy + 8 - ph * 38;
      const a = Math.sin(ph * Math.PI);
      ctx.globalAlpha = a * 0.95;
      R(ctx, i % 2 ? '#ffe27a' : '#fff2b0', x, y, 1, 1);
      if (a > 0.75) {
        R(ctx, '#ffe27a', x - 1, y, 1, 1);
        R(ctx, '#ffe27a', x + 1, y, 1, 1);
        R(ctx, '#ffe27a', x, y - 1, 1, 1);
        R(ctx, '#ffe27a', x, y + 1, 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  // поля: колосья колышутся волнами по ветру с золотистыми переливами
  if (c.field) {
    const x0 = b.x * TW;
    const y0 = b.y * TH;
    const ww = b.w * TW;
    const hgt = b.h * TH;
    const wind = 0.6 + windAt(g, x0, y0);
    for (let yy = 3; yy < hgt - 1; yy += 4) {
      for (let xx = 2; xx < ww - 1; xx += 3) {
        const ph = (x0 + xx) * 0.105 + (y0 + yy) * 0.06 - t * 2.1 * wind;
        const v = Math.sin(ph);
        if (v < 0.55) continue;
        const k = (v - 0.55) / 0.45;
        ctx.globalAlpha = 0.25 + k * 0.55;
        const sway = v > 0.88 ? 1 : 0;
        R(ctx, k > 0.7 ? '#fff0a0' : '#f0cf5a', x0 + xx + sway, y0 + yy - 1, 1, 2);
      }
    }
    ctx.globalAlpha = 1;
  }

  // сады и пасеки: качаются яблоки, падает лепесток, пчёлы летят «восьмёркой»
  if (c.garden) {
    const n = 4;
    for (let i = 0; i < n; i++) {
      const ax = dx + 4 + Math.floor(hash2(b.x + i, b.y, 311) * Math.max(4, w - 8));
      const ay = dy + 5 + Math.floor(hash2(b.x, b.y + i, 312) * Math.max(4, h * 0.45));
      const sw = Math.round(wob(t, i * 1.9 + hh * 6, 2.2) * 0.8);
      if (/apiary/.test(b.type)) break;
      R(ctx, '#d8302a', ax + sw, ay, 2, 2);
      R(ctx, '#ff8a7a', ax + sw, ay, 1, 1);
    }
    for (let i = 0; i < 2; i++) {
      const ph = (t * 0.22 + i * 0.5 + hh * 3) % 1;
      if (ph > 0.85) continue;
      const x = dx + 6 + Math.floor(hash2(b.x, i, 313) * Math.max(4, w - 12)) + Math.sin(ph * 9) * 3;
      const y = dy + 6 + ph * (h - 10);
      ctx.globalAlpha = 1 - ph;
      R(ctx, i ? '#ffd0e0' : '#9ad060', x, y, 1, 1);
      R(ctx, '#ffffff', x + 1, y, 1, 1);
    }
    ctx.globalAlpha = 1;
    if (c.bees) {
      const cy = dy + h * 0.55;
      for (let i = 0; i < 3; i++) {
        const a = t * 2.4 + i * 2.1 + hh * 9;
        const x = cx + Math.sin(a) * (8 + i * 2);
        const y = cy + Math.sin(a * 2) * (3.5 + i);
        R(ctx, '#2a1c10', x, y, 1, 1);
        R(ctx, '#ffd23a', x + 1, y, 1, 1);
        R(ctx, Math.floor(t * 24 + i) & 1 ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.4)', x, y - 1, 2, 1);
      }
    }
  }

  // жилые дома: огоньки в окнах переливаются, изредка мелькает силуэт жителя
  if (c.home && night > 0.25 && w >= 20) {
    for (const sxk of [-0.27, 0.27]) {
      const wx = (b.x + b.w / 2) * TW + sxk * b.w * TW;
      const wy = base - 13;
      const fl = 0.5 + 0.5 * Math.sin(t * 1.4 + b.id * 1.3 + sxk * 9) * Math.sin(t * 0.37 + b.id);
      ctx.globalAlpha = night * (0.28 + fl * 0.3);
      R(ctx, fl > 0.5 ? '#ffe39a' : '#ffb85a', wx - 1, wy - 1, 3, 3);
      ctx.globalAlpha = 1;
      const q = (t * 0.1 + hash2(b.id, sxk > 0 ? 1 : 0, 321) * 9) % 1;
      if (q < 0.075) {
        const m = q / 0.075;
        ctx.globalAlpha = night * Math.sin(m * Math.PI) * 0.9;
        const sx = wx - 1 + Math.round(m * 2);
        R(ctx, '#3a2412', sx, wy - 1, 1, 1);
        R(ctx, '#2a1a0e', sx, wy, 1, 2);
        ctx.globalAlpha = 1;
      }
    }
  }

  // дверь приоткрывается на 0.4 с: тёплая полоска света на пороге
  if (st.door > 0) {
    const k = clamp01(st.door / 0.4);
    st.door -= g.fdt;
    const k2 = Math.sin(k * Math.PI * 0.5 + 0.2);
    ctx.globalAlpha = 0.85 * Math.min(1, k2);
    const dxp = Math.round(cx) - 1;
    R(ctx, '#ffd88a', dxp, base - 7, 2, 6);
    R(ctx, '#fff2c8', dxp, base - 7, 1, 6);
    R(ctx, '#3a2412', dxp + 2, base - 7, 1, 6);
    ctx.globalAlpha = 0.4 * k2;
    R(ctx, '#ffd070', dxp - 2, base - 1, 7, 1);
    R(ctx, '#ffc050', dxp - 1, base, 5, 1);
    ctx.globalAlpha = 1;
  }

  // зима: сосульки сверкают, позёмка срывается с крыш
  if (ice > 0.4 && c.home && w >= 20) {
    const gu = Math.max(0, Math.sin(t * 0.37 + 1.3) * Math.sin(t * 0.11) - 0.15) / 0.85;
    if (gu > 0.08) {
      for (let i = 0; i < 6; i++) {
        const ph = (t * 1.1 + i / 6 + hh) % 1;
        const x = dx + w * 0.25 + ph * w * 0.9;
        const y = dy + h * 0.34 + ph * 9 + Math.sin(ph * 7 + i) * 1.5;
        ctx.globalAlpha = gu * (1 - ph) * ice * 0.9;
        R(ctx, '#ffffff', x, y, ph < 0.5 ? 2 : 1, 1);
      }
      ctx.globalAlpha = 1;
    }
    const gp = (t * 0.45 + hh * 5) % 1;
    if (gp < 0.22 && hash2(b.x, Math.floor(t * 0.45 + hh * 5), 331) < 0.5) {
      const gx = dx + 4 + Math.floor(hash2(b.y, b.x, 332) * (w - 8));
      ctx.globalAlpha = Math.sin((gp / 0.22) * Math.PI) * 0.95;
      R(ctx, '#ffffff', gx, dy + h * 0.5, 1, 1);
      R(ctx, '#ffffff', gx - 1, dy + h * 0.5, 3, 1);
      R(ctx, '#ffffff', gx, dy + h * 0.5 - 1, 1, 3);
      ctx.globalAlpha = 1;
    }
  }
}

/* ───────────── Люди: поза покоя и блики металла ───────────── */

interface IS {
  idle: number;
}
const IST = new WeakMap<Unit, IS>();
const TK = { kind: 0, s: 0, face: 1, fx: 0, fy: 0, sold: false, show: false };
const isSoldier = (u: Unit) => u.role === 'soldier' || u.role === 'guard' || !!u.cb;

export function unitIdleBegin(ctx: Ctx, g: Game, u: Unit): boolean {
  if (u.sleeping || u.spawn > 0 || u.sel) return false;
  let s = IST.get(u);
  if (!s) {
    s = { idle: 0 };
    IST.set(u, s);
  }
  const standing = !u.moving && u.task?.type === 'idle' && u.phase !== 'work' && !u.cb && !u.flee;
  if (!standing) {
    s.idle = 0;
    return false;
  }
  s.idle += g.fdt;
  if (s.idle < 2) return false;
  const c = s.idle - 2 + u.id * 0.37;
  const SLOT = 3.4;
  const n = Math.floor(c / SLOT);
  const sold = isSoldier(u);
  const kind = Math.floor(hash2(u.id, n, 91) * (sold ? 3 : 4));
  const loc = (c % SLOT) / SLOT;
  if (loc > 0.85) return false;
  const q = loc / 0.85;
  TK.kind = kind;
  TK.s = q;
  TK.sold = sold;
  TK.face = u.fx === 3 || u.dir === 3 ? -1 : 1;
  TK.fx = u.x * TW;
  TK.fy = u.y * TH;
  TK.show = true;
  const fx = Math.round(TK.fx);
  const fy = Math.round(TK.fy);
  ctx.save();
  if (sold) {
    if (kind === 1) {
      // опирается на копьё / щит: лёгкий наклон
      const lean = Math.sin(Math.min(1, q * 3) * Math.PI * 0.5) * (q > 0.85 ? 0 : 1);
      ctx.translate(fx, fy);
      ctx.transform(1, 0, -0.09 * TK.face * lean, 1 - 0.01 * lean, 0, 0);
      ctx.translate(-fx, -fy);
    } else if (kind === 2) {
      ctx.translate(Math.round(Math.sin(q * Math.PI * 2)), 0);
    }
  } else if (kind === 0) {
    const e = Math.sin(q * Math.PI);
    ctx.translate(fx, fy);
    ctx.scale(1 - 0.02 * e, 1 + 0.06 * e);
    ctx.translate(-fx, -fy);
  } else if (kind === 1) {
    if (q > 0.28 && q < 0.62) {
      ctx.translate(fx, 0);
      ctx.scale(-1, 1);
      ctx.translate(-fx, 0);
    }
  } else if (kind === 3) {
    ctx.translate(Math.round(Math.sin(q * Math.PI * 2)), 0);
  }
  return true;
}

export function unitIdleEnd(ctx: Ctx, on: boolean) {
  if (!on) return;
  ctx.restore();
  const fx = Math.round(TK.fx);
  const fy = Math.round(TK.fy);
  const q = TK.s;
  const f = TK.face;
  const skin = '#f1c9a0';
  if (TK.sold) {
    if (TK.kind === 0 && q > 0.2 && q < 0.8) {
      const m = Math.sin(q * Math.PI * 6) > 0 ? 0 : 1;
      R(ctx, skin, fx + f * 2, fy - 15 + m, 2, 2);
      R(ctx, 'rgba(255,255,255,0.8)', fx + f * 1, fy - 17, 1, 1);
    }
  } else if (TK.kind === 0 && q > 0.25 && q < 0.7) {
    R(ctx, skin, fx - 3, fy - 17 - Math.round(Math.sin(q * Math.PI) * 1), 1, 2);
    R(ctx, skin, fx + 2, fy - 17 - Math.round(Math.sin(q * Math.PI) * 1), 1, 2);
  } else if (TK.kind === 2 && q > 0.15 && q < 0.85) {
    const sw = Math.round(Math.sin(q * Math.PI * 7));
    R(ctx, skin, fx + f * 3, fy - 14 + (sw > 0 ? 0 : 1), 2, 1);
    R(ctx, skin, fx + f * 3 + (sw > 0 ? 0 : f), fy - 13, 1, 2);
    if (q > 0.7) {
      ctx.globalAlpha = 1 - (q - 0.7) / 0.15;
      R(ctx, '#bfe8ff', fx - f * 3, fy - 13 + Math.round((q - 0.7) * 30), 1, 1);
      ctx.globalAlpha = 1;
    }
  }
}

function star(ctx: Ctx, x: number, y: number, q: number, col: string) {
  const a = Math.sin(q * Math.PI);
  ctx.globalAlpha = a;
  R(ctx, '#ffffff', x, y, 1, 1);
  const r = a > 0.55 ? 2 : 1;
  R(ctx, col, x - r, y, r, 1);
  R(ctx, col, x + 1, y, r, 1);
  R(ctx, col, x, y - r, 1, r);
  R(ctx, col, x, y + 1, 1, r);
  ctx.globalAlpha = 1;
}

/** яркий пиксельный блик по стали и золоту раз в 3–4 секунды */
export function unitGlints(ctx: Ctx, g: Game, u: Unit) {
  if (u.sleeping || u.spawn > 0) return;
  const armed = isSoldier(u) || !!u.gear?.armor || u.role === 'lord';
  if (!armed) return;
  const per = 3.4 + hash2(u.id, 3, 7) * 0.8;
  const tt = g.waterT + u.id * 0.77;
  const p = tt % per;
  if (p > 0.24) return;
  const n = Math.floor(tt / per);
  const face = u.fx === 3 || u.dir === 3 ? -1 : 1;
  const fx = Math.round(u.x * TW);
  const fy = Math.round(u.y * TH);
  const spot = Math.floor(hash2(u.id, n, 17) * 3);
  const gold = u.role === 'lord' || !!u.hero;
  const q = p / 0.24;
  if (spot === 0) star(ctx, fx, fy - 16, q, gold ? '#ffe27a' : '#dff2ff');
  else if (spot === 1) star(ctx, fx + face * 5, fy - 9, q, '#eef6ff');
  else star(ctx, fx - face * 2, fy - 9, q, gold ? '#ffe27a' : '#cfe6ff');
}

/* ───────────── Вода, бабочки, птицы ───────────── */

/** переливающиеся солнечные зайчики на воде */
export function drawWaterSparkles(ctx: Ctx, g: Game, c0: number, c1: number, r0: number, r1: number) {
  const w = g.world;
  const t = g.waterT;
  const night = g.nightK;
  const gold = goldenK(g);
  const ice = iceK(g);
  if (ice > 0.8) return;
  const col = night > 0.55 ? '#bcd4ff' : gold > 0.35 ? '#ffe0a0' : '#ffffff';
  const col2 = night > 0.55 ? '#8aa8e8' : gold > 0.35 ? '#ffb860' : '#d8f4ff';
  for (let ty = r0; ty <= r1; ty++) {
    const row = ty * w.w;
    for (let tx = c0; tx <= c1; tx++) {
      if (w.biome[row + tx] > 1) continue;
      const h = hash2(tx, ty, 901);
      if (h > 0.2) continue;
      const p = (t * 0.65 + h * 60) % 1;
      if (p > 0.42) continue;
      const a = Math.sin((p / 0.42) * Math.PI);
      const x = tx * TW + Math.floor(hash2(tx, ty, 902) * 12) + Math.floor(p * 2);
      const y = ty * TH + Math.floor(hash2(ty, tx, 903) * 9);
      ctx.globalAlpha = a * (night > 0.55 ? 0.55 : 0.9) * (1 - ice);
      R(ctx, col, x, y, 2, 1);
      if (a > 0.7) {
        R(ctx, col2, x - 1, y, 1, 1);
        R(ctx, col2, x + 2, y, 1, 1);
        R(ctx, col, x, y - 1, 1, 1);
        R(ctx, col2, x + 1, y + 1, 1, 1);
      }
    }
  }
  ctx.globalAlpha = 1;
}

/** «круги по воде» у кувшинки: под ней проплывает рыба */
export function lilyRipples(ctx: Ctx, tx: number, ty: number, X: number, _Y: number, t: number, lx: number, ly: number, vis: number) {
  const h = hash2(tx, ty, 940);
  const cyc = (t * 0.14 + h * 9) % 1;
  if (cyc > 0.34) return;
  const q = cyc / 0.34;
  const fxp = X - 2 + q * (TW + 4);
  const fyp = ly + 3 + Math.sin(q * 6 + h * 9) * 1.5;
  ctx.globalAlpha = 0.4 * vis * Math.sin(q * Math.PI);
  R(ctx, '#12405c', fxp, fyp, 3, 1);
  R(ctx, '#12405c', fxp + (h < 0.5 ? 3 : -1), fyp - 1, 1, 3);
  const d = Math.abs(fxp - (lx + 2.5));
  if (d < 6) {
    const k = (6 - d) / 6;
    const rr = 2 + Math.round((1 - k) * 4 + q * 2);
    ctx.globalAlpha = 0.7 * k * vis;
    const cx = Math.round(lx + 2.5);
    const cy = Math.round(ly + 1);
    R(ctx, '#e8fbff', cx - rr, cy, 1, 1);
    R(ctx, '#e8fbff', cx + rr, cy, 1, 1);
    R(ctx, '#e8fbff', cx - rr + 1, cy - 1, Math.max(1, Math.min(3, rr - 1)), 1);
    R(ctx, '#e8fbff', cx - rr + 1, cy + 1, Math.max(1, Math.min(3, rr - 1)), 1);
    R(ctx, '#e8fbff', cx + rr - 3, cy - 1, Math.max(1, Math.min(3, rr - 1)), 1);
    R(ctx, '#e8fbff', cx + rr - 3, cy + 1, Math.max(1, Math.min(3, rr - 1)), 1);
  }
  ctx.globalAlpha = 1;
}

/** пушинки рогоза летят по ветру */
export function cattailFluff(ctx: Ctx, g: Game, x: number, y: number, seed: number) {
  const t = g.waterT;
  const ph = (t * 0.15 + hash2(seed, 5, 950) * 9) % 1;
  if (ph > 0.5) return;
  const q = ph / 0.5;
  const wind = 0.6 + windAt(g, x, y);
  ctx.globalAlpha = (1 - q) * 0.9;
  R(ctx, '#fff8ea', x + q * 16 * wind, y - q * 10 + Math.sin(q * 11 + seed) * 2, 1, 1);
  ctx.globalAlpha = 1;
}

const BFLY = ['#ffb84a', '#7ad0ff', '#ff8ad8', '#fff08a'];
/** бабочки садятся на ягодные кусты и складывают крылышки */
export function drawLandingButterflies(ctx: Ctx, g: Game, c0: number, c1: number, r0: number, r1: number) {
  if (g.nightK > 0.55 || iceK(g) > 0.3) return;
  const w = g.world;
  const t = g.waterT;
  for (let ty = r0; ty <= r1; ty++) {
    const row = ty * w.w;
    for (let tx = c0; tx <= c1; tx++) {
      const o = w.objs[row + tx];
      if (!o || o.kind !== 'bush' || o.amount <= 0) continue;
      const h = hash2(tx, ty, 911);
      if (h > 0.4) continue;
      const ph = h * 60;
      const p = (t + ph) % 9;
      const col = BFLY[Math.floor(hash2(ty, tx, 912) * 4)];
      const bx = tx * TW + TW / 2;
      const by = ty * TH + 4;
      if (p < 6) {
        const r = p < 5 ? 10 : 10 * (6 - p);
        const a = t * 1.25 + ph;
        const x = bx + Math.cos(a) * r;
        const y = by - 3 + Math.sin(a * 1.7) * r * 0.5 - (p < 5 ? 2 : 0);
        const f = Math.floor(t * 14 + ph) & 1;
        R(ctx, col, x - 1, y - (f ? 1 : 0), 1, f ? 2 : 1);
        R(ctx, col, x + 1, y - (f ? 1 : 0), 1, f ? 2 : 1);
        R(ctx, '#2a1c10', x, y, 1, 1);
      } else {
        const open = Math.sin(t * 2.2 + ph) > 0.82;
        const x = bx + Math.round(Math.sin(h * 20) * 2);
        if (open) {
          R(ctx, col, x - 1, by - 8, 1, 2);
          R(ctx, col, x + 1, by - 8, 1, 2);
          R(ctx, '#2a1c10', x, by - 7, 1, 1);
        } else {
          R(ctx, col, x, by - 9, 1, 3);
          R(ctx, '#2a1c10', x, by - 6, 1, 1);
        }
      }
    }
  }
}

interface Bird {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  ph: number;
}
let FLOCK: Bird[] = [];

export function flushBirds(g: Game, x: number, y: number) {
  const n = 3 + Math.floor(Math.random() * 3);
  const dir = windAt(g, x, y) > 0.3 ? 1 : Math.random() < 0.5 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    FLOCK.push({ x: x + (Math.random() - 0.5) * 8, y: y + Math.random() * 3, vx: dir * (14 + Math.random() * 12), vy: -(16 + Math.random() * 12), age: 0, life: 3.4 + Math.random() * 1.2, ph: Math.random() * 6 });
  }
  if (FLOCK.length > 24) FLOCK = FLOCK.slice(-24);
}

export function drawFlock(ctx: Ctx, g: Game, left: number, top: number, vw: number, vh: number) {
  if (!FLOCK.length) return;
  const dt = Math.min(0.05, g.fdt || 0.016);
  const dark = g.nightK > 0.5 ? '#161620' : '#2a2a34';
  for (let i = FLOCK.length - 1; i >= 0; i--) {
    const b = FLOCK[i];
    b.age += dt;
    if (b.age > b.life) {
      FLOCK.splice(i, 1);
      continue;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.vy = Math.min(b.vy + 6 * dt, -4 + Math.sin(b.age * 2 + b.ph) * 3);
    if (b.x < left - 20 || b.x > left + vw + 20 || b.y < top - 40 || b.y > top + vh + 20) continue;
    const f = Math.floor(b.age * 11 + b.ph) & 1;
    const x = Math.round(b.x);
    const y = Math.round(b.y);
    ctx.globalAlpha = Math.min(1, (b.life - b.age) * 1.2);
    R(ctx, dark, x, y, 1, 1);
    if (f) {
      R(ctx, dark, x - 1, y - 1, 1, 1);
      R(ctx, dark, x + 1, y - 1, 1, 1);
    } else {
      R(ctx, dark, x - 2, y, 1, 1);
      R(ctx, dark, x + 2, y, 1, 1);
    }
  }
  ctx.globalAlpha = 1;
}
