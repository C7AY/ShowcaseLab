import { useCallback, useEffect, useRef, useState } from 'react';
import { saveAs } from 'file-saver';
import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import { Download, RotateCcw, Upload, UserSquare2 } from 'lucide-react';
import { STEAM_BACKGROUNDS } from '../data/backgrounds';
import { EDITOR_FONTS } from '../types/builder';
import {
  decodeGifFrames,
  type DecodedGifResult,
} from '../utils/gifEngine';

type AvatarFrameStyle =
  | 'none'
  | 'neon-solid'
  | 'double-line'
  | 'corners'
  | 'cyber-cut'
  | 'soft-glow';

const AVATAR_SIZE = 184;

const FRAME_STYLES: Array<{ id: AvatarFrameStyle; label: string }> = [
  { id: 'none', label: 'Без рамки' },
  { id: 'neon-solid', label: 'Неон' },
  { id: 'double-line', label: 'Двойная' },
  { id: 'corners', label: 'Уголки' },
  { id: 'cyber-cut', label: 'Срезы' },
  { id: 'soft-glow', label: 'Свечение' },
];

const SWATCHES = ['#66c0f4', '#ffffff', '#38bdf8', '#22c55e', '#f59e0b', '#f43f5e'];

function drawAvatarComposite(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource | null,
  sourceW: number,
  sourceH: number,
  opts: {
    zoom: number;
    offsetX: number;
    offsetY: number;
    frameStyle: AvatarFrameStyle;
    frameColor: string;
    frameWidth: number;
    nickname: string;
    fontFamily: string;
    fontSize: number;
    textBold: boolean;
    textColor: string;
    textY: number;
    glowEnabled: boolean;
    glowColor: string;
    glowBlur: number;
    scrimEnabled: boolean;
    pulseFactor?: number;
  }
) {
  const s = AVATAR_SIZE;
  const pulse = opts.pulseFactor ?? 1;

  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(0, 0, s, s);

  // Draw cover-cropped source image with zoom & pan
  if (source && sourceW > 0 && sourceH > 0) {
    const coverScale = Math.max(s / sourceW, s / sourceH) * opts.zoom;
    const drawW = sourceW * coverScale;
    const drawH = sourceH * coverScale;
    const dx = (s - drawW) / 2 + opts.offsetX;
    const dy = (s - drawH) / 2 + opts.offsetY;
    ctx.drawImage(source, dx, dy, drawW, drawH);
  }

  // Optional bottom contrast scrim for readable nickname
  if (opts.scrimEnabled && opts.nickname.trim()) {
    const grad = ctx.createLinearGradient(0, s * 0.45, 0, s);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(8,11,17,0.84)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);
  }

  // Draw selected frame style
  if (opts.frameStyle !== 'none') {
    const lw = Math.max(1, opts.frameWidth);
    const half = lw / 2;
    ctx.save();
    ctx.strokeStyle = opts.frameColor;
    ctx.lineWidth = lw;

    switch (opts.frameStyle) {
      case 'neon-solid':
        ctx.shadowColor = opts.frameColor;
        ctx.shadowBlur = 10 * pulse;
        ctx.strokeRect(half + 1, half + 1, s - lw - 2, s - lw - 2);
        break;

      case 'double-line':
        ctx.strokeRect(half + 1, half + 1, s - lw - 2, s - lw - 2);
        ctx.globalAlpha = 0.6;
        ctx.lineWidth = 1;
        ctx.strokeRect(lw + 5, lw + 5, s - (lw + 5) * 2, s - (lw + 5) * 2);
        break;

      case 'corners': {
        const len = 30;
        const p = half + 2;
        const r = s - p;
        ctx.shadowColor = opts.frameColor;
        ctx.shadowBlur = 6 * pulse;
        ctx.beginPath();
        ctx.moveTo(p, p + len);
        ctx.lineTo(p, p);
        ctx.lineTo(p + len, p);
        ctx.moveTo(r - len, p);
        ctx.lineTo(r, p);
        ctx.lineTo(r, p + len);
        ctx.moveTo(p, r - len);
        ctx.lineTo(p, r);
        ctx.lineTo(p + len, r);
        ctx.moveTo(r - len, r);
        ctx.lineTo(r, r);
        ctx.lineTo(r, r - len);
        ctx.stroke();
        break;
      }

      case 'cyber-cut': {
        const cut = 22;
        const p = half + 2;
        const r = s - p;
        ctx.shadowColor = opts.frameColor;
        ctx.shadowBlur = 8 * pulse;
        ctx.beginPath();
        ctx.moveTo(p + cut, p);
        ctx.lineTo(r, p);
        ctx.lineTo(r, r - cut);
        ctx.lineTo(r - cut, r);
        ctx.lineTo(p, r);
        ctx.lineTo(p, p + cut);
        ctx.closePath();
        ctx.stroke();
        break;
      }

      case 'soft-glow': {
        const inset = ctx.createRadialGradient(s / 2, s / 2, s * 0.25, s / 2, s / 2, s * 0.72);
        inset.addColorStop(0, 'rgba(0,0,0,0)');
        inset.addColorStop(1, opts.frameColor);
        ctx.globalAlpha = 0.35 + 0.15 * pulse;
        ctx.fillStyle = inset;
        ctx.fillRect(0, 0, s, s);
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = Math.max(1.5, lw * 0.6);
        ctx.strokeRect(1, 1, s - 2, s - 2);
        break;
      }
    }
    ctx.restore();
  }

  // Draw nickname with optional neon glow
  const text = opts.nickname.trim();
  if (text) {
    ctx.save();
    ctx.font = `${opts.textBold ? '700' : '500'} ${opts.fontSize}px ${opts.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = opts.textColor;

    if (opts.glowEnabled) {
      ctx.shadowColor = opts.glowColor;
      ctx.shadowBlur = opts.glowBlur * pulse;
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 4;
    }
    ctx.fillText(text, s / 2, opts.textY, s - 16);
    if (opts.glowEnabled) {
      // Crisp inner pass
      ctx.shadowBlur = Math.max(2, (opts.glowBlur * pulse) / 3);
      ctx.fillText(text, s / 2, opts.textY, s - 16);
    }
    ctx.restore();
  }
}

export function AvatarMakerPage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const small64Ref = useRef<HTMLCanvasElement | null>(null);
  const small32Ref = useRef<HTMLCanvasElement | null>(null);
  const ownedUrlsRef = useRef<string[]>([]);

  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const [sourceGif, setSourceGif] = useState<DecodedGifResult | null>(null);
  const [sourceName, setSourceName] = useState(STEAM_BACKGROUNDS[0].name);
  const [gifFrameIdx, setGifFrameIdx] = useState(0);

  // Transform & style settings
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [frameStyle, setFrameStyle] = useState<AvatarFrameStyle>('neon-solid');
  const [frameColor, setFrameColor] = useState('#66c0f4');
  const [frameWidth, setFrameWidth] = useState(4);
  const [nickname, setNickname] = useState('PLAYER');
  const [fontFamily, setFontFamily] = useState(EDITOR_FONTS[0].value);
  const [fontSize, setFontSize] = useState(24);
  const [textBold, setTextBold] = useState(true);
  const [textColor, setTextColor] = useState('#ffffff');
  const [textY, setTextY] = useState(154);
  const [glowEnabled, setGlowEnabled] = useState(true);
  const [glowColor, setGlowColor] = useState('#66c0f4');
  const [glowBlur, setGlowBlur] = useState(12);
  const [scrimEnabled, setScrimEnabled] = useState(true);

  const [isExportingGif, setIsExportingGif] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      for (const u of ownedUrlsRef.current) URL.revokeObjectURL(u);
      ownedUrlsRef.current = [];
    };
  }, []);

  // Load default starter background image
  useEffect(() => {
    const first = STEAM_BACKGROUNDS[0];
    if (!first) return;
    const img = new window.Image();
    if (/^https?:\/\//i.test(first.imageUrl)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => setSourceImg(img);
    img.src = first.imageUrl;
  }, []);

  // Animate preview if an animated GIF was uploaded
  useEffect(() => {
    if (!sourceGif || sourceGif.frames.length <= 1) return;
    let cancelled = false;
    let idx = 0;

    const tick = () => {
      if (cancelled) return;
      const delay = sourceGif.frames[idx]?.delayMs ?? 100;
      setGifFrameIdx(idx);
      idx = (idx + 1) % sourceGif.frames.length;
      window.setTimeout(tick, delay);
    };
    const timer = window.setTimeout(tick, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sourceGif]);

  const drawCurrentToCanvas = useCallback(
    (canvas: HTMLCanvasElement, pulseFactor = 1) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      let source: CanvasImageSource | null = sourceImg;
      let sw = sourceImg?.naturalWidth ?? 0;
      let sh = sourceImg?.naturalHeight ?? 0;

      if (sourceGif && sourceGif.frames.length > 0) {
        const frame = sourceGif.frames[gifFrameIdx % sourceGif.frames.length];
        const tmp = document.createElement('canvas');
        tmp.width = sourceGif.width;
        tmp.height = sourceGif.height;
        const tctx = tmp.getContext('2d');
        if (tctx) {
          tctx.putImageData(frame.imageData, 0, 0);
          source = tmp;
          sw = sourceGif.width;
          sh = sourceGif.height;
        }
      }

      drawAvatarComposite(ctx, source, sw, sh, {
        zoom,
        offsetX,
        offsetY,
        frameStyle,
        frameColor,
        frameWidth,
        nickname,
        fontFamily,
        fontSize,
        textBold,
        textColor,
        textY,
        glowEnabled,
        glowColor,
        glowBlur,
        scrimEnabled,
        pulseFactor,
      });
    },
    [
      sourceImg,
      sourceGif,
      gifFrameIdx,
      zoom,
      offsetX,
      offsetY,
      frameStyle,
      frameColor,
      frameWidth,
      nickname,
      fontFamily,
      fontSize,
      textBold,
      textColor,
      textY,
      glowEnabled,
      glowColor,
      glowBlur,
      scrimEnabled,
    ]
  );

  // Sync live canvases (184px, 64px, 32px)
  useEffect(() => {
    const main = previewCanvasRef.current;
    if (!main) return;
    drawCurrentToCanvas(main);

    if (small64Ref.current) {
      const ctx = small64Ref.current.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, 64, 64);
        ctx.drawImage(main, 0, 0, 64, 64);
      }
    }
    if (small32Ref.current) {
      const ctx = small32Ref.current.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, 32, 32);
        ctx.drawImage(main, 0, 0, 32, 32);
      }
    }
  }, [drawCurrentToCanvas]);

  const handleUploadFile = async (file: File) => {
    setErrorMsg(null);
    const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
    const url = URL.createObjectURL(file);
    ownedUrlsRef.current.push(url);

    try {
      if (isGif) {
        const decoded = await decodeGifFrames(file);
        setSourceGif(decoded);
        setSourceImg(null);
        setGifFrameIdx(0);
      } else {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new window.Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Не удалось загрузить изображение.'));
          el.src = url;
        });
        setSourceImg(img);
        setSourceGif(null);
      }
      setSourceName(file.name);
      setZoom(1);
      setOffsetX(0);
      setOffsetY(0);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка загрузки файла.');
    }
  };

  const handleSelectPresetBg = (url: string, name: string) => {
    setErrorMsg(null);
    const img = new window.Image();
    if (/^https?:\/\//i.test(url)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      setSourceImg(img);
      setSourceGif(null);
      setSourceName(name);
      setZoom(1);
      setOffsetX(0);
      setOffsetY(0);
    };
    img.src = url;
  };

  const handleDownloadPng = () => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (blob) {
        const safeNick = nickname.trim().replace(/[^a-zA-Z0-9а-яА-Я_-]+/g, '_') || 'avatar';
        saveAs(blob, `${safeNick}_184x184.png`);
      }
    }, 'image/png');
  };

  const handleDownloadGif = async () => {
    setIsExportingGif(true);
    setErrorMsg(null);

    try {
      const work = document.createElement('canvas');
      work.width = AVATAR_SIZE;
      work.height = AVATAR_SIZE;
      const wctx = work.getContext('2d', { willReadFrequently: true });
      if (!wctx) throw new Error('Не удалось создать Canvas.');

      const encoder = GIFEncoder();

      if (sourceGif && sourceGif.frames.length > 0) {
        const tmp = document.createElement('canvas');
        tmp.width = sourceGif.width;
        tmp.height = sourceGif.height;
        const tctx = tmp.getContext('2d');
        if (!tctx) throw new Error('Ошибка декодирования кадра.');

        for (let i = 0; i < sourceGif.frames.length; i++) {
          const frame = sourceGif.frames[i];
          tctx.putImageData(frame.imageData, 0, 0);
          drawAvatarComposite(wctx, tmp, sourceGif.width, sourceGif.height, {
            zoom,
            offsetX,
            offsetY,
            frameStyle,
            frameColor,
            frameWidth,
            nickname,
            fontFamily,
            fontSize,
            textBold,
            textColor,
            textY,
            glowEnabled,
            glowColor,
            glowBlur,
            scrimEnabled,
          });
          const data = wctx.getImageData(0, 0, AVATAR_SIZE, AVATAR_SIZE).data;
          const palette = quantize(data, 200, { format: 'rgb565' });
          const idx = applyPalette(data, palette, 'rgb565');
          encoder.writeFrame(idx, AVATAR_SIZE, AVATAR_SIZE, {
            palette,
            delay: frame.delayMs,
            repeat: 0,
          });
          await new Promise((r) => window.setTimeout(r, 0));
        }
      } else {
        // Create smooth 16-frame pulsing neon glow GIF from static image
        const frames = 16;
        for (let i = 0; i < frames; i++) {
          const phase = (i / frames) * Math.PI * 2;
          const pulse = 0.65 + 0.55 * (0.5 + 0.5 * Math.sin(phase));
          drawAvatarComposite(
            wctx,
            sourceImg,
            sourceImg?.naturalWidth ?? 0,
            sourceImg?.naturalHeight ?? 0,
            {
              zoom,
              offsetX,
              offsetY,
              frameStyle,
              frameColor,
              frameWidth,
              nickname,
              fontFamily,
              fontSize,
              textBold,
              textColor,
              textY,
              glowEnabled,
              glowColor,
              glowBlur,
              scrimEnabled,
              pulseFactor: pulse,
            }
          );
          const data = wctx.getImageData(0, 0, AVATAR_SIZE, AVATAR_SIZE).data;
          const palette = quantize(data, 200, { format: 'rgb565' });
          const idx = applyPalette(data, palette, 'rgb565');
          encoder.writeFrame(idx, AVATAR_SIZE, AVATAR_SIZE, {
            palette,
            delay: 90,
            repeat: 0,
          });
          await new Promise((r) => window.setTimeout(r, 0));
        }
      }

      encoder.finish();
      const blob = new Blob([new Uint8Array(encoder.bytes())], { type: 'image/gif' });
      const safeNick = nickname.trim().replace(/[^a-zA-Z0-9а-яА-Я_-]+/g, '_') || 'avatar';
      saveAs(blob, `${safeNick}_184x184.gif`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось создать GIF.');
    } finally {
      setIsExportingGif(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 border-b border-white/[0.08] pb-5">
        <div className="flex items-center gap-2 text-xs text-[#9aa5b4]">
          <UserSquare2 className="h-4 w-4 text-[#66c0f4]" aria-hidden="true" />
          <span>Инструменты · 184×184 px · PNG и GIF</span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
          Аватарка с ником и рамкой
        </h1>
        <p className="text-sm text-[#9aa5b4] max-w-2xl">
          Создайте статичный или анимированный GIF-аватар Steam 184×184 px с рамкой и неоновой подписью прямо в браузере.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-[#f43f5e]/40 bg-[#f43f5e]/10 px-4 py-3 text-sm text-[#fecdd3]">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Preview column */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex flex-col items-center justify-center gap-5 rounded-xl border border-white/[0.08] bg-[#151922] p-6">
            <canvas
              ref={previewCanvasRef}
              width={AVATAR_SIZE}
              height={AVATAR_SIZE}
              className="h-[220px] w-[220px] rounded-md border border-white/[0.12] bg-[#0b0e14] shadow-2xl"
            />
            <p className="font-mono text-xs tabular-nums text-[#9aa5b4]">
              {sourceName} · {sourceGif ? `GIF (${sourceGif.frames.length} кадр.)` : 'Статика'} · 184×184 px
            </p>

            {/* Real Steam sizes strip */}
            <div className="flex w-full items-center justify-around border-t border-white/[0.06] pt-4">
              <div className="flex items-center gap-2.5">
                <canvas
                  ref={small64Ref}
                  width={64}
                  height={64}
                  className="h-12 w-12 rounded-sm border border-white/[0.1]"
                />
                <span className="text-xs text-[#9aa5b4]">Список друзей</span>
              </div>
              <div className="flex items-center gap-2">
                <canvas
                  ref={small32Ref}
                  width={32}
                  height={32}
                  className="h-8 w-8 rounded-sm border border-white/[0.1]"
                />
                <span className="text-xs text-[#9aa5b4]">Чат</span>
              </div>
            </div>
          </div>

          {/* Upload & starter presets */}
          <div className="rounded-xl border border-white/[0.08] bg-[#151922] p-4 space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadFile(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#66c0f4]/12 border border-[#66c0f4]/35 px-4 py-2.5 text-sm font-medium text-[#66c0f4] hover:bg-[#66c0f4]/20 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              <span>Загрузить картинку или GIF</span>
            </button>

            <div className="grid grid-cols-5 gap-1.5">
              {STEAM_BACKGROUNDS.slice(0, 10).map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  title={bg.name}
                  onClick={() => handleSelectPresetBg(bg.imageUrl, bg.name)}
                  className="aspect-square overflow-hidden rounded border border-white/[0.1] hover:border-[#66c0f4] cursor-pointer"
                >
                  <img
                    src={bg.imageUrl}
                    alt={bg.name}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          </div>

          {/* Export buttons */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="flex items-center justify-center gap-2 rounded-lg bg-[#66c0f4] px-4 py-2.5 text-sm font-semibold text-[#0b0e14] hover:bg-[#8fd3fa] cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>Скачать PNG</span>
            </button>
            <button
              type="button"
              disabled={isExportingGif}
              onClick={() => void handleDownloadGif()}
              className="flex items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-[#1e2430] px-4 py-2.5 text-sm font-medium text-white hover:border-[#66c0f4]/50 disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>{isExportingGif ? 'Сборка...' : 'Скачать GIF'}</span>
            </button>
          </div>
        </div>

        {/* Settings column */}
        <div className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#151922] p-5 space-y-5">
          {/* Image crop */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-white">Кадрирование</h2>
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setOffsetX(0);
                  setOffsetY(0);
                }}
                className="inline-flex items-center gap-1 text-xs text-[#9aa5b4] hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" /> Сброс
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs text-[#9aa5b4]">
                <span>Масштаб ({Math.round(zoom * 100)}%)</span>
                <input
                  type="range"
                  min={1}
                  max={2.6}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="w-full accent-[#66c0f4]"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9aa5b4]">
                <span>Сдвиг X ({offsetX} px)</span>
                <input
                  type="range"
                  min={-120}
                  max={120}
                  value={offsetX}
                  onChange={(e) => setOffsetX(Number(e.target.value))}
                  className="w-full accent-[#66c0f4]"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9aa5b4]">
                <span>Сдвиг Y ({offsetY} px)</span>
                <input
                  type="range"
                  min={-120}
                  max={120}
                  value={offsetY}
                  onChange={(e) => setOffsetY(Number(e.target.value))}
                  className="w-full accent-[#66c0f4]"
                />
              </label>
            </div>
          </div>

          {/* Frame */}
          <div className="space-y-3 border-t border-white/[0.06] pt-4">
            <h2 className="font-display text-sm font-semibold text-white">Рамка</h2>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {FRAME_STYLES.map((style) => (
                <button
                  key={style.id}
                  type="button"
                  onClick={() => setFrameStyle(style.id)}
                  className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    frameStyle === style.id
                      ? 'border-[#66c0f4] bg-[#66c0f4]/12 text-[#66c0f4]'
                      : 'border-white/[0.08] bg-[#0b0e14] text-[#9aa5b4] hover:text-white'
                  }`}
                >
                  {style.label}
                </button>
              ))}
            </div>

            {frameStyle !== 'none' && (
              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={frameColor}
                    onChange={(e) => setFrameColor(e.target.value)}
                    className="h-8 w-9 rounded border border-white/[0.12] bg-[#0b0e14] cursor-pointer"
                  />
                  {SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Цвет рамки ${c}`}
                      onClick={() => setFrameColor(c)}
                      className="h-6 w-6 rounded border border-white/[0.18] cursor-pointer"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <label className="flex items-center gap-2 text-xs text-[#9aa5b4]">
                  <span>Толщина</span>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={frameWidth}
                    onChange={(e) => setFrameWidth(Number(e.target.value))}
                    className="w-24 accent-[#66c0f4]"
                  />
                  <span className="font-mono tabular-nums text-white">{frameWidth}px</span>
                </label>
              </div>
            )}
          </div>

          {/* Nickname */}
          <div className="space-y-3 border-t border-white/[0.06] pt-4">
            <h2 className="font-display text-sm font-semibold text-white">Никнейм и неон</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-[#9aa5b4]">
                <span>Текст ника</span>
                <input
                  type="text"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="Оставьте пустым без ника"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-sm text-white focus:border-[#66c0f4] focus:outline-none"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9aa5b4]">
                <span>Шрифт</span>
                <select
                  value={fontFamily}
                  onChange={(e) => setFontFamily(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-xs text-white focus:border-[#66c0f4] focus:outline-none"
                >
                  {EDITOR_FONTS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs text-[#9aa5b4]">
                <span>Размер ({fontSize} px)</span>
                <input
                  type="range"
                  min={12}
                  max={44}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="w-full accent-[#66c0f4]"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9aa5b4]">
                <span>Позиция Y ({textY} px)</span>
                <input
                  type="range"
                  min={22}
                  max={164}
                  value={textY}
                  onChange={(e) => setTextY(Number(e.target.value))}
                  className="w-full accent-[#66c0f4]"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9aa5b4]">
                <span>Свечение ({glowBlur} px)</span>
                <input
                  type="range"
                  min={0}
                  max={28}
                  disabled={!glowEnabled}
                  value={glowBlur}
                  onChange={(e) => setGlowBlur(Number(e.target.value))}
                  className="w-full accent-[#66c0f4] disabled:opacity-40"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[#e2e8f0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={textBold}
                  onChange={(e) => setTextBold(e.target.checked)}
                  className="accent-[#66c0f4]"
                />
                Жирный
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-[#e2e8f0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={glowEnabled}
                  onChange={(e) => setGlowEnabled(e.target.checked)}
                  className="accent-[#66c0f4]"
                />
                Неоновое свечение
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-[#e2e8f0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={scrimEnabled}
                  onChange={(e) => setScrimEnabled(e.target.checked)}
                  className="accent-[#66c0f4]"
                />
                Подложка снизу
              </label>

              <div className="flex items-center gap-2 ml-auto">
                <label className="inline-flex items-center gap-1.5 text-xs text-[#9aa5b4]">
                  Текст
                  <input
                    type="color"
                    value={textColor}
                    onChange={(e) => setTextColor(e.target.value)}
                    className="h-7 w-8 rounded border border-white/[0.12] bg-[#0b0e14] cursor-pointer"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-[#9aa5b4]">
                  Неон
                  <input
                    type="color"
                    value={glowColor}
                    onChange={(e) => setGlowColor(e.target.value)}
                    className="h-7 w-8 rounded border border-white/[0.12] bg-[#0b0e14] cursor-pointer"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
