import { saveAs } from 'file-saver';
import { GIFEncoder } from 'gifenc';
import { quantizeAndMapHighQualityGifFrame } from './highQualityGif';
import JSZip from 'jszip';
import type {
  BackgroundState,
  BuilderZoneId,
  CanvasLayer,
  GifLoopSettings,
  ImageLayer,
  ShowcaseExportQuality,
  ShowcaseMode,
  SlotRect,
  SteamProfileMeta,
  TextLayer,
  WorkshopRows,
  ZoneSceneState,
} from '../types/builder';
import type { SteamAvatarChoice, SteamAvatarFrameChoice } from './steamAvatarSearch';
import { buildSteamMediaProxyUrl, unwrapSteamMediaUrl } from './steamProfileImport';
import type {
  BackgroundTransform,
  CharacterAnimSettings,
  EffectSettings,
  FrameSettings,
  GlitchSettings,
  LayerGroupFlagsMap,
  MainLayerGroupId,
} from '../types/studio';
import {
  applyGlitchEffect,
  compositeFrameAcrossSlots,
  renderLuminanceEffectCanvas,
} from './compositing';
import { STEAM_GIF_LIMIT_BYTES, formatFileSizeMb } from './gifEngine';
import { STEAM_GRID, computeBgDisplayHeight, getShowcaseBounds } from './steamGeometry';
import {
  drawCharacterImageOnCanvas,
  drawStyledTextOnCanvas,
  getCharAnimTransform,
} from './studioEffects';
import {
  getCachedAnimatedGif,
  getGifFrameAtTime,
  isLikelyGifUrl,
  loadAnimatedGif,
  type CachedAnimatedGif,
} from './animatedGifCache';

export interface StudioExportExtraZone {
  id: BuilderZoneId;
  label: string;
  slots: SlotRect[];
  scene: ZoneSceneState;
  exportQuality?: ShowcaseExportQuality;
}

export interface StudioExportOptions {
  slots: SlotRect[];
  zipFilename: string;
  mode?: ShowcaseMode;
  workshopRows?: WorkshopRows;
  background: BackgroundState;
  bgTransform: BackgroundTransform;
  layers: CanvasLayer[];
  layerOrder: MainLayerGroupId[];
  groupFlags: LayerGroupFlagsMap;
  characterAnim: CharacterAnimSettings;
  frameSettings: FrameSettings;
  effectSettings: EffectSettings;
  glitchSettings: GlitchSettings;
  exportQuality?: ShowcaseExportQuality;
  gifLoopSettings?: GifLoopSettings;
  extraZones?: StudioExportExtraZone[];
  steamAvatar?: SteamAvatarChoice | null;
  steamAvatarFrame?: SteamAvatarFrameChoice | null;
  steamProfileMeta?: SteamProfileMeta | null;
  backgroundLinks?: { pointsShopUrl?: string; marketUrl?: string };
  showcasesMeta?: Array<{
    id?: string;
    title: string;
    mode: ShowcaseMode;
    workshopRows: WorkshopRows;
    height: number;
    slots: SlotRect[];
  }>;
  onProgress?: (percent: number, label: string) => void;
  /** When true, skips calling saveAs() and only returns the generated zipBlob. */
  skipDownload?: boolean;
}

export interface StudioExportFileSummary {
  name: string;
  sizeBytes: number;
  overLimit: boolean;
  zoneId?: string;
}

export interface ExportedReadmeFileEntry {
  name: string;
  sizeBytes: number;
  overLimit: boolean;
  width: number;
  height: number;
  zoneId: string;
}

export interface SceneAnimationAnalysis {
  isAnimated: boolean;
  format: 'png' | 'gif';
  reason: string;
  reasons: string[];
  coveredByStaticImage: boolean;
  hasPartialStaticCoverage: boolean;
  hasTransparentCoverImage: boolean;
  uncoveredSlotLabels: string[];
}

const imageOpacityCache = new Map<string, boolean>();

function isLikelyOpaqueMimeOrUrl(im: ImageLayer): boolean {
  const mime = (im.mimeType || im.localBlob?.type || '').toLowerCase();
  if (mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/bmp') {
    return true;
  }
  if (/\.jpe?g(\?|$)/i.test(im.name || '') || /\.jpe?g(\?|$)/i.test(im.src || '')) {
    return true;
  }
  return false;
}

function getOpacityCacheKey(im: ImageLayer): string {
  const cx = (im.cropX ?? 0).toFixed(3);
  const cy = (im.cropY ?? 0).toFixed(3);
  const cw = (im.cropW ?? 1).toFixed(3);
  const ch = (im.cropH ?? 1).toFixed(3);
  return `${im.src}|${cx}|${cy}|${cw}|${ch}`;
}

export function checkImageOpacitySync(
  im: ImageLayer,
  loadedImg?: HTMLImageElement | null,
  externalCache?: Map<string, boolean>
): boolean | null {
  if (isLikelyOpaqueMimeOrUrl(im)) return true;
  const key = getOpacityCacheKey(im);
  if (externalCache?.has(key)) return externalCache.get(key)!;
  if (imageOpacityCache.has(key)) return imageOpacityCache.get(key)!;

  if (!loadedImg || loadedImg.naturalWidth <= 0 || loadedImg.naturalHeight <= 0) {
    return null;
  }

  try {
    const sampleSize = 24;
    const c = document.createElement('canvas');
    c.width = sampleSize;
    c.height = sampleSize;
    const cx = c.getContext('2d', { willReadFrequently: true });
    if (!cx) return null;
    const sx = Math.max(0, Math.min(0.95, im.cropX ?? 0)) * loadedImg.naturalWidth;
    const sy = Math.max(0, Math.min(0.95, im.cropY ?? 0)) * loadedImg.naturalHeight;
    const sw = Math.max(1, Math.max(0.05, im.cropW ?? 1) * loadedImg.naturalWidth);
    const sh = Math.max(1, Math.max(0.05, im.cropH ?? 1) * loadedImg.naturalHeight);
    cx.drawImage(loadedImg, sx, sy, sw, sh, 0, 0, sampleSize, sampleSize);
    const data = cx.getImageData(0, 0, sampleSize, sampleSize).data;
    let opaque = true;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) {
        opaque = false;
        break;
      }
    }
    imageOpacityCache.set(key, opaque);
    externalCache?.set(key, opaque);
    return opaque;
  } catch {
    // CORS-tainted remote image: be conservative so cutouts don't lose animation
    imageOpacityCache.set(key, false);
    externalCache?.set(key, false);
    return false;
  }
}

export function probeImageLayerOpacity(im: ImageLayer): Promise<{ key: string; opaque: boolean }> {
  const key = getOpacityCacheKey(im);
  if (isLikelyOpaqueMimeOrUrl(im)) {
    imageOpacityCache.set(key, true);
    return Promise.resolve({ key, opaque: true });
  }
  if (imageOpacityCache.has(key)) {
    return Promise.resolve({ key, opaque: imageOpacityCache.get(key)! });
  }
  return loadImg(im.src).then((img) => {
    const result = checkImageOpacitySync(im, img);
    return { key, opaque: Boolean(result) };
  });
}

export function getImageOpacityCacheKey(im: ImageLayer): string {
  return getOpacityCacheKey(im);
}

interface WorldRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function getAxisAlignedImageRect(im: ImageLayer): WorldRect | null {
  const norm = ((im.rotation % 360) + 360) % 360;
  const isStraight =
    norm < 0.5 ||
    norm > 359.5 ||
    Math.abs(norm - 180) < 0.5;
  const isQuarter = Math.abs(norm - 90) < 0.5 || Math.abs(norm - 270) < 0.5;
  if (!isStraight && !isQuarter) return null;

  const rw = Math.abs(im.width * (im.scaleX || 1));
  const rh = Math.abs(im.height * (im.scaleY || 1));
  const w = isQuarter ? rh : rw;
  const h = isQuarter ? rw : rh;
  if (w < 1 || h < 1) return null;

  return {
    x1: im.x - w / 2,
    y1: im.y - h / 2,
    x2: im.x + w / 2,
    y2: im.y + h / 2,
  };
}

function rectsOverlap(a: WorldRect, b: WorldRect): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

function isSlotFullyCoveredByRects(slot: SlotRect, rects: WorldRect[]): boolean {
  if (rects.length === 0) return false;
  const tol = 2;
  const sx1 = slot.x + tol;
  const sy1 = slot.y + tol;
  const sx2 = slot.x + slot.width - tol;
  const sy2 = slot.y + slot.height - tol;
  if (sx2 <= sx1 || sy2 <= sy1) return true;

  // Fast path: single rect covers the whole slot
  for (const r of rects) {
    if (r.x1 <= slot.x + tol && r.y1 <= slot.y + tol && r.x2 >= slot.x + slot.width - tol && r.y2 >= slot.y + slot.height - tol) {
      return true;
    }
  }

  // Grid check handles multiple adjacent/overlapping static images covering a slot
  const steps = 8;
  for (let gy = 0; gy <= steps; gy++) {
    const py = sy1 + ((sy2 - sy1) * gy) / steps;
    for (let gx = 0; gx <= steps; gx++) {
      const px = sx1 + ((sx2 - sx1) * gx) / steps;
      const hit = rects.some(
        (r) => px >= r.x1 - tol && px <= r.x2 + tol && py >= r.y1 - tol && py <= r.y2 + tol
      );
      if (!hit) return false;
    }
  }
  return true;
}

export function analyzeSceneAnimation(opts: {
  background: BackgroundState;
  frameSettings: FrameSettings;
  effectSettings: EffectSettings;
  characterAnim: CharacterAnimSettings;
  glitchSettings: GlitchSettings;
  layers: CanvasLayer[];
  groupFlags: LayerGroupFlagsMap;
  layerOrder?: MainLayerGroupId[];
  slots?: SlotRect[];
  loadedLayerImgs?: Map<string, HTMLImageElement>;
  loadedLayerGifs?: Map<string, CachedAnimatedGif>;
  opacityCache?: Map<string, boolean>;
}): SceneAnimationAnalysis {
  const reasons: string[] = [];

  if (
    opts.groupFlags.frame.visible &&
    opts.frameSettings.assetUrl &&
    opts.frameSettings.type === 'animated'
  ) {
    reasons.push('Анимированная рамка');
  }
  if (opts.groupFlags.effects.visible && opts.effectSettings.assetUrl && opts.effectSettings.isVideo) {
    reasons.push('Видео-эффект');
  }
  if (
    opts.groupFlags.character.visible &&
    opts.characterAnim.mode !== 'none' &&
    opts.layers.some((l) => l.visible)
  ) {
    reasons.push('Анимация слоя/персонажа');
  }
  if (opts.groupFlags.character.visible) {
    const animText = opts.layers.find(
      (l) =>
        l.visible &&
        l.type === 'text' &&
        (l as TextLayer).animMode &&
        (l as TextLayer).animMode !== 'none'
    ) as TextLayer | undefined;
    if (animText) {
      const snippet = animText.text.trim().slice(0, 18);
      reasons.push(snippet ? `Анимация текста «${snippet}»` : 'Анимация текста');
    }

    for (const l of opts.layers) {
      if (!l.visible || l.type !== 'image') continue;
      const im = l as ImageLayer;
      const hasAnimatedContour =
        Boolean(im.contourEffect) &&
        im.contourEffect!.mode !== 'none' &&
        im.contourEffect!.mode !== 'outline' &&
        im.contourEffect!.intensity > 0;
      const hasDecodedGif = Boolean(opts.loadedLayerGifs?.has(im.id) || getCachedAnimatedGif(im.src));
      if (im.isAnimatedGif || hasDecodedGif) {
        reasons.push(`GIF-слой «${im.name}»`);
        break;
      }
      if (hasAnimatedContour) {
        reasons.push(`Анимация контура «${im.name}»`);
        break;
      }
    }
  }
  if (opts.glitchSettings.mode !== 'off' && opts.glitchSettings.strength > 0) {
    reasons.push('Эффект глитча');
  }

  let coveredByStaticImage = false;
  let hasPartialStaticCoverage = false;
  let hasTransparentCoverImage = false;
  const uncoveredSlotLabels: string[] = [];

  const bgVideoActive = Boolean(
    opts.groupFlags.background.visible && opts.background.isVideo && opts.background.url
  );
  const bgIdx = opts.layerOrder ? opts.layerOrder.indexOf('background') : 0;
  const charIdx = opts.layerOrder ? opts.layerOrder.indexOf('character') : 1;
  const charAboveBg = opts.groupFlags.character.visible && charIdx > bgIdx;

  const visibleStaticImgs = charAboveBg
    ? opts.layers.filter((l): l is ImageLayer => {
        if (!l.visible || l.type !== 'image') return false;
        const im = l as ImageLayer;
        const hasDecodedGif = Boolean(opts.loadedLayerGifs?.has(im.id) || getCachedAnimatedGif(im.src));
        const hasAnimatedContour =
          Boolean(im.contourEffect) &&
          im.contourEffect!.mode !== 'none' &&
          im.contourEffect!.mode !== 'outline' &&
          im.contourEffect!.intensity > 0;
        return !im.isAnimatedGif && !hasDecodedGif && !hasAnimatedContour && im.opacity >= 0.99;
      })
    : [];

  if (bgVideoActive) {
    if (opts.slots && opts.slots.length > 0 && visibleStaticImgs.length > 0) {
      const opaqueRects: WorldRect[] = [];
      const anyRects: WorldRect[] = [];
      let sawTransparentOverSlot = false;

      for (const im of visibleStaticImgs) {
        const rect = getAxisAlignedImageRect(im);
        if (!rect) continue;
        anyRects.push(rect);
        const overlapsAnySlot = opts.slots.some((s) =>
          rectsOverlap(rect, { x1: s.x, y1: s.y, x2: s.x + s.width, y2: s.y + s.height })
        );
        if (!overlapsAnySlot) continue;

        const loaded = opts.loadedLayerImgs?.get(im.id) ?? null;
        const opaque = checkImageOpacitySync(im, loaded, opts.opacityCache);
        if (opaque === true) {
          opaqueRects.push(rect);
        } else {
          sawTransparentOverSlot = true;
        }
      }

      for (const s of opts.slots) {
        if (!isSlotFullyCoveredByRects(s, opaqueRects)) {
          uncoveredSlotLabels.push(s.label);
        }
      }

      if (uncoveredSlotLabels.length === 0) {
        coveredByStaticImage = true;
      } else {
        const geometricallyCovered = opts.slots.every((s) => isSlotFullyCoveredByRects(s, anyRects));
        if (sawTransparentOverSlot && geometricallyCovered) {
          hasTransparentCoverImage = true;
          reasons.push('Анимированный фон виден через прозрачность на картинке');
        } else if (anyRects.length > 0) {
          hasPartialStaticCoverage = true;
          const shortList =
            uncoveredSlotLabels.length <= 2
              ? uncoveredSlotLabels.join(', ')
              : `${uncoveredSlotLabels.length} слот(а)`;
          reasons.push(`Анимированный фон виден: картинка не полностью закрывает витрину (${shortList})`);
        } else {
          reasons.push('Анимированный фон виден');
        }
      }
    } else {
      reasons.push('Анимированный фон');
    }
  }

  const isAnimated = reasons.length > 0;
  let reason = '';
  if (!isAnimated) {
    if (bgVideoActive && coveredByStaticImage) {
      reason = 'Статичное изображение полностью закрывает витрину — сохранится как PNG';
    } else {
      reason = 'Статичный фон и слои — сохранится как лёгкий PNG';
    }
  } else {
    reason = reasons.join(' · ');
  }

  return {
    isAnimated,
    format: isAnimated ? 'gif' : 'png',
    reason,
    reasons,
    coveredByStaticImage,
    hasPartialStaticCoverage,
    hasTransparentCoverImage,
    uncoveredSlotLabels,
  };
}

export function isSceneAnimated(opts: {
  background: BackgroundState;
  frameSettings: FrameSettings;
  effectSettings: EffectSettings;
  characterAnim: CharacterAnimSettings;
  glitchSettings: GlitchSettings;
  layers: CanvasLayer[];
  groupFlags: LayerGroupFlagsMap;
  layerOrder?: MainLayerGroupId[];
  slots?: SlotRect[];
  loadedLayerImgs?: Map<string, HTMLImageElement>;
  loadedLayerGifs?: Map<string, CachedAnimatedGif>;
  opacityCache?: Map<string, boolean>;
}): boolean {
  return analyzeSceneAnimation(opts).isAnimated;
}

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new window.Image();
    if (/^https?:\/\//i.test(src)) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function loadVideo(src: string): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.src = src;
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    if (/^https?:\/\//i.test(src)) v.crossOrigin = 'anonymous';
    v.onloadeddata = () => resolve(v);
    v.onerror = () => resolve(null);
    v.load();
  });
}

function seekVideo(v: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve) => {
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1;
    const t = timeSec % dur;
    if (Math.abs(v.currentTime - t) < 0.015) {
      resolve();
      return;
    }
    const done = () => {
      v.removeEventListener('seeked', done);
      resolve();
    };
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
}

function isImageLayerUnmodified(im: ImageLayer): boolean {
  if (im.opacity < 0.99 || im.flipX || Math.abs(im.rotation) > 0.1) return false;
  if (im.charEffect && im.charEffect !== 'none') return false;
  if (im.contourEffect && im.contourEffect.mode !== 'none' && im.contourEffect.intensity > 0) {
    return false;
  }
  if (im.brightness !== undefined && Math.abs(im.brightness - 1) > 0.01) return false;
  if (im.contrast !== undefined && Math.abs(im.contrast - 1) > 0.01) return false;
  if (im.saturation !== undefined && Math.abs(im.saturation - 1) > 0.01) return false;
  if (im.hue !== undefined && Math.abs(im.hue) > 0.5) return false;
  if (
    (im.cropX && im.cropX > 0.001) ||
    (im.cropY && im.cropY > 0.001) ||
    (im.cropW !== undefined && im.cropW < 0.999) ||
    (im.cropH !== undefined && im.cropH < 0.999)
  ) {
    return false;
  }
  return true;
}

/**
 * If every slot in a zone is covered 1:1 by a single unmodified local GIF blob
 * and no global frame/effect/glitch/animation is applied, we can copy the exact
 * original GIF bytes directly into the ZIP (lossless duration, FPS, quality).
 */
function tryGetDirectGifSlotBlobs(params: {
  slots: SlotRect[];
  layers: CanvasLayer[];
  groupFlags: LayerGroupFlagsMap;
  characterAnim: CharacterAnimSettings;
  frameSettings: FrameSettings;
  effectSettings: EffectSettings;
  glitchSettings: GlitchSettings;
}): Map<string, Blob> | null {
  const {
    slots,
    layers,
    groupFlags,
    characterAnim,
    frameSettings,
    effectSettings,
    glitchSettings,
  } = params;

  if (!groupFlags.character.visible) return null;
  if (characterAnim.mode !== 'none') return null;
  if (glitchSettings.mode !== 'off' && glitchSettings.strength > 0) return null;
  if (groupFlags.frame.visible && frameSettings.assetUrl) return null;
  if (groupFlags.effects.visible && effectSettings.assetUrl) return null;

  const visibleLayers = layers.filter((l) => l.visible);
  if (visibleLayers.length !== slots.length || slots.length === 0) return null;
  if (!visibleLayers.every((l) => l.type === 'image')) return null;

  const result = new Map<string, Blob>();
  const usedIds = new Set<string>();

  for (const slot of slots) {
    const match = (visibleLayers as ImageLayer[]).find((im) => {
      if (usedIds.has(im.id)) return false;
      if (!im.localBlob) return false;
      const isGif =
        im.isAnimatedGif ||
        /image\/gif/i.test(im.localBlob.type || '') ||
        isLikelyGifUrl(im.src, im.mimeType, im.name);
      if (!isGif) return false;
      if (!isImageLayerUnmodified(im)) return false;

      const drawnW = im.width * Math.abs(im.scaleX);
      const drawnH = im.height * Math.abs(im.scaleY);
      const fitsSlotSize =
        Math.abs(drawnW - slot.width) <= 4 && Math.abs(drawnH - slot.height) <= 4;
      const fitsNatural =
        im.naturalWidth > 0 &&
        im.naturalHeight > 0 &&
        Math.abs(im.naturalWidth - slot.width) <= 4 &&
        Math.abs(im.naturalHeight - slot.height) <= 4;
      // Layer x,y are positioned around center or top-left depending on draw helper;
      // check both center match and top-left match safely.
      const centerDist =
        Math.hypot(im.x - (slot.x + slot.width / 2), im.y - (slot.y + slot.height / 2));
      const topLeftDist = Math.hypot(im.x - slot.x, im.y - slot.y);
      const fitsPos = centerDist <= 4 || topLeftDist <= 4;

      return fitsSlotSize && fitsNatural && fitsPos;
    });

    if (!match || !match.localBlob) return null;
    usedIds.add(match.id);
    result.set(slot.id, match.localBlob);
  }

  return result;
}

interface GifFrameScheduleItem {
  timeSec: number;
  delayMs: number;
}

export function resolveShowcaseQuality(q?: ShowcaseExportQuality): {
  maxColors: number;
  fps: number;
  ditherSpread: number;
} {
  const preset = q?.preset ?? 'max';
  if (preset === 'balanced') {
    return { maxColors: 256, fps: 15, ditherSpread: 7 };
  }
  if (preset === 'compact') {
    return { maxColors: 128, fps: 12, ditherSpread: 5 };
  }
  if (preset === 'custom' && q) {
    const ditherSpread = q.dither === 'none' ? 0 : q.dither === 'soft' ? 6 : 10;
    return {
      maxColors: q.maxColors || 256,
      fps: q.fps || 15,
      ditherSpread,
    };
  }
  // 'max' default: full 256-color 24-bit palette + smooth Bayer 8x8 dithering + crisp 20 FPS
  return { maxColors: 256, fps: 20, ditherSpread: 9 };
}

/**
 * Computes faithful frame timestamps and delays from animated background loop duration,
 * decoded GIF layers, or manual cycle settings. When matchBackgroundLoop is enabled
 * (default), the GIF cycle matches the exact Steam background loop (e.g. 1.0 s).
 */
function buildGifFrameSchedule(
  decodedGifs: CachedAnimatedGif[],
  hasVideoSource: boolean,
  videoDurationSec: number,
  targetFps = 15,
  gifLoopSettings?: GifLoopSettings
): GifFrameScheduleItem[] {
  const MAX_FRAMES = 180;
  const MAX_DURATION_SEC = 12;
  const matchBg = gifLoopSettings?.matchBackgroundLoop ?? true;

  // Priority 1: exact match to animated Steam background loop duration when enabled
  if (
    matchBg &&
    hasVideoSource &&
    Number.isFinite(videoDurationSec) &&
    videoDurationSec > 0
  ) {
    const exactDur = Math.min(MAX_DURATION_SEC, Math.max(0.4, videoDurationSec));
    const frameCount = Math.max(4, Math.min(MAX_FRAMES, Math.round(exactDur * targetFps)));
    const delayMs = Math.max(20, Math.round((exactDur * 1000) / frameCount));
    return Array.from({ length: frameCount }, (_, i) => ({
      timeSec: (i / frameCount) * exactDur,
      delayMs,
    }));
  }

  // Priority 2: manual duration override when user explicitly disabled background sync
  if (!matchBg && gifLoopSettings && gifLoopSettings.manualDurationSec > 0) {
    const manualDur = Math.min(MAX_DURATION_SEC, Math.max(0.5, gifLoopSettings.manualDurationSec));
    const frameCount = Math.max(5, Math.min(MAX_FRAMES, Math.round(manualDur * targetFps)));
    const delayMs = Math.max(20, Math.round((manualDur * 1000) / frameCount));
    return Array.from({ length: frameCount }, (_, i) => ({
      timeSec: (i / frameCount) * manualDur,
      delayMs,
    }));
  }

  if (decodedGifs.length > 0) {
    const longest = decodedGifs.reduce((best, cur) =>
      cur.totalDurationMs > best.totalDurationMs ? cur : best
    );

    // Exact native timestamps when one GIF drives the scene without conflicting video
    if (
      decodedGifs.length === 1 &&
      !hasVideoSource &&
      longest.frames.length > 1 &&
      longest.frames.length <= MAX_FRAMES
    ) {
      let accMs = 0;
      return longest.frames.map((_, idx) => {
        const delayMs = Math.max(20, Math.round(longest.delaysMs[idx] ?? 100));
        const item: GifFrameScheduleItem = { timeSec: accMs / 1000, delayMs };
        accMs += delayMs;
        return item;
      });
    }

    const totalSec = Math.min(
      MAX_DURATION_SEC,
      Math.max(0.5, longest.totalDurationMs / 1000)
    );
    const nativeFps =
      longest.totalDurationMs > 0
        ? (longest.frames.length / (longest.totalDurationMs / 1000))
        : targetFps;
    const fps = Math.max(8, Math.min(targetFps, Math.round(nativeFps || targetFps)));
    const frameCount = Math.max(6, Math.min(MAX_FRAMES, Math.round(totalSec * fps)));
    const delayMs = Math.max(20, Math.round((totalSec * 1000) / frameCount));
    return Array.from({ length: frameCount }, (_, i) => ({
      timeSec: (i / frameCount) * totalSec,
      delayMs,
    }));
  }

  const fallbackDur =
    hasVideoSource && Number.isFinite(videoDurationSec) && videoDurationSec > 0
      ? Math.min(MAX_DURATION_SEC, Math.max(0.5, videoDurationSec))
      : Math.min(MAX_DURATION_SEC, Math.max(0.5, gifLoopSettings?.manualDurationSec ?? 4.0));
  const frameCount = Math.max(6, Math.min(MAX_FRAMES, Math.round(fallbackDur * targetFps)));
  const delayMs = Math.max(20, Math.round((fallbackDur * 1000) / frameCount));
  return Array.from({ length: frameCount }, (_, i) => ({
    timeSec: (i / frameCount) * fallbackDur,
    delayMs,
  }));
}

async function loadAvatarImageWithFallback(url: string): Promise<HTMLImageElement | null> {
  const direct = await loadImg(url);
  if (direct) return direct;
  if (/^https?:\/\//i.test(url)) {
    return loadImg(buildSteamMediaProxyUrl(url));
  }
  return null;
}

// Character transform helper imported from ./studioEffects

/**
 * Deterministic offscreen renderer for both PNG (single frame) and animated GIF ZIP export.
 * Guarantees exact layer stack order, luminance-keyed particles, source-atop frame shimmer,
 * character animation, and all 12 Glitch modes cut precisely to Steam slot gaps!
 */
export async function exportStudioToZip(
  opts: StudioExportOptions
): Promise<{
  isGif: boolean;
  files: StudioExportFileSummary[];
  zipBlob: Blob;
}> {
  const extraZones = (opts.extraZones ?? []).filter((z) => z.slots.length > 0);
  let anyExportAnimated = false;
  const {
    slots,
    zipFilename,
    background,
    bgTransform,
    layers,
    layerOrder,
    groupFlags,
    characterAnim,
    frameSettings,
    effectSettings,
    glitchSettings,
    onProgress,
  } = opts;

  const bounds = getShowcaseBounds(slots);
  const worldW = bounds.width;
  const worldH = bounds.height;
  const bgDispH = computeBgDisplayHeight(background.naturalWidth, background.naturalHeight);

  onProgress?.(4, 'Загрузка ресурсов сцены...');

  const bgImg = !background.isVideo && background.url ? await loadImg(background.url) : null;
  const bgVideo = background.isVideo && background.url ? await loadVideo(background.url) : null;
  const frameImg = frameSettings.assetUrl ? await loadImg(frameSettings.assetUrl) : null;
  const shimmerVideo =
    frameSettings.type === 'animated' && frameSettings.shimmerUrl
      ? await loadVideo(frameSettings.shimmerUrl)
      : null;
  const effectImg =
    effectSettings.assetUrl && !effectSettings.isVideo
      ? await loadImg(effectSettings.assetUrl)
      : null;
  const effectVideo =
    effectSettings.assetUrl && effectSettings.isVideo
      ? await loadVideo(effectSettings.assetUrl)
      : null;

  const loadedLayerImgs = new Map<string, HTMLImageElement>();
  const loadedLayerGifs = new Map<string, CachedAnimatedGif>();
  for (const layer of layers) {
    if (layer.type === 'image' && layer.visible) {
      const im = layer as ImageLayer;
      if (im.isAnimatedGif || im.localBlob || isLikelyGifUrl(im.src, im.mimeType, im.name)) {
        const gif = await loadAnimatedGif(im.src, {
          blob: im.localBlob,
          mimeType: im.mimeType,
          name: im.name,
        });
        if (gif) {
          loadedLayerGifs.set(layer.id, gif);
          continue;
        }
      }
      const img = await loadImg(layer.src);
      if (img) loadedLayerImgs.set(layer.id, img);
    }
  }

  // Evaluate primary showcase format independently using actual loaded images & decoded GIFs
  const primaryAnalysis = analyzeSceneAnimation({
    ...opts,
    slots,
    layerOrder,
    loadedLayerImgs,
    loadedLayerGifs,
  });
  const effectiveAnimated = opts.mode !== 'avatar' && primaryAnalysis.isAnimated;
  anyExportAnimated = effectiveAnimated;

  // Supersample static PNG exports at 2x for razor-sharp text, frames, and edges
  // (GIF stays 1x for fast encoding and keeping files under Steam's 5 MB limit).
  const ss = effectiveAnimated ? 1 : 2;
  const renderW = worldW * ss;
  const renderH = worldH * ss;

  const setHighQuality = (ctx: CanvasRenderingContext2D | null) => {
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
  };

  // Reusable canvases
  const master = document.createElement('canvas');
  master.width = renderW;
  master.height = renderH;
  const mCtx = master.getContext('2d', { willReadFrequently: true });
  if (!mCtx) throw new Error('Не удалось создать мастер-холст для экспорта.');
  setHighQuality(mCtx);

  const groupCanvas = document.createElement('canvas');
  groupCanvas.width = renderW;
  groupCanvas.height = renderH;
  const gCtx = groupCanvas.getContext('2d', { willReadFrequently: true });
  if (!gCtx) throw new Error('Не удалось создать слой-холст.');
  setHighQuality(gCtx);

  const scratch = document.createElement('canvas');
  const shimmerBuf = document.createElement('canvas');
  const fxBuf = document.createElement('canvas');
  fxBuf.width = renderW;
  fxBuf.height = renderH;
  const fxCtx = fxBuf.getContext('2d', { willReadFrequently: true });
  setHighQuality(fxCtx);

  const frameBuf = document.createElement('canvas');
  frameBuf.width = renderW;
  frameBuf.height = renderH;
  const fCtx = frameBuf.getContext('2d', { willReadFrequently: true });
  setHighQuality(fCtx);

  const drawSceneAtTime = async (timeSec: number) => {
    if (bgVideo) await seekVideo(bgVideo, timeSec);
    if (shimmerVideo) await seekVideo(shimmerVideo, timeSec);
    if (effectVideo) await seekVideo(effectVideo, timeSec);

    mCtx.setTransform(1, 0, 0, 1, 0, 0);
    mCtx.clearRect(0, 0, renderW, renderH);
    mCtx.fillStyle = '#0b0e14';
    mCtx.fillRect(0, 0, renderW, renderH);

    const animOff = getCharAnimTransform(characterAnim, timeSec);

    for (const groupId of layerOrder) {
      if (!groupFlags[groupId].visible) continue;

      gCtx.setTransform(1, 0, 0, 1, 0, 0);
      gCtx.clearRect(0, 0, renderW, renderH);
      gCtx.save();
      gCtx.scale(ss, ss);

      if (groupId === 'background') {
        const bgSrc: CanvasImageSource | null = bgVideo ?? bgImg;
        if (bgSrc) {
          const drawW = STEAM_GRID.BG_WIDTH * bgTransform.zoom;
          const drawH = bgDispH * bgTransform.zoom;
          const dx =
            (STEAM_GRID.BG_WIDTH - drawW) / 2 + bgTransform.x - bounds.x;
          const dy = (bgDispH - drawH) / 2 + bgTransform.y - bounds.y;
          gCtx.drawImage(bgSrc, dx, dy, drawW, drawH);
        }
        if (glitchSettings.target === 'background') {
          gCtx.restore();
          applyGlitchEffect(
            gCtx,
            scratch,
            renderW,
            renderH,
            glitchSettings.mode,
            glitchSettings.strength,
            timeSec * Math.max(0.2, Math.min(3, glitchSettings.speed ?? 1))
          );
          gCtx.save();
          gCtx.scale(ss, ss);
        }
      }

      if (groupId === 'character') {
        const cx = worldW / 2;
        const cy = worldH / 2;
        const drawSubset = (filterType?: 'image' | 'text') => {
          gCtx.save();
          gCtx.translate(cx + animOff.dx, cy + animOff.dy);
          gCtx.rotate((animOff.dRot * Math.PI) / 180);
          gCtx.scale(animOff.dScaleX, animOff.dScaleY);
          gCtx.translate(-cx, -cy);

          for (const layer of layers) {
            if (!layer.visible) continue;
            if (filterType && layer.type !== filterType) continue;
            gCtx.save();
            gCtx.globalAlpha = layer.opacity;
            const lx = layer.x - bounds.x;
            const ly = layer.y - bounds.y;

            if (layer.type === 'image') {
              const gif = loadedLayerGifs.get(layer.id);
              const img = gif ? getGifFrameAtTime(gif, timeSec) : loadedLayerImgs.get(layer.id);
              const im = layer as ImageLayer;
              if (img) {
                gCtx.translate(lx, ly);
                gCtx.rotate((im.rotation * Math.PI) / 180);
                const sx = (im.flipX ? -1 : 1) * Math.abs(im.scaleX);
                const sy = Math.abs(im.scaleY);
                gCtx.scale(sx, sy);
                drawCharacterImageOnCanvas(gCtx, img, im, im.width, im.height, timeSec);
              }
            } else {
              const tx = layer as TextLayer;
              gCtx.translate(lx, ly);
              gCtx.rotate((tx.rotation * Math.PI) / 180);
              gCtx.scale(tx.scaleX, tx.scaleY);
              drawStyledTextOnCanvas(gCtx, tx, timeSec, false);
            }
            gCtx.restore();
          }
          gCtx.restore();
        };

        if (glitchSettings.target === 'character') {
          drawSubset('image');
          gCtx.restore();
          applyGlitchEffect(
            gCtx,
            scratch,
            renderW,
            renderH,
            glitchSettings.mode,
            glitchSettings.strength,
            timeSec * Math.max(0.2, Math.min(3, glitchSettings.speed ?? 1))
          );
          gCtx.save();
          gCtx.scale(ss, ss);
          drawSubset('text');
        } else if (glitchSettings.target === 'text') {
          drawSubset('image');
          const txtCanvas = document.createElement('canvas');
          txtCanvas.width = renderW;
          txtCanvas.height = renderH;
          const prevCtx = gCtx;
          const tCtx = txtCanvas.getContext('2d', { willReadFrequently: true });
          if (tCtx) {
            setHighQuality(tCtx);
            tCtx.save();
            tCtx.scale(ss, ss);
            tCtx.translate(cx + animOff.dx, cy + animOff.dy);
            tCtx.rotate((animOff.dRot * Math.PI) / 180);
            tCtx.scale(animOff.dScaleX, animOff.dScaleY);
            tCtx.translate(-cx, -cy);
            for (const layer of layers) {
              if (!layer.visible || layer.type !== 'text') continue;
              const tx = layer as TextLayer;
              tCtx.save();
              tCtx.globalAlpha = tx.opacity;
              tCtx.translate(tx.x - bounds.x, tx.y - bounds.y);
              tCtx.rotate((tx.rotation * Math.PI) / 180);
              tCtx.scale(tx.scaleX, tx.scaleY);
              drawStyledTextOnCanvas(tCtx, tx, timeSec, false);
              tCtx.restore();
            }
            tCtx.restore();
            applyGlitchEffect(
              tCtx,
              scratch,
              renderW,
              renderH,
              glitchSettings.mode,
              glitchSettings.strength,
              timeSec * Math.max(0.2, Math.min(3, glitchSettings.speed ?? 1))
            );
            prevCtx.drawImage(txtCanvas, 0, 0, worldW, worldH);
          }
        } else {
          drawSubset();
        }
      }

      if (groupId === 'effects') {
        const fxSrc: CanvasImageSource | null = effectVideo ?? effectImg;
        if (fxSrc && fxCtx) {
          renderLuminanceEffectCanvas(
            fxCtx,
            fxSrc,
            renderW,
            renderH,
            effectSettings.color,
            effectSettings.brightness,
            effectSettings.opacity
          );
          const fxScale = effectSettings.scale ?? 1;
          const fxW = worldW * fxScale;
          const fxH = worldH * fxScale;
          const fxX = (worldW - fxW) / 2 + (effectSettings.offsetX ?? 0);
          const fxY = (worldH - fxH) / 2 + (effectSettings.offsetY ?? 0);
          gCtx.drawImage(fxBuf, fxX, fxY, fxW, fxH);
        }
      }

      if (groupId === 'frame' && frameImg && fCtx) {
        compositeFrameAcrossSlots(
          fCtx,
          shimmerBuf,
          frameImg,
          frameSettings.type === 'animated' ? shimmerVideo : null,
          renderW,
          renderH,
          slots,
          bounds,
          frameSettings.color,
          frameSettings.frameOpacity,
          frameSettings.type === 'animated',
          frameSettings.strokeOpacity,
          timeSec,
          frameSettings.shimmerStyle ?? 'sweep',
          frameSettings.placement ?? 'split'
        );
        gCtx.drawImage(frameBuf, 0, 0, worldW, worldH);
      }

      gCtx.restore();
      mCtx.drawImage(groupCanvas, 0, 0);
    }

    if (glitchSettings.target === 'all') {
      applyGlitchEffect(
        mCtx,
        scratch,
        renderW,
        renderH,
        glitchSettings.mode,
        glitchSettings.strength,
        timeSec * Math.max(0.2, Math.min(3, glitchSettings.speed ?? 1))
      );
    }
  };

  const zip = new JSZip();
  const outputFiles: StudioExportFileSummary[] = [];
  const exportedEntries: ExportedReadmeFileEntry[] = [];
  const primaryZoneId = opts.showcasesMeta?.[0]?.id || 'primary';

  try {
    if (!effectiveAnimated) {
      onProgress?.(40, 'Рендер PNG в высоком качестве...');
      await drawSceneAtTime(0);

      for (const slot of slots) {
        const c = document.createElement('canvas');
        c.width = Math.round(slot.width);
        c.height = Math.round(slot.height);
        const cx = c.getContext('2d');
        if (!cx) continue;
        setHighQuality(cx);
        cx.drawImage(
          master,
          Math.round((slot.x - bounds.x) * ss),
          Math.round((slot.y - bounds.y) * ss),
          c.width * ss,
          c.height * ss,
          0,
          0,
          c.width,
          c.height
        );
        const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
        if (blob) {
          zip.file(slot.filename, blob);
          outputFiles.push({
            name: slot.filename,
            sizeBytes: blob.size,
            overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
          });
          exportedEntries.push({
            name: slot.filename,
            sizeBytes: blob.size,
            overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
            width: Math.round(slot.width),
            height: Math.round(slot.height),
            zoneId: primaryZoneId,
          });
        }
      }
    } else {
      const directBlobs = tryGetDirectGifSlotBlobs({
        slots,
        layers,
        groupFlags,
        characterAnim,
        frameSettings,
        effectSettings,
        glitchSettings,
      });

      if (directBlobs) {
        onProgress?.(60, 'Сохранение оригинальных GIF без перекодирования...');
        for (const slot of slots) {
          const blob = directBlobs.get(slot.id);
          if (!blob) continue;
          const gifName = slot.filename.replace(/\.png$/i, '.gif');
          zip.file(gifName, blob);
          outputFiles.push({
            name: gifName,
            sizeBytes: blob.size,
            overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
          });
          exportedEntries.push({
            name: gifName,
            sizeBytes: blob.size,
            overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
            width: Math.round(slot.width),
            height: Math.round(slot.height),
            zoneId: primaryZoneId,
          });
        }
      } else {
        const primaryQ = resolveShowcaseQuality(opts.exportQuality);
        const hasVideoSrc = Boolean(bgVideo || shimmerVideo || effectVideo);
        const videoDur =
          bgVideo && Number.isFinite(bgVideo.duration) && bgVideo.duration > 0
            ? bgVideo.duration
            : Math.max(shimmerVideo?.duration || 0, effectVideo?.duration || 0);
        const schedule = buildGifFrameSchedule(
          Array.from(loadedLayerGifs.values()),
          hasVideoSrc,
          videoDur,
          primaryQ.fps,
          opts.gifLoopSettings
        );
        const frameCount = schedule.length;

        const slotEncoders = slots.map((slot) => {
          const c = document.createElement('canvas');
          c.width = Math.round(slot.width);
          c.height = Math.round(slot.height);
          const cx = c.getContext('2d', { willReadFrequently: true });
          return {
            slot,
            canvas: c,
            ctx: cx!,
            encoder: GIFEncoder(),
            gifName: slot.filename.replace(/\.png$/i, '.gif'),
          };
        });

        for (let i = 0; i < frameCount; i++) {
          const step = schedule[i];
          await drawSceneAtTime(step.timeSec);

          for (const item of slotEncoders) {
            const sx = Math.round(item.slot.x - bounds.x);
            const sy = Math.round(item.slot.y - bounds.y);
            item.ctx.clearRect(0, 0, item.canvas.width, item.canvas.height);
            item.ctx.drawImage(
              master,
              sx,
              sy,
              item.canvas.width,
              item.canvas.height,
              0,
              0,
              item.canvas.width,
              item.canvas.height
            );
            const pixels = item.ctx.getImageData(
              0,
              0,
              item.canvas.width,
              item.canvas.height
            ).data;
            const primaryQ = resolveShowcaseQuality(opts.exportQuality);
            const { palette, indexed } = quantizeAndMapHighQualityGifFrame(
              pixels,
              item.canvas.width,
              item.canvas.height,
              primaryQ.maxColors,
              primaryQ.ditherSpread
            );
            item.encoder.writeFrame(indexed, item.canvas.width, item.canvas.height, {
              palette,
              delay: step.delayMs,
              repeat: 0,
            });
          }

          const pct = Math.min(92, Math.round(((i + 1) / frameCount) * 84) + 8);
          onProgress?.(pct, `Запись GIF-кадра ${i + 1} из ${frameCount}`);
          await new Promise((r) => window.setTimeout(r, 0));
        }

        for (const item of slotEncoders) {
          item.encoder.finish();
          const bytes = item.encoder.bytes();
          const blob = new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
          zip.file(item.gifName, blob);
          outputFiles.push({
            name: item.gifName,
            sizeBytes: blob.size,
            overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
            zoneId: primaryZoneId,
          });
          exportedEntries.push({
            name: item.gifName,
            sizeBytes: blob.size,
            overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
            width: Math.round(item.slot.width),
            height: Math.round(item.slot.height),
            zoneId: primaryZoneId,
          });
        }
      }
    }

    // Render any additional independent zones (2nd showcase, background-synced Avatar)
    const allReadmeSlots: SlotRect[] = [...slots];
    for (const zone of extraZones) {
      onProgress?.(93, `Рендер зоны: ${zone.label}...`);
      // Special path: export imported/selected Steam avatar directly instead of background crop
      if (
        zone.id === 'avatar' &&
        zone.scene.layers.length === 0 &&
        opts.steamAvatar?.gifUrl
      ) {
        const avImg = await loadAvatarImageWithFallback(opts.steamAvatar.gifUrl);
        if (avImg) {
          const avSlot = zone.slots[0];
          const c = document.createElement('canvas');
          c.width = Math.round(avSlot?.width ?? STEAM_GRID.AVATAR_SIZE);
          c.height = Math.round(avSlot?.height ?? STEAM_GRID.AVATAR_SIZE);
          const cx = c.getContext('2d');
          if (cx) {
            setHighQuality(cx);
            cx.fillStyle = '#0b0e14';
            cx.fillRect(0, 0, c.width, c.height);
            const nw = avImg.naturalWidth || c.width;
            const nh = avImg.naturalHeight || c.height;
            const scale = Math.max(c.width / nw, c.height / nh);
            const dw = nw * scale;
            const dh = nh * scale;
            cx.drawImage(avImg, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
            const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
            if (blob && avSlot) {
              zip.file(avSlot.filename, blob);
              allReadmeSlots.push(avSlot);
              outputFiles.push({
                name: avSlot.filename,
                sizeBytes: blob.size,
                overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
              });
              exportedEntries.push({
                name: avSlot.filename,
                sizeBytes: blob.size,
                overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
                width: c.width,
                height: c.height,
                zoneId: 'avatar',
              });
              continue;
            }
          }
        }
      }

      const zBounds = getShowcaseBounds(zone.slots);
      const zW = Math.max(1, Math.round(zBounds.width));
      const zH = Math.max(1, Math.round(zBounds.height));

      const zFrameImg = zone.scene.frameSettings.assetUrl
        ? await loadImg(zone.scene.frameSettings.assetUrl)
        : null;
      const zShimmerVid =
        zone.scene.frameSettings.type === 'animated' && zone.scene.frameSettings.shimmerUrl
          ? await loadVideo(zone.scene.frameSettings.shimmerUrl)
          : null;
      const zFxImg =
        zone.scene.effectSettings.assetUrl && !zone.scene.effectSettings.isVideo
          ? await loadImg(zone.scene.effectSettings.assetUrl)
          : null;
      const zFxVid =
        zone.scene.effectSettings.assetUrl && zone.scene.effectSettings.isVideo
          ? await loadVideo(zone.scene.effectSettings.assetUrl)
          : null;
      const zLayerImgs = new Map<string, HTMLImageElement>();
      const zLayerGifs = new Map<string, CachedAnimatedGif>();
      for (const l of zone.scene.layers) {
        if (l.type === 'image' && l.visible) {
          const imLayer = l as ImageLayer;
          if (imLayer.isAnimatedGif || imLayer.localBlob || isLikelyGifUrl(imLayer.src, imLayer.mimeType, imLayer.name)) {
            const gif = await loadAnimatedGif(imLayer.src, {
              blob: imLayer.localBlob,
              mimeType: imLayer.mimeType,
              name: imLayer.name,
            });
            if (gif) {
              zLayerGifs.set(l.id, gif);
              continue;
            }
          }
          const im = await loadImg(l.src);
          if (im) zLayerImgs.set(l.id, im);
        }
      }

      // Steam does NOT allow uploading custom animated GIF avatars — always export static 2x PNG.
      const zAnimated =
        zone.id === 'avatar'
          ? false
          : analyzeSceneAnimation({
              background,
              frameSettings: zone.scene.frameSettings,
              effectSettings: zone.scene.effectSettings,
              characterAnim: zone.scene.characterAnim,
              glitchSettings: zone.scene.glitchSettings,
              layers: zone.scene.layers,
              groupFlags: zone.scene.groupFlags,
              layerOrder: zone.scene.layerOrder,
              slots: zone.slots,
              loadedLayerImgs: zLayerImgs,
              loadedLayerGifs: zLayerGifs,
            }).isAnimated;
      if (zAnimated) anyExportAnimated = true;
      const zSs = zAnimated ? 1 : 2;
      const zRW = zW * zSs;
      const zRH = zH * zSs;

      const zMaster = document.createElement('canvas');
      zMaster.width = zRW;
      zMaster.height = zRH;
      const zmCtx = zMaster.getContext('2d', { willReadFrequently: true });
      const zGroup = document.createElement('canvas');
      zGroup.width = zRW;
      zGroup.height = zRH;
      const zgCtx = zGroup.getContext('2d', { willReadFrequently: true });
      const zFxBuf = document.createElement('canvas');
      zFxBuf.width = zRW;
      zFxBuf.height = zRH;
      const zFxCtx = zFxBuf.getContext('2d', { willReadFrequently: true });
      const zFrameBuf = document.createElement('canvas');
      zFrameBuf.width = zRW;
      zFrameBuf.height = zRH;
      const zFCtx = zFrameBuf.getContext('2d', { willReadFrequently: true });
      const zScratch = document.createElement('canvas');
      const zShimmerBuf = document.createElement('canvas');

      const drawZoneAt = async (tSec: number) => {
        if (!zmCtx || !zgCtx) return;
        if (bgVideo) await seekVideo(bgVideo, tSec);
        if (zShimmerVid) await seekVideo(zShimmerVid, tSec);
        if (zFxVid) await seekVideo(zFxVid, tSec);

        zmCtx.setTransform(1, 0, 0, 1, 0, 0);
        zmCtx.clearRect(0, 0, zRW, zRH);
        zmCtx.fillStyle = '#0b0e14';
        zmCtx.fillRect(0, 0, zRW, zRH);

        const animOff = getCharAnimTransform(zone.scene.characterAnim, tSec);
        for (const gid of zone.scene.layerOrder) {
          if (!zone.scene.groupFlags[gid].visible) continue;
          zgCtx.setTransform(1, 0, 0, 1, 0, 0);
          zgCtx.clearRect(0, 0, zRW, zRH);
          zgCtx.save();
          zgCtx.scale(zSs, zSs);
          if (gid === 'background') {
            const src: CanvasImageSource | null = bgVideo ?? bgImg;
            if (src) {
              const drawW = STEAM_GRID.BG_WIDTH * bgTransform.zoom;
              const drawH = bgDispH * bgTransform.zoom;
              zgCtx.drawImage(
                src,
                (STEAM_GRID.BG_WIDTH - drawW) / 2 + bgTransform.x - zBounds.x,
                (bgDispH - drawH) / 2 + bgTransform.y - zBounds.y,
                drawW,
                drawH
              );
            }
          }
          if (gid === 'character') {
            zgCtx.save();
            zgCtx.translate(zW / 2 + animOff.dx, zH / 2 + animOff.dy);
            zgCtx.rotate((animOff.dRot * Math.PI) / 180);
            zgCtx.scale(animOff.dScaleX, animOff.dScaleY);
            zgCtx.translate(-zW / 2, -zH / 2);
            for (const l of zone.scene.layers) {
              if (!l.visible) continue;
              zgCtx.save();
              zgCtx.globalAlpha = l.opacity;
              zgCtx.translate(l.x - zBounds.x, l.y - zBounds.y);
              if (l.type === 'image') {
                const gif = zLayerGifs.get(l.id);
                const imEl = gif ? getGifFrameAtTime(gif, tSec) : zLayerImgs.get(l.id);
                const im = l as ImageLayer;
                if (imEl) {
                  zgCtx.rotate((im.rotation * Math.PI) / 180);
                  zgCtx.scale((im.flipX ? -1 : 1) * Math.abs(im.scaleX), Math.abs(im.scaleY));
                  drawCharacterImageOnCanvas(zgCtx, imEl, im, im.width, im.height, tSec);
                }
              } else {
                const tx = l as TextLayer;
                zgCtx.rotate((tx.rotation * Math.PI) / 180);
                zgCtx.scale(tx.scaleX, tx.scaleY);
                drawStyledTextOnCanvas(zgCtx, tx, tSec, false);
              }
              zgCtx.restore();
            }
            zgCtx.restore();
          }
          if (gid === 'effects' && (zFxVid ?? zFxImg) && zFxCtx) {
            renderLuminanceEffectCanvas(
              zFxCtx,
              (zFxVid ?? zFxImg)!,
              zRW,
              zRH,
              zone.scene.effectSettings.color,
              zone.scene.effectSettings.brightness,
              zone.scene.effectSettings.opacity
            );
            const s = zone.scene.effectSettings.scale ?? 1;
            const fw = zW * s;
            const fh = zH * s;
            zgCtx.drawImage(
              zFxBuf,
              (zW - fw) / 2 + (zone.scene.effectSettings.offsetX ?? 0),
              (zH - fh) / 2 + (zone.scene.effectSettings.offsetY ?? 0),
              fw,
              fh
            );
          }
          if (gid === 'frame' && zFrameImg && zFCtx) {
            compositeFrameAcrossSlots(
              zFCtx,
              zShimmerBuf,
              zFrameImg,
              zone.scene.frameSettings.type === 'animated' ? zShimmerVid : null,
              zRW,
              zRH,
              zone.slots,
              zBounds,
              zone.scene.frameSettings.color,
              zone.scene.frameSettings.frameOpacity,
              zone.scene.frameSettings.type === 'animated',
              zone.scene.frameSettings.strokeOpacity,
              tSec,
              zone.scene.frameSettings.shimmerStyle ?? 'sweep',
              zone.scene.frameSettings.placement ?? 'split'
            );
            zgCtx.drawImage(zFrameBuf, 0, 0, zW, zH);
          }
          zgCtx.restore();
          zmCtx.drawImage(zGroup, 0, 0);
        }
        if (zone.scene.glitchSettings.mode !== 'off' && zone.scene.glitchSettings.strength > 0) {
          applyGlitchEffect(
            zmCtx,
            zScratch,
            zRW,
            zRH,
            zone.scene.glitchSettings.mode,
            zone.scene.glitchSettings.strength,
            tSec * Math.max(0.2, Math.min(3, zone.scene.glitchSettings.speed ?? 1))
          );
        }
      };

      try {
        if (!zAnimated) {
          await drawZoneAt(0);
          for (const slot of zone.slots) {
            const c = document.createElement('canvas');
            c.width = Math.round(slot.width);
            c.height = Math.round(slot.height);
            const cx = c.getContext('2d');
            if (!cx) continue;
            setHighQuality(cx);
            cx.drawImage(
              zMaster,
              Math.round((slot.x - zBounds.x) * zSs),
              Math.round((slot.y - zBounds.y) * zSs),
              c.width * zSs,
              c.height * zSs,
              0,
              0,
              c.width,
              c.height
            );
            const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
            if (blob) {
              zip.file(slot.filename, blob);
              allReadmeSlots.push(slot);
              outputFiles.push({
                name: slot.filename,
                sizeBytes: blob.size,
                overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
              });
              exportedEntries.push({
                name: slot.filename,
                sizeBytes: blob.size,
                overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
                width: Math.round(slot.width),
                height: Math.round(slot.height),
                zoneId: zone.id,
              });
            }
          }
        } else {
          const zDirectBlobs = tryGetDirectGifSlotBlobs({
            slots: zone.slots,
            layers: zone.scene.layers,
            groupFlags: zone.scene.groupFlags,
            characterAnim: zone.scene.characterAnim,
            frameSettings: zone.scene.frameSettings,
            effectSettings: zone.scene.effectSettings,
            glitchSettings: zone.scene.glitchSettings,
          });
          if (zDirectBlobs) {
            for (const slot of zone.slots) {
              const blob = zDirectBlobs.get(slot.id);
              if (!blob) continue;
              const gifName = slot.filename.replace(/\.png$/i, '.gif');
              zip.file(gifName, blob);
              allReadmeSlots.push(slot);
              outputFiles.push({
                name: gifName,
                sizeBytes: blob.size,
                overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
              });
              exportedEntries.push({
                name: gifName,
                sizeBytes: blob.size,
                overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
                width: Math.round(slot.width),
                height: Math.round(slot.height),
                zoneId: zone.id,
              });
            }
          } else {
            const zQ = resolveShowcaseQuality(zone.exportQuality);
            const zHasVideoSrc = Boolean(bgVideo || zShimmerVid || zFxVid);
            const zVideoDur =
              bgVideo && Number.isFinite(bgVideo.duration) && bgVideo.duration > 0
                ? bgVideo.duration
                : Math.max(zShimmerVid?.duration || 0, zFxVid?.duration || 0);
            const zSchedule = buildGifFrameSchedule(
              Array.from(zLayerGifs.values()),
              zHasVideoSrc,
              zVideoDur,
              zQ.fps,
              opts.gifLoopSettings
            );
            const encoders = zone.slots.map((slot) => {
              const c = document.createElement('canvas');
              c.width = Math.round(slot.width);
              c.height = Math.round(slot.height);
              return {
                slot,
                canvas: c,
                ctx: c.getContext('2d', { willReadFrequently: true })!,
                encoder: GIFEncoder(),
                gifName: slot.filename.replace(/\.png$/i, '.gif'),
              };
            });
            for (let fi = 0; fi < zSchedule.length; fi++) {
              const step = zSchedule[fi];
              await drawZoneAt(step.timeSec);
              for (const item of encoders) {
                item.ctx.clearRect(0, 0, item.canvas.width, item.canvas.height);
                item.ctx.drawImage(
                  zMaster,
                  Math.round(item.slot.x - zBounds.x),
                  Math.round(item.slot.y - zBounds.y),
                  item.canvas.width,
                  item.canvas.height,
                  0,
                  0,
                  item.canvas.width,
                  item.canvas.height
                );
                const px = item.ctx.getImageData(0, 0, item.canvas.width, item.canvas.height).data;
                const { palette: pal, indexed } = quantizeAndMapHighQualityGifFrame(
                  px,
                  item.canvas.width,
                  item.canvas.height,
                  zQ.maxColors,
                  zQ.ditherSpread
                );
                item.encoder.writeFrame(
                  indexed,
                  item.canvas.width,
                  item.canvas.height,
                  {
                    palette: pal,
                    delay: step.delayMs,
                    repeat: 0,
                  }
                );
              }
              await new Promise((r) => window.setTimeout(r, 0));
            }
            for (const item of encoders) {
              item.encoder.finish();
              const blob = new Blob([new Uint8Array(item.encoder.bytes())], { type: 'image/gif' });
              zip.file(item.gifName, blob);
              allReadmeSlots.push(item.slot);
              outputFiles.push({
                name: item.gifName,
                sizeBytes: blob.size,
                overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
                zoneId: zone.id,
              });
              exportedEntries.push({
                name: item.gifName,
                sizeBytes: blob.size,
                overLimit: blob.size >= STEAM_GIF_LIMIT_BYTES,
                width: Math.round(item.slot.width),
                height: Math.round(item.slot.height),
                zoneId: zone.id,
              });
            }
          }
        }
      } finally {
        if (zShimmerVid) {
          zShimmerVid.pause();
          zShimmerVid.src = '';
        }
        if (zFxVid) {
          zFxVid.pause();
          zFxVid.src = '';
        }
      }
    }

    const readme = buildSteamUploadReadme({
      zipFilename: opts.zipFilename,
      mode: opts.mode ?? 'artwork',
      workshopRows: opts.workshopRows ?? 1,
      isGif: anyExportAnimated,
      slots: allReadmeSlots,
      files: outputFiles,
      background: opts.background,
      backgroundLinks: opts.backgroundLinks,
      steamAvatar: opts.steamAvatar,
      steamAvatarFrame: opts.steamAvatarFrame,
      steamProfileMeta: opts.steamProfileMeta,
      showcasesMeta: opts.showcasesMeta,
      exportedEntries,
    });
    zip.file('README.txt', readme);

    onProgress?.(96, 'Упаковка ZIP...');
    const archive = await zip.generateAsync({ type: 'blob' });
    if (!opts.skipDownload) {
      saveAs(archive, zipFilename);
    }
    onProgress?.(100, 'Готово');

    return { isGif: anyExportAnimated, files: outputFiles, zipBlob: archive };
  } finally {
    if (bgVideo) {
      bgVideo.pause();
      bgVideo.src = '';
    }
    if (shimmerVideo) {
      shimmerVideo.pause();
      shimmerVideo.src = '';
    }
    if (effectVideo) {
      effectVideo.pause();
      effectVideo.src = '';
    }
  }
}

const MODE_TITLES: Record<ShowcaseMode, string> = {
  featured: 'Избранная иллюстрация (630 px)',
  artwork: 'Витрина иллюстраций (506 + 100 px)',
  triple: 'Тройная витрина иллюстраций (100 + 414 + 100 px)',
  workshop: 'Витрина мастерской (5 колонок по 119 px)',
  adaptive: 'Адаптивная витрина (630 px)',
  avatar: 'Аватар профиля Steam (184 × 184 px)',
};

export function buildSteamUploadReadme(params: {
  zipFilename: string;
  mode: ShowcaseMode;
  workshopRows: WorkshopRows;
  isGif: boolean;
  slots: SlotRect[];
  files: Array<{ name: string; sizeBytes: number; overLimit: boolean }>;
  exportedEntries?: ExportedReadmeFileEntry[];
  background?: BackgroundState;
  backgroundLinks?: { pointsShopUrl?: string; marketUrl?: string };
  steamAvatar?: SteamAvatarChoice | null;
  steamAvatarFrame?: SteamAvatarFrameChoice | null;
  steamProfileMeta?: SteamProfileMeta | null;
  showcasesMeta?: Array<{
    id?: string;
    title: string;
    mode: ShowcaseMode;
    workshopRows: WorkshopRows;
    height: number;
    slots: SlotRect[];
  }>;
}): string {
  const {
    zipFilename,
    mode,
    workshopRows,
    isGif,
    slots,
    files,
    exportedEntries,
    background,
    backgroundLinks,
    steamAvatar,
    steamAvatarFrame,
    steamProfileMeta,
    showcasesMeta,
  } = params;

  const entries: ExportedReadmeFileEntry[] =
    exportedEntries && exportedEntries.length > 0
      ? exportedEntries
      : files.map((f, idx) => {
          const slot = slots[idx];
          const isAv = mode === 'avatar' || /^avatar\./i.test(f.name);
          return {
            name: f.name,
            sizeBytes: f.sizeBytes,
            overLimit: f.overLimit,
            width: slot ? Math.round(slot.width) : 0,
            height: slot ? Math.round(slot.height) : 0,
            zoneId: isAv ? 'avatar' : showcasesMeta?.[0]?.id || 'primary',
          };
        });

  const avatarEntry =
    entries.find((e) => e.zoneId === 'avatar' || /^avatar\./i.test(e.name)) ?? null;
  const nonAvatarEntries = entries.filter((e) => e !== avatarEntry);

  interface ReadmeShowcaseSection {
    title: string;
    mode: ShowcaseMode;
    workshopRows: WorkshopRows;
    height: number;
    files: ExportedReadmeFileEntry[];
  }

  const showcaseSections: ReadmeShowcaseSection[] = [];
  if (showcasesMeta && showcasesMeta.length > 0) {
    const usedNames = new Set<string>();
    showcasesMeta.forEach((sc, idx) => {
      const scId = sc.id || (idx === 0 ? 'primary' : '');
      const matched = nonAvatarEntries.filter(
        (e) => !usedNames.has(e.name) && scId && e.zoneId === scId
      );
      matched.forEach((m) => usedNames.add(m.name));
      if (matched.length > 0) {
        showcaseSections.push({
          title: sc.title,
          mode: sc.mode,
          workshopRows: sc.workshopRows,
          height: sc.height,
          files: matched,
        });
      }
    });
    const leftover = nonAvatarEntries.filter((e) => !usedNames.has(e.name));
    if (leftover.length > 0 && showcaseSections.length === 0) {
      showcaseSections.push({
        title: showcasesMeta[0].title,
        mode: showcasesMeta[0].mode,
        workshopRows: showcasesMeta[0].workshopRows,
        height: showcasesMeta[0].height,
        files: leftover,
      });
    } else if (leftover.length > 0) {
      showcaseSections[showcaseSections.length - 1].files.push(...leftover);
    }
  } else if (mode !== 'avatar' && nonAvatarEntries.length > 0) {
    showcaseSections.push({
      title: MODE_TITLES[mode],
      mode,
      workshopRows,
      height: 0,
      files: nonAvatarEntries,
    });
  }

  const formatEntryLine = (f: ExportedReadmeFileEntry, idx: number) => {
    const dims = f.width > 0 && f.height > 0 ? `${f.width}×${f.height} px` : '';
    const warn = f.overLimit
      ? '  [!] ПРЕВЫШАЕТ 5 МБ — сожмите в ShowCaseLab -> "Сжатие GIF"'
      : '  [OK]';
    return `    ${idx + 1}) ${f.name}${dims ? ` (${dims})` : ''} — ${formatFileSizeMb(f.sizeBytes)}${warn}`;
  };

  const getCleanExternalUrl = (raw?: string | null) => {
    const u = unwrapSteamMediaUrl(raw || '');
    return /^https?:\/\//i.test(u) ? u : '';
  };

  const anyOver = entries.some((f) => f.overLimit);
  const sep = '================================================================';
  const lines: string[] = [
    sep,
    'ShowCaseLab — ПОЛНАЯ ИНСТРУКЦИЯ И ССЫЛКИ ДЛЯ ПРОФИЛЯ STEAM',
    sep,
    '',
    `Архив: ${zipFilename}`,
    `Основная витрина: ${MODE_TITLES[mode]}${mode === 'workshop' ? ` (${workshopRows} ряд(а))` : ''}`,
    `Формат файлов: ${isGif ? 'Анимированный GIF' : 'Статичный PNG'}`,
    '',
    '0. МАТЕРИАЛЫ И ДАННЫЕ ПРОФИЛЯ',
    '----------------------------------------------------------------',
  ];

  const bgCleanUrl = getCleanExternalUrl(background?.url);
  if (background && background.url) {
    lines.push(
      `  Фон профиля: ${background.name || 'Без названия'} (${background.isVideo ? 'анимированный' : 'статичный'}, ${background.naturalWidth}×${background.naturalHeight} px)`
    );
    if (bgCleanUrl) {
      lines.push(`    URL файла: ${bgCleanUrl}`);
    }
    if (backgroundLinks?.pointsShopUrl) {
      lines.push(`    Магазин очков: ${backgroundLinks.pointsShopUrl}`);
    }
    if (backgroundLinks?.marketUrl) {
      lines.push(`    Торговая площадка: ${backgroundLinks.marketUrl}`);
    }
  } else {
    lines.push('  Фон профиля: не выбран (или локальный файл)');
  }

  if (steamAvatar) {
    lines.push(`  Аватар Steam: ${steamAvatar.name || 'Выбранный аватар'}`);
    if (steamAvatar.pointsShopUrl) {
      lines.push(`    Магазин очков: ${steamAvatar.pointsShopUrl}`);
    }
    const avCleanUrl = getCleanExternalUrl(steamAvatar.gifUrl);
    if (avCleanUrl) {
      lines.push(`    URL аватара: ${avCleanUrl}`);
    }
  } else if (avatarEntry) {
    lines.push(`  Аватар профиля: см. файл ${avatarEntry.name} в архиве (статичный PNG 184×184 px)`);
  }

  if (steamAvatarFrame) {
    lines.push(`  Рамка аватара: ${steamAvatarFrame.name || 'Выбранная рамка'}`);
    if (steamAvatarFrame.pointsShopUrl) {
      lines.push(`    Магазин очков: ${steamAvatarFrame.pointsShopUrl}`);
    }
    const frCleanUrl = getCleanExternalUrl(steamAvatarFrame.frameUrl);
    if (frCleanUrl) {
      lines.push(`    URL рамки: ${frCleanUrl}`);
    }
  }

  if (steamProfileMeta) {
    if (steamProfileMeta.personaName) {
      lines.push(`  Никнейм: ${steamProfileMeta.personaName}`);
    }
    if (typeof steamProfileMeta.level === 'number') {
      lines.push(`  Уровень профиля: ${steamProfileMeta.level}`);
    }
    if (steamProfileMeta.badge?.name) {
      lines.push(
        `  Значок: ${steamProfileMeta.badge.name}${steamProfileMeta.badge.xp ? ` (${steamProfileMeta.badge.xp})` : ''}`
      );
    }
    if (steamProfileMeta.summary) {
      lines.push(`  Описание профиля: ${steamProfileMeta.summary.replace(/\s+/g, ' ').trim()}`);
    }
  }

  if (showcaseSections.length > 0) {
    lines.push('', '  Витрины в макете (в Steam доступно до 6 загружаемых витрин):');
    showcaseSections.forEach((sc, idx) => {
      lines.push(
        `    ${idx + 1}. ${sc.title} — ${MODE_TITLES[sc.mode]}${
          sc.mode === 'workshop' ? ` (${sc.workshopRows} ряд(а))` : ''
        }${sc.height > 0 ? `, высота ${sc.height} px` : ''}, файлов: ${sc.files.length}`
      );
    });
  }

  lines.push(
    '',
    '  Полезные разделы Steam:',
    '    • Витрины профиля: https://steamcommunity.com/my/edit/showcases',
    '    • Фон профиля:     https://steamcommunity.com/my/edit/background',
    '    • Аватар и рамка:  https://steamcommunity.com/my/edit/avatar',
    '    • Магазин очков:   https://store.steampowered.com/points/shop',
    '',
    '1. СОДЕРЖИМОЕ АРХИВА (ПРОВЕРКА ЛИМИТА STEAM 5 МБ)',
    '----------------------------------------------------------------'
  );

  showcaseSections.forEach((sc, sIdx) => {
    lines.push(`  [Витрина ${sIdx + 1}] ${sc.title} — ${MODE_TITLES[sc.mode]}`);
    sc.files.forEach((f, i) => lines.push(formatEntryLine(f, i)));
  });

  if (avatarEntry) {
    lines.push('  [Аватар профиля — загружается отдельно, НЕ в витрины]');
    lines.push(formatEntryLine(avatarEntry, 0));
  }

  if (anyOver) {
    lines.push(
      '',
      '  ВАЖНО: Steam не принимает GIF тяжелее 5 МБ.',
      '  Откройте раздел "Сжатие GIF" в ShowCaseLab, загрузите помеченный файл',
      '  и уменьшите размер до < 4.9 МБ перед загрузкой в Steam.'
    );
  }

  lines.push(
    '',
    '2. ПОШАГОВАЯ ЗАГРУЗКА И ДОБАВЛЕНИЕ ВИТРИН (ПО ОДНОЙ)',
    '----------------------------------------------------------------'
  );

  if (showcaseSections.length === 0) {
    lines.push('  Витрины в этом архиве отсутствуют — перейдите сразу к разделу аватара и фона.');
  } else {
    lines.push(
      '  Загружайте файлы ЧЕРЕЗ БРАУЗЕР (Chrome, Edge, Vivaldi, Firefox),',
      '  чтобы была доступна консоль разработчика (F12).',
      '  Страница загрузки (и для Мастерской, и для Иллюстраций):',
      '    https://steamcommunity.com/sharedfiles/edititem/767/3/',
      '  (Если консоль запретит вставку — введите allow pasting и нажмите Enter.)',
      ''
    );

    showcaseSections.forEach((sc, sIdx) => {
      const n = sIdx + 1;
      const isWorkshop = sc.mode === 'workshop';
      const consoleCmd = isWorkshop
        ? "$J('[name=consumer_app_id]').val(480);$J('[name=file_type]').val(0);$J('[name=visibility]').val(0);"
        : "$J('#image_width').val(1000).attr('id',''),$J('#image_height').val(1).attr('id','');";
      const showcaseSteamLabel = isWorkshop
        ? '«Витрина мастерской» (My Workshop Showcase)'
        : sc.mode === 'featured' || sc.mode === 'adaptive'
        ? '«Избранная иллюстрация» (Featured Artwork)'
        : '«Витрина иллюстраций» (Artwork Showcase)';

      lines.push(
        `  --- ВИТРИНА ${n} ИЗ ${showcaseSections.length}: ${sc.title} (${MODE_TITLES[sc.mode]}${
          isWorkshop ? ` · ${sc.workshopRows} ряд(а)` : ''
        }) ---`,
        `  Шаг ${n}.1 — Загрузите ТОЛЬКО файлы этой витрины (${sc.files.length} шт.):`,
        ...sc.files.map((f, fi) => `    ${fi + 1}) ${f.name}`),
        '',
        '    Для каждого файла из списка выше:',
        '      a) Откройте https://steamcommunity.com/sharedfiles/edititem/767/3/',
        '      b) Введите название (например, невидимый символ «⠀» или номер).',
        '      c) Выберите файл, нажмите F12 -> Console, вставьте код и нажмите Enter:',
        `         ${consoleCmd}`,
        '      d) Поставьте галочку подтверждения авторства и нажмите «Сохранить и продолжить».',
        '',
        `  Шаг ${n}.2 — Сразу добавьте витрину №${n} в профиль:`,
        '      a) Откройте https://steamcommunity.com/my/edit/showcases',
        `      b) Выберите тип: ${showcaseSteamLabel}.`
      );

      if (isWorkshop) {
        lines.push('      c) Заполните слоты слева направо, сверху вниз:');
        sc.files.forEach((f, fi) => {
          lines.push(`         Слот #${fi + 1}: ${f.name}`);
        });
      } else if (sc.mode === 'artwork' && sc.files.length >= 2) {
        lines.push(
          `      c) Большой левый слот (506 px): ${sc.files[0].name}`,
          `         Узкий правый слот (100 px):  ${sc.files[1].name}`
        );
      } else if (sc.mode === 'triple' && sc.files.length >= 3) {
        lines.push(
          `      c) Левый слот (100 px):  ${sc.files[0].name}`,
          `         Центр (414 px):       ${sc.files[1].name}`,
          `         Правый слот (100 px): ${sc.files[2].name}`
        );
      } else {
        sc.files.forEach((f, fi) => {
          lines.push(`      c) Слот #${fi + 1}: ${f.name}`);
        });
      }

      lines.push('      d) Прокрутите вниз и нажмите «Сохранить».');

      if (sIdx < showcaseSections.length - 1) {
        lines.push(
          '',
          `  >>> ПЕРЕДЫШКА: откройте профиль и убедитесь, что витрина №${n} отображается ровно.`,
          `      Когда будете готовы, переходите к витрине №${n + 1}.`,
          ''
        );
      }
    });
  }

  if (avatarEntry || steamAvatar || steamAvatarFrame) {
    lines.push(
      '',
      '3. АВАТАР И РАМКА ПРОФИЛЯ (ОТДЕЛЬНО, БЕЗ КОНСОЛИ)',
      '----------------------------------------------------------------',
      '  Страница редактирования аватара и рамки:',
      '    https://steamcommunity.com/my/edit/avatar'
    );
    if (avatarEntry) {
      lines.push(
        `  • Статичный файл в архиве: ${avatarEntry.name} (${avatarEntry.width || 184}×${avatarEntry.height || 184} px)`,
        '    Загрузите его напрямую через кнопку «Загрузить аватар» — код в консоль НЕ нужен.',
        '    (Steam не принимает свои анимированные GIF на аватар.)'
      );
    }
    if (steamAvatar?.pointsShopUrl) {
      lines.push(
        `  • Аватар из Магазина очков (${steamAvatar.name || 'Steam'}):`,
        `    ${steamAvatar.pointsShopUrl}`
      );
    }
    if (steamAvatarFrame?.pointsShopUrl) {
      lines.push(
        `  • Рамка аватара из Магазина очков (${steamAvatarFrame.name || 'Steam'}):`,
        `    ${steamAvatarFrame.pointsShopUrl}`
      );
    }
  }

  lines.push(
    '',
    '4. НАСТРОЙКА ФОНА ПРОФИЛЯ (ЧТОБЫ ВСЁ СОВПАЛО ПО ПИКСЕЛЯМ)',
    '----------------------------------------------------------------',
    '  1) Перейдите в раздел «Фон профиля»:',
    '     https://steamcommunity.com/my/edit/background'
  );

  if (background && background.url) {
    lines.push(`  2) Выберите фон: ${background.name || 'Фон из конструктора'}`);
    if (backgroundLinks?.pointsShopUrl) {
      lines.push(`     Магазин очков:     ${backgroundLinks.pointsShopUrl}`);
    }
    if (backgroundLinks?.marketUrl) {
      lines.push(`     Торговая площадка: ${backgroundLinks.marketUrl}`);
    }
  } else {
    lines.push('  2) Выберите ТОТ ЖЕ фон Steam, который был выбран в Конструкторе.');
  }

  lines.push(
    '  3) В настройке «Размер фона» выберите «Полный экран» (Full Size),',
    '     НЕ «Исходный размер».',
    '  4) Нажмите «Сохранить» и откройте свой профиль — иллюстрации совпадут с фоном!',
    '',
    '5. ЕСЛИ ЧТО-ТО ПОШЛО НЕ ТАК',
    '----------------------------------------------------------------',
    '  • Нет раздела «Витрины»? В Steam он открывается с 10-го уровня аккаунта.',
    '  • Ошибка «Доступ закрыт» / не видно иллюстрации? В свойствах загруженного',
    '    файла поставьте доступ «Открытый» (Public).',
    '  • Картинка сжалась или обрезалась? Убедитесь, что вставили код для ЭТОГО',
    '    типа витрины в Console (F12) ДО нажатия «Сохранить и продолжить».',
    '  • Консоль браузера ругается на вставку? Введите вручную allow pasting и Enter.',
    '  • Прозрачный/битый GIF? Вес файла должен быть строго меньше 5 МБ (5 242 880 байт).',
    '',
    sep,
    'Создано в ShowCaseLab — 100% локально, бесплатно и без загрузки на сторонние серверы.',
    sep
  );

  return lines.join('\n');
}

