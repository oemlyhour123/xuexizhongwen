import {
  BookMarked,
  BookOpen,
  ChevronRight,
  Cloud,
  CloudOff,
  Compass,
  Download,
  Home,
  Layers,
  ListChecks,
  LogOut,
  Moon,
  MoreHorizontal,
  PenTool,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sun,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { decryptBackupText, encryptBackupText, isEncryptedBackup } from '../lib/backupCrypto.ts';
import { downloadBackupFromWebdav, uploadBackupToWebdav } from '../lib/cloudSync.ts';
import {
  clearShadowingClips,
  exportBackupJson,
  importBackupJson,
  type AppSettings,
} from '../lib/db.ts';
import { buildAppPath, type AppTab } from '../lib/router.ts';
import {
  isSupabaseConfigured,
  signInWithGoogle,
  signInWithMagicLink,
} from '../lib/supabaseSync.ts';

export type NavTab = AppTab;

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
  { tab: 'reader', label: 'Read', zh: '课文', icon: BookOpen },
  { tab: 'hanzi', label: 'Write', zh: '生字', icon: Layers },
  { tab: 'quiz', label: 'Quiz', zh: '测验', icon: ListChecks },
];

const MORE_MOBILE_TABS: NavTab[] = ['review', 'workshop', 'diagnostic'];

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
  onCloudSyncNow,
  onCloudSignOut,
  hideMobileNav = false,
  immersiveMode = false,
  children,
}: LayoutProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [settingsFocusSection, setSettingsFocusSection] = useState<string | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [encryptBackups, setEncryptBackups] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authStatus, setAuthStatus] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mobileHeaderRef = useRef<HTMLElement | null>(null);
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  const supabaseEnabled = isSupabaseConfigured();
  const isMoreActive = MORE_MOBILE_TABS.includes(activeTab) || moreOpen;

  // Escape closes the drawer/modal; either one locks background scrolling.
  useEffect(() => {
    if (!moreOpen && !settingsOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
        setSettingsOpen(false);
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [moreOpen, settingsOpen]);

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

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthStatus(null);
    try {
      await signInWithMagicLink(authEmail);
      setAuthStatus('Magic link sent! Check your email and open the link on this device.');
    } catch (err) {
      setAuthStatus(err instanceof Error ? err.message : 'Could not send magic link.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthLoading(true);
    setAuthStatus(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthStatus(err instanceof Error ? err.message : 'Google sign-in failed.');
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
      setBackupMessage(
        encryptBackups ? 'Encrypted backup downloaded.' : 'Backup JSON downloaded.'
      );
    } catch (err) {
      setBackupMessage(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      let text = await file.text();
      if (isEncryptedBackup(text)) {
        text = await decryptBackupText(text, passphrase);
      }
      const res = await importBackupJson(text);
      setBackupMessage(`Restored ${res.restoredRecords} study records.`);
      onBackupRestored();
    } catch (err) {
      setBackupMessage(err instanceof Error ? err.message : 'Invalid backup file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleCloudSync = async (direction: 'upload' | 'download') => {
    if (!settings.syncEndpoint?.trim()) {
      setSyncMessage('Enter a WebDAV file URL first.');
      return;
    }
    setSyncing(true);
    setSyncMessage(null);
    try {
      const config = {
        url: settings.syncEndpoint,
        username: settings.syncUsername,
        password: settings.syncPassword,
      };
      if (direction === 'upload') {
        const json = await exportBackupJson();
        const payload = encryptBackups ? await encryptBackupText(json, passphrase) : json;
        await uploadBackupToWebdav(config, payload);
        setSyncMessage('Backup uploaded to your WebDAV storage.');
      } else {
        let text = await downloadBackupFromWebdav(config);
        if (isEncryptedBackup(text)) {
          text = await decryptBackupText(text, passphrase);
        }
        const res = await importBackupJson(text);
        setSyncMessage(`Restored ${res.restoredRecords} study records from WebDAV.`);
        onBackupRestored();
      }
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  const handleClearClips = async () => {
    try {
      const removed = await clearShadowingClips();
      window.dispatchEvent(new Event('zhongwen5-clips-changed'));
      setBackupMessage(`Deleted ${removed} saved shadowing clip${removed === 1 ? '' : 's'}.`);
    } catch (err) {
      setBackupMessage(err instanceof Error ? err.message : 'Could not delete clips.');
    }
  };

  return (
    <div className="app-shell flex flex-col shell-desktop:flex-row bg-[var(--bg)] text-[var(--ink)]">
      {/* Desktop Sidebar */}
      {!immersiveMode && (
        <aside className="hidden shell-desktop:flex shell-desktop:w-[calc(16rem+var(--safe-left))] shell-desktop:flex-col shell-desktop:sticky shell-desktop:top-0 shell-desktop:h-[100dvh] shell-desktop:pl-[var(--safe-left)] shell-desktop:pt-[var(--safe-top)] shell-desktop:pb-[var(--safe-bottom)] border-r border-[var(--border)] bg-[var(--surface)] shrink-0 overflow-hidden">
        <div className="px-5 py-5 border-b border-[var(--border)] flex items-center gap-3 shrink-0">
          <div className="w-9 h-9 rounded-[4px] bg-[var(--seal-fill)] text-white ring-1 ring-[var(--seal-fill)] ring-offset-2 ring-offset-[var(--surface)] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.4)] flex items-center justify-center font-songti text-xl font-bold leading-none -rotate-2">
            文
          </div>
          <div>
            <div className="font-songti font-bold text-sm tracking-tight">中文·第五册 Studio</div>
            <div className="text-xs text-[var(--ink-muted)]">Book 5 (12 Lessons, FSRS)</div>
          </div>
        </div>

        <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <a
                key={item.id}
                href={navHref(item.id)}
                onClick={handleNavClick(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  active
                    ? 'bg-[var(--seal-soft)] text-[var(--seal-text)] font-semibold before:content-[""] before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-full before:bg-[var(--seal-fill)]'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.zh}</span>
                  <span className="text-xs opacity-80 font-normal">{item.en}</span>
                </span>
                {item.id === 'review' && dueCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[0.6875rem] rounded-full bg-[var(--seal-fill)] text-white font-mono">
                    {dueCount > 99 ? '99+' : dueCount}
                  </span>
                )}
              </a>
            );
          })}
        </nav>

        <div
          className="px-4 py-2 border-t border-[var(--border)] flex items-center gap-2 text-[0.6875rem] text-[var(--ink-muted)] shrink-0"
          title={
            cloudEmail
              ? `${cloudEmail}${cloudLastSynced ? ` · last synced ${new Date(cloudLastSynced).toLocaleString()}` : ''}`
              : storagePersisted
                ? 'Storage persisted on this device'
                : 'Stored locally in IndexedDB'
          }
        >
          <span
            className={`w-[7px] h-[7px] rounded-full shrink-0 ${
              cloudSyncing
                ? 'bg-[var(--amber)]'
                : cloudEmail || storagePersisted
                  ? 'bg-[var(--jade)]'
                  : 'bg-[var(--ink-muted)]/60'
            }`}
            aria-hidden="true"
          />
          <span className="truncate">
            {cloudSyncing ? 'Syncing...' : cloudEmail ? 'Supabase Synced' : 'Local IndexedDB'}
          </span>
        </div>

        <div className="p-3 border-t border-[var(--border)] flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleToggleTheme}
            className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[var(--border)] text-xs font-medium hover:bg-[var(--surface-muted)]"
            aria-label="Toggle color theme"
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{isDark ? 'Paper' : 'Ink'}</span>
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[var(--border)] text-xs font-medium hover:bg-[var(--surface-muted)]"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Settings</span>
          </button>
        </div>
        </aside>
      )}

      {/* Mobile Top Bar */}
      {!immersiveMode && (
        <header
          ref={mobileHeaderRef}
          className="shell-desktop:hidden sticky top-0 z-30 pt-safe pb-2.5 pl-[calc(1rem+var(--safe-left))] pr-[calc(1rem+var(--safe-right))] bg-[var(--surface)]/95 backdrop-blur border-b border-[var(--border)] flex items-center justify-between"
        >
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-[4px] bg-[var(--seal-fill)] text-white ring-1 ring-[var(--seal-fill)] ring-offset-1 ring-offset-[var(--surface)] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.4)] flex items-center justify-center font-songti text-base font-bold leading-none -rotate-2">
            文
          </div>
          <span className="font-songti font-bold text-sm">中文·第五册 Studio</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleTheme}
            className="p-2 rounded-lg border border-[var(--border)] text-[var(--ink-muted)]"
            aria-label="Toggle color theme"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="p-2 rounded-lg border border-[var(--border)] text-[var(--ink-muted)]"
            aria-label="Open settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>
      )}

      {/* Main Content */}
      <main
        className={`flex-1 min-w-0 pr-[var(--safe-right)] ${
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
              ? 'max-w-[760px] mx-auto px-4 sm:px-6 py-4 sm:py-6'
              : 'max-w-[960px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8'
          }
        >
          {children}
        </div>
      </main>

      {/* Mobile Bottom Nav (4 primary tabs + More sheet) */}
      {!(hideMobileNav || immersiveMode) && (
        <nav
          aria-label="Primary mobile navigation"
          className="shell-desktop:hidden fixed bottom-0 inset-x-0 z-30 pb-safe pl-[var(--safe-left)] pr-[var(--safe-right)] bg-[var(--surface)]/85 backdrop-blur-xl border-t border-[var(--border)] grid grid-cols-5"
        >
          {PRIMARY_MOBILE_TABS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.tab;
            return (
              <a
                key={item.tab}
                href={navHref(item.tab)}
                onClick={(e) => {
                  setMoreOpen(false);
                  handleNavClick(item.tab)(e);
                }}
                aria-label={`${item.label} · ${item.zh}`}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 min-h-[49px] text-[0.6875rem] leading-tight ${
                  active ? 'text-[var(--accent-text)] font-semibold' : 'text-[var(--ink-muted)]'
                }`}
              >
                <Icon className="w-5 h-5" />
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
            <MoreHorizontal className="w-5 h-5" />
            <span>More</span>
            {dueCount > 0 && (
              <span
                className="absolute top-1.5 right-4 w-2 h-2 rounded-full bg-[var(--seal-fill)]"
                aria-hidden="true"
              />
            )}
          </button>
        </nav>
      )}

      {/* Native iOS More Bottom Sheet */}
      {moreOpen && !hideMobileNav && !immersiveMode && (
        <div className="shell-desktop:hidden fixed inset-0 z-40 flex items-end">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Close menu"
            onClick={() => setMoreOpen(false)}
            className="absolute inset-0 bg-black/40"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="more-drawer-title"
            className="relative w-full bg-[var(--surface-muted)] border-t border-[var(--border)] rounded-t-3xl max-h-[85dvh] overflow-y-auto pl-[var(--safe-left)] pr-[var(--safe-right)] pb-[calc(1.5rem+var(--safe-bottom))] shadow-[var(--shadow-popover)]"
          >
            <div className="flex justify-center pt-2.5 pb-1" aria-hidden="true">
              <span className="w-9 h-1 rounded-full bg-[var(--ink-muted)]/35" />
            </div>
            <div className="px-4 pb-3 flex items-center justify-between">
              <h2 id="more-drawer-title" className="text-sm font-semibold text-[var(--ink)]">
                More · 更多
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
            <div className="px-4 pb-2 space-y-5">
              {/* Section 1: Study Tools */}
              <div>
                <div className="text-[0.6875rem] font-semibold text-[var(--ink-muted)] px-1.5 mb-1.5">
                  Study Tools
                </div>
                <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] divide-y divide-[var(--border)] overflow-hidden">
                  <a
                    href={buildAppPath({ tab: 'review', bookId: 'b5' })}
                    onClick={handleMoreLinkClick('review')}
                    aria-current={activeTab === 'review' ? 'page' : undefined}
                    className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--surface-muted)]/60"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <RotateCcw
                        className={`w-5 h-5 shrink-0 ${
                          activeTab === 'review' ? 'text-[var(--accent-text)]' : 'text-[var(--ink-muted)]'
                        }`}
                      />
                      <div className="min-w-0">
                        <div
                          className={`text-sm font-medium ${
                            activeTab === 'review' ? 'text-[var(--accent-text)]' : 'text-[var(--ink)]'
                          }`}
                        >
                          FSRS Daily Review
                        </div>
                        <div className="text-xs text-[var(--ink-muted)] truncate">
                          复习 · Spaced repetition queue
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {dueCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-[var(--seal-fill)] text-white text-[0.6875rem] font-mono tabular-nums">
                          {dueCount > 99 ? '99+' : dueCount}
                        </span>
                      )}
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
                          activeTab === 'workshop' ? 'text-[var(--accent-text)]' : 'text-[var(--ink-muted)]'
                        }`}
                      />
                      <div className="min-w-0">
                        <div
                          className={`text-sm font-medium ${
                            activeTab === 'workshop' ? 'text-[var(--accent-text)]' : 'text-[var(--ink)]'
                          }`}
                        >
                          Grammar &amp; 造句 Coach
                        </div>
                        <div className="text-xs text-[var(--ink-muted)] truncate">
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
                <div className="text-[0.6875rem] font-semibold text-[var(--ink-muted)] px-1.5 mb-1.5">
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
                          activeTab === 'diagnostic' ? 'text-[var(--accent-text)]' : 'text-[var(--ink-muted)]'
                        }`}
                      />
                      <div className="min-w-0">
                        <div
                          className={`text-sm font-medium ${
                            activeTab === 'diagnostic' ? 'text-[var(--accent-text)]' : 'text-[var(--ink)]'
                          }`}
                        >
                          Books 1–4 Readiness Bridge
                        </div>
                        <div className="text-xs text-[var(--ink-muted)] truncate">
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
                        <div className="text-sm font-medium text-[var(--ink)]">
                          26 Measure Words
                        </div>
                        <div className="text-xs text-[var(--ink-muted)] truncate">
                          量词表 · Units 1–4 quick reference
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
                          Reviews 1–4 &amp; 总练习
                        </div>
                        <div className="text-xs text-[var(--ink-muted)] truncate">
                          综合练习 · Dictation, cloze &amp; review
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
                <div className="text-[0.6875rem] font-semibold text-[var(--ink-muted)] px-1.5 mb-1.5">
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
                          {cloudSyncing
                            ? 'Syncing...'
                            : cloudEmail
                              ? 'Supabase synced'
                              : 'Local IndexedDB · JSON/AES backup'}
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
                        <div className="text-sm font-medium text-[var(--ink)]">
                          Appearance
                        </div>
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
        </div>
      )}

      {/* Settings & Backup Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Close settings"
            onClick={() => {
              setSettingsOpen(false);
              setBackupMessage(null);
            }}
            className="absolute inset-0 bg-black/50"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
            className="relative w-full sm:max-w-lg bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-2xl shadow-[var(--shadow-popover)] max-h-[90dvh] overflow-y-auto p-5 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div>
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
                  setSettingsOpen(false);
                  setBackupMessage(null);
                }}
                className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)]"
                aria-label="Close settings"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 text-sm">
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
                  <span className="text-xs font-medium text-[var(--ink-muted)]">New Cards / Day</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={settings.newPerDay}
                    onChange={(e) => onUpdateSettings({ newPerDay: Number(e.target.value) || 12 })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-medium text-[var(--ink-muted)]">Max Reviews / Day</span>
                  <input
                    type="number"
                    min={10}
                    max={250}
                    value={settings.maxReviewsPerDay}
                    onChange={(e) =>
                      onUpdateSettings({ maxReviewsPerDay: Number(e.target.value) || 60 })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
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
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                  >
                    <option value="female">Voice A (Female)</option>
                    <option value="male">Voice B (Male)</option>
                  </select>
                </label>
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
                <div className="font-medium">Optional Tier-2 AI 造句 Coach</div>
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
                    placeholder="https://api.openai.com/v1"
                    value={settings.aiEndpoint ?? ''}
                    onChange={(e) => onUpdateSettings({ aiEndpoint: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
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
                      placeholder="sk-…"
                      value={settings.aiApiKey ?? ''}
                      onChange={(e) => onUpdateSettings({ aiApiKey: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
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
                      placeholder="gpt-4o-mini"
                      value={settings.aiModel ?? 'gpt-4o-mini'}
                      onChange={(e) => onUpdateSettings({ aiModel: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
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
                onClick={() => void handleClearClips()}
                className="text-xs text-[var(--seal-text)] underline text-left"
              >
                Delete all saved shadowing recordings
              </button>

              <div id="settings-section-sync" className="pt-2 border-t border-[var(--border)] space-y-2.5 scroll-mt-4">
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
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.6875rem] font-semibold ${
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
                          {cloudLastSynced
                            ? `Last synced: ${new Date(cloudLastSynced).toLocaleTimeString()}`
                            : 'Ready to sync per-record across devices'}
                        </div>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={cloudSyncing}
                        onClick={() => onCloudSyncNow?.()}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--ink)] text-[var(--bg)] font-semibold disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${cloudSyncing ? 'animate-spin' : ''}`} />
                        {cloudSyncing ? 'Syncing...' : 'Sync Now'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onCloudSignOut?.()}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] font-semibold"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Sign Out
                      </button>
                    </div>
                    {cloudError && <p className="text-[var(--seal-text)] font-medium">{cloudError}</p>}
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
                        placeholder="you@example.com"
                        autoComplete="email"
                        value={authEmail}
                        onChange={(e) => setAuthEmail(e.target.value)}
                        className="flex-1 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)]"
                      />
                      <button
                        type="submit"
                        disabled={authLoading}
                        className="px-3 py-2 rounded-lg bg-[var(--seal-fill)] text-white font-semibold shrink-0 disabled:opacity-50"
                      >
                        Magic Link
                      </button>
                    </form>
                    <button
                      type="button"
                      disabled={authLoading}
                      onClick={() => void handleGoogleLogin()}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] font-semibold disabled:opacity-50"
                    >
                      Continue with Google
                    </button>
                    {authStatus && <p className="text-[var(--jade-text)] font-medium">{authStatus}</p>}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-[var(--border)] space-y-2.5">
                <div className="font-medium">Data Backup &amp; Restore</div>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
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
                    placeholder="Needed for encrypted export and import"
                    autoComplete="new-password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleExport}
                    className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {encryptBackups ? 'Export encrypted' : 'Export JSON'}
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-semibold"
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
                {backupMessage && (
                  <p className="text-xs text-[var(--jade-text)] font-medium">{backupMessage}</p>
                )}
                <p className="text-[0.6875rem] text-[var(--ink-muted)] leading-relaxed">
                  Encrypted files use PBKDF2-SHA256 (150,000 iterations) + AES-256-GCM.
                  Shadowing audio blobs are not included in JSON backups. Backup schema v2
                  accepts older v1 files and preserves item flags and quiz outcomes. Secrets (AI
                  key, WebDAV password) are removed from exports and are never imported from a file.
                </p>
              </div>

              <details className="pt-2 border-t border-[var(--border)] space-y-2.5">
                <summary className="cursor-pointer font-medium text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] select-none">
                  Advanced: Manual WebDAV File Sync
                </summary>
                <p className="text-xs text-[var(--ink-muted)] pt-2">
                  Point to one existing backup file on your own WebDAV server (Nextcloud, ownCloud,
                  etc.). Upload overwrites that file; download replaces local data. The server must
                  allow browser CORS requests. Credentials stay in this browser's IndexedDB, are
                  excluded from backups, and are not encrypted at rest. Uploads use the encryption
                  settings above; the passphrase is kept only in memory.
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
                    placeholder="https://cloud.example.com/.../zhongwen5-backup.json"
                    value={settings.syncEndpoint ?? ''}
                    onChange={(e) => onUpdateSettings({ syncEndpoint: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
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
                      placeholder="username"
                      autoComplete="username"
                      value={settings.syncUsername ?? ''}
                      onChange={(e) => onUpdateSettings({ syncUsername: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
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
                      placeholder="password"
                      autoComplete="current-password"
                      value={settings.syncPassword ?? ''}
                      onChange={(e) => onUpdateSettings({ syncPassword: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => void handleCloudSync('upload')}
                    className="flex-1 px-3 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-semibold disabled:opacity-50"
                  >
                    Upload backup
                  </button>
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => void handleCloudSync('download')}
                    className="flex-1 px-3 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-semibold disabled:opacity-50"
                  >
                    Download &amp; restore
                  </button>
                </div>
                {syncMessage && (
                  <p className="text-xs text-[var(--jade-text)] font-medium">{syncMessage}</p>
                )}
              </details>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
