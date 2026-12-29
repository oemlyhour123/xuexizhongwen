import { Check, CheckCircle2, ChevronRight } from 'lucide-react';
import type { CSSProperties } from 'react';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import type { StepEvidence, StudyStep } from '../../lib/studyEvidence.ts';
import { SealStamp } from '../SealStamp.tsx';

export interface StudyStepRowProps {
  /** Step evidence computed by `studyEvidence.ts` — the single source of truth. */
  evidence: StepEvidence;
  /** 1-based position of this stage in the ordered lesson study path. */
  stepNumber: number;
  /** Volume accent token base, e.g. `--book-1`..`--book-5`. Defaults to `--accent`. */
  accentVar?: string;
  /** Script preference for the Chinese stage label and the earned seal. */
  scriptMode?: ScriptMode;
  /** Called when the learner activates the row. */
  onSelect: (step: StudyStep) => void;
  className?: string;
}

const DEFAULT_ACCENT_VAR = '--accent';
const ACCENT_VAR_PATTERN = /^--[a-zA-Z0-9-]+$/;

/** Plain-English meanings for the authored Chinese seal labels (SealStamp renders as `role="img"`). */
const SEAL_ARIA_LABELS: Readonly<Record<string, string>> = {
  已备: 'Prepared',
  已读: 'Read and listened',
  写会: 'Writing mastered',
  已练: 'Practiced',
  优秀: 'Excellent quiz result',
  完成: 'Quiz completed',
};

function resolveAccentVar(accentVar: string | undefined): string {
  if (!accentVar || !ACCENT_VAR_PATTERN.test(accentVar)) return DEFAULT_ACCENT_VAR;
  return accentVar;
}

function getSealAriaLabel(sealLabel: string): string {
  return `Earned seal: ${SEAL_ARIA_LABELS[sealLabel] ?? sealLabel}`;
}

function formatProgressCount(
  completedCount: number | undefined,
  totalCount: number | undefined
): string | null {
  if (typeof completedCount !== 'number' || !Number.isFinite(completedCount)) return null;
  if (typeof totalCount !== 'number' || !Number.isFinite(totalCount)) return null;
  return `${completedCount} / ${totalCount}`;
}

/**
 * Presentational row for one stage of a lesson study path.
 * Renders strictly from `StepEvidence` — no progress calculation, persistence, or side effects
 * beyond invoking `onSelect` with the stage identifier. Returns `null` for `not-applicable`
 * stages (for example the Book 5-only Output stage on Books 1–4).
 */
export function StudyStepRow({
  evidence,
  stepNumber,
  accentVar = DEFAULT_ACCENT_VAR,
  scriptMode,
  onSelect,
  className = '',
}: StudyStepRowProps) {
  if (evidence.status === 'not-applicable') return null;

  const { status, recommended } = evidence;
  const isComplete = status === 'complete';
  const isInProgress = status === 'in-progress';
  const safeAccentVar = resolveAccentVar(accentVar);

  const accentStyle = {
    '--step-accent': `var(${safeAccentVar})`,
    '--step-accent-fill': `var(${safeAccentVar}-fill, var(--accent-fill))`,
    '--step-accent-text': `var(${safeAccentVar}-text, var(--accent-text))`,
    '--step-accent-soft': `var(${safeAccentVar}-soft, var(--accent-soft))`,
  } as CSSProperties;

  const zhLabel = scriptMode ? formatScript(evidence.zhLabel, scriptMode) : evidence.zhLabel;
  const zhLang = scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans';
  const progressCountLabel = formatProgressCount(
    evidence.completedCount,
    evidence.totalCount
  );

  const surfaceClass = recommended
    ? 'border-[var(--step-accent)] bg-[var(--surface)] hover:border-[var(--step-accent-fill)]'
    : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--step-accent)] hover:bg-[var(--surface-raised)]';

  const indicatorClass = isComplete
    ? 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]'
    : recommended || isInProgress
      ? 'border-[var(--step-accent)] bg-[var(--surface)] text-[var(--step-accent-text)]'
      : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-secondary-text)] group-hover:border-[var(--step-accent)] group-hover:text-[var(--step-accent-text)]';

  const ctaClass = recommended
    ? 'bg-[var(--accent-fill)] text-[var(--ink-on-fill)]'
    : 'text-[var(--ink-secondary-text)] group-hover:bg-[var(--step-accent-soft)] group-hover:text-[var(--step-accent-text)]';

  return (
    <button
      type="button"
      onClick={() => onSelect(evidence.step)}
      aria-current={evidence.recommended ? 'step' : undefined}
      data-step={evidence.step}
      data-status={status}
      data-recommended={evidence.recommended ? 'true' : undefined}
      style={accentStyle}
      className={`group relative flex min-h-[60px] w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border px-3 py-3 text-left transition-[background-color,border-color] duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] motion-reduce:transition-none sm:px-4 ${surfaceClass} ${className}`}
    >
      {recommended && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-2 left-0 w-1 rounded-r-full bg-[var(--step-accent)]"
        />
      )}

      {/* Step number or completion glyph */}
      <span
        aria-hidden="true"
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-sm font-semibold tabular-nums transition-[background-color,border-color,color] duration-[var(--dur-fast)] ease-[var(--ease-out)] motion-reduce:transition-none ${indicatorClass}`}
      >
        {isComplete ? <CheckCircle2 className="h-5 w-5" strokeWidth={2.25} /> : stepNumber}
      </span>

      {/* Stage label, non-color-only state badges, and evidence detail */}
      <span className="flex min-w-0 shrink grow basis-[10rem] flex-col gap-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            lang={zhLang}
            className="font-songti text-base font-semibold leading-snug tracking-normal text-[var(--ink)]"
          >
            {zhLabel}
          </span>
          <span className="text-sm font-semibold leading-snug text-[var(--ink-secondary-text)]">
            {evidence.label}
          </span>
          {recommended && (
            <span className="inline-flex items-center rounded-full bg-[var(--step-accent-soft)] px-2 py-0.5 text-xs font-semibold leading-tight text-[var(--step-accent-text)]">
              Next
            </span>
          )}
          {isComplete && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--jade-soft)] px-2 py-0.5 text-xs font-semibold leading-tight text-[var(--jade-text)]">
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Completed
            </span>
          )}
          {isInProgress && (
            <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-xs font-semibold leading-tight text-[var(--step-accent-text)]">
              <span className="inline-flex items-center gap-1">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--step-accent)]"
                />
                In progress
              </span>
              {progressCountLabel && (
                <span className="font-medium tabular-nums text-[var(--ink-secondary-text)]">
                  · {progressCountLabel}
                </span>
              )}
            </span>
          )}
        </span>
        <span className="max-w-[60ch] break-words text-xs leading-relaxed tabular-nums text-[var(--ink-secondary-text)]">
          {evidence.detail}
        </span>
      </span>

      {/* Earned seal + responsive action cue; wraps beneath the copy on narrow phones */}
      <span className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-x-2 gap-y-1.5">
        {evidence.sealLabel && (
          <SealStamp
            label={evidence.sealLabel}
            size="sm"
            scriptMode={scriptMode}
            ariaLabel={getSealAriaLabel(evidence.sealLabel)}
            className="shrink-0"
          />
        )}
        <span
          className={`inline-flex min-h-[28px] items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold leading-tight transition-[background-color,color] duration-[var(--dur-fast)] ease-[var(--ease-out)] motion-reduce:transition-none ${ctaClass}`}
        >
          {evidence.ctaLabel}
          <ChevronRight
            className="h-4 w-4 shrink-0 transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out)] group-hover:translate-x-0.5 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </span>
      </span>
    </button>
  );
}
