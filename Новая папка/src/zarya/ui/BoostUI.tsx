import { useEffect, useState, type ReactElement } from 'react';
import { BUILDINGS } from '../game/data';
import type { Game } from '../game/game';
import { seasonInfo } from '../game/seasons';
import { ransomRaid } from '../game/battle';
import { DAY_LENGTH } from '../game/data';
import {
  FEAST_COST, GARRISON_MAX, MUTINY_BUYOFF, MUTINY_SPY, RATIONS_PER_BATCH, SALT_COST, SPY_COST, answerPetition, archOfB, contractLabel, cooldownLeft, feastActive, fulfillContract, garrisonAdd, garrisonOf,
  garrisonRemove, inShield, isTowerType, itemName, mutinyAct, nx, petitionText, ransomCost, saltSupplies, sendSpy, shieldLeft, spawningNow, startFeast, zealActive,
} from '../game/boost';

/** лёгкое обновление интерфейса: читаем состояние игры дважды в секунду */
function useTick(ms = 450) {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((v) => v + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

const say = (g: Game, r: string | null) => {
  if (r) g.msg(r, 'warn');
};

/* ───────────── Откуп от набега ───────────── */

export function RansomButtons({ game, id, n }: { game: Game; id: number; n: number }) {
  const c = ransomCost(n);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button onClick={() => say(game, ransomRaid(game, id, 'gold'))} disabled={game.res.gold < c.gold} className="px-btn px-btn-gold px-2.5 py-1.5 text-[13px] font-bold" title="Враги берут золото и уходят домой без боя и грабежа">
        💰 Откупиться · {c.gold}🪙
      </button>
      <button onClick={() => say(game, ransomRaid(game, id, 'food'))} disabled={game.res.food < c.food} className="px-btn px-2.5 py-1.5 text-[13px] font-bold" title="То же, но едой">
        🍖 {c.food}
      </button>
    </div>
  );
}

/** плашка вверху экрана: щит новичка, передышка и набег с кнопкой «Откупиться» */
export function RaidBanner({ game }: { game: Game }) {
  useTick();
  if (game.mode !== 'play') return null;
  const raids = game.marches.filter((m) => m.incoming && !m.resolved);
  const shield = inShield(game);
  const cd = cooldownLeft(game);
  const zeal = zealActive(game);
  const spawn = spawningNow(game);
  return (
    <div className="pointer-events-none absolute left-1/2 top-[84px] z-20 flex -translate-x-1/2 flex-col items-center gap-1.5">
      {raids.map((m) => {
        const away = (m.phase ?? 'go') !== 'go';
        const t = game.towns.find((q) => q.id === m.townId);
        return (
          <div key={m.id} className="px-panel pointer-events-auto flex flex-wrap items-center gap-3 px-3 py-2" style={{ borderColor: '#e0503a' }}>
            <div className="text-[14px] font-bold text-[#ffb09a]">
              {away ? (m.phase === 'back' ? '↩ Налётчики уходят' : '⚔ Налётчики у стен!') : `⚠ Набег из «${t?.name ?? 'моря'}»: ${m.startN ?? m.n} воинов идут на деревню`}
            </div>
            {!away && <RansomButtons game={game} id={m.id} n={m.startN ?? m.n} />}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {shield && (
          <div className="px-inset pointer-events-auto px-2.5 py-1 text-[12px] text-[#9affaa]" title="Первые дни ни один город или банда не нападёт — только одиночные ночные воришки">
            🛡 Щит новичка: ещё {shieldLeft(game)} дн.
          </div>
        )}
        {!shield && cd > 0 && (
          <div className="px-inset pointer-events-auto px-2.5 py-1 text-[12px] text-[#9ad8ff]" title="После набега или ограбления враги не нападают">
            🕊 Передышка: {cd} дн.
          </div>
        )}
        {zeal && (
          <div className="px-inset pointer-events-auto px-2.5 py-1 text-[12px] text-[#ffd27a]" title="+15% к скорости и морали армии в следующем походе">
            🍺 Боевой задор
          </div>
        )}
        {spawn && (
          <div className="px-inset pointer-events-auto px-2.5 py-1 text-[12px] text-[#9affea]" title="Рыбацкие лодки и береговой сбор приносят вдвое больше еды">
            🐟 Весенний нерест
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────── Карточка здания: гарнизон, пир, засолка ───────────── */

export function BuildingExtras({ game, id, type, done }: { game: Game; id: number; type: string; done: boolean }) {
  useTick();
  if (!done) return null;
  const arch = archOfB(type);
  const N = nx(game);
  const blocks: ReactElement[] = [];
  if (isTowerType(type)) {
    const list = garrisonOf(game, id);
    blocks.push(
      <div key="tw" className="px-inset flex flex-col gap-1.5 px-2 py-1.5 text-[13px] text-[#e8d4a8]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[14px] font-bold">
            🏹 Гарнизон: <b className={list.length ? 'text-[#8aff9a]' : 'text-[#ffcf6a]'}>{list.length}</b> / {GARRISON_MAX}
          </span>
          <span className="flex gap-1">
            <button onClick={() => say(game, garrisonRemove(game, id))} disabled={!list.length} className="px-btn px-btn-red px-2.5 py-0.5 text-[15px] font-bold disabled:opacity-40">
              [ − ]
            </button>
            <button onClick={() => say(game, garrisonAdd(game, id))} disabled={list.length >= GARRISON_MAX} className="px-btn px-btn-green px-2.5 py-0.5 text-[15px] font-bold text-white disabled:opacity-40">
              [ + ]
            </button>
          </span>
        </div>
        {list.length > 0 && <div className="text-[12px] text-[#c8e8b0]">{list.map((u) => u.name).join(', ')}</div>}
        <div className="text-[11px] text-[#a08868]">Стрелки с луком, арбалетом или мушкетом бьют врагов, налётчиков и волков на +50% дальше и сильнее и неуязвимы для ближнего боя, пока башня цела.</div>
      </div>,
    );
  }
  if (arch === 'tavern') {
    const on = feastActive(game);
    blocks.push(
      <div key="tv" className="px-inset flex flex-col gap-1.5 px-2 py-1.5 text-[13px] text-[#e8d4a8]">
        <button onClick={() => say(game, startFeast(game, id))} disabled={on || game.res.food < FEAST_COST.food || game.res.gold < FEAST_COST.gold} className="px-btn px-btn-gold px-2.5 py-1.5 text-[13px] font-bold" title="Вечером воины и жители соберутся у трактира: счастье +10, армия получает «Боевой задор»">
          🍺 Закатить пир для дружины · {FEAST_COST.food}🍖 {FEAST_COST.gold}🪙
        </button>
        <div className="text-[11px] text-[#a08868]">{on ? 'Пир готовится — все соберутся вечером…' : 'Счастье +10 и «Боевой задор»: +15% к скорости и морали в следующем походе.'}</div>
      </div>,
    );
  }
  if (arch === 'granary' || type === 'tb_bakery') {
    const autumn = seasonInfo(game).idx === 2;
    blocks.push(
      <div key="sl" className="px-inset flex flex-col gap-1.5 px-2 py-1.5 text-[13px] text-[#e8d4a8]">
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => say(game, saltSupplies(game))} disabled={!autumn || game.res.food < SALT_COST.food || game.res.wood < SALT_COST.wood} className="px-btn px-btn-gold px-2.5 py-1.5 text-[13px] font-bold" title="Осенью: 30 еды + 10 дерева → Зимние пайки">
            🧂 Заготовить припасы на зиму
          </button>
          <span className="text-[12px] text-[#ffe9a8]">Пайков: <b>{Math.floor(N.rations)}</b></span>
        </div>
        <div className="text-[11px] text-[#a08868]">
          {autumn ? `Тратит ${SALT_COST.food} еды и ${SALT_COST.wood} дерева → ${RATIONS_PER_BATCH} пайков. Зимой каждая трапеза из пайка насыщает на 45% сильнее.` : 'Кнопка открывается осенью.'}
        </div>
      </div>,
    );
  }
  void BUILDINGS;
  return blocks.length ? <>{blocks}</> : null;
}

/* ───────────── Дипломатия: контракты и лазутчики ───────────── */

export function ContractBox({ game, townId }: { game: Game; townId: number }) {
  useTick(700);
  const c = nx(game).contracts[townId];
  if (!c) return <div className="px-inset px-2 py-1.5 text-[12px] text-[#a08868]">📜 Новых контрактов нет — загляните позже.</div>;
  const have = game.res[c.kind] >= c.n;
  const left = Math.max(1, Math.ceil((c.until - game.time) / DAY_LENGTH));
  return (
    <div className="px-inset flex flex-col gap-1.5 px-2.5 py-2">
      <div className="text-[13px] font-bold text-[#ffe9a8]">📜 Контракт на поставку (ещё {left} дн.)</div>
      <div className="text-[13px] text-[#e8d4a8]">
        Сдать <b className="text-[#ffe27a]">{c.n} {contractLabel(c.kind)}</b> → <b className="text-[#ffe27a]">{c.gold}🪙</b>, редкий предмет «{itemName(c.item)}», отношение <b className="text-[#8aff9a]">+12</b>
      </div>
      <button onClick={() => say(game, fulfillContract(game, townId))} disabled={!have} className="px-btn px-btn-green self-start px-2.5 py-1.5 text-[13px] font-bold text-white">
        📦 Выполнить {have ? '' : `(есть ${Math.floor(game.res[c.kind])})`}
      </button>
    </div>
  );
}

export function SpyBox({ game, townId }: { game: Game; townId: number }) {
  useTick(700);
  const N = nx(game);
  const r = N.recon[townId];
  const cd = (N.spyCd[townId] ?? 0) > game.time;
  return (
    <div className="px-inset flex flex-col gap-1.5 px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => say(game, sendSpy(game, townId))} disabled={cd || game.res.gold < SPY_COST} className="px-btn px-btn-red px-2.5 py-1.5 text-[13px] font-bold" title="С шансом успеха лазутчик откроет ворота, подожжёт амбар или вскроет состав армии">
          🗡️ Послать лазутчика · {SPY_COST}🪙
        </button>
        {cd && <span className="text-[12px] text-[#a08868]">лазутчик в пути…</span>}
      </div>
      {r && (
        <div className="text-[12px] text-[#9affaa]">
          📜 Разведка: воинов <b>{r.soldiers}</b>, оборона <b>{r.def}</b>, ловушек <b>{r.traps}</b>
        </div>
      )}
      <div className="text-[11px] text-[#a08868]">Успех: ворота открыты (гарнизон −45%), амбар сожжён или точные данные о армии и ловушках.</div>
    </div>
  );
}

/* ───────────── Двор: просьбы наместников и мятеж ───────────── */

export function CourtExtras({ game }: { game: Game }) {
  useTick(700);
  const N = nx(game);
  const M = N.mutiny;
  if (!N.pets.length && !M) return null;
  return (
    <div className="flex flex-col gap-2">
      {M && (
        <div className="px-panel-dark flex flex-col gap-2 p-3" style={{ borderColor: '#e0503a' }}>
          <div className="text-[14px] font-bold text-[#ff9a8a]">🔥 Мятеж наместника {M.name}!</div>
          <div className="text-[12px] text-[#c8b088]">Осталось {Math.max(1, Math.ceil((M.until - game.time) / DAY_LENGTH))} дн. — иначе провинция выйдет из повиновения.</div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => say(game, mutinyAct(game, 'buyoff'))} disabled={game.res.gold < MUTINY_BUYOFF} className="px-btn px-btn-gold px-2.5 py-1.5 text-[13px] font-bold">💰 Откупиться · {MUTINY_BUYOFF}🪙</button>
            <button onClick={() => say(game, mutinyAct(game, 'punish'))} disabled={game.army < 4} className="px-btn px-btn-red px-2.5 py-1.5 text-[13px] font-bold" title="Нужно не менее 4 воинов; шанс 75%">⚔ Карательный отряд</button>
            <button onClick={() => say(game, mutinyAct(game, 'spy'))} disabled={game.res.gold < MUTINY_SPY} className="px-btn px-2.5 py-1.5 text-[13px] font-bold" title="Шанс 70%">🗡️ Убрать лазутчиком · {MUTINY_SPY}🪙</button>
          </div>
        </div>
      )}
      {N.pets.map((p) => {
        const tx = petitionText(game, p);
        const k = p.kind === 'food' ? game.res.food : game.res.gold;
        return (
          <div key={p.id} className="px-panel-dark flex flex-wrap items-center justify-between gap-2 p-3">
            <div>
              <div className="text-[13px] font-bold text-[#ffe9a8]">📯 {tx.title}</div>
              <div className="text-[12px] text-[#c8b088]">Цена: {tx.cost} → {tx.reward}</div>
            </div>
            <div className="flex gap-2">
              <button onClick={() => say(game, answerPetition(game, p.id, true))} disabled={k < p.n} className="px-btn px-btn-green px-2.5 py-1.5 text-[13px] font-bold text-white">Исполнить</button>
              <button onClick={() => say(game, answerPetition(game, p.id, false))} className="px-btn px-btn-red px-2.5 py-1.5 text-[13px] font-bold">Отказать</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
