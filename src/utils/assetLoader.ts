export interface LocalAssetItem {
  id: string;
  label: string;
  filename: string;
  url: string;
  isVideo: boolean;
  isGif: boolean;
}

function fileBaseName(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] || path;
}

function isVideoPath(path: string): boolean {
  return /\.(webm|mp4)$/i.test(path);
}

function isGifPath(path: string): boolean {
  return /\.gif$/i.test(path);
}

function mapGlobEntries(
  modules: Record<string, string>,
  labelFormatter: (filename: string, index: number) => string,
  prefix: string
): LocalAssetItem[] {
  const entries = Object.entries(modules).sort(([a], [b]) => a.localeCompare(b));
  return entries.map(([path, url], index) => {
    const filename = fileBaseName(path);
    return {
      id: `${prefix}-${index}-${filename}`,
      label: labelFormatter(filename, index),
      filename,
      url,
      isVideo: isVideoPath(filename),
      isGif: isGifPath(filename),
    };
  });
}

// Auto-scan local asset folders via Vite import.meta.glob (safe when folders are empty!)
const frameModules = import.meta.glob<string>(
  '../assets/frames/*.{png,webp,svg,PNG,WEBP,SVG}',
  { eager: true, import: 'default' }
);

const shimmerModules = import.meta.glob<string>(
  '../assets/shimmers/*.{webm,mp4,gif,WEBM,MP4,GIF}',
  { eager: true, import: 'default' }
);

const effectModules = import.meta.glob<string>(
  '../assets/effects/*.{webm,mp4,gif,png,WEBM,MP4,GIF,PNG}',
  { eager: true, import: 'default' }
);

export const LOCAL_FRAMES: LocalAssetItem[] = mapGlobEntries(
  frameModules,
  (filename, idx) => `Рамка ${idx + 1} (${filename.replace(/\.[^.]+$/, '')})`,
  'frame'
);

export const LOCAL_SHIMMERS: LocalAssetItem[] = mapGlobEntries(
  shimmerModules,
  (_filename, idx) => `${idx + 1} Анимация`,
  'shimmer'
);

export const LOCAL_EFFECTS: LocalAssetItem[] = mapGlobEntries(
  effectModules,
  (filename, idx) => `Эффект ${idx + 1} (${filename.replace(/\.[^.]+$/, '')})`,
  'effect'
);
