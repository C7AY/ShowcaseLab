export type UnicodeFontId =
  | 'normal'
  | 'bold-serif'
  | 'bold-sans'
  | 'italic'
  | 'bold-italic'
  | 'gothic'
  | 'bold-gothic'
  | 'script'
  | 'bold-script'
  | 'monospace'
  | 'double-struck'
  | 'fullwidth';

export interface UnicodeFontDef {
  id: UnicodeFontId;
  label: string;
  sample: string;
  transform: (text: string) => string;
}

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';

function mapByAlphabet(
  text: string,
  upperMap: string[],
  lowerMap: string[],
  digitMap?: string[]
): string {
  return Array.from(text)
    .map((ch) => {
      const u = UPPER.indexOf(ch);
      if (u !== -1 && upperMap[u]) return upperMap[u];
      const l = LOWER.indexOf(ch);
      if (l !== -1 && lowerMap[l]) return lowerMap[l];
      if (digitMap) {
        const d = DIGITS.indexOf(ch);
        if (d !== -1 && digitMap[d]) return digitMap[d];
      }
      return ch;
    })
    .join('');
}

function rangeChars(start: number, count: number): string[] {
  return Array.from({ length: count }, (_, i) => String.fromCodePoint(start + i));
}

const BOLD_SERIF_U = rangeChars(0x1d400, 26);
const BOLD_SERIF_L = rangeChars(0x1d41a, 26);
const BOLD_SERIF_D = rangeChars(0x1d7ce, 10);

const BOLD_SANS_U = rangeChars(0x1d5d4, 26);
const BOLD_SANS_L = rangeChars(0x1d5ee, 26);
const BOLD_SANS_D = rangeChars(0x1d7ec, 10);

const ITALIC_U = rangeChars(0x1d608, 26);
const ITALIC_L = rangeChars(0x1d622, 26);

const BOLD_ITALIC_U = rangeChars(0x1d468, 26);
const BOLD_ITALIC_L = rangeChars(0x1d482, 26);

const GOTHIC_U = [
  '𝔄', '𝔅', 'ℭ', '𝔇', '𝔈', '𝔉', '𝔊', 'ℌ', 'ℑ', '𝔍', '𝔎', '𝔏', '𝔐',
  '𝔑', '𝔒', '𝔓', '𝔔', 'ℜ', '𝔖', '𝔗', '𝔘', '𝔙', '𝔚', '𝔛', '𝔜', 'ℨ',
];
const GOTHIC_L = rangeChars(0x1d51e, 26);

const BOLD_GOTHIC_U = rangeChars(0x1d56c, 26);
const BOLD_GOTHIC_L = rangeChars(0x1d586, 26);

const SCRIPT_U = [
  '𝒜', 'ℬ', '𝒞', '𝒟', 'ℰ', 'ℱ', '𝒢', 'ℋ', 'ℐ', '𝒥', '𝒦', 'ℒ', 'ℳ',
  '𝒩', '𝒪', '𝒫', '𝒬', 'ℛ', '𝒮', '𝒯', '𝒰', '𝒱', '𝒲', '𝒳', '𝒴', '𝒵',
];
const SCRIPT_L = [
  '𝒶', '𝒷', '𝒸', '𝒹', 'ℯ', '𝒻', 'ℊ', '𝒽', '𝒾', '𝒿', '𝓀', '𝓁', '𝓂',
  '𝓃', 'ℴ', '𝓅', '𝓆', '𝓇', '𝓈', '𝓉', '𝓊', '𝓋', '𝓌', '𝓍', '𝓎', '𝓏',
];

const BOLD_SCRIPT_U = rangeChars(0x1d4d0, 26);
const BOLD_SCRIPT_L = rangeChars(0x1d4ea, 26);

const MONO_U = rangeChars(0x1d670, 26);
const MONO_L = rangeChars(0x1d68a, 26);
const MONO_D = rangeChars(0x1d7f6, 10);

const DOUBLE_U = [
  '𝔸', '𝔹', 'ℂ', '𝔻', '𝔼', '𝔽', '𝔾', 'ℍ', '𝕀', '𝕁', '𝕂', '𝕃', '𝕄',
  'ℕ', '𝕆', 'ℙ', 'ℚ', 'ℝ', '𝕊', '𝕋', '𝕌', '𝕍', '𝕎', '𝕏', '𝕐', 'ℤ',
];
const DOUBLE_L = rangeChars(0x1d552, 26);
const DOUBLE_D = rangeChars(0x1d7d8, 10);

const FULLWIDTH_U = rangeChars(0xff21, 26);
const FULLWIDTH_L = rangeChars(0xff41, 26);
const FULLWIDTH_D = rangeChars(0xff10, 10);

export const UNICODE_FONTS: UnicodeFontDef[] = [
  { id: 'normal', label: 'Обычный', sample: 'Steam', transform: (t) => t },
  {
    id: 'bold-serif',
    label: 'Bold Serif',
    sample: '𝐒𝐭𝐞𝐚𝐦',
    transform: (t) => mapByAlphabet(t, BOLD_SERIF_U, BOLD_SERIF_L, BOLD_SERIF_D),
  },
  {
    id: 'bold-sans',
    label: 'Bold Sans',
    sample: '𝗦𝘁𝗲𝗮𝗺',
    transform: (t) => mapByAlphabet(t, BOLD_SANS_U, BOLD_SANS_L, BOLD_SANS_D),
  },
  {
    id: 'italic',
    label: 'Italic',
    sample: '𝘚𝘵𝘦𝘢𝘮',
    transform: (t) => mapByAlphabet(t, ITALIC_U, ITALIC_L),
  },
  {
    id: 'bold-italic',
    label: 'Bold Italic',
    sample: '𝑺𝒕𝒆𝒂𝒎',
    transform: (t) => mapByAlphabet(t, BOLD_ITALIC_U, BOLD_ITALIC_L),
  },
  {
    id: 'gothic',
    label: 'Gothic',
    sample: '𝔖𝔱𝔢𝔞𝔪',
    transform: (t) => mapByAlphabet(t, GOTHIC_U, GOTHIC_L),
  },
  {
    id: 'bold-gothic',
    label: 'Bold Gothic',
    sample: '𝕾𝖙𝖊𝖆𝖒',
    transform: (t) => mapByAlphabet(t, BOLD_GOTHIC_U, BOLD_GOTHIC_L),
  },
  {
    id: 'script',
    label: 'Script',
    sample: '𝒮𝓉ℯ𝒶𝓂',
    transform: (t) => mapByAlphabet(t, SCRIPT_U, SCRIPT_L),
  },
  {
    id: 'bold-script',
    label: 'Bold Script',
    sample: '𝓢𝓽𝓮𝓪𝓶',
    transform: (t) => mapByAlphabet(t, BOLD_SCRIPT_U, BOLD_SCRIPT_L),
  },
  {
    id: 'monospace',
    label: 'Monospace',
    sample: '𝚂𝚝𝚎𝚊𝚖',
    transform: (t) => mapByAlphabet(t, MONO_U, MONO_L, MONO_D),
  },
  {
    id: 'double-struck',
    label: 'Double-Struck',
    sample: '𝕊𝕥𝕖𝕒𝕞',
    transform: (t) => mapByAlphabet(t, DOUBLE_U, DOUBLE_L, DOUBLE_D),
  },
  {
    id: 'fullwidth',
    label: 'Wide',
    sample: 'Ｓｔｅａｍ',
    transform: (t) => mapByAlphabet(t, FULLWIDTH_U, FULLWIDTH_L, FULLWIDTH_D),
  },
];

export const INVISIBLE_SPACE = '\u2800';

export const ASCII_DIVIDERS = [
  { label: 'Двойная линия', value: '════════════════════════════' },
  { label: 'Тонкая линия', value: '────────────────────────────' },
  { label: 'Точечная', value: '• · • · • · • · • · • · • · •' },
  { label: 'Ромб по центру', value: '────────── ◈ ──────────' },
  { label: 'Узоры с краёв', value: '◢◤◢◤◢◤◢◤◢◤◢◤◢◤◢◤◢◤◢◤' },
  { label: 'Звёздочки', value: '┈┈┈┈┈┈┈┈ ✦ ┈┈┈┈┈┈┈┈' },
  { label: 'Шкала 80%', value: '▓▓▓▓▓▓▓▓▓▓▓▓░░░░ 80%' },
  { label: 'Стрелка', value: '▸▸▸ ─────────── ◂◂◂' },
  { label: 'Верх рамки', value: '╭──────────────────────────╮' },
  { label: 'Низ рамки', value: '╰──────────────────────────╯' },
];

export const TEXT_TEMPLATES = [
  {
    label: 'Конфигурация ПК',
    content: [
      '╭──────────────────────────╮',
      '⠀⠀⠀[b]𝙼𝚈 𝚂𝙴𝚃𝚄𝙿[/b]',
      '╰──────────────────────────╯',
      '[b]CPU[/b]  · Ryzen 7 7800X3D',
      '[b]GPU[/b]  · RTX 4070 Ti Super',
      '[b]RAM[/b]  · 32 GB DDR5 6000',
      '[b]MON[/b]  · 27" 240Hz OLED',
    ].join('\n'),
  },
  {
    label: 'Минималистичная визитка',
    content: [
      '────────── ◈ ──────────',
      '⠀⠀⠀⠀⠀𝕾𝖙𝖊𝖆𝖒 𝕻𝖗𝖔𝖋𝖎𝖑𝖊',
      '⠀⠀⠀⠀⠀[i]Welcome to my page[/i]',
      '────────── ◈ ──────────',
      '• Respect & fair play',
      '• No spam or random trade offers',
    ].join('\n'),
  },
  {
    label: 'Ссылки и контакты',
    content: [
      '[h1]Links[/h1]',
      '────────────────────────────',
      '▸ [url=https://github.com]GitHub[/url]',
      '▸ [url=https://youtube.com]YouTube[/url]',
      '▸ [spoiler]Add a comment before inviting[/spoiler]',
    ].join('\n'),
  },
];

/**
 * Centers text lines using Steam-safe Braille Pattern Blank (U+2800) characters.
 */
export function centerLineWithBraille(line: string, targetCols = 32): string {
  const clean = line.replace(new RegExp(`^${INVISIBLE_SPACE}+`), '');
  if (!clean.trim()) return clean;
  // Strip BBCode tags when estimating visual character width
  const visual = clean.replace(/\[\/?[a-z0-9=:/._-]+\]/gi, '');
  const visualLen = Array.from(visual).length;
  const padCount = Math.max(0, Math.floor((targetCols - visualLen) / 2));
  return `${INVISIBLE_SPACE.repeat(padCount)}${clean}`;
}
