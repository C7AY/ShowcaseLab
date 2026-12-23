import { useEffect, useMemo, useRef, useState } from 'react';
import { saveAs } from 'file-saver';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Minimize2,
  RotateCcw,
  Scissors,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ShowcaseMode, WorkshopRows } from '../types/builder';
import type { PageId } from '../types/navigation';
import {
  STEAM_GIF_LIMIT_BYTES,
  buildCssFilterString,
  decodeGifFrames,
  formatFileSizeMb,
  probeSingleThreadFfmpeg,
  sliceMediaToGifZip,
  type ColorFilters,
  type DecodedGifResult,
  type SlicedSlotResult,
} from '../utils/gifEngine';
import {
  clearVideoHandoff,
  getVideoHandoff,
  setGifCompressorHandoff,
} from '../utils/mediaHandoff';
import {
  STEAM_GRID,
  clampShowcaseHeight,
  getShowcaseBounds,
  getShowcaseSlots,
} from '../utils/steamGeometry';

interface GifWorkshopPageProps {
  onNavigate: (pageId: PageId) => void;
}

type SliceMode = 'workshop' | 'artwork' | 'featured';

const FPS_OPTIONS = [10, 15, 24, 30] as const;

const DEFAULT_FILTERS: ColorFilters = {
  brightness: 1,
  contrast: 1,
  saturate: 1,
};

interface LoadedMedia {
  type: 'video' | 'gif';
  name: string;
  sizeBytes?: number;
  url: string;
  width: number;
  height: number;
  durationSec: number;
  decodedGif?: DecodedGifResult;
}

export function GifWorkshopPage({ onNavigate }: GifWorkshopPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ownedUrlsRef = useRef<string[]>([]);

  const [media, setMedia] = useState<LoadedMedia | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isLoadingMedia, setIsLoadingMedia] = useState(false);
  const [engineNote, setEngineNote] = useState(
    'Однопоточный режим (gifenc + gifuct-js) · работает на GitHub Pages без COOP/COEP'
  );

  // Slicing configuration
  const [sliceMode, setSliceMode] = useState<SliceMode>('artwork');
  const [workshopRows, setWorkshopRows] = useState<WorkshopRows>(1);
  const [outputHeight, setOutputHeight] = useState<number>(600);
  const [cropMode, setCropMode] = useState<'fit-showcase' | 'steam-1920'>('fit-showcase');
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(3);
  const [fps, setFps] = useState<number>(15);
  const [maxColors, setMaxColors] = useState<number>(200);
  const [filters, setFilters] = useState<ColorFilters>(DEFAULT_FILTERS);

  // Processing & output state
  const [isSlicing, setIsSlicing] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [results, setResults] = useState<SlicedSlotResult[]>([]);
  const [zipBlob, setZipBlob] = useState<Blob | null>(null);

  const trackUrl = (url: string) => {
    ownedUrlsRef.current.push(url);
  };

  useEffect(() => {
    return () => {
      for (const u of ownedUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      ownedUrlsRef.current = [];
    };
  }, []);

  // Probe FFmpeg single-thread status silently on mount
  useEffect(() => {
    probeSingleThreadFfmpeg().then((res) => {
      if (!res.available) {
        setEngineNote(res.reason);
      }
    });
  }, []);

  // Auto-load video handed off from Builder
  useEffect(() => {
    const handoff = getVideoHandoff();
    if (!handoff) return;

    const targetMode: SliceMode =
      handoff.mode === 'workshop' || handoff.mode === 'featured' || handoff.mode === 'artwork'
        ? handoff.mode
        : 'artwork';

    setSliceMode(targetMode);
    setWorkshopRows(handoff.workshopRows);
    setOutputHeight(clampShowcaseHeight(Math.min(handoff.showcaseHeight, 900)));
    setCropMode('steam-1920');

    const v = document.createElement('video');
    v.src = handoff.objectUrl;
    v.muted = true;
    v.preload = 'metadata';
    v.onloadedmetadata = () => {
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 4;
      setMedia({
        type: 'video',
        name: handoff.name,
        sizeBytes: handoff.localFile?.size,
        url: handoff.objectUrl,
        width: v.videoWidth || handoff.naturalWidth || 1920,
        height: v.videoHeight || handoff.naturalHeight || 1080,
        durationSec: dur,
      });
      setStartSec(0);
      setEndSec(Number(Math.min(dur, 4).toFixed(1)));
    };
    v.load();
  }, []);

  const clearResults = () => {
    for (const r of results) {
      URL.revokeObjectURL(r.url);
    }
    setResults([]);
    setZipBlob(null);
  };

  const handleLoadFile = async (file: File) => {
    setErrorMsg(null);
    clearResults();
    setIsLoadingMedia(true);

    try {
      const isGif =
        file.type === 'image/gif' || /\.gif$/i.test(file.name);
      const isVideo =
        file.type.startsWith('video/') || /\.(mp4|webm|mov|ogg|m4v)$/i.test(file.name);

      if (!isGif && !isVideo) {
        throw new Error('Поддерживаются файлы видео (.mp4, .webm, .mov) и анимации (.gif).');
      }

      const objectUrl = URL.createObjectURL(file);
      trackUrl(objectUrl);

      if (isGif) {
        const decoded = await decodeGifFrames(file);
        const dur = Number(decoded.totalDurationSec.toFixed(2));
        setMedia({
          type: 'gif',
          name: file.name,
          sizeBytes: file.size,
          url: objectUrl,
          width: decoded.width,
          height: decoded.height,
          durationSec: dur,
          decodedGif: decoded,
        });
        setStartSec(0);
        setEndSec(Number(Math.min(dur, 6).toFixed(1)));
      } else {
        const meta = await new Promise<{ w: number; h: number; dur: number }>(
          (resolve, reject) => {
            const v = document.createElement('video');
            v.src = objectUrl;
            v.muted = true;
            v.preload = 'metadata';
            v.onloadedmetadata = () => {
              resolve({
                w: v.videoWidth || 1280,
                h: v.videoHeight || 720,
                dur: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 5,
              });
            };
            v.onerror = () =>
              reject(new Error('Браузер не смог прочитать этот видеофайл.'));
            v.load();
          }
        );

        setMedia({
          type: 'video',
          name: file.name,
          sizeBytes: file.size,
          url: objectUrl,
          width: meta.w,
          height: meta.h,
          durationSec: Number(meta.dur.toFixed(2)),
        });
        setStartSec(0);
        setEndSec(Number(Math.min(meta.dur, 4).toFixed(1)));
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Не удалось загрузить файл.'
      );
    } finally {
      setIsLoadingMedia(false);
    }
  };

  const slots = useMemo(
    () => getShowcaseSlots(sliceMode as ShowcaseMode, outputHeight, workshopRows),
    [sliceMode, outputHeight, workshopRows]
  );

  const bounds = useMemo(() => getShowcaseBounds(slots), [slots]);
  const cssFilter = useMemo(() => buildCssFilterString(filters), [filters]);
  const trimmedDuration = Math.max(0.1, endSec - startSec);
  const estimatedFrames = Math.max(1, Math.min(180, Math.round(trimmedDuration * fps)));

  const handleRunSlice = async () => {
    if (!media) return;
    setErrorMsg(null);
    clearResults();
    setIsSlicing(true);
    setProgress({ percent: 2, label: 'Инициализация нарезки...' });

    try {
      const { slots: sliced, zipBlob: archive } = await sliceMediaToGifZip({
        sourceType: media.type,
        videoUrl: media.type === 'video' ? media.url : undefined,
        decodedGif: media.decodedGif,
        sourceWidth: media.width,
        sourceHeight: media.height,
        slots,
        cropMode,
        startSec,
        endSec,
        fps,
        filters,
        maxColors,
        onProgress: (percent, label) => setProgress({ percent, label }),
      });

      setResults(sliced);
      setZipBlob(archive);
      saveAs(archive, `steamcraft-gif-${sliceMode}.zip`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Ошибка при нарезке анимации.'
      );
    } finally {
      setIsSlicing(false);
    }
  };

  const handleSendSlotToCompressor = (slot: SlicedSlotResult) => {
    setGifCompressorHandoff({
      name: slot.filename,
      blob: slot.blob,
      width: slot.width,
      height: slot.height,
    });
    onNavigate('gif-compressor');
  };

  const handleClearMedia = () => {
    clearResults();
    clearVideoHandoff();
    setMedia(null);
    setErrorMsg(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-white/[0.08] pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#9aa5b4]">
            <Scissors className="h-4 w-4 text-[#66c0f4]" aria-hidden="true" />
            <span>GIF Мастерская · Локально в браузере</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Нарезка видео и GIF на слоты Steam
          </h1>
          <p className="text-sm text-[#9aa5b4] max-w-2xl">
            {engineNote}.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('gif-compressor')}
          className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#1e2430] px-4 py-2 text-xs sm:text-sm font-medium text-[#e2e8f0] hover:border-[#66c0f4]/40 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Minimize2 className="h-4 w-4" />
          <span>Сжатие под 5 МБ</span>
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,.mov,image/gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleLoadFile(f);
          e.target.value = '';
        }}
      />

      {/* Upload Dropzone when empty */}
      {!media && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void handleLoadFile(f);
          }}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-16 text-center transition-colors cursor-pointer ${
            isDraggingOver
              ? 'border-[#66c0f4] bg-[#66c0f4]/10'
              : 'border-white/[0.14] bg-[#151922] hover:border-[#66c0f4]/50'
          }`}
        >
          <Upload className="h-9 w-9 text-[#66c0f4] mb-4" aria-hidden="true" />
          <p className="font-display text-lg font-semibold text-white">
            {isLoadingMedia
              ? 'Декодирование файла в памяти браузера...'
              : 'Перетащите видео (.mp4, .webm, .mov) или .gif'}
          </p>
          <p className="mt-2 text-sm text-[#9aa5b4]">
            Или нажмите, чтобы выбрать файл с устройства. Без отправки на сервер и без ограничения размера.
          </p>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-lg border border-[#f43f5e]/40 bg-[#f43f5e]/10 px-4 py-3 text-sm text-[#fecdd3]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Editor when media loaded */}
      {media && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
          {/* Left: Live preview with slice grid overlay */}
          <div className="xl:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#151922] px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-white truncate">
                  {media.name}
                </p>
                <p className="font-mono text-xs tabular-nums text-[#9aa5b4]">
                  {media.type === 'video' ? 'Видео' : 'GIF'} · {media.width}×{media.height} px ·{' '}
                  {media.durationSec.toFixed(1)} с
                  {media.sizeBytes ? ` · ${formatFileSizeMb(media.sizeBytes)}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-lg border border-white/[0.1] bg-[#1e2430] px-3 py-1.5 text-xs font-medium text-[#e2e8f0] hover:border-[#66c0f4]/40 cursor-pointer"
                >
                  Заменить
                </button>
                <button
                  type="button"
                  onClick={handleClearMedia}
                  aria-label="Убрать файл"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#1e2430] text-[#9aa5b4] hover:text-[#f43f5e] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Filtered live preview + overlay showing exact slot cuts */}
            <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#0b0e14]">
              {media.type === 'video' ? (
                <video
                  src={media.url}
                  controls
                  muted
                  loop
                  playsInline
                  style={{ filter: cssFilter }}
                  className="block w-full max-h-[440px] object-contain"
                />
              ) : (
                <img
                  src={media.url}
                  alt={media.name}
                  style={{ filter: cssFilter }}
                  className="block w-full max-h-[440px] object-contain"
                />
              )}

              {/* Subtle slice guide overlay */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
              >
                <div
                  className="relative h-full w-full max-w-[92%] max-h-[90%]"
                  style={{
                    aspectRatio:
                      cropMode === 'steam-1920'
                        ? `${STEAM_GRID.BG_WIDTH} / ${(media.height / media.width) * STEAM_GRID.BG_WIDTH}`
                        : `${bounds.width} / ${bounds.height}`,
                  }}
                >
                  {slots.map((slot) => {
                    const bgDisplayH = (media.height / media.width) * STEAM_GRID.BG_WIDTH;
                    const leftPct =
                      cropMode === 'steam-1920'
                        ? (slot.x / STEAM_GRID.BG_WIDTH) * 100
                        : ((slot.x - bounds.x) / bounds.width) * 100;
                    const topPct =
                      cropMode === 'steam-1920'
                        ? (slot.y / bgDisplayH) * 100
                        : ((slot.y - bounds.y) / bounds.height) * 100;
                    const widthPct =
                      cropMode === 'steam-1920'
                        ? (slot.width / STEAM_GRID.BG_WIDTH) * 100
                        : (slot.width / bounds.width) * 100;
                    const heightPct =
                      cropMode === 'steam-1920'
                        ? (slot.height / bgDisplayH) * 100
                        : (slot.height / bounds.height) * 100;

                    return (
                      <div
                        key={slot.id}
                        style={{
                          left: `${leftPct}%`,
                          top: `${topPct}%`,
                          width: `${widthPct}%`,
                          height: `${heightPct}%`,
                        }}
                        className="absolute border border-dashed border-[#66c0f4]/80 bg-[#66c0f4]/5 flex items-start justify-start p-1"
                      >
                        <span className="rounded bg-[#0b0e14]/80 px-1 py-0.5 font-mono text-[9px] text-[#66c0f4]">
                          {slot.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Progress bar when slicing */}
            {isSlicing && (
              <div className="rounded-xl border border-[#66c0f4]/30 bg-[#151922] p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#e2e8f0]">{progress.label}</span>
                  <span className="font-mono tabular-nums text-[#66c0f4]">
                    {progress.percent}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#0b0e14] overflow-hidden">
                  <div
                    className="h-full bg-[#66c0f4] transition-all duration-150"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Right: Controls */}
          <div className="xl:col-span-5 rounded-xl border border-white/[0.08] bg-[#151922] p-5 space-y-5">
            {/* Slice type */}
            <div className="space-y-2.5">
              <span className="block text-xs font-semibold text-white">
                Тип нарезки витрины
              </span>
              <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#0b0e14] p-1">
                {(
                  [
                    { id: 'artwork', label: 'Иллюстрации' },
                    { id: 'workshop', label: 'Мастерская' },
                    { id: 'featured', label: 'Избранная' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSliceMode(item.id)}
                    className={`rounded-md py-2 px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      sliceMode === item.id
                        ? 'bg-[#1e2430] text-[#66c0f4]'
                        : 'text-[#9aa5b4] hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {sliceMode === 'workshop' && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-[#9aa5b4]">Количество рядов (5×119 px):</span>
                  <div className="flex items-center gap-1 rounded-md bg-[#0b0e14] p-0.5">
                    {([1, 2, 3] as WorkshopRows[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setWorkshopRows(r)}
                        className={`rounded px-2.5 py-1 font-mono text-xs cursor-pointer ${
                          workshopRows === r
                            ? 'bg-[#1e2430] text-[#66c0f4]'
                            : 'text-[#9aa5b4] hover:text-white'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-xs text-[#9aa5b4]">Высота слота:</span>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={300}
                    max={1000}
                    step={10}
                    value={outputHeight}
                    onChange={(e) => setOutputHeight(clampShowcaseHeight(Number(e.target.value)))}
                    className="w-28 accent-[#66c0f4]"
                  />
                  <span className="w-16 text-right font-mono text-xs tabular-nums text-white">
                    {outputHeight} px
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setCropMode('fit-showcase')}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
                    cropMode === 'fit-showcase'
                      ? 'border-[#66c0f4]/50 bg-[#66c0f4]/10 text-[#66c0f4]'
                      : 'border-white/[0.08] bg-[#0b0e14] text-[#9aa5b4] hover:text-white'
                  }`}
                >
                  Вписать по центру
                </button>
                <button
                  type="button"
                  onClick={() => setCropMode('steam-1920')}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
                    cropMode === 'steam-1920'
                      ? 'border-[#66c0f4]/50 bg-[#66c0f4]/10 text-[#66c0f4]'
                      : 'border-white/[0.08] bg-[#0b0e14] text-[#9aa5b4] hover:text-white'
                  }`}
                >
                  Фон Steam 1920px
                </button>
              </div>
            </div>

            {/* Timeline trim */}
            <div className="space-y-3 border-t border-white/[0.06] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Обрезка таймлайна</span>
                <span className="font-mono tabular-nums text-[#66c0f4]">
                  {trimmedDuration.toFixed(1)} с · ~{estimatedFrames} кадров
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 text-xs text-[#9aa5b4]">
                  <span>Начало (сек)</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, Number((endSec - 0.1).toFixed(1)))}
                    step={0.1}
                    value={startSec}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(endSec - 0.1, Number(e.target.value)));
                      setStartSec(Number(val.toFixed(1)));
                    }}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-1.5 font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
                  />
                </label>
                <label className="space-y-1 text-xs text-[#9aa5b4]">
                  <span>Конец (сек)</span>
                  <input
                    type="number"
                    min={Math.min(media.durationSec, Number((startSec + 0.1).toFixed(1)))}
                    max={media.durationSec}
                    step={0.1}
                    value={endSec}
                    onChange={(e) => {
                      const val = Math.max(
                        startSec + 0.1,
                        Math.min(media.durationSec, Number(e.target.value))
                      );
                      setEndSec(Number(val.toFixed(1)));
                    }}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-1.5 font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
                  />
                </label>
              </div>
            </div>

            {/* FPS & Palette */}
            <div className="space-y-3 border-t border-white/[0.06] pt-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-white">FPS</span>
                <div className="flex items-center gap-1 rounded-md bg-[#0b0e14] p-0.5">
                  {FPS_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setFps(opt)}
                      className={`rounded px-2.5 py-1 font-mono text-xs cursor-pointer ${
                        fps === opt
                          ? 'bg-[#1e2430] text-[#66c0f4]'
                          : 'text-[#9aa5b4] hover:text-white'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[#9aa5b4]">Цветов в палитре</span>
                <select
                  value={maxColors}
                  onChange={(e) => setMaxColors(Number(e.target.value))}
                  className="rounded-md border border-white/[0.1] bg-[#0b0e14] px-2.5 py-1 font-mono text-xs text-white focus:border-[#66c0f4] focus:outline-none"
                >
                  <option value={256}>256</option>
                  <option value={200}>200</option>
                  <option value={128}>128</option>
                  <option value={64}>64</option>
                </select>
              </div>
            </div>

            {/* Color correction */}
            <div className="space-y-3 border-t border-white/[0.06] pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Цветокоррекция</span>
                <button
                  type="button"
                  onClick={() => setFilters(DEFAULT_FILTERS)}
                  className="inline-flex items-center gap-1 text-[11px] text-[#9aa5b4] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" /> Сбросить
                </button>
              </div>

              {(
                [
                  { key: 'brightness', label: 'Яркость', min: 0.5, max: 1.8 },
                  { key: 'contrast', label: 'Контраст', min: 0.5, max: 2 },
                  { key: 'saturate', label: 'Насыщенность', min: 0, max: 2.2 },
                ] as const
              ).map((ctrl) => (
                <div key={ctrl.key} className="space-y-1">
                  <div className="flex justify-between text-xs text-[#9aa5b4]">
                    <span>{ctrl.label}</span>
                    <span className="font-mono tabular-nums text-white">
                      {Math.round(filters[ctrl.key] * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={ctrl.min}
                    max={ctrl.max}
                    step={0.05}
                    value={filters[ctrl.key]}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        [ctrl.key]: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#66c0f4]"
                  />
                </div>
              ))}
            </div>

            {/* Action button */}
            <div className="pt-2 space-y-2">
              <button
                type="button"
                disabled={isSlicing}
                onClick={() => void handleRunSlice()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#66c0f4] px-4 py-3 text-sm font-semibold text-[#0b0e14] hover:bg-[#8fd3fa] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Scissors className="h-4 w-4" />
                <span>{isSlicing ? 'Нарезка в процессе...' : 'Нарезать и скачать ZIP'}</span>
              </button>
              {zipBlob && (
                <button
                  type="button"
                  onClick={() => saveAs(zipBlob, `steamcraft-gif-${sliceMode}.zip`)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-[#1e2430] px-4 py-2 text-xs font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Скачать ZIP повторно ({formatFileSizeMb(zipBlob.size)})</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Results grid showing every generated GIF slot */}
      {results.length > 0 && (
        <section className="space-y-4 border-t border-white/[0.08] pt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-semibold text-white">
              Готовые слоты ({results.length})
            </h2>
            <span className="text-xs text-[#9aa5b4]">
              Лимит Steam на один файл: 5.00 МБ
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {results.map((slot) => {
              const withinLimit = slot.sizeBytes < STEAM_GIF_LIMIT_BYTES;
              return (
                <div
                  key={slot.id}
                  className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#151922] flex flex-col"
                >
                  <div className="flex h-52 items-center justify-center bg-[#0b0e14] p-2">
                    <img
                      src={slot.url}
                      alt={slot.filename}
                      className="max-h-full max-w-full object-contain rounded"
                    />
                  </div>
                  <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-white truncate">
                        {slot.filename}
                      </p>
                      <p className="font-mono text-[11px] tabular-nums text-[#9aa5b4]">
                        {slot.width}×{slot.height} px · {formatFileSizeMb(slot.sizeBytes)}
                      </p>
                      <p
                        className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                          withinLimit ? 'text-[#22c55e]' : 'text-[#f59e0b]'
                        }`}
                      >
                        {withinLimit ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Подходит для Steam (&lt; 5 МБ)</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>Превышает 5 МБ — нужно сжатие</span>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => saveAs(slot.blob, slot.filename)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1e2430] px-2.5 py-1.5 text-xs font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>GIF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSendSlotToCompressor(slot)}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                          withinLimit
                            ? 'border border-white/[0.1] bg-[#1e2430] text-[#e2e8f0] hover:border-[#66c0f4]/40'
                            : 'bg-[#66c0f4] text-[#0b0e14] font-semibold hover:bg-[#8fd3fa]'
                        }`}
                      >
                        <Minimize2 className="h-3.5 w-3.5" />
                        <span>Сжать</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
