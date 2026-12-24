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
import type { SteamAvatarChoice } from '../utils/steamAvatarSearch';

export type ShowcaseMode =
  | 'featured'
  | 'artwork'
  | 'triple'
  | 'workshop'
  | 'adaptive'
  | 'avatar';

export type WorkshopRows = 1 | 2 | 3;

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
  hue?: number; // -180 - 180 (default 0)
  saturation?: number; // 0.0 - 2.0 (default 1.0)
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

export type BuilderZoneId = 'primary' | 'secondary' | 'avatar';

export interface ZoneSceneState {
  layers: CanvasLayer[];
  layerOrder: MainLayerGroupId[];
  groupFlags: LayerGroupFlagsMap;
  characterAnim: CharacterAnimSettings;
  frameSettings: FrameSettings;
  effectSettings: EffectSettings;
  glitchSettings: GlitchSettings;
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
  // Independent per-zone scenes sharing the same 1920px Steam background
  secondaryScene?: ZoneSceneState;
  avatarEnabled?: boolean;
  avatarScene?: ZoneSceneState;
  steamAvatar?: SteamAvatarChoice | null;
}

export const EDITOR_FONTS = [
  { label: 'Plus Jakarta Sans', value: '"Plus Jakarta Sans", sans-serif' },
  { label: 'DM Sans', value: '"DM Sans", sans-serif' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", monospace' },
  { label: 'Impact / Display', value: 'Impact, "Arial Black", sans-serif' },
  { label: 'Georgia Serif', value: 'Georgia, serif' },
];
