import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  FlipHorizontal,
  Frame,
  Info,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ImageLayer } from '../../types/builder';
import { STEAM_GRID } from '../../utils/steamGeometry';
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
  onUploadCustomAvatar?: (file: File) => void;
  customAvatarLayer?: ImageLayer | null;
  onUpdateCustomAvatar?: (patch: Partial<ImageLayer>) => void;
  onClearCustomAvatar?: () => void;
  onResetCustomAvatar?: () => void;
}

type AvatarPickerSubTab = 'avatars' | 'frames';

export function SteamAvatarsSection({
  selectedAvatar,
  selectedAvatarFrame = null,
  onSelectAvatar,
  onClearAvatar,
  onSelectAvatarFrame,
  onClearAvatarFrame,
  onUploadCustomAvatar,
  customAvatarLayer = null,
  onUpdateCustomAvatar,
  onClearCustomAvatar,
  onResetCustomAvatar,
}: SteamAvatarsSectionProps) {
  const [subTab, setSubTab] = useState<AvatarPickerSubTab>('avatars');
  const customAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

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

  const isShopAvatar = Boolean(
    selectedAvatar &&
      (selectedAvatar.appid > 0 ||
        /store\.steampowered\.com\/points\/shop/i.test(selectedAvatar.pointsShopUrl)) &&
      selectedAvatar.pointsShopUrl
  );
  const isShopFrame = Boolean(
    selectedAvatarFrame &&
      (selectedAvatarFrame.appid > 0 ||
        /store\.steampowered\.com\/points\/shop/i.test(selectedAvatarFrame.pointsShopUrl)) &&
      selectedAvatarFrame.pointsShopUrl
  );

  const hasCustomAvatarActive = Boolean(customAvatarLayer && !selectedAvatar);
  const avatarCenter = {
    x: STEAM_GRID.AVATAR_X + STEAM_GRID.AVATAR_SIZE / 2,
    y: STEAM_GRID.AVATAR_Y + STEAM_GRID.AVATAR_SIZE / 2,
  };
  const customCoverScale = customAvatarLayer
    ? Math.max(
        STEAM_GRID.AVATAR_SIZE / Math.max(1, customAvatarLayer.naturalWidth || STEAM_GRID.AVATAR_SIZE),
        STEAM_GRID.AVATAR_SIZE / Math.max(1, customAvatarLayer.naturalHeight || STEAM_GRID.AVATAR_SIZE)
      )
    : 1;
  const customScaleMult = customAvatarLayer
    ? Math.max(0.2, Math.abs(customAvatarLayer.scaleX || customCoverScale) / customCoverScale)
    : 1;
  const customOffsetX = customAvatarLayer ? Math.round(customAvatarLayer.x - avatarCenter.x) : 0;
  const customOffsetY = customAvatarLayer ? Math.round(customAvatarLayer.y - avatarCenter.y) : 0;
  const customRotation = customAvatarLayer ? Math.round(customAvatarLayer.rotation || 0) : 0;
  const customFlipX = Boolean(customAvatarLayer?.flipX);
  const customBrightness = customAvatarLayer?.brightness ?? 1;
  const customContrast = customAvatarLayer?.contrast ?? 1;
  const customSaturation = customAvatarLayer?.saturation ?? 1;
  const customHue = Math.round(customAvatarLayer?.hue ?? 0);

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-white">Настройка аватара</h3>
        <span className="font-mono text-[10px] text-[#71717a]">184×184 px</span>
      </div>

      {/* Combined current preview + Avatar & Frame status cards */}
      <div className="rounded-xl border border-white/[0.08] bg-[#0d0d0f] p-3 space-y-3">
        <div className="flex items-start gap-3">
          {/* Live thumbnail with frame */}
          <div className="relative h-16 w-16 shrink-0">
            <div className="relative h-full w-full overflow-hidden rounded-lg border border-white/10 bg-[#18181b]">
              {selectedAvatar ? (
                <img
                  src={selectedAvatar.gifUrl}
                  alt={selectedAvatar.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : customAvatarLayer ? (
                <img
                  src={customAvatarLayer.src}
                  alt={customAvatarLayer.name}
                  className="h-full w-full object-cover"
                  style={{
                    transform: `translate(${(customOffsetX / STEAM_GRID.AVATAR_SIZE) * 100}%, ${(customOffsetY / STEAM_GRID.AVATAR_SIZE) * 100}%) scale(${customScaleMult * (customFlipX ? -1 : 1)}, ${customScaleMult}) rotate(${customRotation}deg)`,
                    filter: `brightness(${customBrightness}) contrast(${customContrast}) saturate(${customSaturation}) hue-rotate(${customHue}deg)`,
                  }}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[10px] text-[#71717a]">
                  Нет
                </div>
              )}
            </div>
            {selectedAvatarFrame && (
              <img
                src={selectedAvatarFrame.frameUrl}
                alt={selectedAvatarFrame.name}
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute -inset-[12%] h-[124%] w-[124%] max-w-none object-contain"
              />
            )}
          </div>

          {/* Status for Avatar & Frame */}
          <div className="min-w-0 flex-1 space-y-2">
            {/* Avatar status */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] font-medium uppercase tracking-wider text-[#71717a]">
                  Аватар
                </span>
                {selectedAvatar ? (
                  <button
                    type="button"
                    onClick={onClearAvatar}
                    title="Убрать аватар Steam"
                    className="rounded p-0.5 text-[#a1a1aa] hover:bg-white/10 hover:text-white cursor-pointer shrink-0"
                  >
                    <X className="h-3 w-3" />
                  </button>
                ) : customAvatarLayer && onClearCustomAvatar ? (
                  <button
                    type="button"
                    onClick={onClearCustomAvatar}
                    title="Удалить загруженный аватар"
                    className="rounded p-0.5 text-[#a1a1aa] hover:bg-white/10 hover:text-[#f43f5e] cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                ) : null}
              </div>

              {selectedAvatar ? (
                <div className="space-y-1">
                  <p className="truncate text-[11px] font-semibold text-white">
                    {selectedAvatar.name}
                  </p>
                  {isShopAvatar ? (
                    <a
                      href={selectedAvatar.pointsShopUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md bg-[#66c0f4]/15 px-2 py-0.5 text-[10px] font-medium text-[#9bd6f8] hover:bg-[#66c0f4]/25 hover:text-white transition-colors"
                    >
                      <span>Купить за очки Steam</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  ) : (
                    <p className="text-[10px] leading-snug text-[#a1a1aa]">
                      Обычный аватар профиля (не за очки)
                    </p>
                  )}
                </div>
              ) : customAvatarLayer ? (
                <div className="space-y-0.5">
                  <p className="truncate text-[11px] font-semibold text-white">
                    {customAvatarLayer.name}
                  </p>
                  <p className="text-[10px] text-[#66c0f4]">
                    Свой аватар · экспорт в avatar.png
                  </p>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#a1a1aa]">Не установлен</span>
                  <button
                    type="button"
                    onClick={() => setSubTab('avatars')}
                    className="text-[10px] font-medium text-[#66c0f4] hover:text-white cursor-pointer"
                  >
                    Выбрать Steam
                  </button>
                </div>
              )}
            </div>

            {/* Frame status */}
            <div className="border-t border-white/[0.06] pt-2 space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] font-medium uppercase tracking-wider text-[#71717a]">
                  Рамка
                </span>
                {selectedAvatarFrame && onClearAvatarFrame && (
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

              {selectedAvatarFrame ? (
                <div className="space-y-1">
                  <p className="truncate text-[11px] font-medium text-[#e9d5ff]">
                    {selectedAvatarFrame.name}
                  </p>
                  {isShopFrame ? (
                    <a
                      href={selectedAvatarFrame.pointsShopUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md bg-[#a78bfa]/20 px-2 py-0.5 text-[10px] font-medium text-[#ddd6fe] hover:bg-[#a78bfa]/30 hover:text-white transition-colors"
                    >
                      <span>Купить за очки Steam</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  ) : (
                    <p className="text-[10px] text-[#a1a1aa]">Рамка профиля</p>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#a1a1aa]">Рамка не установлена</span>
                  <button
                    type="button"
                    onClick={() => setSubTab('frames')}
                    className="text-[10px] font-medium text-[#a78bfa] hover:text-white cursor-pointer"
                  >
                    Выбрать рамку
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Upload custom static avatar */}
      <div className="rounded-xl border border-[#66c0f4]/30 bg-[#66c0f4]/10 p-3 text-[11px] leading-relaxed text-[#d7eefc] space-y-2">
        <div className="flex items-start gap-2">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#66c0f4]" />
          <p>
            Steam не принимает свои GIF-аватары — свой файл скачается как статичный{' '}
            <span className="font-mono text-white">avatar.png</span>.
          </p>
        </div>

        {onUploadCustomAvatar && (
          <div className="space-y-1.5">
            <input
              ref={customAvatarInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                if (file.type === 'image/gif' || /\.gif$/i.test(file.name)) {
                  setUploadNotice('Steam не поддерживает загрузку своих GIF-аватаров. Выберите PNG, JPG или WebP.');
                  return;
                }
                setUploadNotice(`Загружен свой аватар: ${file.name}`);
                onUploadCustomAvatar(file);
              }}
            />
            <button
              type="button"
              onClick={() => customAvatarInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-white px-3 py-2 text-[11px] font-semibold text-[#0d0d0f] hover:bg-neutral-200 transition-colors cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>
                {hasCustomAvatarActive
                  ? 'Заменить свой аватар'
                  : 'Загрузить свой аватар (PNG / JPG / WebP)'}
              </span>
            </button>
            {uploadNotice && (
              <p className="text-[10px] text-[#a7d8f7]">{uploadNotice}</p>
            )}
          </div>
        )}
      </div>

      {/* Custom avatar transform & color editor */}
      {hasCustomAvatarActive && customAvatarLayer && onUpdateCustomAvatar && (
        <div className="rounded-xl border border-white/[0.08] bg-[#1c1c1f] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">
              Правка своего аватара
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onUpdateCustomAvatar({ flipX: !customFlipX })}
                title="Отразить по горизонтали"
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] font-medium cursor-pointer transition-colors ${
                  customFlipX
                    ? 'border-[#66c0f4] bg-[#66c0f4]/15 text-[#9bd6f8]'
                    : 'border-white/[0.08] bg-[#0d0d0f] text-[#a1a1aa] hover:text-white'
                }`}
              >
                <FlipHorizontal className="h-3 w-3" />
              </button>
              {onResetCustomAvatar && (
                <button
                  type="button"
                  onClick={onResetCustomAvatar}
                  title="Сбросить настройки аватара"
                  className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#0d0d0f] px-1.5 py-1 text-[10px] font-medium text-[#a1a1aa] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Сброс</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2 text-[11px]">
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-[#a1a1aa]">
                <span>Масштаб</span>
                <span className="font-mono tabular-nums text-white">
                  {Math.round(customScaleMult * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.5}
                step={0.05}
                value={customScaleMult}
                onChange={(e) => {
                  const mult = Number(e.target.value);
                  const nextScale = customCoverScale * mult;
                  onUpdateCustomAvatar({ scaleX: nextScale, scaleY: nextScale });
                }}
                className="w-full accent-[#66c0f4]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[#a1a1aa]">
                  <span>Сдвиг X</span>
                  <span className="font-mono tabular-nums text-white">{customOffsetX}</span>
                </div>
                <input
                  type="range"
                  min={-90}
                  max={90}
                  step={1}
                  value={customOffsetX}
                  onChange={(e) =>
                    onUpdateCustomAvatar({ x: avatarCenter.x + Number(e.target.value) })
                  }
                  className="w-full accent-[#66c0f4]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[#a1a1aa]">
                  <span>Сдвиг Y</span>
                  <span className="font-mono tabular-nums text-white">{customOffsetY}</span>
                </div>
                <input
                  type="range"
                  min={-90}
                  max={90}
                  step={1}
                  value={customOffsetY}
                  onChange={(e) =>
                    onUpdateCustomAvatar({ y: avatarCenter.y + Number(e.target.value) })
                  }
                  className="w-full accent-[#66c0f4]"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-[#a1a1aa]">
                <span>Поворот</span>
                <span className="font-mono tabular-nums text-white">{customRotation}°</span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                step={1}
                value={customRotation}
                onChange={(e) =>
                  onUpdateCustomAvatar({ rotation: Number(e.target.value) })
                }
                className="w-full accent-[#66c0f4]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-white/[0.06]">
              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[#a1a1aa]">
                  <span>Яркость</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(customBrightness * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={1.8}
                  step={0.05}
                  value={customBrightness}
                  onChange={(e) =>
                    onUpdateCustomAvatar({ brightness: Number(e.target.value) })
                  }
                  className="w-full accent-white"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[#a1a1aa]">
                  <span>Контраст</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(customContrast * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2}
                  step={0.05}
                  value={customContrast}
                  onChange={(e) =>
                    onUpdateCustomAvatar({ contrast: Number(e.target.value) })
                  }
                  className="w-full accent-white"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[#a1a1aa]">
                  <span>Насыщен.</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(customSaturation * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2.2}
                  step={0.05}
                  value={customSaturation}
                  onChange={(e) =>
                    onUpdateCustomAvatar({ saturation: Number(e.target.value) })
                  }
                  className="w-full accent-white"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[#a1a1aa]">
                  <span>Оттенок</span>
                  <span className="font-mono tabular-nums text-white">{customHue}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={customHue}
                  onChange={(e) =>
                    onUpdateCustomAvatar({ hue: Number(e.target.value) })
                  }
                  className="w-full accent-white"
                />
              </label>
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
                    title={`Применить «${item.name}» в предпросмотр профиля`}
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
                    title={`Применить рамку «${item.name}» в предпросмотр профиля`}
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
