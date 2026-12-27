import type { FramePresetId } from '../data/frames';
import type {
  CharacterEffectId,
  TextAnimId,
  TextOrientation,
} from '../data/textAnimations';
import type {
  BackgroundTransform,
  CharacterAnimSettings,
  EffectSettings,
  FrameSettings,
  GlitchSettings,
  LayerGroupFlagsMap,
  MainLayerGroupId,
} from './studio';
import type {
  SteamAvatarChoice,
  SteamAvatarFrameChoice,
} from '../utils/steamAvatarSearch';
import type { ContourEffectSettings } from '../utils/contourEffects';

export interface SteamProfileBadge {
  name: string;
  iconUrl: string;
  xp?: string;
  /** Bundled offline blob restored from a project archive / IndexedDB */
  localBlob?: Blob;
  remoteUrl?: string;
}

export interface SteamProfileMeta {
  personaName?: string;
  level?: number | null;
  summary?: string | null;
  badge?: SteamProfileBadge | null;
}

export type ShowcaseMode =
  | 'featured'
  | 'artwork'
  | 'triple'
  | 'workshop'
  | 'adaptive'
  | 'avatar';

export type WorkshopRows = 1 | 2 | 3;

export interface SliceFormatMeta {
  mode: Exclude<ShowcaseMode, 'avatar'>;
  workshopRows: WorkshopRows;
  showcaseHeight: number;
  slotIndex?: number;
  slotId?: string;
  slotCount?: number;
}

export interface SlotRect {
  id: string;
  label: string;
  filename: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BackgroundState {
  sourceType: 'db' | 'file' | 'url';
  dbId?: string;
  url: string;
  name: string;
  mimeType?: string;
  isVideo: boolean;
  /** Stored only in memory and IndexedDB for zero-upload local files */
  localFile?: Blob;
  remoteUrl?: string;
  pointsShopUrl?: string;
  marketUrl?: string;
  naturalWidth: number;
  naturalHeight: number;
}

export type LayerType = 'image' | 'text';

export interface BaseLayer {
  id: string;
  name: string;
  type: LayerType;
  x: number;
  y: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
}

export interface ImageLayer extends BaseLayer {
  type: 'image';
  src: string;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  flipX: boolean;
  naturalWidth: number;
  naturalHeight: number;
  /** Kept for IndexedDB persistence when user uploads local file */
  localBlob?: Blob;
  // Studio character effects & color correction
  charEffect?: CharacterEffectId;
  charEffectColor?: string; // 'auto' or hex
  charEffectStrength?: number; // 0 - 100
  fitToBg?: boolean;
  brightness?: number; // 0.2 - 2.0 (default 1.0)
  contrast?: number; // 0.5 - 2.0 (default 1.0)
  hue?: number; // -180 - 180 (default 0)
  saturation?: number; // 0.0 - 2.0 (default 1.0)
  // Animated perimeter contour effect (shared with Media Slicer)
  contourEffect?: ContourEffectSettings;
  // Non-destructive crop (0..1 normalized)
  cropX?: number;
  cropY?: number;
  cropW?: number;
  cropH?: number;
  // Animated GIF layer metadata
  mimeType?: string;
  isAnimatedGif?: boolean;
  // Source format metadata when transferred from Media Slicer
  sourceSliceFormat?: SliceFormatMeta;
}

export interface TextLayer extends BaseLayer {
  type: 'text';
  text: string;
  fontFamily: string;
  fontSize: number;
  fontStyle: 'normal' | 'bold';
  fill: string;
  shadowEnabled: boolean;
  shadowColor: string;
  shadowBlur: number;
  scaleX: number;
  scaleY: number;
  // Studio typography & 19 text animations
  letterSpacing?: number; // -5 to 40 px
  orientation?: TextOrientation;
  animMode?: TextAnimId;
  animIntensity?: number; // 0 - 100
  animSpeed?: number; // 0.2 - 3.0 (default 1)
}

export type CanvasLayer = ImageLayer | TextLayer;

export type SecondaryShowcaseMode = 'featured' | 'artwork' | 'triple' | 'workshop';

export interface SecondaryShowcaseConfig {
  enabled: boolean;
  mode: SecondaryShowcaseMode;
  height: number;
  /** Vertical gap (px on 1920px grid) between bottom of primary showcase and top of secondary showcase */
  gapY: number;
  workshopRows: WorkshopRows;
  title: string;
}

export type BuilderZoneId = string;

export type ShowcaseFamily = 'featured' | 'artwork' | 'workshop';

export interface ZoneSceneState {
  layers: CanvasLayer[];
  layerOrder: MainLayerGroupId[];
  groupFlags: LayerGroupFlagsMap;
  characterAnim: CharacterAnimSettings;
  frameSettings: FrameSettings;
  effectSettings: EffectSettings;
  glitchSettings: GlitchSettings;
}

export type ShowcaseQualityPreset = 'max' | 'balanced' | 'compact' | 'custom';
export type ShowcaseDitherMode = 'none' | 'soft' | 'full';

export interface ShowcaseExportQuality {
  preset: ShowcaseQualityPreset;
  maxColors: 256 | 192 | 128 | 64;
  fps: 25 | 20 | 15 | 12 | 10;
  dither: ShowcaseDitherMode;
}

export interface GifLoopSettings {
  /** Match exact animated Steam background loop duration (e.g. 1.0 s) for seamless sync. */
  matchBackgroundLoop: boolean;
  /** Manual GIF cycle duration in seconds when not locked to background loop. */
  manualDurationSec: number;
}

export interface ShowcaseInstance {
  id: string;
  mode: Exclude<ShowcaseMode, 'avatar'>;
  title: string;
  height: number;
  /** Vertical gap (px on 1920px grid) from the bottom of the previous showcase */
  gapY: number;
  workshopRows: WorkshopRows;
  scene: ZoneSceneState;
  exportQuality?: ShowcaseExportQuality;
}

export interface BuilderDraft {
  mode: ShowcaseMode;
  workshopRows: WorkshopRows;
  showcaseHeight: number;
  secondaryShowcase?: SecondaryShowcaseConfig;
  background: BackgroundState;
  layers: CanvasLayer[];
  frameId: FramePresetId;
  frameColor: string;
  frameOpacity: number;
  // Extended Studio settings (optional for backward compatibility)
  layerOrder?: MainLayerGroupId[];
  groupFlags?: LayerGroupFlagsMap;
  bgTransform?: BackgroundTransform;
  characterAnim?: CharacterAnimSettings;
  frameSettings?: FrameSettings;
  effectSettings?: EffectSettings;
  glitchSettings?: GlitchSettings;
  gifLoopSettings?: GifLoopSettings;
  // Up to 6 independent, reorderable showcases (2 featured, 2 artwork, 2 workshop)
  showcases?: ShowcaseInstance[];
  // Legacy independent per-zone fields kept for backward compatibility with saved drafts
  secondaryScene?: ZoneSceneState;
  avatarEnabled?: boolean;
  avatarScene?: ZoneSceneState;
  steamAvatar?: SteamAvatarChoice | null;
  steamAvatarFrame?: SteamAvatarFrameChoice | null;
  steamProfileMeta?: SteamProfileMeta | null;
}

export const EDITOR_FONTS = [
  { label: 'Plus Jakarta Sans', value: '"Plus Jakarta Sans", sans-serif' },
  { label: 'DM Sans', value: '"DM Sans", sans-serif' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", monospace' },
  { label: 'Impact / Display', value: 'Impact, "Arial Black", sans-serif' },
  { label: 'Georgia Serif', value: 'Georgia, serif' },
];
