import { Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ALL_LESSONS } from '../data/curriculum.ts';
import { LESSON_ILLUSTRATIONS } from '../data/lessonIllustrations.ts';
import {
  AUDIO_ERROR_EVENT,
  getMandarinVoiceCount,
  isAppleWebKit,
  playMandarinAudio,
  unlockMobileAudio,
  type AudioErrorDetail,
} from '../lib/audio.ts';
import type { AccountProfile } from '../lib/accountProfile.ts';
import { decryptBackupText, encryptBackupText, isEncryptedBackup } from '../lib/backupCrypto.ts';
import type { BackupSummary } from '../lib/backupValidation.ts';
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
import { type AppTab } from '../lib/router.ts';
import type { StudyDataSummary } from '../lib/studyDataSummary.ts';
import {
  isSupabaseConfigured,
  signInWithGoogle,
  signInWithMagicLink,
} from '../lib/supabaseSync.ts';
import type { SyncStatus } from '../lib/syncCoordinator.ts';
import { useVisualViewport } from '../lib/useVisualViewport.ts';
import type { BookId } from '../types/curriculum.ts';
import type { AccountBusyAction } from './account/index.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { MobileHeader } from './shell/MobileHeader.tsx';
import { MobileTabBar } from './shell/MobileTabBar.tsx';
import { MoreSheet, type MoreNavOpts } from './shell/MoreSheet.tsx';
import {
  getSyncPresentation,
  MORE_MOBILE_TABS,
  STUDIO_NAV_ITEMS,
} from './shell/navConfig.ts';
import { SettingsPanel, type SettingsFeedbackNotice } from './shell/SettingsPanel.tsx';
import { StudioSidebar } from './shell/StudioSidebar.tsx';
import { InlineNotice } from './ui/InlineNotice.tsx';

export type NavTab = AppTab;

interface PendingRestoreState {
  source: 'file' | 'webdav';
  rawJson: string;
  summary: BackupSummary;
}

interface LayoutProps {
  activeTab: NavTab;
  activeBookId: BookId;
  activeLessonId?: string;
  showActiveBookBadge?: boolean;
  onOpenBookChooser: () => void;
  onSelectTab: (tab: NavTab) => void;
  onNavigate?: (
    tab: NavTab,
    opts?: {
      lessonId?: string;
      workshopTab?: 'grammar' | 'zaoju' | 'speaking' | 'reviews';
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
  /** Normalized account profile for the Account & Study Data UI (optional). */
  accountProfile?: AccountProfile | null;
  /** Local study-data summary rendered beside the account card (optional). */
  studyDataSummary?: StudyDataSummary | null;
  /** Number of local changes waiting to sync (optional). */
  syncDirtyCount?: number;
  /** True while any account action (sign-in, link, unlink, sync, sign-out) is in flight. */
  accountBusy?: boolean;
  /** Identifies the in-flight account action so only its control shows a spinner. */
  accountBusyAction?: AccountBusyAction | null;
  /** Account-level error message (optional). */
  accountError?: string | null;
  /** Calm informational account notice (optional). */
  accountNotice?: string | null;
  /** Address a Magic Link was just sent to, when known (optional). */
  magicLinkSentTo?: string | null;
  /** Starts Google sign-in (optional; falls back to the built-in handler). */
  onGoogleSignIn?: () => void;
  /** Sends a Magic Link to the provided email (optional; falls back to the built-in handler). */
  onMagicLinkSignIn?: (email: string) => void;
  /** Starts linking a Google identity to the signed-in account (optional). */
  onLinkGoogle?: () => void;
  /** Unlinks Google from the signed-in account (optional). */
  onUnlinkGoogle?: () => Promise<void> | void;
  /** Increment to open Settings at "Account & Study Data" (optional). */
  openAccountRequestKey?: number;
  /** Hide the mobile bottom navigation (e.g. immersive study screens). */
  hideMobileNav?: boolean;
  /** Distraction-free exam/focus mode: hides desktop sidebar, mobile header & bottom nav. */
  immersiveMode?: boolean;
  children: ReactNode;
}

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

export function Layout({
  activeTab,
  activeBookId,
  activeLessonId,
  showActiveBookBadge,
  onOpenBookChooser,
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
  accountProfile = null,
  studyDataSummary = null,
  syncDirtyCount = 0,
  accountBusy,
  accountBusyAction = null,
  accountError = null,
  accountNotice = null,
  magicLinkSentTo = null,
  onGoogleSignIn,
  onMagicLinkSignIn,
  onLinkGoogle,
  onUnlinkGoogle,
  openAccountRequestKey = 0,
  hideMobileNav = false,
  immersiveMode = false,
  children,
}: LayoutProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [settingsFocusSection, setSettingsFocusSection] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<SettingsFeedbackNotice | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [encryptBackups, setEncryptBackups] = useState(false);
  const [syncNotice, setSyncNotice] = useState<SettingsFeedbackNotice | null>(null);
  const [audioError, setAudioError] = useState<AudioErrorDetail | null>(null);
  const [mandarinVoiceCount, setMandarinVoiceCount] = useState<number>(() =>
    getMandarinVoiceCount()
  );
  const [audioTestStatus, setAudioTestStatus] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authNotice, setAuthNotice] = useState<SettingsFeedbackNotice | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // Buffered settings drafts so typing/backspacing never thrashes IndexedDB
  const [draftNewPerDay, setDraftNewPerDay] = useState(String(settings.newPerDay));
  const [draftMaxReviews, setDraftMaxReviews] = useState(String(settings.maxReviewsPerDay));
  const [draftAiEndpoint, setDraftAiEndpoint] = useState(settings.aiEndpoint ?? '');
  const [draftAiApiKey, setDraftAiApiKey] = useState(settings.aiApiKey ?? '');
  const [draftAiModel, setDraftAiModel] = useState(settings.aiModel ?? 'gpt-4o-mini');
  const [draftSyncEndpoint, setDraftSyncEndpoint] = useState(settings.syncEndpoint ?? '');
  const [draftSyncUsername, setDraftSyncUsername] = useState(settings.syncUsername ?? '');
  const [draftSyncPassword, setDraftSyncPassword] = useState(settings.syncPassword ?? '');

  // Confirmation modals
  const [pendingRestore, setPendingRestore] = useState<PendingRestoreState | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [canUndoRestore, setCanUndoRestore] = useState(() => hasPreRestoreSnapshot());
  const [clearClipsConfirm, setClearClipsConfirm] = useState<{ open: boolean; count: number }>({
    open: false,
    count: 0,
  });
  const [clearingClips, setClearingClips] = useState(false);

  // Offline cache stats
  const [offlineCacheStats, setOfflineCacheStats] = useState<{
    hanziCached: number;
    illustrationsCached: number;
  } | null>(null);
  const [preppingOffline, setPreppingOffline] = useState(false);
  const [offlinePrepNotice, setOfflinePrepNotice] = useState<SettingsFeedbackNotice | null>(null);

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
  const lastOpenAccountRequestRef = useRef(0);

  const supabaseEnabled = isSupabaseConfigured();
  const isMoreActive = MORE_MOBILE_TABS.includes(activeTab) || moreOpen;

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

  // Publish live software-keyboard inset (--kb-inset / data-kb-open)
  useVisualViewport();

  // Publish immersive mode so `immersive:` rules and geometry tokens update cleanly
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

  // Auto-adapt sidebar between 68px icon rail (768–1099px) and 256px expanded (>=1100px)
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

  // Publish collapsed sidebar state so --sidebar-w and --main-left-offset stay exact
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

  // Auto-close mobile More sheet when resizing into desktop shell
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

  // Desktop keyboard shortcuts: Cmd/Ctrl+1..7, Cmd/Ctrl+,, Cmd/Ctrl+\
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
        const item = STUDIO_NAV_ITEMS[Number(e.key) - 1];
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

  // Measure live mobile header height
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

  // Measure live mobile bottom nav height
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

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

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

  const handleMoreLinkClick =
    (tab: NavTab, opts?: MoreNavOpts) => (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      navigateMore(tab, opts);
    };

  const openSettingsAt = (sectionId?: string) => {
    setMoreOpen(false);
    setSettingsFocusSection(sectionId ?? null);
    setSettingsOpen(true);
  };

  const openAccountSection = () => openSettingsAt('settings-section-sync');

  useEffect(() => {
    const onOpenSyncSettings = () => openSettingsAt('settings-section-sync');
    window.addEventListener('zhongwen5-open-sync-settings', onOpenSyncSettings);
    return () => window.removeEventListener('zhongwen5-open-sync-settings', onOpenSyncSettings);
  }, []);

  // Open Settings → Account & Study Data when the parent bumps `openAccountRequestKey`.
  useEffect(() => {
    if (openAccountRequestKey > 0 && openAccountRequestKey !== lastOpenAccountRequestRef.current) {
      lastOpenAccountRequestRef.current = openAccountRequestKey;
      openSettingsAt('settings-section-sync');
    }
  }, [openAccountRequestKey]);

  const syncPres = getSyncPresentation(
    syncStatus,
    cloudSyncing,
    cloudEmail,
    cloudLastSynced,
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

  const sendMagicLink = async (rawEmail: string) => {
    const email = rawEmail.trim();
    if (!email) {
      setAuthNotice({
        tone: 'error',
        text: 'Enter your email address to receive a sign-in link.',
      });
      return;
    }
    setAuthEmail(email);
    setAuthLoading(true);
    setAuthNotice(null);
    try {
      await signInWithMagicLink(email);
      setAuthNotice({
        tone: 'success',
        text: 'Magic link sent. Check your email and open the link on this device.',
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

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = e.target as { value?: unknown } | null;
    const fromEvent = typeof target?.value === 'string' ? target.value : '';
    await sendMagicLink(fromEvent || authEmail);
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

  const handleWebdavSync = async (direction: 'upload' | 'download') => {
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
          isAppleWebKit() || count === 0
            ? 'Voice OK · Neural Mandarin audio active'
            : `Voice OK · ${count} Mandarin voice${count === 1 ? '' : 's'} detected`
        ),
      onError: (code, message) => setAudioTestStatus(`Voice test failed (${code}): ${message}`),
    });
  };

  return (
    <div
      data-studio-shell="true"
      className="app-shell flex flex-col shell-desktop:flex-row bg-[var(--bg)] text-[var(--ink)]"
    >
      <a href="#studio-main" className="skip-to-content">
        Skip to content
      </a>

      {!immersiveMode && (
        <StudioSidebar
          activeTab={activeTab}
          activeBookId={activeBookId}
          activeLessonId={activeLessonId}
          showActiveBookBadge={showActiveBookBadge}
          scriptMode={settings.scriptMode}
          dueCount={dueCount}
          collapsed={sidebarCollapsed}
          syncPres={syncPres}
          syncDetailText={syncDetailText}
          onToggleCollapsed={toggleSidebar}
          onOpenBookChooser={onOpenBookChooser}
          onNavClick={handleNavClick}
          onOpenSettings={openSettingsAt}
          accountProfile={accountProfile}
          onOpenAccount={openAccountSection}
        />
      )}

      {!immersiveMode && (
        <MobileHeader
          headerRef={mobileHeaderRef}
          activeTab={activeTab}
          activeBookId={activeBookId}
          showActiveBookBadge={showActiveBookBadge}
          scriptMode={settings.scriptMode}
          onOpenBookChooser={onOpenBookChooser}
          onOpenSettings={() => openSettingsAt()}
          accountProfile={accountProfile}
          onOpenAccount={openAccountSection}
        />
      )}

      {/* Main Content Workspace */}
      <main
        id="studio-main"
        tabIndex={-1}
        className={`flex-1 min-w-0 outline-none pr-[var(--safe-right)] kb-open:pb-[calc(var(--kb-inset)+1.5rem)] ${
          immersiveMode
            ? 'pt-[var(--safe-top)] pl-[var(--safe-left)]'
            : 'pl-[var(--safe-left)] shell-desktop:pl-0 shell-desktop:pt-[var(--safe-top)]'
        } ${
          hideMobileNav || immersiveMode
            ? 'pb-[calc(1.25rem+var(--study-dock-h,0px)+var(--safe-bottom))]'
            : 'pb-[calc(var(--mobile-nav-h)+var(--study-dock-h,0px)+1rem)] shell-desktop:pb-[calc(2.5rem+var(--study-dock-h,0px)+var(--safe-bottom))]'
        }`}
      >
        <div
          className={
            immersiveMode
              ? 'max-w-[var(--focus-max)] mx-auto px-[var(--page-gutter)] py-4 sm:py-6'
              : 'max-w-[var(--content-max)] mx-auto px-[var(--page-gutter)] py-4 sm:py-6 lg:py-8'
          }
        >
          {quarantinedCount > 0 && !immersiveMode && (
            <InlineNotice
              tone="warning"
              className="mb-5"
              action={
                <button
                  type="button"
                  onClick={() => openSettingsAt('settings-section-sync')}
                  className="min-h-[44px] px-2 text-xs font-semibold text-[var(--amber-text)] underline underline-offset-2 cursor-pointer"
                >
                  View details
                </button>
              }
            >
              {quarantinedCount} legacy study record{quarantinedCount === 1 ? '' : 's'} with
              unrecognized IDs {quarantinedCount === 1 ? 'was' : 'were'} moved outside your active
              FSRS queue and preserved in backups.
            </InlineNotice>
          )}
          {children}
        </div>
      </main>

      {/* Audio error notice stacked above active study dock & bottom navigation */}
      {audioError && (
        <div className="fixed kb-open:hidden immersive:hidden bottom-[calc(var(--bottom-clearance)+var(--study-dock-h,0px)+var(--floating-accessory-h,0px)+var(--dock-gap))] left-[calc(var(--main-left-offset)+var(--page-gutter))] right-[calc(var(--safe-right)+var(--page-gutter))] z-[var(--z-notice)] pointer-events-none flex justify-center">
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto w-full max-w-md rounded-[16px] border border-[var(--danger-fill)] bg-[var(--surface-raised)] shadow-[var(--shadow-popover)] toast-enter px-4 py-3.5 flex flex-col gap-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <p className="text-[0.8125rem] font-medium text-[var(--ink)] leading-snug">
                  {audioError.message}
                </p>
                <p className="text-xs text-[var(--ink-muted)] leading-snug">
                  Check your device mute switch or run a voice test.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAudioError(null)}
                aria-label="Dismiss audio error"
                className="min-w-[44px] min-h-[44px] shrink-0 -mr-2 -mt-2 inline-flex items-center justify-center rounded-[10px] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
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
                className="min-h-[44px] px-3.5 py-2 rounded-[10px] bg-[var(--accent-fill)] text-[var(--ink-on-fill)] hover:bg-[var(--accent-hover)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                Test Voice
              </button>
              <button
                type="button"
                onClick={() => setAudioError(null)}
                className="min-h-[44px] px-3.5 py-2 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {!(hideMobileNav || immersiveMode) && (
        <MobileTabBar
          navRef={mobileNavRef}
          activeTab={activeTab}
          activeBookId={activeBookId}
          activeLessonId={activeLessonId}
          dueCount={dueCount}
          moreOpen={moreOpen}
          isMoreActive={isMoreActive}
          onNavClick={handleNavClick}
          onCloseMore={() => setMoreOpen(false)}
          onToggleMore={() => setMoreOpen((v) => !v)}
        />
      )}

      <MoreSheet
        open={moreOpen && !hideMobileNav && !immersiveMode}
        onClose={() => setMoreOpen(false)}
        activeTab={activeTab}
        activeBookId={activeBookId}
        activeLessonId={activeLessonId}
        scriptMode={settings.scriptMode}
        settings={settings}
        isDark={isDark}
        cloudEmail={cloudEmail}
        storagePersisted={storagePersisted}
        syncPres={syncPres}
        onOpenBookChooser={onOpenBookChooser}
        onLinkClick={handleMoreLinkClick}
        onOpenSettingsAt={openSettingsAt}
        accountProfile={accountProfile}
        onOpenAccount={openAccountSection}
      />

      <SettingsPanel
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false);
          setBackupNotice(null);
        }}
        focusSectionId={settingsFocusSection}
        settings={settings}
        onUpdateSettings={onUpdateSettings}
        draftNewPerDay={draftNewPerDay}
        setDraftNewPerDay={setDraftNewPerDay}
        commitNewPerDay={commitNewPerDay}
        draftMaxReviews={draftMaxReviews}
        setDraftMaxReviews={setDraftMaxReviews}
        commitMaxReviews={commitMaxReviews}
        draftAiEndpoint={draftAiEndpoint}
        setDraftAiEndpoint={setDraftAiEndpoint}
        draftAiApiKey={draftAiApiKey}
        setDraftAiApiKey={setDraftAiApiKey}
        draftAiModel={draftAiModel}
        setDraftAiModel={setDraftAiModel}
        draftSyncEndpoint={draftSyncEndpoint}
        setDraftSyncEndpoint={setDraftSyncEndpoint}
        draftSyncUsername={draftSyncUsername}
        setDraftSyncUsername={setDraftSyncUsername}
        draftSyncPassword={draftSyncPassword}
        setDraftSyncPassword={setDraftSyncPassword}
        mandarinVoiceCount={mandarinVoiceCount}
        audioTestStatus={audioTestStatus}
        onTestMandarinVoice={handleTestMandarinVoice}
        offlineCacheStats={offlineCacheStats}
        preppingOffline={preppingOffline}
        offlinePrepNotice={offlinePrepNotice}
        onPrepareOfflineAssets={() => void handlePrepareOfflineAssets()}
        supabaseEnabled={supabaseEnabled}
        storagePersisted={storagePersisted}
        cloudEmail={cloudEmail}
        cloudLastSynced={cloudLastSynced}
        cloudSyncing={cloudSyncing}
        cloudError={cloudError}
        syncPres={syncPres}
        onCloudSyncNow={onCloudSyncNow}
        onCloudSignOut={onCloudSignOut}
        authEmail={authEmail}
        setAuthEmail={setAuthEmail}
        authLoading={authLoading}
        authNotice={authNotice}
        onMagicLink={handleMagicLink}
        onGoogleLogin={() => void handleGoogleLogin()}
        accountProfile={accountProfile}
        studyDataSummary={studyDataSummary}
        syncDirtyCount={syncDirtyCount}
        syncStatus={syncStatus}
        accountBusy={accountBusy}
        accountBusyAction={accountBusyAction}
        accountError={accountError}
        accountNotice={accountNotice}
        magicLinkSentTo={magicLinkSentTo}
        onSignInGoogle={onGoogleSignIn ?? (() => void handleGoogleLogin())}
        onSignInMagicLink={onMagicLinkSignIn ?? ((email) => void sendMagicLink(email))}
        onLinkGoogle={onLinkGoogle}
        onUnlinkGoogle={onUnlinkGoogle}
        encryptBackups={encryptBackups}
        setEncryptBackups={setEncryptBackups}
        passphrase={passphrase}
        setPassphrase={setPassphrase}
        onExport={() => void handleExport()}
        onImportFile={(e) => void handleImportFile(e)}
        fileInputRef={fileInputRef}
        canUndoRestore={canUndoRestore}
        onUndoRestore={() => void handleUndoRestore()}
        backupNotice={backupNotice}
        syncing={syncing}
        syncNotice={syncNotice}
        onWebdavSync={(dir) => void handleWebdavSync(dir)}
        onRequestClearClips={() => void handleRequestClearClips()}
        quarantinedCount={quarantinedCount}
      />

      {/* Restore Backup Preview & Confirmation */}
      <ConfirmAction
        open={Boolean(pendingRestore)}
        title={
          pendingRestore?.source === 'webdav'
            ? 'Confirm WebDAV backup restore'
            : 'Confirm backup restore'
        }
        description="Restoring replaces your current local study tables with the validated backup below. A pre-restore snapshot is saved automatically so you can roll back if needed."
        confirmLabel="Replace local data & restore"
        cancelLabel="Cancel"
        tone="danger"
        busy={restoring}
        onDismiss={() => setPendingRestore(null)}
        onConfirm={() => void handleConfirmRestore()}
        details={
          pendingRestore ? (
            <>
              <div className="font-semibold text-[var(--ink)]">
                Backup summary (Schema v{pendingRestore.summary.schemaVersion})
              </div>
              <div className="text-[var(--ink-muted)]">
                Exported: {new Date(pendingRestore.summary.exportedAt).toLocaleString()}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 pt-1 font-mono tabular-nums text-[var(--ink)]">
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

      {/* Delete Saved Shadowing Clips Confirmation */}
      <ConfirmAction
        open={clearClipsConfirm.open}
        title="Delete all saved shadowing recordings?"
        description="This permanently removes your recorded shadowing audio clips from this browser's IndexedDB. Audio blobs are excluded from JSON backups and cloud sync."
        confirmLabel={`Delete ${clearClipsConfirm.count} recording${clearClipsConfirm.count === 1 ? '' : 's'}`}
        cancelLabel="Keep recordings"
        tone="danger"
        busy={clearingClips}
        onDismiss={() => setClearClipsConfirm({ open: false, count: 0 })}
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
