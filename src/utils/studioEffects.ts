import type { ImageLayer, TextLayer } from '../types/builder';
import type { CharacterAnimSettings } from '../types/studio';
import { parseHexColor } from './compositing';
import { drawContourEffect } from './contourEffects';

function seeded(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
  return x - Math.floor(x);
}

interface GlyphOutline {
  pts: Array<{ x: number; y: number }>;
  cumLen: number[];
  totalLen: number;
}

const glyphOutlineCache = new Map<string, GlyphOutline>();
const GLYPH_OUTLINE_MAX_CACHE = 256;
const GLYPH_SAMPLE_FONT_SIZE = 96;

/**
 * Traces the exact outer silhouette of a rendered glyph using directed pixel
 * boundary edges on a cached alpha mask. Returns a smoothed, arc-length
 * parameterized closed loop normalized relative to fontSize with origin at
 * fillText(ch, 0, 0) under textBaseline='top', textAlign='left'.
 */
function getGlyphOutline(
  fontWeight: string,
  fontFamily: string,
  ch: string
): GlyphOutline | null {
  if (typeof document === 'undefined' || !ch.trim()) return null;
  const fullFont = `${fontWeight} ${GLYPH_SAMPLE_FONT_SIZE}px ${fontFamily}`;
  const cacheKey = `${fullFont}||${ch}`;
  const cached = glyphOutlineCache.get(cacheKey);
  if (cached) return cached;

  const canCache =
    !('fonts' in document) ||
    typeof document.fonts?.check !== 'function' ||
    document.fonts.check(fullFont);

  const canvas = document.createElement('canvas');
  const mCtx = canvas.getContext('2d', { willReadFrequently: true });
  if (!mCtx) return null;

  mCtx.font = fullFont;
  mCtx.textBaseline = 'top';
  mCtx.textAlign = 'left';
  const metrics = mCtx.measureText(ch);
  const pad = 6;
  const estLeft = Math.max(0, Math.ceil(metrics.actualBoundingBoxLeft || 0));
  const estRight = Math.max(
    Math.ceil(metrics.width),
    Math.ceil(metrics.actualBoundingBoxRight || 0)
  );
  const estTop = Math.max(0, Math.ceil(metrics.actualBoundingBoxAscent || 0));
  const estBottom = Math.max(
    Math.ceil(GLYPH_SAMPLE_FONT_SIZE * 1.15),
    Math.ceil(metrics.actualBoundingBoxDescent || 0)
  );

  const drawX = pad + estLeft;
  const drawY = pad + estTop;
  const cw = Math.min(512, Math.max(16, drawX + estRight + pad + 2));
  const chPx = Math.min(320, Math.max(16, drawY + estBottom + pad + 2));

  canvas.width = cw;
  canvas.height = chPx;
  mCtx.font = fullFont;
  mCtx.textBaseline = 'top';
  mCtx.textAlign = 'left';
  mCtx.fillStyle = '#ffffff';
  mCtx.fillText(ch, drawX, drawY);

  const data = mCtx.getImageData(0, 0, cw, chPx).data;
  const isSolid = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < cw && y < chPx && data[(y * cw + x) * 4 + 3] > 120;

  interface BoundaryEdge {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    dir: number; // 0:right, 1:down, 2:left, 3:up
    used: boolean;
  }

  const edges: BoundaryEdge[] = [];
  const stride = cw + 2;
  const outMap = new Map<number, number[]>();
  const addEdge = (x0: number, y0: number, x1: number, y1: number, dir: number) => {
    const idx = edges.length;
    edges.push({ x0, y0, x1, y1, dir, used: false });
    const key = y0 * stride + x0;
    const list = outMap.get(key);
    if (list) list.push(idx);
    else outMap.set(key, [idx]);
  };

  for (let y = 0; y < chPx; y++) {
    for (let x = 0; x < cw; x++) {
      if (!isSolid(x, y)) continue;
      if (!isSolid(x, y - 1)) addEdge(x, y, x + 1, y, 0);
      if (!isSolid(x + 1, y)) addEdge(x + 1, y, x + 1, y + 1, 1);
      if (!isSolid(x, y + 1)) addEdge(x + 1, y + 1, x, y + 1, 2);
      if (!isSolid(x - 1, y)) addEdge(x, y + 1, x, y, 3);
    }
  }

  if (edges.length === 0) return null;

  // Trace all closed directed boundary loops and keep the longest (outer silhouette)
  let bestLoop: Array<{ x: number; y: number }> = [];
  const turnPriority = (inDir: number, outDir: number): number => {
    const rel = (outDir - inDir + 4) % 4;
    if (rel === 1) return 0; // tight right turn hugs solid pixel
    if (rel === 0) return 1; // straight
    if (rel === 3) return 2; // left turn
    return 3;
  };

  for (let startIdx = 0; startIdx < edges.length; startIdx++) {
    if (edges[startIdx].used) continue;
    const loop: Array<{ x: number; y: number }> = [];
    let eIdx = startIdx;
    let safety = edges.length + 2;
    while (safety-- > 0) {
      const e = edges[eIdx];
      if (e.used) break;
      e.used = true;
      loop.push({ x: e.x0, y: e.y0 });
      const nextList = outMap.get(e.y1 * stride + e.x1);
      if (!nextList) break;
      let chosen = -1;
      let bestPrio = 99;
      for (let k = 0; k < nextList.length; k++) {
        const candIdx = nextList[k];
        if (edges[candIdx].used) continue;
        const prio = turnPriority(e.dir, edges[candIdx].dir);
        if (prio < bestPrio) {
          bestPrio = prio;
          chosen = candIdx;
        }
      }
      if (chosen === -1) break;
      eIdx = chosen;
    }
    if (loop.length > bestLoop.length) {
      bestLoop = loop;
    }
  }

  if (bestLoop.length < 4) return null;

  // Normalize relative to fillText(ch, 0, 0) / sampleFontSize
  let pts = bestLoop.map((p) => ({
    x: (p.x - drawX) / GLYPH_SAMPLE_FONT_SIZE,
    y: (p.y - drawY) / GLYPH_SAMPLE_FONT_SIZE,
  }));

  // 3 smoothing passes to remove pixel staircase while preserving sharp corners/curves
  for (let pass = 0; pass < 3; pass++) {
    const n = pts.length;
    const next: Array<{ x: number; y: number }> = new Array(n);
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const nxt = pts[(i + 1) % n];
      next[i] = {
        x: prev.x * 0.25 + curr.x * 0.5 + nxt.x * 0.25,
        y: prev.y * 0.25 + curr.y * 0.5 + nxt.y * 0.25,
      };
    }
    pts = next;
  }

  // Downsample gently if very dense so per-frame lookups stay instantaneous
  const maxPts = 220;
  if (pts.length > maxPts) {
    const step = pts.length / maxPts;
    const reduced: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < maxPts; i++) {
      reduced.push(pts[Math.floor(i * step)]);
    }
    pts = reduced;
  }

  const n = pts.length;
  const cumLen: number[] = new Array(n + 1);
  cumLen[0] = 0;
  let totalLen = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    totalLen += Math.hypot(b.x - a.x, b.y - a.y);
    cumLen[i + 1] = totalLen;
  }
  if (totalLen <= 0.0001) return null;

  const outline: GlyphOutline = { pts, cumLen, totalLen };
  if (canCache) {
    if (glyphOutlineCache.size >= GLYPH_OUTLINE_MAX_CACHE) {
      const oldest = glyphOutlineCache.keys().next().value;
      if (oldest !== undefined) glyphOutlineCache.delete(oldest);
    }
    glyphOutlineCache.set(cacheKey, outline);
  }
  return outline;
}

function sampleGlyphOutline(
  outline: GlyphOutline,
  uRaw: number,
  originX: number,
  originY: number,
  scale: number
): { px: number; py: number } {
  const u = ((uRaw % 1) + 1) % 1;
  const target = u * outline.totalLen;
  const { pts, cumLen } = outline;
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumLen[mid] <= target) lo = mid;
    else hi = mid - 1;
  }
  const segStart = cumLen[lo];
  const segEnd = cumLen[lo + 1];
  const segLen = Math.max(1e-6, segEnd - segStart);
  const t = Math.max(0, Math.min(1, (target - segStart) / segLen));
  const a = pts[lo];
  const b = pts[(lo + 1) % pts.length];
  return {
    px: originX + (a.x + (b.x - a.x) * t) * scale,
    py: originY + (a.y + (b.y - a.y) * t) * scale,
  };
}

/**
 * Shared animation math for both live Konva preview and PNG/GIF ZIP export.
 */
export function getCharAnimTransform(anim: CharacterAnimSettings, timeSec: number) {
  if (anim.mode === 'none') {
    return { dx: 0, dy: 0, dRot: 0, dScaleX: 1, dScaleY: 1 };
  }
  const amp = anim.amplitude;
  const phase = timeSec * Math.PI * 2 * (0.45 * anim.speed);
  switch (anim.mode) {
    case 'breathe': {
      const s = 1 + Math.sin(phase) * 0.045 * amp;
      return { dx: 0, dy: 0, dRot: 0, dScaleX: s, dScaleY: s };
    }
    case 'wave':
      return {
        dx: Math.sin(phase) * 10 * amp,
        dy: Math.cos(phase * 1.4) * 6 * amp,
        dRot: Math.sin(phase * 0.9) * 3.5 * amp,
        dScaleX: 1 + Math.sin(phase * 2) * 0.015 * amp,
        dScaleY: 1 - Math.sin(phase * 2) * 0.015 * amp,
      };
    case 'levitate':
      return {
        dx: 0,
        dy: Math.sin(phase) * 14 * amp,
        dRot: 0,
        dScaleX: 1,
        dScaleY: 1,
      };
    case 'sway':
      return {
        dx: 0,
        dy: 0,
        dRot: Math.sin(phase) * 4.5 * amp,
        dScaleX: 1,
        dScaleY: 1,
      };
  }
}

/**
 * Draws an ImageLayer onto a Canvas2D context with color correction (brightness/hue/saturation),
 * optional "Вписать в фон" ambient tint, and all 5 character effects:
 * light (Свет), glow (Подсветка), sticker (Наклейка), double (Двойник), shadow (Тень).
 */
export function drawCharacterImageOnCanvas(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  layer: ImageLayer,
  w: number,
  h: number,
  timeSec = 0
): void {
  const brightness = layer.brightness ?? 1;
  const contrast = layer.contrast ?? 1;
  const hue = layer.hue ?? 0;
  const saturation = layer.saturation ?? 1;
  const effect = layer.charEffect ?? 'none';
  const strength = Math.max(0, Math.min(1, (layer.charEffectStrength ?? 100) / 100));
  const rawColor = layer.charEffectColor && layer.charEffectColor !== 'auto'
    ? layer.charEffectColor
    : effect === 'sticker'
      ? '#ffffff'
      : effect === 'shadow'
        ? '#000000'
        : '#66c0f4';

  const filterParts: string[] = [];
  if (Math.abs(brightness - 1) > 0.01) filterParts.push(`brightness(${brightness})`);
  if (Math.abs(contrast - 1) > 0.01) filterParts.push(`contrast(${contrast})`);
  if (Math.abs(hue) > 0.5) filterParts.push(`hue-rotate(${hue}deg)`);
  if (Math.abs(saturation - 1) > 0.01) filterParts.push(`saturate(${saturation})`);

  if (layer.fitToBg) {
    filterParts.push('contrast(0.95)', 'brightness(0.94)', 'saturate(0.9)');
  }

  const natW =
    img instanceof HTMLImageElement
      ? img.naturalWidth || img.width
      : img instanceof HTMLCanvasElement
      ? img.width
      : layer.naturalWidth || w;
  const natH =
    img instanceof HTMLImageElement
      ? img.naturalHeight || img.height
      : img instanceof HTMLCanvasElement
      ? img.height
      : layer.naturalHeight || h;

  const hasCrop =
    (layer.cropX ?? 0) > 0.001 ||
    (layer.cropY ?? 0) > 0.001 ||
    (layer.cropW ?? 1) < 0.999 ||
    (layer.cropH ?? 1) < 0.999;

  const drawImg = () => {
    if (hasCrop && natW > 0 && natH > 0) {
      const cx = Math.max(0, Math.min(0.95, layer.cropX ?? 0));
      const cy = Math.max(0, Math.min(0.95, layer.cropY ?? 0));
      const cw = Math.max(0.05, Math.min(1 - cx, layer.cropW ?? 1));
      const ch = Math.max(0.05, Math.min(1 - cy, layer.cropH ?? 1));
      ctx.drawImage(img, cx * natW, cy * natH, cw * natW, ch * natH, -w / 2, -h / 2, w, h);
    } else {
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
    }
  };

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (filterParts.length > 0) {
    ctx.filter = filterParts.join(' ');
  }

  if (effect === 'double' && strength > 0) {
    const offX = 14 * strength;
    const offY = 8 * strength;
    ctx.save();
    ctx.globalAlpha = 0.42 * strength;
    ctx.translate(-offX, -offY);
    drawImg();
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.25 * strength;
    ctx.translate(offX, offY);
    drawImg();
    ctx.restore();
  }

  if (effect === 'sticker' && strength > 0) {
    const r = Math.max(2, Math.round(6 * strength));
    ctx.save();
    ctx.shadowColor = rawColor;
    ctx.shadowBlur = 0;
    const angles = 8;
    for (let i = 0; i < angles; i++) {
      const a = (i / angles) * Math.PI * 2;
      ctx.shadowOffsetX = Math.cos(a) * r;
      ctx.shadowOffsetY = Math.sin(a) * r;
      drawImg();
    }
    ctx.restore();
  }

  if (effect === 'light' && strength > 0) {
    ctx.save();
    ctx.shadowColor = rawColor;
    ctx.shadowBlur = 22 * strength;
    drawImg();
    ctx.restore();
  }

  if (effect === 'glow' && strength > 0) {
    ctx.save();
    ctx.shadowColor = rawColor;
    ctx.shadowBlur = 42 * strength;
    drawImg();
    ctx.shadowBlur = 18 * strength;
    drawImg();
    ctx.restore();
  }

  if (effect === 'shadow' && strength > 0) {
    ctx.save();
    ctx.shadowColor = rawColor === '#000000' ? 'rgba(0,0,0,0.88)' : rawColor;
    ctx.shadowBlur = 28 * strength;
    ctx.shadowOffsetX = 10 * strength;
    ctx.shadowOffsetY = 14 * strength;
    drawImg();
    ctx.restore();
  }

  drawImg();

  // Draw optional animated perimeter contour cleanly without image color filters
  if (
    layer.contourEffect &&
    layer.contourEffect.mode !== 'none' &&
    layer.contourEffect.intensity > 0
  ) {
    ctx.save();
    ctx.filter = 'none';
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.translate(-w / 2, -h / 2);
    drawContourEffect(ctx, w, h, layer.contourEffect, timeSec);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Measures tight bounding box of a TextLayer including letterSpacing & orientation.
 */
export function measureStyledText(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer
): { width: number; height: number; lines: string[]; lineStep: number } {
  const text = layer.text || ' ';
  const fontSize = layer.fontSize;
  const letterSpacing = layer.letterSpacing ?? 0;
  const orientation = layer.orientation ?? 'horizontal';
  const weight = layer.fontStyle === 'bold' ? '700' : '400';
  ctx.font = `${weight} ${fontSize}px ${layer.fontFamily}`;

  const rawLines =
    orientation === 'stacked' ? Array.from(text) : text.split('\n');
  const lineStep =
    orientation === 'stacked'
      ? Math.max(fontSize * 0.92, fontSize + Math.min(24, letterSpacing * 0.5))
      : fontSize * 1.18;

  let maxW = fontSize * 0.6;
  for (const line of rawLines) {
    const chars = Array.from(line);
    let lw = 0;
    for (let i = 0; i < chars.length; i++) {
      lw += ctx.measureText(chars[i]).width + (i < chars.length - 1 ? letterSpacing : 0);
    }
    if (lw > maxW) maxW = lw;
  }

  const totalH = Math.max(fontSize, rawLines.length * lineStep);
  return { width: Math.ceil(maxW), height: Math.ceil(totalH), lines: rawLines, lineStep };
}

function drawSpacedLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  x: number,
  y: number,
  letterSpacing: number,
  strokeOnly = false,
  fillAlso = false,
  revealCount?: number
) {
  const chars = Array.from(line);
  let cursor = x;
  for (let i = 0; i < chars.length; i++) {
    if (revealCount !== undefined && i >= revealCount) break;
    const ch = chars[i];
    if (strokeOnly) {
      ctx.strokeText(ch, cursor, y);
      if (fillAlso) ctx.fillText(ch, cursor, y);
    } else {
      ctx.fillText(ch, cursor, y);
    }
    cursor += ctx.measureText(ch).width + letterSpacing;
  }
}

/**
 * Renders any TextLayer with orientation (horizontal / stacked / vertical),
 * letterSpacing, and all 19 studio animations onto a Canvas2D context.
 * Draws centered around local origin (0, 0).
 */
export function drawStyledTextOnCanvas(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  timeSec: number,
  originAtTopLeft = true
): { width: number; height: number } {
  const weight = layer.fontStyle === 'bold' ? '700' : '400';
  const fontSize = layer.fontSize;
  const letterSpacing = layer.letterSpacing ?? 0;
  const orientation = layer.orientation ?? 'horizontal';
  const anim = layer.animMode ?? (layer.shadowEnabled ? 'glow' : 'none');
  const intensity = Math.max(0, Math.min(1, (layer.animIntensity ?? 100) / 100));
  const animSpeed = Math.max(0.2, Math.min(3, layer.animSpeed ?? 1));
  const animT = timeSec * animSpeed;
  const baseColor = layer.fill || '#ffffff';
  const { r, g, b } = parseHexColor(baseColor);

  const metrics = measureStyledText(ctx, layer);
  const pad = Math.ceil(fontSize * 0.55);

  ctx.save();
  ctx.font = `${weight} ${fontSize}px ${layer.fontFamily}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  if (originAtTopLeft) {
    if (orientation === 'vertical') {
      ctx.translate(metrics.height / 2, metrics.width / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.translate(-metrics.width / 2, -metrics.height / 2);
    }
  } else {
    if (orientation === 'vertical') {
      ctx.rotate(-Math.PI / 2);
    }
    ctx.translate(-metrics.width / 2, -metrics.height / 2);
  }

  const drawAll = (
    opts: { strokeOnly?: boolean; fillAlso?: boolean; revealCount?: number } = {}
  ) => {
    for (let i = 0; i < metrics.lines.length; i++) {
      const line = metrics.lines[i];
      let lx = 0;
      if (orientation === 'stacked') {
        const chW = ctx.measureText(line).width;
        lx = (metrics.width - chW) / 2;
      }
      drawSpacedLine(
        ctx,
        line,
        lx,
        i * metrics.lineStep,
        orientation === 'stacked' ? 0 : letterSpacing,
        opts.strokeOnly,
        opts.fillAlso,
        opts.revealCount
      );
    }
  };

  const drawSparks = (color: string, count: number) => {
    ctx.save();
    for (let i = 0; i < count; i++) {
      const px = seeded(i * 3.1 + 1) * (metrics.width + pad) - pad / 2;
      const py =
        ((seeded(i * 5.7 + 2) * (metrics.height + pad) - animT * 42 * (0.5 + seeded(i))) %
          (metrics.height + pad) +
          (metrics.height + pad)) %
          (metrics.height + pad) -
        pad / 2;
      const rad = 1.5 + seeded(i * 2.3) * 2.6 * intensity;
      ctx.fillStyle = color;
      ctx.globalAlpha = (0.35 + 0.65 * Math.abs(Math.sin(animT * 5 + i))) * intensity;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  const p = animT * 2.6;
  const fullSpan = Math.max(80, metrics.width + fontSize * 1.4);

  switch (anim) {
    case 'none': {
      ctx.fillStyle = baseColor;
      if (layer.shadowEnabled) {
        ctx.shadowColor = layer.shadowColor;
        ctx.shadowBlur = layer.shadowBlur;
      }
      drawAll();
      break;
    }

    case 'glow': {
      const pulse = 0.62 + 0.38 * Math.sin(p);
      ctx.fillStyle = baseColor;
      ctx.shadowColor = layer.shadowEnabled ? layer.shadowColor : baseColor;
      ctx.shadowBlur = (16 + 34 * intensity) * pulse;
      drawAll();
      ctx.shadowBlur = (8 + 14 * intensity) * pulse;
      drawAll();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.25 + 0.2 * pulse;
      drawAll();
      break;
    }

    case 'tube-charge': {
      const tick = Math.floor(timeSec * 14);
      const wave = (timeSec * 0.9) % 1;
      const flicker = seeded(tick) > 0.18 ? 0.65 + 0.35 * Math.sin(p * 1.6) : 0.22;
      const grad = ctx.createLinearGradient(0, 0, metrics.width, 0);
      const lead = Math.max(0, Math.min(1, wave));
      grad.addColorStop(0, `rgba(${r},${g},${b},${0.2 + 0.55 * flicker})`);
      grad.addColorStop(Math.max(0, lead - 0.12), `rgba(${r},${g},${b},${0.35 + 0.65 * flicker})`);
      grad.addColorStop(lead, '#ffffff');
      grad.addColorStop(Math.min(1, lead + 0.12), `rgba(${r},${g},${b},0.28)`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0.22)`);
      ctx.strokeStyle = baseColor;
      ctx.lineWidth = Math.max(1.2, fontSize * 0.025);
      ctx.shadowColor = baseColor;
      ctx.shadowBlur = 28 * flicker * intensity;
      ctx.fillStyle = grad;
      drawAll({ strokeOnly: true, fillAlso: true });
      break;
    }

    case 'soft-blur': {
      const bAmt = 8 + 24 * intensity * (0.55 + 0.45 * Math.sin(p * 0.9));
      ctx.fillStyle = baseColor;
      ctx.shadowColor = baseColor;
      ctx.shadowBlur = bAmt;
      drawAll();
      ctx.globalAlpha = 0.72;
      ctx.shadowBlur = bAmt * 0.45;
      drawAll();
      break;
    }

    case 'outline-trace': {
      ctx.strokeStyle = baseColor;
      ctx.lineWidth = Math.max(2, fontSize * 0.04);
      ctx.setLineDash([fontSize * 0.75, fontSize * 0.32]);
      ctx.lineDashOffset = -timeSec * 72 * (0.5 + intensity);
      ctx.shadowColor = baseColor;
      ctx.shadowBlur = 14 * intensity;
      drawAll({ strokeOnly: true });
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = baseColor;
      drawAll();
      break;
    }

    case 'outline-reveal': {
      const pos = ((timeSec * 0.55) % 1.35) - 0.15;
      const grad = ctx.createLinearGradient(0, 0, metrics.width, 0);
      grad.addColorStop(0, baseColor);
      grad.addColorStop(Math.max(0, Math.min(1, pos)), baseColor);
      grad.addColorStop(Math.max(0, Math.min(1, pos + 0.1)), 'rgba(255,255,255,0)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = baseColor;
      ctx.lineWidth = Math.max(1.8, fontSize * 0.036);
      ctx.shadowColor = baseColor;
      ctx.shadowBlur = 16 * intensity;
      drawAll({ strokeOnly: true });
      ctx.fillStyle = grad;
      drawAll();
      break;
    }

    case 'electric-edge': {
      const jx = (seeded(Math.floor(timeSec * 22)) - 0.5) * 4 * intensity;
      const jy = (seeded(Math.floor(timeSec * 19) + 7) - 0.5) * 2.5 * intensity;
      ctx.save();
      ctx.translate(jx, jy);
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = Math.max(2, fontSize * 0.04);
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 24 * intensity;
      drawAll({ strokeOnly: true });
      ctx.restore();
      ctx.fillStyle = baseColor;
      ctx.globalAlpha = 0.78;
      drawAll();
      drawSparks('#7dd3fc', 10);
      break;
    }

    case 'liquid-chrome':
    case 'chrome-neon':
    case 'chrome-spark': {
      const shift = ((timeSec * 0.55) % 1.4) * fullSpan - fontSize * 0.7;
      const band = Math.max(60, fontSize * 1.15);
      const grad = ctx.createLinearGradient(
        shift - band,
        0,
        shift + band,
        metrics.height
      );
      grad.addColorStop(0, '#27272a');
      grad.addColorStop(0.25, '#a1a1aa');
      grad.addColorStop(0.42, '#f4f4f5');
      grad.addColorStop(0.5, '#ffffff');
      grad.addColorStop(0.58, '#d4d4d8');
      grad.addColorStop(0.75, '#52525b');
      grad.addColorStop(1, '#18181b');
      ctx.fillStyle = grad;
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = Math.max(1, fontSize * 0.02);
      if (anim === 'chrome-neon') {
        ctx.shadowColor = baseColor;
        ctx.shadowBlur = 28 * intensity;
      } else {
        ctx.shadowColor = 'rgba(255,255,255,0.75)';
        ctx.shadowBlur = 12 * intensity;
      }
      drawAll({ strokeOnly: true, fillAlso: true });
      if (anim === 'chrome-spark') drawSparks('#ffffff', 16);
      break;
    }

    case 'embers':
    case 'embers-spark': {
      const wave = 0.5 + 0.5 * Math.sin(p);
      const grad = ctx.createLinearGradient(0, 0, 0, metrics.height);
      grad.addColorStop(0, '#fffbeb');
      grad.addColorStop(0.38 + 0.14 * wave, '#fb923c');
      grad.addColorStop(0.78, '#ea580c');
      grad.addColorStop(1, '#991b1b');
      ctx.fillStyle = grad;
      ctx.shadowColor = '#f97316';
      ctx.shadowBlur = 24 * intensity;
      drawAll();
      drawSparks('#fdba74', anim === 'embers-spark' ? 22 : 10);
      break;
    }

    case 'molten-gold': {
      const shift = ((timeSec * 0.45) % 1.4) * fullSpan - fontSize * 0.7;
      const band = Math.max(60, fontSize * 1.15);
      const grad = ctx.createLinearGradient(shift - band, 0, shift + band, metrics.height);
      grad.addColorStop(0, '#78350f');
      grad.addColorStop(0.28, '#f59e0b');
      grad.addColorStop(0.5, '#fef9c3');
      grad.addColorStop(0.72, '#d97706');
      grad.addColorStop(1, '#451a03');
      ctx.fillStyle = grad;
      ctx.strokeStyle = 'rgba(254,243,199,0.5)';
      ctx.lineWidth = Math.max(1, fontSize * 0.02);
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 20 * intensity;
      drawAll({ strokeOnly: true, fillAlso: true });
      drawSparks('#fef08a', 8);
      break;
    }

    case 'holo-foil': {
      const shift = (timeSec * 120) % 360;
      const grad = ctx.createLinearGradient(0, 0, metrics.width, metrics.height);
      grad.addColorStop(0, `hsl(${shift}, 95%, 78%)`);
      grad.addColorStop(0.35, `hsl(${(shift + 90) % 360}, 95%, 82%)`);
      grad.addColorStop(0.7, `hsl(${(shift + 200) % 360}, 95%, 80%)`);
      grad.addColorStop(1, `hsl(${(shift + 300) % 360}, 95%, 78%)`);
      ctx.fillStyle = grad;
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.2;
      ctx.shadowColor = `hsl(${(shift + 120) % 360}, 90%, 70%)`;
      ctx.shadowBlur = 20 * intensity;
      drawAll({ strokeOnly: true, fillAlso: true });
      break;
    }

    case 'hue-flow': {
      const hue = (timeSec * 115) % 360;
      const grad = ctx.createLinearGradient(0, 0, metrics.width, 0);
      grad.addColorStop(0, `hsl(${hue}, 95%, 65%)`);
      grad.addColorStop(0.5, `hsl(${(hue + 65) % 360}, 95%, 68%)`);
      grad.addColorStop(1, `hsl(${(hue + 135) % 360}, 95%, 65%)`);
      ctx.fillStyle = grad;
      ctx.shadowColor = `hsl(${(hue + 65) % 360}, 95%, 62%)`;
      ctx.shadowBlur = 24 * intensity;
      drawAll();
      break;
    }

    case 'gradient-shine': {
      const pos = ((timeSec * 0.65) % 1.5) - 0.25;
      const grad = ctx.createLinearGradient(0, 0, metrics.width, 0);
      grad.addColorStop(0, `rgba(${r},${g},${b},0.42)`);
      grad.addColorStop(Math.max(0, Math.min(1, pos - 0.16)), `rgba(${r},${g},${b},0.55)`);
      grad.addColorStop(Math.max(0, Math.min(1, pos)), '#ffffff');
      grad.addColorStop(Math.max(0, Math.min(1, pos + 0.16)), `rgba(${r},${g},${b},0.55)`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0.42)`);
      ctx.fillStyle = grad;
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 10 * intensity;
      drawAll();
      break;
    }

    case 'wave-fill': {
      const level = 0.5 + 0.42 * Math.sin(p * 1.15);
      const grad = ctx.createLinearGradient(0, 0, 0, metrics.height);
      grad.addColorStop(0, `rgba(${r},${g},${b},0.12)`);
      grad.addColorStop(Math.max(0, level - 0.06), `rgba(${r},${g},${b},0.22)`);
      grad.addColorStop(level, '#ffffff');
      grad.addColorStop(Math.min(1, level + 0.06), baseColor);
      grad.addColorStop(1, baseColor);
      ctx.fillStyle = grad;
      ctx.strokeStyle = `rgba(${r},${g},${b},0.85)`;
      ctx.lineWidth = Math.max(1.2, fontSize * 0.025);
      drawAll({ strokeOnly: true, fillAlso: true });
      break;
    }

    case 'letter-reveal': {
      const maxLen = Math.max(...metrics.lines.map((l) => Array.from(l).length), 1);
      const cycle = (timeSec * 2.6) % (maxLen + 2.5);
      const count = Math.max(1, Math.min(maxLen, Math.floor(cycle) + 1));
      ctx.fillStyle = baseColor;
      ctx.shadowColor = baseColor;
      ctx.shadowBlur = 18 * intensity;
      drawAll({ revealCount: count });
      break;
    }

    case 'glitch': {
      const tick = Math.floor(animT * 16);
      const j = (seeded(tick) - 0.5) * 18 * intensity;
      ctx.save();
      ctx.fillStyle = '#22d3ee';
      ctx.translate(-Math.abs(j) * 0.6 - 3 * intensity, (seeded(tick + 3) - 0.5) * 4 * intensity);
      drawAll();
      ctx.restore();

      ctx.save();
      ctx.fillStyle = '#fb7185';
      ctx.translate(Math.abs(j) * 0.6 + 3 * intensity, (seeded(tick + 9) - 0.5) * 4 * intensity);
      drawAll();
      ctx.restore();

      ctx.fillStyle = baseColor;
      drawAll();
      break;
    }

    case 'flame': {
      // Collect exact center & bounds of each visible glyph so every flame spike
      // originates deep INSIDE the letter body and radiates outward in all 360°
      // directions strictly underneath the crisp foreground text fill.
      interface GlyphBox {
        ch: string;
        x: number;
        y: number;
        w: number;
        h: number;
        cx: number;
        cy: number;
      }
      const glyphs: GlyphBox[] = [];
      for (let li = 0; li < metrics.lines.length; li++) {
        const line = metrics.lines[li];
        const ly = li * metrics.lineStep;
        let cursorX = orientation === 'stacked' ? (metrics.width - ctx.measureText(line).width) / 2 : 0;
        const chars = Array.from(line);
        for (let ci = 0; ci < chars.length; ci++) {
          const ch = chars[ci];
          const m = ctx.measureText(ch);
          const cw = m.width;
          if (ch.trim().length > 0 && cw > 0) {
            const hasBox =
              typeof m.actualBoundingBoxAscent === 'number' &&
              typeof m.actualBoundingBoxDescent === 'number' &&
              m.actualBoundingBoxAscent + m.actualBoundingBoxDescent > fontSize * 0.25;
            const topY = hasBox ? ly - m.actualBoundingBoxAscent : ly + fontSize * 0.1;
            const gh = hasBox
              ? m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
              : fontSize * 0.76;
            glyphs.push({
              ch,
              x: cursorX,
              y: topY,
              w: cw,
              h: gh,
              cx: cursorX + cw * 0.5,
              cy: topY + gh * 0.5,
            });
          }
          cursorX += cw + (orientation === 'stacked' ? 0 : letterSpacing);
        }
      }

      const hotCore = `rgba(${Math.min(255, r + 145)},${Math.min(255, g + 145)},${Math.min(255, b + 145)},0.96)`;
      const flameMid = `rgba(${r},${g},${b},0.9)`;
      const darkFill = `rgb(${Math.round(r * 0.14)},${Math.round(g * 0.07)},${Math.round(b * 0.09)})`;
      const breathe = 0.8 + 0.2 * Math.sin(animT * 5.2);

      // Layer 1 (underneath): soft radial plasma glow centered on each letter
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let gi = 0; gi < glyphs.length; gi++) {
        const gb = glyphs[gi];
        const glowR = (Math.max(gb.w, gb.h) * 0.72 + fontSize * 0.34 * intensity) * breathe;
        const rg = ctx.createRadialGradient(gb.cx, gb.cy, glowR * 0.1, gb.cx, gb.cy, glowR);
        rg.addColorStop(0, `rgba(${Math.min(255, r + 120)},${Math.min(255, g + 120)},${Math.min(255, b + 120)},${(0.55 * intensity + 0.2).toFixed(3)})`);
        rg.addColorStop(0.5, `rgba(${r},${g},${b},${(0.45 * intensity + 0.15).toFixed(3)})`);
        rg.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(gb.cx, gb.cy, glowR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Layer 2 (underneath): 360° tapered flame spikes anchored INSIDE each letter center
      // so zero flat horizontal bases ever float in mid-air.
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const spikesPerGlyph = Math.max(9, Math.round(9 + 9 * intensity));
      for (let gi = 0; gi < glyphs.length; gi++) {
        const gb = glyphs[gi];
        const innerAnchor = Math.min(gb.w, gb.h) * 0.06;
        for (let si = 0; si < spikesPerGlyph; si++) {
          const seed = seeded(gi * 43.1 + si * 13.7 + 1.9);
          const baseAngle =
            (si / spikesPerGlyph) * Math.PI * 2 +
            (seed - 0.5) * ((Math.PI * 2) / spikesPerGlyph) * 0.65;
          const dirX = Math.cos(baseAngle);
          const dirY = Math.sin(baseAngle);
          const perpX = -dirY;
          const perpY = dirX;

          // Distance from glyph center to its elliptical edge along this angle
          const edgeR = Math.hypot(dirX * gb.w * 0.42, dirY * gb.h * 0.44);
          const phase = (animT * (2.0 + seed * 1.9) + seed * 6.1 + gi * 0.7) % 1;
          const flicker = 0.55 + 0.45 * Math.sin(phase * Math.PI * 2 + animT * 4.5 + si);
          // All directions radiate strongly outward; upward tongues slightly longer for flame feel
          const upBias = dirY < 0 ? 1 + Math.abs(dirY) * 0.22 : 1;
          const spikeReach =
            edgeR +
            fontSize * (0.2 + 0.36 * intensity) * (0.52 + 0.48 * flicker) * upBias;

          const sway =
            Math.sin(animT * 8.2 + si * 2.1 + gi * 1.3) *
            fontSize *
            0.065 *
            intensity;
          const halfBase = Math.max(4, fontSize * (0.075 + 0.055 * seed));

          // Base starts deep inside the letter (behind the solid text fill)
          const bx = gb.cx + dirX * innerAnchor;
          const by = gb.cy + dirY * innerAnchor;
          const tx = gb.cx + dirX * spikeReach + perpX * sway;
          const ty = gb.cy + dirY * spikeReach + perpY * sway;
          const midX = gb.cx + dirX * (spikeReach * 0.52) + perpX * sway * 0.35;
          const midY = gb.cy + dirY * (spikeReach * 0.52) + perpY * sway * 0.35;

          const fg = ctx.createLinearGradient(bx, by, tx, ty);
          const peakAlpha = (0.52 + 0.42 * intensity) * (0.72 + 0.28 * flicker);
          fg.addColorStop(0, `rgba(${Math.min(255, r + 180)},${Math.min(255, g + 180)},${Math.min(255, b + 180)},${Math.min(1, peakAlpha).toFixed(3)})`);
          fg.addColorStop(0.45, `rgba(${Math.min(255, r + 70)},${Math.min(255, g + 70)},${Math.min(255, b + 70)},${(peakAlpha * 0.85).toFixed(3)})`);
          fg.addColorStop(0.75, `rgba(${r},${g},${b},${(peakAlpha * 0.65).toFixed(3)})`);
          fg.addColorStop(1, `rgba(${r},${g},${b},0)`);

          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.moveTo(bx - perpX * halfBase, by - perpY * halfBase);
          ctx.quadraticCurveTo(
            midX - perpX * halfBase * 0.42,
            midY - perpY * halfBase * 0.42,
            tx,
            ty
          );
          ctx.quadraticCurveTo(
            midX + perpX * halfBase * 0.42,
            midY + perpY * halfBase * 0.42,
            bx + perpX * halfBase,
            by + perpY * halfBase
          );
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();

      // Layer 3 (underneath text fill): glowing outer rim strictly behind the letters
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.strokeStyle = flameMid;
      ctx.lineWidth = Math.max(4.5, fontSize * (0.095 + 0.03 * intensity));
      ctx.shadowColor = baseColor;
      ctx.shadowBlur = (20 + 24 * intensity) * breathe;
      drawAll({ strokeOnly: true });
      ctx.restore();

      ctx.save();
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.strokeStyle = hotCore;
      ctx.lineWidth = Math.max(2.6, fontSize * 0.056);
      ctx.shadowColor = baseColor;
      ctx.shadowBlur = 10 * intensity;
      drawAll({ strokeOnly: true });
      ctx.restore();

      // Layer 4 (top): crisp solid dark letter body cleanly covering ALL inner spike bases
      // and inner stroke halves so flames lie strictly underneath the text.
      ctx.save();
      ctx.fillStyle = darkFill;
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
      drawAll();
      ctx.restore();

      // Layer 5: subtle glowing sparks radiating outward in all directions
      ctx.save();
      const sparkCount = Math.round(10 + 16 * intensity);
      const tcx = metrics.width * 0.5;
      const tcy = metrics.height * 0.5;
      for (let i = 0; i < sparkCount; i++) {
        const s = seeded(i * 9.3 + 4.1);
        const angle = seeded(i * 3.7 + 11.2) * Math.PI * 2;
        const life = (animT * (0.55 + s * 0.65) + s * 3.1) % 1;
        const distX = (metrics.width * 0.35 + fontSize * 0.58) * (0.25 + life * 0.9);
        const distY = (metrics.height * 0.35 + fontSize * 0.58) * (0.25 + life * 0.9);
        const px = tcx + Math.cos(angle) * distX;
        const py = tcy + Math.sin(angle) * distY - life * fontSize * 0.14;
        const rad = Math.max(1, (1.4 + seeded(i * 2.1) * 2.2) * (1 - life * 0.5) * (0.5 + 0.5 * intensity));
        ctx.fillStyle = i % 2 === 0 ? hotCore : baseColor;
        ctx.globalAlpha = Math.sin(life * Math.PI) * (0.45 + 0.5 * intensity);
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case 'lightning': {
      // Electric crackling text: draw glowing outer strokes STRICTLY BEHIND the solid
      // letter fill (never stroking on top of the fill), eliminating double-stroked bars
      // inside enclosed glyphs like 'A', then render crackling lightning bolts across.
      const wText = Math.max(40, metrics.width);
      const hText = Math.max(24, metrics.height);
      const boltTick = Math.floor(animT * 11);
      const surge = seeded(boltTick * 2.3 + 5) > 0.72 ? 1.35 : 0.92;
      const plasmaTint = `rgba(${Math.min(255, r + 125)},${Math.min(255, g + 125)},${Math.min(255, b + 125)},0.96)`;

      // Outer wide glowing plasma aura behind the fill
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.strokeStyle = baseColor;
      ctx.lineWidth = Math.max(4.2, fontSize * (0.095 + 0.02 * intensity));
      ctx.shadowColor = baseColor;
      ctx.shadowBlur = (18 + 26 * intensity) * surge;
      drawAll({ strokeOnly: true });
      ctx.restore();

      // Tight crisp electric rim still strictly behind the fill
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.strokeStyle = plasmaTint;
      ctx.lineWidth = Math.max(2.6, fontSize * 0.058);
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 7 * intensity * surge;
      drawAll({ strokeOnly: true });
      ctx.restore();

      // Clean solid letter fill on top (hides inner stroke halves — zero bars inside 'A')
      ctx.save();
      ctx.fillStyle = `rgb(${Math.round(r * 0.2 + 16)},${Math.round(g * 0.2 + 16)},${Math.round(b * 0.2 + 22)})`;
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
      drawAll();
      ctx.restore();

      // Procedural jagged lightning arcs crackling around the letters
      const drawBolt = (
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        seedVal: number,
        segs: number,
        spread: number
      ) => {
        const pts: Array<{ x: number; y: number }> = [{ x: x1, y: y1 }];
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.max(1, Math.hypot(dx, dy));
        const nx = -dy / len;
        const ny = dx / len;
        for (let s = 1; s < segs; s++) {
          const t = s / segs;
          const jitter = (seeded(seedVal + s * 17.3) - 0.5) * 2 * spread * Math.sin(t * Math.PI);
          pts.push({
            x: x1 + dx * t + nx * jitter,
            y: y1 + dy * t + ny * jitter,
          });
        }
        pts.push({ x: x2, y: y2 });

        // Outer colored plasma discharge
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let s = 1; s < pts.length; s++) ctx.lineTo(pts[s].x, pts[s].y);
        ctx.strokeStyle = baseColor;
        ctx.lineWidth = Math.max(2.6, fontSize * 0.055 * (0.5 + 0.6 * intensity));
        ctx.shadowColor = baseColor;
        ctx.shadowBlur = 18 * intensity * surge;
        ctx.lineJoin = 'miter';
        ctx.stroke();

        // White hot electric core
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1, fontSize * 0.02);
        ctx.shadowColor = '#ffffff';
        ctx.shadowBlur = 5 * intensity;
        ctx.stroke();
      };

      const boltCount = Math.max(3, Math.round(3 + 4 * intensity));
      ctx.save();
      for (let i = 0; i < boltCount; i++) {
        const sBase = boltTick * 31.7 + i * 19.3;
        if (seeded(sBase + 0.7) < 0.18 && i > 1) continue;
        const horizSpan = Math.min(wText * 0.48, fontSize * (0.85 + seeded(sBase + 1) * 1.1));
        const x1 = seeded(sBase + 2) * Math.max(10, wText - horizSpan * 0.3) - fontSize * 0.12;
        const x2 = x1 + horizSpan * (seeded(sBase + 3) > 0.5 ? 1 : -1);
        const bandChoice = seeded(sBase + 4);
        const y1 =
          bandChoice < 0.35
            ? -fontSize * 0.08 + seeded(sBase + 5) * hText * 0.25
            : bandChoice < 0.7
            ? hText * (0.28 + seeded(sBase + 5) * 0.45)
            : hText * (0.72 + seeded(sBase + 5) * 0.32);
        const y2 = y1 + (seeded(sBase + 6) - 0.5) * hText * 0.52;
        drawBolt(
          x1,
          y1,
          Math.max(-fontSize * 0.22, Math.min(wText + fontSize * 0.22, x2)),
          Math.max(-fontSize * 0.28, Math.min(hText + fontSize * 0.28, y2)),
          sBase,
          6,
          Math.max(5, fontSize * 0.18 * (0.5 + 0.65 * intensity))
        );

        if (seeded(sBase + 9) > 0.55) {
          const mx = (x1 + x2) * 0.5;
          const my = (y1 + y2) * 0.5;
          const bx = mx + (seeded(sBase + 10) - 0.5) * fontSize * 0.55;
          const by = my + (seeded(sBase + 11) - 0.5) * fontSize * 0.65;
          drawBolt(mx, my, bx, by, sBase + 41, 3, Math.max(3, fontSize * 0.1));
        }
      }
      ctx.restore();

      drawSparks(plasmaTint, Math.round(6 + 10 * intensity));
      break;
    }

    case 'gears': {
      // One rotating mechanical cogwheel rolling directly along the REAL rendered
      // vector silhouette/outline of each letter (traced & cached per font+glyph).
      // Starts with 1 gear on the 1st letter and adds another every 1.5 seconds
      // (scaled by animSpeed) until every visible letter has its own gear.
      interface GlyphTrack {
        originX: number;
        originY: number;
        outline: GlyphOutline;
      }
      const glyphs: GlyphTrack[] = [];
      for (let li = 0; li < metrics.lines.length; li++) {
        const line = metrics.lines[li];
        const ly = li * metrics.lineStep;
        let cursorX = orientation === 'stacked' ? (metrics.width - ctx.measureText(line).width) / 2 : 0;
        const chars = Array.from(line);
        for (let ci = 0; ci < chars.length; ci++) {
          const ch = chars[ci];
          const cw = ctx.measureText(ch).width;
          if (ch.trim().length > 0 && cw > 0) {
            const outline = getGlyphOutline(weight, layer.fontFamily, ch);
            if (outline) {
              glyphs.push({ originX: cursorX, originY: ly, outline });
            }
          }
          cursorX += cw + (orientation === 'stacked' ? 0 : letterSpacing);
        }
      }

      const brightEdge = `rgba(${Math.min(255, r + 135)},${Math.min(255, g + 135)},${Math.min(255, b + 135)},0.95)`;
      const darkCore = `rgb(${Math.round(r * 0.16 + 14)},${Math.round(g * 0.16 + 14)},${Math.round(b * 0.16 + 18)})`;

      // Base text with crisp vector contour strictly behind the fill
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.strokeStyle = baseColor;
      ctx.lineWidth = Math.max(2.8, fontSize * 0.062);
      ctx.shadowColor = baseColor;
      ctx.shadowBlur = 11 * intensity;
      drawAll({ strokeOnly: true });
      ctx.restore();

      ctx.save();
      ctx.fillStyle = darkCore;
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
      drawAll();
      ctx.restore();

      const drawGear = (cx: number, cy: number, radius: number, angle: number, teeth = 8) => {
        const rOut = radius;
        const rIn = radius * 0.72;
        const rHole = radius * 0.31;
        const step = (Math.PI * 2) / teeth;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);

        ctx.beginPath();
        for (let t = 0; t < teeth; t++) {
          const a0 = t * step;
          const a1 = a0 + step * 0.16;
          const a2 = a0 + step * 0.38;
          const a3 = a0 + step * 0.56;
          const a4 = a0 + step * 0.82;
          if (t === 0) ctx.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
          else ctx.lineTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
          ctx.lineTo(Math.cos(a1) * rOut, Math.sin(a1) * rOut);
          ctx.lineTo(Math.cos(a2) * rOut, Math.sin(a2) * rOut);
          ctx.lineTo(Math.cos(a3) * rIn, Math.sin(a3) * rIn);
          ctx.lineTo(Math.cos(a4) * rIn, Math.sin(a4) * rIn);
        }
        ctx.closePath();

        // Hollow axle hole cutout via evenodd winding
        ctx.moveTo(rHole, 0);
        ctx.arc(0, 0, rHole, 0, Math.PI * 2, true);

        const grad = ctx.createRadialGradient(0, 0, rHole * 0.7, 0, 0, rOut);
        grad.addColorStop(0, brightEdge);
        grad.addColorStop(0.5, baseColor);
        grad.addColorStop(1, `rgb(${Math.round(r * 0.52)},${Math.round(g * 0.52)},${Math.round(b * 0.52)})`);

        ctx.shadowColor = baseColor;
        ctx.shadowBlur = 12 * intensity;
        ctx.fillStyle = grad;
        ctx.fill('evenodd');

        ctx.shadowBlur = 0;
        ctx.strokeStyle = brightEdge;
        ctx.lineWidth = Math.max(0.8, radius * 0.075);
        ctx.stroke();

        ctx.restore();
      };

      const spawnInterval = 1.5;
      const activeCount = Math.min(glyphs.length, Math.floor(animT / spawnInterval) + 1);
      const baseGearR = Math.max(6.5, Math.min(20, fontSize * (0.12 + 0.045 * intensity)));
      // Constant visual travel speed along the actual letter outline (in fontSize units/sec)
      const linearSpeed = 0.75 * fontSize;

      for (let i = 0; i < activeCount; i++) {
        const gb = glyphs[i];
        const age = Math.max(0, animT - i * spawnInterval);
        const popRaw = i === 0 ? 1 : Math.min(1, age / 0.35);
        const spawnScale = 1 - Math.pow(1 - popRaw, 3);
        const dir = i % 2 === 0 ? 1 : -1;
        const perimPx = Math.max(12, gb.outline.totalLen * fontSize);
        const dist = animT * linearSpeed;
        const uNow = (i * 0.17 + (dist / perimPx) * dir) % 1;

        // Luminous spark trail hugging the REAL outline of the letter behind the gear
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const trailSegs = 16;
        const trailStepPx = Math.min(perimPx * 0.022, fontSize * 0.055);
        const trailStepU = trailStepPx / perimPx;
        for (let ts = 0; ts < trailSegs; ts++) {
          const p0 = sampleGlyphOutline(
            gb.outline,
            uNow - dir * ts * trailStepU,
            gb.originX,
            gb.originY,
            fontSize
          );
          const p1 = sampleGlyphOutline(
            gb.outline,
            uNow - dir * (ts + 1) * trailStepU,
            gb.originX,
            gb.originY,
            fontSize
          );
          const fade = (1 - ts / trailSegs) * 0.78 * spawnScale * (0.5 + 0.5 * intensity);
          ctx.strokeStyle = `rgba(${Math.min(255, r + 100)},${Math.min(255, g + 100)},${Math.min(255, b + 100)},${fade.toFixed(3)})`;
          ctx.lineWidth = Math.max(1.2, fontSize * 0.03 * (1 - (ts / trailSegs) * 0.65));
          ctx.beginPath();
          ctx.moveTo(p0.px, p0.py);
          ctx.lineTo(p1.px, p1.py);
          ctx.stroke();
        }
        ctx.restore();

        // Physically rolling cogwheel directly on the letter's real outline
        const pos = sampleGlyphOutline(gb.outline, uNow, gb.originX, gb.originY, fontSize);
        const gearR = baseGearR * spawnScale;
        const spin = (dist / Math.max(4, gearR * 0.85)) * dir + i * 0.7;
        drawGear(pos.px, pos.py, gearR, spin, 8);
      }
      break;
    }
  }

  ctx.restore();
  return { width: metrics.width, height: metrics.height };
}
