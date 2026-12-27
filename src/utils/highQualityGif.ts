export type RgbPalette = Array<[number, number, number]>;

// Standard 8x8 ordered Bayer threshold matrix normalized to [-0.5, +0.5)
const BAYER_8X8: number[] = [
   0, 32,  8, 40,  2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44,  4, 36, 14, 46,  6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
   3, 35, 11, 43,  1, 33,  9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47,  7, 39, 13, 45,  5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
].map((v) => (v + 0.5) / 64 - 0.5);

interface ColorEntry {
  r: number;
  g: number;
  b: number;
  cnt: number;
}

interface ColorBox {
  arr: ColorEntry[];
  total: number;
  ch: 0 | 1 | 2;
  score: number;
}

function makeColorBox(arr: ColorEntry[]): ColorBox {
  let minR = 255;
  let maxR = 0;
  let minG = 255;
  let maxG = 0;
  let minB = 255;
  let maxB = 0;
  let total = 0;

  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    total += e.cnt;
    if (e.r < minR) minR = e.r;
    if (e.r > maxR) maxR = e.r;
    if (e.g < minG) minG = e.g;
    if (e.g > maxG) maxG = e.g;
    if (e.b < minB) minB = e.b;
    if (e.b > maxB) maxB = e.b;
  }

  // Perceptual channel range weights (green carries the highest luminance sensitivity)
  const rR = (maxR - minR) * 1.0;
  const rG = (maxG - minG) * 1.25;
  const rB = (maxB - minB) * 0.9;
  const ch: 0 | 1 | 2 = rG >= rR && rG >= rB ? 1 : rR >= rB ? 0 : 2;
  const range = Math.max(rR, rG, rB);
  // Balance large smooth backgrounds against vibrant smaller regions (e.g. rainbow text)
  const score = arr.length <= 1 || range === 0 ? 0 : Math.pow(total, 0.55) * range;
  return { arr, total, ch, score };
}

/**
 * Full 24-bit perceptual Median Cut palette quantizer.
 * Unlike gifenc's rgb565 PnnQuant (which often collapses smooth gradients down
 * to 40–100 colors), this fills all 256 slots with distinct, well-distributed
 * 8-bit RGB colors while preserving vibrant accents like gradient text.
 */
export function quantizeHighQualityPalette(
  rgba: Uint8ClampedArray | Uint8Array,
  maxColors = 256
): { palette: RgbPalette; exact: boolean } {
  const nPx = rgba.length >> 2;
  const sampleStep = Math.max(1, Math.floor(nPx / 160000));
  const counts = new Map<number, number>();

  for (let i = 0; i < nPx; i += sampleStep) {
    const o = i << 2;
    const key = (rgba[o] << 16) | (rgba[o + 1] << 8) | rgba[o + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const entries: ColorEntry[] = [];
  for (const [c, cnt] of counts) {
    entries.push({
      r: (c >> 16) & 255,
      g: (c >> 8) & 255,
      b: c & 255,
      cnt,
    });
  }

  if (entries.length === 0) {
    return { palette: [[0, 0, 0]], exact: true };
  }

  if (entries.length <= maxColors) {
    return {
      palette: entries.map((e) => [e.r, e.g, e.b] as [number, number, number]),
      exact: true,
    };
  }

  const boxes: ColorBox[] = [makeColorBox(entries)];
  while (boxes.length < maxColors) {
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].score > bestScore) {
        bestScore = boxes[i].score;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;

    const box = boxes[bestIdx];
    const ch = box.ch;
    box.arr.sort((a, b) => (ch === 0 ? a.r - b.r : ch === 1 ? a.g - b.g : a.b - b.b));

    const half = box.total * 0.5;
    let acc = 0;
    let split = 1;
    for (let i = 0; i < box.arr.length - 1; i++) {
      acc += box.arr[i].cnt;
      if (acc >= half) {
        split = i + 1;
        break;
      }
    }
    boxes[bestIdx] = makeColorBox(box.arr.slice(0, split));
    boxes.push(makeColorBox(box.arr.slice(split)));
  }

  const palette: RgbPalette = boxes.map((b) => {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let t = 0;
    for (let i = 0; i < b.arr.length; i++) {
      const e = b.arr[i];
      sr += e.r * e.cnt;
      sg += e.g * e.cnt;
      sb += e.b * e.cnt;
      t += e.cnt;
    }
    const inv = t > 0 ? 1 / t : 0;
    return [
      Math.max(0, Math.min(255, Math.round(sr * inv))),
      Math.max(0, Math.min(255, Math.round(sg * inv))),
      Math.max(0, Math.min(255, Math.round(sb * inv))),
    ];
  });

  return { palette, exact: false };
}

/**
 * Maps RGBA pixels to palette indices using perceptual redmean color distance,
 * a 6-bit-per-channel (rgb666) cache, and gentle temporally-stable 8x8 Bayer
 * ordered dithering so smooth gradients stay banding-free without boiling noise.
 */
export function applyPaletteHighQuality(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  palette: RgbPalette,
  ditherSpread = 9
): Uint8Array {
  const out = new Uint8Array(width * height);
  const pLen = palette.length;
  if (pLen === 0) return out;

  const pr = new Uint8Array(pLen);
  const pg = new Uint8Array(pLen);
  const pb = new Uint8Array(pLen);
  for (let i = 0; i < pLen; i++) {
    pr[i] = palette[i][0];
    pg[i] = palette[i][1];
    pb[i] = palette[i][2];
  }

  // 64x64x64 (rgb666) cache — 4x higher channel precision than gifenc's rgb565
  const cache = new Int16Array(64 * 64 * 64);
  cache.fill(-1);

  const useDither = ditherSpread > 0;

  for (let y = 0; y < height; y++) {
    const rowOff = (y & 7) << 3;
    const rowBase = y * width;
    for (let x = 0; x < width; x++) {
      const pi = rowBase + x;
      const o = pi << 2;
      let r = rgba[o];
      let g = rgba[o + 1];
      let b = rgba[o + 2];

      if (useDither) {
        const th = BAYER_8X8[rowOff | (x & 7)] * ditherSpread;
        r = r + th;
        g = g + th;
        b = b + th;
        r = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        g = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        b = b < 0 ? 0 : b > 255 ? 255 : b | 0;
      }

      const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
      let idx = cache[key];
      if (idx === -1) {
        let bestDist = 1e12;
        let bestIdx = 0;
        for (let k = 0; k < pLen; k++) {
          const dr = r - pr[k];
          const dg = g - pg[k];
          const db = b - pb[k];
          const rm = (r + pr[k]) >> 1;
          // Perceptual redmean Euclidean distance
          const d = (512 + rm) * dr * dr + 1024 * dg * dg + (767 - rm) * db * db;
          if (d < bestDist) {
            bestDist = d;
            bestIdx = k;
          }
        }
        idx = bestIdx;
        cache[key] = idx;
      }
      out[pi] = idx;
    }
  }

  return out;
}

/**
 * Convenience helper for encoding a crisp 256-color GIF frame with smooth gradients.
 */
export function quantizeAndMapHighQualityGifFrame(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  maxColors = 256,
  ditherSpread = 9
): { palette: RgbPalette; indexed: Uint8Array } {
  const { palette, exact } = quantizeHighQualityPalette(rgba, maxColors);
  const indexed = applyPaletteHighQuality(
    rgba,
    width,
    height,
    palette,
    exact ? 0 : ditherSpread
  );
  return { palette, indexed };
}
