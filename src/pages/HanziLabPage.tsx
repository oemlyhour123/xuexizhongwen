import HanziWriter from 'hanzi-writer';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  GitCompare,
  Pencil,
  Play,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LessonPicker } from '../components/LessonPicker.tsx';
import { ToneColoredWord } from '../components/ToneText.tsx';
import { BOOK5_LOOK_ALIKES, BOOK5_POLYPHONES } from '../data/book5Reviews.ts';
import {
  getHanziInLesson,
  getHanziLexemeId,
  getLessonById,
  HANZI_BY_CHAR,
} from '../data/curriculum.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import { logStudyActivity, type AppSettings } from '../lib/db.ts';
import type { StudyRecord } from '../lib/fsrs.ts';
import { offlineCharDataLoader } from '../lib/hanziLoader.ts';
import { matchToneNumberedPinyin, numberedToMarkedPinyin } from '../lib/pinyinTools.ts';
import type { HanziItem } from '../types/curriculum.ts';

type ContrastSubTab = 'lookalikes' | 'polyphones';
type LookAlikeFilter = 'all' | 'unit-1' | 'unit-2' | 'unit-3' | 'unit-4' | 'final';
type PolyUnitFilter = 'all' | 'unit-1' | 'unit-2' | 'unit-3' | 'unit-4';

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

function readCssColor(varName: string, fallback: string): string {
  return (
    getComputedStyle(document.documentElement).getPropertyValue(varName).trim() || fallback
  );
}

interface HanziLabPageProps {
  initialLessonId?: string;
  initialChar?: string;
  initialMode?: 'lesson' | 'contrast';
  initialContrastSubTab?: ContrastSubTab;
  records: StudyRecord[];
  settings: AppSettings;
  onRefreshData: () => void;
  onStateChange?: (next: {
    lessonId?: string;
    char?: string;
    mode?: 'lesson' | 'contrast';
    contrastSubTab?: ContrastSubTab;
  }) => void;
}

export function HanziLabPage({
  initialLessonId = 'lesson-1',
  initialChar,
  initialMode = 'lesson',
  initialContrastSubTab = 'lookalikes',
  records,
  settings,
  onRefreshData,
  onStateChange,
}: HanziLabPageProps) {
  const [mode, setMode] = useState<'lesson' | 'contrast'>(initialMode);
  const [lessonId, setLessonId] = useState<string>(initialLessonId);
  const [selectedChar, setSelectedChar] = useState<string>(
    initialChar || getLessonById(initialLessonId).hanzi[0]?.char || '超'
  );
  const [contrastSubTab, setContrastSubTab] = useState<ContrastSubTab>(initialContrastSubTab);
  const [lookAlikeUnitFilter, setLookAlikeUnitFilter] = useState<LookAlikeFilter>('all');
  const [polyUnitFilter, setPolyUnitFilter] = useState<PolyUnitFilter>('all');

  // HanziWriter state
  const writerContainerRef = useRef<HTMLDivElement>(null);
  const writerRef = useRef<HanziWriter | null>(null);
  const pointerLeniencyRef = useRef(1.2);
  const [showOutline, setShowOutline] = useState(true);
  const [quizActive, setQuizActive] = useState(false);
  const [strokeStatus, setStrokeStatus] = useState<string>('Ready — Animate or Quiz strokes');
  const [strokeCount, setStrokeCount] = useState<number | null>(null);
  const [systemDark, setSystemDark] = useState(false);

  // Tone-enforced Pinyin input drill
  const [pinyinInput, setPinyinInput] = useState('');
  const [pinyinFeedback, setPinyinFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Contrast quiz state (比一比 & 多音字)
  const [contrastQuizIdx, setContrastQuizIdx] = useState(0);
  const [contrastChoice, setContrastChoice] = useState<string | null>(null);
  const [polyQuizIdx, setPolyQuizIdx] = useState(0);
  const [polyChoicePinyin, setPolyChoicePinyin] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    setContrastSubTab(initialContrastSubTab);
  }, [initialContrastSubTab]);

  useEffect(() => {
    if (initialChar) {
      const lessonHit = getHanziInLesson(initialLessonId, initialChar);
      if (lessonHit) {
        setLessonId(lessonHit.lessonId);
        setSelectedChar(lessonHit.char);
        setMode('lesson');
      } else if (HANZI_BY_CHAR.has(initialChar)) {
        const item = HANZI_BY_CHAR.get(initialChar)!;
        setLessonId(item.lessonId);
        setSelectedChar(initialChar);
        setMode('lesson');
      }
    } else if (initialLessonId) {
      const l = getLessonById(initialLessonId);
      setLessonId(l.id);
      setSelectedChar(l.hanzi[0]?.char ?? '超');
    }
  }, [initialChar, initialLessonId]);

  const activeLesson = useMemo(() => getLessonById(lessonId), [lessonId]);

  const activeItem: HanziItem = useMemo(() => {
    const exactInLesson =
      activeLesson.hanzi.find((h) => h.char === selectedChar) ??
      activeLesson.readingHanzi.find((h) => h.char === selectedChar);
    if (exactInLesson) return exactInLesson;
    return activeLesson.hanzi[0];
  }, [selectedChar, activeLesson]);

  const recordMap = useMemo(() => new Map(records.map((r) => [r.lexemeId, r])), [records]);

  // Track the OS colour scheme so the stroke canvas follows a "system" theme
  useEffect(() => {
    if (settings.theme !== 'system') return;
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const sync = () => setSystemDark(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [settings.theme]);

  useEffect(() => {
    if (mode === 'contrast') return;
    const el = writerContainerRef.current;
    if (!el) return;
    el.innerHTML = '';
    setQuizActive(false);
    setStrokeStatus('Ready — Animate or Quiz strokes');
    setPinyinInput('');
    setPinyinFeedback(null);

    const isDark =
      settings.theme === 'dark' || (settings.theme === 'system' && systemDark);
    // The app shell toggles the root `.dark` class in a parent effect, which runs
    // after child effects; if it has not synced yet use the matching fallback palette.
    const rootSynced = document.documentElement.classList.contains('dark') === isDark;
    const canvasColor = (varName: string, fallback: string) =>
      rootSynced ? readCssColor(varName, fallback) : fallback;
    const canvasSize = Math.max(160, Math.min(220, Math.floor(el.clientWidth || 220)));
    const writer = HanziWriter.create(el, activeItem.char, {
      width: canvasSize,
      height: canvasSize,
      padding: 14,
      showOutline,
      showCharacter: true,
      strokeAnimationSpeed: 1.2,
      delayBetweenStrokes: 180,
      strokeColor: canvasColor(
        '--canvas-stroke',
        isDark ? 'rgb(245, 245, 247)' : 'rgb(29, 29, 31)'
      ),
      radicalColor: canvasColor(
        '--canvas-radical',
        isDark ? 'rgb(255, 133, 117)' : 'rgb(201, 59, 43)'
      ),
      outlineColor: canvasColor(
        '--canvas-outline',
        isDark ? 'rgb(58, 58, 60)' : 'rgb(209, 209, 214)'
      ),
      drawingColor: canvasColor(
        '--canvas-drawing',
        isDark ? 'rgb(77, 166, 255)' : 'rgb(0, 113, 227)'
      ),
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
  }, [activeItem.char, settings.theme, systemDark, mode, lessonId]);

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
        setStrokeStatus(
          `Completed “${summary.character}” with ${formatCount(summary.totalMistakes)} ${
            summary.totalMistakes === 1 ? 'mistake' : 'mistakes'
          }!`
        );
        await logStudyActivity(
          getHanziLexemeId(activeItem),
          'language',
          12,
          summary.totalMistakes === 0 ? 4 : 3
        );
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
      await logStudyActivity(`py-${getHanziLexemeId(activeItem)}`, 'language', 5, 4);
      onRefreshData();
    } else {
      setPinyinFeedback({
        ok: false,
        msg: `Got “${res.markedInput || pinyinInput}”. Remember tone number 1–5 (expected: ${activeItem.pinyin}).`,
      });
    }
  };

  // 比一比 Filtered pairs & quiz
  const filteredLookAlikes = useMemo(() => {
    if (lookAlikeUnitFilter === 'all') return BOOK5_LOOK_ALIKES;
    return BOOK5_LOOK_ALIKES.filter((pair) => pair.unitId === lookAlikeUnitFilter);
  }, [lookAlikeUnitFilter]);

  const contrastItems = useMemo(
    () =>
      filteredLookAlikes.flatMap((pair) => [
        {
          pair,
          targetChar: pair.chars[0],
          word: pair.sampleWords[0][0],
          pinyin: pair.pinyins[0],
          gloss: pair.glosses[0],
        },
        {
          pair,
          targetChar: pair.chars[1],
          word: pair.sampleWords[1][0],
          pinyin: pair.pinyins[1],
          gloss: pair.glosses[1],
        },
      ]),
    [filteredLookAlikes]
  );
  const currentContrastQ = contrastItems[contrastQuizIdx % Math.max(1, contrastItems.length)];

  // 多音字 Filtered items & context quiz
  const filteredPolyphones = useMemo(() => {
    if (polyUnitFilter === 'all') return BOOK5_POLYPHONES;
    return BOOK5_POLYPHONES.filter((p) => p.unitIds.includes(polyUnitFilter));
  }, [polyUnitFilter]);

  const polyQuizItems = useMemo(
    () =>
      filteredPolyphones.flatMap((poly) =>
        poly.readings.map((reading) => ({ poly, reading }))
      ),
    [filteredPolyphones]
  );
  const currentPolyQ = polyQuizItems[polyQuizIdx % Math.max(1, polyQuizItems.length)];

  const jumpToCharCanvas = (ch: string) => {
    const hit = HANZI_BY_CHAR.get(ch);
    if (!hit) return;
    setLessonId(hit.lessonId);
    setSelectedChar(hit.char);
    setMode('lesson');
    onStateChange?.({ lessonId: hit.lessonId, char: hit.char, mode: 'lesson' });
  };

  return (
    <div className="space-y-5">
      {/* Top Mode & Lesson Switcher */}
      <LessonPicker
        selectedLessonId={lessonId}
        onSelectLesson={(id) => {
          const l = getLessonById(id);
          const firstChar = l.hanzi[0]?.char ?? '超';
          setLessonId(id);
          setSelectedChar(firstChar);
          setMode('lesson');
          onStateChange?.({ lessonId: id, char: firstChar, mode: 'lesson' });
        }}
        rightSlot={
          <button
            type="button"
            onClick={() => {
              const nextMode = mode === 'contrast' ? 'lesson' : 'contrast';
              setMode(nextMode);
              onStateChange?.({
                mode: nextMode,
                contrastSubTab,
                lessonId,
                char: activeItem?.char,
              });
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
              mode === 'contrast'
                ? 'bg-[var(--amber-fill)] text-white border-[var(--amber-fill)]'
                : 'bg-[var(--surface)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>比一比 &amp; 多音字 Contrast Trainer</span>
          </button>
        }
      />

      {mode === 'contrast' ? (
        <div className="space-y-5">
          {/* Sub-tab header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl bg-[var(--surface)] border border-[var(--border)] p-1 gap-1">
              <button
                type="button"
                onClick={() => {
                  setContrastSubTab('lookalikes');
                  onStateChange?.({ mode: 'contrast', contrastSubTab: 'lookalikes' });
                }}
                className={`px-3.5 py-1.5 min-h-11 rounded-lg text-xs font-semibold transition-colors ${
                  contrastSubTab === 'lookalikes'
                    ? 'bg-[var(--amber-fill)] text-white'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                比一比 Look-Alikes ({formatCount(BOOK5_LOOK_ALIKES.length)} pairs)
              </button>
              <button
                type="button"
                onClick={() => {
                  setContrastSubTab('polyphones');
                  onStateChange?.({ mode: 'contrast', contrastSubTab: 'polyphones' });
                }}
                className={`px-3.5 py-1.5 min-h-11 rounded-lg text-xs font-semibold transition-colors ${
                  contrastSubTab === 'polyphones'
                    ? 'bg-[var(--seal-fill)] text-white'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                多音字 Polyphones ({formatCount(BOOK5_POLYPHONES.length)} chars)
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setMode('lesson');
                onStateChange?.({ mode: 'lesson', lessonId, char: activeItem?.char });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-medium hover:bg-[var(--surface-muted)]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Lesson 生字
            </button>
          </div>

          {contrastSubTab === 'lookalikes' ? (
            <div className="space-y-5">
              {/* Unit Filter Pills */}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `All Pairs (${formatCount(BOOK5_LOOK_ALIKES.length)})` },
                    { id: 'unit-1', label: 'Unit 1' },
                    { id: 'unit-2', label: 'Unit 2' },
                    { id: 'unit-3', label: 'Unit 3' },
                    { id: 'unit-4', label: 'Unit 4' },
                    { id: 'final', label: '总练习 Final' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setLookAlikeUnitFilter(f.id);
                      setContrastQuizIdx(0);
                      setContrastChoice(null);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                      lookAlikeUnitFilter === f.id
                        ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                        : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Contrast Discrimination Quiz */}
              {currentContrastQ && (
                <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
                  <div className="flex items-baseline justify-between">
                    <div>
                      <h2 className="text-base font-semibold">比一比 Rapid Discrimination Check</h2>
                      <p className="text-xs text-[var(--ink-muted)]">
                        Pick the exact character based on semantic radical &amp; meaning across Book 5 pairs.
                      </p>
                    </div>
                    <span className="font-mono text-xs text-[var(--ink-muted)]">
                      {(contrastQuizIdx % contrastItems.length) + 1} / {contrastItems.length}
                    </span>
                  </div>

                  <div className="p-4 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        Target Word / Meaning ({currentContrastQ.pair.unitId})
                      </div>
                      <div className="text-lg font-bold mt-1">
                        {currentContrastQ.pinyin} —{' '}
                        <span className="text-[var(--seal-text)]">{currentContrastQ.gloss}</span>
                      </div>
                      <div className="text-xs text-[var(--ink-muted)] mt-1">
                        Sample phrase:{' '}
                        <span className="font-medium">
                          {currentContrastQ.word.replace(currentContrastQ.targetChar, '□')}
                        </span>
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
                              playMandarinAudio({
                                text: currentContrastQ.word,
                                voice: settings.voiceGender,
                              });
                            }}
                            className={`w-16 h-16 min-h-11 rounded-2xl border font-hanzi text-3xl font-bold flex items-center justify-center transition-colors ${
                              contrastChoice
                                ? isCorrect
                                  ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)]'
                                  : chosen
                                    ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal-text)]'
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
                        className="shrink-0 inline-flex items-center min-h-11 px-3.5 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--bg)] font-semibold"
                      >
                        Next Pair
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Filtered Look-Alike Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredLookAlikes.map((pair) => (
                  <div
                    key={pair.id}
                    className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between text-[0.6875rem] font-mono text-[var(--ink-muted)]">
                      <span>{pair.unitId.toUpperCase()}</span>
                      <span>Click card to open Stroke Canvas</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {[0, 1].map((idx) => {
                        const ch = pair.chars[idx];
                        const hasLessonEntry = HANZI_BY_CHAR.has(ch);
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              if (hasLessonEntry) {
                                jumpToCharCanvas(ch);
                              } else {
                                playMandarinAudio({
                                  text: pair.sampleWords[idx][0],
                                  voice: settings.voiceGender,
                                });
                              }
                            }}
                            className="text-left p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--seal)]"
                          >
                            <div className="flex items-baseline gap-2">
                              <span className="font-hanzi text-3xl font-bold">{ch}</span>
                              <span className="text-xs font-mono text-[var(--seal-text)]">
                                {pair.pinyins[idx]}
                              </span>
                            </div>
                            <div className="text-xs text-[var(--ink-muted)] mt-1">
                              {pair.glosses[idx]}
                            </div>
                            <div className="text-xs font-medium mt-1.5">
                              {pair.sampleWords[idx].join(' · ')}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                      <strong className="text-[var(--ink)]">Distinction:</strong>{' '}
                      {pair.distinctionHint}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            /* 多音字 POLYPHONE CONTRAST TRAINER */
            <div className="space-y-5">
              {/* Unit Filter Pills */}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `All 24 Polyphones` },
                    { id: 'unit-1', label: 'Unit 1' },
                    { id: 'unit-2', label: 'Unit 2' },
                    { id: 'unit-3', label: 'Unit 3' },
                    { id: 'unit-4', label: 'Unit 4' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setPolyUnitFilter(f.id);
                      setPolyQuizIdx(0);
                      setPolyChoicePinyin(null);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                      polyUnitFilter === f.id
                        ? 'bg-[var(--seal-fill)] text-white border-[var(--seal-fill)]'
                        : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Context Pronunciation Quiz */}
              {currentPolyQ && (
                <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold">
                        多音字 Context Pronunciation Check
                      </h2>
                      <p className="text-xs text-[var(--ink-muted)]">
                        Choose the exact reading required by meaning &amp; sentence context.
                      </p>
                    </div>
                    <span className="font-mono text-xs text-[var(--ink-muted)]">
                      {(polyQuizIdx % polyQuizItems.length) + 1} / {polyQuizItems.length}
                    </span>
                  </div>

                  <div className="p-4 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                        <span className="px-2 py-0.5 rounded bg-[var(--amber-soft)] text-[var(--amber-text)] font-semibold">
                          {currentPolyQ.reading.lessonRef}
                        </span>
                        <span>Meaning cue: {currentPolyQ.reading.gloss}</span>
                      </div>
                      <div className="text-lg font-medium flex items-center gap-2.5 flex-wrap">
                        <span className="font-hanzi text-3xl font-bold text-[var(--seal-text)]">
                          {currentPolyQ.poly.char}
                        </span>
                        <span>{currentPolyQ.reading.contextBlankPrompt}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 shrink-0">
                      {currentPolyQ.poly.readings.map((r) => {
                        const picked = polyChoicePinyin === r.pinyin;
                        const isRight = r.pinyin === currentPolyQ.reading.pinyin;
                        return (
                          <button
                            key={r.pinyin}
                            type="button"
                            onClick={async () => {
                              setPolyChoicePinyin(r.pinyin);
                              playMandarinAudio({
                                text: currentPolyQ.reading.contextSentence,
                                voice: settings.voiceGender,
                              });
                              await logStudyActivity(
                                `poly-${currentPolyQ.poly.char}`,
                                'language',
                                6,
                                isRight ? 4 : 2
                              );
                              onRefreshData();
                            }}
                            className={`px-4 py-2.5 rounded-xl border text-sm font-mono font-bold transition-colors ${
                              polyChoicePinyin
                                ? isRight
                                  ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)]'
                                  : picked
                                    ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal-text)]'
                                    : 'border-[var(--border)] bg-[var(--surface)] opacity-60'
                                : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)]'
                            }`}
                          >
                            {r.pinyin}{' '}
                            <span className="text-[0.6875rem] opacity-75">T{r.tone}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {polyChoicePinyin && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-[var(--surface-muted)] rounded-xl px-4 py-3">
                      <div className="space-y-1">
                        <div className="font-medium text-[var(--ink)]">
                          {currentPolyQ.reading.contextSentence}
                        </div>
                        <div className="text-[var(--ink-muted)]">
                          {currentPolyQ.poly.summaryHint}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPolyChoicePinyin(null);
                          setPolyQuizIdx((i) => i + 1);
                        }}
                        className="shrink-0 inline-flex items-center min-h-11 px-3.5 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--bg)] font-semibold self-start sm:self-center"
                      >
                        Next Sentence
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 24 Book 5 Polyphone Reference Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredPolyphones.map((poly) => {
                  const inCanvas = HANZI_BY_CHAR.has(poly.char);
                  return (
                    <div
                      key={poly.id}
                      className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            disabled={!inCanvas}
                            onClick={() => jumpToCharCanvas(poly.char)}
                            title={inCanvas ? 'Open in Stroke Canvas' : 'Book 5 review polyphone'}
                            className={`w-12 h-12 rounded-xl border border-[var(--border)] bg-[var(--bg)] font-hanzi text-3xl font-bold flex items-center justify-center ${
                              inCanvas ? 'hover:border-[var(--seal)] cursor-pointer' : 'cursor-default'
                            }`}
                          >
                            {poly.char}
                          </button>
                          <div>
                            <div className="flex flex-wrap gap-1">
                              {poly.unitIds.map((u) => (
                                <span
                                  key={u}
                                  className="px-1.5 py-0.5 rounded bg-[var(--surface-muted)] text-[0.6875rem] font-mono text-[var(--ink-muted)]"
                                >
                                  {u.toUpperCase()}
                                </span>
                              ))}
                            </div>
                            <p className="text-xs text-[var(--ink-muted)] mt-1 leading-snug">
                              {poly.summaryHint}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2">
                        {poly.readings.map((r) => (
                          <div
                            key={r.pinyin}
                            className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-baseline gap-2">
                                <span className={`font-mono font-bold text-sm tone-${r.tone}`}>
                                  {r.pinyin}
                                </span>
                                <span className="text-xs text-[var(--ink-muted)]">{r.gloss}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  playMandarinAudio({
                                    text: r.contextSentence,
                                    voice: settings.voiceGender,
                                  })
                                }
                                className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] text-[var(--seal-text)]"
                                aria-label={`Play ${r.pinyin} example`}
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {r.exampleWords.map((ew) => (
                                <button
                                  key={ew}
                                  type="button"
                                  onClick={() =>
                                    playMandarinAudio({ text: ew, voice: settings.voiceGender })
                                  }
                                  className="px-2 py-0.5 rounded-md bg-[var(--surface)] border border-[var(--border)] text-xs hover:border-[var(--seal)]"
                                >
                                  {ew}
                                </button>
                              ))}
                            </div>
                            <div className="text-xs text-[var(--ink-muted)]">
                              “{r.contextSentence}”{' '}
                              <span className="font-mono text-[0.6875rem]">({r.lessonRef})</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Character Selector Grid */}
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
            <div className="text-xs font-semibold text-[var(--ink-muted)]">
              L{activeLesson.number} · {activeLesson.title} — Main 生字 (
              {formatCount(activeLesson.hanzi.length)})
            </div>
            <div className="flex flex-wrap gap-2">
              {activeLesson.hanzi.map((h) => {
                const active = activeItem.char === h.char;
                const lexId = getHanziLexemeId(h);
                const mastered = (recordMap.get(lexId)?.fsrsCard.stability ?? 0) >= 2;
                return (
                  <button
                    key={lexId}
                    type="button"
                    onClick={() => {
                      setSelectedChar(h.char);
                      onStateChange?.({ mode: 'lesson', lessonId, char: h.char });
                    }}
                    className={`relative px-3 py-2 rounded-xl border text-center min-w-[54px] transition-colors ${
                      active
                        ? 'bg-[var(--seal-soft)] border-[var(--seal)] ring-1 ring-[var(--seal)]'
                        : 'bg-[var(--bg)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    <div
                      className={`font-hanzi text-2xl leading-none ${
                        settings.toneColors ? `tone-${h.tone}` : ''
                      }`}
                    >
                      {h.char}
                    </div>
                    <div className="text-[0.6875rem] font-mono text-[var(--ink-muted)] mt-1">
                      {h.pinyin}
                    </div>
                    {mastered && (
                      <Check
                        className="absolute top-1 right-1 w-2.5 h-2.5 text-[var(--jade-text)]"
                        aria-label="Mastered"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {activeLesson.readingHanzi.length > 0 && (
              <>
                <div className="text-xs font-semibold text-[var(--ink-muted)] pt-2 border-t border-[var(--border)]">
                  Reading 生字 ({formatCount(activeLesson.readingHanzi.length)})
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeLesson.readingHanzi.map((h) => {
                    const active = activeItem.char === h.char;
                    return (
                      <button
                        key={`read-${h.char}`}
                        type="button"
                        onClick={() => {
                          setSelectedChar(h.char);
                          onStateChange?.({ mode: 'lesson', lessonId, char: h.char });
                        }}
                        className={`px-3 py-1.5 rounded-xl border text-center min-w-[50px] ${
                          active
                            ? 'bg-[var(--seal-soft)] border-[var(--seal)]'
                            : 'bg-[var(--bg)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
                        }`}
                      >
                        <div
                          className={`font-hanzi text-xl leading-none ${
                            settings.toneColors ? `tone-${h.tone}` : ''
                          }`}
                        >
                          {h.char}
                        </div>
                        <div className="text-[0.6875rem] font-mono text-[var(--ink-muted)] mt-0.5">
                          {h.pinyin}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Selected Character Studio */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Interactive 米字格 Stroke Canvas */}
            <div className="lg:col-span-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 flex flex-col items-center space-y-4">
              <div className="w-full flex items-center justify-between text-xs text-[var(--ink-muted)]">
                <span>Interactive 米字格 Canvas</span>
                <span className="font-mono">
                  {strokeCount ? `${formatCount(strokeCount)} strokes` : 'Loading...'}
                </span>
              </div>

              <div
                className="relative w-full max-w-[220px] aspect-square rounded-2xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden flex items-center justify-center"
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

                <div
                  ref={writerContainerRef}
                  className="hanzi-canvas relative z-10 w-full h-full [&>svg]:w-full [&>svg]:h-full"
                />
              </div>

              <div className="flex flex-wrap justify-center gap-2 w-full">
                <button
                  type="button"
                  onClick={handleAnimate}
                  className="inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-xl border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-semibold"
                >
                  <Play className="w-3.5 h-3.5" />
                  Animate
                </button>
                <button
                  type="button"
                  onClick={handleStartQuiz}
                  className={`inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-xl text-xs font-semibold ${
                    quizActive
                      ? 'bg-[var(--seal-fill)] text-white'
                      : 'bg-[var(--jade-fill)] text-white'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  {quizActive ? 'Restart Quiz' : 'Stroke Quiz'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowOutline((v) => !v)}
                  className="inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-medium"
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
                      <span
                        className={`font-hanzi text-5xl font-bold ${
                          settings.toneColors ? `tone-${activeItem.tone}` : ''
                        }`}
                      >
                        {activeItem.char}
                      </span>
                      {activeItem.traditional !== activeItem.char && (
                        <span className="font-hanzi text-2xl text-[var(--ink-muted)]" title="Traditional form">
                          ({activeItem.traditional})
                        </span>
                      )}
                      <span className="font-mono text-lg font-semibold text-[var(--seal-text)]">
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
                    className="p-2.5 rounded-xl bg-[var(--seal-soft)] text-[var(--seal-text)]"
                    aria-label="Hear character pronunciation"
                  >
                    <Volume2 className="w-5 h-5" />
                  </button>
                </div>

                {activeItem.polyphoneAlert && (
                  <div className="rounded-xl bg-[var(--amber-soft)] border border-[var(--border)] px-3.5 py-2.5 text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[var(--amber-text)] shrink-0 mt-0.5" />
                    <span>{activeItem.polyphoneAlert}</span>
                  </div>
                )}

                {/* Functional Component Breakdown */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--ink-muted)]">
                    Functional Components
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {activeItem.components.map((c, idx) => (
                      <div
                        key={idx}
                        className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-xs flex items-center gap-2"
                      >
                        <span className="font-hanzi text-lg font-bold">{c.part}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[0.6875rem] font-semibold uppercase ${
                            c.role === 'semantic'
                              ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                              : c.role === 'phonetic'
                                ? 'bg-[var(--amber-soft)] text-[var(--amber-text)]'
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
                    <label htmlFor="hanzi-pinyin-input" className="font-semibold">
                      Tone-Number Pinyin Check
                    </label>
                    <span className="text-[var(--ink-muted)] font-mono">
                      Live: {numberedToMarkedPinyin(pinyinInput) || 'e.g. chao1'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      id="hanzi-pinyin-input"
                      type="text"
                      value={pinyinInput}
                      onChange={(e) => {
                        setPinyinInput(e.target.value);
                        setPinyinFeedback(null);
                      }}
                      placeholder={`Type pinyin + tone 1-5 (e.g. chao1)`}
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
                        pinyinFeedback.ok ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'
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
                        <div className="text-[0.6875rem] font-mono text-[var(--ink-muted)]">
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
