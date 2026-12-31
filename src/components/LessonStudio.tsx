import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  BookOpenText,
  Check,
  Headphones,
  ListChecks,
  Mic,
  PenLine,
  Plus,
  Volume2,
} from 'lucide-react';
import { pinyin } from 'pinyin-pro';
import { ALL_LESSONS, LEXEME_MAP, PREREQS_CATALOG, resolveCharacterLexemeId } from '../data/curriculum.ts';
import {
  getBookIdFromNumber,
  getBookNumberFromId,
  ZHONGWEN_BOOK_VOLUMES,
  type ZhongwenBookNumber,
} from '../data/bookCatalog.ts';
import {
  canUseBundledCharacterClip,
  playMandarinAudio,
  stopAllAudio,
} from '../lib/audio.ts';
import { isLessonStudioRecallActive } from '../lib/recallAutoplay.ts';
import { useRecallAutoplay } from '../lib/useRecallAutoplay.ts';
import {
  db,
  enrollLessonIntoFsrs,
  logStudyActivity,
  recordHanziDrillStage,
  recordVocabularyPractice,
  recordStrokePracticeResult,
  type AppSettings,
} from '../lib/db.ts';
import { createInitialRecord, type ReviewLogEntry, type StudyRecord } from '../lib/fsrs.ts';
import { computeHanziMastery } from '../lib/hanziGuidedPractice.ts';
import { getLessonVocabulary, type CharacterTileEntry } from '../lib/lessonVocabulary.ts';
import type { QuizAttemptRecord } from '../lib/quizEngine.ts';
import { buildFoundationReadingParts, loadLastReaderPart, saveLastReaderPart } from '../lib/readerParts.ts';
import { formatScript } from '../lib/scriptConverter.ts';
import {
  getCanonicalQuizId,
  getFoundationListenCompleteKey,
  getFoundationReadCompleteKey,
  getLessonStudyContext,
} from '../lib/studyContext.ts';
import type { TextToken } from '../types/curriculum.ts';
import { BookCoverImage } from './BookCoverImage.tsx';
import { OriginalReading } from './OriginalReading.tsx';
import { SealStamp } from './SealStamp.tsx';
import { StrokeQuizCanvas, type StrokeQuizSummary } from './StrokeQuizCanvas.tsx';
import { GuidedPracticeModal } from './study/GuidedPracticeModal.tsx';
import { InteractiveSentence } from './study/InteractiveSentence.tsx';
import { LessonVocabularyGrid } from './study/LessonVocabularyGrid.tsx';
import { SpeakingPractice } from './study/SpeakingPractice.tsx';
import { Button, InlineNotice, SegmentedControl } from './ui/index.ts';
import './LessonStudio.css';

export type LessonStudioMode = 'read' | 'reader' | 'write' | 'listen' | 'speak' | 'quiz' | 'words';

const MODES: readonly { id: LessonStudioMode; label: string; icon: typeof BookOpen }[] = [
  { id: 'read', label: 'Listen & Read', icon: BookOpen },
  { id: 'write', label: 'Write', icon: PenLine },
  { id: 'listen', label: 'Listen', icon: Headphones },
  { id: 'quiz', label: 'Quick Check', icon: ListChecks },
  { id: 'words', label: 'Words & Hanzi', icon: BookOpenText },
  { id: 'speak', label: 'Speak Aloud', icon: Mic },
];

interface StudioWord {
  char: string;
  pinyin: string;
  gloss: string;
}

interface StudioLine {
  text: string;
  en: string;
  py: string;
  tokens?: TextToken[];
  targetWord?: string;
  lessonId: string;
}

export interface LessonStudioProps {
  book?: ZhongwenBookNumber;
  lessonNumber?: number;
  initialMode?: LessonStudioMode;
  initialWritingChar?: string;
  hideSelectors?: boolean;
  theme?: 'light' | 'dark' | 'system';
  settings: AppSettings;
  records?: StudyRecord[];
  logs?: ReviewLogEntry[];
  quizAttempts?: QuizAttemptRecord[];
  onModeChange?: (mode: LessonStudioMode) => void;
  onRefreshData?: () => void | Promise<void>;
  onEnrollLesson?: (lessonId: string) => Promise<number | void> | void;
  onOpenReader?: (lessonId: string) => void;
  onOpenInHanziLab?: (char: string, lessonId: string) => void;
  onPracticeWriting?: (entry: CharacterTileEntry) => void;
  onOpenQuiz?: (quizId: string) => void;
}

function buildLessonData(b: ZhongwenBookNumber, n: number) {
  const bookId = getBookIdFromNumber(b);
  const ctx = getLessonStudyContext(bookId, n);
  const full = b === 5 ? ALL_LESSONS[n - 1] : undefined;
  const words: StudioWord[] =
    full?.hanzi ??
    PREREQS_CATALOG.filter((x) => x.book === b && x.lesson === n).map((x) => ({
      char: x.char,
      pinyin: x.pinyin,
      gloss: x.gloss,
    }));
  const lessonId = ctx.canonicalLessonId;
  const lines: StudioLine[] = full
    ? full.mainText.map((s) => {
        const text = s.tokens.map((t) => t.text).join('');
        const targetWord =
          full.vocab.find((v) => text.includes(v.word))?.word ??
          full.hanzi.find((h) => text.includes(h.char))?.char;
        return {
          text,
          en: s.translation,
          py: s.tokens
            .map((t) => t.pinyin)
            .filter(Boolean)
            .join(' '),
          tokens: s.tokens,
          targetWord,
          lessonId,
        };
      })
    : ctx.readingMode === 'key-sentence' && ctx.keySentence
      ? [
          {
            text: ctx.keySentence,
            en: ctx.keySentenceEn ?? '',
            py: pinyin(ctx.keySentence),
            lessonId,
          },
        ]
      : [];
  return {
    ctx,
    bookId,
    title: ctx.titleZh,
    en: ctx.titleEn,
    words,
    lines,
    lessonId,
    canonicalQuizId: getCanonicalQuizId(bookId, n),
  };
}

function shuffle<T>(items: T[]) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function makeClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ls-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Records assisted writing practice (trace / guided / hints used) durably
 * without modifying `writingFsrsCard`, so assisted practice earns `已练`
 * and never falsely grants independent mastery (`写会`).
 */
async function recordAssistedWritingPractice(lexemeId: string): Promise<void> {
  const now = new Date();
  const nowIso = now.toISOString();
  await db.transaction('rw', [db.studyRecords, db.reviewLogs], async () => {
    const existing = await db.studyRecords.get(lexemeId);
    const record = existing ?? createInitialRecord(lexemeId, now, 'recognize');
    await db.studyRecords.put({
      ...record,
      lastWrittenAt: nowIso,
      updatedAt: nowIso,
    });
    await db.reviewLogs.add({
      clientId: makeClientId(),
      lexemeId,
      strand: 'language',
      rating: 3,
      durationSec: 12,
      timestamp: nowIso,
    });
  });
}

function modeToIndex(mode?: LessonStudioMode): number {
  if (!mode) return -1;
  return MODES.findIndex((item) => item.id === (mode === 'reader' ? 'read' : mode));
}

/**
 * Token-unified Books 1–5 Lesson Studio.
 * Supports both uncontrolled quick-practice mode and controlled Foundation lesson mode.
 */
export function LessonStudio({
  book: controlledBook,
  lessonNumber: controlledLesson,
  initialMode,
  initialWritingChar,
  hideSelectors = false,
  settings,
  records = [],
  logs = [],
  quizAttempts = [],
  onModeChange,
  onRefreshData,
  onEnrollLesson,
  onOpenReader,
  onOpenInHanziLab,
  onPracticeWriting,
  onOpenQuiz,
}: LessonStudioProps) {
  const [internalBook, setInternalBook] = useState<ZhongwenBookNumber>(controlledBook ?? 1);
  const [internalLesson, setInternalLesson] = useState<number>(controlledLesson ?? 1);
  const [localWritingChar, setLocalWritingChar] = useState<string>();
  const [activeModeIndex, setActiveModeIndex] = useState<number>(() =>
    hideSelectors ? modeToIndex(initialMode ?? ((controlledBook ?? 1) < 5 ? 'words' : 'read')) : modeToIndex(initialMode)
  );

  useEffect(() => {
    if (controlledBook !== undefined) setInternalBook(controlledBook);
  }, [controlledBook]);

  useEffect(() => {
    if (controlledLesson !== undefined) setInternalLesson(controlledLesson);
  }, [controlledLesson]);

  useEffect(() => {
    if (initialMode !== undefined) {
      setActiveModeIndex(modeToIndex(initialMode));
    }
  }, [initialMode]);

  const b = controlledBook ?? internalBook;
  const n = controlledLesson ?? internalLesson;
  const data = useMemo(() => buildLessonData(b, n), [b, n]);
  const theme = settings.theme;
  const mode = MODES[activeModeIndex]?.id;
  const foundation = b < 5;
  const modeTabs = foundation ? ['words', 'read', 'speak', 'quiz'] : ['read', 'write', 'listen', 'quiz'];
  const writingChar = mode === 'write' ? initialWritingChar ?? localWritingChar : undefined;

  const selectMode = (idx: number) => {
    setActiveModeIndex(idx);
    if (idx >= 0 && MODES[idx]) {
      onModeChange?.(MODES[idx].id);
    }
  };

  return (
    <section className="ls" aria-label="Lesson studio">
      {!hideSelectors && (
        <>
          <div className="ls-top">
            <strong>中文 · Lesson studio</strong>
            <small>UNIT {Math.ceil(n / 3)} / 4</small>
          </div>

          <div className="ls-books" role="group" aria-label="Choose textbook volume">
            {ZHONGWEN_BOOK_VOLUMES.map((v) => (
              <button
                key={v.book}
                type="button"
                aria-pressed={b === v.book}
                aria-label={`Book ${v.book} · ${v.titleEn}`}
                onClick={() => {
                  setInternalBook(v.book);
                  setInternalLesson(1);
                  setActiveModeIndex(-1);
                }}
              >
                <span className="ls-book-cover">
                  <BookCoverImage
                    src={v.coverSrc}
                    alt={v.coverAlt}
                    titleZh={v.titleZh}
                    titleEn={v.titleEn}
                    hskBadge={v.hskBadge}
                    accentVar={v.accentVar}
                    softVar={v.softVar}
                    textVar={v.textVar}
                    size="thumb"
                  />
                </span>
                <span className="ls-book-label">
                  <span lang="zh-Hans">{v.shortZh}</span>
                  <small>Book {v.book}</small>
                </span>
              </button>
            ))}
          </div>

          <select
            aria-label="Choose lesson"
            value={n}
            onChange={(e) => {
              setInternalLesson(Number(e.target.value));
              setActiveModeIndex(-1);
            }}
          >
            {Array.from({ length: 12 }, (_, i) => {
              const l = buildLessonData(b, i + 1);
              return (
                <option key={i} value={i + 1}>
                  {i + 1}. {l.title} · {l.en}
                </option>
              );
            })}
          </select>
        </>
      )}

      <div className="ls-tabs" data-foundation={b < 5} role="tablist" aria-label="Lesson practice modes">
        {modeTabs.map((id) => {
          const i = modeToIndex(id as LessonStudioMode);
          const item = MODES[i];
          const Icon = item.icon;
          const isSelected = activeModeIndex === i || (foundation && mode === 'listen' && id === 'read');
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-pressed={isSelected}
              onClick={() => selectMode(i)}
            >
              <Icon size={18} aria-hidden="true" />
              {!foundation && id === 'read' ? 'Reader' : item.label}
            </button>
          );
        })}
      </div>

      {foundation && (mode === 'read' || mode === 'listen') && (
        <SegmentedControl ariaLabel="Listen and read practice" semantics="radiogroup" value={mode}
          onChange={(next) => selectMode(modeToIndex(next))}
          options={[{ id: 'read', label: 'Read' }, { id: 'listen', label: 'Listening drill' }]} />
      )}

      {mode === 'words' && foundation ? (
        <>
        <LessonVocabularyGrid
          key={data.lessonId}
          bookId={data.bookId}
          lessonNumber={n}
          records={records}
          scriptMode={settings.scriptMode}
          voice={settings.voiceGender}
          onRefreshData={onRefreshData}
          onPracticeWriting={(entry) => {
            if (onPracticeWriting) {
              onPracticeWriting(entry);
              return;
            }
            setInternalBook(getBookNumberFromId(entry.bookId));
            setInternalLesson(entry.lessonNumber);
            setLocalWritingChar(entry.char);
            selectMode(modeToIndex('write'));
          }}
        />
          <div className="flex justify-end">
            <Button variant="primary" onClick={() => selectMode(modeToIndex('read'))}
              trailingIcon={<ArrowRight className="size-4" aria-hidden="true" />}>Continue to Listen & Read</Button>
          </div>
        </>
      ) : mode === 'speak' && foundation ? (
        <FoundationSpeaking key={data.lessonId} data={data} settings={settings} onRefreshData={onRefreshData}
          onFinish={() => selectMode(modeToIndex('quiz'))} />
      ) : mode === 'quiz' && foundation ? (
        <FoundationQuickCheck key={data.lessonId} data={data} lessonNumber={n} settings={settings}
          onOpenQuiz={onOpenQuiz} onRefreshData={onRefreshData} />
      ) : mode && mode !== 'words' && mode !== 'speak' && (
        <Practice
          key={[b, n, activeModeIndex, writingChar].join('-')}
          b={b}
          n={n}
          m={activeModeIndex}
          initialWritingChar={writingChar}
          lessonId={data.lessonId}
          data={data}
          theme={theme}
          settings={settings}
          records={records}
          logs={logs}
          quizAttempts={quizAttempts}
          hideClose={hideSelectors}
          onSelectMode={selectMode}
          onRefreshData={onRefreshData}
          onEnrollLesson={onEnrollLesson}
          onOpenReader={onOpenReader}
          onOpenInHanziLab={onOpenInHanziLab}
          onOpenQuiz={onOpenQuiz}
          close={() => setActiveModeIndex(-1)}
        />
      )}
      {foundation && mode && <OriginalReading key={data.lessonId} book={b} lesson={n} />}
    </section>
  );
}

function FoundationSpeaking({ data, settings, onFinish, onRefreshData }: {
  data: ReturnType<typeof buildLessonData>;
  settings: AppSettings;
  onFinish: () => void;
  onRefreshData?: () => void | Promise<void>;
}) {
  const [index, setIndex] = useState(0);
  const prompts = data.ctx.keySentence ? [{
    text: data.ctx.keySentence,
    pinyin: pinyin(data.ctx.keySentence),
    translation: data.ctx.keySentenceEn,
  }] : data.words.map((word) => ({ text: word.char, pinyin: word.pinyin, translation: word.gloss }));
  const prompt = prompts[index];
  const next = () => {
    if (index + 1 < prompts.length) setIndex(index + 1);
    else onFinish();
  };
  return prompt && (
    <div className="space-y-3">
      {prompts.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-[var(--ink-muted)]" aria-live="polite">Character {index + 1} of {prompts.length}</p>
          <Button variant="quiet" size="sm" disabled={index === 0} onClick={() => setIndex(index - 1)}>Previous character</Button>
        </div>
      )}
      <SpeakingPractice key={index} targetZh={prompt.text} targetPinyin={prompt.pinyin} translation={prompt.translation}
        scriptMode={settings.scriptMode} voice={settings.voiceGender} lessonId={data.lessonId}
        onContinue={next} onSkip={next} onRefreshData={onRefreshData} />
    </div>
  );
}

function FoundationQuickCheck({ data, lessonNumber, settings, onOpenQuiz, onRefreshData }: {
  data: ReturnType<typeof buildLessonData>;
  lessonNumber: number;
  settings: AppSettings;
  onOpenQuiz?: (quizId: string) => void;
  onRefreshData?: () => void | Promise<void>;
}) {
  const [sessionId, setSessionId] = useState(0);
  const [open, setOpen] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const scope = getLessonVocabulary(data.bookId, lessonNumber);
  return (
    <div className="ls-body space-y-4">
      <h2 className="font-songti text-xl font-semibold text-[var(--ink)]">Check your lesson words</h2>
      <div className="flex flex-wrap gap-2">
        {scope && <Button variant="primary" onClick={() => {
          setSessionId((previous) => previous + 1);
          setSaveFailed(false);
          setOpen(true);
        }}>Start quick check</Button>}
        {onOpenQuiz && <Button variant="secondary" onClick={() => onOpenQuiz(data.canonicalQuizId)}>
          Take official Lesson {lessonNumber} quiz
        </Button>}
      </div>
      {saveFailed && <p role="status" className="text-sm text-[var(--danger-text)]">Couldn’t save this round. Practice again to retry.</p>}
      {scope && (
        <GuidedPracticeModal scope={scope} open={open} sessionId={sessionId}
          scriptMode={settings.scriptMode} voice={settings.voiceGender} onClose={() => setOpen(false)}
          onComplete={() => {
            void recordVocabularyPractice(data.lessonId)
              .then(() => onRefreshData?.())
              .catch(() => setSaveFailed(true));
          }} />
      )}
    </div>
  );
}

function Practice({
  b,
  n,
  m,
  initialWritingChar,
  lessonId,
  data,
  theme,
  settings,
  records,
  logs,
  quizAttempts,
  hideClose,
  onSelectMode,
  onRefreshData,
  onEnrollLesson,
  onOpenReader,
  onOpenInHanziLab,
  onOpenQuiz,
  close,
}: {
  b: ZhongwenBookNumber;
  n: number;
  m: number;
  initialWritingChar?: string;
  lessonId: string;
  data: ReturnType<typeof buildLessonData>;
  theme: 'light' | 'dark' | 'system';
  settings: AppSettings;
  records: StudyRecord[];
  logs: ReviewLogEntry[];
  quizAttempts: QuizAttemptRecord[];
  hideClose: boolean;
  onSelectMode: (idx: number) => void;
  onRefreshData?: () => void | Promise<void>;
  onEnrollLesson?: (lessonId: string) => Promise<number | void> | void;
  onOpenReader?: (lessonId: string) => void;
  onOpenInHanziLab?: (char: string, lessonId: string) => void;
  onOpenQuiz?: (quizId: string) => void;
  close: () => void;
}) {
  const { words, lines, ctx, bookId, canonicalQuizId } = data;
  const [i, index] = useState(() => Math.max(0, words.findIndex((word) => word.char === initialWritingChar)));
  const [py, toggle] = useState(true);
  const [en, translate] = useState(false);
  const [msg, status] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [writeMode, setWriteMode] = useState<'guided' | 'ghost' | 'recall'>('guided');
  const [readingPart, setReadingPart] = useState(() => {
    const saved = loadLastReaderPart(lessonId, 'main');
    return saved && /^foundation-[1-9]\d*$/.test(saved) ? Number(saved.slice('foundation-'.length)) : 0;
  });
  const [recallOccurrence, setRecallOccurrence] = useState(0);
  const [savingRead, setSavingRead] = useState(false);
  const [savingWrite, setSavingWrite] = useState(false);
  const [savingListen, setSavingListen] = useState(false);
  const [round, reset] = useState(() =>
    shuffle(words).map((w) => ({
      w,
      opts: shuffle([
        w,
        ...shuffle(
          words.filter(
            (x) => x.char !== w.char && x.gloss !== w.gloss && x.pinyin !== w.pinyin
          )
        ).slice(0, 3),
      ]),
    }))
  );
  const [answer, pick] = useState('');
  const [score, count] = useState(0);
  const [heard, listen] = useState(false);
  const [enrolling, setEnrolling] = useState(false);

  const attemptScopeRef = useRef(0);
  const savedAttemptTokensRef = useRef<Set<number>>(new Set());
  const readStartRef = useRef<number>(Date.now());
  const listenRoundStartRef = useRef<number>(Date.now());
  const listenHadErrorRef = useRef<boolean>(false);
  const listenSavedRef = useRef<boolean>(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      attemptScopeRef.current += 1;
      stopAllAudio();
    };
  }, []);

  useEffect(() => {
    attemptScopeRef.current += 1;
    stopAllAudio();
  }, [i, writeMode]);

  const recordMap = useMemo(() => new Map(records.map((r) => [r.lexemeId, r])), [records]);
  const readKey = getFoundationReadCompleteKey(bookId, n);
  const listenKey = getFoundationListenCompleteKey(bookId, n);

  const isReadPersisted = useMemo(
    () => logs.some((l) => l.lexemeId === readKey),
    [logs, readKey]
  );
  const isListenPersisted = useMemo(
    () => logs.some((l) => l.lexemeId === listenKey),
    [logs, listenKey]
  );

  const matchingQuizAttempts = useMemo(
    () => quizAttempts.filter((a) => a.quizId === canonicalQuizId),
    [quizAttempts, canonicalQuizId]
  );
  const bestOfficialScore =
    matchingQuizAttempts.length > 0
      ? Math.max(...matchingQuizAttempts.map((a) => a.scorePct))
      : null;

  const missingEnrollCount = useMemo(
    () =>
      ctx.enrollableLexemeIds.filter((id) => {
        const rec = recordMap.get(id);
        return !rec || Boolean(rec.quarantined);
      }).length,
    [ctx.enrollableLexemeIds, recordMap]
  );

  const q = round[i];
  const w = words[i] ?? words[0];
  const readingParts = useMemo(() => b < 5 ? buildFoundationReadingParts(ctx.keySentence, words) : [], [b, ctx.keySentence, words]);
  const currentPart = Math.min(readingPart, readingParts.length - 1);
  const part = readingParts[currentPart];
  const finalPart = b === 5 || currentPart === readingParts.length - 1;
  const currentLines = b === 5 ? lines : part?.text ? [{
    ...lines[0],
    text: part.text,
    py: pinyin(part.text),
    en: part.text === ctx.keySentence ? lines[0].en : '',
  }] : [];
  const currentWords = b === 5 ? words : part?.words ?? [];
  const selectReadingPart = (next: number) => {
    stopAllAudio();
    setReadingPart(next);
    saveLastReaderPart(lessonId, 'main', readingParts[next].id);
  };

  const recallAutoplayEnabled = isLessonStudioRecallActive(m, writeMode === 'ghost' ? 'guided' : writeMode, Boolean(w));
  const recallOccurrenceKey =
    recallAutoplayEnabled && w ? `${lessonId}::${i}::${w.char}::${recallOccurrence}` : null;

  const {
    notifyManualPlayback: notifyStudioManualPlayback,
    cancelPendingAutoplay: cancelStudioAutoplay,
  } = useRecallAutoplay({
    enabled: recallAutoplayEnabled,
    occurrenceKey: recallOccurrenceKey,
    play: (onBlocked) => {
      if (!w) return;
      void playMandarinAudio({
        text: w.char,
        lessonCharacter: canUseBundledCharacterClip(w.char, {
          lessonCharacter: true,
          expectedPinyin: w.pinyin,
        }),
        expectedPinyin: w.pinyin,
        voice: settings.voiceGender,
        preferNeural: true,
        strictCompleteWord: true,
        silentOnAutoplayBlock: true,
        onAutoplayBlocked: onBlocked,
      });
    },
  });

  function playCharacterPrompt() {
    if (!w) return;
    notifyStudioManualPlayback();
    status('');
    setErrorMsg(null);
    void playMandarinAudio({
      text: w.char,
      lessonCharacter: canUseBundledCharacterClip(w.char, {
        lessonCharacter: true,
        expectedPinyin: w.pinyin,
      }),
      expectedPinyin: w.pinyin,
      voice: settings.voiceGender,
      preferNeural: true,
      strictCompleteWord: true,
      onError: (code, s) => {
        if (code !== 'interrupted') setErrorMsg(s);
      },
    });
  }

  const activeCharRecord = useMemo(() => {
    if (!w) return undefined;
    const lexId = resolveCharacterLexemeId(w.char);
    return lexId ? recordMap.get(lexId) : undefined;
  }, [w, recordMap]);

  const activeCharMastery = useMemo(
    () => computeHanziMastery(activeCharRecord),
    [activeCharRecord]
  );
  const hasWrittenPractice =
    (activeCharRecord?.writingFsrsCard?.reps ?? 0) > 0 ||
    Boolean(activeCharRecord?.lastWrittenAt);

  function play(text: string, rate = 1, trackListenError = false) {
    status('');
    setErrorMsg(null);
    const matchedWord = words.find((word) => word.char === text);
    void playMandarinAudio({
      text,
      lessonCharacter: canUseBundledCharacterClip(text, {
        lessonCharacter: Boolean(matchedWord),
        expectedPinyin: matchedWord?.pinyin,
      }),
      expectedPinyin: matchedWord?.pinyin,
      preferNeural: true,
      strictCompleteWord: Boolean(matchedWord),
      rate,
      onStart: () => listen(true),
      onError: (code, s) => {
        if (code !== 'interrupted') {
          if (trackListenError) {
            listenHadErrorRef.current = true;
          }
          setErrorMsg(s);
        }
      },
    });
  }

  const handleMarkLessonRead = async () => {
    if (savingRead || isReadPersisted) return;
    setSavingRead(true);
    setErrorMsg(null);
    status('');
    const elapsedSec = Math.max(1, Math.round((Date.now() - readStartRef.current) / 1000));
    try {
      await logStudyActivity(readKey, 'input', elapsedSec);
      await onRefreshData?.();
      if (mountedRef.current) status('Lesson reading marked complete.');
    } catch (err) {
      if (mountedRef.current) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not save reading completion.'
        );
      }
    } finally {
      if (mountedRef.current) setSavingRead(false);
    }
  };

  const handleStrokeComplete = async (summary: StrokeQuizSummary) => {
    if (!w) return;
    const scopeToken = attemptScopeRef.current;
    if (savedAttemptTokensRef.current.has(scopeToken)) return;

    const lexemeId = resolveCharacterLexemeId(w.char);
    if (!lexemeId || !LEXEME_MAP.has(lexemeId)) {
      status(`Completed ${w.char} (practice only — no FSRS entry linked).`);
      return;
    }

    const isAssisted =
      writeMode !== 'recall' || Boolean(summary.assisted) || (summary.hintsUsed ?? 0) > 0;

    savedAttemptTokensRef.current.add(scopeToken);
    setSavingWrite(true);
    setErrorMsg(null);
    status('');

    try {
      if (b < 5 && writeMode !== 'recall') {
        const stage = writeMode === 'guided' ? 'trace' : 'ghost';
        await recordHanziDrillStage({ lexemeId, stage });
        if (mountedRef.current && attemptScopeRef.current === scopeToken) {
          status(stage === 'trace' ? 'Trace saved. Try again with the faint guide.' : 'Ghost saved. Now write from memory.');
          setWriteMode(stage === 'trace' ? 'ghost' : 'recall');
        }
      } else if (isAssisted) {
        await recordAssistedWritingPractice(lexemeId);
        await onRefreshData?.();
        if (mountedRef.current && attemptScopeRef.current === scopeToken) {
          status(`Saved assisted practice for ${w.char} (已练).`);
        }
      } else {
        const res = b < 5 ? await recordHanziDrillStage({
          lexemeId, stage: 'recall', desiredRetention: settings.desiredRetention,
          strokeResult: { mistakes: summary.totalMistakes, charCount: summary.chars.length, hintsUsed: summary.hintsUsed },
        }) : await recordStrokePracticeResult(
          lexemeId,
          summary.totalMistakes,
          Math.max(1, summary.chars.length),
          summary.hintsUsed,
          settings.desiredRetention
        );
        await onRefreshData?.();
        if (mountedRef.current && attemptScopeRef.current === scopeToken) {
          status(
            `Saved recall attempt for ${w.char} · next due in ${res.nextInterval}.`
          );
        }
      }
    } catch (err) {
      savedAttemptTokensRef.current.delete(scopeToken);
      if (mountedRef.current && attemptScopeRef.current === scopeToken) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not save stroke practice result.'
        );
      }
    } finally {
      if (mountedRef.current) setSavingWrite(false);
    }
  };

  const handleFinishListenRound = async (nextIndex: number) => {
    index(nextIndex);
    pick('');
    listen(false);

    if (m !== 2 || nextIndex < round.length || listenSavedRef.current) return;
    if (listenHadErrorRef.current) {
      status('Round finished, but audio errors occurred — listening completion was not logged.');
      return;
    }

    listenSavedRef.current = true;
    setSavingListen(true);
    setErrorMsg(null);
    // The final index change invalidates stroke tokens, but belongs to this same listen round.
    const elapsedSec = Math.max(1, Math.round((Date.now() - listenRoundStartRef.current) / 1000));
    try {
      await logStudyActivity(listenKey, 'fluency', elapsedSec);
      await onRefreshData?.();
      if (mountedRef.current) {
        status('Listening round saved.');
      }
    } catch (err) {
      listenSavedRef.current = false;
      if (mountedRef.current) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not save listening completion.'
        );
      }
    } finally {
      if (mountedRef.current) setSavingListen(false);
    }
  };

  const handleEnroll = async () => {
    if (enrolling) return;
    setEnrolling(true);
    setErrorMsg(null);
    status('');
    const missingBefore = missingEnrollCount;
    try {
      if (onEnrollLesson) {
        const result = await onEnrollLesson(lessonId);
        if (typeof result === 'number') {
          status(result > 0 ? `${result} added to review.` : 'Already in review.');
        } else {
          status(
            missingBefore > 0
              ? `Added ${missingBefore} remaining word${missingBefore === 1 ? '' : 's'} to review.`
              : 'All lesson words are already in review.'
          );
        }
      } else {
        const added = await enrollLessonIntoFsrs(lessonId);
        await onRefreshData?.();
        status(added > 0 ? `${added} added to review.` : 'Already in review.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not save review items.'
      );
    } finally {
      if (mountedRef.current) setEnrolling(false);
    }
  };

  const resetRound = () => {
    listenRoundStartRef.current = Date.now();
    listenHadErrorRef.current = false;
    listenSavedRef.current = false;
    reset(
      shuffle(round).map((item) => ({
        ...item,
        opts: shuffle(item.opts),
      }))
    );
    index(0);
    count(0);
    pick('');
    listen(false);
    setErrorMsg(null);
    status('');
  };

  const sectionLabel =
    b === 5
      ? 'Main text'
      : ctx.readingMode === 'primer'
        ? 'Character primer'
        : 'Key sentence';

  const handleOpenOfficialQuiz = () => {
    onOpenQuiz?.(canonicalQuizId);
  };

  return (
    <div className="ls-body">
      {/* Mode 0: Reader */}
      {m === 0 && (
        <>
          <div className="ls-row">
            <div className="flex items-center gap-2">
              <small>{sectionLabel}</small>
              {isReadPersisted && (
                <SealStamp
                  label="已读"
                  scriptMode={settings.scriptMode}
                  ariaLabel="Lesson reading completed"
                />
              )}
            </div>
            <div className="ls-row-actions">
              <button type="button" aria-pressed={py} onClick={() => toggle(!py)}>
                Pinyin
              </button>
              <button type="button" aria-pressed={en} onClick={() => translate(!en)}>
                English
              </button>
            </div>
          </div>

          {ctx.readingMode === 'primer' && (
            <p className="rounded-[12px] border border-[var(--divider)] bg-[var(--bg)] px-4 py-3 text-left text-sm text-[var(--ink-secondary-text)] leading-[var(--leading-body)]">
              This early lesson is a <strong>Character primer</strong>. Tap each character below to
              hear its pronunciation, review its meaning, and trace it in Write mode.
            </p>
          )}

          {readingParts.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-[var(--ink-muted)]" aria-live="polite">Part {currentPart + 1} of {readingParts.length}</p>
              <div className="flex gap-2">
                <Button variant="quiet" className="min-h-[44px]" disabled={currentPart === 0} onClick={() => selectReadingPart(currentPart - 1)}>Previous</Button>
                <Button variant="secondary" className="min-h-[44px]" disabled={finalPart} onClick={() => selectReadingPart(currentPart + 1)}>Next part</Button>
              </div>
            </div>
          )}

          {currentLines.map((l, j) => (
            <div className="ls-line" key={j}>
              <InteractiveSentence
                sentence={l.text}
                targetWord={l.targetWord}
                preTokens={l.tokens}
                lessonId={l.lessonId}
                activeBookId={bookId}
                currentLessonId={lessonId}
                scriptMode={settings.scriptMode}
                toneColors={settings.toneColors}
                voiceGender={settings.voiceGender}
                records={records}
                onRefreshData={onRefreshData}
                popoverMode="inline"
                showPinyin={py}
                sentencePinyin={l.py}
                translation={en ? l.en : undefined}
                showAudioButton
                onOpenInHanziLab={onOpenInHanziLab}
              />
            </div>
          ))}

          {en && lines[0] && readingParts.filter(({ text }) => text).length > 1 && (
            <p className="text-sm text-[var(--ink-muted)]">{lines[0].en}</p>
          )}

          {currentWords.length > 0 && (
            <div className="ls-words">
              {currentWords.map((x) => (
                <button
                  key={x.char}
                  type="button"
                  aria-label={`Play ${x.char}`}
                  onClick={() => play(x.char)}
                >
                  <span lang={settings.scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans'}>
                    {formatScript(x.char, settings.scriptMode)}
                  </span>
                  {py && <small>{x.pinyin}</small>}
                  {en && <span className="ls-word-gloss">{x.gloss}</span>}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
            {finalPart && <Button
              variant={isReadPersisted ? 'secondary' : 'primary'}
              size="sm"
              busy={savingRead}
              disabled={isReadPersisted}
              leadingIcon={<Check className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleMarkLessonRead()}
            >
              {isReadPersisted ? 'Lesson marked read' : 'Mark lesson read'}
            </Button>}

            <div className="flex flex-wrap items-center gap-2">
              {b === 5 && onOpenReader && (
                <Button
                  variant="secondary"
                  size="sm"
                  trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => onOpenReader(lessonId)}
                >
                  Open in Reader
                </Button>
              )}
              {b === 5 && onOpenInHanziLab && words[0] && (
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => onOpenInHanziLab(words[0].char, lessonId)}
                >
                  Open in Hanzi Lab
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                onClick={() => onSelectMode(modeToIndex(b < 5 ? 'speak' : 'write'))}
              >
                {b < 5 ? 'Continue to Speak Aloud' : 'Continue to writing'}
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Mode 1: Write */}
      {m === 1 && (
        <>
          {w ? (
            <>
              <div className="ls-row">
                <button
                  type="button"
                  onClick={() => {
                    setRecallOccurrence((c) => c + 1);
                    if (b < 5) setWriteMode('guided');
                    index((i + words.length - 1) % words.length);
                  }}
                >
                  ← Previous
                </button>
                <span className="ls-position">
                  {i + 1} / {words.length}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRecallOccurrence((c) => c + 1);
                    if (b < 5) setWriteMode('guided');
                    index((i + 1) % words.length);
                  }}
                >
                  Next →
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="ls-word-heading flex items-center gap-2 flex-wrap m-0">
                  <span lang={settings.scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans'}>
                    {formatScript(w.char, settings.scriptMode)}
                  </span>
                  <span>
                    · {w.pinyin} · {w.gloss}
                  </span>
                  {activeCharMastery.tier === 'mastered' ? (
                    <SealStamp
                      label="写会"
                      scriptMode={settings.scriptMode}
                      ariaLabel="Character writing mastered"
                    />
                  ) : hasWrittenPractice ? (
                    <SealStamp
                      label="已练"
                      scriptMode={settings.scriptMode}
                      ariaLabel="Character writing practiced"
                    />
                  ) : null}
                </p>

                <div className="ls-row-actions flex-wrap" role="group" aria-label="Writing mode">
                  <button
                    type="button"
                    aria-label="Play character pronunciation"
                    data-recall-replay="true"
                    className="min-h-[44px] inline-flex items-center gap-1.5"
                    onClick={playCharacterPrompt}
                  >
                    <Volume2 size={16} aria-hidden="true" />
                    <span>{writeMode === 'recall' ? 'Replay' : 'Listen'}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={writeMode === 'guided'}
                    onClick={() => {
                      cancelStudioAutoplay();
                      setWriteMode('guided');
                    }}
                  >
                    {b < 5 ? 'Trace' : 'Guided trace'}
                  </button>
                  {b < 5 && <button type="button" aria-pressed={writeMode === 'ghost'} onClick={() => {
                    cancelStudioAutoplay();
                    setWriteMode('ghost');
                  }}>Ghost</button>}
                  <button
                    type="button"
                    aria-pressed={writeMode === 'recall'}
                    onClick={() => {
                      if (writeMode === 'recall') setRecallOccurrence((c) => c + 1);
                      setWriteMode('recall');
                    }}
                  >
                    {b < 5 ? 'Recall' : 'Recall quiz'}
                  </button>
                </div>
              </div>

              <p className="text-xs text-[var(--ink-muted)] m-0">
                {b < 5 && writeMode !== 'recall'
                  ? 'Follow the outline. Next, try a fainter guide and then write from memory.'
                  : writeMode === 'guided'
                  ? 'Assisted trace practice saves as 已练 without inflating independent mastery.'
                  : 'Independent recall grades into your Writing FSRS schedule. Using hints downgrades the attempt to assisted practice (已练).'}
              </p>

              <StrokeQuizCanvas
                key={`${lessonId}-${w.char}-${writeMode}`}
                word={w.char}
                theme={theme}
                mode={writeMode === 'ghost' ? 'guided' : writeMode}
                ghostOutline={writeMode === 'ghost'}
                disabled={savingWrite}
                onComplete={(summary) => void handleStrokeComplete(summary)}
              />

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <Button
                  variant="secondary"
                  size="sm"
                  trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => onSelectMode(2)}
                >
                  Practice listening
                </Button>
              </div>
            </>
          ) : (
            <p className="ls-empty">No characters listed for this lesson.</p>
          )}
        </>
      )}

      {/* Mode 2: Listen & Mode 3: Quick meaning check */}
      {m >= 2 && (
        <>
          {m === 3 && (
            <div className="rounded-[12px] border border-[var(--border)] bg-[var(--bg)] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-[var(--ink)]">
                    Quick meaning check
                  </span>
                  {bestOfficialScore !== null && (
                    <SealStamp
                      label={bestOfficialScore >= 80 ? '优秀' : '完成'}
                      scriptMode={settings.scriptMode}
                      ariaLabel={`Official quiz best score ${Math.round(bestOfficialScore)} percent`}
                    />
                  )}
                </div>
                <p className="text-xs text-[var(--ink-muted)] m-0">
                  Warm-up practice only — it does not count as the official Lesson {n} assessment.
                </p>
              </div>
              {onOpenQuiz && (
                <Button
                  variant="primary"
                  size="sm"
                  leadingIcon={<Award className="w-4 h-4" aria-hidden="true" />}
                  onClick={handleOpenOfficialQuiz}
                >
                  Take official Lesson {n} quiz
                </Button>
              )}
            </div>
          )}

          {m === 2 && isListenPersisted && (
            <div className="flex items-center justify-end">
              <SealStamp
                label="已练"
                scriptMode={settings.scriptMode}
                ariaLabel="Listening practice completed"
              />
            </div>
          )}

          {q && words.length > 0 ? (
            <>
              <div className="ls-row">
                <small>
                  {i + 1} / {round.length}
                </small>
                <strong>{score} correct</strong>
              </div>
              {m === 2 ? (
                <>
                  <p>Which character did you hear?</p>
                  <div className="ls-row-actions ls-row-center">
                    <button type="button" onClick={() => play(q.w.char, 1, true)}>
                      ▶ Play
                    </button>
                    <button type="button" onClick={() => play(q.w.char, 0.65, true)}>
                      Slow
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>Quick meaning check — choose the meaning</p>
                  <span
                    lang={settings.scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans'}
                    className="ls-quiz-char"
                  >
                    {formatScript(q.w.char, settings.scriptMode)}
                  </span>
                </>
              )}
              <div className="ls-options">
                {q.opts.map((x) => (
                  <button
                    key={x.char}
                    type="button"
                    disabled={!!answer || (m === 2 && !heard)}
                    aria-pressed={!!answer && x.char === q.w.char}
                    onClick={() => {
                      pick(x.char);
                      if (x.char === q.w.char) count(score + 1);
                    }}
                  >
                    {m === 2 ? formatScript(x.char, settings.scriptMode) : x.gloss}
                  </button>
                ))}
              </div>
              {answer && (
                <p role="status">
                  {answer === q.w.char ? 'Correct' : 'Review'} ·{' '}
                  {formatScript(q.w.char, settings.scriptMode)} {q.w.pinyin} — {q.w.gloss}
                </p>
              )}
              {answer && (
                <div className="ls-row ls-row-center">
                  <button
                    type="button"
                    disabled={savingListen}
                    onClick={() => void handleFinishListenRound(i + 1)}
                  >
                    {i + 1 >= round.length ? 'Finish round' : 'Next →'}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3 text-center">
              <p className="m-0 font-medium text-[var(--ink)]">
                {score} / {round.length} correct
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button variant="secondary" size="sm" disabled={savingListen} onClick={resetRound}>
                  Try again
                </Button>
                {m === 2 && onOpenQuiz && (
                  <Button
                    variant="primary"
                    size="sm"
                    trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                    onClick={handleOpenOfficialQuiz}
                  >
                    Take official lesson quiz
                  </Button>
                )}
                {m === 3 && missingEnrollCount > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    busy={enrolling}
                    leadingIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleEnroll()}
                  >
                    Add {missingEnrollCount} remaining word{missingEnrollCount === 1 ? '' : 's'} to
                    Review
                  </Button>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {errorMsg && (
        <InlineNotice tone="danger" role="alert">{errorMsg}</InlineNotice>
      )}

      <p role="status" className="ls-status">
        {msg}
      </p>

      <div className="ls-row ls-footer">
        <button
          type="button"
          disabled={enrolling}
          onClick={() => void handleEnroll()}
        >
          <Plus size={16} aria-hidden="true" />{' '}
          {missingEnrollCount > 0
            ? `Add ${missingEnrollCount} remaining word${missingEnrollCount === 1 ? '' : 's'} to Review`
            : 'All words in Review'}
        </button>
        {onOpenQuiz && m !== 3 && (
          <button type="button" onClick={handleOpenOfficialQuiz}>
            <Award size={16} aria-hidden="true" /> Take official Lesson {n} quiz
          </button>
        )}
        {!hideClose && (
          <button type="button" onClick={close}>
            Close
          </button>
        )}
      </div>
    </div>
  );
}
