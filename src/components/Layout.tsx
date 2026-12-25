import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  ChevronRight,
  Cloud,
  CloudOff,
  Compass,
  Download,
  HardDrive,
  Home,
  Layers,
  ListChecks,
  LogOut,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sun,
  Undo2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ALL_LESSONS } from '../data/curriculum.ts';
import { LESSON_ILLUSTRATIONS } from '../data/lessonIllustrations.ts';
import { decryptBackupText, encryptBackupText, isEncryptedBackup } from '../lib/backupCrypto.ts';
import type { BackupSummary } from '../lib/backupValidation.ts';
import {
  AUDIO_ERROR_EVENT,
  getMandarinVoiceCount,
  playMandarinAudio,
  unlockMobileAudio,
  type AudioErrorDetail,
} from '../lib/audio.ts';
import { downloadBackupFromWebdav, uploadBackupToWebdav } from '../lib/cloudSync.ts';
import {
  clearShadowingClips,
  countShadowingClips,
  exportBackupJson,
  hasPreRestoreSnapshot,
  importBackupJson,
  previewBackupImport,
  restorePreRestoreSnapshot,
  type AppSettings,
} from '../lib/db.ts';
import { buildAppPath, type AppTab } from '../lib/router.ts';
import {
  isSupabaseConfigured,
  signInWithGoogle,
  signInWithMagicLink,
} from '../lib/supabaseSync.ts';
import type { SyncStatus } from '../lib/syncCoordinator.ts';
import { useVisualViewport } from '../lib/useVisualViewport.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { Sheet } from './Sheet.tsx';

export type NavTab = AppTab;

interface FeedbackNotice {
  tone: 'success' | 'error' | 'info';
  text: string;
}

interface PendingRestoreState {
  source: 'file' | 'webdav';
  rawJson: string;
  summary: BackupSummary;
}

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onNavigate?: (
    tab: NavTab,
    opts?: {
      lessonId?: string;
      workshopTab?: 'grammar' | 'zaoju' | 'reviews';
      reviewId?: 'review-1' | 'review-2' | 'review-3' | 'review-4' | 'final-review';
      quizId?: string;
      scrollToId?: string;
    }
  ) => void;
  dueCount: number;
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onBackupRestored: () => void;
  storagePersisted?: boolean;
  cloudEmail?: string | null;
  cloudLastSynced?: string | null;
  cloudSyncing?: boolean;
  cloudError?: string | null;
  syncStatus?: SyncStatus;
  quarantinedCount?: number;
  onCloudSyncNow?: () => void;
  onCloudSignOut?: () => void;
  /** Hide the mobile bottom navigation (e.g. immersive study screens). */
  hideMobileNav?: boolean;
  /** Distraction-free exam/focus mode: hides desktop sidebar, mobile header & bottom nav. */
  immersiveMode?: boolean;
  children: ReactNode;
}

const PRIMARY_MOBILE_TABS: Array<{
  tab: NavTab;
  label: string;
  zh: string;
  icon: typeof Home;
}> = [
  { tab: 'dashboard', label: 'Learn', zh: '首页', icon: Home },
  { tab: 'review', label: 'Review', zh: '复习', icon: RotateCcw },
  { tab: 'reader', label: 'Read', zh: '课文', icon: BookOpen },
  { tab: 'hanzi', label: 'Write', zh: '生字', icon: Layers },
];

const MORE_MOBILE_TABS: NavTab[] = ['quiz', 'workshop', 'diagnostic'];

const SIDEBAR_STORAGE_KEY = 'zhongwen5-sidebar-collapsed';

function readInitialSidebarCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    // ignore storage access failures
  }
  return window.innerWidth >= 768 && window.innerWidth < 1100;
}

type MoreNavOpts = {
  workshopTab?: 'grammar' | 'zaoju' | 'reviews';
  reviewId?: 'review-1' | 'review-2' | 'review-3' | 'review-4' | 'final-review';
  scrollToId?: string;
};

const NAV_ITEMS: Array<{
  id: NavTab;
  zh: string;
  en: string;
  icon: typeof Home;
}> = [
  { id: 'dashboard', zh: '首页', en: 'Home', icon: Home },
  { id: 'reader', zh: '课文', en: 'Reader', icon: BookOpen },
  { id: 'hanzi', zh: '生字', en: 'Hanzi Lab', icon: Layers },
  { id: 'quiz', zh: '测验', en: 'Quiz', icon: ListChecks },
  { id: 'review', zh: '复习', en: 'FSRS Review', icon: RotateCcw },
  { id: 'workshop', zh: '造句', en: 'Grammar & 造句', icon: PenTool },
  { id: 'diagnostic', zh: '诊断', en: 'Bk 1–4 Bridge', icon: Compass },
];

function noticeColorClass(tone: FeedbackNotice['tone']): string {
  if (tone === 'error') return 'text-[var(--seal-text)]';
  if (tone === 'info') return 'text-[var(--amber-text)]';
  return 'text-[var(--jade-text)]';
}

function getSyncPresentation(
  syncStatus: SyncStatus | undefined,
  cloudSyncing: boolean,
  cloudEmail: string | null,
  cloudError: string | null,
  storagePersisted: boolean
): { label: string; dotClass: string } {
  const effective: SyncStatus =
    syncStatus ??
    (cloudSyncing
      ? 'syncing'
      : cloudError
        ? 'error'
        : cloudEmail
          ? 'synced'
          : 'local');

  switch (effective) {
    case 'syncing':
      return { label: 'Syncing...', dotClass: 'bg-[var(--amber)]' };
    case 'pending':
      return { label: 'Sync Pending', dotClass: 'bg-[var(--amber)]' };
    case 'offline':
      return { label: 'Offline (Queued)', dotClass: 'bg-[var(--amber)]' };
    case 'error':
      return { label: 'Sync Error', dotClass: 'bg-[var(--seal-fill)]' };
    case 'synced':
      return { label: 'Supabase Synced', dotClass: 'bg-[var(--jade)]' };
    case 'local':
    default:
      return {
        label: 'Local IndexedDB',
        dotClass: storagePersisted ? 'bg-[var(--jade)]' : 'bg-[var(--ink-muted)]/60',
      };
  }
}

export function Layout({
  activeTab,
  onSelectTab,
  onNavigate,
  dueCount,
  settings,
  onUpdateSettings,
  onBackupRestored,
  storagePersisted = false,
  cloudEmail = null,
  cloudLastSynced = null,
  cloudSyncing = false,
  cloudError = null,
  syncStatus,
  quarantinedCount = 0,
  onCloudSyncNow,
  onCloudSignOut,
  hideMobileNav = false,
  immersiveMode = false,
  children,
}: LayoutProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [settingsFocusSection, setSettingsFocusSection] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<FeedbackNotice | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [encryptBackups, setEncryptBackups] = useState(false);
  const [syncNotice, setSyncNotice] = useState<FeedbackNotice | null>(null);
  const [audioError, setAudioError] = useState<AudioErrorDetail | null>(null);
  const [mandarinVoiceCount, setMandarinVoiceCount] = useState<number>(() =>
    getMandarinVoiceCount()
  );
  const [audioTestStatus, setAudioTestStatus] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authNotice, setAuthNotice] = useState<FeedbackNotice | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // Buffered settings drafts so typing or backspacing numeric/text inputs never thrashes IndexedDB
  const [draftNewPerDay, setDraftNewPerDay] = useState(String(settings.newPerDay));
  const [draftMaxReviews, setDraftMaxReviews] = useState(String(settings.maxReviewsPerDay));
  const [draftAiEndpoint, setDraftAiEndpoint] = useState(settings.aiEndpoint ?? '');
  const [draftAiApiKey, setDraftAiApiKey] = useState(settings.aiApiKey ?? '');
  const [draftAiModel, setDraftAiModel] = useState(settings.aiModel ?? 'gpt-4o-mini');
  const [draftSyncEndpoint, setDraftSyncEndpoint] = useState(settings.syncEndpoint ?? '');
  const [draftSyncUsername, setDraftSyncUsername] = useState(settings.syncUsername ?? '');
  const [draftSyncPassword, setDraftSyncPassword] = useState(settings.syncPassword ?? '');

  // Destructive confirmation modals
  const [pendingRestore, setPendingRestore] = useState<PendingRestoreState | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [canUndoRestore, setCanUndoRestore] = useState(() => hasPreRestoreSnapshot());
  const [clearClipsConfirm, setClearClipsConfirm] = useState<{ open: boolean; count: number }>({
    open: false,
    count: 0,
  });
  const [clearingClips, setClearingClips] = useState(false);

  // Offline cache prep state
  const [offlineCacheStats, setOfflineCacheStats] = useState<{
    hanziCached: number;
    illustrationsCached: number;
  } | null>(null);
  const [preppingOffline, setPreppingOffline] = useState(false);
  const [offlinePrepNotice, setOfflinePrepNotice] = useState<FeedbackNotice | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mobileHeaderRef = useRef<HTMLElement | null>(null);
  const mobileNavRef = useRef<HTMLElement | null>(null);
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readInitialSidebarCollapsed);
  const userPinnedSidebarRef = useRef(false);

  const supabaseEnabled = isSupabaseConfigured();
  const isMoreActive = MORE_MOBILE_TABS.includes(activeTab) || moreOpen;

  // Sync local drafts when Settings opens or external settings update
  useEffect(() => {
    setDraftNewPerDay(String(settings.newPerDay));
    setDraftMaxReviews(String(settings.maxReviewsPerDay));
    setDraftAiEndpoint(settings.aiEndpoint ?? '');
    setDraftAiApiKey(settings.aiApiKey ?? '');
    setDraftAiModel(settings.aiModel ?? 'gpt-4o-mini');
    setDraftSyncEndpoint(settings.syncEndpoint ?? '');
    setDraftSyncUsername(settings.syncUsername ?? '');
    setDraftSyncPassword(settings.syncPassword ?? '');
  }, [
    settingsOpen,
    settings.newPerDay,
    settings.maxReviewsPerDay,
    settings.aiEndpoint,
    settings.aiApiKey,
    settings.aiModel,
    settings.syncEndpoint,
    settings.syncUsername,
    settings.syncPassword,
  ]);

  // Publish the iOS software-keyboard inset (--kb-inset / data-kb-open) for the shell.
  useVisualViewport();

  // Publish immersive mode so `immersive:` utilities can hide global chrome.
  useEffect(() => {
    const root = document.documentElement;
    if (immersiveMode) {
      root.dataset.immersive = 'true';
    } else {
      delete root.dataset.immersive;
    }
    return () => {
      delete root.dataset.immersive;
    };
  }, [immersiveMode]);

  // Auto-adapt the collapsible desktop sidebar between the 68px icon rail (768–1099px
  // iPad Split/Portrait) and the 256px expanded sidebar (>=1100px) when the user
  // has not pinned an explicit preference.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      if (userPinnedSidebarRef.current) return;
      try {
        if (window.localStorage.getItem(SIDEBAR_STORAGE_KEY) !== null) return;
      } catch {
        // ignore storage access failures
      }
      setSidebarCollapsed(window.innerWidth >= 768 && window.innerWidth < 1100);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Publish collapsed sidebar state so :root[data-sidebar-collapsed="true"] updates
  // --sidebar-w and --main-left-offset (Reader audio pill stays centered over <main>).
  useEffect(() => {
    const root = document.documentElement;
    if (sidebarCollapsed && !immersiveMode) {
      root.dataset.sidebarCollapsed = 'true';
    } else {
      delete root.dataset.sidebarCollapsed;
    }
    return () => {
      delete root.dataset.sidebarCollapsed;
    };
  }, [sidebarCollapsed, immersiveMode]);

  // Auto-close mobile More sheet when entering shell-desktop (>=768px x >=560px) so
  // hiding it via CSS never leaves #root inert or body scroll locked on Split View resize.
  useEffect(() => {
    if (!moreOpen || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(min-width: 768px) and (min-height: 560px)');
    if (mq.matches) {
      setMoreOpen(false);
      return;
    }
    const handleChange = (e: MediaQueryListEvent) => {
      if (e.matches) setMoreOpen(false);
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [moreOpen]);

  const toggleSidebar = () => {
    userPinnedSidebarRef.current = true;
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage access failures
      }
      return next;
    });
  };

  // iPad Magic Keyboard / macOS shortcuts: Cmd/Ctrl+1..7 jump tabs, Cmd/Ctrl+, toggles
  // Settings, Cmd/Ctrl+\ collapses/expands the sidebar.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (immersiveMode) return;
      if (e.isComposing || e.keyCode === 229 || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      if (e.key >= '1' && e.key <= '7') {
        if (settingsOpen || moreOpen || pendingRestore || clearClipsConfirm.open) return;
        const item = NAV_ITEMS[Number(e.key) - 1];
        if (!item) return;
        e.preventDefault();
        onSelectTab(item.id);
        return;
      }
      if (e.key === ',') {
        e.preventDefault();
        setMoreOpen(false);
        setSettingsOpen((v) => !v);
        return;
      }
      if (e.key === '\\') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [immersiveMode, settingsOpen, moreOpen, pendingRestore, clearClipsConfirm.open, onSelectTab]);

  // Keep --mobile-header-h in sync with the real mobile header height (standalone safe-area,
  // Dynamic Type wrapping) and restore the CSS fallback whenever the header is hidden.
  useEffect(() => {
    const root = document.documentElement;
    const el = mobileHeaderRef.current;
    if (immersiveMode || !el) {
      root.style.removeProperty('--mobile-header-h');
      return;
    }

    const syncHeight = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) {
        root.style.setProperty('--mobile-header-h', `${Math.ceil(h)}px`);
      } else {
        root.style.removeProperty('--mobile-header-h');
      }
    };

    syncHeight();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(syncHeight);
      observer.observe(el);
    }
    window.addEventListener('resize', syncHeight);
    window.addEventListener('orientationchange', syncHeight);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncHeight);
      window.removeEventListener('orientationchange', syncHeight);
      root.style.removeProperty('--mobile-header-h');
    };
  }, [immersiveMode]);

  // Measure live mobile bottom nav height with ResizeObserver and publish --mobile-nav-h.
  useEffect(() => {
    const root = document.documentElement;
    const el = mobileNavRef.current;
    if (hideMobileNav || immersiveMode || !el) {
      root.style.removeProperty('--mobile-nav-h');
      return;
    }

    const syncNavHeight = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) {
        root.style.setProperty('--mobile-nav-h', `${Math.ceil(h)}px`);
      } else {
        root.style.removeProperty('--mobile-nav-h');
      }
    };

    syncNavHeight();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(syncNavHeight);
      observer.observe(el);
    }
    window.addEventListener('resize', syncNavHeight);
    window.addEventListener('orientationchange', syncNavHeight);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncNavHeight);
      window.removeEventListener('orientationchange', syncNavHeight);
      root.style.removeProperty('--mobile-nav-h');
    };
  }, [hideMobileNav, immersiveMode]);

  // Track OS color scheme so the "system" theme reacts live.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  // Scroll to a requested settings section once the modal has rendered.
  useEffect(() => {
    if (!settingsOpen) {
      if (settingsFocusSection) setSettingsFocusSection(null);
      return;
    }
    if (!settingsFocusSection || typeof window === 'undefined') return;
    const targetId = settingsFocusSection;
    let rafId: number | null = null;
    const timerId = window.setTimeout(() => {
      rafId = window.requestAnimationFrame(() => {
        const el = document.getElementById(targetId);
        if (el) {
          const prefersReduced = Boolean(
            window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          );
          el.scrollIntoView({
            behavior: prefersReduced ? 'auto' : 'smooth',
            block: 'start',
          });
        }
        setSettingsFocusSection(null);
      });
    }, 60);
    return () => {
      window.clearTimeout(timerId);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [settingsOpen, settingsFocusSection]);

  // Inspect offline cache stats when Settings opens
  const refreshOfflineCacheStats = async () => {
    if (typeof caches === 'undefined') return;
    try {
      const [hanziCache, illCache] = await Promise.all([
        caches.open('hanzi-stroke-cache-v1'),
        caches.open('illustrations-cache-v1'),
      ]);
      const [hanziKeys, illKeys] = await Promise.all([hanziCache.keys(), illCache.keys()]);
      setOfflineCacheStats({
        hanziCached: hanziKeys.length,
        illustrationsCached: illKeys.length,
      });
    } catch {
      setOfflineCacheStats(null);
    }
  };

  useEffect(() => {
    if (settingsOpen) {
      setMandarinVoiceCount(getMandarinVoiceCount());
      setCanUndoRestore(hasPreRestoreSnapshot());
      void refreshOfflineCacheStats();
    }
  }, [settingsOpen]);

  const handlePrepareOfflineAssets = async () => {
    if (preppingOffline) return;
    setPreppingOffline(true);
    setOfflinePrepNotice({ tone: 'info', text: 'Caching Book 5 stroke files & illustrations…' });
    try {
      const uniqueChars = Array.from(
        new Set(
          ALL_LESSONS.flatMap((l) => [
            ...l.hanzi.map((h) => h.char),
            ...l.readingHanzi.map((h) => h.char),
          ])
        )
      );
      const hanziUrls = uniqueChars.map(
        (ch) => `/hanzi-data/u${ch.codePointAt(0)!.toString(16)}.json`
      );
      const illUrls = Object.values(LESSON_ILLUSTRATIONS)
        .flat()
        .map((p) => p.src);

      const fetchBatch = async (urls: string[], cacheName: string) => {
        const cache = typeof caches !== 'undefined' ? await caches.open(cacheName) : null;
        let ok = 0;
        const chunkSize = 12;
        for (let i = 0; i < urls.length; i += chunkSize) {
          const slice = urls.slice(i, i + chunkSize);
          await Promise.all(
            slice.map(async (url) => {
              try {
                if (cache) {
                  const existing = await cache.match(url);
                  if (existing) {
                    ok += 1;
                    return;
                  }
                }
                const res = await fetch(url);
                if (res.ok) {
                  if (cache) await cache.put(url, res.clone());
                  ok += 1;
                }
              } catch {
                // skip unavailable individual assets
              }
            })
          );
        }
        return ok;
      };

      const [hanziOk, illOk] = await Promise.all([
        fetchBatch(hanziUrls, 'hanzi-stroke-cache-v1'),
        fetchBatch(illUrls, 'illustrations-cache-v1'),
      ]);
      await refreshOfflineCacheStats();
      setOfflinePrepNotice({
        tone: 'success',
        text: `Offline cache ready: ${hanziOk} stroke files and ${illOk} illustrations cached.`,
      });
    } catch (err) {
      setOfflinePrepNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Offline cache preparation failed.',
      });
    } finally {
      setPreppingOffline(false);
    }
  };

  const navHref = (tab: NavTab) => buildAppPath({ tab, bookId: 'b5' });

  // Left-click navigates in-app; Cmd/Ctrl/Shift/Alt/middle-click keeps the
  // browser's open-in-new-tab behaviour intact.
  const handleNavClick = (tab: NavTab) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
      e.preventDefault();
      onSelectTab(tab);
    }
  };

  const navigateMore = (tab: NavTab, opts?: MoreNavOpts) => {
    setMoreOpen(false);
    if (onNavigate) onNavigate(tab, opts);
    else onSelectTab(tab);
  };

  // Left-click navigates in-app; modifier/middle-click keeps new-tab behaviour.
  const handleMoreLinkClick =
    (tab: NavTab, opts?: MoreNavOpts) => (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      navigateMore(tab, opts);
    };

  const openSettingsAt = (sectionId: string) => {
    setMoreOpen(false);
    setSettingsFocusSection(sectionId);
    setSettingsOpen(true);
  };

  // Allow pages (e.g. Dashboard sync indicator) to open the exact same sync settings section.
  useEffect(() => {
    const onOpenSyncSettings = () => openSettingsAt('settings-section-sync');
    window.addEventListener('zhongwen5-open-sync-settings', onOpenSyncSettings);
    return () => window.removeEventListener('zhongwen5-open-sync-settings', onOpenSyncSettings);
  }, []);

  const syncPres = getSyncPresentation(
    syncStatus,
    cloudSyncing,
    cloudEmail,
    cloudError,
    storagePersisted
  );

  const syncDetailText = cloudEmail
    ? `${cloudEmail}${cloudError ? ` · error: ${cloudError}` : cloudLastSynced ? ` · last synced ${new Date(cloudLastSynced).toLocaleString()}` : ''}`
    : storagePersisted
      ? 'Storage persisted on this device'
      : 'Stored locally in IndexedDB';

  const commitNewPerDay = () => {
    const parsed = Number.parseInt(draftNewPerDay, 10);
    const clamped = Number.isFinite(parsed) ? Math.min(50, Math.max(1, parsed)) : settings.newPerDay;
    setDraftNewPerDay(String(clamped));
    if (clamped !== settings.newPerDay) {
      onUpdateSettings({ newPerDay: clamped });
    }
  };

  const commitMaxReviews = () => {
    const parsed = Number.parseInt(draftMaxReviews, 10);
    const clamped = Number.isFinite(parsed)
      ? Math.min(250, Math.max(10, parsed))
      : settings.maxReviewsPerDay;
    setDraftMaxReviews(String(clamped));
    if (clamped !== settings.maxReviewsPerDay) {
      onUpdateSettings({ maxReviewsPerDay: clamped });
    }
  };

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthNotice(null);
    try {
      await signInWithMagicLink(authEmail);
      setAuthNotice({
        tone: 'success',
        text: 'Magic link sent! Check your email and open the link on this device.',
      });
    } catch (err) {
      setAuthNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not send magic link.',
      });
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthLoading(true);
    setAuthNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Google sign-in failed.',
      });
      setAuthLoading(false);
    }
  };

  const isDark = settings.theme === 'dark' || (settings.theme === 'system' && systemDark);

  const handleToggleTheme = () => {
    onUpdateSettings({ theme: isDark ? 'light' : 'dark' });
  };

  const handleExport = async () => {
    try {
      const json = await exportBackupJson();
      const output = encryptBackups ? await encryptBackupText(json, passphrase) : json;
      const blob = new Blob([output], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `zhongwen5-backup-${new Date().toISOString().slice(0, 10)}${
        encryptBackups ? '.enc' : ''
      }.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupNotice({
        tone: 'success',
        text: encryptBackups ? 'Encrypted backup downloaded.' : 'Backup JSON downloaded.',
      });
    } catch (err) {
      setBackupNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Export failed.',
      });
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupNotice(null);
    try {
      let text = await file.text();
      if (isEncryptedBackup(text)) {
        text = await decryptBackupText(text, passphrase);
      }
      const summary = previewBackupImport(text);
      setPendingRestore({ source: 'file', rawJson: text, summary });
    } catch (err) {
      setBackupNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Invalid backup file.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore || restoring) return;
    setRestoring(true);
    try {
      const res = await importBackupJson(pendingRestore.rawJson);
      setCanUndoRestore(hasPreRestoreSnapshot());
      const msg =
        pendingRestore.source === 'webdav'
          ? `Restored ${res.restoredRecords} study records from WebDAV.`
          : `Restored ${res.restoredRecords} study records.`;
      if (pendingRestore.source === 'webdav') {
        setSyncNotice({ tone: 'success', text: msg });
      } else {
        setBackupNotice({ tone: 'success', text: msg });
      }
      setPendingRestore(null);
      onBackupRestored();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Backup restore failed.';
      if (pendingRestore.source === 'webdav') {
        setSyncNotice({ tone: 'error', text: msg });
      } else {
        setBackupNotice({ tone: 'error', text: msg });
      }
      setPendingRestore(null);
    } finally {
      setRestoring(false);
    }
  };

  const handleUndoRestore = async () => {
    try {
      const res = await restorePreRestoreSnapshot();
      setBackupNotice({
        tone: 'success',
        text: `Rolled back to pre-restore snapshot (${res.restoredRecords} study records).`,
      });
      onBackupRestored();
    } catch (err) {
      setBackupNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not roll back restore.',
      });
    }
  };

  const handleCloudSync = async (direction: 'upload' | 'download') => {
    const endpoint = draftSyncEndpoint.trim();
    if (!endpoint) {
      setSyncNotice({ tone: 'error', text: 'Enter a WebDAV file URL first.' });
      return;
    }
    if (
      endpoint !== (settings.syncEndpoint ?? '') ||
      draftSyncUsername !== (settings.syncUsername ?? '') ||
      draftSyncPassword !== (settings.syncPassword ?? '')
    ) {
      onUpdateSettings({
        syncEndpoint: endpoint,
        syncUsername: draftSyncUsername,
        syncPassword: draftSyncPassword,
      });
    }
    setSyncing(true);
    setSyncNotice(null);
    try {
      const config = {
        url: endpoint,
        username: draftSyncUsername,
        password: draftSyncPassword,
      };
      if (direction === 'upload') {
        const json = await exportBackupJson();
        const payload = encryptBackups ? await encryptBackupText(json, passphrase) : json;
        await uploadBackupToWebdav(config, payload);
        setSyncNotice({ tone: 'success', text: 'Backup uploaded to your WebDAV storage.' });
      } else {
        let text = await downloadBackupFromWebdav(config);
        if (isEncryptedBackup(text)) {
          text = await decryptBackupText(text, passphrase);
        }
        const summary = previewBackupImport(text);
        setPendingRestore({ source: 'webdav', rawJson: text, summary });
      }
    } catch (err) {
      setSyncNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Sync failed.',
      });
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    const onAudioError = (event: Event) => {
      const detail = (event as CustomEvent<AudioErrorDetail>).detail;
      if (detail && detail.message) setAudioError(detail);
    };
    window.addEventListener(AUDIO_ERROR_EVENT, onAudioError);
    return () => window.removeEventListener(AUDIO_ERROR_EVENT, onAudioError);
  }, []);

  useEffect(() => {
    const refreshVoices = () => setMandarinVoiceCount(getMandarinVoiceCount());
    refreshVoices();
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
      return () => window.speechSynthesis.removeEventListener('voiceschanged', refreshVoices);
    } catch {
      return;
    }
  }, []);

  const handleRequestClearClips = async () => {
    try {
      const count = await countShadowingClips();
      if (count === 0) {
        setBackupNotice({ tone: 'info', text: 'No saved shadowing recordings to delete.' });
        return;
      }
      setClearClipsConfirm({ open: true, count });
    } catch (err) {
      setBackupNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not inspect saved recordings.',
      });
    }
  };

  const handleConfirmClearClips = async () => {
    if (clearingClips) return;
    setClearingClips(true);
    try {
      const removed = await clearShadowingClips();
      window.dispatchEvent(new Event('zhongwen5-clips-changed'));
      setBackupNotice({
        tone: 'success',
        text: `Deleted ${removed} saved shadowing clip${removed === 1 ? '' : 's'}.`,
      });
      setClearClipsConfirm({ open: false, count: 0 });
    } catch (err) {
      setBackupNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not delete clips.',
      });
      setClearClipsConfirm({ open: false, count: 0 });
    } finally {
      setClearingClips(false);
    }
  };

  const handleTestMandarinVoice = () => {
    unlockMobileAudio();
    const count = getMandarinVoiceCount();
    setMandarinVoiceCount(count);
    setAudioTestStatus('Playing Mandarin test…');
    void playMandarinAudio({
      text: '你好，很高兴认识你。',
      voice: settings.voiceGender,
      onStart: () =>
        setAudioTestStatus(
          `Voice OK · ${count} Mandarin voice${count === 1 ? '' : 's'} detected`
        ),
      onError: (code, message) => setAudioTestStatus(`Voice test failed (${code}): ${message}`),
    });
  };

  return (
    <div className="app-shell flex flex-col shell-desktop:flex-row bg-[var(--bg)] text-[var(--ink)]">
      <a href="#studio-main" className="skip-to-content">
        Skip to content
      </a>

      {/* Desktop Sidebar (collapsible 68px icon rail <-> 256px expanded sidebar) */}
      {!immersiveMode && (
        <aside
          id="studio-sidebar"
          aria-label="Studio navigation"
          className="hidden shell-desktop:flex shell-desktop:w-[var(--sidebar-w)] shell-desktop:flex-col shell-desktop:sticky shell-desktop:top-0 shell-desktop:h-[100dvh] shell-desktop:pl-[var(--safe-left)] shell-desktop:pt-[var(--safe-top)] shell-desktop:pb-[var(--safe-bottom)] border-r border-[var(--border)] bg-[var(--surface)] shrink-0 overflow-hidden transition-[width] duration-200 ease-[var(--ease-in-out)] motion-reduce:transition-none"
        >
          {sidebarCollapsed ? (
            <div className="px-2 py-3 border-b border-[var(--border)] flex flex-col items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="Expand sidebar"
                aria-expanded={false}
                aria-controls="studio-sidebar"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
              <div
                lang="zh-Hans"
                className="w-9 h-9 rounded-[4px] bg-[var(--seal-fill)] text-white ring-1 ring-[var(--seal-fill)] ring-offset-2 ring-offset-[var(--surface)] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.4)] flex items-center justify-center font-songti text-xl font-bold leading-none -rotate-2"
              >
                文
              </div>
            </div>
          ) : (
            <div className="px-3 py-4 border-b border-[var(--border)] flex items-center gap-2.5 shrink-0">
              <div
                lang="zh-Hans"
                className="w-9 h-9 shrink-0 rounded-[4px] bg-[var(--seal-fill)] text-white ring-1 ring-[var(--seal-fill)] ring-offset-2 ring-offset-[var(--surface)] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.4)] flex items-center justify-center font-songti text-xl font-bold leading-none -rotate-2"
              >
                文
              </div>
              <div className="min-w-0 flex-1">
                <div lang="zh-Hans" className="font-songti font-bold text-sm tracking-tight truncate">
                  中文·第五册 Studio
                </div>
                <div className="text-xs text-[var(--ink-muted)] truncate">
                  Book 5 (12 Lessons, FSRS)
                </div>
              </div>
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="Collapse sidebar"
                aria-expanded={true}
                aria-controls="studio-sidebar"
                className="min-w-[44px] min-h-[44px] shrink-0 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            </div>
          )}

          <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-1">
            {NAV_ITEMS.map((item, idx) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              const dueBadge = item.id === 'review' && dueCount > 0;
              return (
                <a
                  key={item.id}
                  href={navHref(item.id)}
                  onClick={handleNavClick(item.id)}
                  aria-current={active ? 'page' : undefined}
                  aria-keyshortcuts={`Meta+${idx + 1}`}
                  aria-label={`${item.en} · ${item.zh}${dueBadge ? ` (${dueCount} due)` : ''}`}
                  className={`relative w-full min-h-[44px] flex items-center rounded-lg text-sm transition-colors ${
                    sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3 py-2.5'
                  } ${
                    active
                      ? 'bg-[var(--seal-soft)] text-[var(--seal-text)] font-semibold before:content-[""] before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-full before:bg-[var(--seal-fill)]'
                      : 'text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {sidebarCollapsed ? (
                    <span className="relative inline-flex items-center justify-center">
                      <Icon className="w-4 h-4 shrink-0" />
                      {dueBadge && (
                        <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--seal-fill)] text-white text-[0.6875rem] leading-none font-mono tabular-nums flex items-center justify-center">
                          {dueCount > 99 ? '99+' : dueCount}
                        </span>
                      )}
                    </span>
                  ) : (
                    <>
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span lang="zh-Hans">{item.zh}</span>
                        <span className="text-xs opacity-80 font-normal truncate">{item.en}</span>
                      </span>
                      {dueBadge ? (
                        <span className="px-1.5 py-0.5 text-[0.6875rem] rounded-full bg-[var(--seal-fill)] text-white font-mono shrink-0">
                          {dueCount > 99 ? '99+' : dueCount}
                        </span>
                      ) : (
                        <kbd
                          className="hidden fine-pointer:inline font-mono text-xs text-[var(--ink-muted)] opacity-70 shrink-0"
                          aria-hidden="true"
                        >
                          ⌘{idx + 1}
                        </kbd>
                      )}
                    </>
                  )}
                </a>
              );
            })}
          </nav>

          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => openSettingsAt('settings-section-sync')}
              className="w-full px-2 py-2 min-h-[44px] border-t border-[var(--border)] flex items-center justify-center shrink-0 hover:bg-[var(--surface-muted)] transition-colors"
              aria-label={`Storage and sync: ${syncDetailText}. Open settings`}
              title={syncDetailText}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${syncPres.dotClass}`}
                aria-hidden="true"
              />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openSettingsAt('settings-section-sync')}
              className="w-full px-4 py-2 min-h-[44px] border-t border-[var(--border)] flex items-center gap-2 text-[0.6875rem] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors shrink-0 text-left"
              aria-label={`Storage and sync: ${syncDetailText}. Open settings`}
              title={syncDetailText}
            >
              <span
                className={`w-[7px] h-[7px] rounded-full shrink-0 ${syncPres.dotClass}`}
                aria-hidden="true"
              />
              <span className="truncate">{syncPres.label}</span>
            </button>
          )}

          <div
            className={`p-3 border-t border-[var(--border)] flex gap-2 shrink-0 ${
              sidebarCollapsed ? 'flex-col items-center' : 'items-center'
            }`}
          >
            <button
              type="button"
              onClick={handleToggleTheme}
              className={`${
                sidebarCollapsed ? 'w-11 px-0' : 'flex-1 px-3 py-2.5'
              } min-w-[44px] min-h-[44px] flex items-center justify-center gap-2 rounded-lg border border-[var(--border)] text-xs font-medium hover:bg-[var(--surface-muted)]`}
              aria-label="Toggle color theme"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {!sidebarCollapsed && <span>{isDark ? 'Paper' : 'Ink'}</span>}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-keyshortcuts="Meta+Comma"
              className={`${
                sidebarCollapsed ? 'w-11 px-0 gap-2' : 'flex-1 px-2 gap-1.5'
              } min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-[var(--border)] text-xs font-medium hover:bg-[var(--surface-muted)]`}
              aria-label="Open settings"
            >
              <Settings className="w-3.5 h-3.5 shrink-0" />
              {!sidebarCollapsed && <span>Settings</span>}
              {!sidebarCollapsed && (
                <kbd
                  className="hidden fine-pointer:inline font-mono text-xs text-[var(--ink-muted)] opacity-70"
                  aria-hidden="true"
                >
                  ⌘,
                </kbd>
              )}
            </button>
          </div>
        </aside>
      )}

      {/* Mobile Top Bar */}
      {!immersiveMode && (
        <header
          ref={mobileHeaderRef}
          className="shell-desktop:hidden sticky top-0 z-30 pt-safe pb-2.5 pl-[calc(1rem+var(--safe-left))] pr-[calc(1rem+var(--safe-right))] bg-[var(--glass-bg-strong)] backdrop-blur-xl backdrop-saturate-[180%] border-b border-[var(--border)] flex items-center justify-between"
        >
          <div className="flex items-center gap-2.5">
            <div
              lang="zh-Hans"
              className="w-7 h-7 rounded-[4px] bg-[var(--seal-fill)] text-white ring-1 ring-[var(--seal-fill)] ring-offset-1 ring-offset-[var(--surface)] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.4)] flex items-center justify-center font-songti text-base font-bold leading-none -rotate-2"
            >
              文
            </div>
            <span lang="zh-Hans" className="font-songti font-bold text-sm">
              中文·第五册 Studio
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleTheme}
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink-muted)]"
              aria-label="Toggle color theme"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink-muted)]"
              aria-label="Open settings"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {/* Main Content */}
      <main
        id="studio-main"
        tabIndex={-1}
        className={`flex-1 min-w-0 outline-none pr-[var(--safe-right)] kb-open:pb-[calc(var(--kb-inset)+1.5rem)] ${
          immersiveMode
            ? 'pt-[var(--safe-top)] pl-[var(--safe-left)]'
            : 'pl-[var(--safe-left)] shell-desktop:pl-0 shell-desktop:pt-[var(--safe-top)]'
        } ${
          hideMobileNav || immersiveMode
            ? 'pb-[calc(1.25rem+var(--safe-bottom))]'
            : 'pb-[calc(var(--mobile-nav-h)+1rem)] shell-desktop:pb-[calc(2.5rem+var(--safe-bottom))]'
        }`}
      >
        <div
          className={
            immersiveMode
              ? 'max-w-[760px] xl:max-w-[1120px] mx-auto px-4 sm:px-6 py-3 sm:py-4'
              : 'max-w-[960px] xl:max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-5'
          }
        >
          {quarantinedCount > 0 && !immersiveMode && (
            <div
              role="status"
              className="mb-3 rounded-xl border border-[var(--amber)]/50 bg-[var(--amber-soft)] px-3.5 py-2.5 text-xs text-[var(--amber-text)] flex items-center justify-between gap-3"
            >
              <span className="inline-flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {quarantinedCount} legacy study record{quarantinedCount === 1 ? '' : 's'} with
                  unrecognized IDs {quarantinedCount === 1 ? 'was' : 'were'} safely quarantined
                  outside your active FSRS queue (preserved in backups).
                </span>
              </span>
            </div>
          )}
          {children}
        </div>
      </main>

      {/* Audio failure toast aligned to <main> above the mobile bottom nav & floating accessories */}
      {audioError && (
        <div className="fixed kb-open:hidden immersive:hidden bottom-[calc(var(--mobile-nav-h)+var(--floating-accessory-h,0px)+0.75rem)] shell-desktop:bottom-[calc(1.25rem+var(--floating-accessory-h,0px)+var(--safe-bottom))] left-[calc(var(--main-left-offset)+0.75rem)] right-[calc(var(--safe-right)+0.75rem)] z-40 pointer-events-none flex justify-center">
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto w-full max-w-md rounded-2xl border border-[var(--seal)] bg-[var(--surface)] shadow-[var(--shadow-popover)] toast-enter studio-glass-edge px-3.5 py-3 flex flex-col gap-2"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs text-[var(--ink)] leading-snug">{audioError.message}</p>
                <p className="text-xs text-[var(--ink-muted)] leading-snug">
                  Check your phone&apos;s Silent/Mute switch or tap Test Voice.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAudioError(null)}
                aria-label="Dismiss audio error"
                className="min-w-[44px] min-h-[44px] shrink-0 -mr-2 -mt-2 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setAudioError(null);
                  handleTestMandarinVoice();
                }}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Volume2 className="w-3.5 h-3.5 shrink-0" />
                Test Voice
              </button>
              <button
                type="button"
                onClick={() => setAudioError(null)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-xs font-semibold text-[var(--ink)]"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Nav (4 primary tabs + More sheet) */}
      {!(hideMobileNav || immersiveMode) && (
        <nav
          ref={mobileNavRef}
          aria-label="Primary mobile navigation"
          className="shell-desktop:hidden kb-open:hidden fixed bottom-0 inset-x-0 z-30 pb-safe pl-[var(--safe-left)] pr-[var(--safe-right)] bg-[var(--surface)]/85 backdrop-blur-xl backdrop-saturate-[180%] shadow-[inset_0_1px_0_var(--glass-edge)] border-t border-[var(--border)] grid grid-cols-5"
        >
          {PRIMARY_MOBILE_TABS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.tab;
            const showDueBadge = item.tab === 'review' && dueCount > 0;
            return (
              <a
                key={item.tab}
                href={navHref(item.tab)}
                onClick={(e) => {
                  setMoreOpen(false);
                  handleNavClick(item.tab)(e);
                }}
                aria-label={`${item.label} · ${item.zh}${
                  showDueBadge ? ` (${dueCount} due)` : ''
                }`}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 min-h-[49px] text-[0.6875rem] leading-tight ${
                  active ? 'text-[var(--accent-text)] font-semibold' : 'text-[var(--ink-muted)]'
                }`}
              >
                <span
                  className={`relative inline-flex items-center justify-center w-11 h-7 rounded-full transition-colors duration-150 ${
                    active ? 'bg-[var(--seal-soft)]' : ''
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  {showDueBadge && (
                    <span
                      className="absolute -top-1 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--seal-fill)] text-white text-[0.6875rem] leading-none font-mono tabular-nums flex items-center justify-center"
                      aria-hidden="true"
                    >
                      {dueCount > 99 ? '99+' : dueCount}
                    </span>
                  )}
                </span>
                <span>{item.label}</span>
              </a>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-label="More · 更多"
            aria-expanded={moreOpen}
            className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 min-h-[49px] text-[0.6875rem] leading-tight ${
              isMoreActive ? 'text-[var(--accent-text)] font-semibold' : 'text-[var(--ink-muted)]'
            }`}
          >
            <span
              className={`relative inline-flex items-center justify-center w-11 h-7 rounded-full transition-colors duration-150 ${
                isMoreActive ? 'bg-[var(--seal-soft)]' : ''
              }`}
            >
              <MoreHorizontal className="w-5 h-5" />
            </span>
            <span>More</span>
          </button>
        </nav>
      )}

      {/* Native iOS More Bottom Sheet */}
      <Sheet
        open={moreOpen && !hideMobileNav && !immersiveMode}
        onClose={() => setMoreOpen(false)}
        titleId="more-drawer-title"
        backdropLabel="Close menu"
        variant="bottom-sheet"
        zIndexClass="z-40"
        containerClassName="shell-desktop:hidden"
        surfaceClassName="bg-[var(--surface-muted)]"
        header={
          <div className="pl-[calc(1rem+var(--safe-left))] pr-[calc(1rem+var(--safe-right))] pb-3 flex items-center justify-between">
            <h2 id="more-drawer-title" className="text-sm font-semibold text-[var(--ink)]">
              More · <span lang="zh-Hans">更多</span>
            </h2>
            <button
              type="button"
              onClick={() => setMoreOpen(false)}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-[var(--surface)]/70"
              aria-label="Close menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        }
      >
        <div className="pl-[var(--safe-left)] pr-[var(--safe-right)] pb-[calc(1.5rem+var(--safe-bottom))]">
          <div className="px-4 pb-2 space-y-5">
            {/* Section 1: Study Tools */}
            <div>
              <div className="text-xs font-semibold text-[var(--ink-muted)] px-1.5 mb-1.5">
                Study Tools
              </div>
              <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] divide-y divide-[var(--border)] overflow-hidden">
                <a
                  href={buildAppPath({ tab: 'quiz', bookId: 'b5' })}
                  onClick={handleMoreLinkClick('quiz')}
                  aria-current={activeTab === 'quiz' ? 'page' : undefined}
                  className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--surface-muted)]/60"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ListChecks
                      className={`w-5 h-5 shrink-0 ${
                        activeTab === 'quiz' ? 'text-[var(--accent-text)]' : 'text-[var(--ink-muted)]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-medium ${
                          activeTab === 'quiz' ? 'text-[var(--accent-text)]' : 'text-[var(--ink)]'
                        }`}
                      >
                        Lesson &amp; HSK Quizzes
                      </div>
                      <div className="text-xs text-[var(--ink-muted)] truncate">
                        <span lang="zh-Hans">测验</span> · Lesson, review &amp; HSK mocks
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <ChevronRight className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
                  </div>
                </a>
                <a
                  href={buildAppPath({ tab: 'workshop', bookId: 'b5', workshopTab: 'zaoju' })}
                  onClick={handleMoreLinkClick('workshop', { workshopTab: 'zaoju' })}
                  aria-current={activeTab === 'workshop' ? 'page' : undefined}
                  className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--surface-muted)]/60"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <PenTool
                      className={`w-5 h-5 shrink-0 ${
                        activeTab === 'workshop'
                          ? 'text-[var(--accent-text)]'
                          : 'text-[var(--ink-muted)]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-medium ${
                          activeTab === 'workshop'
                            ? 'text-[var(--accent-text)]'
                            : 'text-[var(--ink)]'
                        }`}
                      >
                        Grammar &amp; <span lang="zh-Hans">造句</span> Coach
                      </div>
                      <div lang="zh-Hans" className="text-xs text-[var(--ink-muted)] truncate">
                        语法扩展与造句练习
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <ChevronRight className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
                  </div>
                </a>
              </div>
            </div>

            {/* Section 2: Reference */}
            <div>
              <div className="text-xs font-semibold text-[var(--ink-muted)] px-1.5 mb-1.5">
                Reference
              </div>
              <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] divide-y divide-[var(--border)] overflow-hidden">
                <a
                  href={buildAppPath({ tab: 'diagnostic', bookId: 'b5' })}
                  onClick={handleMoreLinkClick('diagnostic')}
                  aria-current={activeTab === 'diagnostic' ? 'page' : undefined}
                  className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--surface-muted)]/60"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Compass
                      className={`w-5 h-5 shrink-0 ${
                        activeTab === 'diagnostic'
                          ? 'text-[var(--accent-text)]'
                          : 'text-[var(--ink-muted)]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-medium ${
                          activeTab === 'diagnostic'
                            ? 'text-[var(--accent-text)]'
                            : 'text-[var(--ink)]'
                        }`}
                      >
                        Books 1–4 Readiness Bridge
                      </div>
                      <div lang="zh-Hans" className="text-xs text-[var(--ink-muted)] truncate">
                        一至四册汉字诊断
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <ChevronRight className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
                  </div>
                </a>
                <a
                  href={buildAppPath({ tab: 'workshop', bookId: 'b5', workshopTab: 'grammar' })}
                  onClick={handleMoreLinkClick('workshop', {
                    workshopTab: 'grammar',
                    scrollToId: 'measure-words-reference',
                  })}
                  className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--surface-muted)]/60"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <BookMarked className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--ink)]">26 Measure Words</div>
                      <div className="text-xs text-[var(--ink-muted)] truncate">
                        <span lang="zh-Hans">量词表</span> · Units 1–4 quick reference
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <ChevronRight className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
                  </div>
                </a>
                <a
                  href={buildAppPath({
                    tab: 'workshop',
                    bookId: 'b5',
                    workshopTab: 'reviews',
                    reviewId: 'review-1',
                  })}
                  onClick={handleMoreLinkClick('workshop', {
                    workshopTab: 'reviews',
                    reviewId: 'review-1',
                  })}
                  className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--surface-muted)]/60"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ListChecks className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--ink)]">
                        Reviews 1–4 &amp; <span lang="zh-Hans">总练习</span>
                      </div>
                      <div className="text-xs text-[var(--ink-muted)] truncate">
                        <span lang="zh-Hans">综合练习</span> · Dictation, cloze &amp; review
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <ChevronRight className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
                  </div>
                </a>
              </div>
            </div>

            {/* Section 3: Workspace */}
            <div>
              <div className="text-xs font-semibold text-[var(--ink-muted)] px-1.5 mb-1.5">
                Workspace
              </div>
              <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] divide-y divide-[var(--border)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => openSettingsAt('settings-section-sync')}
                  className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--surface-muted)]/60"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {cloudEmail ? (
                      <Cloud className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                    ) : (
                      <CloudOff className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--ink)]">
                        Cloud Sync &amp; Encrypted Backup
                      </div>
                      <div className="text-xs text-[var(--ink-muted)] truncate">
                        {syncPres.label}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <ChevronRight className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openSettingsAt('settings-section-audio')}
                  className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--surface-muted)]/60"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Volume2 className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--ink)]">
                        Audio &amp; Offline Cache
                      </div>
                      <div className="text-xs text-[var(--ink-muted)] truncate">
                        {`${settings.voiceGender === 'female' ? 'Voice A' : 'Voice B'} · ${
                          storagePersisted ? 'Storage persisted' : 'Browser-managed'
                        }`}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <ChevronRight className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openSettingsAt('settings-section-appearance')}
                  className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--surface-muted)]/60"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {isDark ? (
                      <Moon className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                    ) : (
                      <Sun className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--ink)]">Appearance</div>
                      <div className="text-xs text-[var(--ink-muted)] truncate">
                        {settings.theme === 'system'
                          ? 'System'
                          : settings.theme === 'dark'
                            ? 'Dark (Ink)'
                            : 'Light (Paper)'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <ChevronRight className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>
      </Sheet>

      {/* Settings & Backup Modal */}
      <Sheet
        open={settingsOpen}
        onClose={() => {
          commitNewPerDay();
          commitMaxReviews();
          setSettingsOpen(false);
          setBackupNotice(null);
        }}
        titleId="settings-title"
        backdropLabel="Close settings"
        variant="responsive-modal"
        zIndexClass="z-50"
        header={
          <div className="pl-[calc(1.25rem+var(--safe-left))] pr-[calc(1.25rem+var(--safe-right))] sm:px-5 pt-1 pb-3 flex items-start justify-between gap-3 border-b border-[var(--border)]">
            <div className="min-w-0">
              <h2 id="settings-title" className="text-base font-semibold">
                Studio Settings &amp; Backup
              </h2>
              <p className="text-xs text-[var(--ink-muted)]">
                Local-first IndexedDB storage for FSRS limits, audio, and optional AI Coach
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                commitNewPerDay();
                commitMaxReviews();
                setSettingsOpen(false);
                setBackupNotice(null);
              }}
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-muted)] shrink-0"
              aria-label="Close settings"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-sm pt-4 pb-[calc(1.25rem+var(--safe-bottom))] sm:pb-5 pl-[calc(1.25rem+var(--safe-left))] pr-[calc(1.25rem+var(--safe-right))] sm:px-5">
          <div id="settings-section-appearance" className="space-y-2 scroll-mt-4">
            <div>
              <div className="font-medium">Appearance</div>
              <div className="text-xs text-[var(--ink-muted)]">
                Match system appearance or choose Paper/Ink
              </div>
            </div>
            <div
              role="group"
              aria-label="Appearance"
              className="bg-[var(--surface-muted)] p-1 rounded-xl grid grid-cols-3 gap-1"
            >
              {(
                [
                  { value: 'system', label: 'System' },
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdateSettings({ theme: opt.value })}
                  aria-pressed={settings.theme === opt.value}
                  className={`min-h-[44px] rounded-lg text-xs transition-colors ${
                    settings.theme === opt.value
                      ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] shadow-[var(--shadow-subtle)] font-semibold'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                New Cards / Day (1–50)
              </span>
              <input
                type="number"
                min={1}
                max={50}
                inputMode="numeric"
                enterKeyHint="done"
                value={draftNewPerDay}
                onChange={(e) => setDraftNewPerDay(e.target.value)}
                onBlur={commitNewPerDay}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Max Reviews / Day (10–250)
              </span>
              <input
                type="number"
                min={10}
                max={250}
                inputMode="numeric"
                enterKeyHint="done"
                value={draftMaxReviews}
                onChange={(e) => setDraftMaxReviews(e.target.value)}
                onBlur={commitMaxReviews}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
              />
            </label>
          </div>

          <div id="settings-section-audio" className="grid grid-cols-2 gap-3 scroll-mt-4">
            <label className="space-y-1">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Target Retention ({Math.round(settings.desiredRetention * 100)}%)
              </span>
              <input
                type="range"
                min={0.8}
                max={0.95}
                step={0.01}
                value={settings.desiredRetention}
                onChange={(e) =>
                  onUpdateSettings({ desiredRetention: Number(e.target.value) })
                }
                className="w-full accent-[var(--accent)]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-[var(--ink-muted)]">HVPT Voice Default</span>
              <select
                value={settings.voiceGender}
                onChange={(e) =>
                  onUpdateSettings({ voiceGender: e.target.value as 'female' | 'male' })
                }
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
              >
                <option value="female">Voice A (Female)</option>
                <option value="male">Voice B (Male)</option>
              </select>
            </label>
            <div className="col-span-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTestMandarinVoice}
                className="min-h-[44px] px-3.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-muted)] transition-colors"
              >
                <Volume2 className="w-3.5 h-3.5 shrink-0" />
                Test Mandarin Voice
              </button>
              <span className="text-xs text-[var(--ink-muted)]">
                {mandarinVoiceCount > 0
                  ? `${mandarinVoiceCount} Mandarin voice${mandarinVoiceCount === 1 ? '' : 's'} detected`
                  : 'No Mandarin voices detected'}
              </span>
              {audioTestStatus && (
                <span
                  className={`w-full text-xs font-medium ${
                    audioTestStatus.startsWith('Voice test failed')
                      ? 'text-[var(--seal-text)]'
                      : 'text-[var(--jade-text)]'
                  }`}
                >
                  {audioTestStatus}
                </span>
              )}
            </div>
            <div className="col-span-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                  <HardDrive className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                  <span>Offline Lesson Assets</span>
                </div>
                {offlineCacheStats && (
                  <span className="text-xs font-mono text-[var(--ink-muted)] tabular-nums">
                    {offlineCacheStats.hanziCached} stroke files · {offlineCacheStats.illustrationsCached}{' '}
                    illustrations
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={preppingOffline}
                  onClick={() => void handlePrepareOfflineAssets()}
                  className="min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-50"
                >
                  {preppingOffline ? 'Caching offline assets…' : 'Prepare Offline Cache'}
                </button>
                <span className="text-xs text-[var(--ink-muted)]">
                  Pre-caches Book 5 stroke data &amp; plates for flights or offline study.
                </span>
              </div>
              {offlinePrepNotice && (
                <p className={`text-xs font-medium ${noticeColorClass(offlinePrepNotice.tone)}`}>
                  {offlinePrepNotice.text}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between py-2 border-t border-[var(--border)]">
            <div>
              <div className="font-medium">Tone Color Highlighting</div>
              <div className="text-xs text-[var(--ink-muted)]">
                Color Hanzi by Mandarin tones 1–5
              </div>
            </div>
            <button
              type="button"
              aria-pressed={settings.toneColors}
              onClick={() => onUpdateSettings({ toneColors: !settings.toneColors })}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                settings.toneColors
                  ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                  : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
              }`}
            >
              {settings.toneColors ? 'Enabled' : 'Muted'}
            </button>
          </div>

          <div className="flex items-center justify-between py-2 border-t border-[var(--border)] gap-3">
            <div>
              <div className="font-medium">Dual-coding visual cues</div>
              <div className="text-xs text-[var(--ink-muted)]">
                Show picture / usage cues on review cards (Hanzi masked on fronts)
              </div>
            </div>
            <button
              type="button"
              aria-pressed={settings.reviewShowVisuals}
              onClick={() =>
                onUpdateSettings({ reviewShowVisuals: !settings.reviewShowVisuals })
              }
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                settings.reviewShowVisuals
                  ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                  : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
              }`}
            >
              {settings.reviewShowVisuals ? 'Enabled' : 'Off'}
            </button>
          </div>

          <label className="flex items-center justify-between py-2 border-t border-[var(--border)] gap-3">
            <div>
              <div className="font-medium">Stroke practice default</div>
              <div className="text-xs text-[var(--ink-muted)]">
                Off, 1-tap scratchpad on the answer, or start in Stroke Recall
              </div>
            </div>
            <select
              value={settings.reviewStrokeDefault}
              onChange={(e) =>
                onUpdateSettings({
                  reviewStrokeDefault: e.target
                    .value as AppSettings['reviewStrokeDefault'],
                })
              }
              aria-label="Default stroke practice in review"
              className="min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs shrink-0"
            >
              <option value="off">Off</option>
              <option value="scratchpad">Scratchpad</option>
              <option value="recall">Stroke Recall mode</option>
            </select>
          </label>

          <div className="pt-2 border-t border-[var(--border)] space-y-2.5">
            <div className="font-medium">
              Optional Tier-2 AI <span lang="zh-Hans">造句</span> Coach
            </div>
            <p className="text-xs text-[var(--ink-muted)]">
              Leave blank to use only the free offline L2 Rule Linter. Stored locally in your browser.
            </p>
            <div className="space-y-1">
              <label
                htmlFor="settings-ai-endpoint"
                className="block text-xs font-medium text-[var(--ink-muted)]"
              >
                AI Endpoint
              </label>
              <input
                id="settings-ai-endpoint"
                type="url"
                inputMode="url"
                enterKeyHint="done"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="https://api.openai.com/v1"
                value={draftAiEndpoint}
                onChange={(e) => setDraftAiEndpoint(e.target.value)}
                onBlur={() => {
                  const trimmed = draftAiEndpoint.trim();
                  if (trimmed !== (settings.aiEndpoint ?? '')) {
                    onUpdateSettings({ aiEndpoint: trimmed });
                  }
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label
                  htmlFor="settings-ai-api-key"
                  className="block text-xs font-medium text-[var(--ink-muted)]"
                >
                  AI API Key
                </label>
                <input
                  id="settings-ai-api-key"
                  type="password"
                  autoComplete="off"
                  enterKeyHint="done"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="sk-…"
                  value={draftAiApiKey}
                  onChange={(e) => setDraftAiApiKey(e.target.value)}
                  onBlur={() => {
                    if (draftAiApiKey !== (settings.aiApiKey ?? '')) {
                      onUpdateSettings({ aiApiKey: draftAiApiKey });
                    }
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="settings-ai-model"
                  className="block text-xs font-medium text-[var(--ink-muted)]"
                >
                  AI Model
                </label>
                <input
                  id="settings-ai-model"
                  type="text"
                  inputMode="text"
                  enterKeyHint="done"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="gpt-4o-mini"
                  value={draftAiModel}
                  onChange={(e) => setDraftAiModel(e.target.value)}
                  onBlur={() => {
                    const nextModel = draftAiModel.trim() || 'gpt-4o-mini';
                    setDraftAiModel(nextModel);
                    if (nextModel !== (settings.aiModel ?? 'gpt-4o-mini')) {
                      onUpdateSettings({ aiModel: nextModel });
                    }
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between py-2 border-t border-[var(--border)] gap-3">
            <div>
              <div className="font-medium">Two-way FSRS quiz bridge</div>
              <div className="text-xs text-[var(--ink-muted)]">
                Update linked cards from quiz answers (correct → Good, missed → Again)
              </div>
            </div>
            <button
              type="button"
              aria-pressed={settings.fsrsQuizBridge}
              onClick={() => onUpdateSettings({ fsrsQuizBridge: !settings.fsrsQuizBridge })}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                settings.fsrsQuizBridge
                  ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                  : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
              }`}
            >
              {settings.fsrsQuizBridge ? 'Enabled' : 'Off'}
            </button>
          </div>

          <div className="flex items-center justify-between py-2 border-t border-[var(--border)] gap-3">
            <div>
              <div className="font-medium">Save shadowing clips locally</div>
              <div className="text-xs text-[var(--ink-muted)]">
                Store recordings in IndexedDB so they survive reloads. Off = session only.
              </div>
            </div>
            <button
              type="button"
              aria-pressed={settings.saveShadowingClips}
              onClick={() =>
                onUpdateSettings({ saveShadowingClips: !settings.saveShadowingClips })
              }
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                settings.saveShadowingClips
                  ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                  : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
              }`}
            >
              {settings.saveShadowingClips ? 'Saving' : 'Session only'}
            </button>
          </div>
          <button
            type="button"
            onClick={() => void handleRequestClearClips()}
            className="min-h-[44px] inline-flex items-center text-xs text-[var(--seal-text)] underline text-left"
          >
            Delete all saved shadowing recordings
          </button>

          <div
            id="settings-section-sync"
            className="pt-2 border-t border-[var(--border)] space-y-2.5 scroll-mt-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-medium flex items-center gap-1.5">
                {cloudEmail ? (
                  <Cloud className="w-4 h-4 text-[var(--jade-text)]" />
                ) : (
                  <CloudOff className="w-4 h-4 text-[var(--ink-muted)]" />
                )}
                <span>Cloud Sync (Supabase)</span>
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                  storagePersisted
                    ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                    : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                {storagePersisted ? 'Storage Persisted' : 'Browser-Managed'}
              </span>
            </div>

            {!supabaseEnabled ? (
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 text-xs text-[var(--ink-muted)] space-y-1">
                <div className="font-semibold text-[var(--ink)]">Guest Local-Only Mode</div>
                <p>
                  Studying offline in local IndexedDB. To sync FSRS cards, quizzes &amp; 造句
                  across laptop + phone, add <code className="font-mono">VITE_SUPABASE_URL</code>{' '}
                  and <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in Vercel (see{' '}
                  <code className="font-mono">docs/VERCEL_SUPABASE_SETUP.md</code>).
                </p>
              </div>
            ) : cloudEmail ? (
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 text-xs space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-[var(--jade-text)] break-words [overflow-wrap:anywhere]">
                      Signed in as {cloudEmail}
                    </div>
                    <div className="text-[var(--ink-muted)] mt-0.5">
                      {syncPres.label}
                      {cloudLastSynced
                        ? ` · Last synced ${new Date(cloudLastSynced).toLocaleTimeString()}`
                        : ''}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={cloudSyncing}
                    onClick={() => onCloudSyncNow?.()}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--ink)] text-[var(--bg)] font-semibold disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${cloudSyncing ? 'animate-spin' : ''}`} />
                    {cloudSyncing ? 'Syncing...' : 'Sync Now'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onCloudSignOut?.()}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] font-semibold"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
                {cloudError && (
                  <p role="alert" className="text-[var(--seal-text)] font-medium">
                    {cloudError}
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 text-xs space-y-2.5">
                <p className="text-[var(--ink-muted)]">
                  Sign in optionally to merge FSRS cards, quiz scores, and 造句 notes across your
                  phone and computer (per-record LWW + append-only logs).
                </p>
                <form onSubmit={handleMagicLink} className="flex gap-2">
                  <label htmlFor="settings-magic-link-email" className="sr-only">
                    Magic Link Email
                  </label>
                  <input
                    id="settings-magic-link-email"
                    type="email"
                    required
                    inputMode="email"
                    enterKeyHint="send"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="you@example.com"
                    autoComplete="email"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)]"
                  />
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="min-h-[44px] px-3 py-2 rounded-lg bg-[var(--seal-fill)] text-white font-semibold shrink-0 disabled:opacity-50"
                  >
                    Magic Link
                  </button>
                </form>
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => void handleGoogleLogin()}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] font-semibold disabled:opacity-50"
                >
                  Continue with Google
                </button>
                {authNotice && (
                  <p
                    role={authNotice.tone === 'error' ? 'alert' : 'status'}
                    className={`font-medium ${noticeColorClass(authNotice.tone)}`}
                  >
                    {authNotice.text}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-[var(--border)] space-y-2.5">
            <div className="font-medium">Data Backup &amp; Restore</div>
            <label className="min-h-[44px] flex items-center gap-2.5 py-1.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 shrink-0"
                checked={encryptBackups}
                onChange={(e) => setEncryptBackups(e.target.checked)}
              />
              <span>Encrypt backups with the passphrase below (AES-256-GCM)</span>
            </label>
            <div className="space-y-1">
              <label
                htmlFor="settings-backup-passphrase"
                className="block text-xs font-medium text-[var(--ink-muted)]"
              >
                Backup Passphrase
              </label>
              <input
                id="settings-backup-passphrase"
                type="password"
                enterKeyHint="done"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Needed for encrypted export and import"
                autoComplete="new-password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleExport}
                className="flex-1 min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                {encryptBackups ? 'Export encrypted' : 'Export JSON'}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-semibold"
              >
                <Upload className="w-3.5 h-3.5" />
                Import JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json,.enc"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
            {canUndoRestore && (
              <button
                type="button"
                onClick={() => void handleUndoRestore()}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--amber)] bg-[var(--amber-soft)] text-xs font-semibold text-[var(--amber-text)]"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo Last Backup Restore
              </button>
            )}
            {backupNotice && (
              <p
                role={backupNotice.tone === 'error' ? 'alert' : 'status'}
                className={`text-xs font-medium ${noticeColorClass(backupNotice.tone)}`}
              >
                {backupNotice.text}
              </p>
            )}
            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
              Encrypted files use PBKDF2-SHA256 (150,000 iterations) + AES-256-GCM. Shadowing
              audio blobs are not included in JSON backups. Backup schema v2 validates all tables
              before writing and keeps a pre-restore snapshot so you can roll back. Secrets (AI key,
              WebDAV password) are removed from exports and are never imported from a file.
            </p>
          </div>

          <details className="pt-2 border-t border-[var(--border)] space-y-2.5">
            <summary className="min-h-[44px] flex items-center cursor-pointer font-medium text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] select-none">
              Advanced: Manual WebDAV File Sync
            </summary>
            <p className="text-xs text-[var(--ink-muted)] pt-2">
              Point to one existing backup file on your own WebDAV server (Nextcloud, ownCloud,
              etc.). Upload overwrites that file; download previews and confirms before replacing
              local data. The server must allow browser CORS requests. Credentials stay in this
              browser&apos;s IndexedDB, are excluded from backups, and are not encrypted at rest.
            </p>
            <div className="space-y-1">
              <label
                htmlFor="settings-webdav-url"
                className="block text-xs font-medium text-[var(--ink-muted)]"
              >
                WebDAV URL
              </label>
              <input
                id="settings-webdav-url"
                type="url"
                inputMode="url"
                enterKeyHint="done"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="https://cloud.example.com/.../zhongwen5-backup.json"
                value={draftSyncEndpoint}
                onChange={(e) => setDraftSyncEndpoint(e.target.value)}
                onBlur={() => {
                  const trimmed = draftSyncEndpoint.trim();
                  if (trimmed !== (settings.syncEndpoint ?? '')) {
                    onUpdateSettings({ syncEndpoint: trimmed });
                  }
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label
                  htmlFor="settings-webdav-username"
                  className="block text-xs font-medium text-[var(--ink-muted)]"
                >
                  WebDAV Username
                </label>
                <input
                  id="settings-webdav-username"
                  type="text"
                  inputMode="text"
                  enterKeyHint="next"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="username"
                  autoComplete="username"
                  value={draftSyncUsername}
                  onChange={(e) => setDraftSyncUsername(e.target.value)}
                  onBlur={() => {
                    if (draftSyncUsername !== (settings.syncUsername ?? '')) {
                      onUpdateSettings({ syncUsername: draftSyncUsername });
                    }
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="settings-webdav-password"
                  className="block text-xs font-medium text-[var(--ink-muted)]"
                >
                  WebDAV Password
                </label>
                <input
                  id="settings-webdav-password"
                  type="password"
                  enterKeyHint="done"
                  placeholder="password"
                  autoComplete="current-password"
                  value={draftSyncPassword}
                  onChange={(e) => setDraftSyncPassword(e.target.value)}
                  onBlur={() => {
                    if (draftSyncPassword !== (settings.syncPassword ?? '')) {
                      onUpdateSettings({ syncPassword: draftSyncPassword });
                    }
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleCloudSync('upload')}
                className="flex-1 min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-semibold disabled:opacity-50"
              >
                Upload backup
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleCloudSync('download')}
                className="flex-1 min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-semibold disabled:opacity-50"
              >
                Download &amp; restore
              </button>
            </div>
            {syncNotice && (
              <p
                role={syncNotice.tone === 'error' ? 'alert' : 'status'}
                className={`text-xs font-medium ${noticeColorClass(syncNotice.tone)}`}
              >
                {syncNotice.text}
              </p>
            )}
          </details>
        </div>
      </Sheet>

      {/* Restore Backup Preview & Confirmation Modal */}
      <ConfirmAction
        open={Boolean(pendingRestore)}
        title={
          pendingRestore?.source === 'webdav'
            ? 'Confirm WebDAV Backup Restore'
            : 'Confirm Backup Restore'
        }
        description="Restoring replaces your current local study tables with the validated backup below. A pre-restore snapshot will be saved automatically so you can roll back if needed."
        confirmLabel="Replace Local Data & Restore"
        cancelLabel="Cancel"
        tone="danger"
        busy={restoring}
        onCancel={() => setPendingRestore(null)}
        onConfirm={() => void handleConfirmRestore()}
        details={
          pendingRestore ? (
            <>
              <div className="font-semibold text-[var(--ink)]">
                Backup Summary (Schema v{pendingRestore.summary.schemaVersion})
              </div>
              <div className="text-[var(--ink-muted)]">
                Exported: {new Date(pendingRestore.summary.exportedAt).toLocaleString()}
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1 font-mono text-[var(--ink)]">
                <span>Study records: {pendingRestore.summary.studyRecords}</span>
                <span>Prereq statuses: {pendingRestore.summary.prereqStatus}</span>
                <span>Review logs: {pendingRestore.summary.reviewLogs}</span>
                <span>造句 entries: {pendingRestore.summary.zaojuEntries}</span>
                <span>Quiz attempts: {pendingRestore.summary.quizAttempts}</span>
                <span>Item flags: {pendingRestore.summary.itemFlags}</span>
              </div>
              {pendingRestore.summary.warnings.length > 0 && (
                <div className="pt-1 text-[var(--amber-text)]">
                  {pendingRestore.summary.warnings.slice(0, 3).join(' ')}
                </div>
              )}
            </>
          ) : null
        }
      />

      {/* Delete Saved Shadowing Clips Confirmation Modal (F-35) */}
      <ConfirmAction
        open={clearClipsConfirm.open}
        title="Delete All Saved Shadowing Recordings?"
        description="This permanently removes your recorded shadowing audio clips from this browser's IndexedDB. Shadowing audio blobs are NOT included in JSON backups or cloud sync and cannot be recovered once deleted."
        confirmLabel={`Delete ${clearClipsConfirm.count} Recording${clearClipsConfirm.count === 1 ? '' : 's'}`}
        cancelLabel="Keep Recordings"
        tone="danger"
        busy={clearingClips}
        onCancel={() => setClearClipsConfirm({ open: false, count: 0 })}
        onConfirm={() => void handleConfirmClearClips()}
        details={
          <div className="text-[var(--ink)]">
            <strong>{clearClipsConfirm.count}</strong> saved audio{' '}
            {clearClipsConfirm.count === 1 ? 'recording' : 'recordings'} will be permanently
            erased.
          </div>
        }
      />
    </div>
  );
}
