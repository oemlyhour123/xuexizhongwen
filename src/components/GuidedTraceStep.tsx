import HanziWriter from 'hanzi-writer';
import { ArrowRight, CheckCircle2, Lightbulb, PenTool, Play, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getHanziLexemeId } from '../data/curriculum.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import { recordStrokePracticeResult, type AppSettings } from '../lib/db.ts';
import { offlineCharDataLoader } from '../lib/hanziLoader.ts';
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

export interface GuidedRecallSummary {
  char: string;
  pinyin: string;
  gloss: string;
  mistakes: number;
  hintsUsed: number;
  nextInterval: string;
}

export interface GuidedTraceStepProps {
  kind: 'trace' | 'recall';
  item: HanziItem;
  contextWord: string;
  theme: AppSettings['theme'];
  voiceGender: AppSettings['voiceGender'];
  desiredRetention: number;
  onRecallSaved?: (summary: GuidedRecallSummary) => void;
  onAdvance: () => void;
}

const PALETTE = {
  light: { stroke: '#1F1E1C', outline: '#C8BEB0', radical: '#B83B28', drawing: '#2E6F5E' },
  dark: { stroke: '#F2EDE4', outline: '#4A443B', radical: '#F09080', drawing: '#66C4A8' },
};

export function GuidedTraceStep({
  kind,
  item,
  contextWord,
  theme,
  voiceGender,
  desiredRetention,
  onRecallSaved,
  onAdvance,
}: GuidedTraceStepProps) {
  const [systemDark, setSystemDark] = useState(false);
  const isDark = theme === 'dark' || (theme === 'system' && systemDark);
  const palette = isDark ? PALETTE.dark : PALETTE.light;

  const [medians, setMedians] = useState<number[][][] | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);
  const [currentStrokeIdx, setCurrentStrokeIdx] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [done, setDone] = useState(false);
  const [showRecallGuide, setShowRecallGuide] = useState(false);
  const [canvasSize, setCanvasSize] = useState(280);
  const [statusText, setStatusText] = useState('');
  const [savedInterval, setSavedInterval] = useState<string | null>(null);
  const [quizNonce, setQuizNonce] = useState(0);
  const [penOnly, setPenOnly] = useState<boolean>(() => readPenOnlyPreference());
  const [loadError, setLoadError] = useState<string | null>(null);

  const canvasBoxRef = useRef<HTMLDivElement>(null);
  const writerElRef = useRef<HTMLDivElement>(null);
  const writerRef = useRef<HanziWriter | null>(null);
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
  const canvasSizeRef = useRef(280);
  const startQuizRef = useRef<(startStrokeNum?: number, leniencyOverride?: number) => void>(() => {});
  const latestRef = useRef({ item, contextWord, voiceGender, desiredRetention, onRecallSaved });
  latestRef.current = { item, contextWord, voiceGender, desiredRetention, onRecallSaved };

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
    const w = writerRef.current;
    if (!w) return;
    void w.updateColor('strokeColor', palette.stroke, { duration: 120 });
    void w.updateColor('outlineColor', palette.outline, { duration: 120 });
    void w.updateColor('radicalColor', palette.radical, { duration: 120 });
    void w.updateColor('drawingColor', palette.drawing, { duration: 120 });
    void w.updateColor('highlightColor', palette.drawing, { duration: 120 });
  }, [isDark, palette]);

  useEffect(() => {
    const el = writerElRef.current;
    if (!el) return;
    const runId = ++runIdRef.current;
    const currentPalette = paletteRef.current;
    const box = canvasBoxRef.current;
    const initialSize = computeResponsiveCanvasSize(box?.clientWidth ?? canvasSizeRef.current, 320, 180);

    setMedians(null);
    setStrokeCount(0);
    setCurrentStrokeIdx(0);
    setMistakes(0);
    setHintsUsed(0);
    setDone(false);
    setShowRecallGuide(false);
    setSavedInterval(null);
    setLoadError(null);
    setStatusText(
      kind === 'trace'
        ? 'Trace each stroke in order.'
        : 'Write from memory — tap Hint Stroke if you need help.'
    );
    canvasSizeRef.current = initialSize;
    setCanvasSize(initialSize);
    strokeIdxRef.current = 0;
    strokeCountRef.current = 0;
    mistakesRef.current = 0;
    hintsRef.current = 0;

    const writer = HanziWriter.create(el, item.char, {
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
              setLoadError('Could not load stroke data for this character.');
            }
            onError(err);
          }
        );
      },
    });
    writerRef.current = writer;

    const startQuiz = (startStrokeNum = 0, leniencyOverride?: number) => {
      const w = writerRef.current;
      if (!w || runIdRef.current !== runId) return;
      const leniency = leniencyOverride ?? getStrokeLeniency(pointerTypeRef.current);
      activeQuizLeniencyRef.current = leniency;
      strokeIdxRef.current = startStrokeNum;
      setCurrentStrokeIdx(startStrokeNum);
      quizActiveRef.current = true;
      w.cancelQuiz();
      const started = w.quiz({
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
          setStatusText(`Stroke ${next} / ${strokeCountRef.current} ✓`);
        },
        onMistake: (data) => {
          if (runIdRef.current !== runId) return;
          mistakesRef.current += 1;
          setMistakes(mistakesRef.current);
          if (kind === 'recall' && data.mistakesOnStroke >= 3) setShowRecallGuide(true);
          setStatusText(`Stroke ${data.strokeNum + 1} — try again (${data.mistakesOnStroke})`);
        },
        onComplete: async (_summary) => {
          if (runIdRef.current !== runId) return;
          quizActiveRef.current = false;
          const totalMistakes = mistakesRef.current;
          const totalStrokes = strokeCountRef.current;
          strokeIdxRef.current = totalStrokes;
          setCurrentStrokeIdx(totalStrokes);
          setDone(true);
          const latest = latestRef.current;
          void playMandarinAudio({
            text: latest.contextWord,
            voice: latest.voiceGender,
            silentOnAutoplayBlock: true,
          });
          if (kind === 'recall') {
            setStatusText('Saving writing progress…');
            try {
              const res = await recordStrokePracticeResult(
                getHanziLexemeId(latest.item),
                totalMistakes,
                1,
                hintsRef.current,
                latest.desiredRetention
              );
              if (runIdRef.current !== runId) return;
              setSavedInterval(res.nextInterval);
              setStatusText('Recall complete ✓');
              latestRef.current.onRecallSaved?.({
                char: latest.item.char,
                pinyin: latest.item.pinyin,
                gloss: latest.item.gloss,
                mistakes: totalMistakes,
                hintsUsed: hintsRef.current,
                nextInterval: res.nextInterval,
              });
            } catch {
              if (runIdRef.current !== runId) return;
              setStatusText('Recall complete — progress could not be saved.');
            }
          } else {
            setStatusText(
              `Trace complete ✓ (${totalMistakes} ${totalMistakes === 1 ? 'mistake' : 'mistakes'})`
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
      writer.cancelQuiz();
      writerRef.current = null;
      el.innerHTML = '';
    };
  }, [item.char, kind, quizNonce]);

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
        const nextSize = computeResponsiveCanvasSize(entry.contentRect.width, 320, 180);
        if (Math.abs(nextSize - canvasSizeRef.current) < 4) return;
        canvasSizeRef.current = nextSize;
        writerRef.current?.updateDimensions({ width: nextSize, height: nextSize, padding: 16 });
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
    const w = writerRef.current;
    if (!w || done) return;
    setShowRecallGuide(true);
    const idx = strokeIdxRef.current;
    if (kind === 'recall') {
      hintsRef.current += 1;
      setHintsUsed(hintsRef.current);
      setStatusText(`Hint shown for stroke ${idx + 1}`);
    }
    void w.highlightStroke(idx);
  }, [done, kind]);

  const handleAnimate = useCallback(() => {
    const w = writerRef.current;
    if (!w || done) return;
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
        if (res?.canceled || runIdRef.current !== runId || done) return;
        setStatusText(kind === 'recall' ? 'Now write from memory.' : 'Your turn — trace each stroke.');
        startQuizRef.current(strokeIdxRef.current, getStrokeLeniency(pointerTypeRef.current));
      },
    });
    if (started && typeof started.catch === 'function') started.catch(() => {});
  }, [done, kind]);

  const handleReset = useCallback(() => {
    setQuizNonce((n) => n + 1);
  }, []);

  const handleTogglePenOnly = useCallback(() => {
    const next = !penOnlyRef.current;
    penOnlyRef.current = next;
    setPenOnly(next);
    writePenOnlyPreference(next);
  }, []);

  return (
    <div className="space-y-4">
      <div className="text-center space-y-1">
        <p className="font-mono text-sm text-[var(--ink-muted)]">
          {kind === 'recall' && !done ? item.gloss : `${item.pinyin} · ${item.gloss}`}
        </p>
        <p
          className="text-[0.6875rem] sm:text-xs font-medium text-[var(--ink-muted)]"
          aria-live="polite"
        >
          {statusText || (strokeCount > 0 ? `${strokeCount} strokes` : 'Loading strokes…')}
        </p>
      </div>

      <div
        ref={canvasBoxRef}
        className="max-w-[300px] sm:max-w-[320px] w-full aspect-square mx-auto rounded-2xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden relative shadow-[inset_0_1px_3px_rgba(31,30,28,0.05)]"
      >
        <svg
          viewBox="0 0 260 260"
          strokeDasharray="4 4"
          aria-hidden="true"
          className="absolute inset-0 w-full h-full pointer-events-none opacity-60"
        >
          <line x1="130" y1="0" x2="130" y2="260" stroke="var(--border)" strokeWidth="1" strokeDasharray="4 4" />
          <line x1="0" y1="130" x2="260" y2="130" stroke="var(--border)" strokeWidth="1" strokeDasharray="4 4" />
          <line x1="0" y1="0" x2="260" y2="260" stroke="var(--border)" strokeWidth="1" strokeDasharray="4 4" />
          <line x1="260" y1="0" x2="0" y2="260" stroke="var(--border)" strokeWidth="1" strokeDasharray="4 4" />
        </svg>
        <div ref={writerElRef} className="hanzi-canvas relative z-10 w-full h-full [&>svg]:w-full [&>svg]:h-full" />
        <StrokeGuideOverlay
          medians={medians}
          strokeIndex={currentStrokeIdx}
          size={canvasSize}
          padding={16}
          visible={!done && (kind === 'trace' || showRecallGuide)}
        />
      </div>

      {loadError && (
        <p role="alert" className="text-center text-xs font-medium text-[var(--seal-text)]">
          {loadError}
        </p>
      )}

      {!done && (
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={handleHintStroke}
            className="min-h-[44px] px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-muted)] transition-colors"
          >
            <Lightbulb className="w-4 h-4 text-[var(--accent-text)]" />
            Hint Stroke
          </button>
          <button
            type="button"
            onClick={handleAnimate}
            className="min-h-[44px] px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-muted)] transition-colors"
          >
            <Play className="w-4 h-4 text-[var(--accent-text)]" />
            Animate
          </button>
          <button
            type="button"
            aria-pressed={penOnly}
            onClick={handleTogglePenOnly}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              penOnly
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            <PenTool className="w-4 h-4" />
            Pencil Only
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[44px] px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-muted)] transition-colors"
          >
            <RotateCcw className="w-4 h-4 text-[var(--ink-muted)]" />
            Reset
          </button>
        </div>
      )}

      {done && (
        <div className="panel-reveal rounded-2xl border border-[var(--jade)] bg-[var(--jade-soft)] p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 shrink-0 text-[var(--jade-text)]" />
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-semibold text-[var(--jade-text)]">
                {kind === 'recall' ? 'Recall complete' : 'Trace complete'} · {mistakes}{' '}
                {mistakes === 1 ? 'mistake' : 'mistakes'}
                {kind === 'recall' ? ` · ${hintsUsed} ${hintsUsed === 1 ? 'hint' : 'hints'}` : ''}
              </p>
              {kind === 'recall' && (
                <p className="text-xs text-[var(--jade-text)]">
                  {savedInterval ? `Writing FSRS · next in ${savedInterval}` : 'Saving writing progress…'}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onAdvance}
            className="w-full min-h-[48px] rounded-xl bg-[var(--jade-fill)] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors hover:opacity-95"
          >
            Continue
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
