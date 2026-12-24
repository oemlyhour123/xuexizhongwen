import HanziWriter from 'hanzi-writer';
import { Eye, EyeOff, Lightbulb, Play, RotateCcw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { offlineCharDataLoader } from '../lib/hanziLoader.ts';
import { extractHanziChars, gradeStrokePerformance } from '../lib/strokeGrading.ts';

export interface StrokeQuizSummary {
  word: string;
  chars: string[];
  totalMistakes: number;
  charMistakes: number[];
  hintsUsed: number;
  clean: boolean;
  suggestedRating: 1 | 2 | 3 | 4;
}

export interface StrokeQuizCanvasProps {
  word: string;
  theme: 'light' | 'dark' | 'system';
  mode?: 'recall' | 'guided';
  maskTargetChars?: boolean;
  size?: number;
  disabled?: boolean;
  replaySignal?: number;
  onComplete?: (summary: StrokeQuizSummary) => void;
}

function readCssColor(varName: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(varName).trim() || fallback;
}

/** Remounts per word so a new card can never inherit stale stroke state. */
export function StrokeQuizCanvas(props: StrokeQuizCanvasProps) {
  return <StrokeQuizCanvasInner key={props.word} {...props} />;
}

function StrokeQuizCanvasInner({
  word,
  theme,
  mode = 'recall',
  maskTargetChars = false,
  size = 200,
  disabled = false,
  replaySignal = 0,
  onComplete,
}: StrokeQuizCanvasProps) {
  const chars = useMemo(() => extractHanziChars(word), [word]);
  const containerRef = useRef<HTMLDivElement>(null);
  const writerRef = useRef<HanziWriter | null>(null);
  const runIdRef = useRef(0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const [charIndex, setCharIndex] = useState(0);
  const [strokeNum, setStrokeNum] = useState(0);
  const [totalStrokes, setTotalStrokes] = useState(0);
  const [totalMistakes, setTotalMistakes] = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [outlineOn, setOutlineOn] = useState(mode === 'guided');
  const [strict, setStrict] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [quizNonce, setQuizNonce] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState('Trace each stroke in order');
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  const totalMistakesRef = useRef(0);
  const hintsRef = useRef(0);
  const charMistakesRef = useRef<number[]>(chars.map(() => 0));
  const strictRef = useRef(false);
  const outlineRef = useRef(mode === 'guided');
  const completedRef = useRef(false);
  const animateNextRef = useRef(false);
  const prevReplaySignalRef = useRef(replaySignal);

  // Keep the outline default in sync when the quiz mode changes.
  useEffect(() => {
    const next = mode === 'guided';
    outlineRef.current = next;
    setOutlineOn(next);
  }, [mode]);

  // Track OS color scheme while the app theme is set to "system".
  useEffect(() => {
    if (theme !== 'system' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [theme]);

  useEffect(() => {
    if (disabled || chars.length === 0) return;
    const el = containerRef.current;
    if (!el) return;

    const runId = ++runIdRef.current;
    const char = chars[charIndex];
    el.innerHTML = '';
    setLoadError(null);
    setStrokeNum(0);
    setTotalStrokes(0);

    const isDark = theme === 'dark' || (theme === 'system' && systemDark);
    const strokeColor = readCssColor(
      '--canvas-stroke',
      isDark ? 'rgb(245, 245, 247)' : 'rgb(29, 29, 31)'
    );
    const outlineColor = readCssColor(
      '--canvas-outline',
      isDark ? 'rgb(58, 58, 60)' : 'rgb(209, 209, 214)'
    );
    const drawingColor = readCssColor(
      '--canvas-drawing',
      isDark ? 'rgb(77, 166, 255)' : 'rgb(0, 113, 227)'
    );
    const canvasSize = Math.max(160, Math.min(size, Math.floor(el.clientWidth || size)));
    let writer: HanziWriter;
    try {
      writer = HanziWriter.create(el, char, {
        width: canvasSize,
        height: canvasSize,
        padding: 12,
        showOutline: outlineRef.current,
        showCharacter: false,
        strokeColor,
        outlineColor,
        drawingColor,
        drawingWidth: Math.max(12, Math.round(canvasSize / 12)),
        leniency: 1.2,
        charDataLoader: (ch, onLoad, onError) => {
          offlineCharDataLoader(
            ch,
            (data) => {
              if (runId === runIdRef.current) setTotalStrokes(data.strokes.length);
              onLoad(data);
            },
            (err) => {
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
    writerRef.current = writer;

    const restartCurrentChar = () => {
      if (runId !== runIdRef.current) return;
      runIdRef.current += 1;
      writer.cancelQuiz();
      setStatus('Strict reset — write this character again from the start.');
      setQuizNonce((n) => n + 1);
    };

    const startQuiz = () => {
      if (runId !== runIdRef.current) return;
      setStatus(
        mode === 'guided' ? 'Guided tracing — outline on' : 'Write the character from memory'
      );
      const started = writer.quiz({
        leniency: 1.2,
        showHintAfterMisses: mode === 'guided' ? 1 : 3,
        highlightOnComplete: false,
        onMistake: (data) => {
          if (runId !== runIdRef.current) return;
          totalMistakesRef.current += 1;
          charMistakesRef.current = charMistakesRef.current.map((count, index) =>
            index === charIndex ? count + 1 : count
          );
          setTotalMistakes(totalMistakesRef.current);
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
          setStrokeNum(data.strokeNum + 1);
          setStatus(`Stroke ${data.strokeNum + 1} ✓ — ${data.strokesRemaining} to go`);
        },
        onComplete: () => {
          if (runId !== runIdRef.current || completedRef.current) return;
          const nextIndex = charIndex + 1;
          if (nextIndex < chars.length) {
            setStatus(`Character ${charIndex + 1} done — next character`);
            setCharIndex(nextIndex);
            return;
          }
          completedRef.current = true;
          setCompleted(true);
          const grade = gradeStrokePerformance(
            totalMistakesRef.current,
            chars.length,
            hintsRef.current
          );
          setStatus(grade.label);
          onCompleteRef.current?.({
            word,
            chars,
            totalMistakes: totalMistakesRef.current,
            charMistakes: [...charMistakesRef.current],
            hintsUsed: hintsRef.current,
            clean: grade.clean,
            suggestedRating: grade.suggestedRating,
          });
        },
      });
      if (started && typeof started.catch === 'function') {
        started.catch(() => {
          /* Missing local data surfaces through charDataLoader above. */
        });
      }
    };

    if (animateNextRef.current) {
      animateNextRef.current = false;
      setStatus('Animating stroke order…');
      void writer.showOutline();
      void writer.animateCharacter({
        onComplete: () => {
          if (runId === runIdRef.current) startQuiz();
        },
      });
    } else {
      startQuiz();
    }

    return () => {
      runIdRef.current += 1;
      writer.cancelQuiz();
      el.innerHTML = '';
      if (writerRef.current === writer) writerRef.current = null;
    };
  }, [chars, charIndex, theme, systemDark, mode, size, disabled, quizNonce, word]);

  const handleReplayStrokes = useCallback(() => {
    if (disabled || chars.length === 0) return;
    runIdRef.current += 1;
    writerRef.current?.cancelQuiz();
    if (mode === 'recall' && !completedRef.current) {
      hintsRef.current += 1;
      setHintsUsed(hintsRef.current);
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
  }, [disabled, chars.length, mode]);

  useEffect(() => {
    if (replaySignal > 0 && replaySignal !== prevReplaySignalRef.current) {
      prevReplaySignalRef.current = replaySignal;
      handleReplayStrokes();
    } else {
      prevReplaySignalRef.current = replaySignal;
    }
  }, [replaySignal, handleReplayStrokes]);

  const handleJumpToChar = (targetIdx: number) => {
    if (disabled || targetIdx < 0 || targetIdx >= chars.length) return;
    if (!(mode === 'guided' || completedRef.current)) return;
    runIdRef.current += 1;
    writerRef.current?.cancelQuiz();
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
    if (disabled || completedRef.current) return;
    const writer = writerRef.current;
    if (!writer) return;
    runIdRef.current += 1;
    writer.cancelQuiz();
    hintsRef.current += 1;
    setHintsUsed(hintsRef.current);
    animateNextRef.current = true;
    setQuizNonce((n) => n + 1);
  };

  const handleToggleOutline = () => {
    if (disabled || completedRef.current) return;
    const next = !outlineRef.current;
    outlineRef.current = next;
    setOutlineOn(next);
    if (next && mode === 'recall') {
      hintsRef.current += 1;
      setHintsUsed(hintsRef.current);
    }
    const writer = writerRef.current;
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
      void writerRef.current?.hideOutline();
      setStatus('Strict mode — 3 misses on one stroke resets the character');
    } else {
      setStatus('Strict mode off');
    }
  };

  const handleReset = () => {
    if (disabled) return;
    runIdRef.current += 1;
    writerRef.current?.cancelQuiz();
    totalMistakesRef.current = 0;
    hintsRef.current = 0;
    charMistakesRef.current = chars.map(() => 0);
    completedRef.current = false;
    animateNextRef.current = false;
    setTotalMistakes(0);
    setHintsUsed(0);
    setCompleted(false);
    setStrokeNum(0);
    setCharIndex(0);
    setStatus('Trace each stroke in order');
    setQuizNonce((n) => n + 1);
  };

  if (chars.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--bg)] p-4 text-center text-xs text-[var(--ink-muted)]">
        No Hanzi to trace in this item.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div
        className="flex flex-wrap items-center justify-center gap-1.5"
        aria-label="Characters in this word"
      >
        {chars.map((ch, index) => {
          const done = completed || index < charIndex;
          const current = !completed && index === charIndex;
          const label = done || !maskTargetChars ? ch : '?';
          const canJump = mode === 'guided' || completed;
          const tileCls = `inline-flex items-center justify-center min-w-[44px] h-11 px-2 rounded-xl border font-hanzi text-xl font-bold transition-colors ${
            done
              ? 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]'
              : current
                ? 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)]'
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

      <div className="flex flex-wrap items-center justify-center gap-2 text-[0.6875rem] font-mono text-[var(--ink-muted)]">
        <span className="px-2 py-1 rounded-lg bg-[var(--surface-muted)]">
          Stroke {strokeNum} / {totalStrokes || '—'}
        </span>
        <span
          className={`px-2 py-1 rounded-lg ${
            totalMistakes > 0
              ? 'bg-[var(--seal-soft)] text-[var(--seal-text)]'
              : 'bg-[var(--surface-muted)]'
          }`}
        >
          Mistakes {totalMistakes}
        </span>
        {hintsUsed > 0 && (
          <span className="px-2 py-1 rounded-lg bg-[var(--amber-soft)] text-[var(--amber-text)]">
            Hints {hintsUsed}
          </span>
        )}
        {strict && (
          <span className="px-2 py-1 rounded-lg bg-[var(--amber-soft)] text-[var(--amber-text)]">
            Strict
          </span>
        )}
      </div>

      <div className="flex justify-center">
        <div
          className="relative w-full aspect-square rounded-2xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden"
          style={{ maxWidth: size }}
        >
          <div
            ref={containerRef}
            className="hanzi-canvas w-full h-full [&>svg]:w-full [&>svg]:h-full"
          />
          {loadError && (
            <div className="absolute inset-0 flex items-center justify-center bg-[var(--bg)]/95 p-4 text-center text-xs text-[var(--seal-text)]">
              {loadError}
            </div>
          )}
          {disabled && !loadError && (
            <div className="absolute inset-0 flex items-center justify-center bg-[var(--bg)]/80 text-xs font-semibold text-[var(--ink-muted)]">
              Paused
            </div>
          )}
        </div>
      </div>

      <p className="text-center text-[0.6875rem] text-[var(--ink-muted)]" aria-live="polite">
        {status}
      </p>

      <div className="flex flex-wrap items-center justify-center gap-2">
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
        <ControlButton
          onClick={handleToggleStrict}
          disabled={disabled || completed}
          icon={ShieldAlert}
          label="Strict"
          pressed={strict}
        />
        <ControlButton onClick={handleReset} disabled={disabled} icon={RotateCcw} label="Reset" />
      </div>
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
      className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-40 ${
        pressed
          ? 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)]'
          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
      }`}
    >
      <Icon className="w-3.5 h-3.5" />
      {label}
    </button>
  );
}
