import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Info, Loader2, Search, Sparkles, X } from 'lucide-react';
import {
  searchSteamAvatarsLive,
  type SteamAvatarChoice,
} from '../../utils/steamAvatarSearch';

interface SteamAvatarsSectionProps {
  selectedAvatar: SteamAvatarChoice | null;
  onSelectAvatar: (avatar: SteamAvatarChoice) => void;
  onClearAvatar: () => void;
}

export function SteamAvatarsSection({
  selectedAvatar,
  onSelectAvatar,
  onClearAvatar,
}: SteamAvatarsSectionProps) {
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [items, setItems] = useState<SteamAvatarChoice[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [totalCount, setTotalCount] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadingMoreRef = useRef(false);

  const mergeUnique = (prev: SteamAvatarChoice[], next: SteamAvatarChoice[]) => {
    const map = new Map<string, SteamAvatarChoice>();
    for (const item of prev) map.set(item.id, item);
    for (const item of next) map.set(item.id, item);
    return Array.from(map.values());
  };

  const runSearch = useCallback(async (searchText: string) => {
    setLoading(true);
    setError(null);
    setActiveQuery(searchText.trim());
    const res = await searchSteamAvatarsLive(searchText.trim(), { count: 24 });
    setItems(res.items);
    setNextCursor(res.nextCursor);
    setTotalCount(res.totalCount);
    setError(res.error ?? null);
    setLoading(false);
  }, []);

  useEffect(() => {
    void runSearch('');
  }, [runSearch]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loading || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const res = await searchSteamAvatarsLive(activeQuery, {
      count: 24,
      cursor: nextCursor,
    });
    setItems((prev) => mergeUnique(prev, res.items));
    setNextCursor(res.nextCursor);
    if (typeof res.totalCount === 'number') setTotalCount(res.totalCount);
    if (res.error && res.items.length === 0) setError(res.error);
    setLoadingMore(false);
    loadingMoreRef.current = false;
  }, [activeQuery, loading, nextCursor]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !nextCursor) return;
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
  }, [loadMore, nextCursor]);

  return (
    <div className="space-y-3">
      {/* Rule notice: custom avatars in Steam are always static PNG */}
      <div className="rounded-xl border border-[#66c0f4]/30 bg-[#66c0f4]/10 p-3 text-[11px] leading-relaxed text-[#d7eefc]">
        <div className="flex items-start gap-2">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#66c0f4]" />
          <p>
            Steam не принимает свои GIF-аватары — ваш макет скачается как статичный{' '}
            <span className="font-mono text-white">avatar.png</span>. Как альтернативу
            можно выбрать официальный анимированный аватар за очки Steam ниже.
          </p>
        </div>
      </div>

      {/* Currently selected official animated avatar */}
      {selectedAvatar && (
        <div className="flex items-center gap-2.5 rounded-xl border border-[#a78bfa]/40 bg-[#a78bfa]/10 p-2.5">
          <img
            src={selectedAvatar.gifUrl}
            alt={selectedAvatar.name}
            referrerPolicy="no-referrer"
            className="h-11 w-11 shrink-0 rounded-lg border border-white/10 object-cover bg-[#0d0d0f]"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="truncate text-[11px] font-semibold text-white">
              {selectedAvatar.name}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={selectedAvatar.pointsShopUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-[#66c0f4]/20 px-2 py-0.5 text-[10px] font-medium text-[#9bd6f8] hover:bg-[#66c0f4]/30 hover:text-white transition-colors"
              >
                <span>За очки Steam</span>
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
              <span className="font-mono text-[10px] tabular-nums text-[#a1a1aa]">
                {selectedAvatar.pricePoints} очк.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClearAvatar}
            title="Вернуться к своему макету аватара"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#a1a1aa] hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Search header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-white">
          <Sparkles className="h-3.5 w-3.5 text-[#a78bfa]" />
          <span>Анимированные аватары Steam</span>
        </h3>
        <a
          href="https://store.steampowered.com/points/shop/c/avatar"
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
          void runSearch(query);
        }}
        className="flex gap-1.5"
      >
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#71717a]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск аватара, AppID..."
            className="w-full rounded-xl border border-white/[0.08] bg-[#1c1c1f] pl-8 pr-2.5 py-2 text-xs text-white placeholder-[#71717a] focus:border-white/30 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex shrink-0 items-center justify-center rounded-xl bg-white px-3 py-2 text-xs font-semibold text-[#0d0d0f] hover:bg-neutral-200 disabled:opacity-60 cursor-pointer"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Найти'}
        </button>
      </form>

      {error && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          {error}
        </p>
      )}

      {/* Compact scrollable 3-column animated avatar grid */}
      <div className="max-h-[360px] overflow-y-auto pr-1 space-y-2.5">
        <div className="grid grid-cols-3 gap-2">
          {items.map((item) => {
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

        {!loading && items.length === 0 && !error && (
          <p className="rounded-xl border border-dashed border-white/[0.08] py-5 text-center text-[11px] text-[#71717a]">
            Аватары не найдены.
          </p>
        )}

        <div ref={sentinelRef} className="space-y-1.5 pt-1 text-center">
          {(loading || loadingMore) && (
            <div className="inline-flex items-center gap-1.5 text-[11px] text-[#a1a1aa]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Загрузка аватаров Steam...</span>
            </div>
          )}
          {!loading && !loadingMore && nextCursor && (
            <button
              type="button"
              onClick={() => void loadMore()}
              className="w-full rounded-lg border border-white/[0.08] bg-[#1c1c1f] py-1.5 text-[10px] font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white cursor-pointer"
            >
              Загрузить ещё аватары
            </button>
          )}
          <p className="text-[10px] font-mono tabular-nums text-[#71717a]">
            Показано {items.length.toLocaleString('ru-RU')}
            {typeof totalCount === 'number' && totalCount > 0
              ? ` из ${totalCount.toLocaleString('ru-RU')}`
              : ''}
          </p>
        </div>
      </div>
    </div>
  );
}
