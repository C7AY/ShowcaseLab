export type TextAnimId =
  | 'none'
  | 'glow'
  | 'tube-charge'
  | 'soft-blur'
  | 'outline-trace'
  | 'outline-reveal'
  | 'electric-edge'
  | 'liquid-chrome'
  | 'chrome-neon'
  | 'chrome-spark'
  | 'embers'
  | 'molten-gold'
  | 'embers-spark'
  | 'holo-foil'
  | 'hue-flow'
  | 'gradient-shine'
  | 'wave-fill'
  | 'letter-reveal'
  | 'glitch'
  | 'flame'
  | 'lightning'
  | 'gears';

export type TextOrientation = 'horizontal' | 'stacked' | 'vertical';

export type CharacterEffectId =
  | 'none'
  | 'light'
  | 'glow'
  | 'sticker'
  | 'double'
  | 'shadow';

export interface TextAnimMeta {
  id: TextAnimId;
  label: string;
  previewClass: string;
}

export const TEXT_ANIMATIONS: TextAnimMeta[] = [
  { id: 'none', label: 'Нет', previewClass: 'text-white' },
  {
    id: 'flame',
    label: 'Огонь',
    previewClass:
      'text-neutral-950 [-webkit-text-stroke:0.9px_#ef4444] [text-shadow:0_-3px_8px_rgba(239,68,68,0.95),0_0_14px_rgba(249,115,22,0.8)]',
  },
  {
    id: 'lightning',
    label: 'Молнии',
    previewClass:
      'text-white [-webkit-text-stroke:0.7px_#38bdf8] [text-shadow:0_0_8px_#38bdf8,0_0_16px_rgba(125,211,252,0.9)]',
  },
  {
    id: 'gears',
    label: 'Шестерёнки',
    previewClass:
      'text-neutral-200 [-webkit-text-stroke:0.75px_#f59e0b] [text-shadow:0_0_8px_rgba(245,158,11,0.75)]',
  },
  {
    id: 'glow',
    label: 'Glow',
    previewClass: 'text-white [text-shadow:0_0_10px_rgba(255,255,255,0.85)]',
  },
  {
    id: 'tube-charge',
    label: 'Tube Charge',
    previewClass: 'text-white/50 [text-shadow:0_0_8px_rgba(255,255,255,0.45)]',
  },
  {
    id: 'soft-blur',
    label: 'Soft Blur',
    previewClass: 'text-white [text-shadow:0_0_6px_rgba(255,255,255,0.95),0_0_14px_rgba(255,255,255,0.5)]',
  },
  {
    id: 'outline-trace',
    label: 'Outline Trace',
    previewClass: 'text-transparent [-webkit-text-stroke:1px_#ffffff]',
  },
  {
    id: 'outline-reveal',
    label: 'Outline Reveal',
    previewClass: 'text-white [-webkit-text-stroke:0.75px_rgba(255,255,255,0.8)] [text-shadow:0_0_10px_rgba(255,255,255,0.55)]',
  },
  {
    id: 'electric-edge',
    label: 'Electric Edge',
    previewClass: 'text-neutral-200 [-webkit-text-stroke:0.6px_#e2e8f0] [text-shadow:0_0_12px_rgba(186,230,253,0.9)]',
  },
  {
    id: 'liquid-chrome',
    label: 'Liquid Chrome',
    previewClass:
      'bg-gradient-to-b from-white via-neutral-400 to-neutral-100 bg-clip-text text-transparent',
  },
  {
    id: 'chrome-neon',
    label: 'Chrome Neon',
    previewClass:
      'bg-gradient-to-b from-white via-slate-300 to-white bg-clip-text text-transparent [filter:drop-shadow(0_0_6px_rgba(255,255,255,0.6))]',
  },
  {
    id: 'chrome-spark',
    label: 'Chrome + Spark',
    previewClass:
      'bg-gradient-to-tr from-neutral-300 via-white to-neutral-400 bg-clip-text text-transparent [filter:drop-shadow(0_0_8px_rgba(255,255,255,0.75))]',
  },
  {
    id: 'embers',
    label: 'Embers',
    previewClass:
      'bg-gradient-to-b from-white via-amber-200 to-orange-400 bg-clip-text text-transparent',
  },
  {
    id: 'molten-gold',
    label: 'Molten Gold',
    previewClass:
      'bg-gradient-to-b from-amber-100 via-yellow-400 to-amber-600 bg-clip-text text-transparent',
  },
  {
    id: 'embers-spark',
    label: 'Embers + Spark',
    previewClass:
      'bg-gradient-to-b from-white via-amber-300 to-orange-500 bg-clip-text text-transparent [filter:drop-shadow(0_0_6px_rgba(251,146,60,0.75))]',
  },
  {
    id: 'holo-foil',
    label: 'Holo Foil',
    previewClass:
      'bg-gradient-to-r from-cyan-300 via-fuchsia-300 to-amber-200 bg-clip-text text-transparent',
  },
  {
    id: 'hue-flow',
    label: 'Hue Flow',
    previewClass:
      'bg-gradient-to-r from-sky-400 via-purple-400 to-pink-400 bg-clip-text text-transparent',
  },
  {
    id: 'gradient-shine',
    label: 'Gradient Shine',
    previewClass:
      'bg-gradient-to-r from-neutral-400 via-white to-neutral-400 bg-clip-text text-transparent',
  },
  {
    id: 'wave-fill',
    label: 'Wave Fill',
    previewClass:
      'bg-gradient-to-b from-transparent via-white/90 to-white bg-clip-text text-transparent',
  },
  {
    id: 'letter-reveal',
    label: 'Letter Reveal',
    previewClass: 'text-white tracking-wider',
  },
  {
    id: 'glitch',
    label: 'Glitch',
    previewClass: 'text-cyan-300 [text-shadow:2px_0_#f43f5e,-2px_0_#38bdf8]',
  },
];

export const TEXT_ORIENTATIONS: Array<{ id: TextOrientation; label: string }> = [
  { id: 'horizontal', label: 'Горизонтальная' },
  { id: 'stacked', label: 'По буквам' },
  { id: 'vertical', label: 'Боком' },
];

export const CHARACTER_EFFECTS: Array<{ id: CharacterEffectId; label: string }> = [
  { id: 'none', label: 'Нет' },
  { id: 'light', label: 'Свет' },
  { id: 'glow', label: 'Подсветка' },
  { id: 'sticker', label: 'Наклейка' },
  { id: 'double', label: 'Двойник' },
  { id: 'shadow', label: 'Тень' },
];

export const CHARACTER_EFFECT_SWATCHES = [
  '#e2e8f0',
  '#ef4444',
  '#f59e0b',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#a855f7',
  '#ec4899',
];

export const STUDIO_FONTS = [
  { label: 'Inter', value: '"DM Sans", "Plus Jakarta Sans", sans-serif' },
  { label: 'Plus Jakarta Sans', value: '"Plus Jakarta Sans", sans-serif' },
  { label: 'DM Sans', value: '"DM Sans", sans-serif' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", monospace' },
  { label: 'Impact Display', value: 'Impact, "Arial Black", sans-serif' },
  { label: 'Georgia Serif', value: 'Georgia, serif' },
  { label: 'Trebuchet', value: '"Trebuchet MS", sans-serif' },
  { label: 'Courier Mono', value: '"Courier New", monospace' },
];
