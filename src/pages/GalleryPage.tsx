import { useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  ImagePlus,
  Play,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  getConfiguredGithubRepo,
  saveConfiguredGithubRepo,
} from '../config/github';
import type { PageId } from '../types/navigation';
import {
  BUILTIN_STARTER_PRESETS,
  parsePresetFromGithubIssue,
  queuePresetForBuilder,
  type GalleryPresetItem,
} from '../utils/presetShare';

interface GalleryPageProps {
  onNavigate: (pageId: PageId) => void;
}

const CACHE_PREFIX = 'steamcraft-gallery-cache-';
const FILTER_OPTIONS = [
  { id: 'all', label: 'Все' },
  { id: 'artwork', label: 'Иллюстрации' },
  { id: 'workshop', label: 'Мастерская' },
  { id: 'featured', label: 'Избранная' },
  { id: 'animated', label: 'Анимация' },
] as const;

type FilterId = (typeof FILTER_OPTIONS)[number]['id'];

function PresetCard({
  item,
  onOpen,
}: {
  item: GalleryPresetItem;
  onOpen: (item: GalleryPresetItem) => void;
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <article
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="group flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#151922] transition-colors hover:border-[#66c0f4]/40"
    >
      <div className="relative aspect-video w-full overflow-hidden bg-[#0b0e14]">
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

        {item.videoUrl && !hovered && (
          <span
            aria-label="Видео-превью при наведении"
            className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-md bg-[#0b0e14]/80 border border-white/[0.15] text-[#66c0f4]"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-3 p-4">
        <div className="space-y-1.5 min-w-0">
          <h2 className="font-display text-sm font-semibold text-white truncate">
            {item.title}
          </h2>
          <p className="text-xs text-[#9aa5b4] truncate">
            {item.author} · {item.config.mode} · {item.config.showcaseHeight} px
          </p>
          {item.tags.length > 0 && (
            <p className="text-[11px] text-[#6f7b8a] truncate">
              {item.tags.join(' · ')}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onOpen(item)}
            className="flex-1 rounded-lg bg-[#66c0f4] px-3 py-2 text-xs font-semibold text-[#0b0e14] hover:bg-[#8fd3fa] transition-colors cursor-pointer"
          >
            Открыть в редакторе
          </button>
          {item.sourceUrl && (
            <a
              href={item.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Открыть Issue на GitHub"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-[#1e2430] text-[#9aa5b4] hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </div>
    </article>
  );
}

export function GalleryPage({ onNavigate }: GalleryPageProps) {
  const [repo, setRepo] = useState<string>(() => getConfiguredGithubRepo());
  const [repoInput, setRepoInput] = useState<string>(() => getConfiguredGithubRepo());
  const [items, setItems] = useState<GalleryPresetItem[]>(BUILTIN_STARTER_PRESETS);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchNote, setFetchNote] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<FilterId>('all');

  const fetchIssues = async (targetRepo: string, skipCache = false) => {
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
            setFetchNote(`Загружено из кэша GitHub Issues (${parsed.data.length})`);
            setIsLoading(false);
            return;
          }
        }
      } catch {
        /* ignore cache read error */
      }
    }

    try {
      const url = `https://api.github.com/repos/${targetRepo}/issues?labels=preset&state=open&per_page=30`;
      const res = await fetch(url, {
        headers: { Accept: 'application/vnd.github+json' },
      });

      if (!res.ok) {
        throw new Error(
          res.status === 404
            ? `Репозиторий ${targetRepo} не найден на GitHub — показаны встроенные стартовые пресеты.`
            : `GitHub API ответил статусом ${res.status} — показаны встроенные пресеты.`
        );
      }

      const raw = await res.json();
      const parsed: GalleryPresetItem[] = [];
      if (Array.isArray(raw)) {
        for (const issue of raw) {
          const entry = parsePresetFromGithubIssue(issue);
          if (entry) parsed.push(entry);
        }
      }

      try {
        localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data: parsed }));
      } catch {
        /* ignore quota error */
      }

      if (parsed.length > 0) {
        setItems([...parsed, ...BUILTIN_STARTER_PRESETS]);
        setFetchNote(`Найдено пресетов в GitHub Issues: ${parsed.length}`);
      } else {
        setItems(BUILTIN_STARTER_PRESETS);
        setFetchNote(
          `В ${targetRepo} пока нет Issue с меткой "preset" — показаны стартовые пресеты.`
        );
      }
    } catch (err) {
      setItems(BUILTIN_STARTER_PRESETS);
      setFetchNote(
        err instanceof Error
          ? err.message
          : 'Не удалось связаться с GitHub API — показаны встроенные пресеты.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchIssues(repo, false);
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
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === 'animated') {
        if (!item.videoUrl && !item.config.background.isVideo) return false;
      } else if (filter !== 'all') {
        if (item.config.mode !== filter) return false;
      }

      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [items, searchQuery, filter]);

  const handleOpenInBuilder = (item: GalleryPresetItem) => {
    queuePresetForBuilder(item.config);
    onNavigate('builder');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-white/[0.08] pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#9aa5b4]">
            <ImagePlus className="h-4 w-4 text-[#66c0f4]" aria-hidden="true" />
            <span>Сообщество · Без бэкенда через GitHub Issues</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Галерея работ и пресетов
          </h1>
          <p className="text-sm text-[#9aa5b4] max-w-2xl">
            Готовые макеты витрин, загружаемые напрямую из открытых Issue с тегом <span className="font-mono text-[#66c0f4]">preset</span>. При наведении на видео-пресет запускается превью.
          </p>
        </div>

        <a
          href={`https://github.com/${repo}/issues/new?labels=preset&title=${encodeURIComponent('[Preset] ')}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg bg-[#66c0f4] px-4 py-2 text-xs sm:text-sm font-semibold text-[#0b0e14] hover:bg-[#8fd3fa] whitespace-nowrap shrink-0"
        >
          <span>Добавить свой пресет</span>
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>

      {/* Filter, Search & GitHub Repo source bar */}
      <div className="rounded-xl border border-white/[0.08] bg-[#151922] p-4 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#0b0e14] p-1">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  filter === opt.id
                    ? 'bg-[#1e2430] text-[#66c0f4]'
                    : 'text-[#9aa5b4] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#6f7b8a]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по названию, автору, тегу..."
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] pl-9 pr-3 py-2 text-xs text-white placeholder-[#6f7b8a] focus:border-[#66c0f4] focus:outline-none"
            />
          </div>
        </div>

        <form
          onSubmit={handleApplyRepo}
          className="flex flex-col gap-2 sm:flex-row sm:items-center border-t border-white/[0.06] pt-3"
        >
          <span className="text-xs text-[#9aa5b4] whitespace-nowrap">
            Источник GitHub Issues:
          </span>
          <input
            type="text"
            value={repoInput}
            onChange={(e) => setRepoInput(e.target.value)}
            placeholder="owner/repo"
            className="flex-1 rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-1.5 font-mono text-xs text-white focus:border-[#66c0f4] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg border border-white/[0.1] bg-[#1e2430] px-3 py-1.5 text-xs font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer shrink-0"
          >
            Применить
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void fetchIssues(repo, true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1e2430] px-3 py-1.5 text-xs font-medium text-[#e2e8f0] hover:border-[#66c0f4]/40 disabled:opacity-50 cursor-pointer shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Обновить</span>
          </button>
        </form>

        {fetchNote && <p className="text-xs text-[#6f7b8a]">{fetchNote}</p>}
      </div>

      {/* Presets grid */}
      {filteredItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#151922] px-6 py-14 text-center">
          <p className="text-sm text-[#9aa5b4]">
            По выбранным фильтрам пресеты не найдены.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredItems.map((item) => (
            <PresetCard
              key={item.id}
              item={item}
              onOpen={handleOpenInBuilder}
            />
          ))}
        </div>
      )}
    </div>
  );
}
