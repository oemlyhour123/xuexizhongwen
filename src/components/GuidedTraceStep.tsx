import { resolveAssistedReviewOutcome } from '../lib/focusReview.ts';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Lightbulb,
  Loader2,
  PenTool,
  Play,
  RotateCcw,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getHanziLexemeId } from '../data/curriculum.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import { recordStrokePracticeResult, type AppSettings } from '../lib/db.ts';
import { offlineCharDataLoader } from '../lib/hanziLoader.ts';
import { createHanziWriterHost, type HanziWriterHost } from '../lib/hanziWriterHost.ts';
import {
  computeResponsiveCanvasSize,
  getStrokeDrawingWidth,
  getStrokeLeniency,
  readPenOnlyPreference,
  shouldBlockNonPenEvent,
  writePenOnlyPreference,
  WRITING_PREFS_EVENT,
} from '../lib/strokeCalibration.ts';
import type { HanziItem } from '../types/curriculum.ts';
import { StrokeGuideOverlay } from './StrokeGuideOverlay.tsx';
import { resolveCanvasPalette } from './StrokeQuizCanvas.tsx';
import { Button, InlineNotice } from './ui/index.ts';

export interface GuidedRecallSummary {
  char: string;
  pinyin: string;
  gloss: string;
  mistakes: number;
  hintsUsed: number;
  nextInterval: string;
}

export interface GuidedPaperSummary {
  char: string;
  pinyin: string;
  outcome: 'good' | 'again';
}

export interface GuidedTraceStepProps {
  kind: 'trace' | 'recall';
  item: HanziItem;
  contextWord: string;
  /** Active reading pinyin for the context word (polyphone-safe). */
  contextPinyin?: string;
  theme: AppSettings['theme'];
  voiceGender: AppSettings['voiceGender'];
  desiredRetention: number;
  onStepComplete?: () => void;
  onRecallSaved?: (summary: GuidedRecallSummary) => void;
  onPaperChecked: (summary: GuidedPaperSummary) => void;
  onAdvance: () => void;
}

type StepPhase = 'drawing' | 'saving' | 'saved' | 'save-error' | 'load-error';

export function GuidedTraceStep({
  kind,
  item,
  contextWord,
  contextPinyin,
  theme,
  voiceGender,
  desiredRetention,
  onStepComplete,
  onRecallSaved,
  onPaperChecked,
  onAdvance,
}: GuidedTraceStepProps) {
  const [systemDark, setSystemDark] = useState(false);
  const isDark = theme === 'dark' || (theme === 'system' && systemDark);
  const palette = resolveCanvasPalette(isDark);

  const [medians, setMedians] = useState<number[][][] | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);
  const [currentStrokeIdx, setCurrentStrokeIdx] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [phase, setPhase] = useState<StepPhase>('drawing');
  const paperPanelRef = useRef<HTMLDivElement>(null);
  const [paperStep, setPaperStep] = useState<'write' | 'compare' | 'good' | 'again' | null>(null);
  const [showRecallGuide, setShowRecallGuide] = useState(false);
  const [canvasSize, setCanvasSize] = useState(260);
  const [statusText, setStatusText] = useState('');
  const [savedInterval, setSavedInterval] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [quizNonce, setQuizNonce] = useState(0);
  const [penOnly, setPenOnly] = useState<boolean>(() => readPenOnlyPreference());

  const done = phase === 'saving' || phase === 'saved' || phase === 'save-error';

  const canvasBoxRef = useRef<HTMLDivElement>(null);
  const writerElRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HanziWriterHost | null>(null);
  const runIdRef = useRef(0);
  const paletteRef = useRef(palette);
  paletteRef.current = palette;
  const pointerTypeRef = useRef<string | undefined>(undefined);
  const penOnlyRef = useRef(penOnly);
  const activeQuizLeniencyRef = useRef<number>(getStrokeLeniency());
  const quizActiveRef = useRef(false);
  const strokeIdxRef = useRef(0);
  const strokeCountRef = useRef(0);
  const mistakesRef = useRef(0);
  const hintsRef = useRef(0);
  const canvasSizeRef = useRef(260);
  const startQuizRef = useRef<(startStrokeNum?: number, leniencyOverride?: number) => void>(
    () => {}
  );
  const latestRef = useRef({
    item,
    contextWord,
    contextPinyin,
    voiceGender,
    desiredRetention,
    onStepComplete,
    onRecallSaved,
  });
  latestRef.current = {
    item,
    contextWord,
    contextPinyin,
    voiceGender,
    desiredRetention,
    onStepComplete,
    onRecallSaved,
  };

  useEffect(() => {
    if (theme !== 'system') return;
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const sync = () => setSystemDark(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [theme]);

  useEffect(() => {
    penOnlyRef.current = penOnly;
  }, [penOnly]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => {
      const next = readPenOnlyPreference();
      penOnlyRef.current = next;
      setPenOnly(next);
    };
    sync();
    window.addEventListener(WRITING_PREFS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(WRITING_PREFS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    const w = hostRef.current?.getWriter();
    if (!w) return;
    void w.updateColor('strokeColor', palette.stroke, { duration: 120 });
    void w.updateColor('outlineColor', palette.outline, { duration: 120 });
    void w.updateColor('radicalColor', palette.radical, { duration: 120 });
    void w.updateColor('drawingColor', palette.drawing, { duration: 120 });
    void w.updateColor('highlightColor', palette.drawing, { duration: 120 });
  }, [
    isDark,
    palette.stroke,
    palette.outline,
    palette.radical,
    palette.drawing,
  ]);

  useEffect(() => {
    return () => {
      hostRef.current?.dispose();
      hostRef.current = null;
    };
  }, []);

  const persistRecallResult = useCallback(async (runId: number) => {
    const latest = latestRef.current;
    setPhase('saving');
    setErrorMessage(null);
    setStatusText('Saving writing progress…');
    try {
      const res = await recordStrokePracticeResult(
        getHanziLexemeId(latest.item),
        mistakesRef.current,
        1,
        hintsRef.current,
        latest.desiredRetention
      );
      if (runIdRef.current !== runId) return;
      setSavedInterval(res.nextInterval);
      setPhase('saved');
      setStatusText('Recall complete');
      latestRef.current.onRecallSaved?.({
        char: latest.item.char,
        pinyin: latest.item.pinyin,
        gloss: latest.item.gloss,
        mistakes: mistakesRef.current,
        hintsUsed: hintsRef.current,
        nextInterval: res.nextInterval,
      });
    } catch (err) {
      if (runIdRef.current !== runId) return;
      const msg =
        err instanceof Error ? err.message : 'Progress could not be saved to local storage.';
      setErrorMessage(msg);
      setPhase('save-error');
      setStatusText('Could not save progress. Retry or skip without saving.');
    }
  }, []);

  useEffect(() => {
    const el = writerElRef.current;
    if (!el) return;
    const runId = ++runIdRef.current;
    const currentPalette = paletteRef.current;
    const box = canvasBoxRef.current;
    const initialSize = computeResponsiveCanvasSize(
      box?.clientWidth ?? canvasSizeRef.current,
      440,
      180
    );

    setMedians(null);
    setStrokeCount(0);
    setCurrentStrokeIdx(0);
    setMistakes(0);
    setHintsUsed(0);
    setPhase('drawing');
    setShowRecallGuide(false);
    setSavedInterval(null);
    setErrorMessage(null);
    setStatusText(
      kind === 'trace'
        ? 'Trace each stroke in order.'
        : 'Write from memory — tap Hint if you need a stroke cue.'
    );
    canvasSizeRef.current = initialSize;
    setCanvasSize(initialSize);
    strokeIdxRef.current = 0;
    strokeCountRef.current = 0;
    mistakesRef.current = 0;
    if (kind === 'trace') hintsRef.current = 0;
    setHintsUsed(hintsRef.current);

    if (!hostRef.current) {
      hostRef.current = createHanziWriterHost(el);
    }

    const writer = hostRef.current.ensure(item.char, {
      width: initialSize,
      height: initialSize,
      padding: 16,
      showOutline: kind === 'trace',
      showCharacter: false,
      strokeColor: currentPalette.stroke,
      outlineColor: currentPalette.outline,
      radicalColor: currentPalette.radical,
      drawingColor: currentPalette.drawing,
      highlightColor: currentPalette.drawing,
      leniency: getStrokeLeniency(pointerTypeRef.current),
      drawingWidth: getStrokeDrawingWidth(initialSize, pointerTypeRef.current),
      charDataLoader: (ch, onLoad, onError) => {
        offlineCharDataLoader(
          ch,
          (data) => {
            if (runIdRef.current !== runId) return;
            setMedians(data.medians);
            strokeCountRef.current = data.strokes.length;
            setStrokeCount(data.strokes.length);
            onLoad(data);
          },
          (err) => {
            if (runIdRef.current === runId) {
              setErrorMessage(
                err instanceof Error
                  ? err.message
                  : 'Offline stroke data is unavailable for this character.'
              );
              setPhase('load-error');
              setStatusText('Stroke data unavailable.');
            }
            onError(err);
          }
        );
      },
    });

    const startQuiz = (startStrokeNum = 0, leniencyOverride?: number) => {
      if (runIdRef.current !== runId) return;
      const leniency = leniencyOverride ?? getStrokeLeniency(pointerTypeRef.current);
      activeQuizLeniencyRef.current = leniency;
      strokeIdxRef.current = startStrokeNum;
      setCurrentStrokeIdx(startStrokeNum);
      quizActiveRef.current = true;
      writer.cancelQuiz();
      const started = writer.quiz({
        leniency,
        quizStartStrokeNum: startStrokeNum,
        showHintAfterMisses: false,
        highlightOnComplete: true,
        onCorrectStroke: (data) => {
          if (runIdRef.current !== runId) return;
          const next = data.strokeNum + 1;
          strokeIdxRef.current = next;
          setCurrentStrokeIdx(next);
          if (kind === 'recall') setShowRecallGuide(false);
          setStatusText(`Stroke ${next} of ${strokeCountRef.current}`);
        },
        onMistake: (data) => {
          if (runIdRef.current !== runId) return;
          mistakesRef.current += 1;
          setMistakes(mistakesRef.current);
          if (kind === 'recall' && data.mistakesOnStroke === 2) {
            hintsRef.current += 1;
            setHintsUsed(hintsRef.current);
            setShowRecallGuide(true);
          }
          setStatusText(`Stroke ${data.strokeNum + 1} — try again (${data.mistakesOnStroke})`);
        },
        onComplete: () => {
          if (runIdRef.current !== runId) return;
          quizActiveRef.current = false;
          const totalMistakes = mistakesRef.current;
          const totalStrokes = strokeCountRef.current;
          strokeIdxRef.current = totalStrokes;
          setCurrentStrokeIdx(totalStrokes);
          const latest = latestRef.current;
          latest.onStepComplete?.();
          void playMandarinAudio({
            text: latest.contextWord,
            voice: latest.voiceGender,
            ...(latest.contextPinyin ? { expectedPinyin: latest.contextPinyin } : {}),
            preferNeural: true,
            strictCompleteWord: true,
            silentOnAutoplayBlock: true,
          });
          if (kind === 'recall') {
            void persistRecallResult(runId);
          } else {
            setPhase('saved');
            setStatusText(
              `Trace complete · ${totalMistakes} ${totalMistakes === 1 ? 'mistake' : 'mistakes'}`
            );
          }
        },
      });
      if (started && typeof started.catch === 'function') {
        started.catch(() => {});
      }
    };
    startQuizRef.current = startQuiz;
    startQuiz(0);

    return () => {
      if (runIdRef.current === runId) runIdRef.current += 1;
      if (startQuizRef.current === startQuiz) startQuizRef.current = () => {};
      quizActiveRef.current = false;
      hostRef.current?.cancel();
    };
  }, [item.char, kind, quizNonce, persistRecallResult]);

  useEffect(() => {
    const box = canvasBoxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    let timer: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || entry.contentRect.width < 16) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        const nextSize = computeResponsiveCanvasSize(entry.contentRect.width, 440, 180);
        if (Math.abs(nextSize - canvasSizeRef.current) < 4) return;
        canvasSizeRef.current = nextSize;
        hostRef.current
          ?.getWriter()
          ?.updateDimensions({ width: nextSize, height: nextSize, padding: 16 });
        setCanvasSize(nextSize);
      }, 120);
    });
    observer.observe(box);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const box = canvasBoxRef.current;
    if (!box) return;
    const handlePointerDown = (e: PointerEvent) => {
      pointerTypeRef.current = e.pointerType || undefined;
      if (penOnlyRef.current && shouldBlockNonPenEvent(true, e.pointerType)) {
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      const nextLeniency = getStrokeLeniency(e.pointerType);
      if (quizActiveRef.current && nextLeniency !== activeQuizLeniencyRef.current) {
        startQuizRef.current(strokeIdxRef.current, nextLeniency);
      }
    };
    const handleTouchStart = (e: TouchEvent) => {
      const touch = e.changedTouches[0] ?? e.touches[0];
      const touchType =
        touch && 'touchType' in touch
          ? (touch as Touch & { touchType?: string }).touchType
          : undefined;
      if (penOnlyRef.current && shouldBlockNonPenEvent(true, pointerTypeRef.current, touchType)) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (penOnlyRef.current && shouldBlockNonPenEvent(true, pointerTypeRef.current)) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    };
    box.addEventListener('pointerdown', handlePointerDown, { capture: true });
    box.addEventListener('touchstart', handleTouchStart, { capture: true, passive: false });
    box.addEventListener('mousedown', handleMouseDown, { capture: true });
    return () => {
      box.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      box.removeEventListener('touchstart', handleTouchStart, { capture: true });
      box.removeEventListener('mousedown', handleMouseDown, { capture: true });
    };
  }, []);

  const handleHintStroke = useCallback(() => {
    const w = hostRef.current?.getWriter();
    if (!w || done || phase === 'load-error') return;
    setShowRecallGuide(true);
    const idx = strokeIdxRef.current;
    if (kind === 'recall') {
      hintsRef.current += 1;
      setHintsUsed(hintsRef.current);
      setStatusText(`Hint shown for stroke ${idx + 1}`);
    }
    void w.highlightStroke(idx);
  }, [done, kind, phase]);

  const handleAnimate = useCallback(() => {
    const w = hostRef.current?.getWriter();
    if (!w || done || phase === 'load-error') return;
    const runId = runIdRef.current;
    quizActiveRef.current = false;
    w.cancelQuiz();
    if (kind === 'recall') {
      hintsRef.current += 1;
      setHintsUsed(hintsRef.current);
    }
    setStatusText('Animating stroke order…');
    const started = w.animateCharacter({
      onComplete: (res) => {
        if (res?.canceled || runIdRef.current !== runId || phase !== 'drawing') return;
        setStatusText(
          kind === 'recall' ? 'Now write from memory.' : 'Your turn — trace each stroke.'
        );
        startQuizRef.current(strokeIdxRef.current, getStrokeLeniency(pointerTypeRef.current));
      },
    });
    if (started && typeof started.catch === 'function') started.catch(() => {});
  }, [done, kind, phase]);

  const handleReset = useCallback(() => {
    setQuizNonce((n) => n + 1);
  }, []);

  const handleRetrySave = useCallback(() => {
    void persistRecallResult(runIdRef.current);
  }, [persistRecallResult]);

  const handleTogglePenOnly = useCallback(() => {
    const next = !penOnlyRef.current;
    penOnlyRef.current = next;
    setPenOnly(next);
    writePenOnlyPreference(next);
  }, []);

  useEffect(() => {
    if (paperStep) paperPanelRef.current?.focus();
  }, [paperStep]);

  if (paperStep) {
    const compared = paperStep === 'good' || paperStep === 'again';
    const paperOutcome = resolveAssistedReviewOutcome({
      assisted: hintsRef.current > 0,
      selfChecked: true,
      selfCheckOutcome: paperStep === 'again' ? 'again' : 'good',
    });
    return (
      <div ref={paperPanelRef} tabIndex={-1} className="space-y-3 text-center outline-none">
        {!compared && (
          <p className="text-xs text-[var(--ink-muted)]">
            Paper self-check advances the session without updating Writing FSRS credit.
          </p>
        )}
        {paperStep === 'write' ? (
          <>
            <p className="text-sm text-[var(--ink-secondary-text)]">Write on paper, then reveal</p>
            <Button variant="primary" size="lg" fullWidth className="min-h-[50px]" onClick={() => setPaperStep('compare')}>Reveal answer</Button>
          </>
        ) : (
          <>
            <p className="text-[var(--ink)]">
              <span lang="zh-Hans" className="font-hanzi text-3xl">{item.char}</span>
              {' · '}{item.pinyin}{' · '}{item.gloss}
            </p>
            {compared ? (
              <>
                <p role="status" className="text-sm text-[var(--ink-secondary-text)]">{paperOutcome.label}</p>
                <Button variant="primary" size="lg" fullWidth className="min-h-[50px]" onClick={() => {
                  onPaperChecked({ char: item.char, pinyin: item.pinyin, outcome: paperStep });
                  onAdvance();
                }}>Continue</Button>
              </>
            ) : (
              <div className="grid grid-cols-[1fr_2fr] gap-2">
                <Button variant="secondary" onClick={() => setPaperStep('again')}>Again</Button>
                <Button variant="primary" onClick={() => setPaperStep('good')}>Got it (self-checked)</Button>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="sr-only" role="status">
        {strokeCount > 0 && phase === 'drawing'
          ? 'Stroke ' + Math.min(currentStrokeIdx + 1, strokeCount) + ' of ' + strokeCount
          : statusText || 'Loading strokes…'}
      </p>
      {/* Reserved square calligraphy writing pad */}
      <div
        ref={canvasBoxRef}
        data-guided-pad="true"
        style={{ maxWidth: 'min(440px, var(--focus-pad-limit, 100vw))' }}
        className="w-full aspect-square mx-auto rounded-[16px] border border-[var(--border-strong)] bg-[var(--canvas-paper)] overflow-hidden relative"
      >
        <svg
          viewBox="0 0 260 260"
          strokeDasharray="4 4"
          aria-hidden="true"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          <line x1="130" y1="0" x2="130" y2="260" stroke="var(--canvas-grid)" strokeWidth="1" strokeDasharray="4 4" />
          <line x1="0" y1="130" x2="260" y2="130" stroke="var(--canvas-grid)" strokeWidth="1" strokeDasharray="4 4" />
          <line x1="0" y1="0" x2="260" y2="260" stroke="var(--canvas-grid)" strokeWidth="1" strokeDasharray="4 4" />
          <line x1="260" y1="0" x2="0" y2="260" stroke="var(--canvas-grid)" strokeWidth="1" strokeDasharray="4 4" />
        </svg>
        <div
          ref={writerElRef}
          className="hanzi-canvas relative z-10 w-full h-full [&>svg]:w-full [&>svg]:h-full"
        />
        <StrokeGuideOverlay
          medians={medians}
          strokeIndex={currentStrokeIdx}
          size={canvasSize}
          padding={16}
          visible={phase === 'drawing' && (kind === 'trace' || showRecallGuide)}
        />
        {phase === 'load-error' && (
          <div
            role="alert"
            className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-[var(--canvas-paper)]/96 p-5 text-center"
          >
            <AlertTriangle className="w-6 h-6 text-[var(--danger-text)]" aria-hidden="true" />
            <p className="text-xs text-[var(--danger-text)] font-medium leading-relaxed">
              {errorMessage ?? 'Could not load stroke data for this character.'}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" size="sm" onClick={handleReset}>
                Retry
              </Button>
              <Button variant="secondary" size="sm" onClick={onAdvance}>
                Skip (no credit)
              </Button>
            </div>
          </div>
        )}
      </div>

      {phase === 'drawing' && (
        <>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={handleHintStroke}
              className="min-h-[44px] px-3.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] inline-flex items-center gap-1.5 hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <Lightbulb className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
              <span>Show hint</span>
            </button>
            <button
              type="button"
              onClick={handleAnimate}
              className="min-h-[44px] px-3.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] inline-flex items-center gap-1.5 hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <Play className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
              <span>Replay</span>
            </button>
            <button
              type="button"
              aria-pressed={penOnly}
              onClick={handleTogglePenOnly}
              className={`min-h-[44px] px-3.5 rounded-[10px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                penOnly
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              <PenTool className="w-4 h-4" aria-hidden="true" />
              <span>Pencil Only</span>
            </button>
            {kind === 'trace' ? (
              <Button variant="quiet" onClick={() => {
                onStepComplete?.();
                onAdvance();
              }}>Skip tracing (no credit)</Button>
            ) : (
              <Button variant="quiet" onClick={() => {
                runIdRef.current += 1;
                quizActiveRef.current = false;
                hostRef.current?.dispose();
                hostRef.current = null;
                onStepComplete?.();
                setPaperStep('write');
              }}>Self-check</Button>
            )}
          </div>
        </>
      )}

      {phase === 'saving' && (
        <div
          role="status"
          className="panel-reveal rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4 flex items-center justify-center gap-2.5 text-sm text-[var(--ink-muted)]"
        >
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          <span>Saving writing progress…</span>
        </div>
      )}

      {phase === 'save-error' && (
        <div className="panel-reveal space-y-3">
          <InlineNotice tone="danger" title="Could not save writing progress">
            {errorMessage ?? 'Local storage write failed. Your character was not recorded.'}
          </InlineNotice>
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="danger"
              size="md"
              fullWidth
              onClick={handleRetrySave}
              leadingIcon={<RotateCcw className="w-4 h-4" />}
            >
              Retry save
            </Button>
            <Button variant="secondary" size="md" fullWidth onClick={onAdvance}>
              Skip (unsaved)
            </Button>
          </div>
        </div>
      )}

      {phase === 'saved' && (
        <div className="panel-reveal space-y-3">
          <InlineNotice tone="success">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-[var(--jade-text)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-semibold text-[var(--jade-text)]">
                  {kind === 'recall' ? 'Recall complete' : 'Trace complete'} · {mistakes}{' '}
                  {mistakes === 1 ? 'mistake' : 'mistakes'}
                  {kind === 'recall'
                    ? ` · ${hintsUsed} ${hintsUsed === 1 ? 'hint' : 'hints'}`
                    : ''}
                </p>
                {kind === 'recall' && savedInterval && (
                  <p className="text-xs text-[var(--ink-secondary-text)]">
                    Writing FSRS · next in {savedInterval}
                  </p>
                )}
              </div>
            </div>
          </InlineNotice>
          <Button
            variant="primary"
            size="lg"
            fullWidth
            onClick={onAdvance}
            className="min-h-[50px]"
            trailingIcon={<ArrowRight className="w-4 h-4" />}
          >
            Continue
          </Button>
        </div>
      )}
    </div>
  );
}
