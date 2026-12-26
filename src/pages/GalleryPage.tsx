import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ExternalLink,
  FileArchive,
  FolderOpen,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Settings2,
  Upload,
} from 'lucide-react';
import {
  buildRepoExamplesTreeUrl,
  getConfiguredGithubRepo,
  saveConfiguredGithubRepo,
} from '../config/github';
import type { PageId } from '../types/navigation';
import {
  BUILTIN_STARTER_PRESETS,
  fetchExamplesFromRepo,
  importPresetPackageFile,
  importPresetPackageFromUrl,
  queuePresetForBuilder,
  queuePresetPackageForBuilder,
  type GalleryPresetItem,
} from '../utils/presetShare';

interface GalleryPageProps {
  onNavigate: (pageId: PageId) => void;
}

const CACHE_PREFIX = 'showcaselab-examples-cache-';

const CATEGORIES = [
  { id: 'all', label: 'Все' },
  { id: 'artwork', label: 'Иллюстрации' },
  { id: 'featured', label: 'Избранная иллюстрация' },
  { id: 'workshop', label: 'Мастерская' },
] as const;

type CategoryId = (typeof CATEGORIES)[number]['id'];
type SortId = 'newest' | 'title';

const STYLE_CHIPS = [
  'Шаблоны Builder',
  'Монохром',
  'Неон',
  'Готика',
  'Мягкая палитра',
  'Фэнтези и доспехи',
] as const;

const AUTHOR_COLORS = [
  'bg-sky-500/25 text-sky-200 border-sky-400/30',
  'bg-violet-500/25 text-violet-200 border-violet-400/30',
  'bg-rose-500/25 text-rose-200 border-rose-400/30',
  'bg-emerald-500/25 text-emerald-200 border-emerald-400/30',
  'bg-amber-500/25 text-amber-200 border-amber-400/30',
];

function authorBadgeColor(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return AUTHOR_COLORS[sum % AUTHOR_COLORS.length];
}

function authorInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return '?';
  const parts = clean.split(/[\s_-]+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function PresetShowcaseCard({
  item,
  openingId,
  onOpen,
}: {
  item: GalleryPresetItem;
  openingId: string | null;
  onOpen: (item: GalleryPresetItem) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const isOpening = openingId === item.id;
  const isAnimated =
    Boolean(item.videoUrl) ||
    Boolean(item.config.background.isVideo) ||
    item.tags.some((t) => /аним|gif|video/i.test(t));
  const isWide = item.config.mode === 'workshop';

  return (
    <article
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={() => {
        if (!openingId) onOpen(item);
      }}
      className={`group flex flex-col cursor-pointer ${
        isWide ? 'sm:col-span-2 lg:col-span-2' : ''
      } ${openingId && !isOpening ? 'opacity-65' : ''}`}
    >
      <div
        className={`relative w-full overflow-hidden rounded-xl border border-white/[0.1] bg-[#0b0c10] transition-all duration-200 group-hover:border-white/35 group-hover:shadow-[0_12px_32px_rgba(0,0,0,0.45)] ${
          isWide ? 'aspect-[16/10]' : 'aspect-[3/4]'
        }`}
      >
        <img
          src={item.previewUrl}
          alt={item.title}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />

        {item.videoUrl && hovered && (
          <video
            src={item.videoUrl}
            autoPlay
            loop
            muted
            playsInline
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}

        {/* Subtle Steam showcase slot divider overlay */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
        >
          {item.config.mode === 'workshop' ? (
            <div className="grid h-full w-full grid-cols-5 gap-1.5 p-2.5">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="rounded-sm border border-white/25 bg-black/10"
                />
              ))}
            </div>
          ) : item.config.mode === 'featured' ? (
            <div className="h-full w-full p-2.5">
              <div className="h-full w-full rounded-sm border border-white/25 bg-black/10" />
            </div>
          ) : (
            <div className="grid h-full w-full grid-cols-[1fr_20%] gap-1.5 p-2.5">
              <div className="rounded-sm border border-white/25 bg-black/10" />
              <div className="rounded-sm border border-white/25 bg-black/10" />
            </div>
          )}
        </div>

        {/* Bottom gradient vignette for readability */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/70 via-black/20 to-transparent"
        />

        {/* Crisp corner badges matching reference */}
        <div className="pointer-events-none absolute inset-x-2 top-2 flex items-center justify-between gap-1.5">
          <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[#0d0d0f] shadow">
            BUILDER
          </span>
          {isAnimated && (
            <span className="inline-flex items-center gap-1 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white backdrop-blur-sm border border-white/15">
              {item.videoUrl && <Play className="h-2.5 w-2.5 fill-current" />}
              АНИМАЦИЯ
            </span>
          )}
        </div>

        {/* Loading overlay when downloading remote .zip example */}
        {isOpening && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-black/75 backdrop-blur-sm">
            <Loader2 className="h-6 w-6 animate-spin text-[#66c0f4]" />
            <span className="text-[11px] font-medium text-white">Загрузка примера...</span>
          </div>
        )}

        {/* Hover action strip */}
        <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-center justify-between opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <span className="rounded-md bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-[#0d0d0f] shadow">
            {item.packageUrl ? 'Открыть проект (.zip)' : 'Открыть в конструкторе'}
          </span>
          {item.sourceUrl && (
            <a
              href={item.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              aria-label="Открыть файл примера на GitHub"
              className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-md bg-black/80 border border-white/20 text-white hover:bg-black"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Caption below card matching reference */}
      <div className="mt-2 px-0.5 space-y-0.5 min-w-0">
        <h2 className="text-[13px] font-semibold text-white truncate group-hover:text-[#66c0f4] transition-colors">
          {item.title}
        </h2>
        <p className="text-[11px] text-[#7f8794] truncate">
          {item.author}
        </p>
      </div>
    </article>
  );
}

export function GalleryPage({ onNavigate }: GalleryPageProps) {
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const [repo, setRepo] = useState<string>(() => getConfiguredGithubRepo());
  const [repoInput, setRepoInput] = useState<string>(() => getConfiguredGithubRepo());
  const [showRepoSettings, setShowRepoSettings] = useState(false);
  const [items, setItems] = useState<GalleryPresetItem[]>(BUILTIN_STARTER_PRESETS);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchNote, setFetchNote] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const dragDepthRef = useRef(0);

  const [category, setCategory] = useState<CategoryId>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [selectedAuthor, setSelectedAuthor] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<SortId>('newest');
  const [searchQuery, setSearchQuery] = useState('');

  const fetchRepoExamples = async (targetRepo: string, skipCache = false) => {
    setIsLoading(true);
    setFetchNote(null);

    const cacheKey = `${CACHE_PREFIX}${targetRepo}`;
    if (!skipCache) {
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached) as { ts: number; data: GalleryPresetItem[] };
          if (Date.now() - parsed.ts < 5 * 60 * 1000 && parsed.data.length > 0) {
            setItems([...parsed.data, ...BUILTIN_STARTER_PRESETS]);
            setFetchNote(`Примеры из ${targetRepo}/examples (${parsed.data.length})`);
            setIsLoading(false);
            return;
          }
        }
      } catch {
        /* ignore cache read error */
      }
    }

    try {
      const result = await fetchExamplesFromRepo(targetRepo);
      if (result.items.length > 0) {
        try {
          localStorage.setItem(
            cacheKey,
            JSON.stringify({ ts: Date.now(), data: result.items })
          );
        } catch {
          /* ignore quota error */
        }
        setItems([...result.items, ...BUILTIN_STARTER_PRESETS]);
      } else {
        setItems(BUILTIN_STARTER_PRESETS);
      }
      setFetchNote(result.note);
    } catch {
      setItems(BUILTIN_STARTER_PRESETS);
      setFetchNote('Не удалось загрузить examples/index.json — показаны встроенные шаблоны.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchRepoExamples(repo, false);
  }, [repo]);

  const handleApplyRepo = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = repoInput
      .trim()
      .replace(/^https?:\/\/github\.com\//i, '')
      .replace(/\/+$/, '');
    if (!/^[^/\s]+\/[^/\s]+$/.test(cleaned)) {
      setFetchNote('Укажите репозиторий в формате owner/repo.');
      return;
    }
    saveConfiguredGithubRepo(cleaned);
    setRepo(cleaned);
    setShowRepoSettings(false);
  };

  const handleImportPackage = async (file: File) => {
    setImportError(null);
    setIsImporting(true);
    try {
      const result = await importPresetPackageFile(file);
      queuePresetPackageForBuilder(result.name, result.patch, result.createdObjectUrls);
      onNavigate('builder');
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Не удалось импортировать файл пресета.'
      );
    } finally {
      setIsImporting(false);
    }
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const authorsList = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      counts.set(item.author, (counts.get(item.author) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = items.filter((item) => {
      if (category !== 'all' && item.config.mode !== category) return false;
      if (selectedAuthor && item.author !== selectedAuthor) return false;
      if (selectedTags.length > 0) {
        const lowerTags = item.tags.map((t) => t.toLowerCase());
        const matchesAll = selectedTags.every((t) => lowerTags.includes(t.toLowerCase()));
        if (!matchesAll) return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });

    if (sortBy === 'title') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    }
    return list;
  }, [items, category, selectedAuthor, selectedTags, searchQuery, sortBy]);

  const handleOpenInBuilder = async (item: GalleryPresetItem) => {
    if (item.packageUrl) {
      setImportError(null);
      setOpeningId(item.id);
      try {
        const result = await importPresetPackageFromUrl(item.packageUrl, `${item.title}.zip`);
        queuePresetPackageForBuilder(result.name, result.patch, result.createdObjectUrls);
        onNavigate('builder');
      } catch (err) {
        setImportError(
          err instanceof Error
            ? err.message
            : 'Не удалось загрузить файл примера из репозитория.'
        );
      } finally {
        setOpeningId(null);
      }
      return;
    }
    queuePresetForBuilder(item.config);
    onNavigate('builder');
  };

  const handleDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleImportPackage(file);
    }
  };

  return (
    <div
      className="relative flex flex-col gap-5 lg:flex-row lg:items-start"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={importFileRef}
        type="file"
        accept=".zip,.json,application/zip,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleImportPackage(file);
          e.target.value = '';
        }}
      />

      {isDraggingOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#090a0d]/80 backdrop-blur-sm p-6">
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-[#66c0f4] bg-[#141416] px-10 py-8 text-center shadow-2xl">
            <FileArchive className="h-10 w-10 text-[#66c0f4]" />
            <p className="font-display text-base font-semibold text-white">
              Отпустите проект (.zip / .json)
            </p>
            <p className="text-xs text-[#a1a1aa]">
              Откроется в конструкторе со всеми настройками, слоями и медиа
            </p>
          </div>
        </div>
      )}

      {/* LEFT SIDEBAR matching reference */}
      <aside className="w-full lg:w-64 shrink-0 rounded-2xl border border-white/[0.08] bg-[#101114] p-4 space-y-5">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h1 className="text-xs font-semibold uppercase tracking-wider text-[#9aa5b4]">
              Примеры работ
            </h1>
            <span className="font-mono text-[11px] tabular-nums text-[#6f7b8a]">
              {items.length}
            </span>
          </div>

          <nav aria-label="Категории примеров" className="space-y-1">
            {CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-[#0d0d0f] shadow-sm'
                      : 'text-[#d4d4d8] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sort select */}
        <div className="border-t border-white/[0.07] pt-4">
          <label className="relative flex items-center justify-between rounded-xl border border-white/[0.09] bg-[#18191e] px-3 py-2 text-xs text-[#9aa5b4]">
            <span>Сортировка</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortId)}
              aria-label="Сортировка пресетов"
              className="appearance-none bg-transparent pr-5 font-semibold text-white focus:outline-none cursor-pointer"
            >
              <option value="newest" className="bg-[#18191e]">
                Сначала новые
              </option>
              <option value="title" className="bg-[#18191e]">
                По названию
              </option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[#9aa5b4]" />
          </label>
        </div>

        {/* Authors list with initials & counts */}
        <div className="border-t border-white/[0.07] pt-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Авторы</span>
            <button
              type="button"
              onClick={() => setSelectedAuthor(null)}
              className={`text-[11px] font-medium cursor-pointer ${
                selectedAuthor === null ? 'text-white' : 'text-[#7f8794] hover:text-white'
              }`}
            >
              Все
            </button>
          </div>

          <ul className="space-y-1">
            {authorsList.map((author) => {
              const isSelected = selectedAuthor === author.name;
              return (
                <li key={author.name}>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedAuthor((prev) => (prev === author.name ? null : author.name))
                    }
                    className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-white/[0.1] text-white'
                        : 'text-[#d4d4d8] hover:bg-white/[0.05] hover:text-white'
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${authorBadgeColor(
                        author.name
                      )}`}
                    >
                      {authorInitials(author.name)}
                    </span>
                    <span className="flex-1 truncate text-xs font-medium">
                      {author.name}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[#7f8794]">
                      {author.count}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </aside>

      {/* RIGHT CONTENT */}
      <section className="min-w-0 flex-1 space-y-4">
        {/* Search + Package Import + Repo Actions */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7f8794]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по названию и тегам"
              className="w-full rounded-xl border border-white/[0.09] bg-[#101114] pl-10 pr-4 py-2.5 text-sm text-white placeholder-[#7f8794] focus:border-white/30 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isImporting}
              onClick={() => importFileRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0d0d0f] hover:bg-neutral-200 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              title="Открыть сохранённый проект (.zip или .json) со всеми слоями и медиа"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{isImporting ? 'Открытие...' : 'Открыть .zip'}</span>
            </button>

            <a
              href={buildRepoExamplesTreeUrl(repo)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#14151a] px-3 py-2.5 text-xs font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white whitespace-nowrap"
              title="Открыть папку examples/ на GitHub"
            >
              <span>examples/</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>

            <button
              type="button"
              onClick={() => setShowRepoSettings((s) => !s)}
              aria-label="Настройки источника примеров"
              className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                showRepoSettings
                  ? 'border-white bg-white text-[#0d0d0f]'
                  : 'border-white/[0.1] bg-[#14151a] text-[#9aa5b4] hover:text-white'
              }`}
            >
              <Settings2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Compact drag-and-drop strip */}
        <button
          type="button"
          onClick={() => importFileRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.12] bg-[#101114]/60 px-4 py-2.5 text-xs text-[#9aa5b4] hover:border-[#66c0f4]/50 hover:text-white transition-colors cursor-pointer"
        >
          <FileArchive className="h-4 w-4 shrink-0 text-[#66c0f4]" />
          <span>
            Перетащите сюда сохранённый <span className="font-mono text-white">.zip</span> или <span className="font-mono text-white">.json</span> проект, чтобы продолжить редактирование
          </span>
        </button>

        {/* Tag / Style Filter Chips */}
        <div className="flex flex-wrap items-center gap-2">
          {STYLE_CHIPS.map((tag) => {
            const active = selectedTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-white bg-white text-[#0d0d0f]'
                    : 'border-white/[0.12] bg-[#14151a] text-[#c4c4cc] hover:border-white/30 hover:text-white'
                }`}
              >
                {tag}
              </button>
            );
          })}
          {(selectedTags.length > 0 || selectedAuthor || category !== 'all' || searchQuery) && (
            <button
              type="button"
              onClick={() => {
                setSelectedTags([]);
                setSelectedAuthor(null);
                setCategory('all');
                setSearchQuery('');
              }}
              className="rounded-full px-2.5 py-1 text-xs text-[#7f8794] hover:text-white cursor-pointer"
            >
              Сбросить фильтры
            </button>
          )}
        </div>

        {/* Optional GitHub repo config popover */}
        {showRepoSettings && (
          <form
            onSubmit={handleApplyRepo}
            className="flex flex-col gap-2 rounded-xl border border-white/[0.09] bg-[#14151a] p-3.5 sm:flex-row sm:items-center"
          >
            <span className="text-xs text-[#9aa5b4] whitespace-nowrap">
              Репозиторий (examples/index.json):
            </span>
            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="C7AY/ShowcaseLab"
              className="flex-1 rounded-lg border border-white/[0.1] bg-[#0b0c10] px-3 py-1.5 font-mono text-xs text-white focus:border-white/30 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#0d0d0f] hover:bg-neutral-200 cursor-pointer shrink-0"
            >
              Применить
            </button>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void fetchRepoExamples(repo, true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1e2028] px-3 py-1.5 text-xs font-medium text-white hover:border-white/25 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Обновить</span>
            </button>
          </form>
        )}

        {importError && (
          <p className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {importError}
          </p>
        )}

        {fetchNote && (
          <p className="flex items-center gap-2 text-[11px] text-[#7f8794]">
            <FolderOpen className="h-3.5 w-3.5 shrink-0" />
            <span>{fetchNote}</span>
          </p>
        )}

        {/* Examples Grid */}
        {filteredItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.12] bg-[#101114] px-6 py-16 text-center space-y-2">
            <p className="text-sm font-medium text-white">
              По выбранным фильтрам примеры не найдены
            </p>
            <p className="text-xs text-[#7f8794]">
              Попробуйте снять часть тегов или перетащите локальный проект <span className="font-mono">.zip</span>.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {filteredItems.map((item) => (
              <PresetShowcaseCard
                key={item.id}
                item={item}
                openingId={openingId}
                onOpen={handleOpenInBuilder}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
