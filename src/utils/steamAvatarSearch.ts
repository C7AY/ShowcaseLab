export interface SteamAvatarChoice {
  id: string;
  name: string;
  appid: number;
  defid: number;
  gifUrl: string;
  staticUrl: string;
  pricePoints: number;
  pointsShopUrl: string;
  game?: string;
}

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
    animated?: boolean;
  };
}

function buildAssetUrl(appid: number, filename?: string): string {
  if (!appid || !filename) return '';
  if (/^https?:\/\//i.test(filename)) return filename;
  return `${STEAM_CDN}/${appid}/${filename}`;
}

function mapAvatarItem(item: RawRewardItem): SteamAvatarChoice | null {
  // Official Steam Points Shop Animated Avatars use community_item_class === 15.
  if (item.community_item_class !== 15) return null;

  const appid = item.appid ?? 0;
  const defid = item.defid ?? 0;
  const community = item.community_item_data ?? {};
  const name =
    community.item_title ||
    community.item_name ||
    `Avatar #${defid || appid}`;

  const gifUrl = buildAssetUrl(appid, community.item_image_small || community.item_image_large);
  const staticUrl = buildAssetUrl(appid, community.item_image_large || community.item_image_small);
  if (!gifUrl) return null;

  const game = KNOWN_GAMES[appid] || (appid ? `Steam App ${appid}` : 'Steam Points Shop');
  const pointsShopUrl =
    appid && defid
      ? `https://store.steampowered.com/points/shop/app/${appid}/reward/${defid}`
      : 'https://store.steampowered.com/points/shop/c/avatar';

  return {
    id: `steam-avatar-${appid}-${defid || name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    appid,
    defid,
    gifUrl,
    staticUrl: staticUrl || gifUrl,
    pricePoints: Number(item.point_cost ?? 3000),
    pointsShopUrl,
    game,
  };
}

function parseSteamAvatarQuery(raw: string): { appId?: string; searchTerm?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return {};

  const pointsMatch = trimmed.match(/steampowered\.com\/points\/shop\/app\/(\d+)/i);
  if (pointsMatch) return { appId: pointsMatch[1] };

  const storeMatch = trimmed.match(/steampowered\.com\/app\/(\d+)/i);
  if (storeMatch) return { appId: storeMatch[1] };

  if (/^\d{3,8}$/.test(trimmed)) return { appId: trimmed };

  return { searchTerm: trimmed };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 6000): Promise<unknown> {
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
 * Searches official Steam Points Shop animated avatars (community_item_class === 15).
 */
export async function searchSteamAvatarsLive(
  query: string,
  opts: {
    count?: number;
    cursor?: string;
  } = {}
): Promise<{
  items: SteamAvatarChoice[];
  nextCursor?: string;
  totalCount?: number;
  error?: string;
}> {
  const parsed = parseSteamAvatarQuery(query);
  const count = Math.min(100, Math.max(12, opts.count ?? 24));

  const params = new URLSearchParams({
    count: String(count),
    language: 'english',
  });
  params.set('community_item_classes[0]', '15');

  if (opts.cursor) {
    params.set('cursor', opts.cursor);
  }
  if (parsed.appId) {
    params.set('appids[0]', parsed.appId);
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
        response?: {
          definitions?: RawRewardItem[];
          next_cursor?: string;
          total_count?: number;
        };
      };
      const defs = data?.response?.definitions;
      if (Array.isArray(defs)) {
        const items = defs
          .map(mapAvatarItem)
          .filter((x): x is SteamAvatarChoice => x !== null);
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
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : 'CORS / Network error';
    }
  }

  return {
    items: [],
    error:
      lastErr ||
      'Не удалось загрузить каталог аватаров Steam. Попробуйте позже или откройте Магазин очков Steam.',
  };
}
