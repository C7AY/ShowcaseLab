import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  BuilderDraft,
  ImageLayer,
  SlotRect,
  TextLayer,
  ZoneSceneState,
} from '../../types/builder';
import {
  DEFAULT_GROUP_FLAGS,
  DEFAULT_LAYER_ORDER,
} from '../../types/studio';
import {
  applyGlitchEffect,
  compositeFrameAcrossSlots,
  renderLuminanceEffectCanvas,
} from '../../utils/compositing';
import {
  STEAM_GRID,
  computeBgDisplayHeight,
  getShowcaseBounds,
  getShowcaseSlots,
} from '../../utils/steamGeometry';
import {
  drawCharacterImageOnCanvas,
  drawStyledTextOnCanvas,
  getCharAnimTransform,
} from '../../utils/studioEffects';
import {
  getSyncedGifFrameAtTime,
  isLikelyGifUrl,
  loadAnimatedGif,
  type CachedAnimatedGif,
} from '../../utils/animatedGifCache';

interface LiveDraftShowcaseProps {
  draft: BuilderDraft;
  /** Render only the 184x184 avatar slot if true */
  avatarOnly?: boolean;
  /** Optional explicit slot list (e.g., secondary stacked showcase) */
  slotsOverride?: SlotRect[];
  /** Optional independent scene state (layers, frame, effects, glitch) for this zone */
  sceneOverride?: ZoneSceneState;
  /** Shared HTMLVideoElement owned by parent Preview so background & cutouts stay 100% frame-synced */
  sharedBgVideo?: HTMLVideoElement | null;
  /** Optional className applied to canvas wrapper */
  className?: string;
}

function loadImg(src: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new window.Image();
    if (/^https?:\/\//i.test(src)) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      if (img.crossOrigin) {
        const fb = new window.Image();
        fb.onload = () => resolve(fb);
        fb.onerror = () => resolve(null);
        fb.src = src;
        return;
      }
      resolve(null);
    };
    img.src = src;
  });
}

function loadVideo(src: string | null | undefined): HTMLVideoElement | null {
  if (!src) return null;
  const v = document.createElement('video');
  v.src = src;
  v.muted = true;
  v.loop = true;
  v.playsInline = true;
  if (/^https?:\/\//i.test(src)) v.crossOrigin = 'anonymous';
  v.play().catch(() => {});
  return v;
}

/**
 * Live animated Steam showcase preview rendered directly from the Builder draft
 * so pressing "Превью" always displays the exact characters, text animations,
 * cutout frames with crisp shimmering contours, effects, and glitch settings.
 */
export function LiveDraftShowcase({
  draft,
  avatarOnly = false,
  slotsOverride,
  sceneOverride,
  sharedBgVideo = null,
  className = '',
}: LiveDraftShowcaseProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [assetsReady, setAssetsReady] = useState(0);

  const activeLayers = sceneOverride?.layers ?? draft.layers;
  const activeLayerOrder = sceneOverride?.layerOrder ?? draft.layerOrder;
  const activeGroupFlags = sceneOverride?.groupFlags ?? draft.groupFlags;
  const activeCharAnim = sceneOverride?.characterAnim ?? draft.characterAnim;
  const activeFrameSettings = sceneOverride?.frameSettings ?? draft.frameSettings;
  const activeEffectSettings = sceneOverride?.effectSettings ?? draft.effectSettings;
  const activeGlitchSettings = sceneOverride?.glitchSettings ?? draft.glitchSettings;

  const slots = useMemo(
    () =>
      slotsOverride && slotsOverride.length > 0
        ? slotsOverride
        : avatarOnly
          ? getShowcaseSlots('avatar', STEAM_GRID.AVATAR_SIZE, 1)
          : getShowcaseSlots(draft.mode, draft.showcaseHeight, draft.workshopRows),
    [slotsOverride, avatarOnly, draft.mode, draft.showcaseHeight, draft.workshopRows]
  );

  const bounds = useMemo(() => getShowcaseBounds(slots), [slots]);
  const bgDispH = useMemo(
    () => computeBgDisplayHeight(draft.background.naturalWidth, draft.background.naturalHeight),
    [draft.background.naturalWidth, draft.background.naturalHeight]
  );

  // Fast hardware-accelerated DOM path: bypass JS GIF decoding completely when there are no
  // canvas effects, frames, glitch, text layers, rotation/flip, or color adjustments.
  const canUseFastDomRender = useMemo(() => {
    if (avatarOnly) return false;
    const gf = activeGroupFlags ?? DEFAULT_GROUP_FLAGS;
    const gs = activeGlitchSettings ?? { mode: 'off' as const, strength: 0 };
    const ca = activeCharAnim ?? { mode: 'none' as const };
    if (!gf.character.visible) return false;
    if (ca.mode !== 'none') return false;
    if (gs.mode !== 'off' && gs.strength > 0) return false;
    if (gf.frame.visible && activeFrameSettings?.assetUrl) return false;
    if (gf.effects.visible && activeEffectSettings?.assetUrl) return false;

    const visibleLayers = activeLayers.filter((l) => l.visible);
    if (visibleLayers.length === 0) return false;
    if (!visibleLayers.every((l) => l.type === 'image')) return false;

    return (visibleLayers as ImageLayer[]).every((im) => {
      if (im.flipX || Math.abs(im.rotation) > 0.1 || im.opacity < 0.99) return false;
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
    });
  }, [
    avatarOnly,
    activeGroupFlags,
    activeGlitchSettings,
    activeCharAnim,
    activeFrameSettings?.assetUrl,
    activeEffectSettings?.assetUrl,
    activeLayers,
  ]);

  const mediaRef = useRef<{
    bgImg: HTMLImageElement | null;
    bgVideo: HTMLVideoElement | null;
    frameImg: HTMLImageElement | null;
    shimmerVideo: HTMLVideoElement | null;
    fxImg: HTMLImageElement | null;
    fxVideo: HTMLVideoElement | null;
    layerImgs: Map<string, HTMLImageElement>;
    layerGifs: Map<string, CachedAnimatedGif>;
  }>({
    bgImg: null,
    bgVideo: null,
    frameImg: null,
    shimmerVideo: null,
    fxImg: null,
    fxVideo: null,
    layerImgs: new Map(),
    layerGifs: new Map(),
  });

  useEffect(() => {
    if (canUseFastDomRender) return;
    let cancelled = false;
    const prev = mediaRef.current;
    prev.bgVideo?.pause();
    prev.shimmerVideo?.pause();
    prev.fxVideo?.pause();

    const ownBgVideo =
      draft.background.isVideo && !sharedBgVideo ? loadVideo(draft.background.url) : null;
    const shimmerVideo =
      activeFrameSettings?.type === 'animated'
        ? loadVideo(activeFrameSettings.shimmerUrl)
        : null;
    const fxVideo =
      activeEffectSettings?.isVideo ? loadVideo(activeEffectSettings.assetUrl) : null;

    Promise.all([
      draft.background.isVideo ? Promise.resolve(null) : loadImg(draft.background.url),
      loadImg(activeFrameSettings?.assetUrl),
      activeEffectSettings?.isVideo
        ? Promise.resolve(null)
        : loadImg(activeEffectSettings?.assetUrl),
      Promise.all(
        activeLayers
          .filter((l): l is ImageLayer => l.type === 'image' && l.visible)
          .map(async (l) => {
            if (l.isAnimatedGif || l.localBlob || isLikelyGifUrl(l.src, l.mimeType, l.name)) {
              const gif = await loadAnimatedGif(l.src, {
                blob: l.localBlob,
                mimeType: l.mimeType,
                name: l.name,
              });
              if (gif) return { id: l.id, img: null, gif };
            }
            return { id: l.id, img: await loadImg(l.src), gif: null };
          })
      ),
    ]).then(([bgImg, frameImg, fxImg, imgPairs]) => {
      if (cancelled) {
        ownBgVideo?.pause();
        shimmerVideo?.pause();
        fxVideo?.pause();
        return;
      }
      const map = new Map<string, HTMLImageElement>();
      const gifMap = new Map<string, CachedAnimatedGif>();
      for (const entry of imgPairs) {
        if (entry.gif) gifMap.set(entry.id, entry.gif);
        else if (entry.img) map.set(entry.id, entry.img);
      }
      mediaRef.current = {
        bgImg,
        bgVideo: sharedBgVideo ?? ownBgVideo,
        frameImg,
        shimmerVideo,
        fxImg,
        fxVideo,
        layerImgs: map,
        layerGifs: gifMap,
      };
      setAssetsReady((n) => n + 1);
    });

    return () => {
      cancelled = true;
      ownBgVideo?.pause();
      shimmerVideo?.pause();
      fxVideo?.pause();
    };
  }, [
    draft.background.url,
    draft.background.isVideo,
    sharedBgVideo,
    activeFrameSettings?.assetUrl,
    activeFrameSettings?.type,
    activeFrameSettings?.shimmerUrl,
    activeEffectSettings?.assetUrl,
    activeEffectSettings?.isVideo,
    activeLayers,
    canUseFastDomRender,
  ]);

  useEffect(() => {
    if (canUseFastDomRender) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const worldW = Math.max(1, Math.round(bounds.width));
    const worldH = Math.max(1, Math.round(bounds.height));
    const dpr = Math.max(1, Math.min(2, Math.round(window.devicePixelRatio || 2)));
    const renderW = worldW * dpr;
    const renderH = worldH * dpr;
    canvas.width = renderW;
    canvas.height = renderH;

    const outCtx = canvas.getContext('2d', { willReadFrequently: true });
    if (!outCtx) return;
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';

    const master = document.createElement('canvas');
    master.width = renderW;
    master.height = renderH;
    const mCtx = master.getContext('2d', { willReadFrequently: true });
    if (mCtx) {
      mCtx.imageSmoothingEnabled = true;
      mCtx.imageSmoothingQuality = 'high';
    }

    const gCanvas = document.createElement('canvas');
    gCanvas.width = renderW;
    gCanvas.height = renderH;
    const gCtx = gCanvas.getContext('2d', { willReadFrequently: true });
    if (gCtx) {
      gCtx.imageSmoothingEnabled = true;
      gCtx.imageSmoothingQuality = 'high';
    }

    const scratch = document.createElement('canvas');
    const shimmerBuf = document.createElement('canvas');
    const fxBuf = document.createElement('canvas');
    fxBuf.width = renderW;
    fxBuf.height = renderH;
    const fxCtx = fxBuf.getContext('2d', { willReadFrequently: true });
    if (fxCtx) {
      fxCtx.imageSmoothingEnabled = true;
      fxCtx.imageSmoothingQuality = 'high';
    }

    const frameBuf = document.createElement('canvas');
    frameBuf.width = renderW;
    frameBuf.height = renderH;
    const fCtx = frameBuf.getContext('2d', { willReadFrequently: true });
    if (fCtx) {
      fCtx.imageSmoothingEnabled = true;
      fCtx.imageSmoothingQuality = 'high';
    }

    const layerOrder =
      activeLayerOrder && activeLayerOrder.length === 4
        ? activeLayerOrder
        : DEFAULT_LAYER_ORDER;
    const groupFlags = activeGroupFlags ?? DEFAULT_GROUP_FLAGS;
    const bgTransform = draft.bgTransform ?? { x: 0, y: 0, zoom: 1 };
    const charAnim = activeCharAnim ?? { mode: 'none', speed: 1, amplitude: 1 };
    const frameSettings = activeFrameSettings;
    const effectSettings = activeEffectSettings;
    const glitchSettings = activeGlitchSettings ?? {
      mode: 'off' as const,
      target: 'all' as const,
      strength: 0,
    };

    const drawFrame = (timeSec: number) => {
      if (!mCtx || !gCtx) return;
      const media = mediaRef.current;

      mCtx.setTransform(1, 0, 0, 1, 0, 0);
      mCtx.clearRect(0, 0, renderW, renderH);
      mCtx.fillStyle = '#0d0d0f';
      mCtx.fillRect(0, 0, renderW, renderH);

      const animOff = getCharAnimTransform(charAnim, timeSec);

      for (const groupId of layerOrder) {
        if (!groupFlags[groupId].visible) continue;
        gCtx.setTransform(1, 0, 0, 1, 0, 0);
        gCtx.clearRect(0, 0, renderW, renderH);
        gCtx.save();
        gCtx.scale(dpr, dpr);

        if (groupId === 'background') {
          const bgSrc: CanvasImageSource | null =
            sharedBgVideo ?? media.bgVideo ?? media.bgImg;
          if (
            bgSrc &&
            (!(bgSrc instanceof HTMLVideoElement) || bgSrc.readyState >= 2)
          ) {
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
            gCtx.scale(dpr, dpr);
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

            for (const layer of activeLayers) {
              if (!layer.visible) continue;
              if (filterType && layer.type !== filterType) continue;
              gCtx.save();
              gCtx.globalAlpha = layer.opacity;
              const lx = layer.x - bounds.x;
              const ly = layer.y - bounds.y;
              if (layer.type === 'image') {
                const gif = media.layerGifs.get(layer.id);
                let maxCycleMs = gif?.totalDurationMs ?? 0;
                if (gif && media.layerGifs.size > 1) {
                  for (const g of media.layerGifs.values()) {
                    if (g.totalDurationMs > maxCycleMs) maxCycleMs = g.totalDurationMs;
                  }
                }
                const img = gif
                  ? getSyncedGifFrameAtTime(gif, timeSec * 1000, maxCycleMs)
                  : media.layerImgs.get(layer.id);
                const im = layer as ImageLayer;
                if (img) {
                  gCtx.translate(lx, ly);
                  gCtx.rotate((im.rotation * Math.PI) / 180);
                  gCtx.scale(
                    (im.flipX ? -1 : 1) * Math.abs(im.scaleX),
                    Math.abs(im.scaleY)
                  );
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
            gCtx.scale(dpr, dpr);
            drawSubset('text');
          } else if (glitchSettings.target === 'text') {
            drawSubset('image');
            const tBuf = document.createElement('canvas');
            tBuf.width = renderW;
            tBuf.height = renderH;
            const tCtx = tBuf.getContext('2d', { willReadFrequently: true });
            if (tCtx) {
              tCtx.imageSmoothingEnabled = true;
              tCtx.imageSmoothingQuality = 'high';
              tCtx.save();
              tCtx.scale(dpr, dpr);
              tCtx.translate(cx + animOff.dx, cy + animOff.dy);
              tCtx.rotate((animOff.dRot * Math.PI) / 180);
              tCtx.scale(animOff.dScaleX, animOff.dScaleY);
              tCtx.translate(-cx, -cy);
              for (const layer of activeLayers) {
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
              gCtx.drawImage(tBuf, 0, 0, worldW, worldH);
            }
          } else {
            drawSubset();
          }
        }

        if (groupId === 'effects' && effectSettings?.assetUrl && fxCtx) {
          const fxSrc: CanvasImageSource | null = media.fxVideo ?? media.fxImg;
          if (
            fxSrc &&
            (!(fxSrc instanceof HTMLVideoElement) || fxSrc.readyState >= 2)
          ) {
            renderLuminanceEffectCanvas(
              fxCtx,
              fxSrc,
              renderW,
              renderH,
              effectSettings.color,
              effectSettings.brightness,
              effectSettings.opacity
            );
            const s = effectSettings.scale ?? 1;
            const fw = worldW * s;
            const fh = worldH * s;
            const fx = (worldW - fw) / 2 + (effectSettings.offsetX ?? 0);
            const fy = (worldH - fh) / 2 + (effectSettings.offsetY ?? 0);
            gCtx.drawImage(fxBuf, fx, fy, fw, fh);
          }
        }

        if (groupId === 'frame' && frameSettings && media.frameImg && fCtx) {
          compositeFrameAcrossSlots(
            fCtx,
            shimmerBuf,
            media.frameImg,
            frameSettings.type === 'animated' ? media.shimmerVideo : null,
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
        mCtx.drawImage(gCanvas, 0, 0);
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

      // Draw ONLY the exact Steam showcase slot cutouts with transparent gaps between them
      outCtx.clearRect(0, 0, renderW, renderH);
      for (const slot of slots) {
        const sx = Math.round((slot.x - bounds.x) * dpr);
        const sy = Math.round((slot.y - bounds.y) * dpr);
        const sw = Math.round(slot.width * dpr);
        const sh = Math.round(slot.height * dpr);
        outCtx.drawImage(master, sx, sy, sw, sh, sx, sy, sw, sh);
        outCtx.strokeStyle = 'rgba(255,255,255,0.08)';
        outCtx.lineWidth = dpr;
        outCtx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);
      }
    };

    drawFrame(0);

    let rafId = 0;
    let lastMs = 0;
    const startMs = performance.now();
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (now - lastMs < 50) return;
      lastMs = now;
      drawFrame((now - startMs) / 1000);
    };
    rafId = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(rafId);
  }, [
    draft,
    slots,
    bounds,
    bgDispH,
    assetsReady,
    sharedBgVideo,
    activeLayers,
    activeLayerOrder,
    activeGroupFlags,
    activeCharAnim,
    activeFrameSettings,
    activeEffectSettings,
    activeGlitchSettings,
    canUseFastDomRender,
  ]);

  if (canUseFastDomRender) {
    const visibleImgs = activeLayers.filter(
      (l): l is ImageLayer => l.type === 'image' && l.visible
    );
    const w = Math.max(1, bounds.width);
    const h = Math.max(1, bounds.height);

    return (
      <div
        className={`relative overflow-hidden ${className}`}
        style={{ aspectRatio: `${w} / ${h}` }}
      >
        {slots.map((slot) => (
          <div
            key={slot.id}
            style={{
              left: `${((slot.x - bounds.x) / w) * 100}%`,
              top: `${((slot.y - bounds.y) / h) * 100}%`,
              width: `${(slot.width / w) * 100}%`,
              height: `${(slot.height / h) * 100}%`,
            }}
            className="absolute overflow-hidden border border-white/[0.08] bg-[#0b0e14]"
          />
        ))}
        {visibleImgs.map((im) => {
          const drawW = im.width * Math.abs(im.scaleX);
          const drawH = im.height * Math.abs(im.scaleY);
          const leftPct = ((im.x - drawW / 2 - bounds.x) / w) * 100;
          const topPct = ((im.y - drawH / 2 - bounds.y) / h) * 100;
          return (
            <img
              key={im.id}
              src={im.src}
              alt={im.name}
              referrerPolicy="no-referrer"
              style={{
                left: `${leftPct}%`,
                top: `${topPct}%`,
                width: `${(drawW / w) * 100}%`,
                height: `${(drawH / h) * 100}%`,
              }}
              className="pointer-events-none absolute block object-fill"
            />
          );
        })}
      </div>
    );
  }

  return (
    <div className={className}>
      <canvas
        ref={canvasRef}
        className="block w-full h-auto"
        style={{ imageRendering: 'auto' }}
      />
    </div>
  );
}
