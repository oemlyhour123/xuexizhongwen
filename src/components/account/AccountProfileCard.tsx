import { CloudOff, Download, LogOut, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import type { AccountProfile } from '../../lib/accountProfile.ts';
import { Button } from '../ui/Button.tsx';
import { TextInput } from '../ui/Field.tsx';
import { InlineNotice } from '../ui/InlineNotice.tsx';
import { StatusLine, type StatusTone } from '../ui/StatusLine.tsx';
import { AccountAvatar } from './AccountAvatar.tsx';
import { GoogleMark } from './GoogleMark.tsx';

/**
 * Canonical busy action keys accepted by `busyAction`. Common aliases
 * (e.g. `google-signin`, `magiclink`) are also recognized.
 */
export type AccountBusyAction =
  | 'google'
  | 'magic-link'
  | 'link-google'
  | 'unlink-google'
  | 'sync'
  | 'sign-out';

export type AccountSyncStatus = 'idle' | 'syncing' | 'synced' | 'error' | 'offline' | 'pending';

export interface AccountProfileCardProps {
  /** Whether Supabase Auth is configured for this environment. */
  isConfigured: boolean;
  /** Normalized signed-in profile, or `null` when signed out. */
  profile: AccountProfile | null;
  /** True while any account action is in flight; disables every control. */
  busy?: boolean;
  /** Identifies which action is in flight so only that button shows a spinner. */
  busyAction?: AccountBusyAction | (string & {}) | null;
  /** Current sync state for the signed-in card. */
  syncStatus?: AccountSyncStatus | (string & {}) | null;
  /** ISO timestamp of the last successful sync, or `null` when never synced. */
  lastSyncedAt?: string | null;
  /** Number of local changes waiting to be pushed. */
  dirtyCount?: number;
  /** Sync-specific error message rendered calmly next to the sync status. */
  syncError?: string | null;
  /** Account-level error message rendered as an inline alert. */
  error?: string | null;
  /** Calm informational notice rendered as an inline status. */
  notice?: string | null;
  /** Address a Magic Link was just sent to, when known. */
  magicLinkSentTo?: string | null;
  /** Optional custom confirmation copy shown after requesting a Magic Link. */
  magicLinkMessage?: string | null;
  onSignInGoogle?: () => void;
  onSignInMagicLink?: (email: string) => void;
  onLinkGoogle?: () => void;
  onRequestUnlinkGoogle?: () => void;
  onSyncNow?: () => void;
  onSignOut?: () => void;
  onOpenBackup?: () => void;
  className?: string;
}

const CARD_CLASS = 'rounded-[16px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BUTTON_CLASS = 'min-h-[44px] motion-reduce:transition-none';

const BUSY_ACTION_ALIASES: Record<AccountBusyAction, readonly string[]> = {
  google: ['google', 'google-signin', 'google-sign-in'],
  'magic-link': ['magic-link', 'magiclink'],
  'link-google': ['link-google'],
  'unlink-google': ['unlink-google'],
  sync: ['sync'],
  'sign-out': ['sign-out', 'signout'],
};

function formatSyncTimestamp(value: string | null | undefined): string | null {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) return null;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return trimmed;
  try {
    return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return date.toLocaleString();
  }
}

interface SyncDescription {
  tone: StatusTone;
  text: string;
  usesError: boolean;
}

function describeSyncStatus(
  syncStatus: string | null | undefined,
  syncedLabel: string | null,
  dirtyCount: number,
  syncError: string | null
): SyncDescription {
  const status = typeof syncStatus === 'string' ? syncStatus.trim().toLowerCase() : 'idle';
  const dirty = Number.isFinite(dirtyCount) ? Math.max(0, Math.trunc(dirtyCount)) : 0;
  const dirtyText = dirty > 0 ? `${dirty} change${dirty === 1 ? '' : 's'} waiting to sync` : '';
  const errorText = typeof syncError === 'string' ? syncError.trim() : '';

  if (status === 'syncing') {
    return { tone: 'info', text: 'Syncing your study data…', usesError: false };
  }
  if (status === 'error') {
    const base = errorText || 'Sync could not finish. Your local study data is safe on this device.';
    return {
      tone: 'danger',
      text: dirtyText ? `${base} · ${dirtyText}` : base,
      usesError: Boolean(errorText),
    };
  }
  if (status === 'offline') {
    const base = 'Offline — changes stay saved on this device and will sync when you reconnect.';
    return { tone: 'warning', text: dirtyText ? `${base} · ${dirtyText}` : base, usesError: false };
  }
  if (status === 'pending') {
    const pendingText = dirtyText
      ? `Changes saved on this device · ${dirtyText}`
      : 'Changes saved on this device · waiting to sync';
    return { tone: 'info', text: pendingText, usesError: false };
  }
  if (status === 'synced') {
    const base = syncedLabel ? `Synced · Last synced ${syncedLabel}` : 'Synced';
    return { tone: 'success', text: dirtyText ? `${base} · ${dirtyText}` : base, usesError: false };
  }
  const base = syncedLabel ? `Last synced ${syncedLabel}` : 'Not synced yet';
  return { tone: 'neutral', text: dirtyText ? `${base} · ${dirtyText}` : base, usesError: false };
}

export function AccountProfileCard({
  isConfigured,
  profile,
  busy = false,
  busyAction = null,
  syncStatus = 'idle',
  lastSyncedAt = null,
  dirtyCount = 0,
  syncError = null,
  error = null,
  notice = null,
  magicLinkSentTo = null,
  magicLinkMessage = null,
  onSignInGoogle,
  onSignInMagicLink,
  onLinkGoogle,
  onRequestUnlinkGoogle,
  onSyncNow,
  onSignOut,
  onOpenBackup,
  className = '',
}: AccountProfileCardProps) {
  const baseId = useId();
  const headingId = `${baseId}-heading`;
  const emailInputId = `${baseId}-email`;
  const unlinkHelpId = `${baseId}-unlink-help`;
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);

  const normalizedBusyAction =
    typeof busyAction === 'string' ? busyAction.trim().toLowerCase() : '';
  const isActionBusy = (action: AccountBusyAction) =>
    busy && BUSY_ACTION_ALIASES[action].includes(normalizedBusyAction);

  const handleMagicLinkSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const trimmed = email.trim();
    if (!trimmed) {
      setEmailError('Enter your email address to receive a sign-in link.');
      return;
    }
    if (!EMAIL_PATTERN.test(trimmed)) {
      setEmailError('Enter a valid email address, like you@example.com.');
      return;
    }
    setEmailError(null);
    onSignInMagicLink?.(trimmed);
  };

  const errorText = typeof error === 'string' ? error.trim() : '';
  const noticeText = typeof notice === 'string' ? notice.trim() : '';
  const errorNode = errorText ? (
    <InlineNotice tone="danger" role="alert">
      <span className="break-words [overflow-wrap:anywhere]">{errorText}</span>
    </InlineNotice>
  ) : null;
  const noticeNode = noticeText ? (
    <InlineNotice tone="info" role="status">
      <span className="break-words [overflow-wrap:anywhere]">{noticeText}</span>
    </InlineNotice>
  ) : null;

  if (!isConfigured) {
    return (
      <section
        aria-labelledby={headingId}
        className={`${CARD_CLASS} space-y-4 ${className}`}
      >
        <div className="flex items-start gap-3">
          <span
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-muted)] text-[var(--ink-muted)]"
            aria-hidden="true"
          >
            <CloudOff className="w-5 h-5" />
          </span>
          <div className="min-w-0 space-y-1">
            <h3
              id={headingId}
              className="text-base sm:text-[1.0625rem] font-semibold leading-snug text-[var(--ink)]"
            >
              Cloud sync is not configured
            </h3>
            <p className="text-sm text-[var(--ink-secondary-text)] leading-relaxed">
              Cloud sync is not configured in this environment. This copy of Zhongwen Studio runs
              without a cloud account service, so sign-in and syncing are turned off here.
            </p>
          </div>
        </div>

        <p className="text-sm text-[var(--ink-secondary-text)] leading-relaxed">
          Your study data remains saved locally on this device — nothing is lost or uploaded.
          {onOpenBackup
            ? ' You can still move progress between devices with an encrypted backup file.'
            : ''}
        </p>

        {errorNode}
        {noticeNode}

        {onOpenBackup && (
          <div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leadingIcon={<Download className="w-4 h-4" />}
              onClick={onOpenBackup}
              className={`${BUTTON_CLASS} w-full sm:w-auto`}
            >
              Open Encrypted Backup
            </Button>
          </div>
        )}
      </section>
    );
  }

  if (!profile) {
    const sentTo = typeof magicLinkSentTo === 'string' ? magicLinkSentTo.trim() : '';
    const magicMessage = typeof magicLinkMessage === 'string' ? magicLinkMessage.trim() : '';
    let magicFeedback: string | null = null;
    if (magicMessage && sentTo) {
      magicFeedback = `${magicMessage} Sent to ${sentTo}.`;
    } else if (sentTo) {
      magicFeedback = `We sent a one-time sign-in link to ${sentTo}. Open it on this device to finish signing in.`;
    } else if (magicMessage) {
      magicFeedback = magicMessage;
    }

    const googleBusy = isActionBusy('google');
    const magicBusy = isActionBusy('magic-link');

    return (
      <section
        aria-labelledby={headingId}
        aria-busy={busy || undefined}
        className={`${CARD_CLASS} space-y-4 ${className}`}
      >
        <div className="space-y-1">
          <h3
            id={headingId}
            className="text-base sm:text-[1.0625rem] font-semibold leading-snug text-[var(--ink)]"
          >
            Sign in to sync your study data
          </h3>
          <p className="text-sm text-[var(--ink-secondary-text)] leading-relaxed">
            Signing in is optional. Link a Google account or request an email Magic Link to keep
            your progress in step across devices.
          </p>
        </div>

        {errorNode}

        <div className="space-y-3">
          <Button
            type="button"
            variant="primary"
            size="md"
            fullWidth
            disabled={busy}
            busy={googleBusy}
            busyLabel="Opening Google…"
            leadingIcon={<GoogleMark />}
            onClick={onSignInGoogle}
            className={BUTTON_CLASS}
          >
            Continue with Google
          </Button>

          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-[var(--divider)]" />
            <span className="text-xs font-medium text-[var(--ink-muted)]">or use email</span>
            <span className="h-px flex-1 bg-[var(--divider)]" />
          </div>

          <form onSubmit={handleMagicLinkSubmit} noValidate className="space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor={emailInputId}
                className="block text-[0.8125rem] font-medium text-[var(--ink)]"
              >
                Email address
              </label>
              <TextInput
                id={emailInputId}
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                enterKeyHint="send"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="you@example.com"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (emailError) setEmailError(null);
                }}
                hasError={Boolean(emailError)}
                aria-describedby={emailError ? `${emailInputId}-error` : `${emailInputId}-hint`}
                required
                className="min-h-[44px] motion-reduce:transition-none"
              />
              {emailError ? (
                <p
                  id={`${emailInputId}-error`}
                  role="alert"
                  className="text-xs font-medium text-[var(--danger-text)] leading-snug"
                >
                  {emailError}
                </p>
              ) : (
                <p
                  id={`${emailInputId}-hint`}
                  className="text-xs text-[var(--ink-muted)] leading-snug"
                >
                  We&apos;ll email you a one-time sign-in link. No password needed.
                </p>
              )}
            </div>

            <Button
              type="submit"
              variant="secondary"
              size="md"
              fullWidth
              disabled={busy}
              busy={magicBusy}
              busyLabel="Sending link…"
              className={BUTTON_CLASS}
            >
              Send Magic Link
            </Button>
          </form>
        </div>

        {magicFeedback && (
          <StatusLine
            tone="info"
            role="status"
            message={
              <span className="break-words [overflow-wrap:anywhere]">{magicFeedback}</span>
            }
          />
        )}

        {noticeNode}

        <p className="flex items-start gap-2 text-xs text-[var(--ink-muted)] leading-relaxed">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            You can keep studying as a guest. Your local study data stays safe on this device until
            you choose to sign in.
          </span>
        </p>
      </section>
    );
  }

  const displayName = profile.displayName.trim() || profile.email.trim() || 'Signed in';
  const emailAddress = profile.email.trim();
  const syncedLabel = formatSyncTimestamp(lastSyncedAt);
  const syncInfo = describeSyncStatus(syncStatus, syncedLabel, dirtyCount, syncError);
  const normalizedStatus =
    typeof syncStatus === 'string' ? syncStatus.trim().toLowerCase() : 'idle';
  const syncing = normalizedStatus === 'syncing';
  const syncErrorText = typeof syncError === 'string' ? syncError.trim() : '';
  const extraSyncError = !syncInfo.usesError && syncErrorText ? syncErrorText : null;
  const hasKnownProvider = profile.hasGoogle || profile.hasEmail;

  return (
    <section
      aria-labelledby={headingId}
      aria-busy={busy || undefined}
      className={`${CARD_CLASS} space-y-4 ${className}`}
    >
      <div className="flex items-start gap-3.5 min-w-0">
        <AccountAvatar size="lg" avatarUrl={profile.avatarUrl} initials={profile.initials} />
        <div className="min-w-0 flex-1 space-y-1">
          <h3
            id={headingId}
            className="text-base sm:text-[1.0625rem] font-semibold leading-snug text-[var(--ink)] break-words [overflow-wrap:anywhere]"
          >
            {displayName}
          </h3>
          <p className="text-xs text-[var(--ink-muted)] leading-relaxed break-words [overflow-wrap:anywhere]">
            {emailAddress || 'No email address on file'}
          </p>
          {hasKnownProvider ? (
            <ul className="flex flex-wrap items-center gap-1.5 pt-1" aria-label="Linked sign-in methods">
              {profile.hasGoogle && (
                <li className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary-text)]">
                  <GoogleMark className="w-3.5 h-3.5 shrink-0" />
                  Google
                </li>
              )}
              {profile.hasEmail && (
                <li className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary-text)]">
                  <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Email
                </li>
              )}
            </ul>
          ) : (
            <p className="text-xs text-[var(--ink-muted)] pt-1">
              Sign-in methods could not be confirmed yet.
            </p>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <StatusLine
          tone={syncInfo.tone}
          message={
            <span className="break-words [overflow-wrap:anywhere]">{syncInfo.text}</span>
          }
        />
        {extraSyncError && (
          <StatusLine
            tone="danger"
            message={
              <span className="break-words [overflow-wrap:anywhere]">{extraSyncError}</span>
            }
          />
        )}
      </div>

      {errorNode}
      {noticeNode}

      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2.5">
        <Button
          type="button"
          variant="primary"
          size="sm"
          leadingIcon={<RefreshCw className="w-4 h-4" />}
          disabled={busy || syncing}
          busy={isActionBusy('sync') || syncing}
          busyLabel="Syncing…"
          onClick={onSyncNow}
          className={`${BUTTON_CLASS} w-full sm:w-auto`}
        >
          Sync now
        </Button>

        {!profile.hasGoogle && profile.canLinkGoogle && onLinkGoogle && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leadingIcon={<GoogleMark />}
            disabled={busy}
            busy={isActionBusy('link-google')}
            busyLabel="Opening Google…"
            onClick={onLinkGoogle}
            className={`${BUTTON_CLASS} w-full sm:w-auto`}
          >
            Link Google account
          </Button>
        )}

        {profile.hasGoogle && onRequestUnlinkGoogle && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy || !profile.canUnlinkGoogle}
            busy={isActionBusy('unlink-google')}
            busyLabel="Unlinking…"
            onClick={onRequestUnlinkGoogle}
            aria-describedby={!profile.canUnlinkGoogle ? unlinkHelpId : undefined}
            className={`${BUTTON_CLASS} w-full sm:w-auto`}
          >
            Unlink Google
          </Button>
        )}

        <Button
          type="button"
          variant="secondary"
          size="sm"
          leadingIcon={<LogOut className="w-4 h-4" />}
          disabled={busy}
          busy={isActionBusy('sign-out')}
          busyLabel="Signing out…"
          onClick={onSignOut}
          className={`${BUTTON_CLASS} w-full sm:w-auto`}
        >
          Sign out
        </Button>
      </div>

      {profile.hasGoogle && onRequestUnlinkGoogle && !profile.canUnlinkGoogle && (
        <p
          id={unlinkHelpId}
          className="text-xs text-[var(--ink-muted)] leading-relaxed break-words [overflow-wrap:anywhere]"
        >
          {profile.identitiesKnown
            ? 'To unlink Google, first link and confirm another sign-in method such as email. That way you never lose access to your account.'
            : 'We could not confirm your other sign-in methods yet. Keep Google linked for now and sign in again to refresh your account so you never lose access.'}
        </p>
      )}
    </section>
  );
}
