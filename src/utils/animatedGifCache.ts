import { decodeGifFrames } from './gifEngine';

export interface CachedAnimatedGif {
  width: number;
  height: number;
  frames: HTMLCanvasElement[];
  delaysMs: number[];
  totalDurationMs: number;
}

const gifCache = new Map<string, CachedAnimatedGif | null>();
const inflightMap = new Map<string, Promise<CachedAnimatedGif | null>>();

export function isLikelyGifUrl(src: string, mimeType?: string, name?: string): boolean {
  if (mimeType && /image\/gif/i.test(mimeType)) return true;
  if (name && /\.gif(\?|#|$)/i.test(name)) return true;
  if (/\.gif(\?|#|$)/i.test(src)) return true;
  if (/^data:image\/gif/i.test(src)) return true;
  return false;
}

export function getCachedAnimatedGif(src: string): CachedAnimatedGif | null | undefined {
  return gifCache.get(src);
}

export function getGifFrameAtTime(
  gif: CachedAnimatedGif,
  timeSec: number
): HTMLCanvasElement {
  if (gif.frames.length <= 1 || gif.totalDurationMs <= 0) {
    return gif.frames[0];
  }
  const modMs = ((timeSec * 1000) % gif.totalDurationMs + gif.totalDurationMs) % gif.totalDurationMs;
  let acc = 0;
  for (let i = 0; i < gif.frames.length; i++) {
    acc += gif.delaysMs[i] ?? 100;
    if (modMs < acc) return gif.frames[i];
  }
  return gif.frames[gif.frames.length - 1];
}

/**
 * Decodes a GIF URL/blob into reusable frame canvases for Konva, LiveDraftShowcase,
 * and deterministic GIF ZIP export. Returns null if the source is static or not a GIF.
 */
export async function loadAnimatedGif(
  src: string,
  hint?: { blob?: Blob; mimeType?: string; name?: string }
): Promise<CachedAnimatedGif | null> {
  if (!src && !hint?.blob) return null;
  const cacheKey = src || (hint?.name ?? '');
  if (gifCache.has(cacheKey)) {
    return gifCache.get(cacheKey) ?? null;
  }
  if (inflightMap.has(cacheKey)) {
    return inflightMap.get(cacheKey)!;
  }

  const task = (async (): Promise<CachedAnimatedGif | null> => {
    try {
      let blob: Blob | null = hint?.blob ?? null;
      if (!blob) {
        const res = await fetch(src);
        if (!res.ok) return null;
        blob = await res.blob();
      }
      // Verify real GIF magic bytes ("GIF87a" / "GIF89a")
      const headerBuf = await blob.slice(0, 6).arrayBuffer();
      const header = new TextDecoder().decode(headerBuf);
      if (!header.startsWith('GIF87a') && !header.startsWith('GIF89a')) {
        gifCache.set(cacheKey, null);
        return null;
      }

      const decoded = await decodeGifFrames(blob);
      if (decoded.frames.length <= 1) {
        gifCache.set(cacheKey, null);
        return null;
      }

      const frames: HTMLCanvasElement[] = [];
      const delaysMs: number[] = [];
      let totalDurationMs = 0;

      for (const f of decoded.frames) {
        const c = document.createElement('canvas');
        c.width = decoded.width;
        c.height = decoded.height;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.putImageData(f.imageData, 0, 0);
        }
        frames.push(c);
        const d = !f.delayMs || f.delayMs < 20 ? 100 : Math.round(f.delayMs);
        delaysMs.push(d);
        totalDurationMs += d;
      }

      const entry: CachedAnimatedGif = {
        width: decoded.width,
        height: decoded.height,
        frames,
        delaysMs,
        totalDurationMs: Math.max(100, totalDurationMs),
      };
      gifCache.set(cacheKey, entry);
      return entry;
    } catch {
      gifCache.set(cacheKey, null);
      return null;
    } finally {
      inflightMap.delete(cacheKey);
    }
  })();

  inflightMap.set(cacheKey, task);
  return task;
}
