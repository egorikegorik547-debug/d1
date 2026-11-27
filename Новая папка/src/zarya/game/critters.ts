/* ───────────── Лесная живность: зайцы, белки и тени парящих орлов ───────────── */
import { B, TH, TW } from './data';
import type { Game } from './game';
import { hash2 } from './rng';
import { iceK } from './seasons';
import { lightOf } from './fx';
import type { World } from './worldgen';

type Ctx = CanvasRenderingContext2D;

interface Hare {
  x: number;
  y: number;
  tx: number;
  ty: number;
  state: 'sit' | 'hop' | 'flee';
  t: number;
  wait: number;
  dir: 1 | -1;
  ph: number;
  id: number;
}
interface Squirrel {
  x: number;
  y: number;
  tree: { x: number; y: number } | null;
  state: 'sit' | 'run' | 'climb' | 'perch' | 'down';
  t: number;
  wait: number;
  h: number;
  dir: 1 | -1;
  ph: number;
  id: number;
}
interface Fauna {
  hares: Hare[];
  squirrels: Squirrel[];
}

const S = new WeakMap<World, Fauna>();

const isForest = (b: number) => b === B.OAK || b === B.BIRCH || b === B.AUTUMN || b === B.TAIGA || b === B.DARK || b === B.FSTEPPE;

function landOk(g: Game, x: number, y: number): boolean {
  const w = g.world;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 1 || ty < 1 || tx >= w.w - 1 || ty >= w.h - 1) return false;
  const i = ty * w.w + tx;
  return !w.blocked[i] && w.biome[i] > B.WATER && !g.buildingAt(tx, ty);
}

function init(g: Game): Fauna {
  const w = g.world;
  const forest: { x: number; y: number }[] = [];
  for (let y = 2; y < w.h - 2; y++)
    for (let x = 2; x < w.w - 2; x++) {
      const i = y * w.w + x;
      if (isForest(w.biome[i]) && !w.blocked[i]) forest.push({ x, y });
    }
  const F: Fauna = { hares: [], squirrels: [] };
  if (!forest.length) return F;
  const nH = Math.max(4, Math.min(16, Math.floor(forest.length / 160)));
  const nS = Math.max(4, Math.min(16, Math.floor(forest.length / 140)));
  for (let i = 0; i < nH; i++) {
    const p = forest[Math.floor(hash2(i, 5, 801) * forest.length)];
    F.hares.push({ x: p.x + 0.5, y: p.y + 0.6, tx: p.x + 0.5, ty: p.y + 0.6, state: 'sit', t: 0, wait: 1 + hash2(i, 6, 802) * 5, dir: hash2(i, 7, 803) < 0.5 ? 1 : -1, ph: 0, id: i });
  }
  for (let i = 0; i < nS; i++) {
    // белки живут у деревьев
    let p = forest[Math.floor(hash2(i, 8, 804) * forest.length)];
    for (let k = 0; k < 20; k++) {
      const q = forest[Math.floor(hash2(i, 9 + k, 805) * forest.length)];
      if (w.objs[q.y * w.w + q.x]?.kind === 'tree') {
        p = q;
        break;
      }
    }
    F.squirrels.push({ x: p.x + 0.5, y: p.y + 0.9, tree: { x: p.x, y: p.y }, state: 'sit', t: 0, wait: 1 + hash2(i, 10, 806) * 3, h: 0, dir: 1, ph: 0, id: i });
  }
  return F;
}

function fauna(g: Game): Fauna {
  let F = S.get(g.world);
  if (!F) {
    F = init(g);
    S.set(g.world, F);
  }
  return F;
}

/** ближайший источник тревоги (житель, воин, хищник) в радиусе r клеток */
function threat(g: Game, x: number, y: number, r: number): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bd = r;
  const test = (px: number, py: number) => {
    const d = Math.hypot(px - x, (py - y) * 1.2);
    if (d < bd) {
      bd = d;
      best = { x: px, y: py };
    }
  };
  for (const u of g.units) if (u.spawn <= 0 && !u.sleeping) test(u.x, u.y);
  for (const u of g.guards) test(u.x, u.y);
  for (const a of g.life.animals) if (a.hp > 0 && (a.kind === 'wolf' || a.kind === 'bear')) test(a.x, a.y);
  return best;
}

let acc = 0;
let lastG: World | null = null;

function stepHare(g: Game, h: Hare, dt: number) {
  const th = threat(g, h.x, h.y, 4.2);
  if (th && h.state !== 'flee') {
    // пугливый заяц: срывается прочь от опасности
    const ang = Math.atan2(h.y - th.y, h.x - th.x) + (Math.random() - 0.5) * 0.9;
    for (let k = 0; k < 6; k++) {
      const d = 4.5 + Math.random() * 3 - k * 0.5;
      const tx = h.x + Math.cos(ang) * d;
      const ty = h.y + Math.sin(ang) * d * 0.9;
      if (landOk(g, tx, ty)) {
        h.tx = tx;
        h.ty = ty;
        h.state = 'flee';
        break;
      }
    }
  }
  if (h.state === 'sit') {
    h.wait -= dt;
    if (h.wait <= 0) {
      for (let k = 0; k < 6; k++) {
        const a = Math.random() * Math.PI * 2;
        const d = 1.6 + Math.random() * 3.2;
        const tx = h.x + Math.cos(a) * d;
        const ty = h.y + Math.sin(a) * d * 0.8;
        if (landOk(g, tx, ty)) {
          h.tx = tx;
          h.ty = ty;
          h.state = 'hop';
          break;
        }
      }
      h.wait = 1.5 + Math.random() * 5;
    }
    return;
  }
  const sp = h.state === 'flee' ? 6.2 : 2.6;
  const dx = h.tx - h.x;
  const dy = h.ty - h.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.12) {
    h.state = 'sit';
    h.wait = h.state === 'sit' ? 0.8 + Math.random() * 3 : 1;
    return;
  }
  const st = Math.min(d, sp * dt);
  const nx = h.x + (dx / d) * st;
  const ny = h.y + (dy / d) * st;
  if (!landOk(g, nx, ny)) {
    h.state = 'sit';
    h.wait = 1;
    return;
  }
  h.x = nx;
  h.y = ny;
  h.dir = dx >= 0 ? 1 : -1;
  h.ph += dt * (h.state === 'flee' ? 3.2 : 2.2);
}

function nearTree(g: Game, x: number, y: number, minD: number, maxD: number): { x: number; y: number } | null {
  const w = g.world;
  let best: { x: number; y: number } | null = null;
  let bd = 1e9;
  for (let k = 0; k < 14; k++) {
    const a = Math.random() * Math.PI * 2;
    const d = minD + Math.random() * (maxD - minD);
    const tx = Math.floor(x + Math.cos(a) * d);
    const ty = Math.floor(y + Math.sin(a) * d * 0.8);
    if (tx < 1 || ty < 1 || tx >= w.w - 1 || ty >= w.h - 1) continue;
    const o = w.objs[ty * w.w + tx];
    if (o && o.kind === 'tree' && landOk(g, tx + 0.5, ty + 1.05)) {
      const dd = Math.hypot(tx + 0.5 - x, ty - y);
      if (dd < bd) {
        bd = dd;
        best = { x: tx, y: ty };
      }
    }
  }
  return best;
}

function stepSquirrel(g: Game, s: Squirrel, dt: number) {
  const th = threat(g, s.x, s.y, 3.4);
  if (th && (s.state === 'sit' || s.state === 'run')) {
    const t = s.tree && Math.hypot(s.tree.x + 0.5 - s.x, s.tree.y - s.y) < 4 ? s.tree : nearTree(g, s.x, s.y, 0.5, 5);
    if (t) {
      s.tree = t;
      s.state = 'run';
      s.wait = 0;
    }
  }
  switch (s.state) {
    case 'sit':
      s.wait -= dt;
      if (s.wait <= 0) {
        const t = nearTree(g, s.x, s.y, 2.5, 8);
        if (t) {
          s.tree = t;
          s.state = 'run';
        } else s.wait = 2;
      }
      break;
    case 'run': {
      if (!s.tree) {
        s.state = 'sit';
        break;
      }
      const tx = s.tree.x + 0.5;
      const ty = s.tree.y + 1.0;
      const dx = tx - s.x;
      const dy = ty - s.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.14) {
        s.state = 'climb';
        s.t = 0;
        s.x = tx;
        s.y = ty;
        break;
      }
      const st = Math.min(d, 5 * dt);
      s.x += (dx / d) * st;
      s.y += (dy / d) * st;
      s.dir = dx >= 0 ? 1 : -1;
      s.ph += dt * 4.5;
      break;
    }
    case 'climb':
      s.h = Math.min(1, s.h + dt * 1.5);
      if (s.h >= 1) {
        s.state = 'perch';
        s.wait = 2 + Math.random() * 4;
      }
      break;
    case 'perch':
      s.wait -= dt;
      if (s.wait <= 0 && !threat(g, s.x, s.y, 3)) s.state = 'down';
      break;
    case 'down':
      s.h = Math.max(0, s.h - dt * 1.7);
      if (s.h <= 0) {
        s.state = 'sit';
        s.wait = 1 + Math.random() * 3;
      }
      break;
  }
}

export function updateCritters(g: Game, dt: number) {
  if (g.mode !== 'play' || !g.world) return;
  if (lastG !== g.world) {
    lastG = g.world;
    acc = 0;
  }
  if (g.nightK > 0.7) return;
  const F = fauna(g);
  for (const h of F.hares) stepHare(g, h, dt);
  for (const s of F.squirrels) stepSquirrel(g, s, dt);
  acc += dt;
}

/* ───────────── Рисование ───────────── */

function drawHare(ctx: Ctx, g: Game, h: Hare, winter: boolean) {
  const t = g.waterT;
  const body = winter ? '#eef2f6' : '#a8865c';
  const dark = winter ? '#b8c2cc' : '#7a5a38';
  const light = winter ? '#ffffff' : '#d8c09a';
  const px = Math.round(h.x * TW);
  const py = Math.round(h.y * TH);
  const moving = h.state !== 'sit';
  const hop = moving ? Math.round(Math.abs(Math.sin(h.ph * Math.PI)) * (h.state === 'flee' ? 4 : 3)) : 0;
  const d = h.dir;
  const X = (dx: number) => px + dx * d;
  const R = (dx: number, dy: number, w: number, hh: number, col: string) => {
    ctx.fillStyle = col;
    const x0 = d > 0 ? px + dx : px - dx - w + 1;
    ctx.fillRect(x0, py - hop + dy, w, hh);
  };
  void X;
  ctx.fillStyle = 'rgba(10,10,28,0.28)';
  ctx.fillRect(px - 4, py, 8, 2);
  if (!moving) {
    // сидит столбиком: ушами водит
    const tw = Math.sin(t * 5 + h.id * 2) > 0.8 ? 1 : 0;
    R(-2, -6, 5, 4, body);
    R(-2, -3, 5, 3, dark);
    R(-3, -2, 2, 2, light); // хвост
    R(1, -8, 3, 3, body); // голова
    R(1 + tw, -12, 1, 4, body);
    R(3 - tw, -12, 1, 4, dark);
    R(3, -7, 1, 1, '#1a1018'); // глаз
    R(4, -6, 1, 1, light);
  } else {
    // прыжок: в воздухе тело вытягивается, при приземлении — поджимается
    const air = hop >= 2;
    const land = hop === 0;
    const ex = air ? 1 : land ? -1 : 0;
    R(-3 - (air ? 1 : 0), land ? -4 : -4, 7 + ex, land ? 4 : 3, body);
    R(-3 - (air ? 1 : 0), land ? -1 : -2, 7 + ex, 1, light);
    R(-5 - (air ? 1 : 0), -3, 2, 2, light); // хвост
    R(3 + ex, -6 + (air ? -1 : land ? 1 : 0), 3, 3, body); // голова
    R(4 + ex + (air ? 1 : 0), -9 + (air ? -1 : land ? 1 : 0), 1, air ? 4 : 3, body);
    R(5 + ex, -9 + (air ? -1 : land ? 1 : 0), 1, air ? 3 : 2, dark);
    R(5 + ex, -5 + (air ? -1 : land ? 1 : 0), 1, 1, '#1a1018');
    // задние лапы: выпрямлены в полёте, поджаты на земле
    R(-3 - (air ? 2 : 0), air ? -2 : -1, air ? 5 : 3, 1 + (hop > 1 ? 0 : 1), dark);
  }
}

function drawSquirrel(ctx: Ctx, g: Game, s: Squirrel, winter: boolean) {
  const t = g.waterT;
  const col = winter ? '#8a8e96' : '#c8662a';
  const dark = winter ? '#6a6e76' : '#8a4218';
  const light = winter ? '#d8dce4' : '#f0d8b0';
  const d = s.dir;
  const px = Math.round(s.x * TW);
  const onTree = s.state === 'climb' || s.state === 'perch' || s.state === 'down';
  const lift = onTree ? Math.round(s.h * 15) : 0;
  const py = Math.round(s.y * TH) - lift;
  const bounce = s.state === 'run' ? Math.round(Math.abs(Math.sin(s.ph * Math.PI)) * 2) : 0;
  const R = (dx: number, dy: number, w: number, hh: number, c: string) => {
    ctx.fillStyle = c;
    const x0 = d > 0 ? px + dx : px - dx - w + 1;
    ctx.fillRect(x0, py - bounce + dy, w, hh);
  };
  if (!onTree) {
    ctx.fillStyle = 'rgba(10,10,28,0.26)';
    ctx.fillRect(px - 3, py, 6, 1);
  }
  if (onTree) {
    // на стволе: смотрит вверх/в сторону
    R(0, -6, 3, 5, col);
    R(0, -3, 1, 3, light);
    R(1, -8, 3, 3, col);
    R(3, -7, 1, 1, '#1a1018');
    R(-3, -9, 2, 7, dark);
    R(-2, -11 + (Math.sin(t * 6 + s.id) > 0.7 ? 1 : 0), 2, 3, col);
  } else if (s.state === 'run') {
    R(-2, -4, 5, 3, col);
    R(2, -6, 3, 3, col);
    R(4, -5, 1, 1, '#1a1018');
    R(2, -8, 1, 2, dark);
    R(-4, -7, 2, 5, dark); // хвост дугой
    R(-3, -9, 2, 3, col);
  } else {
    // сидит столбиком, хвост кренделем
    const tw = Math.sin(t * 7 + s.id) > 0.75 ? 1 : 0;
    R(-1, -6, 3, 5, col);
    R(0, -4, 1, 3, light);
    R(1, -8, 3, 3, col);
    R(3, -7, 1, 1, '#1a1018');
    R(1, -10, 1, 2, dark);
    R(-3, -9 + tw, 2, 7, dark);
    R(-3, -11 + tw, 3, 3, col);
    R(2, -4, 2, 1, dark); // лапки с орехом
    R(3, -5, 1, 1, '#7a5230');
  }
}

export function drawCrittersRow(ctx: Ctx, g: Game, r: number) {
  if (g.nightK > 0.75) return;
  const F = S.get(g.world);
  if (!F) return;
  const winter = iceK(g) > 0.5;
  const fade = Math.max(0, Math.min(1, (0.75 - g.nightK) / 0.25));
  ctx.globalAlpha = fade;
  for (const h of F.hares) if (Math.floor(h.y) === r) drawHare(ctx, g, h, winter);
  for (const s of F.squirrels) if (Math.floor(s.y) === r) drawSquirrel(ctx, g, s, winter);
  ctx.globalAlpha = 1;
}

/* ───────────── Тени орлов ───────────── */

const EAGLES = [
  { cx: 0.5, cy: 0.5, R: 300, w: 0.052, off: 0, per: 150, ph: 0 },
  { cx: 0.42, cy: 0.58, R: 220, w: -0.07, off: 80, per: 190, ph: 2.1 },
];

export function drawEagleShadows(ctx: Ctx, g: Game, left: number, top: number, vw: number, vh: number) {
  const day = Math.max(0, Math.min(1, (lightOf(g) - 0.45) / 0.3));
  if (day < 0.05) return;
  const W = g.world.w * TW;
  const H = g.world.h * TH;
  const camp = g.buildings[0];
  const t = g.waterT;
  for (let i = 0; i < EAGLES.length; i++) {
    const e = EAGLES[i];
    // орлы появляются редко: часть цикла в небе, часть — вне острова
    const m = ((t + e.off) % e.per) / e.per;
    const vis = m < 0.55 ? Math.min(1, m / 0.06, (0.55 - m) / 0.06) : 0;
    if (vis <= 0) continue;
    const cx = i === 0 && camp ? (camp.x + 1) * TW : W * e.cx;
    const cy = i === 0 && camp ? (camp.y + 2) * TH : H * e.cy;
    const a = t * e.w + e.ph;
    const x = cx + Math.cos(a) * e.R * 1.3 + Math.sin(t * 0.05 + i) * 40;
    const y = cy + Math.sin(a) * e.R * 0.85;
    if (x < left - 40 || x > left + vw + 40 || y < top - 40 || y > top + vh + 40) continue;
    const head = Math.atan2(Math.cos(a) * e.w * 0.85, -Math.sin(a) * e.w * 1.3) + (e.w < 0 ? 0 : 0);
    const flap = 0.78 + 0.22 * Math.sin(t * 1.4 + i * 3) * Math.sin(t * 0.23);
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.rotate(head);
    ctx.globalAlpha = 0.2 * day * vis;
    ctx.fillStyle = '#0a1232';
    // тело, хвост и широкие перья крыльев — ступенчатый силуэт
    ctx.fillRect(-3, -1, 8, 2);
    ctx.fillRect(5, 0, 2, 1);
    ctx.fillRect(-7, -1, 4, 2);
    ctx.fillRect(-9, 0, 2, 1);
    for (let k = 0; k < 7; k++) {
      const wl = Math.round((3 + k * 2.1) * flap);
      const back = k * 0.9;
      ctx.fillRect(Math.round(-1 - back), -wl - 1, 4, 1 + (k < 5 ? 1 : 0));
      ctx.fillRect(Math.round(-1 - back), wl, 4, 1 + (k < 5 ? 1 : 0));
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}
