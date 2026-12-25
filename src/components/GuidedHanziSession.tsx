import { Volume2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { playMandarinAudio, stopAllAudio } from '../lib/audio.ts';
import type { AppSettings } from '../lib/db.ts';
import type { GuidedPracticeStep } from '../lib/hanziGuidedPractice.ts';
import { GuidedBuildStep } from './GuidedBuildStep.tsx';
import { GuidedTraceStep, type GuidedRecallSummary } from './GuidedTraceStep.tsx';
import { SealStamp } from './SealStamp.tsx';

export interface GuidedHanziSessionProps {
  steps: GuidedPracticeStep[];
  lessonTitle: string;
  theme: AppSettings['theme'];
  voiceGender: AppSettings['voiceGender'];
  toneColors: boolean;
  desiredRetention: number;
  onExit: () => void;
  onRecallSaved?: (summary: GuidedRecallSummary) => void;
}

const STAGE_PILL: Record<GuidedPracticeStep['kind'], { label: string; className: string }> = {
  build: { label: 'Build', className: 'bg-[var(--accent-soft)] text-[var(--accent-text)]' },
  trace: { label: 'Trace', className: 'bg-[var(--jade-soft)] text-[var(--jade-text)]' },
  recall: { label: 'Recall', className: 'bg-[var(--mastery-gold-soft)] text-[var(--mastery-gold-text)]' },
};

function CompoundText({ step }: { step: GuidedPracticeStep }) {
  return (
    <>
      {Array.from(step.contextWord).map((ch, i) => {
        const key = `${ch}-${i}`;
        if (ch !== step.item.char) return <span key={key}>{ch}</span>;
        return step.kind === 'trace' ? (
          <span key={key} className="text-[var(--seal-text)] underline decoration-[var(--seal)]/60 underline-offset-4">{ch}</span>
        ) : (
          <span key={key} className="inline-block min-w-[1em] border-b-2 border-[var(--border)] text-center text-[var(--ink-muted)]">＿</span>
        );
      })}
    </>
  );
}

export function GuidedHanziSession({
  steps, lessonTitle, theme, voiceGender, toneColors, desiredRetention, onExit, onRecallSaved,
}: GuidedHanziSessionProps) {
  const [index, setIndex] = useState(0);
  const [recallSummaries, setRecallSummaries] = useState<GuidedRecallSummary[]>([]);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const handleExit = useCallback(() => { stopAllAudio(); onExit(); }, [onExit]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('[role="dialog"]')) return;
      event.preventDefault();
      handleExit();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleExit]);

  useEffect(() => () => stopAllAudio(), []);

  const activeStep = index < steps.length ? steps[index] : null;
  const activeStepId = activeStep?.id;
  const activeWord = activeStep?.contextWord;
  useEffect(() => {
    if (!activeStepId || !activeWord) return;
    void playMandarinAudio({ text: activeWord, voice: voiceGender, silentOnAutoplayBlock: true });
    // Move focus to the step heading so screen readers & keyboard users stay oriented.
    const frame = window.requestAnimationFrame(() => {
      headingRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeStepId, activeWord, voiceGender]);

  const handleAdvance = useCallback(() => setIndex((i) => i + 1), []);
  const handleRecallSaved = useCallback((summary: GuidedRecallSummary) => {
    setRecallSummaries((prev) => {
      const at = prev.findIndex((entry) => entry.char === summary.char);
      if (at === -1) return [...prev, summary];
      const next = [...prev];
      next[at] = summary;
      return next;
    });
    onRecallSaved?.(summary);
  }, [onRecallSaved]);

  if (steps.length === 0) {
    return (
      <div className="max-w-xl mx-auto">
        <div className="editorial-sheet rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 text-center space-y-4">
          <p className="text-sm text-[var(--ink-muted)]">No guided practice steps are queued for this lesson yet.</p>
          <button type="button" onClick={handleExit} className="min-h-[48px] w-full sm:w-auto px-5 rounded-xl bg-[var(--jade-fill)] text-white text-sm font-semibold inline-flex items-center justify-center transition-colors hover:opacity-95">
            Back to Hanzi Lab
          </button>
        </div>
      </div>
    );
  }

  if (index >= steps.length) {
    return (
      <div className="max-w-xl mx-auto">
        <div className="editorial-sheet rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 text-center space-y-5">
          <SealStamp label="写会" size="md" animate variant="solid" />
          <div className="space-y-1">
            <h2 ref={headingRef} tabIndex={-1} className="font-songti text-xl sm:text-2xl font-bold text-[var(--ink)] outline-none">
              Guided session complete
            </h2>
            <p className="text-sm text-[var(--ink-muted)]">{lessonTitle}</p>
          </div>
          {recallSummaries.length > 0 && (
            <div className="grid gap-2 text-left">
              {recallSummaries.map((entry) => (
                <div key={entry.char} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 flex items-center gap-3">
                  <span className="font-hanzi text-2xl font-bold shrink-0 text-[var(--ink)]">{entry.char}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-xs text-[var(--ink-muted)]">{entry.pinyin} · {entry.gloss}</p>
                    <p className="text-[0.6875rem] text-[var(--ink-muted)]">
                      {entry.mistakes} {entry.mistakes === 1 ? 'mistake' : 'mistakes'} · {entry.hintsUsed} {entry.hintsUsed === 1 ? 'hint' : 'hints'} · next in {entry.nextInterval}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
          <button type="button" onClick={handleExit} className="min-h-[48px] w-full px-5 rounded-xl bg-[var(--jade-fill)] text-white text-sm font-semibold inline-flex items-center justify-center transition-colors hover:opacity-95">
            Back to Hanzi Lab
          </button>
        </div>
      </div>
    );
  }

  const step = steps[index];
  const progress = steps.length > 0 ? Math.min(1, index / steps.length) : 0;
  const stage = STAGE_PILL[step.kind];
  const headline =
    step.kind === 'build'
      ? `Build the hanzi in "${step.contextGloss}"`
      : step.kind === 'trace'
        ? `Trace the character for "${step.contextGloss}"`
        : `Write the hanzi in "${step.contextGloss}"`;

  return (
    <div className="max-w-xl mx-auto space-y-3 pb-6">
      <div className="sticky top-0 z-20 rounded-2xl border border-[var(--border)] bg-[var(--surface)]/92 backdrop-blur-md studio-glass-edge px-3 py-1.5 flex items-center gap-3">
        <button type="button" onClick={handleExit} aria-label="Exit guided practice" className="min-h-[44px] min-w-[44px] shrink-0 inline-flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors">
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
        <div className="flex-1 min-w-0">
          <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
            <div className="h-full w-full origin-left rounded-full bg-[var(--jade-fill)] transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none" style={{ transform: `scaleX(${progress})` }} />
          </div>
        </div>
        <span className={`shrink-0 px-2 py-0.5 rounded-full text-[0.6875rem] font-semibold ${stage.className}`}>{stage.label}</span>
        <span className="shrink-0 text-[0.6875rem] sm:text-xs font-mono tabular-nums text-[var(--ink-muted)]">{index + 1} / {steps.length}</span>
      </div>

      <div key={step.id} className="card-swap-enter editorial-sheet rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 sm:p-4 space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h2 ref={headingRef} tabIndex={-1} className="text-sm sm:text-base font-semibold leading-snug text-[var(--ink)] outline-none">
              {headline}
            </h2>
            {step.kind !== 'recall' && (
              <p className="font-mono text-xs text-[var(--ink-muted)]">{step.contextPinyin}</p>
            )}
          </div>
          <button type="button" onClick={() => void playMandarinAudio({ text: step.contextWord, voice: voiceGender })} aria-label="Play word audio" className="min-h-[44px] min-w-[44px] shrink-0 inline-flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--accent-text)] hover:bg-[var(--surface-muted)] transition-colors">
            <Volume2 className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <p className="font-hanzi text-2xl sm:text-3xl font-bold tracking-[0.08em] leading-none text-[var(--ink)]">
          <CompoundText step={step} />
        </p>
      </div>
      {step.kind === 'build' && step.puzzle ? (
        <GuidedBuildStep key={step.id} puzzle={step.puzzle} voiceGender={voiceGender} toneColors={toneColors} onAdvance={handleAdvance} />
      ) : (
        <GuidedTraceStep
          key={step.id} kind={step.kind === 'recall' ? 'recall' : 'trace'} item={step.item}
          contextWord={step.contextWord} theme={theme} voiceGender={voiceGender}
          desiredRetention={desiredRetention} onRecallSaved={handleRecallSaved} onAdvance={handleAdvance}
        />
      )}
    </div>
  );
}
