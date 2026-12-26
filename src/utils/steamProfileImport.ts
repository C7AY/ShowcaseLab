import type { WorkshopRows } from '../types/builder';

export interface ExtractedShowcaseItem {
  id: string;
  label: string;
  url: string;
  previewUrl: string;
  slotIndex: number;
}

export interface ExtractedShowcase {
  id: string;
  title: string;
  mode: 'featured' | 'artwork' | 'workshop';
  workshopRows: WorkshopRows;
  items: ExtractedShowcaseItem[];
}

export interface ExtractedSteamProfile {
  profileUrl: string;
  personaName: string;
  level: number | null;
  summary: string | null;
  badge: { name: string; iconUrl: string; xp?: string } | null;
  isPrivate: boolean;
  avatar: {
    url: string;
    isAnimated: boolean;
    appid?: number;
    defid?: number;
    name?: string;
    game?: string;
    pointsShopUrl?: string;
  } | null;
  avatarFrame: {
    url: string;
    isAnimated: boolean;
    appid?: number;
    defid?: number;
    name?: string;
    game?: string;
    pointsShopUrl?: string;
  } | null;
  background: {
    url: string;
    previewUrl: string;
    isVideo: boolean;
    appId?: string;
    appid?: number;
    defid?: number;
    name: string;
    game?: string;
    pointsShopUrl?: string;
  } | null;
  showcases: ExtractedShowcase[];
}

export interface SteamRewardLookupResult {
  appid: number | null;
  item: {
    appid: number;
    defid: number;
    name: string;
    game: string;
    pointCost: number;
    itemClass: number;
    pointsShopUrl: string;
  } | null;
}

export function buildSteamMediaProxyUrl(url: string): string {
  return `/api/steam/media?url=${encodeURIComponent(url)}`;
}

/**
 * Unwraps `/api/steam/media?url=...` proxy URLs back to the direct Steam CDN URL.
 */
export function unwrapSteamMediaUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/steam/media?')) {
    try {
      const parsed = new URL(trimmed, 'https://local.invalid');
      const inner = parsed.searchParams.get('url');
      if (inner) return inner.trim();
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

export async function lookupSteamRewardByMediaUrl(
  rawUrl: string,
  type: 'background' | 'frame' | 'avatar'
): Promise<SteamRewardLookupResult> {
  const directUrl = unwrapSteamMediaUrl(rawUrl);
  if (!directUrl || !/\/images\/items\/\d+\//i.test(directUrl)) {
    return { appid: null, item: null };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `/api/steam/reward-lookup?type=${encodeURIComponent(type)}&url=${encodeURIComponent(directUrl)}`,
      { signal: controller.signal }
    );
    if (!res.ok) return { appid: null, item: null };
    const json = (await res.json()) as SteamRewardLookupResult;
    return {
      appid: typeof json.appid === 'number' ? json.appid : null,
      item: json.item ?? null,
    };
  } catch {
    return { appid: null, item: null };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function extractSteamProfile(
  profileUrl: string
): Promise<{ data?: ExtractedSteamProfile; error?: string }> {
  const trimmed = profileUrl.trim();
  if (!trimmed) {
    return { error: 'Вставьте ссылку на профиль Steam.' };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 16000);
  try {
    const res = await fetch(
      `/api/steam/profile?url=${encodeURIComponent(trimmed)}`,
      { signal: controller.signal }
    );
    const json = (await res.json()) as Partial<ExtractedSteamProfile> & {
      error?: string;
    };
    if (!res.ok) {
      return {
        error: json.error || 'Не удалось извлечь данные профиля Steam.',
      };
    }
    return { data: json as ExtractedSteamProfile };
  } catch {
    return {
      error: 'Ошибка сети при обращении к серверу Steam. Попробуйте позже.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchSteamMediaAsBlob(
  url: string
): Promise<{ blob: Blob; mimeType: string; isAnimatedGif: boolean } | null> {
  const proxyUrl = buildSteamMediaProxyUrl(url);
  try {
    const res = await fetch(proxyUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    const header = new Uint8Array(await blob.slice(0, 6).arrayBuffer());
    const sig = String.fromCharCode(...header);
    const isGifSig = sig === 'GIF87a' || sig === 'GIF89a';
    const isAnimatedGif = isGifSig || /image\/gif/i.test(blob.type);
    const mimeType = isAnimatedGif ? 'image/gif' : blob.type || 'image/png';
    return { blob, mimeType, isAnimatedGif };
  } catch {
    return null;
  }
}
