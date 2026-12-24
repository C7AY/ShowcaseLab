import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type Konva from 'konva';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CloudCheck,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  LayoutGrid,
  Maximize2,
  Minimize,
  Minimize2,
  Plus,
  RotateCcw,
  Settings,
  Share2,
  X,
} from 'lucide-react';
import { BuilderCanvas, type CanvasViewMode } from '../components/builder/BuilderCanvas';
import { StudioLayersPanel } from '../components/builder/StudioLayersPanel';
import { StudioLeftPanel, type StudioToolTab } from '../components/builder/StudioLeftPanel';
import {
  SteamProfileImportModal,
  type SteamProfileImportSelection,
} from '../components/builder/SteamProfileImportModal';
import { STEAM_BACKGROUNDS, type SteamBackgroundItem } from '../data/backgrounds';
import type { FramePresetId } from '../data/frames';
import type {
  BackgroundState,
  BuilderDraft,
  BuilderZoneId,
  CanvasLayer,
  ImageLayer,
  SecondaryShowcaseConfig,
  ShowcaseFamily,
  ShowcaseInstance,
  ShowcaseMode,
  TextLayer,
  WorkshopRows,
  ZoneSceneState,
} from '../types/builder';
import type { PageId } from '../types/navigation';
import {
  DEFAULT_GROUP_FLAGS,
  DEFAULT_LAYER_ORDER,
  type BackgroundTransform,
  type CharacterAnimSettings,
  type EffectSettings,
  type FrameSettings,
  type GlitchSettings,
  type LayerGroupFlagsMap,
  type MainLayerGroupId,
} from '../types/studio';
import { LOCAL_SHIMMERS } from '../utils/assetLoader';
import {
  getConfiguredGithubRepo,
  saveConfiguredGithubRepo,
} from '../config/github';
import {
  MAX_WORKSPACE_TABS,
  createDefaultTabMeta,
  deleteBuilderTabDraft,
  loadBuilderTabDraft,
  loadBuilderWorkspace,
  saveBuilderTabDraft,
  saveBuilderWorkspaceIndex,
  type BuilderPresetTabMeta,
} from '../utils/draftStorage';
import { loadAnimatedGif, isLikelyGifUrl } from '../utils/animatedGifCache';
import { formatFileSizeMb } from '../utils/gifEngine';
import {
  consumeBuilderImageHandoff,
  consumeBuilderShowcaseBatchHandoff,
} from '../utils/mediaHandoff';
import {
  buildSteamMediaProxyUrl,
  fetchSteamMediaAsBlob,
} from '../utils/steamProfileImport';
import {
  buildGitHubIssueUrl,
  consumePresetForBuilder,
  consumePresetPackageForBuilder,
  exportPresetPackageZip,
  presetToBuilderPatch,
  serializeDraftToPreset,
} from '../utils/presetShare';
import {
  SHOWCASE_FAMILY_LABELS,
  SHOWCASE_LIMITS,
  SHOWCASE_MODES,
  STEAM_GRID,
  clampShowcaseHeight,
  computeBgDisplayHeight,
  getDefaultShowcaseTitle,
  getShowcaseBounds,
  getShowcaseFamily,
  getShowcaseSlots,
  getStackedShowcaseSlots,
} from '../utils/steamGeometry';
import { exportStudioToZip, isSceneAnimated } from '../utils/studioExport';

interface BuilderPageProps {
  onNavigate: (pageId: PageId) => void;
}

function createInitialBackground(): BackgroundState {
  const first = STEAM_BACKGROUNDS[0];
  const videoUrl =
    first.videoUrl ||
    (first.type === 'animated' && /\.(webm|mp4|mov)(\?|#|$)/i.test(first.fullUrl)
      ? first.fullUrl
      : undefined);
  return {
    sourceType: 'db',
    dbId: first.id,
    url: videoUrl || first.imageUrl,
    name: first.name,
    isVideo: Boolean(videoUrl),
    naturalWidth: 1920,
    naturalHeight: 1080,
  };
}

function createInitialFrameSettings(): FrameSettings {
  return {
    assetId: null,
    assetUrl: null,
    type: 'animated',
    shimmerStyle: 'sweep',
    placement: 'split',
    shimmerId: LOCAL_SHIMMERS[0]?.id ?? null,
    shimmerUrl: LOCAL_SHIMMERS[0]?.url ?? null,
    color: '#ffffff',
    frameOpacity: 100,
    strokeOpacity: 100,
  };
}

function createInitialEffectSettings(): EffectSettings {
  return {
    assetId: null,
    assetUrl: null,
    isVideo: false,
    color: '#ffffff',
    brightness: 150,
    opacity: 100,
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  };
}

function createInitialGlitchSettings(): GlitchSettings {
  return {
    mode: 'off',
    target: 'all',
    strength: 45,
  };
}

function createInitialCharacterAnim(): CharacterAnimSettings {
  return {
    mode: 'none',
    speed: 1,
    amplitude: 1,
  };
}

function readImageDimensions(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new window.Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      resolve({
        width: img.naturalWidth || 500,
        height: img.naturalHeight || 500,
      });
    };
    img.onerror = () => resolve({ width: 500, height: 500 });
    img.src = src;
  });
}

function makeLayerId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function createEmptyZoneScene(): ZoneSceneState {
  return {
    layers: [],
    layerOrder: [...DEFAULT_LAYER_ORDER],
    groupFlags: {
      background: { ...DEFAULT_GROUP_FLAGS.background },
      character: { ...DEFAULT_GROUP_FLAGS.character },
      effects: { ...DEFAULT_GROUP_FLAGS.effects },
      frame: { ...DEFAULT_GROUP_FLAGS.frame },
    },
    characterAnim: createInitialCharacterAnim(),
    frameSettings: createInitialFrameSettings(),
    effectSettings: createInitialEffectSettings(),
    glitchSettings: createInitialGlitchSettings(),
  };
}

function clampAnyShowcaseHeight(value: number): number {
  if (!Number.isFinite(value)) return STEAM_GRID.DEFAULT_HEIGHT;
  return Math.max(120, Math.min(STEAM_GRID.MAX_HEIGHT, Math.round(value)));
}

function makeShowcaseId(): string {
  return `sc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeScene(partial?: Partial<ZoneSceneState>): ZoneSceneState {
  const base = createEmptyZoneScene();
  if (!partial) return base;
  return {
    layers: partial.layers ?? base.layers,
    layerOrder:
      partial.layerOrder && partial.layerOrder.length === 4
        ? partial.layerOrder
        : base.layerOrder,
    groupFlags: partial.groupFlags ?? base.groupFlags,
    characterAnim: partial.characterAnim ?? base.characterAnim,
    frameSettings: partial.frameSettings ?? base.frameSettings,
    effectSettings: partial.effectSettings ?? base.effectSettings,
    glitchSettings: partial.glitchSettings ?? base.glitchSettings,
  };
}

function createShowcaseInstance(
  mode: Exclude<ShowcaseMode, 'avatar'>,
  opts?: {
    id?: string;
    title?: string;
    height?: number;
    gapY?: number;
    workshopRows?: WorkshopRows;
    scene?: Partial<ZoneSceneState>;
  }
): ShowcaseInstance {
  return {
    id: opts?.id ?? makeShowcaseId(),
    mode,
    title: opts?.title || getDefaultShowcaseTitle(mode),
    height: clampAnyShowcaseHeight(opts?.height ?? STEAM_GRID.DEFAULT_HEIGHT),
    gapY: Math.max(20, Math.min(240, Math.round(opts?.gapY ?? 92))),
    workshopRows: opts?.workshopRows ?? 1,
    scene: normalizeScene(opts?.scene),
  };
}

function migrateDraftToShowcases(draft: Partial<BuilderDraft>): ShowcaseInstance[] {
  if (draft.showcases && draft.showcases.length > 0) {
    return draft.showcases.slice(0, SHOWCASE_LIMITS.TOTAL).map((sc) => {
      const safeMode: Exclude<ShowcaseMode, 'avatar'> =
        sc.mode && (sc.mode as ShowcaseMode) !== 'avatar' ? sc.mode : 'artwork';
      return createShowcaseInstance(safeMode, {
        id: sc.id || makeShowcaseId(),
        title: sc.title || getDefaultShowcaseTitle(safeMode),
        height: sc.height,
        gapY: sc.gapY,
        workshopRows: sc.workshopRows,
        scene: sc.scene,
      });
    });
  }

  const primaryMode: Exclude<ShowcaseMode, 'avatar'> =
    draft.mode && draft.mode !== 'avatar' ? draft.mode : 'artwork';
  const primary = createShowcaseInstance(primaryMode, {
    id: 'sc-primary',
    title: getDefaultShowcaseTitle(primaryMode),
    height: draft.showcaseHeight ?? STEAM_GRID.DEFAULT_HEIGHT,
    gapY: 0,
    workshopRows: draft.workshopRows ?? 1,
    scene: {
      layers: draft.layers ?? [],
      layerOrder: draft.layerOrder,
      groupFlags: draft.groupFlags,
      characterAnim: draft.characterAnim,
      frameSettings: draft.frameSettings,
      effectSettings: draft.effectSettings,
      glitchSettings: draft.glitchSettings,
    },
  });

  const list: ShowcaseInstance[] = [primary];
  if (draft.secondaryShowcase?.enabled) {
    const secMode = draft.secondaryShowcase.mode ?? 'featured';
    list.push(
      createShowcaseInstance(secMode, {
        id: 'sc-secondary',
        title: draft.secondaryShowcase.title || getDefaultShowcaseTitle(secMode),
        height: draft.secondaryShowcase.height ?? 340,
        gapY: draft.secondaryShowcase.gapY ?? 92,
        workshopRows: draft.secondaryShowcase.workshopRows ?? 1,
        scene: draft.secondaryScene,
      })
    );
  }
  return list;
}

function getShortShowcaseLabel(mode: Exclude<ShowcaseMode, 'avatar'>): string {
  switch (mode) {
    case 'featured':
      return 'Избранная';
    case 'adaptive':
      return 'Адаптивная';
    case 'triple':
      return 'Тройная';
    case 'workshop':
      return 'Мастерская';
    default:
      return 'Иллюстрации';
  }
}

const ADD_SHOWCASE_GROUPS: Array<{
  family: ShowcaseFamily;
  modes: Array<{ mode: Exclude<ShowcaseMode, 'avatar'>; label: string; spec: string }>;
}> = [
  {
    family: 'featured',
    modes: [
      { mode: 'featured', label: 'Избранная иллюстрация', spec: '630 px' },
      { mode: 'adaptive', label: 'Адаптивная иллюстрация', spec: '630 авто' },
    ],
  },
  {
    family: 'artwork',
    modes: [
      { mode: 'artwork', label: 'Витрина иллюстраций', spec: '506 + 100' },
      { mode: 'triple', label: 'Тройная иллюстрация', spec: '100 + 414 + 100' },
    ],
  },
  {
    family: 'workshop',
    modes: [{ mode: 'workshop', label: 'Моя мастерская', spec: '5 × 119' }],
  },
];

function createInitialShowcases(): ShowcaseInstance[] {
  return [
    createShowcaseInstance('artwork', {
      id: 'sc-primary',
      height: STEAM_GRID.DEFAULT_HEIGHT,
      gapY: 0,
      workshopRows: 1,
    }),
  ];
}

export function BuilderPage({ onNavigate }: BuilderPageProps) {
  const stageRef = useRef<Konva.Stage | null>(null);
  const objectUrlsRef = useRef<string[]>([]);
  const quickImgFileRef = useRef<HTMLInputElement | null>(null);
  const addMenuRef = useRef<HTMLDivElement | null>(null);

  const [showcases, setShowcases] = useState<ShowcaseInstance[]>(createInitialShowcases);
  const [background, setBackground] = useState<BackgroundState>(createInitialBackground);
  const [bgTransform, setBgTransform] = useState<BackgroundTransform>({ x: 0, y: 0, zoom: 1 });
  const [isVideoPlaying, setIsVideoPlaying] = useState(true);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);

  const [activeZone, setActiveZone] = useState<BuilderZoneId>('sc-primary');
  const [avatarEnabled, setAvatarEnabled] = useState(false);
  const [avatarScene, setAvatarScene] = useState<ZoneSceneState>(createEmptyZoneScene);
  const [steamAvatar, setSteamAvatar] = useState<BuilderDraft['steamAvatar']>(null);
  const [steamAvatarFrame, setSteamAvatarFrame] = useState<BuilderDraft['steamAvatarFrame']>(null);
  const [steamProfileMeta, setSteamProfileMeta] = useState<BuilderDraft['steamProfileMeta']>(null);

  // Legacy SVG fallback frame state for older Gallery presets
  const [frameId, setFrameId] = useState<FramePresetId>('none');
  const [frameColor, setFrameColor] = useState('#66c0f4');
  const [frameOpacity, setFrameOpacity] = useState(0.9);

  const [activeTab, setActiveTab] = useState<StudioToolTab>('background');
  const [showMaskOverlay, setShowMaskOverlay] = useState(true);
  const [showSteamProfileOverlay, setShowSteamProfileOverlay] = useState(true);
  const [viewMode, setViewMode] = useState<CanvasViewMode>('full');
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);
  const [showAddShowcaseMenu, setShowAddShowcaseMenu] = useState(false);

  const [draftReady, setDraftReady] = useState(false);
  const [presetTabs, setPresetTabs] = useState<BuilderPresetTabMeta[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('');
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renamingTabName, setRenamingTabName] = useState('');
  const [topbarSlotEl, setTopbarSlotEl] = useState<HTMLElement | null>(null);
  const [saveNotice, setSaveNotice] = useState<string>('Сохранено локально в браузере (IndexedDB)');
  const [exportProgress, setExportProgress] = useState<{
    percent: number;
    label: string;
  } | null>(null);
  const [statusResult, setStatusResult] = useState<{
    type: 'success' | 'error';
    text: string;
    isGif?: boolean;
    files?: Array<{ name: string; sizeBytes: number; overLimit: boolean }>;
  } | null>(null);

  const [showShareModal, setShowShareModal] = useState(false);
  const [showProfileImportModal, setShowProfileImportModal] = useState(false);
  const [shareTitle, setShareTitle] = useState('Мой профиль Steam');
  const [shareAuthor, setShareAuthor] = useState('ShowCaseLab');
  const [shareRepo, setShareRepo] = useState(() => getConfiguredGithubRepo());
  const [shareCopied, setShareCopied] = useState(false);
  const [isExportingPackage, setIsExportingPackage] = useState(false);

  const trackObjectUrl = useCallback((url: string) => {
    objectUrlsRef.current.push(url);
  }, []);

  useEffect(() => {
    return () => {
      for (const url of objectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      objectUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!showAddShowcaseMenu) return;
    const onDocClick = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setShowAddShowcaseMenu(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [showAddShowcaseMenu]);

  useEffect(() => {
    setTopbarSlotEl(document.getElementById('topbar-builder-actions'));
  }, []);

  const applyRestoredDraft = useCallback((draft: BuilderDraft | null) => {
    if (!draft) {
      const fresh = createInitialShowcases();
      setShowcases(fresh);
      setActiveZone(fresh[0].id);
      setBackground(createInitialBackground());
      setBgTransform({ x: 0, y: 0, zoom: 1 });
      setFrameId('none');
      setFrameColor('#66c0f4');
      setFrameOpacity(0.9);
      setAvatarScene(createEmptyZoneScene());
      setAvatarEnabled(false);
      setSteamAvatar(null);
      setSteamAvatarFrame(null);
      setSteamProfileMeta(null);
      setSelectedLayerId(null);
      setStatusResult(null);
      return;
    }
    const migrated = migrateDraftToShowcases(draft);
    setShowcases(migrated);
    setActiveZone(migrated[0].id);
    setBackground(draft.background);
    setFrameId(draft.frameId);
    setFrameColor(draft.frameColor);
    setFrameOpacity(draft.frameOpacity);
    setBgTransform(draft.bgTransform ?? { x: 0, y: 0, zoom: 1 });
    setAvatarScene(draft.avatarScene ?? createEmptyZoneScene());
    setAvatarEnabled(Boolean(draft.avatarEnabled));
    setSteamAvatar(draft.steamAvatar ?? null);
    setSteamAvatarFrame(draft.steamAvatarFrame ?? null);
    setSteamProfileMeta(draft.steamProfileMeta ?? null);
    setSelectedLayerId(null);
    setStatusResult(null);
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      const { index, activeDraft, createdObjectUrls } = await loadBuilderWorkspace();
      if (!active) {
        createdObjectUrls.forEach((u) => URL.revokeObjectURL(u));
        return;
      }
      objectUrlsRef.current.push(...createdObjectUrls);

      let nextTabs = index.tabs;
      let nextActiveId = index.activeTabId;

      const queuedPackage = consumePresetPackageForBuilder();
      if (queuedPackage) {
        objectUrlsRef.current.push(...queuedPackage.createdObjectUrls);
        const p = queuedPackage.patch;
        const migrated = migrateDraftToShowcases(p);
        if (nextTabs.length < MAX_WORKSPACE_TABS && activeDraft) {
          const newTab = createDefaultTabMeta(queuedPackage.name.slice(0, 28));
          nextTabs = [...nextTabs, newTab];
          nextActiveId = newTab.id;
        }
        setPresetTabs(nextTabs);
        setActiveTabId(nextActiveId);
        void saveBuilderWorkspaceIndex({ activeTabId: nextActiveId, tabs: nextTabs });
        setShowcases(migrated);
        setActiveZone(migrated[0].id);
        if (p.background) setBackground(p.background);
        if (p.frameId) setFrameId(p.frameId);
        if (p.frameColor) setFrameColor(p.frameColor);
        if (typeof p.frameOpacity === 'number') setFrameOpacity(p.frameOpacity);
        if (p.bgTransform) setBgTransform(p.bgTransform);
        if (p.avatarScene) setAvatarScene(p.avatarScene);
        if (typeof p.avatarEnabled === 'boolean') setAvatarEnabled(p.avatarEnabled);
        if (p.steamAvatar !== undefined) setSteamAvatar(p.steamAvatar);
        if (p.steamAvatarFrame !== undefined) setSteamAvatarFrame(p.steamAvatarFrame);
        if (p.steamProfileMeta !== undefined) setSteamProfileMeta(p.steamProfileMeta);
        setSaveNotice(`Загружен пакет: ${queuedPackage.name}`);
        setDraftReady(true);
        return;
      }

      const queuedPreset = consumePresetForBuilder();
      if (queuedPreset) {
        const patch = presetToBuilderPatch(queuedPreset);
        const baseFrame = createInitialFrameSettings();
        const presetFrameSettings: FrameSettings = {
          ...baseFrame,
          assetId: null,
          assetUrl: null,
          color: patch.frameColor ?? baseFrame.color,
          frameOpacity:
            typeof patch.frameOpacity === 'number'
              ? Math.round(patch.frameOpacity * 100)
              : baseFrame.frameOpacity,
        };
        const migrated = migrateDraftToShowcases({
          ...patch,
          frameSettings: presetFrameSettings,
        });
        if (nextTabs.length < MAX_WORKSPACE_TABS && activeDraft) {
          const newTab = createDefaultTabMeta(queuedPreset.name.slice(0, 28));
          nextTabs = [...nextTabs, newTab];
          nextActiveId = newTab.id;
        }
        setPresetTabs(nextTabs);
        setActiveTabId(nextActiveId);
        void saveBuilderWorkspaceIndex({ activeTabId: nextActiveId, tabs: nextTabs });
        setShowcases(migrated);
        setActiveZone(migrated[0].id);
        if (patch.background) setBackground(patch.background);
        if (patch.frameId) setFrameId(patch.frameId);
        if (patch.frameColor) setFrameColor(patch.frameColor);
        if (typeof patch.frameOpacity === 'number') setFrameOpacity(patch.frameOpacity);
        setSaveNotice(`Загружен пресет: ${queuedPreset.name}`);
        setDraftReady(true);
        return;
      }

      setPresetTabs(nextTabs);
      setActiveTabId(nextActiveId);
      if (activeDraft) {
        applyRestoredDraft(activeDraft);
        setSaveNotice('Макет восстановлен из IndexedDB');
      }
      setDraftReady(true);
    };

    init().catch(() => {
      if (active) setDraftReady(true);
    });
    return () => {
      active = false;
    };
  }, [applyRestoredDraft]);

  const primaryShowcase = showcases[0];

  const buildDraftPayload = useCallback((): BuilderDraft => {
    const first = showcases[0];
    const second = showcases[1];
    const legacySecondary: SecondaryShowcaseConfig = second
      ? {
          enabled: true,
          mode: second.mode === 'adaptive' ? 'featured' : second.mode,
          height: second.height,
          gapY: second.gapY,
          workshopRows: second.workshopRows,
          title: second.title,
        }
      : {
          enabled: false,
          mode: 'featured',
          height: 340,
          gapY: 92,
          workshopRows: 1,
          title: 'Витрина скриншотов',
        };
    return {
      mode: first.mode,
      workshopRows: first.workshopRows,
      showcaseHeight: first.height,
      secondaryShowcase: legacySecondary,
      background,
      layers: first.scene.layers,
      frameId,
      frameColor,
      frameOpacity,
      layerOrder: first.scene.layerOrder,
      groupFlags: first.scene.groupFlags,
      bgTransform,
      characterAnim: first.scene.characterAnim,
      frameSettings: first.scene.frameSettings,
      effectSettings: first.scene.effectSettings,
      glitchSettings: first.scene.glitchSettings,
      showcases,
      secondaryScene: second?.scene,
      avatarEnabled,
      avatarScene,
      steamAvatar,
      steamAvatarFrame,
      steamProfileMeta,
    };
  }, [
    showcases,
    background,
    frameId,
    frameColor,
    frameOpacity,
    bgTransform,
    avatarEnabled,
    avatarScene,
    steamAvatar,
    steamAvatarFrame,
    steamProfileMeta,
  ]);

  const latestDraftPayloadRef = useRef<BuilderDraft | null>(null);
  const activeTabIdRef = useRef<string>('');
  useEffect(() => {
    activeTabIdRef.current = activeTabId;
  }, [activeTabId]);

  useEffect(() => {
    if (!draftReady || !activeTabId) return;
    const payload = buildDraftPayload();
    latestDraftPayloadRef.current = payload;

    const targetTabId = activeTabId;
    const timer = window.setTimeout(() => {
      saveBuilderTabDraft(targetTabId, payload)
        .then(() => {
          setSaveNotice('Сохранено в браузере (IndexedDB)');
        })
        .catch(() => {});
    }, 150);

    return () => {
      window.clearTimeout(timer);
    };
  }, [draftReady, activeTabId, buildDraftPayload]);

  // Flush the very latest active tab draft immediately when leaving the Builder (e.g., clicking "Превью")
  useEffect(() => {
    return () => {
      if (latestDraftPayloadRef.current && activeTabIdRef.current) {
        void saveBuilderTabDraft(
          activeTabIdRef.current,
          latestDraftPayloadRef.current
        ).catch(() => {});
      }
    };
  }, []);

  const handleSwitchTab = async (tabId: string) => {
    if (!draftReady || tabId === activeTabId) return;
    if (latestDraftPayloadRef.current && activeTabId) {
      await saveBuilderTabDraft(activeTabId, latestDraftPayloadRef.current).catch(() => {});
    }
    const { draft, createdObjectUrls } = await loadBuilderTabDraft(tabId);
    objectUrlsRef.current.push(...createdObjectUrls);
    setActiveTabId(tabId);
    applyRestoredDraft(draft);
    await saveBuilderWorkspaceIndex({ activeTabId: tabId, tabs: presetTabs }).catch(() => {});
    setSaveNotice('Макет переключён');
  };

  const handleCreateNewTab = async () => {
    if (!draftReady || presetTabs.length >= MAX_WORKSPACE_TABS) return;
    if (latestDraftPayloadRef.current && activeTabId) {
      await saveBuilderTabDraft(activeTabId, latestDraftPayloadRef.current).catch(() => {});
    }
    let nextNum = presetTabs.length + 1;
    const existingNames = new Set(presetTabs.map((t) => t.name.trim()));
    while (existingNames.has(`Макет ${nextNum}`)) nextNum += 1;
    const newTab = createDefaultTabMeta(`Макет ${nextNum}`);
    const nextTabs = [...presetTabs, newTab];
    setPresetTabs(nextTabs);
    setActiveTabId(newTab.id);
    applyRestoredDraft(null);
    await saveBuilderWorkspaceIndex({ activeTabId: newTab.id, tabs: nextTabs }).catch(() => {});
    setSaveNotice(`Создан «${newTab.name}»`);
  };

  const handleCloseTab = async (tabId: string) => {
    if (!draftReady) return;
    const idx = presetTabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    await deleteBuilderTabDraft(tabId).catch(() => {});

    if (presetTabs.length === 1) {
      const freshTab = createDefaultTabMeta('Макет 1');
      setPresetTabs([freshTab]);
      setActiveTabId(freshTab.id);
      applyRestoredDraft(null);
      await saveBuilderWorkspaceIndex({ activeTabId: freshTab.id, tabs: [freshTab] }).catch(() => {});
      setSaveNotice('Макет очищен');
      return;
    }

    const nextTabs = presetTabs.filter((t) => t.id !== tabId);
    setPresetTabs(nextTabs);

    if (tabId === activeTabId) {
      const nextActive = nextTabs[Math.max(0, idx - 1)];
      const { draft, createdObjectUrls } = await loadBuilderTabDraft(nextActive.id);
      objectUrlsRef.current.push(...createdObjectUrls);
      setActiveTabId(nextActive.id);
      applyRestoredDraft(draft);
      await saveBuilderWorkspaceIndex({ activeTabId: nextActive.id, tabs: nextTabs }).catch(() => {});
    } else {
      await saveBuilderWorkspaceIndex({ activeTabId, tabs: nextTabs }).catch(() => {});
    }
  };

  const handleCommitRenameTab = async () => {
    if (!renamingTabId) return;
    const trimmed = renamingTabName.trim().slice(0, 32);
    const idToRename = renamingTabId;
    setRenamingTabId(null);
    if (!trimmed) return;
    const nextTabs = presetTabs.map((t) =>
      t.id === idToRename ? { ...t, name: trimmed, updatedAt: Date.now() } : t
    );
    setPresetTabs(nextTabs);
    await saveBuilderWorkspaceIndex({ activeTabId, tabs: nextTabs }).catch(() => {});
  };

  const stackedSlotsMap = useMemo(
    () => getStackedShowcaseSlots(showcases),
    [showcases]
  );

  const primarySlots = useMemo(
    () => stackedSlotsMap.get(primaryShowcase.id) ?? [],
    [stackedSlotsMap, primaryShowcase.id]
  );

  const avatarSlots = useMemo(
    () => getShowcaseSlots('avatar', STEAM_GRID.AVATAR_SIZE, 1),
    []
  );

  const activeShowcaseIndex = useMemo(
    () => (activeZone === 'avatar' ? -1 : showcases.findIndex((s) => s.id === activeZone)),
    [activeZone, showcases]
  );

  const activeShowcase =
    activeShowcaseIndex >= 0 ? showcases[activeShowcaseIndex] : primaryShowcase;

  const activeSlots = useMemo(() => {
    if (activeZone === 'avatar') return avatarSlots;
    return stackedSlotsMap.get(activeShowcase.id) ?? primarySlots;
  }, [activeZone, avatarSlots, stackedSlotsMap, activeShowcase.id, primarySlots]);

  const activeScene: ZoneSceneState =
    activeZone === 'avatar' ? avatarScene : activeShowcase.scene;

  const familyCounts = useMemo(() => {
    const counts: Record<ShowcaseFamily, number> = {
      featured: 0,
      artwork: 0,
      workshop: 0,
    };
    for (const sc of showcases) {
      counts[getShowcaseFamily(sc.mode)] += 1;
    }
    return counts;
  }, [showcases]);

  const updateShowcaseById = useCallback(
    (id: string, updater: (prev: ShowcaseInstance) => ShowcaseInstance) => {
      setShowcases((prev) => prev.map((sc) => (sc.id === id ? updater(sc) : sc)));
    },
    []
  );

  const updateActiveScene = useCallback(
    (updater: (prev: ZoneSceneState) => ZoneSceneState) => {
      if (activeZone === 'avatar') {
        setAvatarScene(updater);
      } else {
        const targetId = showcases.some((s) => s.id === activeZone)
          ? activeZone
          : showcases[0].id;
        setShowcases((prev) =>
          prev.map((sc) =>
            sc.id === targetId ? { ...sc, scene: updater(sc.scene) } : sc
          )
        );
      }
    },
    [activeZone, showcases]
  );

  const setActiveLayers = useCallback(
    (updater: (prev: CanvasLayer[]) => CanvasLayer[]) => {
      updateActiveScene((prev) => ({ ...prev, layers: updater(prev.layers) }));
    },
    [updateActiveScene]
  );

  const setActiveLayerOrder = useCallback(
    (updater: (prev: MainLayerGroupId[]) => MainLayerGroupId[]) => {
      updateActiveScene((prev) => ({ ...prev, layerOrder: updater(prev.layerOrder) }));
    },
    [updateActiveScene]
  );

  const setActiveGroupFlags = useCallback(
    (updater: (prev: LayerGroupFlagsMap) => LayerGroupFlagsMap) => {
      updateActiveScene((prev) => ({ ...prev, groupFlags: updater(prev.groupFlags) }));
    },
    [updateActiveScene]
  );

  const updateActiveCharacterAnim = useCallback(
    (patch: Partial<CharacterAnimSettings>) => {
      updateActiveScene((prev) => ({
        ...prev,
        characterAnim: { ...prev.characterAnim, ...patch },
      }));
    },
    [updateActiveScene]
  );

  const updateActiveFrameSettings = useCallback(
    (patch: Partial<FrameSettings>) => {
      updateActiveScene((prev) => ({
        ...prev,
        frameSettings: { ...prev.frameSettings, ...patch },
      }));
      if (activeShowcase.id === showcases[0].id && activeZone !== 'avatar' && patch.assetId) {
        setFrameId('none');
      }
    },
    [updateActiveScene, activeShowcase.id, showcases, activeZone]
  );

  const resetActiveFrameSettings = useCallback(() => {
    const fresh = createInitialFrameSettings();
    updateActiveScene((prev) => ({ ...prev, frameSettings: fresh }));
  }, [updateActiveScene]);

  const updateActiveEffectSettings = useCallback(
    (patch: Partial<EffectSettings>) => {
      updateActiveScene((prev) => ({
        ...prev,
        effectSettings: { ...prev.effectSettings, ...patch },
      }));
    },
    [updateActiveScene]
  );

  const resetActiveEffectSettings = useCallback(() => {
    const fresh = createInitialEffectSettings();
    updateActiveScene((prev) => ({ ...prev, effectSettings: fresh }));
  }, [updateActiveScene]);

  const updateActiveGlitchSettings = useCallback(
    (patch: Partial<GlitchSettings>) => {
      updateActiveScene((prev) => ({
        ...prev,
        glitchSettings: { ...prev.glitchSettings, ...patch },
      }));
    },
    [updateActiveScene]
  );

  const handleAddShowcase = (nextMode: Exclude<ShowcaseMode, 'avatar'>) => {
    const family = getShowcaseFamily(nextMode);
    if (
      showcases.length >= SHOWCASE_LIMITS.TOTAL ||
      familyCounts[family] >= SHOWCASE_LIMITS.PER_FAMILY
    ) {
      return;
    }
    const created = createShowcaseInstance(nextMode, {
      height: nextMode === 'workshop' ? 360 : 520,
      gapY: 92,
      workshopRows: 1,
    });
    setShowcases((prev) => [...prev, created]);
    setActiveZone(created.id);
    setSelectedLayerId(null);
    setViewMode('full');
    setShowAddShowcaseMenu(false);
    setSaveNotice(`Добавлена витрина: ${created.title}`);
  };

  const handleRemoveShowcase = (id: string) => {
    setShowcases((prev) => {
      if (prev.length <= 1) return prev;
      const idx = prev.findIndex((s) => s.id === id);
      if (idx === -1) return prev;
      const next = prev.filter((s) => s.id !== id);
      if (activeZone === id) {
        setActiveZone(next[Math.max(0, idx - 1)].id);
        setSelectedLayerId(null);
      }
      return next;
    });
  };

  const handleMoveShowcase = (id: string, direction: 'up' | 'down') => {
    setShowcases((prev) => {
      const idx = prev.findIndex((s) => s.id === id);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
      return next;
    });
  };

  const slots = activeSlots;

  const inactiveZones = useMemo(() => {
    const list: Array<{
      id: BuilderZoneId;
      label: string;
      slots: typeof primarySlots;
      scene: ZoneSceneState;
    }> = [];
    showcases.forEach((sc, idx) => {
      if (sc.id === activeZone) return;
      const scSlots = stackedSlotsMap.get(sc.id) ?? [];
      if (scSlots.length === 0) return;
      list.push({
        id: sc.id,
        label: `${idx + 1}. ${sc.title}`,
        slots: scSlots,
        scene: sc.scene,
      });
    });
    if (activeZone !== 'avatar' && (avatarEnabled || avatarScene.layers.length > 0)) {
      list.push({
        id: 'avatar',
        label: 'Аватар',
        slots: avatarSlots,
        scene: avatarScene,
      });
    }
    return list;
  }, [showcases, activeZone, stackedSlotsMap, avatarEnabled, avatarSlots, avatarScene]);

  const bgDisplayHeight = useMemo(
    () => computeBgDisplayHeight(background.naturalWidth, background.naturalHeight),
    [background.naturalWidth, background.naturalHeight]
  );

  const selectedLayer = useMemo(
    () => activeScene.layers.find((l) => l.id === selectedLayerId) ?? null,
    [activeScene.layers, selectedLayerId]
  );

  const sceneIsAnimated = useMemo(() => {
    const check = (s: ZoneSceneState) =>
      isSceneAnimated({
        background,
        frameSettings: s.frameSettings,
        effectSettings: s.effectSettings,
        characterAnim: s.characterAnim,
        glitchSettings: s.glitchSettings,
        layers: s.layers,
        groupFlags: s.groupFlags,
      });
    for (const sc of showcases) {
      if (check(sc.scene)) return true;
    }
    return false;
  }, [background, showcases]);

  const handleBgNaturalSize = useCallback((width: number, height: number) => {
    setBackground((prev) =>
      prev.naturalWidth === width && prev.naturalHeight === height
        ? prev
        : { ...prev, naturalWidth: width, naturalHeight: height }
    );
  }, []);

  useEffect(() => {
    if (activeZone === 'avatar' || activeShowcase.mode !== 'adaptive') return;
    const firstImage = [...activeShowcase.scene.layers]
      .reverse()
      .find((l) => l.type === 'image') as ImageLayer | undefined;
    let nextH: number | null = null;
    if (firstImage && firstImage.naturalWidth > 0) {
      nextH = clampShowcaseHeight(
        (firstImage.naturalHeight / firstImage.naturalWidth) * STEAM_GRID.SHOWCASE_WIDTH
      );
    } else if (background.naturalWidth > 0) {
      nextH = clampShowcaseHeight(
        (background.naturalHeight / background.naturalWidth) * STEAM_GRID.SHOWCASE_WIDTH
      );
    }
    if (nextH !== null && nextH !== activeShowcase.height) {
      updateShowcaseById(activeShowcase.id, (prev) => ({ ...prev, height: nextH! }));
    }
  }, [
    activeZone,
    activeShowcase.id,
    activeShowcase.mode,
    activeShowcase.height,
    activeShowcase.scene.layers,
    background.naturalWidth,
    background.naturalHeight,
    updateShowcaseById,
  ]);

  const handleFitHeightToBg = () => {
    if (activeZone === 'avatar') return;
    const bounds = getShowcaseBounds(activeSlots);
    const target = clampAnyShowcaseHeight(bgDisplayHeight - bounds.y);
    updateShowcaseById(activeShowcase.id, (prev) => ({ ...prev, height: target }));
  };

  const handleSelectDbBackground = (
    item: SteamBackgroundItem & { videoUrl?: string }
  ) => {
    const videoUrl =
      item.videoUrl ||
      (item.type === 'animated' && /\.(webm|mp4|mov)(\?|#|$)/i.test(item.fullUrl)
        ? item.fullUrl
        : undefined);
    const isVideo = Boolean(videoUrl);
    setBackground({
      sourceType: 'db',
      dbId: item.id,
      url: videoUrl || item.imageUrl,
      name: item.name,
      isVideo,
      naturalWidth: 1920,
      naturalHeight: 1080,
    });
    setBgTransform({ x: 0, y: 0, zoom: 1 });
    if (isVideo) setIsVideoPlaying(true);
    setStatusResult(null);
  };

  const handleUploadBackgroundFile = (file: File) => {
    const isVideo =
      file.type.startsWith('video/') || /\.(webm|mp4|mov|ogg)$/i.test(file.name);
    const url = URL.createObjectURL(file);
    trackObjectUrl(url);

    setBackground({
      sourceType: 'file',
      url,
      name: file.name,
      mimeType: file.type,
      isVideo,
      localFile: file,
      naturalWidth: 1920,
      naturalHeight: 1080,
    });
    setBgTransform({ x: 0, y: 0, zoom: 1 });
    setIsVideoPlaying(true);
    setStatusResult(null);
  };

  const handleImportSteamProfile = async (
    selection: SteamProfileImportSelection
  ) => {
    const {
      profile,
      includeBackground,
      includeAvatar,
      includeAvatarFrame,
      includeProfileMeta,
      selectedShowcases,
      replaceExisting,
    } = selection;

    if (includeBackground && profile.background) {
      const bg = profile.background;
      const proxiedBgUrl = buildSteamMediaProxyUrl(bg.url);
      setBackground({
        sourceType: 'url',
        url: proxiedBgUrl,
        name: bg.name,
        isVideo: bg.isVideo,
        naturalWidth: 1920,
        naturalHeight: 1080,
      });
      setBgTransform({ x: 0, y: 0, zoom: 1 });
      if (bg.isVideo) setIsVideoPlaying(true);
    }

    if (includeAvatar && profile.avatar) {
      const avUrl = buildSteamMediaProxyUrl(profile.avatar.url);
      setSteamAvatar({
        id: `profile-avatar-${Date.now()}`,
        name: `Аватар ${profile.personaName}`,
        appid: 0,
        defid: 0,
        gifUrl: avUrl,
        staticUrl: avUrl,
        pricePoints: 0,
        pointsShopUrl: profile.profileUrl,
        game: profile.personaName,
      });
      setAvatarEnabled(true);
    }

    if (includeAvatarFrame && profile.avatarFrame) {
      const frameUrl = buildSteamMediaProxyUrl(profile.avatarFrame.url);
      setSteamAvatarFrame({
        id: `profile-frame-${Date.now()}`,
        name: `Рамка ${profile.personaName}`,
        appid: 0,
        defid: 0,
        frameUrl,
        staticUrl: frameUrl,
        isAnimated: profile.avatarFrame.isAnimated,
        pricePoints: 0,
        pointsShopUrl: profile.profileUrl,
        game: profile.personaName,
      });
      setAvatarEnabled(true);
    }

    if (includeProfileMeta) {
      setSteamProfileMeta({
        personaName: profile.personaName,
        level: profile.level,
        summary: profile.summary,
        badge: profile.badge
          ? {
              name: profile.badge.name,
              iconUrl: buildSteamMediaProxyUrl(profile.badge.iconUrl),
              xp: profile.badge.xp,
            }
          : null,
      });
    }

    if (selectedShowcases.length > 0) {
      const baseList = replaceExisting ? [] : [...showcasesRef.current];
      const counts: Record<ShowcaseFamily, number> = {
        featured: baseList.filter((s) => getShowcaseFamily(s.mode) === 'featured').length,
        artwork: baseList.filter((s) => getShowcaseFamily(s.mode) === 'artwork').length,
        workshop: baseList.filter((s) => getShowcaseFamily(s.mode) === 'workshop').length,
      };

      const draftShowcases: Array<{
        instance: ShowcaseInstance;
        loadedItems: Array<{
          label: string;
          url: string;
          blob: Blob;
          mimeType: string;
          isAnimatedGif: boolean;
          natW: number;
          natH: number;
          slotIndex: number;
        }>;
      }> = [];

      for (const entry of selectedShowcases) {
        if (baseList.length + draftShowcases.length >= SHOWCASE_LIMITS.TOTAL) break;
        const sc = entry.showcase;
        const fam = getShowcaseFamily(sc.mode);
        if (counts[fam] >= SHOWCASE_LIMITS.PER_FAMILY) continue;

        const chosenItems = sc.items.filter((i) => entry.itemIds.includes(i.id));
        const loadedItems: (typeof draftShowcases)[number]['loadedItems'] = [];

        for (const item of chosenItems) {
          const fetched = await fetchSteamMediaAsBlob(item.url);
          if (!fetched) continue;
          const objUrl = URL.createObjectURL(fetched.blob);
          trackObjectUrl(objUrl);
          const dims = await readImageDimensions(objUrl);
          loadedItems.push({
            label: item.label,
            url: objUrl,
            blob: fetched.blob,
            mimeType: fetched.mimeType,
            isAnimatedGif: fetched.isAnimatedGif,
            natW: dims.width,
            natH: dims.height,
            slotIndex: item.slotIndex,
          });
        }

        if (loadedItems.length === 0) continue;

        // Pick best showcase height from the primary imported image aspect ratio
        let desiredHeight: number = STEAM_GRID.DEFAULT_HEIGHT;
        if (sc.mode === 'featured') {
          const first = loadedItems[0];
          desiredHeight = clampAnyShowcaseHeight(
            Math.round((first.natH / Math.max(1, first.natW)) * STEAM_GRID.SHOWCASE_WIDTH)
          );
        } else if (sc.mode === 'artwork') {
          const first = loadedItems[0];
          desiredHeight = clampAnyShowcaseHeight(
            Math.round((first.natH / Math.max(1, first.natW)) * 506)
          );
        } else if (sc.mode === 'workshop') {
          desiredHeight = sc.workshopRows * 119 + Math.max(0, sc.workshopRows - 1) * 8;
        }

        const instance = createShowcaseInstance(sc.mode, {
          title: sc.title,
          height: desiredHeight,
          gapY: baseList.length + draftShowcases.length === 0 ? 0 : 92,
          workshopRows: sc.workshopRows,
        });
        counts[fam] += 1;
        draftShowcases.push({ instance, loadedItems });
      }

      if (draftShowcases.length > 0) {
        const nextList = [...baseList, ...draftShowcases.map((d) => d.instance)];
        const positionedMap = getStackedShowcaseSlots(nextList);

        const finalized = nextList.map((sc) => {
          const matched = draftShowcases.find((d) => d.instance.id === sc.id);
          if (!matched) return sc;
          const targetSlots = positionedMap.get(sc.id) ?? [];

          const layers: ImageLayer[] = [];
          let rightStackY = targetSlots[1]?.y ?? targetSlots[0]?.y ?? STEAM_GRID.SHOWCASE_Y;

          matched.loadedItems.forEach((it, idx) => {
            const slot = targetSlots[idx] ?? targetSlots[0];
            let x = slot ? Math.round(slot.x + slot.width / 2) : STEAM_GRID.SHOWCASE_X + 253;
            let y = slot ? Math.round(slot.y + slot.height / 2) : STEAM_GRID.SHOWCASE_Y + 250;
            let w = slot ? slot.width : it.natW;
            let h = slot ? slot.height : it.natH;

            if (sc.mode === 'artwork' && idx >= 1 && targetSlots[1]) {
              const sideW = 100;
              const sideH =
                matched.loadedItems.length === 2
                  ? targetSlots[1].height
                  : Math.max(40, Math.round((it.natH / Math.max(1, it.natW)) * sideW));
              x = Math.round(targetSlots[1].x + sideW / 2);
              y = Math.round(rightStackY + sideH / 2);
              w = sideW;
              h = sideH;
              rightStackY += sideH + 11;
            }

            layers.push({
              id: makeLayerId('img'),
              name: it.label,
              type: 'image',
              src: it.url,
              x,
              y,
              width: w,
              height: h,
              scaleX: 1,
              scaleY: 1,
              flipX: false,
              rotation: 0,
              opacity: 1,
              visible: true,
              locked: false,
              naturalWidth: it.natW,
              naturalHeight: it.natH,
              localBlob: it.blob,
              mimeType: it.mimeType,
              isAnimatedGif: it.isAnimatedGif,
              cropX: 0,
              cropY: 0,
              cropW: 1,
              cropH: 1,
              charEffect: 'none',
              charEffectColor: 'auto',
              charEffectStrength: 100,
              fitToBg: false,
              brightness: 1,
              contrast: 1,
              hue: 0,
              saturation: 1,
              sourceSliceFormat: {
                mode: sc.mode,
                workshopRows: sc.workshopRows,
                showcaseHeight: sc.height,
                slotIndex: idx,
                slotId: slot?.id,
                slotCount: matched.loadedItems.length,
              },
            });
          });

          return {
            ...sc,
            scene: { ...sc.scene, layers },
          };
        });

        setShowcases(finalized);
        setActiveZone(draftShowcases[0].instance.id);
        setSelectedLayerId(null);
      }
    }

    setViewMode('full');
    setStatusResult(null);
    // Rename generic tab to the imported Steam persona name for easy recognition
    if (activeTabId) {
      const currentTab = presetTabs.find((t) => t.id === activeTabId);
      if (currentTab && /^Макет \d+$/.test(currentTab.name.trim())) {
        const nextName = profile.personaName.trim().slice(0, 28) || currentTab.name;
        const nextTabs = presetTabs.map((t) =>
          t.id === activeTabId ? { ...t, name: nextName, updatedAt: Date.now() } : t
        );
        setPresetTabs(nextTabs);
        void saveBuilderWorkspaceIndex({ activeTabId, tabs: nextTabs });
      }
    }
    setSaveNotice(`Импортирован профиль «${profile.personaName}»`);
  };

  const handleApplyBackgroundUrl = (url: string, isVideo: boolean) => {
    setBackground({
      sourceType: 'url',
      url,
      name: url.split('/').pop() || 'Фон по ссылке',
      isVideo,
      naturalWidth: 1920,
      naturalHeight: 1080,
    });
    setBgTransform({ x: 0, y: 0, zoom: 1 });
    setIsVideoPlaying(true);
    setStatusResult(null);
  };

  const handleClearBackground = () => {
    setBackground({
      sourceType: 'url',
      url: '',
      name: 'Пустой фон',
      isVideo: false,
      naturalWidth: 1920,
      naturalHeight: 1080,
    });
    setBgTransform({ x: 0, y: 0, zoom: 1 });
  };

  const addImageLayerFromSource = useCallback(
    async (
      src: string,
      name: string,
      localBlob?: Blob,
      mimeType?: string,
      knownAnimatedGif?: boolean
    ) => {
      const dims = await readImageDimensions(src);
      let isAnimatedGif = Boolean(knownAnimatedGif);
      if (!isAnimatedGif && (isLikelyGifUrl(src, mimeType, name) || (localBlob && /gif/i.test(localBlob.type)))) {
        const decoded = await loadAnimatedGif(src, { blob: localBlob, mimeType, name });
        isAnimatedGif = Boolean(decoded && decoded.frames.length > 1);
      }

      const bounds = getShowcaseBounds(slots);
      const maxW = Math.min(bounds.width * 0.92, 540);
      const maxH = Math.min(bounds.height * 0.92, 740);
      const ratio = Math.min(maxW / dims.width, maxH / dims.height, 1);
      const w = Math.max(40, Math.round(dims.width * ratio));
      const h = Math.max(40, Math.round(dims.height * ratio));

      const newLayer: ImageLayer = {
        id: makeLayerId('img'),
        name,
        type: 'image',
        src,
        x: Math.round(bounds.x + bounds.width / 2),
        y: Math.round(bounds.y + bounds.height / 2),
        width: w,
        height: h,
        scaleX: 1,
        scaleY: 1,
        flipX: false,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        naturalWidth: dims.width,
        naturalHeight: dims.height,
        localBlob,
        mimeType: mimeType || localBlob?.type,
        isAnimatedGif,
        cropX: 0,
        cropY: 0,
        cropW: 1,
        cropH: 1,
        charEffect: 'none',
        charEffectColor: 'auto',
        charEffectStrength: 100,
        fitToBg: false,
        brightness: 1,
        contrast: 1,
        hue: 0,
        saturation: 1,
      };

      setActiveLayers((prev) => [...prev, newLayer]);
      setSelectedLayerId(newLayer.id);
      setActiveTab('character');

      if (activeZone !== 'avatar' && activeShowcase.mode === 'adaptive') {
        updateShowcaseById(activeShowcase.id, (prev) => ({
          ...prev,
          height: clampShowcaseHeight(
            (dims.height / dims.width) * STEAM_GRID.SHOWCASE_WIDTH
          ),
        }));
      }
    },
    [slots, setActiveLayers, activeZone, activeShowcase.mode, activeShowcase.id, updateShowcaseById]
  );

  const showcasesRef = useRef<ShowcaseInstance[]>(showcases);
  useEffect(() => {
    showcasesRef.current = showcases;
  }, [showcases]);

  // Consume batch of sliced fragments OR single image/GIF handed off from Media Slicer
  useEffect(() => {
    if (!draftReady) return;

    const batch = consumeBuilderShowcaseBatchHandoff();
    if (batch && batch.slots.length > 0) {
      const targetFamily = getShowcaseFamily(batch.mode);
      const minSrcY = Math.min(...batch.slots.map((s) => s.slotY));

      const prev = showcasesRef.current;
      const nextList = [...prev];
      let targetIndex = -1;

      const firstEmpty = prev.length === 1 && prev[0].scene.layers.length === 0;
      const famCount = prev.filter(
        (sc) => getShowcaseFamily(sc.mode) === targetFamily
      ).length;

      if (firstEmpty) {
        targetIndex = 0;
        nextList[0] = {
          ...nextList[0],
          mode: batch.mode,
          title: getDefaultShowcaseTitle(batch.mode),
          height: clampAnyShowcaseHeight(batch.showcaseHeight),
          workshopRows: batch.workshopRows,
        };
      } else if (
        prev.length < SHOWCASE_LIMITS.TOTAL &&
        famCount < SHOWCASE_LIMITS.PER_FAMILY
      ) {
        const added = createShowcaseInstance(batch.mode, {
          height: batch.showcaseHeight,
          gapY: 92,
          workshopRows: batch.workshopRows,
        });
        nextList.push(added);
        targetIndex = nextList.length - 1;
      } else {
        const existingIdx = prev.findIndex(
          (sc) => getShowcaseFamily(sc.mode) === targetFamily
        );
        targetIndex = existingIdx >= 0 ? existingIdx : 0;
        nextList[targetIndex] = {
          ...nextList[targetIndex],
          mode: batch.mode,
          height: clampAnyShowcaseHeight(batch.showcaseHeight),
          workshopRows: batch.workshopRows,
        };
      }

      const targetShowcase = nextList[targetIndex];
      const positionedMap = getStackedShowcaseSlots(nextList);
      const targetSlots = positionedMap.get(targetShowcase.id) ?? [];
      const targetTop =
        targetSlots.length > 0
          ? Math.min(...targetSlots.map((s) => s.y))
          : STEAM_GRID.SHOWCASE_Y;
      const shiftY = targetTop - minSrcY;

      const addedLayers: ImageLayer[] = batch.slots.map((slot, idx) => {
        const url = URL.createObjectURL(slot.blob);
        trackObjectUrl(url);
        const mimeType =
          slot.blob.type || (slot.isAnimatedGif ? 'image/gif' : 'image/png');
        const matchedSlot =
          (slot.slotId
            ? targetSlots.find((s) => s.id === slot.slotId)
            : undefined) ??
          (slot.slotIndex !== undefined ? targetSlots[slot.slotIndex] : undefined) ??
          targetSlots[idx];
        const cx = matchedSlot
          ? Math.round(matchedSlot.x + matchedSlot.width / 2)
          : Math.round(slot.slotX + slot.width / 2);
        const cy = matchedSlot
          ? Math.round(matchedSlot.y + matchedSlot.height / 2)
          : Math.round(slot.slotY + shiftY + slot.height / 2);
        const lw = matchedSlot ? matchedSlot.width : slot.width;
        const lh = matchedSlot ? matchedSlot.height : slot.height;
        return {
          id: makeLayerId('img'),
          name: slot.name,
          type: 'image',
          src: url,
          x: cx,
          y: cy,
          width: lw,
          height: lh,
          scaleX: 1,
          scaleY: 1,
          flipX: false,
          rotation: 0,
          opacity: 1,
          visible: true,
          locked: false,
          naturalWidth: slot.width,
          naturalHeight: slot.height,
          localBlob: slot.blob,
          mimeType,
          isAnimatedGif: slot.isAnimatedGif,
          cropX: 0,
          cropY: 0,
          cropW: 1,
          cropH: 1,
          charEffect: 'none',
          charEffectColor: 'auto',
          charEffectStrength: 100,
          fitToBg: false,
          brightness: 1,
          contrast: 1,
          hue: 0,
          saturation: 1,
          sourceSliceFormat: {
            mode: batch.mode,
            workshopRows: batch.workshopRows,
            showcaseHeight: clampAnyShowcaseHeight(batch.showcaseHeight),
            slotIndex: slot.slotIndex ?? idx,
            slotId: slot.slotId ?? matchedSlot?.id,
            slotCount: batch.slots.length,
          },
        };
      });

      nextList[targetIndex] = {
        ...targetShowcase,
        scene: {
          ...targetShowcase.scene,
          layers: [...targetShowcase.scene.layers, ...addedLayers],
        },
      };

      setShowcases(nextList);
      setActiveZone(targetShowcase.id);
      setSelectedLayerId(addedLayers[0]?.id ?? null);
      setActiveTab('character');
      setViewMode('full');
      setSaveNotice(`Перенесена витрина из нарезки (${addedLayers.length} слот.)`);
      return;
    }

    const handoff = consumeBuilderImageHandoff();
    if (!handoff) return;
    const url = URL.createObjectURL(handoff.blob);
    trackObjectUrl(url);
    const mimeType = handoff.blob.type || (handoff.isAnimatedGif ? 'image/gif' : 'image/png');

    if (handoff.sourceSliceFormat) {
      const fmt = handoff.sourceSliceFormat;
      const targetFamily = getShowcaseFamily(fmt.mode);
      const prev = showcasesRef.current;
      const nextList = [...prev];
      const firstEmpty = prev.length === 1 && prev[0].scene.layers.length === 0;
      const famCount = prev.filter(
        (sc) => getShowcaseFamily(sc.mode) === targetFamily
      ).length;
      const activeIdx = prev.findIndex((sc) => sc.id === activeZone);

      let targetIndex = activeIdx >= 0 ? activeIdx : 0;
      if (firstEmpty) {
        targetIndex = 0;
        nextList[0] = {
          ...nextList[0],
          mode: fmt.mode,
          title: getDefaultShowcaseTitle(fmt.mode),
          height: clampAnyShowcaseHeight(fmt.showcaseHeight),
          workshopRows: fmt.workshopRows,
        };
      } else if (
        targetIndex >= 0 &&
        (getShowcaseFamily(nextList[targetIndex].mode) === targetFamily ||
          famCount < SHOWCASE_LIMITS.PER_FAMILY) &&
        nextList[targetIndex].scene.layers.length === 0
      ) {
        nextList[targetIndex] = {
          ...nextList[targetIndex],
          mode: fmt.mode,
          title: getDefaultShowcaseTitle(fmt.mode),
          height: clampAnyShowcaseHeight(fmt.showcaseHeight),
          workshopRows: fmt.workshopRows,
        };
      } else if (
        nextList[targetIndex].mode !== fmt.mode &&
        prev.length < SHOWCASE_LIMITS.TOTAL &&
        famCount < SHOWCASE_LIMITS.PER_FAMILY
      ) {
        const added = createShowcaseInstance(fmt.mode, {
          height: fmt.showcaseHeight,
          gapY: 92,
          workshopRows: fmt.workshopRows,
        });
        nextList.push(added);
        targetIndex = nextList.length - 1;
      }

      const targetShowcase = nextList[targetIndex];
      const positionedMap = getStackedShowcaseSlots(nextList);
      const targetSlots = positionedMap.get(targetShowcase.id) ?? [];
      const matchedSlot =
        (fmt.slotId ? targetSlots.find((s) => s.id === fmt.slotId) : undefined) ??
        (fmt.slotIndex !== undefined ? targetSlots[fmt.slotIndex] : undefined) ??
        targetSlots[0];
      const bounds = getShowcaseBounds(targetSlots);

      const newLayer: ImageLayer = {
        id: makeLayerId('img'),
        name: handoff.name,
        type: 'image',
        src: url,
        x: matchedSlot
          ? Math.round(matchedSlot.x + matchedSlot.width / 2)
          : Math.round(bounds.x + bounds.width / 2),
        y: matchedSlot
          ? Math.round(matchedSlot.y + matchedSlot.height / 2)
          : Math.round(bounds.y + bounds.height / 2),
        width: matchedSlot ? matchedSlot.width : handoff.width,
        height: matchedSlot ? matchedSlot.height : handoff.height,
        scaleX: 1,
        scaleY: 1,
        flipX: false,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        naturalWidth: handoff.width,
        naturalHeight: handoff.height,
        localBlob: handoff.blob,
        mimeType,
        isAnimatedGif: handoff.isAnimatedGif,
        cropX: 0,
        cropY: 0,
        cropW: 1,
        cropH: 1,
        charEffect: 'none',
        charEffectColor: 'auto',
        charEffectStrength: 100,
        fitToBg: false,
        brightness: 1,
        contrast: 1,
        hue: 0,
        saturation: 1,
        sourceSliceFormat: {
          ...fmt,
          showcaseHeight: clampAnyShowcaseHeight(fmt.showcaseHeight),
        },
      };

      nextList[targetIndex] = {
        ...targetShowcase,
        scene: {
          ...targetShowcase.scene,
          layers: [...targetShowcase.scene.layers, newLayer],
        },
      };

      setShowcases(nextList);
      setActiveZone(targetShowcase.id);
      setSelectedLayerId(newLayer.id);
      setActiveTab('character');
      setViewMode('full');
      setSaveNotice(`Добавлено из нарезки: ${handoff.name}`);
      return;
    }

    void addImageLayerFromSource(url, handoff.name, handoff.blob, mimeType, handoff.isAnimatedGif);
    setSaveNotice(`Добавлено из нарезки: ${handoff.name}`);
  }, [draftReady, activeZone, trackObjectUrl, addImageLayerFromSource]);

  const handleUploadImageLayer = (file: File) => {
    const url = URL.createObjectURL(file);
    trackObjectUrl(url);
    void addImageLayerFromSource(url, file.name, file, file.type);
  };

  const handleAddImageLayerUrl = (url: string) => {
    const name = url.split('/').pop() || 'Изображение';
    void addImageLayerFromSource(url, name);
  };

  const handleAddTextLayer = (
    text: string,
    opts: {
      fontFamily: string;
      fontSize: number;
      fontStyle: 'normal' | 'bold';
      fill: string;
      shadowEnabled: boolean;
      shadowColor: string;
      shadowBlur: number;
      letterSpacing: number;
      orientation: 'horizontal' | 'stacked' | 'vertical';
      animMode: TextLayer['animMode'];
      animIntensity: number;
    }
  ) => {
    const bounds = getShowcaseBounds(slots);
    const newLayer: TextLayer = {
      id: makeLayerId('txt'),
      name: text,
      type: 'text',
      text,
      x: Math.round(bounds.x + bounds.width / 2),
      y: Math.round(bounds.y + bounds.height / 2),
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      scaleX: 1,
      scaleY: 1,
      ...opts,
    };
    setActiveLayers((prev) => [...prev, newLayer]);
    setSelectedLayerId(newLayer.id);
    setActiveTab('text');
  };

  const handleUpdateLayer = useCallback(
    (id: string, patch: Partial<CanvasLayer>) => {
      setActiveLayers((prev) =>
        prev.map((layer) =>
          layer.id === id ? ({ ...layer, ...patch } as CanvasLayer) : layer
        )
      );
    },
    [setActiveLayers]
  );

  const handleMoveGroup = (id: MainLayerGroupId, direction: 'up' | 'down') => {
    setActiveLayerOrder((prev) => {
      const idx = prev.indexOf(id);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const handleReorderGroups = (fromId: MainLayerGroupId, toId: MainLayerGroupId) => {
    if (fromId === toId) return;
    setActiveLayerOrder((prev) => {
      const fromIdx = prev.indexOf(fromId);
      const toIdx = prev.indexOf(toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const handleToggleGroupVisible = (id: MainLayerGroupId) => {
    setActiveGroupFlags((prev) => ({
      ...prev,
      [id]: { ...prev[id], visible: !prev[id].visible },
    }));
  };

  const handleToggleGroupLocked = (id: MainLayerGroupId) => {
    setActiveGroupFlags((prev) => ({
      ...prev,
      [id]: { ...prev[id], locked: !prev[id].locked },
    }));
  };

  const handleSelectGroupTab = (id: MainLayerGroupId) => {
    setActiveTab(id);
  };

  const handleMoveLayer = (id: string, direction: 'up' | 'down') => {
    setActiveLayers((prev) => {
      const idx = prev.findIndex((l) => l.id === id);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const handleReorderLayers = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    setActiveLayers((prev) => {
      const fromIdx = prev.findIndex((l) => l.id === fromId);
      const toIdx = prev.findIndex((l) => l.id === toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const handleToggleVisible = (id: string) => {
    setActiveLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l))
    );
  };

  const handleToggleLocked = (id: string) => {
    setActiveLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l))
    );
    if (selectedLayerId === id) {
      setSelectedLayerId(null);
    }
  };

  const handleDeleteLayer = (id: string) => {
    setActiveLayers((prev) => prev.filter((l) => l.id !== id));
    if (selectedLayerId === id) {
      setSelectedLayerId(null);
    }
  };

  const handleAlignSelectedLayer = (
    alignment:
      | 'left'
      | 'center-h'
      | 'right'
      | 'top'
      | 'center-v'
      | 'bottom'
      | 'center'
      | 'fit-height'
  ) => {
    const target =
      selectedLayer ??
      [...activeScene.layers].reverse().find((l) => l.type === 'image') ??
      null;
    if (!target) return;
    const bounds = getShowcaseBounds(slots);

    if (alignment === 'fit-height' && target.type === 'image') {
      const scale = Number((bounds.height / Math.max(1, target.height)).toFixed(3));
      handleUpdateLayer(target.id, {
        scaleX: scale,
        scaleY: scale,
        x: Math.round(bounds.x + bounds.width / 2),
        y: Math.round(bounds.y + bounds.height / 2),
      });
      return;
    }

    const halfW =
      target.type === 'image'
        ? (target.width * Math.abs(target.scaleX)) / 2
        : 40;
    const halfH =
      target.type === 'image'
        ? (target.height * Math.abs(target.scaleY)) / 2
        : target.fontSize / 2;

    const patch: Partial<CanvasLayer> = {};
    if (alignment === 'left') patch.x = Math.round(bounds.x + halfW);
    else if (alignment === 'center-h' || alignment === 'center') {
      patch.x = Math.round(bounds.x + bounds.width / 2);
    } else if (alignment === 'right') {
      patch.x = Math.round(bounds.x + bounds.width - halfW);
    }

    if (alignment === 'top') patch.y = Math.round(bounds.y + halfH);
    else if (alignment === 'center-v' || alignment === 'center') {
      patch.y = Math.round(bounds.y + bounds.height / 2);
    } else if (alignment === 'bottom') {
      patch.y = Math.round(bounds.y + bounds.height - halfH);
    }

    handleUpdateLayer(target.id, patch);
  };

  const handleResetSelectedImageSize = () => {
    const target =
      selectedLayer?.type === 'image'
        ? selectedLayer
        : ([...activeScene.layers].reverse().find((l) => l.type === 'image') ?? null);
    if (!target || target.type !== 'image') return;
    handleUpdateLayer(target.id, {
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      flipX: false,
    });
  };

  const handleExportClick = async () => {
    setExportProgress({ percent: 2, label: 'Подготовка рендера...' });
    setStatusResult(null);
    try {
      const extraZones: Array<{
        id: BuilderZoneId;
        label: string;
        slots: typeof primarySlots;
        scene: ZoneSceneState;
      }> = [];

      showcases.slice(1).forEach((sc, i) => {
        const scSlots = stackedSlotsMap.get(sc.id) ?? [];
        if (scSlots.length > 0) {
          extraZones.push({
            id: sc.id,
            label: `${i + 2}. ${sc.title}`,
            slots: scSlots,
            scene: sc.scene,
          });
        }
      });

      if (avatarEnabled || avatarScene.layers.length > 0) {
        extraZones.push({
          id: 'avatar',
          label: 'Аватар профиля (184×184)',
          slots: avatarSlots,
          scene: avatarScene,
        });
      }

      const first = showcases[0];
      const zipName = `showcaselab-${first.mode}.zip`;
      const result = await exportStudioToZip({
        slots: primarySlots,
        zipFilename: zipName,
        mode: first.mode,
        workshopRows: first.workshopRows,
        background,
        bgTransform,
        layers: first.scene.layers,
        layerOrder: first.scene.layerOrder,
        groupFlags: first.scene.groupFlags,
        characterAnim: first.scene.characterAnim,
        frameSettings: first.scene.frameSettings,
        effectSettings: first.scene.effectSettings,
        glitchSettings: first.scene.glitchSettings,
        extraZones,
        onProgress: (percent, label) => setExportProgress({ percent, label }),
      });

      const overCount = result.files.filter((f) => f.overLimit).length;
      setStatusResult({
        type: 'success',
        isGif: result.isGif,
        files: result.files,
        text: result.isGif
          ? `Скачан анимированный архив ${zipName} (${result.files.length} файл(а)).${
              overCount > 0
                ? ` Внимание: ${overCount} файл(а) превышают лимит Steam 5 МБ.`
                : ''
            }`
          : `Скачан статичный архив ${zipName} (${result.files.length} PNG).`,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Неизвестная ошибка экспорта.';
      setStatusResult({
        type: 'error',
        text: `Не удалось экспортировать витрину: ${message} Если используется внешний URL, проверьте CORS или загрузите файл с ПК.`,
      });
    } finally {
      window.setTimeout(() => setExportProgress(null), 500);
    }
  };

  const handleResetProject = async () => {
    const fresh = createInitialShowcases();
    setShowcases(fresh);
    setBackground(createInitialBackground());
    setBgTransform({ x: 0, y: 0, zoom: 1 });
    setSelectedLayerId(null);
    setAvatarScene(createEmptyZoneScene());
    setAvatarEnabled(false);
    setSteamAvatar(null);
    setActiveZone(fresh[0].id);
    setFrameId('none');
    setFrameColor('#66c0f4');
    setFrameOpacity(0.9);
    setStatusResult(null);
    setShowSettingsDrawer(false);
    if (activeTabId) {
      await deleteBuilderTabDraft(activeTabId).catch(() => {});
    }
    setSaveNotice('Текущий макет очищен');
  };

  const isExporting = exportProgress !== null;
  const anyOverLimit = statusResult?.files?.some((f) => f.overLimit) ?? false;

  return (
    <div className="space-y-3">
      {/* Portal key Builder actions straight into the main TopBar next to "Превью" */}
      {topbarSlotEl &&
        createPortal(
          <>
            <span
              title={saveNotice}
              className="hidden xl:inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-[#22c55e] whitespace-nowrap"
            >
              <CloudCheck className="h-3.5 w-3.5" />
            </span>

            <button
              type="button"
              onClick={() => setShowProfileImportModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#66c0f4]/35 bg-[#66c0f4]/10 px-2.5 sm:px-3 py-2 text-xs font-medium text-[#d7eefc] hover:bg-[#66c0f4]/20 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Извлечь фон, аватар и витрины из открытого профиля Steam"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#66c0f4]" />
              <span className="hidden md:inline">Импорт профиля</span>
            </button>

            <button
              type="button"
              onClick={() => setShowShareModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1c1c1f] px-2.5 sm:px-3 py-2 text-xs font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Поделиться пресетом или экспортировать пакет"
            >
              <Share2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Поделиться</span>
            </button>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => void handleExportClick()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 sm:px-3.5 py-2 text-xs font-semibold text-[#0d0d0f] hover:bg-neutral-200 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Скачать нарезанные PNG/GIF архивом .zip"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isExporting ? `${exportProgress.percent}%` : 'Скачать макет'}
              </span>
            </button>
          </>,
          topbarSlotEl
        )}

      {/* Browser-style Preset Tabs Bar (up to 8 independent local layouts in IndexedDB) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#141416] px-2.5 py-1.5">
        <div
          role="tablist"
          aria-label="Вкладки макетов конструктора"
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0"
        >
          {presetTabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const isRenaming = renamingTabId === tab.id;
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                onDoubleClick={() => {
                  setRenamingTabId(tab.id);
                  setRenamingTabName(tab.name);
                }}
                title="Двойной клик — переименовать макет"
                className={`group inline-flex shrink-0 items-center gap-1 rounded-lg border pl-2.5 pr-1 py-1 text-xs transition-colors ${
                  isActive
                    ? 'border-white/25 bg-[#232328] text-white font-semibold shadow-sm'
                    : 'border-transparent bg-white/[0.03] text-[#a1a1aa] hover:bg-white/[0.07] hover:text-white'
                }`}
              >
                {isRenaming ? (
                  <input
                    autoFocus
                    type="text"
                    value={renamingTabName}
                    onChange={(e) => setRenamingTabName(e.target.value)}
                    onBlur={() => void handleCommitRenameTab()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleCommitRenameTab();
                      } else if (e.key === 'Escape') {
                        setRenamingTabId(null);
                      }
                    }}
                    className="w-24 rounded bg-[#0d0d0f] px-1.5 py-0.5 text-xs font-medium text-white outline-none ring-1 ring-[#66c0f4]"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleSwitchTab(tab.id)}
                    className="max-w-[140px] truncate text-left cursor-pointer"
                  >
                    {tab.name}
                  </button>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleCloseTab(tab.id);
                  }}
                  title={
                    presetTabs.length === 1
                      ? 'Очистить макет'
                      : `Закрыть вкладку «${tab.name}»`
                  }
                  aria-label={`Закрыть ${tab.name}`}
                  className="rounded p-0.5 text-[#71717a] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            disabled={presetTabs.length >= MAX_WORKSPACE_TABS}
            onClick={() => void handleCreateNewTab()}
            title={
              presetTabs.length >= MAX_WORKSPACE_TABS
                ? `Достигнут лимит вкладок (${MAX_WORKSPACE_TABS})`
                : 'Создать новый макет'
            }
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-dashed border-white/[0.14] px-2 py-1 text-xs font-medium text-[#d4d4d8] hover:border-white/35 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Новый</span>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2 text-[10px] sm:text-[11px] text-[#71717a]">
          <span className="font-mono text-[#a1a1aa]">
            {presetTabs.length}/{MAX_WORKSPACE_TABS}
          </span>
          <span className="hidden md:inline text-white/15">|</span>
          <span
            className="hidden md:inline"
            title="Макеты и файлы сохраняются локально в базе браузера IndexedDB. Они не исчезают по таймеру, но удаляются при очистке данных сайта / кэша браузера или после закрытия окна инкогнито."
          >
            Автосохранение в браузере (IndexedDB) — удаляется при очистке данных сайта
          </span>
        </div>
      </div>

      {/* Hidden input for "+ Добавить новый слой -> Изображение" */}
      <input
        ref={quickImgFileRef}
        type="file"
        accept="image/*,.gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleUploadImageLayer(file);
          e.target.value = '';
        }}
      />

      {/* Main 3-column Obsidian Studio matching reference */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[384px_minmax(0,1fr)_260px] items-start">
        {/* LEFT: 5-Tab Tool Panel */}
        <div className="order-2 xl:order-1">
          <StudioLeftPanel
            activeTab={activeTab}
            onTabChange={setActiveTab}
            activeZone={activeZone}
            steamAvatar={steamAvatar ?? null}
            steamAvatarFrame={steamAvatarFrame ?? null}
            onSelectSteamAvatar={(avatar) => {
              setSteamAvatar(avatar);
              setAvatarEnabled(true);
            }}
            onClearSteamAvatar={() => setSteamAvatar(null)}
            onSelectSteamAvatarFrame={(frame) => {
              setSteamAvatarFrame(frame);
              setAvatarEnabled(true);
            }}
            onClearSteamAvatarFrame={() => setSteamAvatarFrame(null)}
            background={background}
            bgTransform={bgTransform}
            bgLocked={activeScene.groupFlags.background.locked}
            isVideoPlaying={isVideoPlaying}
            onToggleVideoPlay={() => setIsVideoPlaying((p) => !p)}
            onSelectDbBackground={handleSelectDbBackground}
            onUploadBackgroundFile={handleUploadBackgroundFile}
            onApplyBackgroundUrl={handleApplyBackgroundUrl}
            onClearBackground={handleClearBackground}
            onChangeBgTransform={(patch) =>
              setBgTransform((prev) => ({ ...prev, ...patch }))
            }
            onResetBgTransform={() => setBgTransform({ x: 0, y: 0, zoom: 1 })}
            onOpenProfileImport={() => setShowProfileImportModal(true)}
            layers={activeScene.layers}
            onUploadImageLayer={handleUploadImageLayer}
            onAddImageLayerUrl={handleAddImageLayerUrl}
            onAddTextLayer={handleAddTextLayer}
            selectedLayer={selectedLayer}
            onUpdateLayer={handleUpdateLayer}
            onAlignSelectedLayer={handleAlignSelectedLayer}
            onResetSelectedImageSize={handleResetSelectedImageSize}
            characterAnim={activeScene.characterAnim}
            onChangeCharacterAnim={updateActiveCharacterAnim}
            frameSettings={activeScene.frameSettings}
            onChangeFrameSettings={updateActiveFrameSettings}
            onResetFrameSettings={resetActiveFrameSettings}
            effectSettings={activeScene.effectSettings}
            onChangeEffectSettings={updateActiveEffectSettings}
            onResetEffectSettings={resetActiveEffectSettings}
            glitchSettings={activeScene.glitchSettings}
            onChangeGlitchSettings={updateActiveGlitchSettings}
          />
        </div>

        {/* CENTER: Unified "Витрина" Card */}
        <div className="order-1 xl:order-2 rounded-2xl border border-white/[0.08] bg-[#141416] p-4 space-y-3.5">
          {/* Clean Workspace Card Header: title + Settings Gear (global actions live in TopBar) */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="font-display text-base font-semibold tracking-tight text-white truncate">
                {presetTabs.find((t) => t.id === activeTabId)?.name ?? 'Витрина'}
              </h1>
              <span className="hidden sm:inline-flex items-center gap-1 rounded-md bg-white/[0.05] px-2 py-0.5 text-[10px] text-[#a1a1aa]">
                <LayoutGrid className="h-3 w-3" aria-hidden="true" />
                <span>{showcases.length}/6 витрин</span>
              </span>
            </div>

            <button
              type="button"
              aria-label="Настройки витрины"
              aria-expanded={showSettingsDrawer}
              onClick={() => setShowSettingsDrawer((s) => !s)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                showSettingsDrawer
                  ? 'border-white bg-white text-[#0d0d0f]'
                  : 'border-white/[0.1] bg-[#1c1c1f] text-[#e4e4e7] hover:border-white/25 hover:text-white'
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Настройки</span>
            </button>
          </div>

          {/* Expandable Settings Popover (Высота / Ряды / Маска / Фокус / Сброс) */}
          {showSettingsDrawer && (
            <div className="rounded-xl border border-white/[0.08] bg-[#1c1c1f] p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                {activeZone !== 'avatar' && (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label
                      htmlFor="showcase-height-input"
                      className="text-xs font-medium text-[#d4d4d8]"
                    >
                      Высота
                    </label>
                    <input
                      type="range"
                      min={120}
                      max={STEAM_GRID.MAX_HEIGHT}
                      step={1}
                      value={activeShowcase.height}
                      disabled={activeShowcase.mode === 'adaptive'}
                      onChange={(e) =>
                        updateShowcaseById(activeShowcase.id, (prev) => ({
                          ...prev,
                          height: clampAnyShowcaseHeight(Number(e.target.value)),
                        }))
                      }
                      className="w-28 sm:w-36 accent-white disabled:opacity-40"
                    />
                    <input
                      id="showcase-height-input"
                      type="number"
                      min={120}
                      max={STEAM_GRID.MAX_HEIGHT}
                      value={activeShowcase.height}
                      disabled={activeShowcase.mode === 'adaptive'}
                      onChange={(e) =>
                        updateShowcaseById(activeShowcase.id, (prev) => ({
                          ...prev,
                          height: clampAnyShowcaseHeight(Number(e.target.value)),
                        }))
                      }
                      className="w-16 rounded-md bg-white px-1.5 py-0.5 text-right font-mono text-xs font-semibold tabular-nums text-[#0d0d0f] disabled:opacity-40"
                    />
                    <button
                      type="button"
                      disabled={activeShowcase.mode === 'adaptive'}
                      onClick={handleFitHeightToBg}
                      className="rounded-lg border border-white/[0.1] bg-[#0d0d0f] px-2.5 py-1 text-[11px] font-medium text-white hover:border-white/30 disabled:opacity-40 cursor-pointer"
                    >
                      Как фон
                    </button>
                  </div>
                )}

                {activeZone !== 'avatar' && activeShowcase.mode === 'workshop' && (
                  <div className="flex items-center gap-1.5 border-l border-white/[0.08] pl-3">
                    <span className="text-xs text-[#a1a1aa]">Ряды:</span>
                    {([1, 2, 3] as WorkshopRows[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() =>
                          updateShowcaseById(activeShowcase.id, (prev) => ({
                            ...prev,
                            workshopRows: r,
                          }))
                        }
                        className={`rounded-md px-2 py-0.5 font-mono text-xs cursor-pointer ${
                          activeShowcase.workshopRows === r
                            ? 'bg-white text-[#0d0d0f] font-semibold'
                            : 'bg-[#0d0d0f] text-[#a1a1aa] hover:text-white'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMaskOverlay((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                    showMaskOverlay
                      ? 'border-white bg-white text-[#0d0d0f]'
                      : 'border-white/[0.1] bg-[#0d0d0f] text-[#a1a1aa] hover:text-white'
                  }`}
                >
                  {showMaskOverlay ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  <span>Маска</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowSteamProfileOverlay((v) => {
                      const next = !v;
                      if (next) setViewMode('full');
                      return next;
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                    showSteamProfileOverlay
                      ? 'border-white bg-white text-[#0d0d0f]'
                      : 'border-white/[0.1] bg-[#0d0d0f] text-[#a1a1aa] hover:text-white'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>Макет Steam</span>
                </button>

                <button
                  type="button"
                  onClick={() => setViewMode((v) => (v === 'full' ? 'focus' : 'full'))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0d0d0f] px-2.5 py-1 text-[11px] font-medium text-white hover:border-white/30 cursor-pointer"
                >
                  {viewMode === 'full' ? (
                    <>
                      <Maximize2 className="h-3.5 w-3.5" />
                      <span>Фокус</span>
                    </>
                  ) : (
                    <>
                      <Minimize2 className="h-3.5 w-3.5" />
                      <span>Весь фон</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void handleResetProject()}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#0d0d0f] px-2.5 py-1 text-[11px] font-medium text-[#f43f5e] hover:border-[#f43f5e]/40 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Сбросить</span>
                </button>
              </div>
            </div>
          )}

          {/* Showcase Stack Bar: up to 6 independent, reorderable showcases (2 featured, 2 artwork, 2 workshop) + Avatar */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#0d0d0f] p-1.5">
            {showcases.map((sc, idx) => {
              const isSelected = activeZone === sc.id;
              return (
                <div
                  key={sc.id}
                  className={`inline-flex items-center rounded-lg border transition-colors ${
                    isSelected
                      ? 'border-white bg-white text-[#0d0d0f]'
                      : 'border-white/[0.08] bg-white/[0.03] text-[#d4d4d8] hover:border-white/20'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveZone(sc.id);
                      setSelectedLayerId(null);
                    }}
                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer"
                    title={`${idx + 1}. ${sc.title} (${sc.height} px)`}
                  >
                    <span className="font-mono text-[10px] opacity-60">{idx + 1}.</span>
                    <span>{getShortShowcaseLabel(sc.mode)}</span>
                    <span className="font-mono text-[10px] opacity-65">
                      {sc.scene.layers.length}
                    </span>
                  </button>

                  {showcases.length > 1 && (
                    <div className="inline-flex items-center pr-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveShowcase(sc.id, 'up')}
                        title="Поднять витрину выше"
                        className="p-0.5 opacity-65 hover:opacity-100 disabled:opacity-20 cursor-pointer disabled:cursor-default"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === showcases.length - 1}
                        onClick={() => handleMoveShowcase(sc.id, 'down')}
                        title="Опустить витрину ниже"
                        className="p-0.5 opacity-65 hover:opacity-100 disabled:opacity-20 cursor-pointer disabled:cursor-default"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveShowcase(sc.id)}
                        title="Удалить витрину"
                        className="p-0.5 opacity-60 hover:text-[#f43f5e] hover:opacity-100 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Add Showcase dropdown enforcing 2 per family, 6 total */}
            <div ref={addMenuRef} className="relative">
              <button
                type="button"
                disabled={showcases.length >= SHOWCASE_LIMITS.TOTAL}
                onClick={() => setShowAddShowcaseMenu((o) => !o)}
                className="inline-flex items-center gap-1 rounded-lg border border-dashed border-white/[0.18] bg-white/[0.02] px-2.5 py-1 text-xs font-medium text-[#66c0f4] hover:border-[#66c0f4]/60 hover:bg-[#66c0f4]/10 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                title="Добавить новую витрину (макс. 2 каждого типа, всего до 6)"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Добавить ({showcases.length}/{SHOWCASE_LIMITS.TOTAL})</span>
              </button>

              {showAddShowcaseMenu && (
                <div className="absolute left-0 top-full z-40 mt-1.5 w-64 rounded-xl border border-white/[0.14] bg-[#18181b] p-2 shadow-2xl space-y-2">
                  {ADD_SHOWCASE_GROUPS.map((group) => {
                    const count = familyCounts[group.family];
                    const full = count >= SHOWCASE_LIMITS.PER_FAMILY;
                    return (
                      <div key={group.family} className="space-y-1">
                        <div className="flex items-center justify-between px-2 text-[10px] font-medium uppercase tracking-wider text-[#71717a]">
                          <span>{SHOWCASE_FAMILY_LABELS[group.family]}</span>
                          <span className="font-mono tabular-nums">
                            {count}/{SHOWCASE_LIMITS.PER_FAMILY}
                          </span>
                        </div>
                        {group.modes.map((item) => (
                          <button
                            key={item.mode}
                            type="button"
                            disabled={full || showcases.length >= SHOWCASE_LIMITS.TOTAL}
                            onClick={() => handleAddShowcase(item.mode)}
                            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-[#e4e4e7] hover:bg-white/[0.08] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <span>{item.label}</span>
                            <span className="font-mono text-[10px] text-[#71717a]">
                              {item.spec}
                            </span>
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="ml-auto inline-flex items-center rounded-lg bg-white/[0.03] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setAvatarEnabled(true);
                  setActiveZone('avatar');
                  setActiveTab('background');
                  setSelectedLayerId(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeZone === 'avatar'
                    ? 'bg-[#a78bfa] text-[#0d0d0f] font-semibold'
                    : avatarEnabled || avatarScene.layers.length > 0
                    ? 'text-[#ddd6fe] hover:text-white'
                    : 'text-[#a1a1aa] hover:text-white'
                }`}
                title="Аватар 184×184 на том же фоне Steam со своими слоями, текстом и эффектами"
              >
                <span>Аватар</span>
                <span className="font-mono text-[10px] opacity-75">
                  {avatarEnabled || avatarScene.layers.length > 0 ? avatarScene.layers.length : 'выкл'}
                </span>
              </button>
              {(avatarEnabled || avatarScene.layers.length > 0) && (
                <button
                  type="button"
                  title="Отключить кастомный аватар"
                  onClick={() => {
                    setAvatarEnabled(false);
                    if (activeZone === 'avatar') setActiveZone(showcases[0].id);
                  }}
                  className="px-1 text-[#71717a] hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {/* Centered Capsule Mode Tabs + Quick Steam Alignment Toggles */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {activeZone !== 'avatar' && (
              <div
                role="tablist"
                aria-label="Режимы витрин Steam"
                className="flex flex-wrap items-center justify-center gap-1 rounded-full border border-white/[0.08] bg-[#0d0d0f] p-1"
              >
                {SHOWCASE_MODES.filter((m) => m.id !== 'avatar').map((m) => {
                  const targetMode = m.id as Exclude<ShowcaseMode, 'avatar'>;
                  const isActive = activeShowcase.mode === targetMode;
                  const currentFamily = getShowcaseFamily(activeShowcase.mode);
                  const nextFamily = getShowcaseFamily(targetMode);
                  const familyFull =
                    currentFamily !== nextFamily &&
                    familyCounts[nextFamily] >= SHOWCASE_LIMITS.PER_FAMILY;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      disabled={familyFull}
                      title={
                        familyFull
                          ? `Лимит типа «${SHOWCASE_FAMILY_LABELS[nextFamily]}»: макс. 2 витрины`
                          : undefined
                      }
                      onClick={() =>
                        updateShowcaseById(activeShowcase.id, (prev) => ({
                          ...prev,
                          mode: targetMode,
                          title: getDefaultShowcaseTitle(targetMode),
                        }))
                      }
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                        isActive
                          ? 'bg-white text-[#0d0d0f] font-semibold shadow-sm'
                          : 'text-[#a1a1aa] hover:text-white'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#0d0d0f] p-1">
              <button
                type="button"
                onClick={() => setViewMode((v) => (v === 'full' ? 'focus' : 'full'))}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === 'full'
                    ? 'bg-white/15 text-white'
                    : 'text-[#a1a1aa] hover:text-white'
                }`}
                title="Переключить между полным фоном 1920px и фокусом на слотах"
              >
                {viewMode === 'full' ? (
                  <Maximize2 className="h-3 w-3" />
                ) : (
                  <Minimize2 className="h-3 w-3" />
                )}
                <span>{viewMode === 'full' ? 'Весь фон' : 'Фокус'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSteamProfileOverlay((v) => {
                    const next = !v;
                    if (next) setViewMode('full');
                    return next;
                  });
                }}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  showSteamProfileOverlay
                    ? 'bg-white/15 text-white'
                    : 'text-[#a1a1aa] hover:text-white'
                }`}
                title="Показать разметку профиля Steam поверх фона 1920px"
              >
                <LayoutGrid className="h-3 w-3" />
                <span>Профиль</span>
              </button>
            </div>
          </div>

          {/* Slice format mismatch notice directly beneath the mode tab bar */}
          {activeZone !== 'avatar' && (() => {
            const slicedLayers = activeShowcase.scene.layers.filter(
              (l): l is ImageLayer =>
                l.type === 'image' && Boolean(l.sourceSliceFormat)
            );
            if (slicedLayers.length === 0) return null;
            const fmt = slicedLayers[0].sourceSliceFormat!;
            const modeMismatch = activeShowcase.mode !== fmt.mode;
            const rowsMismatch =
              fmt.mode === 'workshop' &&
              activeShowcase.workshopRows !== fmt.workshopRows;
            if (!modeMismatch && !rowsMismatch) return null;

            const currentFamily = getShowcaseFamily(activeShowcase.mode);
            const targetFamily = getShowcaseFamily(fmt.mode);
            const familyBlocked =
              currentFamily !== targetFamily &&
              familyCounts[targetFamily] >= SHOWCASE_LIMITS.PER_FAMILY;
            const targetLabel =
              fmt.mode === 'workshop'
                ? `${getShortShowcaseLabel(fmt.mode)} (${fmt.workshopRows} р.)`
                : getShortShowcaseLabel(fmt.mode);
            const currentLabel =
              activeShowcase.mode === 'workshop'
                ? `${getShortShowcaseLabel(activeShowcase.mode)} (${activeShowcase.workshopRows} р.)`
                : getShortShowcaseLabel(activeShowcase.mode);

            const handleSwitchToSlicedFormat = () => {
              if (familyBlocked) return;
              setShowcases((prev) => {
                const updatedList = prev.map((sc) =>
                  sc.id === activeShowcase.id
                    ? {
                        ...sc,
                        mode: fmt.mode,
                        title: getDefaultShowcaseTitle(fmt.mode),
                        height: clampAnyShowcaseHeight(fmt.showcaseHeight),
                        workshopRows: fmt.workshopRows,
                      }
                    : sc
                );
                const positionedMap = getStackedShowcaseSlots(updatedList);
                const targetSlots = positionedMap.get(activeShowcase.id) ?? [];
                return updatedList.map((sc) => {
                  if (sc.id !== activeShowcase.id) return sc;
                  let slicedSeq = 0;
                  const alignedLayers = sc.scene.layers.map((layer) => {
                    if (layer.type !== 'image' || !layer.sourceSliceFormat) {
                      return layer;
                    }
                    const lf = layer.sourceSliceFormat;
                    const matchedSlot =
                      (lf.slotId
                        ? targetSlots.find((s) => s.id === lf.slotId)
                        : undefined) ??
                      (lf.slotIndex !== undefined
                        ? targetSlots[lf.slotIndex]
                        : undefined) ??
                      targetSlots[slicedSeq];
                    slicedSeq += 1;
                    if (!matchedSlot) return layer;
                    return {
                      ...layer,
                      x: Math.round(matchedSlot.x + matchedSlot.width / 2),
                      y: Math.round(matchedSlot.y + matchedSlot.height / 2),
                      width: matchedSlot.width,
                      height: matchedSlot.height,
                      scaleX: 1,
                      scaleY: 1,
                      rotation: 0,
                    };
                  });
                  return {
                    ...sc,
                    scene: { ...sc.scene, layers: alignedLayers },
                  };
                });
              });
              setSaveNotice(`Формат витрины выровнен под «${targetLabel}»`);
            };

            return (
              <div className="mx-auto flex w-full max-w-[780px] flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-100">
                <div className="flex min-w-0 items-center gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <span className="leading-snug">
                    Медиа нарезано для формата{' '}
                    <span className="font-semibold text-white">«{targetLabel}»</span>{' '}
                    и не подходит под выбранную витрину «{currentLabel}».
                    {familyBlocked
                      ? ' Достигнут лимит витрин этого типа (2).'
                      : ''}
                  </span>
                </div>
                {!familyBlocked && (
                  <button
                    type="button"
                    onClick={handleSwitchToSlicedFormat}
                    className="shrink-0 rounded-lg bg-amber-300 px-2.5 py-1 text-[11px] font-semibold text-[#0d0d0f] hover:bg-amber-200 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Перейти на «{targetLabel}»
                  </button>
                )}
              </div>
            );
          })()}

          {/* Always-visible numeric height (px), gap Y, and Workshop rows bar */}
          {activeZone !== 'avatar' && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-white/[0.08] bg-[#0d0d0f] px-3 py-1.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-[#c4c4c4]">
                  <span>Высота</span>
                  <input
                    type="number"
                    min={120}
                    max={STEAM_GRID.MAX_HEIGHT}
                    step={1}
                    value={activeShowcase.height}
                    disabled={activeShowcase.mode === 'adaptive'}
                    onChange={(e) =>
                      updateShowcaseById(activeShowcase.id, (prev) => ({
                        ...prev,
                        height: clampAnyShowcaseHeight(Number(e.target.value)),
                      }))
                    }
                    className="w-[68px] rounded-md border border-white/[0.14] bg-[#18181b] px-2 py-0.5 text-right font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none disabled:opacity-40"
                  />
                  <span className="font-mono text-[#71717a]">px</span>
                </label>

                {activeShowcase.mode !== 'adaptive' && (
                  <button
                    type="button"
                    onClick={handleFitHeightToBg}
                    className="text-[11px] font-medium text-[#66c0f4] hover:text-white cursor-pointer"
                    title="Подогнать высоту витрины под низ текущего фона Steam"
                  >
                    Как фон
                  </button>
                )}

                {activeShowcaseIndex > 0 && (
                  <label className="inline-flex items-center gap-1.5 border-l border-white/[0.08] pl-3 text-[#c4c4c4]">
                    <span>Отступ Y</span>
                    <input
                      type="number"
                      min={20}
                      max={240}
                      step={2}
                      value={activeShowcase.gapY}
                      onChange={(e) =>
                        updateShowcaseById(activeShowcase.id, (prev) => ({
                          ...prev,
                          gapY: Math.max(20, Math.min(240, Number(e.target.value) || 92)),
                        }))
                      }
                      className="w-14 rounded-md border border-white/[0.14] bg-[#18181b] px-1.5 py-0.5 text-right font-mono text-xs tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
                    />
                    <span className="font-mono text-[#71717a]">px</span>
                  </label>
                )}

                {activeShowcase.mode === 'workshop' && (
                  <div className="flex items-center gap-1 border-l border-white/[0.08] pl-3">
                    <span className="text-[#a1a1aa] mr-0.5">Ряды:</span>
                    {([1, 2, 3] as WorkshopRows[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() =>
                          updateShowcaseById(activeShowcase.id, (prev) => ({
                            ...prev,
                            workshopRows: r,
                          }))
                        }
                        className={`rounded px-1.5 py-0.5 font-mono text-[11px] cursor-pointer ${
                          activeShowcase.workshopRows === r
                            ? 'bg-white text-[#0d0d0f] font-semibold'
                            : 'bg-[#18181b] text-[#a1a1aa] hover:text-white'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <span className="font-mono text-[10px] text-[#71717a]">
                Витрина №{activeShowcaseIndex + 1} из {showcases.length}
              </span>
            </div>
          )}

          {/* Export progress bar */}
          {exportProgress && (
            <div className="rounded-xl border border-white/[0.1] bg-[#0d0d0f] px-3.5 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#e4e4e7]">{exportProgress.label}</span>
                <span className="font-mono tabular-nums text-white font-semibold">
                  {exportProgress.percent}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#27272a]">
                <div
                  className="h-full bg-white transition-all duration-150"
                  style={{ width: `${exportProgress.percent}%` }}
                />
              </div>
            </div>
          )}

          {/* Export result & 5 MB Steam check */}
          {statusResult && (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1.5 ${
                statusResult.type === 'success'
                  ? anyOverLimit
                    ? 'border-[#f59e0b]/40 bg-[#f59e0b]/10 text-[#fde68a]'
                    : 'border-white/[0.12] bg-[#1c1c1f] text-[#e4e4e7]'
                  : 'border-[#f43f5e]/40 bg-[#f43f5e]/10 text-[#fecdd3]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  {anyOverLimit && (
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#f59e0b]" />
                  )}
                  <span>{statusResult.text}</span>
                </div>
                <button
                  type="button"
                  aria-label="Скрыть уведомление"
                  onClick={() => setStatusResult(null)}
                  className="shrink-0 text-[#a1a1aa] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {statusResult.files && statusResult.files.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-[11px]">
                  {statusResult.files.map((f) => (
                    <span
                      key={f.name}
                      className={f.overLimit ? 'text-[#fbbf24]' : 'text-[#a1a1aa]'}
                    >
                      {f.name}: {formatFileSizeMb(f.sizeBytes)}
                    </span>
                  ))}
                  {anyOverLimit && (
                    <button
                      type="button"
                      onClick={() => onNavigate('gif-compressor')}
                      className="inline-flex items-center gap-1 rounded-full bg-[#f59e0b] px-2.5 py-0.5 font-sans text-[10px] font-semibold text-[#0d0d0f] cursor-pointer"
                    >
                      <Minimize className="h-3 w-3" />
                      <span>Сжать GIF</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Konva Stage */}
          <BuilderCanvas
            stageRef={stageRef}
            background={background}
            bgTransform={bgTransform}
            onChangeBgTransform={(patch) =>
              setBgTransform((prev) => ({ ...prev, ...patch }))
            }
            isVideoPlaying={isVideoPlaying}
            slots={activeSlots}
            layers={activeScene.layers}
            selectedLayerId={selectedLayerId}
            onSelectLayer={(id) => {
              setSelectedLayerId(id);
              const found = activeScene.layers.find((l) => l.id === id);
              if (found?.type === 'text') setActiveTab('text');
              if (found?.type === 'image') setActiveTab('character');
            }}
            onUpdateLayer={handleUpdateLayer}
            onBgNaturalSize={handleBgNaturalSize}
            layerOrder={activeScene.layerOrder}
            groupFlags={activeScene.groupFlags}
            characterAnim={activeScene.characterAnim}
            frameSettings={activeScene.frameSettings}
            effectSettings={activeScene.effectSettings}
            glitchSettings={activeScene.glitchSettings}
            frameId={activeShowcase.id === showcases[0].id && activeZone !== 'avatar' ? frameId : 'none'}
            frameColor={
              activeShowcase.id === showcases[0].id && activeZone !== 'avatar'
                ? frameColor
                : activeScene.frameSettings.color
            }
            frameOpacity={
              activeShowcase.id === showcases[0].id && activeZone !== 'avatar'
                ? frameOpacity
                : activeScene.frameSettings.frameOpacity / 100
            }
            showMaskOverlay={showMaskOverlay}
            showSteamProfileOverlay={showSteamProfileOverlay}
            steamProfileName={steamProfileMeta?.personaName}
            steamProfileLevel={steamProfileMeta?.level ?? null}
            viewMode={viewMode}
            showcaseHeight={activeShowcase.height}
            allowVerticalResize={
              activeZone !== 'avatar' && activeShowcase.mode !== 'adaptive'
            }
            onChangeShowcaseHeight={(h) => {
              if (activeZone === 'avatar') return;
              updateShowcaseById(activeShowcase.id, (prev) => ({
                ...prev,
                height: clampAnyShowcaseHeight(h),
              }));
            }}
            primaryTitle={activeShowcase.title}
            secondaryShowcaseSlots={[]}
            activeZoneId={activeZone}
            inactiveZones={inactiveZones}
            onSelectZone={(z) => {
              setActiveZone(z);
              setSelectedLayerId(null);
            }}
            activeTab={activeTab}
            onChangeEffectSettings={updateActiveEffectSettings}
          />

          {/* Subtle unboxed meta footer + quick height input */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] font-mono tabular-nums text-[#71717a]">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span>{STEAM_GRID.BG_WIDTH}×{bgDisplayHeight} px</span>
              <span>·</span>
              <span>
                {slots.length} слот(а):{' '}
                {slots
                  .slice(0, 3)
                  .map((s) => `${s.width}×${s.height}`)
                  .join(' + ')}
              </span>
              {activeZone !== 'avatar' && activeShowcase.mode !== 'adaptive' && (
                <>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={handleFitHeightToBg}
                    className="font-sans text-[11px] text-[#66c0f4] hover:text-white cursor-pointer"
                    title="Подогнать высоту витрины под низ текущего фона Steam"
                  >
                    Высота как фон
                  </button>
                </>
              )}
            </div>
            <span className={activeZone === 'avatar' ? 'text-[#66c0f4]' : sceneIsAnimated ? 'text-white' : ''}>
              {activeZone === 'avatar'
                ? 'Аватар: PNG (статика 184×184)'
                : sceneIsAnimated
                ? 'Экспорт: GIF (анимация)'
                : 'Экспорт: PNG (статика)'}
            </span>
          </div>
        </div>

        {/* RIGHT: Obsidian Layers Panel */}
        <div className="order-3">
          <StudioLayersPanel
            background={background}
            layerOrder={activeScene.layerOrder}
            groupFlags={activeScene.groupFlags}
            onMoveGroup={handleMoveGroup}
            onReorderGroups={handleReorderGroups}
            onToggleGroupVisible={handleToggleGroupVisible}
            onToggleGroupLocked={handleToggleGroupLocked}
            onSelectGroupTab={handleSelectGroupTab}
            layers={activeScene.layers}
            selectedLayerId={selectedLayerId}
            onSelectLayer={(id) => {
              setSelectedLayerId(id);
              const found = activeScene.layers.find((l) => l.id === id);
              if (found?.type === 'text') setActiveTab('text');
              if (found?.type === 'image') setActiveTab('character');
            }}
            onMoveLayer={handleMoveLayer}
            onReorderLayers={handleReorderLayers}
            onToggleLayerVisible={handleToggleVisible}
            onToggleLayerLocked={handleToggleLocked}
            onDeleteLayer={handleDeleteLayer}
            onQuickAddImage={() => quickImgFileRef.current?.click()}
            onQuickAddText={() =>
              handleAddTextLayer('NICKNAME', {
                fontFamily: '"DM Sans", "Plus Jakarta Sans", sans-serif',
                fontSize: 60,
                fontStyle: 'bold',
                fill: '#ffffff',
                shadowEnabled: true,
                shadowColor: '#ffffff',
                shadowBlur: 18,
                letterSpacing: 0,
                orientation: 'horizontal',
                animMode: 'glow',
                animIntensity: 100,
              })
            }
          />
        </div>
      </div>

      {/* Share preset via GitHub Issue modal */}
      {showShareModal && (() => {
        const first = showcases[0];
        const { config, skippedLocalFiles } = serializeDraftToPreset(
          {
            mode: first.mode,
            workshopRows: first.workshopRows,
            showcaseHeight: first.height,
            background,
            layers: first.scene.layers,
            frameId,
            frameColor: first.scene.frameSettings.color,
            frameOpacity: first.scene.frameSettings.frameOpacity / 100,
          },
          shareTitle
        );
        const jsonString = JSON.stringify(config, null, 2);
        const issueUrl = buildGitHubIssueUrl(shareRepo, shareTitle, config);

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-preset-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
            onClick={() => setShowShareModal(false)}
          >
            <div
              className="w-full max-w-lg rounded-2xl border border-white/[0.12] bg-[#141416] p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2
                    id="share-preset-title"
                    className="font-display text-base font-semibold text-white"
                  >
                    Поделиться пресетом через GitHub Issues
                  </h2>
                  <p className="text-xs text-[#a1a1aa]">
                    Откроется предзаполненная форма Issue с меткой{' '}
                    <span className="font-mono text-white">preset</span>.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Закрыть окно"
                  onClick={() => setShowShareModal(false)}
                  className="text-[#a1a1aa] hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-[#a1a1aa]">
                  <span>Название пресета</span>
                  <input
                    type="text"
                    value={shareTitle}
                    onChange={(e) => setShareTitle(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.1] bg-[#0d0d0f] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                  />
                </label>
                <label className="space-y-1 text-xs text-[#a1a1aa]">
                  <span>Автор</span>
                  <input
                    type="text"
                    value={shareAuthor}
                    onChange={(e) => setShareAuthor(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.1] bg-[#0d0d0f] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                  />
                </label>
                <label className="space-y-1 text-xs text-[#a1a1aa] sm:col-span-2">
                  <span>GitHub-репозиторий (owner/repo)</span>
                  <input
                    type="text"
                    value={shareRepo}
                    onChange={(e) => {
                      setShareRepo(e.target.value);
                      saveConfiguredGithubRepo(e.target.value);
                    }}
                    className="w-full rounded-xl border border-white/[0.1] bg-[#0d0d0f] px-3 py-2 font-mono text-xs text-white focus:border-white/30 focus:outline-none"
                  />
                </label>
              </div>

              <div className="rounded-xl border border-[#66c0f4]/30 bg-[#66c0f4]/[0.08] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <p className="text-[11px] leading-snug text-[#bae6fd]">
                  Чтобы передать пресет вместе со всеми локальными картинками, GIF и видео, скачайте пакет <span className="font-mono text-white">.showcaselab.zip</span> и импортируйте его в «Пресетах».
                </p>
                <button
                  type="button"
                  disabled={isExportingPackage}
                  onClick={async () => {
                    setIsExportingPackage(true);
                    try {
                      const res = await exportPresetPackageZip(
                        buildDraftPayload(),
                        shareTitle,
                        shareAuthor
                      );
                      setSaveNotice(`Скачан пакет ${res.filename} (файлов: ${res.assetCount})`);
                    } finally {
                      setIsExportingPackage(false);
                    }
                  }}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#66c0f4] px-3 py-2 text-xs font-semibold text-[#0d0d0f] hover:bg-[#8fd3fa] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{isExportingPackage ? 'Упаковка...' : 'Скачать пакет (.zip)'}</span>
                </button>
              </div>

              {skippedLocalFiles > 0 && (
                <p className="rounded-xl border border-[#f59e0b]/30 bg-[#f59e0b]/10 px-3 py-2 text-xs text-[#fde68a]">
                  Локальные файлы ({skippedLocalFiles}) не попадут в JSON для GitHub Issue — используйте пакет <span className="font-mono">.zip</span> выше.
                </p>
              )}

              <pre className="max-h-40 overflow-auto rounded-xl border border-white/[0.08] bg-[#0d0d0f] p-3 font-mono text-[11px] leading-relaxed text-[#a1a1aa]">
                {jsonString}
              </pre>

              <div className="flex flex-col gap-2 sm:flex-row">
                <a
                  href={issueUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-[#0d0d0f] hover:bg-neutral-200"
                >
                  <span>Открыть Issue на GitHub</span>
                  <ExternalLink className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard
                      .writeText(jsonString)
                      .then(() => {
                        setShareCopied(true);
                        window.setTimeout(() => setShareCopied(false), 1600);
                      })
                      .catch(() => {});
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/[0.12] bg-[#1c1c1f] px-4 py-2.5 text-xs font-medium text-white hover:border-white/30 cursor-pointer"
                >
                  {shareCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#22c55e]" />
                      <span>Скопировано</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Копировать JSON</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <SteamProfileImportModal
        open={showProfileImportModal}
        onClose={() => setShowProfileImportModal(false)}
        onImport={handleImportSteamProfile}
        existingShowcaseCount={showcases.length}
      />
    </div>
  );
}
