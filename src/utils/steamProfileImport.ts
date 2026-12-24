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
  avatar: { url: string; isAnimated: boolean } | null;
  avatarFrame: { url: string; isAnimated: boolean } | null;
  background: {
    url: string;
    previewUrl: string;
    isVideo: boolean;
    appId?: string;
    name: string;
  } | null;
  showcases: ExtractedShowcase[];
}

export function buildSteamMediaProxyUrl(url: string): string {
  return `/api/steam/media?url=${encodeURIComponent(url)}`;
}

export async function extractSteamProfile(
  profileUrl: string
): Promise<{ data?: ExtractedSteamProfile; error?: string }> {
  const trimmed = profileUrl.trim();
  if (!trimmed) {
    return { error: 'Вставьте ссылку на профиль Steam.' };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 14000);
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
