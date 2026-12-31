import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookmarkCheck,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Keyboard,
  Lightbulb,
  Maximize2,
  Minimize2,
  PenTool,
  RotateCcw,
  Timer,
  Trophy,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookSeriesShelf, type BookShelfProgress } from '../components/BookSeriesShelf.tsx';
import { ConfirmAction } from '../components/ConfirmAction.tsx';
import { ExamQuestionMap } from '../components/ExamQuestionMap.tsx';
import { StrokeQuizCanvas, type StrokeQuizSummary } from '../components/StrokeQuizCanvas.tsx';
import { AssessmentScorecard, type ScorecardReviewScope } from '../components/study/AssessmentScorecard.tsx';
import { WordVisualCard } from '../components/WordVisualCard.tsx';
import {
  Button,
  DisclosureRow,
  EmptyState,
  InlineNotice,
  PageHeader,
  ProgressLine,
  SectionHeader,
  SegmentedControl,
  StudySurface,
} from '../components/ui/index.ts';
import {
  getBookIdFromNumber,
  getBookNumberFromId,
  getBookVolumeMeta,
  ZHONGWEN_BOOK_VOLUMES,
  type ZhongwenBookNumber,
} from '../data/bookCatalog.ts';
import { BOOK5_UNITS, LEXEME_MAP } from '../data/curriculum.ts';
import {
  ALL_BOOKS1TO4_QUIZZES,
  BOOKS1TO4_BOOK_TESTS,
  BOOKS1TO4_LESSON_QUIZZES,
  BOOKS1TO4_QUESTION_PROMPTS,
  BOOKS1TO4_QUIZ_BY_ID,
  BOOKS1TO4_UNIT_REVIEWS,
  getBook1To4QuizVariant,
} from '../data/books1to4QuizBank.ts';
import {
  ALL_QUESTION_PROMPTS,
  HSK_MOCK_EXAMS,
  LESSON_QUIZZES,
  QUIZ_BY_ID,
  QUIZ_VARIANT_COUNT,
  REVIEW_QUIZZES,
  getQuizVariant,
} from '../data/quizBank.ts';
import { getWordAudioMetadata, playMandarinAudio, stopAllAudio } from '../lib/audio.ts';
import {
  applyQuizOutcomesToFsrs,
  db,
  enrollLexemeIfMissing,
  listItemFlags,
  logStudyActivity,
  saveItemFlag,
  saveQuizAttempt,
  type AppSettings,
  type ItemFlagRecord,
} from '../lib/db.ts';
import { getExamPolicy, isHskMockQuiz } from '../lib/examPolicy.ts';
import {
  clearPersistedQuizSession,
  createExamDeadlineMs,
  getRemainingSeconds,
  isQuestionAnswered,
  loadPersistedQuizSession,
  neutralPictureOptionLabel,
  savePersistedQuizSession,
} from '../lib/quizSession.ts';
import {
  computeHskScoreBreakdown,
  computeItemStats,
  computeQuizResult,
  evaluateZaojuQuizAnswer,
  hashString,
  parseMatchingAnswer,
  quizRatingForScore,
  serializeMatchingAnswer,
  shuffleSeeded,
  type HskSection,
  type Quiz,
  type QuizAttemptRecord,
  type QuizQuestion,
  type QuizResult,
} from '../lib/quizEngine.ts';
import { isQuizStrokeRecallEligible } from '../lib/recallAutoplay.ts';
import { useRecallAutoplay } from '../lib/useRecallAutoplay.ts';
import { parseCanonicalLessonId } from '../lib/studyContext.ts';
import type { BookId, UnitReviewData } from '../types/curriculum.ts';

interface QuizPageProps {
  initialQuizId?: string;
  initialBook?: ZhongwenBookNumber;
  activeBookId?: BookId;
  settings: AppSettings;
  onRefreshData: () => void;
  onOpenReader?: (lessonId: string) => void;
  onOpenLesson?: (bookId: BookId, lessonNumber: number) => void;
  onOpenReview?: (reviewId: UnitReviewData['id']) => void;
  onQuizChange?: (quizId?: string) => void;
  onBookChange?: (book: ZhongwenBookNumber) => void;
  onFocusModeChange?: (focused: boolean) => void;
}

type QuizFilter = 'all' | 'lesson' | 'review' | 'hsk';
type BookTab = ZhongwenBookNumber;
type SessionMode = 'exam' | 'study';
type PinyinInputMode = 'type' | 'write';

const HANZI_RE = /[\u3400-\u9fff]/;
const LATIN_RE = /[a-zA-Z]/;
const BOOK5_QUIZ_COUNT =
  LESSON_QUIZZES.length + REVIEW_QUIZZES.length + HSK_MOCK_EXAMS.length;
const TOTAL_QUIZ_COUNT = BOOK5_QUIZ_COUNT + ALL_BOOKS1TO4_QUIZZES.length;

function findQuiz(id?: string | null): Quiz | undefined {
  if (!id) return undefined;
  return QUIZ_BY_ID.get(id) ?? BOOKS1TO4_QUIZ_BY_ID.get(id);
}

function findQuizVariant(id?: string | null, variant = 0): Quiz | undefined {
  return getQuizVariant(id, variant) ?? getBook1To4QuizVariant(id, variant);
}

function findQuestionPrompt(
  qid: string
): { prompt: string; skill: string; quizId: string } | undefined {
  return ALL_QUESTION_PROMPTS.get(qid) ?? BOOKS1TO4_QUESTION_PROMPTS.get(qid);
}

function hasHanzi(text: string): boolean {
  return HANZI_RE.test(text);
}

function countHanzi(text: string): number {
  return text.match(/\p{Script=Han}/gu)?.length ?? 0;
}

function formatCount(n: number): string {
  return new Intl.NumberFormat().format(n);
}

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

function formatDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m} min ${s} sec`;
}

function formatClock(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatAttemptDate(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${d.toLocaleTimeString(
    undefined,
    { hour: '2-digit', minute: '2-digit' }
  )}`;
}

function scoreTone(pct: number): { color: string; label: string } {
  if (pct >= 85) return { color: 'var(--jade-text)', label: 'Strong mastery' };
  if (pct >= 65) return { color: 'var(--amber-text)', label: 'Solid, review misses' };
  return { color: 'var(--danger-text)', label: 'Needs more practice' };
}

const HSK_SECTION_META: Record<
  HskSection,
  { label: string; zh: string; badgeClass: string }
> = {
  listening: {
    label: 'Listening',
    zh: '听力',
    badgeClass: 'bg-[var(--danger-soft)] text-[var(--danger-text)] border-[var(--danger)]',
  },
  reading: {
    label: 'Reading',
    zh: '阅读',
    badgeClass: 'bg-[var(--jade-soft)] text-[var(--jade-text)] border-[var(--jade)]',
  },
  writing: {
    label: 'Writing',
    zh: '书写',
    badgeClass: 'bg-[var(--amber-soft)] text-[var(--amber-text)] border-[var(--amber)]',
  },
};

function answerDisplay(question: QuizQuestion, raw: string | undefined): string {
  if (question.kind === 'matching') {
    const map = parseMatchingAnswer(raw ?? '');
    const pairs = question.pairs ?? [];
    if (pairs.length > 0) {
      const any = pairs.some((p) => typeof map[p.id] === 'string' && map[p.id].trim() !== '');
      if (!any) return 'Skipped / not answered';
      return pairs.map((p) => `${p.left} → ${map[p.id] ?? '-'}`).join(' · ');
    }
  }
  if (raw === undefined || raw.trim() === '') return 'Skipped / not answered';
  if (question.kind === 'true-false') return raw === 'true' ? 'True 正确' : 'False 错误';
  if (question.kind === 'stroke' && raw === '__stroke_failed__') {
    return 'Stroke attempt exceeded the mistake budget';
  }
  if (question.kind === 'mcq') {
    const visual = question.optionVisuals?.[raw];
    if (visual) return `${visual.glyph} ${raw}`;
  }
  return raw;
}

function correctAnswerDisplay(question: QuizQuestion): string {
  if (question.kind === 'true-false') {
    return question.answer === 'true' ? 'True 正确' : 'False 错误';
  }
  if (question.kind === 'matching') {
    const pairs = question.pairs ?? [];
    if (pairs.length > 0) return pairs.map((p) => `${p.left} → ${p.right}`).join(' · ');
    return Object.entries(parseMatchingAnswer(question.answer))
      .map(([id, right]) => `${id} → ${right}`)
      .join(' · ');
  }
  if (question.kind === 'zaoju') {
    const models = question.zaojuModels ?? [];
    return models.length > 0 ? models.join(' / ') : question.answer;
  }
  if (question.kind === 'mcq') {
    const visual = question.optionVisuals?.[question.answer];
    if (visual) return `${visual.glyph} ${question.answer}`;
  }
  return question.answer;
}

function strokeSummaryLabel(sum: StrokeQuizSummary): string {
  if (sum.totalMistakes === 0 && sum.hintsUsed === 0) {
    return 'Clean recall: no mistakes or hints.';
  }
  const parts = [`${sum.totalMistakes} stroke mistake${sum.totalMistakes === 1 ? '' : 's'}`];
  if (sum.hintsUsed > 0) parts.push(`${sum.hintsUsed} hint${sum.hintsUsed === 1 ? '' : 's'}`);
  return `Strokes completed (${parts.join(', ')}): ${
    sum.clean ? 'within the mistake budget.' : 'over the mistake budget.'
  }`;
}

function scrollToTop() {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
}

export function QuizPage({
  initialQuizId,
  initialBook,
  activeBookId,
  settings,
  onRefreshData,
  onOpenReader,
  onOpenLesson,
  onOpenReview,
  onQuizChange,
  onBookChange,
  onFocusModeChange,
}: QuizPageProps) {
  const initialValidQuiz = findQuiz(initialQuizId);
  const initialValidQuizId = initialValidQuiz?.id ?? null;
  const resolvedInitialBook: BookTab | undefined =
    initialBook ?? (activeBookId ? (getBookNumberFromId(activeBookId) as BookTab) : undefined);
  const [screen, setScreen] = useState<'list' | 'quiz' | 'results'>(
    initialValidQuizId ? 'quiz' : 'list'
  );
  const [selectedBook, setSelectedBook] = useState<BookTab>(
    () => (initialValidQuiz?.bookNumber as BookTab | undefined) ?? resolvedInitialBook ?? 5
  );
  const [activeQuizId, setActiveQuizId] = useState<string | null>(initialValidQuizId);
  const [activeVariant, setActiveVariant] = useState(0);
  const [sessionOccurrence, setSessionOccurrence] = useState(0);
  const [sessionMode, setSessionMode] = useState<SessionMode>('study');
  const [manualFocus, setManualFocus] = useState(false);
  const [filter, setFilter] = useState<QuizFilter>('all');
  const [attempts, setAttempts] = useState<QuizAttemptRecord[]>([]);
  const [flags, setFlags] = useState<ItemFlagRecord[]>([]);
  const attemptsRef = useRef<QuizAttemptRecord[]>([]);

  // Active quiz session state
  const [questionIndex, setQuestionIndex] = useState(0);
  const isXlViewport = useXlViewport();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const answersRef = useRef<Record<string, string>>({});
  answersRef.current = answers;
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [scramblePicks, setScramblePicks] = useState<Record<string, number[]>>({});
  const [matchingSelected, setMatchingSelected] = useState<Record<string, string | null>>({});
  const [pinyinModes, setPinyinModes] = useState<Record<string, PinyinInputMode>>({});
  const [strokeSummaries, setStrokeSummaries] = useState<Record<string, StrokeQuizSummary>>({});
  const [hintOpen, setHintOpen] = useState<Record<string, boolean>>({});
  const [audioPlays, setAudioPlays] = useState<Record<string, number>>({});
  const [audioError, setAudioError] = useState<string | null>(null);
  const [timeLeftSec, setTimeLeftSec] = useState<number | null>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const examDeadlineMsRef = useRef<number | null>(null);
  const lastHydratedRouteRef = useRef<string | undefined | null>(undefined);
  const questionHeadingRef = useRef<HTMLHeadingElement>(null);

  // Results state
  const [result, setResult] = useState<QuizResult | null>(null);
  const [resultMeta, setResultMeta] = useState<{ durationSec: number; takenAt: string } | null>(null);
  const [reviewScope, setReviewScope] = useState<ScorecardReviewScope>('missed');
  const [fsrsAdded, setFsrsAdded] = useState<number | null>(null);
  const [fsrsBridgeResult, setFsrsBridgeResult] = useState<number | null>(null);
  const [addedFsrsIds, setAddedFsrsIds] = useState<Set<string>>(new Set());
  const [saveError, setSaveError] = useState<string | null>(null);

  const startedAtRef = useRef<number>(Date.now());
  const audioRunRef = useRef(0);
  const finishRef = useRef<() => void>(() => {});
  const cancelQuizAutoplayRef = useRef<() => void>(() => {});

  const refreshAttempts = useCallback(async () => {
    try {
      const rows = await db.quizAttempts.orderBy('takenAt').reverse().toArray();
      attemptsRef.current = rows;
      setAttempts(rows);
      setFlags(await listItemFlags());
    } catch {
      setAttempts([]);
      setFlags([]);
    }
  }, []);

  useEffect(() => {
    void refreshAttempts();
  }, [refreshAttempts]);

  const stopAudio = useCallback(() => {
    cancelQuizAutoplayRef.current();
    audioRunRef.current += 1;
    stopAllAudio();
    setSpeaking(false);
  }, []);

  useEffect(
    () => () => {
      audioRunRef.current += 1;
      stopAllAudio();
    },
    []
  );

  const resetSession = useCallback(() => {
    submittingRef.current = false;
    setQuestionIndex(0);
    setAnswers({});
    setCheckedIds({});
    setScramblePicks({});
    setMatchingSelected({});
    setPinyinModes({});
    setStrokeSummaries({});
    setHintOpen({});
    setAudioPlays({});
    setAudioError(null);
    setTimeLeftSec(null);
    examDeadlineMsRef.current = null;
    setConfirmSubmit(false);
    setConfirmAbandon(false);
    setSessionMode('study');
    setManualFocus(false);
    setSpeaking(false);
    setResult(null);
    setResultMeta(null);
    setReviewScope('missed');
    setFsrsAdded(null);
    setFsrsBridgeResult(null);
    setAddedFsrsIds(new Set());
    setSaveError(null);
    setSaving(false);
    startedAtRef.current = Date.now();
    audioRunRef.current += 1;
    stopAllAudio();
  }, []);

  const startQuiz = useCallback(
    (quizId: string, variant?: number, notify = true, modeOverride?: SessionMode) => {
      const canonical = findQuiz(quizId);
      if (!canonical) return;
      resetSession();
      setSelectedBook((canonical.bookNumber as BookTab | undefined) ?? 5);
      const priorAttempts = attemptsRef.current.filter((a) => a.quizId === quizId).length;
      const nextVariant = variant ?? priorAttempts % QUIZ_VARIANT_COUNT;
      const mode: SessionMode =
        modeOverride ?? (canonical.kind === 'hsk-mock' ? 'exam' : 'study');
      setActiveVariant(nextVariant);
      setSessionOccurrence((c) => c + 1);
      setSessionMode(mode);
      if (mode === 'exam' && canonical.timeLimitSec) {
        const deadline = createExamDeadlineMs(canonical.timeLimitSec, Date.now());
        examDeadlineMsRef.current = deadline;
        setTimeLeftSec(getRemainingSeconds(deadline));
      } else {
        examDeadlineMsRef.current = null;
        setTimeLeftSec(null);
      }
      setActiveQuizId(quizId);
      setScreen('quiz');
      if (notify) onQuizChange?.(quizId);
      scrollToTop();
    },
    [resetSession, onQuizChange]
  );

  // Separate route hydration (initialQuizId changes) from parent callback rerenders (F-01).
  useEffect(() => {
    const normalizedRoute = initialQuizId ?? null;
    if (lastHydratedRouteRef.current === normalizedRoute) return;
    lastHydratedRouteRef.current = normalizedRoute;

    if (initialQuizId && findQuiz(initialQuizId)) {
      const saved = loadPersistedQuizSession(initialQuizId);
      if (saved && (Object.keys(saved.answers).length > 0 || saved.questionIndex > 0)) {
        const canonical = findQuiz(initialQuizId)!;
        const stillValidDeadline =
          saved.sessionMode === 'exam' && saved.deadlineMs !== null
            ? getRemainingSeconds(saved.deadlineMs)
            : null;
        if (saved.sessionMode !== 'exam' || (stillValidDeadline !== null && stillValidDeadline > 0)) {
          resetSession();
          setSelectedBook((canonical.bookNumber as BookTab | undefined) ?? 5);
          setActiveVariant(saved.variant);
          setSessionMode(saved.sessionMode);
          setQuestionIndex(saved.questionIndex);
          setAnswers(saved.answers);
          setCheckedIds(saved.checkedIds);
          setScramblePicks(saved.scramblePicks);
          setAudioPlays(saved.audioPlays);
          startedAtRef.current = saved.startedAtMs;
          examDeadlineMsRef.current = saved.deadlineMs;
          setTimeLeftSec(stillValidDeadline);
          setActiveQuizId(initialQuizId);
          setScreen('quiz');
          return;
        }
        clearPersistedQuizSession(initialQuizId);
      }
      startQuiz(initialQuizId, undefined, false);
    } else if (initialQuizId === undefined) {
      stopAudio();
      resetSession();
      setActiveQuizId(null);
      setScreen('list');
    }
  }, [initialQuizId, startQuiz, resetSession, stopAudio]);

  useEffect(() => {
    if (screen === 'list' && initialQuizId === undefined && resolvedInitialBook !== undefined) {
      setSelectedBook(resolvedInitialBook);
      setFilter('all');
    }
  }, [resolvedInitialBook, initialQuizId, screen]);

  // Clear pending inline confirmations & audio error when navigating to another question.
  useEffect(() => {
    setConfirmSubmit(false);
    setConfirmAbandon(false);
    setAudioError(null);
  }, [questionIndex]);

  useEffect(() => {
    if (screen === 'list') return;
    scrollToTop();
    if (screen === 'quiz') {
      const frame = window.requestAnimationFrame(() => {
        questionHeadingRef.current?.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [questionIndex, screen]);

  // Persist in-progress quiz session to sessionStorage for safe reload recovery.
  useEffect(() => {
    if (screen !== 'quiz' || !activeQuizId) return;
    savePersistedQuizSession({
      quizId: activeQuizId,
      variant: activeVariant,
      sessionMode,
      questionIndex,
      answers,
      checkedIds,
      scramblePicks,
      audioPlays,
      startedAtMs: startedAtRef.current,
      deadlineMs: examDeadlineMsRef.current,
    });
  }, [screen, activeQuizId, activeVariant, sessionMode, questionIndex, answers, checkedIds, scramblePicks, audioPlays]);

  const activeQuiz = useMemo(
    () => findQuizVariant(activeQuizId ?? undefined, activeVariant),
    [activeQuizId, activeVariant]
  );
  const examMode = Boolean(
    activeQuiz && sessionMode === 'exam' && activeQuiz.timeLimitSec
  );
  const itemStats = useMemo(() => computeItemStats(attempts), [attempts]);
  const question = activeQuiz?.questions[questionIndex];
  const totalQuestions = activeQuiz?.questions.length ?? 0;
  const isChecked = question ? !examMode && Boolean(checkedIds[question.id]) : false;
  const activePinyinMode: PinyinInputMode = question ? pinyinModes[question.id] ?? 'type' : 'type';
  const activeQuestionAllowAudio = question ? getExamPolicy(question, examMode).allowAudio : false;
  const isStrokeRecallAutoplayEligible = isQuizStrokeRecallEligible({
    screen,
    sessionMode,
    examMode,
    question,
    pinyinMode: activePinyinMode,
    isChecked,
    allowAudio: activeQuestionAllowAudio,
  });
  const currentAnswer = question ? answers[question.id] ?? '' : '';
  const picks = question ? scramblePicks[question.id] ?? [] : [];
  const isLastQuestion = totalQuestions > 0 && questionIndex >= totalQuestions - 1;
  const focusedStudy = screen === 'quiz' && Boolean(question) && (examMode || manualFocus);

  useEffect(() => {
    onFocusModeChange?.(focusedStudy);
    return () => onFocusModeChange?.(false);
  }, [focusedStudy, onFocusModeChange]);

  // Exam mode absolute-deadline countdown (immune to background tab throttling).
  const timerActive = screen === 'quiz' && examMode && examDeadlineMsRef.current !== null;
  useEffect(() => {
    if (!timerActive) return;
    const syncRemaining = () => {
      if (examDeadlineMsRef.current === null) return;
      setTimeLeftSec(getRemainingSeconds(examDeadlineMsRef.current));
    };
    syncRemaining();
    const id = window.setInterval(syncRemaining, 1000);
    document.addEventListener('visibilitychange', syncRemaining);
    window.addEventListener('focus', syncRemaining);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', syncRemaining);
      window.removeEventListener('focus', syncRemaining);
    };
  }, [timerActive]);

  const isCorrect = useMemo(() => {
    if (!question || !isChecked) return false;
    return computeQuizResult([question], answers).correct === 1;
  }, [question, isChecked, answers]);

  const checkedOutcomes = useMemo(() => {
    if (!activeQuiz) return {} as Record<string, boolean>;
    return computeQuizResult(activeQuiz.questions, answers).questionResults;
  }, [activeQuiz, answers]);

  const matchingRightOrder = useMemo(() => {
    if (!question || question.kind !== 'matching') return [] as string[];
    const rights = (question.pairs ?? []).map((p) => p.right);
    return shuffleSeeded(rights, hashString(`${question.id}#${activeVariant}`));
  }, [question, activeVariant]);

  const zaojuEvaluation = useMemo(() => {
    if (!question || question.kind !== 'zaoju') return null;
    return evaluateZaojuQuizAnswer(
      currentAnswer,
      question.zaojuTargetWord ?? '',
      question.zaojuMinChars ?? 6
    );
  }, [question, currentAnswer]);

  const hskBreakdown = useMemo(() => {
    if (!activeQuiz || !isHskMockQuiz(activeQuiz)) return null;
    return computeHskScoreBreakdown(activeQuiz.questions, answers);
  }, [activeQuiz, answers]);

  const canCheck = useMemo(() => {
    if (!question || isChecked || examMode) return false;
    return isQuestionAnswered(question, answers[question.id], picks);
  }, [question, isChecked, examMode, picks, answers]);

  const stats = useMemo(() => {
    const totalAttempts = attempts.length;
    const avg = totalAttempts
      ? Math.round(attempts.reduce((sum, a) => sum + a.scorePct, 0) / totalAttempts)
      : 0;
    const practiced = new Set(attempts.map((a) => a.quizId)).size;
    const bestByQuiz = new Map<string, number>();
    const countByQuiz = new Map<string, number>();
    for (const a of attempts) {
      bestByQuiz.set(a.quizId, Math.max(bestByQuiz.get(a.quizId) ?? 0, a.scorePct));
      countByQuiz.set(a.quizId, (countByQuiz.get(a.quizId) ?? 0) + 1);
    }
    return { totalAttempts, avg, practiced, bestByQuiz, countByQuiz };
  }, [attempts]);

  const examAnsweredCount = useMemo(() => {
    if (!activeQuiz) return 0;
    return activeQuiz.questions.filter((q) =>
      isQuestionAnswered(q, answers[q.id], scramblePicks[q.id])
    ).length;
  }, [activeQuiz, answers, scramblePicks]);

  const missedQuestions = useMemo(() => {
    if (!activeQuiz || !result) return [];
    const wrong = new Set(result.wrongQuestionIds);
    return activeQuiz.questions.filter((q) => wrong.has(q.id));
  }, [activeQuiz, result]);

  const missedLexemeIds = useMemo(
    () =>
      Array.from(
        new Set(missedQuestions.map((q) => q.lexemeId).filter(Boolean) as string[])
      ),
    [missedQuestions]
  );

  const activeQuizAttempts = useMemo(
    () => (activeQuiz ? attempts.filter((a) => a.quizId === activeQuiz.id) : []),
    [attempts, activeQuiz]
  );

  // ---------------------------------------------------------------- handlers
  const runQuestionAudio = useCallback(
    async (opts?: {
      automatic?: boolean;
      onAutoplayBlocked?: (code: 'not-allowed' | 'timeout') => void;
    }) => {
      if (!question?.audioText) return;
      const policy = getExamPolicy(question, examMode);
      if (!policy.allowAudio) return;
      const automatic = Boolean(opts?.automatic);
      // Defense-in-depth (F-05): never auto-play audio in timed Exam Mode.
      if (automatic && examMode) return;
      const limit = examMode ? question.maxAudioPlays : undefined;
      const used = audioPlays[question.id] ?? 0;
      if (limit !== undefined && used >= limit) return;
      if (!automatic) {
        cancelQuizAutoplayRef.current();
      }
      const runId = audioRunRef.current + 1;
      audioRunRef.current = runId;
      setAudioError(null);
      setSpeaking(true);
      let charged = false;
      try {
        const audioLexeme = question.lexemeId ? LEXEME_MAP.get(question.lexemeId) : undefined;
        await playMandarinAudio({
          text: question.audioText,
          voice: settings.voiceGender,
          rate: 0.95,
          ...getWordAudioMetadata(question.audioText, audioLexeme),
          preferNeural: true,
          silentOnAutoplayBlock: automatic,
          onAutoplayBlocked: automatic ? opts?.onAutoplayBlocked : undefined,
          onStart: () => {
            // Charge play count ONLY after playback genuinely begins (F-10).
            if (limit !== undefined && !charged && audioRunRef.current === runId) {
              charged = true;
              setAudioPlays((prev) => ({ ...prev, [question.id]: (prev[question.id] ?? 0) + 1 }));
            }
          },
          onError: (_code, message) => {
            if (audioRunRef.current === runId && !automatic) {
              setAudioError(message || 'Audio playback failed. Tap Retry to try again.');
            }
          },
        });
      } finally {
        if (audioRunRef.current === runId) setSpeaking(false);
      }
    },
    [question, examMode, audioPlays, settings.voiceGender]
  );

  const quizRecallOccurrenceKey =
    isStrokeRecallAutoplayEligible && activeQuizId && question
      ? `${activeQuizId}::${activeVariant}::${sessionOccurrence}::${question.id}::${activePinyinMode}`
      : null;

  const {
    notifyManualPlayback: notifyQuizManualPlayback,
    cancelPendingAutoplay: cancelQuizAutoplay,
  } = useRecallAutoplay({
    enabled: isStrokeRecallAutoplayEligible,
    occurrenceKey: quizRecallOccurrenceKey,
    play: (onBlocked) => {
      void runQuestionAudio({ automatic: true, onAutoplayBlocked: onBlocked });
    },
  });
  cancelQuizAutoplayRef.current = cancelQuizAutoplay;

  const handlePlayAudio = () => {
    notifyQuizManualPlayback();
    return runQuestionAudio({ automatic: false });
  };

  const handleCheck = () => {
    if (!question || isChecked || examMode || !canCheck) return;
    setCheckedIds((prev) => ({ ...prev, [question.id]: true }));
    stopAudio();
  };

  const handleReveal = () => {
    if (!question || isChecked || examMode) return;
    setCheckedIds((prev) => ({ ...prev, [question.id]: true }));
    stopAudio();
  };

  const handleSelectOption = (opt: string) => {
    if (!question || isChecked) return;
    setAnswers((prev) => ({ ...prev, [question.id]: opt }));
  };

  const handlePickChunk = (idx: number) => {
    if (!question || question.kind !== 'scramble' || isChecked) return;
    const chunks = question.chunks ?? [];
    const existing = scramblePicks[question.id] ?? [];
    if (existing.includes(idx)) return;
    const next = [...existing, idx];
    setScramblePicks((prev) => ({ ...prev, [question.id]: next }));
    setAnswers((prev) => ({
      ...prev,
      [question.id]: next.map((i) => chunks[i]).join(''),
    }));
  };

  const handleUnpickChunk = (idx: number) => {
    if (!question || question.kind !== 'scramble' || isChecked) return;
    const chunks = question.chunks ?? [];
    const existing = scramblePicks[question.id] ?? [];
    const next = existing.filter((i) => i !== idx);
    setScramblePicks((prev) => ({ ...prev, [question.id]: next }));
    setAnswers((prev) => ({
      ...prev,
      [question.id]: next.map((i) => chunks[i]).join(''),
    }));
  };

  const handleResetScramble = () => {
    if (!question || isChecked) return;
    setScramblePicks((prev) => ({ ...prev, [question.id]: [] }));
    setAnswers((prev) => ({ ...prev, [question.id]: '' }));
  };

  const writeMatching = (q: QuizQuestion, next: Record<string, string>) => {
    setAnswers((prev) => ({
      ...prev,
      [q.id]: Object.keys(next).length > 0 ? serializeMatchingAnswer(next) : '',
    }));
  };

  const handleMatchingLeft = (pairId: string) => {
    if (!question || question.kind !== 'matching' || isChecked) return;
    const map = parseMatchingAnswer(answers[question.id] ?? '');
    if (map[pairId] !== undefined) {
      const next = { ...map };
      delete next[pairId];
      writeMatching(question, next);
      setMatchingSelected((prev) => ({ ...prev, [question.id]: null }));
    } else {
      setMatchingSelected((prev) => ({
        ...prev,
        [question.id]: prev[question.id] === pairId ? null : pairId,
      }));
    }
  };

  const handleMatchingRight = (right: string) => {
    if (!question || question.kind !== 'matching' || isChecked) return;
    const map = parseMatchingAnswer(answers[question.id] ?? '');
    const ownerEntry = Object.entries(map).find(([, v]) => v === right);
    const selected = matchingSelected[question.id] ?? null;
    if (selected) {
      const next = { ...map };
      if (ownerEntry) delete next[ownerEntry[0]];
      next[selected] = right;
      writeMatching(question, next);
      setMatchingSelected((prev) => ({ ...prev, [question.id]: null }));
    } else if (ownerEntry) {
      const next = { ...map };
      delete next[ownerEntry[0]];
      writeMatching(question, next);
    }
  };

  const handleResetMatching = () => {
    if (!question || isChecked) return;
    setAnswers((prev) => ({ ...prev, [question.id]: '' }));
    setMatchingSelected((prev) => ({ ...prev, [question.id]: null }));
  };

  const handlePinyinModeChange = (mode: PinyinInputMode) => {
    if (!question || isChecked) return;
    if (mode !== 'write') {
      cancelQuizAutoplayRef.current();
    }
    // Preserve existing answers when toggling between Type and Write input modes (F-09).
    setPinyinModes((prev) => ({ ...prev, [question.id]: mode }));
  };

  const handleStrokeComplete = (q: QuizQuestion, sum: StrokeQuizSummary) => {
    setStrokeSummaries((prev) => ({ ...prev, [q.id]: sum }));
    setAnswers((prev) => ({ ...prev, [q.id]: sum.clean ? q.answer : '__stroke_failed__' }));
  };

  const goToQuestion = (index: number) => {
    if (!activeQuiz) return;
    stopAudio();
    setQuestionIndex(Math.max(0, Math.min(activeQuiz.questions.length - 1, index)));
  };

  const finishQuiz = useCallback(async () => {
    if (!activeQuiz || submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    stopAudio();
    const finalAnswers = answersRef.current;
    const durationSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
    const res = computeQuizResult(activeQuiz.questions, finalAnswers);
    const takenAt = new Date().toISOString();
    const bySkill: Record<string, { correct: number; total: number }> = {};
    for (const stat of res.bySkill) {
      bySkill[stat.skill] = { correct: stat.correct, total: stat.total };
    }
    setResult(res);
    setResultMeta({ durationSec, takenAt });
    setReviewScope('missed');
    setSaveError(null);
    setFsrsBridgeResult(null);
    setAddedFsrsIds(new Set());
    try {
      const questionResults: Record<string, { correct: boolean }> = {};
      for (const [qid, ok] of Object.entries(res.questionResults)) {
        questionResults[qid] = { correct: ok };
      }
      await saveQuizAttempt({
        quizId: activeQuiz.id,
        quizTitle: activeQuiz.title,
        correct: res.correct,
        total: res.total,
        scorePct: res.scorePct,
        durationSec,
        takenAt,
        wrongQuestionIds: res.wrongQuestionIds,
        bySkill,
        questionResults,
        variant: activeVariant,
      });
      await logStudyActivity(
        `quiz-${activeQuiz.id}`,
        'language',
        durationSec,
        quizRatingForScore(res.scorePct)
      );
      if (settings.fsrsQuizBridge && !examMode) {
        const bridge = await applyQuizOutcomesToFsrs(
          activeQuiz.questions.map((q) => ({
            lexemeId: q.lexemeId,
            correct: Boolean(res.questionResults[q.id]),
          })),
          settings.desiredRetention
        );
        setFsrsBridgeResult(bridge.updated);
        setAddedFsrsIds(
          new Set(
            activeQuiz.questions
              .filter((q) => !res.questionResults[q.id] && q.lexemeId)
              .map((q) => q.lexemeId!)
          )
        );
      }
      await refreshAttempts();
      onRefreshData();
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? `Results shown, but saving to IndexedDB failed: ${err.message}`
          : 'Results shown, but saving the attempt failed.'
      );
    } finally {
      clearPersistedQuizSession(activeQuiz.id);
      examDeadlineMsRef.current = null;
      submittingRef.current = false;
      setSaving(false);
      setScreen('results');
      scrollToTop();
    }
  }, [activeQuiz, activeVariant, examMode, settings, refreshAttempts, onRefreshData, stopAudio]);

  finishRef.current = () => {
    void finishQuiz();
  };

  // Auto-submit when the exam countdown hits 00:00.
  useEffect(() => {
    if (screen === 'quiz' && examMode && timeLeftSec === 0) {
      finishRef.current();
    }
  }, [screen, examMode, timeLeftSec]);

  const handleAdvance = async () => {
    if (!activeQuiz || !question || saving) return;
    if (examMode) {
      await finishQuiz();
      return;
    }
    if (!isChecked) {
      handleCheck();
      return;
    }
    stopAudio();
    if (!isLastQuestion) {
      setQuestionIndex((i) => i + 1);
      return;
    }
    await finishQuiz();
  };

  const requestExamSubmit = () => {
    if (saving) return;
    const unanswered = totalQuestions - examAnsweredCount;
    if (unanswered > 0 && !confirmSubmit) {
      setConfirmSubmit(true);
      return;
    }
    setConfirmSubmit(false);
    void finishQuiz();
  };

  const handleBackToList = (force = false) => {
    const hasProgress = screen === 'quiz' && examAnsweredCount > 0;
    if (hasProgress && !force && !confirmAbandon) {
      setConfirmAbandon(true);
      return;
    }
    if (activeQuizId && screen === 'quiz') {
      clearPersistedQuizSession(activeQuizId);
    }
    stopAudio();
    resetSession();
    setActiveQuizId(null);
    lastHydratedRouteRef.current = null;
    setScreen('list');
    onQuizChange?.(undefined);
    scrollToTop();
  };

  const handleAddMissedToFsrs = async () => {
    if (missedLexemeIds.length === 0) return;
    const added = new Set<string>(addedFsrsIds);
    let enrolledCount = 0;
    for (const lexemeId of missedLexemeIds) {
      const res = await enrollLexemeIfMissing(lexemeId, { requestReview: true });
      if (res.lexemeId) {
        added.add(res.lexemeId);
        enrolledCount += 1;
      }
    }
    setFsrsAdded(enrolledCount);
    setAddedFsrsIds(added);
    onRefreshData();
  };

  const handleAddSingleMissedToFsrs = async (lexemeId: string) => {
    if (addedFsrsIds.has(lexemeId)) return;
    const res = await enrollLexemeIfMissing(lexemeId, { requestReview: true });
    if (!res.lexemeId) return;
    setAddedFsrsIds((prev) => {
      const next = new Set(prev);
      next.add(lexemeId);
      next.add(res.lexemeId!);
      return next;
    });
    onRefreshData();
  };

  const handleFlagQuestion = async (q: QuizQuestion) => {
    if (!activeQuiz) return;
    const already = flags.some((f) => f.quizId === activeQuiz.id && f.questionId === q.id);
    if (already) return;
    await saveItemFlag({
      quizId: activeQuiz.id,
      questionId: q.id,
      quizTitle: activeQuiz.title,
      prompt: `[v${activeVariant + 1}] ${q.promptZh ? `${q.promptZh}: ${q.prompt}` : q.prompt}`,
      createdAt: new Date().toISOString(),
    });
    setFlags(await listItemFlags());
    onRefreshData();
  };

  // ------------------------------------------------------- Assessment Hub
  if (screen === 'list' || !activeQuiz) {
    const isBook5 = selectedBook === 5;
    const bookAllQuizzes = isBook5
      ? [...HSK_MOCK_EXAMS, ...LESSON_QUIZZES, ...REVIEW_QUIZZES]
      : ALL_BOOKS1TO4_QUIZZES.filter((q) => q.bookNumber === selectedBook);
    const bookQuizIdSet = new Set(bookAllQuizzes.map((q) => q.id));
    const practicedInBook = Array.from(bookQuizIdSet).filter((id) =>
      stats.countByQuiz.has(id)
    ).length;

    const bookMasteryQuizzes = isBook5
      ? HSK_MOCK_EXAMS
      : BOOKS1TO4_BOOK_TESTS.filter((q) => q.bookNumber === selectedBook);
    const bookLessonQuizzes = isBook5
      ? LESSON_QUIZZES
      : BOOKS1TO4_LESSON_QUIZZES.filter((q) => q.bookNumber === selectedBook);
    const bookReviewQuizzes = isBook5
      ? REVIEW_QUIZZES
      : BOOKS1TO4_UNIT_REVIEWS.filter((q) => q.bookNumber === selectedBook);

    const hskQuizzes = filter === 'lesson' || filter === 'review' ? [] : bookMasteryQuizzes;
    const lessonQuizzes = filter === 'review' || filter === 'hsk' ? [] : bookLessonQuizzes;
    const reviewQuizzes = filter === 'lesson' || filter === 'hsk' ? [] : bookReviewQuizzes;
    const recentAttempts = attempts.slice(0, 8);
    const calibratedItems = Object.values(itemStats)
      .filter((s) => s.attempts > 0)
      .sort((a, b) => a.pValue - b.pValue)
      .slice(0, 6);

    const selectedBookMeta = getBookVolumeMeta(selectedBook);
    const bookAttempts = attempts.filter((a) => bookQuizIdSet.has(a.quizId));
    const bookAvg =
      bookAttempts.length > 0
        ? Math.round(bookAttempts.reduce((sum, a) => sum + a.scorePct, 0) / bookAttempts.length)
        : null;
    const nextUnpracticedQuiz =
      bookLessonQuizzes.find((q) => !stats.countByQuiz.has(q.id)) ??
      bookReviewQuizzes.find((q) => !stats.countByQuiz.has(q.id)) ??
      bookMasteryQuizzes[0];
    const nextQuizLabel = (() => {
      if (!nextUnpracticedQuiz) return 'Start practice';
      if (nextUnpracticedQuiz.kind === 'lesson') {
        const m = /lesson-(\d+)$/.exec(nextUnpracticedQuiz.id);
        const lessonLabel = m ? `Lesson ${m[1]}` : nextUnpracticedQuiz.title;
        return practicedInBook > 0 ? `Continue with ${lessonLabel}` : `Start ${lessonLabel}`;
      }
      if (nextUnpracticedQuiz.kind === 'hsk-mock') {
        return isBook5 ? 'Start HSK Capstone' : `Start Book ${selectedBook} Mastery Test`;
      }
      return `Start ${nextUnpracticedQuiz.title}`;
    })();

    const progressByBook: Partial<Record<ZhongwenBookNumber, BookShelfProgress>> = {};
    for (const vol of ZHONGWEN_BOOK_VOLUMES) {
      const volQuizzes =
        vol.book === 5
          ? [...HSK_MOCK_EXAMS, ...LESSON_QUIZZES, ...REVIEW_QUIZZES]
          : ALL_BOOKS1TO4_QUIZZES.filter((q) => q.bookNumber === vol.book);
      const done = volQuizzes.filter((q) => stats.countByQuiz.has(q.id)).length;
      progressByBook[vol.book] = {
        completed: done,
        total: volQuizzes.length,
        metricLabel: `${done}/${volQuizzes.length} done`,
        footnote: vol.book === 5 ? 'Full + HSK' : '12L · 4R · 1T',
      };
    }

    const filterOptions: Array<{ id: QuizFilter; label: string }> = [
      { id: 'all', label: `All (${formatCount(bookAllQuizzes.length)})` },
      { id: 'lesson', label: `Lessons (${formatCount(bookLessonQuizzes.length)})` },
      { id: 'review', label: `Reviews (${formatCount(bookReviewQuizzes.length)})` },
      {
        id: 'hsk',
        label: isBook5
          ? `HSK practice (${formatCount(bookMasteryQuizzes.length)})`
          : `Mastery (${formatCount(bookMasteryQuizzes.length)})`,
      },
    ];

    const renderFlatQuizRow = (quiz: Quiz, indexLabel: string) => {
      const best = stats.bestByQuiz.get(quiz.id);
      const count = stats.countByQuiz.get(quiz.id) ?? 0;
      const tone = best !== undefined ? scoreTone(best) : null;
      const isLesson = quiz.kind === 'lesson';
      const isBook5Row = !quiz.bookNumber || quiz.bookNumber === 5;
      const isFinal = quiz.id === 'final-review' || quiz.id.endsWith('-final-test');

      return (
        <div
          key={quiz.id}
          className="py-3 px-2 -mx-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-[10px] hover:bg-[var(--surface-muted)] transition-colors duration-[var(--dur-fast)]"
        >
          <button
            type="button"
            onClick={() => startQuiz(quiz.id)}
            className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1 text-left cursor-pointer min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] rounded-[8px]"
          >
            <span
              className={`font-mono text-xs font-semibold tabular-nums shrink-0 w-8 pt-0.5 sm:pt-0 ${
                isFinal ? 'text-[var(--seal-text)]' : 'text-[var(--ink-muted)]'
              }`}
            >
              {indexLabel}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm sm:text-[0.9375rem] font-semibold text-[var(--ink)] leading-snug">
                {quiz.title}
              </div>
              <div className="text-xs text-[var(--ink-muted)] mt-0.5 leading-snug">
                {formatCount(quiz.questions.length)} questions
                {count > 0 ? ` · ${formatCount(count)} attempt${count === 1 ? '' : 's'}` : ''}
                {quiz.subtitle ? ` · ${quiz.subtitle}` : ''}
              </div>
            </div>
          </button>

          <div className="flex items-center justify-between sm:justify-end gap-2 pl-11 sm:pl-0 shrink-0">
            {isBook5Row && isLesson && onOpenReader && quiz.lessonId && (
              <button
                type="button"
                onClick={() => onOpenReader(quiz.lessonId!)}
                aria-label={`Open Reader for ${quiz.title}`}
                className="min-h-[44px] px-2.5 rounded-[10px] text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] inline-flex items-center gap-1 cursor-pointer transition-colors duration-[var(--dur-fast)]"
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reader</span>
              </button>
            )}
            {!isBook5Row && isLesson && onOpenLesson && quiz.lessonId && (
              <button
                type="button"
                onClick={() => {
                  const parsed = parseCanonicalLessonId(
                    quiz.lessonId!,
                    getBookIdFromNumber(quiz.bookNumber ?? selectedBook)
                  );
                  onOpenLesson(parsed.bookId, parsed.lessonNumber);
                }}
                aria-label={`Open Lesson for ${quiz.title}`}
                className="min-h-[44px] px-2.5 rounded-[10px] text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] inline-flex items-center gap-1 cursor-pointer transition-colors duration-[var(--dur-fast)]"
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Lesson</span>
              </button>
            )}
            {isBook5Row && !isLesson && onOpenReview && quiz.reviewId && (
              <button
                type="button"
                onClick={() => onOpenReview(quiz.reviewId as UnitReviewData['id'])}
                aria-label={`Open review drills for ${quiz.title}`}
                className="min-h-[44px] px-2.5 rounded-[10px] text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] inline-flex items-center gap-1 cursor-pointer transition-colors duration-[var(--dur-fast)]"
              >
                <PenTool className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Drills</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => startQuiz(quiz.id)}
              className="min-h-[44px] px-3 rounded-[10px] inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer hover:bg-[var(--surface-muted)] transition-colors duration-[var(--dur-fast)]"
              style={{ color: tone ? tone.color : 'var(--accent-text)' }}
            >
              <span className="font-mono tabular-nums whitespace-nowrap">
                {best !== undefined ? `Best ${best}%` : 'Start'}
              </span>
              <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>
      );
    };

    const renderTimedRow = (quiz: Quiz) => {
      const best = stats.bestByQuiz.get(quiz.id);
      const count = stats.countByQuiz.get(quiz.id) ?? 0;
      const tone = best !== undefined ? scoreTone(best) : null;
      const isHskMock = isHskMockQuiz(quiz);
      const isCapstone = quiz.id === 'hsk-book5-full';
      const mins = Math.round((quiz.timeLimitSec ?? 0) / 60);
      const sectionCounts: Record<HskSection, number> = { listening: 0, reading: 0, writing: 0 };
      for (const q of quiz.questions) {
        if (q.hskSection) sectionCounts[q.hskSection] += 1;
      }

      return (
        <article
          key={quiz.id}
          className={`rounded-[14px] border bg-[var(--surface)] p-4 sm:p-5 flex flex-col gap-3.5 ${
            isCapstone || !isHskMock
              ? 'border-[var(--seal)]'
              : 'border-[var(--border)]'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[var(--seal-text)]">
                  {isHskMock
                    ? isCapstone
                      ? 'HSK Capstone · 综合模拟'
                      : `HSK Mock · Unit ${quiz.unitNumber}`
                    : `Book ${quiz.bookNumber} Mastery Test · 总练习`}
                </span>
                {isHskMock && quiz.hskLevelLabel && (
                  <span className="text-xs text-[var(--ink-muted)]">· {quiz.hskLevelLabel}</span>
                )}
              </div>
              <h3 className="text-base font-semibold text-[var(--ink)] leading-snug">
                {quiz.title}
              </h3>
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">{quiz.subtitle}</p>
            </div>
            <div className="flex sm:flex-col items-center sm:items-end gap-x-3 gap-y-0.5 shrink-0 font-mono text-xs tabular-nums">
              {best !== undefined && tone ? (
                <span className="inline-flex items-center gap-1 font-semibold" style={{ color: tone.color }}>
                  <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                  Best {best}%
                </span>
              ) : (
                <span className="text-[var(--ink-muted)] font-sans">Not attempted</span>
              )}
              <span className="text-[var(--ink-muted)]">
                {formatCount(mins)} min · {formatCount(quiz.questions.length)} Qs
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[var(--divider)]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ink-muted)] tabular-nums">
              <span>听力 {formatCount(sectionCounts.listening)}</span>
              <span>阅读 {formatCount(sectionCounts.reading)}</span>
              <span>书写 {formatCount(sectionCounts.writing)}</span>
              {isHskMock ? (
                <span className="inline-flex items-center gap-1 text-[var(--ink-secondary-text)] font-medium">
                  <Award className="w-3.5 h-3.5" aria-hidden="true" />
                  300-pt scale · ≥180 threshold
                </span>
              ) : (
                <span className="text-[var(--ink-secondary-text)] font-medium">
                  Percentage &amp; skill score
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<BookOpen className="w-3.5 h-3.5" />}
                onClick={() => startQuiz(quiz.id, undefined, true, 'study')}
              >
                Study Mode
              </Button>
              <Button
                variant="primary"
                size="sm"
                leadingIcon={<Timer className="w-3.5 h-3.5" />}
                onClick={() => startQuiz(quiz.id, undefined, true, 'exam')}
              >
                {isHskMock
                  ? count > 0
                    ? 'Retake Exam'
                    : 'Start Exam'
                  : count > 0
                    ? 'Retake Test'
                    : 'Start Test'}
              </Button>
            </div>
          </div>

          <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
            {isHskMock
              ? `Timed Exam Mode: ${mins}-minute countdown, 2 audio plays per listening item, no instant feedback, and a 300-point formative Listening / Reading / Writing report. Study Mode includes hints and explanations.`
              : `Timed Test Mode: ${mins}-minute countdown, 2 audio plays per listening item, no instant feedback, and percentage scoring by skill. Study Mode includes hints and explanations.`}
          </p>
        </article>
      );
    };

    return (
      <div className="max-w-[960px] mx-auto space-y-6">
        <PageHeader
          eyebrow="测验中心 · Assessments"
          title="Assessments"
          description={`${formatCount(TOTAL_QUIZ_COUNT)} scored quizzes & timed assessments across Books 1–5. Retakes rotate across ${QUIZ_VARIANT_COUNT} question and distractor variants.`}
        />

        <BookSeriesShelf
          variant="tabs"
          selectedBook={selectedBook}
          progressByBook={progressByBook}
          onSelectBook={(b) => {
            setSelectedBook(b);
            setFilter('all');
            onBookChange?.(b);
          }}
          ariaLabel="Choose Zhongwen textbook"
        />

        {/* Active Volume Header Band */}
        <section className="relative pl-5 py-4 border-b border-[var(--divider)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <span
            aria-hidden="true"
            className="absolute inset-y-2 left-0 w-1 rounded-full"
            style={{ backgroundColor: `var(${selectedBookMeta.accentVar})` }}
          />
          <div className="min-w-0 space-y-1">
            <h2 className="font-songti text-xl font-bold text-[var(--ink)] leading-snug">
              <span lang="zh-Hans">{selectedBookMeta.titleZh}</span> · {selectedBookMeta.titleEn}
            </h2>
            <p className="text-sm text-[var(--ink-muted)]">
              {nextUnpracticedQuiz
                ? nextQuizLabel
                : selectedBookMeta.quizSummary}
              {' · '}
              <span className="font-mono tabular-nums">
                {formatCount(practicedInBook)}/{formatCount(bookAllQuizzes.length)} practiced
              </span>
              {bookAvg !== null && (
                <span className="font-mono tabular-nums"> · avg {bookAvg}%</span>
              )}
              {bookAttempts.length > 0 && (
                <span className="font-mono tabular-nums">
                  {' '}
                  · {formatCount(bookAttempts.length)} attempt{bookAttempts.length === 1 ? '' : 's'}
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {nextUnpracticedQuiz && (
              <Button
                variant="primary"
                size="md"
                trailingIcon={<ArrowRight className="w-4 h-4" />}
                onClick={() => startQuiz(nextUnpracticedQuiz.id)}
              >
                {practicedInBook > 0 ? 'Continue' : 'Start practice'}
              </Button>
            )}
            <Button
              variant="secondary"
              size="md"
              leadingIcon={<Timer className="w-4 h-4" />}
              onClick={() => startQuiz(selectedBookMeta.masteryQuizId, undefined, true, 'exam')}
            >
              {isBook5 ? 'HSK Capstone' : 'Mastery Test'}
            </Button>
          </div>
        </section>

        {/* Category Filter Tabs */}
        <SegmentedControl<QuizFilter>
          ariaLabel="Filter assessments"
          mode="underline"
          semantics="radiogroup"
          value={filter}
          onChange={setFilter}
          options={filterOptions}
        />

        {/* Lesson Quizzes grouped by unit */}
        {lessonQuizzes.length > 0 && (
          <section className="space-y-5">
            <SectionHeader
              title={isBook5 ? 'Lesson Quizzes' : `Book ${selectedBook} Lesson Quizzes`}
              count={lessonQuizzes.length}
              description={
                isBook5
                  ? '22 questions per lesson across Listening, Reading, and Writing.'
                  : '10 questions per lesson across Listening, Reading, and Writing.'
              }
            />
            {isBook5
              ? BOOK5_UNITS.map((unit) => {
                  const unitQuizzes = lessonQuizzes.filter((q) => q.unitNumber === unit.number);
                  if (unitQuizzes.length === 0) return null;
                  const unitDone = unitQuizzes.filter((q) => stats.countByQuiz.has(q.id)).length;
                  return (
                    <div key={unit.id} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-[var(--divider)]">
                        <h3 className="text-sm font-semibold text-[var(--ink)]">
                          <span lang="zh-Hans" className="text-[var(--seal-text)]">
                            {unit.titleZh}
                          </span>
                          <span className="text-[var(--ink-muted)] font-normal ml-2">
                            {unit.title}: {unit.subtitle}
                          </span>
                        </h3>
                        <span className="font-mono text-xs text-[var(--ink-muted)] tabular-nums shrink-0">
                          {unitDone}/{unitQuizzes.length}
                        </span>
                      </div>
                      <div className="divide-y divide-[var(--divider)]">
                        {unitQuizzes.map((quiz) => {
                          const match = /lesson-(\d+)$/.exec(quiz.id);
                          const num = match ? match[1].padStart(2, '0') : '··';
                          return renderFlatQuizRow(quiz, num);
                        })}
                      </div>
                    </div>
                  );
                })
              : ([1, 2, 3, 4] as const).map((unitNum) => {
                  const unitQuizzes = lessonQuizzes.filter((q) => q.unitNumber === unitNum);
                  if (unitQuizzes.length === 0) return null;
                  const startL = (unitNum - 1) * 3 + 1;
                  const endL = unitNum * 3;
                  const unitDone = unitQuizzes.filter((q) => stats.countByQuiz.has(q.id)).length;
                  return (
                    <div key={`b${selectedBook}-u${unitNum}`} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-[var(--divider)]">
                        <h3 className="text-sm font-semibold text-[var(--ink)]">
                          <span
                            lang="zh-Hans"
                            style={{ color: `var(--book-${selectedBook}-text)` }}
                          >
                            第{['一', '二', '三', '四'][unitNum - 1]}单元
                          </span>
                          <span className="text-[var(--ink-muted)] font-normal ml-2">
                            Unit {unitNum} · Lessons {startL}–{endL}
                          </span>
                        </h3>
                        <span className="font-mono text-xs text-[var(--ink-muted)] tabular-nums shrink-0">
                          {unitDone}/{unitQuizzes.length}
                        </span>
                      </div>
                      <div className="divide-y divide-[var(--divider)]">
                        {unitQuizzes.map((quiz) => {
                          const match = /lesson-(\d+)$/.exec(quiz.id);
                          const num = match ? match[1].padStart(2, '0') : '··';
                          return renderFlatQuizRow(quiz, num);
                        })}
                      </div>
                    </div>
                  );
                })}
          </section>
        )}

        {/* Review Quizzes */}
        {reviewQuizzes.length > 0 && (
          <section className="space-y-2">
            <SectionHeader
              title="Unit & Final Reviews"
              count={reviewQuizzes.length}
              description="Comprehensive scored reviews covering dictation, radicals, matching, scrambles, and writing."
            />
            <div className="divide-y divide-[var(--divider)] border-t border-b border-[var(--divider)]">
              {reviewQuizzes.map((quiz, idx) => {
                const isFinal = quiz.id === 'final-review' || quiz.id.endsWith('-final-test');
                const label = isFinal ? '总' : `R${quiz.unitNumber ?? idx + 1}`;
                return renderFlatQuizRow(quiz, label);
              })}
            </div>
          </section>
        )}

        {/* Timed Assessments (HSK Mocks on Book 5 / Mastery Tests on Books 1-4) */}
        {hskQuizzes.length > 0 && (
          <section className="space-y-3">
            <SectionHeader
              title={isBook5 ? 'Timed HSK Practice Exams' : `Book ${selectedBook} Mastery Test`}
              count={hskQuizzes.length}
              description={
                isBook5
                  ? 'Formative timed mock exams scored on the 300-point HSK scale (≥180 practice threshold). Exam Mode enforces 2 audio plays per listening item with no hints or instant feedback.'
                  : `20-question timed comprehensive test drawn from 《中文》 Book ${selectedBook} 总练习, scored by percentage and skill.`
              }
            />
            <div className="space-y-3">{hskQuizzes.map(renderTimedRow)}</div>
          </section>
        )}

        {/* Secondary Disclosures: History & Item Calibration */}
        <section className="pt-2 border-t border-[var(--divider)]">
          <DisclosureRow
            title={
              <span className="inline-flex items-center gap-2">
                <Clock className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
                <span>Recent attempts</span>
              </span>
            }
            badge={
              <span className="font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                {formatCount(attempts.length)} saved
              </span>
            }
            defaultOpen={attempts.length > 0 && attempts.length <= 3}
          >
            {recentAttempts.length === 0 ? (
              <EmptyState
                chineseMark="练"
                title="No attempts yet"
                description="Results are saved locally in IndexedDB and included in JSON backups."
              />
            ) : (
              <ul className="divide-y divide-[var(--divider)]">
                {recentAttempts.map((a, idx) => {
                  const tone = scoreTone(a.scorePct);
                  return (
                    <li
                      key={a.id ?? `${a.quizId}-${a.takenAt}-${idx}`}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--ink)] truncate">{a.quizTitle}</div>
                        <div className="text-xs text-[var(--ink-muted)]">
                          {formatAttemptDate(a.takenAt)} · {a.correct}/{a.total} correct ·{' '}
                          {formatDuration(a.durationSec)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className="font-mono text-sm font-bold tabular-nums"
                          style={{ color: tone.color }}
                        >
                          {a.scorePct}%
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => startQuiz(a.quizId)}
                        >
                          Retake
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </DisclosureRow>

          {calibratedItems.length > 0 && (
            <DisclosureRow
              title="Item calibration · 题目校准"
              subtitle="Accuracy (p-value) and discrimination from saved attempts."
              badge={
                <span className="font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                  {formatCount(flags.length)} flagged
                </span>
              }
            >
              <ul className="divide-y divide-[var(--divider)] text-xs">
                {calibratedItems.map((s) => {
                  const meta = findQuestionPrompt(s.questionId);
                  const isFlagged = flags.some((f) => f.questionId === s.questionId);
                  return (
                    <li
                      key={s.questionId}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-[var(--ink)] truncate">
                          {meta?.prompt ?? s.questionId}
                        </div>
                        <div className="text-xs text-[var(--ink-muted)]">
                          {meta?.skill ?? 'Item'} · {formatCount(s.attempts)} attempt
                          {s.attempts === 1 ? '' : 's'}
                          {isFlagged ? ' · flagged for review' : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-xs tabular-nums text-[var(--ink-secondary-text)]">
                        <span>p={s.pValue.toFixed(2)}</span>
                        <span>r={s.discrimination === null ? '-' : s.discrimination.toFixed(2)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </DisclosureRow>
          )}
        </section>
      </div>
    );
  }

  // --------------------------------------------------------------- Results
  if (screen === 'results' && result) {
    const attemptNumber = activeQuizAttempts.length;
    const bestScore = stats.bestByQuiz.get(activeQuiz.id) ?? result.scorePct;
    const isHskMock = isHskMockQuiz(activeQuiz);

    return (
      <AssessmentScorecard
        quiz={activeQuiz}
        result={result}
        resultMeta={resultMeta}
        answers={answers}
        sessionMode={sessionMode}
        examMode={examMode}
        isHskMock={isHskMock}
        hskBreakdown={hskBreakdown}
        attemptNumber={attemptNumber}
        bestScore={bestScore}
        reviewScope={reviewScope}
        onReviewScopeChange={setReviewScope}
        missedQuestions={missedQuestions}
        missedLexemeIds={missedLexemeIds}
        fsrsAdded={fsrsAdded}
        fsrsBridgeResult={fsrsBridgeResult}
        fsrsBridgeEnabled={settings.fsrsQuizBridge}
        addedFsrsIds={addedFsrsIds}
        saveError={saveError}
        flags={flags}
        onBackToList={() => handleBackToList(true)}
        onRetry={(mode) => startQuiz(activeQuiz.id, undefined, true, mode)}
        onAddMissedToFsrs={() => void handleAddMissedToFsrs()}
        onAddSingleMissedToFsrs={(lexemeId) => void handleAddSingleMissedToFsrs(lexemeId)}
        onFlagQuestion={(q) => void handleFlagQuestion(q)}
        onOpenReader={onOpenReader}
        onOpenLesson={onOpenLesson}
        onOpenQuiz={(quizId) => startQuiz(quizId)}
        onOpenReview={onOpenReview}
        scriptMode={settings.scriptMode}
        formatDuration={formatDuration}
        formatCount={formatCount}
        scoreTone={scoreTone}
        hasHanzi={hasHanzi}
        answerDisplay={answerDisplay}
        correctAnswerDisplay={correctAnswerDisplay}
      />
    );
  }

  // ---------------------------------------------------------- Exam Chamber
  if (!question) {
    return (
      <StudySurface padding="lg" className="max-w-[520px] mx-auto">
        <EmptyState
          title="Quiz session ended"
          description="Return to the assessments library to start a new quiz."
          action={
            <Button variant="primary" onClick={() => handleBackToList(true)}>
              Back to assessments
            </Button>
          }
        />
      </StudySurface>
    );
  }

  const matchingPairs = question.kind === 'matching' ? question.pairs ?? [] : [];
  const matchingMap = question.kind === 'matching' ? parseMatchingAnswer(currentAnswer) : {};
  const matchingExpected = question.kind === 'matching' ? parseMatchingAnswer(question.answer) : {};
  const selectedLeftId = matchingSelected[question.id] ?? null;
  const pinyinMode: PinyinInputMode = pinyinModes[question.id] ?? 'type';
  const strokeSummary = strokeSummaries[question.id];
  const questionPolicy = getExamPolicy(question, examMode);
  const audioLimit = examMode ? question.maxAudioPlays : undefined;
  const audioUsed = audioPlays[question.id] ?? 0;
  const audioExhausted = audioLimit !== undefined && audioUsed >= audioLimit;
  const answeredCount = examMode
    ? examAnsweredCount
    : activeQuiz.questions.filter((q) => Boolean(checkedIds[q.id])).length;
  const hintVisible = questionPolicy.allowHint && Boolean(hintOpen[question.id]);
  const showHintButton = questionPolicy.allowHint && Boolean(question.hint) && !isChecked;
  const zaojuHanziCount = countHanzi(currentAnswer);
  const zaojuMinChars = question.zaojuMinChars ?? 6;
  const detailIsPrompt = question.kind === 'pinyin-to-hanzi' || question.kind === 'stroke';
  const sectionMeta = question.hskSection ? HSK_SECTION_META[question.hskSection] : null;
  const timerUrgent = timeLeftSec !== null && timeLeftSec <= 120;

  return (
    <div
      data-quiz-stage="true"
      className="max-w-[720px] xl:max-w-[1040px] mx-auto space-y-5"
    >
      {/* Abandon active quiz confirmation modal */}
      <ConfirmAction
        open={confirmAbandon}
        title={examMode ? 'Leave active exam?' : 'Leave active quiz?'}
        description={`Your ${formatCount(examAnsweredCount)} saved answer${examAnsweredCount === 1 ? '' : 's'} will be cleared and this session will end.`}
        confirmLabel="Leave quiz"
        cancelLabel="Keep working"
        tone="danger"
        onConfirm={() => handleBackToList(true)}
        onDismiss={() => setConfirmAbandon(false)}
      />

      {/* Sticky Exam / Study Header */}
      {examMode ? (
        <div
          data-exam-bar="true"
          className={`sticky z-20 rounded-[16px] bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border)] shadow-[var(--shadow-subtle)] overflow-hidden studio-glass-edge ${
            focusedStudy
              ? 'top-[calc(var(--safe-top)+0.5rem)]'
              : 'top-[var(--mobile-header-h)] shell-desktop:top-[calc(var(--safe-top)+0.5rem)]'
          }`}
        >
          <div className="px-3.5 py-2.5 sm:px-4 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => handleBackToList(false)}
                aria-label="Exit exam"
                className="w-11 h-11 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--ink)] truncate">
                  {activeQuiz.title}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--ink-muted)] tabular-nums">
                  {sectionMeta && (
                    <span className="font-semibold text-[var(--ink-secondary-text)]">
                      {sectionMeta.zh} {sectionMeta.label} ·
                    </span>
                  )}
                  <span className="font-mono">
                    Q {formatCount(questionIndex + 1)} / {formatCount(totalQuestions)}
                  </span>
                  <span className="hidden sm:inline font-mono">
                    · {formatCount(examAnsweredCount)} answered
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
              <span
                role="timer"
                aria-label={`Time remaining ${formatClock(timeLeftSec ?? 0)}`}
                className={`inline-flex items-center justify-center gap-1.5 min-w-[4.75rem] px-2.5 min-h-[38px] rounded-[10px] font-mono text-sm font-bold border tabular-nums ${
                  timerUrgent
                    ? 'border-[var(--amber)] bg-[var(--amber-soft)] text-[var(--amber-text)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]'
                }`}
              >
                <Timer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {formatClock(timeLeftSec ?? 0)}
              </span>

              {confirmSubmit ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--amber)] bg-[var(--amber-soft)] px-2.5 py-1.5"
                >
                  <span className="text-xs font-semibold text-[var(--amber-text)]">
                    {formatCount(totalQuestions - examAnsweredCount)} blank — submit?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmSubmit(false);
                      void finishQuiz();
                    }}
                    disabled={saving}
                    data-quiz-submit="exam-confirm"
                    className="min-h-[44px] px-3 py-2 rounded-lg bg-[var(--amber-fill)] text-[var(--ink-on-fill)] text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {saving ? 'Scoring…' : 'Yes, submit'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmSubmit(false)}
                    className="min-h-[44px] px-3 py-2 rounded-lg border border-[var(--amber)] text-xs font-semibold text-[var(--amber-text)] hover:bg-[var(--surface)] cursor-pointer"
                  >
                    Keep working
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={requestExamSubmit}
                  disabled={saving}
                  data-quiz-submit="header"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-11 rounded-xl bg-[var(--accent-fill)] text-[var(--ink-on-fill)] text-xs font-semibold hover:bg-[var(--accent-hover)] active:bg-[var(--accent-pressed)] cursor-pointer disabled:opacity-60"
                >
                  <Award className="w-3.5 h-3.5" aria-hidden="true" />
                  {saving ? 'Scoring…' : 'Submit Exam'}
                </button>
              )}
            </div>
          </div>

          <ProgressLine
            value={answeredCount}
            max={totalQuestions}
            label="Quiz progress"
            colorVar={timerUrgent ? '--amber-fill' : '--accent-fill'}
            size="thin"
            className="rounded-none"
          />
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => handleBackToList(false)}
                aria-label="Close quiz"
                className="w-11 h-11 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--ink)] truncate">
                  {activeQuiz.title}
                </div>
                <div className="text-xs text-[var(--ink-muted)] tabular-nums">
                  Question {formatCount(questionIndex + 1)} of {formatCount(totalQuestions)}
                  {Boolean(activeQuiz.timeLimitSec) ? ' · Study Mode' : ''}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setManualFocus((v) => !v)}
              aria-pressed={manualFocus}
              className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-[10px] border text-xs font-semibold cursor-pointer transition-colors duration-[var(--dur-fast)] ${
                manualFocus
                  ? 'bg-[var(--ink)] border-[var(--ink)] text-[var(--bg)]'
                  : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              {manualFocus ? (
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Focus</span>
            </button>
          </div>
          <ProgressLine
            value={answeredCount}
            max={totalQuestions}
            label="Quiz progress"
            colorVar="--accent-fill"
            size="thin"
          />
        </div>
      )}

      {/* Main Responsive Workspace: Question + Single Shared ExamQuestionMap */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_280px] gap-6 items-start">
        <div className="min-w-0 space-y-5 order-last xl:order-first">
          <StudySurface
            key={question.id}
            elevated
            padding="md"
            className="sm:p-7 space-y-6 card-swap-enter editorial-sheet"
          >
            {/* Question header & skill metadata */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
                  <span className="font-mono font-semibold tabular-nums text-[var(--ink-secondary-text)]">
                    Question {String(questionIndex + 1).padStart(2, '0')} of{' '}
                    {String(totalQuestions).padStart(2, '0')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{question.skill}</span>
                  {sectionMeta && (
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-semibold ${sectionMeta.badgeClass}`}
                    >
                      {sectionMeta.zh} {sectionMeta.label}
                    </span>
                  )}
                  {question.hskPart && (
                    <span className="text-xs text-[var(--ink-muted)]">· {question.hskPart}</span>
                  )}
                </div>
              </div>

              <div className="flex items-start justify-between gap-4">
                <h1
                  ref={questionHeadingRef}
                  tabIndex={-1}
                  className="text-lg sm:text-[1.3125rem] font-semibold leading-snug text-[var(--ink)] outline-none"
                >
                  {question.prompt}
                </h1>
              </div>
            </div>

            {/* Audio Player (strictly gated by examPolicy) */}
            {question.audioText && questionPolicy.allowAudio && (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  data-recall-replay="true"
                  onClick={() => void handlePlayAudio()}
                  disabled={audioExhausted}
                  className={`inline-flex items-center gap-2 px-4 min-h-[48px] rounded-[12px] border text-sm font-semibold cursor-pointer transition-colors duration-[var(--dur-fast)] disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                    speaking
                      ? 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]'
                      : 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] hover:border-[var(--accent)]'
                  }`}
                  aria-label={
                    audioExhausted
                      ? 'No audio plays left'
                      : speaking
                        ? 'Audio playing, replay'
                        : 'Play audio'
                  }
                >
                  <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {speaking ? 'Playing…' : audioExhausted ? 'No plays left' : 'Listen'}
                  </span>
                </button>
                {audioLimit !== undefined && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      audioExhausted
                        ? 'text-[var(--amber-text)] font-semibold'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {Math.max(0, audioLimit - audioUsed)} / {audioLimit} play
                    {Math.max(0, audioLimit - audioUsed) === 1 ? '' : 's'} left
                  </span>
                )}
              </div>
            )}

            {audioError && questionPolicy.allowAudio && (
              <InlineNotice
                tone="danger"
                role="alert"
                action={
                  !audioExhausted ? (
                    <Button
                      variant="primary"
                      size="sm"
                      data-recall-replay="true"
                      onClick={() => void handlePlayAudio()}
                    >
                      Retry audio
                    </Button>
                  ) : undefined
                }
              >
                {audioError}
              </InlineNotice>
            )}

            {/* Passage context */}
            {question.passageText && (
              <div className="rounded-[12px] border border-[var(--divider)] bg-[var(--bg)] p-4 sm:p-5 space-y-2">
                {question.passageTitle && (
                  <div className="text-xs font-semibold text-[var(--seal-text)]">
                    {question.passageTitle}
                  </div>
                )}
                <div
                  lang="zh-Hans"
                  className="font-hanzi text-lg leading-relaxed whitespace-pre-line text-[var(--ink)]"
                >
                  {question.passageText}
                </div>
              </div>
            )}

            {question.promptZh && (
              <div
                lang="zh-Hans"
                className="font-hanzi text-3xl sm:text-4xl leading-snug tracking-wide text-[var(--ink)]"
              >
                {question.promptZh}
              </div>
            )}

            {question.detail && (
              <div
                className={`rounded-[12px] bg-[var(--bg)] border border-[var(--divider)] px-4 py-3.5 leading-relaxed text-[var(--ink)] ${
                  detailIsPrompt
                    ? 'text-center text-base sm:text-lg font-semibold'
                    : 'text-sm sm:text-base'
                }`}
              >
                {question.detail}
              </div>
            )}

            {/* Dual-coding visual cue (never leaks answers on listening or meaning MCQs) */}
            {question.visualCueWord &&
              question.hskSection !== 'listening' &&
              !(
                question.kind === 'mcq' &&
                (question.skill.includes('词义') ||
                  question.skill.includes('辨义') ||
                  question.skill.includes('Vocabulary'))
              ) && (
                <div className="flex justify-center">
                  <WordVisualCard
                    word={question.visualCueWord}
                    hideWordText
                    compact
                    className="w-full max-w-xs"
                  />
                </div>
              )}

            {/* Study Mode Hint (strictly gated by examPolicy) */}
            {showHintButton && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() =>
                    setHintOpen((prev) => ({ ...prev, [question.id]: !prev[question.id] }))
                  }
                  aria-expanded={hintVisible}
                  className="inline-flex items-center gap-1.5 px-2 min-h-[44px] text-xs font-semibold text-[var(--amber-text)] hover:underline cursor-pointer"
                >
                  <Lightbulb className="w-4 h-4" aria-hidden="true" />
                  <span>{hintVisible ? 'Hide hint' : 'Show hint'}</span>
                </button>
                {hintVisible && question.hint && (
                  <InlineNotice tone="warning" className="quiz-fade-in">
                    {question.hint}
                  </InlineNotice>
                )}
              </div>
            )}

            {/* Answer area: MCQ & Picture Match */}
            {question.kind === 'mcq' &&
              (() => {
                const visualMap = question.optionVisuals;
                const options = question.options ?? [];
                const isPictureMatch =
                  Boolean(visualMap) &&
                  options.length > 0 &&
                  options.every((opt) => Boolean(visualMap?.[opt]?.glyph));

                if (!isPictureMatch) {
                  return (
                    <div className="grid grid-cols-1 gap-2.5" role="group" aria-label="Answer options">
                      {options.map((opt, idx) => {
                        const selected = currentAnswer === opt;
                        const isRightOption = isChecked && opt === question.answer;
                        const isWrongPick = isChecked && selected && opt !== question.answer;
                        const hanzi = hasHanzi(opt);
                        return (
                          <button
                            key={`${opt}-${idx}`}
                            type="button"
                            data-quiz-option={idx}
                            disabled={isChecked}
                            aria-pressed={selected}
                            onClick={() => handleSelectOption(opt)}
                            className={`w-full flex items-center gap-4 text-left px-4 sm:px-5 py-3.5 min-h-[56px] rounded-[12px] border cursor-pointer transition-[background-color,border-color,color] duration-[var(--dur-fast)] ease-[var(--ease-out)] disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                              isRightOption
                                ? 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--ink)]'
                                : isWrongPick
                                  ? 'border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--ink)]'
                                  : selected
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]'
                                    : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] text-[var(--ink)]'
                            }`}
                          >
                            <span
                              className={`w-7 h-7 shrink-0 rounded-full border flex items-center justify-center text-xs font-mono font-semibold ${
                                isRightOption
                                  ? 'border-[var(--jade-fill)] bg-[var(--jade-fill)] text-[var(--ink-on-fill)]'
                                  : isWrongPick
                                    ? 'border-[var(--danger-fill)] bg-[var(--danger-fill)] text-[var(--ink-on-fill)]'
                                    : selected
                                      ? 'border-[var(--accent-fill)] bg-[var(--accent-fill)] text-[var(--ink-on-fill)]'
                                      : 'border-[var(--border)] text-[var(--ink-muted)]'
                              }`}
                            >
                              {String.fromCharCode(65 + idx)}
                            </span>
                            <span
                              lang={hanzi ? 'zh-Hans' : undefined}
                              className={
                                hanzi
                                  ? 'font-hanzi text-xl sm:text-[1.375rem] leading-snug flex-1'
                                  : 'text-sm sm:text-base leading-snug flex-1'
                              }
                            >
                              {opt}
                            </span>
                            {isRightOption ? (
                              <CheckCircle2
                                className="w-5 h-5 text-[var(--jade-text)] shrink-0"
                                aria-hidden="true"
                              />
                            ) : isWrongPick ? (
                              <XCircle
                                className="w-5 h-5 text-[var(--danger-text)] shrink-0"
                                aria-hidden="true"
                              />
                            ) : selected ? (
                              <Check
                                className="w-4 h-4 text-[var(--accent-text)] shrink-0"
                                strokeWidth={2.5}
                                aria-hidden="true"
                              />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  );
                }

                return (
                  <div
                    className="grid grid-cols-2 gap-3"
                    role="group"
                    aria-label="Picture options"
                    data-quiz-picture-match
                  >
                    {options.map((opt, idx) => {
                      const visual = visualMap?.[opt];
                      const selected = currentAnswer === opt;
                      const isRightOption = isChecked && opt === question.answer;
                      const isWrongPick = isChecked && selected && opt !== question.answer;
                      return (
                        <button
                          key={`${opt}-${idx}`}
                          type="button"
                          data-quiz-option={idx}
                          disabled={isChecked}
                          aria-pressed={selected}
                          aria-label={neutralPictureOptionLabel(idx, visual?.category)}
                          onClick={() => handleSelectOption(opt)}
                          className={`relative flex flex-col items-center justify-center gap-2 px-3 py-5 min-h-[104px] rounded-[14px] border-2 cursor-pointer transition-[background-color,border-color] duration-[var(--dur-fast)] disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                            isRightOption
                              ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
                              : isWrongPick
                                ? 'border-[var(--danger)] bg-[var(--danger-soft)]'
                                : selected
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                                  : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <span
                            className={`absolute top-2.5 left-2.5 w-6 h-6 rounded-full border flex items-center justify-center text-xs font-mono font-semibold ${
                              isRightOption
                                ? 'border-[var(--jade-fill)] bg-[var(--jade-fill)] text-[var(--ink-on-fill)]'
                                : isWrongPick
                                  ? 'border-[var(--danger-fill)] bg-[var(--danger-fill)] text-[var(--ink-on-fill)]'
                                  : selected
                                    ? 'border-[var(--accent-fill)] bg-[var(--accent-fill)] text-[var(--ink-on-fill)]'
                                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]'
                            }`}
                          >
                            {String.fromCharCode(65 + idx)}
                          </span>
                          {isRightOption ? (
                            <CheckCircle2
                              className="w-4 h-4 absolute top-2.5 right-2.5 text-[var(--jade-text)]"
                              aria-hidden="true"
                            />
                          ) : isWrongPick ? (
                            <XCircle
                              className="w-4 h-4 absolute top-2.5 right-2.5 text-[var(--danger-text)]"
                              aria-hidden="true"
                            />
                          ) : selected ? (
                            <Check
                              className="w-4 h-4 absolute top-2.5 right-2.5 text-[var(--accent-text)]"
                              strokeWidth={2.5}
                              aria-hidden="true"
                            />
                          ) : null}
                          <span className="text-4xl leading-none select-none" aria-hidden="true">
                            {visual?.glyph}
                          </span>
                          {isChecked && (
                            <span lang="zh-Hans" className="font-hanzi text-lg leading-snug font-semibold">
                              {opt}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}

            {/* Answer area: True / False */}
            {question.kind === 'true-false' && (
              <div className="grid grid-cols-2 gap-3" role="group" aria-label="True or false">
                {(
                  [
                    { value: 'true', zh: '正确', en: 'True' },
                    { value: 'false', zh: '错误', en: 'False' },
                  ] as const
                ).map((opt) => {
                  const selected = currentAnswer === opt.value;
                  const isRightOption = isChecked && question.answer === opt.value;
                  const isWrongPick = isChecked && selected && question.answer !== opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      data-quiz-tf={opt.value}
                      disabled={isChecked}
                      aria-pressed={selected}
                      onClick={() => handleSelectOption(opt.value)}
                      className={`relative flex flex-col items-center justify-center gap-0.5 px-4 py-4 min-h-[68px] rounded-[12px] border cursor-pointer transition-[background-color,border-color] duration-[var(--dur-fast)] disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                        isRightOption
                          ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
                          : isWrongPick
                            ? 'border-[var(--danger)] bg-[var(--danger-soft)]'
                            : selected
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                              : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]'
                      }`}
                    >
                      <span lang="zh-Hans" className="font-hanzi text-2xl font-bold text-[var(--ink)]">
                        {opt.zh}
                      </span>
                      <span className="text-xs text-[var(--ink-muted)]">{opt.en}</span>
                      {selected && !isChecked && (
                        <Check
                          className="w-4 h-4 absolute top-2.5 right-2.5 text-[var(--accent-text)]"
                          strokeWidth={2.5}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Answer area: Sentence scramble */}
            {question.kind === 'scramble' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[var(--ink-muted)]">
                    Your sentence · 你的句子
                  </div>
                  {picks.length > 0 && !isChecked && (
                    <button
                      type="button"
                      onClick={handleResetScramble}
                      className="inline-flex items-center gap-1.5 px-2.5 min-h-[44px] rounded-[8px] text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      Reset
                    </button>
                  )}
                </div>
                <div className="min-h-[64px] rounded-[12px] border border-dashed border-[var(--border-strong)] bg-[var(--bg)] p-3 flex flex-wrap items-center gap-2">
                  {picks.length === 0 && (
                    <span className="text-xs text-[var(--ink-muted)]">
                      Tap the tiles below in order to build the sentence.
                    </span>
                  )}
                  {picks.map((chunkIdx) => (
                    <button
                      key={`picked-${chunkIdx}`}
                      type="button"
                      disabled={isChecked}
                      onClick={() => handleUnpickChunk(chunkIdx)}
                      aria-label={`Remove tile ${question.chunks?.[chunkIdx] ?? ''}`}
                      lang="zh-Hans"
                      className="px-3.5 py-2 min-h-[44px] inline-flex items-center rounded-[10px] border border-[var(--accent)] bg-[var(--accent-soft)] font-hanzi text-lg leading-snug text-[var(--ink)] cursor-pointer disabled:cursor-default"
                    >
                      {question.chunks?.[chunkIdx]}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(question.chunks ?? []).map((chunk, idx) => {
                    const used = picks.includes(idx);
                    return (
                      <button
                        key={`chunk-${idx}`}
                        type="button"
                        data-quiz-chunk={idx}
                        disabled={used || isChecked}
                        onClick={() => handlePickChunk(idx)}
                        lang="zh-Hans"
                        className={`px-3.5 py-2 min-h-[44px] rounded-[10px] border font-hanzi text-lg leading-snug cursor-pointer transition-[background-color,border-color] duration-[var(--dur-fast)] disabled:cursor-default ${
                          used
                            ? 'border-[var(--divider)] bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]'
                        }`}
                      >
                        {chunk}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Answer area: Matching (pairs) */}
            {question.kind === 'matching' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-[var(--ink-muted)]">
                    Select an item on the left, then its match on the right. Tap a paired item to
                    unpair.
                  </p>
                  {(Object.keys(matchingMap).length > 0 || selectedLeftId) && !isChecked && (
                    <button
                      type="button"
                      onClick={handleResetMatching}
                      className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-[10px] border border-[var(--border)] text-xs font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      Reset pairs
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Left column */}
                  <div className="space-y-2" role="group" aria-label="Left column">
                    {matchingPairs.map((p, idx) => {
                      const assigned = matchingMap[p.id];
                      const paired = typeof assigned === 'string' && assigned.length > 0;
                      const selected = selectedLeftId === p.id;
                      const expectedRight = matchingExpected[p.id];
                      const correctAfter = isChecked && assigned === expectedRight;
                      const leftClass = isChecked
                        ? correctAfter
                          ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
                          : 'border-[var(--danger)] bg-[var(--danger-soft)]'
                        : selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]'
                          : paired
                            ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
                            : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]';
                      return (
                        <button
                          key={p.id}
                          type="button"
                          data-quiz-match-left={p.id}
                          disabled={isChecked}
                          aria-pressed={selected}
                          onClick={() => handleMatchingLeft(p.id)}
                          className={`w-full flex items-center gap-2.5 text-left px-3.5 py-2.5 min-h-[52px] rounded-[12px] border cursor-pointer transition-[background-color,border-color] duration-[var(--dur-fast)] disabled:cursor-default ${leftClass}`}
                        >
                          <span
                            className={`w-6 h-6 shrink-0 rounded-full border flex items-center justify-center text-xs font-mono font-semibold ${
                              paired
                                ? 'border-[var(--jade-fill)] bg-[var(--jade-fill)] text-[var(--ink-on-fill)]'
                                : selected
                                  ? 'border-[var(--accent-fill)] bg-[var(--accent-fill)] text-[var(--ink-on-fill)]'
                                  : 'border-[var(--border)] text-[var(--ink-muted)]'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span
                              lang={hasHanzi(p.left) ? 'zh-Hans' : undefined}
                              className={
                                hasHanzi(p.left)
                                  ? 'font-hanzi text-lg leading-snug block text-[var(--ink)]'
                                  : 'text-sm leading-snug block text-[var(--ink)]'
                              }
                            >
                              {p.left}
                            </span>
                            {p.leftSub && (
                              <span className="block text-xs text-[var(--ink-muted)] font-mono">
                                {p.leftSub}
                              </span>
                            )}
                          </span>
                          {paired && (
                            <span className="text-xs text-[var(--jade-text)] font-semibold truncate max-w-[40%]">
                              {assigned}
                            </span>
                          )}
                          {isChecked &&
                            (correctAfter ? (
                              <CheckCircle2 className="w-4 h-4 text-[var(--jade-text)] shrink-0" aria-hidden="true" />
                            ) : (
                              <XCircle className="w-4 h-4 text-[var(--danger-text)] shrink-0" aria-hidden="true" />
                            ))}
                        </button>
                      );
                    })}
                  </div>
                  {/* Right column */}
                  <div className="space-y-2" role="group" aria-label="Right column">
                    {matchingRightOrder.map((right, idx) => {
                      const ownerEntry = Object.entries(matchingMap).find(([, v]) => v === right);
                      const ownerId = ownerEntry?.[0] ?? null;
                      const ownerIndex =
                        ownerId !== null ? matchingPairs.findIndex((p) => p.id === ownerId) : -1;
                      const paired = ownerId !== null;
                      const correctAfter =
                        isChecked && ownerId !== null && matchingExpected[ownerId] === right;
                      const rightClass = isChecked
                        ? correctAfter
                          ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
                          : 'border-[var(--danger)] bg-[var(--danger-soft)]'
                        : paired
                          ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
                          : selectedLeftId
                            ? 'border-[var(--accent)] bg-[var(--surface)] hover:bg-[var(--accent-soft)]'
                            : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]';
                      return (
                        <button
                          key={`${right}-${idx}`}
                          type="button"
                          data-quiz-match-right={idx}
                          disabled={isChecked}
                          onClick={() => handleMatchingRight(right)}
                          className={`w-full flex items-center gap-2.5 text-left px-3.5 py-2.5 min-h-[52px] rounded-[12px] border cursor-pointer transition-[background-color,border-color] duration-[var(--dur-fast)] disabled:cursor-default ${rightClass}`}
                        >
                          <span
                            aria-hidden="true"
                            className={`w-6 h-6 shrink-0 rounded-full border flex items-center justify-center text-xs font-mono font-semibold ${
                              paired
                                ? 'border-[var(--jade-fill)] bg-[var(--jade-fill)] text-[var(--ink-on-fill)]'
                                : 'border-[var(--border)] text-[var(--ink-muted)]'
                            }`}
                          >
                            {paired ? ownerIndex + 1 : ''}
                          </span>
                          <span className="min-w-0 flex-1 text-sm leading-snug text-[var(--ink)]">
                            {right}
                          </span>
                          {isChecked &&
                            (correctAfter ? (
                              <CheckCircle2 className="w-4 h-4 text-[var(--jade-text)] shrink-0" aria-hidden="true" />
                            ) : (
                              <XCircle className="w-4 h-4 text-[var(--danger-text)] shrink-0" aria-hidden="true" />
                            ))}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {isChecked && (
                  <InlineNotice tone="success" title="Expected pairs · 正确配对" className="quiz-fade-in">
                    <ul className="space-y-0.5">
                      {matchingPairs.map((p) => (
                        <li key={p.id}>
                          <span lang="zh-Hans" className="font-hanzi text-base">
                            {p.left}
                          </span>{' '}
                          → {p.right}
                        </li>
                      ))}
                    </ul>
                  </InlineNotice>
                )}
              </div>
            )}

            {/* Answer area: Pinyin → Hanzi (keyboard or stroke recall) */}
            {question.kind === 'pinyin-to-hanzi' && (
              <div className="space-y-4">
                <SegmentedControl<PinyinInputMode>
                  ariaLabel="Answer input method"
                  mode="pill"
                  semantics="tabs"
                  fullWidth
                  value={pinyinMode}
                  onChange={handlePinyinModeChange}
                  options={[
                    {
                      id: 'type',
                      disabled: isChecked,
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
                          Type Hanzi 键盘
                        </span>
                      ),
                    },
                    {
                      id: 'write',
                      disabled: isChecked,
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          <PenTool className="w-3.5 h-3.5" aria-hidden="true" />
                          Write Strokes 手写
                        </span>
                      ),
                    },
                  ]}
                />

                {pinyinMode === 'type' ? (
                  <div className="space-y-2">
                    <label
                      htmlFor={`quiz-answer-${question.id}`}
                      className="block text-xs font-semibold text-[var(--ink-muted)]"
                    >
                      Your answer · 你的答案
                    </label>
                    <input
                      id={`quiz-answer-${question.id}`}
                      type="text"
                      lang="zh-CN"
                      inputMode="text"
                      autoCorrect="off"
                      enterKeyHint={examMode ? 'next' : isChecked ? 'next' : 'done'}
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      disabled={isChecked}
                      value={currentAnswer}
                      onChange={(e) =>
                        setAnswers((prev) => ({ ...prev, [question.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (examMode) {
                            if (!isLastQuestion) goToQuestion(questionIndex + 1);
                          } else if (isChecked) {
                            void handleAdvance();
                          } else {
                            handleCheck();
                          }
                        }
                      }}
                      placeholder="输入汉字 · Type Hanzi characters…"
                      className="w-full min-h-[56px] px-4 py-3 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] font-hanzi text-2xl tracking-wide text-center text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-75"
                    />
                    {LATIN_RE.test(currentAnswer) && (
                      <p
                        role="alert"
                        className="flex items-start gap-1.5 text-xs font-semibold text-[var(--danger-text)]"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                        Hanzi characters required: Pinyin is not accepted here.
                      </p>
                    )}
                    <p className="text-xs text-[var(--ink-muted)]">
                      Ignores spaces &amp; punctuation · Accepts valid 儿 variants · Hanzi only
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2.5">
                    <StrokeQuizCanvas
                      key={`${question.id}-${activeVariant}`}
                      word={question.answer}
                      theme={settings.theme}
                      mode="recall"
                      examMode={examMode}
                      maskTargetChars
                      size={isXlViewport ? 312 : 208}
                      disabled={isChecked}
                      onComplete={(sum) => handleStrokeComplete(question, sum)}
                    />
                    <p className="text-xs text-[var(--ink-muted)] text-center">
                      {strokeSummary
                        ? strokeSummaryLabel(strokeSummary)
                        : `Write the ${Array.from(question.answer).length === 1 ? 'character' : 'characters'} from memory. Complete the strokes to enable checking.`}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Answer area: Stroke writing */}
            {question.kind === 'stroke' && (
              <div className="flex flex-col items-center gap-2.5">
                <StrokeQuizCanvas
                  key={`${question.id}-${activeVariant}`}
                  word={question.strokeTarget ?? question.answer}
                  theme={settings.theme}
                  mode="recall"
                  examMode={examMode}
                  maskTargetChars
                  size={isXlViewport ? 312 : 216}
                  disabled={isChecked}
                  onComplete={(sum) => handleStrokeComplete(question, sum)}
                />
                <p
                  className={`text-xs text-center ${
                    strokeSummary
                      ? strokeSummary.clean
                        ? 'text-[var(--jade-text)] font-medium'
                        : 'text-[var(--danger-text)] font-medium'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  {strokeSummary
                    ? strokeSummaryLabel(strokeSummary)
                    : 'Write the word from memory. Complete the strokes to enable checking.'}
                </p>
              </div>
            )}

            {/* Answer area: Fill in the blank */}
            {question.kind === 'fill-blank' && (
              <div className="space-y-2">
                <label
                  htmlFor={`quiz-answer-${question.id}`}
                  className="block text-xs font-semibold text-[var(--ink-muted)]"
                >
                  Your answer · 你的答案
                </label>
                <input
                  id={`quiz-answer-${question.id}`}
                  type="text"
                  lang="zh-CN"
                  inputMode="text"
                  autoCorrect="off"
                  enterKeyHint={examMode ? 'next' : isChecked ? 'next' : 'done'}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  disabled={isChecked}
                  value={currentAnswer}
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [question.id]: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (examMode) {
                        if (!isLastQuestion) goToQuestion(questionIndex + 1);
                      } else if (isChecked) {
                        void handleAdvance();
                      } else {
                        handleCheck();
                      }
                    }
                  }}
                  placeholder="输入汉字 / Type Chinese characters…"
                  className="w-full min-h-[56px] px-4 py-3 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] font-hanzi text-2xl tracking-wide text-center text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-75"
                />
                <p className="text-xs text-[var(--ink-muted)]">
                  Ignores spaces &amp; punctuation · Accepts valid 儿 &amp; Pinyin variants
                </p>
              </div>
            )}

            {/* Answer area: Zaoju (sentence creation) */}
            {question.kind === 'zaoju' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[8px] border border-[var(--amber)] bg-[var(--amber-soft)] text-xs font-semibold text-[var(--amber-text)]">
                    <BookmarkCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    Must include:{' '}
                    <span lang="zh-Hans" className="font-hanzi text-base">
                      {question.zaojuTargetWord}
                    </span>
                  </span>
                  <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                    {zaojuHanziCount} / {zaojuMinChars}+ Hanzi chars
                  </span>
                </div>
                <label
                  htmlFor={`quiz-zaoju-${question.id}`}
                  className="block text-xs font-semibold text-[var(--ink-muted)]"
                >
                  Your sentence · 你的句子
                </label>
                <textarea
                  id={`quiz-zaoju-${question.id}`}
                  lang="zh-CN"
                  enterKeyHint="done"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  rows={3}
                  disabled={isChecked}
                  value={currentAnswer}
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [question.id]: e.target.value }))
                  }
                  placeholder={`用「${question.zaojuTargetWord ?? ''}」写一个完整的句子…`}
                  className="w-full px-4 py-3 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] font-hanzi text-xl leading-relaxed text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-75 resize-y"
                />
                <p className="text-xs text-[var(--ink-muted)]">
                  Write at least {zaojuMinChars} Hanzi characters and include the target word.
                </p>
                {isChecked && zaojuEvaluation && (
                  <InlineNotice
                    tone={zaojuEvaluation.ok ? 'success' : 'danger'}
                    className="quiz-fade-in"
                  >
                    <div className="space-y-2">
                      {zaojuEvaluation.reasons.length > 0 && (
                        <ul className="space-y-1 text-[var(--danger-text)] list-disc pl-5">
                          {zaojuEvaluation.reasons.map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                      )}
                      {zaojuEvaluation.issues.some((issue) => issue.severity === 'tip') && (
                        <ul className="space-y-1 text-[var(--amber-text)] list-disc pl-5">
                          {zaojuEvaluation.issues
                            .filter((issue) => issue.severity === 'tip')
                            .map((issue, i) => (
                              <li key={`tip-${i}`}>
                                {issue.span ? `「${issue.span}」 ` : ''}
                                {issue.message} {issue.suggestion}
                              </li>
                            ))}
                        </ul>
                      )}
                      {(question.zaojuModels ?? []).length > 0 && (
                        <div>
                          <div className="font-semibold text-[var(--ink-muted)] mb-1">
                            Model sentences · 参考例句
                          </div>
                          <ul className="space-y-1">
                            {(question.zaojuModels ?? []).map((m, i) => (
                              <li key={i} lang="zh-Hans" className="font-hanzi text-base leading-snug">
                                {m}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </InlineNotice>
                )}
              </div>
            )}

            {/* Study Mode Feedback */}
            {!examMode && isChecked && (
              <InlineNotice
                tone={isCorrect ? 'success' : 'danger'}
                role="status"
                title={
                  isCorrect
                    ? 'Correct! 答对了'
                    : 'Not quite — review the answer below. 再想想'
                }
                className="quiz-fade-in"
              >
                <div className="space-y-1.5">
                  {!isCorrect && (
                    <div className="text-xs text-[var(--ink)]">
                      <span className="font-semibold text-[var(--ink-muted)]">
                        Correct answer · 正确答案：
                      </span>{' '}
                      <span
                        className={
                          question.kind !== 'matching' &&
                          question.kind !== 'true-false' &&
                          question.kind !== 'stroke' &&
                          hasHanzi(correctAnswerDisplay(question))
                            ? 'font-hanzi text-base font-semibold'
                            : 'font-semibold'
                        }
                      >
                        {correctAnswerDisplay(question)}
                      </span>
                    </div>
                  )}
                  {question.explanation && (
                    <p className="text-sm leading-relaxed text-[var(--ink)]">
                      {question.explanation}
                    </p>
                  )}
                </div>
              </InlineNotice>
            )}
          </StudySurface>

          {/* Bottom Study / Exam Action Dock */}
          {examMode ? (
            <div
              data-study-dock="true"
              className={`sticky z-10 rounded-[18px] border border-[var(--border)] studio-glass-pill px-3 py-2.5 sm:px-4 flex flex-wrap items-center justify-between gap-2 shell-desktop:bottom-[calc(0.75rem+var(--safe-bottom))] ${
                focusedStudy
                  ? 'bottom-[calc(0.75rem+var(--safe-bottom))]'
                  : 'bottom-[calc(var(--mobile-nav-h)+0.75rem)]'
              } kb-open:bottom-[calc(var(--kb-inset)+0.75rem)]`}
            >
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<ArrowLeft className="w-4 h-4" />}
                onClick={() => goToQuestion(questionIndex - 1)}
                disabled={questionIndex === 0}
              >
                Previous
              </Button>
              <div className="text-xs text-[var(--ink-muted)] font-mono tabular-nums text-center hidden sm:block">
                {formatCount(examAnsweredCount)}/{formatCount(totalQuestions)} answered
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!isLastQuestion ? (
                  <Button
                    variant="primary"
                    size="sm"
                    trailingIcon={<ArrowRight className="w-4 h-4" />}
                    onClick={() => goToQuestion(questionIndex + 1)}
                  >
                    Next question
                  </Button>
                ) : (
                  <button
                    type="button"
                    onClick={requestExamSubmit}
                    disabled={saving}
                    data-quiz-submit="exam"
                    className={`inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-60 ${
                      confirmSubmit
                        ? 'bg-[var(--amber-fill)] text-[var(--ink-on-fill)] ring-2 ring-[var(--amber)] ring-offset-1 ring-offset-[var(--surface)]'
                        : 'bg-[var(--accent-fill)] text-[var(--ink-on-fill)] hover:bg-[var(--accent-hover)] active:bg-[var(--accent-pressed)]'
                    }`}
                  >
                    <Award className="w-4 h-4" aria-hidden="true" />
                    {saving
                      ? 'Scoring exam…'
                      : confirmSubmit
                        ? `Confirm Submit (${formatCount(totalQuestions - examAnsweredCount)} blank)`
                        : 'Submit Exam'}
                  </button>
                )}
                {confirmSubmit && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setConfirmSubmit(false)}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div
              data-study-dock="true"
              className={`sticky z-10 rounded-[18px] border border-[var(--border)] studio-glass-pill px-3 py-2.5 sm:px-4 flex flex-wrap items-center justify-between gap-2 shell-desktop:bottom-[calc(0.75rem+var(--safe-bottom))] ${
                focusedStudy
                  ? 'bottom-[calc(0.75rem+var(--safe-bottom))]'
                  : 'bottom-[calc(var(--mobile-nav-h)+0.75rem)]'
              } kb-open:bottom-[calc(var(--kb-inset)+0.75rem)]`}
            >
              <div className="text-xs text-[var(--ink-muted)] font-mono tabular-nums">
                {isLastQuestion
                  ? 'Last question'
                  : `${formatCount(questionIndex + 1)} / ${formatCount(totalQuestions)}`}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!isChecked ? (
                  <>
                    <Button variant="quiet" size="sm" onClick={handleReveal}>
                      Show answer
                    </Button>
                    <button
                      type="button"
                      onClick={handleCheck}
                      disabled={!canCheck}
                      data-quiz-check="study"
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-[10px] bg-[var(--accent-fill)] text-[var(--ink-on-fill)] text-sm font-semibold cursor-pointer hover:bg-[var(--accent-hover)] disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)] disabled:border disabled:border-[var(--border)] disabled:cursor-not-allowed transition-colors duration-[var(--dur-fast)]"
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      Check answer
                    </button>
                  </>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={saving}
                    busy={saving}
                    busyLabel="Scoring…"
                    trailingIcon={
                      isLastQuestion ? (
                        <Trophy className="w-4 h-4" />
                      ) : (
                        <ArrowRight className="w-4 h-4" />
                      )
                    }
                    onClick={() => void handleAdvance()}
                  >
                    {isLastQuestion ? 'See results' : 'Next question'}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Single shared responsive Question Map: compact trigger on <xl, sticky 280px rail on xl+ */}
        <ExamQuestionMap
          className="order-first xl:order-last"
          items={activeQuiz.questions.map((qItem, idx) => {
            const isItemChecked = !examMode && Boolean(checkedIds[qItem.id]);
            return {
              id: qItem.id,
              index: idx,
              answered: isQuestionAnswered(qItem, answers[qItem.id], scramblePicks[qItem.id]),
              checked: isItemChecked,
              correct: isItemChecked ? Boolean(checkedOutcomes[qItem.id]) : undefined,
            };
          })}
          currentIndex={questionIndex}
          examMode={examMode}
          onSelect={goToQuestion}
          stickyTopClass={
            examMode
              ? 'xl:top-[calc(var(--safe-top)+5.75rem)]'
              : 'xl:top-[calc(var(--safe-top)+1rem)]'
          }
        />
      </div>
    </div>
  );
}
