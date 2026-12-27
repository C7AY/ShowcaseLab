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
const blobKeyMap = new WeakMap<Blob, string>();
let blobKeySeq = 1;
let decodeQueue: Promise<void> = Promise.resolve();

function getCacheKey(src: string, hint?: { blob?: Blob; name?: string }): string {
  if (hint?.blob) {
    let key = blobKeyMap.get(hint.blob);
    if (!key) {
      key = `blob:${blobKeySeq++}:${hint.blob.size}:${hint.blob.type}`;
      blobKeyMap.set(hint.blob, key);
    }
    return key;
  }
  return src || (hint?.name ?? '');
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

export function isLikelyGifUrl(src: string, mimeType?: string, name?: string): boolean {
  if (mimeType && /image\/gif/i.test(mimeType)) return true;
  if (name && /\.gif(\?|#|$)/i.test(name)) return true;
  if (/\.gif(\?|#|$)/i.test(src)) return true;
  if (/^data:image\/gif/i.test(src)) return true;
  return false;
}

export function getCachedAnimatedGif(
  src: string,
  blob?: Blob
): CachedAnimatedGif | null | undefined {
  if (blob) {
    const bk = blobKeyMap.get(blob);
    if (bk && gifCache.has(bk)) return gifCache.get(bk);
  }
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
 * Barrier-synchronized GIF frame selector: plays normally at native speed until the GIF ends,
 * then holds its final frame until the longest neighbor in the showcase finishes its cycle,
 * restarting all GIFs together from frame 0 with zero drift or frame alteration.
 */
export function getSyncedGifFrameAtTime(
  gif: CachedAnimatedGif,
  elapsedMs: number,
  maxCycleMs: number
): HTMLCanvasElement {
  if (gif.frames.length <= 1 || gif.totalDurationMs <= 0) {
    return gif.frames[0];
  }
  const cycleMs = Math.max(gif.totalDurationMs, maxCycleMs);
  const posMs = ((elapsedMs % cycleMs) + cycleMs) % cycleMs;
  if (posMs >= gif.totalDurationMs) {
    return gif.frames[gif.frames.length - 1];
  }
  let acc = 0;
  for (let i = 0; i < gif.frames.length; i++) {
    acc += gif.delaysMs[i] ?? 100;
    if (posMs < acc) return gif.frames[i];
  }
  return gif.frames[gif.frames.length - 1];
}

/**
 * Decodes a GIF URL/blob sequentially into reusable frame canvases for Konva, LiveDraftShowcase,
 * and deterministic GIF ZIP export. Uses Blob-stable keys and yielding so 15+ GIFs never freeze UI.
 */
export async function loadAnimatedGif(
  src: string,
  hint?: { blob?: Blob; mimeType?: string; name?: string }
): Promise<CachedAnimatedGif | null> {
  if (!src && !hint?.blob) return null;
  const cacheKey = getCacheKey(src, hint);
  if (gifCache.has(cacheKey)) {
    return gifCache.get(cacheKey) ?? null;
  }
  if (src && gifCache.has(src)) {
    return gifCache.get(src) ?? null;
  }
  if (inflightMap.has(cacheKey)) {
    return inflightMap.get(cacheKey)!;
  }

  const task = new Promise<CachedAnimatedGif | null>((resolve) => {
    decodeQueue = decodeQueue.then(async () => {
      try {
        if (gifCache.has(cacheKey)) {
          resolve(gifCache.get(cacheKey) ?? null);
          return;
        }
        let blob: Blob | null = hint?.blob ?? null;
        if (!blob) {
          const res = await fetch(src);
          if (!res.ok) {
            resolve(null);
            return;
          }
          blob = await res.blob();
        }
        // Verify real GIF magic bytes ("GIF87a" / "GIF89a")
        const headerBuf = await blob.slice(0, 6).arrayBuffer();
        const header = new TextDecoder().decode(headerBuf);
        if (!header.startsWith('GIF87a') && !header.startsWith('GIF89a')) {
          gifCache.set(cacheKey, null);
          if (src) gifCache.set(src, null);
          resolve(null);
          return;
        }

        const decoded = await decodeGifFrames(blob);
        if (decoded.frames.length <= 1) {
          gifCache.set(cacheKey, null);
          if (src) gifCache.set(src, null);
          resolve(null);
          return;
        }

        const frames: HTMLCanvasElement[] = [];
        const delaysMs: number[] = [];
        let totalDurationMs = 0;

        for (let i = 0; i < decoded.frames.length; i++) {
          const f = decoded.frames[i];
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
          if (i > 0 && i % 6 === 0) {
            await yieldFrame();
          }
        }

        const entry: CachedAnimatedGif = {
          width: decoded.width,
          height: decoded.height,
          frames,
          delaysMs,
          totalDurationMs: Math.max(100, totalDurationMs),
        };
        gifCache.set(cacheKey, entry);
        if (src) gifCache.set(src, entry);
        resolve(entry);
      } catch {
        gifCache.set(cacheKey, null);
        if (src) gifCache.set(src, null);
        resolve(null);
      } finally {
        inflightMap.delete(cacheKey);
        await yieldFrame();
      }
    });
  });

  inflightMap.set(cacheKey, task);
  return task;
}
