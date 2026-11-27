/* ═══════════════════════════════════════════════════════════════════════════
   Новые связки систем: щит новичка и безопасность от набегов, откуп, трофеи,
   семейные династии, гарнизоны башен, безопасные тракты и торговля, контракты
   соседей, лазутчики, сезонные заготовки, интриги наместников, пир и памятники.
   Всё состояние лежит в g.ext.nx (сериализуется общим сериализатором и
   создаётся лениво — старые сохранения совместимы).
   ═══════════════════════════════════════════════════════════════════════════ */
import { BUILDINGS, DAY_LENGTH, TH, TW } from './data';
import type { Game, Unit } from './game';
import { chron, dayNo, emptyCargo, type Caravan } from './extstate';
import { dismissGovernor, executeGovernor, heroOf } from './social';
import { findFoeById, foeNear, killPerson, registerPerson } from './life';
import { battleUnits, campaignPos } from './battle';
import type { March, Town } from './towns';
import { seasonInfo, iceK } from './seasons';
import { ITEMS } from './lifeData';
import { capitalSpot } from './caravans';
import { nickOf } from './extra';

/* ───────────── Состояние ───────────── */

export interface Chest {
  id: number;
  x: number;
  y: number;
  gold: number;
  weapons: string[];
  captive: boolean;
  morale: boolean;
  t: number;
  open?: number;
}
export interface Contract {
  kind: 'wood' | 'stone' | 'goods' | 'food';
  n: number;
  gold: number;
  item: string;
  until: number;
}
export interface Petition {
  id: number;
  townId: number;
  kind: 'food' | 'gold';
  n: number;
  until: number;
}
export interface Mutiny {
  townId: number;
  heroId: number;
  name: string;
  until: number;
}
export interface Monument {
  id: number;
  x: number;
  y: number;
  name: string;
  nick: string;
  t: number;
}
export interface Recon {
  soldiers: number;
  def: number;
  traps: number;
  until: number;
}
export interface NxState {
  safeUntil: number;
  townLast: Record<number, number>;
  chests: Chest[];
  garrison: Record<number, number[]>;
  rations: number;
  contracts: Record<number, Contract | null>;
  contractT: Record<number, number>;
  petT: number;
  pets: Petition[];
  mutiny: Mutiny | null;
  sus: Record<number, number>;
  spawn: { until: number; year: number } | null;
  spawnYear: number;
  feast: { bid: number; state: 'wait' | 'on'; t: number } | null;
  zealUntil: number;
  monuments: Monument[];
  tradeDay: number;
  recon: Record<number, Recon>;
  spyCd: Record<number, number>;
  shieldMsg: boolean;
  famT: number;
  idc: number;
}

export function nx(g: Game): NxState {
  const X = g.ext as unknown as { nx?: NxState };
  let n = X.nx;
  if (!n) {
    n = X.nx = {
      safeUntil: 0, townLast: {}, chests: [], garrison: {}, rations: 0, contracts: {}, contractT: {}, petT: 3.2 * DAY_LENGTH, pets: [], mutiny: null,
      sus: {}, spawn: null, spawnYear: 0, feast: null, zealUntil: 0, monuments: [], tradeDay: 0, recon: {}, spyCd: {}, shieldMsg: false, famT: 0, idc: 1,
    };
  }
  // старые сохранения: недостающие поля
  n.townLast ??= {};
  n.chests ??= [];
  n.garrison ??= {};
  n.contracts ??= {};
  n.contractT ??= {};
  n.pets ??= [];
  n.sus ??= {};
  n.monuments ??= [];
  n.recon ??= {};
  n.spyCd ??= {};
  return n;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const archK = (type: string) => BUILDINGS[type]?.arch ?? type;
export const archOfB = archK;

/* ═════════════ Мирный старт, передышка, неприкосновенный запас ═════════════ */

export const shieldDays = (g: Game) => (g.diff === 'easy' ? 12 : 7);
export const cooldownDays = (g: Game) => (g.diff === 'easy' ? 8 : 5);
export const TOWN_REPEAT_DAYS = 8;

/** идут ли ещё первые дни «Щита новичка» */
export const inShield = (g: Game) => dayNo(g) <= shieldDays(g);
export const shieldLeft = (g: Game) => Math.max(0, shieldDays(g) - dayNo(g) + 1);
/** сколько игровых дней осталось до конца передышки после набега (0 — нет) */
export function cooldownLeft(g: Game): number {
  return Math.max(0, Math.ceil((nx(g).safeUntil - g.time) / DAY_LENGTH));
}

/** может ли бот (город / банда / драккары) сейчас совершить военный набег на игрока */
export function raidsAllowed(g: Game, t?: Town): boolean {
  if (g.dev.noRaids) return false;
  if (inShield(g)) return false;
  const N = nx(g);
  if (g.time < N.safeUntil) return false;
  if (g.marches.some((m) => m.incoming)) return false;
  if (t) {
    const last = N.townLast[t.id];
    if (last !== undefined && g.time - last < TOWN_REPEAT_DAYS * DAY_LENGTH) return false;
  }
  return true;
}

/** ночные воришки: во время щита — только одиночные воры, в передышку — никто */
export function nightRaidPlan(g: Game): { allowed: boolean; thievesOnly: boolean; max: number } {
  if (g.dev.noRaids) return { allowed: false, thievesOnly: true, max: 0 };
  if (g.time < nx(g).safeUntil) return { allowed: false, thievesOnly: true, max: 0 };
  if (inShield(g)) return { allowed: true, thievesOnly: true, max: 1 };
  return { allowed: true, thievesOnly: false, max: 99 };
}

/** фиксируем набег/ограбление: старт общей передышки (и штраф повторов для города) */
export function markRaid(g: Game, t?: Town, plundered = false) {
  const N = nx(g);
  const fresh = g.time >= N.safeUntil;
  N.safeUntil = Math.max(N.safeUntil, g.time + cooldownDays(g) * DAY_LENGTH);
  if (t && plundered) N.townLast[t.id] = g.time;
  const d = cooldownDays(g);
  if (fresh) g.msg(`🕊 Передышка: ${d} дн. никто не посмеет напасть на деревню`, 'info');
}

export const RESERVE = { food: 40, wood: 35, stone: 15, gold: 15, goods: 0 } as const;
export type ResK = keyof typeof RESERVE;
/** сколько ресурса враги вправе унести: не более 30% и только сверх неприкосновенного запаса */
export function lootCap(g: Game, k: ResK, want?: number): number {
  const have = Math.floor(g.res[k] ?? 0);
  const cap = Math.max(0, Math.min(Math.floor(have * 0.3), have - RESERVE[k]));
  return Math.max(0, want === undefined ? cap : Math.min(cap, Math.floor(want)));
}

/* ═════════════ Откуп от набега ═════════════ */

export function ransomCost(n: number): { gold: number; food: number } {
  return { gold: 30 + Math.round(n * 7), food: 60 + Math.round(n * 12) };
}

/* ═════════════ Трофеи, сундуки, пленные мастера ═════════════ */

const TROPHY_WEAPONS = ['spear', 'club', 'bow', 'bronze_sword', 'crossbow'];

export function dropTrophy(g: Game, x: number, y: number, n: number, opts: { captiveChance?: number; morale?: boolean; rich?: number } = {}) {
  const N = nx(g);
  const rich = opts.rich ?? 1;
  const weapons: string[] = [];
  const wn = 1 + Math.min(4, Math.floor(n / 4));
  for (let i = 0; i < wn; i++) weapons.push(TROPHY_WEAPONS[Math.floor(Math.random() * Math.min(TROPHY_WEAPONS.length, 3 + Math.floor(g.time / 2400)))]);
  N.chests.push({
    id: N.idc++, x, y, gold: Math.round((22 + n * 9) * rich), weapons, captive: Math.random() < (opts.captiveChance ?? 0.3), morale: opts.morale !== false, t: 0,
  });
  g.msg('🎁 На месте боя остался сундук с трофеями! Подойдите к нему — или его заберут через минуту', 'good');
  g.floatText(x * TW, y * TH - 14, '🎁 Трофеи!', '#ffe27a');
}

function openChest(g: Game, c: Chest) {
  g.gain('gold', c.gold);
  const L = g.life;
  const names: string[] = [];
  for (const w of c.weapons) {
    L.items[w] = (L.items[w] ?? 0) + 1;
    names.push(ITEMS[w]?.name ?? w);
  }
  if (c.morale) {
    L.buffs.atk = Math.max(L.buffs.atk, 240);
    L.moraleBonus = Math.min(0.4, L.moraleBonus + 0.02);
    g.soc.happy = clamp(g.soc.happy + 6, 0, 100);
    g.soc.happyTarget = clamp(g.soc.happyTarget + 2, 0, 100);
  }
  g.msg(`🎁 Трофеи: +${c.gold}🪙, оружие: ${names.join(', ')}. Боевой дух и счастье растут!`, 'good');
  for (let i = 0; i < 14; i++) g.spark(c.x * TW + rnd(-6, 6), c.y * TH - 6, i % 2 ? '#ffe27a' : '#fff6c0');
  g.sfx('coin', c.x * TW, c.y * TH);
  if (c.captive) freeCaptiveMaster(g, c.x, c.y);
}

function freeCaptiveMaster(g: Game, x: number, y: number) {
  const spot = g.freeTilesNear(Math.floor(x), Math.floor(y), 2)[0];
  const u = g.newUnit((spot?.x ?? Math.floor(x)) + 0.5, (spot?.y ?? Math.floor(y)) + 0.5, false);
  u.spawn = 0;
  g.units.push(u);
  registerPerson(g, u, []);
  if (g.x2) g.x2.xp[u.id] = Math.max(g.x2.xp[u.id] ?? 0, 62);
  g.msg(`⛓ Среди пленных нашёлся мастер — ${u.name} вступает в деревню с рангом «Опытный»!`, 'good');
  chron(g, `Освобождён пленный мастер ${u.name}`, 'good');
  g.floatText(u.x * TW, u.y * TH - 18, '▲ Опытный', '#9affaa');
}

/** победа в обороне: сундук на месте боя */
export function trophyForRepel(g: Game, m: March) {
  const camp = g.buildings[0];
  const p = campaignPos(m) ?? (camp ? { x: camp.x + 1.5, y: camp.y + 4 } : null);
  if (!p) return;
  const n = m.startN ?? m.n;
  dropTrophy(g, p.x, p.y, n, { captiveChance: 0.22, rich: m.viking ? 2.2 : 1.4 });
}
/** победа при штурме города: сундук у лагеря */
export function trophyForAssault(g: Game, startN: number) {
  const camp = g.buildings[0];
  if (!camp) return;
  const spot = g.freeTilesNear(camp.x + 1, camp.y + 4, 3)[0];
  dropTrophy(g, (spot?.x ?? camp.x + 1) + 0.5, (spot?.y ?? camp.y + 4) + 0.5, startN, { captiveChance: 0.45, rich: 1.2 });
}

/* ═════════════ Семьи: братство родов и праведный гнев ═════════════ */

function allFolk(g: Game): Unit[] {
  const out: Unit[] = [...g.units, ...g.guards];
  for (const m of g.marches) if (!m.incoming && m.members) out.push(...m.members);
  return out;
}

/** вызывается, когда член рода погиб или тяжело ранен: родственники рядом впадают в гнев */
export function famAnger(g: Game, victim: Unit) {
  if (!victim.fam) return;
  let n = 0;
  for (const u of allFolk(g)) {
    if (u === victim || u.fam !== victim.fam || u.child) continue;
    if (Math.hypot(u.x - victim.x, u.y - victim.y) > 10) continue;
    u.rage = 15;
    n++;
    g.floatText(u.x * TW, u.y * TH - 24, '🔥 Праведный гнев!', '#ff9a4a');
  }
  if (n) g.msg(`🔥 Родичи ${victim.name} в ярости: урон +25% на 15 секунд`, 'info');
}

export const famWorkK = (u: Unit) => ((u.famB ?? 0) > 0 ? 1.15 : 1);

function famTick(g: Game, dt: number) {
  const N = nx(g);
  for (const u of allFolk(g)) {
    if ((u.rage ?? 0) > 0) {
      u.rage = u.rage! - dt;
      if (Math.random() < dt * 14) g.particles.push({ x: u.x * TW + rnd(-3, 3), y: u.y * TH - rnd(2, 14), vx: rnd(-3, 3), vy: -rnd(10, 22), life: 0.55, max: 0.55, color: Math.random() < 0.5 ? '#ff7a2a' : '#ffc040', size: 1, grav: 0 });
    }
    if ((u.famB ?? 0) > 0) u.famB = u.famB! - dt;
    if ((u.brave ?? 0) > 0) u.brave = u.brave! - dt;
  }
  N.famT -= dt;
  if (N.famT > 0) return;
  N.famT = 1;
  // братство: 2+ родича на одной стройке или в одном цеху
  const groups = new Map<number, Unit[]>();
  for (const u of g.units) {
    if (u.child || u.sleeping || !u.fam) continue;
    const t = u.task;
    const key = (t.type === 'build' || t.type === 'craft') && t.site ? t.site : 0;
    if (!key) continue;
    let l = groups.get(key);
    if (!l) groups.set(key, (l = []));
    l.push(u);
  }
  for (const b of g.buildings) {
    if (!b.done || !b.staff?.length) continue;
    const l = groups.get(b.id) ?? [];
    for (const id of b.staff) {
      const u = g.units.find((q) => q.id === id);
      if (u && !l.includes(u)) l.push(u);
    }
    groups.set(b.id, l);
  }
  for (const l of groups.values()) {
    const byFam = new Map<number, Unit[]>();
    for (const u of l) {
      let a = byFam.get(u.fam);
      if (!a) byFam.set(u.fam, (a = []));
      a.push(u);
    }
    for (const a of byFam.values()) {
      if (a.length < 2) continue;
      for (const u of a) u.famB = 2.6;
      if (Math.random() < 0.06) g.floatText(a[0].x * TW, a[0].y * TH - 26, '🤝', '#ffe9a8');
    }
  }
  // усадьба: тяжёлый труд одного — недовольство всей семьи
  if (g.soc.estates.length) {
    const famCount = new Map<number, number>();
    for (const u of allFolk(g)) if (!u.child && u.fam) famCount.set(u.fam, (famCount.get(u.fam) ?? 0) + 1);
    let add = 0;
    for (const u of g.units) {
      if (u.status === 'free' || !u.estate || !u.fam) continue;
      if (!(u.status === 'slave' || g.soc.corvee === 2)) continue;
      const relatives = (famCount.get(u.fam) ?? 1) - 1;
      if (relatives > 0) add += 0.05 * Math.min(4, relatives);
    }
    if (add > 0) g.soc.unrest = clamp(g.soc.unrest + add, 0, 100);
  }
}

/* ═════════════ Гарнизоны башен ═════════════ */

const SHOOT: Record<string, { reach: number; cd: number; dmg: number }> = {
  bow: { reach: 7, cd: 1.4, dmg: 1.5 },
  crossbow: { reach: 8.5, cd: 1.7, dmg: 2.4 },
  musket: { reach: 9.5, cd: 2.1, dmg: 3.4 },
};
export const GARRISON_MAX = 2;
export const isTowerType = (type: string) => /^(tower|gate|keep)$/.test(archK(type)) || type === 'tower';

export function garrisonOf(g: Game, bid: number): Unit[] {
  const ids = nx(g).garrison[bid] ?? [];
  const out: Unit[] = [];
  for (const id of ids) {
    const u = g.guards.find((q) => q.id === id) ?? g.units.find((q) => q.id === id);
    if (u) out.push(u);
  }
  return out;
}

export function garrisonAdd(g: Game, bid: number): string | null {
  const b = g.buildings.find((q) => q.id === bid);
  if (!b || !b.done || !isTowerType(b.type)) return 'Это не башня';
  const N = nx(g);
  const list = (N.garrison[bid] ??= []);
  if (list.length >= GARRISON_MAX) return `На башне уже ${GARRISON_MAX} стрелка`;
  const cands = [...g.guards, ...g.units.filter((u) => u.role === 'hunter')].filter((u) => !u.tower && !u.sleeping && u.gear?.weapon && SHOOT[u.gear.weapon]);
  if (!cands.length) return 'Нет свободных стрелков: нужны воины или охотники с луком, арбалетом или мушкетом';
  cands.sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y));
  const u = cands[0];
  u.tower = bid;
  list.push(u.id);
  g.msg(`🏹 ${u.name} занимает пост на башне`, 'good');
  return null;
}

export function garrisonRemove(g: Game, bid: number): string | null {
  const list = nx(g).garrison[bid] ?? [];
  const id = list.pop();
  if (id === undefined) return 'На башне никого нет';
  const u = allFolk(g).find((q) => q.id === id);
  if (u) u.tower = undefined;
  return null;
}

function towerTick(g: Game, dt: number) {
  const N = nx(g);
  for (const key of Object.keys(N.garrison)) {
    const bid = Number(key);
    const b = g.buildings.find((q) => q.id === bid && q.done);
    const list = N.garrison[bid];
    if (!b || !list) {
      for (const id of list ?? []) {
        const u = allFolk(g).find((q) => q.id === id);
        if (u) u.tower = undefined;
      }
      delete N.garrison[bid];
      continue;
    }
    const cx = b.x + b.w / 2;
    const topY = b.y * TH + 4;
    for (let i = list.length - 1; i >= 0; i--) {
      const u = g.guards.find((q) => q.id === list[i]) ?? g.units.find((q) => q.id === list[i]);
      if (!u || !u.gear?.weapon || !SHOOT[u.gear.weapon]) {
        if (u) u.tower = undefined;
        list.splice(i, 1);
        continue;
      }
      // стрелок стоит на посту и неуязвим для ближнего боя, пока башня цела
      u.tower = bid;
      u.x = cx + (i ? 0.7 : -0.7);
      u.y = b.y + b.h + 0.2;
      u.path = [];
      u.moving = false;
      u.order = undefined;
      u.cb = undefined;
      u.hp = 10;
      u.sleeping = false;
      const sh = SHOOT[u.gear.weapon];
      u.cd2 = (u.cd2 ?? 0) - dt;
      if (u.cd2 > 0) continue;
      const reach = sh.reach * 1.5;
      let best: { tk: 'raider' | 'animal' | 'foe'; id: number; d: number } | null = null;
      for (const f of battleUnits(g)) {
        if (!f.cb || f.cb.team === 0 || f.cb.hp <= 0) continue;
        const d = Math.hypot(f.x - cx, f.y - (b.y + 1));
        if (d < reach && (!best || d < best.d)) best = { tk: 'foe', id: f.id, d };
      }
      const nf = foeNear(g, cx, b.y + 1, reach);
      if (nf && (!best || nf.d < best.d)) best = nf;
      if (!best) {
        u.cd2 = 0.3;
        continue;
      }
      const foe = findFoeById(g, best.tk, best.id);
      if (!foe) continue;
      u.cd2 = sh.cd;
      foe.hit(sh.dmg * 1.5);
      u.fx = foe.x >= u.x ? 2 : 3;
      u.dir = u.fx;
      // вспышка и трасса выстрела
      const sx = cx * TW;
      const dx = foe.x * TW - sx;
      const dy = foe.y * TH - 8 - topY;
      for (let k = 0; k < 7; k++) {
        const f = k / 6;
        g.particles.push({ x: sx + dx * f, y: topY + dy * f, vx: 0, vy: 0, life: 0.18 + f * 0.06, max: 0.24, color: k % 2 ? '#fff0b0' : '#e8c070', size: 1, grav: 0 });
      }
      g.sfx('battle', sx, topY);
    }
  }
}

/* ═════════════ Безопасные тракты и торговые караваны ═════════════ */

const POST_R = 14;
export function guardPostNear(g: Game, x: number, y: number): boolean {
  for (const b of g.buildings) {
    if (!b.done) continue;
    const a = archK(b.type);
    if (a !== 'inn' && a !== 'tower' && a !== 'gate' && a !== 'keep' && b.type !== 'tower') continue;
    if (Math.hypot(b.x + b.w / 2 - x, b.y + b.h / 2 - y) <= POST_R) return true;
  }
  return false;
}

/** множитель скорости повозки у поста: +30% */
export const caravanSpeedK = (g: Game, c: Caravan) => (guardPostNear(g, c.x, c.y) ? 1.3 : 1);
/** множитель риска засады у поста: −80% */
export const caravanRiskK = (g: Game, c: Caravan) => (guardPostNear(g, c.x, c.y) ? 0.2 : 1);

const SELL: { k: 'food' | 'wood' | 'stone' | 'goods'; keep: number; price: number }[] = [
  { k: 'food', keep: 140, price: 0.9 },
  { k: 'wood', keep: 150, price: 1.1 },
  { k: 'stone', keep: 110, price: 1.5 },
  { k: 'goods', keep: 25, price: 3.2 },
];

function tradeTick(g: Game) {
  const N = nx(g);
  const day = dayNo(g);
  if (day === N.tradeDay) return;
  N.tradeDay = day;
  if (g.mode !== 'play' || day < 3) return;
  if (!g.buildings.some((b) => b.done && archK(b.type) === 'market')) return;
  const X = g.ext;
  const cap = capitalSpot(g);
  const camp = g.buildings[0];
  if (!camp) return;
  for (const t of g.towns) {
    if (t.owner !== 'free' || t.attitude < 60) continue;
    if (X.caravans.some((c) => c.from === t.id && c.trade)) continue;
    if (g.world.landId[(camp.y + 1) * g.world.w + camp.x + 1] !== t.land) continue;
    let best: (typeof SELL)[number] | null = null;
    let bestOver = 0;
    for (const s of SELL) {
      const over = g.res[s.k] - s.keep;
      if (over > 12 && over * s.price > bestOver) {
        best = s;
        bestOver = over * s.price;
      }
    }
    if (!best) continue;
    const start = g.freeTilesNear(Math.floor(cap.x), Math.floor(cap.y), 1)[0];
    const end = g.freeTilesNear(t.x, t.y + 3, 1)[0];
    if (!start || !end) continue;
    const there = g.pf.find(g.world.blocked, start.x, start.y, (x, y) => Math.hypot(x - end.x, y - end.y) < 1.5, end.x, end.y, false, 14000);
    if (!there || !there.length) continue;
    const amount = Math.floor(Math.min(45, g.res[best.k] - best.keep));
    g.spend(best.k, amount);
    const profit = Math.round(amount * best.price * (1.2 + t.attitude / 400));
    const back = [...there].reverse();
    const cargo = emptyCargo();
    cargo.gold = profit;
    const c: Caravan = {
      id: g.nextId++, from: t.id, fromName: `торговля с «${t.name}»`, path: [...there, ...back], pi: 0, x: start.x + 0.5, y: start.y + 0.5,
      sx: cap.x + 0.5, sy: cap.y + 0.5, tx: cap.x + 0.5, ty: cap.y + 0.5, sea: false, seaT: 0, seaDur: 1, cargo, members: [], escort: 0, state: 'go', dir: 2, risk: 0, ambush: null, trade: true,
    };
    X.caravans.push(c);
    g.msg(`🐎 Рынок отправил повозку в «${t.name}»: ${amount} ${best.k === 'food' ? 'еды' : best.k === 'wood' ? 'дерева' : best.k === 'stone' ? 'камня' : 'товаров'} на продажу (≈${profit}🪙)`, 'info');
    g.sfx('cart', c.x * TW, c.y * TH);
    break;
  }
}

/* ═════════════ Контракты соседей ═════════════ */

const CONTRACT_KINDS: { kind: Contract['kind']; n: [number, number]; ppu: number; label: string }[] = [
  { kind: 'wood', n: [30, 50], ppu: 1.5, label: 'дерева' },
  { kind: 'stone', n: [20, 36], ppu: 2.2, label: 'камня' },
  { kind: 'goods', n: [10, 18], ppu: 5, label: 'товаров' },
  { kind: 'food', n: [30, 55], ppu: 1.2, label: 'еды' },
];
export const contractLabel = (k: Contract['kind']) => CONTRACT_KINDS.find((c) => c.kind === k)!.label;
const RARE = ['horse', 'chainmail', 'crossbow', 'steel_sword'];
export const itemName = (id: string) => ITEMS[id]?.name ?? id;

function contractTick(g: Game) {
  const N = nx(g);
  for (const t of g.towns) {
    if (t.owner !== 'free' || t.attitude < 30) {
      N.contracts[t.id] = null;
      continue;
    }
    const cur = N.contracts[t.id];
    if (cur && g.time > cur.until) N.contracts[t.id] = null;
    if (!N.contracts[t.id] && g.time >= (N.contractT[t.id] ?? 0)) {
      const d = CONTRACT_KINDS[Math.floor(Math.random() * CONTRACT_KINDS.length)];
      const n = Math.round(rnd(d.n[0], d.n[1]));
      N.contracts[t.id] = { kind: d.kind, n, gold: Math.round(n * d.ppu * 1.3), item: RARE[Math.floor(Math.random() * RARE.length)], until: g.time + rnd(6, 9) * DAY_LENGTH };
      N.contractT[t.id] = g.time + 4 * DAY_LENGTH;
    }
  }
}

export function fulfillContract(g: Game, townId: number): string | null {
  const N = nx(g);
  const t = g.towns.find((q) => q.id === townId);
  const c = N.contracts[townId];
  if (!t || !c) return 'Контракта нет';
  if (g.res[c.kind] < c.n) return `Не хватает: нужно ${c.n} ${contractLabel(c.kind)}`;
  g.spend(c.kind, c.n);
  g.gain('gold', c.gold);
  g.life.items[c.item] = (g.life.items[c.item] ?? 0) + 1;
  t.attitude = clamp(t.attitude + 12, 0, 100);
  N.contracts[townId] = null;
  N.contractT[townId] = g.time + 3 * DAY_LENGTH;
  g.msg(`📜 Контракт с «${t.name}» выполнен: +${c.gold}🪙, ${itemName(c.item)}, отношение +12`, 'good');
  chron(g, `Выполнен контракт для «${t.name}»`, 'peace');
  g.sfx('coin');
  return null;
}

/* ═════════════ Лазутчики ═════════════ */

export const SPY_COST = 45;
export function sendSpy(g: Game, townId: number): string | null {
  const N = nx(g);
  const t = g.towns.find((q) => q.id === townId);
  if (!t || t.owner !== 'free') return 'Лазутчика можно послать только в чужой город';
  if (g.res.gold < SPY_COST) return `Нужно ${SPY_COST} золота`;
  if ((N.spyCd[townId] ?? 0) > g.time) return 'Лазутчик ещё не вернулся — подождите немного';
  g.spend('gold', SPY_COST);
  N.spyCd[townId] = g.time + 1.2 * DAY_LENGTH;
  const chance = clamp(0.62 - t.tier * 0.04, 0.35, 0.8);
  if (Math.random() > chance) {
    t.attitude = clamp(t.attitude - 8, 0, 100);
    g.msg(`🗡️ Лазутчика схватили в «${t.name}»! Отношение −8`, 'warn');
    return null;
  }
  const kind = Math.random();
  if (kind < 0.34) {
    const before = t.soldiers;
    t.soldiers = Math.max(1, Math.floor(t.soldiers * 0.55));
    g.msg(`🗡️ Лазутчик открыл ворота «${t.name}»: гарнизон ослаблен (${before} → ${t.soldiers})! Штурмуйте сейчас`, 'good');
  } else if (kind < 0.67) {
    t.stock.food *= 0.35;
    t.stock.gold *= 0.7;
    t.soldiers = Math.max(1, Math.floor(t.soldiers * 0.8));
    g.msg(`🔥 Лазутчик поджёг амбар «${t.name}»: припасы сгорели, воины растеряны`, 'good');
    for (let i = 0; i < 18; i++) g.particles.push({ x: (t.x + rnd(-2, 2)) * TW, y: (t.y + rnd(0, 2)) * TH, vx: rnd(-6, 6), vy: -rnd(10, 22), life: 1.3, max: 1.3, color: Math.random() < 0.5 ? '#ff7a2a' : '#4a4a52', size: 2, grav: 0 });
  } else {
    N.recon[t.id] = { soldiers: t.soldiers, def: Math.round(t.soldiers * (1 + t.tier * 0.25) + t.pop * 0.1), traps: Math.max(0, Math.floor(t.tier / 2) + (t.aggr > 0.6 ? 1 : 0)), until: g.time + 5 * DAY_LENGTH };
    g.msg(`📜 Лазутчик вскрыл состав армии «${t.name}»: ${t.soldiers} воинов, ловушек: ${N.recon[t.id].traps}`, 'good');
  }
  return null;
}

/* ═════════════ Сезоны: засолка и нерест ═════════════ */

export const SALT_COST = { food: 30, wood: 10 };
export const RATIONS_PER_BATCH = 12;
export function saltSupplies(g: Game): string | null {
  const s = seasonInfo(g);
  if (s.idx !== 2) return 'Засаливать припасы можно только осенью';
  if (g.res.food < SALT_COST.food || g.res.wood < SALT_COST.wood) return `Нужно ${SALT_COST.food} еды и ${SALT_COST.wood} дерева`;
  g.spend('food', SALT_COST.food);
  g.spend('wood', SALT_COST.wood);
  nx(g).rations += RATIONS_PER_BATCH;
  g.msg(`🧂 Заготовлены Зимние пайки: +${RATIONS_PER_BATCH} (всего ${Math.floor(nx(g).rations)}). Зимой они насыщают на 45% сильнее`, 'good');
  g.sfx('built');
  return null;
}
/** при еде зимой: множитель сытости от Зимних пайков (расходует паёк) */
export function rationBoost(g: Game): number {
  const N = nx(g);
  if (N.rations < 1 || !seasonInfo(g).winter) return 1;
  N.rations -= 1;
  return 1.45;
}
export const spawningNow = (g: Game) => !!nx(g).spawn && g.time < nx(g).spawn!.until;

function seasonTick(g: Game, dt: number) {
  const N = nx(g);
  const s = seasonInfo(g);
  if (N.spawn && g.time >= N.spawn.until) {
    N.spawn = null;
    g.msg('🐟 Весенний нерест закончился', 'info');
  }
  if (!N.spawn && s.idx === 0 && N.spawnYear !== s.year && s.dayIn >= 2 && iceK(g) < 0.12) {
    N.spawnYear = s.year;
    N.spawn = { until: g.time + 3 * DAY_LENGTH, year: s.year };
    g.msg('🐟 Весенний нерест! 3 дня у берега всплёскивает рыба — рыбаки и береговой сбор приносят вдвое больше еды', 'good');
    chron(g, 'Начался весенний нерест у берегов', 'season');
  }
  if (N.spawn) {
    let extra = 0;
    for (const b of g.buildings) {
      if (!b.done) continue;
      const d = BUILDINGS[b.type];
      const a = archK(b.type);
      if (a !== 'lodge' && a !== 'dock' && b.type !== 'lodge') continue;
      const jobs = d.jobs ?? 0;
      const staffK = jobs > 0 ? Math.min(1, (b.staff?.length ?? 0) / jobs) : 1;
      extra += ((d.yield?.food ?? 0) + (d.food ?? 0)) * staffK;
    }
    // береговой сбор: волонтёры собирают рыбу руками
    extra += Math.min(0.12, 0.02 * g.units.filter((u) => !u.child && u.task.type === 'gather').length);
    if (extra > 0) g.gain('food', extra * dt);
  }
}

/* ═════════════ Наместники: просьбы и мятеж ═════════════ */

export function petitionText(g: Game, p: Petition): { title: string; reward: string; cost: string } {
  const t = g.towns.find((q) => q.id === p.townId);
  const nm = t ? `«${t.name}»` : '';
  return p.kind === 'food'
    ? { title: `Наместник ${nm} просит еды в неурожай`, cost: `${p.n}🍖`, reward: 'лояльность +15' }
    : { title: `Наместник ${nm} просит золота на ремонт стен`, cost: `${p.n}🪙`, reward: 'защита города +25%' };
}

export function answerPetition(g: Game, id: number, yes: boolean): string | null {
  const N = nx(g);
  const i = N.pets.findIndex((p) => p.id === id);
  if (i < 0) return 'Просьба устарела';
  const p = N.pets[i];
  const t = g.towns.find((q) => q.id === p.townId);
  if (yes) {
    const k = p.kind === 'food' ? 'food' : 'gold';
    if (g.res[k] < p.n) return `Не хватает ${k === 'food' ? 'еды' : 'золота'}`;
    g.spend(k, p.n);
    if (t) {
      if (p.kind === 'food') t.loyalty = clamp(t.loyalty + 15, 0, 100);
      else t.wall = 6 * DAY_LENGTH;
    }
    g.msg(p.kind === 'food' ? `📯 Просьба исполнена: лояльность «${t?.name}» +15` : `📯 Стены «${t?.name}» отремонтированы: защита +25% на 6 дней`, 'good');
  } else if (t) {
    t.loyalty = clamp(t.loyalty - 4, 0, 100);
    g.msg(`Наместник «${t.name}» недоволен отказом (лояльность −4)`, 'warn');
  }
  N.pets.splice(i, 1);
  return null;
}

function courtTick(g: Game, dt: number) {
  const N = nx(g);
  N.petT -= dt;
  const mine = g.towns.filter((t) => t.owner === 'player' && t.governor != null);
  for (let i = N.pets.length - 1; i >= 0; i--) {
    if (g.time > N.pets[i].until) {
      const t = g.towns.find((q) => q.id === N.pets[i].townId);
      if (t) t.loyalty = clamp(t.loyalty - 3, 0, 100);
      N.pets.splice(i, 1);
    }
  }
  if (N.petT <= 0) {
    N.petT = rnd(3, 4) * DAY_LENGTH;
    const cand = mine.filter((t) => !N.pets.some((p) => p.townId === t.id));
    if (cand.length) {
      const t = cand[Math.floor(Math.random() * cand.length)];
      const kind: Petition['kind'] = Math.random() < 0.5 ? 'food' : 'gold';
      const p: Petition = { id: N.idc++, townId: t.id, kind, n: kind === 'food' ? 30 : 40, until: g.time + 3 * DAY_LENGTH };
      N.pets.push(p);
      g.msg(`📯 Гонец от наместника «${t.name}»: ${kind === 'food' ? 'просит 30 еды в неурожай (лояльность +15)' : 'просит 40 золота на ремонт стен (защита +25%)'}. Вкладка «Двор» → Наместники`, 'info');
      g.sfx('horn');
    }
  }
  // мятеж интригана или казнокрада при низкой лояльности
  for (const t of mine) {
    const h = heroOf(g, t);
    const bad = !!h && (h.trait === 'schemer' || h.trait === 'thief') && t.loyalty < 30;
    N.sus[t.id] = bad ? (N.sus[t.id] ?? 0) + dt : Math.max(0, (N.sus[t.id] ?? 0) - dt * 2);
    if (bad && !N.mutiny && N.sus[t.id] > 1.2 * DAY_LENGTH && h) {
      N.mutiny = { townId: t.id, heroId: h.id, name: h.name, until: g.time + 2 * DAY_LENGTH };
      g.msg(`🔥 Наместник ${h.name} поднимает мятеж в «${t.name}»! Откупитесь, пошлите карателей или уберите его лазутчиком (вкладка «Двор»)`, 'warn');
      chron(g, `Мятеж наместника ${h.name} в «${t.name}»`, 'warn');
      g.sfx('alarm');
    }
  }
  const M = N.mutiny;
  if (M) {
    const t = g.towns.find((q) => q.id === M.townId);
    if (!t || t.owner !== 'player') N.mutiny = null;
    else if (g.time > M.until) {
      t.loyalty = 3;
      N.mutiny = null;
      g.msg(`Мятеж в «${t.name}» не подавлен — провинция выходит из повиновения!`, 'warn');
    }
  }
}

export const MUTINY_BUYOFF = 90;
export const MUTINY_SPY = 55;

/** каратели гибнут поимённо: бойцы берутся из стражи (не с башен) и попадают в книгу павших */
function mutinyCasualties(g: Game, n: number) {
  const pool = g.guards.filter((u) => !u.tower);
  const take = Math.min(n, pool.length);
  for (let i = 0; i < take; i++) {
    const k = Math.floor(Math.random() * pool.length);
    const u = pool.splice(k, 1)[0];
    if (!g.life.people.has(u.id)) registerPerson(g, u, []); // без записи в родословной боец не попал бы в книгу павших
    killPerson(g, u, 'пал при подавлении мятежа', true);
  }
  g.army = Math.max(0, g.army - n);
}
export function mutinyAct(g: Game, how: 'buyoff' | 'punish' | 'spy'): string | null {
  const N = nx(g);
  const M = N.mutiny;
  if (!M) return 'Мятежа нет';
  const t = g.towns.find((q) => q.id === M.townId);
  if (!t) return 'Провинции нет';
  const end = () => {
    N.mutiny = null;
    N.sus[t.id] = 0;
  };
  if (how === 'buyoff') {
    if (g.res.gold < MUTINY_BUYOFF) return `Нужно ${MUTINY_BUYOFF} золота`;
    g.spend('gold', MUTINY_BUYOFF);
    t.loyalty = clamp(t.loyalty + 25, 0, 100);
    end();
    g.msg(`💰 Мятежник ${M.name} откуплен — «${t.name}» успокоилась (лояльность +25)`, 'good');
  } else if (how === 'punish') {
    if (g.army < 4) return 'Для карательного отряда нужно не менее 4 воинов в гарнизоне';
    if (Math.random() < 0.75) {
      mutinyCasualties(g, 1);
      dismissGovernor(g, t.id, true);
      t.loyalty = clamp(t.loyalty + 15, 0, 100);
      end();
      g.msg(`⚔ Каратели подавили мятеж ${M.name} в «${t.name}». Потери: 1 воин`, 'good');
    } else {
      mutinyCasualties(g, 3);
      t.loyalty = clamp(t.loyalty - 5, 0, 100);
      g.msg('Карательный отряд разбит мятежниками (−3 воина)! Мятеж продолжается', 'warn');
    }
  } else {
    if (g.res.gold < MUTINY_SPY) return `Нужно ${MUTINY_SPY} золота`;
    g.spend('gold', MUTINY_SPY);
    if (Math.random() < 0.7) {
      const hid = M.heroId;
      end();
      executeGovernor(g, hid);
      t.loyalty = clamp(t.loyalty + 12, 0, 100);
      g.msg(`🗡️ Лазутчик убрал мятежника ${M.name}. «${t.name}» присмирела`, 'good');
    } else {
      M.until -= 0.5 * DAY_LENGTH;
      g.msg('Лазутчик провалился — мятежник насторожился', 'warn');
    }
  }
  return null;
}

/* ═════════════ Пир в Трактире ═════════════ */

export const FEAST_COST = { food: 45, gold: 30 };
export function startFeast(g: Game, bid: number): string | null {
  const N = nx(g);
  const b = g.buildings.find((q) => q.id === bid);
  if (!b || !b.done || archK(b.type) !== 'tavern') return 'Нужен построенный Трактир';
  if (N.feast) return 'Пир уже готовится';
  if (g.res.food < FEAST_COST.food || g.res.gold < FEAST_COST.gold) return `Нужно ${FEAST_COST.food} еды и ${FEAST_COST.gold} золота`;
  g.spend('food', FEAST_COST.food);
  g.spend('gold', FEAST_COST.gold);
  N.feast = { bid, state: 'wait', t: 0 };
  g.msg('🍺 Пир для дружины назначен — вечером все соберутся у Трактира', 'good');
  g.sfx('horn');
  return null;
}
export const feastActive = (g: Game) => !!nx(g).feast;
export const zealActive = (g: Game) => g.time < nx(g).zealUntil;
/** поход начался: «Боевой задор» держится на время кампании */
export function zealOnLaunch(g: Game) {
  const N = nx(g);
  if (g.time < N.zealUntil) N.zealUntil = Math.max(N.zealUntil, g.time + 1.5 * DAY_LENGTH);
}

function feastTick(g: Game, dt: number) {
  const N = nx(g);
  const F = N.feast;
  if (!F) return;
  const b = g.buildings.find((q) => q.id === F.bid && q.done);
  if (!b) {
    N.feast = null;
    return;
  }
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h + 1;
  if (F.state === 'wait') {
    F.t += dt;
    if (g.life.evening || F.t > DAY_LENGTH * 0.8) {
      F.state = 'on';
      F.t = 0;
      g.soc.happy = clamp(g.soc.happy + 10, 0, 100);
      N.zealUntil = g.time + 4 * DAY_LENGTH;
      g.msg('🍺 Пир начался! Счастье +10, армия получает «Боевой задор» (+15% к скорости и морали в следующем походе)', 'good');
      chron(g, 'В Трактире закатили пир для дружины', 'info');
    }
    return;
  }
  F.t += dt;
  if (F.t > 70) {
    N.feast = null;
    for (const u of g.guards) if (u.order && !u.tower) u.order = undefined;
    return;
  }
  // собираем воинов и свободных жителей
  const pool = [...g.guards.filter((u) => !u.tower), ...g.units.filter((u) => !u.child && u.task.type === 'idle' && u.role !== 'lord')];
  pool.forEach((u, i) => {
    const a = (i / Math.max(1, pool.length)) * Math.PI * 2;
    const tx = cx + Math.cos(a) * (2.2 + (i % 3) * 0.5);
    const ty = cy + Math.sin(a) * 1.2;
    if (g.guards.includes(u)) u.order = { kind: 'move', x: tx, y: ty };
    else if (!u.path.length && Math.hypot(u.x - tx, u.y - ty) > 1.5 && Math.random() < dt * 0.8) {
      const p = g.pf.find(g.world.blocked, Math.floor(u.x), Math.floor(u.y), (x, y) => x === Math.floor(tx) && y === Math.floor(ty), Math.floor(tx), Math.floor(ty), true, 3000);
      if (p && p.length) {
        u.phase = 'goto';
        u.path = p;
      }
    }
  });
  if (Math.random() < dt * 3) g.floatText((cx + rnd(-2, 2)) * TW, (b.y + b.h) * TH - rnd(6, 24), Math.random() < 0.5 ? '🍺' : '♪', '#ffe9a8');
}

/* ═════════════ Памятники героям ═════════════ */

export function heroMonument(g: Game, pid: number, cem: { x: number; y: number; w: number; h: number }, slot: number) {
  const nick = nickOf(g, pid);
  const p = g.life.people.get(pid);
  if (!nick || !p) return;
  const N = nx(g);
  const x = cem.x + 0.6 + (slot % 6) * 0.9;
  const y = cem.y + cem.h + 0.9 + Math.floor(slot / 6) * 0.9;
  N.monuments.push({ id: N.idc++, x, y, name: p.name, nick, t: g.time });
  g.msg(`🗿 Могила героя ${p.name} «${nick}» превращена в обелиск со знаменем: храбрость жителей и воинов в радиусе 10 клеток`, 'good');
  chron(g, `Воздвигнут обелиск герою ${p.name} «${nick}»`, 'good');
}

function monumentTick(g: Game, dt: number) {
  const N = nx(g);
  if (!N.monuments.length) return;
  const folk = allFolk(g);
  for (const m of N.monuments) {
    for (const u of folk) {
      if (Math.hypot(u.x - m.x, u.y - m.y) <= 10) {
        u.brave = 1.4;
        if (u.cb && (u.cb.pan ?? 0) > 0) u.cb.pan = 0;
      }
    }
    if (Math.random() < dt * 1.2) g.particles.push({ x: m.x * TW + rnd(-3, 3), y: m.y * TH - 20, vx: rnd(-2, 2), vy: -rnd(5, 9), life: 1.4, max: 1.4, color: '#ffe9a8', size: 1, grav: 0 });
  }
}

/* ═════════════ Сундуки ═════════════ */

function chestTick(g: Game, dt: number) {
  const N = nx(g);
  if (!N.chests.length) return;
  const folk = allFolk(g);
  for (let i = N.chests.length - 1; i >= 0; i--) {
    const c = N.chests[i];
    c.t += dt;
    if (c.open !== undefined) {
      c.open += dt;
      if (c.open > 1.2) N.chests.splice(i, 1);
      continue;
    }
    const near = folk.some((u) => !u.child && Math.hypot(u.x - c.x, u.y - c.y) < 1.8);
    if (near || c.t > 60) {
      c.open = 0;
      openChest(g, c);
    }
  }
}

/* ═════════════ Общий тик ═════════════ */

let acc = 0;
export function boostUpdate(g: Game, dt: number) {
  if (g.mode !== 'play') return;
  const N = nx(g);
  famTick(g, dt);
  towerTick(g, dt);
  chestTick(g, dt);
  monumentTick(g, dt);
  feastTick(g, dt);
  seasonTick(g, dt);
  courtTick(g, dt);
  acc += dt;
  if (acc >= 1) {
    acc = 0;
    contractTick(g);
    tradeTick(g);
    for (const t of g.towns) if ((t.wall ?? 0) > 0) t.wall = Math.max(0, (t.wall ?? 0) - 1);
    for (const k of Object.keys(N.recon)) if (N.recon[Number(k)].until < g.time) delete N.recon[Number(k)];
    if (!N.shieldMsg && g.time > 8) {
      N.shieldMsg = true;
      g.msg(`🛡 Щит новичка: первые ${shieldDays(g)} дней военные набеги невозможны — только одиночные воришки`, 'good');
    }
  }
}
