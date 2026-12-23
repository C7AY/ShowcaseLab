/**
 * Standalone Node.js script to fetch popular Steam Profile Backgrounds (item class 3)
 * from the public Steam Points Shop API (ILoyaltyRewardsService/QueryRewardItems/v1)
 * and write them into src/data/backgrounds.json.
 *
 * Usage:
 *   node scripts/fetch-backgrounds.js
 *   node scripts/fetch-backgrounds.js --count=30 --lang=russian
 *   node scripts/fetch-backgrounds.js --dry-run
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = path.resolve(__dirname, '../src/data/backgrounds.json');
const STEAM_CDN = 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items';

function parseArgs(argv) {
  const args = { count: 40, lang: 'russian', dryRun: false };
  for (const raw of argv) {
    if (raw === '--dry-run') args.dryRun = true;
    if (raw.startsWith('--count=')) {
      const n = Number(raw.slice('--count='.length));
      if (Number.isFinite(n) && n > 0 && n <= 200) args.count = Math.floor(n);
    }
    if (raw.startsWith('--lang=')) {
      args.lang = raw.slice('--lang='.length).trim() || 'russian';
    }
  }
  return args;
}

function buildAssetUrl(appid, filename) {
  if (!appid || !filename) return '';
  if (/^https?:\/\//i.test(filename)) return filename;
  return `${STEAM_CDN}/${appid}/${filename}`;
}

function normalizeRewardItem(item) {
  const appid = item.appid ?? 0;
  const community = item.community_item_data ?? {};
  const name =
    community.item_title ||
    community.item_name ||
    `Profile Background #${item.defid ?? appid}`;

  const staticImg = buildAssetUrl(appid, community.item_image_large || community.item_image_small);
  const animatedWebm = buildAssetUrl(appid, community.item_movie_webm);
  const animatedMp4 = buildAssetUrl(appid, community.item_movie_mp4);
  const isAnimated = Boolean(animatedWebm || animatedMp4 || item.community_item_class === 15);

  const fullUrl = isAnimated ? animatedWebm || animatedMp4 || staticImg : staticImg;
  const previewUrl = staticImg || fullUrl;
  const slug = `${appid}-${item.defid ?? name}`
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const encodedQuery = encodeURIComponent(name);

  return {
    id: slug,
    name,
    game: appid ? `Steam App ${appid}` : 'Steam Points Shop',
    type: isAnimated ? 'animated' : 'static',
    previewUrl,
    fullUrl,
    pointsShopUrl: appid
      ? `https://store.steampowered.com/points/shop/app/${appid}/cluster/3`
      : 'https://store.steampowered.com/points/shop/c/backgrounds',
    marketUrl: `https://steamcommunity.com/market/search?category_753_item_class%5B%5D=tag_item_class_3&q=${encodedQuery}`,
    pricePoints: Number(item.point_cost ?? 500),
    dominantColor: '#1b2838',
    tags: [isAnimated ? 'анимированный' : 'статичный', `app:${appid}`],
  };
}

async function main() {
  const { count, lang, dryRun } = parseArgs(process.argv.slice(2));
  const params = new URLSearchParams({
    count: String(count),
    language: lang,
  });
  // Class 3 = Profile Background (static), 15 = Animated Profile Background
  params.append('community_item_classes[]', '3');

  const endpoint = `https://api.steampowered.com/ILoyaltyRewardsService/QueryRewardItems/v1/?${params.toString()}`;
  console.log(`Fetching Steam Points Shop backgrounds: ${endpoint}`);

  const response = await fetch(endpoint, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'SteamCraft-Background-Fetcher/1.0',
    },
  });

  if (!response.ok) {
    throw new Error(`Steam API returned HTTP ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  const definitions = data?.response?.definitions ?? [];

  if (!Array.isArray(definitions) || definitions.length === 0) {
    throw new Error('Steam API returned an empty definitions list.');
  }

  const mapped = definitions
    .map(normalizeRewardItem)
    .filter((item) => item.previewUrl && item.fullUrl);

  console.log(`Parsed ${mapped.length} profile backgrounds.`);

  if (dryRun) {
    console.log(JSON.stringify(mapped.slice(0, 3), null, 2));
    return;
  }

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, `${JSON.stringify(mapped, null, 2)}\n`, 'utf8');
  console.log(`Saved ${mapped.length} backgrounds to ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error('Failed to fetch Steam backgrounds:', err.message);
  process.exitCode = 1;
});
