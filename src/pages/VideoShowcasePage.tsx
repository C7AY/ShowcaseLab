import { useEffect, useMemo, useRef, useState } from 'react';
import { saveAs } from 'file-saver';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import {
  STEAM_GIF_LIMIT_BYTES,
  decodeGifFrames,
  formatFileSizeMb,
  sliceMediaToGifZip,
  type DecodedGifResult,
} from '../utils/gifEngine';

type AspectPresetId = '16:9' | '4:3' | '1:1' | 'custom-long';

const ASPECT_PRESETS: Array<{
  id: AspectPresetId;
  label: string;
  width: number;
  height: number;
  note: string;
}> = [
  { id: '16:9', label: '16:9', width: 630, height: 354, note: 'Стандарт видео' },
  { id: '4:3', label: '4:3', width: 630, height: 472, note: 'Классика' },
  { id: '1:1', label: '1:1', width: 506, height: 506, note: 'Квадрат' },
  {
    id: 'custom-long',
    label: 'Длинная',
    width: 630,
    height: 820,
    note: 'Без обрезки высоты',
  },
];

interface LoadedSource {
  type: 'video' | 'gif';
  name: string;
  url: string;
  sizeBytes: number;
  width: number;
  height: number;
  durationSec: number;
  decodedGif?: DecodedGifResult;
}

export function VideoShowcasePage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ownedUrlsRef = useRef<string[]>([]);

  const [source, setSource] = useState<LoadedSource | null>(null);
  const [presetId, setPresetId] = useState<AspectPresetId>('16:9');
  const [title, setTitle] = useState('Featured Showcase Video');
  const [metaWidth, setMetaWidth] = useState(630);
  const [metaHeight, setMetaHeight] = useState(354);
  const [spoofFileType, setSpoofFileType] = useState<'5' | '11'>('5'); // 5 = Artwork, 11 = Screenshot
  const [fps, setFps] = useState(15);
  const [durationLimit, setDurationLimit] = useState(3.5);

  const [isConverting, setIsConverting] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [outputBlob, setOutputBlob] = useState<Blob | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      for (const u of ownedUrlsRef.current) URL.revokeObjectURL(u);
      ownedUrlsRef.current = [];
    };
  }, []);

  const handleSelectPreset = (id: AspectPresetId) => {
    setPresetId(id);
    const p = ASPECT_PRESETS.find((x) => x.id === id);
    if (p) {
      setMetaWidth(p.width);
      setMetaHeight(p.height);
    }
  };

  const handleLoadFile = async (file: File) => {
    setErrorMsg(null);
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    setOutputBlob(null);
    setOutputUrl(null);

    const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
    const isVideo =
      file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogg)$/i.test(file.name);
    if (!isGif && !isVideo) {
      setErrorMsg('Поддерживаются файлы .mp4, .webm, .mov и .gif.');
      return;
    }

    const url = URL.createObjectURL(file);
    ownedUrlsRef.current.push(url);

    try {
      if (isGif) {
        const decoded = await decodeGifFrames(file);
        setSource({
          type: 'gif',
          name: file.name,
          url,
          sizeBytes: file.size,
          width: decoded.width,
          height: decoded.height,
          durationSec: decoded.totalDurationSec,
          decodedGif: decoded,
        });
        setDurationLimit(Number(Math.min(decoded.totalDurationSec, 6).toFixed(1)));
      } else {
        const meta = await new Promise<{ w: number; h: number; dur: number }>(
          (resolve, reject) => {
            const v = document.createElement('video');
            v.src = url;
            v.muted = true;
            v.preload = 'metadata';
            v.onloadedmetadata = () =>
              resolve({
                w: v.videoWidth || 1280,
                h: v.videoHeight || 720,
                dur: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 4,
              });
            v.onerror = () => reject(new Error('Не удалось прочитать видеофайл.'));
            v.load();
          }
        );
        setSource({
          type: 'video',
          name: file.name,
          url,
          sizeBytes: file.size,
          width: meta.w,
          height: meta.h,
          durationSec: meta.dur,
        });
        setDurationLimit(Number(Math.min(meta.dur, 4).toFixed(1)));
      }
      setTitle(file.name.replace(/\.[^.]+$/, ''));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка загрузки файла.');
    }
  };

  const handleConvert = async () => {
    if (!source) return;
    setErrorMsg(null);
    setIsConverting(true);
    setProgress({ percent: 2, label: 'Подготовка...' });

    try {
      const safeName =
        title.trim().replace(/[^a-zA-Z0-9а-яА-Я_-]+/g, '_') || 'steam_showcase';
      const { slots } = await sliceMediaToGifZip({
        sourceType: source.type,
        videoUrl: source.type === 'video' ? source.url : undefined,
        decodedGif: source.decodedGif,
        sourceWidth: source.width,
        sourceHeight: source.height,
        slots: [
          {
            id: 'video-main',
            label: title || 'Showcase',
            filename: `${safeName}_${metaWidth}x${metaHeight}.gif`,
            x: 0,
            y: 0,
            width: Math.max(120, Math.min(1200, metaWidth)),
            height: Math.max(120, Math.min(1400, metaHeight)),
          },
        ],
        cropMode: 'fit-showcase',
        startSec: 0,
        endSec: Math.min(source.durationSec, Math.max(0.5, durationLimit)),
        fps,
        filters: { brightness: 1, contrast: 1, saturate: 1 },
        maxColors: 200,
        onProgress: (percent, label) => setProgress({ percent, label }),
      });

      const out = slots[0];
      if (out) {
        if (outputUrl) URL.revokeObjectURL(outputUrl);
        ownedUrlsRef.current.push(out.url);
        setOutputBlob(out.blob);
        setOutputUrl(out.url);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка конвертации.');
    } finally {
      setIsConverting(false);
    }
  };

  const consoleSnippet = useMemo(() => {
    return [
      `$J('#image_width').val(${Math.round(metaWidth)}).attr('id', '');`,
      `$J('#image_height').val(${Math.round(metaHeight)}).attr('id', '');`,
      `document.getElementsByName('file_type')[0].value = '${spoofFileType}';`,
    ].join('\n');
  }, [metaWidth, metaHeight, spoofFileType]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 border-b border-white/[0.08] pb-5">
        <div className="flex items-center gap-2 text-xs text-[#9aa5b4]">
          <Video className="h-4 w-4 text-[#66c0f4]" aria-hidden="true" />
          <span>Инструменты · Без привязки к YouTube</span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
          Витрина видео (Video Showcase)
        </h1>
        <p className="text-sm text-[#9aa5b4] max-w-2xl">
          Подготовьте .mp4/.gif с нужными пропорциями и получите готовую команду подмены размеров/типа для загрузки в профиль Steam без YouTube.
        </p>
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

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-lg border border-[#f43f5e]/40 bg-[#f43f5e]/10 px-4 py-3 text-sm text-[#fecdd3]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
        {/* Left: Upload + Conversion */}
        <div className="xl:col-span-6 space-y-4">
          {!source ? (
            <div
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-white/[0.14] bg-[#151922] px-6 py-14 text-center hover:border-[#66c0f4]/50 cursor-pointer"
            >
              <Upload className="h-8 w-8 text-[#66c0f4] mb-3" />
              <p className="font-display text-base font-semibold text-white">
                Загрузите .mp4, .webm, .mov или .gif
              </p>
              <p className="mt-1.5 text-xs text-[#9aa5b4]">
                Конвертация выполняется локально на вашем устройстве.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-white/[0.08] bg-[#151922] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{source.name}</p>
                  <p className="font-mono text-xs tabular-nums text-[#9aa5b4]">
                    {source.width}×{source.height} px · {source.durationSec.toFixed(1)} с ·{' '}
                    {formatFileSizeMb(source.sizeBytes)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (outputUrl) URL.revokeObjectURL(outputUrl);
                    setOutputUrl(null);
                    setOutputBlob(null);
                    setSource(null);
                  }}
                  aria-label="Убрать файл"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#1e2430] text-[#9aa5b4] hover:text-[#f43f5e] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="overflow-hidden rounded-lg bg-[#0b0e14] border border-white/[0.06]">
                {source.type === 'video' ? (
                  <video
                    src={source.url}
                    controls
                    muted
                    loop
                    playsInline
                    className="w-full max-h-[260px] object-contain"
                  />
                ) : (
                  <img
                    src={source.url}
                    alt={source.name}
                    className="w-full max-h-[260px] object-contain"
                  />
                )}
              </div>
            </div>
          )}

          {/* Target proportions & metadata form */}
          <div className="rounded-xl border border-white/[0.08] bg-[#151922] p-5 space-y-4">
            <h2 className="font-display text-sm font-semibold text-white">
              Пропорции и метаданные
            </h2>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ASPECT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPreset(p.id)}
                  className={`rounded-lg border px-2.5 py-2 text-left cursor-pointer ${
                    presetId === p.id
                      ? 'border-[#66c0f4] bg-[#66c0f4]/12 text-[#66c0f4]'
                      : 'border-white/[0.08] bg-[#0b0e14] text-[#9aa5b4] hover:text-white'
                  }`}
                >
                  <span className="block font-mono text-xs font-semibold">{p.label}</span>
                  <span className="block text-[10px] opacity-80">{p.note}</span>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-[#9aa5b4] sm:col-span-2">
                <span>Название файла / витрины</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-sm text-white focus:border-[#66c0f4] focus:outline-none"
                />
              </label>

              <label className="space-y-1 text-xs text-[#9aa5b4]">
                <span>Подменяемая ширина (px)</span>
                <input
                  type="number"
                  min={100}
                  max={1920}
                  value={metaWidth}
                  onChange={(e) => setMetaWidth(Number(e.target.value) || 630)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9aa5b4]">
                <span>Подменяемая высота (px)</span>
                <input
                  type="number"
                  min={100}
                  max={2000}
                  value={metaHeight}
                  onChange={(e) => setMetaHeight(Number(e.target.value) || 354)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9aa5b4]">
                <span>FPS при конвертации</span>
                <select
                  value={fps}
                  onChange={(e) => setFps(Number(e.target.value))}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 font-mono text-xs text-white focus:border-[#66c0f4] focus:outline-none"
                >
                  <option value={10}>10 FPS</option>
                  <option value={15}>15 FPS</option>
                  <option value={24}>24 FPS</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-[#9aa5b4]">
                <span>Длительность (сек)</span>
                <input
                  type="number"
                  min={0.5}
                  max={12}
                  step={0.5}
                  value={durationLimit}
                  onChange={(e) => setDurationLimit(Number(e.target.value) || 3)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
                />
              </label>
            </div>

            {isConverting && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-[#9aa5b4]">
                  <span>{progress.label}</span>
                  <span className="font-mono text-[#66c0f4]">{progress.percent}%</span>
                </div>
                <div className="h-2 rounded-full bg-[#0b0e14] overflow-hidden">
                  <div
                    className="h-full bg-[#66c0f4] transition-all duration-150"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={!source || isConverting}
              onClick={() => void handleConvert()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#66c0f4] px-4 py-2.5 text-sm font-semibold text-[#0b0e14] hover:bg-[#8fd3fa] disabled:opacity-45 cursor-pointer"
            >
              <Video className="h-4 w-4" />
              <span>
                {isConverting ? 'Конвертация...' : 'Сконвертировать под выбранные пропорции'}
              </span>
            </button>

            {outputBlob && outputUrl && (
              <div className="rounded-lg border border-[#66c0f4]/35 bg-[#0b0e14] p-3.5 space-y-3">
                <img
                  src={outputUrl}
                  alt="Готовый файл витрины"
                  className="mx-auto max-h-[200px] rounded object-contain"
                />
                <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                  <span className="text-[#9aa5b4]">
                    {metaWidth}×{metaHeight} px · {formatFileSizeMb(outputBlob.size)}
                  </span>
                  <span
                    className={
                      outputBlob.size < STEAM_GIF_LIMIT_BYTES
                        ? 'text-[#22c55e]'
                        : 'text-[#f59e0b]'
                    }
                  >
                    {outputBlob.size < STEAM_GIF_LIMIT_BYTES ? '< 5 МБ (ОК)' : '> 5 МБ'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    saveAs(
                      outputBlob,
                      `${title.trim().replace(/[^a-zA-Z0-9а-яА-Я_-]+/g, '_') || 'steam_showcase'}.gif`
                    )
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-[#1e2430] px-3 py-2 text-xs font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  <span>Скачать готовый GIF</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Step-by-step upload guide & console snippet */}
        <div className="xl:col-span-6 space-y-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#151922] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-white">
                Пошаговая инструкция загрузки без YouTube
              </h2>
            </div>

            <div className="space-y-3">
              {[
                {
                  step: '01',
                  text: 'Выберите тип слота для подмены: иллюстрация (5) для витрины иллюстраций/видео или скриншот (11).',
                },
                {
                  step: '02',
                  text: 'Откройте в браузере страницу загрузки иллюстраций Steam (steamcommunity.com/sharedfiles/edititem/767/3/) и прикрепите готовый файл.',
                },
                {
                  step: '03',
                  text: 'Откройте консоль разработчика (F12 → Console), вставьте сгенерированную команду ниже и нажмите Enter.',
                },
                {
                  step: '04',
                  text: 'Укажите название, отметьте подтверждение авторства и нажмите «Сохранить и продолжить».',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="flex gap-3 rounded-lg border border-white/[0.06] bg-[#0b0e14] px-3.5 py-3"
                >
                  <span className="font-mono text-xs font-semibold text-[#66c0f4] shrink-0">
                    {item.step}.
                  </span>
                  <p className="text-xs leading-relaxed text-[#e2e8f0]">{item.text}</p>
                </div>
              ))}
            </div>

            <div className="space-y-2 pt-2 border-t border-white/[0.06]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#9aa5b4]">Тип файла (file_type)</span>
                <div className="flex gap-1 rounded-md bg-[#0b0e14] p-0.5">
                  <button
                    type="button"
                    onClick={() => setSpoofFileType('5')}
                    className={`rounded px-2.5 py-1 text-xs cursor-pointer ${
                      spoofFileType === '5'
                        ? 'bg-[#1e2430] text-[#66c0f4]'
                        : 'text-[#9aa5b4] hover:text-white'
                    }`}
                  >
                    Иллюстрация (5)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpoofFileType('11')}
                    className={`rounded px-2.5 py-1 text-xs cursor-pointer ${
                      spoofFileType === '11'
                        ? 'bg-[#1e2430] text-[#66c0f4]'
                        : 'text-[#9aa5b4] hover:text-white'
                    }`}
                  >
                    Скриншот (11)
                  </button>
                </div>
              </div>

              <div className="relative rounded-lg border border-white/[0.1] bg-[#0b0e14] p-3.5">
                <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-[#66c0f4]">
                  {consoleSnippet}
                </pre>
                <button
                  type="button"
                  onClick={() => void copyText('snippet', consoleSnippet)}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-[#1e2430] border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-white hover:border-[#66c0f4]/50 cursor-pointer"
                >
                  {copiedKey === 'snippet' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#22c55e]" />
                      <span>Скопировано</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Копировать команду</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
