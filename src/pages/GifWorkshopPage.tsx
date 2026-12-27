import { useEffect, useMemo, useRef, useState } from 'react';
import { saveAs } from 'file-saver';
import JSZip from 'jszip';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  HardDrive,
  Minimize2,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ShowcaseMode, WorkshopRows } from '../types/builder';
import type { PageId } from '../types/navigation';
import {
  CONTOUR_EFFECT_OPTIONS,
  CONTOUR_SWATCHES,
  DEFAULT_CONTOUR_SETTINGS,
  drawContourEffect,
  type ContourEffectSettings,
} from '../utils/contourEffects';
import {
  STEAM_GIF_LIMIT_BYTES,
  buildCssFilterString,
  computeCropDrawParams,
  decodeGifFrames,
  formatFileSizeMb,
  probeSingleThreadFfmpeg,
  sliceMediaToGifZip,
  type ColorFilters,
  type CropFitMode,
  type DecodedGifResult,
  type SlicedSlotResult,
} from '../utils/gifEngine';
import {
  clearVideoHandoff,
  getVideoHandoff,
  setBuilderImageHandoff,
  setBuilderShowcaseBatchHandoff,
  setGifCompressorHandoff,
} from '../utils/mediaHandoff';
import {
  STEAM_GRID,
  clampShowcaseHeight,
  getShowcaseBounds,
  getShowcaseSlots,
} from '../utils/steamGeometry';
import { buildSteamUploadReadme } from '../utils/studioExport';

interface GifWorkshopPageProps {
  onNavigate: (pageId: PageId) => void;
}

type SliceMode = 'workshop' | 'artwork' | 'triple' | 'featured';

const FPS_OPTIONS = [10, 15, 24, 30] as const;

const DEFAULT_FILTERS: ColorFilters = {
  brightness: 1,
  contrast: 1,
  saturate: 1,
};

interface LoadedMedia {
  type: 'video' | 'gif' | 'image';
  name: string;
  sizeBytes?: number;
  url: string;
  width: number;
  height: number;
  durationSec: number;
  decodedGif?: DecodedGifResult;
  imageEl?: HTMLImageElement;
}

function formatTimecode(totalSec: number, showTenths = false): string {
  const safe = Math.max(0, Number.isFinite(totalSec) ? totalSec : 0);
  const rounded = showTenths ? Math.round(safe * 10) / 10 : Math.floor(safe);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  const wholeSec = Math.floor(seconds);
  const tenths = showTenths ? Math.round((seconds - wholeSec) * 10) : 0;
  const secStr = String(wholeSec).padStart(2, '0');
  const suffix = showTenths && tenths > 0 ? `.${tenths}` : '';
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${secStr}${suffix}`;
  }
  return `${minutes}:${secStr}${suffix}`;
}

function splitTimeParts(totalSec: number): { hours: number; minutes: number; seconds: number } {
  const safe = Math.max(0, Number.isFinite(totalSec) ? totalSec : 0);
  const rounded = Math.round(safe * 10) / 10;
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = Number((rounded - hours * 3600 - minutes * 60).toFixed(1));
  return { hours, minutes, seconds };
}

function combineTimeParts(
  hours: number,
  minutes: number,
  seconds: number,
  minSec: number,
  maxSec: number
): number {
  const h = Math.max(0, Number.isFinite(hours) ? Math.floor(hours) : 0);
  const m = Math.max(0, Number.isFinite(minutes) ? Math.floor(minutes) : 0);
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const raw = h * 3600 + m * 60 + s;
  const clamped = Math.max(minSec, Math.min(maxSec, raw));
  return Number(clamped.toFixed(1));
}

interface WorkshopSessionState {
  media: LoadedMedia | null;
  playerTime: number;
  sliceMode: SliceMode;
  workshopRows: WorkshopRows;
  outputHeight: number;
  cropMode: 'fit-showcase' | 'steam-1920';
  fitMode: CropFitMode;
  cropZoom: number;
  panX: number;
  panY: number;
  startSec: number;
  endSec: number;
  fps: number;
  maxColors: number;
  filters: ColorFilters;
  contourEffect: ContourEffectSettings;
  results: SlicedSlotResult[];
  zipBlob: Blob | null;
  ownedUrls: string[];
}

// Module-level session store so switching tabs never drops loaded media or sliced results
let savedWorkshopSession: WorkshopSessionState | null = null;

function SlotContourOverlay({
  width,
  height,
  settings,
}: {
  width: number;
  height: number;
  settings: ContourEffectSettings;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || settings.mode === 'none' || settings.intensity <= 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const startedAt = performance.now();
    const render = (now: number) => {
      const cw = Math.max(16, Math.round(canvas.clientWidth || width));
      const ch = Math.max(16, Math.round(canvas.clientHeight || height));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      ctx.clearRect(0, 0, cw, ch);
      drawContourEffect(ctx, cw, ch, settings, (now - startedAt) / 1000);
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [width, height, settings]);

  if (settings.mode === 'none' || settings.intensity <= 0) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}

export function GifWorkshopPage({ onNavigate }: GifWorkshopPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const initialSession = savedWorkshopSession;
  const ownedUrlsRef = useRef<string[]>(initialSession?.ownedUrls ?? []);

  const [media, setMedia] = useState<LoadedMedia | null>(initialSession?.media ?? null);
  const [playerTime, setPlayerTime] = useState(initialSession?.playerTime ?? 0);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isLoadingMedia, setIsLoadingMedia] = useState(false);
  const [engineNote, setEngineNote] = useState(
    'Однопоточный режим (gifenc + gifuct-js) · работает на GitHub Pages без COOP/COEP'
  );

  // Slicing configuration
  const [sliceMode, setSliceMode] = useState<SliceMode>(initialSession?.sliceMode ?? 'artwork');
  const [workshopRows, setWorkshopRows] = useState<WorkshopRows>(initialSession?.workshopRows ?? 1);
  const [outputHeight, setOutputHeight] = useState<number>(initialSession?.outputHeight ?? 600);
  const [cropMode, setCropMode] = useState<'fit-showcase' | 'steam-1920'>(
    initialSession?.cropMode ?? 'fit-showcase'
  );
  const [fitMode, setFitMode] = useState<CropFitMode>(initialSession?.fitMode ?? 'cover');
  const [cropZoom, setCropZoom] = useState<number>(initialSession?.cropZoom ?? 1);
  const [panX, setPanX] = useState<number>(initialSession?.panX ?? 0);
  const [panY, setPanY] = useState<number>(initialSession?.panY ?? 0);
  const [startSec, setStartSec] = useState(initialSession?.startSec ?? 0);
  const [endSec, setEndSec] = useState(initialSession?.endSec ?? 3);
  const [fps, setFps] = useState<number>(initialSession?.fps ?? 15);
  const [maxColors, setMaxColors] = useState<number>(initialSession?.maxColors ?? 200);
  const [filters, setFilters] = useState<ColorFilters>(initialSession?.filters ?? DEFAULT_FILTERS);
  const [contourEffect, setContourEffect] = useState<ContourEffectSettings>(
    initialSession?.contourEffect ?? DEFAULT_CONTOUR_SETTINGS
  );

  // Processing & output state
  const [isSlicing, setIsSlicing] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [results, setResults] = useState<SlicedSlotResult[]>(initialSession?.results ?? []);
  const [zipBlob, setZipBlob] = useState<Blob | null>(initialSession?.zipBlob ?? null);
  const [lastZipFilename, setLastZipFilename] = useState<string>('');

  const trackUrl = (url: string) => {
    ownedUrlsRef.current.push(url);
  };

  // Persist current session in memory across navigation (do NOT revoke blob URLs on unmount)
  useEffect(() => {
    savedWorkshopSession = {
      media,
      playerTime,
      sliceMode,
      workshopRows,
      outputHeight,
      cropMode,
      fitMode,
      cropZoom,
      panX,
      panY,
      startSec,
      endSec,
      fps,
      maxColors,
      filters,
      contourEffect,
      results,
      zipBlob,
      ownedUrls: ownedUrlsRef.current,
    };
  }, [
    media,
    playerTime,
    sliceMode,
    workshopRows,
    outputHeight,
    cropMode,
    fitMode,
    cropZoom,
    panX,
    panY,
    startSec,
    endSec,
    fps,
    maxColors,
    filters,
    contourEffect,
    results,
    zipBlob,
  ]);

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
      ownedUrlsRef.current = ownedUrlsRef.current.filter((u) => u !== r.url);
    }
    setResults([]);
    setZipBlob(null);
    setLastZipFilename('');
  };

  const handleLoadFile = async (file: File) => {
    setErrorMsg(null);
    clearResults();
    if (media?.url) {
      URL.revokeObjectURL(media.url);
      ownedUrlsRef.current = ownedUrlsRef.current.filter((u) => u !== media.url);
    }
    setIsLoadingMedia(true);

    try {
      const isGif =
        file.type === 'image/gif' || /\.gif$/i.test(file.name);
      const isImage =
        !isGif &&
        (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(file.name));
      const isVideo =
        file.type.startsWith('video/') || /\.(mp4|webm|mov|ogg|m4v)$/i.test(file.name);

      if (!isGif && !isVideo && !isImage) {
        throw new Error('Поддерживаются видео (.mp4, .webm, .mov), анимации (.gif) и картинки (.png, .jpg, .webp).');
      }

      const objectUrl = URL.createObjectURL(file);
      trackUrl(objectUrl);

      if (isImage) {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new window.Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Браузер не смог прочитать это изображение.'));
          el.src = objectUrl;
        });
        setMedia({
          type: 'image',
          name: file.name,
          sizeBytes: file.size,
          url: objectUrl,
          width: img.naturalWidth || 1920,
          height: img.naturalHeight || 1080,
          durationSec: 0,
          imageEl: img,
        });
        return;
      }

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
  const rawFrameCount = Math.round(trimmedDuration * fps);
  const estimatedFrames = Math.max(1, Math.min(180, rawFrameCount));
  const isFrameCapped = rawFrameCount > 180;

  const startParts = useMemo(() => splitTimeParts(startSec), [startSec]);
  const endParts = useMemo(() => splitTimeParts(endSec), [endSec]);
  const showHours = (media?.durationSec ?? 0) >= 3600;

  const sizeEstimates = useMemo(() => {
    if (!media || media.type === 'image' || media.durationSec <= 0) return null;
    const sourceSliceBytes = media.sizeBytes
      ? (media.sizeBytes / media.durationSec) * trimmedDuration
      : null;

    // Heuristic LZW GIF estimate per slot calibrated against real game video exports (~0.34 B/px/frame at 200 colors)
    const colorFactor = Math.pow(maxColors / 256, 0.55);
    const bytesPerPxPerFrame = 0.39 * colorFactor;
    let totalGifBytes = 0;
    let maxSlotGifBytes = 0;
    let maxSlotLabel = '';
    for (const slot of slots) {
      const est = Math.max(
        1024,
        Math.round(slot.width * slot.height * estimatedFrames * bytesPerPxPerFrame)
      );
      totalGifBytes += est;
      if (est > maxSlotGifBytes) {
        maxSlotGifBytes = est;
        maxSlotLabel = `${Math.round(slot.width)}×${Math.round(slot.height)}`;
      }
    }

    return {
      sourceSliceBytes,
      totalGifBytes,
      maxSlotGifBytes,
      maxSlotLabel,
      likelyOverSteamLimit: maxSlotGifBytes >= STEAM_GIF_LIMIT_BYTES,
    };
  }, [media, trimmedDuration, slots, estimatedFrames, maxColors]);

  const seekPreviewVideo = (sec: number) => {
    const v = previewVideoRef.current;
    if (!v || !media || media.type !== 'video') return;
    const target = Math.max(0, Math.min(media.durationSec, sec));
    v.currentTime = target;
    setPlayerTime(target);
  };

  const applyRangeStart = (nextSec: number) => {
    if (!media) return;
    const maxStart = Math.max(0, Number((media.durationSec - 0.1).toFixed(1)));
    const clamped = Number(Math.max(0, Math.min(maxStart, nextSec)).toFixed(1));
    const span = Math.max(0.5, Math.min(10, endSec - startSec || 4));
    setStartSec(clamped);
    if (clamped >= endSec) {
      setEndSec(Number(Math.min(media.durationSec, clamped + span).toFixed(1)));
    }
  };

  const applyRangeEnd = (nextSec: number) => {
    if (!media) return;
    const minEnd = Math.min(media.durationSec, 0.1);
    const clamped = Number(Math.max(minEnd, Math.min(media.durationSec, nextSec)).toFixed(1));
    const span = Math.max(0.5, Math.min(10, endSec - startSec || 4));
    setEndSec(clamped);
    if (clamped <= startSec) {
      setStartSec(Number(Math.max(0, clamped - span).toFixed(1)));
    }
  };

  const handleRunSlice = async () => {
    if (!media) return;
    setErrorMsg(null);
    clearResults();
    setIsSlicing(true);
    setProgress({ percent: 2, label: 'Инициализация нарезки...' });

    try {
      if (media.type === 'image' && media.imageEl) {
        setProgress({ percent: 20, label: 'Нарезка изображения в PNG...' });
        const img = media.imageEl;
        const zip = new JSZip();
        const sliced: SlicedSlotResult[] = [];
        const bgDisplayH = (media.height / Math.max(1, media.width)) * STEAM_GRID.BG_WIDTH;

        const masterW = cropMode === 'steam-1920' ? STEAM_GRID.BG_WIDTH : bounds.width;
        const masterH = cropMode === 'steam-1920' ? Math.max(bgDisplayH, bounds.y + bounds.height) : bounds.height;
        const master = document.createElement('canvas');
        master.width = Math.round(masterW);
        master.height = Math.round(masterH);
        const mCtx = master.getContext('2d');
        if (!mCtx) throw new Error('Не удалось создать Canvas.');
        mCtx.fillStyle = '#0b0e14';
        mCtx.fillRect(0, 0, master.width, master.height);
        mCtx.filter = cssFilter;

        if (cropMode === 'steam-1920') {
          mCtx.drawImage(img, 0, 0, STEAM_GRID.BG_WIDTH, bgDisplayH);
        } else {
          const draw = computeCropDrawParams(
            bounds.width,
            bounds.height,
            media.width,
            media.height,
            { fitMode, cropZoom, panX, panY }
          );
          mCtx.drawImage(img, draw.dx, draw.dy, draw.drawW, draw.drawH);
        }
        mCtx.filter = 'none';

        for (let i = 0; i < slots.length; i++) {
          const slot = slots[i];
          const sc = document.createElement('canvas');
          sc.width = Math.round(slot.width);
          sc.height = Math.round(slot.height);
          const sCtx = sc.getContext('2d');
          if (!sCtx) continue;
          const sx = cropMode === 'steam-1920' ? slot.x : slot.x - bounds.x;
          const sy = cropMode === 'steam-1920' ? slot.y : slot.y - bounds.y;
          sCtx.drawImage(master, sx, sy, slot.width, slot.height, 0, 0, slot.width, slot.height);
          if (contourEffect.mode !== 'none' && contourEffect.intensity > 0) {
            drawContourEffect(sCtx, sc.width, sc.height, contourEffect, 0);
          }

          const blob = await new Promise<Blob>((resolve, reject) => {
            sc.toBlob((b) => (b ? resolve(b) : reject(new Error('Ошибка создания PNG.'))), 'image/png');
          });
          const url = URL.createObjectURL(blob);
          trackUrl(url);
          zip.file(slot.filename, blob);
          sliced.push({
            id: slot.id,
            label: slot.label,
            filename: slot.filename,
            width: slot.width,
            height: slot.height,
            blob,
            url,
            sizeBytes: blob.size,
          });
        }

        const zipFilename = `showcaselab-slice-${sliceMode}.zip`;
        const readme = buildSteamUploadReadme({
          zipFilename,
          mode: sliceMode as ShowcaseMode,
          workshopRows,
          isGif: false,
          slots,
          files: sliced.map((s) => ({
            name: s.filename,
            sizeBytes: s.sizeBytes,
            overLimit: s.sizeBytes >= STEAM_GIF_LIMIT_BYTES,
          })),
        });
        zip.file('README.txt', readme);

        setProgress({ percent: 90, label: 'Упаковка ZIP...' });
        const archive = await zip.generateAsync({ type: 'blob' });
        setResults(sliced);
        setZipBlob(archive);
        setLastZipFilename(zipFilename);
        setProgress({ percent: 100, label: 'Готово — выберите действие ниже' });
        return;
      }

      const zipFilename = `showcaselab-gif-${sliceMode}.zip`;
      const { slots: sliced, zipBlob: archive } = await sliceMediaToGifZip({
        sourceType: media.type === 'video' ? 'video' : 'gif',
        videoUrl: media.type === 'video' ? media.url : undefined,
        decodedGif: media.decodedGif,
        sourceWidth: media.width,
        sourceHeight: media.height,
        slots,
        cropMode,
        fitMode,
        cropZoom,
        panX,
        panY,
        startSec,
        endSec,
        fps,
        filters,
        maxColors,
        contourEffect,
        buildReadme: (files) =>
          buildSteamUploadReadme({
            zipFilename,
            mode: sliceMode as ShowcaseMode,
            workshopRows,
            isGif: true,
            slots,
            files: files.map((s) => ({
              name: s.filename,
              sizeBytes: s.sizeBytes,
              overLimit: s.sizeBytes >= STEAM_GIF_LIMIT_BYTES,
            })),
          }),
        onProgress: (percent, label) => setProgress({ percent, label }),
      });

      setResults(sliced);
      setZipBlob(archive);
      setLastZipFilename(zipFilename);
      setProgress({ percent: 100, label: 'Готово — выберите действие ниже' });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Ошибка при нарезке медиа.'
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

  const handleSendSlotToBuilder = (slot: SlicedSlotResult) => {
    const isAnimatedGif =
      /\.gif$/i.test(slot.filename) || /image\/gif/i.test(slot.blob.type);
    const slotIdx = slots.findIndex((s) => s.id === slot.id);
    setBuilderImageHandoff({
      name: slot.filename,
      blob: slot.blob,
      width: slot.width,
      height: slot.height,
      isAnimatedGif,
      sourceSliceFormat: {
        mode: sliceMode as Exclude<ShowcaseMode, 'avatar'>,
        workshopRows,
        showcaseHeight: outputHeight,
        slotIndex: slotIdx >= 0 ? slotIdx : undefined,
        slotId: slot.id,
        slotCount: results.length,
      },
    });
    onNavigate('builder');
  };

  const handleSendAllSlotsToBuilder = () => {
    if (results.length === 0) return;
    setBuilderShowcaseBatchHandoff({
      mode: sliceMode as Exclude<ShowcaseMode, 'avatar'>,
      workshopRows,
      showcaseHeight: outputHeight,
      slots: results.map((r, idx) => {
        const matchedIdx = slots.findIndex((s) => s.id === r.id);
        const matched = matchedIdx >= 0 ? slots[matchedIdx] : undefined;
        return {
          name: r.filename,
          blob: r.blob,
          width: r.width,
          height: r.height,
          isAnimatedGif: /\.gif$/i.test(r.filename) || /image\/gif/i.test(r.blob.type),
          slotX: matched?.x ?? 492,
          slotY: matched?.y ?? 262,
          slotIndex: matchedIdx >= 0 ? matchedIdx : idx,
          slotId: matched?.id ?? r.id,
        };
      }),
    });
    onNavigate('builder');
  };

  const handleClearMedia = () => {
    clearResults();
    clearVideoHandoff();
    for (const u of ownedUrlsRef.current) {
      URL.revokeObjectURL(u);
    }
    ownedUrlsRef.current = [];
    savedWorkshopSession = null;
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
            <span>Нарезка медиа · Без фона · Локально в браузере</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Нарезка видео, GIF и картинок на слоты Steam
          </h1>
          <p className="text-sm text-[#9aa5b4] max-w-2xl">
            Загрузите любой файл без участия фона Steam и нарежьте его в точные размеры витрины (PNG или GIF). {engineNote}.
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
        accept="video/mp4,video/webm,video/quicktime,.mov,image/gif,image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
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
              : 'Перетащите видео (.mp4, .webm, .mov), .gif или картинку (.png, .jpg, .webp)'}
          </p>
          <p className="mt-2 text-sm text-[#9aa5b4]">
            Прямая нарезка без фона Steam. Без отправки на сервер и без ограничения размера.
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
                  {media.type === 'video' ? 'Видео' : media.type === 'image' ? 'Картинка' : 'GIF'} · {media.width}×{media.height} px
                  {media.type !== 'image'
                    ? media.durationSec >= 60
                      ? ` · ${formatTimecode(media.durationSec)} (${media.durationSec.toFixed(1)} с)`
                      : ` · ${media.durationSec.toFixed(1)} с`
                    : ''}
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

            {/* Filtered live preview + overlay locked accurately to actual media aspect ratio */}
            <div className="relative flex min-h-[260px] items-center justify-center overflow-hidden rounded-xl border border-white/[0.08] bg-[#0b0e14] p-4">
              {(() => {
                const bgDisplayH = (media.height / Math.max(1, media.width)) * STEAM_GRID.BG_WIDTH;
                const draw =
                  cropMode === 'steam-1920'
                    ? { dx: 0, dy: 0, drawW: STEAM_GRID.BG_WIDTH, drawH: bgDisplayH }
                    : computeCropDrawParams(
                        bounds.width,
                        bounds.height,
                        media.width,
                        media.height,
                        { fitMode, cropZoom, panX, panY }
                      );

                // Express the showcase crop box in % of the rendered source media box
                const cropLeftPct = (-draw.dx / draw.drawW) * 100;
                const cropTopPct = (-draw.dy / draw.drawH) * 100;
                const cropWidthPct = (bounds.width / draw.drawW) * 100;
                const cropHeightPct = (bounds.height / draw.drawH) * 100;
                const showLetterboxNote =
                  cropMode === 'fit-showcase' && (cropWidthPct > 100.5 || cropHeightPct > 100.5);

                return (
                  <div className="relative flex w-full flex-col items-center gap-2">
                    <div className="relative inline-block max-w-full">
                      {media.type === 'video' ? (
                        <video
                          ref={previewVideoRef}
                          src={media.url}
                          controls
                          muted
                          loop
                          playsInline
                          onTimeUpdate={(e) => setPlayerTime(e.currentTarget.currentTime)}
                          onLoadedMetadata={(e) => setPlayerTime(e.currentTarget.currentTime)}
                          style={{ filter: cssFilter }}
                          className="block max-h-[420px] max-w-full h-auto w-auto rounded"
                        />
                      ) : (
                        <img
                          src={media.url}
                          alt={media.name}
                          style={{ filter: cssFilter }}
                          className="block max-h-[420px] max-w-full h-auto w-auto rounded"
                        />
                      )}

                      {/* Exact slice guide overlay aligned pixel-for-pixel with rendered media */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0"
                      >
                        {cropMode === 'steam-1920' ? (
                          slots.map((slot) => (
                            <div
                              key={slot.id}
                              style={{
                                left: `${(slot.x / STEAM_GRID.BG_WIDTH) * 100}%`,
                                top: `${(slot.y / bgDisplayH) * 100}%`,
                                width: `${(slot.width / STEAM_GRID.BG_WIDTH) * 100}%`,
                                height: `${(slot.height / bgDisplayH) * 100}%`,
                              }}
                              className="absolute overflow-hidden border border-dashed border-[#66c0f4] bg-[#66c0f4]/5 p-1 flex items-start justify-start"
                            >
                              <SlotContourOverlay
                                width={slot.width}
                                height={slot.height}
                                settings={contourEffect}
                              />
                              <span className="relative z-10 rounded bg-[#0b0e14]/85 px-1 py-0.5 font-mono text-[9px] text-[#66c0f4]">
                                {slot.label}
                              </span>
                            </div>
                          ))
                        ) : (
                          <div
                            className="absolute"
                            style={{
                              left: `${cropLeftPct}%`,
                              top: `${cropTopPct}%`,
                              width: `${cropWidthPct}%`,
                              height: `${cropHeightPct}%`,
                              boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.5)',
                            }}
                          >
                            {slots.map((slot) => (
                              <div
                                key={slot.id}
                                style={{
                                  left: `${((slot.x - bounds.x) / bounds.width) * 100}%`,
                                  top: `${((slot.y - bounds.y) / bounds.height) * 100}%`,
                                  width: `${(slot.width / bounds.width) * 100}%`,
                                  height: `${(slot.height / bounds.height) * 100}%`,
                                }}
                                className="absolute overflow-hidden border border-dashed border-[#66c0f4] bg-[#66c0f4]/5 p-1 flex items-start justify-start"
                              >
                                <SlotContourOverlay
                                  width={slot.width}
                                  height={slot.height}
                                  settings={contourEffect}
                                />
                                <span className="relative z-10 rounded bg-[#0b0e14]/85 px-1 py-0.5 font-mono text-[9px] text-[#66c0f4]">
                                  {slot.label} {slot.width}×{slot.height}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {showLetterboxNote && (
                      <p className="text-[11px] text-[#9bd6f8] text-center">
                        Изображение вписано целиком без обрезки — пустые поля заполнятся тёмным фоном.
                      </p>
                    )}
                  </div>
                );
              })()}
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
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-lg bg-[#0b0e14] p-1">
                {(
                  [
                    { id: 'artwork', label: 'Иллюстрации' },
                    { id: 'triple', label: 'Тройная' },
                    { id: 'workshop', label: 'Мастерская' },
                    { id: 'featured', label: 'Избранная' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSliceMode(item.id)}
                    className={`rounded-md py-2 px-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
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

              {cropMode === 'fit-showcase' && (
                <div className="space-y-2.5 rounded-lg border border-white/[0.08] bg-[#0b0e14]/70 p-3 mt-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setFitMode('cover');
                        setCropZoom(1);
                        setPanX(0);
                        setPanY(0);
                      }}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                        fitMode === 'cover'
                          ? 'border-[#66c0f4]/50 bg-[#66c0f4]/15 text-[#9bd6f8]'
                          : 'border-white/[0.08] bg-[#151922] text-[#9aa5b4] hover:text-white'
                      }`}
                    >
                      Заполнить
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFitMode('contain');
                        setCropZoom(1);
                        setPanX(0);
                        setPanY(0);
                      }}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                        fitMode === 'contain'
                          ? 'border-[#66c0f4]/50 bg-[#66c0f4]/15 text-[#9bd6f8]'
                          : 'border-white/[0.08] bg-[#151922] text-[#9aa5b4] hover:text-white'
                      }`}
                    >
                      Вписать целиком
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[#9aa5b4]">
                      <span>Масштаб / зум</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums text-white">
                          {Math.round(cropZoom * 100)}%
                        </span>
                        {(cropZoom !== 1 || panX !== 0 || panY !== 0) && (
                          <button
                            type="button"
                            onClick={() => {
                              setCropZoom(1);
                              setPanX(0);
                              setPanY(0);
                            }}
                            className="text-[10px] text-[#66c0f4] hover:text-white cursor-pointer"
                            title="Сбросить масштаб и смещение"
                          >
                            Сброс
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.5}
                      step={0.05}
                      value={cropZoom}
                      onChange={(e) => setCropZoom(Number(e.target.value))}
                      className="w-full accent-[#66c0f4]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[10px] text-[#9aa5b4]">
                        <span>Сдвиг X</span>
                        <span className="font-mono tabular-nums text-white">
                          {Math.round(panX * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-1}
                        max={1}
                        step={0.02}
                        value={panX}
                        onChange={(e) => setPanX(Number(e.target.value))}
                        className="w-full accent-[#66c0f4]"
                      />
                    </div>
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[10px] text-[#9aa5b4]">
                        <span>Сдвиг Y</span>
                        <span className="font-mono tabular-nums text-white">
                          {Math.round(panY * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-1}
                        max={1}
                        step={0.02}
                        value={panY}
                        onChange={(e) => setPanY(Number(e.target.value))}
                        className="w-full accent-[#66c0f4]"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Animation-only controls (hidden for static images) */}
            {media.type !== 'image' && (
              <>
                {/* Timeline trim */}
                <div className="space-y-3 border-t border-white/[0.06] pt-4">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-white">
                      <Clock className="h-3.5 w-3.5 text-[#66c0f4]" />
                      Обрезка таймлайна
                    </span>
                    <span className="font-mono tabular-nums text-[#66c0f4]">
                      {trimmedDuration >= 60
                        ? formatTimecode(trimmedDuration, true)
                        : `${trimmedDuration.toFixed(1)} с`}{' '}
                      · ~{estimatedFrames} кадров
                    </span>
                  </div>

                  {/* Visual timeline indicator */}
                  {media.durationSec > 0 && (
                    <div className="space-y-1">
                      <div
                        className="relative h-2.5 w-full overflow-hidden rounded-full bg-[#0b0e14] border border-white/[0.08] cursor-pointer"
                        title="Нажмите, чтобы перемотать видео к нужному месту"
                        onClick={(e) => {
                          if (media.type !== 'video') return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                          seekPreviewVideo(ratio * media.durationSec);
                        }}
                      >
                        <div
                          className="absolute inset-y-0 bg-[#66c0f4]/35 border-x border-[#66c0f4]"
                          style={{
                            left: `${Math.min(100, (startSec / media.durationSec) * 100)}%`,
                            width: `${Math.max(1.5, ((endSec - startSec) / media.durationSec) * 100)}%`,
                          }}
                        />
                        {media.type === 'video' && (
                          <div
                            className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_4px_rgba(255,255,255,0.85)]"
                            style={{
                              left: `${Math.max(0, Math.min(100, (playerTime / media.durationSec) * 100))}%`,
                            }}
                          />
                        )}
                      </div>
                      <div className="flex justify-between font-mono text-[10px] tabular-nums text-[#6f7b8a]">
                        <span>0:00</span>
                        {media.type === 'video' && (
                          <span className="text-[#9aa5b4]">
                            Плеер: {formatTimecode(playerTime)}
                          </span>
                        )}
                        <span>{formatTimecode(media.durationSec)}</span>
                      </div>
                    </div>
                  )}

                  {/* Start & End inputs split by (hours), minutes, seconds */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {/* Start */}
                    <div className="rounded-lg border border-white/[0.08] bg-[#0b0e14]/70 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-medium text-[#e2e8f0]">Начало</span>
                        {media.type === 'video' && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextStart = Number(Math.max(0, Math.min(media.durationSec - 0.1, playerTime)).toFixed(1));
                              setStartSec(nextStart);
                              if (endSec <= nextStart) {
                                setEndSec(Number(Math.min(media.durationSec, nextStart + 4).toFixed(1)));
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded bg-[#1e2430] px-1.5 py-0.5 font-mono text-[10px] text-[#66c0f4] hover:bg-[#66c0f4]/20 hover:text-white transition-colors cursor-pointer"
                            title="Установить начало по текущей позиции плеера"
                          >
                            <span>с {formatTimecode(playerTime)}</span>
                          </button>
                        )}
                      </div>
                      <div className={`grid gap-1.5 ${showHours ? 'grid-cols-3' : 'grid-cols-2'}`}>
                        {showHours && (
                          <label className="space-y-0.5 text-[10px] text-[#6f7b8a]">
                            <span>ч</span>
                            <input
                              type="number"
                              min={0}
                              max={Math.floor(media.durationSec / 3600)}
                              step={1}
                              value={startParts.hours}
                              onChange={(e) =>
                                applyRangeStart(
                                  combineTimeParts(
                                    Number(e.target.value),
                                    startParts.minutes,
                                    startParts.seconds,
                                    0,
                                    media.durationSec
                                  )
                                )
                              }
                              className="w-full rounded-md border border-white/[0.1] bg-[#0b0e14] px-2 py-1 font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
                            />
                          </label>
                        )}
                        <label className="space-y-0.5 text-[10px] text-[#6f7b8a]">
                          <span>мин</span>
                          <input
                            type="number"
                            min={0}
                            max={showHours ? 59 : Math.floor(media.durationSec / 60)}
                            step={1}
                            value={startParts.minutes}
                            onChange={(e) =>
                              applyRangeStart(
                                combineTimeParts(
                                  startParts.hours,
                                  Number(e.target.value),
                                  startParts.seconds,
                                  0,
                                  media.durationSec
                                )
                              )
                            }
                            className="w-full rounded-md border border-white/[0.1] bg-[#0b0e14] px-2 py-1 font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
                          />
                        </label>
                        <label className="space-y-0.5 text-[10px] text-[#6f7b8a]">
                          <span>сек</span>
                          <input
                            type="number"
                            min={0}
                            max={59.9}
                            step={0.1}
                            value={startParts.seconds}
                            onChange={(e) =>
                              applyRangeStart(
                                combineTimeParts(
                                  startParts.hours,
                                  startParts.minutes,
                                  Number(e.target.value),
                                  0,
                                  media.durationSec
                                )
                              )
                            }
                            className="w-full rounded-md border border-white/[0.1] bg-[#0b0e14] px-2 py-1 font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
                          />
                        </label>
                      </div>
                      <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-[#6f7b8a]">
                        <span>
                          {formatTimecode(startSec, true)} · {startSec.toFixed(1)} с
                        </span>
                        {media.type === 'video' && (
                          <button
                            type="button"
                            onClick={() => seekPreviewVideo(startSec)}
                            className="inline-flex items-center gap-0.5 text-[#9aa5b4] hover:text-[#66c0f4] cursor-pointer"
                            title="Перемотать плеер на начало фрагмента"
                          >
                            <Play className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* End */}
                    <div className="rounded-lg border border-white/[0.08] bg-[#0b0e14]/70 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-medium text-[#e2e8f0]">Конец</span>
                        {media.type === 'video' && (
                          <button
                            type="button"
                            onClick={() => applyRangeEnd(playerTime)}
                            className="inline-flex items-center gap-1 rounded bg-[#1e2430] px-1.5 py-0.5 font-mono text-[10px] text-[#66c0f4] hover:bg-[#66c0f4]/20 hover:text-white transition-colors cursor-pointer"
                            title="Установить конец по текущей позиции плеера"
                          >
                            <span>до {formatTimecode(playerTime)}</span>
                          </button>
                        )}
                      </div>
                      <div className={`grid gap-1.5 ${showHours ? 'grid-cols-3' : 'grid-cols-2'}`}>
                        {showHours && (
                          <label className="space-y-0.5 text-[10px] text-[#6f7b8a]">
                            <span>ч</span>
                            <input
                              type="number"
                              min={0}
                              max={Math.floor(media.durationSec / 3600)}
                              step={1}
                              value={endParts.hours}
                              onChange={(e) =>
                                applyRangeEnd(
                                  combineTimeParts(
                                    Number(e.target.value),
                                    endParts.minutes,
                                    endParts.seconds,
                                    0,
                                    media.durationSec
                                  )
                                )
                              }
                              className="w-full rounded-md border border-white/[0.1] bg-[#0b0e14] px-2 py-1 font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
                            />
                          </label>
                        )}
                        <label className="space-y-0.5 text-[10px] text-[#6f7b8a]">
                          <span>мин</span>
                          <input
                            type="number"
                            min={0}
                            max={showHours ? 59 : Math.floor(media.durationSec / 60)}
                            step={1}
                            value={endParts.minutes}
                            onChange={(e) =>
                              applyRangeEnd(
                                combineTimeParts(
                                  endParts.hours,
                                  Number(e.target.value),
                                  endParts.seconds,
                                  0,
                                  media.durationSec
                                )
                              )
                            }
                            className="w-full rounded-md border border-white/[0.1] bg-[#0b0e14] px-2 py-1 font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
                          />
                        </label>
                        <label className="space-y-0.5 text-[10px] text-[#6f7b8a]">
                          <span>сек</span>
                          <input
                            type="number"
                            min={0}
                            max={59.9}
                            step={0.1}
                            value={endParts.seconds}
                            onChange={(e) =>
                              applyRangeEnd(
                                combineTimeParts(
                                  endParts.hours,
                                  endParts.minutes,
                                  Number(e.target.value),
                                  0,
                                  media.durationSec
                                )
                              )
                            }
                            className="w-full rounded-md border border-white/[0.1] bg-[#0b0e14] px-2 py-1 font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
                          />
                        </label>
                      </div>
                      <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-[#6f7b8a]">
                        <span>
                          {formatTimecode(endSec, true)} · {endSec.toFixed(1)} с
                        </span>
                        {media.type === 'video' && (
                          <button
                            type="button"
                            onClick={() => seekPreviewVideo(endSec)}
                            className="inline-flex items-center gap-0.5 text-[#9aa5b4] hover:text-[#66c0f4] cursor-pointer"
                            title="Перемотать плеер на конец фрагмента"
                          >
                            <Play className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {isFrameCapped && (
                    <p className="text-[11px] text-amber-300">
                      Максимум 180 кадров за один экспорт — при текущей длине и {fps} FPS сохранятся первые ~{(180 / fps).toFixed(1)} с.
                    </p>
                  )}

                  {/* Estimated size of the selected fragment */}
                  {sizeEstimates && (
                    <div
                      className={`rounded-lg border px-3 py-2.5 space-y-1.5 text-[11px] ${
                        sizeEstimates.likelyOverSteamLimit
                          ? 'border-amber-500/35 bg-amber-500/10'
                          : 'border-white/[0.08] bg-[#0b0e14]/70'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-medium text-[#e2e8f0]">
                        <HardDrive className="h-3.5 w-3.5 text-[#66c0f4] shrink-0" />
                        <span>Ориентировочный размер фрагмента</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-0.5 font-mono text-[11px] tabular-nums">
                        {sizeEstimates.sourceSliceBytes !== null && (
                          <div>
                            <div className="font-sans text-[10px] text-[#9aa5b4]">
                              Часть исходника
                            </div>
                            <div className="text-white">
                              ~{formatFileSizeMb(sizeEstimates.sourceSliceBytes)}
                            </div>
                          </div>
                        )}
                        <div>
                          <div className="font-sans text-[10px] text-[#9aa5b4]">
                            GIF ({slots.length > 1 ? `макс. ${sizeEstimates.maxSlotLabel}` : sizeEstimates.maxSlotLabel})
                          </div>
                          <div
                            className={
                              sizeEstimates.likelyOverSteamLimit
                                ? 'text-amber-300'
                                : 'text-[#66c0f4]'
                            }
                          >
                            ~{formatFileSizeMb(sizeEstimates.maxSlotGifBytes)}
                          </div>
                        </div>
                        {slots.length > 1 && (
                          <div className="col-span-2 flex items-center justify-between border-t border-white/[0.06] pt-1 text-[10px] text-[#9aa5b4]">
                            <span className="font-sans">Все слоты ({slots.length} GIF) в архиве:</span>
                            <span className="text-[#e2e8f0]">
                              ~{formatFileSizeMb(sizeEstimates.totalGifBytes)}
                            </span>
                          </div>
                        )}
                      </div>
                      {sizeEstimates.likelyOverSteamLimit && (
                        <p className="text-[10px] leading-snug text-amber-200">
                          Вероятно превысит лимит Steam (5 МБ) — сократите длину, FPS или число цветов.
                        </p>
                      )}
                    </div>
                  )}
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
              </>
            )}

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

            {/* Animated contour / outline effects (NO frames) */}
            <div className="space-y-3 border-t border-white/[0.06] pt-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Sparkles className="h-3.5 w-3.5 text-[#66c0f4]" />
                  Обводка и анимация контура
                </span>
                <button
                  type="button"
                  onClick={() => setContourEffect(DEFAULT_CONTOUR_SETTINGS)}
                  className="inline-flex items-center gap-1 text-[11px] text-[#9aa5b4] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3 stroke-[2.2]" /> Сбросить
                </button>
              </div>
              <p className="text-[11px] leading-snug text-[#6f7b8a]">
                Только анимированная обводка по краю слота (без рамок). Чтобы вписать нарезку в фон и добавить рамку — перенесите её в Конструктор.
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {CONTOUR_EFFECT_OPTIONS.map((opt) => {
                  const active = contourEffect.mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.desc}
                      onClick={() =>
                        setContourEffect((prev) => ({ ...prev, mode: opt.id }))
                      }
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-[#66c0f4]/60 bg-[#66c0f4]/15 text-[#9bd6f8]'
                          : 'border-white/[0.08] bg-[#0b0e14] text-[#9aa5b4] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {contourEffect.mode !== 'none' && (
                <div className="space-y-3 rounded-lg border border-white/[0.08] bg-[#0b0e14]/70 p-3">
                  <div className="space-y-1.5">
                    <span className="block text-[11px] text-[#9aa5b4]">Основной цвет</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {CONTOUR_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() =>
                            setContourEffect((prev) => ({ ...prev, color: hex }))
                          }
                          aria-label={`Цвет обводки ${hex}`}
                          className={`h-5 w-5 rounded-full cursor-pointer ${
                            contourEffect.color === hex
                              ? 'ring-2 ring-white ring-offset-1 ring-offset-[#0b0e14]'
                              : 'border border-white/20'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                      <input
                        type="color"
                        value={contourEffect.color}
                        onChange={(e) =>
                          setContourEffect((prev) => ({ ...prev, color: e.target.value }))
                        }
                        className="h-5 w-6 rounded border border-white/20 bg-transparent cursor-pointer"
                        title="Свой цвет обводки"
                      />
                    </div>
                  </div>

                  {(contourEffect.mode === 'neon-wave' ||
                    contourEffect.mode === 'chrome-edge' ||
                    contourEffect.mode === 'soft-glow') && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#9aa5b4]">Второй цвет</span>
                      <div className="flex items-center gap-1.5">
                        {['#a78bfa', '#ec4899', '#38bdf8', '#22c55e', '#ffffff'].map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() =>
                              setContourEffect((prev) => ({ ...prev, secondaryColor: hex }))
                            }
                            aria-label={`Второй цвет ${hex}`}
                            className={`h-4 w-4 rounded-full cursor-pointer ${
                              contourEffect.secondaryColor === hex
                                ? 'ring-2 ring-white ring-offset-1 ring-offset-[#0b0e14]'
                                : 'border border-white/20'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        <input
                          type="color"
                          value={contourEffect.secondaryColor}
                          onChange={(e) =>
                            setContourEffect((prev) => ({
                              ...prev,
                              secondaryColor: e.target.value,
                            }))
                          }
                          className="h-4 w-5 rounded border border-white/20 bg-transparent cursor-pointer"
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#9aa5b4]">
                      <span>Толщина линии</span>
                      <span className="font-mono text-white">{contourEffect.width} px</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={14}
                      step={1}
                      value={contourEffect.width}
                      onChange={(e) =>
                        setContourEffect((prev) => ({ ...prev, width: Number(e.target.value) }))
                      }
                      className="w-full accent-[#66c0f4]"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#9aa5b4]">
                      <span>Яркость свечения</span>
                      <span className="font-mono text-white">{contourEffect.intensity}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={5}
                      value={contourEffect.intensity}
                      onChange={(e) =>
                        setContourEffect((prev) => ({
                          ...prev,
                          intensity: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-[#66c0f4]"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#9aa5b4]">
                      <span>Скорость анимации</span>
                      <span className="font-mono text-white">{contourEffect.speed.toFixed(1)}×</span>
                    </div>
                    <input
                      type="range"
                      min={0.3}
                      max={2.5}
                      step={0.1}
                      value={contourEffect.speed}
                      onChange={(e) =>
                        setContourEffect((prev) => ({ ...prev, speed: Number(e.target.value) }))
                      }
                      className="w-full accent-[#66c0f4]"
                    />
                  </div>
                </div>
              )}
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
                <span>{isSlicing ? 'Нарезка в процессе...' : 'Нарезать'}</span>
              </button>

              {results.length > 0 && zipBlob && (
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleSendAllSlotsToBuilder}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-white px-4 py-3 text-sm font-semibold text-[#0b0e14] hover:bg-[#e4e4e7] transition-colors cursor-pointer"
                    title="Отправить все фрагменты разом в одну витрину Конструктора с точным выравниванием по слотам"
                  >
                    <span>
                      {results.length > 1
                        ? `Перенести в конструктор (${results.length})`
                        : 'Перенести в конструктор'}
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      saveAs(
                        zipBlob,
                        lastZipFilename ||
                          `showcaselab-${media?.type === 'image' ? 'slice' : 'gif'}-${sliceMode}.zip`
                      )
                    }
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.16] bg-[#1e2430] px-4 py-3 text-sm font-semibold text-white hover:border-[#66c0f4]/60 hover:bg-[#252d3c] transition-colors cursor-pointer"
                  >
                    <Download className="h-4 w-4 shrink-0" />
                    <span>Скачать ZIP ({formatFileSizeMb(zipBlob.size)})</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Results grid showing every generated GIF slot */}
      {results.length > 0 && (
        <section className="space-y-4 border-t border-white/[0.08] pt-6">
          <div className="flex flex-wrap items-center gap-3">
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

                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => saveAs(slot.blob, slot.filename)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1e2430] px-2.5 py-1.5 text-xs font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>{/\.gif$/i.test(slot.filename) ? 'GIF' : 'PNG'}</span>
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
                      <button
                        type="button"
                        onClick={() => handleSendSlotToBuilder(slot)}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#66c0f4]/40 bg-[#66c0f4]/10 px-3 py-1.5 text-xs font-semibold text-[#9bd6f8] hover:bg-[#66c0f4]/20 hover:text-white transition-colors cursor-pointer"
                      >
                        <span>В конструктор</span>
                        <ArrowRight className="h-3.5 w-3.5" />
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
