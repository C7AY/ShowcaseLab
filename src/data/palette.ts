/**
 * 13 vibrant preset colors matching the 14-square color picker grid
 * (cell 1 is always <input type="color" /> eyedropper).
 */
export const PRESET_COLORS_13: Array<{ hex: string; name: string }> = [
  { hex: '#ffffff', name: 'Белый' },
  { hex: '#ef4444', name: 'Красный' },
  { hex: '#f97316', name: 'Оранжевый' },
  { hex: '#84cc16', name: 'Салатовый' },
  { hex: '#22c55e', name: 'Зелёный' },
  { hex: '#14b8a6', name: 'Бирюзовый' },
  { hex: '#ec4899', name: 'Розовый' },
  { hex: '#a855f7', name: 'Фиолетовый' },
  { hex: '#eab308', name: 'Жёлтый' },
  { hex: '#66c0f4', name: 'Голубой' },
  { hex: '#6366f1', name: 'Индиго' },
  { hex: '#f59e0b', name: 'Янтарный' },
  { hex: '#3b82f6', name: 'Синий' },
];

export type GlitchModeId =
  | 'off'
  | 'slice'
  | 'decay'
  | 'ghost'
  | 'jerk-drip'
  | 'melt'
  | 'impact'
  | 'glass-shift'
  | 'shards'
  | 'web'
  | 'rgb-shake'
  | 'soft-decay';

export type GlitchTarget = 'character' | 'text' | 'background' | 'all';

export const GLITCH_MODES: Array<{ id: GlitchModeId; label: string }> = [
  { id: 'off', label: 'Выкл' },
  { id: 'slice', label: 'Расслоение' },
  { id: 'decay', label: 'Распад' },
  { id: 'ghost', label: 'Призрак' },
  { id: 'jerk-drip', label: 'Рывки + стекание' },
  { id: 'melt', label: 'Таяние' },
  { id: 'impact', label: 'Удар' },
  { id: 'glass-shift', label: 'Стеклянный сдвиг' },
  { id: 'shards', label: 'Осколки' },
  { id: 'web', label: 'Паутина' },
  { id: 'rgb-shake', label: 'Дрожь RGB' },
  { id: 'soft-decay', label: 'Мягкий распад' },
];

/**
 * Extracts Steam appId from CDN item URLs (/items/{appId}/ or /app/{appId}/)
 * and returns a direct Points Shop link when found.
 */
export function extractSteamPointsShopUrl(url: string): {
  appId: string | null;
  pointsShopUrl: string | null;
} {
  if (!url) return { appId: null, pointsShopUrl: null };
  const itemsMatch = url.match(/\/items\/(\d+)\//i);
  const appMatch = url.match(/\/app\/(\d+)(?:\/|$|\?)/i);
  const appId = itemsMatch?.[1] ?? appMatch?.[1] ?? null;

  if (!appId) return { appId: null, pointsShopUrl: null };
  return {
    appId,
    pointsShopUrl: `https://store.steampowered.com/points/shop/app/${appId}/cluster/5`,
  };
}
