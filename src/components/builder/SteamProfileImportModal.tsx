import { useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  ExternalLink,
  Frame,
  Image as ImageIcon,
  Layers,
  Loader2,
  User,
  Video,
  X,
} from 'lucide-react';
import {
  buildSteamMediaProxyUrl,
  extractSteamProfile,
  type ExtractedShowcase,
  type ExtractedSteamProfile,
} from '../../utils/steamProfileImport';

export interface SteamProfileImportSelection {
  profile: ExtractedSteamProfile;
  includeBackground: boolean;
  includeAvatar: boolean;
  includeAvatarFrame: boolean;
  includeProfileMeta: boolean;
  selectedShowcases: Array<{
    showcase: ExtractedShowcase;
    itemIds: string[];
  }>;
  replaceExisting: boolean;
}

interface SteamProfileImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (selection: SteamProfileImportSelection) => Promise<void>;
  existingShowcaseCount: number;
}

function getShowcaseModeLabel(mode: ExtractedShowcase['mode']): string {
  switch (mode) {
    case 'featured':
      return 'Избранная';
    case 'workshop':
      return 'Мастерская';
    default:
      return 'Иллюстрации';
  }
}

export function SteamProfileImportModal({
  open,
  onClose,
  onImport,
  existingShowcaseCount,
}: SteamProfileImportModalProps) {
  const [urlInput, setUrlInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<ExtractedSteamProfile | null>(null);

  const [includeBg, setIncludeBg] = useState(true);
  const [includeAvatar, setIncludeAvatar] = useState(true);
  const [includeAvatarFrame, setIncludeAvatarFrame] = useState(true);
  const [includeProfileMeta, setIncludeProfileMeta] = useState(true);
  const [selectedItemIds, setSelectedItemIds] = useState<Record<string, boolean>>({});
  const [replaceExisting, setReplaceExisting] = useState(true);

  if (!open) return null;

  const handleLoadProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setProfile(null);
    const res = await extractSteamProfile(urlInput);
    setLoading(false);
    if (res.error || !res.data) {
      setError(res.error || 'Не удалось загрузить профиль.');
      return;
    }
    const data = res.data;
    setProfile(data);
    setIncludeBg(Boolean(data.background));
    setIncludeAvatar(Boolean(data.avatar));
    setIncludeAvatarFrame(Boolean(data.avatarFrame));
    setIncludeProfileMeta(
      Boolean(data.personaName || data.level !== null || data.summary || data.badge)
    );
    const nextSelected: Record<string, boolean> = {};
    for (const sc of data.showcases) {
      for (const item of sc.items) {
        nextSelected[item.id] = true;
      }
    }
    setSelectedItemIds(nextSelected);
  };

  const toggleAll = (checked: boolean) => {
    if (!profile) return;
    setIncludeBg(checked && Boolean(profile.background));
    setIncludeAvatar(checked && Boolean(profile.avatar));
    setIncludeAvatarFrame(checked && Boolean(profile.avatarFrame));
    setIncludeProfileMeta(checked);
    const next: Record<string, boolean> = {};
    for (const sc of profile.showcases) {
      for (const item of sc.items) {
        next[item.id] = checked;
      }
    }
    setSelectedItemIds(next);
  };

  const toggleShowcaseAll = (sc: ExtractedShowcase, checked: boolean) => {
    setSelectedItemIds((prev) => {
      const next = { ...prev };
      for (const item of sc.items) next[item.id] = checked;
      return next;
    });
  };

  const totalSelectedShowcases = profile
    ? profile.showcases.filter((sc) =>
        sc.items.some((item) => selectedItemIds[item.id])
      )
    : [];
  const totalSelectedItems = profile
    ? profile.showcases.reduce(
        (sum, sc) =>
          sum + sc.items.filter((item) => selectedItemIds[item.id]).length,
        0
      )
    : 0;
  const hasAnySelected =
    (includeBg && Boolean(profile?.background)) ||
    (includeAvatar && Boolean(profile?.avatar)) ||
    (includeAvatarFrame && Boolean(profile?.avatarFrame)) ||
    includeProfileMeta ||
    totalSelectedItems > 0;

  const handleConfirmImport = async () => {
    if (!profile || !hasAnySelected || importing) return;
    setImporting(true);
    setError(null);
    try {
      await onImport({
        profile,
        includeBackground: includeBg && Boolean(profile.background),
        includeAvatar: includeAvatar && Boolean(profile.avatar),
        includeAvatarFrame: includeAvatarFrame && Boolean(profile.avatarFrame),
        includeProfileMeta,
        selectedShowcases: profile.showcases
          .map((sc) => ({
            showcase: sc,
            itemIds: sc.items
              .filter((item) => selectedItemIds[item.id])
              .map((item) => item.id),
          }))
          .filter((entry) => entry.itemIds.length > 0),
        replaceExisting,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Не удалось импортировать выбранные элементы.'
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Импорт профиля Steam"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#151518] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-white">
              Импорт профиля Steam
            </h2>
            <p className="mt-0.5 text-xs text-[#a1a1aa]">
              Вставьте ссылку на открытый профиль, чтобы забрать фон, аватар и витрины.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="rounded-lg p-1.5 text-[#a1a1aa] hover:bg-white/[0.08] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search form */}
        <form
          onSubmit={handleLoadProfile}
          className="flex flex-wrap items-center gap-2 border-b border-white/[0.08] bg-[#111113] px-5 py-3"
        >
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://steamcommunity.com/id/... или /profiles/7656119..."
            className="min-w-[220px] flex-1 rounded-xl border border-white/[0.1] bg-[#1c1c1f] px-3 py-2 text-xs text-white placeholder-[#71717a] focus:border-[#66c0f4] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !urlInput.trim()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#0d0d0f] hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Загрузка...</span>
              </>
            ) : (
              <span>Загрузить профиль</span>
            )}
          </button>
        </form>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>{error}</span>
            </div>
          )}

          {!profile && !loading && !error && (
            <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#1a1a1d] px-4 py-8 text-center text-xs text-[#a1a1aa]">
              Поддерживаются ссылки вида{' '}
              <span className="font-mono text-[#e4e4e7]">
                steamcommunity.com/id/имя
              </span>
              ,{' '}
              <span className="font-mono text-[#e4e4e7]">
                steamcommunity.com/profiles/7656119...
              </span>{' '}
              или SteamID64.
            </div>
          )}

          {profile && (
            <>
              {/* Profile Summary */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#1c1c1f] px-3.5 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="truncate text-sm font-semibold text-white">
                    {profile.personaName}
                  </span>
                  <a
                    href={profile.profileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-[#66c0f4] hover:underline shrink-0"
                  >
                    <span>Открыть</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => toggleAll(true)}
                    className="text-[#c4c4c4] hover:text-white cursor-pointer"
                  >
                    Выбрать всё
                  </button>
                  <span className="text-white/20">·</span>
                  <button
                    type="button"
                    onClick={() => toggleAll(false)}
                    className="text-[#c4c4c4] hover:text-white cursor-pointer"
                  >
                    Снять
                  </button>
                </div>
              </div>

              {profile.isPrivate && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <span>
                    Этот профиль Steam закрыт настройками приватности — витрины недоступны.
                  </span>
                </div>
              )}

              {/* Background, Avatar & Avatar Frame */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {profile.background && (
                  <label
                    className={`flex cursor-pointer flex-col overflow-hidden rounded-xl border transition-colors ${
                      includeBg
                        ? 'border-[#66c0f4] bg-[#66c0f4]/10'
                        : 'border-white/[0.08] bg-[#1c1c1f]'
                    }`}
                  >
                    <div className="relative h-28 w-full overflow-hidden bg-[#0d0d0f]">
                      {profile.background.isVideo ? (
                        <video
                          src={buildSteamMediaProxyUrl(profile.background.url)}
                          autoPlay
                          loop
                          muted
                          playsInline
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <img
                          src={buildSteamMediaProxyUrl(profile.background.previewUrl)}
                          alt={profile.background.name}
                          className="h-full w-full object-cover"
                        />
                      )}
                      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white">
                        {profile.background.isVideo ? (
                          <>
                            <Video className="h-3 w-3 text-[#66c0f4]" />
                            Видео
                          </>
                        ) : (
                          <>
                            <ImageIcon className="h-3 w-3" />
                            Фон
                          </>
                        )}
                      </span>
                      <span
                        className={`absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-md border ${
                          includeBg
                            ? 'border-[#66c0f4] bg-[#66c0f4] text-[#0d0d0f]'
                            : 'border-white/30 bg-black/60 text-transparent'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2 text-xs">
                      <span className="truncate font-medium text-white">
                        Фон профиля
                      </span>
                      <input
                        type="checkbox"
                        checked={includeBg}
                        onChange={(e) => setIncludeBg(e.target.checked)}
                        className="sr-only"
                      />
                    </div>
                  </label>
                )}

                {profile.avatar && (
                  <label
                    className={`flex cursor-pointer flex-col overflow-hidden rounded-xl border transition-colors ${
                      includeAvatar
                        ? 'border-[#66c0f4] bg-[#66c0f4]/10'
                        : 'border-white/[0.08] bg-[#1c1c1f]'
                    }`}
                  >
                    <div className="relative flex h-28 w-full items-center justify-center bg-[#0d0d0f]">
                      <img
                        src={buildSteamMediaProxyUrl(profile.avatar.url)}
                        alt="Аватар профиля"
                        className="h-20 w-20 rounded-xl border border-white/15 object-cover"
                      />
                      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white">
                        <User className="h-3 w-3 text-[#a78bfa]" />
                        {profile.avatar.isAnimated ? 'Анимация' : 'Статика'}
                      </span>
                      <span
                        className={`absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-md border ${
                          includeAvatar
                            ? 'border-[#66c0f4] bg-[#66c0f4] text-[#0d0d0f]'
                            : 'border-white/30 bg-black/60 text-transparent'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2 text-xs">
                      <span className="truncate font-medium text-white">
                        Аватар профиля
                      </span>
                      <input
                        type="checkbox"
                        checked={includeAvatar}
                        onChange={(e) => setIncludeAvatar(e.target.checked)}
                        className="sr-only"
                      />
                    </div>
                  </label>
                )}

                {profile.avatarFrame && (
                  <label
                    className={`flex cursor-pointer flex-col overflow-hidden rounded-xl border transition-colors ${
                      includeAvatarFrame
                        ? 'border-[#66c0f4] bg-[#66c0f4]/10'
                        : 'border-white/[0.08] bg-[#1c1c1f]'
                    }`}
                  >
                    <div className="relative flex h-28 w-full items-center justify-center bg-[#0d0d0f]">
                      <div className="relative h-20 w-20">
                        {profile.avatar && (
                          <img
                            src={buildSteamMediaProxyUrl(profile.avatar.url)}
                            alt=""
                            className="h-full w-full rounded-sm object-cover opacity-80"
                          />
                        )}
                        <img
                          src={buildSteamMediaProxyUrl(profile.avatarFrame.url)}
                          alt="Рамка аватара"
                          className="pointer-events-none absolute -inset-[12%] h-[124%] w-[124%] max-w-none object-contain"
                        />
                      </div>
                      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white">
                        <Frame className="h-3 w-3 text-[#66c0f4]" />
                        Рамка
                      </span>
                      <span
                        className={`absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-md border ${
                          includeAvatarFrame
                            ? 'border-[#66c0f4] bg-[#66c0f4] text-[#0d0d0f]'
                            : 'border-white/30 bg-black/60 text-transparent'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2 text-xs">
                      <span className="truncate font-medium text-white">
                        Рамка аватара
                      </span>
                      <input
                        type="checkbox"
                        checked={includeAvatarFrame}
                        onChange={(e) => setIncludeAvatarFrame(e.target.checked)}
                        className="sr-only"
                      />
                    </div>
                  </label>
                )}
              </div>

              {/* Profile metadata: nickname, level, summary, favorite badge */}
              <label
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                  includeProfileMeta
                    ? 'border-[#66c0f4] bg-[#66c0f4]/10'
                    : 'border-white/[0.08] bg-[#1c1c1f]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={includeProfileMeta}
                  onChange={(e) => setIncludeProfileMeta(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded accent-[#66c0f4]"
                />
                <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white">
                      Данные профиля (ник, уровень, описание, значок)
                    </span>
                    {profile.level !== null && (
                      <span className="rounded bg-white/[0.1] px-1.5 py-0.5 font-mono text-[10px] text-[#e4e4e7]">
                        LVL {profile.level}
                      </span>
                    )}
                  </div>
                  {profile.summary && (
                    <p className="line-clamp-2 text-[11px] leading-snug text-[#a1a1aa]">
                      {profile.summary}
                    </p>
                  )}
                  {profile.badge && (
                    <div className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#0d0d0f]/70 px-2 py-1">
                      <img
                        src={buildSteamMediaProxyUrl(profile.badge.iconUrl)}
                        alt={profile.badge.name}
                        className="h-6 w-6 shrink-0 object-contain"
                      />
                      <div className="min-w-0 leading-tight">
                        <div className="flex items-center gap-1 text-[11px] font-medium text-white">
                          <Award className="h-3 w-3 text-[#66c0f4] shrink-0" />
                          <span className="truncate">{profile.badge.name}</span>
                        </div>
                        {profile.badge.xp && (
                          <div className="text-[10px] text-[#9aa5b4]">
                            {profile.badge.xp}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </label>

              {/* Extracted Showcases */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Layers className="h-3.5 w-3.5 text-[#66c0f4]" />
                  <span>Найденные витрины ({profile.showcases.length})</span>
                </div>

                {profile.showcases.length === 0 ? (
                  <p className="rounded-xl border border-white/[0.06] bg-[#1c1c1f] px-3.5 py-3 text-xs text-[#a1a1aa]">
                    На этом профиле не найдено открытых витрин иллюстраций, скриншотов или мастерской.
                  </p>
                ) : (
                  profile.showcases.map((sc) => {
                    const selectedCount = sc.items.filter(
                      (item) => selectedItemIds[item.id]
                    ).length;
                    const allChecked = selectedCount === sc.items.length;
                    return (
                      <div
                        key={sc.id}
                        className="rounded-xl border border-white/[0.08] bg-[#1c1c1f] p-3 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-white">
                            <input
                              type="checkbox"
                              checked={allChecked}
                              onChange={(e) =>
                                toggleShowcaseAll(sc, e.target.checked)
                              }
                              className="h-3.5 w-3.5 rounded accent-[#66c0f4]"
                            />
                            <span>{sc.title}</span>
                            <span className="rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-[#c4c4c4]">
                              {getShowcaseModeLabel(sc.mode)}
                            </span>
                          </label>
                          <span className="font-mono text-[10px] text-[#a1a1aa]">
                            {selectedCount}/{sc.items.length}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {sc.items.map((item) => {
                            const checked = Boolean(selectedItemIds[item.id]);
                            return (
                              <label
                                key={item.id}
                                className={`relative flex cursor-pointer flex-col overflow-hidden rounded-lg border transition-colors ${
                                  checked
                                    ? 'border-[#66c0f4] bg-[#66c0f4]/10'
                                    : 'border-white/[0.08] bg-[#111113] opacity-65 hover:opacity-100'
                                }`}
                              >
                                <div className="relative h-24 w-full overflow-hidden bg-[#0d0d0f]">
                                  <img
                                    src={buildSteamMediaProxyUrl(item.previewUrl)}
                                    alt={item.label}
                                    className="h-full w-full object-contain"
                                  />
                                  <span
                                    className={`absolute right-1.5 top-1.5 flex h-4.5 w-4.5 items-center justify-center rounded border ${
                                      checked
                                        ? 'border-[#66c0f4] bg-[#66c0f4] text-[#0d0d0f]'
                                        : 'border-white/30 bg-black/60 text-transparent'
                                    }`}
                                  >
                                    <Check className="h-3 w-3" />
                                  </span>
                                </div>
                                <div className="px-2 py-1 text-[10px] text-[#d4d4d8] truncate">
                                  {item.label}
                                </div>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setSelectedItemIds((prev) => ({
                                      ...prev,
                                      [item.id]: e.target.checked,
                                    }))
                                  }
                                  className="sr-only"
                                />
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#111113] px-5 py-3.5">
          {profile && totalSelectedShowcases.length > 0 ? (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#d4d4d8]">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#66c0f4]"
              />
              <span>
                Заменить текущие витрины ({existingShowcaseCount})
              </span>
            </label>
          ) : (
            <span className="text-[11px] text-[#71717a]">
              Выбранные GIF и изображения загрузятся как редактируемые слои.
            </span>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/[0.1] px-3.5 py-2 text-xs font-medium text-[#d4d4d8] hover:bg-white/[0.06] cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={!profile || !hasAnySelected || importing}
              onClick={() => void handleConfirmImport()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#66c0f4] px-4 py-2 text-xs font-semibold text-[#0d0d0f] hover:bg-[#82cbf6] disabled:opacity-45 cursor-pointer"
            >
              {importing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Импорт...</span>
                </>
              ) : (
                <span>Импортировать выбранное</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
