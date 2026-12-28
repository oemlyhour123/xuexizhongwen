import { BookOpen, Download, HardDrive, Lock } from 'lucide-react';
import { useId } from 'react';
import type { StudyDataSummary } from '../../lib/studyDataSummary.ts';
import { Button } from '../ui/Button.tsx';
import { InlineNotice } from '../ui/InlineNotice.tsx';
import { StatusLine } from '../ui/StatusLine.tsx';

export interface StudyDataSummaryCardProps {
  /** Pure, deduplicated summary computed from local study tables. */
  summary: StudyDataSummary;
  /** Whether the learner is currently signed in to an optional cloud account. */
  isSignedIn?: boolean;
  /** ISO timestamp of the last successful sync (only shown while signed in). */
  lastSyncedAt?: string | null;
  /** Number of local changes waiting to sync. */
  dirtyCount?: number;
  /** Opens the encrypted backup section or dialog. */
  onOpenBackup?: () => void;
  className?: string;
}

const CARD_CLASS = 'rounded-[16px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5';
const BUTTON_CLASS = 'min-h-[44px] motion-reduce:transition-none';

interface CountTile {
  key: string;
  label: string;
  value: string;
  valueSuffix?: string;
  hint: string;
}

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

function toDisplayCount(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return String(Math.max(0, Math.trunc(value)));
}

export function StudyDataSummaryCard({
  summary,
  isSignedIn = false,
  lastSyncedAt = null,
  dirtyCount = 0,
  onOpenBackup,
  className = '',
}: StudyDataSummaryCardProps) {
  const baseId = useId();
  const headingId = `${baseId}-heading`;

  const bookLabel = summary.currentBookLabel.trim() || 'Choose a textbook';
  const lessonLabel = summary.currentLessonLabel.trim() || 'No lesson selected';

  const syncedLabel = isSignedIn ? formatSyncTimestamp(lastSyncedAt) : null;
  const dirty = Number.isFinite(dirtyCount) ? Math.max(0, Math.trunc(dirtyCount)) : 0;
  const dirtyText = dirty > 0 ? `${dirty} change${dirty === 1 ? '' : 's'} waiting to sync` : '';
  const syncBase = syncedLabel ? `Last synced ${syncedLabel}` : 'Not synced yet';
  const syncMessage = isSignedIn
    ? `Signed in · ${syncBase}${dirtyText ? ` · ${dirtyText}` : ''}`
    : 'Local only on this device — sign in to sync your study progress across devices.';
  const syncTone = isSignedIn && dirty > 0 ? 'info' : 'neutral';

  const checkedCount = toDisplayCount(summary.prereqsCheckedCount);
  const knownCount = toDisplayCount(summary.prereqsKnownCount);

  const tiles: CountTile[] = [
    {
      key: 'fsrs',
      label: 'FSRS Enrolled',
      value: toDisplayCount(summary.fsrsEnrolledCount),
      hint: 'Active review cards',
    },
    {
      key: 'recognition',
      label: 'Recognition Mastered',
      value: toDisplayCount(summary.recognitionMasteredCount),
      hint: 'Reading cards at mastery',
    },
    {
      key: 'writing',
      label: 'Writing Mastered',
      value: toDisplayCount(summary.writingMasteredCount),
      hint: 'Writing cards at mastery',
    },
    {
      key: 'foundations',
      label: 'Foundations Checked / Known',
      value: knownCount,
      valueSuffix: 'known',
      hint: `${checkedCount} checked`,
    },
    {
      key: 'quiz',
      label: 'Quiz Attempts',
      value: toDisplayCount(summary.quizAttemptsCount),
      hint: 'Saved quiz attempts',
    },
    {
      key: 'zaoju',
      label: 'Active 造句',
      value: toDisplayCount(summary.activeZaojuCount),
      hint: 'Sentences not deleted',
    },
    {
      key: 'activity',
      label: 'Activity Logs',
      value: toDisplayCount(summary.activityLogCount),
      hint: 'Saved activity entries',
    },
  ];

  return (
    <section
      aria-labelledby={headingId}
      className={`${CARD_CLASS} space-y-4 ${className}`}
    >
      <div className="flex items-start gap-3">
        <span
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]"
          aria-hidden="true"
        >
          <BookOpen className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <h3
            id={headingId}
            className="text-base sm:text-[1.0625rem] font-semibold leading-snug text-[var(--ink)]"
          >
            Study data summary
          </h3>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)] leading-relaxed">
            What is saved for your current study, and what stays private to this device.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5">
          <div className="min-w-0 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">Current textbook</div>
            <div className="mt-0.5 text-sm font-semibold leading-snug text-[var(--ink)] break-words [overflow-wrap:anywhere]">
              {bookLabel}
            </div>
          </div>
          <div className="min-w-0 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">Current lesson</div>
            <div className="mt-0.5 text-sm font-semibold leading-snug text-[var(--ink)] break-words [overflow-wrap:anywhere]">
              {lessonLabel}
            </div>
          </div>
        </div>
        <p className="flex items-start gap-2 text-xs text-[var(--ink-muted)] leading-relaxed">
          <HardDrive className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Active book and last lesson are a local navigation preference — they stay on this
            device and are not synced.
          </span>
        </p>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-2.5">
        {tiles.map((tile) => (
          <div
            key={tile.key}
            className="min-w-0 rounded-[12px] border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2.5"
          >
            <dt className="text-xs font-medium leading-snug text-[var(--ink-muted)] break-words">
              {tile.label}
            </dt>
            <dd className="mt-1 min-w-0">
              <span className="block text-xl sm:text-2xl font-semibold leading-tight tracking-tight text-[var(--ink)] tabular-nums break-words [overflow-wrap:anywhere]">
                {tile.value}
                {tile.valueSuffix && (
                  <span className="ml-1 text-xs font-medium tracking-normal text-[var(--ink-muted)]">
                    {tile.valueSuffix}
                  </span>
                )}
              </span>
              <span className="mt-0.5 block text-xs leading-snug text-[var(--ink-muted)] break-words">
                {tile.hint}
              </span>
            </dd>
          </div>
        ))}
      </dl>

      {summary.quarantinedCount > 0 && (
        <InlineNotice tone="warning" title="Quarantined cards kept safe">
          {toDisplayCount(summary.quarantinedCount)} card
          {summary.quarantinedCount === 1 ? '' : 's'} with unrecognized IDs{' '}
          {summary.quarantinedCount === 1 ? 'is' : 'are'} safely quarantined and excluded from
          active reviews. Nothing was deleted.
        </InlineNotice>
      )}

      <StatusLine
        tone={syncTone}
        message={
          <span className="break-words [overflow-wrap:anywhere]">{syncMessage}</span>
        }
      />

      <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 sm:p-4 space-y-2">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
          <Lock className="w-4 h-4 shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
          Private on this device
        </h4>
        <p className="text-xs text-[var(--ink-secondary-text)] leading-relaxed">
          These items stay in this browser and are never uploaded to your account or cloud sync:
        </p>
        <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--ink-secondary-text)] leading-relaxed marker:text-[var(--ink-muted)]">
          <li>Publisher PDFs</li>
          <li>Microphone shadowing recordings</li>
          <li>AI API keys & endpoints</li>
          <li>WebDAV backup passwords & endpoints</li>
          <li>Local active-book navigation preference</li>
        </ul>
      </div>

      {onOpenBackup && (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
            Move or restore your study data with a passphrase-encrypted backup file.
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leadingIcon={<Download className="w-4 h-4" />}
            onClick={onOpenBackup}
            className={`${BUTTON_CLASS} w-full sm:w-auto shrink-0`}
          >
            Open Encrypted Backup
          </Button>
        </div>
      )}
    </section>
  );
}
