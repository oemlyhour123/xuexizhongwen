import {
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  HardDrive,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Undo2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type RefObject } from 'react';
import type { AppSettings } from '../../lib/db.ts';
import { Sheet } from '../Sheet.tsx';
import { Button } from '../ui/Button.tsx';
import { DisclosureRow } from '../ui/DisclosureRow.tsx';
import { Field, TextInput } from '../ui/Field.tsx';
import { InlineNotice } from '../ui/InlineNotice.tsx';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import { StatusLine } from '../ui/StatusLine.tsx';
import type { SyncPresentation } from './navConfig.ts';

export type SettingsSectionKey =
  | 'appearance'
  | 'review'
  | 'audio'
  | 'writing'
  | 'ai'
  | 'sync'
  | 'backup'
  | 'storage';

export interface SettingsFeedbackNotice {
  tone: 'success' | 'error' | 'info';
  text: string;
}

const SETTINGS_SECTIONS: ReadonlyArray<{
  key: SettingsSectionKey;
  label: string;
  description: string;
  anchorId: string;
}> = [
  {
    key: 'appearance',
    label: 'Appearance',
    description: 'Theme, tone colors, and visual cues',
    anchorId: 'settings-section-appearance',
  },
  {
    key: 'review',
    label: 'Review',
    description: 'Daily limits, retention, and quiz bridge',
    anchorId: 'settings-section-review',
  },
  {
    key: 'audio',
    label: 'Audio & offline',
    description: 'Mandarin voice and cached lesson assets',
    anchorId: 'settings-section-audio',
  },
  {
    key: 'writing',
    label: 'Writing',
    description: 'Stroke practice defaults in review',
    anchorId: 'settings-section-writing',
  },
  {
    key: 'ai',
    label: 'AI Coach',
    description: 'Optional external 造句 feedback endpoint',
    anchorId: 'settings-section-ai',
  },
  {
    key: 'sync',
    label: 'Account & sync',
    description: 'Cloud sign-in and sync status',
    anchorId: 'settings-section-sync',
  },
  {
    key: 'backup',
    label: 'Backup & restore',
    description: 'Encrypted JSON export, import, and WebDAV',
    anchorId: 'settings-section-backup',
  },
  {
    key: 'storage',
    label: 'Storage',
    description: 'Persistence and local shadowing clips',
    anchorId: 'settings-section-storage',
  },
];

function anchorToSectionKey(anchorId: string | null): SettingsSectionKey | null {
  if (!anchorId) return null;
  const match = SETTINGS_SECTIONS.find((s) => s.anchorId === anchorId);
  return match?.key ?? null;
}

function noticeToneToStatus(tone: SettingsFeedbackNotice['tone']): 'success' | 'danger' | 'info' {
  if (tone === 'error') return 'danger';
  if (tone === 'info') return 'info';
  return 'success';
}

export interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
  focusSectionId: string | null;
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;

  // Buffered numeric/text drafts owned by Layout
  draftNewPerDay: string;
  setDraftNewPerDay: (val: string) => void;
  commitNewPerDay: () => void;
  draftMaxReviews: string;
  setDraftMaxReviews: (val: string) => void;
  commitMaxReviews: () => void;
  draftAiEndpoint: string;
  setDraftAiEndpoint: (val: string) => void;
  draftAiApiKey: string;
  setDraftAiApiKey: (val: string) => void;
  draftAiModel: string;
  setDraftAiModel: (val: string) => void;
  draftSyncEndpoint: string;
  setDraftSyncEndpoint: (val: string) => void;
  draftSyncUsername: string;
  setDraftSyncUsername: (val: string) => void;
  draftSyncPassword: string;
  setDraftSyncPassword: (val: string) => void;

  // Audio & offline
  mandarinVoiceCount: number;
  audioTestStatus: string | null;
  onTestMandarinVoice: () => void;
  offlineCacheStats: { hanziCached: number; illustrationsCached: number } | null;
  preppingOffline: boolean;
  offlinePrepNotice: SettingsFeedbackNotice | null;
  onPrepareOfflineAssets: () => void;

  // Account & sync
  supabaseEnabled: boolean;
  storagePersisted: boolean;
  cloudEmail: string | null;
  cloudLastSynced: string | null;
  cloudSyncing: boolean;
  cloudError: string | null;
  syncPres: SyncPresentation;
  onCloudSyncNow?: () => void;
  onCloudSignOut?: () => void;
  authEmail: string;
  setAuthEmail: (val: string) => void;
  authLoading: boolean;
  authNotice: SettingsFeedbackNotice | null;
  onMagicLink: (e: FormEvent) => void;
  onGoogleLogin: () => void;

  // Backup & WebDAV
  encryptBackups: boolean;
  setEncryptBackups: (val: boolean) => void;
  passphrase: string;
  setPassphrase: (val: string) => void;
  onExport: () => void;
  onImportFile: (e: ChangeEvent<HTMLInputElement>) => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  canUndoRestore: boolean;
  onUndoRestore: () => void;
  backupNotice: SettingsFeedbackNotice | null;
  syncing: boolean;
  syncNotice: SettingsFeedbackNotice | null;
  onWebdavSync: (direction: 'upload' | 'download') => void;

  // Clips
  onRequestClearClips: () => void;
  quarantinedCount: number;
}

export function SettingsPanel({
  open,
  onClose,
  focusSectionId,
  settings,
  onUpdateSettings,
  draftNewPerDay,
  setDraftNewPerDay,
  commitNewPerDay,
  draftMaxReviews,
  setDraftMaxReviews,
  commitMaxReviews,
  draftAiEndpoint,
  setDraftAiEndpoint,
  draftAiApiKey,
  setDraftAiApiKey,
  draftAiModel,
  setDraftAiModel,
  draftSyncEndpoint,
  setDraftSyncEndpoint,
  draftSyncUsername,
  setDraftSyncUsername,
  draftSyncPassword,
  setDraftSyncPassword,
  mandarinVoiceCount,
  audioTestStatus,
  onTestMandarinVoice,
  offlineCacheStats,
  preppingOffline,
  offlinePrepNotice,
  onPrepareOfflineAssets,
  supabaseEnabled,
  storagePersisted,
  cloudEmail,
  cloudLastSynced,
  cloudSyncing,
  cloudError,
  syncPres,
  onCloudSyncNow,
  onCloudSignOut,
  authEmail,
  setAuthEmail,
  authLoading,
  authNotice,
  onMagicLink,
  onGoogleLogin,
  encryptBackups,
  setEncryptBackups,
  passphrase,
  setPassphrase,
  onExport,
  onImportFile,
  fileInputRef,
  canUndoRestore,
  onUndoRestore,
  backupNotice,
  syncing,
  syncNotice,
  onWebdavSync,
  onRequestClearClips,
  quarantinedCount,
}: SettingsPanelProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionKey>('appearance');
  // Mobile drill-in state: null shows the index list; non-null shows that section.
  const [mobileSection, setMobileSection] = useState<SettingsSectionKey | null>(null);
  const mobileIndexScrollRef = useRef(0);
  const mobileIndexContainerRef = useRef<HTMLDivElement | null>(null);

  // Respect deep-links like `zhongwen5-open-sync-settings`.
  useEffect(() => {
    if (!open) return;
    const target = anchorToSectionKey(focusSectionId);
    if (target) {
      setActiveSection(target);
      setMobileSection(target);
    }
  }, [open, focusSectionId]);

  // Restore mobile index scroll position when returning from a section.
  useEffect(() => {
    if (mobileSection === null && mobileIndexContainerRef.current) {
      mobileIndexContainerRef.current.scrollTop = mobileIndexScrollRef.current;
    }
  }, [mobileSection]);

  const handleOpenMobileSection = (key: SettingsSectionKey) => {
    if (mobileIndexContainerRef.current) {
      mobileIndexScrollRef.current = mobileIndexContainerRef.current.scrollTop;
    }
    setActiveSection(key);
    setMobileSection(key);
  };

  const handleCloseSheet = () => {
    commitNewPerDay();
    commitMaxReviews();
    onClose();
  };

  const activeMeta =
    SETTINGS_SECTIONS.find((s) => s.key === (mobileSection ?? activeSection)) ??
    SETTINGS_SECTIONS[0];

  const renderToggleRow = (
    title: string,
    description: string,
    checked: boolean,
    onToggle: () => void,
    onLabel = 'On',
    offLabel = 'Off'
  ) => (
    <div className="flex items-center justify-between gap-4 py-3.5 border-b border-[var(--divider)] last:border-b-0">
      <div className="min-w-0">
        <div className="text-sm font-medium text-[var(--ink)]">{title}</div>
        <div className="text-[0.8125rem] text-[var(--ink-muted)] mt-0.5 leading-snug">
          {description}
        </div>
      </div>
      <button
        type="button"
        aria-pressed={checked}
        onClick={onToggle}
        className={`min-h-[44px] min-w-[68px] px-3.5 rounded-[10px] text-xs font-semibold shrink-0 border cursor-pointer transition-colors ${
          checked
            ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] border-[var(--accent)]/35'
            : 'bg-[var(--surface-muted)] text-[var(--ink-muted)] border-[var(--divider)] hover:text-[var(--ink)]'
        }`}
      >
        {checked ? onLabel : offLabel}
      </button>
    </div>
  );

  const renderSectionContent = (sectionKey: SettingsSectionKey) => {
    switch (sectionKey) {
      case 'appearance':
        return (
          <div id="settings-section-appearance" className="space-y-6 scroll-mt-4">
            <div className="space-y-2.5">
              <div>
                <div className="text-sm font-medium text-[var(--ink)]">Theme</div>
                <div className="text-[0.8125rem] text-[var(--ink-muted)] mt-0.5">
                  Follow your device appearance or choose Paper or Ink.
                </div>
              </div>
              <SegmentedControl
                ariaLabel="Theme"
                semantics="radiogroup"
                mode="pill"
                fullWidth
                value={settings.theme}
                onChange={(theme) => onUpdateSettings({ theme })}
                options={[
                  { id: 'system', label: 'System' },
                  { id: 'light', label: 'Paper' },
                  { id: 'dark', label: 'Ink' },
                ]}
              />
            </div>

            <div className="border-t border-[var(--divider)]">
              {renderToggleRow(
                'Tone color highlighting',
                'Color Hanzi and Pinyin syllables by Mandarin tones 1–5.',
                settings.toneColors,
                () => onUpdateSettings({ toneColors: !settings.toneColors }),
                'Enabled',
                'Muted'
              )}
              {renderToggleRow(
                'Visual cues in Review',
                'Show picture and usage cues on cards (Hanzi remains masked on prompts).',
                settings.reviewShowVisuals,
                () => onUpdateSettings({ reviewShowVisuals: !settings.reviewShowVisuals }),
                'Enabled',
                'Off'
              )}
            </div>
          </div>
        );

      case 'review':
        return (
          <div id="settings-section-review" className="space-y-5 scroll-mt-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field id="settings-new-per-day" label="New cards per day (1–50)">
                <TextInput
                  id="settings-new-per-day"
                  type="number"
                  min={1}
                  max={50}
                  inputMode="numeric"
                  enterKeyHint="done"
                  value={draftNewPerDay}
                  onChange={(e) => setDraftNewPerDay(e.target.value)}
                  onBlur={commitNewPerDay}
                />
              </Field>
              <Field id="settings-max-reviews" label="Max reviews per day (10–250)">
                <TextInput
                  id="settings-max-reviews"
                  type="number"
                  min={10}
                  max={250}
                  inputMode="numeric"
                  enterKeyHint="done"
                  value={draftMaxReviews}
                  onChange={(e) => setDraftMaxReviews(e.target.value)}
                  onBlur={commitMaxReviews}
                />
              </Field>
            </div>

            <div className="space-y-2 py-2 border-t border-[var(--divider)]">
              <div className="flex items-baseline justify-between gap-3">
                <label
                  htmlFor="settings-desired-retention"
                  className="text-sm font-medium text-[var(--ink)]"
                >
                  Desired retention
                </label>
                <span className="font-mono tabular-nums text-sm font-semibold text-[var(--accent-text)]">
                  {Math.round(settings.desiredRetention * 100)}%
                </span>
              </div>
              <input
                id="settings-desired-retention"
                type="range"
                min={0.8}
                max={0.95}
                step={0.01}
                value={settings.desiredRetention}
                onChange={(e) => onUpdateSettings({ desiredRetention: Number(e.target.value) })}
                className="w-full min-h-[44px] accent-[var(--accent-fill)] cursor-pointer"
              />
              <p className="text-xs text-[var(--ink-muted)]">
                Higher retention schedules more frequent FSRS reviews.
              </p>
            </div>

            <div className="border-t border-[var(--divider)]">
              {renderToggleRow(
                'Two-way FSRS quiz bridge',
                'Update linked cards from quiz answers (correct → Good, missed → Again).',
                settings.fsrsQuizBridge,
                () => onUpdateSettings({ fsrsQuizBridge: !settings.fsrsQuizBridge }),
                'Enabled',
                'Off'
              )}
            </div>
          </div>
        );

      case 'audio':
        return (
          <div id="settings-section-audio" className="space-y-6 scroll-mt-4">
            <div className="space-y-3">
              <Field id="settings-voice-gender" label="Default Mandarin voice">
                <select
                  id="settings-voice-gender"
                  value={settings.voiceGender}
                  onChange={(e) =>
                    onUpdateSettings({ voiceGender: e.target.value as 'female' | 'male' })
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-base text-[var(--ink)]"
                >
                  <option value="female">Voice A (Female)</option>
                  <option value="male">Voice B (Male)</option>
                </select>
              </Field>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="secondary"
                  size="sm"
                  leadingIcon={<Volume2 className="w-4 h-4" />}
                  onClick={onTestMandarinVoice}
                >
                  Test Mandarin Voice
                </Button>
                <span className="text-[0.8125rem] text-[var(--ink-muted)]">
                  {mandarinVoiceCount > 0
                    ? `${mandarinVoiceCount} Mandarin voice${mandarinVoiceCount === 1 ? '' : 's'} detected`
                    : 'No Mandarin voices detected'}
                </span>
              </div>

              {audioTestStatus && (
                <StatusLine
                  tone={audioTestStatus.startsWith('Voice test failed') ? 'danger' : 'success'}
                  message={audioTestStatus}
                />
              )}
            </div>

            <div className="pt-5 border-t border-[var(--divider)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--ink)]">
                  <HardDrive className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
                  <span>Offline lesson assets</span>
                </div>
                {offlineCacheStats && (
                  <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                    {offlineCacheStats.hanziCached} strokes · {offlineCacheStats.illustrationsCached}{' '}
                    plates
                  </span>
                )}
              </div>
              <p className="text-[0.8125rem] text-[var(--ink-muted)] leading-relaxed">
                Pre-cache Book 5 stroke data and textbook illustrations for offline study.
              </p>
              <Button
                variant="secondary"
                size="sm"
                busy={preppingOffline}
                busyLabel="Caching offline assets…"
                onClick={onPrepareOfflineAssets}
              >
                Prepare Offline Cache
              </Button>
              {offlinePrepNotice && (
                <StatusLine
                  tone={noticeToneToStatus(offlinePrepNotice.tone)}
                  message={offlinePrepNotice.text}
                />
              )}
            </div>
          </div>
        );

      case 'writing':
        return (
          <div id="settings-section-writing" className="space-y-4 scroll-mt-4">
            <Field
              id="settings-stroke-default"
              label="Stroke practice default in Review"
              hint="Choose whether cards open without drawing, with a scratchpad on the answer, or directly in Stroke Recall."
            >
              <select
                id="settings-stroke-default"
                value={settings.reviewStrokeDefault}
                onChange={(e) =>
                  onUpdateSettings({
                    reviewStrokeDefault: e.target.value as AppSettings['reviewStrokeDefault'],
                  })
                }
                aria-label="Default stroke practice in review"
                className="w-full min-h-[44px] px-3 py-2 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-base text-[var(--ink)]"
              >
                <option value="off">Off</option>
                <option value="scratchpad">Scratchpad on answer</option>
                <option value="recall">Stroke Recall mode</option>
              </select>
            </Field>
          </div>
        );

      case 'ai':
        return (
          <div id="settings-section-ai" className="space-y-4 scroll-mt-4">
            <p className="text-[0.8125rem] text-[var(--ink-muted)] leading-relaxed">
              Optional OpenAI-compatible endpoint for Tier-2 <span lang="zh-Hans">造句</span>{' '}
              feedback. Leave blank to use only the built-in offline linter. Credentials stay on
              this device and are excluded from backups.
            </p>
            <Field id="settings-ai-endpoint" label="AI Endpoint">
              <TextInput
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
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field id="settings-ai-api-key" label="AI API Key">
                <TextInput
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
                />
              </Field>
              <Field id="settings-ai-model" label="AI Model">
                <TextInput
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
                />
              </Field>
            </div>
          </div>
        );

      case 'sync':
        return (
          <div id="settings-section-sync" className="space-y-5 scroll-mt-4">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-[var(--divider)]">
              <div className="flex items-center gap-2.5 min-w-0">
                {cloudEmail ? (
                  <Cloud className="w-5 h-5 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
                ) : (
                  <CloudOff className="w-5 h-5 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--ink)]">{syncPres.label}</div>
                  <div className="text-xs text-[var(--ink-muted)] mt-0.5 break-words [overflow-wrap:anywhere]">
                    {cloudEmail ? cloudEmail : 'Local IndexedDB · Guest mode'}
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                {storagePersisted ? 'Persisted' : 'Browser-managed'}
              </span>
            </div>

            {quarantinedCount > 0 && (
              <InlineNotice tone="warning" title="Quarantined legacy records">
                {quarantinedCount} study record{quarantinedCount === 1 ? '' : 's'} with
                unrecognized IDs {quarantinedCount === 1 ? 'was' : 'were'} moved outside the active
                FSRS queue and preserved safely in your backups.
              </InlineNotice>
            )}

            {!supabaseEnabled ? (
              <div className="text-sm text-[var(--ink-secondary-text)] leading-[var(--leading-body)] space-y-2">
                <p>
                  This build is running in local-only mode. Your progress stays in IndexedDB on this
                  device.
                </p>
                <p className="text-xs text-[var(--ink-muted)]">
                  To enable cross-device sync, configure{' '}
                  <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                  <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>.
                </p>
              </div>
            ) : cloudEmail ? (
              <div className="space-y-4">
                <div className="text-[0.8125rem] text-[var(--ink-muted)]">
                  {cloudLastSynced
                    ? `Last successful sync: ${new Date(cloudLastSynced).toLocaleString()}`
                    : 'Not synced in this session yet.'}
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <Button
                    variant="primary"
                    size="sm"
                    busy={cloudSyncing}
                    busyLabel="Syncing…"
                    leadingIcon={<RefreshCw className="w-4 h-4" />}
                    onClick={() => onCloudSyncNow?.()}
                  >
                    Sync now
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<LogOut className="w-4 h-4" />}
                    onClick={() => onCloudSignOut?.()}
                  >
                    Sign out
                  </Button>
                </div>
                {cloudError && <StatusLine tone="danger" message={cloudError} />}
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-[0.8125rem] text-[var(--ink-muted)] leading-relaxed">
                  Sign in optionally to sync FSRS cards, quiz attempts, and{' '}
                  <span lang="zh-Hans">造句</span> notes across devices.
                </p>
                <form onSubmit={onMagicLink} className="flex flex-col sm:flex-row gap-2">
                  <label htmlFor="settings-magic-link-email" className="sr-only">
                    Magic Link Email
                  </label>
                  <TextInput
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
                    className="flex-1"
                  />
                  <Button type="submit" variant="primary" size="sm" disabled={authLoading}>
                    Magic Link
                  </Button>
                </form>
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  disabled={authLoading}
                  onClick={onGoogleLogin}
                >
                  Continue with Google
                </Button>
                {authNotice && (
                  <StatusLine
                    tone={noticeToneToStatus(authNotice.tone)}
                    message={authNotice.text}
                  />
                )}
              </div>
            )}
          </div>
        );

      case 'backup':
        return (
          <div id="settings-section-backup" className="space-y-5 scroll-mt-4">
            <div className="space-y-3">
              <label className="min-h-[44px] flex items-center gap-3 text-sm text-[var(--ink)] cursor-pointer">
                <input
                  type="checkbox"
                  className="w-4 h-4 shrink-0 accent-[var(--accent-fill)]"
                  checked={encryptBackups}
                  onChange={(e) => setEncryptBackups(e.target.checked)}
                />
                <span>Encrypt backups with passphrase (AES-256-GCM)</span>
              </label>

              <Field id="settings-backup-passphrase" label="Backup passphrase">
                <TextInput
                  id="settings-backup-passphrase"
                  type="password"
                  enterKeyHint="done"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Required for encrypted export and import"
                  autoComplete="new-password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                />
              </Field>

              <div className="flex flex-wrap gap-2.5 pt-1">
                <Button
                  variant="primary"
                  size="sm"
                  leadingIcon={<Download className="w-4 h-4" />}
                  onClick={onExport}
                >
                  {encryptBackups ? 'Export encrypted' : 'Export JSON'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leadingIcon={<Upload className="w-4 h-4" />}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Import JSON
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json,.enc"
                  onChange={onImportFile}
                  className="hidden"
                />
              </div>

              {canUndoRestore && (
                <InlineNotice
                  tone="warning"
                  title="Recovery snapshot available"
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      leadingIcon={<Undo2 className="w-4 h-4" />}
                      onClick={onUndoRestore}
                    >
                      Undo last restore
                    </Button>
                  }
                >
                  Roll back to your study state immediately before the last restore.
                </InlineNotice>
              )}

              {backupNotice && (
                <StatusLine
                  tone={noticeToneToStatus(backupNotice.tone)}
                  message={backupNotice.text}
                />
              )}

              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                Encrypted files use PBKDF2-SHA256 (150,000 iterations) + AES-256-GCM. API keys,
                WebDAV passwords, and shadowing audio blobs are excluded from backups.
              </p>
            </div>

            <DisclosureRow
              title="Advanced: Manual WebDAV file sync"
              subtitle="Upload or restore a single JSON backup on your own WebDAV server"
              className="border-t border-[var(--divider)]"
            >
              <div className="space-y-4">
                <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                  The server must allow browser CORS requests. Download always previews and asks for
                  confirmation before replacing local data.
                </p>
                <Field id="settings-webdav-url" label="WebDAV URL">
                  <TextInput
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
                  />
                </Field>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field id="settings-webdav-username" label="WebDAV Username">
                    <TextInput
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
                    />
                  </Field>
                  <Field id="settings-webdav-password" label="WebDAV Password">
                    <TextInput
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
                    />
                  </Field>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={syncing}
                    onClick={() => onWebdavSync('upload')}
                  >
                    Upload backup
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={syncing}
                    onClick={() => onWebdavSync('download')}
                  >
                    Download &amp; restore
                  </Button>
                </div>
                {syncNotice && (
                  <StatusLine
                    tone={noticeToneToStatus(syncNotice.tone)}
                    message={syncNotice.text}
                  />
                )}
              </div>
            </DisclosureRow>
          </div>
        );

      case 'storage':
        return (
          <div id="settings-section-storage" className="space-y-4 scroll-mt-4">
            <div className="flex items-start gap-2.5 pb-3 border-b border-[var(--divider)]">
              <ShieldCheck
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  storagePersisted ? 'text-[var(--jade-text)]' : 'text-[var(--ink-muted)]'
                }`}
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-[var(--ink)]">
                  {storagePersisted ? 'Persistent local storage granted' : 'Browser-managed storage'}
                </div>
                <p className="text-[0.8125rem] text-[var(--ink-muted)] leading-snug">
                  Study progress, FSRS history, and compositions are stored in IndexedDB on this
                  device.
                </p>
              </div>
            </div>

            {renderToggleRow(
              'Save shadowing clips locally',
              'Store recordings in IndexedDB across reloads. Off keeps clips for this session only.',
              settings.saveShadowingClips,
              () => onUpdateSettings({ saveShadowingClips: !settings.saveShadowingClips }),
              'Saving',
              'Session only'
            )}

            <div className="pt-2">
              <Button
                variant="danger"
                size="sm"
                onClick={onRequestClearClips}
              >
                Delete all saved shadowing recordings
              </Button>
            </div>
          </div>
        );
    }
  };

  return (
    <Sheet
      open={open}
      onClose={handleCloseSheet}
      titleId="settings-title"
      backdropLabel="Close settings"
      variant="side-panel"
      zIndexClass="z-[var(--z-sheet)]"
      header={
        <div className="pl-[calc(1rem+var(--safe-left))] pr-[calc(1rem+var(--safe-right))] sm:px-6 pt-2 pb-3 flex items-center justify-between gap-3 border-b border-[var(--divider)]">
          <div className="flex items-center gap-1.5 min-w-0">
            {mobileSection !== null && (
              <button
                type="button"
                onClick={() => setMobileSection(null)}
                aria-label="Back to settings index"
                className="sm:hidden min-w-[44px] min-h-[44px] -ml-2 inline-flex items-center justify-center rounded-[10px] text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            <div className="min-w-0">
              <h2
                id="settings-title"
                className="text-base sm:text-lg font-semibold text-[var(--ink)] truncate"
              >
                <span className="hidden sm:inline">Studio settings</span>
                <span className="sm:hidden">
                  {mobileSection === null ? 'Studio settings' : activeMeta.label}
                </span>
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCloseSheet}
            className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center rounded-[10px] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] shrink-0 cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      }
    >
      {/* Desktop: split-pane settings index + active content */}
      <div className="hidden sm:flex flex-1 min-h-0">
        <nav
          aria-label="Settings sections"
          className="w-[216px] shrink-0 border-r border-[var(--divider)] bg-[var(--surface-navigation)] p-3 overflow-y-auto overscroll-contain space-y-0.5"
        >
          {SETTINGS_SECTIONS.map((sec) => {
            const selected = activeSection === sec.key;
            return (
              <button
                key={sec.key}
                type="button"
                aria-current={selected ? 'true' : undefined}
                onClick={() => setActiveSection(sec.key)}
                className={`w-full min-h-[44px] px-3 py-2 rounded-[10px] text-left text-sm transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold'
                    : 'text-[var(--ink-secondary-text)] hover:bg-[var(--ink)]/[0.04] hover:text-[var(--ink)] font-medium'
                }`}
              >
                {sec.label}
              </button>
            );
          })}
        </nav>

        <div className="flex-1 min-w-0 overflow-y-auto overscroll-contain p-6 pb-[calc(2rem+var(--safe-bottom))] space-y-6">
          <div className="space-y-1">
            <h3 className="text-lg font-semibold text-[var(--ink)]">
              {SETTINGS_SECTIONS.find((s) => s.key === activeSection)?.label}
            </h3>
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">
              {SETTINGS_SECTIONS.find((s) => s.key === activeSection)?.description}
            </p>
          </div>
          {renderSectionContent(activeSection)}
        </div>
      </div>

      {/* Mobile: index list OR drilled-in section view preserving scroll position */}
      <div className="sm:hidden flex-1 min-h-0 flex flex-col">
        {mobileSection === null ? (
          <div
            ref={mobileIndexContainerRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain pl-[calc(1rem+var(--safe-left))] pr-[calc(1rem+var(--safe-right))] py-3 pb-[calc(1.5rem+var(--safe-bottom))]"
          >
            <div className="divide-y divide-[var(--divider)]">
              {SETTINGS_SECTIONS.map((sec) => (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => handleOpenMobileSection(sec.key)}
                  className="w-full min-h-[56px] py-3 flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-[0.9375rem] font-medium text-[var(--ink)]">
                      {sec.label}
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] mt-0.5 truncate">
                      {sec.key === 'sync' ? syncPres.label : sec.description}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pl-[calc(1.25rem+var(--safe-left))] pr-[calc(1.25rem+var(--safe-right))] py-5 pb-[calc(1.75rem+var(--safe-bottom))]">
            {renderSectionContent(mobileSection)}
          </div>
        )}
      </div>
    </Sheet>
  );
}
