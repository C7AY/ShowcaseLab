export type SteamThemeId =
  | 'dark'
  | 'transparent'
  | 'default'
  | 'midnight'
  | 'cosmic'
  | 'steel'
  | 'purple'
  | 'muted-red';

export interface SteamThemeVars {
  id: SteamThemeId;
  label: string;
  gradientRight: string;
  gradientLeft: string;
  gradientBackground: string;
  gradientBackgroundRight: string;
  gradientBackgroundLeft: string;
  colorShowcaseHeader: string;
  gradientShowcaseHeaderLeft: string;
  btnBackground: string;
  btnBackgroundHover: string;
  btnOutline: string;
}

/**
 * Exact CSS variable palettes extracted from Steam's profilev2.css
 * and the saved GameProfileTheme HTML reference.
 */
export const STEAM_PROFILE_THEMES: SteamThemeVars[] = [
  {
    id: 'transparent',
    label: 'Прозрачная (Game Profile)',
    gradientRight: 'rgba(255, 255, 255, 0)',
    gradientLeft: 'rgba(255, 255, 255, 0)',
    gradientBackground: 'rgba(255, 255, 255, 0)',
    gradientBackgroundRight: 'rgba(255, 255, 255, 0)',
    gradientBackgroundLeft: 'rgba(255, 255, 255, 0)',
    colorShowcaseHeader: 'rgba(255, 255, 255, 0)',
    gradientShowcaseHeaderLeft: 'rgba(255, 255, 255, 0)',
    btnBackground: 'rgba(0, 0, 0, 0.25)',
    btnBackgroundHover: 'rgba(255, 255, 255, 0.12)',
    btnOutline: 'rgba(255, 255, 255, 0.12)',
  },
  {
    id: 'dark',
    label: 'Тёмная (Dark Mode)',
    gradientRight: 'rgba(49, 49, 49, 0.233)',
    gradientLeft: 'rgba(51, 51, 51, 0.37)',
    gradientBackground: 'rgba(24, 24, 24, 0.93)',
    gradientBackgroundRight: 'rgba(34, 34, 34, 0)',
    gradientBackgroundLeft: 'rgba(32, 32, 32, 0.13)',
    colorShowcaseHeader: 'rgba(0, 0, 0, 0.5)',
    gradientShowcaseHeaderLeft: 'rgba(0, 0, 0, 0.5)',
    btnBackground: 'rgba(0, 0, 0, 0.5)',
    btnBackgroundHover: 'rgb(40, 40, 40)',
    btnOutline: 'rgb(80, 80, 80)',
  },
  {
    id: 'default',
    label: 'По умолчанию',
    gradientRight: 'rgba(109, 38, 44, 0.301)',
    gradientLeft: 'rgba(50, 255, 193, 0.103)',
    gradientBackground: 'rgba(34, 35, 48, 0.93)',
    gradientBackgroundRight: 'rgba(109, 38, 44, 0)',
    gradientBackgroundLeft: 'rgba(50, 255, 193, 0.103)',
    colorShowcaseHeader: 'rgba(43, 45, 68, 0.93)',
    gradientShowcaseHeaderLeft: 'rgba(115, 173, 184, 0.247)',
    btnBackground: 'rgb(43, 52, 68)',
    btnBackgroundHover: 'rgb(53, 62, 78)',
    btnOutline: 'rgb(93, 102, 118)',
  },
  {
    id: 'midnight',
    label: 'Полночь',
    gradientRight: 'rgba(51, 54, 253, 0.233)',
    gradientLeft: 'rgba(12, 85, 241, 0.37)',
    gradientBackground: 'rgba(10, 14, 32, 0.93)',
    gradientBackgroundRight: 'rgba(51, 54, 253, 0)',
    gradientBackgroundLeft: 'rgba(12, 85, 241, 0.13)',
    colorShowcaseHeader: 'rgba(34, 32, 61, 0.93)',
    gradientShowcaseHeaderLeft: 'rgba(20, 33, 68, 0.93)',
    btnBackground: 'rgb(38, 36, 68)',
    btnBackgroundHover: 'rgb(48, 46, 78)',
    btnOutline: 'rgb(88, 86, 108)',
  },
  {
    id: 'cosmic',
    label: 'Космос',
    gradientRight: 'rgba(248, 70, 180, 0.301)',
    gradientLeft: 'rgba(9, 243, 99, 0.247)',
    gradientBackground: 'rgba(46, 13, 36, 0.93)',
    gradientBackgroundRight: 'rgba(70, 227, 248, 0)',
    gradientBackgroundLeft: 'rgba(239, 243, 9, 0.13)',
    colorShowcaseHeader: 'rgba(57, 24, 61, 0.93)',
    gradientShowcaseHeaderLeft: 'rgba(20, 60, 68, 0.93)',
    btnBackground: 'rgb(90, 40, 92)',
    btnBackgroundHover: 'rgb(100, 50, 102)',
    btnOutline: 'rgb(140, 90, 142)',
  },
  {
    id: 'steel',
    label: 'Сталь',
    gradientRight: 'rgba(70, 106, 128, 0.233)',
    gradientLeft: 'rgba(86, 120, 134, 0.37)',
    gradientBackground: 'rgba(41, 46, 51, 0.93)',
    gradientBackgroundRight: 'rgba(17, 24, 29, 0)',
    gradientBackgroundLeft: 'rgba(19, 27, 31, 0)',
    colorShowcaseHeader: 'rgba(55, 62, 76, 0.93)',
    gradientShowcaseHeaderLeft: 'rgba(68, 83, 93, 0.93)',
    btnBackground: 'rgb(66, 76, 92)',
    btnBackgroundHover: 'rgb(76, 86, 102)',
    btnOutline: 'rgb(106, 126, 142)',
  },
  {
    id: 'purple',
    label: 'Пурпур',
    gradientRight: 'rgba(60, 44, 76, 1)',
    gradientLeft: 'rgba(82, 41, 128, 0.58)',
    gradientBackground: 'rgba(32, 2, 67, 0.5)',
    gradientBackgroundRight: '#0f021f',
    gradientBackgroundLeft: '#150329',
    colorShowcaseHeader: '#4c2f69',
    gradientShowcaseHeaderLeft: '#29113f',
    btnBackground: '#40245c',
    btnBackgroundHover: '#5f3c80',
    btnOutline: '#603689',
  },
  {
    id: 'muted-red',
    label: 'Алая',
    gradientRight: 'rgba(142, 40, 40, 0.23)',
    gradientLeft: 'rgba(163, 53, 53, 0.37)',
    gradientBackground: 'rgba(96, 17, 2, 0.3)',
    gradientBackgroundRight: 'rgba(253, 51, 51, 0)',
    gradientBackgroundLeft: 'rgba(241, 12, 12, 0.13)',
    colorShowcaseHeader: 'rgba(49, 9, 9, 0.81)',
    gradientShowcaseHeaderLeft: 'rgba(182, 27, 23, 0.35)',
    btnBackground: 'rgb(58, 13, 10)',
    btnBackgroundHover: 'rgb(105, 26, 21)',
    btnOutline: 'rgb(108, 90, 86)',
  },
];

export function getSteamTheme(id: SteamThemeId): SteamThemeVars {
  return (
    STEAM_PROFILE_THEMES.find((t) => t.id === id) ?? STEAM_PROFILE_THEMES[0]
  );
}

/**
 * Exact level badge ring colors from Steam's shared_global.css
 */
export function getSteamLevelRingColor(level: number): string {
  const mod = level % 100;
  if (level >= 100) {
    if (mod >= 90) return '#d5bf6a';
    if (mod >= 80) return '#a4566f';
    if (mod >= 70) return '#c252c9';
    if (mod >= 60) return '#7652c9';
    if (mod >= 50) return '#4e8ddb';
    if (mod >= 40) return '#467a3c';
    if (mod >= 30) return '#fecc23';
    if (mod >= 20) return '#d95b43';
    if (mod >= 10) return '#c02942';
    return '#b8c4d0';
  }
  if (level >= 90) return '#997c52';
  if (level >= 80) return '#542437';
  if (level >= 70) return '#c252c9';
  if (level >= 60) return '#7652c9';
  if (level >= 50) return '#4e8ddb';
  if (level >= 40) return '#467a3c';
  if (level >= 30) return '#fecc23';
  if (level >= 20) return '#d95b43';
  if (level >= 10) return '#c02942';
  return '#9b9b9b';
}
