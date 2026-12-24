import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Frame,
  Info,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  searchSteamAvatarFramesLive,
  searchSteamAvatarsLive,
  type SteamAvatarChoice,
  type SteamAvatarFrameChoice,
} from '../../utils/steamAvatarSearch';

interface SteamAvatarsSectionProps {
  selectedAvatar: SteamAvatarChoice | null;
  selectedAvatarFrame?: SteamAvatarFrameChoice | null;
  onSelectAvatar: (avatar: SteamAvatarChoice) => void;
  onClearAvatar: () => void;
  onSelectAvatarFrame?: (frame: SteamAvatarFrameChoice) => void;
  onClearAvatarFrame?: () => void;
}

type AvatarPickerSubTab = 'avatars' | 'frames';

export function SteamAvatarsSection({
  selectedAvatar,
  selectedAvatarFrame = null,
  onSelectAvatar,
  onClearAvatar,
  onSelectAvatarFrame,
  onClearAvatarFrame,
}: SteamAvatarsSectionProps) {
  const [subTab, setSubTab] = useState<AvatarPickerSubTab>('avatars');

  // Avatars state
  const [avatarQuery, setAvatarQuery] = useState('');
  const [avatarActiveQuery, setAvatarActiveQuery] = useState('');
  const [avatarItems, setAvatarItems] = useState<SteamAvatarChoice[]>([]);
  const [avatarCursor, setAvatarCursor] = useState<string | undefined>(undefined);
  const [avatarTotal, setAvatarTotal] = useState<number | undefined>(undefined);
  const [avatarLoading, setAvatarLoading] = useState(false);
  const [avatarLoadingMore, setAvatarLoadingMore] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  // Frames state
  const [frameQuery, setFrameQuery] = useState('');
  const [frameActiveQuery, setFrameActiveQuery] = useState('');
  const [frameItems, setFrameItems] = useState<SteamAvatarFrameChoice[]>([]);
  const [frameCursor, setFrameCursor] = useState<string | undefined>(undefined);
  const [frameTotal, setFrameTotal] = useState<number | undefined>(undefined);
  const [frameLoading, setFrameLoading] = useState(false);
  const [frameLoadingMore, setFrameLoadingMore] = useState(false);
  const [frameError, setFrameError] = useState<string | null>(null);
  const [framesInitialized, setFramesInitialized] = useState(false);

  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadingMoreRef = useRef(false);
  const avatarReqIdRef = useRef(0);
  const frameReqIdRef = useRef(0);

  const mergeUnique = <T extends { id: string }>(prev: T[], next: T[]) => {
    const map = new Map<string, T>();
    for (const item of prev) map.set(item.id, item);
    for (const item of next) map.set(item.id, item);
    return Array.from(map.values());
  };

  const runAvatarSearch = useCallback(async (searchText: string) => {
    const reqId = ++avatarReqIdRef.current;
    setAvatarLoading(true);
    setAvatarError(null);
    setAvatarActiveQuery(searchText.trim());
    const res = await searchSteamAvatarsLive(searchText.trim(), { count: 24 });
    if (reqId !== avatarReqIdRef.current) return;
    setAvatarItems(res.items);
    setAvatarCursor(res.nextCursor);
    setAvatarTotal(res.totalCount);
    setAvatarError(res.error ?? null);
    setAvatarLoading(false);
  }, []);

  const runFrameSearch = useCallback(async (searchText: string) => {
    const reqId = ++frameReqIdRef.current;
    setFrameLoading(true);
    setFrameError(null);
    setFrameActiveQuery(searchText.trim());
    const res = await searchSteamAvatarFramesLive(searchText.trim(), { count: 24 });
    if (reqId !== frameReqIdRef.current) return;
    setFrameItems(res.items);
    setFrameCursor(res.nextCursor);
    setFrameTotal(res.totalCount);
    setFrameError(res.error ?? null);
    setFrameLoading(false);
  }, []);

  useEffect(() => {
    void runAvatarSearch('');
  }, [runAvatarSearch]);

  useEffect(() => {
    if (subTab === 'frames' && !framesInitialized) {
      setFramesInitialized(true);
      void runFrameSearch('');
    }
  }, [subTab, framesInitialized, runFrameSearch]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current) return;
    if (subTab === 'avatars') {
      if (!avatarCursor || avatarLoading) return;
      loadingMoreRef.current = true;
      setAvatarLoadingMore(true);
      const res = await searchSteamAvatarsLive(avatarActiveQuery, {
        count: 24,
        cursor: avatarCursor,
      });
      setAvatarItems((prev) => mergeUnique(prev, res.items));
      setAvatarCursor(res.nextCursor);
      if (typeof res.totalCount === 'number') setAvatarTotal(res.totalCount);
      if (res.error && res.items.length === 0) setAvatarError(res.error);
      setAvatarLoadingMore(false);
      loadingMoreRef.current = false;
    } else {
      if (!frameCursor || frameLoading) return;
      loadingMoreRef.current = true;
      setFrameLoadingMore(true);
      const res = await searchSteamAvatarFramesLive(frameActiveQuery, {
        count: 24,
        cursor: frameCursor,
      });
      setFrameItems((prev) => mergeUnique(prev, res.items));
      setFrameCursor(res.nextCursor);
      if (typeof res.totalCount === 'number') setFrameTotal(res.totalCount);
      if (res.error && res.items.length === 0) setFrameError(res.error);
      setFrameLoadingMore(false);
      loadingMoreRef.current = false;
    }
  }, [
    subTab,
    avatarActiveQuery,
    avatarCursor,
    avatarLoading,
    frameActiveQuery,
    frameCursor,
    frameLoading,
  ]);

  const activeCursor = subTab === 'avatars' ? avatarCursor : frameCursor;
  const activeLoading = subTab === 'avatars' ? avatarLoading : frameLoading;
  const activeLoadingMore = subTab === 'avatars' ? avatarLoadingMore : frameLoadingMore;
  const activeError = subTab === 'avatars' ? avatarError : frameError;
  const activeTotal = subTab === 'avatars' ? avatarTotal : frameTotal;
  const activeQueryValue = subTab === 'avatars' ? avatarQuery : frameQuery;
  const activeCount = subTab === 'avatars' ? avatarItems.length : frameItems.length;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !activeCursor) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadMore();
        }
      },
      { rootMargin: '160px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loadMore, activeCursor]);

  return (
    <div className="space-y-3">
      {/* Rule notice: custom avatars in Steam are always static PNG */}
      <div className="rounded-xl border border-[#66c0f4]/30 bg-[#66c0f4]/10 p-3 text-[11px] leading-relaxed text-[#d7eefc]">
        <div className="flex items-start gap-2">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#66c0f4]" />
          <p>
            Steam не принимает свои GIF-аватары — ваш макет скачается как статичный{' '}
            <span className="font-mono text-white">avatar.png</span>. Ниже можно выбрать
            официальный анимированный аватар и рамку за очки Steam.
          </p>
        </div>
      </div>

      {/* Combined preview of currently selected avatar + frame */}
      {(selectedAvatar || selectedAvatarFrame) && (
        <div className="flex items-center gap-3 rounded-xl border border-[#a78bfa]/40 bg-[#a78bfa]/10 p-2.5">
          <div className="relative h-12 w-12 shrink-0">
            {selectedAvatar ? (
              <img
                src={selectedAvatar.gifUrl}
                alt={selectedAvatar.name}
                referrerPolicy="no-referrer"
                className="h-full w-full rounded-lg border border-white/10 object-cover bg-[#0d0d0f]"
              />
            ) : (
              <div className="h-full w-full rounded-lg border border-white/10 bg-[#0d0d0f]" />
            )}
            {selectedAvatarFrame && (
              <img
                src={selectedAvatarFrame.frameUrl}
                alt={selectedAvatarFrame.name}
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute -inset-[12%] h-[124%] w-[124%] max-w-none object-contain"
              />
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            {selectedAvatar && (
              <div className="flex items-center justify-between gap-1.5">
                <span className="truncate text-[11px] font-semibold text-white">
                  {selectedAvatar.name}
                </span>
                <button
                  type="button"
                  onClick={onClearAvatar}
                  title="Убрать аватар Steam"
                  className="rounded p-0.5 text-[#a1a1aa] hover:bg-white/10 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}
            {selectedAvatarFrame && (
              <div className="flex items-center justify-between gap-1.5">
                <span className="truncate text-[10px] text-[#d8b4fe]">
                  Рамка: {selectedAvatarFrame.name}
                </span>
                {onClearAvatarFrame && (
                  <button
                    type="button"
                    onClick={onClearAvatarFrame}
                    title="Убрать рамку аватара"
                    className="rounded p-0.5 text-[#a1a1aa] hover:bg-white/10 hover:text-white cursor-pointer shrink-0"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {selectedAvatar && selectedAvatar.pointsShopUrl && (
                <a
                  href={selectedAvatar.pointsShopUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md bg-[#66c0f4]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#9bd6f8] hover:bg-[#66c0f4]/30 hover:text-white transition-colors"
                >
                  <span>Аватар</span>
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              )}
              {selectedAvatarFrame && selectedAvatarFrame.pointsShopUrl && (
                <a
                  href={selectedAvatarFrame.pointsShopUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md bg-[#a78bfa]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#ddd6fe] hover:bg-[#a78bfa]/30 hover:text-white transition-colors"
                >
                  <span>Рамка</span>
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Segmented switcher: Avatars | Avatar Frames */}
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.06] bg-[#0d0d0f] p-1">
        <button
          type="button"
          onClick={() => setSubTab('avatars')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
            subTab === 'avatars'
              ? 'bg-white text-[#0d0d0f]'
              : 'text-[#a1a1aa] hover:text-white'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Аватары</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('frames')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
            subTab === 'frames'
              ? 'bg-white text-[#0d0d0f]'
              : 'text-[#a1a1aa] hover:text-white'
          }`}
        >
          <Frame className="h-3.5 w-3.5" />
          <span>Рамки</span>
        </button>
      </div>

      {/* Search header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-white">
          {subTab === 'avatars' ? (
            <>
              <Sparkles className="h-3.5 w-3.5 text-[#a78bfa]" />
              <span>Анимированные аватары</span>
            </>
          ) : (
            <>
              <Frame className="h-3.5 w-3.5 text-[#66c0f4]" />
              <span>Рамки аватара Steam</span>
            </>
          )}
        </h3>
        <a
          href={
            subTab === 'avatars'
              ? 'https://store.steampowered.com/points/shop/c/avatar'
              : 'https://store.steampowered.com/points/shop/c/avatar/cluster/1'
          }
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[10px] text-[#66c0f4] hover:text-white shrink-0"
        >
          <span>Магазин очков</span>
          <ExternalLink className="h-2.5 w-2.5" />
        </a>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (subTab === 'avatars') {
            void runAvatarSearch(avatarQuery);
          } else {
            void runFrameSearch(frameQuery);
          }
        }}
        className="flex gap-1.5"
      >
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#71717a]" />
          <input
            type="text"
            value={activeQueryValue}
            onChange={(e) =>
              subTab === 'avatars'
                ? setAvatarQuery(e.target.value)
                : setFrameQuery(e.target.value)
            }
            placeholder={
              subTab === 'avatars'
                ? 'Поиск аватара, AppID...'
                : 'Поиск рамки, AppID...'
            }
            className="w-full rounded-xl border border-white/[0.08] bg-[#1c1c1f] pl-8 pr-2.5 py-2 text-xs text-white placeholder-[#71717a] focus:border-white/30 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={activeLoading}
          className="inline-flex shrink-0 items-center justify-center rounded-xl bg-white px-3 py-2 text-xs font-semibold text-[#0d0d0f] hover:bg-neutral-200 disabled:opacity-60 cursor-pointer"
        >
          {activeLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            'Найти'
          )}
        </button>
      </form>

      {activeError && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          {activeError}
        </p>
      )}

      {/* Compact scrollable 3-column grid */}
      <div className="max-h-[360px] overflow-y-auto pr-1 space-y-2.5">
        {subTab === 'avatars' ? (
          <div className="grid grid-cols-3 gap-2">
            {avatarItems.map((item) => {
              const isSelected = selectedAvatar?.id === item.id;
              return (
                <div
                  key={item.id}
                  className={`group overflow-hidden rounded-xl border bg-[#1c1c1f] transition-colors ${
                    isSelected
                      ? 'border-[#a78bfa] ring-1 ring-[#a78bfa]'
                      : 'border-white/[0.07] hover:border-white/25'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectAvatar(item)}
                    className="block w-full text-left cursor-pointer"
                    title={`Применить «${item.name}» в превью профиля`}
                  >
                    <div className="relative aspect-square w-full overflow-hidden bg-[#0d0d0f]">
                      {brokenIds[item.id] ? (
                        <div className="flex h-full w-full items-center justify-center text-[10px] text-[#71717a]">
                          GIF
                        </div>
                      ) : (
                        <img
                          src={item.gifUrl}
                          alt={item.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenIds((prev) =>
                              prev[item.id] ? prev : { ...prev, [item.id]: true }
                            )
                          }
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      )}
                      <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[9px] tabular-nums text-[#66c0f4]">
                        {item.pricePoints}
                      </span>
                    </div>
                  </button>
                  <div className="p-1.5 space-y-1">
                    <p className="truncate text-[10px] font-medium text-white">
                      {item.name}
                    </p>
                    <a
                      href={item.pointsShopUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-1 rounded-md bg-white/[0.06] py-1 text-[9px] font-medium text-[#9bd6f8] hover:bg-[#66c0f4]/20 hover:text-white transition-colors"
                    >
                      <span>За очки</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {frameItems.map((item) => {
              const isSelected = selectedAvatarFrame?.id === item.id;
              return (
                <div
                  key={item.id}
                  className={`group overflow-hidden rounded-xl border bg-[#1c1c1f] transition-colors ${
                    isSelected
                      ? 'border-[#66c0f4] ring-1 ring-[#66c0f4]'
                      : 'border-white/[0.07] hover:border-white/25'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectAvatarFrame?.(item)}
                    className="block w-full text-left cursor-pointer"
                    title={`Применить рамку «${item.name}» в превью профиля`}
                  >
                    <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden bg-[#0d0d0f] p-1.5">
                      {selectedAvatar?.gifUrl && (
                        <img
                          src={selectedAvatar.gifUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-[78%] w-[78%] rounded-sm object-cover opacity-85"
                        />
                      )}
                      {brokenIds[item.id] ? (
                        <div className="flex h-full w-full items-center justify-center text-[10px] text-[#71717a]">
                          PNG
                        </div>
                      ) : (
                        <img
                          src={item.frameUrl}
                          alt={item.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenIds((prev) =>
                              prev[item.id] ? prev : { ...prev, [item.id]: true }
                            )
                          }
                          className="pointer-events-none absolute inset-0 h-full w-full object-contain transition-transform duration-200 group-hover:scale-105"
                        />
                      )}
                      <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[9px] tabular-nums text-[#66c0f4]">
                        {item.pricePoints}
                      </span>
                    </div>
                  </button>
                  <div className="p-1.5 space-y-1">
                    <p className="truncate text-[10px] font-medium text-white">
                      {item.name}
                    </p>
                    <a
                      href={item.pointsShopUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-1 rounded-md bg-white/[0.06] py-1 text-[9px] font-medium text-[#9bd6f8] hover:bg-[#66c0f4]/20 hover:text-white transition-colors"
                    >
                      <span>За очки</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!activeLoading && activeCount === 0 && !activeError && (
          <p className="rounded-xl border border-dashed border-white/[0.08] py-5 text-center text-[11px] text-[#71717a]">
            {subTab === 'avatars' ? 'Аватары не найдены.' : 'Рамки не найдены.'}
          </p>
        )}

        <div ref={sentinelRef} className="space-y-1.5 pt-1 text-center">
          {(activeLoading || activeLoadingMore) && (
            <div className="inline-flex items-center gap-1.5 text-[11px] text-[#a1a1aa]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>
                {subTab === 'avatars'
                  ? 'Загрузка аватаров Steam...'
                  : 'Загрузка рамок Steam...'}
              </span>
            </div>
          )}
          {!activeLoading && !activeLoadingMore && activeCursor && (
            <button
              type="button"
              onClick={() => void loadMore()}
              className="w-full rounded-lg border border-white/[0.08] bg-[#1c1c1f] py-1.5 text-[10px] font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white cursor-pointer"
            >
              {subTab === 'avatars' ? 'Загрузить ещё аватары' : 'Загрузить ещё рамки'}
            </button>
          )}
          <p className="text-[10px] font-mono tabular-nums text-[#71717a]">
            Показано {activeCount.toLocaleString('ru-RU')}
            {typeof activeTotal === 'number' && activeTotal > 0
              ? ` из ${activeTotal.toLocaleString('ru-RU')}`
              : ''}
          </p>
        </div>
      </div>
    </div>
  );
}
