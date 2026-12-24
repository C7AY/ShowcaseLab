import { del, get, set } from 'idb-keyval';
import type {
  BuilderDraft,
  CanvasLayer,
  ImageLayer,
  TextLayer,
  ZoneSceneState,
} from '../types/builder';

const DRAFT_KEY = 'steamcraft-builder-draft-v1';

// In-memory snapshot & write lock guarantee zero race condition when switching from Builder -> Preview
let latestDraftSnapshot: BuilderDraft | null = null;
let pendingSavePromise: Promise<void> | null = null;

type SerializedLayer = (Omit<ImageLayer, 'src'> & { src?: string }) | TextLayer;

interface SerializedZoneScene extends Omit<ZoneSceneState, 'layers'> {
  layers: SerializedLayer[];
}

interface SerializedDraft
  extends Omit<
    BuilderDraft,
    'background' | 'layers' | 'secondaryScene' | 'avatarScene'
  > {
  background: Omit<BuilderDraft['background'], 'url'> & { url?: string };
  layers: SerializedLayer[];
  secondaryScene?: SerializedZoneScene;
  avatarScene?: SerializedZoneScene;
  updatedAt: number;
}

function serializeLayers(layers: CanvasLayer[]): SerializedLayer[] {
  return layers.map((layer) => {
    if (layer.type === 'image') {
      return {
        ...layer,
        src: layer.localBlob ? undefined : layer.src,
      };
    }
    return layer;
  });
}

function deserializeLayers(
  layers: SerializedLayer[],
  createdObjectUrls: string[]
): CanvasLayer[] {
  return layers.map((layer) => {
    if (layer.type === 'image') {
      let src = layer.src ?? '';
      if (layer.localBlob) {
        src = URL.createObjectURL(layer.localBlob);
        createdObjectUrls.push(src);
      }
      return {
        ...layer,
        src,
      };
    }
    return layer;
  });
}

function serializeZoneScene(
  scene?: ZoneSceneState
): SerializedZoneScene | undefined {
  if (!scene) return undefined;
  return {
    ...scene,
    layers: serializeLayers(scene.layers),
  };
}

function deserializeZoneScene(
  scene: SerializedZoneScene | undefined,
  createdObjectUrls: string[]
): ZoneSceneState | undefined {
  if (!scene) return undefined;
  return {
    ...scene,
    layers: deserializeLayers(scene.layers ?? [], createdObjectUrls),
  };
}

/**
 * Updates the in-memory snapshot immediately without waiting for IndexedDB.
 */
export function setBuilderDraftSnapshot(draft: BuilderDraft | null): void {
  latestDraftSnapshot = draft;
}

export function getBuilderDraftSnapshot(): BuilderDraft | null {
  return latestDraftSnapshot;
}

/**
 * Saves draft locally in IndexedDB (Zero-Upload).
 * Large local image/video blobs are stored directly in browser IndexedDB without artificial caps.
 */
export async function saveBuilderDraft(draft: BuilderDraft): Promise<void> {
  latestDraftSnapshot = draft;

  const serializedBg = {
    sourceType: draft.background.sourceType,
    dbId: draft.background.dbId,
    url: draft.background.sourceType === 'file' ? undefined : draft.background.url,
    name: draft.background.name,
    mimeType: draft.background.mimeType,
    isVideo: draft.background.isVideo,
    localFile: draft.background.localFile,
    naturalWidth: draft.background.naturalWidth,
    naturalHeight: draft.background.naturalHeight,
  };

  const payload: SerializedDraft = {
    mode: draft.mode,
    workshopRows: draft.workshopRows,
    showcaseHeight: draft.showcaseHeight,
    secondaryShowcase: draft.secondaryShowcase,
    background: serializedBg,
    layers: serializeLayers(draft.layers),
    frameId: draft.frameId,
    frameColor: draft.frameColor,
    frameOpacity: draft.frameOpacity,
    layerOrder: draft.layerOrder,
    groupFlags: draft.groupFlags,
    bgTransform: draft.bgTransform,
    characterAnim: draft.characterAnim,
    frameSettings: draft.frameSettings,
    effectSettings: draft.effectSettings,
    glitchSettings: draft.glitchSettings,
    secondaryScene: serializeZoneScene(draft.secondaryScene),
    avatarEnabled: draft.avatarEnabled,
    avatarScene: serializeZoneScene(draft.avatarScene),
    steamAvatar: draft.steamAvatar ?? null,
    updatedAt: Date.now(),
  };

  const writeOp = set(DRAFT_KEY, payload);
  pendingSavePromise = writeOp.catch(() => {});
  await writeOp;
}

/**
 * Loads draft from IndexedDB and restores in-memory object URLs for local blobs.
 */
export async function loadBuilderDraft(): Promise<{
  draft: BuilderDraft | null;
  createdObjectUrls: string[];
}> {
  if (pendingSavePromise) {
    await pendingSavePromise;
  }
  const saved = await get<SerializedDraft>(DRAFT_KEY);
  if (!saved) return { draft: null, createdObjectUrls: [] };

  const createdObjectUrls: string[] = [];

  let bgUrl = saved.background.url ?? '';
  if (saved.background.sourceType === 'file' && saved.background.localFile) {
    bgUrl = URL.createObjectURL(saved.background.localFile);
    createdObjectUrls.push(bgUrl);
  }

  const restored: BuilderDraft = {
    mode: saved.mode,
    workshopRows: saved.workshopRows,
    showcaseHeight: saved.showcaseHeight,
    secondaryShowcase: saved.secondaryShowcase,
    background: {
      ...saved.background,
      url: bgUrl,
    },
    layers: deserializeLayers(saved.layers ?? [], createdObjectUrls),
    frameId: saved.frameId,
    frameColor: saved.frameColor,
    frameOpacity: saved.frameOpacity,
    layerOrder: saved.layerOrder,
    groupFlags: saved.groupFlags,
    bgTransform: saved.bgTransform,
    characterAnim: saved.characterAnim,
    frameSettings: saved.frameSettings,
    effectSettings: saved.effectSettings,
    glitchSettings: saved.glitchSettings,
    secondaryScene: deserializeZoneScene(saved.secondaryScene, createdObjectUrls),
    avatarEnabled: saved.avatarEnabled,
    avatarScene: deserializeZoneScene(saved.avatarScene, createdObjectUrls),
    steamAvatar: saved.steamAvatar ?? null,
  };

  return {
    draft: restored,
    createdObjectUrls,
  };
}

export async function clearBuilderDraft(): Promise<void> {
  latestDraftSnapshot = null;
  await del(DRAFT_KEY);
}
