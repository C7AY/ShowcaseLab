import { useState } from 'react';
import { Pipette } from 'lucide-react';
import { PRESET_COLORS_13 } from '../../data/palette';
import { InlineColorPicker } from './InlineColorPicker';

interface ColorPalette14Props {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}

/**
 * 14-square reference color palette: cell 1 toggles an inline HSV/HEX picker,
 * cells 2-14 are vivid presets inside a clean obsidian container.
 */
export function ColorPalette14({ label, value, onChange }: ColorPalette14Props) {
  const normalized = value.toLowerCase();
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <div className="space-y-2">
      <span className="block text-xs font-medium text-[#d4d4d8]">{label}</span>
      <div className="rounded-xl bg-[#111113] p-2.5 border border-white/[0.06]">
        <div className="grid grid-cols-5 gap-2">
          <button
            type="button"
            title="Свой цвет (палитра)"
            aria-label={`${label} — свой цвет`}
            onClick={() => setPickerOpen((o) => !o)}
            className={`relative flex aspect-square cursor-pointer items-center justify-center rounded-lg border transition-transform hover:scale-[1.04] overflow-hidden ${
              pickerOpen ? 'border-white ring-2 ring-white/40' : 'border-white/[0.15]'
            }`}
            style={{
              backgroundImage:
                'repeating-linear-gradient(135deg, #27272a 0px, #27272a 4px, #1f1f22 4px, #1f1f22 8px)',
            }}
          >
            <span
              className="absolute inset-0 opacity-35"
              style={{ backgroundColor: value }}
            />
            <Pipette className="relative z-10 h-3.5 w-3.5 text-white drop-shadow" />
          </button>

          {PRESET_COLORS_13.map((preset) => {
            const isSelected = normalized === preset.hex.toLowerCase();
            return (
              <button
                key={preset.hex}
                type="button"
                title={preset.name}
                aria-label={`${label}: ${preset.name}`}
                onClick={() => onChange(preset.hex)}
                className={`aspect-square rounded-lg transition-transform hover:scale-[1.05] cursor-pointer ${
                  isSelected
                    ? 'ring-2 ring-white ring-offset-2 ring-offset-[#111113]'
                    : 'border border-white/[0.12]'
                }`}
                style={{ backgroundColor: preset.hex }}
              />
            );
          })}
        </div>

        {pickerOpen && (
          <InlineColorPicker
            value={value}
            onChange={onChange}
            onClose={() => setPickerOpen(false)}
          />
        )}
      </div>
    </div>
  );
}

interface PercentSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  formatValue?: (val: number) => string;
  onChange: (value: number) => void;
}

/**
 * Obsidian slider with pure white value pill badge matching the reference Builder UI.
 */
export function PercentSlider({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '%',
  formatValue,
  onChange,
}: PercentSliderProps) {
  const displayText = formatValue ? formatValue(value) : `${value}${suffix}`;
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(0.0001, max - min)) * 100));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#e4e4e7]">{label}</span>
        <span className="min-w-[48px] rounded-md bg-white px-2 py-0.5 text-center font-mono text-[11px] font-semibold tabular-nums text-[#0d0d0f]">
          {displayText}
        </span>
      </div>
      <div className="relative flex items-center">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[#2e2e33] accent-white"
          style={{
            background: `linear-gradient(to right, #ffffff 0%, #ffffff ${pct}%, #2e2e33 ${pct}%, #2e2e33 100%)`,
          }}
        />
      </div>
    </div>
  );
}
