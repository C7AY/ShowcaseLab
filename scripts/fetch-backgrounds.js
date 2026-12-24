/**
 * Standalone Node.js script to fetch real Steam Profile Backgrounds (item class 3)
 * from the public Steam Points Shop API (ILoyaltyRewardsService/QueryRewardItems/v1)
 * using the official shared.akamai.steamstatic.com CDN (CORS *) and write them
 * into src/data/backgrounds.json.
 *
 * Usage:
 *   node scripts/fetch-backgrounds.js
 *   node scripts/fetch-backgrounds.js --appids=1091500,1245620,1263950,570,730 --lang=english
 *   node scripts/fetch-backgrounds.js --count=30 --dry-run
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = path.resolve(__dirname, '../src/data/backgrounds.json');
const STEAM_CDN = 'https://shared.akamai.steamstatic.com/community_assets/images/items';

const KNOWN_GAMES = {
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

const DEFAULT_CURATED_APPIDS = [
  1263950, // Steam Points Shop (animated)
  1091500, // Cyberpunk 2077 (animated + static)
  1245620, // Elden Ring (static)
  570,     // Dota 2 (animated + static)
  730,     // Counter-Strike 2 (static)
  2861690, // Summer Sale 2024 (static)
];

function parseArgs(argv) {
  const args = {
    count: 36,
    lang: 'english',
    dryRun: false,
    appids: DEFAULT_CURATED_APPIDS,
  };
  for (const raw of argv) {
    if (raw === '--dry-run') args.dryRun = true;
    if (raw.startsWith('--count=')) {
      const n = Number(raw.slice('--count='.length));
      if (Number.isFinite(n) && n > 0 && n <= 200) args.count = Math.floor(n);
    }
    if (raw.startsWith('--lang=')) {
      args.lang = raw.slice('--lang='.length).trim() || 'english';
    }
    if (raw.startsWith('--appids=')) {
      const list = raw
        .slice('--appids='.length)
        .split(',')
        .map((v) => Number(v.trim()))
        .filter((n) => Number.isFinite(n) && n > 0);
      if (list.length > 0) args.appids = list;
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
  // Strictly allow ONLY full Profile Backgrounds (community_item_class === 3).
  // Animated full-profile backgrounds also have class 3 with animated=true + movie_webm/mp4.
  if (item?.community_item_class !== 3) return null;

  const appid = item.appid ?? 0;
  const community = item.community_item_data ?? {};
  const name =
    community.item_title ||
    community.item_name ||
    `Profile Background #${item.defid ?? appid}`;

  const staticImg = buildAssetUrl(
    appid,
    community.item_image_large || community.item_image_small
  );
  const animatedWebm = buildAssetUrl(appid, community.item_movie_webm);
  const animatedMp4 = buildAssetUrl(appid, community.item_movie_mp4);
  const videoUrl = animatedWebm || animatedMp4 || undefined;
  const isAnimated = Boolean(videoUrl || community.animated);

  if (!staticImg && !videoUrl) return null;

  const previewUrl = staticImg || videoUrl;
  const fullUrl = isAnimated ? videoUrl || staticImg : staticImg;
  const slug = `steam-${appid}-${item.defid ?? name}`
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const encodedQuery = encodeURIComponent(name);

  return {
    id: slug,
    name,
    game: KNOWN_GAMES[appid] || (appid ? `Steam App ${appid}` : 'Steam Points Shop'),
    type: isAnimated ? 'animated' : 'static',
    previewUrl,
    fullUrl,
    ...(videoUrl ? { videoUrl } : {}),
    pointsShopUrl: appid
      ? `https://store.steampowered.com/points/shop/app/${appid}/cluster/5`
      : 'https://store.steampowered.com/points/shop/c/backgrounds',
    marketUrl: `https://steamcommunity.com/market/search?category_753_item_class%5B%5D=tag_item_class_3&q=${encodedQuery}`,
    marketable: !isAnimated && appid !== 1263950 && appid !== 1600530,
    pricePoints: Number(item.point_cost ?? (isAnimated ? 2000 : 500)),
    dominantColor: '#1b2838',
    tags: [
      isAnimated ? 'анимированный' : 'статичный',
      KNOWN_GAMES[appid] ? KNOWN_GAMES[appid].toLowerCase() : `app:${appid}`,
      `app:${appid}`,
    ],
  };
}

async function fetchClass3Backgrounds({ appid, count, lang }) {
  const params = new URLSearchParams({
    count: String(count),
    language: lang,
  });
  // MUST use indexed notation community_item_classes[0]=3 so Steam API enforces the filter
  params.set('community_item_classes[0]', '3');
  if (appid) {
    params.set('appids[0]', String(appid));
  }

  const endpoint = `https://api.steampowered.com/ILoyaltyRewardsService/QueryRewardItems/v1/?${params.toString()}`;
  const response = await fetch(endpoint, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'SteamCraft-Background-Fetcher/2.0',
    },
  });

  if (!response.ok) {
    throw new Error(`Steam API returned HTTP ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  const defs = data?.response?.definitions ?? [];
  if (!Array.isArray(defs)) return [];
  return defs.map(normalizeRewardItem).filter(Boolean);
}

async function main() {
  const { count, lang, dryRun, appids } = parseArgs(process.argv.slice(2));
  const seen = new Set();
  const results = [];

  for (const appid of appids) {
    try {
      const items = await fetchClass3Backgrounds({ appid, count: 20, lang });
      for (const item of items) {
        if (seen.has(item.id) || seen.has(item.previewUrl)) continue;
        seen.add(item.id);
        seen.add(item.previewUrl);
        results.push(item);
      }
      console.log(`Fetched ${items.length} profile backgrounds for app ${appid} (${KNOWN_GAMES[appid] ?? 'Unknown'})`);
    } catch (err) {
      console.warn(`Warning: failed app ${appid}: ${err.message}`);
    }
  }

  // Also grab a batch of latest general Steam Points Shop backgrounds if needed
  if (results.length < count) {
    const general = await fetchClass3Backgrounds({ count: 30, lang });
    for (const item of general) {
      if (seen.has(item.id) || seen.has(item.previewUrl)) continue;
      seen.add(item.id);
      seen.add(item.previewUrl);
      results.push(item);
    }
    console.log(`Fetched ${general.length} general Steam Points Shop profile backgrounds`);
  }

  // Put animated backgrounds mixed nicely at the top so users immediately see both types
  const animated = results.filter((r) => r.type === 'animated');
  const statics = results.filter((r) => r.type === 'static');
  const interleaved = [];
  const maxLen = Math.max(animated.length, statics.length);
  for (let i = 0; i < maxLen; i++) {
    if (animated[i]) interleaved.push(animated[i]);
    if (statics[i]) interleaved.push(statics[i]);
  }
  const finalItems = interleaved.slice(0, count);

  console.log(
    `Selected ${finalItems.length} real Steam Profile Backgrounds (${finalItems.filter((x) => x.type === 'animated').length} animated, ${finalItems.filter((x) => x.type === 'static').length} static).`
  );

  if (dryRun) {
    console.log(JSON.stringify(finalItems.slice(0, 4), null, 2));
    return;
  }

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, `${JSON.stringify(finalItems, null, 2)}\n`, 'utf8');
  console.log(`Saved ${finalItems.length} backgrounds to ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error('Failed to fetch Steam backgrounds:', err.message);
  process.exitCode = 1;
});
