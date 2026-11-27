
import { useEffect, useMemo, useRef, useState } from 'react';
import { DIFFS, DIFF_ORDER, SOCIAL, type Difficulty } from '../game/social';
import { MAP_SIZES, MAP_TYPES, SETTLEMENT_DEFAULTS, SPECS, SPEC_ORDER, type MapSize, type MapType, type SpecId } from '../game/meta';
import { CrestImg } from './ExtraUI';
import { CREST_COLORS, CREST_SYMS, crestColor, crestUrl, type CrestSel } from '../game/crest';
import { audio } from '../game/audio';
import type { Game } from '../game/game';
import { DIO_SCENES, setDioScene, type DioScene } from '../game/diorama';
import type { SaveMeta } from '../game/saves';
import { ACHIEVEMENTS, loadGlobalAch } from '../game/achievements';

export interface Setup {
  name: string;
  spec: SpecId;
  size: MapSize;
  type: MapType;
  seed: string;
  diff: Difficulty;
  /** режим обучения: пошаговые задания и подсветка кнопок */
  tutorial: boolean;
  /** герб державы */
  crest: CrestSel;
}

export function randomName() {
  return SETTLEMENT_DEFAULTS[Math.floor(Math.random() * SETTLEMENT_DEFAULTS.length)];
}

interface Props {
  step: 'main' | 'setup';
  setStep: (s: 'main' | 'setup') => void;
  setup: Setup;
  setSetup: (s: Setup) => void;
  onSize: (s: MapSize) => void;
  onType: (t: MapType) => void;
  onStart: () => void;
  onReroll: () => void;
  onHelp: () => void;
  busy: boolean;
  audioOn: boolean;
  onUnlock: () => void;
  onSettings: () => void;
  devMode: boolean;
  onContinue: () => void;
  onLoad: () => void;
  latest: SaveMeta | null;
  saves: SaveMeta[];
  game: Game | null;
}

export function VolumePanel({ vols, setVols, compact }: { vols: { m: number; s: number }; setVols: (m: number, s: number) => void; compact?: boolean }) {
  const Row = ({ label, v, on }: { label: string; v: number; on: (n: number) => void }) => (
    <div className="flex items-center gap-3">
      <span className="font-pixel w-[110px] text-[8px] text-[#e8d4a8]">{label}</span>
      <input type="range" min={0} max={100} value={Math.round(v * 100)} onChange={(e) => on(Number(e.target.value) / 100)} className="px-range min-w-0 flex-1" />
      <span className="font-pixel w-[34px] text-right text-[8px] text-[#ffcf6a]">{Math.round(v * 100)}</span>
    </div>
  );
  return (
    <div className={`flex flex-col gap-2.5 ${compact ? '' : 'px-panel-dark p-4'}`}>
      {!compact && <div className="font-pixel text-[8px] text-[#ffcf6a]">🔊 ЗВУК</div>}
      <Row label="МУЗЫКА" v={vols.m} on={(n) => setVols(n, vols.s)} />
      <Row label="ЭФФЕКТЫ" v={vols.s} on={(n) => setVols(vols.m, n)} />
    </div>
  );
}

function MapIcon({ type }: { type: MapType }) {
  const blobs: Record<MapType, [number, number, number][]> = {
    continent: [[32, 24, 19], [14, 40, 4], [52, 10, 3]],
    continents: [[16, 16, 11], [46, 18, 10], [30, 42, 10]],
    archipelago: [[12, 14, 6], [26, 22, 7], [42, 12, 5], [50, 30, 7], [20, 38, 6], [36, 42, 5], [8, 32, 4]],
    islands: [[14, 14, 5], [46, 22, 6], [24, 40, 5]],
  };
  return (
    <svg viewBox="0 0 64 52" className="h-[52px] w-[64px] shrink-0" style={{ imageRendering: 'pixelated', boxShadow: '0 0 0 2px #0f0906' }}>
      <rect width="64" height="52" fill="#1d6aa6" />
      {blobs[type].map(([x, y, r], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r={r + 1.6} fill="#ecdca6" />
          <circle cx={x} cy={y} r={r} fill="#5fb046" />
          {r > 7 && <circle cx={x + 2} cy={y - 1} r={r * 0.45} fill="#468a39" />}
        </g>
      ))}
    </svg>
  );
}

const SLAV_NAMES = ['Велеград', 'Радогост', 'Ладога', 'Светозар', 'Ярополь', 'Берегиня', 'Златоград', 'Мирогост', 'Купалово', 'Дубрава', 'Яровит', 'Тихомир', 'Стрибожье', 'Лесовичи', 'Заречье', 'Горислав', 'Перунов Брод', 'Звенигород', 'Белояр', 'Любомудрово'];
const QUOTES = [
  'Кто бережёт амбар осенью — тот пирует зимой.',
  'Семь раз отмерь дрова — один раз встреть мороз.',
  'Сильна дружина не мечом, а общим котлом.',
  'Хорошая стена — это сытый и довольный народ.',
  'Огонь в очаге дороже золота в сундуке.',
  'Не руби дуб, под которым отдыхаешь.',
  'Кто с мельником дружен — у того хлеб не чёрств.',
  'Дом строят годами, а гасят в одну ночь — береги искру.',
  'Купец без дороги — что ладья без воды.',
  'Старый волк знает, где зимой ходят овцы.',
];
const BOT_NOTE: Record<string, string> = {
  easy: 'Боты миролюбивы: торгуют, редко нападают и охотно мирятся.',
  normal: 'Боты развиваются вровень с вами, заключают союзы и иногда шлют набеги.',
  hard: 'Боты агрессивны: копят армию, берут пограничные селения и мстят за обиды.',
  brutal: 'Боты безжалостны: нападают рано и часто, объединяются против сильнейшего.',
};

function CrestBanner({ crest }: { crest: CrestSel }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d')!;
    const col = crestColor(crest);
    const cloth = document.createElement('canvas');
    cloth.width = 120;
    cloth.height = 118;
    const cc = cloth.getContext('2d')!;
    cc.fillStyle = col.main;
    cc.fillRect(0, 0, 120, 118);
    cc.fillStyle = col.dark;
    cc.fillRect(0, 0, 120, 5);
    cc.fillRect(0, 0, 4, 118);
    cc.fillRect(116, 0, 4, 118);
    cc.fillStyle = col.light;
    cc.fillRect(0, 5, 120, 2);
    cc.fillStyle = '#e8b44a';
    cc.fillRect(0, 108, 120, 4);
    const img = new Image();
    img.onload = () => {
      cc.imageSmoothingEnabled = false;
      cc.drawImage(img, Math.round(60 - (11 * 6) / 2), 18, 11 * 6, 13 * 6);
      // ласточкин хвост внизу полотнища
      cc.globalCompositeOperation = 'destination-out';
      cc.beginPath();
      cc.moveTo(40, 118);
      cc.lineTo(60, 98);
      cc.lineTo(80, 118);
      cc.closePath();
      cc.fill();
    };
    img.src = crestUrl(crest, 6);
    ctx.imageSmoothingEnabled = false;
    let raf = 0;
    const draw = (ts: number) => {
      const t = ts / 1000;
      ctx.clearRect(0, 0, 150, 200);
      ctx.fillStyle = '#140a05';
      ctx.fillRect(11, 6, 12, 194);
      ctx.fillStyle = '#6a4528';
      ctx.fillRect(13, 8, 8, 192);
      ctx.fillStyle = '#9a6a3c';
      ctx.fillRect(14, 8, 2, 192);
      ctx.fillStyle = '#ffd878';
      ctx.fillRect(10, 0, 14, 8);
      ctx.fillStyle = '#a8561c';
      ctx.fillRect(10, 6, 14, 2);
      for (let x = 0; x < 120; x += 2) {
        const amp = (x / 120) * 6;
        const off = Math.sin(t * 3.2 + x * 0.075) * amp;
        ctx.drawImage(cloth, x, 0, 2, 118, 24 + x, 14 + off, 2, 118);
        // тень на складках
        const sh = Math.cos(t * 3.2 + x * 0.075);
        if (sh > 0.55) {
          ctx.fillStyle = 'rgba(0,0,0,0.16)';
          ctx.fillRect(24 + x, 14 + off, 2, 118);
        } else if (sh < -0.6) {
          ctx.fillStyle = 'rgba(255,255,255,0.1)';
          ctx.fillRect(24 + x, 14 + off, 2, 118);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [crest]);
  return <canvas ref={ref} width={150} height={200} className="mx-auto block" style={{ imageRendering: 'pixelated', width: 150, height: 200 }} />;
}

function Torch({ side }: { side: 'l' | 'r' }) {
  return (
    <div className="mm-torch" style={side === 'l' ? { left: -26 } : { right: -26 }} aria-hidden>
      <div className="stick" />
      <div className="cup" />
      <div className="mm-flame" />
      {[0, 0.7, 1.4].map((d, i) => (
        <i key={i} className="mm-ember" style={{ ['--dl' as string]: `${d}s`, ['--dx' as string]: `${(i - 1) * 7}px` }} />
      ))}
    </div>
  );
}

function Crown() {
  return (
    <svg viewBox="0 0 64 64" className="mm-crown" style={{ imageRendering: 'pixelated' }} aria-hidden>
      <g className="rays" fill="#ffcf6a">
        {Array.from({ length: 12 }, (_, i) => (
          <rect key={i} x="30" y="2" width="4" height={i % 2 ? 8 : 13} transform={`rotate(${i * 30} 32 40)`} opacity={i % 2 ? 0.7 : 1} />
        ))}
      </g>
      <circle cx="32" cy="40" r="15" fill="#e8a838" stroke="#140a05" strokeWidth="3" />
      <circle cx="32" cy="40" r="10" fill="#ffd878" />
      <rect x="26" y="34" width="12" height="3" fill="#fff4c0" />
      <path d="M18 22 L24 12 L28 20 L32 8 L36 20 L40 12 L46 22 L46 28 L18 28Z" fill="#ffd878" stroke="#140a05" strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="18" y="25" width="28" height="3" fill="#c27a1c" />
      <circle cx="32" cy="22" r="2" fill="#d8302a" />
    </svg>
  );
}

function MenuBtn({ icon, label, onClick, disabled, primary, children }: { icon: string; label: string; onClick: () => void; disabled?: boolean; primary?: boolean; children?: React.ReactNode }) {
  return (
    <button onClick={onClick} disabled={disabled} onMouseEnter={() => audio.play('select', { vol: 0.35 })} className={`mm-btn ${primary ? 'primary' : ''}`}>
      <span className="ico">{icon}</span>
      <span className="flex flex-col gap-1.5">
        <span>{label}</span>
        {children}
      </span>
    </button>
  );
}

function HallModal({ onClose }: { onClose: () => void }) {
  const got = useMemo(() => loadGlobalAch(), []);
  const n = Object.keys(got).length;
  return (
    <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#0b0806aa] p-4" onClick={onClose}>
      <div className="mm-spread fade-up w-[min(720px,96vw)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="px-title text-[16px] sm:text-[20px]">🏆 ЗАЛ СЛАВЫ</h2>
          <button onClick={onClose} className="px-btn font-pixel px-3 py-2 text-[9px]">✕ ЗАКРЫТЬ</button>
        </div>
        <div className="mm-col scroll-px max-h-[64vh] overflow-y-auto">
          <div className="mm-h">ДОСТИЖЕНИЯ ДЕРЖАВ · {n} / {ACHIEVEMENTS.length}</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {ACHIEVEMENTS.map((a) => (
              <div key={a.id} className={`mm-hall-row ${got[a.id] ? '' : 'off'}`}>
                <span className="text-[26px]">{a.icon}</span>
                <div className="min-w-0 leading-tight">
                  <div className="text-[15px] font-bold">{a.name}{got[a.id] ? <span className="ml-2 text-[12px] text-[#9a5a10]">×{got[a.id]}</span> : null}</div>
                  <div className="text-[13px] opacity-80">{a.desc}</div>
                  <div className="text-[12px] text-[#2f6a1e]">{a.bonus}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function MainMenu(p: Props) {
  const { setup, setSetup, game } = p;
  const [clean, setClean] = useState(false);
  const [hall, setHall] = useState(false);
  const [scene, setScene] = useState<DioScene>(game?.dioScene ?? 'sunset');
  const quote = useMemo(() => QUOTES[Math.floor(Math.random() * QUOTES.length)], []);
  const sparks = useMemo(() => Array.from({ length: 22 }, () => ({ left: `${Math.random() * 100}%`, d: 4 + Math.random() * 5, dl: -Math.random() * 8, dx: (Math.random() - 0.5) * 70, h: 90 + Math.random() * 180 })), []);
  const ach = useMemo(() => Object.keys(loadGlobalAch()).length, []);
  const record = useMemo(() => {
    let best: SaveMeta | null = null;
    for (const s of p.saves) if (!best || s.pop > best.pop || (s.pop === best.pop && s.day > best.day)) best = s;
    return best;
  }, [p.saves]);
  const pickScene = (s: DioScene) => {
    setScene(s);
    if (game) setDioScene(game, s);
  };
  const hasSave = !!p.latest;
  const L = p.latest;

  return (
    <div className={`mm-root absolute inset-0 isolate select-none ${clean ? 'mm-clean' : ''}`} style={{ pointerEvents: 'none' }}>
      <div className="mm-vig" style={{ opacity: clean ? 0 : 1 }} />

      {/* кинематографичные полосы с парящими искрами костра */}
      <div className="mm-bar top" aria-hidden />
      <div className="mm-bar bot" aria-hidden>
        {sparks.map((s, i) => (
          <i key={i} className="mm-spark" style={{ left: s.left, ['--d' as string]: `${s.d}s`, ['--dl' as string]: `${s.dl}s`, ['--dx' as string]: `${s.dx}px`, ['--h' as string]: `${s.h}px` }} />
        ))}
      </div>

      {!p.audioOn && !clean && (
        <button onClick={p.onUnlock} className="px-btn px-btn-gold font-pixel pulse-px pointer-events-auto absolute right-4 top-[calc(clamp(22px,6.5vh,64px)+12px)] z-10 px-4 py-3 text-[9px]">
          🔊 НАЖМИТЕ — ВКЛЮЧИТЬ МУЗЫКУ
        </button>
      )}

      {clean && (
        <button onClick={() => setClean(false)} className="mm-dirbtn cine-hint pointer-events-auto absolute right-3 top-3 z-10">
          👁️ Вернуть меню
        </button>
      )}

      {!clean && p.step === 'main' && (
        <>
          <div className="scroll-px pointer-events-auto absolute bottom-[calc(clamp(54px,11vh,108px)+6px)] left-0 top-[calc(clamp(22px,6.5vh,64px)+10px)] z-[4] flex flex-col justify-center gap-4 overflow-y-auto overflow-x-visible py-3 pl-12 pr-4 sm:pl-16">
            <div className="fade-up mm-logo shrink-0">
              <Crown />
              <Torch side="l" />
              <Torch side="r" />
              {[['left', 'top'], ['right', 'top'], ['left', 'bottom'], ['right', 'bottom']].map(([h, v]) => (
                <i key={h + v} className="mm-rivet" style={{ [h]: 10, [v]: 10 }} />
              ))}
              <h1 className="mm-title">
                <span>ЗАРЯ</span>
                <span style={{ animationDelay: '0.3s' }}>ПЛЕМЕНИ</span>
              </h1>
              <div className="mm-slogan">От костра у реки — к великой державе</div>
            </div>

            <div className="flex flex-col gap-3">
              {hasSave && L && (
                <div className="fade-up" style={{ animationDelay: '0.1s' }}>
                  <MenuBtn icon="▶" label="ПРОДОЛЖИТЬ" primary onClick={p.onContinue} disabled={p.busy}>
                    <span className="flex flex-wrap gap-1.5">
                      <span className="mm-chip">«{L.name}»</span>
                      <span className="mm-chip">день {L.day}</span>
                      <span className="mm-chip">👥 {L.pop}</span>
                      <span className="mm-chip">{L.season}</span>
                    </span>
                  </MenuBtn>
                </div>
              )}
              <div className="fade-up" style={{ animationDelay: '0.18s' }}>
                <MenuBtn icon="⚔️" label="НОВАЯ ДЕРЖАВА" primary={!hasSave} onClick={() => p.setStep('setup')} disabled={p.busy} />
              </div>
              <div className="fade-up" style={{ animationDelay: '0.26s' }}>
                <MenuBtn icon="📂" label="ЛЕТОПИСЬ СОХРАНЕНИЙ" onClick={p.onLoad} disabled={p.busy} />
              </div>
              <div className="fade-up" style={{ animationDelay: '0.34s' }}>
                <MenuBtn icon="🏆" label="ЗАЛ СЛАВЫ" onClick={() => setHall(true)} />
              </div>
              <div className="fade-up" style={{ animationDelay: '0.42s' }}>
                <MenuBtn icon="📖" label="РУКОВОДСТВО" onClick={p.onHelp} disabled={p.busy} />
              </div>
              <div className="fade-up" style={{ animationDelay: '0.5s' }}>
                <MenuBtn icon="⚙️" label="НАСТРОЙКИ" onClick={p.onSettings}>
                  {p.devMode && <span className="text-[8px] text-[#7dff8c]">🛠 DEV</span>}
                </MenuBtn>
              </div>
            </div>
          </div>

          <div className="fade-up pointer-events-auto absolute bottom-[calc(clamp(54px,11vh,108px)+16px)] right-5 z-[4] hidden md:block" style={{ animationDelay: '0.6s' }}>
            <div className="mm-chron">
              <h3>📜 ХРОНИКА МИРОВ</h3>
              <div className="mt-2.5 flex flex-col gap-1 text-[15px] leading-tight">
                <div>
                  🏰 Рекорд:{' '}
                  {record ? (
                    <b>
                      {record.pop} жителей · день {record.day}
                    </b>
                  ) : (
                    <i className="opacity-70">ещё не написан</i>
                  )}
                </div>
                {record && <div className="text-[13px] opacity-75">«{record.name}» · {record.tier}</div>}
                <div>
                  🏆 Достижения:{' '}
                  <b>
                    {ach} / {ACHIEVEMENTS.length}
                  </b>
                </div>
              </div>
              <div className="quote">«{quote}»</div>
              <div className="mt-1 text-right text-[12px] opacity-70">— старейшины</div>
            </div>
          </div>
        </>
      )}

      {!clean && p.step === 'setup' && (
        <div className="pointer-events-auto absolute inset-x-0 bottom-[clamp(54px,11vh,108px)] top-[clamp(22px,6.5vh,64px)] z-[4] flex items-center justify-center overflow-y-auto p-3 scroll-px">
          <div className="mm-spread fade-up w-[min(1280px,98vw)] lg:h-[min(100%,760px)] lg:grid-rows-[auto_minmax(0,1fr)]">
            <div className="flex items-center justify-between gap-3">
              <h2 className="px-title text-[15px] sm:text-[22px]">⚔ НОВАЯ ДЕРЖАВА</h2>
              <button onClick={() => p.setStep('main')} className="px-btn font-pixel px-3 py-2 text-[9px]">
                ← НАЗАД
              </button>
            </div>
            <div className="grid min-h-0 gap-3.5 lg:grid-cols-[290px_minmax(0,1fr)_350px]">
              {/* герб и название */}
              <section className="mm-col scroll-px flex flex-col gap-3 lg:overflow-y-auto">
                <div className="mm-h">1 · ГЕРБ И НАЗВАНИЕ</div>
                <CrestBanner crest={setup.crest} />
                <div className="flex items-stretch gap-2">
                  <input value={setup.name} maxLength={24} onChange={(e) => setSetup({ ...setup, name: e.target.value })} placeholder="Название племени…" className="mm-input min-w-0 flex-1" />
                  <button onClick={() => setSetup({ ...setup, name: SLAV_NAMES[Math.floor(Math.random() * SLAV_NAMES.length)] })} className="px-btn font-pixel px-3 text-[12px]" title="Случайное славянское имя">
                    🎲
                  </button>
                </div>
                <div>
                  <div className="mb-1 text-[13px]">Цвет щита: <b>{CREST_COLORS[setup.crest.c].name}</b></div>
                  <div className="flex flex-wrap gap-1.5">
                    {CREST_COLORS.map((k, i) => (
                      <button key={k.name} title={k.name} onClick={() => setSetup({ ...setup, crest: { ...setup.crest, c: i } })} className="h-7 w-7 transition-transform hover:scale-110" style={{ background: k.main, boxShadow: setup.crest.c === i ? '0 0 0 3px #fff0b0, 0 0 0 5px #0f0906' : '0 0 0 2px #0f0906' }} />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-1 text-[13px]">Символ: <b>{CREST_SYMS[setup.crest.s].name}</b></div>
                  <div className="flex flex-wrap gap-1.5">
                    {CREST_SYMS.map((sy, i) => (
                      <button key={sy.id} onClick={() => setSetup({ ...setup, crest: { ...setup.crest, s: i } })} title={sy.name} className={`mm-pcard !p-1.5 ${setup.crest.s === i ? 'sel' : ''}`}>
                        <CrestImg crest={{ c: setup.crest.c, s: i }} px={2} />
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* специализации */}
              <section className="mm-col scroll-px lg:overflow-y-auto">
                <div className="mm-h">2 · СПЕЦИАЛИЗАЦИЯ ПЛЕМЕНИ</div>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {SPEC_ORDER.map((id) => {
                    const s = SPECS[id];
                    return (
                      <button key={id} onClick={() => setSetup({ ...setup, spec: id })} className={`mm-pcard ${setup.spec === id ? 'sel' : ''}`}>
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center bg-[#2a1a10] text-[24px]" style={{ boxShadow: `inset 0 0 0 2px ${s.color}` }}>
                            {s.icon}
                          </span>
                          <div className="font-pixel text-[10px]" style={{ color: '#5a2c0c' }}>
                            {s.name.toUpperCase()}
                          </div>
                        </div>
                        <div className="mt-1.5 text-[13px] leading-tight opacity-90">{s.desc}</div>
                        <div className="mt-1.5 flex flex-col gap-0.5 text-[13px] leading-tight">
                          {s.strong.map((x) => (
                            <span key={x} className="font-semibold text-[#2f6a1e]">＋ {x}</span>
                          ))}
                          {s.weak.map((x) => (
                            <span key={x} className="font-semibold text-[#9a2a1a]">－ {x}</span>
                          ))}
                        </div>
                        <div className="mt-1 text-[11px] leading-tight text-[#5a3a8a]">⛓ {SOCIAL[id].note}</div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* карта, сложность, старт */}
              <section className="mm-col flex min-h-0 flex-col gap-3">
                <div className="scroll-px flex min-h-0 flex-1 flex-col gap-3 lg:overflow-y-auto lg:pr-1">
                  <div>
                    <div className="mm-h">3 · РАЗМЕР КАРТЫ</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {MAP_SIZES.map((s) => (
                        <button key={s.id} disabled={p.busy} onClick={() => p.onSize(s.id)} className={`mm-pcard ${setup.size === s.id ? 'sel' : ''}`}>
                          <div className="font-pixel text-[9px] text-[#5a2c0c]">{s.name.toUpperCase()}</div>
                          <div className="mt-1 text-[12px]">{s.n}×{s.n} · соседей: {s.towns}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mm-h">4 · ТИП КАРТЫ</div>
                    <div className="flex flex-col gap-1.5">
                      {MAP_TYPES.map((t) => (
                        <button key={t.id} disabled={p.busy} onClick={() => p.onType(t.id)} className={`mm-pcard flex items-center gap-2.5 !p-2 ${setup.type === t.id ? 'sel' : ''}`}>
                          <MapIcon type={t.id} />
                          <div>
                            <div className="font-pixel text-[8px] text-[#5a2c0c]">{t.icon} {t.name.toUpperCase()}</div>
                            <div className="mt-1 text-[12px] leading-tight">{t.desc}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mm-h">5 · СЛОЖНОСТЬ И ПОВЕДЕНИЕ БОТОВ</div>
                    <div className="flex flex-col gap-1.5">
                      {DIFF_ORDER.map((id) => {
                        const d = DIFFS[id];
                        return (
                          <button key={id} onClick={() => setSetup({ ...setup, diff: id })} className={`mm-pcard ${setup.diff === id ? 'sel' : ''}`}>
                            <div className="font-pixel text-[9px] text-[#5a2c0c]">{d.icon} {d.name.toUpperCase()}</div>
                            <div className="mt-1 text-[12px] leading-tight">{d.desc}</div>
                            {setup.diff === id && (
                              <div className="mt-1 text-[12px] leading-tight">
                                <div className="font-semibold text-[#7a2a10]">🤖 {BOT_NOTE[id]}</div>
                                {d.lines.map((l) => (
                                  <div key={l} className="opacity-80">• {l}</div>
                                ))}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="mm-h">6 · РЕЖИМ</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button onClick={() => setSetup({ ...setup, tutorial: true })} className={`mm-pcard ${setup.tutorial ? 'sel' : ''}`}>
                        <div className="font-pixel text-[8px] text-[#5a2c0c]">🎓 ТУТОРИАЛ</div>
                        <div className="mt-1 text-[11px] leading-tight">Пошаговые задания и подсветка кнопок</div>
                      </button>
                      <button onClick={() => setSetup({ ...setup, tutorial: false })} className={`mm-pcard ${!setup.tutorial ? 'sel' : ''}`}>
                        <div className="font-pixel text-[8px] text-[#5a2c0c]">🧭 СВОБОДНО</div>
                        <div className="mt-1 text-[11px] leading-tight">Без заданий, только мини-подсказки</div>
                      </button>
                    </div>
                  </div>
                  <div>
                    <div className="mm-h">ЗЕРНО МИРА</div>
                    <div className="flex items-stretch gap-2">
                      <input value={setup.seed} onChange={(e) => setSetup({ ...setup, seed: e.target.value.replace(/\D/g, '').slice(0, 9) })} className="mm-input font-pixel !text-[11px]" inputMode="numeric" />
                      <button onClick={p.onReroll} disabled={p.busy} className="px-btn font-pixel px-3 text-[12px]" title="Новый случайный мир">
                        🎲
                      </button>
                    </div>
                    <div className="mt-1 text-[12px] opacity-75">Фон за разворотом — предпросмотр вашего мира.</div>
                  </div>
                </div>
                <button onClick={p.onStart} disabled={p.busy} className="mm-found mt-1 shrink-0">
                  <i className="torch" style={{ left: 14 }} />
                  <i className="torch" style={{ right: 14 }} />
                  🔥 ОСНОВАТЬ ПОСЕЛЕНИЕ
                </button>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* «Режиссёр мира»: погода, время суток, новый пейзаж, чистый вид */}
      {!clean && (
        <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-[5] flex h-[clamp(54px,11vh,108px)] flex-col items-center justify-center gap-1.5 px-2">
          <div className="font-pixel hidden text-[7px] tracking-[0.2em] text-[#e8b44a] sm:block">РЕЖИССЁР МИРА</div>
          <div className="mm-dir">
            {DIO_SCENES.map((s) => (
              <button key={s.id} onClick={() => pickScene(s.id)} onMouseEnter={() => audio.play('select', { vol: 0.25 })} className={`mm-dirbtn ${scene === s.id ? 'on' : ''}`} title={s.name}>
                {s.icon} <span className="hidden md:inline">{s.name}</span>
              </button>
            ))}
            <span className="mx-1 hidden h-6 w-[2px] bg-[#6a4528] sm:block" />
            <button onClick={p.onReroll} disabled={p.busy} className="mm-dirbtn">
              🎲 <span className="hidden md:inline">Новый пейзаж</span>
            </button>
            <button onClick={() => setClean(true)} className="mm-dirbtn">
              👁️ <span className="hidden md:inline">Чистый вид</span>
            </button>
          </div>
        </div>
      )}

      {hall && <HallModal onClose={() => setHall(false)} />}
    </div>
  );
}

export { HelpModal } from './Guide';
