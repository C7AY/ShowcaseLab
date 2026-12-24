import { saveAs } from 'file-saver';
import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import JSZip from 'jszip';
import type {
  BackgroundState,
  BuilderZoneId,
  CanvasLayer,
  ImageLayer,
  ShowcaseMode,
  SlotRect,
  TextLayer,
  WorkshopRows,
  ZoneSceneState,
} from '../types/builder';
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
  extraZones?: StudioExportExtraZone[];
  onProgress?: (percent: number, label: string) => void;
}

export function isSceneAnimated(opts: {
  background: BackgroundState;
  frameSettings: FrameSettings;
  effectSettings: EffectSettings;
  characterAnim: CharacterAnimSettings;
  glitchSettings: GlitchSettings;
  layers: CanvasLayer[];
  groupFlags: LayerGroupFlagsMap;
}): boolean {
  if (opts.groupFlags.background.visible && opts.background.isVideo && opts.background.url) {
    return true;
  }
  if (
    opts.groupFlags.frame.visible &&
    opts.frameSettings.assetUrl &&
    opts.frameSettings.type === 'animated'
  ) {
    return true;
  }
  if (opts.groupFlags.effects.visible && opts.effectSettings.assetUrl && opts.effectSettings.isVideo) {
    return true;
  }
  if (
    opts.groupFlags.character.visible &&
    opts.characterAnim.mode !== 'none' &&
    opts.layers.some((l) => l.visible)
  ) {
    return true;
  }
  if (
    opts.groupFlags.character.visible &&
    opts.layers.some(
      (l) =>
        l.visible &&
        l.type === 'text' &&
        (l as TextLayer).animMode &&
        (l as TextLayer).animMode !== 'none'
    )
  ) {
    return true;
  }
  if (
    opts.groupFlags.character.visible &&
    opts.layers.some((l) => {
      if (!l.visible || l.type !== 'image') return false;
      const im = l as ImageLayer;
      const hasAnimatedContour =
        Boolean(im.contourEffect) &&
        im.contourEffect!.mode !== 'none' &&
        im.contourEffect!.mode !== 'outline' &&
        im.contourEffect!.intensity > 0;
      return (
        im.isAnimatedGif ||
        Boolean(getCachedAnimatedGif(im.src)) ||
        hasAnimatedContour
      );
    })
  ) {
    return true;
  }
  if (opts.glitchSettings.mode !== 'off' && opts.glitchSettings.strength > 0) {
    return true;
  }
  return false;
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

// Character transform helper imported from ./studioEffects

/**
 * Deterministic offscreen renderer for both PNG (single frame) and animated GIF ZIP export.
 * Guarantees exact layer stack order, luminance-keyed particles, source-atop frame shimmer,
 * character animation, and all 12 Glitch modes cut precisely to Steam slot gaps!
 */
export async function exportStudioToZip(
  opts: StudioExportOptions
): Promise<{ isGif: boolean; files: Array<{ name: string; sizeBytes: number; overLimit: boolean }> }> {
  const extraZones = (opts.extraZones ?? []).filter((z) => z.slots.length > 0);
  const animated =
    (opts.mode !== 'avatar' && isSceneAnimated(opts)) ||
    extraZones
      .filter((z) => z.id !== 'avatar')
      .some((z) =>
        isSceneAnimated({
          background: opts.background,
          frameSettings: z.scene.frameSettings,
          effectSettings: z.scene.effectSettings,
          characterAnim: z.scene.characterAnim,
          glitchSettings: z.scene.glitchSettings,
          layers: z.scene.layers,
          groupFlags: z.scene.groupFlags,
        })
      );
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

  // Re-evaluate animation state after actually decoding any GIF layers
  const effectiveAnimated = animated || loadedLayerGifs.size > 0;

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
            timeSec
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
            timeSec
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
              timeSec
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
        timeSec
      );
    }
  };

  const zip = new JSZip();
  const outputFiles: Array<{ name: string; sizeBytes: number; overLimit: boolean }> = [];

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
        }
      }
    } else {
      const fps = 12;
      const durationSec = 2.5;
      const frameCount = Math.round(fps * durationSec);
      const delayMs = Math.round(1000 / fps);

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
        await drawSceneAtTime(i / fps);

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
          const palette = quantize(pixels, 128, { format: 'rgb565' });
          const indexed = applyPalette(pixels, palette, 'rgb565');
          item.encoder.writeFrame(indexed, item.canvas.width, item.canvas.height, {
            palette,
            delay: delayMs,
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
        });
      }
    }

    // Render any additional independent zones (2nd showcase, background-synced Avatar)
    const allReadmeSlots: SlotRect[] = [...slots];
    for (const zone of extraZones) {
      onProgress?.(93, `Рендер зоны: ${zone.label}...`);
      const zBounds = getShowcaseBounds(zone.slots);
      const zW = Math.max(1, Math.round(zBounds.width));
      const zH = Math.max(1, Math.round(zBounds.height));
      // Steam does NOT allow uploading custom animated GIF avatars — always export static 2x PNG.
      const zAnimated =
        zone.id === 'avatar'
          ? false
          : isSceneAnimated({
              background,
              frameSettings: zone.scene.frameSettings,
              effectSettings: zone.scene.effectSettings,
              characterAnim: zone.scene.characterAnim,
              glitchSettings: zone.scene.glitchSettings,
              layers: zone.scene.layers,
              groupFlags: zone.scene.groupFlags,
            });
      const zSs = zAnimated ? 1 : 2;
      const zRW = zW * zSs;
      const zRH = zH * zSs;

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
            tSec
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
            }
          }
        } else {
          const zFps = 12;
          const zFrames = Math.round(zFps * 2.5);
          const zDelay = Math.round(1000 / zFps);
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
          for (let fi = 0; fi < zFrames; fi++) {
            await drawZoneAt(fi / zFps);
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
              const pal = quantize(px, 128, { format: 'rgb565' });
              item.encoder.writeFrame(applyPalette(px, pal, 'rgb565'), item.canvas.width, item.canvas.height, {
                palette: pal,
                delay: zDelay,
                repeat: 0,
              });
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
            });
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
      isGif: effectiveAnimated,
      slots: allReadmeSlots,
      files: outputFiles,
    });
    zip.file('README.txt', readme);

    onProgress?.(96, 'Упаковка ZIP...');
    const archive = await zip.generateAsync({ type: 'blob' });
    saveAs(archive, zipFilename);
    onProgress?.(100, 'Готово');

    return { isGif: effectiveAnimated, files: outputFiles };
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
}): string {
  const { zipFilename, mode, workshopRows, isGif, slots, files } = params;
  const anyOver = files.some((f) => f.overLimit);
  const sep = '================================================================';
  const lines: string[] = [
    sep,
    'ShowCaseLab — ПОЛНАЯ ИНСТРУКЦИЯ ПО ЗАГРУЗКЕ ВИТРИНЫ В STEAM',
    sep,
    '',
    `Архив: ${zipFilename}`,
    `Режим витрины: ${MODE_TITLES[mode]}${mode === 'workshop' ? ` (${workshopRows} ряд(а))` : ''}`,
    `Формат файлов: ${isGif ? 'Анимированный GIF' : 'Статичный PNG'}`,
    '',
    '1. СОДЕРЖИМОЕ АРХИВА (ПРОВЕРКА ЛИМИТА STEAM 5 МБ)',
    '----------------------------------------------------------------',
    ...files.map((f, idx) => {
      const slot = slots[idx];
      const dims = slot ? `${Math.round(slot.width)}×${Math.round(slot.height)} px` : '';
      const warn = f.overLimit
        ? '  [!] ПРЕВЫШАЕТ 5 МБ — сожмите в ShowCaseLab -> "Сжатие GIF"'
        : '  [OK]';
      return `  ${idx + 1}) ${f.name}${dims ? ` (${dims})` : ''} — ${formatFileSizeMb(f.sizeBytes)}${warn}`;
    }),
  ];

  if (anyOver) {
    lines.push(
      '',
      '  ВАЖНО: Steam не принимает GIF тяжелее 5 МБ.',
      '  Откройте раздел "Сжатие GIF" в ShowCaseLab, загрузите помеченный файл',
      '  и уменьшите размер до < 4.9 МБ перед загрузкой в Steam.'
    );
  }

  if (mode === 'avatar' || files.some((f) => /avatar/i.test(f.name))) {
    lines.push(
      '',
      '  ПРАВИЛО STEAM ДЛЯ АВАТАРА:',
      '  Steam НЕ позволяет загружать свои анимированные GIF-аватары —',
      '  ваш макет сохранён как статичный avatar.png (184×184 px).',
      '  Анимированный аватар можно приобрести только в Магазине очков Steam:',
      '  https://store.steampowered.com/points/shop/c/avatar'
    );
  }

  lines.push('', '2. ПОШАГОВАЯ ЗАГРУЗКА ФАЙЛОВ В STEAM', '----------------------------------------------------------------');

  if (mode === 'avatar') {
    lines.push(
      '  1) Откройте в браузере (или клиенте Steam) страницу редактирования аватара:',
      '     https://steamcommunity.com/my/edit/avatar',
      `  2) Нажмите кнопку «Загрузить аватар» и выберите файл: ${files[0]?.name ?? 'avatar.png'}`,
      '  3) Проверьте рамку обрезки (184×184 px) и нажмите «Сохранить» внизу страницы.'
    );
  } else if (mode === 'workshop') {
    lines.push(
      '  ВАЖНО: все файлы загружаются ЧЕРЕЗ БРАУЗЕР (Chrome, Edge, Vivaldi, Firefox),',
      '  чтобы была доступна консоль разработчика (F12).',
      '',
      '  Страница загрузки иллюстраций (используется для обхода высоты в Мастерской):',
      '    https://steamcommunity.com/sharedfiles/edititem/767/3/',
      '',
      '  Порядок загрузки (СТРОГО ПО ОЧЕРЕДИ — СЛЕВА НАПРАВО, СВЕРХУ ВНИЗ):',
      ...files.map((f, i) => `    Шаг ${i + 1}: загрузите "${f.name}"`),
      '',
      '  Для КАЖДОГО файла выполните следующие действия:',
      '    a) Откройте ссылку: https://steamcommunity.com/sharedfiles/edititem/767/3/',
      '    b) Введите название (например, невидимый символ «⠀» или номер 1, 2, 3...).',
      '    c) Нажмите «Выберите файл» и укажите нужный файл из списка выше.',
      '    d) Нажмите F12 -> вкладка «Console» (Консоль).',
      '       (Если браузер попросит подтверждение — введите: allow pasting и нажмите Enter)',
      '    e) Вставьте следующий код и нажмите Enter:',
      '       $J(\'[name=consumer_app_id]\').val(480);$J(\'[name=file_type]\').val(0);$J(\'[name=visibility]\').val(0);',
      '    f) Закройте консоль, поставьте галочку',
      '       «Я подтверждаю, что являюсь автором...»',
      '    g) Нажмите «Сохранить и продолжить».',
      '    h) Повторите пункты a)–g) для всех оставшихся полос витрины.',
      '',
      '  Совет: сначала загружайте полосу №1 (левую), затем №2, №3, №4, №5.',
      '  Если нужно несколько рядов, загружайте сначала 1-й ряд слева направо,',
      '  затем 2-й и 3-й ряды.'
    );
  } else {
    // featured, artwork, triple, adaptive
    const showcaseLabel =
      mode === 'featured' || mode === 'adaptive'
        ? '«Избранная иллюстрация» (Featured Artwork)'
        : '«Витрина иллюстраций» (Artwork Showcase)';

    lines.push(
      '  ВАЖНО: загружайте файлы ЧЕРЕЗ БРАУЗЕР (Chrome, Edge, Vivaldi, Firefox),',
      '  чтобы была доступна консоль разработчика (F12) для сохранения полной высоты.',
      '',
      '  Страница загрузки иллюстрации Steam:',
      '    https://steamcommunity.com/sharedfiles/edititem/767/3/',
      '',
      '  Порядок загрузки файлов:',
      ...files.map((f, i) => `    ${i + 1}) ${f.name}`),
      '',
      '  Для КАЖДОГО файла выполните следующие шаги:',
      '    a) Перейдите по ссылке: https://steamcommunity.com/sharedfiles/edititem/767/3/',
      '    b) В поле «Название» введите короткое имя или невидимый символ «⠀».',
      '    c) Нажмите «Выберите файл» и загрузите файл из списка выше.',
      '    d) Нажмите клавишу F12 -> перейдите на вкладку «Console» (Консоль).',
      '       (Если браузер запретит вставку — напишите allow pasting и нажмите Enter)',
      '    e) Вставьте код для загрузки ПОЛНОЙ ВЫСОТЫ без обрезки и нажмите Enter:',
      '       $J(\'#image_width\').val(1000).attr(\'id\',\'\'),$J(\'#image_height\').val(1).attr(\'id\',\'\');',
      '    f) Поставьте галочку «Я подтверждаю, что являюсь автором этой иллюстрации».',
      '    g) Нажмите синюю кнопку «Сохранить и продолжить».',
      '    h) Повторите для каждого следующего файла в архиве.'
    );

    if (mode === 'triple') {
      lines.push(
        '',
        '  ПРИМЕЧАНИЕ ДЛЯ ТРОЙНОЙ ВИТРИНЫ (100 + 414 + 100):',
        '  1) triple_left.png/.gif   — узкая левая полоса (100 px)',
        '  2) triple_center.png/.gif — центральная часть (414 px)',
        '  3) triple_right.png/.gif  — узкая правая полоса (100 px)',
        '  Убедитесь, что все 3 файла загружены как открытые иллюстрации.'
      );
    }

    lines.push(
      '',
      `  3. КАК ДОБАВИТЬ ${showcaseLabel.toUpperCase()} В ПРОФИЛЬ`,
      '  ----------------------------------------------------------------',
      '  1) Откройте свой профиль Steam -> нажмите «Редактировать профиль».',
      '  2) В левом меню перейдите в раздел «Витрины»:',
      '     https://steamcommunity.com/my/edit/showcases',
      `  3) В выпадающем списке выберите: ${showcaseLabel}.`
    );

    if (mode === 'artwork' && files.length >= 2) {
      lines.push(
        `  4) В БОЛЬШОЙ левый слот (506 px) выберите файл: ${files[0].name}`,
        `  5) В УЗКИЙ правый слот (100 px) выберите файл:  ${files[1].name}`
      );
    } else if (mode === 'triple' && files.length >= 3) {
      lines.push(
        `  4) Левый слот (100 px):  ${files[0].name}`,
        `  5) Центр (414 px):       ${files[1].name}`,
        `  6) Правый слот (100 px): ${files[2].name}`
      );
    } else if (files.length >= 1) {
      lines.push(`  4) В центральный слот (630 px) выберите файл: ${files[0].name}`);
    }

    lines.push('  7) Прокрутите вниз и нажмите «Сохранить» (Save).');
  }

  if (mode === 'workshop') {
    lines.push(
      '',
      '  3. КАК ДОБАВИТЬ ВИТРИНУ МАСТЕРСКОЙ В ПРОФИЛЬ',
      '  ----------------------------------------------------------------',
      '  1) Откройте свой профиль Steam -> «Редактировать профиль».',
      '  2) Перейдите в раздел «Витрины»:',
      '     https://steamcommunity.com/my/edit/showcases',
      '  3) Выберите витрину «Витрина мастерской» (My Workshop Showcase).',
      '  4) Заполните слоты СЛЕВА НАПРАВО (5 слотов в ряд):',
      ...files.map((f, i) => `     Слот #${i + 1}: выберите "${f.name}"`),
      '  5) Прокрутите вниз и нажмите «Сохранить».'
    );
  }

  lines.push(
    '',
    '4. НАСТРОЙКА ФОНА ПРОФИЛЯ (ЧТОБЫ ВСЁ СОВПАЛО ПО ПИКСЕЛЯМ)',
    '----------------------------------------------------------------',
    '  1) Перейдите в раздел «Фон профиля»:',
    '     https://steamcommunity.com/my/edit/background',
    '  2) Выберите ТОТ ЖЕ фон Steam, который был выбран в Конструкторе.',
    '  3) В настройке «Размер фона» выберите «Полный экран» (Full Size),',
    '     НЕ «Исходный размер».',
    '  4) Нажмите «Сохранить» и откройте свой профиль — иллюстрации совпадут с фоном!',
    '',
    '5. ЕСЛИ ЧТО-ТО ПОШЛО НЕ ТАК',
    '----------------------------------------------------------------',
    '  • Нет раздела «Витрины»? В Steam он открывается с 10-го уровня аккаунта.',
    '  • Ошибка «Доступ закрыт» / не видно иллюстрации? В свойствах загруженного',
    '    файла поставьте доступ «Открытый» (Public).',
    '  • Картинка сжалась или обрезалась? Убедитесь, что вставили код в Console (F12)',
    '    ДО нажатия «Сохранить и продолжить».',
    '  • Консоль браузера ругается на вставку? Введите вручную allow pasting и Enter.',
    '  • Прозрачный/битый GIF? Вес файла должен быть строго меньше 5 МБ (5 242 880 байт).',
    '',
    sep,
    'Создано в ShowCaseLab — 100% локально, бесплатно и без загрузки на сторонние серверы.',
    sep
  );

  return lines.join('\n');
}

