import { del, get, set } from 'idb-keyval';
import type {
  BuilderDraft,
  CanvasLayer,
  ImageLayer,
  ShowcaseInstance,
  TextLayer,
  ZoneSceneState,
} from '../types/builder';

const DRAFT_KEY = 'steamcraft-builder-draft-v1';
const WORKSPACE_INDEX_KEY = 'steamcraft-builder-workspace-v2';
const TAB_KEY_PREFIX = 'steamcraft-builder-tab-v2:';
export const MAX_WORKSPACE_TABS = 8;

export interface BuilderPresetTabMeta {
  id: string;
  name: string;
  updatedAt: number;
}

export interface BuilderWorkspaceIndex {
  activeTabId: string;
  tabs: BuilderPresetTabMeta[];
}

// In-memory snapshot & write lock guarantee zero race condition when switching from Builder -> Preview
let latestDraftSnapshot: BuilderDraft | null = null;
let pendingSavePromise: Promise<void> | null = null;

type SerializedLayer = (Omit<ImageLayer, 'src'> & { src?: string }) | TextLayer;

interface SerializedZoneScene extends Omit<ZoneSceneState, 'layers'> {
  layers: SerializedLayer[];
}

interface SerializedShowcaseInstance extends Omit<ShowcaseInstance, 'scene'> {
  scene: SerializedZoneScene;
}

interface SerializedDraft
  extends Omit<
    BuilderDraft,
    'background' | 'layers' | 'secondaryScene' | 'avatarScene' | 'showcases'
  > {
  background: Omit<BuilderDraft['background'], 'url'> & { url?: string };
  layers: SerializedLayer[];
  showcases?: SerializedShowcaseInstance[];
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

function serializeDraftPayload(draft: BuilderDraft): SerializedDraft {
  const serializedBg = {
    sourceType: draft.background.sourceType,
    dbId: draft.background.dbId,
    url:
      draft.background.localFile || draft.background.url.startsWith('blob:')
        ? undefined
        : draft.background.url,
    remoteUrl: draft.background.remoteUrl,
    pointsShopUrl: draft.background.pointsShopUrl,
    marketUrl: draft.background.marketUrl,
    name: draft.background.name,
    mimeType: draft.background.mimeType,
    isVideo: draft.background.isVideo,
    localFile: draft.background.localFile,
    naturalWidth: draft.background.naturalWidth,
    naturalHeight: draft.background.naturalHeight,
  };

  const serializedSteamAvatar = draft.steamAvatar
    ? {
        ...draft.steamAvatar,
        gifUrl: draft.steamAvatar.localBlob ? '' : draft.steamAvatar.gifUrl,
        staticUrl: draft.steamAvatar.staticLocalBlob
          ? ''
          : draft.steamAvatar.localBlob && draft.steamAvatar.staticUrl.startsWith('blob:')
          ? ''
          : draft.steamAvatar.staticUrl,
      }
    : null;

  const serializedSteamAvatarFrame = draft.steamAvatarFrame
    ? {
        ...draft.steamAvatarFrame,
        frameUrl: draft.steamAvatarFrame.localBlob ? '' : draft.steamAvatarFrame.frameUrl,
        staticUrl: draft.steamAvatarFrame.staticLocalBlob
          ? ''
          : draft.steamAvatarFrame.localBlob && draft.steamAvatarFrame.staticUrl.startsWith('blob:')
          ? ''
          : draft.steamAvatarFrame.staticUrl,
      }
    : null;

  const serializedSteamProfileMeta = draft.steamProfileMeta
    ? {
        ...draft.steamProfileMeta,
        badge: draft.steamProfileMeta.badge
          ? {
              ...draft.steamProfileMeta.badge,
              iconUrl: draft.steamProfileMeta.badge.localBlob
                ? ''
                : draft.steamProfileMeta.badge.iconUrl,
            }
          : null,
      }
    : null;

  return {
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
    gifLoopSettings: draft.gifLoopSettings,
    showcases: draft.showcases?.map((sc) => ({
      ...sc,
      scene: serializeZoneScene(sc.scene)!,
    })),
    secondaryScene: serializeZoneScene(draft.secondaryScene),
    avatarEnabled: draft.avatarEnabled,
    avatarScene: serializeZoneScene(draft.avatarScene),
    steamAvatar: serializedSteamAvatar,
    steamAvatarFrame: serializedSteamAvatarFrame,
    steamProfileMeta: serializedSteamProfileMeta,
    updatedAt: Date.now(),
  };
}

function deserializeDraftPayload(saved: SerializedDraft): {
  draft: BuilderDraft;
  createdObjectUrls: string[];
} {
  const createdObjectUrls: string[] = [];

  let bgUrl = saved.background.url ?? '';
  if (saved.background.localFile) {
    bgUrl = URL.createObjectURL(saved.background.localFile);
    createdObjectUrls.push(bgUrl);
  } else if (!bgUrl && saved.background.remoteUrl) {
    bgUrl = saved.background.remoteUrl;
  }

  let steamAvatar = saved.steamAvatar ?? null;
  if (steamAvatar) {
    let gifUrl = steamAvatar.gifUrl || steamAvatar.remoteUrl || '';
    let staticUrl = steamAvatar.staticUrl || '';
    if (steamAvatar.localBlob) {
      gifUrl = URL.createObjectURL(steamAvatar.localBlob);
      createdObjectUrls.push(gifUrl);
    }
    if (steamAvatar.staticLocalBlob) {
      staticUrl = URL.createObjectURL(steamAvatar.staticLocalBlob);
      createdObjectUrls.push(staticUrl);
    } else if (!staticUrl) {
      staticUrl = gifUrl;
    }
    steamAvatar = { ...steamAvatar, gifUrl, staticUrl };
  }

  let steamAvatarFrame = saved.steamAvatarFrame ?? null;
  if (steamAvatarFrame) {
    let frameUrl = steamAvatarFrame.frameUrl || steamAvatarFrame.remoteUrl || '';
    let staticUrl = steamAvatarFrame.staticUrl || '';
    if (steamAvatarFrame.localBlob) {
      frameUrl = URL.createObjectURL(steamAvatarFrame.localBlob);
      createdObjectUrls.push(frameUrl);
    }
    if (steamAvatarFrame.staticLocalBlob) {
      staticUrl = URL.createObjectURL(steamAvatarFrame.staticLocalBlob);
      createdObjectUrls.push(staticUrl);
    } else if (!staticUrl) {
      staticUrl = frameUrl;
    }
    steamAvatarFrame = { ...steamAvatarFrame, frameUrl, staticUrl };
  }

  let steamProfileMeta = saved.steamProfileMeta ?? null;
  if (steamProfileMeta?.badge) {
    let iconUrl = steamProfileMeta.badge.iconUrl || steamProfileMeta.badge.remoteUrl || '';
    if (steamProfileMeta.badge.localBlob) {
      iconUrl = URL.createObjectURL(steamProfileMeta.badge.localBlob);
      createdObjectUrls.push(iconUrl);
    }
    steamProfileMeta = {
      ...steamProfileMeta,
      badge: { ...steamProfileMeta.badge, iconUrl },
    };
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
    gifLoopSettings: saved.gifLoopSettings,
    showcases: saved.showcases?.map((sc) => ({
      ...sc,
      scene: deserializeZoneScene(sc.scene, createdObjectUrls)!,
    })),
    secondaryScene: deserializeZoneScene(saved.secondaryScene, createdObjectUrls),
    avatarEnabled: saved.avatarEnabled,
    avatarScene: deserializeZoneScene(saved.avatarScene, createdObjectUrls),
    steamAvatar,
    steamAvatarFrame,
    steamProfileMeta,
  };

  return { draft: restored, createdObjectUrls };
}

export function createDefaultTabMeta(name = 'Макет 1'): BuilderPresetTabMeta {
  return {
    id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    updatedAt: Date.now(),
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

export async function saveBuilderWorkspaceIndex(
  index: BuilderWorkspaceIndex
): Promise<void> {
  await set(WORKSPACE_INDEX_KEY, {
    activeTabId: index.activeTabId,
    tabs: index.tabs.slice(0, MAX_WORKSPACE_TABS),
  });
}

export async function saveBuilderTabDraft(
  tabId: string,
  draft: BuilderDraft
): Promise<void> {
  latestDraftSnapshot = draft;
  const payload = serializeDraftPayload(draft);
  const writeOp = Promise.all([
    set(`${TAB_KEY_PREFIX}${tabId}`, payload),
    set(DRAFT_KEY, payload),
  ]).then(() => undefined);
  pendingSavePromise = writeOp.catch(() => {});
  await writeOp;
}

export async function loadBuilderTabDraft(tabId: string): Promise<{
  draft: BuilderDraft | null;
  createdObjectUrls: string[];
}> {
  if (pendingSavePromise) {
    await pendingSavePromise;
  }
  const saved = await get<SerializedDraft>(`${TAB_KEY_PREFIX}${tabId}`);
  if (!saved) return { draft: null, createdObjectUrls: [] };
  return deserializeDraftPayload(saved);
}

export async function deleteBuilderTabDraft(tabId: string): Promise<void> {
  await del(`${TAB_KEY_PREFIX}${tabId}`);
}

/**
 * Loads the multi-tab workspace index and active tab draft from IndexedDB.
 * Automatically migrates any legacy single draft into Tab 1.
 */
export async function loadBuilderWorkspace(): Promise<{
  index: BuilderWorkspaceIndex;
  activeDraft: BuilderDraft | null;
  createdObjectUrls: string[];
}> {
  if (pendingSavePromise) {
    await pendingSavePromise;
  }
  const savedIndex = await get<BuilderWorkspaceIndex>(WORKSPACE_INDEX_KEY);
  if (savedIndex && Array.isArray(savedIndex.tabs) && savedIndex.tabs.length > 0) {
    const trimmedTabs = savedIndex.tabs.slice(0, MAX_WORKSPACE_TABS);
    const activeTabId = trimmedTabs.some((t) => t.id === savedIndex.activeTabId)
      ? savedIndex.activeTabId
      : trimmedTabs[0].id;
    const { draft, createdObjectUrls } = await loadBuilderTabDraft(activeTabId);
    return {
      index: { activeTabId, tabs: trimmedTabs },
      activeDraft: draft,
      createdObjectUrls,
    };
  }

  // Migrate legacy single draft into the first workspace tab
  const firstTab = createDefaultTabMeta('Макет 1');
  const legacy = await get<SerializedDraft>(DRAFT_KEY);
  const index: BuilderWorkspaceIndex = {
    activeTabId: firstTab.id,
    tabs: [firstTab],
  };
  await saveBuilderWorkspaceIndex(index);

  if (legacy) {
    await set(`${TAB_KEY_PREFIX}${firstTab.id}`, legacy);
    const { draft, createdObjectUrls } = deserializeDraftPayload(legacy);
    return { index, activeDraft: draft, createdObjectUrls };
  }

  return { index, activeDraft: null, createdObjectUrls: [] };
}

/**
 * Saves draft locally in IndexedDB (Zero-Upload).
 * Large local image/video blobs are stored directly in browser IndexedDB without artificial caps.
 */
export async function saveBuilderDraft(draft: BuilderDraft): Promise<void> {
  latestDraftSnapshot = draft;
  const payload = serializeDraftPayload(draft);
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
  return deserializeDraftPayload(saved);
}

export async function clearBuilderDraft(): Promise<void> {
  latestDraftSnapshot = null;
  await del(DRAFT_KEY);
}
