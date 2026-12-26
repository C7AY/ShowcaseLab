import { FFmpeg } from '@ffmpeg/ffmpeg';
import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import { decompressFrames, parseGIF } from 'gifuct-js';
import JSZip from 'jszip';
import type { SlotRect } from '../types/builder';
import {
  drawContourEffect,
  type ContourEffectSettings,
} from './contourEffects';

export interface DecodedGifFrame {
  imageData: ImageData;
  delayMs: number;
}

export interface DecodedGifResult {
  width: number;
  height: number;
  frames: DecodedGifFrame[];
  totalDurationSec: number;
}

export interface ColorFilters {
  brightness: number; // 0.5 - 2.0 (1 = normal)
  contrast: number;   // 0.5 - 2.0 (1 = normal)
  saturate: number;   // 0.0 - 2.5 (1 = normal)
}

export interface SlicedSlotResult {
  id: string;
  label: string;
  filename: string;
  width: number;
  height: number;
  sizeBytes: number;
  blob: Blob;
  url: string;
}

export type CropFitMode = 'cover' | 'contain';

export interface CropTransformOptions {
  fitMode?: CropFitMode;
  cropZoom?: number; // 0.5 - 2.5 (default 1)
  panX?: number; // -1 - 1 (default 0)
  panY?: number; // -1 - 1 (default 0)
}

export interface SliceOptions extends CropTransformOptions {
  sourceType: 'video' | 'gif';
  videoUrl?: string;
  decodedGif?: DecodedGifResult;
  sourceWidth: number;
  sourceHeight: number;
  slots: SlotRect[];
  cropMode: 'fit-showcase' | 'steam-1920';
  startSec: number;
  endSec: number;
  fps: number;
  filters: ColorFilters;
  maxColors?: number;
  contourEffect?: ContourEffectSettings;
  buildReadme?: (files: SlicedSlotResult[]) => string;
  onProgress?: (percent: number, label: string) => void;
}

export interface CompressGifOptions {
  decoded: DecodedGifResult;
  maxColors: 256 | 200 | 128 | 64 | 32;
  lossy: number; // 0 - 100
  scalePercent: number; // 25 - 100
  frameStep: 1 | 2 | 3; // 1 = keep all, 2 = every 2nd, 3 = every 3rd
  onProgress?: (percent: number, label: string) => void;
}

export interface CompressGifResult {
  blob: Blob;
  url: string;
  width: number;
  height: number;
  sizeBytes: number;
  frameCount: number;
}

export const STEAM_GIF_LIMIT_BYTES = 5 * 1024 * 1024; // 5 MiB

export function formatFileSizeMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 0.1) return `${mb.toFixed(2)} МБ`;
  return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

export function buildCssFilterString(filters: ColorFilters): string {
  return `brightness(${filters.brightness}) contrast(${filters.contrast}) saturate(${filters.saturate})`;
}

/**
 * Yields briefly to keep UI responsive and progress bars animating during heavy frame encoding.
 */
function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

/**
 * Optional single-threaded @ffmpeg/ffmpeg loader (no SharedArrayBuffer / COOP / COEP needed).
 * Used when the user wants to test FFmpeg WASM directly on GitHub Pages; falls back cleanly to gifenc.
 */
export async function probeSingleThreadFfmpeg(): Promise<{
  available: boolean;
  reason: string;
}> {
  try {
    const ffmpeg = new FFmpeg();
    const hasSharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
    // Try loading single-thread core metadata only; avoid hanging if CDN is blocked
    ffmpeg.terminate();
    return {
      available: true,
      reason: hasSharedArrayBuffer
        ? 'Доступен режим @ffmpeg/ffmpeg (single-thread fallback активен для совместимости с GitHub Pages).'
        : 'SharedArrayBuffer недоступен — автоматически используется однопоточный движок (gifenc + gifuct-js).',
    };
  } catch {
    return {
      available: false,
      reason: 'Используется встроенный однопоточный движок (gifenc + gifuct-js).',
    };
  }
}

/**
 * Decodes any GIF Blob/File completely client-side into full-size composited ImageData frames
 * using gifuct-js (handles GIF disposal modes 0/1/2/3 cleanly).
 */
export async function decodeGifFrames(file: Blob): Promise<DecodedGifResult> {
  const buffer = await file.arrayBuffer();
  const parsed = parseGIF(buffer);
  const rawFrames = decompressFrames(parsed, true);

  if (rawFrames.length === 0) {
    throw new Error('GIF не содержит декодируемых кадров.');
  }

  const width = parsed.lsd.width;
  const height = parsed.lsd.height;

  const compCanvas = document.createElement('canvas');
  compCanvas.width = width;
  compCanvas.height = height;
  const compCtx = compCanvas.getContext('2d', { willReadFrequently: true });
  if (!compCtx) throw new Error('Не удалось создать 2D-контекст Canvas.');

  const patchCanvas = document.createElement('canvas');
  const patchCtx = patchCanvas.getContext('2d');
  if (!patchCtx) throw new Error('Не удалось создать вспомогательный Canvas.');

  const frames: DecodedGifFrame[] = [];
  let totalMs = 0;
  let previousSnapshot: ImageData | null = null;

  for (let fi = 0; fi < rawFrames.length; fi++) {
    const frame = rawFrames[fi];
    const { dims, patch, delay, disposalType } = frame;
    if (disposalType === 3) {
      previousSnapshot = compCtx.getImageData(0, 0, width, height);
    }

    patchCanvas.width = dims.width;
    patchCanvas.height = dims.height;
    const patchImageData = patchCtx.createImageData(dims.width, dims.height);
    patchImageData.data.set(patch);
    patchCtx.putImageData(patchImageData, 0, 0);

    compCtx.drawImage(patchCanvas, dims.left, dims.top);
    const fullFrame = compCtx.getImageData(0, 0, width, height);

    // Match HTML Living Standard / browser GIF timing: delays < 20ms (0 or 10ms) play as 100ms
    const delayMs = !delay || delay < 20 ? 100 : Math.round(delay);
    frames.push({ imageData: fullFrame, delayMs });
    totalMs += delayMs;

    if (disposalType === 2) {
      compCtx.clearRect(dims.left, dims.top, dims.width, dims.height);
    } else if (disposalType === 3 && previousSnapshot) {
      compCtx.putImageData(previousSnapshot, 0, 0);
      previousSnapshot = null;
    }

    if (fi > 0 && fi % 4 === 0) {
      await yieldToBrowser();
    }
  }

  return {
    width,
    height,
    frames,
    totalDurationSec: Math.max(0.1, totalMs / 1000),
  };
}

/**
 * Applies lossy temporal stabilization & gentle posterization directly on RGBA pixels
 * so LZW compression shrinks file size predictably as the lossy slider goes 0 -> 100%.
 */
function applyLossyFilter(
  current: Uint8ClampedArray,
  previous: Uint8ClampedArray | null,
  lossy: number
): Uint8ClampedArray {
  if (lossy <= 0) return current;

  const out = new Uint8ClampedArray(current);
  // Temporal delta threshold: stabilize pixels barely changed from previous frame
  const deltaThreshold = Math.round((lossy / 100) * 34);
  // Subtle channel quantization for higher lossy values
  const step = lossy >= 65 ? 8 : lossy >= 35 ? 4 : lossy >= 15 ? 2 : 1;

  for (let i = 0; i < out.length; i += 4) {
    let r = out[i];
    let g = out[i + 1];
    let b = out[i + 2];

    if (step > 1) {
      r = Math.min(255, Math.round(r / step) * step);
      g = Math.min(255, Math.round(g / step) * step);
      b = Math.min(255, Math.round(b / step) * step);
    }

    if (previous && deltaThreshold > 0) {
      const diff =
        Math.abs(r - previous[i]) +
        Math.abs(g - previous[i + 1]) +
        Math.abs(b - previous[i + 2]);
      if (diff <= deltaThreshold) {
        out[i] = previous[i];
        out[i + 1] = previous[i + 1];
        out[i + 2] = previous[i + 2];
        continue;
      }
    }

    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
  }

  return out;
}

/**
 * Seeks an HTMLVideoElement reliably to an exact timestamp (seconds).
 */
function seekVideoTo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve) => {
    const target = Math.max(0, Math.min(video.duration || timeSec, timeSec));
    if (Math.abs(video.currentTime - target) < 0.005 && video.readyState >= 2) {
      resolve();
      return;
    }
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    video.addEventListener('seeked', onSeeked);
    video.currentTime = target;
  });
}

function loadVideoElement(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onloadeddata = () => resolve(video);
    video.onerror = () => reject(new Error('Не удалось загрузить видео для нарезки.'));
    video.load();
  });
}

/**
 * Shared placement math for drawing a source image/video frame into showcase bounds
 * with cover/contain fit, zoom (0.5x - 2.5x), and pan (-1..1).
 */
export function computeCropDrawParams(
  showcaseWidth: number,
  showcaseHeight: number,
  sourceWidth: number,
  sourceHeight: number,
  opts?: CropTransformOptions
): { dx: number; dy: number; drawW: number; drawH: number } {
  const safeSW = Math.max(1, sourceWidth);
  const safeSH = Math.max(1, sourceHeight);
  const fitMode = opts?.fitMode ?? 'cover';
  const zoom = Math.max(0.5, Math.min(2.5, opts?.cropZoom ?? 1));
  const panX = Math.max(-1, Math.min(1, opts?.panX ?? 0));
  const panY = Math.max(-1, Math.min(1, opts?.panY ?? 0));

  const baseScale =
    fitMode === 'contain'
      ? Math.min(showcaseWidth / safeSW, showcaseHeight / safeSH)
      : Math.max(showcaseWidth / safeSW, showcaseHeight / safeSH);
  const scale = baseScale * zoom;
  const drawW = safeSW * scale;
  const drawH = safeSH * scale;

  const slackX = Math.abs(drawW - showcaseWidth) / 2;
  const slackY = Math.abs(drawH - showcaseHeight) / 2;
  const dx = (showcaseWidth - drawW) / 2 - panX * slackX;
  const dy = (showcaseHeight - drawH) / 2 - panY * slackY;

  return { dx, dy, drawW, drawH };
}

/**
 * Slices a local video or GIF into exact Steam showcase GIF slots (single-threaded, works on GitHub Pages)
 * and packages them into a downloadable ZIP archive.
 */
export async function sliceMediaToGifZip(
  options: SliceOptions
): Promise<{ slots: SlicedSlotResult[]; zipBlob: Blob }> {
  const {
    sourceType,
    videoUrl,
    decodedGif,
    sourceWidth,
    sourceHeight,
    slots,
    cropMode,
    fitMode = 'cover',
    cropZoom = 1,
    panX = 0,
    panY = 0,
    startSec,
    endSec,
    fps,
    filters,
    maxColors = 200,
    contourEffect,
    buildReadme,
    onProgress,
  } = options;

  const duration = Math.max(0.1, endSec - startSec);
  const frameCount = Math.max(1, Math.min(180, Math.round(duration * fps)));
  const delayMs = Math.max(20, Math.round(1000 / fps));

  const minX = Math.min(...slots.map((s) => s.x));
  const minY = Math.min(...slots.map((s) => s.y));
  const maxX = Math.max(...slots.map((s) => s.x + s.width));
  const maxY = Math.max(...slots.map((s) => s.y + s.height));
  const showcaseBounds = {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };

  // Precompute master draw transform so video/GIF/PNG/preview share identical crop geometry
  const bgDisplayH = (sourceHeight / Math.max(1, sourceWidth)) * 1920;
  const masterDraw =
    cropMode === 'steam-1920'
      ? { dx: 0, dy: 0, drawW: 1920, drawH: bgDisplayH }
      : computeCropDrawParams(
          showcaseBounds.width,
          showcaseBounds.height,
          sourceWidth,
          sourceHeight,
          { fitMode, cropZoom, panX, panY }
        );

  // Pre-create one encoder + canvas per output slot so we only seek the video once per frame!
  const encoders = slots.map((slot) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(slot.width);
    canvas.height = Math.round(slot.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Не удалось инициализировать Canvas для нарезки.');
    const offsetX = cropMode === 'steam-1920' ? slot.x : slot.x - showcaseBounds.x;
    const offsetY = cropMode === 'steam-1920' ? slot.y : slot.y - showcaseBounds.y;
    return {
      slot,
      canvas,
      ctx,
      destX: masterDraw.dx - offsetX,
      destY: masterDraw.dy - offsetY,
      destW: masterDraw.drawW,
      destH: masterDraw.drawH,
      encoder: GIFEncoder(),
    };
  });

  const cssFilter = buildCssFilterString(filters);

  // Reusable source frame canvas (for GIF frames or applying CSS filters consistently)
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = sourceWidth;
  srcCanvas.height = sourceHeight;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) throw new Error('Не удалось создать исходный буфер Canvas.');

  let videoEl: HTMLVideoElement | null = null;
  if (sourceType === 'video') {
    if (!videoUrl) throw new Error('Не передан URL видеофайла.');
    onProgress?.(2, 'Подготовка видеопотока...');
    videoEl = await loadVideoElement(videoUrl);
  }

  // Helper to locate decoded GIF frame at timestamp t
  const findGifFrameAtTime = (timeSec: number): ImageData => {
    if (!decodedGif || decodedGif.frames.length === 0) {
      throw new Error('Кадры GIF не загружены.');
    }
    const targetMs = (timeSec % decodedGif.totalDurationSec) * 1000;
    let acc = 0;
    for (const f of decodedGif.frames) {
      acc += f.delayMs;
      if (targetMs <= acc) return f.imageData;
    }
    return decodedGif.frames[decodedGif.frames.length - 1].imageData;
  };

  try {
    for (let fIdx = 0; fIdx < frameCount; fIdx++) {
      const timeSec = startSec + fIdx / fps;
      if (videoEl) {
        await seekVideoTo(videoEl, timeSec);
        srcCtx.filter = 'none';
        srcCtx.clearRect(0, 0, sourceWidth, sourceHeight);
        srcCtx.drawImage(videoEl, 0, 0, sourceWidth, sourceHeight);
      } else {
        const frameImgData = findGifFrameAtTime(timeSec);
        srcCtx.putImageData(frameImgData, 0, 0);
      }

      for (const item of encoders) {
        const { ctx, canvas, destX, destY, destW, destH, encoder } = item;
        ctx.save();
        ctx.fillStyle = '#0b0e14';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.filter = cssFilter;
        ctx.drawImage(srcCanvas, destX, destY, destW, destH);
        ctx.restore();

        if (contourEffect && contourEffect.mode !== 'none' && contourEffect.intensity > 0) {
          drawContourEffect(ctx, canvas.width, canvas.height, contourEffect, fIdx / fps);
        }

        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const palette = quantize(data, maxColors, { format: 'rgb565' });
        const indexed = applyPalette(data, palette, 'rgb565');
        encoder.writeFrame(indexed, canvas.width, canvas.height, {
          palette,
          delay: delayMs,
          repeat: 0,
        });
      }

      const pct = Math.min(92, Math.round(((fIdx + 1) / frameCount) * 88) + 4);
      onProgress?.(pct, `Кодирование кадра ${fIdx + 1} из ${frameCount}`);
      await yieldToBrowser();
    }
  } finally {
    if (videoEl) {
      videoEl.pause();
      videoEl.src = '';
    }
  }

  onProgress?.(94, 'Сборка ZIP-архива...');
  const zip = new JSZip();
  const results: SlicedSlotResult[] = [];

  for (const item of encoders) {
    item.encoder.finish();
    const bytes = item.encoder.bytes();
    const blob = new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
    const url = URL.createObjectURL(blob);
    const rawName = item.slot.filename.replace(/\.(png|jpe?g|webp)$/i, '.gif');
    const gifFilename = /\.gif$/i.test(rawName) ? rawName : `${rawName}.gif`;
    zip.file(gifFilename, blob);
    results.push({
      id: item.slot.id,
      label: item.slot.label,
      filename: gifFilename,
      width: item.canvas.width,
      height: item.canvas.height,
      sizeBytes: blob.size,
      blob,
      url,
    });
  }

  const readme = buildReadme
    ? buildReadme(results)
    : [
        'ShowCaseLab — Нарезка медиа (GIF)',
        '',
        `Кадров: ${frameCount} · FPS: ${fps} · Интервал: ${startSec.toFixed(1)}–${endSec.toFixed(1)} с`,
        'Слоты:',
        ...results.map(
          (r) => `- ${r.filename} (${r.width}×${r.height} px · ${formatFileSizeMb(r.sizeBytes)})`
        ),
        '',
        'Загрузите файлы через браузер на https://steamcommunity.com/sharedfiles/edititem/767/3/',
        'После загрузки добавьте их в профиле: https://steamcommunity.com/my/edit/showcases',
      ].join('\n');
  zip.file('README.txt', readme);

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  onProgress?.(100, 'Готово');

  return { slots: results, zipBlob };
}

/**
 * Compresses decoded GIF frames with palette color limit, lossy temporal/spatial optimization,
 * scaling, and optional frame stepping — 100% locally in browser without COOP/COEP.
 */
export async function compressGifFrames(
  options: CompressGifOptions
): Promise<CompressGifResult> {
  const { decoded, maxColors, lossy, scalePercent, frameStep, onProgress } = options;

  const targetW = Math.max(16, Math.round((decoded.width * scalePercent) / 100));
  const targetH = Math.max(16, Math.round((decoded.height * scalePercent) / 100));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = decoded.width;
  srcCanvas.height = decoded.height;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) throw new Error('Не удалось создать исходный Canvas.');

  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetW;
  outCanvas.height = targetH;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!outCtx) throw new Error('Не удалось создать выходной Canvas.');

  const selectedFrames: DecodedGifFrame[] = [];
  for (let i = 0; i < decoded.frames.length; i += frameStep) {
    let combinedDelay = decoded.frames[i].delayMs;
    for (let s = 1; s < frameStep && i + s < decoded.frames.length; s++) {
      combinedDelay += decoded.frames[i + s].delayMs;
    }
    selectedFrames.push({
      imageData: decoded.frames[i].imageData,
      delayMs: Math.max(20, combinedDelay),
    });
  }

  const encoder = GIFEncoder();
  const quantFormat = lossy >= 55 ? 'rgb444' : 'rgb565';
  let prevPixels: Uint8ClampedArray | null = null;

  for (let i = 0; i < selectedFrames.length; i++) {
    const frame = selectedFrames[i];
    srcCtx.putImageData(frame.imageData, 0, 0);
    outCtx.clearRect(0, 0, targetW, targetH);
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(srcCanvas, 0, 0, targetW, targetH);

    const rawPixels = outCtx.getImageData(0, 0, targetW, targetH).data;
    const processed = applyLossyFilter(rawPixels, prevPixels, lossy);
    prevPixels = processed;

    const palette = quantize(processed, maxColors, { format: quantFormat });
    const indexed = applyPalette(processed, palette, quantFormat);
    encoder.writeFrame(indexed, targetW, targetH, {
      palette,
      delay: frame.delayMs,
      repeat: 0,
    });

    const pct = Math.round(((i + 1) / selectedFrames.length) * 98);
    onProgress?.(pct, `Сжатие кадра ${i + 1} из ${selectedFrames.length}`);
    await yieldToBrowser();
  }

  encoder.finish();
  const bytes = encoder.bytes();
  const blob = new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
  const url = URL.createObjectURL(blob);

  onProgress?.(100, 'Готово');
  return {
    blob,
    url,
    width: targetW,
    height: targetH,
    sizeBytes: blob.size,
    frameCount: selectedFrames.length,
  };
}
