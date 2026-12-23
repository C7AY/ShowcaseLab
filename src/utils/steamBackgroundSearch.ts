import type { SteamBackgroundItem } from '../data/backgrounds';

const STEAM_CDN = 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items';

export interface LiveSteamBackgroundResult extends SteamBackgroundItem {
  videoUrl?: string;
  isLiveSteam?: boolean;
}

interface RawRewardItem {
  appid?: number;
  defid?: number;
  community_item_class?: number;
  point_cost?: string | number;
  community_item_data?: {
    item_title?: string;
    item_name?: string;
    item_image_large?: string;
    item_image_small?: string;
    item_movie_webm?: string;
    item_movie_mp4?: string;
  };
}

function buildAssetUrl(appid: number, filename?: string): string {
  if (!appid || !filename) return '';
  if (/^https?:\/\//i.test(filename)) return filename;
  return `${STEAM_CDN}/${appid}/${filename}`;
}

function mapRewardItem(item: RawRewardItem): LiveSteamBackgroundResult | null {
  const appid = item.appid ?? 0;
  const community = item.community_item_data ?? {};
  const name =
    community.item_title ||
    community.item_name ||
    `Background #${item.defid ?? appid}`;

  const staticImg = buildAssetUrl(
    appid,
    community.item_image_large || community.item_image_small
  );
  const webm = buildAssetUrl(appid, community.item_movie_webm);
  const mp4 = buildAssetUrl(appid, community.item_movie_mp4);
  const videoUrl = webm || mp4 || undefined;
  const isAnimated = Boolean(videoUrl || item.community_item_class === 15);

  const previewUrl = staticImg || videoUrl || '';
  const fullUrl = isAnimated ? videoUrl || staticImg : staticImg;
  if (!previewUrl || !fullUrl) return null;

  return {
    id: `steam-${appid}-${item.defid ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    game: appid ? `Steam App ${appid}` : 'Steam Points Shop',
    type: isAnimated ? 'animated' : 'static',
    previewUrl,
    fullUrl,
    imageUrl: staticImg || fullUrl,
    videoUrl,
    pointsShopUrl: appid
      ? `https://store.steampowered.com/points/shop/app/${appid}/cluster/3`
      : 'https://store.steampowered.com/points/shop/c/backgrounds',
    marketUrl: `https://steamcommunity.com/market/search?category_753_item_class%5B%5D=tag_item_class_3&q=${encodeURIComponent(name)}`,
    pricePoints: Number(item.point_cost ?? (isAnimated ? 2000 : 500)),
    dominantColor: '#1b2838',
    tags: [isAnimated ? 'анимированный' : 'статичный', `app:${appid}`],
    isLiveSteam: true,
  };
}

function parseSteamQueryUrl(raw: string): {
  directMedia?: { url: string; isVideo: boolean; name: string };
  appId?: string;
  searchTerm?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return {};

  // Direct CDN image/video link
  if (
    /^https?:\/\//i.test(trimmed) &&
    /\.(jpe?g|png|webp|gif|webm|mp4|mov)(\?|#|$)/i.test(trimmed)
  ) {
    const isVideo = /\.(webm|mp4|mov)(\?|#|$)/i.test(trimmed);
    const name = trimmed.split('/').pop()?.split('?')[0] || 'Фон из Steam';
    return { directMedia: { url: trimmed, isVideo, name } };
  }

  // Steam Points Shop URL (/points/shop/app/12345)
  const pointsMatch = trimmed.match(/steampowered\.com\/points\/shop\/app\/(\d+)/i);
  if (pointsMatch) {
    return { appId: pointsMatch[1] };
  }

  // Steam store app page (/app/12345)
  const storeMatch = trimmed.match(/steampowered\.com\/app\/(\d+)/i);
  if (storeMatch) {
    return { appId: storeMatch[1] };
  }

  // Steam Market listing (/market/listings/753/12345-ItemName)
  const marketMatch = trimmed.match(/market\/listings\/753\/(\d+)-([^?#]+)/i);
  if (marketMatch) {
    return {
      appId: marketMatch[1],
      searchTerm: decodeURIComponent(marketMatch[2]).replace(/_/g, ' '),
    };
  }

  // Plain numeric appId
  if (/^\d{3,8}$/.test(trimmed)) {
    return { appId: trimmed };
  }

  return { searchTerm: trimmed };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 5500): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Searches public Steam Points Shop Profile Backgrounds (class 3 & 15).
 * Attempts direct fetch first, then CORS-safe public proxies so it works on GitHub Pages.
 */
export async function searchSteamBackgroundsLive(
  query: string,
  opts: { filter?: 'all' | 'static' | 'animated'; count?: number } = {}
): Promise<{
  items: LiveSteamBackgroundResult[];
  directMedia?: { url: string; isVideo: boolean; name: string };
  error?: string;
}> {
  const parsed = parseSteamQueryUrl(query);
  if (parsed.directMedia) {
    return { items: [], directMedia: parsed.directMedia };
  }

  const params = new URLSearchParams({
    count: String(opts.count ?? 24),
    language: 'english',
  });
  // Class 3 = Profile backgrounds; Steam API returns both static & animated when queried
  if (opts.filter === 'animated') {
    params.append('community_item_classes[]', '15');
  } else if (opts.filter === 'static') {
    params.append('community_item_classes[]', '3');
  } else {
    params.append('community_item_classes[]', '3');
    params.append('community_item_classes[]', '15');
  }

  if (parsed.appId) {
    params.append('appids[0]', parsed.appId);
  } else if (parsed.searchTerm) {
    params.set('search_term', parsed.searchTerm);
  }

  const targetUrl = `https://api.steampowered.com/ILoyaltyRewardsService/QueryRewardItems/v1/?${params.toString()}`;
  const candidates = [
    targetUrl,
    `https://corsproxy.io/?url=${encodeURIComponent(targetUrl)}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
  ];

  let lastErr: string | undefined;
  for (const endpoint of candidates) {
    try {
      const data = (await fetchJsonWithTimeout(endpoint)) as {
        response?: { definitions?: RawRewardItem[] };
      };
      const defs = data?.response?.definitions;
      if (Array.isArray(defs)) {
        const items = defs
          .map(mapRewardItem)
          .filter((x): x is LiveSteamBackgroundResult => x !== null);
        return { items };
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : 'CORS / Network error';
    }
  }

  return {
    items: [],
    error:
      lastErr ||
      'Не удалось подключиться к API Steam (CORS/сеть). Вы можете вставить прямую ссылку на .jpg/.webm или загрузить файл.',
  };
}
