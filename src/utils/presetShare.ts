import { STEAM_BACKGROUNDS } from '../data/backgrounds';
import type { FramePresetId } from '../data/frames';
import type {
  BuilderDraft,
  CanvasLayer,
  ShowcaseMode,
  WorkshopRows,
} from '../types/builder';

export interface ShareablePresetConfig {
  version: 1;
  name: string;
  mode: ShowcaseMode;
  workshopRows: WorkshopRows;
  showcaseHeight: number;
  background: {
    sourceType: 'db' | 'url';
    dbId?: string;
    url: string;
    name: string;
    isVideo: boolean;
  };
  frameId: FramePresetId;
  frameColor: string;
  frameOpacity: number;
  layers: Array<
    | {
        type: 'text';
        name: string;
        text: string;
        x: number;
        y: number;
        rotation: number;
        opacity: number;
        fontFamily: string;
        fontSize: number;
        fontStyle: 'normal' | 'bold';
        fill: string;
        shadowEnabled: boolean;
        shadowColor: string;
        shadowBlur: number;
        scaleX: number;
        scaleY: number;
      }
    | {
        type: 'image';
        name: string;
        src: string;
        x: number;
        y: number;
        width: number;
        height: number;
        rotation: number;
        opacity: number;
        flipX: boolean;
        scaleX: number;
        scaleY: number;
      }
  >;
}

export interface GalleryPresetItem {
  id: string;
  title: string;
  author: string;
  sourceUrl?: string;
  previewUrl: string;
  videoUrl?: string;
  tags: string[];
  config: ShareablePresetConfig;
}

/** In-memory preset handoff from Gallery -> Builder */
let pendingPresetToApply: ShareablePresetConfig | null = null;

export function queuePresetForBuilder(config: ShareablePresetConfig): void {
  pendingPresetToApply = config;
}

export function consumePresetForBuilder(): ShareablePresetConfig | null {
  const current = pendingPresetToApply;
  pendingPresetToApply = null;
  return current;
}

export function serializeDraftToPreset(
  draft: BuilderDraft,
  title: string
): { config: ShareablePresetConfig; skippedLocalFiles: number } {
  let skippedLocalFiles = 0;

  const layers: ShareablePresetConfig['layers'] = [];
  for (const layer of draft.layers) {
    if (layer.type === 'text') {
      layers.push({
        type: 'text',
        name: layer.name,
        text: layer.text,
        x: layer.x,
        y: layer.y,
        rotation: layer.rotation,
        opacity: layer.opacity,
        fontFamily: layer.fontFamily,
        fontSize: layer.fontSize,
        fontStyle: layer.fontStyle,
        fill: layer.fill,
        shadowEnabled: layer.shadowEnabled,
        shadowColor: layer.shadowColor,
        shadowBlur: layer.shadowBlur,
        scaleX: layer.scaleX,
        scaleY: layer.scaleY,
      });
    } else if (/^https?:\/\//i.test(layer.src)) {
      layers.push({
        type: 'image',
        name: layer.name,
        src: layer.src,
        x: layer.x,
        y: layer.y,
        width: layer.width,
        height: layer.height,
        rotation: layer.rotation,
        opacity: layer.opacity,
        flipX: layer.flipX,
        scaleX: layer.scaleX,
        scaleY: layer.scaleY,
      });
    } else {
      skippedLocalFiles += 1;
    }
  }

  let bgSourceType: 'db' | 'url' = draft.background.sourceType === 'db' ? 'db' : 'url';
  let bgUrl = draft.background.url;
  if (draft.background.sourceType === 'file') {
    skippedLocalFiles += 1;
    bgSourceType = 'db';
    bgUrl = '';
  }

  return {
    config: {
      version: 1,
      name: title.trim() || 'Новый пресет ShowCaseLab',
      mode: draft.mode,
      workshopRows: draft.workshopRows,
      showcaseHeight: draft.showcaseHeight,
      background: {
        sourceType: bgSourceType,
        dbId: draft.background.dbId,
        url: /^https?:\/\//i.test(bgUrl) ? bgUrl : '',
        name: draft.background.name,
        isVideo: draft.background.isVideo,
      },
      frameId: draft.frameId,
      frameColor: draft.frameColor,
      frameOpacity: draft.frameOpacity,
      layers,
    },
    skippedLocalFiles,
  };
}

export function buildGitHubIssueUrl(
  repo: string,
  title: string,
  config: ShareablePresetConfig
): string {
  const safeRepo = repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  const issueTitle = `[Preset] ${title.trim() || config.name}`;
  const body = [
    `### Пресет витрины Steam (${config.mode})`,
    '',
    'Прикрепите сюда скриншот превью или прямую ссылку на `.mp4` / `.webm` / Imgur.',
    '',
    '```json',
    JSON.stringify(config, null, 2),
    '```',
  ].join('\n');

  const params = new URLSearchParams({
    labels: 'preset',
    title: issueTitle,
    body,
  });

  return `https://github.com/${safeRepo}/issues/new?${params.toString()}`;
}

export function presetToBuilderPatch(config: ShareablePresetConfig): Partial<BuilderDraft> {
  const dbBg =
    config.background.sourceType === 'db' && config.background.dbId
      ? STEAM_BACKGROUNDS.find((b) => b.id === config.background.dbId)
      : STEAM_BACKGROUNDS[0];

  const useRemoteUrl =
    config.background.sourceType === 'url' && /^https?:\/\//i.test(config.background.url);

  const layers: CanvasLayer[] = config.layers.map((layer, idx) => {
    const baseId = `preset-${Date.now()}-${idx}`;
    if (layer.type === 'text') {
      return {
        ...layer,
        id: baseId,
        visible: true,
        locked: false,
      };
    }
    return {
      ...layer,
      id: baseId,
      visible: true,
      locked: false,
      naturalWidth: layer.width,
      naturalHeight: layer.height,
    };
  });

  return {
    mode: config.mode,
    workshopRows: config.workshopRows,
    showcaseHeight: config.showcaseHeight,
    background: useRemoteUrl
      ? {
          sourceType: 'url',
          url: config.background.url,
          name: config.background.name || 'Фон из пресета',
          isVideo: config.background.isVideo,
          naturalWidth: 1920,
          naturalHeight: 1080,
        }
      : {
          sourceType: 'db',
          dbId: dbBg?.id ?? STEAM_BACKGROUNDS[0].id,
          url: dbBg?.imageUrl ?? STEAM_BACKGROUNDS[0].imageUrl,
          name: dbBg?.name ?? STEAM_BACKGROUNDS[0].name,
          isVideo: false,
          naturalWidth: 1920,
          naturalHeight: 1080,
        },
    layers,
    frameId: config.frameId,
    frameColor: config.frameColor,
    frameOpacity: config.frameOpacity,
  };
}

interface GithubIssueApiItem {
  id: number;
  number: number;
  title: string;
  html_url: string;
  body?: string | null;
  user?: { login?: string };
  labels?: Array<{ name?: string }>;
}

export function parsePresetFromGithubIssue(
  issue: GithubIssueApiItem
): GalleryPresetItem | null {
  const body = issue.body ?? '';
  const jsonMatch = body.match(/```json\s*([\s\S]*?)```/i);
  if (!jsonMatch) return null;

  try {
    const parsed = JSON.parse(jsonMatch[1]) as ShareablePresetConfig;
    if (!parsed || !parsed.mode || !parsed.background) return null;

    const videoMatch = body.match(/https?:\/\/[^\s)"']+\.(?:mp4|webm)(?:\?[^\s)"']*)?/i);
    const imgMatch =
      body.match(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/i)?.[1] ??
      body.match(/https?:\/\/[^\s)"']+\.(?:png|jpe?g|webp|gif)(?:\?[^\s)"']*)?/i)?.[0];

    const fallbackBg =
      (parsed.background.dbId
        ? STEAM_BACKGROUNDS.find((b) => b.id === parsed.background.dbId)
        : undefined) ?? STEAM_BACKGROUNDS[0];

    const tags = (issue.labels ?? [])
      .map((l) => l.name ?? '')
      .filter((n) => n && n.toLowerCase() !== 'preset');

    return {
      id: `gh-${issue.number}`,
      title: issue.title.replace(/^\[preset\]\s*/i, '').trim() || parsed.name,
      author: issue.user?.login ?? 'community',
      sourceUrl: issue.html_url,
      previewUrl: imgMatch || fallbackBg.imageUrl,
      videoUrl: videoMatch?.[0],
      tags: tags.length > 0 ? tags : [parsed.mode],
      config: parsed,
    };
  } catch {
    return null;
  }
}

export const BUILTIN_STARTER_PRESETS: GalleryPresetItem[] = [
  {
    id: 'starter-steam-animated',
    title: 'Неоновый минимализм',
    author: 'ShowCaseLab',
    previewUrl: STEAM_BACKGROUNDS[0].imageUrl,
    tags: ['artwork', 'анимация', 'steam'],
    config: {
      version: 1,
      name: 'Неоновый минимализм',
      mode: 'artwork',
      workshopRows: 1,
      showcaseHeight: 820,
      background: {
        sourceType: 'db',
        dbId: STEAM_BACKGROUNDS[0].id,
        url: STEAM_BACKGROUNDS[0].imageUrl,
        name: STEAM_BACKGROUNDS[0].name,
        isVideo: false,
      },
      frameId: 'corner-brackets',
      frameColor: '#66c0f4',
      frameOpacity: 0.9,
      layers: [
        {
          type: 'text',
          name: 'STEAM',
          text: 'STEAM',
          x: 612,
          y: 615,
          rotation: 0,
          opacity: 0.95,
          fontFamily: '"Plus Jakarta Sans", sans-serif',
          fontSize: 64,
          fontStyle: 'bold',
          fill: '#ffffff',
          shadowEnabled: true,
          shadowColor: '#66c0f4',
          shadowBlur: 22,
          scaleX: 1,
          scaleY: 1,
        },
      ],
    },
  },
  {
    id: 'starter-steam-workshop',
    title: 'Сетка мастерской',
    author: 'ShowCaseLab',
    previewUrl: STEAM_BACKGROUNDS[2].imageUrl,
    tags: ['workshop', 'тёмный', 'steam'],
    config: {
      version: 1,
      name: 'Сетка мастерской',
      mode: 'workshop',
      workshopRows: 1,
      showcaseHeight: 760,
      background: {
        sourceType: 'db',
        dbId: STEAM_BACKGROUNDS[2].id,
        url: STEAM_BACKGROUNDS[2].imageUrl,
        name: STEAM_BACKGROUNDS[2].name,
        isVideo: false,
      },
      frameId: 'thin-steam',
      frameColor: '#9aa5b4',
      frameOpacity: 0.75,
      layers: [
        {
          type: 'text',
          name: 'PROFILE',
          text: 'PROFILE',
          x: 625,
          y: 590,
          rotation: 0,
          opacity: 0.92,
          fontFamily: 'Georgia, serif',
          fontSize: 54,
          fontStyle: 'bold',
          fill: '#f1f5f9',
          shadowEnabled: true,
          shadowColor: '#66c0f4',
          shadowBlur: 14,
          scaleX: 1,
          scaleY: 1,
        },
      ],
    },
  },
  {
    id: 'starter-steam-featured',
    title: 'Избранный профиль',
    author: 'ShowCaseLab',
    previewUrl: STEAM_BACKGROUNDS[3].imageUrl,
    tags: ['featured', 'атмосфера', 'steam'],
    config: {
      version: 1,
      name: 'Избранный профиль',
      mode: 'featured',
      workshopRows: 1,
      showcaseHeight: 820,
      background: {
        sourceType: 'db',
        dbId: STEAM_BACKGROUNDS[3].id,
        url: STEAM_BACKGROUNDS[3].imageUrl,
        name: STEAM_BACKGROUNDS[3].name,
        isVideo: false,
      },
      frameId: 'neon-double',
      frameColor: '#2dd4bf',
      frameOpacity: 0.85,
      layers: [
        {
          type: 'text',
          name: 'ARTWORK',
          text: 'ARTWORK',
          x: 685,
          y: 620,
          rotation: 0,
          opacity: 0.95,
          fontFamily: '"JetBrains Mono", monospace',
          fontSize: 58,
          fontStyle: 'bold',
          fill: '#ffffff',
          shadowEnabled: true,
          shadowColor: '#2dd4bf',
          shadowBlur: 20,
          scaleX: 1,
          scaleY: 1,
        },
      ],
    },
  },
  {
    id: 'starter-steam-classic',
    title: 'Классическая витрина',
    author: 'ShowCaseLab',
    previewUrl: STEAM_BACKGROUNDS[1].imageUrl,
    tags: ['artwork', 'статика', 'steam'],
    config: {
      version: 1,
      name: 'Классическая витрина',
      mode: 'artwork',
      workshopRows: 1,
      showcaseHeight: 820,
      background: {
        sourceType: 'db',
        dbId: STEAM_BACKGROUNDS[1].id,
        url: STEAM_BACKGROUNDS[1].imageUrl,
        name: STEAM_BACKGROUNDS[1].name,
        isVideo: false,
      },
      frameId: 'vignette-bottom',
      frameColor: '#66c0f4',
      frameOpacity: 0.85,
      layers: [
        {
          type: 'text',
          name: 'STEAM',
          text: 'STEAM',
          x: 620,
          y: 880,
          rotation: 0,
          opacity: 0.9,
          fontFamily: '"DM Sans", sans-serif',
          fontSize: 48,
          fontStyle: 'bold',
          fill: '#e2e8f0',
          shadowEnabled: true,
          shadowColor: '#000000',
          shadowBlur: 12,
          scaleX: 1,
          scaleY: 1,
        },
      ],
    },
  },
];
