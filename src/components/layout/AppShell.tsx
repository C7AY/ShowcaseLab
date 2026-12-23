import { useEffect, useState, type ReactNode } from 'react';
import type { PageId } from '../../types/navigation';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

interface AppShellProps {
  activePage: PageId;
  onSelectPage: (pageId: PageId) => void;
  children: ReactNode;
}

export function AppShell({ activePage, onSelectPage, children }: AppShellProps) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Close mobile drawer on Escape key
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileMenuOpen]);

  return (
    <div className="min-h-dvh bg-[#0b0e14] text-[#f1f5f9]">
      <Sidebar
        activePage={activePage}
        onSelectPage={onSelectPage}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
      />

      <div className="flex min-h-dvh flex-col lg:pl-64">
        <TopBar
          activePage={activePage}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onSelectPage={onSelectPage}
        />

        <main className="flex-1 w-full">
          <div
            className={`mx-auto w-full px-4 py-5 sm:px-6 lg:px-6 ${
              activePage === 'builder' ? 'max-w-[1580px]' : 'max-w-[1200px] sm:py-8 lg:px-8'
            }`}
          >
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
