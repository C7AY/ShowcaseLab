import { useEffect, useRef, useState } from 'react';
import { saveAs } from 'file-saver';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Minimize2,
  Scissors,
  Trash2,
  Upload,
} from 'lucide-react';
import { BeforeAfterSlider } from '../components/common/BeforeAfterSlider';
import type { PageId } from '../types/navigation';
import {
  STEAM_GIF_LIMIT_BYTES,
  compressGifFrames,
  decodeGifFrames,
  formatFileSizeMb,
  type CompressGifResult,
  type DecodedGifResult,
} from '../utils/gifEngine';
import { consumeGifCompressorHandoff } from '../utils/mediaHandoff';

interface GifCompressorPageProps {
  onNavigate: (pageId: PageId) => void;
}

const PALETTE_OPTIONS = [256, 200, 128, 64, 32] as const;
const SCALE_PRESETS = [100, 85, 75, 60, 50] as const;

interface OriginalGifState {
  name: string;
  sizeBytes: number;
  url: string;
  decoded: DecodedGifResult;
}

export function GifCompressorPage({ onNavigate }: GifCompressorPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ownedUrlsRef = useRef<string[]>([]);

  const [original, setOriginal] = useState<OriginalGifState | null>(null);
  const [result, setResult] = useState<CompressGifResult | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isDecoding, setIsDecoding] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Compression parameters
  const [maxColors, setMaxColors] = useState<256 | 200 | 128 | 64 | 32>(128);
  const [lossy, setLossy] = useState<number>(35);
  const [scalePercent, setScalePercent] = useState<number>(100);
  const [frameStep, setFrameStep] = useState<1 | 2 | 3>(1);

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

  const loadGifBlob = async (blob: Blob, name: string) => {
    setErrorMsg(null);
    setResult((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
    setIsDecoding(true);

    try {
      const url = URL.createObjectURL(blob);
      trackUrl(url);
      const decoded = await decodeGifFrames(blob);
      setOriginal({
        name,
        sizeBytes: blob.size,
        url,
        decoded,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Не удалось декодировать GIF-файл.'
      );
    } finally {
      setIsDecoding(false);
    }
  };

  // Auto-load GIF handed off from GIF Workshop
  useEffect(() => {
    const handoff = consumeGifCompressorHandoff();
    if (handoff) {
      void loadGifBlob(handoff.blob, handoff.name);
    }
  }, []);

  const handleFileChange = (file: File) => {
    if (file.type !== 'image/gif' && !/\.gif$/i.test(file.name)) {
      setErrorMsg('Пожалуйста, выберите файл в формате .gif.');
      return;
    }
    void loadGifBlob(file, file.name);
  };

  const handleCompress = async () => {
    if (!original) return;
    setErrorMsg(null);
    setIsCompressing(true);
    setProgress({ percent: 2, label: 'Подготовка кадров...' });

    try {
      const compressed = await compressGifFrames({
        decoded: original.decoded,
        maxColors,
        lossy,
        scalePercent,
        frameStep,
        onProgress: (percent, label) => setProgress({ percent, label }),
      });
      trackUrl(compressed.url);
      setResult((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return compressed;
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Ошибка при сжатии GIF.'
      );
    } finally {
      setIsCompressing(false);
    }
  };

  const handleDownloadResult = () => {
    if (!result || !original) return;
    const baseName = original.name.replace(/\.gif$/i, '');
    saveAs(result.blob, `${baseName}_steam.gif`);
  };

  const handleClear = () => {
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
    setOriginal(null);
    setErrorMsg(null);
  };

  const targetW = original
    ? Math.max(16, Math.round((original.decoded.width * scalePercent) / 100))
    : 0;
  const targetH = original
    ? Math.max(16, Math.round((original.decoded.height * scalePercent) / 100))
    : 0;

  const activeSizeBytes = result ? result.sizeBytes : original?.sizeBytes ?? 0;
  const isUnderSteamLimit = activeSizeBytes < STEAM_GIF_LIMIT_BYTES;
  const savedPct =
    original && result
      ? Math.round(((original.sizeBytes - result.sizeBytes) / original.sizeBytes) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-white/[0.08] pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#9aa5b4]">
            <Minimize2 className="h-4 w-4 text-[#66c0f4]" aria-hidden="true" />
            <span>Сжатие GIF для Steam · Лимит 5 МБ</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Оптимизация веса GIF без потери плавности
          </h1>
          <p className="text-sm text-[#9aa5b4] max-w-2xl">
            Полностью клиентское перекодирование на gifuct-js + gifenc (без COOP/COEP и без отправки файлов на сервер).
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('gif-workshop')}
          className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#1e2430] px-4 py-2 text-xs sm:text-sm font-medium text-[#e2e8f0] hover:border-[#66c0f4]/40 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Scissors className="h-4 w-4" />
          <span>GIF Мастерская</span>
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/gif,.gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileChange(f);
          e.target.value = '';
        }}
      />

      {!original && (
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
            if (f) handleFileChange(f);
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
            {isDecoding ? 'Чтение кадров GIF...' : 'Перетащите GIF-файл сюда'}
          </p>
          <p className="mt-2 text-sm text-[#9aa5b4]">
            Или нажмите для выбора с устройства. Обработка идёт локально в браузере без ограничений размера.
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

      {original && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
          {/* Left: Comparison view & weight readout */}
          <div className="xl:col-span-8 space-y-4">
            {/* Weight summary bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#151922] px-4 py-3.5">
              <div className="space-y-1 min-w-0">
                <p className="text-sm font-medium text-white truncate">
                  {original.name}
                </p>
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-[#9aa5b4]">
                  <span>До: {formatFileSizeMb(original.sizeBytes)}</span>
                  {result && (
                    <>
                      <span aria-hidden="true">→</span>
                      <span className="text-white font-semibold">
                        После: {formatFileSizeMb(result.sizeBytes)}
                      </span>
                      <span className="text-[#66c0f4]">
                        ({savedPct >= 0 ? `-${savedPct}%` : `+${Math.abs(savedPct)}%`})
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                    isUnderSteamLimit ? 'text-[#22c55e]' : 'text-[#f59e0b]'
                  }`}
                >
                  {isUnderSteamLimit ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>В лимите Steam (&lt; 5 МБ)</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>Больше 5 МБ</span>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Убрать GIF"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#1e2430] text-[#9aa5b4] hover:text-[#f43f5e] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Interactive Before/After comparison slider */}
            {result ? (
              <BeforeAfterSlider
                beforeSrc={original.url}
                afterSrc={result.url}
                beforeLabel={`До · ${formatFileSizeMb(original.sizeBytes)}`}
                afterLabel={`После · ${formatFileSizeMb(result.sizeBytes)}`}
                alt={original.name}
              />
            ) : (
              <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0b0e14] p-4 flex flex-col items-center justify-center gap-3">
                <img
                  src={original.url}
                  alt={original.name}
                  className="max-h-[420px] w-auto object-contain rounded"
                />
                <p className="text-xs text-[#9aa5b4] font-mono tabular-nums">
                  {original.decoded.width}×{original.decoded.height} px ·{' '}
                  {original.decoded.frames.length} кадров ·{' '}
                  {original.decoded.totalDurationSec.toFixed(1)} с
                </p>
              </div>
            )}

            {/* File size progress against 5 MB Steam cap */}
            <div className="rounded-xl border border-white/[0.08] bg-[#151922] px-4 py-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#9aa5b4]">Заполнение лимита Steam (5.00 МБ)</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    isUnderSteamLimit ? 'text-[#22c55e]' : 'text-[#f59e0b]'
                  }`}
                >
                  {formatFileSizeMb(activeSizeBytes)} / 5.00 МБ
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[#0b0e14] overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    isUnderSteamLimit ? 'bg-[#22c55e]' : 'bg-[#f59e0b]'
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((activeSizeBytes / STEAM_GIF_LIMIT_BYTES) * 100)
                    )}%`,
                  }}
                />
              </div>
            </div>

            {isCompressing && (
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

          {/* Right: Compression Controls */}
          <div className="xl:col-span-4 rounded-xl border border-white/[0.08] bg-[#151922] p-5 space-y-5">
            {/* Palette size */}
            <div className="space-y-2.5">
              <span className="block text-xs font-semibold text-white">
                Ограничение палитры цветов
              </span>
              <div className="grid grid-cols-5 gap-1.5">
                {PALETTE_OPTIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setMaxColors(c)}
                    className={`rounded-lg border py-2 font-mono text-xs transition-colors cursor-pointer ${
                      maxColors === c
                        ? 'border-[#66c0f4] bg-[#66c0f4]/15 text-[#66c0f4] font-semibold'
                        : 'border-white/[0.08] bg-[#0b0e14] text-[#9aa5b4] hover:text-white'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            {/* Lossy slider */}
            <div className="space-y-2 border-t border-white/[0.06] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Уровень lossy-сжатия</span>
                <span className="font-mono tabular-nums text-[#66c0f4]">{lossy}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={lossy}
                onChange={(e) => setLossy(Number(e.target.value))}
                className="w-full accent-[#66c0f4]"
              />
              <p className="text-[11px] leading-relaxed text-[#6f7b8a]">
                Стабилизирует почти неизменные пиксели между кадрами для более сильного LZW-сжатия.
              </p>
            </div>

            {/* Scaling */}
            <div className="space-y-2.5 border-t border-white/[0.06] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Масштабирование</span>
                <span className="font-mono tabular-nums text-white">
                  {scalePercent}% · {targetW}×{targetH} px
                </span>
              </div>
              <input
                type="range"
                min={25}
                max={100}
                step={5}
                value={scalePercent}
                onChange={(e) => setScalePercent(Number(e.target.value))}
                className="w-full accent-[#66c0f4]"
              />
              <div className="grid grid-cols-5 gap-1">
                {SCALE_PRESETS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setScalePercent(pct)}
                    className={`rounded py-1 font-mono text-[11px] cursor-pointer ${
                      scalePercent === pct
                        ? 'bg-[#1e2430] text-[#66c0f4]'
                        : 'bg-[#0b0e14] text-[#9aa5b4] hover:text-white'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            {/* Frame skipping */}
            <div className="space-y-2 border-t border-white/[0.06] pt-4">
              <span className="block text-xs font-semibold text-white">
                Пропуск кадров (FPS)
              </span>
              <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#0b0e14] p-1">
                {(
                  [
                    { val: 1, label: 'Все кадры' },
                    { val: 2, label: 'Каждый 2-й' },
                    { val: 3, label: 'Каждый 3-й' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setFrameStep(opt.val)}
                    className={`rounded-md py-1.5 px-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      frameStep === opt.val
                        ? 'bg-[#1e2430] text-[#66c0f4]'
                        : 'text-[#9aa5b4] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Action buttons */}
            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                disabled={isCompressing}
                onClick={() => void handleCompress()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#66c0f4] px-4 py-3 text-sm font-semibold text-[#0b0e14] hover:bg-[#8fd3fa] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Minimize2 className="h-4 w-4" />
                <span>{isCompressing ? 'Сжатие...' : 'Сжать GIF'}</span>
              </button>

              {result && (
                <button
                  type="button"
                  onClick={handleDownloadResult}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-[#1e2430] px-4 py-2.5 text-sm font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  <span>Скачать ({formatFileSizeMb(result.sizeBytes)})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.08] bg-transparent px-4 py-2 text-xs text-[#9aa5b4] hover:text-white cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Выбрать другой GIF</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
