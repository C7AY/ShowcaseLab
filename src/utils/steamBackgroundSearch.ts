import type { SteamBackgroundItem } from '../data/backgrounds';

const STEAM_CDN = 'https://shared.akamai.steamstatic.com/community_assets/images/items';

const KNOWN_GAMES: Record<number, string> = {
  570: 'Dota 2',
  730: 'Counter-Strike 2',
  1091500: 'Cyberpunk 2077',
  1245620: 'ELDEN RING',
  1263950: 'Steam Points Shop',
  2861690: 'Steam Summer Sale 2024',
  1600530: 'Steam Points Shop',
  1145360: 'Hades',
  105600: 'Terraria',
  367520: 'Hollow Knight',
  413150: 'Stardew Valley',
  292030: 'The Witcher 3',
  1086940: "Baldur's Gate 3",
};

export interface LiveSteamBackgroundResult extends SteamBackgroundItem {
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
    animated?: boolean;
  };
}

function buildAssetUrl(appid: number, filename?: string): string {
  if (!appid || !filename) return '';
  if (/^https?:\/\//i.test(filename)) return filename;
  return `${STEAM_CDN}/${appid}/${filename}`;
}

function mapRewardItem(item: RawRewardItem): LiveSteamBackgroundResult | null {
  // Strictly enforce full Profile Backgrounds only (community_item_class === 3).
  // Class 15 are Mini Profile Backgrounds; animated full backgrounds are class 3 with animated=true.
  if (item.community_item_class !== 3) return null;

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
  const isAnimated = Boolean(videoUrl || community.animated);

  const previewUrl = staticImg || videoUrl || '';
  const fullUrl = isAnimated ? videoUrl || staticImg : staticImg;
  if (!previewUrl || !fullUrl) return null;

  const gameName = KNOWN_GAMES[appid] || (appid ? `Steam App ${appid}` : 'Steam Points Shop');

  return {
    id: `steam-${appid}-${item.defid ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    game: gameName,
    type: isAnimated ? 'animated' : 'static',
    previewUrl,
    fullUrl,
    imageUrl: staticImg || fullUrl,
    videoUrl,
    pointsShopUrl:
      appid && item.defid
        ? `https://store.steampowered.com/points/shop/app/${appid}/reward/${item.defid}`
        : appid
        ? `https://store.steampowered.com/points/shop/app/${appid}/cluster/5`
        : 'https://store.steampowered.com/points/shop/c/backgrounds',
    marketUrl: `https://steamcommunity.com/market/search?${new URLSearchParams({
      appid: '753',
      q: name,
    }).toString()}`,
    marketable: !isAnimated && appid !== 1263950 && appid !== 1600530,
    pricePoints: Number(item.point_cost ?? (isAnimated ? 2000 : 500)),
    dominantColor: '#1b2838',
    tags: [isAnimated ? 'анимированный' : 'статичный', gameName.toLowerCase(), `app:${appid}`],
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

  // Direct Steam CDN image/video link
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

const searchResultCache = new Map<
  string,
  {
    ts: number;
    data: {
      items: LiveSteamBackgroundResult[];
      nextCursor?: string;
      totalCount?: number;
    };
  }
>();
const CACHE_TTL_MS = 5 * 60 * 1000;
let lastWorkingProxyPrefix: string | null = null;

async function fetchJsonWithSignal(url: string, parentSignal?: AbortSignal, timeoutMs = 4000): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    window.clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

/**
 * Searches public Steam Points Shop Profile Backgrounds (community_item_class === 3).
 * Uses indexed query param community_item_classes[0]=3 and CORS-enabled shared.akamai.steamstatic.com.
 */
export async function searchSteamBackgroundsLive(
  query: string,
  opts: {
    filter?: 'all' | 'static' | 'animated';
    count?: number;
    cursor?: string;
  } = {}
): Promise<{
  items: LiveSteamBackgroundResult[];
  nextCursor?: string;
  totalCount?: number;
  directMedia?: { url: string; isVideo: boolean; name: string };
  error?: string;
}> {
  const parsed = parseSteamQueryUrl(query);
  if (parsed.directMedia) {
    return { items: [], directMedia: parsed.directMedia };
  }

  const requestedCount = opts.count ?? 30;
  const fetchCount =
    opts.filter === 'animated' || opts.filter === 'static'
      ? Math.max(50, Math.min(100, requestedCount * 2))
      : Math.min(100, requestedCount);

  const params = new URLSearchParams({
    count: String(fetchCount),
    language: 'english',
  });
  // MUST use indexed notation so Steam enforces the Profile Background class filter
  params.set('community_item_classes[0]', '3');

  if (opts.cursor) {
    params.set('cursor', opts.cursor);
  }
  if (parsed.appId) {
    params.set('appids[0]', parsed.appId);
  } else if (parsed.searchTerm) {
    params.set('search_term', parsed.searchTerm);
  }

  const cacheKey = `${parsed.appId ?? ''}|${parsed.searchTerm ?? ''}|${opts.filter ?? 'all'}|${opts.cursor ?? ''}|${fetchCount}`;
  const cached = searchResultCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const apiParams = new URLSearchParams({
    community_item_class: '3',
    count: String(fetchCount),
  });
  if (opts.cursor) apiParams.set('cursor', opts.cursor);
  if (parsed.appId) apiParams.set('appid', parsed.appId);
  else if (parsed.searchTerm) apiParams.set('search_term', parsed.searchTerm);

  const localProxyUrl = `/api/steam/rewards?${apiParams.toString()}`;
  const targetUrl = `https://api.steampowered.com/ILoyaltyRewardsService/QueryRewardItems/v1/?${params.toString()}`;
  const fallbackCandidates = [
    { prefix: 'direct', url: targetUrl },
    { prefix: 'corsproxy', url: `https://corsproxy.io/?url=${encodeURIComponent(targetUrl)}` },
    { prefix: 'allorigins', url: `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}` },
  ];

  const orderedFallbacks = lastWorkingProxyPrefix && lastWorkingProxyPrefix !== 'server'
    ? [
        ...fallbackCandidates.filter((c) => c.prefix === lastWorkingProxyPrefix),
        ...fallbackCandidates.filter((c) => c.prefix !== lastWorkingProxyPrefix),
      ]
    : fallbackCandidates;

  const parsePayload = (rawData: unknown) => {
    const data = rawData as {
      response?: {
        definitions?: RawRewardItem[];
        next_cursor?: string;
        total_count?: number;
      };
    };
    const defs = data?.response?.definitions;
    if (!Array.isArray(defs)) {
      throw new Error('Invalid Steam response');
    }
    let items = defs
      .map(mapRewardItem)
      .filter((x): x is LiveSteamBackgroundResult => x !== null);

    if (opts.filter === 'animated') {
      items = items.filter((item) => item.type === 'animated');
    } else if (opts.filter === 'static') {
      items = items.filter((item) => item.type === 'static');
    }

    const nextCursor =
      data.response?.next_cursor &&
      data.response.next_cursor !== opts.cursor &&
      defs.length > 0
        ? data.response.next_cursor
        : undefined;

    return {
      items,
      nextCursor,
      totalCount:
        typeof data.response?.total_count === 'number'
          ? data.response.total_count
          : undefined,
    };
  };

  // 1. Primary path: local Express proxy (no CORS blocks, <1s response from Steam)
  try {
    const json = await fetchJsonWithSignal(localProxyUrl, undefined, 7000);
    const parsedRes = parsePayload(json);
    lastWorkingProxyPrefix = 'server';
    searchResultCache.set(cacheKey, { ts: Date.now(), data: parsedRes });
    return parsedRes;
  } catch {
    // Fall through to browser-side fallbacks when hosted purely statically (e.g. GitHub Pages)
  }

  // 2. Fallback: race public endpoints in parallel with short timeout
  const raceController = new AbortController();
  try {
    const winner = await Promise.any(
      orderedFallbacks.map(async (candidate) => {
        const json = await fetchJsonWithSignal(candidate.url, raceController.signal, 3500);
        const parsedRes = parsePayload(json);
        return { prefix: candidate.prefix, result: parsedRes };
      })
    );
    raceController.abort();
    lastWorkingProxyPrefix = winner.prefix;
    searchResultCache.set(cacheKey, { ts: Date.now(), data: winner.result });
    return winner.result;
  } catch (err) {
    raceController.abort();
    const lastErr = err instanceof AggregateError
      ? 'Серверы Steam не ответили вовремя.'
      : err instanceof Error
      ? err.message
      : 'CORS / Network error';
    return {
      items: [],
      error: `${lastErr} Вы можете вставить прямую ссылку на фон Steam (.jpg/.webm) или загрузить файл.`,
    };
  }
}
