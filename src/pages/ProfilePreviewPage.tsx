import { useEffect, useRef, useState } from 'react';
import {
  Award,
  Eye,
  Gamepad2,
  Maximize2,
  MessageSquare,
  Minimize2,
  RefreshCw,
  Shield,
  Sparkles,
  ThumbsUp,
  Trophy,
  Upload,
  Users,
} from 'lucide-react';
import { LiveDraftShowcase } from '../components/preview/LiveDraftShowcase';
import {
  STEAM_PROFILE_THEMES,
  getSteamLevelRingColor,
  getSteamTheme,
  type SteamThemeId,
} from '../components/preview/steamThemes';
import { STEAM_BACKGROUNDS } from '../data/backgrounds';
import type { BuilderDraft, SteamProfileBadge } from '../types/builder';
import type { PageId } from '../types/navigation';
import { getBuilderDraftSnapshot, loadBuilderDraft } from '../utils/draftStorage';
import {
  getDefaultShowcaseTitle,
  getSecondaryShowcaseSlots,
  getShowcaseSlots,
  getStackedShowcaseSlots,
} from '../utils/steamGeometry';

interface ProfilePreviewPageProps {
  onNavigate: (pageId: PageId) => void;
}

type OnlineStatus = 'online' | 'in-game' | 'offline';

interface DemoComment {
  id: string;
  author: string;
  text: string;
  time: string;
  status: OnlineStatus;
  initials: string;
  accent: string;
}

const INITIAL_COMMENTS: DemoComment[] = [
  {
    id: 'c-1',
    author: 'Nyx',
    text: '+rep аккуратная витрина, рамка и фон идеально сочетаются',
    time: '2 ч. назад',
    status: 'online',
    initials: 'NX',
    accent: '#41778f',
  },
  {
    id: 'c-2',
    author: 'Vespera',
    text: 'Очень чистая анимация без лишнего перегруза. Скинешь фон?',
    time: 'вчера в 22:14',
    status: 'in-game',
    initials: 'VS',
    accent: '#59702b',
  },
];

const DEMO_GAMES = [
  {
    title: 'Counter-Strike 2',
    hours: '1 482 ч. всего',
    recent: '34.2 ч. за 2 недели',
    lastPlayed: 'Последний запуск: сегодня',
    achDone: 1,
    achTotal: 1,
    dlcPct: 0,
    tag: 'CS2',
    tint: 'from-[#3f4a58] via-[#273240] to-[#141a22]',
  },
  {
    title: 'Cyberpunk 2077',
    hours: '186 ч. всего',
    recent: '12.5 ч. за 2 недели',
    lastPlayed: 'Последний запуск: 18 дек.',
    achDone: 42,
    achTotal: 57,
    dlcPct: 18,
    tag: 'CP77',
    tint: 'from-[#4d4323] via-[#282b34] to-[#14171f]',
  },
  {
    title: 'Baldur’s Gate 3',
    hours: '240 ч. всего',
    recent: '6.1 ч. за 2 недели',
    lastPlayed: 'Последний запуск: 14 дек.',
    achDone: 36,
    achTotal: 54,
    dlcPct: 0,
    tag: 'BG3',
    tint: 'from-[#453145] via-[#262333] to-[#14131d]',
  },
];

const DEMO_FRIENDS: Array<{
  name: string;
  level: number;
  status: OnlineStatus;
  meta: string;
  initials: string;
  accent: string;
}> = [
  { name: 'Kestrel', level: 84, status: 'in-game', meta: 'В игре Counter-Strike 2', initials: 'KS', accent: '#4f6d29' },
  { name: 'Nyx', level: 52, status: 'online', meta: 'В сети', initials: 'NX', accent: '#366980' },
  { name: 'Solace', level: 120, status: 'online', meta: 'В сети', initials: 'SL', accent: '#3c5472' },
  { name: 'Morrow', level: 27, status: 'offline', meta: 'Был в сети 4 ч. назад', initials: 'MR', accent: '#4b4b4b' },
];

function getStatusColors(status: OnlineStatus) {
  if (status === 'online') {
    return {
      text: '#57cbde',
      borderGrad: 'linear-gradient(to bottom, rgba(83,164,196,1) 5%, rgba(69,128,151,1) 95%)',
      borderSolid: '#57cbde',
    };
  }
  if (status === 'in-game') {
    return {
      text: '#90ba3c',
      borderGrad: 'linear-gradient(to bottom, rgba(143,185,59,1) 5%, rgba(110,140,49,1) 95%)',
      borderSolid: '#90ba3c',
    };
  }
  return {
    text: '#898989',
    borderGrad: 'linear-gradient(to bottom, rgba(106,106,106,1) 5%, rgba(85,85,85,1) 95%)',
    borderSolid: '#6a6a6a',
  };
}

function SteamMarkIcon({ className = 'h-[40px] w-auto' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 293.611 89.333"
      className={className}
      role="img"
      aria-label="Steam"
    >
      <g>
        <path
          fill="#C5C3C0"
          d="M44.238,0.601C21,0.601,1.963,18.519,0.154,41.29l23.71,9.803c2.009-1.374,4.436-2.179,7.047-2.179c0.234,0,0.467,0.008,0.698,0.021l10.544-15.283c0-0.073-0.001-0.144-0.001-0.216c0-9.199,7.483-16.683,16.683-16.683c9.199,0,16.682,7.484,16.682,16.683c0,9.199-7.483,16.684-16.682,16.684c-0.127,0-0.253-0.003-0.379-0.006l-15.038,10.73c0.008,0.195,0.015,0.394,0.015,0.592c0,6.906-5.617,12.522-12.522,12.522c-6.061,0-11.129-4.326-12.277-10.055L1.678,56.893c5.25,18.568,22.309,32.181,42.56,32.181c24.432,0,44.237-19.806,44.237-44.235C88.475,20.406,68.669,0.601,44.238,0.601"
        />
        <path
          fill="#C5C3C0"
          d="M27.875,67.723l-5.434-2.245c0.963,2.005,2.629,3.684,4.841,4.606c4.782,1.992,10.295-0.277,12.288-5.063c0.965-2.314,0.971-4.869,0.014-7.189c-0.955-2.321-2.757-4.131-5.074-5.097c-2.299-0.957-4.762-0.922-6.926-0.105l5.613,2.321c3.527,1.47,5.195,5.52,3.725,9.047C35.455,67.526,31.402,69.194,27.875,67.723"
        />
        <path
          fill="#C5C3C0"
          d="M69.95,33.436c0-6.129-4.986-11.116-11.116-11.116c-6.129,0-11.116,4.987-11.116,11.116c0,6.13,4.987,11.115,11.116,11.115C64.964,44.55,69.95,39.565,69.95,33.436 M50.502,33.417c0-4.612,3.739-8.35,8.351-8.35c4.612,0,8.351,3.738,8.351,8.35s-3.739,8.35-8.351,8.35C54.241,41.767,50.502,38.028,50.502,33.417"
        />
        <path
          fill="#C5C3C0"
          d="M135.718,30.868l-2.964,5.21c-2.283-1.595-5.377-2.555-8.078-2.555c-3.087,0-4.997,1.278-4.997,3.567c0,2.781,3.393,3.428,8.436,5.238c5.421,1.917,8.537,4.17,8.537,9.135c0,6.793-5.342,10.608-13.02,10.608c-3.742,0-8.256-0.966-11.726-3.077l2.162-5.776c2.819,1.489,6.191,2.372,9.197,2.372c4.052,0,5.978-1.495,5.978-3.705c0-2.529-2.937-3.289-7.678-4.859c-5.403-1.804-9.147-4.171-9.147-9.666c0-6.197,4.963-9.756,12.104-9.756C129.499,27.604,133.499,29.181,135.718,30.868"
        />
        <polygon
          fill="#C5C3C0"
          points="158.888,34.161 158.888,61.5 151.909,61.5 151.909,34.161 141.779,34.161 141.779,28.175 168.988,28.175 168.988,34.161"
        />
        <polygon
          fill="#C5C3C0"
          points="183.7,34.143 183.7,41.652 197.056,41.652 197.056,47.638 183.7,47.638 183.7,55.459 199.196,55.459 199.196,61.5 176.723,61.5 176.723,28.175 199.196,28.175 199.196,34.143"
        />
        <path
          fill="#C5C3C0"
          d="M214.773,55.03l-2.206,6.471h-7.316l12.495-33.325h7.025L237.619,61.5h-7.563l-2.254-6.471H214.773z M221.219,36.125l-4.551,13.343h9.196L221.219,36.125z"
        />
        <polygon
          fill="#C5C3C0"
          points="273.436,41.056 264.316,60.529 260.378,60.529 251.406,41.23 251.406,61.5 244.723,61.5 244.723,28.175 251.391,28.175 262.591,52.231 273.393,28.175 280.119,28.175 280.119,61.5 273.437,61.5"
        />
        <path
          fill="#C5C3C0"
          d="M293.611,32.379c0,2.864-2.146,4.649-4.609,4.649c-2.472,0-4.623-1.785-4.623-4.649c0-2.863,2.151-4.636,4.623-4.636C291.466,27.743,293.611,29.516,293.611,32.379 M285.154,32.379c0,2.396,1.726,3.901,3.848,3.901c2.114,0,3.833-1.505,3.833-3.901c0-2.403-1.719-3.885-3.833-3.885C286.886,28.494,285.154,29.994,285.154,32.379 M289.066,30.01c1.195,0,1.597,0.632,1.597,1.315c0,0.626-0.371,1.046-0.823,1.26l1.071,2.007h-0.877l-0.903-1.779H288.2v1.779h-0.73V30.01H289.066z M288.207,32.142h0.814c0.527,0,0.838-0.331,0.838-0.747c0-0.42-0.223-0.69-0.84-0.69h-0.813V32.142z"
        />
      </g>
    </svg>
  );
}

function SyncedVideoCropCanvas({
  video,
  leftPx,
  topPx,
  width,
  height,
}: {
  video: HTMLVideoElement | null;
  leftPx: number;
  topPx: number;
  width: number;
  height: number;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !video) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (video.readyState < 2 || !video.videoWidth) return;
      const bgH = Math.round((video.videoHeight / video.videoWidth) * 1920);
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(video, -leftPx, -topPx, 1920, bgH);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [video, leftPx, topPx, width, height]);
  return <canvas ref={ref} width={width} height={height} className="block h-full w-full" />;
}

export function ProfilePreviewPage({ onNavigate }: ProfilePreviewPageProps) {
  const bgInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const avatarFrameInputRef = useRef<HTMLInputElement | null>(null);
  const showcaseInputRef = useRef<HTMLInputElement | null>(null);
  const bgVideoElRef = useRef<HTMLVideoElement | null>(null);
  const ownedUrlsRef = useRef<string[]>([]);

  const [nickname, setNickname] = useState('Aether');
  const [subtitle, setSubtitle] = useState('Москва, Россия');
  const [summary, setSummary] = useState(
    'Коллекционер редких фонов и аккуратных витрин профиля Steam. Работаю с анимациями и минималистичными макетами.'
  );
  const [level, setLevel] = useState(42);
  const [status, setStatus] = useState<OnlineStatus>('online');
  const [gameName, setGameName] = useState('Counter-Strike 2');
  const [themeId, setThemeId] = useState<SteamThemeId>('transparent');
  const [showSteamHeader, setShowSteamHeader] = useState(true);
  const [hideShowcaseHeader, setHideShowcaseHeader] = useState(false);
  const [showSecondShowcase, setShowSecondShowcase] = useState(false);
  const [showComments, setShowComments] = useState(true);

  const initialBg = STEAM_BACKGROUNDS[0];
  const initialVideoUrl =
    initialBg?.videoUrl ||
    (initialBg?.type === 'animated' && /\.(webm|mp4|mov)(\?|#|$)/i.test(initialBg.fullUrl)
      ? initialBg.fullUrl
      : undefined);

  const [bgUrl, setBgUrl] = useState<string>(initialVideoUrl || initialBg?.imageUrl || '');
  const [bgIsVideo, setBgIsVideo] = useState(Boolean(initialVideoUrl));
  const [sharedBgVideo, setSharedBgVideo] = useState<HTMLVideoElement | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string>('');
  const [avatarFrameUrl, setAvatarFrameUrl] = useState<string | null>(null);
  const [profileBadge, setProfileBadge] = useState<SteamProfileBadge | null>(null);
  const [customShowcaseUrl, setCustomShowcaseUrl] = useState<string | null>(null);
  const [builderDraft, setBuilderDraft] = useState<BuilderDraft | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [comments, setComments] = useState<DemoComment[]>(INITIAL_COMMENTS);
  const [commentInput, setCommentInput] = useState('');

  const trackUrl = (url: string) => {
    ownedUrlsRef.current.push(url);
  };

  useEffect(() => {
    return () => {
      for (const u of ownedUrlsRef.current) URL.revokeObjectURL(u);
      ownedUrlsRef.current = [];
    };
  }, []);

  const applyDraftFields = (draft: BuilderDraft) => {
    setBuilderDraft(draft);
    if (draft.secondaryShowcase?.enabled) {
      setShowSecondShowcase(true);
    }
    if (draft.background.url) {
      setBgUrl(draft.background.url);
      setBgIsVideo(draft.background.isVideo);
      if (!draft.background.isVideo) setSharedBgVideo(null);
    }
    if (draft.steamAvatar?.gifUrl) {
      setAvatarUrl(draft.steamAvatar.gifUrl);
    }
    setAvatarFrameUrl(draft.steamAvatarFrame?.frameUrl ?? null);
    if (draft.steamProfileMeta) {
      if (draft.steamProfileMeta.personaName) {
        setNickname(draft.steamProfileMeta.personaName);
      }
      if (typeof draft.steamProfileMeta.level === 'number') {
        setLevel(draft.steamProfileMeta.level);
      }
      if (draft.steamProfileMeta.summary !== undefined && draft.steamProfileMeta.summary !== null) {
        setSummary(draft.steamProfileMeta.summary);
      }
      setProfileBadge(draft.steamProfileMeta.badge ?? null);
    }
  };

  const syncFromBuilder = () => {
    const snap = getBuilderDraftSnapshot();
    if (snap) {
      applyDraftFields(snap);
    }

    loadBuilderDraft()
      .then(({ draft, createdObjectUrls }) => {
        if (draft) {
          ownedUrlsRef.current.push(...createdObjectUrls);
          applyDraftFields(draft);
        }
      })
      .catch(() => {
        /* ignore */
      });
  };

  useEffect(() => {
    syncFromBuilder();
  }, []);

  const handleUploadBg = (file: File) => {
    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm)$/i.test(file.name);
    const url = URL.createObjectURL(file);
    trackUrl(url);
    setBgUrl(url);
    setBgIsVideo(isVideo);
  };

  const handleUploadAvatar = (file: File) => {
    const url = URL.createObjectURL(file);
    trackUrl(url);
    setAvatarUrl(url);
  };

  const handleUploadAvatarFrame = (file: File) => {
    const url = URL.createObjectURL(file);
    trackUrl(url);
    setAvatarFrameUrl(url);
  };

  const handleUploadShowcase = (file: File) => {
    const url = URL.createObjectURL(file);
    trackUrl(url);
    setCustomShowcaseUrl(url);
  };

  const handleAddComment = () => {
    const text = commentInput.trim();
    if (!text) return;
    setComments((prev) => [
      {
        id: `c-${Date.now()}`,
        author: nickname || 'Player',
        text,
        time: 'только что',
        status,
        initials: (nickname || 'P').slice(0, 2).toUpperCase(),
        accent: '#366980',
      },
      ...prev,
    ]);
    setCommentInput('');
  };

  const theme = getSteamTheme(themeId);
  const ringColor = getSteamLevelRingColor(level);
  const statusStyle = getStatusColors(status);
  const statusLabel =
    status === 'online'
      ? 'В сети'
      : status === 'in-game'
      ? 'В игре'
      : 'Не в сети';

  const activeShowcaseMode = builderDraft?.mode ?? 'artwork';
  const showcaseTitle =
    activeShowcaseMode === 'workshop'
      ? 'Витрина мастерской'
      : activeShowcaseMode === 'featured' || activeShowcaseMode === 'adaptive'
      ? 'Избранная иллюстрация'
      : activeShowcaseMode === 'triple'
      ? 'Тройная витрина иллюстраций'
      : 'Витрина иллюстраций';
  const showcaseHeight = Math.min(860, builderDraft?.showcaseHeight ?? 520);
  const draftShowcases = builderDraft?.showcases?.length
    ? builderDraft.showcases
    : null;
  const draftStackedSlots = draftShowcases
    ? getStackedShowcaseSlots(draftShowcases)
    : null;
  const draftPrimarySlots = builderDraft
    ? getShowcaseSlots(
        builderDraft.mode,
        builderDraft.showcaseHeight,
        builderDraft.workshopRows
      )
    : [];
  const draftSecondarySlots =
    builderDraft &&
    !draftShowcases &&
    builderDraft.secondaryShowcase?.enabled &&
    builderDraft.mode !== 'avatar'
      ? getSecondaryShowcaseSlots(draftPrimarySlots, builderDraft.secondaryShowcase)
      : [];

  const headerBgStyle = {
    backgroundColor: theme.gradientBackground,
    backgroundImage: `radial-gradient(farthest-side at bottom right, ${theme.gradientRight}, transparent 500px), radial-gradient(farthest-corner at bottom left, ${theme.gradientLeft}, transparent 600px)`,
  };

  const contentBgStyle = {
    backgroundColor: theme.gradientBackground,
    backgroundImage: `radial-gradient(farthest-side at top right, ${theme.gradientRight}, transparent 500px), radial-gradient(farthest-corner at top left, ${theme.gradientLeft}, transparent 600px), radial-gradient(farthest-corner at bottom right, ${theme.gradientBackgroundRight}, transparent 500px), radial-gradient(farthest-corner at bottom left, ${theme.gradientBackgroundLeft}, transparent 600px)`,
  };

  const showcaseHeaderStyle = {
    background: `linear-gradient(90deg, ${theme.gradientShowcaseHeaderLeft} 0%, ${theme.colorShowcaseHeader} 90%)`,
  };

  const profileBtnStyle = {
    backgroundColor: theme.btnBackground,
    borderColor: theme.btnOutline,
  };

  const profileContent = (
    <div
      className={`relative overflow-hidden bg-black font-sans ${
        isFullscreen ? 'min-h-dvh rounded-none border-0' : 'rounded-xl border border-white/[0.1]'
      }`}
    >
      {/* Authentic Steam Global Header (from header.css) */}
      {showSteamHeader && (
        <header className="relative z-10 bg-[#171d25] px-4 text-[14px] shadow-[0_0_7px_rgba(0,0,0,0.65)]">
          <div className="mx-auto flex h-[104px] max-w-[940px] items-center justify-between gap-4">
            <div className="flex items-center gap-8 min-w-0">
              <div className="flex shrink-0 items-center text-[#c5c3c0] select-none">
                <SteamMarkIcon className="h-[40px] w-auto" />
              </div>

              <nav className="hidden md:flex items-center gap-4 pt-3 text-[15px] font-medium uppercase tracking-wide text-[#dcdedf]">
                <span className="cursor-default pb-2 hover:text-white">Магазин</span>
                <span className="cursor-default pb-2 text-[#1a9fff] border-b-[2.5px] border-[#1a9fff]">
                  Сообщество
                </span>
                <span className="cursor-default pb-2 max-w-[160px] truncate hover:text-white">
                  {nickname || 'Player'}
                </span>
                <span className="cursor-default pb-2 hover:text-white">Чат</span>
                <span className="cursor-default pb-2 hover:text-white">Поддержка</span>
              </nav>
            </div>

            <div className="hidden sm:flex flex-col items-end justify-start self-start pt-2 gap-1.5 text-[11px] text-[#b8b6b4] shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-[#b8b6b4]">предпросмотр</span>
              </div>
              {isFullscreen && (
                <button
                  type="button"
                  onClick={() => setIsFullscreen(false)}
                  className="inline-flex items-center gap-1.5 rounded border border-white/[0.18] bg-[#232833] px-2.5 py-1 text-[11px] text-white hover:border-[#66c0f4] cursor-pointer"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  Закрыть полный экран
                </button>
              )}
            </div>
          </div>
        </header>
      )}

      {isFullscreen && !showSteamHeader && (
        <button
          type="button"
          onClick={() => setIsFullscreen(false)}
          className="fixed right-5 top-5 z-50 inline-flex items-center gap-2 rounded-lg border border-white/[0.18] bg-[#151922]/90 px-4 py-2 text-xs font-medium text-white shadow-xl backdrop-blur-md hover:border-[#66c0f4] cursor-pointer"
        >
          <Minimize2 className="h-4 w-4" />
          <span>Закрыть полный экран</span>
        </button>
      )}

      {/* Main Steam profile_page container with full-bleed background */}
      <div className="relative min-h-[760px] w-full bg-black pb-14">
        {/* Background holder (single shared video element prevents any desync with showcases) */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden bg-black">
          {bgIsVideo ? (
            <video
              key={bgUrl}
              ref={bgVideoElRef}
              src={bgUrl}
              crossOrigin={/^https?:\/\//i.test(bgUrl) ? 'anonymous' : undefined}
              autoPlay
              muted
              loop
              playsInline
              onLoadedData={(e) => setSharedBgVideo(e.currentTarget)}
              className="absolute left-1/2 top-0 h-auto w-[1920px] min-w-[1920px] max-w-none -translate-x-1/2"
            />
          ) : (
            <img
              src={bgUrl}
              alt="Фон профиля Steam"
              referrerPolicy="no-referrer"
              className="absolute left-1/2 top-0 h-auto w-[1920px] min-w-[1920px] max-w-none -translate-x-1/2"
            />
          )}
          <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black to-transparent" />
        </div>

        {/* Steam profile_header_bg */}
        <div className="relative z-10 min-h-[224px]">
          <div
            className="mx-auto min-h-[224px] w-full max-w-[976px]"
            style={headerBgStyle}
          >
            <div className="px-4 pt-6 sm:px-6 sm:pr-3">
              {/* Exact 3-column Steam profile_header_content grid: auto 1fr 288px */}
              <div className="grid grid-cols-1 gap-5 pt-2.5 text-[13px] text-[#c4c4c4] md:grid-cols-[166px_1fr_288px] md:gap-0">
                {/* 166x166 playerAvatar.profile_header_size */}
                <div
                  className={`relative mx-auto h-[166px] w-[166px] shrink-0 md:mx-0 ${
                    avatarFrameUrl ? 'bg-[#111419]' : 'p-[2px]'
                  }`}
                  style={
                    avatarFrameUrl
                      ? undefined
                      : { background: statusStyle.borderGrad }
                  }
                >
                  <div className="relative h-full w-full overflow-hidden bg-[#111419]">
                    {builderDraft?.steamAvatar?.gifUrl ? (
                      <img
                        src={builderDraft.steamAvatar.gifUrl}
                        alt={builderDraft.steamAvatar.name || nickname}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 block h-full w-full object-cover"
                      />
                    ) : builderDraft &&
                    (builderDraft.avatarEnabled ||
                      (builderDraft.avatarScene?.layers?.length ?? 0) > 0 ||
                      builderDraft.mode === 'avatar') ? (
                      <LiveDraftShowcase
                        draft={builderDraft}
                        avatarOnly
                        sceneOverride={
                          builderDraft.mode === 'avatar' &&
                          !(builderDraft.avatarScene?.layers?.length ?? 0)
                            ? undefined
                            : builderDraft.avatarScene
                        }
                        sharedBgVideo={bgIsVideo ? sharedBgVideo : null}
                        className="h-full w-full"
                      />
                    ) : avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={nickname}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 block h-full w-full object-cover"
                      />
                    ) : bgIsVideo ? (
                      <SyncedVideoCropCanvas
                        video={sharedBgVideo}
                        leftPx={514}
                        topPx={34}
                        width={184}
                        height={184}
                      />
                    ) : (
                      <img
                        src={bgUrl}
                        alt={nickname}
                        referrerPolicy="no-referrer"
                        className="absolute max-w-none h-auto w-[1920px]"
                        style={{ left: '-514px', top: '-34px' }}
                      />
                    )}
                  </div>
                  {avatarFrameUrl && (
                    <img
                      src={avatarFrameUrl}
                      alt="Рамка аватара"
                      referrerPolicy="no-referrer"
                      className="pointer-events-none absolute -inset-[11%] z-10 h-[122%] w-[122%] max-w-none object-contain"
                    />
                  )}
                </div>

                {/* Centered persona column (padding-inline: 36px 18px) */}
                <div className="min-w-0 md:pl-9 md:pr-[18px]">
                  <div className="pb-[18px]">
                    <div className="flex items-center gap-1.5 text-[24px] font-light leading-[40px] text-white">
                      <span className="truncate">{nickname || 'Player'}</span>
                      <span
                        className="inline-block border-x-[4px] border-t-[5px] border-x-transparent border-t-[#9b9b9b] opacity-80"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="truncate text-[13px] leading-[18px] text-[#c4c4c4]">
                      {subtitle}
                    </div>
                  </div>
                  <div className="min-h-[76px] max-w-[440px] overflow-hidden whitespace-pre-wrap break-words text-[13px] leading-[18px] text-[#c4c4c4]">
                    {summary}
                  </div>
                </div>

                {/* Right badgeinfo column (288px) */}
                <div className="w-full md:w-[288px]">
                  <div className="mb-[13px] flex items-center gap-2 text-[24px] font-light leading-[40px] text-white">
                    <span>Уровень</span>
                    <span
                      className={`inline-flex h-[32px] min-w-[32px] items-center justify-center border-2 px-1.5 text-[15px] font-normal tabular-nums text-[#e5e5e5] ${
                        level >= 100 ? 'rounded-[4px]' : 'rounded-full'
                      }`}
                      style={{
                        borderColor: ringColor,
                        boxShadow: level >= 100 ? `0 0 8px ${ringColor}55` : undefined,
                      }}
                    >
                      {level}
                    </span>
                  </div>

                  {/* profile_header_badge (70px height, rgba(0,0,0,0.3)) */}
                  <div className="mb-[13px] flex h-[70px] items-center gap-2.5 rounded-[3px] bg-black/30 px-2 backdrop-blur-[12px]">
                    {profileBadge ? (
                      <>
                        <div className="flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-[2px] bg-[#1a222d]/60 p-0.5">
                          <img
                            src={profileBadge.iconUrl}
                            alt={profileBadge.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-contain"
                          />
                        </div>
                        <div className="min-w-0 text-[12px] leading-[16px]">
                          <div className="truncate text-white">{profileBadge.name}</div>
                          {profileBadge.xp && (
                            <div className="truncate text-[#9b9b9b]">{profileBadge.xp}</div>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-[2px] bg-[#1a222d]/90 text-[#66c0f4]">
                          <Award className="h-7 w-7" />
                        </div>
                        <div className="min-w-0 text-[12px] leading-[16px]">
                          <div className="truncate text-white">Дизайнер профилей</div>
                          <div className="text-[#9b9b9b]">500 ед. опыта</div>
                        </div>
                      </>
                    )}
                  </div>

                  {/* profile_header_actions */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onNavigate('builder')}
                      style={profileBtnStyle}
                      className="inline-flex h-[30px] items-center rounded-[2px] border px-3 text-[13px] text-[#d3d3d3] transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
                    >
                      Редактировать профиль
                    </button>
                    <button
                      type="button"
                      onClick={syncFromBuilder}
                      title="Обновить из черновика Конструктора"
                      style={profileBtnStyle}
                      className="inline-flex h-[30px] w-[32px] items-center justify-center rounded-[2px] border text-[#d3d3d3] transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Steam profile_content (952px wide -> 976px box with 12px padding) */}
        <div
          className="relative z-10 mx-auto w-full max-w-[976px] px-3 pb-16 pt-4 text-[13px]"
          style={contentBgStyle}
        >
          <div className="flex flex-col items-start gap-3 lg:flex-row lg:justify-between">
            {/* LEFT COLUMN: 652px */}
            <div className="w-full min-w-0 space-y-3 lg:w-[652px]">
              {customShowcaseUrl ? (
                <section className="overflow-hidden rounded-[3px] bg-black/30 backdrop-blur-[20px]">
                  {!hideShowcaseHeader && (
                    <div
                      className="flex items-center justify-between gap-3 px-[10px] py-[5px] text-[16px] font-light leading-[30px] text-white"
                      style={showcaseHeaderStyle}
                    >
                      <span className="truncate">{showcaseTitle}</span>
                      <span className="shrink-0 font-mono text-[11px] text-[#c4c4c4]/80">
                        Свой предпросмотр
                      </span>
                    </div>
                  )}
                  <div className="px-[10px] pb-[11px] pt-[15px]">
                    <img
                      src={customShowcaseUrl}
                      alt="Пользовательская витрина"
                      className="block max-h-[760px] w-full object-contain"
                    />
                  </div>
                </section>
              ) : builderDraft && draftShowcases && draftStackedSlots ? (
                draftShowcases.map((sc, idx) => {
                  const scSlots = draftStackedSlots.get(sc.id) ?? [];
                  return (
                    <section
                      key={sc.id}
                      className="overflow-hidden rounded-[3px] bg-black/30 backdrop-blur-[20px]"
                    >
                      {!hideShowcaseHeader && (
                        <div
                          className="flex items-center justify-between gap-3 px-[10px] py-[5px] text-[16px] font-light leading-[30px] text-white"
                          style={showcaseHeaderStyle}
                        >
                          <span className="truncate">
                            {sc.title || getDefaultShowcaseTitle(sc.mode)}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-[#c4c4c4]/80">
                            {idx === 0 ? 'Черновик Конструктора' : `Витрина ${idx + 1} · синхр. фон`}
                          </span>
                        </div>
                      )}
                      <div className="px-[10px] pb-[11px] pt-[15px]">
                        <LiveDraftShowcase
                          draft={builderDraft}
                          slotsOverride={scSlots.length > 0 ? scSlots : undefined}
                          sceneOverride={sc.scene}
                          sharedBgVideo={bgIsVideo ? sharedBgVideo : null}
                          className="w-full"
                        />
                        {idx === 0 && (
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#9b9b9b]">
                            <div className="flex items-center gap-3">
                              <span className="inline-flex items-center gap-1">
                                <ThumbsUp className="h-3.5 w-3.5 text-[#66c0f4]" />
                                <span>148</span>
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <MessageSquare className="h-3.5 w-3.5 text-[#9b9b9b]" />
                                <span>24</span>
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Sparkles className="h-3.5 w-3.5 text-[#e4ca63]" />
                                <span>6</span>
                              </span>
                            </div>
                            <span className="text-[11px] text-[#8f98a0]">
                              {sc.title || getDefaultShowcaseTitle(sc.mode)}
                            </span>
                          </div>
                        )}
                      </div>
                    </section>
                  );
                })
              ) : (
                <>
                  {/* profile_customization showcase (legacy / demo) */}
                  <section className="overflow-hidden rounded-[3px] bg-black/30 backdrop-blur-[20px]">
                    {!hideShowcaseHeader && (
                      <div
                        className="flex items-center justify-between gap-3 px-[10px] py-[5px] text-[16px] font-light leading-[30px] text-white"
                        style={showcaseHeaderStyle}
                      >
                        <span className="truncate">{showcaseTitle}</span>
                        <span className="shrink-0 font-mono text-[11px] text-[#c4c4c4]/80">
                          {builderDraft ? 'Черновик Конструктора' : 'Демо'}
                        </span>
                      </div>
                    )}

                    <div className="px-[10px] pb-[11px] pt-[15px]">
                      {builderDraft ? (
                        <LiveDraftShowcase
                          draft={builderDraft}
                          slotsOverride={draftPrimarySlots.length > 0 ? draftPrimarySlots : undefined}
                          sharedBgVideo={bgIsVideo ? sharedBgVideo : null}
                          className="w-full"
                        />
                      ) : (
                        <div className="flex gap-[8px]">
                          <div
                            className="w-[82.4%] overflow-hidden border border-black bg-[#0b0e14]"
                            style={{ height: Math.min(480, Math.round(showcaseHeight * 0.65)) }}
                          >
                            {bgIsVideo ? (
                              <video
                                src={bgUrl}
                                autoPlay
                                muted
                                loop
                                playsInline
                                className="h-full w-full object-cover object-left"
                              />
                            ) : (
                              <img
                                src={bgUrl}
                                alt="Основная иллюстрация"
                                className="h-full w-full object-cover object-left"
                              />
                            )}
                          </div>
                          <div
                            className="w-[16.3%] overflow-hidden border border-black bg-[#0b0e14]"
                            style={{ height: Math.min(480, Math.round(showcaseHeight * 0.65)) }}
                          >
                            {bgIsVideo ? (
                              <video
                                src={bgUrl}
                                autoPlay
                                muted
                                loop
                                playsInline
                                className="h-full w-full object-cover object-right"
                              />
                            ) : (
                              <img
                                src={bgUrl}
                                alt="Боковой слот"
                                className="h-full w-full object-cover object-right"
                              />
                            )}
                          </div>
                        </div>
                      )}

                      {/* Authentic screenshot_showcase_stats row */}
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#9b9b9b]">
                        <div className="flex items-center gap-3">
                          <span className="inline-flex items-center gap-1">
                            <ThumbsUp className="h-3.5 w-3.5 text-[#66c0f4]" />
                            <span>148</span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare className="h-3.5 w-3.5 text-[#9b9b9b]" />
                            <span>24</span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Sparkles className="h-3.5 w-3.5 text-[#e4ca63]" />
                            <span>6</span>
                          </span>
                        </div>
                        <span className="text-[11px] text-[#8f98a0]">
                          Витрина иллюстраций
                        </span>
                      </div>
                    </div>
                  </section>

                  {/* Optional secondary stacked showcase synced with the exact same background & video frame */}
                  {(showSecondShowcase || draftSecondarySlots.length > 0) && (
                    <section className="overflow-hidden rounded-[3px] bg-black/30 backdrop-blur-[20px]">
                      {!hideShowcaseHeader && (
                        <div
                          className="flex items-center justify-between gap-3 px-[10px] py-[5px] text-[16px] font-light leading-[30px] text-white"
                          style={showcaseHeaderStyle}
                        >
                          <span className="truncate">
                            {builderDraft?.secondaryShowcase?.title || 'Витрина скриншотов'}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-[#c4c4c4]/80">
                            Продолжение фона
                          </span>
                        </div>
                      )}
                      <div className="px-[10px] pb-[11px] pt-[15px]">
                        {builderDraft && draftSecondarySlots.length > 0 ? (
                          <LiveDraftShowcase
                            draft={builderDraft}
                            slotsOverride={draftSecondarySlots}
                            sceneOverride={builderDraft.secondaryScene}
                            sharedBgVideo={bgIsVideo ? sharedBgVideo : null}
                            className="w-full"
                          />
                        ) : (
                          <div className="flex gap-[8px]">
                            {[
                              { widthClass: 'w-[82.4%]', leftPx: 492, label: 'Скриншот 1' },
                              { widthClass: 'w-[16.3%]', leftPx: 1006, label: '2' },
                            ].map((slot) => {
                              const yOffset = Math.min(680, 262 + Math.round(showcaseHeight * 0.65) + 74);
                              return (
                                <div
                                  key={slot.label}
                                  className={`${slot.widthClass} relative h-[180px] overflow-hidden border border-black bg-[#0b0e14]`}
                                >
                                  {bgIsVideo ? (
                                    <SyncedVideoCropCanvas
                                      video={sharedBgVideo}
                                      leftPx={slot.leftPx}
                                      topPx={yOffset}
                                      width={slot.label === '2' ? 100 : 506}
                                      height={180}
                                    />
                                  ) : (
                                    <img
                                      src={bgUrl}
                                      alt={slot.label}
                                      referrerPolicy="no-referrer"
                                      className="absolute max-w-none h-auto w-[1920px]"
                                      style={{
                                        left: `${-slot.leftPx}px`,
                                        top: `${-yOffset}px`,
                                      }}
                                    />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </section>
                  )}
                </>
              )}

              {/* Authentic profile_recentgame_header + recent_game cards */}
              <div className="pt-2">
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h2 className="text-[20px] font-light leading-[26px] text-white">
                    Недавняя активность
                  </h2>
                  <span className="text-[20px] font-light leading-[26px] text-white tabular-nums">
                    52.8 ч. за последние 2 недели
                  </span>
                </div>

                <div className="space-y-[14px]">
                  {DEMO_GAMES.map((game) => {
                    const pct = Math.round((game.achDone / game.achTotal) * 100);
                    return (
                      <div
                        key={game.title}
                        className="rounded-[3px] bg-black/30 px-[10px] py-[8px] backdrop-blur-[20px]"
                      >
                        <div className="relative flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-2.5">
                            <div
                              className={`flex h-[69px] w-[140px] shrink-0 items-center justify-center rounded-[1px] bg-gradient-to-br sm:w-[184px] ${game.tint}`}
                            >
                              <div className="flex items-center gap-2 text-white/85">
                                <Gamepad2 className="h-5 w-5" />
                                <span className="text-[12px] font-semibold tracking-wider">
                                  {game.tag}
                                </span>
                              </div>
                            </div>
                            <div className="min-w-0 pt-2">
                              <div className="truncate text-[14px] text-[#ebebeb] hover:text-[#66c0f4]">
                                {game.title}
                              </div>
                            </div>
                          </div>
                          <div className="shrink-0 self-end text-right text-[12px] leading-[16px] text-[#9b9b9b]">
                            <div>{game.hours}</div>
                            <div>{game.recent}</div>
                            <div className="hidden sm:block text-[11px] text-[#7c8794]">
                              {game.lastPlayed}
                            </div>
                          </div>
                        </div>

                        {/* game_info_stats */}
                        <div className="mt-2.5 rounded-[3px] bg-black/25 px-[11px] py-[9px]">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="mb-1.5 flex items-center justify-between text-[12px] text-[#c4c4c4]">
                                <span>Прогресс достижений</span>
                                <span className="tabular-nums text-[#9b9b9b]">
                                  {game.achDone} из {game.achTotal} ({pct}%)
                                </span>
                              </div>
                              <div className="h-[8px] w-full overflow-hidden rounded-[5px] border border-black/50 bg-black/30 p-[1px] shadow-[1px_1px_1px_rgba(255,255,255,0.08)]">
                                <div className="flex h-full w-full overflow-hidden rounded-[4px]">
                                  <div
                                    className="h-full bg-[#1a9fff]/85"
                                    style={{ width: `${Math.max(2, pct - game.dlcPct)}%` }}
                                  />
                                  {game.dlcPct > 0 && (
                                    <div
                                      className="h-full bg-[#ab59b9]/80"
                                      style={{ width: `${game.dlcPct}%` }}
                                    />
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {[0, 1, 2].map((idx) => (
                                <span
                                  key={idx}
                                  className="flex h-[32px] w-[32px] items-center justify-center rounded-[2px] border border-black/60 bg-[#1e2631] text-[#66c0f4]"
                                >
                                  <Trophy className="h-4 w-4" />
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Authentic profile_comment_area */}
              {showComments && (
                <section className="mt-8 overflow-hidden rounded-[3px] bg-black/30 backdrop-blur-[20px]">
                  <div
                    className="flex items-center justify-between px-[10px] py-[6px] text-[16px] font-light leading-[30px] text-white"
                    style={showcaseHeaderStyle}
                  >
                    <span>Комментарии</span>
                    <span className="text-[12px] font-normal text-[#c4c4c4]">
                      Всего: {comments.length}
                    </span>
                  </div>

                  {/* commentthread_entry */}
                  <div className="p-[10px]">
                    <div className="flex gap-2">
                      <div
                        className="h-[36px] w-[36px] shrink-0 p-[1px]"
                        style={{ background: statusStyle.borderGrad }}
                      >
                        <img
                          src={avatarUrl || initialBg?.imageUrl || bgUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="rounded-[3px] border border-white/12 bg-white/10 p-1.5 shadow-[1px_1px_1px_rgba(255,255,255,0.08)]">
                          <textarea
                            rows={2}
                            value={commentInput}
                            onChange={(e) => setCommentInput(e.target.value)}
                            placeholder="Оставить комментарий..."
                            className="w-full resize-none bg-transparent text-[13px] text-white placeholder:text-white/50 focus:outline-none"
                          />
                        </div>
                        {commentInput.trim().length > 0 && (
                          <div className="mt-1.5 flex justify-end">
                            <button
                              type="button"
                              onClick={handleAddComment}
                              className="rounded-[2px] bg-[#5c7e10] px-3 py-1 text-[12px] font-medium text-white hover:bg-[#6c9018] cursor-pointer"
                            >
                              Опубликовать
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* commentthread_comment_container */}
                  <div className="space-y-2 px-[10px] pb-3">
                    {comments.map((c) => {
                      const cStatus = getStatusColors(c.status);
                      return (
                        <div
                          key={c.id}
                          className="rounded-[2px] px-2.5 py-2 hover:bg-white/[0.05]"
                        >
                          <div className="flex items-start gap-2.5">
                            <div
                              className="h-[34px] w-[34px] shrink-0 p-[1px]"
                              style={{ background: cStatus.borderGrad }}
                            >
                              <div
                                className="flex h-full w-full items-center justify-center text-[11px] font-semibold text-white"
                                style={{ backgroundColor: c.accent }}
                              >
                                {c.initials}
                              </div>
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-baseline gap-2">
                                <span
                                  className="text-[14px] font-normal"
                                  style={{ color: cStatus.text }}
                                >
                                  {c.author}
                                </span>
                                <span className="text-[12px] text-white/50">
                                  {c.time}
                                </span>
                              </div>
                              <p className="mt-0.5 break-words text-[13px] leading-[18px] text-white">
                                {c.text}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>

            {/* RIGHT COLUMN: 268px (profile_rightcol) */}
            <aside className="w-full shrink-0 rounded-[3px] bg-black/30 p-[10px] backdrop-blur-[20px] lg:w-[268px]">
              {/* Status */}
              <div className="mb-7">
                <div
                  className="text-[20px] font-light leading-[26px]"
                  style={{ color: statusStyle.text }}
                >
                  {statusLabel}
                </div>
                {status === 'in-game' && (
                  <div className="mt-0.5 text-[15px] text-[#90ba3c]">
                    {gameName || 'Counter-Strike 2'}
                  </div>
                )}
              </div>

              {/* profile_badges */}
              <div className="mb-8">
                <div className="mb-2 flex items-baseline gap-2 text-[14px] text-[#ebebeb]">
                  <span>Значки</span>
                  <span className="text-[24px] font-light text-[#9b9b9b] tabular-nums">
                    28
                  </span>
                </div>
                <div className="flex items-center gap-3.5">
                  {[
                    { icon: Award, color: '#66c0f4' },
                    { icon: Shield, color: '#90ba3c' },
                    { icon: Trophy, color: '#e4ca63' },
                    { icon: Sparkles, color: '#c252c9' },
                  ].map(({ icon: Icon, color }, idx) => (
                    <div
                      key={idx}
                      className="flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-[2px] bg-[#161c24]/85"
                    >
                      <Icon className="h-7 w-7" style={{ color }} />
                    </div>
                  ))}
                </div>
              </div>

              {/* profile_item_links */}
              <div className="mb-8 space-y-1 text-[14px]">
                {[
                  { label: 'Игры', count: '146' },
                  { label: 'Инвентарь', count: '412' },
                  { label: 'Скриншоты', count: '64' },
                  { label: 'Видео', count: '4' },
                  { label: 'Работы в мастерской', count: '7' },
                  { label: 'Руководства', count: '3' },
                  { label: 'Иллюстрации', count: '18' },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex min-h-[29px] items-baseline gap-2 text-[#ebebeb] hover:text-white"
                  >
                    <span className="truncate">{row.label}</span>
                    <span className="text-[24px] font-light leading-none text-[#9b9b9b] tabular-nums">
                      {row.count}
                    </span>
                  </div>
                ))}
              </div>

              {/* profile_group_links */}
              <div className="mb-8">
                <div className="mb-2 flex items-baseline gap-2 text-[14px] text-[#ebebeb]">
                  <span>Группы</span>
                  <span className="text-[24px] font-light text-[#9b9b9b] tabular-nums">
                    6
                  </span>
                </div>
                <div className="mb-3 flex items-center gap-3">
                  <div className="flex h-[64px] w-[64px] shrink-0 items-center justify-center rounded-[2px] bg-[#1f2c3c] text-[#66c0f4] shadow-[2px_2px_3px_#0c0c0c]">
                    <Users className="h-7 w-7" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] text-[#ebebeb]">
                      ShowCaseLab Designers
                    </div>
                    <div className="text-[12px] text-[#9b9b9b]">1 240 участников</div>
                  </div>
                </div>
                <div className="space-y-2">
                  {['Artwork Collectors', 'Minimal Profiles'].map((groupName) => (
                    <div key={groupName} className="flex items-center gap-2.5">
                      <div className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-[2px] bg-[#19222d] text-[#9aa5b4] shadow-[2px_2px_3px_#0c0c0c]">
                        <Users className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-[12px] text-[#ebebeb]">
                          {groupName}
                        </div>
                        <div className="text-[11px] text-[#9b9b9b]">420 участников</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* profile_friend_links */}
              <div>
                <div className="mb-2 flex items-baseline gap-2 text-[14px] text-[#ebebeb]">
                  <span>Друзья</span>
                  <span className="text-[24px] font-light text-[#9b9b9b] tabular-nums">
                    53
                  </span>
                </div>
                <div className="space-y-1">
                  {DEMO_FRIENDS.map((f) => {
                    const fs = getStatusColors(f.status);
                    const fRing = getSteamLevelRingColor(f.level);
                    return (
                      <div
                        key={f.name}
                        className="flex h-[44px] items-center justify-between gap-2 bg-[rgba(84,133,183,0.16)] px-1.5 hover:bg-[rgba(117,204,255,0.28)]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <div
                            className="h-[34px] w-[34px] shrink-0 p-[1px]"
                            style={{ background: fs.borderGrad }}
                          >
                            <div
                              className="flex h-full w-full items-center justify-center text-[11px] font-semibold text-white"
                              style={{ backgroundColor: f.accent }}
                            >
                              {f.initials}
                            </div>
                          </div>
                          <div className="min-w-0 leading-[13px]">
                            <div
                              className="truncate text-[12px]"
                              style={{ color: fs.text }}
                            >
                              {f.name}
                            </div>
                            <div className="truncate text-[10px] text-[#9aa5b4]">
                              {f.meta}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`inline-flex h-[28px] w-[28px] shrink-0 items-center justify-center border-2 text-[12px] tabular-nums text-[#e5e5e5] ${
                            f.level >= 100 ? 'rounded-[3px]' : 'rounded-full'
                          }`}
                          style={{ borderColor: fRing }}
                        >
                          {f.level}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>

      {/* Authentic Steam dark footer strip */}
      <footer className="relative z-10 border-t border-white/[0.08] bg-black px-4 py-6 text-[12px] text-[#8f98a0]">
        <div className="mx-auto flex max-w-[940px] flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="border border-white/25 px-2 py-0.5 text-[11px] font-bold tracking-[0.18em] text-[#c5c3c0]">
              VALVE
            </span>
            <span className="text-[11px] text-[#7c8794]">
              Предпросмотр макета профиля Steam · Все изменения применяются локально в браузере
            </span>
          </div>
          <div className="flex items-center gap-4 text-[11px] text-[#9aa5b4]">
            <span>976 px шапка</span>
            <span>652 + 268 px сетка</span>
          </div>
        </div>
      </footer>
    </div>
  );

  if (isFullscreen) {
    return <div className="fixed inset-0 z-50 overflow-y-auto bg-black">{profileContent}</div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#9aa5b4]">
            <Eye className="h-4 w-4 text-[#66c0f4]" aria-hidden="true" />
            <span>Точный макет Steam · 976 px · Синхронизация с Конструктором</span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Предпросмотр профиля Steam
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setIsFullscreen(true)}
          className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#66c0f4] px-4 py-2 text-sm font-semibold text-[#0b0e14] hover:bg-[#8fd3fa] cursor-pointer"
        >
          <Maximize2 className="h-4 w-4" />
          <span>На весь экран</span>
        </button>
      </div>

      {/* Compact editor controls bar */}
      <div className="space-y-4 rounded-xl border border-white/[0.08] bg-[#151922] p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="space-y-1 text-xs text-[#9aa5b4]">
            <span>Никнейм</span>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-sm text-white focus:border-[#66c0f4] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs text-[#9aa5b4]">
            <span>Уровень Steam</span>
            <input
              type="number"
              min={0}
              max={6100}
              value={level}
              onChange={(e) => setLevel(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 font-mono text-sm tabular-nums text-white focus:border-[#66c0f4] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs text-[#9aa5b4]">
            <span>Локация / подпись</span>
            <input
              type="text"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-sm text-white focus:border-[#66c0f4] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs text-[#9aa5b4]">
            <span>Статус</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as OnlineStatus)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-sm text-white focus:border-[#66c0f4] focus:outline-none"
            >
              <option value="online">В сети</option>
              <option value="in-game">В игре</option>
              <option value="offline">Не в сети</option>
            </select>
          </label>
          <label className="space-y-1 text-xs text-[#9aa5b4]">
            <span>Тема профиля Steam</span>
            <select
              value={themeId}
              onChange={(e) => setThemeId(e.target.value as SteamThemeId)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-sm text-white focus:border-[#66c0f4] focus:outline-none"
            >
              {STEAM_PROFILE_THEMES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 items-end gap-3 lg:grid-cols-12">
          <label className={`${status === 'in-game' ? 'lg:col-span-4' : 'lg:col-span-6'} space-y-1 text-xs text-[#9aa5b4]`}>
            <span>Описание профиля</span>
            <input
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-xs text-white focus:border-[#66c0f4] focus:outline-none"
            />
          </label>
          {status === 'in-game' && (
            <label className="lg:col-span-2 space-y-1 text-xs text-[#9aa5b4]">
              <span>Игра</span>
              <input
                type="text"
                value={gameName}
                onChange={(e) => setGameName(e.target.value)}
                className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-xs text-white focus:border-[#66c0f4] focus:outline-none"
              />
            </label>
          )}
          <div className="flex flex-wrap gap-2 lg:col-span-6">
            <input
              ref={bgInputRef}
              type="file"
              accept="image/*,video/mp4,video/webm"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadBg(f);
                e.target.value = '';
              }}
            />
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadAvatar(f);
                e.target.value = '';
              }}
            />
            <input
              ref={avatarFrameInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadAvatarFrame(f);
                e.target.value = '';
              }}
            />
            <input
              ref={showcaseInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadShowcase(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => bgInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1e2430] px-3 py-2 text-xs font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" /> Фон
            </button>
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1e2430] px-3 py-2 text-xs font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" /> Аватар
            </button>
            <button
              type="button"
              onClick={() => avatarFrameInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1e2430] px-3 py-2 text-xs font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" /> Рамка аватара
            </button>
            <button
              type="button"
              onClick={() => showcaseInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1e2430] px-3 py-2 text-xs font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" /> Витрина
            </button>
            {avatarFrameUrl && (
              <button
                type="button"
                onClick={() => setAvatarFrameUrl(null)}
                className="rounded-lg border border-white/[0.08] px-3 py-2 text-xs text-[#9aa5b4] hover:text-white cursor-pointer"
              >
                Убрать рамку
              </button>
            )}
            {customShowcaseUrl && (
              <button
                type="button"
                onClick={() => setCustomShowcaseUrl(null)}
                className="rounded-lg border border-white/[0.08] px-3 py-2 text-xs text-[#9aa5b4] hover:text-white cursor-pointer"
              >
                Сбросить витрину
              </button>
            )}
          </div>
        </div>

        {/* Display toggles */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/[0.06] pt-3 text-xs text-[#9aa5b4]">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none hover:text-white">
            <input
              type="checkbox"
              checked={showSteamHeader}
              onChange={(e) => setShowSteamHeader(e.target.checked)}
              className="accent-[#66c0f4]"
            />
            <span>Шапка Steam</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none hover:text-white">
            <input
              type="checkbox"
              checked={hideShowcaseHeader}
              onChange={(e) => setHideShowcaseHeader(e.target.checked)}
              className="accent-[#66c0f4]"
            />
            <span>Без заголовка витрины (как myart)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none hover:text-white">
            <input
              type="checkbox"
              checked={showSecondShowcase}
              onChange={(e) => setShowSecondShowcase(e.target.checked)}
              className="accent-[#66c0f4]"
            />
            <span>Вторая витрина (связка фона)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none hover:text-white">
            <input
              type="checkbox"
              checked={showComments}
              onChange={(e) => setShowComments(e.target.checked)}
              className="accent-[#66c0f4]"
            />
            <span>Комментарии</span>
          </label>
        </div>
      </div>

      {profileContent}
    </div>
  );
}
