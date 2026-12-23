export type FramePresetId =
  | 'none'
  | 'thin-steam'
  | 'neon-double'
  | 'corner-brackets'
  | 'vignette-bottom'
  | 'scanlines';

export interface FramePreset {
  id: FramePresetId;
  name: string;
  description: string;
}

export const FRAME_PRESETS: FramePreset[] = [
  {
    id: 'none',
    name: 'Без рамки',
    description: 'Чистые слоты без наложений',
  },
  {
    id: 'thin-steam',
    name: 'Тонкая рамка',
    description: 'Аккуратная обводка 2px по краям слотов',
  },
  {
    id: 'neon-double',
    name: 'Двойная линия',
    description: 'Внешний и внутренний контур со свечением',
  },
  {
    id: 'corner-brackets',
    name: 'Угловые метки',
    description: 'Строгие уголки по периметру каждого слота',
  },
  {
    id: 'vignette-bottom',
    name: 'Тёмная виньетка',
    description: 'Мягкое затемнение снизу и по краям',
  },
  {
    id: 'scanlines',
    name: 'Скан-линии',
    description: 'Деликатная горизонтальная текстура экрана',
  },
];

function escapeXml(str: string): string {
  return str.replace(/[<>&'"]/g, (ch) => {
    switch (ch) {
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '&':
        return '&amp;';
      case "'":
        return '&apos;';
      case '"':
        return '&quot;';
      default:
        return ch;
    }
  });
}

/**
 * Generates an exact-size SVG data URI overlay for a single showcase slot.
 * Because it's a self-contained SVG data URI, Konva renders and exports it cleanly.
 */
export function buildFrameSvgDataUri(
  frameId: FramePresetId,
  width: number,
  height: number,
  color: string
): string | null {
  if (frameId === 'none') return null;
  const c = escapeXml(color);
  let body = '';

  switch (frameId) {
    case 'thin-steam': {
      body = `
        <rect x="1" y="1" width="${Math.max(1, width - 2)}" height="${Math.max(1, height - 2)}"
          fill="none" stroke="${c}" stroke-width="2" stroke-opacity="0.9" />
      `;
      break;
    }
    case 'neon-double': {
      body = `
        <defs>
          <filter id="glow" x="-10%" y="-10%" width="120%" height="120%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <rect x="2" y="2" width="${Math.max(1, width - 4)}" height="${Math.max(1, height - 4)}"
          fill="none" stroke="${c}" stroke-width="2" filter="url(#glow)" />
        <rect x="8" y="8" width="${Math.max(1, width - 16)}" height="${Math.max(1, height - 16)}"
          fill="none" stroke="${c}" stroke-width="1" stroke-opacity="0.55" />
      `;
      break;
    }
    case 'corner-brackets': {
      const len = Math.max(14, Math.min(34, Math.round(Math.min(width, height) * 0.22)));
      const p = 3;
      const r = width - p;
      const b = height - p;
      body = `
        <g fill="none" stroke="${c}" stroke-width="3" stroke-linecap="square">
          <path d="M${p} ${p + len} V${p} H${p + len}" />
          <path d="M${r - len} ${p} H${r} V${p + len}" />
          <path d="M${p} ${b - len} V${b} H${p + len}" />
          <path d="M${r - len} ${b} H${r} V${b - len}" />
        </g>
        <rect x="1" y="1" width="${Math.max(1, width - 2)}" height="${Math.max(1, height - 2)}"
          fill="none" stroke="${c}" stroke-width="1" stroke-opacity="0.2" />
      `;
      break;
    }
    case 'vignette-bottom': {
      body = `
        <defs>
          <linearGradient id="vb" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#000000" stop-opacity="0.35" />
            <stop offset="22%" stop-color="#000000" stop-opacity="0" />
            <stop offset="68%" stop-color="#000000" stop-opacity="0" />
            <stop offset="100%" stop-color="#000000" stop-opacity="0.82" />
          </linearGradient>
        </defs>
        <rect width="${width}" height="${height}" fill="url(#vb)" />
        <rect x="1" y="1" width="${Math.max(1, width - 2)}" height="${Math.max(1, height - 2)}"
          fill="none" stroke="${c}" stroke-width="1.5" stroke-opacity="0.4" />
      `;
      break;
    }
    case 'scanlines': {
      body = `
        <defs>
          <pattern id="sl" width="4" height="4" patternUnits="userSpaceOnUse">
            <rect width="4" height="1" fill="#000000" fill-opacity="0.34" />
          </pattern>
        </defs>
        <rect width="${width}" height="${height}" fill="url(#sl)" />
        <rect x="1" y="1" width="${Math.max(1, width - 2)}" height="${Math.max(1, height - 2)}"
          fill="none" stroke="${c}" stroke-width="1" stroke-opacity="0.35" />
      `;
      break;
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
