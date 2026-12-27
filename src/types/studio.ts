import type { FramePresetId } from '../data/frames';
import type { GlitchModeId, GlitchTarget } from '../data/palette';
import type { ShowcaseMode, SlotRect, WorkshopRows } from '../types/builder';

export type MainLayerGroupId = 'background' | 'character' | 'effects' | 'frame';

export type CharacterAnimId = 'none' | 'breathe' | 'wave' | 'levitate' | 'sway';

export type ShowcaseModeExtended = ShowcaseMode;

export const MAIN_LAYER_META: Record<
  MainLayerGroupId,
  { label: string; description: string }
> = {
  background: { label: 'Фон', description: 'Нижний слой (1920 px)' },
  character: { label: 'Изображение', description: 'Картинки, GIF и текст' },
  effects: { label: 'Эффекты', description: 'Частицы и глитч' },
  frame: { label: 'Рамка', description: 'Поверх всех слотов' },
};

export const DEFAULT_LAYER_ORDER: MainLayerGroupId[] = [
  'background',
  'character',
  'effects',
  'frame',
];

export interface BackgroundTransform {
  x: number;
  y: number;
  zoom: number;
}

export type FrameShimmerStyle =
  | 'sweep'
  | 'orbit'
  | 'chrome'
  | 'pulse'
  | 'neon'
  | 'sparkle'
  | 'video';

export type FramePlacement = 'split' | 'main';

export const FRAME_SHIMMER_OPTIONS: Array<{
  id: Exclude<FrameShimmerStyle, 'video'>;
  label: string;
  desc: string;
}> = [
  { id: 'sweep', label: 'Луч (Волна)', desc: 'Гладкий диагональный блик' },
  { id: 'orbit', label: 'По периметру', desc: 'Комета бежит по кругу' },
  { id: 'chrome', label: 'Хром', desc: 'Двойной металлический перелив' },
  { id: 'pulse', label: 'Пульс', desc: 'Вертикальная волна света' },
  { id: 'neon', label: 'Двойной лазер', desc: 'Два луча навстречу' },
  { id: 'sparkle', label: 'Мерцание', desc: 'Блики и искры на гранях' },
];

export interface FrameSettings {
  assetId: string | null; // null = no frame
  assetUrl: string | null;
  type: 'animated' | 'static';
  shimmerStyle?: FrameShimmerStyle;
  placement?: FramePlacement;
  shimmerId: string | null;
  shimmerUrl: string | null;
  color: string;
  frameOpacity: number; // 0 - 100
  strokeOpacity: number; // 0 - 100
  // Legacy fallback compatibility
  legacyFrameId?: FramePresetId;
}

export interface EffectSettings {
  assetId: string | null;
  assetUrl: string | null;
  isVideo: boolean;
  color: string;
  brightness: number; // 0 - 200
  opacity: number; // 0 - 100
  scale?: number; // 0.5 - 3.0 (default 1)
  offsetX?: number; // px offset relative to showcase bounds
  offsetY?: number; // px offset relative to showcase bounds
}

export interface GlitchSettings {
  mode: GlitchModeId;
  target: GlitchTarget;
  strength: number; // 0 - 100
  speed?: number; // 0.2 - 3.0 (default 1)
}

export interface CharacterAnimSettings {
  mode: CharacterAnimId;
  speed: number; // 0.3 - 3.0
  amplitude: number; // 0.2 - 2.5
}

export interface LayerGroupFlags {
  visible: boolean;
  locked: boolean;
}

export type LayerGroupFlagsMap = Record<MainLayerGroupId, LayerGroupFlags>;

export const DEFAULT_GROUP_FLAGS: LayerGroupFlagsMap = {
  background: { visible: true, locked: true },
  character: { visible: true, locked: false },
  effects: { visible: true, locked: false },
  frame: { visible: true, locked: false },
};

export type { ShowcaseMode, SlotRect, WorkshopRows };
