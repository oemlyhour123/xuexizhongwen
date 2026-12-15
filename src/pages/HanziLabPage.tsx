import HanziWriter from 'hanzi-writer';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Pencil,
  Play,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ToneColoredWord } from '../components/ToneText.tsx';
import { getLessonById, HANZI_BY_CHAR, UNIT1_LESSONS } from '../data/curriculum.ts';
import { UNIT1_LOOK_ALIKES } from '../data/unit1Review.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import { logStudyActivity, type AppSettings } from '../lib/db.ts';
import type { StudyRecord } from '../lib/fsrs.ts';
import { offlineCharDataLoader } from '../lib/hanziLoader.ts';
import { matchToneNumberedPinyin, numberedToMarkedPinyin } from '../lib/pinyinTools.ts';
import type { HanziItem } from '../types/curriculum.ts';

interface HanziLabPageProps {
  initialLessonId?: string;
  initialChar?: string;
  records: StudyRecord[];
  settings: AppSettings;
  onRefreshData: () => void;
}

export function HanziLabPage({
  initialLessonId = 'lesson-1',
  initialChar,
  records,
  settings,
  onRefreshData,
}: HanziLabPageProps) {
  const [viewMode, setViewMode] = useState<'lesson-1' | 'lesson-2' | 'lesson-3' | 'contrast'>(
    (initialLessonId as 'lesson-1' | 'lesson-2' | 'lesson-3') || 'lesson-1'
  );
  const [selectedChar, setSelectedChar] = useState<string>(initialChar || '超');

  // HanziWriter state
  const writerContainerRef = useRef<HTMLDivElement>(null);
  const writerRef = useRef<HanziWriter | null>(null);
  const pointerLeniencyRef = useRef(1.2);
  const [showOutline, setShowOutline] = useState(true);
  const [quizActive, setQuizActive] = useState(false);
  const [strokeStatus, setStrokeStatus] = useState<string>('Ready — Animate or Quiz strokes');
  const [strokeCount, setStrokeCount] = useState<number | null>(null);

  // Tone-enforced Pinyin input drill
  const [pinyinInput, setPinyinInput] = useState('');
  const [pinyinFeedback, setPinyinFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Contrast quiz state
  const [contrastQuizIdx, setContrastQuizIdx] = useState(0);
  const [contrastChoice, setContrastChoice] = useState<string | null>(null);

  useEffect(() => {
    if (initialChar && HANZI_BY_CHAR.has(initialChar)) {
      const item = HANZI_BY_CHAR.get(initialChar)!;
      setViewMode(item.lessonId as 'lesson-1' | 'lesson-2' | 'lesson-3');
      setSelectedChar(initialChar);
    } else if (initialLessonId && initialLessonId !== viewMode) {
      const l = getLessonById(initialLessonId);
      setViewMode(l.id as 'lesson-1' | 'lesson-2' | 'lesson-3');
      setSelectedChar(l.hanzi[0]?.char ?? '超');
    }
  }, [initialChar, initialLessonId]);

  const activeLesson = useMemo(
    () => (viewMode === 'contrast' ? UNIT1_LESSONS[0] : getLessonById(viewMode)),
    [viewMode]
  );

  const activeItem: HanziItem = useMemo(() => {
    const exact = HANZI_BY_CHAR.get(selectedChar);
    if (exact && (viewMode === 'contrast' || exact.lessonId === viewMode)) {
      return exact;
    }
    return activeLesson.hanzi[0];
  }, [selectedChar, activeLesson, viewMode]);

  const recordMap = useMemo(() => new Map(records.map((r) => [r.lexemeId, r])), [records]);

  useEffect(() => {
    if (viewMode === 'contrast') return;
    const el = writerContainerRef.current;
    if (!el) return;
    el.innerHTML = '';
    setQuizActive(false);
    setStrokeStatus('Ready — Animate or Quiz strokes');
    setPinyinInput('');
    setPinyinFeedback(null);

    const isDark = settings.theme === 'dark';
    const writer = HanziWriter.create(el, activeItem.char, {
      width: 220,
      height: 220,
      padding: 14,
      showOutline,
      showCharacter: true,
      strokeAnimationSpeed: 1.2,
      delayBetweenStrokes: 180,
      strokeColor: isDark ? '#F2EFE9' : '#1C1917',
      radicalColor: isDark ? '#EF6451' : '#C83E2B',
      outlineColor: isDark ? '#3F3A34' : '#D6CFC4',
      drawingColor: isDark ? '#60A5FA' : '#1D4ED8',
      drawingWidth: 18,
      leniency: pointerLeniencyRef.current,
      charDataLoader: (ch, onLoad, onError) => {
        offlineCharDataLoader(
          ch,
          (data) => {
            setStrokeCount(data.strokes.length);
            onLoad(data);
          },
          onError
        );
      },
    });

    writerRef.current = writer;

    return () => {
      writer.cancelQuiz();
      el.innerHTML = '';
      writerRef.current = null;
    };
  }, [activeItem.char, settings.theme, viewMode]);

  useEffect(() => {
    if (!writerRef.current) return;
    if (showOutline) writerRef.current.showOutline();
    else writerRef.current.hideOutline();
  }, [showOutline]);

  const handleAnimate = () => {
    const w = writerRef.current;
    if (!w) return;
    w.cancelQuiz();
    setQuizActive(false);
    setStrokeStatus('Animating stroke order...');
    w.animateCharacter({
      onComplete: () => setStrokeStatus('Stroke animation complete.'),
    });
  };

  const handleStartQuiz = () => {
    const w = writerRef.current;
    if (!w) return;
    setQuizActive(true);
    setStrokeStatus('Draw strokes in order inside the 米字格 grid...');
    w.quiz({
      leniency: pointerLeniencyRef.current,
      showHintAfterMisses: 2,
      highlightOnComplete: true,
      onCorrectStroke: (data) => {
        setStrokeStatus(
          `Stroke ${data.strokeNum + 1} correct (${data.strokesRemaining} remaining)`
        );
      },
      onMistake: (data) => {
        setStrokeStatus(
          `Check stroke ${data.strokeNum + 1} direction/order (mistakes: ${data.totalMistakes})`
        );
      },
      onComplete: async (summary) => {
        setQuizActive(false);
        setStrokeStatus(`Completed “${summary.character}” with ${summary.totalMistakes} mistake(s)!`);
        await logStudyActivity(`c-${activeItem.char}`, 'language', 12, summary.totalMistakes === 0 ? 4 : 3);
        onRefreshData();
      },
    });
  };

  const handleCheckPinyin = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = matchToneNumberedPinyin(pinyinInput, activeItem.pinyin, activeItem.tone);
    if (res.matches) {
      setPinyinFeedback({
        ok: true,
        msg: `Correct! ${res.markedInput} (Tone ${activeItem.tone})`,
      });
      await logStudyActivity(`py-${activeItem.char}`, 'language', 5, 4);
      onRefreshData();
    } else {
      setPinyinFeedback({
        ok: false,
        msg: `Got “${res.markedInput || pinyinInput}”. Remember tone number 1–4 (expected: ${activeItem.pinyin}).`,
      });
    }
  };

  // Contrast quiz prompt
  const contrastItems = useMemo(
    () =>
      UNIT1_LOOK_ALIKES.flatMap((pair) => [
        { pair, targetChar: pair.chars[0], word: pair.sampleWords[0][0], pinyin: pair.pinyins[0], gloss: pair.glosses[0] },
        { pair, targetChar: pair.chars[1], word: pair.sampleWords[1][0], pinyin: pair.pinyins[1], gloss: pair.glosses[1] },
      ]),
    []
  );
  const currentContrastQ = contrastItems[contrastQuizIdx % contrastItems.length];

  return (
    <div className="space-y-5">
      {/* Top Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {UNIT1_LESSONS.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => {
                setViewMode(l.id as 'lesson-1' | 'lesson-2' | 'lesson-3');
                setSelectedChar(l.hanzi[0].char);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border ${
                viewMode === l.id
                  ? 'bg-[var(--seal)] text-white border-[var(--seal)]'
                  : 'bg-[var(--surface)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              L{l.number} · {l.title}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setViewMode('contrast')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border ${
              viewMode === 'contrast'
                ? 'bg-[var(--amber)] text-white border-[var(--amber)]'
                : 'bg-[var(--surface)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            比一比 Contrast Lab
          </button>
        </div>
      </div>

      {viewMode === 'contrast' ? (
        <div className="space-y-5">
          {/* Contrast Discrimination Quiz */}
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
            <div className="flex items-baseline justify-between">
              <div>
                <h2 className="text-base font-semibold">比一比 Rapid Discrimination Check</h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  Pick the exact character based on semantic radical &amp; meaning (Review 1 pairs).
                </p>
              </div>
              <span className="font-mono text-xs text-[var(--ink-muted)]">
                {(contrastQuizIdx % contrastItems.length) + 1} / {contrastItems.length}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs text-[var(--ink-muted)] uppercase tracking-wider">Target Word / Meaning</div>
                <div className="text-lg font-bold mt-1">
                  {currentContrastQ.pinyin} — <span className="text-[var(--seal)]">{currentContrastQ.gloss}</span>
                </div>
                <div className="text-xs text-[var(--ink-muted)] mt-1">
                  Sample phrase: <span className="font-medium">{currentContrastQ.word.replace(currentContrastQ.targetChar, '□')}</span>
                </div>
              </div>

              <div className="flex gap-3">
                {currentContrastQ.pair.chars.map((ch) => {
                  const chosen = contrastChoice === ch;
                  const isCorrect = ch === currentContrastQ.targetChar;
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => {
                        setContrastChoice(ch);
                        playMandarinAudio({ text: currentContrastQ.word, voice: settings.voiceGender });
                      }}
                      className={`w-16 h-16 rounded-2xl border font-kaiti text-3xl font-bold flex items-center justify-center transition-colors ${
                        contrastChoice
                          ? isCorrect
                            ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade)]'
                            : chosen
                              ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal)]'
                              : 'bg-[var(--surface)] border-[var(--border)] opacity-60'
                          : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--seal)]'
                      }`}
                    >
                      {ch}
                    </button>
                  );
                })}
              </div>
            </div>

            {contrastChoice && (
              <div className="flex items-center justify-between gap-3 text-xs bg-[var(--surface-muted)] rounded-xl px-4 py-2.5">
                <span>{currentContrastQ.pair.distinctionHint}</span>
                <button
                  type="button"
                  onClick={() => {
                    setContrastChoice(null);
                    setContrastQuizIdx((i) => i + 1);
                  }}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--bg)] font-semibold"
                >
                  Next Pair →
                </button>
              </div>
            )}
          </div>

          {/* All 6 Look-Alike Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {UNIT1_LOOK_ALIKES.map((pair) => (
              <div
                key={pair.id}
                className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3"
              >
                <div className="grid grid-cols-2 gap-3">
                  {[0, 1].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        const ch = pair.chars[idx];
                        if (HANZI_BY_CHAR.has(ch)) {
                          setSelectedChar(ch);
                          setViewMode(HANZI_BY_CHAR.get(ch)!.lessonId as 'lesson-1' | 'lesson-2' | 'lesson-3');
                        }
                      }}
                      className="text-left p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--seal)]"
                    >
                      <div className="flex items-baseline gap-2">
                        <span className="font-kaiti text-3xl font-bold">{pair.chars[idx]}</span>
                        <span className="text-xs font-mono text-[var(--seal)]">{pair.pinyins[idx]}</span>
                      </div>
                      <div className="text-xs text-[var(--ink-muted)] mt-1">{pair.glosses[idx]}</div>
                      <div className="text-xs font-medium mt-1.5">
                        {pair.sampleWords[idx].join(' · ')}
                      </div>
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                  <strong className="text-[var(--ink)]">Distinction:</strong> {pair.distinctionHint}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Character Selector Grid */}
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
            <div className="text-xs font-semibold text-[var(--ink-muted)]">
              Main 生字 ({activeLesson.hanzi.length})
            </div>
            <div className="flex flex-wrap gap-2">
              {activeLesson.hanzi.map((h) => {
                const active = activeItem.char === h.char;
                const mastered = (recordMap.get(`c-${h.char}`)?.fsrsCard.stability ?? 0) >= 2;
                return (
                  <button
                    key={h.char}
                    type="button"
                    onClick={() => setSelectedChar(h.char)}
                    className={`relative px-3 py-2 rounded-xl border text-center min-w-[54px] transition-colors ${
                      active
                        ? 'bg-[var(--seal-soft)] border-[var(--seal)] ring-1 ring-[var(--seal)]'
                        : 'bg-[var(--bg)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    <div className={`font-kaiti text-2xl leading-none ${settings.toneColors ? `tone-${h.tone}` : ''}`}>
                      {h.char}
                    </div>
                    <div className="text-[10px] font-mono text-[var(--ink-muted)] mt-1">{h.pinyin}</div>
                    {mastered && (
                      <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[var(--jade)]" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="text-xs font-semibold text-[var(--ink-muted)] pt-2 border-t border-[var(--border)]">
              Reading 生字 ({activeLesson.readingHanzi.length})
            </div>
            <div className="flex flex-wrap gap-2">
              {activeLesson.readingHanzi.map((h) => {
                const active = activeItem.char === h.char;
                return (
                  <button
                    key={h.char}
                    type="button"
                    onClick={() => setSelectedChar(h.char)}
                    className={`px-3 py-1.5 rounded-xl border text-center min-w-[50px] ${
                      active
                        ? 'bg-[var(--seal-soft)] border-[var(--seal)]'
                        : 'bg-[var(--bg)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    <div className={`font-kaiti text-xl leading-none ${settings.toneColors ? `tone-${h.tone}` : ''}`}>
                      {h.char}
                    </div>
                    <div className="text-[10px] font-mono text-[var(--ink-muted)] mt-0.5">{h.pinyin}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Character Studio */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Interactive 米字格 Stroke Canvas */}
            <div className="lg:col-span-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 flex flex-col items-center space-y-4">
              <div className="w-full flex items-center justify-between text-xs text-[var(--ink-muted)]">
                <span>Interactive 米字格 Canvas</span>
                <span className="font-mono">{strokeCount ? `${strokeCount} strokes` : 'Loading...'}</span>
              </div>

              <div
                className="relative w-[220px] h-[220px] rounded-2xl border-2 border-[var(--border)] bg-[var(--bg)] overflow-hidden flex items-center justify-center"
                onPointerDown={(e) => {
                  pointerLeniencyRef.current = e.pointerType === 'mouse' ? 1.3 : 1.05;
                }}
              >
                {/* 米字格 SVG background guides */}
                <svg
                  viewBox="0 0 220 220"
                  className="absolute inset-0 w-full h-full pointer-events-none opacity-45"
                >
                  <line x1="110" y1="0" x2="110" y2="220" stroke="var(--border)" strokeDasharray="4 4" />
                  <line x1="0" y1="110" x2="220" y2="110" stroke="var(--border)" strokeDasharray="4 4" />
                  <line x1="0" y1="0" x2="220" y2="220" stroke="var(--border)" strokeDasharray="4 4" />
                  <line x1="220" y1="0" x2="0" y2="220" stroke="var(--border)" strokeDasharray="4 4" />
                </svg>

                <div ref={writerContainerRef} className="hanzi-canvas relative z-10 w-[220px] h-[220px]" />
              </div>

              <div className="flex flex-wrap justify-center gap-2 w-full">
                <button
                  type="button"
                  onClick={handleAnimate}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-semibold"
                >
                  <Play className="w-3.5 h-3.5" />
                  Animate
                </button>
                <button
                  type="button"
                  onClick={handleStartQuiz}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold ${
                    quizActive
                      ? 'bg-[var(--seal)] text-white'
                      : 'bg-[var(--jade)] text-white'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  {quizActive ? 'Restart Quiz' : 'Stroke Quiz'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowOutline((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-medium"
                >
                  {showOutline ? <Eye className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
                  {showOutline ? 'Outline On' : 'No Outline'}
                </button>
              </div>

              <div className="w-full text-center text-xs text-[var(--ink-muted)] bg-[var(--bg)] rounded-xl px-3 py-2 border border-[var(--border)]">
                {strokeStatus}
              </div>
            </div>

            {/* Right: Etymology, Component Tree, Tone-Pinyin Drill & 读一读 Compounds */}
            <div className="lg:col-span-7 space-y-4">
              <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-baseline gap-3">
                      <span className={`font-kaiti text-5xl font-bold ${settings.toneColors ? `tone-${activeItem.tone}` : ''}`}>
                        {activeItem.char}
                      </span>
                      {activeItem.traditional !== activeItem.char && (
                        <span className="font-kaiti text-2xl text-[var(--ink-muted)]" title="Traditional form">
                          ({activeItem.traditional})
                        </span>
                      )}
                      <span className="font-mono text-lg font-semibold text-[var(--seal)]">
                        {activeItem.pinyin}
                      </span>
                    </div>
                    <div className="text-base font-medium mt-1">{activeItem.gloss}</div>
                    <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                      Radical: {activeItem.radical} · {activeItem.radicalName}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => playMandarinAudio({ text: activeItem.char, voice: settings.voiceGender })}
                    className="p-2.5 rounded-xl bg-[var(--seal-soft)] text-[var(--seal)]"
                    aria-label="Hear character pronunciation"
                  >
                    <Volume2 className="w-5 h-5" />
                  </button>
                </div>

                {activeItem.polyphoneAlert && (
                  <div className="rounded-xl bg-[var(--amber-soft)] border border-[var(--border)] px-3.5 py-2.5 text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" />
                    <span>{activeItem.polyphoneAlert}</span>
                  </div>
                )}

                {/* Functional Component Breakdown */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Functional Components
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {activeItem.components.map((c, idx) => (
                      <div
                        key={idx}
                        className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-xs flex items-center gap-2"
                      >
                        <span className="font-kaiti text-lg font-bold">{c.part}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            c.role === 'semantic'
                              ? 'bg-[var(--jade-soft)] text-[var(--jade)]'
                              : c.role === 'phonetic'
                                ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                                : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                          }`}
                        >
                          {c.role}
                        </span>
                        <span className="text-[var(--ink-muted)]">{c.hint}</span>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                    {activeItem.etymologyNote}
                  </p>
                </div>

                {/* Tone-Enforced Pinyin Typing Drill */}
                <form
                  onSubmit={handleCheckPinyin}
                  className="pt-3 border-t border-[var(--border)] space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold">Tone-Number Pinyin Check</span>
                    <span className="text-[var(--ink-muted)] font-mono">
                      Live: {numberedToMarkedPinyin(pinyinInput) || 'e.g. chao1'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={pinyinInput}
                      onChange={(e) => {
                        setPinyinInput(e.target.value);
                        setPinyinFeedback(null);
                      }}
                      placeholder={`Type pinyin + tone 1-4 (e.g. ${activeItem.pinyin.replace(/[āáǎà]/g, 'a').replace(/[ēéěè]/g, 'e')} + ${activeItem.tone})`}
                      autoCapitalize="none"
                      autoCorrect="off"
                      className="flex-1 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] font-mono"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold"
                    >
                      Verify
                    </button>
                  </div>
                  {pinyinFeedback && (
                    <div
                      className={`text-xs flex items-center gap-1.5 font-medium ${
                        pinyinFeedback.ok ? 'text-[var(--jade)]' : 'text-[var(--seal)]'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {pinyinFeedback.msg}
                    </div>
                  )}
                </form>
              </div>

              {/* 读一读 Compound Tree */}
              <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
                <div className="flex items-baseline justify-between">
                  <h3 className="text-sm font-semibold">读一读 Morphological Compounds (以字组词)</h3>
                  <span className="text-xs text-[var(--ink-muted)]">Click any phrase to hear</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeItem.compounds.map((comp) => (
                    <button
                      key={comp.word}
                      type="button"
                      onClick={() => playMandarinAudio({ text: comp.word, voice: settings.voiceGender })}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--seal)] text-left"
                    >
                      <div>
                        <div className="text-base font-semibold">
                          <ToneColoredWord
                            text={comp.word}
                            tones={comp.tones}
                            enabled={settings.toneColors}
                          />
                        </div>
                        <div className="text-[11px] font-mono text-[var(--ink-muted)]">
                          {comp.pinyin} · {comp.gloss}
                        </div>
                      </div>
                      <Volume2 className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
