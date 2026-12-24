import { saveAs } from 'file-saver';
import JSZip from 'jszip';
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
let pendingPresetPackage: {
  name: string;
  patch: Partial<BuilderDraft>;
  createdObjectUrls: string[];
} | null = null;

export function queuePresetForBuilder(config: ShareablePresetConfig): void {
  pendingPresetToApply = config;
}

export function consumePresetForBuilder(): ShareablePresetConfig | null {
  const current = pendingPresetToApply;
  pendingPresetToApply = null;
  return current;
}

export function queuePresetPackageForBuilder(
  name: string,
  patch: Partial<BuilderDraft>,
  createdObjectUrls: string[]
): void {
  pendingPresetPackage = { name, patch, createdObjectUrls };
}

export function consumePresetPackageForBuilder(): {
  name: string;
  patch: Partial<BuilderDraft>;
  createdObjectUrls: string[];
} | null {
  const current = pendingPresetPackage;
  pendingPresetPackage = null;
  return current;
}

interface PresetPackageManifest {
  format: 'showcaselab-preset-package';
  version: 2;
  name: string;
  author?: string;
  exportedAt: string;
  draft: Record<string, unknown>;
  assetMap: Record<string, { path: string; mimeType: string; name: string }>;
}

function guessExtFromMime(mimeType: string, fallbackName: string): string {
  const match = fallbackName.match(/\.(png|jpe?g|webp|gif|mp4|webm|mov|ogg)$/i);
  if (match) return `.${match[1].toLowerCase()}`;
  if (/gif/i.test(mimeType)) return '.gif';
  if (/webp/i.test(mimeType)) return '.webp';
  if (/jpe?g/i.test(mimeType)) return '.jpg';
  if (/webm/i.test(mimeType)) return '.webm';
  if (/mp4/i.test(mimeType)) return '.mp4';
  if (/mov|quicktime/i.test(mimeType)) return '.mov';
  return '.png';
}

function safeSlug(input: string): string {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9а-яё_-]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'preset';
}

async function packLayersForPackage(
  layers: CanvasLayer[],
  zip: JSZip,
  assetMap: PresetPackageManifest['assetMap'],
  prefix: string
): Promise<Array<Record<string, unknown>>> {
  const out: Array<Record<string, unknown>> = [];
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    if (layer.type === 'text') {
      out.push({ ...layer });
      continue;
    }
    const { localBlob, ...rest } = layer;
    if (localBlob) {
      const key = `${prefix}-layer-${i}`;
      const mimeType = layer.mimeType || localBlob.type || 'image/png';
      const path = `assets/${key}${guessExtFromMime(mimeType, layer.name)}`;
      zip.file(path, localBlob);
      assetMap[key] = { path, mimeType, name: layer.name };
      out.push({ ...rest, src: '', _assetKey: key, mimeType });
    } else if (/^https?:\/\//i.test(layer.src)) {
      out.push({ ...rest });
    } else if (layer.src.startsWith('blob:')) {
      try {
        const res = await fetch(layer.src);
        const blob = await res.blob();
        const key = `${prefix}-layer-${i}`;
        const mimeType = layer.mimeType || blob.type || 'image/png';
        const path = `assets/${key}${guessExtFromMime(mimeType, layer.name)}`;
        zip.file(path, blob);
        assetMap[key] = { path, mimeType, name: layer.name };
        out.push({ ...rest, src: '', _assetKey: key, mimeType });
      } catch {
        // skip unreadable blob
      }
    }
  }
  return out;
}

/**
 * Exports a complete self-contained ShowCaseLab preset package (.showcaselab.zip)
 * bundling both settings JSON and every local image / animated GIF / video asset.
 */
export async function exportPresetPackageZip(
  draft: BuilderDraft,
  title: string,
  author = 'Пользователь'
): Promise<{ filename: string; assetCount: number; sizeBytes: number }> {
  const zip = new JSZip();
  const assetMap: PresetPackageManifest['assetMap'] = {};

  const bg: Record<string, unknown> = {
    sourceType: draft.background.sourceType,
    dbId: draft.background.dbId,
    url: /^https?:\/\//i.test(draft.background.url) ? draft.background.url : '',
    name: draft.background.name,
    mimeType: draft.background.mimeType,
    isVideo: draft.background.isVideo,
    naturalWidth: draft.background.naturalWidth,
    naturalHeight: draft.background.naturalHeight,
  };

  if (draft.background.sourceType === 'file') {
    let bgBlob: Blob | undefined = draft.background.localFile;
    if (!bgBlob && draft.background.url.startsWith('blob:')) {
      try {
        const r = await fetch(draft.background.url);
        bgBlob = await r.blob();
      } catch {
        bgBlob = undefined;
      }
    }
    if (bgBlob) {
      const mimeType = draft.background.mimeType || bgBlob.type || (draft.background.isVideo ? 'video/mp4' : 'image/png');
      const path = `assets/background${guessExtFromMime(mimeType, draft.background.name)}`;
      zip.file(path, bgBlob);
      assetMap.background = { path, mimeType, name: draft.background.name };
      bg.url = '';
      bg._assetKey = 'background';
    }
  }

  const primaryLayers = await packLayersForPackage(draft.layers, zip, assetMap, 'primary');
  const showcases = draft.showcases
    ? await Promise.all(
        draft.showcases.map(async (sc, idx) => ({
          ...sc,
          scene: {
            ...sc.scene,
            layers: await packLayersForPackage(
              sc.scene.layers,
              zip,
              assetMap,
              `showcase-${idx}`
            ),
          },
        }))
      )
    : undefined;

  const secondaryScene = draft.secondaryScene
    ? {
        ...draft.secondaryScene,
        layers: await packLayersForPackage(draft.secondaryScene.layers, zip, assetMap, 'secondary'),
      }
    : undefined;
  const avatarScene = draft.avatarScene
    ? {
        ...draft.avatarScene,
        layers: await packLayersForPackage(draft.avatarScene.layers, zip, assetMap, 'avatar'),
      }
    : undefined;

  const cleanTitle = title.trim() || 'Пресет ShowCaseLab';
  const manifest: PresetPackageManifest = {
    format: 'showcaselab-preset-package',
    version: 2,
    name: cleanTitle,
    author: author.trim() || 'Пользователь',
    exportedAt: new Date().toISOString(),
    assetMap,
    draft: {
      mode: draft.mode,
      workshopRows: draft.workshopRows,
      showcaseHeight: draft.showcaseHeight,
      secondaryShowcase: draft.secondaryShowcase,
      background: bg,
      layers: primaryLayers,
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
      showcases,
      secondaryScene,
      avatarEnabled: draft.avatarEnabled,
      avatarScene,
      steamAvatar: draft.steamAvatar,
      steamAvatarFrame: draft.steamAvatarFrame,
      steamProfileMeta: draft.steamProfileMeta,
    },
  };

  zip.file('preset.json', JSON.stringify(manifest, null, 2));
  const readme = [
    `ShowCaseLab — Пакет пресета «${cleanTitle}»`,
    `Автор: ${manifest.author}`,
    `Дата экспорта: ${manifest.exportedAt}`,
    `Вложенных медиафайлов: ${Object.keys(assetMap).length}`,
    '',
    'Как импортировать:',
    'Откройте раздел «Пресеты» в ShowCaseLab и нажмите «Импорт пакета (.zip / .json)».',
  ].join('\r\n');
  zip.file('README.txt', readme);

  const blob = await zip.generateAsync({ type: 'blob' });
  const filename = `${safeSlug(cleanTitle)}.showcaselab.zip`;
  saveAs(blob, filename);
  return { filename, assetCount: Object.keys(assetMap).length, sizeBytes: blob.size };
}

async function restoreLayersFromPackage(
  rawLayers: unknown,
  zip: JSZip | null,
  assetMap: PresetPackageManifest['assetMap'],
  createdObjectUrls: string[]
): Promise<CanvasLayer[]> {
  if (!Array.isArray(rawLayers)) return [];
  const restored: CanvasLayer[] = [];
  for (let i = 0; i < rawLayers.length; i++) {
    const raw = rawLayers[i] as Record<string, unknown>;
    if (!raw || typeof raw !== 'object') continue;
    if (raw.type === 'text') {
      restored.push({ ...(raw as unknown as CanvasLayer), id: `pkg-txt-${Date.now()}-${i}` });
      continue;
    }
    const assetKey = typeof raw._assetKey === 'string' ? raw._assetKey : null;
    const clean = { ...raw };
    delete clean._assetKey;

    if (assetKey && zip && assetMap[assetKey]) {
      const meta = assetMap[assetKey];
      const entry = zip.file(meta.path);
      if (entry) {
        const ab = await entry.async('arraybuffer');
        const blob = new Blob([ab], { type: meta.mimeType });
        const url = URL.createObjectURL(blob);
        createdObjectUrls.push(url);
        restored.push({
          ...(clean as unknown as CanvasLayer),
          id: `pkg-img-${Date.now()}-${i}`,
          src: url,
          localBlob: blob,
          mimeType: meta.mimeType,
        } as CanvasLayer);
        continue;
      }
    }
    if (typeof clean.src === 'string' && /^https?:\/\//i.test(clean.src)) {
      restored.push({
        ...(clean as unknown as CanvasLayer),
        id: `pkg-img-${Date.now()}-${i}`,
      } as CanvasLayer);
    }
  }
  return restored;
}

/**
 * Imports either a self-contained .showcaselab.zip package (with bundled assets)
 * or a plain .json ShareablePresetConfig / manifest file.
 */
export async function importPresetPackageFile(file: File): Promise<{
  name: string;
  author: string;
  patch: Partial<BuilderDraft>;
  createdObjectUrls: string[];
}> {
  const createdObjectUrls: string[] = [];
  const isZip = /\.zip$/i.test(file.name) || /zip/i.test(file.type);

  if (!isZip) {
    const text = await file.text();
    const rawParsed = JSON.parse(text) as Record<string, unknown>;
    if (rawParsed && rawParsed.format === 'showcaselab-preset-package' && rawParsed.draft && typeof rawParsed.draft === 'object') {
      const manifest = rawParsed as unknown as Partial<PresetPackageManifest>;
      const d = rawParsed.draft as Record<string, unknown>;
      return {
        name: manifest.name || file.name,
        author: manifest.author || 'Сообщество',
        patch: {
          mode: d.mode as ShowcaseMode | undefined,
          workshopRows: d.workshopRows as WorkshopRows | undefined,
          showcaseHeight: d.showcaseHeight as number | undefined,
          background: d.background as BuilderDraft['background'] | undefined,
          layers: await restoreLayersFromPackage(d.layers, null, {}, createdObjectUrls),
          frameId: d.frameId as FramePresetId | undefined,
          frameColor: d.frameColor as string | undefined,
          frameOpacity: d.frameOpacity as number | undefined,
        },
        createdObjectUrls,
      };
    }
    if (rawParsed && rawParsed.mode && rawParsed.background) {
      const legacy = rawParsed as unknown as ShareablePresetConfig;
      return {
        name: legacy.name || file.name,
        author: 'Сообщество',
        patch: presetToBuilderPatch(legacy),
        createdObjectUrls,
      };
    }
    throw new Error('Файл не похож на пресет ShowCaseLab (.zip или .json).');
  }

  const zip = await JSZip.loadAsync(file);
  const jsonFile = zip.file('preset.json');
  if (!jsonFile) {
    throw new Error('В архиве не найден файл preset.json.');
  }
  const manifestText = await jsonFile.async('string');
  const manifest = JSON.parse(manifestText) as PresetPackageManifest;
  if (manifest.format !== 'showcaselab-preset-package' || !manifest.draft) {
    throw new Error('Неподдерживаемый формат preset.json внутри архива.');
  }

  const d = manifest.draft as Record<string, unknown>;
  const assetMap = manifest.assetMap ?? {};
  const rawBg = (d.background ?? {}) as Record<string, unknown>;
  let background = rawBg as unknown as BuilderDraft['background'];

  if (typeof rawBg._assetKey === 'string' && assetMap[rawBg._assetKey]) {
    const meta = assetMap[rawBg._assetKey];
    const entry = zip.file(meta.path);
    if (entry) {
      const ab = await entry.async('arraybuffer');
      const blob = new Blob([ab], { type: meta.mimeType });
      const url = URL.createObjectURL(blob);
      createdObjectUrls.push(url);
      background = {
        sourceType: 'file',
        url,
        name: meta.name || String(rawBg.name || 'Фон из пакета'),
        mimeType: meta.mimeType,
        isVideo: Boolean(rawBg.isVideo),
        localFile: blob,
        naturalWidth: Number(rawBg.naturalWidth) || 1920,
        naturalHeight: Number(rawBg.naturalHeight) || 1080,
      };
    }
  }

  const primaryLayers = await restoreLayersFromPackage(d.layers, zip, assetMap, createdObjectUrls);

  let secondaryScene = d.secondaryScene as BuilderDraft['secondaryScene'];
  if (secondaryScene && Array.isArray(secondaryScene.layers)) {
    secondaryScene = {
      ...secondaryScene,
      layers: await restoreLayersFromPackage(secondaryScene.layers, zip, assetMap, createdObjectUrls),
    };
  }

  let avatarScene = d.avatarScene as BuilderDraft['avatarScene'];
  if (avatarScene && Array.isArray(avatarScene.layers)) {
    avatarScene = {
      ...avatarScene,
      layers: await restoreLayersFromPackage(avatarScene.layers, zip, assetMap, createdObjectUrls),
    };
  }

  let showcases = d.showcases as BuilderDraft['showcases'];
  if (Array.isArray(showcases)) {
    showcases = await Promise.all(
      showcases.map(async (sc) => ({
        ...sc,
        scene: {
          ...sc.scene,
          layers: await restoreLayersFromPackage(sc.scene?.layers, zip, assetMap, createdObjectUrls),
        },
      }))
    );
  }

  return {
    name: manifest.name || file.name,
    author: manifest.author || 'Сообщество',
    createdObjectUrls,
    patch: {
      mode: d.mode as ShowcaseMode | undefined,
      workshopRows: d.workshopRows as WorkshopRows | undefined,
      showcaseHeight: d.showcaseHeight as number | undefined,
      secondaryShowcase: d.secondaryShowcase as BuilderDraft['secondaryShowcase'],
      background,
      layers: primaryLayers,
      frameId: d.frameId as FramePresetId | undefined,
      frameColor: d.frameColor as string | undefined,
      frameOpacity: d.frameOpacity as number | undefined,
      layerOrder: d.layerOrder as BuilderDraft['layerOrder'],
      groupFlags: d.groupFlags as BuilderDraft['groupFlags'],
      bgTransform: d.bgTransform as BuilderDraft['bgTransform'],
      characterAnim: d.characterAnim as BuilderDraft['characterAnim'],
      frameSettings: d.frameSettings as BuilderDraft['frameSettings'],
      effectSettings: d.effectSettings as BuilderDraft['effectSettings'],
      glitchSettings: d.glitchSettings as BuilderDraft['glitchSettings'],
      showcases,
      secondaryScene,
      avatarEnabled: d.avatarEnabled as boolean | undefined,
      avatarScene,
      steamAvatar: d.steamAvatar as BuilderDraft['steamAvatar'],
      steamAvatarFrame: d.steamAvatarFrame as BuilderDraft['steamAvatarFrame'],
      steamProfileMeta: d.steamProfileMeta as BuilderDraft['steamProfileMeta'],
    },
  };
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
    tags: ['Шаблоны Builder', 'Неон', 'анимация'],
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
    tags: ['Шаблоны Builder', 'Монохром', 'Готика'],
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
    author: 'AuraDesign',
    previewUrl: STEAM_BACKGROUNDS[3].imageUrl,
    tags: ['Шаблоны Builder', 'Неон', 'Мягкая палитра'],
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
    author: 'NordStudio',
    previewUrl: STEAM_BACKGROUNDS[1].imageUrl,
    tags: ['Шаблоны Builder', 'Фэнтези и доспехи', 'Монохром'],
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
