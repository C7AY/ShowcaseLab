import bgAmberDesert from '../assets/images/bg_amber_desert_1797988209554.jpg';
import bgDeepOrbit from '../assets/images/bg_deep_orbit_1797988207332.jpg';
import bgEmeraldCavern from '../assets/images/bg_emerald_cavern_1797988208236.jpg';
import bgMidnightForest from '../assets/images/bg_midnight_forest_1797988206960.jpg';
import bgObsidianCitadel from '../assets/images/bg_obsidian_citadel_1797988206887.jpg';
import rawBackgrounds from './backgrounds.json';

export type BackgroundMediaType = 'static' | 'animated';

export interface SteamBackgroundItem {
  id: string;
  name: string;
  game: string;
  type: BackgroundMediaType;
  previewUrl: string;
  fullUrl: string;
  pointsShopUrl: string;
  marketUrl: string;
  pricePoints: number;
  dominantColor: string;
  tags: string[];
  /** Guaranteed bundled local image URL so GitHub Pages never shows broken images */
  imageUrl: string;
}

const ASSET_MAP: Record<string, string> = {
  'deep-orbit': bgDeepOrbit,
  'midnight-forest': bgMidnightForest,
  'obsidian-citadel': bgObsidianCitadel,
  'emerald-cavern': bgEmeraldCavern,
  'amber-desert': bgAmberDesert,
};

interface RawBgEntry {
  id: string;
  name: string;
  game: string;
  type?: string;
  assetKey?: string;
  previewUrl: string;
  fullUrl: string;
  pointsShopUrl: string;
  marketUrl: string;
  pricePoints?: number;
  dominantColor?: string;
  tags?: string[];
}

export const STEAM_BACKGROUNDS: SteamBackgroundItem[] = (
  rawBackgrounds as RawBgEntry[]
).map((item) => {
  const localAsset = item.assetKey ? ASSET_MAP[item.assetKey] : undefined;
  const isRemoteFull = /^https?:\/\//i.test(item.fullUrl);
  const resolved = localAsset ?? (isRemoteFull ? item.fullUrl : bgDeepOrbit);

  return {
    id: item.id,
    name: item.name,
    game: item.game,
    type: item.type === 'animated' ? 'animated' : 'static',
    previewUrl: item.previewUrl,
    fullUrl: item.fullUrl,
    pointsShopUrl: item.pointsShopUrl,
    marketUrl: item.marketUrl,
    pricePoints: typeof item.pricePoints === 'number' ? item.pricePoints : 500,
    dominantColor: item.dominantColor ?? '#1b2838',
    tags: item.tags ?? [],
    imageUrl: resolved,
  };
});
