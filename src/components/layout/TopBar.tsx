import { ChevronRight, Eye, Menu } from 'lucide-react';
import { findNavLeafById } from '../../config/navigation';
import type { PageId } from '../../types/navigation';

interface TopBarProps {
  activePage: PageId;
  onOpenMobileMenu: () => void;
  onSelectPage: (pageId: PageId) => void;
}

export function TopBar({
  activePage,
  onOpenMobileMenu,
  onSelectPage,
}: TopBarProps) {
  const current = findNavLeafById(activePage);
  const isPreview = activePage === 'preview';

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-white/[0.08] bg-[#151922]/90 px-4 sm:px-6 lg:px-8 backdrop-blur-md">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Открыть меню навигации"
          className="lg:hidden flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-[#1e2430] text-[#e2e8f0] hover:border-[#66c0f4]/40 hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-[#66c0f4] cursor-pointer"
        >
          <Menu className="h-5 w-5" />
        </button>

        {/* Contextual breadcrumb */}
        <nav aria-label="Путь раздела" className="flex items-center gap-1.5 min-w-0 text-sm">
          <span className="hidden sm:inline text-[#6f7b8a] whitespace-nowrap shrink-0">
            ShowCaseLab
          </span>
          <ChevronRight
            className="hidden sm:inline h-3.5 w-3.5 shrink-0 text-[#6f7b8a]"
            aria-hidden="true"
          />
          {current.section && (
            <>
              <span className="hidden md:inline text-[#9aa5b4] whitespace-nowrap shrink-0">
                {current.section}
              </span>
              <ChevronRight
                className="hidden md:inline h-3.5 w-3.5 shrink-0 text-[#6f7b8a]"
                aria-hidden="true"
              />
            </>
          )}
          <span className="truncate font-medium text-white whitespace-nowrap">
            {current.label}
          </span>
        </nav>
      </div>

      {/* Primary contextual actions */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          id="topbar-builder-actions"
          className="flex items-center gap-1.5 sm:gap-2"
        />
        {isPreview ? (
          <button
            type="button"
            onClick={() => onSelectPage('builder')}
            className="flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#1e2430] px-4 py-2 text-xs sm:text-sm font-medium text-white hover:border-[#66c0f4]/50 hover:text-[#66c0f4] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#66c0f4] cursor-pointer"
          >
            В конструктор
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onSelectPage('preview')}
            className="flex items-center gap-2 rounded-lg bg-[#66c0f4] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-[#0b0e14] hover:bg-[#8fd3fa] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#66c0f4] cursor-pointer"
          >
            <Eye className="h-4 w-4 shrink-0" />
            <span>Предпросмотр</span>
          </button>
        )}
      </div>
    </header>
  );
}
