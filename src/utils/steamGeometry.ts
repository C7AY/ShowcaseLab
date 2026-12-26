import type {
  SecondaryShowcaseConfig,
  ShowcaseFamily,
  ShowcaseMode,
  SlotRect,
  WorkshopRows,
} from '../types/builder';

/** Exact Steam profile geometry relative to a 1920px wide background */
export const STEAM_GRID = {
  BG_WIDTH: 1920,
  SHOWCASE_X: 492,
  SHOWCASE_Y: 262,
  SHOWCASE_WIDTH: 630,
  ARTWORK_MAIN_W: 506,
  ARTWORK_SIDE_W: 100,
  ARTWORK_GAP: 8,
  TRIPLE_SIDE_W: 100,
  TRIPLE_MID_W: 414,
  TRIPLE_GAP: 8,
  WORKSHOP_COLS: 5,
  WORKSHOP_COL_W: 119,
  WORKSHOP_GAP: 6,
  AVATAR_X: 514,
  AVATAR_Y: 34,
  AVATAR_SIZE: 184,
  MIN_HEIGHT: 300,
  MAX_HEIGHT: 2400,
  DEFAULT_HEIGHT: 820,
} as const;

export const SHOWCASE_MODES: Array<{
  id: ShowcaseMode;
  label: string;
  shortSpec: string;
}> = [
  { id: 'featured', label: 'Избранная', shortSpec: 'Featured Artwork · 630 px' },
  { id: 'artwork', label: 'Иллюстрации', shortSpec: 'Artwork · 506 + 100 px' },
  { id: 'triple', label: 'Тройная', shortSpec: 'Artwork · 100 + 414 + 100' },
  { id: 'workshop', label: 'Мастерская', shortSpec: 'My Workshop · 5 × 119 px' },
  { id: 'adaptive', label: 'Адаптивная', shortSpec: 'Featured Artwork · авто' },
  { id: 'avatar', label: 'Аватар', shortSpec: 'Avatar · 184 × 184 px' },
];

export function computeBgDisplayHeight(
  naturalWidth: number,
  naturalHeight: number
): number {
  if (!naturalWidth || !naturalHeight) return 1080;
  return Math.round((naturalHeight / naturalWidth) * STEAM_GRID.BG_WIDTH);
}

export function clampShowcaseHeight(value: number): number {
  if (!Number.isFinite(value)) return STEAM_GRID.DEFAULT_HEIGHT;
  return Math.max(
    STEAM_GRID.MIN_HEIGHT,
    Math.min(STEAM_GRID.MAX_HEIGHT, Math.round(value))
  );
}

export function getShowcaseSlots(
  mode: ShowcaseMode,
  showcaseHeight: number,
  workshopRows: WorkshopRows
): SlotRect[] {
  const h = clampShowcaseHeight(showcaseHeight);

  switch (mode) {
    case 'featured':
      return [
        {
          id: 'featured-main',
          label: 'Избранная',
          filename: 'featured_artwork.png',
          x: STEAM_GRID.SHOWCASE_X,
          y: STEAM_GRID.SHOWCASE_Y,
          width: STEAM_GRID.SHOWCASE_WIDTH,
          height: h,
        },
      ];

    case 'artwork':
      return [
        {
          id: 'artwork-main',
          label: 'Основная',
          filename: 'artwork_main.png',
          x: STEAM_GRID.SHOWCASE_X,
          y: STEAM_GRID.SHOWCASE_Y,
          width: STEAM_GRID.ARTWORK_MAIN_W,
          height: h,
        },
        {
          id: 'artwork-side',
          label: 'Правая',
          filename: 'artwork_side.png',
          x:
            STEAM_GRID.SHOWCASE_X +
            STEAM_GRID.ARTWORK_MAIN_W +
            STEAM_GRID.ARTWORK_GAP,
          y: STEAM_GRID.SHOWCASE_Y,
          width: STEAM_GRID.ARTWORK_SIDE_W,
          height: h,
        },
      ];

    case 'triple':
      return [
        {
          id: 'triple-left',
          label: 'Левая',
          filename: 'triple_left.png',
          x: STEAM_GRID.SHOWCASE_X,
          y: STEAM_GRID.SHOWCASE_Y,
          width: STEAM_GRID.TRIPLE_SIDE_W,
          height: h,
        },
        {
          id: 'triple-center',
          label: 'Центр',
          filename: 'triple_center.png',
          x:
            STEAM_GRID.SHOWCASE_X +
            STEAM_GRID.TRIPLE_SIDE_W +
            STEAM_GRID.TRIPLE_GAP,
          y: STEAM_GRID.SHOWCASE_Y,
          width: STEAM_GRID.TRIPLE_MID_W,
          height: h,
        },
        {
          id: 'triple-right',
          label: 'Правая',
          filename: 'triple_right.png',
          x:
            STEAM_GRID.SHOWCASE_X +
            STEAM_GRID.TRIPLE_SIDE_W +
            STEAM_GRID.TRIPLE_GAP +
            STEAM_GRID.TRIPLE_MID_W +
            STEAM_GRID.TRIPLE_GAP,
          y: STEAM_GRID.SHOWCASE_Y,
          width: STEAM_GRID.TRIPLE_SIDE_W,
          height: h,
        },
      ];

    case 'workshop': {
      const slots: SlotRect[] = [];
      const rowHeight = Math.max(
        60,
        Math.floor(
          (h - (workshopRows - 1) * STEAM_GRID.WORKSHOP_GAP) / workshopRows
        )
      );

      for (let r = 0; r < workshopRows; r++) {
        for (let c = 0; c < STEAM_GRID.WORKSHOP_COLS; c++) {
          const x =
            STEAM_GRID.SHOWCASE_X +
            c * (STEAM_GRID.WORKSHOP_COL_W + STEAM_GRID.WORKSHOP_GAP);
          const y =
            STEAM_GRID.SHOWCASE_Y + r * (rowHeight + STEAM_GRID.WORKSHOP_GAP);
          const index = r * STEAM_GRID.WORKSHOP_COLS + c + 1;
          slots.push({
            id: `workshop-r${r + 1}-c${c + 1}`,
            label: workshopRows === 1 ? `Слот ${c + 1}` : `Р${r + 1}·${c + 1}`,
            filename:
              workshopRows === 1
                ? `workshop_${c + 1}.png`
                : `workshop_r${r + 1}_c${c + 1}_${index}.png`,
            x,
            y,
            width: STEAM_GRID.WORKSHOP_COL_W,
            height: rowHeight,
          });
        }
      }
      return slots;
    }

    case 'adaptive':
      return [
        {
          id: 'adaptive-main',
          label: 'Адаптивная',
          filename: 'adaptive_showcase.png',
          x: STEAM_GRID.SHOWCASE_X,
          y: STEAM_GRID.SHOWCASE_Y,
          width: STEAM_GRID.SHOWCASE_WIDTH,
          height: h,
        },
      ];

    case 'avatar':
      return [
        {
          id: 'avatar-main',
          label: 'Аватар',
          filename: 'avatar.png',
          x: STEAM_GRID.AVATAR_X,
          y: STEAM_GRID.AVATAR_Y,
          width: STEAM_GRID.AVATAR_SIZE,
          height: STEAM_GRID.AVATAR_SIZE,
        },
      ];
  }
}

export function getShowcaseBounds(slots: SlotRect[]) {
  if (slots.length === 0) {
    return {
      x: STEAM_GRID.SHOWCASE_X,
      y: STEAM_GRID.SHOWCASE_Y,
      width: STEAM_GRID.SHOWCASE_WIDTH,
      height: STEAM_GRID.DEFAULT_HEIGHT,
    };
  }
  const minX = Math.min(...slots.map((s) => s.x));
  const minY = Math.min(...slots.map((s) => s.y));
  const maxX = Math.max(...slots.map((s) => s.x + s.width));
  const maxY = Math.max(...slots.map((s) => s.y + s.height));
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Generates slots for an optional second stacked Steam showcase directly beneath the primary showcase,
 * keeping exact pixel alignment with the same 1920px Steam background.
 */
export function getSecondaryShowcaseSlots(
  primarySlots: SlotRect[],
  secondary?: SecondaryShowcaseConfig
): SlotRect[] {
  if (!secondary?.enabled || primarySlots.length === 0) return [];
  const primaryBottom = Math.max(...primarySlots.map((s) => s.y + s.height));
  const gap = Math.max(20, Math.min(240, Math.round(secondary.gapY)));
  const clampedH = Math.max(120, Math.min(1000, Math.round(secondary.height)));
  const baseSlots = getShowcaseSlots(secondary.mode, clampedH, secondary.workshopRows);
  const baseTop = Math.min(...baseSlots.map((s) => s.y));
  const targetTop = primaryBottom + gap;
  const shiftY = targetTop - baseTop;

  return baseSlots.map((slot) => ({
    ...slot,
    id: `sec-${slot.id}`,
    label: `2 · ${slot.label}`,
    filename: `secondary_${slot.filename}`,
    y: slot.y + shiftY,
  }));
}

export const SHOWCASE_LIMITS = {
  TOTAL: 6,
  PER_FAMILY: 2,
} as const;

export const SHOWCASE_FAMILY_LABELS: Record<ShowcaseFamily, string> = {
  featured: 'Избранные иллюстрации',
  artwork: 'Витрина иллюстраций',
  workshop: 'Моя мастерская',
};

export function getShowcaseFamily(mode: ShowcaseMode): ShowcaseFamily {
  if (mode === 'featured' || mode === 'adaptive') return 'featured';
  if (mode === 'workshop') return 'workshop';
  return 'artwork';
}

export function getDefaultShowcaseTitle(mode: ShowcaseMode): string {
  switch (mode) {
    case 'featured':
    case 'adaptive':
      return 'Избранная иллюстрация';
    case 'workshop':
      return 'Моя мастерская';
    case 'triple':
      return 'Тройная витрина иллюстраций';
    default:
      return 'Витрина иллюстраций';
  }
}

export interface StackableShowcaseInput {
  id: string;
  mode: Exclude<ShowcaseMode, 'avatar'>;
  height: number;
  gapY: number;
  workshopRows: WorkshopRows;
}

/**
 * Computes exact stacked 1920px Steam slot coordinates for up to 6 ordered showcases.
 * Reordering the input array immediately swaps showcase positions cleanly.
 */
export function getStackedShowcaseSlots(
  showcases: StackableShowcaseInput[]
): Map<string, SlotRect[]> {
  const result = new Map<string, SlotRect[]>();
  let cursorY: number = STEAM_GRID.SHOWCASE_Y;

  showcases.forEach((sc, idx) => {
    const gap = idx === 0 ? 0 : Math.max(20, Math.min(240, Math.round(sc.gapY || 92)));
    const targetTop = idx === 0 ? STEAM_GRID.SHOWCASE_Y : cursorY + gap;
    const clampedH = Math.max(120, Math.min(STEAM_GRID.MAX_HEIGHT, Math.round(sc.height || 500)));
    const baseSlots = getShowcaseSlots(sc.mode, clampedH, sc.workshopRows);
    const baseTop = baseSlots.length > 0 ? Math.min(...baseSlots.map((s) => s.y)) : STEAM_GRID.SHOWCASE_Y;
    const shiftY = targetTop - baseTop;
    const prefix = idx === 0 ? '' : `sc${idx + 1}_`;

    const positioned = baseSlots.map((slot) => ({
      ...slot,
      id: `${sc.id}-${slot.id}`,
      label: showcases.length > 1 ? `${idx + 1} · ${slot.label}` : slot.label,
      filename: `${prefix}${slot.filename}`,
      y: slot.y + shiftY,
    }));

    result.set(sc.id, positioned);
    if (positioned.length > 0) {
      cursorY = Math.max(...positioned.map((s) => s.y + s.height));
    }
  });

  return result;
}

