export type ContourEffectId =
  | 'none'
  | 'outline'
  | 'pulse'
  | 'water-drop'
  | 'neon-wave'
  | 'chrome-edge'
  | 'soft-glow';

export interface ContourEffectSettings {
  mode: ContourEffectId;
  color: string;
  secondaryColor: string;
  width: number; // 1 - 16 px
  intensity: number; // 0 - 100
  speed: number; // 0.3 - 2.5
}

export const DEFAULT_CONTOUR_SETTINGS: ContourEffectSettings = {
  mode: 'none',
  color: '#66c0f4',
  secondaryColor: '#a78bfa',
  width: 4,
  intensity: 85,
  speed: 1,
};

export const CONTOUR_EFFECT_OPTIONS: Array<{
  id: ContourEffectId;
  label: string;
  desc: string;
}> = [
  { id: 'none', label: 'Нет', desc: 'Без обводки' },
  { id: 'outline', label: 'Обводка', desc: 'Чёткий светящийся контур' },
  { id: 'pulse', label: 'Пульсация', desc: 'Дышащее свечение по краям' },
  { id: 'water-drop', label: 'Капля воды', desc: 'Расходящаяся водная рябь' },
  { id: 'neon-wave', label: 'Бегущий луч', desc: 'Блик движется по периметру' },
  { id: 'chrome-edge', label: 'Хром', desc: 'Двойная металлическая кромка' },
  { id: 'soft-glow', label: 'Ореол', desc: 'Мягкая неоновая аура' },
];

export const CONTOUR_SWATCHES = [
  '#66c0f4',
  '#38bdf8',
  '#a78bfa',
  '#ec4899',
  '#22c55e',
  '#f59e0b',
  '#ef4444',
  '#ffffff',
];

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

/**
 * Draws an animated contour/outline effect directly along the perimeter of a slot/canvas
 * (no decorative frame assets). Used in both Media Slicer live preview and GIF export.
 */
export function drawContourEffect(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  settings: ContourEffectSettings,
  timeSec: number
): void {
  if (settings.mode === 'none' || settings.intensity <= 0 || w < 8 || h < 8) return;

  const strength = Math.max(0, Math.min(1, settings.intensity / 100));
  const strokeW = Math.max(1, Math.min(16, settings.width));
  const phase = timeSec * Math.PI * 2 * (0.45 * settings.speed);
  const inset = Math.max(1, strokeW / 2);
  const rx = inset;
  const ry = inset;
  const rw = Math.max(1, w - inset * 2);
  const rh = Math.max(1, h - inset * 2);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (settings.mode === 'outline') {
    ctx.strokeStyle = hexToRgba(settings.color, 0.92 * strength);
    ctx.lineWidth = strokeW;
    ctx.shadowColor = settings.color;
    ctx.shadowBlur = 10 * strength;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
    return;
  }

  if (settings.mode === 'soft-glow') {
    const breathe = 0.72 + Math.sin(phase) * 0.28;
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, hexToRgba(settings.color, 0.75 * strength * breathe));
    grad.addColorStop(0.5, hexToRgba(settings.secondaryColor, 0.85 * strength * breathe));
    grad.addColorStop(1, hexToRgba(settings.color, 0.75 * strength * breathe));
    ctx.strokeStyle = grad;
    ctx.lineWidth = strokeW + 2;
    ctx.shadowColor = settings.color;
    ctx.shadowBlur = 24 * strength * breathe;
    ctx.strokeRect(rx, ry, rw, rh);

    // Subtle inner vignette halo
    const innerPad = Math.max(10, strokeW * 5);
    ctx.lineWidth = innerPad;
    ctx.strokeStyle = hexToRgba(settings.color, 0.14 * strength * breathe);
    ctx.shadowBlur = 0;
    ctx.strokeRect(innerPad / 2, innerPad / 2, Math.max(1, w - innerPad), Math.max(1, h - innerPad));
    ctx.restore();
    return;
  }

  if (settings.mode === 'pulse') {
    const p = 0.5 + 0.5 * Math.sin(phase * 1.3);
    const outerAlpha = (0.35 + 0.65 * p) * strength;
    const blur = (8 + 22 * p) * strength;
    ctx.strokeStyle = hexToRgba(settings.color, outerAlpha);
    ctx.lineWidth = strokeW * (0.85 + 0.45 * p);
    ctx.shadowColor = settings.color;
    ctx.shadowBlur = blur;
    ctx.strokeRect(rx, ry, rw, rh);

    // Secondary crisp core pulse
    ctx.shadowBlur = 4 * strength;
    ctx.strokeStyle = hexToRgba('#ffffff', 0.45 * p * strength);
    ctx.lineWidth = Math.max(1, strokeW * 0.35);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
    return;
  }

  if (settings.mode === 'water-drop') {
    // True calm-water droplet ripples expanding outward from the drop impact point
    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxRadius = Math.hypot(w * 0.5, h * 0.5) * 1.02;
    const cycleRate = 0.34 * settings.speed;
    const ringCount = 3;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();

    // Subtle glassy surface sheen from the center impact
    const dropLead = (timeSec * cycleRate) % 1;
    if (dropLead < 0.16) {
      const hitP = dropLead / 0.16;
      const hitAlpha = Math.sin(hitP * Math.PI) * 0.72 * strength;
      const splashR = Math.max(4, Math.min(w, h) * (0.015 + hitP * 0.045));
      const hitGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, splashR * 2.2);
      hitGrad.addColorStop(0, hexToRgba('#ffffff', hitAlpha));
      hitGrad.addColorStop(0.35, hexToRgba(settings.color, hitAlpha * 0.7));
      hitGrad.addColorStop(1, hexToRgba(settings.color, 0));
      ctx.fillStyle = hitGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, splashR * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Concentric expanding circular ripples with glossy crest + soft trough shadow
    for (let i = 0; i < ringCount; i++) {
      const progress = ((timeSec * cycleRate) + i / ringCount) % 1;
      // Ease-out radial propagation slows slightly like real capillary waves
      const eased = 1 - Math.pow(1 - progress, 1.55);
      const radius = Math.max(3, eased * maxRadius);
      // Smooth fade in right after splash and gentle fade out as ring spreads
      const fade = Math.pow(1 - progress, 1.15) * Math.min(1, progress * 7);
      const ringW = Math.max(1.2, strokeW * (1.25 - progress * 0.65));

      // Subtle dark trough just behind the crest for liquid depth
      if (radius > ringW * 1.4) {
        ctx.shadowBlur = 0;
        ctx.strokeStyle = `rgba(0, 0, 0, ${(0.28 * fade * strength).toFixed(3)})`;
        ctx.lineWidth = ringW * 1.6;
        ctx.beginPath();
        ctx.ellipse(cx, cy, radius - ringW * 0.9, (radius - ringW * 0.9) * 0.96, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Main colored wave crest
      ctx.shadowColor = settings.color;
      ctx.shadowBlur = (10 + 6 * (1 - progress)) * fade * strength;
      ctx.strokeStyle = hexToRgba(settings.color, 0.85 * fade * strength);
      ctx.lineWidth = ringW;
      ctx.beginPath();
      ctx.ellipse(cx, cy, radius, radius * 0.96, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Thin crisp specular highlight along the leading top-left arc of the ripple
      ctx.shadowBlur = 3 * fade * strength;
      ctx.strokeStyle = hexToRgba('#ffffff', 0.65 * fade * strength);
      ctx.lineWidth = Math.max(0.8, ringW * 0.35);
      ctx.beginPath();
      ctx.ellipse(
        cx,
        cy,
        radius + ringW * 0.25,
        (radius + ringW * 0.25) * 0.96,
        0,
        Math.PI * 0.95,
        Math.PI * 1.75
      );
      ctx.stroke();

      // Secondary opposite reflection arc
      ctx.strokeStyle = hexToRgba('#ffffff', 0.38 * fade * strength);
      ctx.beginPath();
      ctx.ellipse(
        cx,
        cy,
        radius + ringW * 0.2,
        (radius + ringW * 0.2) * 0.96,
        0,
        Math.PI * 0.05,
        Math.PI * 0.6
      );
      ctx.stroke();

      // Fine trailing capillary ripple right inside the main wave
      const trailR = radius - Math.max(8, ringW * 3.2);
      if (trailR > 6) {
        ctx.shadowBlur = 0;
        ctx.strokeStyle = hexToRgba(settings.color, 0.4 * fade * strength);
        ctx.lineWidth = Math.max(0.8, ringW * 0.45);
        ctx.beginPath();
        ctx.ellipse(cx, cy, trailR, trailR * 0.96, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
    ctx.restore();
    return;
  }

  if (settings.mode === 'neon-wave') {
    // Base muted contour
    ctx.strokeStyle = hexToRgba(settings.color, 0.28 * strength);
    ctx.lineWidth = strokeW;
    ctx.strokeRect(rx, ry, rw, rh);

    // Two orbiting light comets racing around the exact perimeter
    const perimeter = 2 * (rw + rh);
    const segLen = Math.max(30, perimeter * 0.18);
    const offset = ((timeSec * 0.42 * settings.speed) % 1) * perimeter;

    ctx.setLineDash([segLen, perimeter - segLen]);
    ctx.lineDashOffset = -offset;
    ctx.strokeStyle = hexToRgba(settings.color, 0.98 * strength);
    ctx.lineWidth = strokeW + 1;
    ctx.shadowColor = settings.color;
    ctx.shadowBlur = 16 * strength;
    ctx.strokeRect(rx, ry, rw, rh);

    ctx.lineDashOffset = -(offset + perimeter / 2);
    ctx.strokeStyle = hexToRgba(settings.secondaryColor, 0.95 * strength);
    ctx.shadowColor = settings.secondaryColor;
    ctx.strokeRect(rx, ry, rw, rh);

    ctx.setLineDash([]);
    ctx.restore();
    return;
  }

  if (settings.mode === 'chrome-edge') {
    const shift = Math.sin(phase) * 0.5 + 0.5;
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, hexToRgba('#ffffff', 0.92 * strength));
    grad.addColorStop(Math.max(0.05, Math.min(0.45, shift * 0.4 + 0.08)), hexToRgba(settings.color, 0.9 * strength));
    grad.addColorStop(Math.max(0.5, Math.min(0.92, shift * 0.35 + 0.52)), hexToRgba('#e2e8f0', 0.95 * strength));
    grad.addColorStop(1, hexToRgba(settings.secondaryColor, 0.9 * strength));

    ctx.strokeStyle = grad;
    ctx.lineWidth = strokeW;
    ctx.shadowColor = settings.color;
    ctx.shadowBlur = 8 * strength;
    ctx.strokeRect(rx, ry, rw, rh);

    const innerGap = strokeW + 4;
    if (w > innerGap * 3 && h > innerGap * 3) {
      ctx.shadowBlur = 0;
      ctx.lineWidth = Math.max(1, strokeW * 0.35);
      ctx.strokeStyle = hexToRgba('#ffffff', 0.5 * strength);
      ctx.strokeRect(innerGap, innerGap, w - innerGap * 2, h - innerGap * 2);
    }
    ctx.restore();
  }
}
