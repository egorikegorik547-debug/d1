/* ───────────── Живые моменты: реакции людей, посиделки у огня, кинематографичный старт ─────────────
 * Позы жителей (машет рукой, поднимает оружие, греет руки, радуется), вечерние посиделки
 * 19:30–21:30, зимнее «грейся у кромки Священного Огня» и вступительная сцена новой партии.
 */
import { B, TH, TW } from './data';
import type { Game, Unit } from './game';
import { drawFlag } from './fx';
import { rimSpot, sacredFires, coldK, type SacredFire } from './sacredfire';
import { CLOTH, SKIN } from './sprites';

type Ctx = CanvasRenderingContext2D;
type Order = NonNullable<Unit['order']>;

/* ───────────── Позы ───────────── */

export type PoseKind = 'wave' | 'raise' | 'sit' | 'warm' | 'cheer' | 'plant';
export interface Pose {
  kind: PoseKind;
  t0: number;
  until: number;
  /** куда смотрит житель: 0 — на нас, 1 — от нас, 2 — вправо, 3 — влево */
  fdir: number;
}
const poses = new Map<number, Pose>();
/** жители, которые сейчас выбегают из повозки/шатров (для анимации бега) */
export const introRunIds = new Set<number>();

export const poseOf = (u: Unit): Pose | undefined => poses.get(u.id);

function setPose(g: Game, u: Unit, kind: PoseKind, dur: number, fdir = 0) {
  poses.set(u.id, { kind, t0: g.waterT, until: g.waterT + dur, fdir });
}

function dirTo(u: Unit, tx: number, ty: number): number {
  const dx = tx - u.x;
  const dy = ty - u.y;
  if (Math.abs(dx) > Math.abs(dy) * 0.8) return dx >= 0 ? 2 : 3;
  return dy > 0 ? 0 : 1;
}

function face(u: Unit, d: number) {
  u.dir = d;
  if (d === 2 || d === 3) u.fx = d;
}

/** выделили жителя: он поворачивается к игроку (лицом к экрану) и коротко машет рукой */
export function reactSelect(g: Game, u: Unit) {
  if (u.moving || u.cb || u.sleeping || u.child || u.spawn > 0 || introRunIds.has(u.id)) return;
  const cur = poses.get(u.id);
  if (cur && (cur.kind === 'sit' || cur.kind === 'warm' || cur.kind === 'plant')) return;
  setPose(g, u, 'wave', 1.3, 0);
  face(u, 0);
  u.wander = Math.max(u.wander, 1.9);
  if (Math.random() < 0.5) g.floatText(u.x * TW + 6, u.y * TH - 27, '👋', '#ffffff');
}

/* ───────────── Приказ атаки: оружие вверх перед броском ───────────── */

interface Pend {
  u: Unit;
  ord: Order;
  ph: Order;
  t: number;
}
let pend: Pend[] = [];
let shoutT = -9;

/** true — отряд сначала поднимает оружие, а приказ атаки вступит в силу через ~0.7 с */
export function raiseWeapons(g: Game, u: Unit, ord: Order): boolean {
  if (u.cb || u.sleeping || g.mode !== 'play') return false;
  const ph: Order = { kind: 'hold', x: u.x, y: u.y };
  u.order = ph;
  u.path = [];
  pend.push({ u, ord, ph, t: 0.55 + Math.random() * 0.25 });
  setPose(g, u, 'raise', 1.15, dirTo(u, ord.x, ord.y));
  if (g.waterT - shoutT > 1.2) {
    shoutT = g.waterT;
    g.floatText(u.x * TW, u.y * TH - 28, '⚔ В атаку!', '#ff8a6a');
  }
  return true;
}

/* ───────────── Посиделки у огня и тепло зимой ───────────── */

interface Gather {
  uid: number;
  bid: number;
  kind: 'sit' | 'warm';
  tx: number;
  ty: number;
  fire: { x: number; y: number };
  state: 'walk' | 'there';
  since: number;
  stay: number;
  fxT: number;
  retry: number;
}
const gathers = new Map<number, Gather>();
let scanT = 0;
let lastTime = 0;

const hourOf = (g: Game) => g.dayT * 24;
const isEvening = (g: Game) => {
  const h = hourOf(g);
  return h >= 19.5 && h < 21.5;
};

/** житель остаётся у огня и не уходит спать до 21:30 */
export function gatherHold(g: Game, u: Unit): boolean {
  const G = gathers.get(u.id);
  return !!G && isEvening(g);
}

function isFree(u: Unit): boolean {
  return !u.child && u.spawn <= 0 && !u.sleeping && !u.goHome && u.role === 'none' && u.status === 'free' && u.task.type === 'idle' && !u.moving && u.path.length === 0 && !u.visit && !((u.flee ?? 0) > 0) && !u.cb && !u.meal && !introRunIds.has(u.id);
}

function walkableTile(g: Game, x: number, y: number): boolean {
  const w = g.world;
  if (x < 1 || y < 1 || x >= w.w - 1 || y >= w.h - 1) return false;
  const i = y * w.w + x;
  return !w.blocked[i] && w.biome[i] > B.WATER;
}

function pickSpot(g: Game, f: SacredFire, kind: 'sit' | 'warm', slot: number, n: number, taken: Set<number>): { x: number; y: number } | null {
  for (let extra = 0; extra < 4; extra++) {
    let px: number;
    let py: number;
    if (kind === 'sit') {
      const a = (slot / n) * Math.PI * 2 + 0.4;
      const r = 1.6 + extra * 0.7;
      px = f.x + Math.cos(a) * r;
      py = f.y + Math.sin(a) * r * 0.9 + 0.3;
    } else {
      const p = rimSpot(f, slot, n);
      const k = 1 - extra * 0.07;
      px = f.x + (p.x - f.x) * k;
      py = f.y + (p.y - f.y) * k;
    }
    const tx = Math.floor(px);
    const ty = Math.floor(py);
    const key = ty * g.world.w + tx;
    if (taken.has(key) || !walkableTile(g, tx, ty)) continue;
    return { x: tx, y: ty };
  }
  return null;
}

function updateGather(g: Game, dt: number) {
  const evening = isEvening(g);
  const cold = coldK(g) > 0.45;
  const night = g.life.sleepTime && !g.dev.alwaysDay;
  const alarm = g.life.raiders.length > 0 || g.life.battleT > 0;
  const fires = sacredFires(g);
  const byId = new Map<number, Unit>();
  for (const u of g.units) byId.set(u.id, u);
  for (const [id, G] of gathers) {
    const u = byId.get(id);
    const fire = fires.find((f) => f.bid === G.bid);
    const bad =
      !u || !fire || alarm || u.task.type !== 'idle' || !!u.cb || (u.flee ?? 0) > 0 || u.sleeping || u.role !== 'none' || u.status !== 'free' ||
      (G.kind === 'sit' && !evening) ||
      (G.kind === 'warm' && (!cold || (night && !evening) || g.waterT - G.since > G.stay));
    if (bad) {
      gathers.delete(id);
      const p = poses.get(id);
      if (p && (p.kind === 'sit' || p.kind === 'warm')) poses.delete(id);
      continue;
    }
    const uu = u!;
    uu.wander = Math.max(uu.wander, 2.6);
    if (G.state === 'walk') {
      if (uu.path.length === 0 && !uu.moving) {
        const d = Math.hypot(uu.x - (G.tx + 0.5), uu.y - (G.ty + 0.5));
        if (d > 0.9 && G.retry < 2) {
          G.retry++;
          const p = g.pf.find(g.world.blocked, Math.floor(uu.x), Math.floor(uu.y), (x, y) => x === G.tx && y === G.ty, G.tx, G.ty, false, 900);
          if (p) uu.path = p;
          else gathers.delete(id);
          continue;
        }
        G.state = 'there';
        G.since = g.waterT;
        const fd = dirTo(uu, G.fire.x, G.fire.y);
        setPose(g, uu, G.kind, 1e9, fd);
        face(uu, fd);
        G.fxT = 1 + Math.random() * 2.5;
      }
      continue;
    }
    // сидим / греемся
    const p = poses.get(id);
    if (p) face(uu, p.fdir);
    G.fxT -= dt;
    if (G.fxT <= 0) {
      G.fxT = 2.4 + Math.random() * 4.5;
      const r = Math.random();
      if (G.kind === 'sit') {
        if (r < 0.45) g.floatText(uu.x * TW + 4, uu.y * TH - 27, '♪', '#ffe27a');
        else if (r < 0.8) g.floatText(uu.x * TW, uu.y * TH - 28, '😊', '#ffd9a0');
        else g.floatText(uu.x * TW, uu.y * TH - 28, '♥', '#ff8a9a');
      } else if (r < 0.5) g.floatText(uu.x * TW, uu.y * TH - 28, '☺', '#ffd9a0');
    }
  }
  scanT -= dt;
  if (scanT > 0) return;
  scanT = 1;
  if (alarm) return;
  const wantSit = evening;
  const wantWarm = cold && (!night || evening);
  if (!wantSit && !wantWarm) return;
  const idle = g.units.filter((u) => isFree(u) && !gathers.has(u.id));
  if (!idle.length) return;
  for (const f of fires) {
    const kind: 'sit' | 'warm' = wantSit ? 'sit' : 'warm';
    const cap = kind === 'sit' ? 8 : 6;
    const mine = [...gathers.values()].filter((q) => q.bid === f.bid);
    if (mine.length >= cap) continue;
    const near = idle.filter((u) => Math.hypot(u.x - f.x, u.y - f.y) < 26 && !gathers.has(u.id)).sort((a, b) => Math.hypot(a.x - f.x, a.y - f.y) - Math.hypot(b.x - f.x, b.y - f.y));
    const taken = new Set<number>();
    const slots = new Set<number>();
    for (const q of mine) {
      taken.add(q.ty * g.world.w + q.tx);
    }
    let i = 0;
    mine.forEach(() => slots.add(i++));
    let added = 0;
    for (const u of near) {
      if (added >= 2 || mine.length + added >= cap) break;
      if (kind === 'warm' && Math.random() > 0.55) continue;
      let slot = 0;
      while (slots.has(slot)) slot++;
      const spot = pickSpot(g, f, kind, slot, cap, taken);
      if (!spot) continue;
      const path = g.pf.find(g.world.blocked, Math.floor(u.x), Math.floor(u.y), (x, y) => x === spot.x && y === spot.y, spot.x, spot.y, false, 900);
      if (!path || path.length > 40) continue;
      u.path = path;
      slots.add(slot);
      taken.add(spot.y * g.world.w + spot.x);
      gathers.set(u.id, { uid: u.id, bid: f.bid, kind, tx: spot.x, ty: spot.y, fire: { x: f.x, y: f.y }, state: 'walk', since: g.waterT, stay: 18 + Math.random() * 26, fxT: 2, retry: 0 });
      added++;
    }
  }
}

/* ───────────── Кинематографичный старт партии ───────────── */

interface RunState {
  tx: number;
  ty: number;
  phase: 'wait' | 'run' | 'plant' | 'home' | 'done';
}
interface Intro {
  t: number;
  elder: number;
  wagon: { x: number; y: number };
  banner: { x: number; y: number };
  plantTile: { x: number; y: number };
  run: Map<number, RunState>;
  plantT0: number;
  bannerK: number;
  lit: boolean;
  litT: number;
  zoom0: number;
  camFree: boolean;
  hitT: number;
}
let intro: Intro | null = null;

export const introActive = () => !!intro;
/** первый костёр ещё не разожжён — стоянка не дымит и не искрит */
export const introFireLit = () => !intro || intro.lit;

export function campFirePos(g: Game): { x: number; y: number } {
  const b = g.buildings[0];
  if (!b) return { x: 0, y: 0 };
  const s = g.bspr.cv[b.type];
  const fire = g.bspr.fire[b.type];
  const dx = b.x * TW + (b.w * TW) / 2 - (s ? s.width / 2 : 0);
  const dy = (b.y + b.h) * TH - (s ? s.height : 0);
  if (fire) return { x: dx + fire.x, y: dy + fire.y };
  return { x: (b.x + b.w / 2) * TW, y: (b.y + b.h - 0.4) * TH };
}

export function resetVibes() {
  poses.clear();
  gathers.clear();
  pend = [];
  introRunIds.clear();
  intro = null;
}

/** вызывается в конце startGame: повозка, шатры, знамя и первый костёр */
export function introBegin(g: Game) {
  resetVibes();
  const w = g.world;
  const camp = g.buildings[0];
  const adults = g.units.filter((u) => !u.child);
  if (!camp || !adults.length || !g.x2) return;
  const wagonT = g.freeTilesNear(w.startX - 2, w.startY + 3, 1)[0];
  const bannerT = g.freeTilesNear(w.startX + 4, w.startY + 3, 1)[0];
  const doorT = g.freeTilesNear(camp.x + camp.w / 2, camp.y + camp.h + 1, 1)[0];
  if (!wagonT || !bannerT || !doorT) return;
  const wagon = { x: wagonT.x + 0.5, y: wagonT.y + 0.9 };
  const plantTile = walkableTile(g, bannerT.x - 1, bannerT.y) ? { x: bannerT.x - 1, y: bannerT.y } : { x: bannerT.x, y: bannerT.y };
  const run = new Map<number, RunState>();
  adults.forEach((u, i) => {
    const home = { x: Math.floor(u.x), y: Math.floor(u.y) };
    const fromWagon = i % 2 === 0;
    u.x = fromWagon ? wagon.x : doorT.x + 0.5;
    u.y = fromWagon ? wagon.y : doorT.y + 0.5;
    u.spawn = i === 0 ? 0.3 : 0.9 + (i - 1) * 0.55;
    u.dir = 0;
    run.set(u.id, { tx: home.x, ty: home.y, phase: 'wait' });
    introRunIds.add(u.id);
  });
  g.x2.banner = { x: (bannerT.x + 0.5) * TW, y: (bannerT.y + 0.85) * TH };
  intro = {
    t: 0,
    elder: adults[0].id,
    wagon,
    banner: { x: bannerT.x, y: bannerT.y },
    plantTile,
    run,
    plantT0: -1,
    bannerK: 0,
    lit: false,
    litT: 0,
    zoom0: g.zoom,
    camFree: false,
    hitT: 0,
  };
  g.introT = 9;
}

function pathTo(g: Game, u: Unit, tx: number, ty: number): boolean {
  const p = g.pf.find(g.world.blocked, Math.floor(u.x), Math.floor(u.y), (x, y) => x === tx && y === ty, tx, ty, false, 2500);
  if (!p) return false;
  u.path = p;
  return true;
}

function updateIntro(g: Game, dt: number) {
  const I = intro;
  if (!I) return;
  I.t += dt;
  const byId = new Map<number, Unit>();
  for (const u of g.units) byId.set(u.id, u);
  for (const [id, R] of I.run) {
    const u = byId.get(id);
    if (!u) {
      I.run.delete(id);
      introRunIds.delete(id);
      continue;
    }
    if (R.phase === 'wait' && u.spawn <= 0) {
      const elder = id === I.elder;
      const ok = elder ? pathTo(g, u, I.plantTile.x, I.plantTile.y) : pathTo(g, u, R.tx, R.ty);
      if (!ok) {
        u.x = R.tx + 0.5;
        u.y = R.ty + 0.5;
      }
      R.phase = 'run';
      if (!elder) g.floatText(u.x * TW, u.y * TH - 26, Math.random() < 0.5 ? '😄' : '♥', '#ffd45a');
    }
    if (R.phase === 'wait') continue;
    u.wander = Math.max(u.wander, 3);
    const elder = id === I.elder;
    if (R.phase === 'run') {
      if (u.path.length === 0 && !u.moving) {
        if (elder && I.plantT0 < 0) {
          R.phase = 'plant';
          I.plantT0 = I.t;
          face(u, dirTo(u, I.banner.x + 0.5, I.banner.y + 0.5));
          setPose(g, u, 'plant', 2.1, u.dir);
          g.floatText(u.x * TW, u.y * TH - 28, '⚑', '#ffe27a');
        } else {
          R.phase = 'done';
          introRunIds.delete(id);
          setPose(g, u, 'cheer', 1.8 + Math.random() * 0.8, 0);
          g.floatText(u.x * TW, u.y * TH - 27, Math.random() < 0.5 ? '😄' : '🎉', '#ffe27a');
        }
      }
    } else if (R.phase === 'plant') {
      u.path = [];
      u.moving = false;
      I.hitT += dt;
      if (I.hitT > 0.42) {
        I.hitT = 0;
        for (let i = 0; i < 3; i++) g.spark(I.banner.x * TW + TW / 2 + (Math.random() - 0.5) * 6, (I.banner.y + 0.85) * TH, '#c8b48a');
        g.sfx('hammer', u.x * TW, u.y * TH);
      }
      if (I.t > I.plantT0 + 2.1) {
        R.phase = 'home';
        setPose(g, u, 'cheer', 1.6, 0);
        g.floatText(u.x * TW, u.y * TH - 27, '🎉', '#ffe27a');
        pathTo(g, u, R.tx, R.ty);
      }
    } else if (R.phase === 'home') {
      if (u.path.length === 0 && !u.moving) {
        R.phase = 'done';
        introRunIds.delete(id);
      }
    }
  }
  if (I.plantT0 >= 0) I.bannerK = Math.max(0, Math.min(1, (I.t - (I.plantT0 + 0.7)) / 1.2));
  // вспыхивает первый костёр
  if (!I.lit && ((I.bannerK >= 1 && I.t > 4.2) || I.t > 11)) {
    I.lit = true;
    I.litT = I.t;
    const f = campFirePos(g);
    for (let i = 0; i < 26; i++) {
      g.particles.push({
        x: f.x + (Math.random() - 0.5) * 6,
        y: f.y - 2,
        vx: (Math.random() - 0.5) * 34,
        vy: -18 - Math.random() * 36,
        life: 1.2 + Math.random() * 1.1,
        max: 2.2,
        color: i % 3 === 0 ? '#fff2a0' : i % 3 === 1 ? '#ffb040' : '#ff7a2a',
        size: 1,
        grav: 14,
      });
    }
    g.sfx('fanfare', f.x, f.y);
    g.msg(`🔥 Первый костёр «${g.name}» разожжён, знамя племени водружено!`, 'good');
    for (const u of g.units) {
      if (u.child || u.sleeping || u.moving) continue;
      if (Math.random() < 0.8) setPose(g, u, 'cheer', 1.6 + Math.random(), 0);
      if (Math.random() < 0.6) g.floatText(u.x * TW + (Math.random() - 0.5) * 6, u.y * TH - 27, ['😄', '♥', '🎉', '♪'][Math.floor(Math.random() * 4)], '#ffe27a');
    }
  }
  if (I.lit) {
    const f = campFirePos(g);
    if (Math.random() < dt * 24 && I.t - I.litT < 2.5) {
      g.particles.push({ x: f.x + (Math.random() - 0.5) * 8, y: f.y - 3, vx: (Math.random() - 0.5) * 22, vy: -22 - Math.random() * 26, life: 1.1, max: 1.1, color: Math.random() < 0.5 ? '#ffd860' : '#ff9a3a', size: 1, grav: 10 });
    }
  }
  if ((I.lit && I.t > I.litT + 3.0) || I.t > 16) {
    for (const id of I.run.keys()) introRunIds.delete(id);
    intro = null;
    g.introT = 0;
    g.scale = Math.max(1, Math.round(g.zoom * g.dpr));
  }
}

/** плавный наезд камеры на поляну (вызывается каждый кадр) */
export function introCamera(g: Game) {
  const I = intro;
  if (!I || g.mode !== 'play') return;
  const T = Math.max(1, Math.round(g.zoom * g.dpr));
  const keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  if (g.zoom !== I.zoom0 || g.panDrag || keys.some((k) => g.keys.has(k))) I.camFree = true;
  if (I.camFree) {
    g.scale = T;
    return;
  }
  const k = Math.max(0, Math.min(1, I.t / 6.4));
  const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  g.scale = T * (0.52 + 0.48 * e);
  const w = g.world;
  g.cam.x = (w.startX + 1.4) * TW + (1 - e) * -50;
  g.cam.y = (w.startY + 3.0) * TH + (1 - e) * 30;
  g.camV.x = 0;
  g.camV.y = 0;
  g.clampCam();
}

/* ───────────── Главный цикл ───────────── */

export function updateVibes(g: Game, dt: number) {
  if (g.mode !== 'play') {
    if (poses.size || gathers.size || intro) resetVibes();
    return;
  }
  if (g.time < lastTime - 0.5) {
    gathers.clear();
    poses.clear();
    pend = [];
    intro = null;
    introRunIds.clear();
  }
  lastTime = g.time;
  // приказ атаки вступает в силу после подъёма оружия
  for (let i = pend.length - 1; i >= 0; i--) {
    const p = pend[i];
    p.t -= dt;
    if (g.units.indexOf(p.u) < 0 && g.guards.indexOf(p.u) < 0 && !g.armyUnits().includes(p.u)) {
      pend.splice(i, 1);
      continue;
    }
    if (p.u.order !== p.ph) {
      pend.splice(i, 1);
      continue;
    }
    if (p.t <= 0) {
      p.u.order = p.ord;
      pend.splice(i, 1);
    }
  }
  const now = g.waterT;
  for (const [id, p] of poses) {
    if (now > p.until) poses.delete(id);
  }
  for (const u of g.units) {
    const p = poses.get(u.id);
    if (p && (p.kind === 'wave' || p.kind === 'cheer')) {
      u.wander = Math.max(u.wander, 1.2);
      if (p.kind === 'wave') face(u, 0);
    }
  }
  updateIntro(g, dt);
  updateGather(g, dt);
}

/* ───────────── Отрисовка поз ───────────── */

export function poseAdjust(g: Game, u: Unit, p: Pose): { dir: number; frame: number; tool: number; ox: number; oy: number; clip: number } {
  const t = g.waterT;
  const r = { dir: p.fdir, frame: 0, tool: 0, ox: 0, oy: 0, clip: 0 };
  switch (p.kind) {
    case 'wave':
      r.dir = 0;
      break;
    case 'raise':
      r.oy = t - p.t0 < 0.22 ? 1 : 0;
      break;
    case 'sit':
      r.oy = 2;
      r.clip = 1;
      break;
    case 'warm':
      r.ox = Math.sin(t * 38 + u.id) > 0.55 ? 1 : 0;
      break;
    case 'cheer':
      r.dir = 0;
      r.oy = -Math.round(Math.abs(Math.sin((t - p.t0) * 8 + u.id)) * 2);
      break;
    case 'plant':
      r.tool = 2;
      r.frame = ((t - p.t0) * 2.4) % 1 > 0.7 ? 4 : 3;
      break;
  }
  return r;
}

export function drawPose(ctx: Ctx, g: Game, u: Unit, p: Pose, fx: number, fy: number, dir: number) {
  const t = g.waterT;
  const skin = SKIN[u.look.skin]?.[0] ?? '#f0c8a0';
  const sleeve = CLOTH[u.look.cloth]?.[0] ?? '#9a6a3a';
  const X = Math.round(fx);
  const Y = Math.round(fy);
  const k = u.child ? 3 : 0;
  const side = dir === 2 ? 1 : dir === 3 ? -1 : 0;
  const hand = (hx: number, hy: number) => {
    ctx.fillStyle = skin;
    ctx.fillRect(hx, hy, 2, 2);
  };
  if (p.kind === 'wave') {
    const wob = Math.round(Math.sin((t - p.t0) * 17) * 1.6);
    ctx.fillStyle = sleeve;
    ctx.fillRect(X + 4, Y - 16 + k, 1, 4);
    hand(X + 4 + wob, Y - 19 + k);
    return;
  }
  if (p.kind === 'cheer') {
    const w1 = Math.round(Math.sin((t - p.t0) * 13) * 1.2);
    ctx.fillStyle = sleeve;
    ctx.fillRect(X - 5, Y - 16 + k, 1, 4);
    ctx.fillRect(X + 4, Y - 16 + k, 1, 4);
    hand(X - 6 - w1, Y - 19 + k);
    hand(X + 4 + w1, Y - 19 + k);
    return;
  }
  if (p.kind === 'raise') {
    const sd = side || 1;
    const hx = X + sd * 4 - (sd < 0 ? 1 : 0);
    ctx.fillStyle = sleeve;
    ctx.fillRect(hx, Y - 16 + k, 1, 4);
    hand(hx - (sd < 0 ? 0 : 0), Y - 19 + k);
    const wp = u.gear?.weapon ?? (u.role === 'hunter' ? 'bow' : 'spear');
    const sx = hx;
    if (wp.indexOf('sword') >= 0) {
      ctx.fillStyle = '#dfe6f0';
      ctx.fillRect(sx, Y - 29, 1, 10);
      ctx.fillStyle = '#9aa4b4';
      ctx.fillRect(sx + 1, Y - 28, 1, 8);
      ctx.fillStyle = '#e6b84a';
      ctx.fillRect(sx - 1, Y - 20, 3, 1);
    } else if (wp === 'bow' || wp === 'crossbow') {
      ctx.fillStyle = '#7a4a22';
      for (let i = 0; i < 9; i++) ctx.fillRect(sx + Math.round(Math.sin((i / 8) * Math.PI) * 2) * sd, Y - 30 + i, 1, 1);
      ctx.fillStyle = '#e8dcc0';
      ctx.fillRect(sx, Y - 30, 1, 9);
    } else if (wp === 'musket') {
      ctx.fillStyle = '#4a3220';
      ctx.fillRect(sx, Y - 30, 1, 11);
      ctx.fillStyle = '#9aa0ac';
      ctx.fillRect(sx, Y - 33, 1, 4);
    } else {
      ctx.fillStyle = '#8a5e36';
      ctx.fillRect(sx, Y - 31, 1, 13);
      ctx.fillStyle = wp === 'club' ? '#6a4524' : '#e8ecf4';
      ctx.fillRect(sx, Y - 34, 1, 4);
      if (wp !== 'club') ctx.fillRect(sx - 1, Y - 32, 3, 1);
    }
    if (Math.sin(t * 20 + u.id) > 0.3) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx - 1, Y - 34, 1, 1);
      ctx.fillRect(sx + 1, Y - 35, 1, 1);
    }
    return;
  }
  if (p.kind === 'sit' || p.kind === 'warm') {
    const fl = 0.5 + 0.5 * Math.sin(t * 17 + u.id * 2.1) * Math.sin(t * 7.3 + u.id);
    const hy = Y - 9 + k + (p.kind === 'warm' ? Math.round(Math.sin(t * 9 + u.id)) : 0);
    if (dir !== 1) {
      const hx = side ? X + side * 5 - (side < 0 ? 1 : 0) : X - 3;
      ctx.fillStyle = sleeve;
      if (side) ctx.fillRect(X + side * 3 - (side < 0 ? 0 : 0), hy + 1, 3, 1);
      hand(hx, hy);
      if (!side) hand(X + 2, hy);
      ctx.globalAlpha = 0.18 + fl * 0.22;
      ctx.fillStyle = '#ff9a3a';
      ctx.fillRect(hx - 1, hy - 1, side ? 4 : 8, 4);
      ctx.globalAlpha = 1;
    }
    if (p.kind === 'sit') {
      // тёплый отсвет на лице и плечах
      ctx.globalAlpha = 0.12 + fl * 0.14;
      ctx.fillStyle = '#ffb04a';
      ctx.fillRect(X - 3 + (side > 0 ? 2 : 0), Y - 18 + k, 5, 4);
      ctx.globalAlpha = 1;
    } else {
      // облачко пара изо рта
      const ph = (t * 0.7 + u.id * 0.37) % 1;
      if (ph < 0.6) {
        ctx.globalAlpha = 0.6 * (1 - ph / 0.6);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(X + (side || 1) * (3 + Math.round(ph * 3)), Y - 15 + k - Math.round(ph * 4), 2, 1);
        ctx.globalAlpha = 1;
      }
    }
  }
}

/* ───────────── Повозка, знамя, вспышка костра ───────────── */

function drawWagon(ctx: Ctx, g: Game, px: number, py: number, alpha: number) {
  const X = Math.round(px);
  const Y = Math.round(py);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(10,10,28,0.28)';
  ctx.fillRect(X - 12, Y - 1, 25, 3);
  // дышло
  ctx.fillStyle = '#5a3a1a';
  ctx.fillRect(X + 12, Y - 4, 7, 1);
  // кузов
  ctx.fillStyle = '#3a2410';
  ctx.fillRect(X - 11, Y - 9, 23, 6);
  ctx.fillStyle = '#8a5e36';
  ctx.fillRect(X - 10, Y - 8, 21, 4);
  ctx.fillStyle = '#6a4524';
  ctx.fillRect(X - 10, Y - 6, 21, 1);
  // тент
  ctx.fillStyle = '#e8dcc0';
  ctx.fillRect(X - 9, Y - 14, 19, 5);
  ctx.fillRect(X - 7, Y - 16, 15, 2);
  ctx.fillStyle = '#cdbf9c';
  ctx.fillRect(X - 9, Y - 10, 19, 1);
  ctx.fillRect(X - 1, Y - 16, 1, 7);
  // колёса
  for (const wx of [-7, 6]) {
    ctx.fillStyle = '#2a1c10';
    ctx.fillRect(X + wx - 2, Y - 6, 5, 6);
    ctx.fillRect(X + wx - 3, Y - 5, 7, 4);
    ctx.fillStyle = '#9a7448';
    ctx.fillRect(X + wx - 1, Y - 5, 3, 4);
    ctx.fillStyle = '#2a1c10';
    ctx.fillRect(X + wx, Y - 4, 1, 2);
  }
  ctx.globalAlpha = 1;
  void g;
}

function drawBanner(ctx: Ctx, g: Game, x: number, y: number, k: number) {
  // холмик камней у основания
  ctx.fillStyle = '#6a5a48';
  ctx.fillRect(Math.round(x) - 3, Math.round(y) - 1, 7, 2);
  ctx.fillStyle = '#9a8a74';
  ctx.fillRect(Math.round(x) - 2, Math.round(y) - 2, 2, 1);
  ctx.fillRect(Math.round(x) + 2, Math.round(y) - 1, 2, 1);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 24, y - 60, 48, 60);
  ctx.clip();
  drawFlag(ctx, g, x, y + (1 - k) * 24, '#c0392b', 1.35, true);
  ctx.restore();
}

/** предметы мира, привязанные к ряду клеток (чтобы жители проходили спереди/сзади) */
export function drawVibesRow(ctx: Ctx, g: Game, r: number) {
  if (g.mode !== 'play') return;
  const I = intro;
  if (I) {
    const wy = I.wagon.y * TH;
    if (Math.floor(I.wagon.y) === r) {
      const leave = I.lit ? Math.max(0, I.t - I.litT - 0.4) : 0;
      const a = Math.max(0, 1 - leave / 2.4);
      if (a > 0) drawWagon(ctx, g, I.wagon.x * TW - leave * leave * 6 - leave * 2, wy, a);
    }
  }
  const b = g.x2?.banner;
  if (b && Math.floor(b.y / TH) === r) {
    drawBanner(ctx, g, b.x, b.y, I ? I.bannerK : 1);
  }
}

/** световая вспышка первого костра */
export function drawIntroGlow(ctx: Ctx, g: Game) {
  const I = intro;
  if (!I || !I.lit) return;
  const k = I.t - I.litT;
  if (k > 2.6) return;
  const f = campFirePos(g);
  const a = k < 0.25 ? k / 0.25 : Math.max(0, 1 - (k - 0.25) / 2.2);
  const R = 34 + k * 26;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const gr = ctx.createRadialGradient(f.x, f.y - 4, 0, f.x, f.y - 4, R);
  gr.addColorStop(0, `rgba(255,220,130,${0.75 * a})`);
  gr.addColorStop(0.5, `rgba(255,150,60,${0.32 * a})`);
  gr.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = gr;
  ctx.fillRect(f.x - R, f.y - R - 4, R * 2, R * 2);
  ctx.restore();
}
