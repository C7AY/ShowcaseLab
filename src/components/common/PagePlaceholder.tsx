import type { ReactNode } from 'react';
import { ArrowRight, type LucideIcon } from 'lucide-react';
import type { PageId } from '../../types/navigation';

export interface PlaceholderAction {
  label: string;
  target: PageId;
  primary?: boolean;
}

interface PagePlaceholderProps {
  icon: LucideIcon;
  section?: string;
  title: string;
  summary: string;
  specs: string[];
  plannedFeatures: Array<{
    title: string;
    detail: string;
  }>;
  previewSlot: ReactNode;
  actions?: PlaceholderAction[];
  onNavigate: (pageId: PageId) => void;
}

export function PagePlaceholder({
  icon: Icon,
  section,
  title,
  summary,
  specs,
  plannedFeatures,
  previewSlot,
  actions = [],
  onNavigate,
}: PagePlaceholderProps) {
  return (
    <div className="space-y-8">
      {/* Header block */}
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between border-b border-white/[0.08] pb-6">
        <div className="space-y-2.5 max-w-2xl">
          <div className="flex items-center gap-2 text-xs text-[#9aa5b4]">
            <Icon className="h-4 w-4 text-[#66c0f4] shrink-0" aria-hidden="true" />
            <span>{section ? `${section} · Шаг 1` : 'Раздел в разработке · Шаг 1'}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            {title}
          </h1>
          <p className="text-[15px] leading-relaxed text-[#9aa5b4]">
            {summary}
          </p>
        </div>

        {actions.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {actions.map((action) => (
              <button
                key={action.target + action.label}
                type="button"
                onClick={() => onNavigate(action.target)}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#66c0f4] cursor-pointer ${
                  action.primary
                    ? 'bg-[#66c0f4] font-semibold text-[#0b0e14] hover:bg-[#8fd3fa]'
                    : 'border border-white/[0.1] bg-[#1e2430] text-[#e2e8f0] hover:border-[#66c0f4]/40 hover:text-white'
                }`}
              >
                <span>{action.label}</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Unboxed specification metadata strip */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs sm:text-[13px] text-[#9aa5b4] font-mono tabular-nums">
        {specs.map((spec, idx) => (
          <span key={spec} className="inline-flex items-center gap-3">
            {idx > 0 && (
              <span aria-hidden="true" className="text-[#6f7b8a]">
                ·
              </span>
            )}
            <span>{spec}</span>
          </span>
        ))}
      </div>

      {/* Blueprint mockup canvas */}
      <section
        aria-label="Схема будущего модуля"
        className="rounded-xl border border-white/[0.08] bg-[#1e2430] p-5 sm:p-6"
      >
        <div className="mb-4 flex items-center justify-between gap-4 border-b border-white/[0.06] pb-3">
          <h2 className="font-display text-sm font-semibold text-white">
            Схема рабочей области
          </h2>
          <span className="text-xs text-[#6f7b8a]">Каркас интерфейса</span>
        </div>
        {previewSlot}
      </section>

      {/* Planned features list */}
      <section aria-label="Планируемый функционал" className="space-y-4">
        <h2 className="font-display text-base font-semibold text-white">
          Что появится в следующих шагах
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {plannedFeatures.map((feature, index) => (
            <div
              key={feature.title}
              className="rounded-xl border border-white/[0.08] bg-[#151922] p-5"
            >
              <p className="font-mono text-xs tabular-nums text-[#66c0f4] mb-2">
                {String(index + 1).padStart(2, '0')}.
              </p>
              <h3 className="font-display text-[15px] font-semibold text-white mb-1.5">
                {feature.title}
              </h3>
              <p className="text-sm leading-relaxed text-[#9aa5b4]">
                {feature.detail}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
