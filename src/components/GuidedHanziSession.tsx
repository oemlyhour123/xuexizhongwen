import { Volume2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { playMandarinAudio, stopAllAudio } from '../lib/audio.ts';
import { useRecallAutoplay } from '../lib/useRecallAutoplay.ts';
import type { AppSettings } from '../lib/db.ts';
import type { GuidedPracticeStep } from '../lib/hanziGuidedPractice.ts';
import { GuidedBuildStep } from './GuidedBuildStep.tsx';
import { GuidedTraceStep, type GuidedPaperSummary, type GuidedRecallSummary } from './GuidedTraceStep.tsx';
import { SealStamp } from './SealStamp.tsx';
import { Button, IconButton, ProgressLine } from './ui/index.ts';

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


function CompoundText({ step }: { step: GuidedPracticeStep }) {
  return (
    <>
      {Array.from(step.contextWord).map((ch, i) => {
        const key = `${ch}-${i}`;
        if (ch !== step.item.char) return <span key={key}>{ch}</span>;
        return step.kind === 'trace' ? (
          <span
            key={key}
            className="text-[var(--accent-text)] underline decoration-[var(--accent)] underline-offset-[6px]"
          >
            {ch}
          </span>
        ) : (
          <span
            key={key}
            aria-label="blank character"
            className="inline-block min-w-[1.05em] border-b-2 border-[var(--border-strong)] text-center text-[var(--ink-muted)]"
          >
            ＿
          </span>
        );
      })}
    </>
  );
}

export function GuidedHanziSession({
  steps,
  lessonTitle,
  theme,
  voiceGender,
  toneColors,
  desiredRetention,
  onExit,
  onRecallSaved,
}: GuidedHanziSessionProps) {
  const [index, setIndex] = useState(0);
  const [recallSummaries, setRecallSummaries] = useState<GuidedRecallSummary[]>([]);
  const [paperSummaries, setPaperSummaries] = useState<GuidedPaperSummary[]>([]);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const activeStep = index < steps.length ? steps[index] : null;
  const activeStepId = activeStep?.id;
  const activeWord = activeStep?.contextWord;

  const {
    notifyManualPlayback: notifyGuidedManualPlayback,
    cancelPendingAutoplay: cancelGuidedAutoplay,
  } = useRecallAutoplay({
    enabled: Boolean(activeStepId && activeWord),
    occurrenceKey: activeStepId && activeWord ? `${activeStepId}::${activeWord}` : null,
    play: (onBlocked) => {
      if (!activeWord) return;
      void playMandarinAudio({
        text: activeWord,
        voice: voiceGender,
        ...(activeStep?.contextPinyin ? { expectedPinyin: activeStep.contextPinyin } : {}),
        preferNeural: true,
        strictCompleteWord: true,
        silentOnAutoplayBlock: true,
        onAutoplayBlocked: onBlocked,
      });
    },
  });

  const handleExit = useCallback(() => {
    cancelGuidedAutoplay();
    stopAllAudio();
    onExit();
  }, [cancelGuidedAutoplay, onExit]);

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

  // Keep heading focus strictly independent from audio cleanup.
  useEffect(() => {
    if (steps.length === 0) return;
    const frame = window.requestAnimationFrame(() => {
      headingRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeStepId, steps.length]);

  const handleAdvance = useCallback(() => setIndex((i) => i + 1), []);
  const handleRecallSaved = useCallback(
    (summary: GuidedRecallSummary) => {
      setRecallSummaries((prev) => {
        const at = prev.findIndex((entry) => entry.char === summary.char);
        if (at === -1) return [...prev, summary];
        const next = [...prev];
        next[at] = summary;
        return next;
      });
      onRecallSaved?.(summary);
    },
    [onRecallSaved]
  );

  const handlePaperChecked = useCallback((summary: GuidedPaperSummary) => {
    setPaperSummaries((prev) => [...prev, summary]);
  }, []);

  if (steps.length === 0) {
    return (
      <div data-guided-stage="true" className="max-w-xl mx-auto py-6">
        <div className="editorial-sheet rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 text-center space-y-5">
          <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
            No guided practice steps are queued for this lesson yet.
          </p>
          <Button variant="primary" size="lg" fullWidth onClick={handleExit}>
            Return to Hanzi Lab
          </Button>
        </div>
      </div>
    );
  }

  if (index >= steps.length) {
    return (
      <div data-guided-stage="true" className="max-w-xl mx-auto py-6">
        <div className="editorial-sheet rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 text-center space-y-6">
          {recallSummaries.length > 0 && (
            <div className="flex justify-center">
              <SealStamp label="写会" size="md" animate variant="solid" />
            </div>
          )}
          <div className="space-y-1.5">
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="font-songti text-2xl sm:text-3xl font-semibold text-[var(--ink)] outline-none"
            >
              Guided session complete
            </h2>
            <p className="text-sm text-[var(--ink-muted)]">{lessonTitle}</p>
          </div>
          {recallSummaries.length > 0 && (
            <section aria-label="Verified writing" className="divide-y divide-[var(--divider)] border-y border-[var(--divider)] text-left">
              <h3 className="px-1 py-2 text-sm font-semibold">Verified writing</h3>
              {recallSummaries.map((entry) => (
                <div
                  key={entry.char}
                  className="py-3 px-1 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      lang="zh-Hans"
                      className="font-hanzi text-2xl font-semibold shrink-0 text-[var(--ink)]"
                    >
                      {entry.char}
                    </span>
                    <div className="min-w-0">
                      <p className="font-pinyin text-sm text-[var(--ink-secondary-text)] truncate">
                        {entry.pinyin}
                      </p>
                      <p className="text-xs text-[var(--ink-muted)]">
                        {entry.mistakes === 0
                          ? 'No mistakes'
                          : `${entry.mistakes} ${entry.mistakes === 1 ? 'mistake' : 'mistakes'}`}
                        {entry.hintsUsed > 0
                          ? ` · ${entry.hintsUsed} ${entry.hintsUsed === 1 ? 'hint' : 'hints'}`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                    Next in {entry.nextInterval}
                  </span>
                </div>
              ))}
            </section>
          )}
          {paperSummaries.length > 0 && (
            <section aria-label="Paper self-check" className="divide-y divide-[var(--divider)] border-y border-[var(--divider)] text-left">
              <h3 className="px-1 py-2 text-sm font-semibold">Paper self-check (no FSRS credit)</h3>
              {paperSummaries.map((entry) => (
                <div key={entry.char} className="flex items-center gap-3 px-1 py-3">
                  <span lang="zh-Hans" className="font-hanzi text-2xl font-semibold">{entry.char}</span>
                  <span lang="zh-Latn" className="font-pinyin text-sm">{entry.pinyin}</span>
                  <span className="ml-auto text-xs text-[var(--ink-muted)]">
                    {entry.outcome === 'good' ? 'Self-checked' : 'Practice again'}
                  </span>
                </div>
              ))}
            </section>
          )}
          <Button variant="primary" size="lg" fullWidth onClick={handleExit}>
            Return to Hanzi Lab
          </Button>
        </div>
      </div>
    );
  }

  const step = steps[index];
  const headline =
    step.kind === 'build'
      ? `Build the character for “${step.contextGloss}”`
      : step.kind === 'trace'
        ? `Trace the character for “${step.contextGloss}”`
        : `Write the character for “${step.contextGloss}”`;

  return (
    <div data-guided-stage="true" className="guided-focus-session max-w-xl mx-auto space-y-3 pb-4">
      {/* Calm immersive top bar */}
      <div className="sticky top-0 z-20 pt-1">
        <div className="rounded-[14px] border border-[var(--border)] bg-[var(--glass-bg)] backdrop-blur-md studio-glass-edge px-2 py-1 grid grid-cols-[44px_1fr] gap-3 items-center">
          <IconButton label="Exit guided practice" variant="quiet" onClick={handleExit}>
            <X className="w-5 h-5" aria-hidden="true" />
          </IconButton>
          <ProgressLine value={index} max={steps.length} label="Guided practice progress"
            size="thin" colorVar="--accent-fill" />
        </div>
      </div>

      {/* Focused prompt header */}
      <div
        key={step.id + '-prompt'}
        className="card-swap-enter editorial-sheet rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 space-y-1 text-center"
      >
        <div className="flex items-center justify-center gap-2">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="text-base font-semibold leading-snug text-[var(--ink)] outline-none"
          >
            {headline}
          </h2>
          <IconButton
            label="Play word audio"
            variant="quiet"
            data-recall-replay="true"
            onClick={() => {
              notifyGuidedManualPlayback();
              void playMandarinAudio({
                text: step.contextWord,
                voice: voiceGender,
                expectedPinyin: step.contextPinyin,
                preferNeural: true,
                strictCompleteWord: true,
              });
            }}
          >
            <Volume2 className="w-5 h-5 text-[var(--accent-text)]" aria-hidden="true" />
          </IconButton>
        </div>

        <p
          lang="zh-Hans"
          className="font-hanzi text-3xl sm:text-4xl font-semibold tracking-[0.08em] leading-tight text-[var(--ink)]"
        >
          <CompoundText step={step} />
        </p>

        {step.kind !== 'recall' && (
          <p lang="zh-Latn" className="font-pinyin text-sm text-[var(--ink-muted)]">
            {step.contextPinyin}
          </p>
        )}
      </div>

      {step.kind === 'build' && step.puzzle ? (
        <GuidedBuildStep
          key={step.id + '-body'}
          puzzle={step.puzzle}
          voiceGender={voiceGender}
          toneColors={toneColors}
          onAdvance={handleAdvance}
        />
      ) : (
        <GuidedTraceStep
          key={step.id + '-body'}
          kind={step.kind === 'recall' ? 'recall' : 'trace'}
          item={step.item}
          contextWord={step.contextWord}
          contextPinyin={step.contextPinyin}
          theme={theme}
          voiceGender={voiceGender}
          desiredRetention={desiredRetention}
          onStepComplete={cancelGuidedAutoplay}
          onRecallSaved={handleRecallSaved}
          onPaperChecked={handlePaperChecked}
          onAdvance={handleAdvance}
        />
      )}
    </div>
  );
}
