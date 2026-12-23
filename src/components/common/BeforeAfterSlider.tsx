import { useCallback, useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';

interface BeforeAfterSliderProps {
  beforeSrc: string;
  afterSrc: string;
  beforeLabel: string;
  afterLabel: string;
  alt?: string;
}

export function BeforeAfterSlider({
  beforeSrc,
  afterSrc,
  beforeLabel,
  afterLabel,
  alt = 'Сравнение GIF до и после сжатия',
}: BeforeAfterSliderProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState(50);
  const [isDragging, setIsDragging] = useState(false);

  const updateFromClientX = useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.max(0, Math.min(100, pct)));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setPosition((p) => Math.max(0, p - 4));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setPosition((p) => Math.min(100, p + 4));
    }
  };

  return (
    <div
      ref={containerRef}
      role="slider"
      tabIndex={0}
      aria-label="Сравнение до и после"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(position)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
      className="relative select-none overflow-hidden rounded-xl border border-white/[0.1] bg-[#0b0e14] cursor-ew-resize touch-none focus-visible:outline-2 focus-visible:outline-[#66c0f4]"
      style={{
        backgroundImage:
          'linear-gradient(45deg, #131822 25%, transparent 25%), linear-gradient(-45deg, #131822 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #131822 75%), linear-gradient(-45deg, transparent 75%, #131822 75%)',
        backgroundSize: '20px 20px',
        backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
      }}
    >
      {/* After image (bottom full layer) */}
      <img
        src={afterSrc}
        alt={`${alt} — после`}
        draggable={false}
        className="block w-full max-h-[480px] object-contain pointer-events-none"
      />

      {/* Before image (clipped left side) */}
      <img
        src={beforeSrc}
        alt={`${alt} — до`}
        draggable={false}
        style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        className="absolute inset-0 h-full w-full object-contain pointer-events-none"
      />

      {/* Top corner labels with contrast scrims */}
      <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-[#0b0e14]/85 border border-white/[0.12] px-2.5 py-1 font-mono text-[11px] tabular-nums text-white backdrop-blur-sm">
        {beforeLabel}
      </span>
      <span className="pointer-events-none absolute right-3 top-3 rounded-md bg-[#0b0e14]/85 border border-[#66c0f4]/40 px-2.5 py-1 font-mono text-[11px] tabular-nums text-[#66c0f4] backdrop-blur-sm">
        {afterLabel}
      </span>

      {/* Vertical divider line & handle */}
      <div
        className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#66c0f4] shadow-[0_0_12px_rgba(102,192,244,0.8)]"
        style={{ left: `${position}%`, transform: 'translateX(-50%)' }}
      >
        <div className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#66c0f4] bg-[#0b0e14] text-[#66c0f4] shadow-lg">
          <MoveHorizontal className="h-4 w-4" />
        </div>
      </div>
    </div>
  );
}
