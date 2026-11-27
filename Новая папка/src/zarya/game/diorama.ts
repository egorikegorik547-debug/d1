/* ═══════════════════════════════════════════════════════════════════════════
   Живая столица-диорама для фона главного меню (g.mode === 'menu').
   Постройки и поселенцы создаются поверх только что сгенерированной карты;
   снимок world.blocked / world.objs позволяет полностью откатить мир перед
   стартом новой игры или загрузкой сохранения — совместимость сохранена.
   ═══════════════════════════════════════════════════════════════════════════ */
import { BUILDINGS, DAY_LENGTH, TH, TW } from './data';
import type { Building, Game, Unit } from './game';
import type { Pet } from './extra';
import type { Obj } from './worldgen';
import { ensureTechSprites } from './bsprites2';
import { hash2 } from './rng';
import { rainK, SEASON_DAYS } from './seasons';
import { smokeStyle } from './alive';
import { mk, type Cv } from './sprites';

type Ctx = CanvasRenderingContext2D;
type Pt = { x: number; y: number };

export type DioScene = 'noon' | 'sunset' | 'night' | 'rain' | 'winter';

interface Act {
  u: Unit;
  mode: 'walk' | 'work' | 'talk' | 'play' | 'guard';
  home: Pt;
  r: number;
  goal: Pt | null;
  wait: number;
  spd: number;
  carry: boolean;
  a?: Pt;
  b?: Pt;
  leg: number;
}
interface PetAct {
  p: Pet;
  home: Pt;
  r: number;
}
interface Boat {
  x: number;
  y: number;
  ph: number;
  dir: number;
}
interface Lamp {
  x: number;
  y: number;
}

export interface DioState {
  snapB: Uint8Array;
  snapO: (Obj | null)[];
  acts: Act[];
  pets: PetAct[];
  boats: Boat[];
  lamps: Lamp[];
  cx: number;
  cy: number;
  t: number;
  emberT: number;
  occ: Set<number>;
  plaza: { x: number; y: number; w: number; h: number } | null;
  scale0: number;
}

/* ───────────── Сцены: погода и время суток ───────────── */

export const DIO_SCENES: { id: DioScene; icon: string; name: string }[] = [
  { id: 'noon', icon: '☀️', name: 'Полдень' },
  { id: 'sunset', icon: '🌅', name: 'Золотой закат' },
  { id: 'night', icon: '🌙', name: 'Ночь и огни' },
  { id: 'rain', icon: '🌧️', name: 'Осенний ливень' },
  { id: 'winter', icon: '❄️', name: 'Зимняя сказка' },
];

export function setDioScene(g: Game, scene: DioScene) {
  g.dioScene = scene;
  const season = (idx: number, day: number) => (SEASON_DAYS * idx + day) * DAY_LENGTH;
  if (scene === 'noon') {
    g.time = season(1, 3.2);
    g.dayT = 0.5;
  } else if (scene === 'sunset') {
    g.time = season(1, 4.1);
    g.dayT = 0.79;
  } else if (scene === 'night') {
    g.time = season(1, 3.6);
    g.dayT = 0.97;
  } else if (scene === 'rain') {
    // подбираем момент осени с самым сильным ливнем
    let best = season(2, 3);
    let bk = -1;
    for (let k = 0; k < 60; k++) {
      g.time = season(2, 2 + k * 0.1);
      const r = rainK(g);
      if (r > bk) {
        bk = r;
        best = g.time;
      }
    }
    g.time = best;
    g.dayT = 0.56;
  } else {
    g.time = season(3, 3.4);
    g.dayT = 0.52;
  }
}

/* ───────────── Построение ───────────── */

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function land(g: Game, x: number, y: number) {
  const w = g.world;
  return x >= 2 && y >= 2 && x < w.w - 2 && y < w.h - 2 && w.biome[y * w.w + x] > 1;
}

function fits(g: Game, d: DioState, x: number, y: number, bw: number, bh: number, margin: number) {
  const w = g.world;
  for (let yy = y - margin; yy < y + bh + margin; yy++)
    for (let xx = x - margin; xx < x + bw + margin; xx++) {
      if (!land(g, xx, yy)) return false;
      if (d.occ.has(yy * w.w + xx)) return false;
    }
  return true;
}

function put(g: Game, d: DioState, type: string, ox: number, oy: number, margin = 1): Building | null {
  const def = BUILDINGS[type];
  if (!def || !g.bspr.cv[type]) return null;
  for (let r = 0; r <= 8; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = Math.round(d.cx + ox - def.w / 2) + dx;
        const y = Math.round(d.cy + oy - def.h / 2) + dy;
        if (!fits(g, d, x, y, def.w, def.h, margin)) continue;
        const b = g.addBuilding(type, x, y, true);
        for (let yy = y; yy < y + def.h; yy++) for (let xx = x; xx < x + def.w; xx++) d.occ.add(yy * g.world.w + xx);
        b.smokeT = Math.random() * 2;
        return b;
      }
  return null;
}

function clearTrees(g: Game, cx: number, cy: number, rx: number, ry: number) {
  const w = g.world;
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      if (x < 1 || y < 1 || x >= w.w - 1 || y >= w.h - 1) continue;
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 > 1) continue;
      const i = y * w.w + x;
      const o = w.objs[i];
      if (o && o.kind !== 'bush') {
        w.objs[i] = null;
        w.blocked[i] = 0;
      }
    }
}

function clearPt(g: Game, d: DioState, x: number, y: number) {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  const i = ty * g.world.w + tx;
  return land(g, tx, ty) && !d.occ.has(i) && !g.world.objs[i];
}

function lineClear(g: Game, d: DioState, a: Pt, b: Pt) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.5);
  for (let i = 1; i <= n; i++) {
    const k = i / n;
    if (!clearPt(g, d, a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k)) return false;
  }
  return true;
}

function freePt(g: Game, d: DioState, c: Pt, r: number, from?: Pt): Pt | null {
  for (let k = 0; k < 14; k++) {
    const a = Math.random() * Math.PI * 2;
    const rr = Math.sqrt(Math.random()) * r;
    const p = { x: c.x + Math.cos(a) * rr, y: c.y + Math.sin(a) * rr * 0.8 };
    if (!clearPt(g, d, p.x, p.y)) continue;
    if (from && !lineClear(g, d, from, p)) continue;
    return p;
  }
  return null;
}

export function clearDiorama(g: Game) {
  const d = g.dio;
  if (!d) return;
  const w = g.world;
  w.blocked.set(d.snapB);
  w.objs = d.snapO.slice();
  g.units = [];
  g.guards = [];
  g.buildings = [];
  g.particles = [];
  if (g.x2) g.x2.pets = [];
  g.marked.clear();
  g.dio = null;
  g.scale = d.scale0;
  g.time = 0;
}

export function buildDiorama(g: Game) {
  clearDiorama(g);
  const w = g.world;
  const d: DioState = {
    snapB: w.blocked.slice(),
    snapO: w.objs.slice(),
    acts: [],
    pets: [],
    boats: [],
    lamps: [],
    cx: w.startX + 1,
    cy: w.startY + 1,
    t: 0,
    emberT: 0,
    occ: new Set(),
    plaza: null,
    scale0: Math.max(1, Math.round(g.zoom * g.dpr)),
  };
  g.dio = d;
  try {
    ensureTechSprites(g.bspr, 'farmer');
    populate(g, d);
  } catch (e) {
    console.error('Диорама меню', e);
  }
  setDioScene(g, g.dioScene ?? 'sunset');
}

function populate(g: Game, d: DioState) {
  const C = { x: d.cx, y: d.cy };
  clearTrees(g, C.x, C.y, 17, 13);
  // ядро: терем (ратуша) с костром и мощёной площадью
  const hall = put(g, d, 'hall', 0, -3, 1);
  const hc: Pt = hall ? { x: hall.x + hall.w / 2, y: hall.y + hall.h } : { x: C.x, y: C.y };
  const fire = put(g, d, 'campfire', hc.x - C.x + 0.5, hc.y - C.y + 3, 0);
  const pc: Pt = fire ? { x: fire.x + 0.5, y: fire.y + 0.5 } : { x: hc.x, y: hc.y + 3 };
  d.plaza = { x: Math.floor(pc.x) - 4, y: Math.floor(pc.y) - 2, w: 9, h: 5 };
  for (let yy = d.plaza.y; yy < d.plaza.y + d.plaza.h; yy++) for (let xx = d.plaza.x; xx < d.plaza.x + d.plaza.w; xx++) d.occ.add(yy * g.world.w + xx);
  if (fire) for (let yy = fire.y; yy < fire.y + fire.h; yy++) for (let xx = fire.x; xx < fire.x + fire.w; xx++) d.occ.add(yy * g.world.w + xx);
  const o = (b: Building | null) => b;
  // жилые дома полукругом
  const homes: [string, number, number][] = [
    ['house', -9, -4], ['stonehouse', -5, -8], ['house', 6, -8], ['stonehouse', 10, -3], ['house', -11, 2], ['shelter', 10, 4],
  ];
  const hb: Building[] = [];
  for (const [t, x, y] of homes) {
    const b = o(put(g, d, t, x, y, 1));
    if (b) hb.push(b);
  }
  o(put(g, d, 'tb_windmill', 13, -9, 1));
  o(put(g, d, 'forge', -13, -3, 1));
  o(put(g, d, 'market', 8, 5, 1));
  o(put(g, d, 'tb_well', -4, 4, 1));
  o(put(g, d, 'shrine', 1, -9, 1));
  o(put(g, d, 'tb_bakery', -8, 7, 1));
  o(put(g, d, 'farm', -14, 8, 1));
  o(put(g, d, 'farm', 4, 10, 1));
  o(put(g, d, 'farm', 15, 4, 1));
  o(put(g, d, 'tb_orchard', 14, 10, 1));
  const t1 = o(put(g, d, 'tower', -15, 3, 1));
  const t2 = o(put(g, d, 'tower', 16, -1, 1));
  // частокол по эллипсу, с воротами с южной стороны
  const N = 120;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    if (Math.abs(a - Math.PI / 2) < 0.2) continue;
    if (i % 9 === 0) continue;
    const x = Math.round(C.x + Math.cos(a) * 18);
    const y = Math.round(C.y + Math.sin(a) * 13);
    if (!land(g, x, y) || d.occ.has(y * g.world.w + x)) continue;
    const b = g.addBuilding('tb_palisade', x, y, true);
    d.occ.add(y * g.world.w + x);
    b.smokeT = 99;
  }
  harbor(g, d);
  // фонари вокруг площади и вдоль улиц
  const pl = d.plaza;
  for (const [lx, ly] of [[pl.x - 0.3, pl.y + 0.2], [pl.x + pl.w + 0.3, pl.y + 0.2], [pl.x - 0.3, pl.y + pl.h + 0.2], [pl.x + pl.w + 0.3, pl.y + pl.h + 0.2], [pc.x, pl.y + pl.h + 1.4]]) d.lamps.push({ x: lx * TW, y: ly * TH });
  // жители
  const mkU = (x: number, y: number, kid = false) => {
    const u = g.newUnit(x, y, kid);
    u.spawn = 0;
    u.role = 'folk';
    g.units.push(u);
    return u;
  };
  const spot = (c: Pt, r: number) => freePt(g, d, c, r) ?? { x: c.x, y: c.y };
  // лесорубы с брёвнами: от окраины к площади
  for (let i = 0; i < 3; i++) {
    const from = spot({ x: C.x + (i % 2 ? 11 : -11), y: C.y + rnd(-6, 6) }, 3);
    const to = spot(pc, 3);
    const u = mkU(from.x, from.y);
    u.carry = { type: 'wood', n: 5 };
    d.acts.push({ u, mode: 'walk', home: pc, r: 8, goal: null, wait: rnd(0, 2), spd: rnd(1.1, 1.5), carry: true, a: from, b: to, leg: 0 });
  }
  // ремесленники у кузницы, рынка и мельницы
  const works = d.acts;
  for (const b of g.buildings) {
    if (!/^(forge|market|tb_windmill|tb_bakery)$/.test(b.type)) continue;
    const u = mkU(b.x + b.w / 2 + (b.type === 'forge' ? 1.1 : -0.6), b.y + b.h + 0.5);
    u.task = { type: b.type === 'market' ? 'gather' : 'craft', tx: b.x, ty: b.y, site: b.id, auto: false };
    u.phase = 'work';
    u.dir = 1;
    u.fx = b.x < C.x ? 2 : 3;
    works.push({ u, mode: 'work', home: { x: u.x, y: u.y }, r: 0, goal: null, wait: 0, spd: 0, carry: false, leg: 0 });
  }
  // дети играют
  for (let i = 0; i < 3; i++) {
    const p = spot(pc, 3.5);
    const u = mkU(p.x, p.y, true);
    d.acts.push({ u, mode: 'play', home: pc, r: 4.5, goal: null, wait: rnd(0, 1.5), spd: rnd(2.1, 2.9), carry: false, leg: 0 });
  }
  // беседующие пары
  for (let i = 0; i < 2; i++) {
    const c = spot({ x: pc.x + (i ? 4.5 : -4.5), y: pc.y - 1.5 }, 2);
    const a = mkU(c.x, c.y);
    const b = mkU(c.x + 0.9, c.y);
    a.fx = a.dir = 2;
    b.fx = b.dir = 3;
    d.acts.push({ u: a, mode: 'talk', home: c, r: 0, goal: null, wait: rnd(0, 3), spd: 0, carry: false, leg: 0 });
    d.acts.push({ u: b, mode: 'talk', home: c, r: 0, goal: null, wait: rnd(0, 3), spd: 0, carry: false, leg: 1 });
  }
  // стража у башен и ворот
  const gate: Pt = { x: C.x, y: C.y + 13.2 };
  const posts: Pt[] = [t1 ? { x: t1.x + 1, y: t1.y + t1.h + 0.8 } : spot(C, 6), t2 ? { x: t2.x + 1, y: t2.y + t2.h + 0.8 } : spot(C, 6), { x: gate.x - 0.9, y: gate.y }, { x: gate.x + 0.9, y: gate.y }];
  for (const p of posts) {
    const u = g.newUnit(p.x, p.y, false);
    u.spawn = 0;
    u.role = 'soldier';
    u.gear = { weapon: Math.random() < 0.5 ? 'iron_sword' : 'spear', armor: Math.random() < 0.5 ? 'chainmail' : 'leather', shield: Math.random() < 0.7, horse: false };
    u.accent = '#c03030';
    u.fx = u.dir = Math.random() < 0.5 ? 2 : 3;
    g.guards.push(u);
    d.acts.push({ u, mode: 'guard', home: p, r: 1.3, goal: null, wait: rnd(2, 6), spd: 0.8, carry: false, leg: 0 });
  }
  // двое просто гуляют по улицам
  for (let i = 0; i < 2; i++) {
    const p = spot(C, 9);
    const u = mkU(p.x, p.y);
    d.acts.push({ u, mode: 'walk', home: C, r: 10, goal: null, wait: rnd(0, 3), spd: rnd(0.9, 1.2), carry: false, leg: 0 });
  }
  // животные: собаки, овцы, куры
  const pets: Pet['species'][] = ['dog', 'dog', 'sheep', 'sheep', 'sheep', 'hen', 'hen', 'hen'];
  if (g.x2) {
    g.x2.pets = [];
    pets.forEach((species, i) => {
      const home = species === 'dog' ? pc : species === 'sheep' ? { x: C.x - 11, y: C.y + 6 } : { x: C.x + 6, y: C.y + 4 };
      const p0 = spot(home, 3.5);
      const p: Pet = { id: g.nextId++, species, x: p0.x, y: p0.y, hx: home.x, hy: home.y, tx: p0.x, ty: p0.y, dir: i % 2 ? 2 : 3, wait: rnd(0, 6), anim: 0, bark: 0, home: 0 };
      g.x2!.pets.push(p);
      d.pets.push({ p, home, r: species === 'dog' ? 7 : 3.5 });
    });
  }
}

function harbor(g: Game, d: DioState) {
  const w = g.world;
  const def = BUILDINGS.tb_harbor;
  const hasWater = (x: number, y: number, r: number) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (x + dx > 0 && y + dy > 0 && x + dx < w.w && y + dy < w.h && w.biome[(y + dy) * w.w + x + dx] <= 1) return true;
    return false;
  };
  let best: { x: number; y: number; s: number } | null = null;
  if (def && g.bspr.cv.tb_harbor) {
    for (let y = Math.floor(d.cy - 22); y <= d.cy + 22; y++)
      for (let x = Math.floor(d.cx - 24); x <= d.cx + 24; x++) {
        if (!fits(g, d, x, y, def.w, def.h, 0) || !hasWater(x + 1, y + def.h, 1)) continue;
        const s = Math.hypot(x - d.cx, (y - d.cy) * 1.2);
        if (s < 9) continue;
        if (!best || s < best.s) best = { x, y, s };
      }
  }
  let anchor: Pt = { x: d.cx + 18, y: d.cy };
  if (best && def) {
    g.addBuilding('tb_harbor', best.x, best.y, true);
    for (let yy = best.y; yy < best.y + def.h; yy++) for (let xx = best.x; xx < best.x + def.w; xx++) d.occ.add(yy * w.w + xx);
    anchor = { x: best.x + 1.5, y: best.y + def.h + 1 };
  }
  // ладьи на воде рядом с пристанью (или у ближайшего берега)
  const spots: Pt[] = [];
  for (let r = 1; r < 12 && spots.length < 3; r++)
    for (let k = 0; k < 40 && spots.length < 3; k++) {
      const a = Math.random() * Math.PI * 2;
      const x = Math.round(anchor.x + Math.cos(a) * r * 1.4);
      const y = Math.round(anchor.y + Math.sin(a) * r * 1.4);
      let ok = true;
      for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -2; dx <= 2; dx++) if (x + dx < 1 || y + dy < 1 || x + dx >= w.w || y + dy >= w.h || w.biome[(y + dy) * w.w + x + dx] > 1) ok = false;
      if (ok && spots.every((s) => Math.hypot(s.x - x, s.y - y) > 3.5)) spots.push({ x: x + 0.5, y: y + 0.5 });
    }
  for (const s of spots) d.boats.push({ x: s.x * TW, y: s.y * TH, ph: Math.random() * 6, dir: Math.random() < 0.5 ? 1 : -1 });
}

/* ───────────── Обновление ───────────── */

function stepTo(u: Unit, tx: number, ty: number, spd: number, dt: number): boolean {
  const dx = tx - u.x;
  const dy = ty - u.y;
  const dd = Math.hypot(dx, dy);
  if (dd < 0.06) {
    u.moving = false;
    return true;
  }
  const st = Math.min(dd, spd * dt);
  u.x += (dx / dd) * st;
  u.y += (dy / dd) * st;
  u.moving = true;
  if (Math.abs(dx) > Math.abs(dy)) u.dir = dx > 0 ? 2 : 3;
  else u.dir = dy > 0 ? 0 : 1;
  u.fx = dx > 0 ? 2 : 3;
  u.anim += st * 4.2;
  return false;
}

export function updateDiorama(g: Game, dt: number) {
  const d = g.dio;
  if (!d) return;
  d.t += dt;
  const w = g.world;
  void w;
  // дымы труб, искры кузницы
  for (const b of g.buildings) {
    const sm = g.bspr.smoke[b.type];
    if (!sm) continue;
    b.smokeT -= dt;
    const forge = /forge|factory/.test(b.type);
    if (b.smokeT <= 0) {
      b.smokeT = 0.9 + Math.random() * 0.8;
      const s = g.bspr.cv[b.type];
      const dx = b.x * TW + (b.w * TW) / 2 - s.width / 2;
      const dy = (b.y + b.h) * TH - s.height;
      const ss = smokeStyle(b.type);
      g.particles.push({ x: dx + sm.x + 0.5, y: dy + sm.y, vx: 2.2 + Math.random() * 2, vy: ss.vy - Math.random() * 3, life: ss.life, max: ss.life, color: ss.color, size: ss.size, grav: 0, grow: ss.grow });
    }
    if (forge && Math.random() < dt * 5) {
      const s = g.bspr.cv[b.type];
      const dx = b.x * TW + (b.w * TW) / 2 - s.width / 2;
      const dy = (b.y + b.h) * TH - s.height;
      g.particles.push({ x: dx + sm.x + 0.5, y: dy + sm.y, vx: (Math.random() - 0.5) * 14, vy: -16 - Math.random() * 14, life: 0.7, max: 0.7, color: Math.random() < 0.4 ? '#ffe680' : '#ff9a2a', size: 1, grav: 28 });
    }
  }
  // угольки костра
  d.emberT -= dt;
  if (d.emberT <= 0) {
    d.emberT = 0.1;
    const f = g.buildings.find((b) => b.type === 'campfire');
    if (f) g.particles.push({ x: (f.x + 0.5) * TW + (Math.random() - 0.5) * 4, y: (f.y + 0.6) * TH - 6, vx: (Math.random() - 0.5) * 6, vy: -12 - Math.random() * 10, life: 1.5, max: 1.5, color: Math.random() < 0.5 ? '#ffb040' : '#ff7a2a', size: 1, grav: -2 });
  }
  // люди
  for (const a of d.acts) {
    const u = a.u;
    if (a.mode === 'work') {
      u.swing += dt * 1.5;
      continue;
    }
    if (a.wait > 0) {
      a.wait -= dt;
      u.moving = false;
      if (a.mode === 'talk' && a.wait < 0.5 && Math.random() < dt * 0.3) u.fx = u.dir = u.dir === 2 ? 3 : 2;
      if (a.mode === 'talk' && a.wait <= 0) a.wait = rnd(3, 8);
      continue;
    }
    if (a.mode === 'talk') {
      a.wait = rnd(3, 8);
      continue;
    }
    if (!a.goal) {
      if (a.mode === 'walk' && a.a && a.b) {
        // лесоруб: туда и обратно с брёвнами
        a.leg ^= 1;
        a.goal = a.leg ? a.b : a.a;
        u.carry = a.leg ? { type: 'wood', n: 5 } : { type: null, n: 0 };
      } else a.goal = freePt(g, d, a.home, a.r, { x: u.x, y: u.y });
      if (!a.goal) {
        a.wait = rnd(0.5, 2);
        continue;
      }
    }
    if (stepTo(u, a.goal.x, a.goal.y, a.spd * (a.mode === 'play' && Math.random() < 0.02 ? 1.4 : 1), dt)) {
      a.goal = null;
      a.wait = a.mode === 'play' ? rnd(0.2, 1.3) : a.mode === 'guard' ? rnd(4, 10) : a.mode === 'walk' && a.a ? rnd(1.5, 3.5) : rnd(1.5, 5);
    }
  }
  // животные
  for (const pa of d.pets) {
    const p = pa.p;
    if (p.wait > 0) {
      p.wait -= dt;
      if (p.bark > 0) p.bark -= dt;
      continue;
    }
    const dst = { x: p.tx, y: p.ty };
    const dx = dst.x - p.x;
    const dy = dst.y - p.y;
    const dd = Math.hypot(dx, dy);
    if (dd < 0.1) {
      const q = freePt(g, d, pa.home, pa.r, { x: p.x, y: p.y });
      if (q) {
        p.tx = q.x;
        p.ty = q.y;
      }
      p.wait = p.species === 'dog' ? rnd(7, 16) : rnd(4, 10);
      continue;
    }
    const spd = p.species === 'dog' ? 1.5 : p.species === 'hen' ? 0.9 : 0.55;
    const st = Math.min(dd, spd * dt);
    p.x += (dx / dd) * st;
    p.y += (dy / dd) * st;
    p.anim += dt * spd * 4;
    if (Math.abs(dx) > 0.02) p.dir = dx > 0 ? 2 : 3;
  }
}

/* ───────────── Камера по орбите ───────────── */

export function dioramaCamera(g: Game, dt: number) {
  const d = g.dio;
  if (!d) return;
  void dt;
  const t = g.menuT;
  const a = t * 0.055;
  const R = 46 + Math.sin(t * 0.043) * 16;
  // город смещён вправо, чтобы слева осталось место под меню
  const sc = g.scale || 3;
  const shift = (g.cw / sc) * 0.13;
  g.cam.x = d.cx * TW + Math.cos(a) * R - shift;
  g.cam.y = (d.cy - 1) * TH + Math.sin(a) * R * 0.55;
  // лёгкое «дыхание» масштаба
  g.scale = Math.max(1, d.scale0 * (1 + Math.sin(t * 0.06) * 0.045));
}

/* ───────────── Отрисовка наземных деталей ───────────── */

let paveCv: Cv | null = null;
function paveSprite(W: number, H: number): Cv {
  if (paveCv && paveCv.width === W && paveCv.height === H) return paveCv;
  const c = mk(W, H);
  const x = c.getContext('2d')!;
  for (let yy = 0; yy < H; yy += 4)
    for (let xx = 0; xx < W; xx += 6) {
      const off = (yy / 4) % 2 ? 3 : 0;
      const h = hash2(xx, yy, 5);
      x.fillStyle = h < 0.33 ? '#9a9486' : h < 0.66 ? '#8c8678' : '#a8a292';
      x.fillRect(xx + off, yy, 5, 3);
      x.fillStyle = 'rgba(255,255,255,0.14)';
      x.fillRect(xx + off, yy, 5, 1);
    }
  // скруглить края площади
  x.globalCompositeOperation = 'destination-in';
  x.beginPath();
  x.ellipse(W / 2, H / 2, W / 2, H / 2, 0, 0, Math.PI * 2);
  x.fillStyle = '#fff';
  x.fill();
  paveCv = c;
  return c;
}

function drawBoat(ctx: Ctx, g: Game, b: Boat) {
  const t = g.waterT + b.ph;
  const x = Math.round(b.x + Math.sin(t * 0.35) * 5);
  const y = Math.round(b.y + Math.sin(t * 0.9) * 1.1);
  const f = b.dir;
  const R = (col: string, dx: number, dy: number, w: number, h: number) => {
    ctx.fillStyle = col;
    ctx.fillRect(f > 0 ? x + dx : x - dx - w + 1, y + dy, w, h);
  };
  // след на воде и тень
  ctx.globalAlpha = 0.35 + 0.15 * Math.sin(t * 1.3);
  R('#ffffff', -9, 4, 18, 1);
  R('#ffffff', -6, 6, 12, 1);
  ctx.globalAlpha = 0.3;
  R('#0a2a40', -7, 5, 15, 2);
  ctx.globalAlpha = 1;
  R('#5a3820', -8, 0, 16, 3);
  R('#8a5e36', -8, 0, 16, 1);
  R('#3a2412', -7, 3, 14, 1);
  R('#8a5e36', 8, -2, 2, 3);
  R('#d8b070', 9, -3, 1, 1);
  R('#6a4524', 0, -12, 1, 12);
  const bl = Math.round(Math.sin(t * 1.4) * 1);
  R('#f4ecd8', 1, -11, 6 + bl, 9);
  R('#c84a3a', 1, -9, 6 + bl, 2);
  R('#c84a3a', 1, -5, 6 + bl, 2);
  R('#d8c9a2', 1, -3, 6 + bl, 1);
  R('#c03030', 0, -14, 3, 2);
}

function drawLamp(ctx: Ctx, g: Game, l: Lamp) {
  const x = Math.round(l.x);
  const y = Math.round(l.y);
  const night = g.nightK;
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(x - 2, y, 6, 1);
  ctx.fillStyle = '#3a2a1c';
  ctx.fillRect(x, y - 15, 2, 15);
  ctx.fillStyle = '#5a4630';
  ctx.fillRect(x - 1, y - 17, 4, 3);
  const fl = 0.85 + 0.15 * Math.sin(g.waterT * 9 + l.x);
  ctx.fillStyle = night > 0.1 ? '#ffe08a' : '#d8c890';
  ctx.fillRect(x, y - 16, 2, 1);
  if (night > 0.1) {
    ctx.globalAlpha = night * 0.35 * fl;
    ctx.fillStyle = '#ffcf6a';
    ctx.fillRect(x - 3, y - 20, 8, 8);
    ctx.globalAlpha = night * 0.15 * fl;
    ctx.fillRect(x - 6, y - 23, 14, 14);
    ctx.globalAlpha = 1;
  }
}

export function drawDioramaGround(ctx: Ctx, g: Game, left: number, top: number, vw: number, vh: number) {
  const d = g.dio;
  if (!d) return;
  const pl = d.plaza;
  if (pl) {
    const x = pl.x * TW - 6;
    const y = pl.y * TH - 8;
    const pw = pl.w * TW + 12;
    const ph = pl.h * TH + 16;
    if (x + pw > left && x < left + vw && y + ph > top && y < top + vh) ctx.drawImage(paveSprite(pw, ph) as CanvasImageSource, x, y);
  }
  for (const b of d.boats) if (b.x > left - 30 && b.x < left + vw + 30 && b.y > top - 30 && b.y < top + vh + 30) drawBoat(ctx, g, b);
  for (const l of d.lamps) if (l.x > left - 20 && l.x < left + vw + 20 && l.y > top - 10 && l.y < top + vh + 30) drawLamp(ctx, g, l);
}

/** источники света диорамы для ночной маски */
export function dioramaLights(g: Game): { x: number; y: number; r: number }[] {
  const d = g.dio;
  if (!d) return [];
  const out = d.lamps.map((l) => ({ x: l.x + 1, y: l.y - 14, r: 34 }));
  for (const b of d.boats) out.push({ x: b.x, y: b.y - 8, r: 12 });
  return out;
}
