import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface Hsv {
  h: number; // 0..360
  s: number; // 0..1
  v: number; // 0..1
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = (hex || '#66c0f4').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 102, g: 192, b: 244 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (c: number) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function rgbToHsv(r: number, g: number, b: number): Hsv {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function hsvToHex({ h, s, v }: Hsv): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

interface InlineColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
  onClose?: () => void;
}

/**
 * Self-contained inline HSV + HEX color picker that expands directly in document flow.
 * Avoids browser native <input type="color"> popup jumping inside scrollable sidebars/iframes.
 */
export function InlineColorPicker({ value, onChange, onClose }: InlineColorPickerProps) {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#66c0f4';
  const [hsv, setHsv] = useState<Hsv>(() => {
    const { r, g, b } = hexToRgb(safeHex);
    return rgbToHsv(r, g, b);
  });
  const [hexDraft, setHexDraft] = useState(safeHex.toUpperCase());
  const svRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    if (!/^#[0-9a-fA-F]{6}$/.test(value)) return;
    setHexDraft(value.toUpperCase());
    if (!draggingRef.current) {
      const { r, g, b } = hexToRgb(value);
      setHsv(rgbToHsv(r, g, b));
    }
  }, [value]);

  const applyHsv = (next: Hsv) => {
    setHsv(next);
    const hex = hsvToHex(next);
    setHexDraft(hex.toUpperCase());
    onChange(hex);
  };

  const updateSvFromPointer = (clientX: number, clientY: number) => {
    const el = svRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const s = clamp((clientX - rect.left) / rect.width, 0, 1);
    const v = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
    applyHsv({ ...hsv, s, v });
  };

  const pureHueHex = hsvToHex({ h: hsv.h, s: 1, v: 1 });

  return (
    <div className="mt-2 rounded-xl border border-white/[0.12] bg-[#111113] p-2.5 space-y-2.5 shadow-lg">
      <div
        ref={svRef}
        role="application"
        aria-label="Выбор оттенка и яркости"
        onPointerDown={(e) => {
          e.preventDefault();
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateSvFromPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateSvFromPointer(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        className="relative h-28 w-full rounded-lg cursor-crosshair select-none touch-none overflow-hidden border border-white/[0.1]"
        style={{ backgroundColor: pureHueHex }}
      >
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(to right, #ffffff, transparent)' }}
        />
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(to top, #000000, transparent)' }}
        />
        <span
          className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
            backgroundColor: safeHex,
          }}
        />
      </div>

      {/* Hue spectrum bar */}
      <input
        type="range"
        min={0}
        max={359}
        value={Math.round(hsv.h)}
        aria-label="Оттенок (Hue)"
        onChange={(e) => applyHsv({ ...hsv, h: Number(e.target.value) })}
        className="h-3 w-full cursor-pointer appearance-none rounded-full border border-white/[0.12] accent-white"
        style={{
          background:
            'linear-gradient(to right, #ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ec4899, #ef4444)',
        }}
      />

      {/* Live swatch + HEX input + Close */}
      <div className="flex items-center gap-2">
        <span
          className="h-6 w-6 shrink-0 rounded-md border border-white/20"
          style={{ backgroundColor: safeHex }}
        />
        <input
          type="text"
          value={hexDraft}
          maxLength={7}
          aria-label="HEX код цвета"
          onChange={(e) => {
            const raw = e.target.value.trim();
            const normalized = raw.startsWith('#') ? raw : `#${raw}`;
            setHexDraft(normalized.toUpperCase());
            if (/^#[0-9a-fA-F]{6}$/.test(normalized)) {
              const { r, g, b } = hexToRgb(normalized);
              setHsv(rgbToHsv(r, g, b));
              onChange(normalized.toLowerCase());
            }
          }}
          className="flex-1 min-w-0 rounded-md border border-white/[0.12] bg-[#18181b] px-2 py-1 font-mono text-[11px] uppercase text-white focus:border-[#66c0f4] focus:outline-none"
        />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть палитру"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-[#a1a1aa] hover:bg-white/[0.12] hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
