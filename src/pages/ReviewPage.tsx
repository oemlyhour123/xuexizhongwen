import {
  Bookmark,
  CheckCircle2,
  Eye,
  Image,
  Keyboard,
  Maximize2,
  Minimize2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SealStamp } from '../components/SealStamp.tsx';
import { StrokeQuizCanvas, type StrokeQuizSummary } from '../components/StrokeQuizCanvas.tsx';
import { ToneColoredWord } from '../components/ToneText.tsx';
import { WordVisualCard } from '../components/WordVisualCard.tsx';
import { BOOK5_UNITS, getHanziLexemeId, LEXEME_MAP } from '../data/curriculum.ts';
import { playMandarinAudio, stopAllAudio } from '../lib/audio.ts';
import {
  db,
  logStudyActivity,
  recordStrokePracticeResult,
  type AppSettings,
  type ZaojuEntry,
} from '../lib/db.ts';
import {
  buildUnifiedQueue,
  formatIntervalShort,
  gradeRecord,
  gradeWritingRecord,
  Grades,
  isSameLocalDay,
  previewSchedules,
  previewWritingSchedules,
  Rating,
  type DailyQueueResult,
  type Grade,
  type ReviewTrack,
  type StudyRecord,
} from '../lib/fsrs.ts';
import { matchToneNumberedPinyin, numberedToMarkedPinyin } from '../lib/pinyinTools.ts';
import { extractHanziChars } from '../lib/strokeGrading.ts';

interface ReviewPageProps {
  queueInfo: DailyQueueResult;
  records: StudyRecord[];
  zaojuEntries?: ZaojuEntry[];
  settings: AppSettings;
  onRefreshData: () => void;
  onEnrollLesson: (lessonId: string) => void;
  onEnrollUnit?: (unitNumber: number) => void;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onFocusModeChange?: (focused: boolean) => void;
}

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

function useXlViewport() {
  const [isXlViewport, setIsXlViewport] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(min-width: 1280px)');
    const onChange = () => setIsXlViewport(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return isXlViewport;
}

const RATING_BUTTONS: Array<{
  grade: Grade;
  keyHint: string;
  label: string;
  cls: string;
}> = [
  { grade: Rating.Again, keyHint: '1', label: 'Again', cls: 'border-[var(--seal)] text-[var(--seal-text)] bg-[var(--seal-soft)]' },
  { grade: Rating.Hard, keyHint: '2', label: 'Hard', cls: 'border-[var(--amber)] text-[var(--amber-text)] bg-[var(--amber-soft)]' },
  { grade: Rating.Good, keyHint: '3', label: 'Good', cls: 'border-[var(--jade)] text-[var(--jade-text)] bg-[var(--jade-soft)]' },
  { grade: Rating.Easy, keyHint: '4', label: 'Easy', cls: 'border-[var(--tone-4)] text-[var(--tone-4)] bg-[var(--surface-muted)]' },
];

export function ReviewPage({
  queueInfo,
  records,
  zaojuEntries = [],
  settings,
  onRefreshData,
  onEnrollLesson,
  onEnrollUnit,
  onUpdateSettings,
  onFocusModeChange,
}: ReviewPageProps) {
  const [revealed, setRevealed] = useState(false);
  const [selectedToneChoice, setSelectedToneChoice] = useState<string | null>(null);
  const [produceInput, setProduceInput] = useState('');
  const [produceMode, setProduceMode] = useState<'pinyin' | 'stroke'>('pinyin');
  const [produceCheck, setProduceCheck] = useState<{ ok: boolean; msg: string } | null>(null);
  const [sessionMode, setSessionMode] = useState<'unified' | 'recognize' | 'writing'>(() =>
    settings.reviewStrokeDefault === 'off' ? 'recognize' : 'unified'
  );
  const [focusMode, setFocusMode] = useState(false);
  const [strokeSummary, setStrokeSummary] = useState<StrokeQuizSummary | null>(null);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [scratchpadDone, setScratchpadDone] = useState<string | null>(null);
  const [replaySignal, setReplaySignal] = useState(0);
  const isXlViewport = useXlViewport();
  const cardStartRef = useRef<number>(Date.now());

  const isWritableLexeme = useCallback(
    (id: string) => extractHanziChars(LEXEME_MAP.get(id)?.word ?? '').length > 0,
    []
  );

  const queueConfig = useMemo(
    () => ({
      newPerDay: settings.newPerDay,
      maxReviewsPerDay: settings.maxReviewsPerDay,
      desiredRetention: settings.desiredRetention,
    }),
    [settings.newPerDay, settings.maxReviewsPerDay, settings.desiredRetention]
  );

  const queueNow = useMemo(() => new Date(), [records, sessionMode]);

  const unifiedResult = useMemo(
    () => buildUnifiedQueue(records, queueConfig, queueNow, isWritableLexeme),
    [records, queueConfig, queueNow, isWritableLexeme]
  );

  const activeItem: { record: StudyRecord; track: ReviewTrack } | undefined = useMemo(() => {
    if (sessionMode === 'unified') {
      return unifiedResult.items[0];
    }
    if (sessionMode === 'recognize') {
      const rec = unifiedResult.recognitionQueue.queue[0];
      return rec ? { record: rec, track: 'recognition' } : undefined;
    }
    const wRec = unifiedResult.writingQueue.queue[0];
    return wRec ? { record: wRec, track: 'writing' } : undefined;
  }, [sessionMode, unifiedResult]);

  const activeRemaining =
    sessionMode === 'unified'
      ? unifiedResult.items.length
      : sessionMode === 'recognize'
        ? unifiedResult.recognitionQueue.queue.length
        : unifiedResult.writingQueue.queue.length;

  const activeReviewedToday =
    sessionMode === 'unified'
      ? unifiedResult.recognitionQueue.reviewedTodayCount +
        unifiedResult.writingQueue.reviewedTodayCount
      : sessionMode === 'recognize'
        ? unifiedResult.recognitionQueue.reviewedTodayCount
        : unifiedResult.writingQueue.reviewedTodayCount;

  const currentRecord = activeItem?.record;
  const activeTrack: ReviewTrack = activeItem?.track ?? 'recognition';
  const lexeme = currentRecord ? LEXEME_MAP.get(currentRecord.lexemeId) : undefined;
  const now = useMemo(() => new Date(), [currentRecord?.lexemeId, activeTrack, revealed]);

  const pinnedZaoju = useMemo(() => {
    if (!lexeme) return undefined;
    return zaojuEntries.find(
      (entry) =>
        !entry.deletedAt &&
        entry.pinnedToFsrs &&
        (entry.lexemeId === lexeme.lexemeId || entry.targetWord === lexeme.word)
    );
  }, [lexeme, zaojuEntries]);

  useEffect(() => {
    onFocusModeChange?.(focusMode && Boolean(currentRecord && lexeme));
    return () => onFocusModeChange?.(false);
  }, [focusMode, currentRecord, lexeme, onFocusModeChange]);

  const schedulePreview = useMemo(() => {
    if (!currentRecord) return null;
    return activeTrack === 'writing'
      ? previewWritingSchedules(currentRecord, now, settings.desiredRetention)
      : previewSchedules(currentRecord, now, settings.desiredRetention);
  }, [currentRecord, activeTrack, now, settings.desiredRetention]);

  const toneChoices = useMemo(() => {
    if (!lexeme) return [];
    const expected = lexeme.tones.join('-');
    const set = new Set<string>([expected]);
    const pool =
      lexeme.tones.length === 1
        ? ['1', '2', '3', '4']
        : ['1-4', '2-1', '2-4', '3-1', '3-2', '3-4', '4-1', '4-2', '4-4', '4-5'];
    for (const candidate of pool) {
      if (set.size >= 4) break;
      set.add(candidate);
    }
    return Array.from(set).sort();
  }, [lexeme]);

  // Reset card transient state whenever active card or track changes
  useEffect(() => {
    setRevealed(false);
    setSelectedToneChoice(null);
    setProduceInput('');
    setProduceCheck(null);
    setStrokeSummary(null);
    setScratchpadOpen(false);
    setScratchpadDone(null);
    setReplaySignal(0);
    setProduceMode('pinyin');
    cardStartRef.current = Date.now();
    stopAllAudio();

    if (
      currentRecord &&
      lexeme &&
      activeTrack === 'recognition' &&
      currentRecord.skillStage === 'listen-tone'
    ) {
      playMandarinAudio({
        text: lexeme.word,
        voice: settings.voiceGender,
        silentOnAutoplayBlock: true,
      });
    }
  }, [currentRecord?.lexemeId, activeTrack]);

  const handleStrokeComplete = useCallback(
    (summary: StrokeQuizSummary) => {
      setStrokeSummary(summary);
      setRevealed(true);
      if (lexeme) {
        playMandarinAudio({
          text: lexeme.word,
          voice: settings.voiceGender,
          silentOnAutoplayBlock: true,
        });
      }
    },
    [lexeme, settings.voiceGender]
  );

  const handleScratchpadComplete = useCallback(
    async (summary: StrokeQuizSummary) => {
      if (!currentRecord) return;
      const res = await recordStrokePracticeResult(
        currentRecord.lexemeId,
        summary.totalMistakes,
        summary.chars.length,
        summary.hintsUsed,
        settings.desiredRetention
      );
      if (summary.chars.length > 1) {
        const recordById = new Map(records.map((r) => [r.lexemeId, r]));
        const today = new Date();
        const updatedCharIds = new Set<string>();
        for (let i = 0; i < summary.chars.length; i += 1) {
          const chId = `c-${summary.chars[i]}`;
          if (chId === currentRecord.lexemeId || updatedCharIds.has(chId)) continue;
          const charRec = recordById.get(chId);
          if (charRec && !isSameLocalDay(charRec.lastWrittenAt, today)) {
            updatedCharIds.add(chId);
            await recordStrokePracticeResult(
              chId,
              summary.charMistakes[i] ?? 0,
              1,
              summary.hintsUsed,
              settings.desiredRetention
            );
          }
        }
      }
      setScratchpadDone(`Writing FSRS updated · next write in ${res.nextInterval}`);
      onRefreshData();
    },
    [currentRecord, records, settings.desiredRetention, onRefreshData]
  );

  const handleSessionMode = (next: 'unified' | 'recognize' | 'writing') => {
    if (next === sessionMode) return;
    setSessionMode(next);
    setRevealed(false);
    setStrokeSummary(null);
    setScratchpadOpen(false);
    setScratchpadDone(null);
    setReplaySignal(0);
    stopAllAudio();
  };

  const handleGrade = useCallback(
    async (grade: Grade) => {
      if (!currentRecord || !lexeme) return;
      const elapsedSec = Math.max(2, Math.round((Date.now() - cardStartRef.current) / 1000));
      const { updated } =
        activeTrack === 'writing'
          ? gradeWritingRecord(currentRecord, grade, new Date(), settings.desiredRetention)
          : gradeRecord(currentRecord, grade, new Date(), settings.desiredRetention);
      await db.studyRecords.put(updated);
      await logStudyActivity(
        currentRecord.lexemeId,
        activeTrack === 'recognition' && currentRecord.skillStage === 'listen-tone'
          ? 'fluency'
          : 'language',
        elapsedSec,
        grade
      );
      onRefreshData();
    },
    [currentRecord, activeTrack, lexeme, settings.desiredRetention, onRefreshData]
  );

  const currentHasHanzi = lexeme ? extractHanziChars(lexeme.word).length > 0 : false;
  const showSideStrokePad =
    isXlViewport &&
    (activeTrack === 'writing' || (activeTrack === 'recognition' && currentHasHanzi));

  // Keyboard shortcuts: Space (flip), 1-4 (grade), R (audio), P (toggle pinyin), W (toggle stroke drawer)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (currentRecord && !revealed) {
          setRevealed(true);
          if (lexeme) playMandarinAudio({ text: lexeme.word, voice: settings.voiceGender });
        }
      } else if (e.key.toLowerCase() === 'r') {
        if (lexeme) playMandarinAudio({ text: lexeme.word, voice: settings.voiceGender });
      } else if (e.key.toLowerCase() === 'p') {
        onUpdateSettings({
          pinyinMode: settings.pinyinMode === 'off' ? 'textbook' : 'off',
        });
      } else if (
        e.key.toLowerCase() === 'w' &&
        activeTrack === 'recognition' &&
        currentHasHanzi &&
        !showSideStrokePad
      ) {
        setScratchpadOpen((v) => !v);
      } else if (revealed && currentRecord) {
        if (e.key === '1') handleGrade(Rating.Again);
        else if (e.key === '2') handleGrade(Rating.Hard);
        else if (e.key === '3') handleGrade(Rating.Good);
        else if (e.key === '4') handleGrade(Rating.Easy);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [
    currentRecord,
    activeTrack,
    currentHasHanzi,
    showSideStrokePad,
    lexeme,
    revealed,
    settings.pinyinMode,
    settings.voiceGender,
    handleGrade,
    onUpdateSettings,
  ]);

  const handleVerifyProducePinyin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lexeme) return;
    const expectedTone = lexeme.tones.length === 1 ? lexeme.tones[0] : undefined;
    const res = matchToneNumberedPinyin(produceInput, lexeme.pinyin, expectedTone);
    setProduceCheck({
      ok: res.matches,
      msg: res.matches
        ? `Exact match: ${res.markedInput}`
        : `Entered “${res.markedInput || produceInput}”, expected ${lexeme.pinyin}`,
    });
    setRevealed(true);
    playMandarinAudio({ text: lexeme.word, voice: settings.voiceGender });
  };

  if (!currentRecord || !lexeme) {
    const enrolledIds = new Set(records.map((r) => r.lexemeId));
    const unenrolledUnits = BOOK5_UNITS.map((unit) => {
      const unenrolledLessons = unit.lessons.filter((l) =>
        [...l.hanzi.map((h) => getHanziLexemeId(h)), ...l.vocab.map((v) => v.id)].some(
          (id) => !enrolledIds.has(id)
        )
      );
      return { unit, unenrolledLessons };
    }).filter((u) => u.unenrolledLessons.length > 0);

    return (
      <div className="max-w-2xl mx-auto rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[var(--jade-soft)] text-[var(--jade-text)] flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-6 h-6" />
        </div>
        <div className="flex justify-center">
          <SealStamp label="今日完成" size="md" animate />
        </div>
        <h2 className="text-xl font-bold">All Caught Up for Today</h2>
        <p className="text-sm text-[var(--ink-muted)]">
          You completed {formatCount(queueInfo.reviewedTodayCount)}{' '}
          {queueInfo.reviewedTodayCount === 1 ? 'recognition review' : 'recognition reviews'} and{' '}
          {formatCount(unifiedResult.writingQueue.reviewedTodayCount)} writing{' '}
          {unifiedResult.writingQueue.reviewedTodayCount === 1 ? 'review' : 'reviews'} today. FSRS
          spaced your intervals independently to prevent burnout.
        </p>

        {(sessionMode !== 'recognize' && unifiedResult.recognitionQueue.queue.length > 0) ||
        (sessionMode !== 'writing' && unifiedResult.writingQueue.queue.length > 0) ? (
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {sessionMode !== 'recognize' && unifiedResult.recognitionQueue.queue.length > 0 && (
              <button
                type="button"
                onClick={() => handleSessionMode('recognize')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--jade-soft)] text-[var(--jade-text)] text-xs font-semibold border border-[var(--jade)]/40"
              >
                Switch to Recognize ({formatCount(unifiedResult.recognitionQueue.queue.length)} left)
              </button>
            )}
            {sessionMode !== 'writing' && unifiedResult.writingQueue.queue.length > 0 && (
              <button
                type="button"
                onClick={() => handleSessionMode('writing')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--seal-soft)] text-[var(--seal-text)] text-xs font-semibold border border-[var(--seal)]/40"
              >
                Switch to Write 书写 ({formatCount(unifiedResult.writingQueue.queue.length)} left)
              </button>
            )}
          </div>
        ) : null}

        {unenrolledUnits.length > 0 && (
          <div className="pt-4 border-t border-[var(--border)] space-y-3 text-left">
            <div className="text-xs font-semibold text-[var(--ink-muted)] text-center">
              Ready for more? Enroll a Book 5 unit or individual lesson into FSRS:
            </div>
            <div className="space-y-3">
              {unenrolledUnits.map(({ unit, unenrolledLessons }) => (
                <div
                  key={unit.id}
                  className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold">{unit.title}</div>
                      <div className="text-[0.6875rem] text-[var(--ink-muted)]">{unit.subtitle}</div>
                    </div>
                    {onEnrollUnit && (
                      <button
                        type="button"
                        onClick={() => onEnrollUnit(unit.number)}
                        className="inline-flex items-center gap-1 min-h-[44px] px-3 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Enroll Unit {unit.number}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {unenrolledLessons.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => onEnrollLesson(l.id)}
                        className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-xl bg-[var(--seal-soft)] text-[var(--seal-text)] text-xs font-semibold"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Enroll L{l.number} · {l.title}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const hasHanzi = extractHanziChars(lexeme.word).length > 0;
  const visualCueProps = {
    word: lexeme.word,
    pos: lexeme.vocabItem?.pos,
    gloss: lexeme.gloss,
    radical: lexeme.hanziItem?.radical,
    radicalName: lexeme.hanziItem?.radicalName,
  };
  const suggestedRating = strokeSummary?.suggestedRating;

  const clozeSentence = (() => {
    if (!lexeme.exampleSentence) return null;
    if (lexeme.exampleSentence.includes(lexeme.word)) {
      return lexeme.exampleSentence.replace(lexeme.word, '____');
    }
    return `____ (${lexeme.exampleSentence})`;
  })();

  const sessionTotal = activeReviewedToday + activeRemaining;
  const sessionProgressRatio =
    sessionTotal > 0 ? Math.min(1, Math.max(0, activeReviewedToday / sessionTotal)) : 0;

  const sidePadIsRecall =
    activeTrack === 'writing' ||
    (activeTrack === 'recognition' &&
      currentRecord.skillStage === 'produce' &&
      produceMode === 'stroke');

  return (
    <div className="max-w-2xl xl:max-w-[1080px] mx-auto space-y-4">
      {/* Slim GPU-composited session progress bar */}
      <div
        role="progressbar"
        aria-label="Daily review progress"
        aria-valuemin={0}
        aria-valuemax={sessionTotal}
        aria-valuenow={activeReviewedToday}
        className="h-1.5 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden"
      >
        <div
          className="h-full w-full rounded-full bg-[var(--seal-fill)] origin-left transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
          style={{ transform: `scaleX(${sessionProgressRatio})` }}
        />
      </div>

      {/* Calm Session Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] font-mono font-semibold text-[var(--ink)] tabular-nums">
            {formatCount(activeRemaining)} remaining
          </span>
          {activeTrack === 'writing' ? (
            <span className="px-2.5 py-1 rounded-full bg-[var(--seal-soft)] border border-[var(--seal)]/40 text-[var(--seal-text)] font-semibold">
              Writing Track · 书写记忆
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-full bg-[var(--jade-soft)] border border-[var(--jade)]/40 text-[var(--jade-text)] font-semibold">
              Recognition · {currentRecord.skillStage}
            </span>
          )}
          <div
            className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden"
            role="group"
            aria-label="Review track mode"
          >
            <button
              type="button"
              onClick={() => handleSessionMode('unified')}
              aria-pressed={sessionMode === 'unified'}
              className={`min-h-[44px] px-3 inline-flex items-center text-[0.6875rem] font-semibold transition-colors ${
                sessionMode === 'unified'
                  ? 'bg-[var(--ink)] text-[var(--bg)]'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              Unified Mix
            </button>
            <button
              type="button"
              onClick={() => handleSessionMode('recognize')}
              aria-pressed={sessionMode === 'recognize'}
              className={`min-h-[44px] px-3 inline-flex items-center text-[0.6875rem] font-semibold transition-colors ${
                sessionMode === 'recognize'
                  ? 'bg-[var(--jade-fill)] text-white'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              Recognize
            </button>
            <button
              type="button"
              onClick={() => handleSessionMode('writing')}
              aria-pressed={sessionMode === 'writing'}
              className={`min-h-[44px] px-3 inline-flex items-center gap-1 text-[0.6875rem] font-semibold transition-colors ${
                sessionMode === 'writing'
                  ? 'bg-[var(--seal-fill)] text-white'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              Write 书写
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ reviewShowVisuals: !settings.reviewShowVisuals })
            }
            aria-pressed={settings.reviewShowVisuals}
            className={`min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-xl border text-[0.6875rem] font-semibold transition-colors ${
              settings.reviewShowVisuals
                ? 'bg-[var(--amber-soft)] border-[var(--amber)]/50 text-[var(--amber-text)]'
                : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            <Image className="w-3.5 h-3.5" />
            <span>Visuals</span>
          </button>

          <button
            type="button"
            onClick={() => setFocusMode((v) => !v)}
            aria-pressed={focusMode}
            className={`min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-xl border text-[0.6875rem] font-semibold transition-colors ${
              focusMode
                ? 'bg-[var(--ink)] border-[var(--ink)] text-[var(--bg)]'
                : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>Focus</span>
          </button>
        </div>
        <div className="hidden fine-pointer:flex items-center gap-2 font-mono text-[0.6875rem]">
          <span>[Space] Flip</span>·<span>[1–4] Grade</span>·<span>[R] Audio</span>·
          <span>[P] Pinyin</span>·<span>[W] Write</span>
        </div>
      </div>

      {/* Review Card (dual-pane with Apple Pencil Stroke Pad on xl iPad) */}
      <div
        className={
          showSideStrokePad
            ? 'grid grid-cols-1 xl:grid-cols-12 gap-5 items-start'
            : undefined
        }
      >
      <div
        key={`${currentRecord.lexemeId}-${activeTrack}`}
        className={`rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 sm:p-6 shadow-xs space-y-4 sm:space-y-5 editorial-sheet card-swap-enter ${
          showSideStrokePad ? 'xl:col-span-7 min-w-0' : ''
        }`}
      >
        {/* PROMPT SECTION BY SKILL STAGE */}
        {activeTrack === 'recognition' && currentRecord.skillStage === 'recognize' && (
          <div className="text-center space-y-3">
            <div className="text-xs font-semibold text-[var(--ink-muted)]">
              Recognition: Recall Pronunciation &amp; Meaning
            </div>
            <div className="font-hanzi text-4xl sm:text-6xl font-bold tracking-wide">
              {lexeme.word}
            </div>
            {lexeme.exampleSentence && lexeme.exampleSentence !== lexeme.word && (
              <div className="text-sm text-[var(--ink-muted)] pt-1">{lexeme.exampleSentence}</div>
            )}
          </div>
        )}

        {activeTrack === 'recognition' && currentRecord.skillStage === 'listen-tone' && (
          <div className="text-center space-y-4">
            <div className="text-xs font-semibold text-[var(--ink-muted)]">
              Tone-Pair Discrimination: Listen &amp; Identify Tones
            </div>
            <button
              type="button"
              onClick={() => playMandarinAudio({ text: lexeme.word, voice: settings.voiceGender })}
              className="mx-auto inline-flex items-center gap-2.5 px-5 py-3 min-h-[44px] rounded-2xl bg-[var(--seal-fill)] text-white text-sm font-semibold shadow-xs"
            >
              <Volume2 className="w-5 h-5" />
              Play Audio ({formatCount(lexeme.tones.length)} syllable{lexeme.tones.length > 1 ? 's' : ''})
            </button>
            <div className="text-xs text-[var(--ink-muted)]">Meaning hint: {lexeme.gloss}</div>
            {settings.reviewShowVisuals && (
              <div className="flex justify-center">
                <WordVisualCard {...visualCueProps} hideWordText className="w-full max-w-xs" />
              </div>
            )}
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {toneChoices.map((tc) => {
                const expected = lexeme.tones.join('-');
                const chosen = selectedToneChoice === tc;
                const correct = tc === expected;
                return (
                  <button
                    key={tc}
                    type="button"
                    onClick={() => {
                      setSelectedToneChoice(tc);
                      setRevealed(true);
                    }}
                    className={`px-4 py-2 min-h-[44px] rounded-xl border font-mono text-sm font-semibold ${
                      selectedToneChoice
                        ? correct
                          ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)]'
                          : chosen
                            ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal-text)]'
                            : 'border-[var(--border)] opacity-50'
                        : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--seal)]'
                    }`}
                  >
                    Tone {tc}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeTrack === 'recognition' && currentRecord.skillStage === 'cloze' && (
          <div className="text-center space-y-3">
            <div className="text-xs font-semibold text-[var(--ink-muted)]">
              Contextual Cloze: Recall Missing Word
            </div>
            <div className="text-xl sm:text-2xl font-medium leading-relaxed py-2">
              {clozeSentence ?? lexeme.gloss}
            </div>
            <div className="text-sm text-[var(--ink-muted)]">
              {lexeme.exampleEnglish || lexeme.gloss}
            </div>
            {settings.reviewShowVisuals && (
              <div className="flex justify-center pt-1">
                <WordVisualCard {...visualCueProps} hideWordText className="w-full max-w-xs" />
              </div>
            )}
          </div>
        )}

        {activeTrack === 'recognition' && currentRecord.skillStage === 'produce' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[var(--ink-muted)]">
                Active Production: {lexeme.gloss}
              </div>
              {hasHanzi && (
                <div className="inline-flex rounded-lg border border-[var(--border)] overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => setProduceMode('pinyin')}
                    className={`min-h-[44px] px-3 inline-flex items-center gap-1 ${
                      produceMode === 'pinyin' ? 'bg-[var(--ink)] text-[var(--bg)]' : ''
                    }`}
                  >
                    <Keyboard className="w-3 h-3" /> Pinyin
                  </button>
                  <button
                    type="button"
                    onClick={() => setProduceMode('stroke')}
                    className={`min-h-[44px] px-3 inline-flex items-center gap-1 ${
                      produceMode === 'stroke' ? 'bg-[var(--ink)] text-[var(--bg)]' : ''
                    }`}
                  >
                    <Pencil className="w-3 h-3" /> Stroke Recall
                  </button>
                </div>
              )}
            </div>

            <div className="text-center">
              <div className="text-xl font-bold">{lexeme.gloss}</div>
              <button
                type="button"
                onClick={() => playMandarinAudio({ text: lexeme.word, voice: settings.voiceGender })}
                className="mt-2 inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl bg-[var(--surface-muted)] text-xs font-medium"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Audio Prompt
              </button>
            </div>

            {settings.reviewShowVisuals && (
              <div className="flex justify-center">
                <WordVisualCard {...visualCueProps} hideWordText className="w-full max-w-xs" />
              </div>
            )}

            {produceMode === 'pinyin' ? (
              <form onSubmit={handleVerifyProducePinyin} className="space-y-2 max-w-md mx-auto">
                <div className="flex justify-between text-xs text-[var(--ink-muted)]">
                  <label htmlFor="review-produce-pinyin">Type Pinyin + tone digits (1–4)</label>
                  <span className="font-mono">{numberedToMarkedPinyin(produceInput) || '-'}</span>
                </div>
                <div className="flex gap-2">
                  <input
                    id="review-produce-pinyin"
                    type="text"
                    inputMode="text"
                    enterKeyHint="done"
                    spellCheck={false}
                    autoComplete="off"
                    value={produceInput}
                    onChange={(e) => setProduceInput(e.target.value)}
                    placeholder="e.g. chao1shi4"
                    autoCapitalize="none"
                    autoCorrect="off"
                    className="flex-1 px-3 py-2 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--bg)] font-mono"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 min-h-[44px] rounded-xl bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold"
                  >
                    Check
                  </button>
                </div>
                {produceCheck && (
                  <p className={`text-xs font-medium ${produceCheck.ok ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'}`}>
                    {produceCheck.msg}
                  </p>
                )}
              </form>
            ) : showSideStrokePad ? (
              <p className="text-center text-xs text-[var(--ink-muted)]">
                Write the word on the Apple Pencil Stroke Pad →
              </p>
            ) : (
              <div className="flex flex-col items-center space-y-2">
                <StrokeQuizCanvas
                  key={currentRecord.lexemeId}
                  word={lexeme.word}
                  theme={settings.theme}
                  mode="recall"
                  maskTargetChars
                  size={200}
                  onComplete={handleStrokeComplete}
                />
                {strokeSummary && (
                  <p className="text-xs text-[var(--jade-text)] font-medium">
                    {strokeSummary.totalMistakes === 0
                      ? 'Clean stroke recall with no mistakes.'
                      : `Completed with ${strokeSummary.totalMistakes} stroke ${strokeSummary.totalMistakes === 1 ? 'mistake' : 'mistakes'}.`}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {activeTrack === 'writing' && (
          <div className="space-y-4">
            <div className="text-center space-y-2">
              <div className="text-xs font-semibold text-[var(--ink-muted)]">
                Stroke Recall 书写: Write from Meaning
              </div>
              <div className="text-xl font-bold">{lexeme.gloss}</div>
              <button
                type="button"
                onClick={() => playMandarinAudio({ text: lexeme.word, voice: settings.voiceGender })}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl bg-[var(--surface-muted)] text-xs font-medium"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Audio Prompt
              </button>
            </div>
            {settings.reviewShowVisuals && (
              <div className="flex justify-center">
                <WordVisualCard {...visualCueProps} hideWordText className="w-full max-w-xs" />
              </div>
            )}
            {showSideStrokePad ? (
              <p className="text-center text-xs text-[var(--ink-muted)]">
                Write the characters on the Apple Pencil Stroke Pad →
              </p>
            ) : (
              <StrokeQuizCanvas
                key={`${currentRecord.lexemeId}-write`}
                word={lexeme.word}
                theme={settings.theme}
                mode="recall"
                maskTargetChars
                size={224}
                replaySignal={replaySignal}
                onComplete={handleStrokeComplete}
              />
            )}
          </div>
        )}

        {/* Quick pre-reveal [W] Write Characters drawer on recognition track */}
        {!revealed && activeTrack === 'recognition' && hasHanzi && !showSideStrokePad && (
          <div className="space-y-2">
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setScratchpadOpen((v) => !v)}
                aria-expanded={scratchpadOpen}
                className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  scratchpadOpen
                    ? 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>
                  {scratchpadOpen ? (
                    'Hide Write Drawer'
                  ) : (
                    <>
                      <span className="hidden fine-pointer:inline">[W] </span>
                      Write Characters
                    </>
                  )}
                </span>
              </button>
            </div>
            {scratchpadOpen && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 space-y-2 panel-reveal">
                <p className="text-[0.6875rem] text-[var(--ink-muted)] text-center">
                  Guided multi-character stroke pad — completing updates your independent Writing
                  FSRS track.
                </p>
                <StrokeQuizCanvas
                  key={`${currentRecord.lexemeId}-pre-pad`}
                  word={lexeme.word}
                  theme={settings.theme}
                  mode="guided"
                  size={184}
                  onComplete={(summary) => {
                    void handleScratchpadComplete(summary);
                  }}
                />
                {scratchpadDone && (
                  <p className="text-[0.6875rem] text-[var(--jade-text)] text-center font-medium">
                    {scratchpadDone}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* REVEAL ANSWER SECTION */}
        {!revealed ? (
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={() => {
                setRevealed(true);
                playMandarinAudio({ text: lexeme.word, voice: settings.voiceGender });
              }}
              className="inline-flex items-center gap-2 px-6 py-3 min-h-[44px] rounded-xl bg-[var(--ink)] text-[var(--bg)] text-sm font-semibold shadow-xs"
            >
              <Eye className="w-4 h-4" />
              Show Answer
            </button>
          </div>
        ) : (
          <div className="pt-4 border-t border-[var(--border)] space-y-5 panel-reveal">
            <div className="text-center space-y-2">
              <div className="flex items-center justify-center gap-3">
                <span className="font-hanzi text-4xl font-bold">
                  <ToneColoredWord
                    text={lexeme.word}
                    tones={lexeme.tones}
                    enabled={settings.toneColors}
                  />
                </span>
                <span className="text-lg font-mono font-semibold text-[var(--seal-text)]">
                  {lexeme.pinyin}
                </span>
                <button
                  type="button"
                  onClick={() => playMandarinAudio({ text: lexeme.word, voice: settings.voiceGender })}
                  className="p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-[var(--surface-muted)]"
                  aria-label="Replay audio"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              </div>
              <div className="text-base font-medium">{lexeme.gloss}</div>
              {settings.reviewShowVisuals &&
                activeTrack === 'recognition' &&
                currentRecord.skillStage === 'recognize' && (
                <div className="flex justify-center pt-1">
                  <WordVisualCard {...visualCueProps} className="w-full max-w-sm text-left" />
                </div>
              )}
              {lexeme.hanziItem && (
                <div className="text-xs text-[var(--ink-muted)] max-w-md mx-auto">
                  {lexeme.hanziItem.etymologyNote}
                </div>
              )}
              {pinnedZaoju && (
                <div className="text-xs bg-[var(--amber-soft)] border border-[var(--amber)]/35 rounded-xl p-3 max-w-md mx-auto text-left flex items-start justify-between gap-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="inline-flex items-center gap-1 text-[0.6875rem] font-semibold text-[var(--amber-text)]">
                      <Bookmark className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Your Pinned 造句</span>
                    </div>
                    <div className="font-hanzi text-sm font-medium text-[var(--ink)] leading-relaxed">
                      {pinnedZaoju.input}
                    </div>
                    {pinnedZaoju.aiFeedback?.corrected && (
                      <div className="text-[var(--jade-text)]">
                        ⇒ {pinnedZaoju.aiFeedback.corrected}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      playMandarinAudio({ text: pinnedZaoju.input, voice: settings.voiceGender })
                    }
                    className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] shrink-0"
                    aria-label="Play pinned 造句 audio"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>
              )}
              {lexeme.exampleSentence && (
                <div className="text-xs text-[var(--ink-muted)] bg-[var(--bg)] rounded-xl p-3 border border-[var(--border)] max-w-md mx-auto">
                  <div className="font-medium text-[var(--ink)]">{lexeme.exampleSentence}</div>
                  {lexeme.examplePinyin && <div className="font-mono mt-0.5">{lexeme.examplePinyin}</div>}
                  {lexeme.exampleEnglish && <div className="mt-0.5">{lexeme.exampleEnglish}</div>}
                </div>
              )}
            </div>

            {strokeSummary && (
              <p className="text-center text-xs font-medium text-[var(--jade-text)]">
                {strokeSummary.clean
                  ? 'Clean stroke recall: no hints, within the mistake budget.'
                  : `Stroke recall recorded ${strokeSummary.totalMistakes} ${strokeSummary.totalMistakes === 1 ? 'mistake' : 'mistakes'} and ${strokeSummary.hintsUsed} ${strokeSummary.hintsUsed === 1 ? 'hint' : 'hints'}.`}
              </p>
            )}

            {/* Lapse-to-Lab loop on writing track: instant guided stroke replay before grading Again */}
            {activeTrack === 'writing' &&
              (!strokeSummary ||
                strokeSummary.suggestedRating === 1 ||
                strokeSummary.totalMistakes > 0) && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setReplaySignal((n) => n + 1)}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)] text-xs font-semibold hover:bg-[var(--seal-fill)] hover:text-white transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Guided Stroke Replay (10s)</span>
                  </button>
                </div>
              )}

            {activeTrack === 'recognition' && hasHanzi && !showSideStrokePad && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setScratchpadOpen((v) => !v)}
                  aria-expanded={scratchpadOpen}
                  className={`w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                    scratchpadOpen
                      ? 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)]'
                      : currentRecord.lapses > 0
                        ? 'border-[var(--seal)]/60 bg-[var(--seal-soft)] text-[var(--seal-text)] hover:bg-[var(--seal-fill)] hover:text-white'
                        : 'border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>
                    {scratchpadOpen ? (
                      'Hide Write Characters Drawer'
                    ) : currentRecord.lapses > 0 ? (
                      <>
                        <span className="hidden fine-pointer:inline">[W] </span>
                        Write Characters — Reinforce Lapsed Item
                      </>
                    ) : (
                      <>
                        <span className="hidden fine-pointer:inline">[W] </span>
                        Write Characters
                      </>
                    )}
                  </span>
                </button>
                {scratchpadOpen && (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 space-y-2 panel-reveal">
                    <p className="text-[0.6875rem] text-[var(--ink-muted)] text-center">
                      Guided multi-character stroke pad — completing updates your independent
                      Writing FSRS track.
                    </p>
                    <StrokeQuizCanvas
                      key={`${currentRecord.lexemeId}-post-pad`}
                      word={lexeme.word}
                      theme={settings.theme}
                      mode="guided"
                      size={184}
                      onComplete={(summary) => {
                        void handleScratchpadComplete(summary);
                      }}
                    />
                    {scratchpadDone && (
                      <p className="text-[0.6875rem] text-[var(--jade-text)] text-center font-medium">
                        {scratchpadDone}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Apple Pencil Stroke Pad side pane (xl iPad) — single canvas host */}
      {showSideStrokePad && (
        <div className="xl:col-span-5 xl:sticky xl:top-[calc(var(--safe-top)+1rem)]">
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[var(--ink-muted)] inline-flex items-center gap-1.5">
                <Pencil className="w-3.5 h-3.5" />
                Apple Pencil Stroke Pad
              </div>
              {sidePadIsRecall && (
                <span className="text-[0.6875rem] font-mono text-[var(--ink-muted)]">
                  {activeTrack === 'writing' ? 'Writing' : 'Stroke Recall'}
                </span>
              )}
            </div>
            {sidePadIsRecall ? (
              <StrokeQuizCanvas
                key={`side-recall-${currentRecord.lexemeId}`}
                word={lexeme.word}
                theme={settings.theme}
                mode="recall"
                maskTargetChars
                size={320}
                replaySignal={replaySignal}
                onComplete={handleStrokeComplete}
              />
            ) : (
              <StrokeQuizCanvas
                key={`side-guided-${currentRecord.lexemeId}`}
                word={lexeme.word}
                theme={settings.theme}
                mode="guided"
                size={320}
                onComplete={(summary) => {
                  void handleScratchpadComplete(summary);
                }}
              />
            )}
            {sidePadIsRecall && strokeSummary && (
              <p className="text-xs text-[var(--jade-text)] font-medium text-center">
                {strokeSummary.totalMistakes === 0
                  ? 'Clean stroke recall with no mistakes.'
                  : `Completed with ${strokeSummary.totalMistakes} stroke ${strokeSummary.totalMistakes === 1 ? 'mistake' : 'mistakes'}.`}
              </p>
            )}
            {!sidePadIsRecall && scratchpadDone && (
              <p className="text-[0.6875rem] text-[var(--jade-text)] text-center font-medium">
                {scratchpadDone}
              </p>
            )}
          </div>
        </div>
      )}
      </div>

      {/* Dual-Track Stability footer strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)] px-1">
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
          <span>
            Read: <strong className="text-[var(--ink)]">{currentRecord.fsrsCard.stability.toFixed(2)}d</strong>{' '}
            ({formatCount(currentRecord.lapses)} lapses)
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Write:{' '}
            <strong className="text-[var(--ink)]">
              {currentRecord.writingFsrsCard
                ? `${currentRecord.writingFsrsCard.stability.toFixed(2)}d`
                : 'New'}
            </strong>{' '}
            ({formatCount(currentRecord.writingLapses ?? 0)} lapses)
          </span>
        </span>
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5" />
          Dual-track FSRS &amp; sibling burying active
        </span>
      </div>

      {/* Sticky bottom FSRS rating bar with exact computed intervals */}
      {revealed && schedulePreview && (
        <div
          className={`sticky z-20 rounded-2xl bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border)] shadow-[var(--shadow-popover)] p-2.5 sm:p-3 shell-desktop:bottom-[calc(0.75rem+var(--safe-bottom))] ${
            focusMode
              ? 'bottom-[calc(0.5rem+var(--safe-bottom))]'
              : 'bottom-[calc(var(--mobile-nav-h)+0.5rem)]'
          } kb-open:bottom-[calc(var(--kb-inset)+0.5rem)] studio-glass-edge bar-slide-up`}
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {RATING_BUTTONS.map((btn) => {
              const previewItem = schedulePreview[btn.grade as (typeof Grades)[number]];
              const interval = previewItem
                ? formatIntervalShort(previewItem.card.due, now)
                : '-';
              return (
                <button
                  key={btn.grade}
                  type="button"
                  onClick={() => handleGrade(btn.grade)}
                  className={`relative px-3 py-2.5 min-h-[44px] rounded-xl border text-center transition-colors ${btn.cls}`}
                >
                  {suggestedRating === btn.grade && (
                    <span className="block mx-auto mb-0.5 w-fit px-1.5 py-0.5 rounded-full bg-[var(--surface)]/80 text-current text-[0.6875rem] font-semibold leading-none">
                      Suggested
                    </span>
                  )}
                  <div className="text-xs font-bold">
                    <span className="hidden fine-pointer:inline font-mono opacity-75 mr-1">
                      [{btn.keyHint}]
                    </span>
                    {btn.label}
                  </div>
                  <div className="text-[0.6875rem] font-mono mt-0.5 opacity-90">{interval}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
