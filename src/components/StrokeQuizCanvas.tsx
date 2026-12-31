import { StrokeGuideOverlay } from './StrokeGuideOverlay.tsx';
import { Eye, EyeOff, Lightbulb, PenTool, Play, RotateCcw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { offlineCharDataLoader } from '../lib/hanziLoader.ts';
import { createHanziWriterHost, type HanziWriterHost } from '../lib/hanziWriterHost.ts';
import {
  areAllCharactersCompleted,
  createCharacterAttempts,
  findNextIncompleteCharIndex,
  markCharacterAssisted,
  markCharacterCompleted,
  recordCharacterHint,
  recordCharacterMistake,
  resetWordAttempts,
  summarizeWordAttempt,
  type CharacterAttempt,
} from '../lib/strokeAttempt.ts';
import {
  computeResponsiveCanvasSize,
  getStrokeDrawingWidth,
  getStrokeLeniency,
  readPenOnlyPreference,
  shouldBlockNonPenEvent,
  writePenOnlyPreference,
  WRITING_PREFS_EVENT,
} from '../lib/strokeCalibration.ts';
import { extractHanziChars } from '../lib/strokeGrading.ts';

export interface StrokeQuizSummary {
  word: string;
  chars: string[];
  totalMistakes: number;
  charMistakes: number[];
  hintsUsed: number;
  clean: boolean;
  suggestedRating: 1 | 2 | 3 | 4;
  assisted?: boolean;
  completedChars?: boolean[];
  allCompleted?: boolean;
}

export interface StrokeState {
  strokeNum: number;
  totalStrokes: number;
  mistakes: number;
  hintsUsed: number;
  assisted: boolean;
  charIndex: number;
}

export interface StrokeQuizCanvasProps {
  word: string;
  theme: 'light' | 'dark' | 'system';
  mode?: 'recall' | 'guided';
  ghostOutline?: boolean;
  examMode?: boolean;
  maskTargetChars?: boolean;
  size?: number;
  focusLayout?: boolean;
  maxSize?: number;
  externalHintSignal?: number;
  onStrokeStateChange?: (info: StrokeState) => void;
  disabled?: boolean;
  replaySignal?: number;
  onComplete?: (summary: StrokeQuizSummary) => void;
}

export interface ResolvedCanvasPalette {
  paper: string;
  stroke: string;
  outline: string;
  ghost: string;
  grid: string;
  drawing: string;
  radical: string;
  radicalHighlight: string;
  phoneticHighlight: string;
  dimmed: string;
  traceOutline: string;
  ghostOutline: string;
}

function readCssColor(varName: string, fallback: string): string {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(varName).trim() || fallback;
}

/**
 * Shared frontend resolver that reads the live `--canvas-*` CSS custom properties
 * so HanziWriter canvases match the active paper/midnight theme without hard-coded palettes.
 */
export function resolveCanvasPalette(isDark: boolean): ResolvedCanvasPalette {
  const paper = readCssColor('--canvas-paper', isDark ? '#22231F' : '#FFFDF7');
  const stroke = readCssColor('--canvas-stroke', isDark ? '#F7F1E5' : '#26251F');
  const outline = readCssColor('--canvas-outline', isDark ? '#807A6B' : '#8E887C');
  const ghost = readCssColor('--canvas-ghost', isDark ? '#757162' : '#969084');
  const grid = readCssColor('--canvas-grid', isDark ? '#87715F' : '#9C8877');
  const drawing = readCssColor('--canvas-drawing', isDark ? '#A6EFC7' : '#0A4030');
  const radical = readCssColor('--canvas-radical', isDark ? '#FFD6C2' : '#701E13');
  const phonetic = readCssColor('--canvas-phonetic', isDark ? '#C3DBFF' : '#203964');
  const dimmed = readCssColor('--canvas-dimmed', isDark ? '#7A756A' : '#938E83');

  return {
    paper,
    stroke,
    outline,
    ghost,
    grid,
    drawing,
    radical,
    radicalHighlight: radical,
    phoneticHighlight: phonetic,
    dimmed,
    traceOutline: outline,
    ghostOutline: ghost,
  };
}

/**
 * Remounts on any word/mode/exam identity change so a new card can never
 * inherit stale stroke state, attempts, timers, or HanziWriter callbacks.
 */
export function StrokeQuizCanvas(props: StrokeQuizCanvasProps) {
  const identityKey = `${props.word}::${props.mode ?? 'recall'}::${
    props.examMode ? 'exam' : 'standard'
  }`;
  return <StrokeQuizCanvasInner key={identityKey} {...props} />;
}

function StrokeQuizCanvasInner({
  word,
  theme,
  mode = 'recall',
  ghostOutline = false,
  examMode = false,
  maskTargetChars = false,
  size: compactSize = 200,
  focusLayout = false,
  maxSize = 460,
  externalHintSignal = 0,
  onStrokeStateChange,
  disabled = false,
  replaySignal = 0,
  onComplete,
}: StrokeQuizCanvasProps) {
  const size = focusLayout ? maxSize : compactSize;
  const chars = useMemo(() => extractHanziChars(word), [word]);
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasBoxRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HanziWriterHost | null>(null);
  const runIdRef = useRef(0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const pointerTypeRef = useRef<string | undefined>(undefined);
  const activeQuizLeniencyRef = useRef<number>(getStrokeLeniency());
  const activeCanvasSizeRef = useRef<number>(size);
  const strokeNumRef = useRef(0);
  const penOnlyRef = useRef(false);
  const recalibrateQuizRef = useRef<((leniency: number) => void) | null>(null);

  const effectiveOutlineDefault = examMode ? false : mode === 'guided';

  const [medians, setMedians] = useState<number[][][] | null>(null);
  const [guideVisible, setGuideVisible] = useState(false);
  const [renderedSize, setRenderedSize] = useState(size);
  const [assisted, setAssisted] = useState(false);
  const onStrokeStateChangeRef = useRef(onStrokeStateChange);
  onStrokeStateChangeRef.current = onStrokeStateChange;
  const previousHintRef = useRef(externalHintSignal);

  const [charIndex, setCharIndex] = useState(0);
  const [strokeNum, setStrokeNum] = useState(0);
  const [totalStrokes, setTotalStrokes] = useState(0);
  const [totalMistakes, setTotalMistakes] = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [completedChars, setCompletedChars] = useState<boolean[]>(() => chars.map(() => false));
  const [outlineOn, setOutlineOn] = useState(effectiveOutlineDefault);
  const [strict, setStrict] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [quizNonce, setQuizNonce] = useState(0);
  const [penOnly, setPenOnly] = useState<boolean>(() => readPenOnlyPreference());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState('Trace each stroke in order');
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  const attemptsRef = useRef<CharacterAttempt[]>(createCharacterAttempts(chars));
  const strictRef = useRef(false);
  const outlineRef = useRef(effectiveOutlineDefault);
  const completedRef = useRef(false);
  const animateNextRef = useRef(false);
  const prevReplaySignalRef = useRef(replaySignal);

  const syncMetricsFromAttempts = useCallback(
    (nextAttempts: CharacterAttempt[]) => {
      attemptsRef.current = nextAttempts;
      const summary = summarizeWordAttempt(word, nextAttempts);
      setTotalMistakes(summary.totalMistakes);
      setHintsUsed(summary.hintsUsed);
      setAssisted(summary.assisted);
      setCompletedChars(summary.completedChars);
    },
    [word]
  );

  useEffect(() => {
    onStrokeStateChangeRef.current?.({
      strokeNum, totalStrokes, mistakes: totalMistakes, hintsUsed,
      assisted: assisted || (focusLayout && !examMode && mode === 'guided'),
      charIndex,
    });
  }, [strokeNum, totalStrokes, totalMistakes, hintsUsed, assisted, charIndex, focusLayout, examMode, mode]);

  useEffect(() => {
    const changed = externalHintSignal > previousHintRef.current;
    previousHintRef.current = externalHintSignal;
    if (!changed || !focusLayout || examMode || disabled || completedRef.current) return;
    syncMetricsFromAttempts(recordCharacterHint(attemptsRef.current, charIndex));
    setGuideVisible(true);
  }, [externalHintSignal, focusLayout, examMode, disabled, charIndex, syncMetricsFromAttempts]);

  useEffect(() => {
    const next = examMode ? false : mode === 'guided';
    outlineRef.current = next;
    setOutlineOn(next);
  }, [mode, examMode]);

  useEffect(() => {
    strokeNumRef.current = strokeNum;
  }, [strokeNum]);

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
    if (
      theme !== 'system' ||
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [theme]);

  useEffect(() => {
    return () => {
      // Invalidate async callbacks before disposal when the keyed identity changes.
      runIdRef.current += 1;
      hostRef.current?.dispose();
      hostRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (disabled || chars.length === 0) return;
    const el = containerRef.current;
    if (!el) return;

    const runId = ++runIdRef.current;
    const char = chars[charIndex];
    setLoadError(null);
    setStrokeNum(0);
    strokeNumRef.current = 0;
    setTotalStrokes(0);
    setMedians(null);
    setGuideVisible(false);

    const isDark = theme === 'dark' || (theme === 'system' && systemDark);
    const palette = resolveCanvasPalette(isDark);
    const canvasSize = computeResponsiveCanvasSize(el.clientWidth || size, size, 160);
    activeCanvasSizeRef.current = canvasSize;
    setRenderedSize(canvasSize);
    const initialLeniency = getStrokeLeniency(pointerTypeRef.current);
    activeQuizLeniencyRef.current = initialLeniency;

    if (!hostRef.current) {
      hostRef.current = createHanziWriterHost(el);
    }
    const host = hostRef.current;

    let writer;
    try {
      writer = host.ensure(char, {
        width: canvasSize,
        height: canvasSize,
        padding: 12,
        showOutline: examMode ? false : outlineRef.current,
        showCharacter: false,
        strokeColor: palette.stroke,
        outlineColor: ghostOutline ? palette.ghostOutline : palette.outline,
        drawingColor: palette.drawing,
        radicalColor: palette.radical,
        drawingWidth: getStrokeDrawingWidth(canvasSize, pointerTypeRef.current),
        leniency: initialLeniency,
        charDataLoader: (ch, onLoad, onError) => {
          offlineCharDataLoader(
            ch,
            (data) => {
              if (hostRef.current !== host) return;
              if (runId === runIdRef.current) {
                setTotalStrokes(data.strokes.length);
                if (focusLayout) setMedians(data.medians);
              }
              onLoad(data);
            },
            (err) => {
              if (hostRef.current !== host) return;
              if (runId === runIdRef.current) {
                setLoadError(
                  err instanceof Error ? err.message : 'Local stroke data unavailable.'
                );
              }
              onError(err);
            }
          );
        },
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not start stroke quiz.');
      return;
    }

    const restartCurrentChar = () => {
      if (runId !== runIdRef.current) return;
      runIdRef.current += 1;
      writer.cancelQuiz();
      setStatus('Strict reset — write this character again from the start.');
      setQuizNonce((n) => n + 1);
    };

    const startQuizAt = (startStrokeNum: number, leniency: number) => {
      if (runId !== runIdRef.current) return;
      activeQuizLeniencyRef.current = leniency;
      strokeNumRef.current = startStrokeNum;
      setStrokeNum(startStrokeNum);
      const started = writer.quiz({
        leniency,
        quizStartStrokeNum: startStrokeNum,
        showHintAfterMisses: examMode ? false : mode === 'guided' ? 1 : 3,
        highlightOnComplete: false,
        onMistake: (data) => {
          if (runId !== runIdRef.current) return;
          let next = recordCharacterMistake(attemptsRef.current, charIndex, 1);
          if (!examMode && focusLayout && data.mistakesOnStroke === 2) {
            next = recordCharacterHint(next, charIndex);
            setGuideVisible(true);
          }
          syncMetricsFromAttempts(next);
          setStatus(
            `Stroke ${data.strokeNum + 1} — try again (${data.mistakesOnStroke} miss${
              data.mistakesOnStroke === 1 ? '' : 'es'
            } on this stroke)`
          );
          if (strictRef.current && data.mistakesOnStroke >= 3) {
            restartCurrentChar();
          }
        },
        onCorrectStroke: (data) => {
          if (runId !== runIdRef.current) return;
          setGuideVisible(false);
          strokeNumRef.current = data.strokeNum + 1;
          setStrokeNum(data.strokeNum + 1);
          setStatus(`Stroke ${data.strokeNum + 1} complete · ${data.strokesRemaining} left`);
        },
        onComplete: () => {
          if (runId !== runIdRef.current || completedRef.current) return;
          const nextAttempts = markCharacterCompleted(attemptsRef.current, charIndex);
          syncMetricsFromAttempts(nextAttempts);

          if (!areAllCharactersCompleted(nextAttempts)) {
            const nextIdx = findNextIncompleteCharIndex(nextAttempts, charIndex + 1);
            if (nextIdx >= 0) {
              setStatus(`Character ${charIndex + 1} done — next character`);
              setCharIndex(nextIdx);
            }
            return;
          }

          completedRef.current = true;
          setCompleted(true);
          const summary = summarizeWordAttempt(word, nextAttempts);
          const assisted = summary.assisted || (focusLayout && !examMode && mode === 'guided');
          setStatus(
            summary.clean
              ? 'Clean recall complete'
              : summary.assisted
                ? `Completed with hints (${summary.hintsUsed} hint${summary.hintsUsed === 1 ? '' : 's'})`
                : `Completed (${summary.totalMistakes} mistake${summary.totalMistakes === 1 ? '' : 's'})`
          );
          onCompleteRef.current?.({
            word: summary.word,
            chars: summary.chars,
            totalMistakes: summary.totalMistakes,
            charMistakes: summary.charMistakes,
            hintsUsed: summary.hintsUsed,
            clean: summary.clean && !assisted,
            suggestedRating: focusLayout && assisted ? 1 : summary.suggestedRating,
            assisted,
            completedChars: summary.completedChars,
            allCompleted: summary.allCompleted,
          });
        },
      });
      if (started && typeof started.catch === 'function') {
        started.catch(() => {
          /* Missing local data surfaces through charDataLoader above. */
        });
      }
    };

    const startQuiz = () => {
      if (runId !== runIdRef.current) return;
      setStatus(
        examMode
          ? 'Exam mode — write each character from memory'
          : mode === 'guided'
            ? 'Guided tracing — outline on'
            : 'Write the character from memory'
      );
      startQuizAt(0, getStrokeLeniency(pointerTypeRef.current));
    };

    let isAnimating = false;
    recalibrateQuizRef.current = (leniency: number) => {
      if (runId !== runIdRef.current || completedRef.current || isAnimating) return;
      startQuizAt(strokeNumRef.current, leniency);
    };

    if (!examMode && animateNextRef.current) {
      animateNextRef.current = false;
      isAnimating = true;
      setStatus('Animating stroke order…');
      void writer.showOutline();
      void writer.animateCharacter({
        onComplete: () => {
          isAnimating = false;
          if (runId === runIdRef.current) startQuiz();
        },
      });
    } else {
      animateNextRef.current = false;
      startQuiz();
    }

    return () => {
      runIdRef.current += 1;
      recalibrateQuizRef.current = null;
      hostRef.current?.cancel();
    };
  }, [
    chars,
    charIndex,
    theme,
    systemDark,
    mode,
    ghostOutline,
    examMode,
    size,
    focusLayout,
    disabled,
    quizNonce,
    word,
    syncMetricsFromAttempts,
  ]);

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
      if (
        hostRef.current?.getWriter() &&
        !completedRef.current &&
        !disabled &&
        nextLeniency !== activeQuizLeniencyRef.current
      ) {
        recalibrateQuizRef.current?.(nextLeniency);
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
  }, [disabled]);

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
        const nextSize = computeResponsiveCanvasSize(entry.contentRect.width, size, 160);
        if (Math.abs(nextSize - activeCanvasSizeRef.current) >= 4) {
          activeCanvasSizeRef.current = nextSize;
          setRenderedSize(nextSize);
          hostRef.current?.getWriter()?.updateDimensions({
            width: nextSize,
            height: nextSize,
            padding: 12,
          });
        }
      }, 120);
    });
    observer.observe(box);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [size]);

  const handleReplayStrokes = useCallback(() => {
    if (disabled || examMode || chars.length === 0) return;
    runIdRef.current += 1;
    hostRef.current?.cancel();
    if (focusLayout || (mode === 'recall' && !completedRef.current)) {
      syncMetricsFromAttempts(recordCharacterHint(attemptsRef.current, charIndex, 1));
    }
    outlineRef.current = true;
    setOutlineOn(true);
    animateNextRef.current = true;
    if (completedRef.current) {
      completedRef.current = false;
      setCompleted(false);
      setStrokeNum(0);
      setCharIndex(0);
    }
    setStatus('Replaying stroke order…');
    setQuizNonce((n) => n + 1);
  }, [disabled, examMode, chars.length, mode, charIndex, syncMetricsFromAttempts, focusLayout]);

  useEffect(() => {
    if (!examMode && replaySignal > 0 && replaySignal !== prevReplaySignalRef.current) {
      prevReplaySignalRef.current = replaySignal;
      handleReplayStrokes();
    } else {
      prevReplaySignalRef.current = replaySignal;
    }
  }, [replaySignal, examMode, handleReplayStrokes]);

  const handleJumpToChar = (targetIdx: number) => {
    if (disabled || targetIdx < 0 || targetIdx >= chars.length) return;
    if (!(mode === 'guided' || completedRef.current)) return;
    runIdRef.current += 1;
    hostRef.current?.cancel();
    animateNextRef.current = false;
    completedRef.current = false;
    setCompleted(false);
    setStrokeNum(0);
    if (targetIdx === charIndex) {
      setQuizNonce((n) => n + 1);
    } else {
      setCharIndex(targetIdx);
    }
    setStatus(`Practicing character ${targetIdx + 1}: ${chars[targetIdx]}`);
  };

  const handleHint = () => {
    if (disabled || examMode || completedRef.current) return;
    if (!hostRef.current?.getWriter()) return;
    runIdRef.current += 1;
    hostRef.current.cancel();
    syncMetricsFromAttempts(recordCharacterHint(attemptsRef.current, charIndex, 1));
    animateNextRef.current = true;
    setQuizNonce((n) => n + 1);
  };

  const handleToggleOutline = () => {
    if (disabled || examMode || completedRef.current) return;
    const next = !outlineRef.current;
    outlineRef.current = next;
    setOutlineOn(next);
    if (next && mode === 'recall') {
      syncMetricsFromAttempts(
        markCharacterAssisted(recordCharacterHint(attemptsRef.current, charIndex, 1), charIndex)
      );
    }
    const writer = hostRef.current?.getWriter();
    if (writer) {
      if (next) void writer.showOutline();
      else void writer.hideOutline();
    }
  };

  const handleToggleStrict = () => {
    if (disabled || completedRef.current) return;
    const next = !strictRef.current;
    strictRef.current = next;
    setStrict(next);
    if (next) {
      outlineRef.current = false;
      setOutlineOn(false);
      void hostRef.current?.getWriter()?.hideOutline();
      setStatus('Strict mode — 3 misses on one stroke resets the character');
    } else {
      setStatus('Strict mode off');
    }
  };

  const handleTogglePenOnly = () => {
    const next = !penOnlyRef.current;
    penOnlyRef.current = next;
    setPenOnly(next);
    writePenOnlyPreference(next);
  };

  const handleReset = () => {
    if (disabled) return;
    runIdRef.current += 1;
    hostRef.current?.cancel();
    const nextAttempts = resetWordAttempts(attemptsRef.current, examMode || focusLayout);
    syncMetricsFromAttempts(nextAttempts);
    completedRef.current = false;
    animateNextRef.current = false;
    setCompleted(false);
    setStrokeNum(0);
    setCharIndex(0);
    setStatus(examMode ? 'Canvas cleared (attempt history kept)' : 'Trace each stroke in order');
    setQuizNonce((n) => n + 1);
  };

  if (chars.length === 0) {
    return (
      <div className="rounded-[12px] border border-dashed border-[var(--border)] bg-[var(--canvas-paper)] p-5 text-center text-xs text-[var(--ink-muted)]">
        No Hanzi to trace in this item.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {!focusLayout && chars.length > 1 && (
        <div
          className="flex flex-wrap items-center justify-center gap-1.5"
          aria-label="Characters in this word"
        >
          {chars.map((ch, index) => {
            const done = completed || Boolean(completedChars[index]);
            const current = !completed && index === charIndex;
            const label = done || !maskTargetChars ? ch : '？';
            const canJump = mode === 'guided' || completed;
            const tileCls = `inline-flex items-center justify-center min-w-[44px] h-11 px-2 rounded-[10px] border font-hanzi text-xl font-semibold transition-colors duration-[var(--dur-fast)] ${
              done
                ? 'border-[var(--mastery-gold-border)] bg-[var(--mastery-gold-soft)] text-[var(--mastery-gold-text)]'
                : current
                  ? 'border-[var(--accent)] bg-[var(--surface-selected)] text-[var(--accent-text)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]'
            } ${canJump ? 'cursor-pointer hover:border-[var(--accent)]' : ''}`;
            if (canJump) {
              return (
                <button
                  key={`${ch}-${index}`}
                  type="button"
                  onClick={() => handleJumpToChar(index)}
                  aria-current={current ? 'true' : undefined}
                  aria-label={`Jump to character ${index + 1}: ${label} (${done ? 'completed' : 'practice'})`}
                  className={tileCls}
                >
                  {label}
                </button>
              );
            }
            return (
              <span
                key={`${ch}-${index}`}
                aria-label={`Character ${index + 1}: ${done ? 'completed' : 'not yet written'}`}
                className={tileCls}
              >
                {label}
              </span>
            );
          })}
        </div>
      )}

      {!focusLayout && <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-[var(--ink-muted)]">
        <span>
          Stroke {strokeNum} / {totalStrokes || '—'}
        </span>
        <span aria-hidden="true" className="text-[var(--border-strong)]">
          ·
        </span>
        <span className={totalMistakes > 0 ? 'text-[var(--seal-text)] font-medium' : ''}>
          {totalMistakes} {totalMistakes === 1 ? 'mistake' : 'mistakes'}
        </span>
        {hintsUsed > 0 && (
          <>
            <span aria-hidden="true" className="text-[var(--border-strong)]">
              ·
            </span>
            <span className="text-[var(--amber-text)] font-medium">
              {hintsUsed} {hintsUsed === 1 ? 'hint' : 'hints'}
            </span>
          </>
        )}
        {strict && (
          <>
            <span aria-hidden="true" className="text-[var(--border-strong)]">
              ·
            </span>
            <span className="text-[var(--amber-text)] font-semibold">Strict</span>
          </>
        )}
      </div>}

      <div className="flex justify-center">
        <div
          ref={canvasBoxRef}
          className="relative w-full aspect-square rounded-[14px] border border-[var(--border-strong)] bg-[var(--canvas-paper)] overflow-hidden"
          data-focus-pad={focusLayout || undefined}
          style={{ maxWidth: focusLayout ? 'min(' + size + 'px, var(--focus-pad-limit, 100vw))' : size }}
        >
          <svg
            viewBox="0 0 260 260"
            aria-hidden="true"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            <line x1="130" y1="0" x2="130" y2="260" stroke="var(--canvas-grid)" strokeWidth="1" strokeDasharray="4 4" />
            <line x1="0" y1="130" x2="260" y2="130" stroke="var(--canvas-grid)" strokeWidth="1" strokeDasharray="4 4" />
            <line x1="0" y1="0" x2="260" y2="260" stroke="var(--canvas-grid)" strokeWidth="1" strokeDasharray="4 4" />
            <line x1="260" y1="0" x2="0" y2="260" stroke="var(--canvas-grid)" strokeWidth="1" strokeDasharray="4 4" />
          </svg>
          <div
            ref={containerRef}
            className="hanzi-canvas relative z-10 w-full h-full [&>svg]:w-full [&>svg]:h-full"
          />
          {focusLayout && (
            <StrokeGuideOverlay medians={medians} strokeIndex={strokeNum} size={renderedSize} padding={12}
              visible={!examMode && !completed && !disabled && !loadError && (mode === 'guided' || guideVisible)} />
          )}
          {loadError && (
            <div
              role="alert"
              className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--canvas-paper)] p-4 text-center text-xs text-[var(--danger-text)]"
            >
              {loadError}
            </div>
          )}
          {disabled && !loadError && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--canvas-paper)] text-xs font-semibold text-[var(--ink-muted)]">
              Paused
            </div>
          )}
        </div>
      </div>

      {!focusLayout && <>
      <p className="text-center text-xs text-[var(--ink-muted)]" role="status" aria-live="polite">
        {status}
      </p>

      <div className="flex flex-wrap items-center justify-center gap-2">
        {!examMode && (
          <>
            <ControlButton
              onClick={handleReplayStrokes}
              disabled={disabled}
              icon={Play}
              label="Replay Strokes"
            />
            <ControlButton
              onClick={handleHint}
              disabled={disabled || completed}
              icon={Lightbulb}
              label="Hint"
            />
            <ControlButton
              onClick={handleToggleOutline}
              disabled={disabled || completed}
              icon={outlineOn ? Eye : EyeOff}
              label={outlineOn ? 'Outline on' : 'Outline off'}
              pressed={outlineOn}
            />
          </>
        )}
        <ControlButton
          onClick={handleToggleStrict}
          disabled={disabled || completed}
          icon={ShieldAlert}
          label="Strict"
          pressed={strict}
        />
        <ControlButton
          onClick={handleTogglePenOnly}
          disabled={disabled}
          icon={PenTool}
          label="Pencil Only"
          pressed={penOnly}
        />
        <ControlButton onClick={handleReset} disabled={disabled} icon={RotateCcw} label="Reset" />
      </div>
      </>}
    </div>
  );
}

function ControlButton({
  onClick,
  disabled,
  icon: Icon,
  label,
  pressed,
}: {
  onClick: () => void;
  disabled?: boolean;
  icon: typeof Lightbulb;
  label: string;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-3 rounded-[10px] border text-xs font-medium transition-colors duration-[var(--dur-fast)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
        pressed
          ? 'border-[var(--accent)] bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold'
          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]'
      }`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
