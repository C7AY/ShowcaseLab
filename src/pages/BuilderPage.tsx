import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type Konva from 'konva';
import {
  AlertTriangle,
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
  RotateCcw,
  Settings,
  Share2,
  X,
} from 'lucide-react';
import { BuilderCanvas, type CanvasViewMode } from '../components/builder/BuilderCanvas';
import { StudioLayersPanel } from '../components/builder/StudioLayersPanel';
import { StudioLeftPanel, type StudioToolTab } from '../components/builder/StudioLeftPanel';
import { STEAM_BACKGROUNDS, type SteamBackgroundItem } from '../data/backgrounds';
import type { FramePresetId } from '../data/frames';
import type {
  BackgroundState,
  BuilderDraft,
  BuilderZoneId,
  CanvasLayer,
  ImageLayer,
  SecondaryShowcaseConfig,
  SecondaryShowcaseMode,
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
  clearBuilderDraft,
  loadBuilderDraft,
  saveBuilderDraft,
} from '../utils/draftStorage';
import { formatFileSizeMb } from '../utils/gifEngine';
import {
  buildGitHubIssueUrl,
  consumePresetForBuilder,
  presetToBuilderPatch,
  serializeDraftToPreset,
} from '../utils/presetShare';
import {
  SHOWCASE_MODES,
  STEAM_GRID,
  clampShowcaseHeight,
  computeBgDisplayHeight,
  getSecondaryShowcaseSlots,
  getShowcaseBounds,
  getShowcaseSlots,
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

export function BuilderPage({ onNavigate }: BuilderPageProps) {
  const stageRef = useRef<Konva.Stage | null>(null);
  const objectUrlsRef = useRef<string[]>([]);
  const quickImgFileRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<ShowcaseMode>('artwork');
  const [workshopRows, setWorkshopRows] = useState<WorkshopRows>(1);
  const [showcaseHeight, setShowcaseHeight] = useState<number>(
    STEAM_GRID.DEFAULT_HEIGHT
  );
  const [secondaryShowcase, setSecondaryShowcase] = useState<SecondaryShowcaseConfig>({
    enabled: false,
    mode: 'featured',
    height: 340,
    gapY: 92,
    workshopRows: 1,
    title: 'Витрина скриншотов',
  });
  const [background, setBackground] = useState<BackgroundState>(createInitialBackground);
  const [bgTransform, setBgTransform] = useState<BackgroundTransform>({ x: 0, y: 0, zoom: 1 });
  const [isVideoPlaying, setIsVideoPlaying] = useState(true);
  const [layers, setLayers] = useState<CanvasLayer[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);

  const [activeZone, setActiveZone] = useState<BuilderZoneId>('primary');
  const [avatarEnabled, setAvatarEnabled] = useState(false);
  const [secondaryScene, setSecondaryScene] = useState<ZoneSceneState>(createEmptyZoneScene);
  const [avatarScene, setAvatarScene] = useState<ZoneSceneState>(createEmptyZoneScene);
  const [steamAvatar, setSteamAvatar] = useState<BuilderDraft['steamAvatar']>(null);

  const [layerOrder, setLayerOrder] = useState<MainLayerGroupId[]>(DEFAULT_LAYER_ORDER);
  const [groupFlags, setGroupFlags] = useState<LayerGroupFlagsMap>(DEFAULT_GROUP_FLAGS);
  const [characterAnim, setCharacterAnim] = useState<CharacterAnimSettings>(
    createInitialCharacterAnim
  );
  const [frameSettings, setFrameSettings] = useState<FrameSettings>(createInitialFrameSettings);
  const [effectSettings, setEffectSettings] = useState<EffectSettings>(createInitialEffectSettings);
  const [glitchSettings, setGlitchSettings] = useState<GlitchSettings>(createInitialGlitchSettings);

  // Legacy SVG fallback frame state for older Gallery presets
  const [frameId, setFrameId] = useState<FramePresetId>('none');
  const [frameColor, setFrameColor] = useState('#66c0f4');
  const [frameOpacity, setFrameOpacity] = useState(0.9);

  const [activeTab, setActiveTab] = useState<StudioToolTab>('background');
  const [showMaskOverlay, setShowMaskOverlay] = useState(true);
  const [showSteamProfileOverlay, setShowSteamProfileOverlay] = useState(true);
  const [viewMode, setViewMode] = useState<CanvasViewMode>('full');
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);

  const [draftReady, setDraftReady] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string>('Сохранено локально');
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
  const [shareTitle, setShareTitle] = useState('Мой профиль Steam');
  const [shareRepo, setShareRepo] = useState(() => getConfiguredGithubRepo());
  const [shareCopied, setShareCopied] = useState(false);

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
    let active = true;
    const queuedPreset = consumePresetForBuilder();
    if (queuedPreset) {
      const patch = presetToBuilderPatch(queuedPreset);
      if (patch.mode) setMode(patch.mode);
      if (patch.workshopRows) setWorkshopRows(patch.workshopRows);
      if (patch.showcaseHeight) setShowcaseHeight(patch.showcaseHeight);
      if (patch.background) setBackground(patch.background);
      if (patch.layers) setLayers(patch.layers);
      if (patch.frameId) setFrameId(patch.frameId);
      if (patch.frameColor) setFrameColor(patch.frameColor);
      if (typeof patch.frameOpacity === 'number') setFrameOpacity(patch.frameOpacity);
      setFrameSettings((prev) => ({
        ...prev,
        assetId: null,
        assetUrl: null,
        color: patch.frameColor ?? prev.color,
        frameOpacity:
          typeof patch.frameOpacity === 'number'
            ? Math.round(patch.frameOpacity * 100)
            : prev.frameOpacity,
      }));
      setSaveNotice(`Загружен пресет: ${queuedPreset.name}`);
      setDraftReady(true);
      return () => {
        active = false;
      };
    }

    loadBuilderDraft()
      .then(({ draft, createdObjectUrls }) => {
        if (!active) {
          createdObjectUrls.forEach((u) => URL.revokeObjectURL(u));
          return;
        }
        objectUrlsRef.current.push(...createdObjectUrls);
        if (draft) {
          setMode(draft.mode);
          setWorkshopRows(draft.workshopRows);
          setShowcaseHeight(draft.showcaseHeight);
          if (draft.secondaryShowcase) {
            setSecondaryShowcase(draft.secondaryShowcase);
          }
          setBackground(draft.background);
          setLayers(draft.layers);
          setFrameId(draft.frameId);
          setFrameColor(draft.frameColor);
          setFrameOpacity(draft.frameOpacity);
          if (draft.layerOrder && draft.layerOrder.length === 4) {
            setLayerOrder(draft.layerOrder);
          }
          if (draft.groupFlags) setGroupFlags(draft.groupFlags);
          if (draft.bgTransform) setBgTransform(draft.bgTransform);
          if (draft.characterAnim) setCharacterAnim(draft.characterAnim);
          if (draft.frameSettings) setFrameSettings(draft.frameSettings);
          if (draft.effectSettings) setEffectSettings(draft.effectSettings);
          if (draft.glitchSettings) setGlitchSettings(draft.glitchSettings);
          if (draft.secondaryScene) setSecondaryScene(draft.secondaryScene);
          if (draft.avatarScene) setAvatarScene(draft.avatarScene);
          if (typeof draft.avatarEnabled === 'boolean') setAvatarEnabled(draft.avatarEnabled);
          setSteamAvatar(draft.steamAvatar ?? null);
          setSaveNotice('Черновик восстановлен');
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setDraftReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const latestDraftPayloadRef = useRef<Parameters<typeof saveBuilderDraft>[0] | null>(null);

  useEffect(() => {
    if (!draftReady) return;
    const payload = {
      mode,
      workshopRows,
      showcaseHeight,
      secondaryShowcase,
      background,
      layers,
      frameId,
      frameColor,
      frameOpacity,
      layerOrder,
      groupFlags,
      bgTransform,
      characterAnim,
      frameSettings,
      effectSettings,
      glitchSettings,
      secondaryScene,
      avatarEnabled,
      avatarScene,
      steamAvatar,
    };
    latestDraftPayloadRef.current = payload;

    const timer = window.setTimeout(() => {
      saveBuilderDraft(payload)
        .then(() => {
          setSaveNotice('Сохранено локально');
        })
        .catch(() => {});
    }, 150);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    draftReady,
    mode,
    workshopRows,
    showcaseHeight,
    secondaryShowcase,
    background,
    layers,
    frameId,
    frameColor,
    frameOpacity,
    layerOrder,
    groupFlags,
    bgTransform,
    characterAnim,
    frameSettings,
    effectSettings,
    glitchSettings,
    secondaryScene,
    avatarEnabled,
    avatarScene,
    steamAvatar,
  ]);

  // Flush the very latest draft immediately when leaving the Builder (e.g., clicking "Превью")
  useEffect(() => {
    return () => {
      if (latestDraftPayloadRef.current) {
        void saveBuilderDraft(latestDraftPayloadRef.current).catch(() => {});
      }
    };
  }, []);

  const primarySlots = useMemo(
    () =>
      getShowcaseSlots(
        mode === 'avatar' ? 'artwork' : mode,
        showcaseHeight,
        workshopRows
      ),
    [mode, showcaseHeight, workshopRows]
  );

  const secondarySlots = useMemo(
    () => getSecondaryShowcaseSlots(primarySlots, secondaryShowcase),
    [primarySlots, secondaryShowcase]
  );

  const avatarSlots = useMemo(
    () => getShowcaseSlots('avatar', STEAM_GRID.AVATAR_SIZE, 1),
    []
  );

  const activeSlots = useMemo(() => {
    if (activeZone === 'secondary' && secondaryShowcase.enabled && secondarySlots.length > 0) {
      return secondarySlots;
    }
    if (activeZone === 'avatar') {
      return avatarSlots;
    }
    return primarySlots;
  }, [activeZone, secondaryShowcase.enabled, secondarySlots, avatarSlots, primarySlots]);

  const primaryScene: ZoneSceneState = useMemo(
    () => ({
      layers,
      layerOrder,
      groupFlags,
      characterAnim,
      frameSettings,
      effectSettings,
      glitchSettings,
    }),
    [layers, layerOrder, groupFlags, characterAnim, frameSettings, effectSettings, glitchSettings]
  );

  const activeScene: ZoneSceneState =
    activeZone === 'secondary'
      ? secondaryScene
      : activeZone === 'avatar'
      ? avatarScene
      : primaryScene;

  const setActiveLayers = useCallback(
    (updater: (prev: CanvasLayer[]) => CanvasLayer[]) => {
      if (activeZone === 'secondary') {
        setSecondaryScene((prev) => ({ ...prev, layers: updater(prev.layers) }));
      } else if (activeZone === 'avatar') {
        setAvatarScene((prev) => ({ ...prev, layers: updater(prev.layers) }));
      } else {
        setLayers(updater);
      }
    },
    [activeZone]
  );

  const setActiveLayerOrder = useCallback(
    (updater: (prev: MainLayerGroupId[]) => MainLayerGroupId[]) => {
      if (activeZone === 'secondary') {
        setSecondaryScene((prev) => ({ ...prev, layerOrder: updater(prev.layerOrder) }));
      } else if (activeZone === 'avatar') {
        setAvatarScene((prev) => ({ ...prev, layerOrder: updater(prev.layerOrder) }));
      } else {
        setLayerOrder(updater);
      }
    },
    [activeZone]
  );

  const setActiveGroupFlags = useCallback(
    (updater: (prev: LayerGroupFlagsMap) => LayerGroupFlagsMap) => {
      if (activeZone === 'secondary') {
        setSecondaryScene((prev) => ({ ...prev, groupFlags: updater(prev.groupFlags) }));
      } else if (activeZone === 'avatar') {
        setAvatarScene((prev) => ({ ...prev, groupFlags: updater(prev.groupFlags) }));
      } else {
        setGroupFlags(updater);
      }
    },
    [activeZone]
  );

  const updateActiveCharacterAnim = useCallback(
    (patch: Partial<CharacterAnimSettings>) => {
      if (activeZone === 'secondary') {
        setSecondaryScene((prev) => ({
          ...prev,
          characterAnim: { ...prev.characterAnim, ...patch },
        }));
      } else if (activeZone === 'avatar') {
        setAvatarScene((prev) => ({
          ...prev,
          characterAnim: { ...prev.characterAnim, ...patch },
        }));
      } else {
        setCharacterAnim((prev) => ({ ...prev, ...patch }));
      }
    },
    [activeZone]
  );

  const updateActiveFrameSettings = useCallback(
    (patch: Partial<FrameSettings>) => {
      if (activeZone === 'secondary') {
        setSecondaryScene((prev) => ({
          ...prev,
          frameSettings: { ...prev.frameSettings, ...patch },
        }));
      } else if (activeZone === 'avatar') {
        setAvatarScene((prev) => ({
          ...prev,
          frameSettings: { ...prev.frameSettings, ...patch },
        }));
      } else {
        setFrameSettings((prev) => ({ ...prev, ...patch }));
        if (patch.assetId) setFrameId('none');
      }
    },
    [activeZone]
  );

  const resetActiveFrameSettings = useCallback(() => {
    const fresh = createInitialFrameSettings();
    if (activeZone === 'secondary') {
      setSecondaryScene((prev) => ({ ...prev, frameSettings: fresh }));
    } else if (activeZone === 'avatar') {
      setAvatarScene((prev) => ({ ...prev, frameSettings: fresh }));
    } else {
      setFrameSettings(fresh);
    }
  }, [activeZone]);

  const updateActiveEffectSettings = useCallback(
    (patch: Partial<EffectSettings>) => {
      if (activeZone === 'secondary') {
        setSecondaryScene((prev) => ({
          ...prev,
          effectSettings: { ...prev.effectSettings, ...patch },
        }));
      } else if (activeZone === 'avatar') {
        setAvatarScene((prev) => ({
          ...prev,
          effectSettings: { ...prev.effectSettings, ...patch },
        }));
      } else {
        setEffectSettings((prev) => ({ ...prev, ...patch }));
      }
    },
    [activeZone]
  );

  const resetActiveEffectSettings = useCallback(() => {
    const fresh = createInitialEffectSettings();
    if (activeZone === 'secondary') {
      setSecondaryScene((prev) => ({ ...prev, effectSettings: fresh }));
    } else if (activeZone === 'avatar') {
      setAvatarScene((prev) => ({ ...prev, effectSettings: fresh }));
    } else {
      setEffectSettings(fresh);
    }
  }, [activeZone]);

  const updateActiveGlitchSettings = useCallback(
    (patch: Partial<GlitchSettings>) => {
      if (activeZone === 'secondary') {
        setSecondaryScene((prev) => ({
          ...prev,
          glitchSettings: { ...prev.glitchSettings, ...patch },
        }));
      } else if (activeZone === 'avatar') {
        setAvatarScene((prev) => ({
          ...prev,
          glitchSettings: { ...prev.glitchSettings, ...patch },
        }));
      } else {
        setGlitchSettings((prev) => ({ ...prev, ...patch }));
      }
    },
    [activeZone]
  );

  const slots = activeSlots;

  const inactiveZones = useMemo(() => {
    const list: Array<{
      id: BuilderZoneId;
      label: string;
      slots: typeof primarySlots;
      scene: ZoneSceneState;
    }> = [];
    if (activeZone !== 'primary') {
      list.push({
        id: 'primary',
        label: '1-я витрина',
        slots: primarySlots,
        scene: primaryScene,
      });
    }
    if (activeZone !== 'secondary' && secondaryShowcase.enabled && secondarySlots.length > 0) {
      list.push({
        id: 'secondary',
        label: secondaryShowcase.title || '2-я витрина',
        slots: secondarySlots,
        scene: secondaryScene,
      });
    }
    if (activeZone !== 'avatar' && (avatarEnabled || avatarScene.layers.length > 0)) {
      list.push({
        id: 'avatar',
        label: 'Аватар',
        slots: avatarSlots,
        scene: avatarScene,
      });
    }
    return list;
  }, [
    activeZone,
    primarySlots,
    primaryScene,
    secondaryShowcase.enabled,
    secondaryShowcase.title,
    secondarySlots,
    secondaryScene,
    avatarEnabled,
    avatarSlots,
    avatarScene,
  ]);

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
    if (check(primaryScene)) return true;
    if (secondaryShowcase.enabled && check(secondaryScene)) return true;
    return false;
  }, [
    background,
    primaryScene,
    secondaryShowcase.enabled,
    secondaryScene,
  ]);

  const handleBgNaturalSize = useCallback((width: number, height: number) => {
    setBackground((prev) =>
      prev.naturalWidth === width && prev.naturalHeight === height
        ? prev
        : { ...prev, naturalWidth: width, naturalHeight: height }
    );
  }, []);

  useEffect(() => {
    if (mode !== 'adaptive') return;
    const firstImage = [...layers].reverse().find((l) => l.type === 'image') as
      | ImageLayer
      | undefined;
    if (firstImage && firstImage.naturalWidth > 0) {
      setShowcaseHeight(
        clampShowcaseHeight(
          (firstImage.naturalHeight / firstImage.naturalWidth) * STEAM_GRID.SHOWCASE_WIDTH
        )
      );
    } else if (background.naturalWidth > 0) {
      setShowcaseHeight(
        clampShowcaseHeight(
          (background.naturalHeight / background.naturalWidth) * STEAM_GRID.SHOWCASE_WIDTH
        )
      );
    }
  }, [mode, layers, background.naturalWidth, background.naturalHeight]);

  const handleFitHeightToBg = () => {
    setShowcaseHeight(clampShowcaseHeight(bgDisplayHeight - STEAM_GRID.SHOWCASE_Y));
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

  const addImageLayerFromSource = async (
    src: string,
    name: string,
    localBlob?: Blob
  ) => {
    const dims = await readImageDimensions(src);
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
      charEffect: 'none',
      charEffectColor: 'auto',
      charEffectStrength: 100,
      fitToBg: false,
      brightness: 1,
      hue: 0,
      saturation: 1,
    };

    setActiveLayers((prev) => [...prev, newLayer]);
    setSelectedLayerId(newLayer.id);
    setActiveTab('character');

    if (activeZone === 'primary' && mode === 'adaptive') {
      setShowcaseHeight(
        clampShowcaseHeight((dims.height / dims.width) * STEAM_GRID.SHOWCASE_WIDTH)
      );
    }
  };

  const handleUploadImageLayer = (file: File) => {
    const url = URL.createObjectURL(file);
    trackObjectUrl(url);
    void addImageLayerFromSource(url, file.name, file);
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
      if (secondaryShowcase.enabled && secondarySlots.length > 0) {
        extraZones.push({
          id: 'secondary',
          label: secondaryShowcase.title || '2-я витрина',
          slots: secondarySlots,
          scene: secondaryScene,
        });
      }
      if (avatarEnabled || avatarScene.layers.length > 0) {
        extraZones.push({
          id: 'avatar',
          label: 'Аватар профиля (184×184)',
          slots: avatarSlots,
          scene: avatarScene,
        });
      }

      const zipName = `showcaselab-${mode === 'avatar' ? 'profile' : mode}.zip`;
      const result = await exportStudioToZip({
        slots: primarySlots,
        zipFilename: zipName,
        mode: mode === 'avatar' ? 'artwork' : mode,
        workshopRows,
        background,
        bgTransform,
        layers,
        layerOrder,
        groupFlags,
        characterAnim,
        frameSettings,
        effectSettings,
        glitchSettings,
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
    setMode('artwork');
    setWorkshopRows(1);
    setShowcaseHeight(STEAM_GRID.DEFAULT_HEIGHT);
    setSecondaryShowcase({
      enabled: false,
      mode: 'featured',
      height: 340,
      gapY: 92,
      workshopRows: 1,
      title: 'Витрина скриншотов',
    });
    setBackground(createInitialBackground());
    setBgTransform({ x: 0, y: 0, zoom: 1 });
    setLayers([]);
    setSelectedLayerId(null);
    setLayerOrder(DEFAULT_LAYER_ORDER);
    setGroupFlags(DEFAULT_GROUP_FLAGS);
    setCharacterAnim(createInitialCharacterAnim());
    setFrameSettings(createInitialFrameSettings());
    setEffectSettings(createInitialEffectSettings());
    setGlitchSettings(createInitialGlitchSettings());
    setSecondaryScene(createEmptyZoneScene());
    setAvatarScene(createEmptyZoneScene());
    setAvatarEnabled(false);
    setSteamAvatar(null);
    setActiveZone('primary');
    setFrameId('none');
    setFrameColor('#66c0f4');
    setFrameOpacity(0.9);
    setStatusResult(null);
    setShowSettingsDrawer(false);
    await clearBuilderDraft().catch(() => {});
    setSaveNotice('Черновик сброшен');
  };

  const isExporting = exportProgress !== null;
  const anyOverLimit = statusResult?.files?.some((f) => f.overLimit) ?? false;

  return (
    <div className="space-y-3">
      {/* Hidden input for "+ Добавить новый слой -> Персонаж" */}
      <input
        ref={quickImgFileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleUploadImageLayer(file);
          e.target.value = '';
        }}
      />

      {/* Main 3-column Obsidian Studio matching reference */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[352px_minmax(0,1fr)_260px] items-start">
        {/* LEFT: 5-Tab Tool Panel */}
        <div className="order-2 xl:order-1">
          <StudioLeftPanel
            activeTab={activeTab}
            onTabChange={setActiveTab}
            activeZone={activeZone}
            steamAvatar={steamAvatar ?? null}
            onSelectSteamAvatar={(avatar) => {
              setSteamAvatar(avatar);
              setAvatarEnabled(true);
            }}
            onClearSteamAvatar={() => setSteamAvatar(null)}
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
          {/* Reference Header: Витрина | CloudCheck | Поделиться | Скачать (бесплатно) | Settings Gear */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-lg font-semibold tracking-tight text-white">
                Витрина
              </h1>
              <LayoutGrid className="h-4 w-4 text-[#a1a1aa]" aria-hidden="true" />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                title={saveNotice}
                className="hidden sm:inline-flex items-center gap-1 text-xs text-[#22c55e] mr-1"
              >
                <CloudCheck className="h-4 w-4" />
              </span>

              <button
                type="button"
                onClick={() => setShowShareModal(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#1c1c1f] px-3.5 py-1.5 text-xs font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Поделиться</span>
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleExportClick()}
                className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-1.5 text-xs sm:text-sm font-semibold text-[#0d0d0f] hover:bg-neutral-200 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {isExporting ? `${exportProgress.percent}%` : 'Скачать'}
                </span>
              </button>

              <button
                type="button"
                aria-label="Настройки витрины"
                aria-expanded={showSettingsDrawer}
                onClick={() => setShowSettingsDrawer((s) => !s)}
                className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors cursor-pointer ${
                  showSettingsDrawer
                    ? 'border-white bg-white text-[#0d0d0f]'
                    : 'border-white/[0.1] bg-[#1c1c1f] text-[#e4e4e7] hover:border-white/25 hover:text-white'
                }`}
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Expandable Settings Popover (Высота / Ряды / Маска / Фокус / Сброс) */}
          {showSettingsDrawer && (
            <div className="rounded-xl border border-white/[0.08] bg-[#1c1c1f] p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                {mode !== 'avatar' && (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label
                      htmlFor="showcase-height-input"
                      className="text-xs font-medium text-[#d4d4d8]"
                    >
                      Высота
                    </label>
                    <input
                      type="range"
                      min={STEAM_GRID.MIN_HEIGHT}
                      max={STEAM_GRID.MAX_HEIGHT}
                      step={1}
                      value={showcaseHeight}
                      disabled={mode === 'adaptive'}
                      onChange={(e) =>
                        setShowcaseHeight(clampShowcaseHeight(Number(e.target.value)))
                      }
                      className="w-28 sm:w-36 accent-white disabled:opacity-40"
                    />
                    <input
                      id="showcase-height-input"
                      type="number"
                      min={STEAM_GRID.MIN_HEIGHT}
                      max={STEAM_GRID.MAX_HEIGHT}
                      value={showcaseHeight}
                      disabled={mode === 'adaptive'}
                      onChange={(e) =>
                        setShowcaseHeight(clampShowcaseHeight(Number(e.target.value)))
                      }
                      className="w-16 rounded-md bg-white px-1.5 py-0.5 text-right font-mono text-xs font-semibold tabular-nums text-[#0d0d0f] disabled:opacity-40"
                    />
                    <button
                      type="button"
                      disabled={mode === 'adaptive'}
                      onClick={handleFitHeightToBg}
                      className="rounded-lg border border-white/[0.1] bg-[#0d0d0f] px-2.5 py-1 text-[11px] font-medium text-white hover:border-white/30 disabled:opacity-40 cursor-pointer"
                    >
                      Как фон
                    </button>
                  </div>
                )}

                {mode === 'workshop' && (
                  <div className="flex items-center gap-1.5 border-l border-white/[0.08] pl-3">
                    <span className="text-xs text-[#a1a1aa]">Ряды:</span>
                    {([1, 2, 3] as WorkshopRows[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setWorkshopRows(r)}
                        className={`rounded-md px-2 py-0.5 font-mono text-xs cursor-pointer ${
                          workshopRows === r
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

          {/* Unified Zone Selector: edit Primary, independent Secondary, and background-synced Avatar in ONE Constructor */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#0d0d0f] p-1.5">
            <button
              type="button"
              onClick={() => {
                setActiveZone('primary');
                setSelectedLayerId(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeZone === 'primary'
                  ? 'bg-white text-[#0d0d0f] font-semibold'
                  : 'text-[#a1a1aa] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <span>1-я витрина</span>
              <span className="font-mono text-[10px] opacity-70">{layers.length}</span>
            </button>

            <div className="inline-flex items-center rounded-lg bg-white/[0.03] p-0.5">
              <button
                type="button"
                onClick={() => {
                  if (!secondaryShowcase.enabled) {
                    setSecondaryShowcase((prev) => ({ ...prev, enabled: true }));
                  }
                  setActiveZone('secondary');
                  setSelectedLayerId(null);
                  setViewMode('full');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeZone === 'secondary'
                    ? 'bg-[#66c0f4] text-[#0d0d0f] font-semibold'
                    : secondaryShowcase.enabled
                    ? 'text-[#9bd6f8] hover:text-white'
                    : 'text-[#a1a1aa] hover:text-white'
                }`}
                title="Независимые слои, персонаж, текст, рамка и эффекты для 2-й витрины"
              >
                <span>2-я витрина</span>
                <span className="font-mono text-[10px] opacity-75">
                  {secondaryShowcase.enabled ? secondaryScene.layers.length : 'выкл'}
                </span>
              </button>
              {secondaryShowcase.enabled && (
                <button
                  type="button"
                  title="Отключить 2-ю витрину"
                  onClick={() => {
                    setSecondaryShowcase((prev) => ({ ...prev, enabled: false }));
                    if (activeZone === 'secondary') setActiveZone('primary');
                  }}
                  className="px-1.5 text-[#71717a] hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center rounded-lg bg-white/[0.03] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setAvatarEnabled(true);
                  setActiveZone('avatar');
                  setActiveTab('background');
                  setSelectedLayerId(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeZone === 'avatar'
                    ? 'bg-[#a78bfa] text-[#0d0d0f] font-semibold'
                    : avatarEnabled || avatarScene.layers.length > 0
                    ? 'text-[#ddd6fe] hover:text-white'
                    : 'text-[#a1a1aa] hover:text-white'
                }`}
                title="Аватар 184×184 на том же фоне Steam со своими слоями, текстом и эффектами"
              >
                <span>Аватар 184×184</span>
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
                    if (activeZone === 'avatar') setActiveZone('primary');
                  }}
                  className="px-1.5 text-[#71717a] hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {/* Centered Capsule Mode Tabs + Quick Steam Alignment Toggles */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {activeZone === 'primary' && (
              <div
                role="tablist"
                aria-label="Режимы витрин Steam"
                className="flex flex-wrap items-center justify-center gap-1 rounded-full border border-white/[0.08] bg-[#0d0d0f] p-1"
              >
                {SHOWCASE_MODES.filter((m) => m.id !== 'avatar').map((m) => {
                  const isActive = (mode === 'avatar' ? 'artwork' : mode) === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setMode(m.id)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

          {/* Secondary stacked showcase configuration bar */}
          {secondaryShowcase.enabled && activeZone === 'secondary' && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#66c0f4]/25 bg-[#66c0f4]/[0.06] px-3 py-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[#9bd6f8]">2-я витрина:</span>
                <select
                  value={secondaryShowcase.mode}
                  onChange={(e) =>
                    setSecondaryShowcase((prev) => ({
                      ...prev,
                      mode: e.target.value as SecondaryShowcaseMode,
                    }))
                  }
                  className="rounded-lg border border-white/[0.12] bg-[#0d0d0f] px-2 py-1 text-[11px] text-white focus:border-[#66c0f4] focus:outline-none"
                >
                  <option value="featured">Избранная (630 px)</option>
                  <option value="artwork">Иллюстрации (506+100)</option>
                  <option value="triple">Тройная (100+414+100)</option>
                  <option value="workshop">Мастерская (5×119)</option>
                </select>
                <label className="inline-flex items-center gap-1.5 text-[#c4c4c4]">
                  <span>Высота</span>
                  <input
                    type="number"
                    min={120}
                    max={900}
                    step={10}
                    value={secondaryShowcase.height}
                    onChange={(e) =>
                      setSecondaryShowcase((prev) => ({
                        ...prev,
                        height: Math.max(120, Math.min(900, Number(e.target.value) || 340)),
                      }))
                    }
                    className="w-16 rounded-md border border-white/[0.12] bg-[#0d0d0f] px-1.5 py-0.5 text-right font-mono tabular-nums text-white"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-[#c4c4c4]">
                  <span>Отступ Y</span>
                  <input
                    type="number"
                    min={20}
                    max={240}
                    step={2}
                    value={secondaryShowcase.gapY}
                    onChange={(e) =>
                      setSecondaryShowcase((prev) => ({
                        ...prev,
                        gapY: Math.max(20, Math.min(240, Number(e.target.value) || 92)),
                      }))
                    }
                    className="w-14 rounded-md border border-white/[0.12] bg-[#0d0d0f] px-1.5 py-0.5 text-right font-mono tabular-nums text-white"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() =>
                  setSecondaryShowcase((prev) => ({ ...prev, enabled: false }))
                }
                className="text-[#a1a1aa] hover:text-white cursor-pointer"
              >
                Убрать
              </button>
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
            frameId={activeZone === 'primary' ? frameId : 'none'}
            frameColor={activeZone === 'primary' ? frameColor : activeScene.frameSettings.color}
            frameOpacity={activeZone === 'primary' ? frameOpacity : activeScene.frameSettings.frameOpacity / 100}
            showMaskOverlay={showMaskOverlay}
            showSteamProfileOverlay={showSteamProfileOverlay}
            viewMode={viewMode}
            showcaseHeight={
              activeZone === 'secondary' ? secondaryShowcase.height : showcaseHeight
            }
            allowVerticalResize={
              (activeZone === 'primary' && mode !== 'adaptive' && mode !== 'avatar') ||
              activeZone === 'secondary'
            }
            onChangeShowcaseHeight={(h) => {
              if (activeZone === 'secondary') {
                setSecondaryShowcase((prev) => ({
                  ...prev,
                  height: Math.max(120, Math.min(900, Math.round(h))),
                }));
              } else {
                setShowcaseHeight(clampShowcaseHeight(h));
              }
            }}
            primaryTitle={
              mode === 'workshop'
                ? 'Витрина мастерской'
                : mode === 'featured' || mode === 'adaptive'
                ? 'Избранная иллюстрация'
                : mode === 'triple'
                ? 'Тройная витрина иллюстраций'
                : 'Витрина иллюстраций'
            }
            secondaryTitle={secondaryShowcase.title}
            secondaryShowcaseSlots={secondarySlots}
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
              {mode !== 'avatar' && mode !== 'adaptive' && (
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
        const { config, skippedLocalFiles } = serializeDraftToPreset(
          {
            mode,
            workshopRows,
            showcaseHeight,
            background,
            layers,
            frameId,
            frameColor: frameSettings.color,
            frameOpacity: frameSettings.frameOpacity / 100,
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

              {skippedLocalFiles > 0 && (
                <p className="rounded-xl border border-[#f59e0b]/30 bg-[#f59e0b]/10 px-3 py-2 text-xs text-[#fde68a]">
                  Локальные файлы ({skippedLocalFiles}) не включены в JSON — добавьте их в Issue вручную.
                </p>
              )}

              <pre className="max-h-48 overflow-auto rounded-xl border border-white/[0.08] bg-[#0d0d0f] p-3 font-mono text-[11px] leading-relaxed text-[#a1a1aa]">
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
    </div>
  );
}
