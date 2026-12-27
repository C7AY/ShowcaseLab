import { useEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ChevronDown,
  ExternalLink,
  FlipHorizontal,
  Frame,
  Image as ImageIcon,
  Loader2,
  Maximize,
  Paperclip,
  Pause,
  Play,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Type,
  Upload,
  UserCircle2,
  UserSquare2,
  Wand2,
} from 'lucide-react';
import {
  STEAM_BACKGROUNDS,
  type SteamBackgroundItem,
} from '../../data/backgrounds';
import {
  GLITCH_MODES,
  extractSteamPointsShopUrl,
  type GlitchTarget,
} from '../../data/palette';
import {
  CHARACTER_EFFECTS,
  CHARACTER_EFFECT_SWATCHES,
  STUDIO_FONTS,
  TEXT_ANIMATIONS,
  TEXT_ORIENTATIONS,
  type CharacterEffectId,
} from '../../data/textAnimations';
import { InlineColorPicker } from './InlineColorPicker';
import type {
  BackgroundState,
  BuilderZoneId,
  CanvasLayer,
  ImageLayer,
  TextLayer,
} from '../../types/builder';
import {
  FRAME_SHIMMER_OPTIONS,
  type BackgroundTransform,
  type CharacterAnimId,
  type CharacterAnimSettings,
  type EffectSettings,
  type FrameSettings,
  type GlitchSettings,
} from '../../types/studio';
import {
  LOCAL_EFFECTS,
  LOCAL_FRAMES,
  LOCAL_SHIMMERS,
} from '../../utils/assetLoader';
import {
  searchSteamBackgroundsLive,
  type LiveSteamBackgroundResult,
} from '../../utils/steamBackgroundSearch';
import type {
  SteamAvatarChoice,
  SteamAvatarFrameChoice,
} from '../../utils/steamAvatarSearch';
import {
  CONTOUR_EFFECT_OPTIONS,
  CONTOUR_SWATCHES,
  DEFAULT_CONTOUR_SETTINGS,
  type ContourEffectSettings,
} from '../../utils/contourEffects';
import { ColorPalette14, PercentSlider } from './ColorPalette14';
import { HoverMediaPreview } from './HoverMediaPreview';
import { SteamAvatarsSection } from './SteamAvatarsSection';

export type StudioToolTab = 'background' | 'avatar' | 'character' | 'text' | 'frame' | 'effects';

interface StudioLeftPanelProps {
  activeTab: StudioToolTab;
  onTabChange: (tab: StudioToolTab) => void;
  activeZone?: BuilderZoneId;
  steamAvatar?: SteamAvatarChoice | null;
  steamAvatarFrame?: SteamAvatarFrameChoice | null;
  onSelectSteamAvatar?: (avatar: SteamAvatarChoice) => void;
  onClearSteamAvatar?: () => void;
  onSelectSteamAvatarFrame?: (frame: SteamAvatarFrameChoice) => void;
  onClearSteamAvatarFrame?: () => void;
  onUploadCustomAvatar?: (file: File) => void;
  customAvatarLayer?: ImageLayer | null;
  onUpdateCustomAvatar?: (patch: Partial<ImageLayer>) => void;
  onClearCustomAvatar?: () => void;
  onResetCustomAvatar?: () => void;
  // Background
  background: BackgroundState;
  bgTransform: BackgroundTransform;
  bgLocked: boolean;
  isVideoPlaying: boolean;
  onToggleVideoPlay: () => void;
  onSelectDbBackground: (item: SteamBackgroundItem & { videoUrl?: string }) => void;
  onUploadBackgroundFile: (file: File) => void;
  onApplyBackgroundUrl: (url: string, isVideo: boolean) => void;
  onClearBackground: () => void;
  onChangeBgTransform: (patch: Partial<BackgroundTransform>) => void;
  onResetBgTransform: () => void;
  onOpenProfileImport?: () => void;
  // Character & Text
  layers: CanvasLayer[];
  onUploadImageLayer: (file: File) => void;
  onUploadImageLayers?: (files: FileList | File[]) => void;
  onAddImageLayerUrl: (url: string) => void;
  onAddTextLayer: (
    text: string,
    opts: {
      fontFamily: string;
      fontSize: number;
      fontStyle: 'normal' | 'bold';
      fill: string;
      shadowEnabled: boolean;
      shadowColor: string;
      shadowBlur: number;
      letterSpacing: number;
      orientation: 'horizontal' | 'stacked' | 'vertical';
      animMode: TextLayer['animMode'];
      animIntensity: number;
      animSpeed?: number;
    }
  ) => void;
  selectedLayer: CanvasLayer | null;
  onUpdateLayer: (id: string, patch: Partial<CanvasLayer>) => void;
  onAlignSelectedLayer: (
    alignment: 'left' | 'center-h' | 'right' | 'top' | 'center-v' | 'bottom' | 'center' | 'fit-height'
  ) => void;
  onResetSelectedImageSize: () => void;
  characterAnim: CharacterAnimSettings;
  onChangeCharacterAnim: (patch: Partial<CharacterAnimSettings>) => void;
  // Frame
  frameSettings: FrameSettings;
  onChangeFrameSettings: (patch: Partial<FrameSettings>) => void;
  onResetFrameSettings: () => void;
  // Effects + Glitch
  effectSettings: EffectSettings;
  onChangeEffectSettings: (patch: Partial<EffectSettings>) => void;
  onResetEffectSettings: () => void;
  glitchSettings: GlitchSettings;
  onChangeGlitchSettings: (patch: Partial<GlitchSettings>) => void;
}

const CHAR_ANIM_OPTIONS: Array<{ id: CharacterAnimId; label: string }> = [
  { id: 'none', label: 'Нет' },
  { id: 'breathe', label: 'Дыхание' },
  { id: 'wave', label: 'Волна' },
  { id: 'levitate', label: 'Полёт' },
];

const GLITCH_TARGETS: Array<{ id: GlitchTarget; label: string }> = [
  { id: 'character', label: 'Изображение' },
  { id: 'text', label: 'Текст' },
  { id: 'background', label: 'Фон' },
  { id: 'all', label: 'Всё вместе' },
];

const FAVORITES_KEY = 'steamcraft-bg-favorites-v1';

type BgFilterMode = 'all' | 'static' | 'animated' | 'fav';

export function StudioLeftPanel({
  activeTab,
  onTabChange,
  activeZone = 'primary',
  steamAvatar = null,
  steamAvatarFrame = null,
  onSelectSteamAvatar,
  onClearSteamAvatar,
  onSelectSteamAvatarFrame,
  onClearSteamAvatarFrame,
  onUploadCustomAvatar,
  customAvatarLayer = null,
  onUpdateCustomAvatar,
  onClearCustomAvatar,
  onResetCustomAvatar,
  background,
  bgTransform,
  bgLocked,
  isVideoPlaying,
  onToggleVideoPlay,
  onSelectDbBackground,
  onUploadBackgroundFile,
  onApplyBackgroundUrl,
  onClearBackground,
  onChangeBgTransform,
  onResetBgTransform,
  onOpenProfileImport,
  layers,
  onUploadImageLayer,
  onUploadImageLayers,
  onAddImageLayerUrl,
  onAddTextLayer,
  selectedLayer,
  onUpdateLayer,
  onAlignSelectedLayer,
  onResetSelectedImageSize,
  characterAnim,
  onChangeCharacterAnim,
  frameSettings,
  onChangeFrameSettings,
  onResetFrameSettings,
  effectSettings,
  onChangeEffectSettings,
  onResetEffectSettings,
  glitchSettings,
  onChangeGlitchSettings,
}: StudioLeftPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const [liveResults, setLiveResults] = useState<LiveSteamBackgroundResult[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [totalCount, setTotalCount] = useState<number | undefined>(undefined);
  const [liveLoading, setLiveLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [hasSearchedLive, setHasSearchedLive] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [bgFilter, setBgFilter] = useState<BgFilterMode>('all');
  const [favIds, setFavIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITES_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [brokenImgIds, setBrokenImgIds] = useState<Record<string, boolean>>({});

  const [imgUrlInput, setImgUrlInput] = useState('');
  const [newText, setNewText] = useState('STEAM');
  const [textFont, setTextFont] = useState(STUDIO_FONTS[0].value);
  const [textSize, setTextSize] = useState(60);
  const [textSpacing, setTextSpacing] = useState(0);
  const [textRotation, setTextRotation] = useState(0);
  const [textOpacity, setTextOpacity] = useState(100);
  const [textOrientation, setTextOrientation] = useState<'horizontal' | 'stacked' | 'vertical'>('horizontal');
  const [textColor, setTextColor] = useState('#ffffff');
  const [textAnimMode, setTextAnimMode] = useState<NonNullable<TextLayer['animMode']>>('none');
  const [textAnimIntensity, setTextAnimIntensity] = useState(100);
  const [textAnimSpeed, setTextAnimSpeed] = useState(1);
  const [showAllTextAnims, setShowAllTextAnims] = useState(false);
  const [glitchOpen, setGlitchOpen] = useState(false);
  const [openColorPicker, setOpenColorPicker] = useState<
    'charEffect' | 'contourPrimary' | 'contourSecondary' | null
  >(null);

  const bgFileRef = useRef<HTMLInputElement | null>(null);
  const imgFileRef = useRef<HTMLInputElement | null>(null);
  const bgScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const loadingMoreRef = useRef(false);
  const initialBrowseLoadedRef = useRef(false);
  const searchReqIdRef = useRef(0);

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(favIds));
    } catch {
      /* ignore */
    }
  }, [favIds]);

  const toggleFav = (id: string) => {
    setFavIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Determine active Character image & Text layer even if user clicked a different layer
  const selectedImg =
    selectedLayer?.type === 'image'
      ? (selectedLayer as ImageLayer)
      : ([...layers].reverse().find((l) => l.type === 'image') as ImageLayer | undefined) ?? null;

  const selectedText =
    selectedLayer?.type === 'text'
      ? (selectedLayer as TextLayer)
      : null;

  const mergeUniqueBackgrounds = (
    base: LiveSteamBackgroundResult[],
    extra: LiveSteamBackgroundResult[]
  ): LiveSteamBackgroundResult[] => {
    const seenIds = new Set<string>();
    const seenUrls = new Set<string>();
    const out: LiveSteamBackgroundResult[] = [];
    for (const item of [...base, ...extra]) {
      if (seenIds.has(item.id) || (item.fullUrl && seenUrls.has(item.fullUrl))) {
        continue;
      }
      seenIds.add(item.id);
      if (item.fullUrl) seenUrls.add(item.fullUrl);
      out.push(item);
    }
    return out;
  };

  // When user runs an explicit search query, show live search results first;
  // when browsing the full catalog, keep curated starter items visible immediately and append all Steam pages below them.
  const allCatalogBackgrounds: LiveSteamBackgroundResult[] = hasSearchedLive && activeSearchQuery
    ? liveResults
    : mergeUniqueBackgrounds(STEAM_BACKGROUNDS, liveResults);

  const filteredBackgrounds = allCatalogBackgrounds.filter((item) => {
    if (bgFilter === 'static' && item.type !== 'static') return false;
    if (bgFilter === 'animated' && item.type !== 'animated') return false;
    if (bgFilter === 'fav' && !favIds.includes(item.id)) return false;

    const q = activeSearchQuery.trim().toLowerCase();
    if (!q || /^https?:\/\//i.test(q) || /^\d{3,8}$/.test(q)) return true;
    // Live results from Steam API already match the active search query
    if (hasSearchedLive && activeSearchQuery && item.isLiveSteam) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.game.toLowerCase().includes(q) ||
      item.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  const selectedDbBackground =
    background.sourceType === 'db' && background.dbId
      ? allCatalogBackgrounds.find((b) => b.id === background.dbId) ?? null
      : null;

  const parsedSteamUrl = extractSteamPointsShopUrl(
    searchQuery.trim().startsWith('http')
      ? searchQuery.trim()
      : background.remoteUrl || (background.sourceType === 'url' ? background.url : '')
  );

  const steamBuyUrl =
    background.pointsShopUrl ||
    parsedSteamUrl.pointsShopUrl ||
    selectedDbBackground?.pointsShopUrl ||
    'https://store.steampowered.com/points/shop/c/backgrounds';

  const steamMarketUrl =
    background.marketUrl ||
    (selectedDbBackground && selectedDbBackground.marketable !== false
      ? selectedDbBackground.marketUrl
      : null);

  const currentGlitchLabel =
    GLITCH_MODES.find((m) => m.id === glitchSettings.mode)?.label ?? 'Выкл';

  const runLiveSteamSearch = async (queryOverride?: string, filterOverride?: BgFilterMode) => {
    const reqId = ++searchReqIdRef.current;
    const q = (queryOverride ?? searchQuery).trim();
    const effFilter = filterOverride ?? bgFilter;
    const apiFilter = effFilter === 'animated' ? 'animated' : effFilter === 'static' ? 'static' : 'all';
    setLiveLoading(true);
    setLiveError(null);
    setHasSearchedLive(true);
    setActiveSearchQuery(q);
    try {
      const result = await searchSteamBackgroundsLive(q, {
        filter: apiFilter,
        count: 30,
      });
      if (reqId !== searchReqIdRef.current) return;
      if (result.directMedia) {
        onApplyBackgroundUrl(result.directMedia.url, result.directMedia.isVideo);
        setSearchQuery('');
        setActiveSearchQuery('');
        return;
      }
      if (result.error) {
        setLiveError(result.error);
      } else if (result.items.length === 0) {
        setLiveError('В Steam не найдено фонов по этому запросу.');
      }
      setLiveResults(result.items);
      setNextCursor(result.nextCursor);
      setTotalCount(result.totalCount);
    } finally {
      if (reqId === searchReqIdRef.current) {
        setLiveLoading(false);
      }
    }
  };

  const loadMoreSteamBackgrounds = async () => {
    if (!nextCursor || loadingMoreRef.current || liveLoading) return;
    if (bgFilter === 'fav') return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const apiFilter = bgFilter === 'animated' ? 'animated' : bgFilter === 'static' ? 'static' : 'all';
      const result = await searchSteamBackgroundsLive(activeSearchQuery, {
        filter: apiFilter,
        count: 30,
        cursor: nextCursor,
      });
      if (result.items.length > 0) {
        setLiveResults((prev) => mergeUniqueBackgrounds(prev, result.items));
      }
      setNextCursor(result.nextCursor);
      if (typeof result.totalCount === 'number') {
        setTotalCount(result.totalCount);
      }
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  };

  // Automatically load first live page of all Steam profile backgrounds (~64,565 items)
  useEffect(() => {
    if (activeTab !== 'background' || initialBrowseLoadedRef.current) return;
    initialBrowseLoadedRef.current = true;
    const reqId = ++searchReqIdRef.current;
    setLiveLoading(true);
    searchSteamBackgroundsLive('', { filter: 'all', count: 30 })
      .then((result) => {
        if (reqId !== searchReqIdRef.current) return;
        if (result.items.length > 0) {
          setLiveResults((prev) => mergeUniqueBackgrounds(prev, result.items));
          setNextCursor(result.nextCursor);
          setTotalCount(result.totalCount);
        }
      })
      .finally(() => {
        if (reqId === searchReqIdRef.current) {
          setLiveLoading(false);
        }
      });
  }, [activeTab]);

  // Infinite scroll inside the background catalog panel
  useEffect(() => {
    if (activeTab !== 'background' || bgFilter === 'fav') return;
    const sentinel = loadMoreSentinelRef.current;
    const root = bgScrollContainerRef.current;
    if (!sentinel || !nextCursor) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadMoreSteamBackgrounds();
        }
      },
      { root: root ?? null, rootMargin: '220px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  });



  const handleAddImgUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = imgUrlInput.trim();
    if (!trimmed) return;
    onAddImageLayerUrl(trimmed);
    setImgUrlInput('');
  };

  const handleRandomFont = () => {
    const others = STUDIO_FONTS.filter(
      (f) => f.value !== (selectedText ? selectedText.fontFamily : textFont)
    );
    const next = others[Math.floor(Math.random() * others.length)] ?? STUDIO_FONTS[0];
    if (selectedText) {
      onUpdateLayer(selectedText.id, { fontFamily: next.value });
    } else {
      setTextFont(next.value);
    }
  };

  const tabs: Array<{ id: StudioToolTab; label: string; icon: typeof ImageIcon }> = [
    activeZone === 'avatar'
      ? { id: 'avatar', label: 'Аватар', icon: UserCircle2 }
      : { id: 'background', label: 'Фон', icon: ImageIcon },
    { id: 'character', label: 'Изображение', icon: UserSquare2 },
    { id: 'text', label: 'Текст', icon: Type },
    { id: 'frame', label: 'Рамка', icon: Frame },
    { id: 'effects', label: 'Эффекты', icon: Sparkles },
  ];

  const visibleTextAnims = showAllTextAnims
    ? TEXT_ANIMATIONS
    : TEXT_ANIMATIONS.slice(0, 9);

  return (
    <section
      aria-label="Инструменты редактора"
      className="flex flex-col rounded-2xl border border-white/[0.08] bg-[#141416] overflow-hidden"
    >
      {/* Header + 5 Icon Tabs matching reference */}
      <div className="p-4 pb-3 border-b border-white/[0.06] space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold tracking-tight text-white leading-tight">
            Конструктор витрин
          </h2>
          <Wand2 className="h-4 w-4 text-[#a1a1aa] shrink-0" aria-hidden="true" />
        </div>

        <div
          role="tablist"
          aria-label="Разделы конструктора"
          className={`grid gap-1 rounded-xl bg-[#0d0d0f] p-1 border border-white/[0.06] ${
            activeZone === 'avatar'
              ? 'grid-cols-[0.9fr_1.42fr_0.78fr_0.86fr_1.04fr]'
              : 'grid-cols-[0.75fr_1.48fr_0.82fr_0.88fr_1.07fr]'
          }`}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onTabChange(tab.id)}
                className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg py-2 px-1 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-white text-[#0d0d0f] shadow-sm'
                    : 'text-[#a1a1aa] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0 stroke-[1.9]" />
                <span className="text-[10px] font-semibold leading-tight tracking-tight whitespace-nowrap">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable active tab content */}
      <div
        ref={bgScrollContainerRef}
        className="p-4 space-y-4 overflow-y-auto max-h-[700px]"
      >
        {/* ================= 0. АВАТАР (только в зоне аватара) ================= */}
        {activeTab === 'avatar' && activeZone === 'avatar' && onSelectSteamAvatar && onClearSteamAvatar && (
          <SteamAvatarsSection
            selectedAvatar={steamAvatar}
            selectedAvatarFrame={steamAvatarFrame}
            onSelectAvatar={onSelectSteamAvatar}
            onClearAvatar={onClearSteamAvatar}
            onSelectAvatarFrame={onSelectSteamAvatarFrame}
            onClearAvatarFrame={onClearSteamAvatarFrame}
            onUploadCustomAvatar={onUploadCustomAvatar}
            customAvatarLayer={customAvatarLayer}
            onUpdateCustomAvatar={onUpdateCustomAvatar}
            onClearCustomAvatar={onClearCustomAvatar}
            onResetCustomAvatar={onResetCustomAvatar}
          />
        )}

        {/* ================= 1. ФОН ================= */}
        {activeTab === 'background' && (
          <div className="space-y-3.5">
            <h3 className="text-sm font-semibold text-white">Настройка фона</h3>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runLiveSteamSearch();
              }}
              className="flex gap-1.5"
            >
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#71717a]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Название, AppID или ссылка Steam..."
                  className="w-full rounded-xl border border-white/[0.08] bg-[#1c1c1f] pl-8 pr-2.5 py-2.5 text-xs text-white placeholder-[#71717a] focus:border-white/30 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={liveLoading}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-[#0d0d0f] hover:bg-neutral-200 disabled:opacity-60 cursor-pointer"
                title="Искать в публичном каталоге Steam"
              >
                {liveLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <span>Найти</span>
                )}
              </button>
            </form>

            {liveError && (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-snug text-amber-200">
                {liveError}
              </p>
            )}

            {hasSearchedLive && activeSearchQuery && (
              <div className="flex items-center justify-between text-[11px] text-[#a1a1aa] px-0.5">
                <span>
                  Поиск «{activeSearchQuery}»: {liveResults.length}
                  {typeof totalCount === 'number' && totalCount > liveResults.length
                    ? ` из ${totalCount.toLocaleString('ru-RU')}`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveSearchQuery('');
                    setHasSearchedLive(false);
                    setLiveError(null);
                    void runLiveSteamSearch('');
                  }}
                  className="text-white/80 hover:text-white cursor-pointer"
                >
                  Сбросить
                </button>
              </div>
            )}

            {/^https?:\/\//i.test(searchQuery.trim()) &&
              /\.(jpe?g|png|webp|gif|webm|mp4|ogg)(\?|#|$)/i.test(searchQuery.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    const url = searchQuery.trim();
                    onApplyBackgroundUrl(url, /\.(webm|mp4|ogg)(\?|#|$)/i.test(url));
                    setSearchQuery('');
                  }}
                  className="w-full rounded-xl bg-white py-2 text-xs font-semibold text-[#0d0d0f] hover:bg-neutral-200 cursor-pointer"
                >
                  Применить прямую ссылку на фон
                </button>
              )}

            <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#1c1c1f] px-3 py-2">
              <span className="text-xs text-[#a1a1aa] truncate">
                Выбран фон:{' '}
                <span className="font-medium text-white">{background.name}</span>
              </span>
              {background.url && (
                <button
                  type="button"
                  title="Убрать фон"
                  onClick={onClearBackground}
                  className="text-[#71717a] hover:text-[#f43f5e] shrink-0 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowFilters((s) => !s)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 px-2 text-xs font-medium transition-colors cursor-pointer ${
                  showFilters || bgFilter !== 'all'
                    ? 'border-white/30 bg-white text-[#0d0d0f]'
                    : 'border-white/[0.08] bg-[#1c1c1f] text-[#e4e4e7] hover:bg-[#26262a]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span>Фильтры</span>
              </button>

              <a
                href={steamBuyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#1c1c1f] py-2 px-2 text-xs font-medium text-[#e4e4e7] hover:bg-[#26262a] hover:text-white transition-colors truncate"
                title="Открыть раздел фонов профиля в Магазине очков Steam (/cluster/5)"
              >
                <span className="truncate">За очки Steam</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            </div>

            {steamMarketUrl && (
              <a
                href={steamMarketUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#66c0f4]/30 bg-[#66c0f4]/10 py-2 px-3 text-xs font-medium text-[#9bd6f8] hover:bg-[#66c0f4]/20 hover:text-white transition-colors"
                title="Найти этот фон на Торговой площадке Steam"
              >
                <span>Торговая площадка Steam</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            )}

            {showFilters && (
              <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#0d0d0f] p-1 border border-white/[0.06]">
                {[
                  { id: 'all', label: 'Все' },
                  { id: 'static', label: 'Статика' },
                  { id: 'animated', label: 'Видео' },
                  { id: 'fav', label: '★' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      const next = f.id as BgFilterMode;
                      setBgFilter(next);
                      if (next !== 'fav' && (next === 'animated' || next === 'static')) {
                        void runLiveSteamSearch(activeSearchQuery, next);
                      }
                    }}
                    className={`rounded-lg py-1.5 text-[11px] font-medium cursor-pointer ${
                      bgFilter === f.id
                        ? 'bg-white text-[#0d0d0f]'
                        : 'text-[#a1a1aa] hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}

            <input
              ref={bgFileRef}
              type="file"
              accept="image/*,video/mp4,video/webm"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadBackgroundFile(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => bgFileRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.16] bg-[#1c1c1f] px-3 py-2.5 text-xs font-medium text-[#e4e4e7] hover:border-white/40 hover:text-white transition-colors cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span>Загрузить свой фон (PNG / MP4 / WebM)</span>
            </button>

            {onOpenProfileImport && (
              <button
                type="button"
                onClick={onOpenProfileImport}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#66c0f4]/35 bg-[#66c0f4]/10 px-3 py-2.5 text-xs font-medium text-[#d7eefc] hover:bg-[#66c0f4]/20 hover:text-white transition-colors cursor-pointer"
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#66c0f4]" />
                <span>Импорт из профиля Steam</span>
              </button>
            )}

            <p className="rounded-lg border border-white/[0.06] bg-[#0d0d0f]/70 px-2.5 py-2 text-[11px] leading-snug text-[#9aa5b4]">
              Свой фон нельзя загрузить в Steam как фон профиля — он нужен, чтобы нарезать общий фон вместе со слоями и витринами (или примерить макет).
            </p>

            {background.isVideo && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#1c1c1f] px-3 py-2">
                <span className="text-xs text-[#e4e4e7] truncate">
                  Видео: {background.name}
                </span>
                <button
                  type="button"
                  onClick={onToggleVideoPlay}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0d0d0f] cursor-pointer shrink-0"
                >
                  {isVideoPlaying ? (
                    <>
                      <Pause className="h-3.5 w-3.5 stroke-[2.25] fill-current" /> Пауза
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 stroke-[2.25] fill-current" /> Старт
                    </>
                  )}
                </button>
              </div>
            )}

            {/* 2-column thumbnail grid matching reference */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              {filteredBackgrounds.map((item) => {
                const isSelected =
                  background.sourceType === 'db' && background.dbId === item.id;
                const isFav = favIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    onClick={() => onSelectDbBackground(item)}
                    className={`group relative overflow-hidden rounded-xl border bg-[#1c1c1f] text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-white ring-1 ring-white'
                        : 'border-white/[0.07] hover:border-white/25'
                    }`}
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#0d0d0f]">
                      {brokenImgIds[item.id] ? (
                        <div className="flex h-full w-full items-center justify-center bg-[#141418] text-[#71717a]">
                          <ImageIcon className="h-5 w-5" />
                        </div>
                      ) : (
                        <img
                          src={item.previewUrl || item.imageUrl}
                          alt={item.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenImgIds((prev) =>
                              prev[item.id] ? prev : { ...prev, [item.id]: true }
                            )
                          }
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
                        />
                      )}
                      <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                        {item.type === 'animated' ? (
                          <>
                            <Play className="h-2.5 w-2.5 fill-white" />
                            <span>Видео</span>
                          </>
                        ) : (
                          <ImageIcon className="h-2.5 w-2.5" />
                        )}
                      </span>
                      <button
                        type="button"
                        aria-label={isFav ? 'Убрать из избранного' : 'В избранное'}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFav(item.id);
                        }}
                        className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-md bg-black/65 text-white hover:bg-black/85 cursor-pointer"
                      >
                        <Star
                          className={`h-2.5 w-2.5 ${
                            isFav ? 'fill-amber-400 text-amber-400' : 'text-white/80'
                          }`}
                        />
                      </button>
                      {item.pricePoints > 0 && (
                        <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-medium tabular-nums text-[#66c0f4]">
                          {item.pricePoints} очк.
                        </span>
                      )}
                    </div>
                    <div className="p-2 space-y-0.5">
                      <p className="text-[11px] font-semibold text-white truncate">
                        {item.name}
                      </p>
                      <p className="text-[10px] text-[#71717a] truncate">
                        {item.game}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredBackgrounds.length === 0 && !liveLoading && (
              <p className="rounded-xl border border-dashed border-white/[0.08] py-6 text-center text-xs text-[#71717a]">
                Ничего не найдено по текущему фильтру.
              </p>
            )}

            {/* Infinite scroll sentinel & catalog counter */}
            {bgFilter !== 'fav' && (
              <div ref={loadMoreSentinelRef} className="space-y-2 pt-1 text-center">
                {(liveLoading || loadingMore) && (
                  <div className="inline-flex items-center gap-2 text-[11px] text-[#a1a1aa]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Загрузка фонов из Steam...</span>
                  </div>
                )}
                {!liveLoading && !loadingMore && nextCursor && (
                  <button
                    type="button"
                    onClick={() => void loadMoreSteamBackgrounds()}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#1c1c1f] py-2 text-[11px] font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white cursor-pointer"
                  >
                    Загрузить ещё фоны Steam
                  </button>
                )}
                <p className="text-[10px] font-mono tabular-nums text-[#71717a]">
                  Показано {filteredBackgrounds.length.toLocaleString('ru-RU')}
                  {typeof totalCount === 'number' && totalCount > 0
                    ? ` из ${totalCount.toLocaleString('ru-RU')}`
                    : ' фонов Steam'}
                </p>
              </div>
            )}

            {/* Background Transform */}
            {(() => {
              const isSteamBg = background.sourceType !== 'file' && Boolean(background.url);
              const isTransformed =
                Math.abs(bgTransform.zoom - 1) > 0.001 ||
                Math.abs(bgTransform.x) > 0.5 ||
                Math.abs(bgTransform.y) > 0.5;
              const showSteamZoomWarning = isSteamBg && isTransformed;
              return (
                <div
                  className={`rounded-xl border p-3.5 space-y-3 ${
                    showSteamZoomWarning
                      ? 'border-amber-500/45 bg-amber-500/[0.07]'
                      : 'border-white/[0.06] bg-[#1c1c1f]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      Масштаб фона
                    </span>
                    <button
                      type="button"
                      onClick={onResetBgTransform}
                      title="Сбросить масштаб и сдвиг фона"
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        showSteamZoomWarning
                          ? 'bg-amber-400 text-[#0d0d0f] font-semibold hover:bg-amber-300'
                          : 'text-[#a1a1aa] hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      <RotateCcw className="h-3.5 w-3.5 stroke-[2.2]" />
                      {showSteamZoomWarning && <span>Вернуть 100%</span>}
                    </button>
                  </div>
                  <PercentSlider
                    label="Zoom"
                    min={50}
                    max={250}
                    step={5}
                    value={Math.round(bgTransform.zoom * 100)}
                    onChange={(pct) => onChangeBgTransform({ zoom: pct / 100 })}
                  />
                  {showSteamZoomWarning && (
                    <p className="text-[11px] leading-snug text-amber-200">
                      Для фона Steam масштаб и сдвиг могут сместить совпадение витрин в реальном профиле — рекомендуется оставить 100%.
                    </p>
                  )}
                  <p className="text-[11px] text-[#71717a]">
                    {bgLocked
                      ? 'Фон закреплён — снимите замок в «Слои», чтобы двигать мышкой.'
                      : 'Перетаскивайте фон прямо на холсте.'}
                  </p>
                </div>
              );
            })()}
          </div>
        )}

        {/* ================= 2. ИЗОБРАЖЕНИЕ ================= */}
        {activeTab === 'character' && (
          <div className="space-y-3.5">
            <h3 className="text-sm font-semibold text-white">Настройка изображения</h3>

            {/* Dashed upload box matching reference */}
            <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1f] p-3.5 space-y-2.5">
              <span className="block text-xs font-medium text-[#e4e4e7]">
                Загрузить изображение
              </span>
              <input
                ref={imgFileRef}
                type="file"
                accept="image/*,.gif"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = e.target.files;
                  if (files && files.length > 0) {
                    if (onUploadImageLayers && files.length > 1) {
                      onUploadImageLayers(files);
                    } else {
                      onUploadImageLayer(files[0]);
                    }
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => imgFileRef.current?.click()}
                className="flex w-full items-center gap-2.5 rounded-xl border border-dashed border-white/[0.2] bg-[#111113] px-3 py-3 text-left hover:border-white/40 transition-colors cursor-pointer"
              >
                <Paperclip className="h-4 w-4 text-[#a1a1aa] shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] text-[#71717a]">
                    {selectedImg
                      ? selectedImg.isAnimatedGif
                        ? 'GIF-анимация загружена:'
                        : 'Загружено:'
                      : 'Выберите PNG / JPG / WebP / GIF'}
                  </p>
                  <p className="text-xs font-medium text-white truncate">
                    {selectedImg ? selectedImg.name : 'Добавить изображение или GIF'}
                  </p>
                </div>
              </button>

              <form onSubmit={handleAddImgUrl} className="flex gap-1.5">
                <input
                  type="url"
                  value={imgUrlInput}
                  onChange={(e) => setImgUrlInput(e.target.value)}
                  placeholder="Или вставьте URL картинки..."
                  className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#111113] px-2.5 py-1.5 text-[11px] text-white placeholder-[#71717a] focus:border-white/30 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#27272a] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#3f3f46] cursor-pointer"
                >
                  Ок
                </button>
              </form>
            </div>

            {/* Card: Трансформация */}
            <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1f] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">Трансформация</span>
                <div className="flex items-center gap-2">
                  {selectedImg && (
                    <span className="font-mono text-[10px] tabular-nums text-[#71717a]">
                      {Math.round(selectedImg.width * Math.abs(selectedImg.scaleX || 1))}×
                      {Math.round(selectedImg.height * Math.abs(selectedImg.scaleY || 1))} px
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={!selectedImg}
                    onClick={onResetSelectedImageSize}
                    title="Сбросить масштаб и поворот"
                    className="text-[#a1a1aa] hover:text-white disabled:opacity-30 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {(() => {
                const absX = selectedImg ? Math.max(0.05, Math.abs(selectedImg.scaleX || 1)) : 1;
                const absY = selectedImg ? Math.max(0.05, Math.abs(selectedImg.scaleY || 1)) : 1;
                const avgScale = (absX + absY) / 2;
                const maxScale = Math.max(4, Math.ceil(Math.max(absX, absY) * 2) / 2);
                const maxRot = selectedImg ? Math.max(180, Math.abs(selectedImg.rotation)) : 180;
                const normRot = selectedImg
                  ? ((((Math.round(selectedImg.rotation) % 360) + 540) % 360) - 180)
                  : 0;
                return (
                  <>
                    <PercentSlider
                      label="Масштаб"
                      min={0.05}
                      max={maxScale}
                      step={0.01}
                      value={Number(avgScale.toFixed(2))}
                      formatValue={(v) => `${v.toFixed(2).replace('.', ',')}x`}
                      onChange={(v) => {
                        if (!selectedImg) return;
                        const prevAvg = Math.max(0.05, (absX + absY) / 2);
                        const ratio = v / prevAvg;
                        onUpdateLayer(selectedImg.id, {
                          scaleX: Number(Math.max(0.05, absX * ratio).toFixed(4)),
                          scaleY: Number(Math.max(0.05, absY * ratio).toFixed(4)),
                        });
                      }}
                    />

                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="block text-[10px] font-medium uppercase tracking-wider text-[#71717a]">
                          Ширина (X)
                        </span>
                        <input
                          type="number"
                          min={0.05}
                          max={20}
                          step={0.05}
                          disabled={!selectedImg}
                          value={Number(absX.toFixed(2))}
                          onChange={(e) => {
                            if (!selectedImg) return;
                            const next = Number(e.target.value);
                            if (!Number.isFinite(next) || next < 0.05) return;
                            onUpdateLayer(selectedImg.id, {
                              scaleX: Number(Math.min(20, next).toFixed(4)),
                            });
                          }}
                          className="w-full rounded-lg border border-white/[0.08] bg-[#111113] px-2.5 py-1.5 font-mono text-[11px] tabular-nums text-white outline-none focus:border-[#66c0f4] disabled:opacity-35"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[10px] font-medium uppercase tracking-wider text-[#71717a]">
                          Высота (Y)
                        </span>
                        <input
                          type="number"
                          min={0.05}
                          max={20}
                          step={0.05}
                          disabled={!selectedImg}
                          value={Number(absY.toFixed(2))}
                          onChange={(e) => {
                            if (!selectedImg) return;
                            const next = Number(e.target.value);
                            if (!Number.isFinite(next) || next < 0.05) return;
                            onUpdateLayer(selectedImg.id, {
                              scaleY: Number(Math.min(20, next).toFixed(4)),
                            });
                          }}
                          className="w-full rounded-lg border border-white/[0.08] bg-[#111113] px-2.5 py-1.5 font-mono text-[11px] tabular-nums text-white outline-none focus:border-[#66c0f4] disabled:opacity-35"
                        />
                      </label>
                    </div>

                    <PercentSlider
                      label="Поворот"
                      min={-Math.max(180, Math.min(360, maxRot))}
                      max={Math.max(180, Math.min(360, maxRot))}
                      step={1}
                      value={normRot}
                      suffix="°"
                      onChange={(rotation) => {
                        if (!selectedImg) return;
                        onUpdateLayer(selectedImg.id, { rotation });
                      }}
                    />
                  </>
                );
              })()}

              <div className="space-y-1.5 pt-0.5">
                <span className="block text-[10px] font-medium uppercase tracking-wider text-[#71717a]">
                  Выравнивание
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={!selectedImg}
                    onClick={() => onAlignSelectedLayer('left')}
                    className="flex flex-col items-center gap-0.5 rounded-lg border border-white/[0.07] bg-[#111113] py-1.5 text-[10px] font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <AlignStartVertical className="h-3.5 w-3.5" />
                    <span>Слева</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedImg}
                    onClick={() => onAlignSelectedLayer('center-h')}
                    className="flex flex-col items-center gap-0.5 rounded-lg border border-white/[0.07] bg-[#111113] py-1.5 text-[10px] font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <AlignCenterVertical className="h-3.5 w-3.5" />
                    <span>Центр X</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedImg}
                    onClick={() => onAlignSelectedLayer('right')}
                    className="flex flex-col items-center gap-0.5 rounded-lg border border-white/[0.07] bg-[#111113] py-1.5 text-[10px] font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <AlignEndVertical className="h-3.5 w-3.5" />
                    <span>Справа</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedImg}
                    onClick={() => onAlignSelectedLayer('top')}
                    className="flex flex-col items-center gap-0.5 rounded-lg border border-white/[0.07] bg-[#111113] py-1.5 text-[10px] font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <AlignStartHorizontal className="h-3.5 w-3.5" />
                    <span>Сверху</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedImg}
                    onClick={() => onAlignSelectedLayer('center-v')}
                    className="flex flex-col items-center gap-0.5 rounded-lg border border-white/[0.07] bg-[#111113] py-1.5 text-[10px] font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <AlignCenterHorizontal className="h-3.5 w-3.5" />
                    <span>Центр Y</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedImg}
                    onClick={() => onAlignSelectedLayer('bottom')}
                    className="flex flex-col items-center gap-0.5 rounded-lg border border-white/[0.07] bg-[#111113] py-1.5 text-[10px] font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <AlignEndHorizontal className="h-3.5 w-3.5" />
                    <span>Снизу</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={!selectedImg}
                    onClick={() => onAlignSelectedLayer('center')}
                    className="flex flex-col items-center gap-0.5 rounded-lg border border-white/[0.07] bg-[#111113] py-1.5 text-[10px] font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <AlignCenterVertical className="h-3.5 w-3.5" />
                    <span>По центру</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedImg}
                    onClick={() => onAlignSelectedLayer('fit-height')}
                    className="flex flex-col items-center gap-0.5 rounded-lg border border-white/[0.07] bg-[#111113] py-1.5 text-[10px] font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <Maximize className="h-3.5 w-3.5" />
                    <span>По высоте</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedImg}
                    onClick={() => onAlignSelectedLayer('bottom')}
                    className="flex flex-col items-center gap-0.5 rounded-lg border border-white/[0.07] bg-[#111113] py-1.5 text-[10px] font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <AlignEndHorizontal className="h-3.5 w-3.5" />
                    <span>К низу</span>
                  </button>
                </div>
              </div>

              {selectedImg && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateLayer(selectedImg.id, { flipX: !selectedImg.flipX })
                  }
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#111113] py-1.5 text-[11px] font-medium text-[#e4e4e7] hover:border-white/25 cursor-pointer"
                >
                  <FlipHorizontal className="h-3.5 w-3.5" />
                  <span>Отразить по горизонтали</span>
                </button>
              )}

              {/* Non-destructive Crop controls */}
              {selectedImg && (() => {
                const cx = selectedImg.cropX ?? 0;
                const cy = selectedImg.cropY ?? 0;
                const cw = selectedImg.cropW ?? 1;
                const ch = selectedImg.cropH ?? 1;
                const hasCrop = cx > 0.001 || cy > 0.001 || cw < 0.999 || ch < 0.999;
                return (
                  <div className="border-t border-white/[0.06] pt-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#e4e4e7]">
                        Обрезка (Crop)
                      </span>
                      <button
                        type="button"
                        disabled={!hasCrop}
                        onClick={() =>
                          onUpdateLayer(selectedImg.id, {
                            cropX: 0,
                            cropY: 0,
                            cropW: 1,
                            cropH: 1,
                          })
                        }
                        className="inline-flex items-center gap-1 text-[10px] text-[#a1a1aa] hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3 stroke-[2.2]" />
                        <span>Сброс</span>
                      </button>
                    </div>
                    <PercentSlider
                      label="Сдвиг X"
                      min={0}
                      max={80}
                      step={1}
                      value={Math.round(cx * 100)}
                      onChange={(pct) => {
                        const nextX = pct / 100;
                        const maxW = Math.max(0.1, 1 - nextX);
                        onUpdateLayer(selectedImg.id, {
                          cropX: nextX,
                          cropW: Math.min(cw, maxW),
                        });
                      }}
                    />
                    <PercentSlider
                      label="Сдвиг Y"
                      min={0}
                      max={80}
                      step={1}
                      value={Math.round(cy * 100)}
                      onChange={(pct) => {
                        const nextY = pct / 100;
                        const maxH = Math.max(0.1, 1 - nextY);
                        onUpdateLayer(selectedImg.id, {
                          cropY: nextY,
                          cropH: Math.min(ch, maxH),
                        });
                      }}
                    />
                    <PercentSlider
                      label="Ширина"
                      min={10}
                      max={100}
                      step={1}
                      value={Math.round(cw * 100)}
                      onChange={(pct) => {
                        const nextW = Math.min(pct / 100, Math.max(0.1, 1 - cx));
                        onUpdateLayer(selectedImg.id, { cropW: nextW });
                      }}
                    />
                    <PercentSlider
                      label="Высота"
                      min={10}
                      max={100}
                      step={1}
                      value={Math.round(ch * 100)}
                      onChange={(pct) => {
                        const nextH = Math.min(pct / 100, Math.max(0.1, 1 - cy));
                        onUpdateLayer(selectedImg.id, { cropH: nextH });
                      }}
                    />
                  </div>
                );
              })()}
            </div>

            {/* Card: Анимация (Нет | Дыхание | Волна | Полёт) */}
            <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1f] p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Анимация</span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeCharacterAnim({ mode: 'none', speed: 1, amplitude: 1 })
                  }
                  className="text-[#a1a1aa] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#0d0d0f] p-1 border border-white/[0.05]">
                {CHAR_ANIM_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeCharacterAnim({ mode: opt.id })}
                    className={`rounded-lg py-1.5 text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      characterAnim.mode === opt.id
                        ? 'bg-white text-[#0d0d0f]'
                        : 'text-[#a1a1aa] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <PercentSlider
                label="Сила анимации"
                min={10}
                max={200}
                step={5}
                value={Math.round(characterAnim.amplitude * 100)}
                onChange={(pct) => onChangeCharacterAnim({ amplitude: pct / 100 })}
              />
            </div>

            {/* Card: Эффекты изображения */}
            <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1f] p-3.5 space-y-3">
              <span className="block text-xs font-semibold text-white">
                Эффекты изображения
              </span>

              <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0d0d0f] p-1 border border-white/[0.05]">
                {CHARACTER_EFFECTS.map((fx) => {
                  const active = (selectedImg?.charEffect ?? 'none') === fx.id;
                  return (
                    <button
                      key={fx.id}
                      type="button"
                      disabled={!selectedImg}
                      onClick={() =>
                        selectedImg &&
                        onUpdateLayer(selectedImg.id, { charEffect: fx.id })
                      }
                      className={`rounded-lg py-1.5 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                        active
                          ? 'bg-white text-[#0d0d0f] font-semibold'
                          : 'text-[#a1a1aa] hover:text-white'
                      }`}
                    >
                      {fx.label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <span className="block text-[11px] text-[#a1a1aa]">Цвет</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!selectedImg}
                    onClick={() =>
                      selectedImg &&
                      onUpdateLayer(selectedImg.id, { charEffectColor: 'auto' })
                    }
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium cursor-pointer disabled:opacity-40 ${
                      (selectedImg?.charEffectColor ?? 'auto') === 'auto'
                        ? 'border-white bg-white text-[#0d0d0f]'
                        : 'border-white/[0.15] text-[#a1a1aa] hover:text-white'
                    }`}
                  >
                    Авто
                  </button>
                  {CHARACTER_EFFECT_SWATCHES.map((hex) => {
                    const isActive = selectedImg?.charEffectColor === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        disabled={!selectedImg}
                        aria-label={`Цвет эффекта ${hex}`}
                        onClick={() =>
                          selectedImg &&
                          onUpdateLayer(selectedImg.id, { charEffectColor: hex })
                        }
                        className={`h-5 w-5 rounded-full cursor-pointer disabled:opacity-40 ${
                          isActive ? 'ring-2 ring-white ring-offset-1 ring-offset-[#1c1c1f]' : 'border border-white/15'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                  <button
                    type="button"
                    disabled={!selectedImg}
                    title="Свой цвет"
                    aria-label="Свой цвет эффекта"
                    onClick={() =>
                      setOpenColorPicker((cur) => (cur === 'charEffect' ? null : 'charEffect'))
                    }
                    className={`h-5 w-5 rounded-full overflow-hidden border cursor-pointer disabled:opacity-40 ${
                      openColorPicker === 'charEffect'
                        ? 'border-white ring-2 ring-white ring-offset-1 ring-offset-[#1c1c1f]'
                        : 'border-white/20'
                    }`}
                    style={{
                      background:
                        'conic-gradient(#ef4444, #f59e0b, #22c55e, #06b6d4, #3b82f6, #a855f7, #ec4899, #ef4444)',
                    }}
                  />
                </div>
                {openColorPicker === 'charEffect' && selectedImg && (
                  <InlineColorPicker
                    value={
                      selectedImg.charEffectColor && selectedImg.charEffectColor !== 'auto'
                        ? selectedImg.charEffectColor
                        : '#66c0f4'
                    }
                    onChange={(hex) =>
                      onUpdateLayer(selectedImg.id, { charEffectColor: hex })
                    }
                    onClose={() => setOpenColorPicker(null)}
                  />
                )}
              </div>

              <PercentSlider
                label="Сила"
                min={0}
                max={100}
                value={selectedImg?.charEffectStrength ?? 100}
                onChange={(v) =>
                  selectedImg &&
                  onUpdateLayer(selectedImg.id, { charEffectStrength: v })
                }
              />
            </div>

            {/* Toggle: Вписать в фон */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#1c1c1f] px-3.5 py-2.5">
              <div className="min-w-0">
                <span className="block text-xs font-medium text-white">Вписать в фон</span>
                <span className="block text-[10px] text-[#71717a] leading-snug">
                  Смягчает контраст, яркость и насыщенность под фон
                </span>
              </div>
              <button
                type="button"
                role="switch"
                disabled={!selectedImg}
                aria-checked={Boolean(selectedImg?.fitToBg)}
                title="Слегка приглушает контраст, яркость и насыщенность слоя, чтобы он мягче сливался с тёмным фоном Steam"
                onClick={() =>
                  selectedImg &&
                  onUpdateLayer(selectedImg.id, { fitToBg: !selectedImg.fitToBg })
                }
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer disabled:opacity-40 ${
                  selectedImg?.fitToBg ? 'bg-white' : 'bg-[#3f3f46]'
                }`}
              >
                <span
                  className={`absolute left-0 top-0.5 h-4 w-4 rounded-full transition-transform ${
                    selectedImg?.fitToBg
                      ? 'translate-x-[18px] bg-[#0d0d0f]'
                      : 'translate-x-0.5 bg-white'
                  }`}
                />
              </button>
            </div>

            {/* Card: Коррекция (Яркость, Контраст, Тон, Насыщенность) */}
            <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1f] p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Коррекция</span>
                <button
                  type="button"
                  disabled={!selectedImg}
                  onClick={() =>
                    selectedImg &&
                    onUpdateLayer(selectedImg.id, {
                      brightness: 1,
                      contrast: 1,
                      hue: 0,
                      saturation: 1,
                    })
                  }
                  className="text-[#a1a1aa] hover:text-white disabled:opacity-30 cursor-pointer"
                  title="Сбросить цветокоррекцию"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
              <PercentSlider
                label="Яркость"
                min={0.2}
                max={2}
                step={0.05}
                value={selectedImg?.brightness ?? 1}
                formatValue={(v) => `${v.toFixed(2).replace('.', ',')}x`}
                onChange={(v) =>
                  selectedImg && onUpdateLayer(selectedImg.id, { brightness: v })
                }
              />
              <PercentSlider
                label="Контраст"
                min={0.5}
                max={2}
                step={0.05}
                value={selectedImg?.contrast ?? 1}
                formatValue={(v) => `${v.toFixed(2).replace('.', ',')}x`}
                onChange={(v) =>
                  selectedImg && onUpdateLayer(selectedImg.id, { contrast: v })
                }
              />
              <PercentSlider
                label="Тон"
                min={-180}
                max={180}
                step={5}
                value={selectedImg?.hue ?? 0}
                suffix="°"
                onChange={(v) =>
                  selectedImg && onUpdateLayer(selectedImg.id, { hue: v })
                }
              />
              <PercentSlider
                label="Насыщенность"
                min={0}
                max={2}
                step={0.05}
                value={selectedImg?.saturation ?? 1}
                formatValue={(v) => `${v.toFixed(2).replace('.', ',')}x`}
                onChange={(v) =>
                  selectedImg && onUpdateLayer(selectedImg.id, { saturation: v })
                }
              />
            </div>

            {/* Card: Обводка и анимация контура (из Нарезки медиа) */}
            {(() => {
              const contour: ContourEffectSettings =
                selectedImg?.contourEffect ?? DEFAULT_CONTOUR_SETTINGS;
              const patchContour = (patch: Partial<ContourEffectSettings>) => {
                if (!selectedImg) return;
                onUpdateLayer(selectedImg.id, {
                  contourEffect: {
                    ...DEFAULT_CONTOUR_SETTINGS,
                    ...selectedImg.contourEffect,
                    ...patch,
                  },
                });
              };
              const usesSecondaryColor =
                contour.mode === 'neon-wave' ||
                contour.mode === 'chrome-edge' ||
                contour.mode === 'soft-glow';

              return (
                <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1f] p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">
                      Обводка и анимация контура
                    </span>
                    <button
                      type="button"
                      disabled={!selectedImg || contour.mode === 'none'}
                      onClick={() => patchContour(DEFAULT_CONTOUR_SETTINGS)}
                      className="text-[#a1a1aa] hover:text-white disabled:opacity-30 cursor-pointer"
                      title="Сбросить обводку"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0d0d0f] p-1 border border-white/[0.05]">
                    {CONTOUR_EFFECT_OPTIONS.map((opt) => {
                      const active = contour.mode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={!selectedImg}
                          title={opt.desc}
                          onClick={() => patchContour({ mode: opt.id })}
                          className={`rounded-lg py-1.5 px-2 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                            active
                              ? 'bg-white text-[#0d0d0f] font-semibold'
                              : 'text-[#a1a1aa] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  {contour.mode !== 'none' && (
                    <>
                      <div className="space-y-1.5">
                        <span className="block text-[11px] text-[#a1a1aa]">
                          Основной цвет
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {CONTOUR_SWATCHES.map((hex) => {
                            const isActive =
                              contour.color.toLowerCase() === hex.toLowerCase();
                            return (
                              <button
                                key={hex}
                                type="button"
                                disabled={!selectedImg}
                                aria-label={`Цвет контура ${hex}`}
                                onClick={() => patchContour({ color: hex })}
                                className={`h-5 w-5 rounded-full cursor-pointer disabled:opacity-40 ${
                                  isActive
                                    ? 'ring-2 ring-white ring-offset-1 ring-offset-[#1c1c1f]'
                                    : 'border border-white/15'
                                }`}
                                style={{ backgroundColor: hex }}
                              />
                            );
                          })}
                          <button
                            type="button"
                            disabled={!selectedImg}
                            title="Свой цвет"
                            aria-label="Свой цвет контура"
                            onClick={() =>
                              setOpenColorPicker((cur) =>
                                cur === 'contourPrimary' ? null : 'contourPrimary'
                              )
                            }
                            className={`h-5 w-5 rounded-full overflow-hidden border cursor-pointer disabled:opacity-40 ${
                              openColorPicker === 'contourPrimary'
                                ? 'border-white ring-2 ring-white ring-offset-1 ring-offset-[#1c1c1f]'
                                : 'border-white/20'
                            }`}
                            style={{
                              background:
                                'conic-gradient(#ef4444, #f59e0b, #22c55e, #06b6d4, #3b82f6, #a855f7, #ec4899, #ef4444)',
                            }}
                          />
                        </div>
                        {openColorPicker === 'contourPrimary' && selectedImg && (
                          <InlineColorPicker
                            value={contour.color}
                            onChange={(hex) => patchContour({ color: hex })}
                            onClose={() => setOpenColorPicker(null)}
                          />
                        )}
                      </div>

                      {usesSecondaryColor && (
                        <div className="space-y-1.5">
                          <span className="block text-[11px] text-[#a1a1aa]">
                            Второй цвет
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {CONTOUR_SWATCHES.map((hex) => {
                              const isActive =
                                contour.secondaryColor.toLowerCase() ===
                                hex.toLowerCase();
                              return (
                                <button
                                  key={hex}
                                  type="button"
                                  disabled={!selectedImg}
                                  aria-label={`Второй цвет контура ${hex}`}
                                  onClick={() =>
                                    patchContour({ secondaryColor: hex })
                                  }
                                  className={`h-5 w-5 rounded-full cursor-pointer disabled:opacity-40 ${
                                    isActive
                                      ? 'ring-2 ring-white ring-offset-1 ring-offset-[#1c1c1f]'
                                      : 'border border-white/15'
                                  }`}
                                  style={{ backgroundColor: hex }}
                                />
                              );
                            })}
                            <button
                              type="button"
                              disabled={!selectedImg}
                              title="Свой второй цвет"
                              aria-label="Свой второй цвет контура"
                              onClick={() =>
                                setOpenColorPicker((cur) =>
                                  cur === 'contourSecondary' ? null : 'contourSecondary'
                                )
                              }
                              className={`h-5 w-5 rounded-full overflow-hidden border cursor-pointer disabled:opacity-40 ${
                                openColorPicker === 'contourSecondary'
                                  ? 'border-white ring-2 ring-white ring-offset-1 ring-offset-[#1c1c1f]'
                                  : 'border-white/20'
                              }`}
                              style={{
                                background:
                                  'conic-gradient(#ef4444, #f59e0b, #22c55e, #06b6d4, #3b82f6, #a855f7, #ec4899, #ef4444)',
                              }}
                            />
                          </div>
                          {openColorPicker === 'contourSecondary' && selectedImg && (
                            <InlineColorPicker
                              value={contour.secondaryColor}
                              onChange={(hex) => patchContour({ secondaryColor: hex })}
                              onClose={() => setOpenColorPicker(null)}
                            />
                          )}
                        </div>
                      )}

                      <PercentSlider
                        label="Толщина"
                        min={1}
                        max={14}
                        step={1}
                        value={contour.width}
                        suffix=" px"
                        onChange={(v) => patchContour({ width: v })}
                      />
                      <PercentSlider
                        label="Интенсивность"
                        min={10}
                        max={100}
                        step={5}
                        value={contour.intensity}
                        onChange={(v) => patchContour({ intensity: v })}
                      />
                      {contour.mode !== 'outline' && (
                        <PercentSlider
                          label="Скорость"
                          min={0.3}
                          max={2.5}
                          step={0.1}
                          value={contour.speed}
                          formatValue={(v) => `${v.toFixed(1).replace('.', ',')}×`}
                          onChange={(v) => patchContour({ speed: v })}
                        />
                      )}
                    </>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {/* ================= 3. ТЕКСТ (19 анимаций + ориентация) ================= */}
        {activeTab === 'text' && (
          <div className="space-y-3.5">
            <h3 className="text-sm font-semibold text-white">Настройка текста</h3>

            <div className="space-y-2">
              <label htmlFor="studio-text-input" className="block text-xs font-medium text-[#d4d4d8]">
                Текст
              </label>
              <input
                id="studio-text-input"
                type="text"
                placeholder="Введите текст"
                value={selectedText ? selectedText.text : newText}
                onChange={(e) => {
                  const val = e.target.value;
                  if (selectedText) {
                    onUpdateLayer(selectedText.id, { text: val, name: val || 'Текст' });
                  } else {
                    setNewText(val);
                  }
                }}
                className="w-full rounded-xl border border-white/[0.08] bg-[#1c1c1f] px-3 py-2.5 text-xs text-white placeholder-[#71717a] focus:border-white/30 focus:outline-none"
              />
              {!selectedText && (
                <button
                  type="button"
                  onClick={() =>
                    onAddTextLayer(newText.trim() || 'STEAM', {
                      fontFamily: textFont,
                      fontSize: textSize,
                      fontStyle: 'bold',
                      fill: textColor,
                      shadowEnabled: textAnimMode !== 'none',
                      shadowColor: textColor,
                      shadowBlur: 18,
                      letterSpacing: textSpacing,
                      orientation: textOrientation,
                      animMode: textAnimMode,
                      animIntensity: textAnimIntensity,
                      animSpeed: textAnimSpeed,
                    })
                  }
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-white py-2 text-xs font-semibold text-[#0d0d0f] hover:bg-neutral-200 cursor-pointer"
                >
                  <Type className="h-3.5 w-3.5" />
                  <span>Добавить текст на витрину</span>
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#d4d4d8]">Шрифт</span>
              <div className="flex gap-2">
                <select
                  value={selectedText ? selectedText.fontFamily : textFont}
                  onChange={(e) =>
                    selectedText
                      ? onUpdateLayer(selectedText.id, { fontFamily: e.target.value })
                      : setTextFont(e.target.value)
                  }
                  className="min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-[#1c1c1f] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                >
                  {STUDIO_FONTS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  title="Случайный шрифт"
                  onClick={handleRandomFont}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#1c1c1f] text-[#e4e4e7] hover:border-white/30 hover:text-white cursor-pointer"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Card: Расположение */}
            <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1f] p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Расположение</span>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedText) {
                      onUpdateLayer(selectedText.id, {
                        fontSize: 60,
                        letterSpacing: 0,
                        rotation: 0,
                        opacity: 1,
                      });
                    } else {
                      setTextSize(60);
                      setTextSpacing(0);
                      setTextRotation(0);
                      setTextOpacity(100);
                    }
                  }}
                  className="text-[#a1a1aa] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>

              <PercentSlider
                label="Размер текста"
                min={16}
                max={160}
                value={selectedText ? selectedText.fontSize : textSize}
                suffix="px"
                onChange={(v) =>
                  selectedText
                    ? onUpdateLayer(selectedText.id, { fontSize: v })
                    : setTextSize(v)
                }
              />

              <PercentSlider
                label="Межбуквенный интервал"
                min={-5}
                max={40}
                value={selectedText ? (selectedText.letterSpacing ?? 0) : textSpacing}
                suffix="px"
                onChange={(v) =>
                  selectedText
                    ? onUpdateLayer(selectedText.id, { letterSpacing: v })
                    : setTextSpacing(v)
                }
              />

              <PercentSlider
                label="Поворот"
                min={-180}
                max={180}
                value={selectedText ? selectedText.rotation : textRotation}
                suffix="°"
                onChange={(v) =>
                  selectedText
                    ? onUpdateLayer(selectedText.id, { rotation: v })
                    : setTextRotation(v)
                }
              />

              <PercentSlider
                label="Прозрачность"
                min={5}
                max={100}
                value={selectedText ? Math.round(selectedText.opacity * 100) : textOpacity}
                onChange={(v) =>
                  selectedText
                    ? onUpdateLayer(selectedText.id, { opacity: v / 100 })
                    : setTextOpacity(v)
                }
              />

              <div className="space-y-1.5 pt-1">
                <span className="block text-xs font-medium text-[#d4d4d8]">
                  Ориентация текста
                </span>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0d0d0f] p-1 border border-white/[0.05]">
                  {TEXT_ORIENTATIONS.map((ori) => {
                    const current = selectedText?.orientation ?? textOrientation;
                    return (
                      <button
                        key={ori.id}
                        type="button"
                        onClick={() =>
                          selectedText
                            ? onUpdateLayer(selectedText.id, { orientation: ori.id })
                            : setTextOrientation(ori.id)
                        }
                        className={`rounded-lg py-1.5 text-[10px] font-medium whitespace-nowrap cursor-pointer ${
                          current === ori.id
                            ? 'bg-white text-[#0d0d0f] font-semibold'
                            : 'text-[#a1a1aa] hover:text-white'
                        }`}
                      >
                        {ori.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <ColorPalette14
                label="Цвет текста"
                value={selectedText ? selectedText.fill : textColor}
                onChange={(hex) =>
                  selectedText
                    ? onUpdateLayer(selectedText.id, { fill: hex, shadowColor: hex })
                    : setTextColor(hex)
                }
              />
            </div>

            {/* 19 Text Animations grid */}
            <div className="space-y-2.5">
              <span className="block text-xs font-semibold text-white">Анимация</span>
              <div className="grid grid-cols-2 gap-2">
                {visibleTextAnims.map((anim) => {
                  const currentAnim = selectedText?.animMode ?? textAnimMode;
                  const isActive = currentAnim === anim.id;
                  return (
                    <button
                      key={anim.id}
                      type="button"
                      onClick={() =>
                        selectedText
                          ? onUpdateLayer(selectedText.id, {
                              animMode: anim.id,
                              shadowEnabled: anim.id !== 'none',
                            })
                          : setTextAnimMode(anim.id)
                      }
                      className={`flex flex-col items-center justify-center rounded-xl border bg-[#0d0d0f] px-2 py-3 transition-colors cursor-pointer ${
                        isActive
                          ? 'border-white ring-1 ring-white'
                          : 'border-white/[0.08] hover:border-white/25'
                      }`}
                    >
                      <span
                        className={`font-display text-lg font-bold leading-none mb-2 ${anim.previewClass}`}
                      >
                        Nick
                      </span>
                      <span className="text-[10px] font-medium text-[#a1a1aa] truncate max-w-full">
                        {anim.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setShowAllTextAnims((s) => !s)}
                className="w-full rounded-xl border border-white/[0.08] bg-[#1c1c1f] py-2 text-xs font-medium text-[#e4e4e7] hover:bg-[#26262a] cursor-pointer"
              >
                {showAllTextAnims
                  ? 'Свернуть'
                  : `Показать все (${TEXT_ANIMATIONS.length})`}
              </button>

              <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1f] p-3.5 space-y-3">
                <PercentSlider
                  label="Интенсивность анимации"
                  min={0}
                  max={100}
                  value={selectedText?.animIntensity ?? textAnimIntensity}
                  onChange={(v) =>
                    selectedText
                      ? onUpdateLayer(selectedText.id, { animIntensity: v })
                      : setTextAnimIntensity(v)
                  }
                />
                <PercentSlider
                  label="Скорость анимации"
                  min={0.2}
                  max={3}
                  step={0.1}
                  formatValue={(v) => `${v.toFixed(1)}×`}
                  value={selectedText?.animSpeed ?? textAnimSpeed}
                  onChange={(v) =>
                    selectedText
                      ? onUpdateLayer(selectedText.id, { animSpeed: v })
                      : setTextAnimSpeed(v)
                  }
                />
              </div>
            </div>
          </div>
        )}

        {/* ================= 4. РАМКА ================= */}
        {activeTab === 'frame' && (
          <div className="space-y-3.5">
            <h3 className="text-sm font-semibold text-white">Выбор рамки</h3>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => onChangeFrameSettings({ assetId: null, assetUrl: null })}
                className={`flex aspect-[3/4] flex-col items-center justify-center rounded-xl border text-[11px] font-medium transition-colors cursor-pointer ${
                  !frameSettings.assetId
                    ? 'border-white bg-[#1c1c1f] text-white'
                    : 'border-white/[0.08] bg-[#0d0d0f] text-[#a1a1aa] hover:text-white'
                }`}
              >
                Без рамки
              </button>

              {LOCAL_FRAMES.map((frame, i) => {
                const isActive = frameSettings.assetId === frame.id;
                return (
                  <button
                    key={frame.id}
                    type="button"
                    title={frame.filename}
                    onClick={() =>
                      onChangeFrameSettings({
                        assetId: frame.id,
                        assetUrl: frame.url,
                        shimmerId:
                          frameSettings.shimmerId ?? LOCAL_SHIMMERS[0]?.id ?? null,
                        shimmerUrl:
                          frameSettings.shimmerUrl ?? LOCAL_SHIMMERS[0]?.url ?? null,
                      })
                    }
                    className={`group relative aspect-[3/4] overflow-hidden rounded-xl border bg-[#0d0d0f] p-1.5 transition-colors cursor-pointer ${
                      isActive
                        ? 'border-white ring-1 ring-white'
                        : 'border-white/[0.08] hover:border-white/30'
                    }`}
                  >
                    <img
                      src={frame.url}
                      alt={frame.label}
                      className="h-full w-full object-contain invert opacity-85 group-hover:opacity-100"
                    />
                    <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 text-[9px] font-mono text-white">
                      {i + 1}
                    </span>
                  </button>
                );
              })}
            </div>

            {LOCAL_FRAMES.length === 0 && (
              <p className="text-[11px] text-[#71717a]">
                Папка <span className="font-mono">src/assets/frames/</span> пуста — добавьте PNG/WEBP/SVG.
              </p>
            )}

            {/* Card: Конфигурация */}
            <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1f] p-3.5 space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Конфигурация</span>
                <button
                  type="button"
                  onClick={onResetFrameSettings}
                  className="text-[#a1a1aa] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-[#d4d4d8]">
                  Тип рамки
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0d0d0f] p-1 border border-white/[0.05]">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeFrameSettings({
                        type: 'animated',
                        shimmerId:
                          frameSettings.shimmerId ?? LOCAL_SHIMMERS[0]?.id ?? null,
                        shimmerUrl:
                          frameSettings.shimmerUrl ?? LOCAL_SHIMMERS[0]?.url ?? null,
                      })
                    }
                    className={`rounded-lg py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      frameSettings.type === 'animated'
                        ? 'bg-white text-[#0d0d0f] font-semibold'
                        : 'text-[#a1a1aa] hover:text-white'
                    }`}
                  >
                    Анимированная
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeFrameSettings({ type: 'static' })}
                    className={`rounded-lg py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      frameSettings.type === 'static'
                        ? 'bg-white text-[#0d0d0f] font-semibold'
                        : 'text-[#a1a1aa] hover:text-white'
                    }`}
                  >
                    Статичная
                  </button>
                </div>
              </div>

              {/* Placement toggle for multi-column modes (Artwork / Triple) */}
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-[#d4d4d8]">
                  Размещение рамки
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0d0d0f] p-1 border border-white/[0.05]">
                  <button
                    type="button"
                    onClick={() => onChangeFrameSettings({ placement: 'split' })}
                    className={`rounded-lg py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                      (frameSettings.placement ?? 'split') === 'split'
                        ? 'bg-white text-[#0d0d0f] font-semibold'
                        : 'text-[#a1a1aa] hover:text-white'
                    }`}
                  >
                    На все слоты
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeFrameSettings({ placement: 'main' })}
                    className={`rounded-lg py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                      frameSettings.placement === 'main'
                        ? 'bg-white text-[#0d0d0f] font-semibold'
                        : 'text-[#a1a1aa] hover:text-white'
                    }`}
                  >
                    Целая (главный)
                  </button>
                </div>
              </div>

              {frameSettings.type === 'animated' && (
                <div className="space-y-2.5">
                  <span className="block text-xs font-medium text-[#d4d4d8]">
                    Перелив по рамке
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {FRAME_SHIMMER_OPTIONS.map((opt) => {
                      const activeStyle = frameSettings.shimmerStyle ?? 'sweep';
                      const isActive = activeStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.desc}
                          onClick={() =>
                            onChangeFrameSettings({ shimmerStyle: opt.id })
                          }
                          className={`rounded-xl border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                            isActive
                              ? 'border-white bg-white text-[#0d0d0f]'
                              : 'border-white/[0.08] bg-[#0d0d0f] text-white hover:border-white/25'
                          }`}
                        >
                          <div className="text-[11px] font-semibold leading-tight">
                            {opt.label}
                          </div>
                          <div
                            className={`mt-0.5 text-[9px] leading-tight ${
                              isActive ? 'text-[#27272a]' : 'text-[#71717a]'
                            }`}
                          >
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {LOCAL_SHIMMERS.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <span className="block text-[10px] font-medium uppercase tracking-wider text-[#71717a]">
                        Свои видео-файлы (ч/б перелив)
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {LOCAL_SHIMMERS.map((shimmer, idx) => {
                          const isActive =
                            frameSettings.shimmerStyle === 'video' &&
                            frameSettings.shimmerId === shimmer.id;
                          return (
                            <button
                              key={shimmer.id}
                              type="button"
                              onClick={() =>
                                onChangeFrameSettings({
                                  shimmerStyle: 'video',
                                  shimmerId: shimmer.id,
                                  shimmerUrl: shimmer.url,
                                })
                              }
                              className={`overflow-hidden rounded-xl border text-left transition-colors cursor-pointer ${
                                isActive
                                  ? 'border-white ring-1 ring-white'
                                  : 'border-white/[0.08] bg-[#0d0d0f] hover:border-white/25'
                              }`}
                            >
                              <div className="h-9 w-full bg-black overflow-hidden">
                                <HoverMediaPreview
                                  asset={shimmer}
                                  className="h-full w-full object-cover"
                                />
                              </div>
                              <div className="px-2 py-1 text-[10px] font-medium text-white truncate">
                                Видео {idx + 1}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <ColorPalette14
                label="Цвет рамки"
                value={frameSettings.color}
                onChange={(color) => onChangeFrameSettings({ color })}
              />

              <PercentSlider
                label="Прозрачность рамки"
                min={0}
                max={100}
                value={frameSettings.frameOpacity}
                onChange={(frameOpacity) => onChangeFrameSettings({ frameOpacity })}
              />
              <PercentSlider
                label="Прозрачность обводки"
                min={0}
                max={100}
                value={frameSettings.strokeOpacity}
                onChange={(strokeOpacity) => onChangeFrameSettings({ strokeOpacity })}
              />
            </div>
          </div>
        )}

        {/* ================= 5. ЭФФЕКТЫ + ГЛИТЧ ================= */}
        {activeTab === 'effects' && (
          <div className="space-y-3.5">
            <h3 className="text-sm font-semibold text-white">Выбор эффектов</h3>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() =>
                  onChangeEffectSettings({
                    assetId: null,
                    assetUrl: null,
                    isVideo: false,
                  })
                }
                className={`flex aspect-square flex-col items-center justify-center rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                  !effectSettings.assetId
                    ? 'border-white bg-[#1c1c1f] text-white'
                    : 'border-white/[0.08] bg-[#0d0d0f] text-[#a1a1aa] hover:text-white'
                }`}
              >
                Нет
              </button>

              {LOCAL_EFFECTS.map((fx, idx) => {
                const isActive = effectSettings.assetId === fx.id;
                return (
                  <button
                    key={fx.id}
                    type="button"
                    title={fx.filename}
                    onClick={() =>
                      onChangeEffectSettings({
                        assetId: fx.id,
                        assetUrl: fx.url,
                        isVideo: fx.isVideo,
                      })
                    }
                    className={`group relative aspect-square overflow-hidden rounded-xl border bg-black transition-colors cursor-pointer ${
                      isActive
                        ? 'border-white ring-1 ring-white'
                        : 'border-white/[0.08] hover:border-white/30'
                    }`}
                  >
                    <HoverMediaPreview
                      asset={fx}
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1 text-[9px] font-mono text-white">
                      {idx + 1}
                    </span>
                  </button>
                );
              })}
            </div>

            {LOCAL_EFFECTS.length === 0 && (
              <p className="text-[11px] text-[#71717a]">
                Добавьте .webm/.mp4/.gif/.png в <span className="font-mono">src/assets/effects/</span>.
              </p>
            )}

            {/* Card: Конфигурация */}
            <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1f] p-3.5 space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Конфигурация</span>
                <button
                  type="button"
                  onClick={onResetEffectSettings}
                  className="text-[#a1a1aa] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>

              <ColorPalette14
                label="Цвет эффектов"
                value={effectSettings.color}
                onChange={(color) => onChangeEffectSettings({ color })}
              />

              <PercentSlider
                label="Яркость"
                min={0}
                max={200}
                value={effectSettings.brightness}
                onChange={(brightness) => onChangeEffectSettings({ brightness })}
              />
              <PercentSlider
                label="Прозрачность"
                min={0}
                max={100}
                value={effectSettings.opacity}
                onChange={(opacity) => onChangeEffectSettings({ opacity })}
              />

              <div className="border-t border-white/[0.06] pt-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#d4d4d8]">
                    Масштаб и позиция
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeEffectSettings({ scale: 1, offsetX: 0, offsetY: 0 })
                    }
                    title="Сбросить позицию эффекта"
                    className="text-[#a1a1aa] hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                </div>
                <PercentSlider
                  label="Масштаб"
                  min={50}
                  max={300}
                  step={5}
                  value={Math.round((effectSettings.scale ?? 1) * 100)}
                  onChange={(pct) => onChangeEffectSettings({ scale: pct / 100 })}
                />
                <PercentSlider
                  label="Сдвиг X"
                  min={-400}
                  max={400}
                  step={5}
                  value={Math.round(effectSettings.offsetX ?? 0)}
                  suffix="px"
                  onChange={(offsetX) => onChangeEffectSettings({ offsetX })}
                />
                <PercentSlider
                  label="Сдвиг Y"
                  min={-400}
                  max={400}
                  step={5}
                  value={Math.round(effectSettings.offsetY ?? 0)}
                  suffix="px"
                  onChange={(offsetY) => onChangeEffectSettings({ offsetY })}
                />
                <p className="text-[10px] leading-snug text-[#71717a]">
                  Можно перетаскивать эффект прямо на холсте, пока вкладка «Эффекты» открыта и слой не заблокирован.
                </p>
              </div>
            </div>

            {/* Collapsible Glitch Card */}
            <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-[#1c1c1f]">
              <button
                type="button"
                aria-expanded={glitchOpen}
                onClick={() => setGlitchOpen((o) => !o)}
                className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <span className="text-xs font-semibold text-white">
                  Глитч <span className="text-[#71717a] font-normal">·</span>{' '}
                  <span className={glitchSettings.mode === 'off' ? 'text-[#a1a1aa] font-normal' : 'text-white'}>
                    {currentGlitchLabel}
                  </span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[#a1a1aa] transition-transform duration-150 ${
                    glitchOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {glitchOpen && (
                <div className="space-y-3.5 border-t border-white/[0.06] p-3.5">
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0d0d0f] p-1 border border-white/[0.05]">
                    {GLITCH_MODES.map((gm) => {
                      const isActive = glitchSettings.mode === gm.id;
                      return (
                        <button
                          key={gm.id}
                          type="button"
                          onClick={() => onChangeGlitchSettings({ mode: gm.id })}
                          className={`rounded-lg px-1 py-2 text-center text-[10px] leading-tight font-medium transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-white text-[#0d0d0f] font-semibold'
                              : 'text-[#a1a1aa] hover:text-white'
                          }`}
                        >
                          {gm.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-[#a1a1aa]">
                      Где
                    </span>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0d0d0f] p-1 border border-white/[0.05]">
                      {GLITCH_TARGETS.map((tgt) => (
                        <button
                          key={tgt.id}
                          type="button"
                          onClick={() => onChangeGlitchSettings({ target: tgt.id })}
                          className={`rounded-lg py-1.5 px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            glitchSettings.target === tgt.id
                              ? 'bg-white text-[#0d0d0f] font-semibold'
                              : 'text-[#a1a1aa] hover:text-white'
                          }`}
                        >
                          {tgt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <PercentSlider
                    label="Сила"
                    min={0}
                    max={100}
                    value={glitchSettings.strength}
                    onChange={(strength) => onChangeGlitchSettings({ strength })}
                  />
                  <PercentSlider
                    label="Скорость"
                    min={0.2}
                    max={3}
                    step={0.1}
                    formatValue={(v) => `${v.toFixed(1)}×`}
                    value={glitchSettings.speed ?? 1}
                    onChange={(speed) => onChangeGlitchSettings({ speed })}
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
