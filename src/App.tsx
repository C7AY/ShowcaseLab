/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import { DEFAULT_PAGE_ID, isValidPageId } from './config/navigation';
import { AvatarMakerPage } from './pages/AvatarMakerPage';
import { BuilderPage } from './pages/BuilderPage';
import { GalleryPage } from './pages/GalleryPage';
import { GifCompressorPage } from './pages/GifCompressorPage';
import { GifWorkshopPage } from './pages/GifWorkshopPage';
import { GuidePage } from './pages/GuidePage';
import { ProfilePreviewPage } from './pages/ProfilePreviewPage';
import { TextShowcasePage } from './pages/TextShowcasePage';
import { VideoShowcasePage } from './pages/VideoShowcasePage';
import type { PageId } from './types/navigation';

function getPageFromHash(): PageId {
  const hash = window.location.hash.replace(/^#\/?/, '').trim();
  return isValidPageId(hash) ? hash : DEFAULT_PAGE_ID;
}

export default function App() {
  const [activePage, setActivePage] = useState<PageId>(() => getPageFromHash());

  // Keep hash routing synced for GitHub Pages compatibility (no 404 on reload)
  useEffect(() => {
    const handleHashChange = () => {
      setActivePage(getPageFromHash());
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const handleSelectPage = (pageId: PageId) => {
    setActivePage(pageId);
    const nextHash = `#/${pageId}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const renderPage = () => {
    switch (activePage) {
      case 'builder':
        return <BuilderPage onNavigate={handleSelectPage} />;
      case 'gif-workshop':
        return <GifWorkshopPage onNavigate={handleSelectPage} />;
      case 'gif-compressor':
        return <GifCompressorPage onNavigate={handleSelectPage} />;
      case 'tool-avatar':
        return <AvatarMakerPage />;
      case 'tool-video':
        return <VideoShowcasePage />;
      case 'tool-text':
        return <TextShowcasePage />;
      case 'preview':
        return <ProfilePreviewPage onNavigate={handleSelectPage} />;
      case 'gallery':
        return <GalleryPage onNavigate={handleSelectPage} />;
      case 'guide':
        return <GuidePage />;
    }
  };

  return (
    <AppShell activePage={activePage} onSelectPage={handleSelectPage}>
      {renderPage()}
    </AppShell>
  );
}
