import type { GlitchModeId } from '../data/palette';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export function parseHexColor(hex: string): RgbColor {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16) || 255,
      g: parseInt(clean[1] + clean[1], 16) || 255,
      b: parseInt(clean[2] + clean[2], 16) || 255,
    };
  }
  const num = parseInt(clean.padEnd(6, '0').slice(0, 6), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

/**
 * Deterministic fast pseudo-random number generator in [0, 1)
 */
function seededNoise(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Converts a black-background white-particle video/image frame into a
 * transparent tinted overlay by mapping luminance (scaled by brightness%) to alpha.
 */
export function renderLuminanceEffectCanvas(
  targetCtx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  width: number,
  height: number,
  colorHex: string,
  brightnessPct: number,
  opacityPct: number
): void {
  targetCtx.clearRect(0, 0, width, height);
  if (opacityPct <= 0 || brightnessPct <= 0) return;

  targetCtx.drawImage(source, 0, 0, width, height);

  const imgData = targetCtx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const { r: tr, g: tg, b: tb } = parseHexColor(colorHex);
  const bScale = brightnessPct / 100;
  const oScale = opacityPct / 100;

  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const srcAlpha = d[i + 3] / 255;
    // Slight black-floor suppression keeps background crisp & clean
    const normLum = lum <= 8 ? 0 : Math.min(1, ((lum - 8) / 247) * bScale);
    const outAlpha = Math.round(normLum * srcAlpha * oScale * 255);
    if (outAlpha <= 2) {
      d[i + 3] = 0;
    } else {
      d[i] = tr;
      d[i + 1] = tg;
      d[i + 2] = tb;
      d[i + 3] = outAlpha;
    }
  }

  targetCtx.putImageData(imgData, 0, 0);
}

interface FrameMaskCacheEntry {
  width: number;
  height: number;
  maskCanvas: HTMLCanvasElement;
  outlineCanvas: HTMLCanvasElement;
}

const frameMaskCache = new WeakMap<HTMLImageElement, Map<string, FrameMaskCacheEntry>>();

interface FrameColumnSlice {
  /** Source X in frameImg natural pixels */
  sx: number;
  /** Source width in frameImg natural pixels */
  sw: number;
  /** Destination X in target canvas pixels */
  dx: number;
  /** Destination width in target canvas pixels */
  dw: number;
}

const frameSplitCache = new WeakMap<HTMLImageElement, Array<{ start: number; end: number }>>();

/**
 * 1D squared Euclidean Distance Transform (Felzenszwalb-Huttenlocher, exact O(n)).
 * Handles arbitrary finite initial squared distances for sub-pixel accuracy.
 */
function edt1d(
  f: Float32Array,
  out: Float32Array,
  v: Int32Array,
  z: Float32Array,
  n: number
): void {
  const INF = 1e18;
  let k = -1;

  for (let q = 0; q < n; q++) {
    const fq = f[q];
    if (fq >= INF) continue;
    if (k < 0) {
      k = 0;
      v[0] = q;
      z[0] = -1e20;
      z[1] = 1e20;
      continue;
    }
    let s = 0;
    while (k >= 0) {
      const r = v[k];
      const fr = f[r];
      s = (fq + q * q - (fr + r * r)) / (2 * q - 2 * r);
      if (s <= z[k]) {
        k--;
      } else {
        break;
      }
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }

  if (k < 0) {
    out.fill(1e20, 0, n);
    return;
  }

  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    const diff = q - r;
    out[q] = diff * diff + f[r];
  }
}

function edt2d(grid: Float32Array, width: number, height: number): void {
  const maxDim = Math.max(width, height);
  const f = new Float32Array(maxDim);
  const d = new Float32Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);

  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = grid[y * width + x];
    edt1d(f, d, v, z, height);
    for (let y = 0; y < height; y++) grid[y * width + x] = d[y];
  }

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) f[x] = grid[row + x];
    edt1d(f, d, v, z, width);
    for (let x = 0; x < width; x++) grid[row + x] = d[x];
  }
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Detects full-height solid vertical divider bars inside a frame PNG so multi-column
 * Steam showcases (Artwork 506+100, Triple 100+414+100) can align each slot slice
 * cleanly without chopping wings or diamonds across the 8px Steam gaps.
 */
function getInteriorVerticalBars(frameImg: HTMLImageElement): Array<{ start: number; end: number }> {
  const cached = frameSplitCache.get(frameImg);
  if (cached) return cached;

  const natW = frameImg.naturalWidth || frameImg.width;
  const natH = frameImg.naturalHeight || frameImg.height;
  if (natW <= 4 || natH <= 4) return [];

  const scanH = Math.min(natH, 240);
  const c = document.createElement('canvas');
  c.width = natW;
  c.height = scanH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(frameImg, 0, 0, natW, scanH);
  const data = ctx.getImageData(0, 0, natW, scanH).data;

  const bars: Array<{ start: number; end: number }> = [];
  let inBar = false;
  let barStart = 0;

  for (let x = 0; x < natW; x++) {
    let opaqueCount = 0;
    for (let y = 0; y < scanH; y++) {
      if (data[(y * natW + x) * 4 + 3] > 128) opaqueCount++;
    }
    const isSolid = opaqueCount / scanH >= 0.9;
    if (isSolid && !inBar) {
      inBar = true;
      barStart = x;
    } else if (!isSolid && inBar) {
      inBar = false;
      // Ignore outer border strips touching image edges
      if (barStart > 2 && x - 1 < natW - 3) {
        bars.push({ start: barStart, end: x - 1 });
      }
    }
  }

  frameSplitCache.set(frameImg, bars);
  return bars;
}

/**
 * Computes source-to-destination column slices for a frame over the showcase slots.
 * Returns a single continuous slice for single-slot / workshop modes, or crisp
 * divider-aligned slices for Artwork (506+8+100) and Triple (100+8+414+8+100).
 */
export function computeFrameColumnSlices(
  frameImg: HTMLImageElement,
  slots: Array<{ x: number; width: number }>,
  bounds: { x: number; width: number },
  targetWidth: number,
  placement: 'split' | 'main' = 'split'
): FrameColumnSlice[] {
  const natW = frameImg.naturalWidth || frameImg.width;
  if (!natW || !targetWidth || !bounds.width) {
    return [{ sx: 0, sw: natW || 1, dx: 0, dw: targetWidth }];
  }

  // Deduplicate horizontal columns sorted left-to-right
  const colMap = new Map<string, { x: number; width: number }>();
  for (const s of slots) {
    const k = `${Math.round(s.x)}:${Math.round(s.width)}`;
    if (!colMap.has(k)) colMap.set(k, { x: s.x, width: s.width });
  }
  const cols = Array.from(colMap.values()).sort((a, b) => a.x - b.x);
  const scaleX = targetWidth / bounds.width;

  // "main" placement renders the entire unbroken frame cleanly inside the widest slot
  // (e.g. 506px main artwork slot or 414px center triple slot) with zero gap cuts.
  if (placement === 'main' && cols.length >= 2) {
    const mainCol = cols.reduce((best, c) => (c.width > best.width ? c : best), cols[0]);
    const dx = Math.max(0, Math.round((mainCol.x - bounds.x) * scaleX));
    const dw = Math.max(1, Math.min(targetWidth - dx, Math.round(mainCol.width * scaleX)));
    return [{ sx: 0, sw: natW, dx, dw }];
  }

  // Only smart-split 2-col (Artwork) and 3-col (Triple) showcases
  if (cols.length < 2 || cols.length > 3) {
    return [{ sx: 0, sw: natW, dx: 0, dw: targetWidth }];
  }

  const bars = getInteriorVerticalBars(frameImg);
  if (bars.length < cols.length - 1) {
    return [{ sx: 0, sw: natW, dx: 0, dw: targetWidth }];
  }

  const matchedBars: Array<{ start: number; end: number }> = [];
  const used = new Set<number>();

  for (let i = 0; i < cols.length - 1; i++) {
    const gapMid = (cols[i].x + cols[i].width + cols[i + 1].x) / 2;
    const expectedR = (gapMid - bounds.x) / bounds.width;
    let bestIdx = -1;
    let bestDist = 0.1; // within 10% of showcase width
    for (let b = 0; b < bars.length; b++) {
      if (used.has(b)) continue;
      const barCenterR = (bars[b].start + bars[b].end) / 2 / natW;
      const d = Math.abs(barCenterR - expectedR);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = b;
      }
    }
    if (bestIdx === -1) {
      return [{ sx: 0, sw: natW, dx: 0, dw: targetWidth }];
    }
    used.add(bestIdx);
    matchedBars.push(bars[bestIdx]);
  }

  return cols.map((col, idx) => {
    const sx = idx === 0 ? 0 : matchedBars[idx - 1].start;
    const endX = idx === cols.length - 1 ? natW : matchedBars[idx].end + 1;
    const dx = Math.max(0, Math.round((col.x - bounds.x) * scaleX));
    const dw = Math.max(1, Math.min(targetWidth - dx, Math.round(col.width * scaleX)));
    return {
      sx,
      sw: Math.max(1, endX - sx),
      dx,
      dw,
    };
  });
}

function getOrBuildFrameMaskCache(
  frameImg: HTMLImageElement,
  width: number,
  height: number,
  sx: number,
  sw: number,
  strokeWidthPx: number
): FrameMaskCacheEntry {
  const natW = frameImg.naturalWidth || frameImg.width;
  const natH = frameImg.naturalHeight || frameImg.height;
  const roundedStroke = Math.round(strokeWidthPx * 10) / 10;
  const cacheKey = `${width}x${height}:${Math.round(sx)}:${Math.round(sw)}:${roundedStroke}`;

  let imgMap = frameMaskCache.get(frameImg);
  if (!imgMap) {
    imgMap = new Map();
    frameMaskCache.set(frameImg, imgMap);
  }
  const existing = imgMap.get(cacheKey);
  if (existing) return existing;

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = width;
  maskCanvas.height = height;
  const mCtx = maskCanvas.getContext('2d', { willReadFrequently: true });

  const outlineCanvas = document.createElement('canvas');
  outlineCanvas.width = width;
  outlineCanvas.height = height;
  const oCtx = outlineCanvas.getContext('2d', { willReadFrequently: true });

  if (mCtx && oCtx) {
    mCtx.imageSmoothingEnabled = true;
    mCtx.imageSmoothingQuality = 'high';
    mCtx.clearRect(0, 0, width, height);
    mCtx.drawImage(frameImg, sx, 0, sw, natH, 0, 0, width, height);
    void natW;

    const src = mCtx.getImageData(0, 0, width, height);
    const sd = src.data;
    const total = width * height;
    const alpha = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      alpha[i] = sd[i * 4 + 3] / 255;
    }

    // Clamp-to-edge alpha sampling prevents spurious outlines along raw image edges
    // for BOTH full-border frames (opaque edges) and open-sided frames (transparent edges).
    const sampleA = (x: number, y: number): number => {
      const cx = x < 0 ? 0 : x >= width ? width - 1 : x;
      const cy = y < 0 ? 0 : y >= height ? height - 1 : y;
      return alpha[cy * width + cx];
    };

    const INF = 1e20;
    const dOut = new Float32Array(total);
    const dIn = new Float32Array(total);

    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const idx = row + x;
        const a = alpha[idx];
        const aL = sampleA(x - 1, y);
        const aR = sampleA(x + 1, y);
        const aU = sampleA(x, y - 1);
        const aD = sampleA(x, y + 1);

        const isInside = a >= 0.5;
        const crosses =
          (aL >= 0.5) !== isInside ||
          (aR >= 0.5) !== isInside ||
          (aU >= 0.5) !== isInside ||
          (aD >= 0.5) !== isInside;

        if (crosses || (a > 0.02 && a < 0.98)) {
          const gx = (aR - aL) * 0.5;
          const gy = (aD - aU) * 0.5;
          const gLen = Math.hypot(gx, gy);
          const sub = gLen > 0.05 ? Math.max(-0.9, Math.min(0.9, (a - 0.5) / gLen)) : a - 0.5;
          if (sub >= 0) {
            dIn[idx] = sub * sub;
            dOut[idx] = 0;
          } else {
            dOut[idx] = sub * sub;
            dIn[idx] = 0;
          }
        } else if (isInside) {
          dIn[idx] = INF;
          dOut[idx] = 0;
        } else {
          dOut[idx] = INF;
          dIn[idx] = 0;
        }
      }
    }

    edt2d(dOut, width, height);
    edt2d(dIn, width, height);

    const maskImg = mCtx.createImageData(width, height);
    const md = maskImg.data;
    const outImg = oCtx.createImageData(width, height);
    const od = outImg.data;

    const strokeW = Math.max(1.5, strokeWidthPx);
    const aa = 0.85;

    for (let i = 0; i < total; i++) {
      const signedDist = Math.sqrt(dIn[i]) - Math.sqrt(dOut[i]);
      const p = i * 4;

      // Crisp vector-smooth black frame body
      const bodyAlpha = smoothstep(-0.75, 0.75, signedDist);
      if (bodyAlpha > 0.002) {
        md[p] = 255;
        md[p + 1] = 255;
        md[p + 2] = 255;
        md[p + 3] = Math.round(bodyAlpha * 255);
      }

      // Razor-sharp solid contour sitting directly along the cutout window edge
      const distOut = -signedDist;
      const outerFade = 1 - smoothstep(strokeW - aa, strokeW + aa * 0.65, distOut);
      const innerJoin = 1 - smoothstep(0.05, 0.85, signedDist);
      const strokeA = clamp01(outerFade * innerJoin);
      if (strokeA > 0.002) {
        od[p] = 255;
        od[p + 1] = 255;
        od[p + 2] = 255;
        od[p + 3] = Math.round(strokeA * 255);
      }
    }

    mCtx.putImageData(maskImg, 0, 0);
    oCtx.putImageData(outImg, 0, 0);
  }

  // Keep per-image cache bounded
  if (imgMap.size >= 10) {
    const firstKey = imgMap.keys().next().value;
    if (firstKey !== undefined) imgMap.delete(firstKey);
  }
  const entry: FrameMaskCacheEntry = { width, height, maskCanvas, outlineCanvas };
  imgMap.set(cacheKey, entry);
  return entry;
}

function drawMetallicShimmerOverlay(
  sCtx: CanvasRenderingContext2D,
  shimmerStyle: string,
  shimmerSource: CanvasImageSource | null,
  dx: number,
  dw: number,
  height: number,
  totalRefWidth: number,
  baseRgb: string,
  midRgb: string,
  hiRgb: string,
  timeSec: number
): void {
  // Base machined metallic steel coat (dark enough that bright moving highlights read clearly!)
  sCtx.fillStyle = baseRgb;
  sCtx.fillRect(0, 0, dw, height);

  // Translate into full-showcase coordinate space so waves flow seamlessly across multi-slot gaps
  sCtx.save();
  sCtx.translate(-dx, 0);
  const W = totalRefWidth;
  const H = height;

  if (shimmerStyle === 'orbit') {
    const angle = (timeSec * 0.72 * Math.PI * 2) % (Math.PI * 2);
    if (typeof sCtx.createConicGradient === 'function') {
      const grad = sCtx.createConicGradient(angle, W / 2, H / 2);
      grad.addColorStop(0.0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.06, hiRgb);
      grad.addColorStop(0.14, midRgb);
      grad.addColorStop(0.26, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0)');
      grad.addColorStop(0.56, hiRgb);
      grad.addColorStop(0.64, midRgb);
      grad.addColorStop(0.76, 'rgba(255,255,255,0)');
      grad.addColorStop(1.0, 'rgba(255,255,255,0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, W, H);
    } else {
      const gx = W / 2 + Math.cos(angle) * W * 0.65;
      const gy = H / 2 + Math.sin(angle) * H * 0.65;
      const grad = sCtx.createRadialGradient(gx, gy, 0, gx, gy, Math.max(W, H) * 0.45);
      grad.addColorStop(0, hiRgb);
      grad.addColorStop(0.45, midRgb);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, W, H);
    }
  } else if (shimmerStyle === 'chrome') {
    // Sleek counter-sliding horizontal titanium/chrome studio reflection bands
    const t = timeSec * 0.38;
    const p1 = ((t % 1) * 1.6 - 0.3) * H;
    const bandH = Math.max(64, H * 0.22);
    const g1 = sCtx.createLinearGradient(0, p1 - bandH, 0, p1 + bandH);
    g1.addColorStop(0, 'rgba(255,255,255,0)');
    g1.addColorStop(0.32, midRgb);
    g1.addColorStop(0.5, hiRgb);
    g1.addColorStop(0.68, midRgb);
    g1.addColorStop(1, 'rgba(255,255,255,0)');
    sCtx.fillStyle = g1;
    sCtx.fillRect(0, 0, W, H);

    const p2 = ((1 - (t + 0.5) % 1) * 1.6 - 0.3) * H;
    const g2 = sCtx.createLinearGradient(0, p2 - bandH * 0.7, 0, p2 + bandH * 0.7);
    g2.addColorStop(0, 'rgba(255,255,255,0)');
    g2.addColorStop(0.5, hiRgb);
    g2.addColorStop(1, 'rgba(255,255,255,0)');
    sCtx.globalAlpha = 0.85;
    sCtx.fillStyle = g2;
    sCtx.fillRect(0, 0, W, H);
    sCtx.globalAlpha = 1;
  } else if (shimmerStyle === 'pulse') {
    // Smooth vertical breathing wave rising bottom-to-top
    const wave = 0.5 + 0.5 * Math.sin(timeSec * 2.4);
    const yCenter = H * (1 - ((timeSec * 0.35) % 1.4) + 0.2);
    const r = Math.max(H * 0.35, 160);
    sCtx.globalAlpha = 0.22 + wave * 0.28;
    sCtx.fillStyle = midRgb;
    sCtx.fillRect(0, 0, W, H);
    sCtx.globalAlpha = 1;

    const grad = sCtx.createLinearGradient(0, yCenter - r, 0, yCenter + r);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, hiRgb);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, W, H);
  } else if (shimmerStyle === 'neon') {
    // Fast twin high-contrast laser spots chasing opposite perimeter sides
    const ang = (timeSec * 0.85 * Math.PI * 2) % (Math.PI * 2);
    const rad = Math.max(W, H) * 0.24;
    for (const offset of [0, Math.PI]) {
      const a = ang + offset;
      const sx = W / 2 + Math.cos(a) * W * 0.48;
      const sy = H / 2 + Math.sin(a) * H * 0.48;
      const g = sCtx.createRadialGradient(sx, sy, 0, sx, sy, rad);
      g.addColorStop(0, hiRgb);
      g.addColorStop(0.32, midRgb);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      sCtx.fillStyle = g;
      sCtx.fillRect(0, 0, W, H);
    }
  } else if (shimmerStyle === 'sparkle') {
    // Mid-metallic brushed shimmer + twinkling pinpoint glints sweeping diagonally
    sCtx.globalAlpha = 0.4;
    sCtx.fillStyle = midRgb;
    sCtx.fillRect(0, 0, W, H);
    sCtx.globalAlpha = 1;

    const p = ((timeSec * 0.28) % 1) * (W + H) * 1.3 - (W + H) * 0.15;
    const band = Math.max(48, W * 0.18);
    const g = sCtx.createLinearGradient(p - band, p * 0.6 - band, p + band, p * 0.6 + band);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, hiRgb);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    sCtx.fillStyle = g;
    sCtx.fillRect(0, 0, W, H);

    // Deterministic glints
    for (let i = 0; i < 14; i++) {
      const phase = timeSec * (1.8 + (i % 4) * 0.65) + i * 2.1;
      const intensity = Math.pow(Math.max(0, Math.sin(phase)), 6);
      if (intensity < 0.05) continue;
      const gx = seededNoise(i * 11.3 + 1) * W;
      const gy = seededNoise(i * 7.7 + 3) * H;
      const r = Math.max(18, W * 0.09) * (0.6 + intensity * 0.8);
      const sg = sCtx.createRadialGradient(gx, gy, 0, gx, gy, r);
      sg.addColorStop(0, `rgba(255,255,255,${intensity})`);
      sg.addColorStop(0.4, `rgba(255,255,255,${intensity * 0.35})`);
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      sCtx.fillStyle = sg;
      sCtx.fillRect(0, 0, W, H);
    }
  } else if (shimmerStyle === 'video' && shimmerSource) {
    const videoReady =
      !(shimmerSource instanceof HTMLVideoElement) || shimmerSource.readyState >= 2;
    if (videoReady) {
      let srcW = 0;
      let srcH = 0;
      if (shimmerSource instanceof HTMLVideoElement) {
        srcW = shimmerSource.videoWidth;
        srcH = shimmerSource.videoHeight;
      } else if (shimmerSource instanceof HTMLImageElement) {
        srcW = shimmerSource.naturalWidth;
        srcH = shimmerSource.naturalHeight;
      }
      // Sample video cleanly with grayscale/luminance tone so NO yellow RGB artifacts ever appear
      sCtx.save();
      sCtx.filter = 'grayscale(1) contrast(1.45) brightness(1.15)';
      if (srcW > 0 && srcH > 0 && srcW / srcH > 2.2) {
        const cropH = Math.max(1, Math.round(srcH * 0.36));
        const sy = Math.round((srcH - cropH) / 2);
        sCtx.drawImage(shimmerSource, 0, sy, srcW, cropH, 0, 0, W, H);
      } else {
        sCtx.drawImage(shimmerSource, 0, 0, W, H);
      }
      sCtx.restore();

      // Subtle tint staying strictly inside source-atop contour mask
      sCtx.save();
      sCtx.globalAlpha = 0.32;
      sCtx.fillStyle = hiRgb;
      sCtx.fillRect(0, 0, W, H);
      sCtx.restore();
    }
  } else {
    // Default 'sweep' — SteamProfile.io signature double diagonal brushed-silver sheen
    const cycle = (timeSec * 0.34) % 1;
    const travel = W + H * 0.9;
    const band = Math.max(54, W * 0.22);

    for (const offset of [0, 0.5]) {
      const p = ((cycle + offset) % 1) * (travel * 1.35) - travel * 0.18;
      const g = sCtx.createLinearGradient(
        p - band,
        p * 0.65 - band * 0.75,
        p + band,
        p * 0.65 + band * 0.75
      );
      g.addColorStop(0.0, 'rgba(255,255,255,0)');
      g.addColorStop(0.28, midRgb);
      g.addColorStop(0.5, hiRgb);
      g.addColorStop(0.72, midRgb);
      g.addColorStop(1.0, 'rgba(255,255,255,0)');
      sCtx.fillStyle = g;
      sCtx.fillRect(0, 0, W, H);
    }
  }

  sCtx.restore();
}

function drawFrameSlice(
  frameCtx: CanvasRenderingContext2D,
  shimmerCanvas: HTMLCanvasElement,
  frameImg: HTMLImageElement,
  shimmerSource: CanvasImageSource | null,
  sx: number,
  sw: number,
  dx: number,
  dw: number,
  height: number,
  totalRefWidth: number,
  colorHex: string,
  frameOpacityPct: number,
  isAnimated: boolean,
  strokeOpacityPct: number,
  timeSec: number,
  shimmerStyle = 'sweep'
): void {
  if (dw <= 0 || height <= 0) return;

  // Constant crisp stroke width relative to full showcase width so thin side slots match main slot
  const strokeW = Math.max(1.8, totalRefWidth * 0.0036);
  const { maskCanvas, outlineCanvas } = getOrBuildFrameMaskCache(
    frameImg,
    dw,
    height,
    sx,
    sw,
    strokeW
  );

  const { r, g, b } = parseHexColor(colorHex);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const satSpan = Math.max(r, g, b) - Math.min(r, g, b);
  const isNeutral = satSpan < 24;

  // Frame body stays crisp dark cutout (pure black for neutral/white, deep tint for vivid colors)
  const bodyR = isNeutral ? 0 : Math.round(r * 0.1);
  const bodyG = isNeutral ? 0 : Math.round(g * 0.1);
  const bodyB = isNeutral ? 0 : Math.round(b * 0.1);

  // Clean metallic palette: dark steel base -> mid sheen -> crisp bright highlight
  const hiR = lum < 50 ? 236 : isNeutral ? 248 : Math.min(255, Math.round(r + (255 - r) * 0.35));
  const hiG = lum < 50 ? 240 : isNeutral ? 250 : Math.min(255, Math.round(g + (255 - g) * 0.35));
  const hiB = lum < 50 ? 248 : isNeutral ? 255 : Math.min(255, Math.round(b + (255 - b) * 0.35));

  const midR = Math.round(hiR * 0.58);
  const midG = Math.round(hiG * 0.6);
  const midB = Math.round(hiB * 0.64);

  const baseR = Math.round(hiR * 0.24);
  const baseG = Math.round(hiG * 0.26);
  const baseB = Math.round(hiB * 0.29);

  const bodyAlpha = Math.max(0, Math.min(1, frameOpacityPct / 100));
  const strokeAlpha = Math.max(0, Math.min(1, strokeOpacityPct / 100));

  if (shimmerCanvas.width !== dw || shimmerCanvas.height !== height) {
    shimmerCanvas.width = dw;
    shimmerCanvas.height = height;
  }
  const sCtx = shimmerCanvas.getContext('2d', { willReadFrequently: true });
  if (!sCtx) return;

  // 1) Crisp anti-aliased dark cutout mask
  if (bodyAlpha > 0) {
    sCtx.clearRect(0, 0, dw, height);
    sCtx.globalCompositeOperation = 'source-over';
    sCtx.drawImage(maskCanvas, 0, 0, dw, height);
    sCtx.globalCompositeOperation = 'source-in';
    sCtx.fillStyle = `rgb(${bodyR},${bodyG},${bodyB})`;
    sCtx.fillRect(0, 0, dw, height);
    sCtx.globalCompositeOperation = 'source-over';

    frameCtx.save();
    frameCtx.globalAlpha = bodyAlpha;
    frameCtx.drawImage(shimmerCanvas, dx, 0, dw, height);
    frameCtx.restore();
  }

  // 2) Single crisp pass for metallic contour outline (dark steel -> bright moving wave, ZERO yellow artifacts)
  if (strokeAlpha > 0) {
    sCtx.clearRect(0, 0, dw, height);
    sCtx.globalCompositeOperation = 'source-over';
    sCtx.drawImage(outlineCanvas, 0, 0, dw, height);
    sCtx.globalCompositeOperation = 'source-atop';

    if (isAnimated) {
      drawMetallicShimmerOverlay(
        sCtx,
        shimmerStyle,
        shimmerSource,
        dx,
        dw,
        height,
        totalRefWidth,
        `rgb(${baseR},${baseG},${baseB})`,
        `rgb(${midR},${midG},${midB})`,
        `rgb(${hiR},${hiG},${hiB})`,
        timeSec
      );
    } else {
      sCtx.fillStyle = `rgb(${hiR},${hiG},${hiB})`;
      sCtx.fillRect(0, 0, dw, height);
    }

    sCtx.globalCompositeOperation = 'source-over';
    frameCtx.save();
    frameCtx.globalAlpha = strokeAlpha;
    frameCtx.drawImage(shimmerCanvas, dx, 0, dw, height);
    frameCtx.restore();
  }
}

/**
 * Composites a cutout PNG/SVG frame (opaque dark mask + transparent artwork windows)
 * with a razor-sharp sub-pixel SDF contour outline and optional animated shimmer.
 */
export function compositeFrameWithShimmer(
  frameCtx: CanvasRenderingContext2D,
  shimmerCanvas: HTMLCanvasElement,
  frameImg: HTMLImageElement,
  shimmerSource: CanvasImageSource | null,
  width: number,
  height: number,
  colorHex: string,
  frameOpacityPct: number,
  isAnimated: boolean,
  strokeOpacityPct: number,
  timeSec = 0,
  shimmerStyle = 'sweep'
): void {
  frameCtx.clearRect(0, 0, width, height);
  if (width <= 0 || height <= 0) return;
  const natW = frameImg.naturalWidth || frameImg.width || width;
  drawFrameSlice(
    frameCtx,
    shimmerCanvas,
    frameImg,
    shimmerSource,
    0,
    natW,
    0,
    width,
    height,
    width,
    colorHex,
    frameOpacityPct,
    isAnimated,
    strokeOpacityPct,
    timeSec,
    shimmerStyle
  );
}

/**
 * Renders a frame across Steam showcase slots, automatically aligning solid vertical
 * dividers inside multi-column layouts (Artwork 506+8+100, Triple 100+8+414+8+100)
 * or fitting unbroken inside the main slot when placement === 'main'.
 */
export function compositeFrameAcrossSlots(
  frameCtx: CanvasRenderingContext2D,
  shimmerCanvas: HTMLCanvasElement,
  frameImg: HTMLImageElement,
  shimmerSource: CanvasImageSource | null,
  width: number,
  height: number,
  slots: Array<{ x: number; width: number }>,
  bounds: { x: number; width: number },
  colorHex: string,
  frameOpacityPct: number,
  isAnimated: boolean,
  strokeOpacityPct: number,
  timeSec = 0,
  shimmerStyle = 'sweep',
  placement: 'split' | 'main' = 'split'
): void {
  frameCtx.clearRect(0, 0, width, height);
  if (width <= 0 || height <= 0) return;

  const slices = computeFrameColumnSlices(frameImg, slots, bounds, width, placement);
  for (const sl of slices) {
    drawFrameSlice(
      frameCtx,
      shimmerCanvas,
      frameImg,
      shimmerSource,
      sl.sx,
      sl.sw,
      sl.dx,
      sl.dw,
      height,
      width,
      colorHex,
      frameOpacityPct,
      isAnimated,
      strokeOpacityPct,
      timeSec,
      shimmerStyle
    );
  }
}

/**
 * Applies any of the 12 procedural Glitch effects in-place onto a Canvas2D context.
 * Uses a reusable scratch canvas to avoid allocations on every frame.
 */
export function applyGlitchEffect(
  ctx: CanvasRenderingContext2D,
  scratch: HTMLCanvasElement,
  width: number,
  height: number,
  mode: GlitchModeId,
  strengthPct: number,
  timeSec: number
): void {
  if (mode === 'off' || strengthPct <= 0 || width <= 0 || height <= 0) return;

  const s = Math.max(0, Math.min(1, strengthPct / 100));
  if (scratch.width !== width || scratch.height !== height) {
    scratch.width = width;
    scratch.height = height;
  }
  const sCtx = scratch.getContext('2d', { willReadFrequently: true });
  if (!sCtx) return;

  sCtx.clearRect(0, 0, width, height);
  sCtx.drawImage(ctx.canvas, 0, 0, width, height);

  const tick = Math.floor(timeSec * 14);

  switch (mode) {
    case 'slice': {
      const bands = 6 + Math.round(s * 14);
      const bandH = Math.max(6, Math.floor(height / bands));
      for (let i = 0; i < bands; i++) {
        const n = seededNoise(tick * 1.7 + i * 3.1);
        if (n < 0.42 - s * 0.15) continue;
        const dx = (seededNoise(tick + i * 7.3) - 0.5) * 46 * s;
        const sy = i * bandH;
        ctx.clearRect(0, sy, width, bandH);
        ctx.drawImage(scratch, 0, sy, width, bandH, dx, sy, width, bandH);
      }
      break;
    }

    case 'decay': {
      const blocks = 14 + Math.round(s * 34);
      for (let i = 0; i < blocks; i++) {
        const bx = Math.floor(seededNoise(tick * 2.1 + i) * width);
        const by = Math.floor(seededNoise(tick * 1.3 + i * 2.7) * height);
        const bw = Math.floor(14 + seededNoise(i * 4.1) * 70 * s);
        const bh = Math.floor(4 + seededNoise(i * 5.9) * 26 * s);
        const dx = (seededNoise(tick + i * 9.1) - 0.5) * 32 * s;
        if (seededNoise(i * 1.9 + tick) > 0.65) {
          ctx.clearRect(bx, by, bw, bh);
        } else {
          ctx.drawImage(scratch, bx, by, bw, bh, bx + dx, by, bw, bh);
        }
      }
      break;
    }

    case 'ghost': {
      const shift = 14 + s * 36;
      ctx.save();
      ctx.globalAlpha = 0.25 + s * 0.25;
      ctx.drawImage(
        scratch,
        Math.sin(timeSec * 4) * shift,
        Math.cos(timeSec * 3) * (shift * 0.25)
      );
      ctx.globalAlpha = 0.18 + s * 0.18;
      ctx.drawImage(
        scratch,
        -Math.sin(timeSec * 4 + 1.2) * shift * 1.15,
        Math.sin(timeSec * 2.5) * (shift * 0.2)
      );
      ctx.restore();
      break;
    }

    case 'jerk-drip': {
      const shakeX =
        seededNoise(tick * 3.7) > 0.62 ? (seededNoise(tick * 5.1) - 0.5) * 30 * s : 0;
      const shakeY =
        seededNoise(tick * 4.3) > 0.7 ? (seededNoise(tick * 2.9) - 0.5) * 14 * s : 0;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(scratch, shakeX, shakeY);
      const cols = 10 + Math.round(s * 18);
      for (let i = 0; i < cols; i++) {
        const cx = Math.floor(seededNoise(i * 3.3 + Math.floor(timeSec * 6)) * width);
        const cw = Math.max(3, Math.floor(4 + seededNoise(i * 6.1) * 14));
        const dripH = Math.floor(12 + seededNoise(i * 2.7 + timeSec) * 90 * s);
        ctx.drawImage(scratch, cx, 0, cw, height * 0.55, cx, dripH, cw, height * 0.55);
      }
      break;
    }

    case 'melt': {
      const stripW = 8;
      ctx.clearRect(0, 0, width, height);
      for (let x = 0; x < width; x += stripW) {
        const wave =
          Math.sin(x * 0.045 + timeSec * 4.5) * 18 * s +
          Math.cos(x * 0.11 + timeSec * 2.2) * 12 * s;
        ctx.drawImage(scratch, x, 0, stripW, height, x, wave, stripW, height);
      }
      break;
    }

    case 'impact': {
      const beat = Math.pow(Math.abs(Math.sin(timeSec * 3.6)), 6);
      const zoom = 1 + beat * 0.09 * s;
      const dw = width * zoom;
      const dh = height * zoom;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(scratch, (width - dw) / 2, (height - dh) / 2, dw, dh);
      if (beat > 0.45) {
        ctx.save();
        ctx.fillStyle = `rgba(255,255,255,${beat * 0.25 * s})`;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
      break;
    }

    case 'glass-shift': {
      const stripes = 8;
      const sw = Math.ceil(width / stripes);
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < stripes; i++) {
        const offsetY = Math.sin(timeSec * 2.4 + i * 1.1) * 28 * s;
        const offsetX = (i % 2 === 0 ? 1 : -1) * 10 * s;
        ctx.drawImage(scratch, i * sw, 0, sw, height, i * sw + offsetX, offsetY, sw, height);
      }
      break;
    }

    case 'shards': {
      const count = 5 + Math.round(s * 7);
      for (let i = 0; i < count; i++) {
        const cx = seededNoise(i * 4.1 + 1) * width;
        const cy = seededNoise(i * 7.3 + 2) * height;
        const rad = 40 + seededNoise(i * 2.2) * 85 * s;
        const ox = (seededNoise(i * 5.5 + tick * 0.3) - 0.5) * 34 * s;
        const oy = (seededNoise(i * 3.7 + tick * 0.3) - 0.5) * 24 * s;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy - rad);
        ctx.lineTo(cx + rad * 0.85, cy + rad * 0.45);
        ctx.lineTo(cx - rad * 0.75, cy + rad * 0.7);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(scratch, ox, oy);
        ctx.restore();
      }
      break;
    }

    case 'web': {
      ctx.save();
      ctx.strokeStyle = `rgba(255,255,255,${0.25 + 0.45 * s})`;
      ctx.lineWidth = 1 + s;
      const nodes = 6 + Math.round(s * 6);
      const pts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i < nodes; i++) {
        pts.push({
          x: seededNoise(i * 11.1 + tick * 0.1) * width,
          y: seededNoise(i * 6.7 + tick * 0.1) * height,
        });
      }
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const dist = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
          if (dist < 220 * (0.6 + s * 0.5)) {
            ctx.moveTo(pts[i].x, pts[i].y);
            ctx.lineTo(pts[j].x, pts[j].y);
          }
        }
      }
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'rgb-shake': {
      const shift = (4 + s * 18) * (0.6 + 0.4 * Math.sin(timeSec * 22));
      const img = sCtx.getImageData(0, 0, width, height);
      const out = ctx.createImageData(width, height);
      const sd = img.data;
      const od = out.data;
      const rx = Math.round(shift);
      const bx = -Math.round(shift);

      for (let y = 0; y < height; y++) {
        const rowOff = y * width;
        for (let x = 0; x < width; x++) {
          const idx = (rowOff + x) * 4;
          const rX = Math.max(0, Math.min(width - 1, x + rx));
          const bX = Math.max(0, Math.min(width - 1, x + bx));
          od[idx] = sd[(rowOff + rX) * 4];
          od[idx + 1] = sd[idx + 1];
          od[idx + 2] = sd[(rowOff + bX) * 4 + 2];
          od[idx + 3] = Math.max(
            sd[idx + 3],
            Math.round(sd[(rowOff + rX) * 4 + 3] * 0.65),
            Math.round(sd[(rowOff + bX) * 4 + 3] * 0.65)
          );
        }
      }
      ctx.putImageData(out, 0, 0);
      break;
    }

    case 'soft-decay': {
      const lines = 12 + Math.round(s * 24);
      ctx.save();
      for (let i = 0; i < lines; i++) {
        const y = Math.floor(seededNoise(i * 4.7 + timeSec * 1.6) * height);
        const h = Math.max(2, Math.floor(3 + seededNoise(i * 2.1) * 8));
        const dx = (seededNoise(i * 8.3 + timeSec) - 0.5) * 20 * s;
        ctx.globalAlpha = 0.55;
        ctx.drawImage(scratch, 0, y, width, h, dx, y, width, h);
      }
      ctx.restore();
      break;
    }
  }
}
