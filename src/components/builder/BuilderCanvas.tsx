import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import Konva from 'konva';
import {
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Shape,
  Stage,
  Text as KonvaText,
  Transformer,
} from 'react-konva';
import { buildFrameSvgDataUri, type FramePresetId } from '../../data/frames';
import type {
  BackgroundState,
  BuilderZoneId,
  CanvasLayer,
  ImageLayer,
  SlotRect,
  TextLayer,
  ZoneSceneState,
} from '../../types/builder';
import type {
  BackgroundTransform,
  CharacterAnimSettings,
  EffectSettings,
  FrameSettings,
  GlitchSettings,
  LayerGroupFlagsMap,
  MainLayerGroupId,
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
} from '../../utils/steamGeometry';
import {
  drawCharacterImageOnCanvas,
  drawStyledTextOnCanvas,
  getCharAnimTransform,
  measureStyledText,
} from '../../utils/studioEffects';
import {
  getCachedAnimatedGif,
  getSyncedGifFrameAtTime,
  isLikelyGifUrl,
  loadAnimatedGif,
  type CachedAnimatedGif,
} from '../../utils/animatedGifCache';

interface GifSyncState {
  pendingIds: Set<string>;
  durationsMs: Map<string, number>;
  epochMs: number | null;
  maxCycleMs: number;
}

export type CanvasViewMode = 'full' | 'focus';

interface SnapGuideLine {
  orientation: 'v' | 'h';
  pos: number;
}

export interface InactiveZoneItem {
  id: BuilderZoneId;
  label: string;
  slots: SlotRect[];
  scene: ZoneSceneState;
}

export interface CanvasFileDropTarget {
  zoneId?: BuilderZoneId;
  slotId?: string;
  worldPos?: { x: number; y: number };
}

function isImageOrGifFile(file: File): boolean {
  return (
    file.type.startsWith('image/') ||
    /\.(gif|png|jpe?g|webp|bmp|avif)$/i.test(file.name)
  );
}

function isLikelyProjectOnlyDrag(dt: DataTransfer | null): boolean {
  if (!dt || !dt.items || dt.items.length === 0) return false;
  const fileItems = Array.from(dt.items).filter((item) => item.kind === 'file');
  if (fileItems.length === 0) return false;
  return fileItems.every((item) => {
    const t = (item.type || '').toLowerCase();
    return (
      t === 'application/zip' ||
      t === 'application/x-zip-compressed' ||
      t === 'application/json'
    );
  });
}

function isPointInRect(
  x: number,
  y: number,
  rect: { x: number; y: number; width: number; height: number }
): boolean {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

function normalizeRotation(deg: number): number {
  let a = Math.round(deg) % 360;
  if (a > 180) a -= 360;
  if (a < -180) a += 360;
  return a === 0 ? 0 : a;
}

interface BuilderCanvasProps {
  stageRef: RefObject<Konva.Stage | null>;
  background: BackgroundState;
  bgTransform: BackgroundTransform;
  onChangeBgTransform: (patch: Partial<BackgroundTransform>) => void;
  isVideoPlaying: boolean;
  slots: SlotRect[];
  layers: CanvasLayer[];
  selectedLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  onUpdateLayer: (id: string, patch: Partial<CanvasLayer>) => void;
  onDropImageLayer?: (id: string, x: number, y: number) => void;
  onBgNaturalSize: (width: number, height: number) => void;
  layerOrder: MainLayerGroupId[];
  groupFlags: LayerGroupFlagsMap;
  characterAnim: CharacterAnimSettings;
  frameSettings: FrameSettings;
  effectSettings: EffectSettings;
  glitchSettings: GlitchSettings;
  frameId: FramePresetId;
  frameColor: string;
  frameOpacity: number;
  showMaskOverlay: boolean;
  showSteamProfileOverlay?: boolean;
  steamProfileName?: string;
  steamProfileLevel?: number | null;
  viewMode: CanvasViewMode;
  focusRowIndex?: number | null;
  showcaseHeight: number;
  allowVerticalResize?: boolean;
  onChangeShowcaseHeight?: (height: number) => void;
  primaryTitle?: string;
  secondaryTitle?: string;
  secondaryShowcaseSlots?: SlotRect[];
  activeZoneId?: BuilderZoneId;
  inactiveZones?: InactiveZoneItem[];
  onSelectZone?: (zoneId: BuilderZoneId) => void;
  activeTab?: 'background' | 'character' | 'text' | 'frame' | 'effects';
  onChangeEffectSettings?: (patch: Partial<EffectSettings>) => void;
  onDropImageFiles?: (files: File[], target?: CanvasFileDropTarget) => void;
  onFileDragActiveChange?: (active: boolean) => void;
  steamAvatarUrl?: string | null;
  steamAvatarFrameUrl?: string | null;
}

const SNAP_THRESHOLD = 8;

function useLoadedImage(src: string | null, crossOrigin = false): HTMLImageElement | null {
  const [img, setImg] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!src) {
      setImg(null);
      return;
    }

    let cancelled = false;
    const image = new window.Image();
    if (crossOrigin && /^https?:\/\//i.test(src)) {
      image.crossOrigin = 'anonymous';
    }

    image.onload = () => {
      if (!cancelled) setImg(image);
    };
    image.onerror = () => {
      if (crossOrigin && /^https?:\/\//i.test(src) && image.crossOrigin) {
        const fallback = new window.Image();
        fallback.onload = () => {
          if (!cancelled) setImg(fallback);
        };
        fallback.onerror = () => {
          if (!cancelled) setImg(null);
        };
        fallback.src = src;
        return;
      }
      if (!cancelled) setImg(null);
    };
    image.src = src;

    return () => {
      cancelled = true;
    };
  }, [src, crossOrigin]);

  return img;
}

function useLoopingVideo(src: string | null, playing: boolean): HTMLVideoElement | null {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!src) {
      setVideo(null);
      return;
    }
    const v = document.createElement('video');
    v.src = src;
    v.loop = true;
    v.muted = true;
    v.playsInline = true;
    if (/^https?:\/\//i.test(src)) {
      v.crossOrigin = 'anonymous';
    }
    const onReady = () => {
      setVideo(v);
      if (playing) {
        v.play().catch(() => {});
      }
    };
    v.addEventListener('loadeddata', onReady);
    v.load();
    return () => {
      v.removeEventListener('loadeddata', onReady);
      v.pause();
      v.src = '';
    };
  }, [src]);

  useEffect(() => {
    if (!video) return;
    if (playing) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [video, playing]);

  return video;
}

function LegacySlotFrameOverlay({
  slot,
  frameId,
  color,
  opacity,
}: {
  slot: SlotRect;
  frameId: FramePresetId;
  color: string;
  opacity: number;
}) {
  const uri = useMemo(
    () => buildFrameSvgDataUri(frameId, slot.width, slot.height, color),
    [frameId, slot.width, slot.height, color]
  );
  const frameImg = useLoadedImage(uri, false);
  if (!frameImg || frameId === 'none') return null;
  return (
    <KonvaImage
      image={frameImg}
      x={slot.x}
      y={slot.y}
      width={slot.width}
      height={slot.height}
      opacity={opacity}
      listening={false}
    />
  );
}

function CanvasImageNode({
  layer,
  isSelected,
  groupLocked,
  dimmedForGlitch,
  onSelect,
  onChange,
  onDragSnap,
  onDragEndClearSnap,
  onDropAt,
  registerNode,
  onImageLoaded,
  gifSyncRef,
  onGifResolved,
}: {
  layer: ImageLayer;
  isSelected: boolean;
  groupLocked: boolean;
  dimmedForGlitch: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<ImageLayer>) => void;
  onDragSnap: (node: Konva.Node, layer?: ImageLayer) => void;
  onDragEndClearSnap: () => void;
  onDropAt?: (x: number, y: number) => void;
  registerNode: (id: string, node: Konva.Node | null) => void;
  onImageLoaded: (id: string, img: HTMLImageElement | null) => void;
  gifSyncRef: RefObject<GifSyncState>;
  onGifResolved: (id: string, durationMs: number | null) => void;
}) {
  const img = useLoadedImage(layer.src, true);
  const [gifData, setGifData] = useState<CachedAnimatedGif | null>(null);
  const gifFrameRef = useRef<HTMLCanvasElement | null>(null);
  const ref = useRef<Konva.Image | null>(null);
  const fxNodeRef = useRef<Konva.Image | null>(null);
  const liveTransformRafRef = useRef<number | null>(null);
  const fxCanvas = useMemo(() => document.createElement('canvas'), []);

  useEffect(() => {
    let active = true;
    if (
      layer.isAnimatedGif ||
      layer.localBlob ||
      isLikelyGifUrl(layer.src, layer.mimeType, layer.name)
    ) {
      void loadAnimatedGif(layer.src, {
        blob: layer.localBlob,
        mimeType: layer.mimeType,
        name: layer.name,
      }).then((decoded) => {
        if (!active) return;
        setGifData(decoded);
        onGifResolved(layer.id, decoded ? decoded.totalDurationMs : null);
      });
    } else {
      setGifData(null);
      onGifResolved(layer.id, null);
    }
    return () => {
      active = false;
    };
  }, [layer.id, layer.src, layer.isAnimatedGif, layer.localBlob, layer.mimeType, layer.name, onGifResolved]);

  useEffect(() => {
    if (!layer.visible || !img) {
      registerNode(layer.id, null);
      return;
    }
    registerNode(layer.id, ref.current);
    return () => registerNode(layer.id, null);
  }, [layer.id, layer.visible, img, registerNode]);

  useEffect(() => {
    return () => {
      if (liveTransformRafRef.current !== null) {
        cancelAnimationFrame(liveTransformRafRef.current);
        liveTransformRafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    onImageLoaded(layer.id, img);
    return () => onImageLoaded(layer.id, null);
  }, [layer.id, img, onImageLoaded]);

  const hasContour =
    Boolean(layer.contourEffect) &&
    layer.contourEffect!.mode !== 'none' &&
    layer.contourEffect!.intensity > 0;
  const hasAnimatedContour =
    hasContour && layer.contourEffect!.mode !== 'outline';

  const hasEffectOrColor =
    (layer.charEffect && layer.charEffect !== 'none') ||
    Boolean(layer.fitToBg) ||
    Math.abs((layer.brightness ?? 1) - 1) > 0.01 ||
    Math.abs((layer.contrast ?? 1) - 1) > 0.01 ||
    Math.abs(layer.hue ?? 0) > 0.5 ||
    Math.abs((layer.saturation ?? 1) - 1) > 0.01 ||
    hasContour;

  const hasCrop =
    (layer.cropX ?? 0) > 0.001 ||
    (layer.cropY ?? 0) > 0.001 ||
    (layer.cropW ?? 1) < 0.999 ||
    (layer.cropH ?? 1) < 0.999;

  const pad = hasEffectOrColor ? 56 : 0;
  const useFxBacking = hasEffectOrColor || Boolean(gifData);

  // Render character effects + color correction + animated contour at up to 2x supersampling
  useEffect(() => {
    if (!img || !useFxBacking) return;
    const renderFrame = (source: CanvasImageSource, timeSec: number) => {
      const baseW = Math.max(1, Math.round(layer.width + pad * 2));
      const baseH = Math.max(1, Math.round(layer.height + pad * 2));
      const ss =
        hasEffectOrColor && !hasAnimatedContour
          ? Math.max(1, Math.min(2, Math.floor(2048 / Math.max(1, baseW, baseH))))
          : 1;
      const cw = baseW * ss;
      const ch = baseH * ss;
      if (fxCanvas.width !== cw || fxCanvas.height !== ch) {
        fxCanvas.width = cw;
        fxCanvas.height = ch;
      }
      const ctx = fxCanvas.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, cw, ch);
      ctx.save();
      ctx.scale(ss, ss);
      ctx.translate(baseW / 2, baseH / 2);
      drawCharacterImageOnCanvas(ctx, source, layer, layer.width, layer.height, timeSec);
      ctx.restore();
      ref.current?.getLayer()?.batchDraw();
    };

    if (!gifData && !hasAnimatedContour) {
      renderFrame(img, 0);
      return;
    }

    let raf = 0;
    const localStartMs = performance.now();
    let lastFrame: HTMLCanvasElement | null = null;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (gifData) {
        const sync = gifSyncRef.current;
        const waiting = !sync || sync.epochMs === null;
        const elapsedMs = waiting ? 0 : Math.max(0, now - sync.epochMs!);
        const maxCycleMs = sync && sync.maxCycleMs > 0 ? sync.maxCycleMs : gifData.totalDurationMs;
        const frame = waiting
          ? gifData.frames[0]
          : getSyncedGifFrameAtTime(gifData, elapsedMs, maxCycleMs);
        if (frame !== lastFrame || hasAnimatedContour) {
          lastFrame = frame;
          gifFrameRef.current = frame;
          renderFrame(frame, elapsedMs / 1000);
        }
      } else {
        renderFrame(img, (now - localStartMs) / 1000);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    img,
    gifData,
    gifSyncRef,
    fxCanvas,
    useFxBacking,
    hasEffectOrColor,
    hasAnimatedContour,
    layer.width,
    layer.height,
    pad,
    layer.charEffect,
    layer.charEffectColor,
    layer.charEffectStrength,
    layer.fitToBg,
    layer.brightness,
    layer.contrast,
    layer.hue,
    layer.saturation,
    layer.contourEffect,
    layer.cropX,
    layer.cropY,
    layer.cropW,
    layer.cropH,
  ]);

  if (!layer.visible || !img) return null;

  const absScaleX = Math.abs(layer.scaleX) || 1;
  const signedScaleX = layer.flipX ? -absScaleX : absScaleX;
  const isLocked = layer.locked || groupLocked;
  const drawW = layer.width + pad * 2;
  const drawH = layer.height + pad * 2;

  const natW = img.naturalWidth || layer.naturalWidth || layer.width;
  const natH = img.naturalHeight || layer.naturalHeight || layer.height;
  const cropRect = hasCrop
    ? {
        x: Math.max(0, Math.min(0.95, layer.cropX ?? 0)) * natW,
        y: Math.max(0, Math.min(0.95, layer.cropY ?? 0)) * natH,
        width: Math.max(0.05, layer.cropW ?? 1) * natW,
        height: Math.max(0.05, layer.cropH ?? 1) * natH,
      }
    : undefined;

  return (
    <Fragment>
      {/* Non-interactive visual aura/effects/animated GIF backing so Transformer hugs exact image edges */}
      {useFxBacking && (
        <KonvaImage
          ref={fxNodeRef}
          image={fxCanvas}
          x={layer.x}
          y={layer.y}
          width={drawW}
          height={drawH}
          offsetX={drawW / 2}
          offsetY={drawH / 2}
          scaleX={signedScaleX}
          scaleY={layer.scaleY}
          rotation={layer.rotation}
          opacity={dimmedForGlitch ? 0.001 : layer.opacity}
          listening={false}
        />
      )}
      <KonvaImage
        ref={ref}
        id={layer.id}
        image={img}
        crop={cropRect}
        x={layer.x}
        y={layer.y}
        width={layer.width}
        height={layer.height}
        offsetX={layer.width / 2}
        offsetY={layer.height / 2}
        scaleX={signedScaleX}
        scaleY={layer.scaleY}
        rotation={layer.rotation}
        opacity={useFxBacking ? 0.001 : dimmedForGlitch ? 0.001 : layer.opacity}
        draggable={!isLocked}
        listening={!isLocked}
        name={isSelected ? 'selected-node' : undefined}
        onClick={(e) => {
          e.cancelBubble = true;
          onSelect();
        }}
        onTap={(e) => {
          e.cancelBubble = true;
          onSelect();
        }}
        onDragMove={(e) => {
          onDragSnap(e.target, layer);
          if (fxNodeRef.current) {
            fxNodeRef.current.x(e.target.x());
            fxNodeRef.current.y(e.target.y());
            fxNodeRef.current.getLayer()?.batchDraw();
          }
        }}
        onDragEnd={(e) => {
          onDragEndClearSnap();
          const dropX = Math.round(e.target.x());
          const dropY = Math.round(e.target.y());
          if (onDropAt) {
            onDropAt(dropX, dropY);
          } else {
            onChange({ x: dropX, y: dropY });
          }
        }}
        onTransform={(e) => {
          const node = e.target;
          if (fxNodeRef.current) {
            fxNodeRef.current.x(node.x());
            fxNodeRef.current.y(node.y());
            fxNodeRef.current.scaleX(node.scaleX());
            fxNodeRef.current.scaleY(node.scaleY());
            fxNodeRef.current.rotation(node.rotation());
            fxNodeRef.current.getLayer()?.batchDraw();
          }
          if (liveTransformRafRef.current === null) {
            liveTransformRafRef.current = requestAnimationFrame(() => {
              liveTransformRafRef.current = null;
              const nextScaleX = Math.max(0.05, Math.abs(node.scaleX()));
              const nextScaleY = Math.max(0.05, Math.abs(node.scaleY()));
              onChange({
                x: Math.round(node.x()),
                y: Math.round(node.y()),
                scaleX: Number(nextScaleX.toFixed(4)),
                scaleY: Number(nextScaleY.toFixed(4)),
                rotation: normalizeRotation(node.rotation()),
              });
            });
          }
        }}
        onTransformEnd={(e) => {
          if (liveTransformRafRef.current !== null) {
            cancelAnimationFrame(liveTransformRafRef.current);
            liveTransformRafRef.current = null;
          }
          const node = e.target;
          const nextScaleX = Math.max(0.05, Math.abs(node.scaleX()));
          const nextScaleY = Math.max(0.05, Math.abs(node.scaleY()));
          onChange({
            x: Math.round(node.x()),
            y: Math.round(node.y()),
            scaleX: Number(nextScaleX.toFixed(4)),
            scaleY: Number(nextScaleY.toFixed(4)),
            rotation: normalizeRotation(node.rotation()),
          });
        }}
      />
    </Fragment>
  );
}

/**
 * Renders a TextLayer onto a live animated offscreen Canvas so ALL 19 animations,
 * letterSpacing, and orientations ("Горизонтальная", "По буквам", "Боком") match GIF export 1:1.
 */
function CanvasTextNode({
  layer,
  isSelected,
  groupLocked,
  dimmedForGlitch,
  onSelect,
  onChange,
  onDragSnap,
  onDragEndClearSnap,
  registerNode,
}: {
  layer: TextLayer;
  isSelected: boolean;
  groupLocked: boolean;
  dimmedForGlitch: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<TextLayer>) => void;
  onDragSnap: (node: Konva.Node) => void;
  onDragEndClearSnap: () => void;
  registerNode: (id: string, node: Konva.Node | null) => void;
}) {
  const ref = useRef<Konva.Image | null>(null);
  const canvas = useMemo(() => document.createElement('canvas'), []);
  const padMult =
    layer.animMode === 'flame' ? 0.9 : layer.animMode === 'gears' ? 0.78 : 0.65;
  const pad = Math.max(24, Math.ceil(layer.fontSize * padMult));

  const dims = useMemo(() => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return { width: 200, height: 80 };
    const m = measureStyledText(ctx, layer);
    const orientation = layer.orientation ?? 'horizontal';
    const w = orientation === 'vertical' ? m.height : m.width;
    const h = orientation === 'vertical' ? m.width : m.height;
    return { width: Math.max(20, w), height: Math.max(20, h) };
  }, [
    canvas,
    layer.text,
    layer.fontSize,
    layer.fontFamily,
    layer.fontStyle,
    layer.letterSpacing,
    layer.orientation,
  ]);

  useEffect(() => {
    registerNode(layer.id, ref.current);
    return () => registerNode(layer.id, null);
  }, [layer.id, registerNode]);

  useEffect(() => {
    const baseW = dims.width + pad * 2;
    const baseH = dims.height + pad * 2;
    const ss = 2;
    const cw = baseW * ss;
    const ch = baseH * ss;
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const drawFrame = (tSec: number) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.save();
      ctx.scale(ss, ss);
      ctx.translate(baseW / 2, baseH / 2);
      drawStyledTextOnCanvas(ctx, layer, tSec, false);
      ctx.restore();
      ref.current?.getLayer()?.batchDraw();
    };

    drawFrame(0);
    const animMode = layer.animMode ?? (layer.shadowEnabled ? 'glow' : 'none');
    if (animMode === 'none' || !layer.visible) return;

    let rafId = 0;
    let lastMs = 0;
    const start = performance.now();
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (now - lastMs < 45) return;
      lastMs = now;
      drawFrame((now - start) / 1000);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [canvas, dims.width, dims.height, pad, layer]);

  if (!layer.visible) return null;

  const isLocked = layer.locked || groupLocked;
  const cw = dims.width + pad * 2;
  const ch = dims.height + pad * 2;

  return (
    <KonvaImage
      ref={ref}
      id={layer.id}
      image={canvas}
      x={layer.x}
      y={layer.y}
      width={cw}
      height={ch}
      offsetX={cw / 2}
      offsetY={ch / 2}
      scaleX={layer.scaleX}
      scaleY={layer.scaleY}
      rotation={layer.rotation}
      opacity={dimmedForGlitch ? 0.001 : layer.opacity}
      draggable={!isLocked}
      listening={!isLocked}
      name={isSelected ? 'selected-node' : undefined}
      onClick={(e) => {
        e.cancelBubble = true;
        onSelect();
      }}
      onTap={(e) => {
        e.cancelBubble = true;
        onSelect();
      }}
      onDragMove={(e) => onDragSnap(e.target)}
      onDragEnd={(e) => {
        onDragEndClearSnap();
        onChange({
          x: Math.round(e.target.x()),
          y: Math.round(e.target.y()),
        });
      }}
      onTransformEnd={(e) => {
        const node = e.target;
        onChange({
          x: Math.round(node.x()),
          y: Math.round(node.y()),
          scaleX: Number(Math.max(0.1, node.scaleX()).toFixed(4)),
          scaleY: Number(Math.max(0.1, node.scaleY()).toFixed(4)),
          rotation: normalizeRotation(node.rotation()),
        });
      }}
    />
  );
}

/**
 * Read-only live preview of an inactive zone (e.g., Avatar or 2nd showcase) drawn directly
 * at its real Steam 1920px coordinates so all three zones visually synergize in real time.
 */
function InactiveZonePreview({
  zone,
  scale,
  bgSrc,
  bgTransform,
  bgDisplayHeight,
  onSelect,
}: {
  zone: InactiveZoneItem;
  scale: number;
  bgSrc: CanvasImageSource | null;
  bgTransform: BackgroundTransform;
  bgDisplayHeight: number;
  onSelect?: (zoneId: BuilderZoneId) => void;
}) {
  const konvaImgRef = useRef<Konva.Image | null>(null);
  const canvas = useMemo(() => document.createElement('canvas'), []);
  const frameBuf = useMemo(() => document.createElement('canvas'), []);
  const shimmerBuf = useMemo(() => document.createElement('canvas'), []);
  const fxBuf = useMemo(() => document.createElement('canvas'), []);

  const bounds = useMemo(() => getShowcaseBounds(zone.slots), [zone.slots]);
  const frameImg = useLoadedImage(zone.scene.frameSettings.assetUrl, true);
  const fxImg = useLoadedImage(
    zone.scene.effectSettings.assetUrl && !zone.scene.effectSettings.isVideo
      ? zone.scene.effectSettings.assetUrl
      : null,
    true
  );
  const fxVideo = useLoopingVideo(
    zone.scene.effectSettings.assetUrl && zone.scene.effectSettings.isVideo
      ? zone.scene.effectSettings.assetUrl
      : null,
    true
  );

  const [layerImgs, setLayerImgs] = useState<Map<string, HTMLImageElement>>(() => new Map());

  useEffect(() => {
    let cancelled = false;
    const imgLayers = zone.scene.layers.filter(
      (l): l is ImageLayer => l.type === 'image' && l.visible
    );
    if (imgLayers.length === 0) {
      setLayerImgs(new Map());
      return;
    }
    Promise.all(
      imgLayers.map(
        (l) =>
          new Promise<readonly [string, HTMLImageElement | null]>((resolve) => {
            const img = new window.Image();
            if (/^https?:\/\//i.test(l.src)) img.crossOrigin = 'anonymous';
            img.onload = () => resolve([l.id, img] as const);
            img.onerror = () => resolve([l.id, null] as const);
            img.src = l.src;
          })
      )
    ).then((pairs) => {
      if (cancelled) return;
      const m = new Map<string, HTMLImageElement>();
      for (const [id, im] of pairs) {
        if (im) m.set(id, im);
      }
      setLayerImgs(m);
    });
    return () => {
      cancelled = true;
    };
  }, [zone.scene.layers]);

  useEffect(() => {
    const w = Math.max(1, Math.round(bounds.width));
    const h = Math.max(1, Math.round(bounds.height));
    canvas.width = w;
    canvas.height = h;
    frameBuf.width = w;
    frameBuf.height = h;
    fxBuf.width = w;
    fxBuf.height = h;
    const ctx = canvas.getContext('2d');
    const fCtx = frameBuf.getContext('2d', { willReadFrequently: true });
    const fxCtx = fxBuf.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const draw = (tSec: number) => {
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.beginPath();
      for (const s of zone.slots) {
        ctx.rect(s.x - bounds.x, s.y - bounds.y, s.width, s.height);
      }
      ctx.clip();

      const { layerOrder, groupFlags, characterAnim, frameSettings, effectSettings, layers } =
        zone.scene;
      const animOff = getCharAnimTransform(characterAnim, tSec);

      for (const gid of layerOrder) {
        if (!groupFlags[gid].visible) continue;
        if (gid === 'background' && bgSrc) {
          if (!(bgSrc instanceof HTMLVideoElement) || bgSrc.readyState >= 2) {
            const drawW = STEAM_GRID.BG_WIDTH * bgTransform.zoom;
            const drawH = bgDisplayHeight * bgTransform.zoom;
            const dx = (STEAM_GRID.BG_WIDTH - drawW) / 2 + bgTransform.x - bounds.x;
            const dy = (bgDisplayHeight - drawH) / 2 + bgTransform.y - bounds.y;
            ctx.drawImage(bgSrc, dx, dy, drawW, drawH);
          }
        }
        if (gid === 'character') {
          ctx.save();
          const cx = w / 2;
          const cy = h / 2;
          ctx.translate(cx + animOff.dx, cy + animOff.dy);
          ctx.rotate((animOff.dRot * Math.PI) / 180);
          ctx.scale(animOff.dScaleX, animOff.dScaleY);
          ctx.translate(-cx, -cy);
          for (const layer of layers) {
            if (!layer.visible) continue;
            ctx.save();
            ctx.globalAlpha = layer.opacity;
            ctx.translate(layer.x - bounds.x, layer.y - bounds.y);
            if (layer.type === 'image') {
              const img = layerImgs.get(layer.id);
              const im = layer as ImageLayer;
              if (img) {
                ctx.rotate((im.rotation * Math.PI) / 180);
                ctx.scale((im.flipX ? -1 : 1) * Math.abs(im.scaleX), Math.abs(im.scaleY));
                drawCharacterImageOnCanvas(ctx, img, im, im.width, im.height, tSec);
              }
            } else {
              const tx = layer as TextLayer;
              ctx.rotate((tx.rotation * Math.PI) / 180);
              ctx.scale(tx.scaleX, tx.scaleY);
              drawStyledTextOnCanvas(ctx, tx, tSec, false);
            }
            ctx.restore();
          }
          ctx.restore();
        }
        if (gid === 'effects' && effectSettings.assetUrl && fxCtx) {
          const src = fxVideo ?? fxImg;
          if (src && (!(src instanceof HTMLVideoElement) || src.readyState >= 2)) {
            renderLuminanceEffectCanvas(
              fxCtx,
              src,
              w,
              h,
              effectSettings.color,
              effectSettings.brightness,
              effectSettings.opacity
            );
            const s = effectSettings.scale ?? 1;
            const fw = w * s;
            const fh = h * s;
            ctx.drawImage(
              fxBuf,
              (w - fw) / 2 + (effectSettings.offsetX ?? 0),
              (h - fh) / 2 + (effectSettings.offsetY ?? 0),
              fw,
              fh
            );
          }
        }
        if (gid === 'frame' && frameImg && fCtx) {
          compositeFrameAcrossSlots(
            fCtx,
            shimmerBuf,
            frameImg,
            null,
            w,
            h,
            zone.slots,
            bounds,
            frameSettings.color,
            frameSettings.frameOpacity,
            frameSettings.type === 'animated',
            frameSettings.strokeOpacity,
            tSec,
            frameSettings.shimmerStyle ?? 'sweep',
            frameSettings.placement ?? 'split'
          );
          ctx.drawImage(frameBuf, 0, 0, w, h);
        }
      }

      ctx.restore();
      konvaImgRef.current?.getLayer()?.batchDraw();
    };

    draw(0);
    const hasAnim =
      bgSrc instanceof HTMLVideoElement ||
      zone.scene.characterAnim.mode !== 'none' ||
      (zone.scene.frameSettings.assetUrl && zone.scene.frameSettings.type === 'animated') ||
      Boolean(fxVideo) ||
      zone.scene.layers.some(
        (l) => l.visible && l.type === 'text' && l.animMode && l.animMode !== 'none'
      );
    if (!hasAnim) return;

    let raf = 0;
    let last = 0;
    const start = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 65) return;
      last = now;
      draw((now - start) / 1000);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    zone,
    bounds,
    canvas,
    frameBuf,
    shimmerBuf,
    fxBuf,
    bgSrc,
    bgTransform,
    bgDisplayHeight,
    frameImg,
    fxImg,
    fxVideo,
    layerImgs,
  ]);

  const badgeFont = Math.max(10, Math.min(18, 11 / Math.max(0.35, scale)));
  return (
    <Group>
      <KonvaImage
        ref={konvaImgRef}
        image={canvas}
        x={bounds.x}
        y={bounds.y}
        width={bounds.width}
        height={bounds.height}
        listening={Boolean(onSelect)}
        onClick={(e) => {
          e.cancelBubble = true;
          onSelect?.(zone.id);
        }}
        onTap={(e) => {
          e.cancelBubble = true;
          onSelect?.(zone.id);
        }}
      />
      {zone.slots.map((slot) => (
        <Rect
          key={`iz-rect-${slot.id}`}
          x={slot.x}
          y={slot.y}
          width={slot.width}
          height={slot.height}
          stroke="rgba(255,255,255,0.28)"
          strokeWidth={Math.max(1, 1.2 / Math.max(0.25, scale))}
          dash={[5 / Math.max(0.25, scale), 4 / Math.max(0.25, scale)]}
          listening={false}
        />
      ))}
      <KonvaText
        x={bounds.x + 8}
        y={bounds.y + Math.max(6, bounds.height - badgeFont - 8)}
        text={`${zone.label} (нажмите для правки)`}
        fontSize={badgeFont}
        fontFamily='"JetBrains Mono", monospace'
        fill="rgba(255,255,255,0.68)"
        listening={false}
      />
    </Group>
  );
}

export function BuilderCanvas({
  stageRef,
  background,
  bgTransform,
  onChangeBgTransform,
  isVideoPlaying,
  slots,
  layers,
  selectedLayerId,
  onSelectLayer,
  onUpdateLayer,
  onDropImageLayer,
  onBgNaturalSize,
  layerOrder,
  groupFlags,
  characterAnim,
  frameSettings,
  effectSettings,
  glitchSettings,
  frameId,
  frameColor,
  frameOpacity,
  showMaskOverlay,
  showSteamProfileOverlay = false,
  steamProfileName,
  steamProfileLevel = null,
  viewMode,
  focusRowIndex = null,
  showcaseHeight,
  allowVerticalResize = false,
  onChangeShowcaseHeight,
  primaryTitle = 'Витрина иллюстраций',
  secondaryTitle,
  secondaryShowcaseSlots = [],
  activeZoneId = 'primary',
  inactiveZones = [],
  onSelectZone,
  activeTab,
  onChangeEffectSettings,
  onDropImageFiles,
  onFileDragActiveChange,
  steamAvatarUrl = null,
  steamAvatarFrameUrl = null,
}: BuilderCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const steamAvatarImg = useLoadedImage(steamAvatarUrl, false);
  const steamAvatarFrameImg = useLoadedImage(steamAvatarFrameUrl, false);
  const [containerSize, setContainerSize] = useState({ width: 720, height: 540 });
  const nodeMapRef = useRef<Map<string, Konva.Node>>(new Map());
  const imageMapRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const transformerRef = useRef<Konva.Transformer | null>(null);

  const bgLayerRef = useRef<Konva.Layer | null>(null);
  const charLayerRef = useRef<Konva.Layer | null>(null);
  const charAnimGroupRef = useRef<Konva.Group | null>(null);
  const fxLayerRef = useRef<Konva.Layer | null>(null);
  const frameLayerRef = useRef<Konva.Layer | null>(null);
  const glitchAllLayerRef = useRef<Konva.Layer | null>(null);

  const [snapGuides, setSnapGuides] = useState<SnapGuideLine[]>([]);
  const [hoveredSlotId, setHoveredSlotId] = useState<string | null>(null);
  const [nodeRegistryVersion, setNodeRegistryVersion] = useState(0);
  const fileDragDepthRef = useRef(0);
  const [fileDropPreview, setFileDropPreview] = useState<{
    label: string;
    rect: { x: number; y: number; width: number; height: number };
    zoneId?: BuilderZoneId;
    slotId?: string;
    worldPos?: { x: number; y: number };
  } | null>(null);

  // Barrier clock keeping every animated GIF on the active showcase locked in phase
  const gifSyncRef = useRef<GifSyncState>({
    pendingIds: new Set(),
    durationsMs: new Map(),
    epochMs: null,
    maxCycleMs: 0,
  });

  const expectedGifKey = useMemo(
    () =>
      layers
        .filter(
          (l): l is ImageLayer =>
            l.type === 'image' &&
            l.visible &&
            Boolean(l.isAnimatedGif || l.localBlob || isLikelyGifUrl(l.src, l.mimeType, l.name))
        )
        .map((l) => `${l.id}:${l.src}`)
        .join('|'),
    [layers]
  );

  useEffect(() => {
    const sync = gifSyncRef.current;
    const expectedIds = new Set(
      layers
        .filter(
          (l): l is ImageLayer =>
            l.type === 'image' &&
            l.visible &&
            Boolean(l.isAnimatedGif || l.localBlob || isLikelyGifUrl(l.src, l.mimeType, l.name))
        )
        .map((l) => l.id)
    );
    // Drop removed layers from the duration table
    for (const id of Array.from(sync.durationsMs.keys())) {
      if (!expectedIds.has(id)) sync.durationsMs.delete(id);
    }
    const nextPending = new Set<string>();
    for (const id of expectedIds) {
      if (!sync.durationsMs.has(id)) nextPending.add(id);
    }
    sync.pendingIds = nextPending;
    if (nextPending.size === 0 && sync.durationsMs.size > 0) {
      sync.maxCycleMs = Math.max(...sync.durationsMs.values());
      sync.epochMs = performance.now();
    } else if (nextPending.size > 0) {
      // Wait on frame 0 until every neighbor GIF finishes decoding
      sync.epochMs = null;
    } else {
      sync.maxCycleMs = 0;
      sync.epochMs = null;
    }
  }, [expectedGifKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleGifResolved = useCallback((id: string, durationMs: number | null) => {
    const sync = gifSyncRef.current;
    sync.pendingIds.delete(id);
    if (durationMs && durationMs > 0) {
      sync.durationsMs.set(id, durationMs);
    } else {
      sync.durationsMs.delete(id);
    }
    if (sync.pendingIds.size === 0 && sync.durationsMs.size > 0) {
      sync.maxCycleMs = Math.max(...sync.durationsMs.values());
      sync.epochMs = performance.now();
    }
  }, []);

  const staticBgImage = useLoadedImage(
    !background.isVideo && background.url ? background.url : null,
    true
  );
  const bgVideoElement = useLoopingVideo(
    background.isVideo && background.url ? background.url : null,
    isVideoPlaying
  );
  const frameImg = useLoadedImage(frameSettings.assetUrl, true);
  const shimmerVideo = useLoopingVideo(
    frameSettings.type === 'animated' ? frameSettings.shimmerUrl : null,
    isVideoPlaying
  );
  const effectImg = useLoadedImage(
    effectSettings.assetUrl && !effectSettings.isVideo ? effectSettings.assetUrl : null,
    true
  );
  const effectVideo = useLoopingVideo(
    effectSettings.assetUrl && effectSettings.isVideo ? effectSettings.assetUrl : null,
    isVideoPlaying
  );

  const frameCanvas = useMemo(() => document.createElement('canvas'), []);
  const shimmerBuf = useMemo(() => document.createElement('canvas'), []);
  const effectCanvas = useMemo(() => document.createElement('canvas'), []);
  const glitchCanvas = useMemo(() => document.createElement('canvas'), []);
  const glitchScratch = useMemo(() => document.createElement('canvas'), []);

  useEffect(() => {
    if (staticBgImage && !background.isVideo) {
      if (
        staticBgImage.naturalWidth !== background.naturalWidth ||
        staticBgImage.naturalHeight !== background.naturalHeight
      ) {
        onBgNaturalSize(staticBgImage.naturalWidth, staticBgImage.naturalHeight);
      }
    }
  }, [staticBgImage, background.isVideo, background.naturalWidth, background.naturalHeight, onBgNaturalSize]);

  useEffect(() => {
    if (bgVideoElement && bgVideoElement.videoWidth && bgVideoElement.videoHeight) {
      if (
        bgVideoElement.videoWidth !== background.naturalWidth ||
        bgVideoElement.videoHeight !== background.naturalHeight
      ) {
        onBgNaturalSize(bgVideoElement.videoWidth, bgVideoElement.videoHeight);
      }
    }
  }, [bgVideoElement, background.naturalWidth, background.naturalHeight, onBgNaturalSize]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const style = window.getComputedStyle(el);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
      setContainerSize({
        width: Math.max(280, el.clientWidth - padX),
        height: Math.max(360, el.clientHeight - padY),
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const bgDisplayHeight = computeBgDisplayHeight(
    background.naturalWidth,
    background.naturalHeight
  );
  const allVisibleSlots = useMemo(
    () => [
      ...slots,
      ...inactiveZones.flatMap((z) => z.slots),
      ...secondaryShowcaseSlots,
    ],
    [slots, inactiveZones, secondaryShowcaseSlots]
  );
  const maxSlotBottom =
    allVisibleSlots.length > 0
      ? Math.max(...allVisibleSlots.map((s) => s.y + s.height))
      : STEAM_GRID.SHOWCASE_Y + showcaseHeight;

  const worldWidth = STEAM_GRID.BG_WIDTH;
  const worldHeight = Math.max(bgDisplayHeight, maxSlotBottom + 48, 1080);

  const bounds = useMemo(() => getShowcaseBounds(slots), [slots]);

  const frameBufW = Math.max(1, Math.min(1260, Math.round(bounds.width * 2)));
  const frameBufH = Math.max(
    1,
    Math.round((bounds.height / Math.max(1, bounds.width)) * frameBufW)
  );
  const fxBufW = Math.max(1, Math.min(630, Math.round(bounds.width)));
  const fxBufH = Math.max(
    1,
    Math.round((bounds.height / Math.max(1, bounds.width)) * fxBufW)
  );
  const glitchBufW = Math.max(1, Math.min(630, Math.round(bounds.width)));
  const glitchBufH = Math.max(
    1,
    Math.round((bounds.height / Math.max(1, bounds.width)) * glitchBufW)
  );

  const isGlitchActive =
    glitchSettings.mode !== 'off' && glitchSettings.strength > 0;

  const latestRef = useRef({
    layers,
    characterAnim,
    frameSettings,
    effectSettings,
    glitchSettings,
    background,
    bgTransform,
    bgDisplayHeight,
    bounds,
    slots,
    layerOrder,
    groupFlags,
    staticBgImage,
    bgVideoElement,
    frameImg,
    shimmerVideo,
    effectImg,
    effectVideo,
    isGlitchActive,
  });
  latestRef.current = {
    layers,
    characterAnim,
    frameSettings,
    effectSettings,
    glitchSettings,
    background,
    bgTransform,
    bgDisplayHeight,
    bounds,
    slots,
    layerOrder,
    groupFlags,
    staticBgImage,
    bgVideoElement,
    frameImg,
    shimmerVideo,
    effectImg,
    effectVideo,
    isGlitchActive,
  };

  useEffect(() => {
    if (!bgVideoElement || !bgLayerRef.current) return;
    const anim = new Konva.Animation(() => {}, bgLayerRef.current);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [bgVideoElement]);

  // Character group animation (none / breathe / wave / levitate / sway)
  useEffect(() => {
    const group = charAnimGroupRef.current;
    const layer = charLayerRef.current;
    if (!group || !layer) return;

    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;

    if (characterAnim.mode === 'none') {
      group.position({ x: cx, y: cy });
      group.offset({ x: cx, y: cy });
      group.rotation(0);
      group.scale({ x: 1, y: 1 });
      layer.batchDraw();
      return;
    }

    const anim = new Konva.Animation((frame) => {
      const t = (frame?.time ?? 0) / 1000;
      const off = getCharAnimTransform(latestRef.current.characterAnim, t);
      group.position({ x: cx + off.dx, y: cy + off.dy });
      group.offset({ x: cx, y: cy });
      group.rotation(off.dRot);
      group.scale({ x: off.dScaleX, y: off.dScaleY });
    }, layer);
    anim.start();

    return () => {
      anim.stop();
    };
  }, [characterAnim.mode, bounds.x, bounds.y, bounds.width, bounds.height]);

  // Live offscreen compositor for Frame+Shimmer, Luminance Effects, and Glitch
  useEffect(() => {
    const drawFrameBuffer = (timeSec: number) => {
      const s = latestRef.current;
      if (!s.frameImg || !s.groupFlags.frame.visible) {
        const ctx = frameCanvas.getContext('2d');
        ctx?.clearRect(0, 0, frameCanvas.width, frameCanvas.height);
        return;
      }
      if (frameCanvas.width !== frameBufW || frameCanvas.height !== frameBufH) {
        frameCanvas.width = frameBufW;
        frameCanvas.height = frameBufH;
      }
      const fCtx = frameCanvas.getContext('2d', { willReadFrequently: true });
      if (!fCtx) return;
      compositeFrameAcrossSlots(
        fCtx,
        shimmerBuf,
        s.frameImg,
        s.frameSettings.type === 'animated' ? s.shimmerVideo : null,
        frameBufW,
        frameBufH,
        s.slots,
        s.bounds,
        s.frameSettings.color,
        s.frameSettings.frameOpacity,
        s.frameSettings.type === 'animated',
        s.frameSettings.strokeOpacity,
        timeSec,
        s.frameSettings.shimmerStyle ?? 'sweep',
        s.frameSettings.placement ?? 'split'
      );
      frameLayerRef.current?.batchDraw();
    };

    const drawEffectBuffer = () => {
      const s = latestRef.current;
      const fxSrc: CanvasImageSource | null = s.effectVideo ?? s.effectImg;
      if (!fxSrc || !s.groupFlags.effects.visible) {
        const ctx = effectCanvas.getContext('2d');
        ctx?.clearRect(0, 0, effectCanvas.width, effectCanvas.height);
        return;
      }
      if (effectCanvas.width !== fxBufW || effectCanvas.height !== fxBufH) {
        effectCanvas.width = fxBufW;
        effectCanvas.height = fxBufH;
      }
      const fxCtx = effectCanvas.getContext('2d', { willReadFrequently: true });
      if (!fxCtx) return;
      renderLuminanceEffectCanvas(
        fxCtx,
        fxSrc,
        fxBufW,
        fxBufH,
        s.effectSettings.color,
        s.effectSettings.brightness,
        s.effectSettings.opacity
      );
      fxLayerRef.current?.batchDraw();
    };

    const drawGlitchBuffer = (timeSec: number) => {
      const s = latestRef.current;
      if (!s.isGlitchActive) {
        const ctx = glitchCanvas.getContext('2d');
        ctx?.clearRect(0, 0, glitchCanvas.width, glitchCanvas.height);
        return;
      }
      if (glitchCanvas.width !== glitchBufW || glitchCanvas.height !== glitchBufH) {
        glitchCanvas.width = glitchBufW;
        glitchCanvas.height = glitchBufH;
      }
      const gCtx = glitchCanvas.getContext('2d', { willReadFrequently: true });
      if (!gCtx) return;
      gCtx.clearRect(0, 0, glitchBufW, glitchBufH);

      const scaleX = glitchBufW / Math.max(1, s.bounds.width);
      const scaleY = glitchBufH / Math.max(1, s.bounds.height);
      const animOff = getCharAnimTransform(s.characterAnim, timeSec);

      const drawBgInto = () => {
        const bgSrc: CanvasImageSource | null = s.bgVideoElement ?? s.staticBgImage;
        if (!bgSrc) return;
        const drawW = STEAM_GRID.BG_WIDTH * s.bgTransform.zoom;
        const drawH = s.bgDisplayHeight * s.bgTransform.zoom;
        const dx = (STEAM_GRID.BG_WIDTH - drawW) / 2 + s.bgTransform.x - s.bounds.x;
        const dy = (s.bgDisplayHeight - drawH) / 2 + s.bgTransform.y - s.bounds.y;
        gCtx.drawImage(bgSrc, dx * scaleX, dy * scaleY, drawW * scaleX, drawH * scaleY);
      };

      const drawCharInto = (filterType?: 'image' | 'text') => {
        const cxWorld = s.bounds.x + s.bounds.width / 2;
        const cyWorld = s.bounds.y + s.bounds.height / 2;
        gCtx.save();
        gCtx.scale(scaleX, scaleY);
        gCtx.translate(
          cxWorld - s.bounds.x + animOff.dx,
          cyWorld - s.bounds.y + animOff.dy
        );
        gCtx.rotate((animOff.dRot * Math.PI) / 180);
        gCtx.scale(animOff.dScaleX, animOff.dScaleY);
        gCtx.translate(-cxWorld, -cyWorld);

        for (const layer of s.layers) {
          if (!layer.visible) continue;
          if (filterType && layer.type !== filterType) continue;
          gCtx.save();
          gCtx.globalAlpha = layer.opacity;
          if (layer.type === 'image') {
            const im = layer as ImageLayer;
            const cachedGif = getCachedAnimatedGif(im.src, im.localBlob);
            let srcImg: CanvasImageSource | undefined;
            if (cachedGif) {
              const sync = gifSyncRef.current;
              const waiting = !sync || sync.epochMs === null;
              const elapsedMs = waiting ? 0 : Math.max(0, performance.now() - sync.epochMs!);
              const maxCycleMs =
                sync && sync.maxCycleMs > 0 ? sync.maxCycleMs : cachedGif.totalDurationMs;
              srcImg = waiting
                ? cachedGif.frames[0]
                : getSyncedGifFrameAtTime(cachedGif, elapsedMs, maxCycleMs);
            } else {
              srcImg = imageMapRef.current.get(layer.id);
            }
            if (srcImg) {
              gCtx.translate(im.x, im.y);
              gCtx.rotate((im.rotation * Math.PI) / 180);
              gCtx.scale(
                (im.flipX ? -1 : 1) * Math.abs(im.scaleX),
                Math.abs(im.scaleY)
              );
              drawCharacterImageOnCanvas(gCtx, srcImg, im, im.width, im.height, timeSec);
            }
          } else {
            const tx = layer as TextLayer;
            gCtx.translate(tx.x, tx.y);
            gCtx.rotate((tx.rotation * Math.PI) / 180);
            gCtx.scale(tx.scaleX, tx.scaleY);
            drawStyledTextOnCanvas(gCtx, tx, timeSec, false);
          }
          gCtx.restore();
        }
        gCtx.restore();
      };

      const glitchTime = timeSec * Math.max(0.2, Math.min(3, s.glitchSettings.speed ?? 1));

      if (s.glitchSettings.target === 'background') {
        if (s.groupFlags.background.visible) {
          gCtx.fillStyle = '#0d0d0f';
          gCtx.fillRect(0, 0, glitchBufW, glitchBufH);
          drawBgInto();
        }
        applyGlitchEffect(
          gCtx,
          glitchScratch,
          glitchBufW,
          glitchBufH,
          s.glitchSettings.mode,
          s.glitchSettings.strength,
          glitchTime
        );
        bgLayerRef.current?.batchDraw();
      } else if (s.glitchSettings.target === 'character') {
        if (s.groupFlags.character.visible) {
          drawCharInto('image');
        }
        applyGlitchEffect(
          gCtx,
          glitchScratch,
          glitchBufW,
          glitchBufH,
          s.glitchSettings.mode,
          s.glitchSettings.strength,
          glitchTime
        );
        charLayerRef.current?.batchDraw();
      } else if (s.glitchSettings.target === 'text') {
        if (s.groupFlags.character.visible) {
          drawCharInto('text');
        }
        applyGlitchEffect(
          gCtx,
          glitchScratch,
          glitchBufW,
          glitchBufH,
          s.glitchSettings.mode,
          s.glitchSettings.strength,
          glitchTime
        );
        charLayerRef.current?.batchDraw();
      } else {
        gCtx.fillStyle = '#0d0d0f';
        gCtx.fillRect(0, 0, glitchBufW, glitchBufH);
        for (const gid of s.layerOrder) {
          if (!s.groupFlags[gid].visible) continue;
          if (gid === 'background') drawBgInto();
          if (gid === 'character') drawCharInto();
          if (gid === 'effects' && effectCanvas.width > 0 && effectCanvas.height > 0) {
            const fxScale = s.effectSettings.scale ?? 1;
            const fxW = glitchBufW * fxScale;
            const fxH = glitchBufH * fxScale;
            const fxX =
              (glitchBufW - fxW) / 2 + (s.effectSettings.offsetX ?? 0) * scaleX;
            const fxY =
              (glitchBufH - fxH) / 2 + (s.effectSettings.offsetY ?? 0) * scaleY;
            gCtx.drawImage(effectCanvas, fxX, fxY, fxW, fxH);
          }
          if (gid === 'frame' && frameCanvas.width > 0 && frameCanvas.height > 0) {
            gCtx.drawImage(frameCanvas, 0, 0, glitchBufW, glitchBufH);
          }
        }
        applyGlitchEffect(
          gCtx,
          glitchScratch,
          glitchBufW,
          glitchBufH,
          s.glitchSettings.mode,
          s.glitchSettings.strength,
          glitchTime
        );
        glitchAllLayerRef.current?.batchDraw();
      }
    };

    drawFrameBuffer(0);
    drawEffectBuffer();
    drawGlitchBuffer(0);

    const needsLoop =
      (frameSettings.type === 'animated' && Boolean(frameImg)) ||
      Boolean(effectVideo) ||
      isGlitchActive;

    if (!needsLoop) return;

    let rafId = 0;
    let lastMs = 0;
    const startMs = performance.now();

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (now - lastMs < 50) return;
      lastMs = now;
      const t = (now - startMs) / 1000;
      if (latestRef.current.frameSettings.type === 'animated' && latestRef.current.frameImg) {
        drawFrameBuffer(t);
      }
      if (latestRef.current.effectVideo) {
        drawEffectBuffer();
      }
      if (latestRef.current.isGlitchActive) {
        drawGlitchBuffer(t);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    frameCanvas,
    shimmerBuf,
    effectCanvas,
    glitchCanvas,
    glitchScratch,
    frameBufW,
    frameBufH,
    fxBufW,
    fxBufH,
    glitchBufW,
    glitchBufH,
    frameImg,
    shimmerVideo,
    frameSettings.type,
    frameSettings.shimmerStyle,
    frameSettings.placement,
    frameSettings.color,
    frameSettings.frameOpacity,
    frameSettings.strokeOpacity,
    effectImg,
    effectVideo,
    effectSettings.color,
    effectSettings.brightness,
    effectSettings.opacity,
    glitchSettings.mode,
    glitchSettings.target,
    glitchSettings.strength,
    glitchSettings.speed,
    isGlitchActive,
    groupFlags,
    layerOrder,
    layers,
    staticBgImage,
    bgVideoElement,
    bgTransform,
    bounds,
    slots,
    characterAnim,
  ]);

  const registerNode = useCallback((id: string, node: Konva.Node | null) => {
    const prev = nodeMapRef.current.get(id) ?? null;
    if (prev === node) return;
    if (node) {
      nodeMapRef.current.set(id, node);
    } else {
      nodeMapRef.current.delete(id);
    }
    setNodeRegistryVersion((v) => v + 1);
  }, []);

  const registerImage = useCallback((id: string, img: HTMLImageElement | null) => {
    if (img) {
      imageMapRef.current.set(id, img);
    } else {
      imageMapRef.current.delete(id);
    }
  }, []);

  useEffect(() => {
    const tr = transformerRef.current;
    if (!tr) return;
    if (!selectedLayerId || groupFlags.character.locked || !groupFlags.character.visible) {
      tr.nodes([]);
      tr.getLayer()?.batchDraw();
      return;
    }
    const selectedLayer = layers.find((l) => l.id === selectedLayerId);
    const node = nodeMapRef.current.get(selectedLayerId);
    if (selectedLayer && selectedLayer.visible && !selectedLayer.locked && node) {
      tr.nodes([node]);
      tr.forceUpdate();
    } else {
      tr.nodes([]);
    }
    tr.getLayer()?.batchDraw();
  }, [
    selectedLayerId,
    layers,
    nodeRegistryVersion,
    groupFlags.character.locked,
    groupFlags.character.visible,
  ]);

  const snapTargets = useMemo(() => {
    const vSet = new Set<number>([
      bounds.x,
      bounds.x + bounds.width / 2,
      bounds.x + bounds.width,
    ]);
    const hSet = new Set<number>([
      bounds.y,
      bounds.y + bounds.height / 2,
      bounds.y + bounds.height,
    ]);
    for (const s of slots) {
      vSet.add(s.x);
      vSet.add(s.x + s.width / 2);
      vSet.add(s.x + s.width);
      hSet.add(s.y);
      hSet.add(s.y + s.height / 2);
      hSet.add(s.y + s.height);
    }
    return {
      v: Array.from(vSet),
      h: Array.from(hSet),
    };
  }, [bounds, slots]);

  const handleDragSnap = useCallback(
    (node: Konva.Node) => {
      const box = node.getClientRect({
        skipTransform: false,
        relativeTo: node.getParent() ?? undefined,
      });
      const active: SnapGuideLine[] = [];

      let snapDx = 0;
      let bestVDiff = SNAP_THRESHOLD + 1;
      const nodeXPoints = [box.x, box.x + box.width / 2, box.x + box.width];
      for (const targetX of snapTargets.v) {
        for (const px of nodeXPoints) {
          const diff = targetX - px;
          if (Math.abs(diff) < bestVDiff) {
            bestVDiff = Math.abs(diff);
            snapDx = diff;
          }
        }
      }
      if (bestVDiff <= SNAP_THRESHOLD) {
        node.x(node.x() + snapDx);
        const snappedLeft = box.x + snapDx;
        for (const targetX of snapTargets.v) {
          if (
            Math.abs(targetX - snappedLeft) < 1 ||
            Math.abs(targetX - (snappedLeft + box.width / 2)) < 1 ||
            Math.abs(targetX - (snappedLeft + box.width)) < 1
          ) {
            active.push({ orientation: 'v', pos: targetX });
            break;
          }
        }
      }

      let snapDy = 0;
      let bestHDiff = SNAP_THRESHOLD + 1;
      const nodeYPoints = [box.y, box.y + box.height / 2, box.y + box.height];
      for (const targetY of snapTargets.h) {
        for (const py of nodeYPoints) {
          const diff = targetY - py;
          if (Math.abs(diff) < bestHDiff) {
            bestHDiff = Math.abs(diff);
            snapDy = diff;
          }
        }
      }
      if (bestHDiff <= SNAP_THRESHOLD) {
        node.y(node.y() + snapDy);
        const snappedTop = box.y + snapDy;
        for (const targetY of snapTargets.h) {
          if (
            Math.abs(targetY - snappedTop) < 1 ||
            Math.abs(targetY - (snappedTop + box.height / 2)) < 1 ||
            Math.abs(targetY - (snappedTop + box.height)) < 1
          ) {
            active.push({ orientation: 'h', pos: targetY });
            break;
          }
        }
      }

      setSnapGuides(active);
    },
    [snapTargets]
  );

  const handleImageDragSnap = useCallback(
    (node: Konva.Node, layer?: ImageLayer) => {
      handleDragSnap(node);
      if (layer && slots.length > 1) {
        const maxSlotW = Math.max(...slots.map((s) => s.width));
        const renderedW = layer.width * Math.abs(layer.scaleX);
        if (renderedW <= maxSlotW * 1.25) {
          const cx = node.x();
          const cy = node.y();
          const hit = slots.find(
            (s) => cx >= s.x && cx <= s.x + s.width && cy >= s.y && cy <= s.y + s.height
          );
          setHoveredSlotId(hit?.id ?? null);
          return;
        }
      }
      setHoveredSlotId(null);
    },
    [handleDragSnap, slots]
  );

  const clearSnapGuides = useCallback(() => {
    setSnapGuides([]);
    setHoveredSlotId(null);
  }, []);

  const focusRowBands = useMemo(() => {
    const map = new Map<number, { minY: number; maxY: number }>();
    for (const s of slots) {
      const key = Math.round(s.y);
      const existing = map.get(key);
      if (existing) {
        existing.maxY = Math.max(existing.maxY, s.y + s.height);
      } else {
        map.set(key, { minY: s.y, maxY: s.y + s.height });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.minY - b.minY);
  }, [slots]);

  const activeRowBand =
    focusRowIndex !== null &&
    focusRowIndex >= 0 &&
    focusRowIndex < focusRowBands.length &&
    focusRowBands.length > 1
      ? focusRowBands[focusRowIndex]
      : null;

  const focusPaddingX =
    activeZoneId === 'avatar' && steamAvatarFrameUrl ? 44 : 36;
  const focusPaddingY = activeRowBand
    ? 28
    : activeZoneId === 'avatar' && steamAvatarFrameUrl
    ? 34
    : 20;
  const focusYMin = activeRowBand ? activeRowBand.minY : bounds.y;
  const focusYMax = activeRowBand ? activeRowBand.maxY : bounds.y + bounds.height;
  const focusBox = {
    x: Math.max(0, bounds.x - focusPaddingX),
    y: Math.max(0, focusYMin - focusPaddingY),
    width: Math.min(worldWidth, bounds.width + focusPaddingX * 2),
    height: Math.min(worldHeight, focusYMax - focusYMin + focusPaddingY * 2),
  };

  const viewBox =
    viewMode === 'full'
      ? { x: 0, y: 0, width: worldWidth, height: worldHeight }
      : focusBox;

  const maxViewportH = Math.max(540, Math.min(760, containerSize.height));
  const scale = Math.min(
    containerSize.width / viewBox.width,
    maxViewportH / viewBox.height
  );

  const stagePixelWidth = Math.max(1, Math.round(viewBox.width * scale));
  const stagePixelHeight = Math.max(1, Math.round(viewBox.height * scale));
  const stageOffsetX = -viewBox.x * scale;
  const stageOffsetY = -viewBox.y * scale;

  const selectedLayer = layers.find((l) => l.id === selectedLayerId);
  const isImageSelected = selectedLayer?.type === 'image';

  const bgDrawW = worldWidth * bgTransform.zoom;
  const bgDrawH = bgDisplayHeight * bgTransform.zoom;
  const bgDrawX = (worldWidth - bgDrawW) / 2 + bgTransform.x;
  const bgDrawY = (bgDisplayHeight - bgDrawH) / 2 + bgTransform.y;

  const bgDraggable = !groupFlags.background.locked && groupFlags.background.visible;
  const hideBgUnderGlitchAll = isGlitchActive && glitchSettings.target === 'all';
  const dimImgForGlitch = isGlitchActive && glitchSettings.target === 'character';
  const dimTextForGlitch = isGlitchActive && glitchSettings.target === 'text';
  const showCharGlitchOverlay =
    isGlitchActive &&
    (glitchSettings.target === 'character' || glitchSettings.target === 'text');

  const hasCustomFrame = Boolean(frameSettings.assetUrl && frameImg);
  const hasEffectOverlay = Boolean(effectSettings.assetUrl && (effectVideo || effectImg));
  const fxScale = effectSettings.scale ?? 1;
  const fxOffsetX = effectSettings.offsetX ?? 0;
  const fxOffsetY = effectSettings.offsetY ?? 0;
  const allowEffectDrag =
    hasEffectOverlay &&
    activeTab === 'effects' &&
    !groupFlags.effects.locked &&
    Boolean(onChangeEffectSettings);

  const renderGroupLayer = (groupId: MainLayerGroupId) => {
    if (groupId === 'background') {
      return (
        <Layer
          key="group-background"
          ref={bgLayerRef}
          name="bg-layer"
          visible={groupFlags.background.visible}
        >
          <Rect
            x={0}
            y={0}
            width={worldWidth}
            height={worldHeight}
            fill="#0d0d0f"
            name="bg-hit"
          />
          {background.isVideo && bgVideoElement && (
            <KonvaImage
              image={bgVideoElement}
              x={bgDrawX}
              y={bgDrawY}
              width={bgDrawW}
              height={bgDrawH}
              draggable={bgDraggable}
              onDragEnd={(e) => {
                onChangeBgTransform({
                  x: Math.round(e.target.x() - (worldWidth - bgDrawW) / 2),
                  y: Math.round(e.target.y() - (bgDisplayHeight - bgDrawH) / 2),
                });
              }}
              name="bg-hit"
            />
          )}
          {!background.isVideo && staticBgImage && (
            <KonvaImage
              image={staticBgImage}
              x={bgDrawX}
              y={bgDrawY}
              width={bgDrawW}
              height={bgDrawH}
              draggable={bgDraggable}
              onDragEnd={(e) => {
                onChangeBgTransform({
                  x: Math.round(e.target.x() - (worldWidth - bgDrawW) / 2),
                  y: Math.round(e.target.y() - (bgDisplayHeight - bgDrawH) / 2),
                });
              }}
              name="bg-hit"
            />
          )}
          {isGlitchActive && glitchSettings.target === 'background' && (
            <KonvaImage
              image={glitchCanvas}
              x={bounds.x}
              y={bounds.y}
              width={bounds.width}
              height={bounds.height}
              listening={false}
            />
          )}
        </Layer>
      );
    }

    if (groupId === 'character') {
      return (
        <Layer
          key="group-character"
          ref={charLayerRef}
          name="content-layer"
          visible={groupFlags.character.visible}
        >
          <Group
            ref={charAnimGroupRef}
            x={bounds.x + bounds.width / 2}
            y={bounds.y + bounds.height / 2}
            offsetX={bounds.x + bounds.width / 2}
            offsetY={bounds.y + bounds.height / 2}
            clipX={bounds.x}
            clipY={bounds.y}
            clipWidth={bounds.width}
            clipHeight={bounds.height}
          >
            {layers.map((layer) =>
              layer.type === 'image' ? (
                <CanvasImageNode
                  key={layer.id}
                  layer={layer}
                  isSelected={selectedLayerId === layer.id}
                  groupLocked={groupFlags.character.locked}
                  dimmedForGlitch={dimImgForGlitch}
                  onSelect={() => onSelectLayer(layer.id)}
                  onChange={(patch) => onUpdateLayer(layer.id, patch)}
                  onDragSnap={handleImageDragSnap}
                  onDragEndClearSnap={clearSnapGuides}
                  onDropAt={
                    onDropImageLayer
                      ? (x, y) => onDropImageLayer(layer.id, x, y)
                      : undefined
                  }
                  registerNode={registerNode}
                  onImageLoaded={registerImage}
                  gifSyncRef={gifSyncRef}
                  onGifResolved={handleGifResolved}
                />
              ) : (
                <CanvasTextNode
                  key={layer.id}
                  layer={layer}
                  isSelected={selectedLayerId === layer.id}
                  groupLocked={groupFlags.character.locked}
                  dimmedForGlitch={dimTextForGlitch}
                  onSelect={() => onSelectLayer(layer.id)}
                  onChange={(patch) => onUpdateLayer(layer.id, patch)}
                  onDragSnap={handleDragSnap}
                  onDragEndClearSnap={clearSnapGuides}
                  registerNode={registerNode}
                />
              )
            )}
          </Group>

          {showCharGlitchOverlay && (
            <KonvaImage
              image={glitchCanvas}
              x={bounds.x}
              y={bounds.y}
              width={bounds.width}
              height={bounds.height}
              listening={false}
            />
          )}
        </Layer>
      );
    }

    if (groupId === 'effects') {
      const fxDrawW = bounds.width * fxScale;
      const fxDrawH = bounds.height * fxScale;
      const fxDrawX = bounds.x + (bounds.width - fxDrawW) / 2 + fxOffsetX;
      const fxDrawY = bounds.y + (bounds.height - fxDrawH) / 2 + fxOffsetY;
      return (
        <Layer
          key="group-effects"
          ref={fxLayerRef}
          name="effects-layer"
          visible={groupFlags.effects.visible && hasEffectOverlay}
          listening={allowEffectDrag}
        >
          {hasEffectOverlay && (
            <KonvaImage
              image={effectCanvas}
              x={fxDrawX}
              y={fxDrawY}
              width={fxDrawW}
              height={fxDrawH}
              draggable={allowEffectDrag}
              listening={allowEffectDrag}
              onDragEnd={(e) => {
                if (!onChangeEffectSettings) return;
                onChangeEffectSettings({
                  offsetX: Math.round(
                    e.target.x() - (bounds.x + (bounds.width - fxDrawW) / 2)
                  ),
                  offsetY: Math.round(
                    e.target.y() - (bounds.y + (bounds.height - fxDrawH) / 2)
                  ),
                });
              }}
            />
          )}
        </Layer>
      );
    }

    return (
      <Layer
        key="group-frame"
        ref={frameLayerRef}
        name="frame-layer"
        visible={groupFlags.frame.visible}
        listening={false}
      >
        {hasCustomFrame ? (
          <KonvaImage
            image={frameCanvas}
            x={bounds.x}
            y={bounds.y}
            width={bounds.width}
            height={bounds.height}
            listening={false}
          />
        ) : (
          frameId !== 'none' &&
          slots.map((slot) => (
            <LegacySlotFrameOverlay
              key={slot.id}
              slot={slot}
              frameId={frameId}
              color={frameColor}
              opacity={frameOpacity}
            />
          ))
        )}
      </Layer>
    );
  };

  const resolveFileDropTarget = useCallback(
    (clientX: number, clientY: number) => {
      const stageEl = stageRef.current?.container();
      let worldPos: { x: number; y: number } | undefined;
      if (stageEl && scale > 0) {
        const rect = stageEl.getBoundingClientRect();
        worldPos = {
          x: (clientX - rect.left - stageOffsetX) / scale,
          y: (clientY - rect.top - stageOffsetY) / scale,
        };
      }

      if (worldPos) {
        const activeSlot = slots.find((s) => isPointInRect(worldPos!.x, worldPos!.y, s));
        if (activeSlot) {
          return {
            label: slots.length > 1 ? `${primaryTitle} · ${activeSlot.label}` : primaryTitle,
            rect: activeSlot,
            zoneId: activeZoneId,
            slotId: activeSlot.id,
            worldPos,
          };
        }

        for (const zone of inactiveZones) {
          const zSlot = zone.slots.find((s) => isPointInRect(worldPos!.x, worldPos!.y, s));
          if (zSlot) {
            return {
              label: zone.slots.length > 1 ? `${zone.label} · ${zSlot.label}` : zone.label,
              rect: zSlot,
              zoneId: zone.id,
              slotId: zSlot.id,
              worldPos,
            };
          }
        }

        if (isPointInRect(worldPos.x, worldPos.y, bounds)) {
          return {
            label: primaryTitle,
            rect: bounds,
            zoneId: activeZoneId,
            worldPos,
          };
        }

        for (const zone of inactiveZones) {
          if (zone.slots.length === 0) continue;
          const zBounds = getShowcaseBounds(zone.slots);
          if (isPointInRect(worldPos.x, worldPos.y, zBounds)) {
            return {
              label: zone.label,
              rect: zBounds,
              zoneId: zone.id,
              worldPos,
            };
          }
        }
      }

      return {
        label: primaryTitle,
        rect: bounds,
        zoneId: activeZoneId,
        worldPos,
      };
    },
    [stageRef, scale, stageOffsetX, stageOffsetY, slots, primaryTitle, activeZoneId, inactiveZones, bounds]
  );

  const handleCanvasDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!onDropImageFiles) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    if (isLikelyProjectOnlyDrag(e.dataTransfer)) return;
    e.preventDefault();
    fileDragDepthRef.current += 1;
    setFileDropPreview(resolveFileDropTarget(e.clientX, e.clientY));
    onFileDragActiveChange?.(true);
  };

  const handleCanvasDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!onDropImageFiles) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    if (isLikelyProjectOnlyDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const next = resolveFileDropTarget(e.clientX, e.clientY);
    setFileDropPreview((prev) =>
      prev &&
      prev.zoneId === next.zoneId &&
      prev.slotId === next.slotId &&
      prev.label === next.label &&
      Math.abs(prev.rect.x - next.rect.x) < 1 &&
      Math.abs(prev.rect.y - next.rect.y) < 1
        ? prev
        : next
    );
  };

  const handleCanvasDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!onDropImageFiles) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1);
    if (fileDragDepthRef.current === 0) {
      setFileDropPreview(null);
      onFileDragActiveChange?.(false);
    }
  };

  const handleCanvasDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!onDropImageFiles) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    fileDragDepthRef.current = 0;
    setFileDropPreview(null);
    onFileDragActiveChange?.(false);
    const files = Array.from(e.dataTransfer.files || []);
    const imageFiles = files.filter(isImageOrGifFile);
    if (imageFiles.length === 0) {
      // Allow non-image files (e.g. .zip / .json project) to bubble to BuilderPage
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const target = resolveFileDropTarget(e.clientX, e.clientY);
    onDropImageFiles(imageFiles, {
      zoneId: target.zoneId,
      slotId: target.slotId,
      worldPos: target.worldPos,
    });
  };

  return (
    <div className="flex w-full flex-col overflow-hidden rounded-xl border border-white/[0.06] bg-[#0d0d0f]">
      <div
        ref={containerRef}
        onDragEnter={handleCanvasDragEnter}
        onDragOver={handleCanvasDragOver}
        onDragLeave={handleCanvasDragLeave}
        onDrop={handleCanvasDrop}
        className={`relative flex w-full min-h-[460px] lg:min-h-[540px] flex-1 items-center justify-center overflow-hidden p-3 transition-shadow ${
          fileDropPreview ? 'ring-2 ring-inset ring-[#66c0f4]/80' : ''
        }`}
      >
        <div className="overflow-hidden rounded-lg bg-[#0d0d0f] shadow-2xl">
          <Stage
            ref={(node) => {
              stageRef.current = node;
            }}
            width={stagePixelWidth}
            height={stagePixelHeight}
            scaleX={scale}
            scaleY={scale}
            x={stageOffsetX}
            y={stageOffsetY}
            onMouseDown={(e) => {
              if (e.target === e.target.getStage() || e.target.hasName('bg-hit')) {
                onSelectLayer(null);
              }
            }}
            onTouchStart={(e) => {
              if (e.target === e.target.getStage() || e.target.hasName('bg-hit')) {
                onSelectLayer(null);
              }
            }}
          >
            {layerOrder.map((gid) => (
              <Fragment key={gid}>{renderGroupLayer(gid)}</Fragment>
            ))}

            <Layer
              ref={glitchAllLayerRef}
              name="glitch-all-layer"
              visible={hideBgUnderGlitchAll}
              listening={false}
            >
              {hideBgUnderGlitchAll && (
                <KonvaImage
                  image={glitchCanvas}
                  x={bounds.x}
                  y={bounds.y}
                  width={bounds.width}
                  height={bounds.height}
                  listening={false}
                />
              )}
            </Layer>

            {/* Non-export visual mask cutting exact Steam slot gaps */}
            <Layer name="mask-layer" listening={false} visible={showMaskOverlay}>
              <Shape
                sceneFunc={(ctx, shape) => {
                  ctx.beginPath();
                  ctx.rect(0, 0, worldWidth, worldHeight);
                  for (const slot of allVisibleSlots) {
                    ctx.rect(slot.x, slot.y, slot.width, slot.height);
                  }
                  ctx.fillStyle = 'rgba(13, 13, 15, 0.78)';
                  ctx.fill('evenodd');
                  ctx.fillStrokeShape(shape);
                }}
                listening={false}
              />

              {slots.map((slot) => {
                const isDropTarget = hoveredSlotId === slot.id;
                return (
                  <Rect
                    key={`guide-${slot.id}`}
                    x={slot.x}
                    y={slot.y}
                    width={slot.width}
                    height={slot.height}
                    fill={isDropTarget ? 'rgba(102, 192, 244, 0.2)' : undefined}
                    stroke={isDropTarget ? '#66c0f4' : 'rgba(102, 192, 244, 0.65)'}
                    strokeWidth={
                      isDropTarget
                        ? Math.max(2.5, 3 / Math.max(0.25, scale))
                        : Math.max(1.2, 1.5 / Math.max(0.25, scale))
                    }
                    dash={
                      isDropTarget
                        ? undefined
                        : [6 / Math.max(0.25, scale), 5 / Math.max(0.25, scale)]
                    }
                    listening={false}
                  />
                );
              })}

              {slots.map((slot) => {
                const fontSize = Math.max(10, Math.min(18, 11 / Math.max(0.35, scale)));
                const labelY = showSteamProfileOverlay
                  ? slot.y + Math.max(6, Math.min(slot.height - fontSize - 6, 8))
                  : Math.max(4, slot.y - fontSize - 6);
                return (
                  <KonvaText
                    key={`label-${slot.id}`}
                    x={slot.x + 6}
                    y={labelY}
                    text={`${slot.label} · ${Math.round(slot.width)}×${Math.round(slot.height)}`}
                    fontSize={fontSize}
                    fontFamily='"JetBrains Mono", monospace'
                    fill="rgba(255,255,255,0.82)"
                    shadowColor="rgba(0,0,0,0.9)"
                    shadowBlur={4}
                    listening={false}
                  />
                );
              })}
            </Layer>

            {/* Live read-only previews of inactive independent zones (Avatar / 1st / 2nd Showcase) */}
            {inactiveZones.length > 0 && (
              <Layer name="inactive-zones-layer">
                {inactiveZones.map((zone) => (
                  <InactiveZonePreview
                    key={zone.id}
                    zone={zone}
                    scale={scale}
                    bgSrc={background.isVideo ? bgVideoElement : staticBgImage}
                    bgTransform={bgTransform}
                    bgDisplayHeight={bgDisplayHeight}
                    onSelect={onSelectZone}
                  />
                ))}
              </Layer>
            )}

            {/* Non-export Steam avatar & frame preview on the 184×184 Avatar slot */}
            {(steamAvatarImg || steamAvatarFrameImg) && (
              <Layer name="steam-avatar-preview-layer" listening={false}>
                {steamAvatarImg &&
                  (activeZoneId === 'avatar' ||
                    inactiveZones.some((z) => z.id === 'avatar') ||
                    showSteamProfileOverlay) && (
                    <KonvaImage
                      image={steamAvatarImg}
                      x={STEAM_GRID.AVATAR_X}
                      y={STEAM_GRID.AVATAR_Y}
                      width={STEAM_GRID.AVATAR_SIZE}
                      height={STEAM_GRID.AVATAR_SIZE}
                      listening={false}
                    />
                  )}
                {steamAvatarFrameImg &&
                  (activeZoneId === 'avatar' ||
                    inactiveZones.some((z) => z.id === 'avatar') ||
                    showSteamProfileOverlay) && (
                    <KonvaImage
                      image={steamAvatarFrameImg}
                      x={STEAM_GRID.AVATAR_X - STEAM_GRID.AVATAR_SIZE * 0.11}
                      y={STEAM_GRID.AVATAR_Y - STEAM_GRID.AVATAR_SIZE * 0.11}
                      width={STEAM_GRID.AVATAR_SIZE * 1.22}
                      height={STEAM_GRID.AVATAR_SIZE * 1.22}
                      listening={false}
                    />
                  )}
              </Layer>
            )}

          {/* Magnetic Snap Guides */}
          <Layer name="snap-layer" listening={false} visible={snapGuides.length > 0}>
            {snapGuides.map((g, i) =>
              g.orientation === 'v' ? (
                <Line
                  key={`sv-${i}`}
                  points={[g.pos, bounds.y - 20, g.pos, bounds.y + bounds.height + 20]}
                  stroke="#38bdf8"
                  strokeWidth={Math.max(1.5, 1.5 / Math.max(0.3, scale))}
                  dash={[6, 4]}
                />
              ) : (
                <Line
                  key={`sh-${i}`}
                  points={[bounds.x - 20, g.pos, bounds.x + bounds.width + 20, g.pos]}
                  stroke="#38bdf8"
                  strokeWidth={Math.max(1.5, 1.5 / Math.max(0.3, scale))}
                  dash={[6, 4]}
                />
              )
            )}
          </Layer>

          {/* Optional non-export Steam Profile wireframe overlay (exact 1920px profile coordinates) */}
          <Layer
            name="steam-profile-wireframe"
            listening={false}
            visible={showSteamProfileOverlay}
          >
            {/* Centered 976px profile header + body backdrop matching real Steam,
                with exact evenodd cutouts so active/inactive showcase slots are NEVER dimmed */}
            <Shape
              sceneFunc={(ctx, shape) => {
                ctx.beginPath();
                ctx.rect(STEAM_GRID.SHOWCASE_X - 20, 0, 976, 224);
                for (const s of allVisibleSlots) {
                  if (s.y < 224) {
                    ctx.rect(s.x, s.y, s.width, Math.min(s.height, 224 - s.y));
                  }
                }
                ctx.fillStyle = 'rgba(16, 20, 26, 0.72)';
                ctx.fill('evenodd');
                ctx.fillStrokeShape(shape);
              }}
              listening={false}
            />
            <Shape
              sceneFunc={(ctx, shape) => {
                ctx.beginPath();
                ctx.rect(
                  STEAM_GRID.SHOWCASE_X - 20,
                  224,
                  976,
                  Math.max(560, worldHeight - 224)
                );
                for (const s of allVisibleSlots) {
                  const top = Math.max(224, s.y);
                  const bottom = s.y + s.height;
                  if (bottom > top) {
                    ctx.rect(s.x, top, s.width, bottom - top);
                  }
                }
                ctx.fillStyle = 'rgba(10, 12, 16, 0.42)';
                ctx.fill('evenodd');
                ctx.fillStrokeShape(shape);
              }}
              listening={false}
            />
            {/* Showcase title bar above cutouts (cleanly separated from slot labels) */}
            <Rect
              x={STEAM_GRID.SHOWCASE_X - 8}
              y={STEAM_GRID.SHOWCASE_Y - 40}
              width={STEAM_GRID.SHOWCASE_WIDTH + 16}
              height={32}
              fill="rgba(0, 0, 0, 0.58)"
              cornerRadius={3}
            />
            <KonvaText
              x={STEAM_GRID.SHOWCASE_X + 6}
              y={STEAM_GRID.SHOWCASE_Y - 32}
              text={primaryTitle}
              fontSize={16}
              fill="rgba(255,255,255,0.88)"
            />
            {/* Avatar frame */}
            <Rect
              x={STEAM_GRID.AVATAR_X}
              y={STEAM_GRID.AVATAR_Y}
              width={STEAM_GRID.AVATAR_SIZE}
              height={STEAM_GRID.AVATAR_SIZE}
              fill={
                activeZoneId === 'avatar' || inactiveZones.some((z) => z.id === 'avatar')
                  ? 'transparent'
                  : 'rgba(11, 14, 20, 0.65)'
              }
              stroke={
                activeZoneId === 'avatar'
                  ? 'rgba(102, 192, 244, 0.95)'
                  : 'rgba(102, 192, 244, 0.55)'
              }
              strokeWidth={activeZoneId === 'avatar' ? 3 : 2}
              cornerRadius={4}
            />
            {activeZoneId !== 'avatar' && !inactiveZones.some((z) => z.id === 'avatar') && (
              <KonvaText
                x={STEAM_GRID.AVATAR_X + 12}
                y={STEAM_GRID.AVATAR_Y + 72}
                width={STEAM_GRID.AVATAR_SIZE - 24}
                align="center"
                text={'AVATAR\n184×184'}
                fontSize={18}
                fontFamily='"JetBrains Mono", monospace'
                fill="rgba(255,255,255,0.78)"
              />
            )}
            {/* Profile Name & Level */}
            <KonvaText
              x={STEAM_GRID.AVATAR_X + STEAM_GRID.AVATAR_SIZE + 28}
              y={STEAM_GRID.AVATAR_Y + 26}
              text={steamProfileName || 'ShowCaseLab'}
              fontSize={36}
              fontStyle="bold"
              fill="rgba(255,255,255,0.92)"
            />
            <KonvaText
              x={1160}
              y={STEAM_GRID.AVATAR_Y + 28}
              text={`Level ${steamProfileLevel ?? 100}`}
              fontSize={28}
              fill="rgba(255,255,255,0.88)"
            />
            {/* Right Steam sidebar (Currently Offline, Games, Inventory...) */}
            <Rect
              x={STEAM_GRID.SHOWCASE_X + STEAM_GRID.SHOWCASE_WIDTH + 20}
              y={STEAM_GRID.SHOWCASE_Y - 40}
              width={276}
              height={576}
              fill="rgba(11, 14, 20, 0.68)"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth={1.5}
              cornerRadius={4}
            />
            <KonvaText
              x={STEAM_GRID.SHOWCASE_X + STEAM_GRID.SHOWCASE_WIDTH + 40}
              y={STEAM_GRID.SHOWCASE_Y - 16}
              text={'В сети\n\nИгры  146\nИнвентарь  412\nСкриншоты  64\nВидео  4\nМастерская  7\nРуководства  3\nИллюстрации  18'}
              fontSize={19}
              lineHeight={1.65}
              fill="rgba(255,255,255,0.78)"
            />
            {secondaryShowcaseSlots.length > 0 && (() => {
              const secTop = Math.min(...secondaryShowcaseSlots.map((s) => s.y));
              return (
                <>
                  <Rect
                    x={STEAM_GRID.SHOWCASE_X - 8}
                    y={secTop - 40}
                    width={STEAM_GRID.SHOWCASE_WIDTH + 16}
                    height={32}
                    fill="rgba(0, 0, 0, 0.58)"
                    cornerRadius={3}
                  />
                  <KonvaText
                    x={STEAM_GRID.SHOWCASE_X + 6}
                    y={secTop - 32}
                    text={secondaryTitle || 'Витрина скриншотов'}
                    fontSize={16}
                    fill="rgba(255,255,255,0.88)"
                  />
                </>
              );
            })()}
          </Layer>

          {/* Crisp high-contrast Transformer handles */}
          <Layer name="ui-layer">
            <Transformer
              ref={transformerRef}
              rotateEnabled
              keepRatio={false}
              padding={2}
              enabledAnchors={
                isImageSelected
                  ? [
                      'top-left',
                      'top-center',
                      'top-right',
                      'middle-left',
                      'middle-right',
                      'bottom-left',
                      'bottom-center',
                      'bottom-right',
                    ]
                  : [
                      'top-left',
                      'top-right',
                      'bottom-left',
                      'bottom-right',
                      'middle-left',
                      'middle-right',
                    ]
              }
              borderStroke="#38bdf8"
              borderStrokeWidth={2}
              anchorStroke="#0d0d0f"
              anchorStrokeWidth={2}
              anchorFill="#ffffff"
              anchorSize={12}
              anchorCornerRadius={6}
              boundBoxFunc={(oldBox, newBox) => {
                if (newBox.width < 12 || newBox.height < 12) return oldBox;
                return newBox;
              }}
            />
          </Layer>

          {fileDropPreview && (
            <Layer name="file-drop-highlight" listening={false}>
              <Rect
                x={fileDropPreview.rect.x}
                y={fileDropPreview.rect.y}
                width={fileDropPreview.rect.width}
                height={fileDropPreview.rect.height}
                fill="rgba(102, 192, 244, 0.18)"
                stroke="#66c0f4"
                strokeWidth={Math.max(2, 3 / Math.max(0.25, scale))}
                dash={[
                  10 / Math.max(0.25, scale),
                  6 / Math.max(0.25, scale),
                ]}
              />
            </Layer>
          )}
        </Stage>
        </div>

        {fileDropPreview && (
          <div className="pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 rounded-xl border border-[#66c0f4]/60 bg-[#0d1117]/92 px-4 py-2 text-center shadow-2xl backdrop-blur-sm">
            <p className="text-xs font-semibold text-white">
              Отпустите GIF или изображение
            </p>
            <p className="text-[11px] text-[#66c0f4]">
              → {fileDropPreview.label}
            </p>
          </div>
        )}
      </div>

      {allowVerticalResize && onChangeShowcaseHeight && (
        <button
          type="button"
          aria-label="Потяните, чтобы изменить высоту витрины"
          onPointerDown={(e) => {
            e.preventDefault();
            const startY = e.clientY;
            const startH = showcaseHeight;
            const factor = Math.max(0.4, 1 / Math.max(0.25, scale));
            const handleMove = (ev: PointerEvent) => {
              const delta = (ev.clientY - startY) * factor;
              const next = Math.max(
                STEAM_GRID.MIN_HEIGHT,
                Math.min(STEAM_GRID.MAX_HEIGHT, Math.round(startH + delta))
              );
              onChangeShowcaseHeight(next);
            };
            const handleUp = () => {
              window.removeEventListener('pointermove', handleMove);
              window.removeEventListener('pointerup', handleUp);
            };
            window.addEventListener('pointermove', handleMove);
            window.addEventListener('pointerup', handleUp);
          }}
          className="flex w-full shrink-0 items-center justify-center gap-2 border-t border-white/[0.08] bg-[#141418] py-2 text-[11px] font-mono tabular-nums text-[#a1a1aa] hover:bg-[#1e1e26] hover:text-white cursor-ns-resize select-none transition-colors"
        >
          <span className="h-0.5 w-8 rounded-full bg-white/30" />
          <span>↕ Высота витрины: {showcaseHeight} px</span>
          <span className="h-0.5 w-8 rounded-full bg-white/30" />
        </button>
      )}
    </div>
  );
}
