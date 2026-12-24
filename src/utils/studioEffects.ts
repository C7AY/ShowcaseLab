import type { ImageLayer, TextLayer } from '../types/builder';
import type { CharacterAnimSettings } from '../types/studio';
import { parseHexColor } from './compositing';
import { drawContourEffect } from './contourEffects';

function seeded(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
  return x - Math.floor(x);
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
        ((seeded(i * 5.7 + 2) * (metrics.height + pad) - timeSec * 42 * (0.5 + seeded(i))) %
          (metrics.height + pad) +
          (metrics.height + pad)) %
          (metrics.height + pad) -
        pad / 2;
      const rad = 1.5 + seeded(i * 2.3) * 2.6 * intensity;
      ctx.fillStyle = color;
      ctx.globalAlpha = (0.35 + 0.65 * Math.abs(Math.sin(timeSec * 5 + i))) * intensity;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  const p = timeSec * 2.6;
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
      const tick = Math.floor(timeSec * 16);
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
  }

  ctx.restore();
  return { width: metrics.width, height: metrics.height };
}
