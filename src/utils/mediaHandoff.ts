import { fetchFile } from '@ffmpeg/util';
import type { ShowcaseMode, SlotRect, WorkshopRows } from '../types/builder';

export interface VideoHandoffPayload {
  name: string;
  mimeType: string;
  objectUrl: string;
  localFile?: Blob;
  sourceUrl?: string;
  naturalWidth: number;
  naturalHeight: number;
  mode: ShowcaseMode;
  workshopRows: WorkshopRows;
  showcaseHeight: number;
  slots: SlotRect[];
  receivedAt: number;
}

let pendingVideoHandoff: VideoHandoffPayload | null = null;

/**
 * Stores a local animated background video in memory (no server upload)
 * so the GIF Workshop module can immediately read and slice it.
 */
export function setVideoHandoff(payload: VideoHandoffPayload): void {
  pendingVideoHandoff = payload;
}

export function getVideoHandoff(): VideoHandoffPayload | null {
  return pendingVideoHandoff;
}

export function clearVideoHandoff(): void {
  pendingVideoHandoff = null;
}

/**
 * Reads a byte range from a local File/Blob via File.slice() and converts it
 * for ffmpeg.wasm streaming without copying huge files into external services.
 */
export async function readVideoChunkForFfmpeg(
  file: Blob,
  startByte = 0,
  endByte?: number
): Promise<Uint8Array> {
  const chunk = endByte !== undefined ? file.slice(startByte, endByte) : file.slice(startByte);
  return fetchFile(chunk);
}

export interface GifCompressorHandoff {
  name: string;
  blob: Blob;
  width: number;
  height: number;
}

let pendingGifHandoff: GifCompressorHandoff | null = null;

export function setGifCompressorHandoff(payload: GifCompressorHandoff): void {
  pendingGifHandoff = payload;
}

export function consumeGifCompressorHandoff(): GifCompressorHandoff | null {
  const current = pendingGifHandoff;
  pendingGifHandoff = null;
  return current;
}
