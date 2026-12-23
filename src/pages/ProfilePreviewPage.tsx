import { useEffect, useRef, useState } from 'react';
import {
  Award,
  Eye,
  Gamepad2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { LiveDraftShowcase } from '../components/preview/LiveDraftShowcase';
import { STEAM_BACKGROUNDS } from '../data/backgrounds';
import type { BuilderDraft } from '../types/builder';
import type { PageId } from '../types/navigation';
import { getBuilderDraftSnapshot, loadBuilderDraft } from '../utils/draftStorage';

interface ProfilePreviewPageProps {
  onNavigate: (pageId: PageId) => void;
}

type OnlineStatus = 'online' | 'in-game' | 'offline';

function getSteamLevelRingColor(level: number): string {
  if (level >= 100) return '#b26dff';
  if (level >= 60) return '#4d82e0';
  if (level >= 50) return '#44a9c4';
  if (level >= 40) return '#4a9e42';
  if (level >= 30) return '#d9b53b';
  if (level >= 20) return '#d47431';
  if (level >= 10) return '#c02942';
  return '#8e969e';
}

const DEMO_GAMES = [
  { title: 'Counter-Strike 2', hours: '1 482 ч.', recent: '34.2 ч. за 2 недели' },
  { title: 'Cyberpunk 2077', hours: '186 ч.', recent: '12.5 ч. за 2 недели' },
  { title: 'Baldur’s Gate 3', hours: '240 ч.', recent: '6.1 ч. за 2 недели' },
];

export function ProfilePreviewPage({ onNavigate }: ProfilePreviewPageProps) {
  const bgInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const showcaseInputRef = useRef<HTMLInputElement | null>(null);
  const ownedUrlsRef = useRef<string[]>([]);

  const [nickname, setNickname] = useState('Aether');
  const [subtitle, setSubtitle] = useState('Москва, Россия');
  const [summary, setSummary] = useState(
    'Коллекционер редких фонов и аккуратных витрин профиля Steam. Работаю с анимациями и минималистичными макетами.'
  );
  const [level, setLevel] = useState(42);
  const [status, setStatus] = useState<OnlineStatus>('online');
  const [gameName, setGameName] = useState('Counter-Strike 2');

  const [bgUrl, setBgUrl] = useState<string>(STEAM_BACKGROUNDS[0].imageUrl);
  const [bgIsVideo, setBgIsVideo] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string>(STEAM_BACKGROUNDS[0].imageUrl);
  const [customShowcaseUrl, setCustomShowcaseUrl] = useState<string | null>(null);
  const [builderDraft, setBuilderDraft] = useState<BuilderDraft | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const trackUrl = (url: string) => {
    ownedUrlsRef.current.push(url);
  };

  useEffect(() => {
    return () => {
      for (const u of ownedUrlsRef.current) URL.revokeObjectURL(u);
      ownedUrlsRef.current = [];
    };
  }, []);

  const syncFromBuilder = () => {
    const snap = getBuilderDraftSnapshot();
    if (snap) {
      setBuilderDraft(snap);
      if (snap.background.url) {
        setBgUrl(snap.background.url);
        setBgIsVideo(snap.background.isVideo);
      }
    }

    loadBuilderDraft()
      .then(({ draft, createdObjectUrls }) => {
        if (draft) {
          // Always restore fresh object URLs so local files survive revoked Builder URLs
          ownedUrlsRef.current.push(...createdObjectUrls);
          setBuilderDraft(draft);
          if (draft.background.url) {
            setBgUrl(draft.background.url);
            setBgIsVideo(draft.background.isVideo);
          }
        }
      })
      .catch(() => {
        /* ignore */
      });
  };

  useEffect(() => {
    syncFromBuilder();
  }, []);

  const handleUploadBg = (file: File) => {
    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm)$/i.test(file.name);
    const url = URL.createObjectURL(file);
    trackUrl(url);
    setBgUrl(url);
    setBgIsVideo(isVideo);
  };

  const handleUploadAvatar = (file: File) => {
    const url = URL.createObjectURL(file);
    trackUrl(url);
    setAvatarUrl(url);
  };

  const handleUploadShowcase = (file: File) => {
    const url = URL.createObjectURL(file);
    trackUrl(url);
    setCustomShowcaseUrl(url);
  };

  const ringColor = getSteamLevelRingColor(level);
  const statusColor =
    status === 'online'
      ? '#66c0f4'
      : status === 'in-game'
      ? '#90ba3c'
      : '#898989';
  const statusLabel =
    status === 'online'
      ? 'В сети'
      : status === 'in-game'
      ? `В игре: ${gameName}`
      : 'Не в сети';

  const activeShowcaseMode = builderDraft?.mode ?? 'artwork';
  const showcaseHeight = Math.min(860, builderDraft?.showcaseHeight ?? 520);

  const profileContent = (
    <div
      className={`relative overflow-hidden rounded-xl border border-white/[0.1] bg-[#0b0e14] ${
        isFullscreen ? 'min-h-dvh rounded-none border-0' : ''
      }`}
    >
      {/* Profile Background (Image or Video) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {bgIsVideo ? (
          <video
            src={bgUrl}
            autoPlay
            muted
            loop
            playsInline
            className="h-full w-full object-cover object-top"
          />
        ) : (
          <img
            src={bgUrl}
            alt="Фон профиля Steam"
            className="h-full w-full object-cover object-top"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-[#0b0e14]/25 via-[#0b0e14]/45 to-[#0b0e14]/90" />
      </div>

      {isFullscreen && (
        <button
          type="button"
          onClick={() => setIsFullscreen(false)}
          className="fixed right-5 top-5 z-50 inline-flex items-center gap-2 rounded-lg border border-white/[0.18] bg-[#151922]/90 px-4 py-2 text-xs font-medium text-white shadow-xl backdrop-blur-md hover:border-[#66c0f4] cursor-pointer"
        >
          <Minimize2 className="h-4 w-4" />
          <span>Закрыть полный экран</span>
        </button>
      )}

      {/* Centered authentic 950px Steam Profile container */}
      <div className="relative z-10 mx-auto w-full max-w-[950px] bg-[#171a21]/82 backdrop-blur-[2px] border-x border-white/[0.06] px-5 py-7 sm:px-7 sm:py-8 shadow-2xl">
        {/* Profile Header */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between pb-7">
          <div className="flex items-start gap-5 min-w-0">
            <div className="relative h-[164px] w-[164px] shrink-0 overflow-hidden rounded-sm border-2 bg-[#0b0e14] shadow-lg" style={{ borderColor: statusColor }}>
              {builderDraft && builderDraft.mode === 'avatar' ? (
                <LiveDraftShowcase
                  draft={builderDraft}
                  avatarOnly
                  className="h-full w-full"
                />
              ) : (
                <img
                  src={avatarUrl}
                  alt={nickname}
                  className="h-full w-full object-cover"
                />
              )}
            </div>

            <div className="min-w-0 pt-1 space-y-2">
              <h2 className="font-display text-2xl font-normal text-white truncate">
                {nickname || 'Player'}
              </h2>
              <p className="text-xs text-[#9aa5b4]">{subtitle}</p>
              <p className="pt-1 text-[13px] leading-relaxed text-[#c6d4df] max-w-md whitespace-pre-wrap">
                {summary}
              </p>
            </div>
          </div>

          {/* Right Level & Actions */}
          <div className="shrink-0 space-y-3 sm:w-[248px]">
            <div className="flex items-center gap-3">
              <span className="text-lg text-[#e2e8f0]">Уровень</span>
              <span
                className="flex h-9 min-w-9 items-center justify-center rounded-full border-2 px-2 font-mono text-sm font-medium tabular-nums text-white"
                style={{ borderColor: ringColor }}
              >
                {level}
              </span>
            </div>

            {/* Featured badge card */}
            <div className="flex items-center gap-3 rounded bg-[#0f131a]/80 border border-white/[0.06] p-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-[#1e2430] text-[#66c0f4]">
                <Award className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-white truncate">
                  Дизайнер профилей
                </p>
                <p className="font-mono text-[11px] text-[#9aa5b4]">500 ед. опыта</p>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onNavigate('builder')}
                className="flex-1 rounded bg-[#2a475e]/80 px-3 py-1.5 text-xs text-white hover:bg-[#3d6382] cursor-pointer"
              >
                В конструктор
              </button>
              <button
                type="button"
                onClick={syncFromBuilder}
                title="Обновить из черновика Конструктора"
                className="flex h-8 w-8 items-center justify-center rounded bg-[#1e2430] text-[#9aa5b4] hover:text-white cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Main 2-column Steam Profile Body */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left column: Showcase (630px scale) + Recent Activity */}
          <div className="lg:col-span-8 space-y-5">
            {/* Showcase box */}
            <div className="overflow-hidden rounded bg-[#0f131a]/85 border border-white/[0.06]">
              <div className="bg-gradient-to-r from-[#223447] via-[#1b2838] to-[#16202d] px-4 py-2 border-b border-white/[0.06] flex items-center justify-between">
                <span className="text-[13px] text-white">
                  {activeShowcaseMode === 'workshop'
                    ? 'Витрина мастерской'
                    : activeShowcaseMode === 'featured' || activeShowcaseMode === 'adaptive'
                    ? 'Избранная иллюстрация'
                    : activeShowcaseMode === 'triple'
                    ? 'Тройная витрина иллюстраций'
                    : 'Витрина иллюстраций'}
                </span>
                <span className="font-mono text-[11px] text-[#9aa5b4]">
                  {customShowcaseUrl ? 'Своё превью' : builderDraft ? 'Из Конструктора (живое превью)' : 'Демо'}
                </span>
              </div>

              <div className="p-3">
                {customShowcaseUrl ? (
                  <img
                    src={customShowcaseUrl}
                    alt="Пользовательская витрина"
                    className="w-full rounded-sm object-contain max-h-[680px]"
                  />
                ) : builderDraft ? (
                  <LiveDraftShowcase
                    draft={builderDraft}
                    className="w-full"
                  />
                ) : (
                  <div className="grid grid-cols-12 gap-[8px]">
                    <div
                      className="col-span-9 sm:col-span-10 overflow-hidden rounded-[2px] border border-white/[0.06] bg-[#0b0e14]"
                      style={{ height: Math.min(460, Math.round(showcaseHeight * 0.58)) }}
                    >
                      {bgIsVideo ? (
                        <video
                          src={bgUrl}
                          autoPlay
                          muted
                          loop
                          playsInline
                          className="h-full w-full object-cover object-left"
                        />
                      ) : (
                        <img
                          src={bgUrl}
                          alt="Основная иллюстрация"
                          className="h-full w-full object-cover object-left"
                        />
                      )}
                    </div>
                    <div
                      className="col-span-3 sm:col-span-2 overflow-hidden rounded-[2px] border border-white/[0.06] bg-[#0b0e14]"
                      style={{ height: Math.min(460, Math.round(showcaseHeight * 0.58)) }}
                    >
                      {bgIsVideo ? (
                        <video
                          src={bgUrl}
                          autoPlay
                          muted
                          loop
                          playsInline
                          className="h-full w-full object-cover object-right"
                        />
                      ) : (
                        <img
                          src={bgUrl}
                          alt="Боковой слот"
                          className="h-full w-full object-cover object-right"
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Recent game activity */}
            <div className="overflow-hidden rounded bg-[#0f131a]/85 border border-white/[0.06]">
              <div className="bg-gradient-to-r from-[#223447] via-[#1b2838] to-[#16202d] px-4 py-2 border-b border-white/[0.06] flex items-center justify-between">
                <span className="text-[13px] text-white">Недавняя активность</span>
                <span className="font-mono text-xs tabular-nums text-[#9aa5b4]">
                  52.8 ч. за 2 недели
                </span>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {DEMO_GAMES.map((g) => (
                  <div
                    key={g.title}
                    className="flex items-center justify-between gap-4 px-4 py-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-11 w-20 shrink-0 items-center justify-center rounded-sm bg-[#1e2430] text-[#66c0f4]">
                        <Gamepad2 className="h-5 w-5" />
                      </div>
                      <span className="text-sm font-medium text-white truncate">
                        {g.title}
                      </span>
                    </div>
                    <div className="text-right font-mono text-[11px] tabular-nums text-[#9aa5b4] shrink-0">
                      <p>{g.hours} всего</p>
                      <p className="text-[#6f7b8a]">{g.recent}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Steam sidebar */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded bg-[#0f131a]/85 border border-white/[0.06] p-4 space-y-4">
              <div>
                <p className="text-base font-medium" style={{ color: statusColor }}>
                  {statusLabel}
                </p>
              </div>

              <div className="space-y-2.5 border-t border-white/[0.06] pt-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[#c6d4df]">Значки</span>
                  <span className="font-mono tabular-nums text-white">28</span>
                </div>
                <div className="flex items-center gap-2">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="flex h-10 w-10 items-center justify-center rounded bg-[#1e2430] text-[#66c0f4]"
                    >
                      <Award className="h-5 w-5" />
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5 border-t border-white/[0.06] pt-3 text-[13px]">
                {[
                  { label: 'Игры', val: '146' },
                  { label: 'Инвентарь', val: '412' },
                  { label: 'Скриншоты', val: '64' },
                  { label: 'Иллюстрации', val: '18' },
                  { label: 'Друзья', val: '53' },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between py-0.5 text-[#c6d4df]"
                  >
                    <span>{row.label}</span>
                    <span className="font-mono text-xs tabular-nums text-[#9aa5b4]">
                      {row.val}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (isFullscreen) {
    return <div className="fixed inset-0 z-50 overflow-y-auto bg-[#0b0e14]">{profileContent}</div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-white/[0.08] pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#9aa5b4]">
            <Eye className="h-4 w-4 text-[#66c0f4]" aria-hidden="true" />
            <span>Песочница · Масштаб 950 px · Синхронизация с Конструктором</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Превью профиля Steam
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setIsFullscreen(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-[#66c0f4] px-4 py-2 text-sm font-semibold text-[#0b0e14] hover:bg-[#8fd3fa] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Maximize2 className="h-4 w-4" />
          <span>На весь экран</span>
        </button>
      </div>

      {/* Compact editor controls bar */}
      <div className="rounded-xl border border-white/[0.08] bg-[#151922] p-4 space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-xs text-[#9aa5b4]">
            <span>Никнейм</span>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-sm text-white focus:border-[#66c0f4] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs text-[#9aa5b4]">
            <span>Уровень Steam</span>
            <input
              type="number"
              min={0}
              max={5000}
              value={level}
              onChange={(e) => setLevel(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 font-mono text-sm tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs text-[#9aa5b4]">
            <span>Локация / подпись</span>
            <input
              type="text"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-sm text-white focus:border-[#66c0f4] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs text-[#9aa5b4]">
            <span>Статус</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as OnlineStatus)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-sm text-white focus:border-[#66c0f4] focus:outline-none"
            >
              <option value="online">В сети</option>
              <option value="in-game">В игре</option>
              <option value="offline">Не в сети</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 items-end">
          <label className="lg:col-span-6 space-y-1 text-xs text-[#9aa5b4]">
            <span>Описание профиля</span>
            <input
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-xs text-white focus:border-[#66c0f4] focus:outline-none"
            />
          </label>
          {status === 'in-game' && (
            <label className="lg:col-span-2 space-y-1 text-xs text-[#9aa5b4]">
              <span>Игра</span>
              <input
                type="text"
                value={gameName}
                onChange={(e) => setGameName(e.target.value)}
                className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-xs text-white focus:border-[#66c0f4] focus:outline-none"
              />
            </label>
          )}
          <div className={`${status === 'in-game' ? 'lg:col-span-4' : 'lg:col-span-6'} flex flex-wrap gap-2`}>
            <input
              ref={bgInputRef}
              type="file"
              accept="image/*,video/mp4,video/webm"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadBg(f);
                e.target.value = '';
              }}
            />
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadAvatar(f);
                e.target.value = '';
              }}
            />
            <input
              ref={showcaseInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadShowcase(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => bgInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1e2430] px-3 py-2 text-xs font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" /> Фон
            </button>
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1e2430] px-3 py-2 text-xs font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" /> Аватар
            </button>
            <button
              type="button"
              onClick={() => showcaseInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1e2430] px-3 py-2 text-xs font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" /> Витрина
            </button>
            {customShowcaseUrl && (
              <button
                type="button"
                onClick={() => setCustomShowcaseUrl(null)}
                className="rounded-lg border border-white/[0.08] px-3 py-2 text-xs text-[#9aa5b4] hover:text-white cursor-pointer"
              >
                Сбросить витрину
              </button>
            )}
          </div>
        </div>
      </div>

      {profileContent}
    </div>
  );
}
