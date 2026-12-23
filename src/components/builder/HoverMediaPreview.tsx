import { useRef } from 'react';
import type { LocalAssetItem } from '../../utils/assetLoader';

interface HoverMediaPreviewProps {
  asset: LocalAssetItem;
  className?: string;
}

/**
 * Renders video previews that play strictly on cursor hover (onMouseEnter -> play, onMouseLeave -> pause)
 * to keep browser CPU/GPU usage minimal in catalogs.
 */
export function HoverMediaPreview({ asset, className = '' }: HoverMediaPreviewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  if (asset.isVideo) {
    return (
      <video
        ref={videoRef}
        src={asset.url}
        muted
        loop
        playsInline
        preload="metadata"
        onMouseEnter={() => {
          videoRef.current?.play().catch(() => {});
        }}
        onMouseLeave={() => {
          const v = videoRef.current;
          if (v) {
            v.pause();
            v.currentTime = 0;
          }
        }}
        className={className}
      />
    );
  }

  return (
    <img
      src={asset.url}
      alt={asset.label}
      loading="lazy"
      className={className}
    />
  );
}
