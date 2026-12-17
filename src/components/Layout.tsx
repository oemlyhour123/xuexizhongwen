import {
  BookOpen,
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
  X,
} from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { decryptBackupText, encryptBackupText, isEncryptedBackup } from '../lib/backupCrypto.ts';
import { downloadBackupFromWebdav, uploadBackupToWebdav } from '../lib/cloudSync.ts';
import {
  clearShadowingClips,
  exportBackupJson,
  importBackupJson,
  type AppSettings,
} from '../lib/db.ts';
import type { AppTab } from '../lib/router.ts';
import {
  isSupabaseConfigured,
  signInWithGoogle,
  signInWithMagicLink,
} from '../lib/supabaseSync.ts';

export type NavTab = AppTab;

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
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
  children: ReactNode;
}

const PRIMARY_MOBILE_TABS = new Set<NavTab>(['dashboard', 'reader', 'review', 'quiz']);
const SECONDARY_MOBILE_TABS: NavTab[] = ['hanzi', 'workshop', 'diagnostic'];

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
  children,
}: LayoutProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [encryptBackups, setEncryptBackups] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authStatus, setAuthStatus] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const supabaseEnabled = isSupabaseConfigured();
  const isSecondaryActive = SECONDARY_MOBILE_TABS.includes(activeTab);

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

  const isDark = settings.theme === 'dark';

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
    <div className="app-shell flex flex-col md:flex-row bg-[var(--bg)] text-[var(--ink)]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:sticky md:top-0 md:h-screen border-r border-[var(--border)] bg-[var(--surface)] shrink-0">
        <div className="px-5 py-5 border-b border-[var(--border)] flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[var(--seal)] text-white flex items-center justify-center font-kaiti text-xl font-bold shadow-xs">
            文
          </div>
          <div>
            <div className="font-semibold text-sm tracking-tight">中文·第五册 Studio</div>
            <div className="text-xs text-[var(--ink-muted)]">Book 5 · 12 Lessons · FSRS</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  active
                    ? 'bg-[var(--seal-soft)] text-[var(--seal)] font-semibold'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.zh}</span>
                  <span className="text-xs opacity-80 font-normal">{item.en}</span>
                </span>
                {item.id === 'review' && dueCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[11px] rounded-full bg-[var(--seal)] text-white font-mono">
                    {dueCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--border)] flex items-center gap-2">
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

      {/* Mobile Top Bar */}
      <header className="md:hidden sticky top-0 z-30 pt-safe bg-[var(--surface)]/95 backdrop-blur border-b border-[var(--border)] px-4 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-md bg-[var(--seal)] text-white flex items-center justify-center font-kaiti text-base font-bold">
            文
          </div>
          <span className="font-semibold text-sm">中文·第五册 Studio</span>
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

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-24 md:pb-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-7">{children}</div>
      </main>

      {/* Mobile Bottom Nav (5 clean slots + More sheet) */}
      <nav
        aria-label="Primary mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 pb-safe bg-[var(--surface)]/95 backdrop-blur border-t border-[var(--border)] grid grid-cols-5"
      >
        {NAV_ITEMS.filter((item) => PRIMARY_MOBILE_TABS.has(item.id)).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onSelectTab(item.id);
              }}
              aria-label={`${item.zh} · ${item.en}`}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center py-2 min-h-[56px] text-[11px] leading-tight ${
                active ? 'text-[var(--seal)] font-semibold' : 'text-[var(--ink-muted)]'
              }`}
            >
              <Icon className="w-4 h-4 mb-0.5" />
              <span>{item.zh}</span>
              {item.id === 'review' && dueCount > 0 && (
                <span className="absolute top-1 right-2.5 px-1 min-w-[16px] h-4 flex items-center justify-center rounded-full bg-[var(--seal)] text-white text-[10px] font-mono">
                  {dueCount > 99 ? '99+' : dueCount}
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          aria-label="More study tools"
          aria-expanded={moreOpen}
          className={`relative flex flex-col items-center justify-center py-2 min-h-[56px] text-[11px] leading-tight ${
            isSecondaryActive || moreOpen ? 'text-[var(--seal)] font-semibold' : 'text-[var(--ink-muted)]'
          }`}
        >
          <MoreHorizontal className="w-4 h-4 mb-0.5" />
          <span>更多</span>
        </button>
      </nav>

      {/* Mobile More Destinations Drawer */}
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/40 flex items-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full bg-[var(--surface)] border-t border-[var(--border)] rounded-t-2xl p-4 pb-20 space-y-2 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1 pb-2 border-b border-[var(--border)]">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                More Study Studios
              </span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-2 rounded-lg hover:bg-[var(--surface-muted)]"
                aria-label="Close menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              {NAV_ITEMS.filter((item) => SECONDARY_MOBILE_TABS.includes(item.id)).map(
                (item, idx, arr) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  const spanFull = arr.length % 2 === 1 && idx === arr.length - 1;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectTab(item.id);
                        setMoreOpen(false);
                      }}
                      aria-current={active ? 'page' : undefined}
                      className={`flex items-center gap-2.5 px-3.5 py-3 min-h-[48px] rounded-xl border text-left text-xs ${
                        spanFull ? 'col-span-2' : ''
                      } ${
                        active
                          ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal)] font-semibold'
                          : 'bg-[var(--bg)] border-[var(--border)] text-[var(--ink)]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <div>
                        <div className="font-semibold">{item.zh}</div>
                        <div className="text-[11px] opacity-80">{item.en}</div>
                      </div>
                    </button>
                  );
                }
              )}
            </div>
          </div>
        </div>
      )}

      {/* Settings & Backup Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[90dvh] overflow-y-auto p-5 space-y-5">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div>
                <h2 className="text-base font-semibold">Studio Settings &amp; Backup</h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  Local-first IndexedDB storage — tune FSRS limits, audio &amp; optional AI Coach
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

              <div className="grid grid-cols-2 gap-3">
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
                    className="w-full accent-[var(--seal)]"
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
                  onClick={() => onUpdateSettings({ toneColors: !settings.toneColors })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    settings.toneColors
                      ? 'bg-[var(--jade-soft)] text-[var(--jade)]'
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
                  onClick={() =>
                    onUpdateSettings({ reviewShowVisuals: !settings.reviewShowVisuals })
                  }
                  className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                    settings.reviewShowVisuals
                      ? 'bg-[var(--jade-soft)] text-[var(--jade)]'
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
                <input
                  type="url"
                  placeholder="Endpoint (e.g. https://api.openai.com/v1)"
                  value={settings.aiEndpoint ?? ''}
                  onChange={(e) => onUpdateSettings({ aiEndpoint: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="password"
                    placeholder="API Key"
                    value={settings.aiApiKey ?? ''}
                    onChange={(e) => onUpdateSettings({ aiApiKey: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                  />
                  <input
                    type="text"
                    placeholder="Model (e.g. gpt-4o-mini)"
                    value={settings.aiModel ?? 'gpt-4o-mini'}
                    onChange={(e) => onUpdateSettings({ aiModel: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                  />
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
                  onClick={() => onUpdateSettings({ fsrsQuizBridge: !settings.fsrsQuizBridge })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                    settings.fsrsQuizBridge
                      ? 'bg-[var(--jade-soft)] text-[var(--jade)]'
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
                  onClick={() =>
                    onUpdateSettings({ saveShadowingClips: !settings.saveShadowingClips })
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                    settings.saveShadowingClips
                      ? 'bg-[var(--jade-soft)] text-[var(--jade)]'
                      : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                  }`}
                >
                  {settings.saveShadowingClips ? 'Saving' : 'Session only'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleClearClips()}
                className="text-xs text-[var(--seal)] underline text-left"
              >
                Delete all saved shadowing recordings
              </button>

              <div className="pt-2 border-t border-[var(--border)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-medium flex items-center gap-1.5">
                    {cloudEmail ? (
                      <Cloud className="w-4 h-4 text-[var(--jade)]" />
                    ) : (
                      <CloudOff className="w-4 h-4 text-[var(--ink-muted)]" />
                    )}
                    <span>Cloud Sync (Supabase)</span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      storagePersisted
                        ? 'bg-[var(--jade-soft)] text-[var(--jade)]'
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
                      <div>
                        <div className="font-semibold text-[var(--jade)]">Signed in as {cloudEmail}</div>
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
                    {cloudError && <p className="text-[var(--seal)] font-medium">{cloudError}</p>}
                  </div>
                ) : (
                  <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 text-xs space-y-2.5">
                    <p className="text-[var(--ink-muted)]">
                      Sign in optionally to merge FSRS cards, quiz scores, and 造句 notes across your
                      phone and computer (per-record LWW + append-only logs).
                    </p>
                    <form onSubmit={handleMagicLink} className="flex gap-2">
                      <input
                        type="email"
                        required
                        placeholder="you@example.com"
                        value={authEmail}
                        onChange={(e) => setAuthEmail(e.target.value)}
                        className="flex-1 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)]"
                      />
                      <button
                        type="submit"
                        disabled={authLoading}
                        className="px-3 py-2 rounded-lg bg-[var(--seal)] text-white font-semibold shrink-0 disabled:opacity-50"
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
                    {authStatus && <p className="text-[var(--jade)] font-medium">{authStatus}</p>}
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
                <input
                  type="password"
                  placeholder="Backup passphrase (needed for encrypted export/import)"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                />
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
                  <p className="text-xs text-[var(--jade)] font-medium">{backupMessage}</p>
                )}
                <p className="text-[11px] text-[var(--ink-muted)] leading-relaxed">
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
                  allow browser CORS requests. Credentials stay in this browser’s IndexedDB, are
                  excluded from backups, and are not encrypted at rest. Uploads use the encryption
                  settings above; the passphrase is kept only in memory.
                </p>
                <input
                  type="url"
                  placeholder="https://cloud.example.com/.../zhongwen5-backup.json"
                  value={settings.syncEndpoint ?? ''}
                  onChange={(e) => onUpdateSettings({ syncEndpoint: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="WebDAV username"
                    autoComplete="off"
                    value={settings.syncUsername ?? ''}
                    onChange={(e) => onUpdateSettings({ syncUsername: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                  />
                  <input
                    type="password"
                    placeholder="WebDAV password"
                    autoComplete="off"
                    value={settings.syncPassword ?? ''}
                    onChange={(e) => onUpdateSettings({ syncPassword: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                  />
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
                  <p className="text-xs text-[var(--jade)] font-medium">{syncMessage}</p>
                )}
              </details>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
