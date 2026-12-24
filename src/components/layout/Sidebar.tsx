import { useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { NAVIGATION_ITEMS } from '../../config/navigation';
import { isNavGroup, type PageId } from '../../types/navigation';

interface SidebarProps {
  activePage: PageId;
  onSelectPage: (pageId: PageId) => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

function BrandMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="2"
        y="2"
        width="20"
        height="20"
        rx="5"
        fill="#1e2430"
        stroke="#66c0f4"
        strokeWidth="1.5"
      />
      <rect x="6" y="6.5" width="7.5" height="11" rx="1.5" fill="#66c0f4" />
      <rect x="15.5" y="6.5" width="2.5" height="5" rx="1" fill="#e2e8f0" />
      <rect x="15.5" y="13" width="2.5" height="4.5" rx="1" fill="#66c0f4" fillOpacity="0.45" />
    </svg>
  );
}

export function Sidebar({
  activePage,
  onSelectPage,
  isMobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    tools: true,
  });

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const handleNavigate = (pageId: PageId) => {
    onSelectPage(pageId);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex h-full flex-col bg-[#151922] border-r border-white/[0.08]">
      {/* Brand header */}
      <div className="flex h-16 shrink-0 items-center justify-between px-5 border-b border-white/[0.08]">
        <button
          type="button"
          onClick={() => handleNavigate('builder')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#66c0f4] rounded-md cursor-pointer"
        >
          <BrandMark />
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            ShowCaseLab
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Закрыть меню навигации"
          className="lg:hidden flex h-9 w-9 items-center justify-center rounded-md text-[#9aa5b4] hover:bg-[#1e2430] hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-[#66c0f4] cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation items */}
      <nav aria-label="Основная навигация" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-1">
          {NAVIGATION_ITEMS.map((item) => {
            if (isNavGroup(item)) {
              const GroupIcon = item.icon;
              const isOpen = expandedGroups[item.id] ?? false;
              const hasActiveChild = item.children.some(
                (child) => child.id === activePage
              );

              return (
                <li key={item.id} className="pt-1">
                  <button
                    type="button"
                    onClick={() => toggleGroup(item.id)}
                    aria-expanded={isOpen}
                    aria-controls={`submenu-${item.id}`}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#66c0f4] cursor-pointer ${
                      hasActiveChild && !isOpen
                        ? 'bg-[#66c0f4]/10 text-[#66c0f4]'
                        : hasActiveChild
                        ? 'text-white hover:bg-[#1e2430]/80'
                        : 'text-[#9aa5b4] hover:bg-[#1e2430]/80 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <GroupIcon
                        className={`h-4 w-4 shrink-0 ${
                          hasActiveChild ? 'text-[#66c0f4]' : 'text-[#6f7b8a]'
                        }`}
                      />
                      <span className="truncate whitespace-nowrap">{item.label}</span>
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#6f7b8a] transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {isOpen && (
                    <ul
                      id={`submenu-${item.id}`}
                      className="mt-1 ml-4 space-y-0.5 pl-3 border-l border-white/[0.08]"
                    >
                      {item.children.map((child) => {
                        const ChildIcon = child.icon;
                        const isActive = activePage === child.id;

                        return (
                          <li key={child.id}>
                            <button
                              type="button"
                              onClick={() => handleNavigate(child.id)}
                              aria-current={isActive ? 'page' : undefined}
                              className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#66c0f4] cursor-pointer ${
                                isActive
                                  ? 'bg-[#66c0f4]/12 font-medium text-[#66c0f4]'
                                  : 'text-[#9aa5b4] hover:bg-[#1e2430]/80 hover:text-white'
                              }`}
                            >
                              <ChildIcon
                                className={`h-4 w-4 shrink-0 ${
                                  isActive ? 'text-[#66c0f4]' : 'text-[#6f7b8a]'
                                }`}
                              />
                              <span className="truncate whitespace-nowrap">
                                {child.label}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            }

            const Icon = item.icon;
            const isActive = activePage === item.id;

            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#66c0f4] cursor-pointer ${
                    isActive
                      ? 'bg-[#66c0f4]/12 text-[#66c0f4]'
                      : 'text-[#9aa5b4] hover:bg-[#1e2430]/80 hover:text-white'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-[#66c0f4]' : 'text-[#6f7b8a]'
                    }`}
                  />
                  <span className="truncate whitespace-nowrap">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Quiet local-only footer note */}
      <div className="shrink-0 border-t border-white/[0.08] px-5 py-4">
        <p className="text-xs leading-relaxed text-[#6f7b8a]">
          Работает полностью в браузере без отправки файлов на сервер.
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed left sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {navContent}
      </aside>

      {/* Mobile drawer backdrop + panel */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Навигация по разделам"
        >
          <div
            className="fixed inset-0 bg-[#0b0e14]/75 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
