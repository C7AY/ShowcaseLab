import rawBackgrounds from './backgrounds.json';

export type BackgroundMediaType = 'static' | 'animated';

export interface SteamBackgroundItem {
  id: string;
  name: string;
  game: string;
  type: BackgroundMediaType;
  /** High-resolution static JPG/PNG poster URL directly from Steam CDN (CORS *) */
  previewUrl: string;
  /** Full asset URL: .webm/.mp4 for animated backgrounds, static JPG/PNG otherwise */
  fullUrl: string;
  /** Direct Steam CDN video URL when type === 'animated' */
  videoUrl?: string;
  /** Steam Points Shop URL pointing directly to Profile Backgrounds (/cluster/5) */
  pointsShopUrl: string;
  /** Steam Community Market search URL for this background */
  marketUrl: string;
  /** True when the item is a non-Points-Shop-exclusive game background that may be traded on Market */
  marketable?: boolean;
  pricePoints: number;
  dominantColor: string;
  tags: string[];
  /** Always points to a static Steam CDN image URL so <img> previews never break */
  imageUrl: string;
}

interface RawBgEntry {
  id: string;
  name: string;
  game: string;
  type?: string;
  previewUrl: string;
  fullUrl: string;
  videoUrl?: string;
  pointsShopUrl: string;
  marketUrl: string;
  marketable?: boolean;
  pricePoints?: number;
  dominantColor?: string;
  tags?: string[];
}

export const STEAM_BACKGROUNDS: SteamBackgroundItem[] = (
  rawBackgrounds as RawBgEntry[]
)
  .filter((item) => Boolean(item.previewUrl && item.fullUrl))
  .map((item) => {
    const isAnimated = item.type === 'animated' || Boolean(item.videoUrl);
    const staticPoster = item.previewUrl;
    const videoUrl =
      item.videoUrl || (/\.(webm|mp4|mov)(\?|#|$)/i.test(item.fullUrl) ? item.fullUrl : undefined);
    const normalizedPointsUrl = item.pointsShopUrl.replace(/\/cluster\/3\b/i, '/cluster/5');

    return {
      id: item.id,
      name: item.name,
      game: item.game,
      type: isAnimated ? 'animated' : 'static',
      previewUrl: staticPoster,
      fullUrl: isAnimated ? videoUrl || item.fullUrl : staticPoster,
      videoUrl,
      pointsShopUrl: normalizedPointsUrl,
      marketUrl: item.marketUrl,
      marketable: typeof item.marketable === 'boolean' ? item.marketable : !isAnimated,
      pricePoints: typeof item.pricePoints === 'number' ? item.pricePoints : isAnimated ? 2000 : 500,
      dominantColor: item.dominantColor ?? '#1b2838',
      tags: item.tags ?? [],
      imageUrl: staticPoster,
    };
  });
