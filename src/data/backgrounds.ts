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
  pointsShopUrl: string;
  marketUrl: string;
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

    return {
      id: item.id,
      name: item.name,
      game: item.game,
      type: isAnimated ? 'animated' : 'static',
      previewUrl: staticPoster,
      fullUrl: isAnimated ? videoUrl || item.fullUrl : staticPoster,
      videoUrl,
      pointsShopUrl: item.pointsShopUrl,
      marketUrl: item.marketUrl,
      pricePoints: typeof item.pricePoints === 'number' ? item.pricePoints : isAnimated ? 2000 : 500,
      dominantColor: item.dominantColor ?? '#1b2838',
      tags: item.tags ?? [],
      imageUrl: staticPoster,
    };
  });
