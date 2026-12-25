import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookmarkCheck,
  BookOpen,
  CheckCircle2,
  Clock,
  GraduationCap,
  Keyboard,
  Layers,
  Lightbulb,
  ListChecks,
  Maximize2,
  Minimize2,
  PenTool,
  RotateCcw,
  Target,
  Timer,
  TrendingUp,
  Trophy,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookSeriesShelf, type BookShelfProgress } from '../components/BookSeriesShelf.tsx';
import { ExamQuestionMap } from '../components/ExamQuestionMap.tsx';
import { SealStamp } from '../components/SealStamp.tsx';
import { StrokeQuizCanvas, type StrokeQuizSummary } from '../components/StrokeQuizCanvas.tsx';
import { WordVisualCard } from '../components/WordVisualCard.tsx';
import {
  getBookVolumeMeta,
  ZHONGWEN_BOOK_VOLUMES,
  type ZhongwenBookNumber,
} from '../data/bookCatalog.ts';
import { BOOK5_UNITS } from '../data/curriculum.ts';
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
import { playMandarinAudio, stopAllAudio } from '../lib/audio.ts';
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
import type { UnitReviewData } from '../types/curriculum.ts';

interface QuizPageProps {
  initialQuizId?: string;
  initialBook?: ZhongwenBookNumber;
  settings: AppSettings;
  onRefreshData: () => void;
  onOpenReader?: (lessonId: string) => void;
  onOpenReview?: (reviewId: UnitReviewData['id']) => void;
  onQuizChange?: (quizId?: string) => void;
  onBookChange?: (book: ZhongwenBookNumber) => void;
  onFocusModeChange?: (focused: boolean) => void;
}

type QuizFilter = 'all' | 'hsk' | 'lesson' | 'review';
type BookTab = ZhongwenBookNumber;
type SessionMode = 'exam' | 'study';
type PinyinInputMode = 'type' | 'write';
type ReviewScope = 'missed' | 'all';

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
  return `${m}m ${s}s`;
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
  return { color: 'var(--seal-text)', label: 'Needs more practice' };
}

const HSK_SECTION_META: Record<
  HskSection,
  { label: string; zh: string; badgeClass: string }
> = {
  listening: {
    label: 'Listening',
    zh: '听力',
    badgeClass: 'bg-[var(--seal-soft)] text-[var(--seal-text)] border-[var(--seal)]',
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

function skillShortName(skill: string): string {
  const parts = skill.split('·');
  return (parts[1] ?? parts[0]).trim();
}

function quizSkillChips(quiz: Quiz): string[] {
  const seen: string[] = [];
  for (const q of quiz.questions) {
    const short = skillShortName(q.skill);
    if (!seen.includes(short)) seen.push(short);
  }
  return seen;
}

function scrollToTop() {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
}

export function QuizPage({
  initialQuizId,
  initialBook,
  settings,
  onRefreshData,
  onOpenReader,
  onOpenReview,
  onQuizChange,
  onBookChange,
  onFocusModeChange,
}: QuizPageProps) {
  const initialValidQuiz = findQuiz(initialQuizId);
  const initialValidQuizId = initialValidQuiz?.id ?? null;
  const [screen, setScreen] = useState<'list' | 'quiz' | 'results'>(
    initialValidQuizId ? 'quiz' : 'list'
  );
  const [selectedBook, setSelectedBook] = useState<BookTab>(
    () => (initialValidQuiz?.bookNumber as BookTab | undefined) ?? initialBook ?? 5
  );
  const [activeQuizId, setActiveQuizId] = useState<string | null>(initialValidQuizId);
  const [activeVariant, setActiveVariant] = useState(0);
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
  const [reviewScope, setReviewScope] = useState<ReviewScope>('missed');
  const [fsrsAdded, setFsrsAdded] = useState<number | null>(null);
  const [fsrsBridgeResult, setFsrsBridgeResult] = useState<number | null>(null);
  const [addedFsrsIds, setAddedFsrsIds] = useState<Set<string>>(new Set());
  const [saveError, setSaveError] = useState<string | null>(null);

  const startedAtRef = useRef<number>(Date.now());
  const audioRunRef = useRef(0);
  const finishRef = useRef<() => void>(() => {});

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
    if (screen === 'list' && initialQuizId === undefined && initialBook !== undefined) {
      setSelectedBook(initialBook);
      setFilter('all');
    }
  }, [initialBook, initialQuizId, screen]);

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
  const handlePlayAudio = async () => {
    if (!question?.audioText) return;
    const policy = getExamPolicy(question, examMode);
    if (!policy.allowAudio) return;
    const limit = examMode ? question.maxAudioPlays : undefined;
    const used = audioPlays[question.id] ?? 0;
    if (limit !== undefined && used >= limit) return;
    const runId = audioRunRef.current + 1;
    audioRunRef.current = runId;
    setAudioError(null);
    setSpeaking(true);
    let charged = false;
    try {
      await playMandarinAudio({
        text: question.audioText,
        voice: settings.voiceGender,
        rate: 0.95,
        onStart: () => {
          // Charge play count ONLY after playback genuinely begins (F-10).
          if (limit !== undefined && !charged && audioRunRef.current === runId) {
            charged = true;
            setAudioPlays((prev) => ({ ...prev, [question.id]: (prev[question.id] ?? 0) + 1 }));
          }
        },
        onError: (_code, message) => {
          if (audioRunRef.current === runId) {
            setAudioError(message || 'Audio playback failed. Tap Retry to try again.');
          }
        },
      });
    } finally {
      if (audioRunRef.current === runId) setSpeaking(false);
    }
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

  // Direct "Submit Exam" action (header + bottom bar): ask inline confirmation
  // when unanswered questions remain before calling the existing finish handler.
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
  };

  // ------------------------------------------------------------------ list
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
    const recentAttempts = attempts.slice(0, 6);
    const filters: Array<{ id: QuizFilter; label: string }> = isBook5
      ? [
          { id: 'all', label: `All (${formatCount(BOOK5_QUIZ_COUNT)})` },
          { id: 'hsk', label: `HSK Mock Exams (${formatCount(HSK_MOCK_EXAMS.length)})` },
          { id: 'lesson', label: `Lessons 1–12 (${formatCount(LESSON_QUIZZES.length)})` },
          { id: 'review', label: `Unit & Final Reviews (${formatCount(REVIEW_QUIZZES.length)})` },
        ]
      : [
          { id: 'all', label: `All (${formatCount(bookAllQuizzes.length)})` },
          { id: 'hsk', label: `Book Test 总练习 (${formatCount(bookMasteryQuizzes.length)})` },
          { id: 'review', label: `Unit Reviews 综合练习 (${formatCount(bookReviewQuizzes.length)})` },
          { id: 'lesson', label: `Lessons 1–12 (${formatCount(bookLessonQuizzes.length)})` },
        ];

    const renderQuizCard = (quiz: Quiz) => {
      const best = stats.bestByQuiz.get(quiz.id);
      const count = stats.countByQuiz.get(quiz.id) ?? 0;
      const chips = quizSkillChips(quiz);
      const tone = best !== undefined ? scoreTone(best) : null;
      const isFinal = quiz.id === 'final-review' || quiz.id.endsWith('-final-test');
      const isLesson = quiz.kind === 'lesson';
      const isBook5Card = !quiz.bookNumber || quiz.bookNumber === 5;
      const lessonNumMatch = /lesson-(\d+)$/.exec(quiz.id);
      const lessonNum = lessonNumMatch ? lessonNumMatch[1] : '';

      return (
        <article
          key={quiz.id}
          className={`rounded-2xl border bg-[var(--surface)] p-4 sm:p-5 flex flex-col justify-between gap-4 hover-lift transition-colors ${
            isFinal
              ? 'sm:col-span-2 border-[var(--seal)] ring-1 ring-[var(--seal-soft)]'
              : 'border-[var(--border)]'
          }`}
        >
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`px-2 py-0.5 rounded-md text-[0.6875rem] font-semibold ${
                  isFinal
                    ? 'bg-[var(--seal-fill)] text-white'
                    : isLesson
                      ? ''
                      : 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                }`}
                style={
                  !isFinal && isLesson
                    ? {
                        backgroundColor: `var(--book-${quiz.bookNumber ?? 5}-soft)`,
                        color: `var(--book-${quiz.bookNumber ?? 5}-text)`,
                      }
                    : undefined
                }
              >
                {isLesson
                  ? `${!isBook5Card ? `Book ${quiz.bookNumber} · ` : ''}第 ${lessonNum} 课 · Lesson ${lessonNum}`
                  : isFinal
                    ? '总练习 · Final Review'
                    : `Unit ${quiz.unitNumber} Review 综合练习`}
              </span>
              {best !== undefined && tone ? (
                <span
                  className="inline-flex items-center gap-1 text-[0.6875rem] font-mono font-semibold"
                  style={{ color: tone.color }}
                >
                  <Trophy className="w-3.5 h-3.5" />
                  Best {best}%
                </span>
              ) : (
                <span className="text-[0.6875rem] font-medium text-[var(--ink-muted)]">
                  Not attempted yet
                </span>
              )}
            </div>

            <div>
              <h3 className="text-base sm:text-lg font-bold leading-snug flex flex-wrap items-baseline gap-x-2">
                <span>{quiz.title}</span>
              </h3>
              <p className="text-xs text-[var(--ink-muted)] mt-1">{quiz.subtitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {chips.slice(0, 4).map((chip) => (
                <span
                  key={chip}
                  className="px-2 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[0.6875rem] text-[var(--ink-muted)]"
                >
                  {chip}
                </span>
              ))}
              {chips.length > 4 && (
                <span className="text-[0.6875rem] text-[var(--ink-muted)]">+{formatCount(chips.length - 4)} more</span>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-[var(--ink-muted)] font-mono">
              <span>{formatCount(quiz.questions.length)} questions</span>
              <span>
                {count > 0 ? `${formatCount(count)} attempt${count === 1 ? '' : 's'}` : 'Auto-graded + explained'}
              </span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => startQuiz(quiz.id)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-11 rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold hover:opacity-95"
              >
                {count > 0 ? 'Retake quiz' : 'Start quiz'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              {isBook5Card && isLesson && onOpenReader && quiz.lessonId && (
                <button
                  type="button"
                  onClick={() => onOpenReader(quiz.lessonId!)}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] text-xs font-medium hover:bg-[var(--surface-muted)]"
                  aria-label={`Open Reader for ${quiz.title}`}
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  课文
                </button>
              )}
              {isBook5Card && !isLesson && onOpenReview && quiz.reviewId && (
                <button
                  type="button"
                  onClick={() => onOpenReview(quiz.reviewId as UnitReviewData['id'])}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] text-xs font-medium hover:bg-[var(--surface-muted)]"
                  aria-label={`Open review drills for ${quiz.title}`}
                >
                  <PenTool className="w-3.5 h-3.5" />
                  Drills
                </button>
              )}
            </div>
          </div>
        </article>
      );
    };

    const renderHskCard = (quiz: Quiz) => {
      const best = stats.bestByQuiz.get(quiz.id);
      const count = stats.countByQuiz.get(quiz.id) ?? 0;
      const tone = best !== undefined ? scoreTone(best) : null;
      const isCapstone = quiz.id === 'hsk-book5-full';
      const isBook14Test = Boolean(quiz.bookNumber && quiz.bookNumber !== 5);
      const mins = Math.round((quiz.timeLimitSec ?? 0) / 60);
      const sectionCounts: Record<HskSection, number> = { listening: 0, reading: 0, writing: 0 };
      for (const q of quiz.questions) {
        if (q.hskSection) sectionCounts[q.hskSection] += 1;
      }

      return (
        <article
          key={quiz.id}
          className={`rounded-2xl border bg-[var(--surface)] p-4 sm:p-5 flex flex-col justify-between gap-4 hover-lift transition-colors ${
            isCapstone || isBook14Test
              ? 'sm:col-span-2 border-[var(--seal)] ring-1 ring-[var(--seal-soft)]'
              : 'border-[var(--border)]'
          }`}
        >
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`px-2 py-0.5 rounded-md text-[0.6875rem] font-semibold ${
                  isCapstone || isBook14Test
                    ? 'bg-[var(--seal-fill)] text-white'
                    : 'bg-[var(--amber-soft)] text-[var(--amber-text)]'
                }`}
              >
                {isCapstone
                  ? 'HSK Capstone · 综合模拟'
                  : isBook14Test
                    ? `Book ${quiz.bookNumber} Mastery Test · 总练习`
                    : `HSK Mock · Unit ${quiz.unitNumber} 模拟考试`}
              </span>
              {best !== undefined && tone ? (
                <span
                  className="inline-flex items-center gap-1 text-[0.6875rem] font-mono font-semibold"
                  style={{ color: tone.color }}
                >
                  <Trophy className="w-3.5 h-3.5" />
                  Best {best}%
                </span>
              ) : (
                <span className="text-[0.6875rem] font-medium text-[var(--ink-muted)]">
                  Not attempted yet
                </span>
              )}
            </div>

            <div>
              <h3 className="text-base sm:text-lg font-bold leading-snug">{quiz.title}</h3>
              <p className="text-xs text-[var(--ink-muted)] mt-1">{quiz.subtitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem]">
              {quiz.hskLevelLabel && (
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--ink-muted)]">
                  {quiz.hskLevelLabel}
                </span>
              )}
              <span className="px-2 py-0.5 rounded-full bg-[var(--seal-soft)] text-[var(--seal-text)] border border-[var(--seal)]">
                听力 {formatCount(sectionCounts.listening)}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--jade-soft)] text-[var(--jade-text)] border border-[var(--jade)]">
                阅读 {formatCount(sectionCounts.reading)}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber-text)] border border-[var(--amber)]">
                书写 {formatCount(sectionCounts.writing)}
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] text-[var(--ink-muted)] font-mono">
              <span className="inline-flex items-center gap-1">
                <Timer className="w-3.5 h-3.5" />
                {formatCount(mins)} min · {formatCount(quiz.questions.length)} Qs
              </span>
              <span className="inline-flex items-center gap-1">
                <Award className="w-3.5 h-3.5" />
                300-pt scorecard · ≥180 pass
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => startQuiz(quiz.id, undefined, true, 'exam')}
                className="flex-1 min-w-[150px] inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-11 rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold hover:opacity-95"
              >
                <Timer className="w-3.5 h-3.5" />
                {isBook14Test
                  ? count > 0
                    ? 'Retake Timed Test'
                    : 'Start Timed Test'
                  : count > 0
                    ? 'Retake Exam Mode'
                    : 'Start Exam Mode'}
              </button>
              <button
                type="button"
                onClick={() => startQuiz(quiz.id, undefined, true, 'study')}
                className="flex-1 min-w-[150px] inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-muted)]"
              >
                <BookOpen className="w-3.5 h-3.5" />
                Practice Study Mode
              </button>
            </div>
            <p className="text-[0.6875rem] text-[var(--ink-muted)]">
              Exam Mode: {mins}-minute countdown, 2 audio plays per listening item, no instant
              feedback, and a 300-point Listening / Reading / Writing report. Study Mode: hints and
              instant explanations.
            </p>
          </div>
        </article>
      );
    };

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
      if (!nextUnpracticedQuiz) return 'Start Quiz';
      if (nextUnpracticedQuiz.kind === 'lesson') {
        const m = /lesson-(\d+)$/.exec(nextUnpracticedQuiz.id);
        const lessonLabel = m ? `Lesson ${m[1]}` : nextUnpracticedQuiz.title;
        return practicedInBook > 0 ? `Continue: ${lessonLabel}` : `Start ${lessonLabel} Quiz`;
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

    return (
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[var(--seal-text)]">
              Quiz Studio · 测验中心
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mt-0.5">
              Scored Quizzes &amp; HSK-Pattern Mock Exams
            </h1>
            <p className="text-sm text-[var(--ink-muted)] mt-1">
              {formatCount(TOTAL_QUIZ_COUNT)} scored assessments across Books 1-5: Book 5 ({formatCount(BOOK5_QUIZ_COUNT)})
              plus {formatCount(ALL_BOOKS1TO4_QUIZZES.length)} Books 1-4 lesson quizzes, unit reviews &amp;
              mastery tests. Retakes rotate between {QUIZ_VARIANT_COUNT} item/distractor variants.
            </p>
          </div>
        </div>

        {/* Book 1-5 volume shelf */}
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

        {/* Editorial Active Volume Banner Card */}
        <section className="relative overflow-hidden rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-4 sm:p-5 pl-6 space-y-4">
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-1.5"
            style={{ backgroundColor: `var(${selectedBookMeta.accentVar})` }}
          />
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-songti text-lg sm:text-xl font-bold text-[var(--ink)] leading-tight">
                  《中文》{selectedBookMeta.titleZh} · {selectedBookMeta.titleEn}
                </h2>
                <span
                  className="px-2 py-0.5 rounded-md text-[0.6875rem] font-semibold"
                  style={{
                    backgroundColor: `var(${selectedBookMeta.softVar})`,
                    color: `var(${selectedBookMeta.textVar})`,
                  }}
                >
                  {selectedBookMeta.tierLabel}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-[var(--surface-muted)] text-[var(--ink-muted)] text-[0.6875rem] font-medium">
                  {selectedBookMeta.hskBadge}
                </span>
              </div>
              <p className="text-xs text-[var(--ink-muted)]">
                {selectedBookMeta.quizSummary}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {nextUnpracticedQuiz && (
                <button
                  type="button"
                  onClick={() => startQuiz(nextUnpracticedQuiz.id)}
                  style={{ backgroundColor: `var(${selectedBookMeta.fillVar})` }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl text-white text-xs font-semibold hover:opacity-95 transition-opacity"
                >
                  <span>{nextQuizLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => startQuiz(selectedBookMeta.masteryQuizId, undefined, true, 'exam')}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
              >
                <Timer className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                <span>{isBook5 ? 'HSK Capstone' : 'Mastery Test 总练习'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-[var(--border)] border-t border-[var(--border)] pt-3">
            <div className="pr-3">
              <div className="flex items-center gap-1.5 text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
                <Target className="w-3.5 h-3.5" style={{ color: `var(${selectedBookMeta.textVar})` }} />
                Practiced
              </div>
              <div className="mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums">
                {formatCount(practicedInBook)}
                <span className="text-xs font-normal text-[var(--ink-muted)]">
                  {' '}
                  / {formatCount(bookAllQuizzes.length)}
                </span>
              </div>
            </div>
            <div className="px-3">
              <div className="flex items-center gap-1.5 text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
                <ListChecks className="w-3.5 h-3.5 text-[var(--jade-text)]" />
                B{selectedBook} Attempts
              </div>
              <div className="mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums">
                {formatCount(bookAttempts.length)}
              </div>
            </div>
            <div className="pl-3">
              <div className="flex items-center gap-1.5 text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
                <TrendingUp className="w-3.5 h-3.5 text-[var(--amber-text)]" />
                B{selectedBook} Avg Score
              </div>
              <div className="mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums">
                {bookAvg !== null ? `${bookAvg}%` : '-'}
              </div>
            </div>
          </div>
        </section>

        {/* Filter tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {filters.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              aria-pressed={filter === tab.id}
              className={`px-3 py-2 min-h-11 inline-flex items-center rounded-xl text-xs font-semibold border transition-colors ${
                filter === tab.id
                  ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                  : 'bg-[var(--surface)] text-[var(--ink-muted)] border-[var(--border)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* HSK-pattern mock exams / Book 1-4 Mastery Tests */}
        {hskQuizzes.length > 0 && (
          <section className="space-y-3">
            <div>
              <h2 className="text-base font-semibold">
                {isBook5
                  ? 'HSK-Pattern Mock Exams · HSK 模拟考试'
                  : `Book ${selectedBook} Mastery Test · 总练习`}
              </h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                {isBook5
                  ? 'Four 24-question unit exams (8 listening + 8 reading + 8 writing, 25 min) and a 36-question Book 5 capstone (12 + 12 + 12, 45 min). Each exam is scored on the HSK 300-point scale (Listening /100, Reading /100, Writing /100, pass ≥180) with twice-only audio replays and no instant feedback in Exam Mode.'
                  : `20-question comprehensive test drawn directly from 《中文》 Book ${selectedBook} 总练习 (6 listening + 8 reading + 6 writing, 20 min) with timed Exam Mode and untimed Study Mode.`}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {hskQuizzes.map(renderHskCard)}
            </div>
          </section>
        )}

        {/* Lesson quizzes grouped by unit */}
        {lessonQuizzes.length > 0 && (
          <section className="space-y-4">
            <div>
              <h2 className="text-base font-semibold">
                {isBook5
                  ? 'Per-Lesson Quizzes · 每课测验'
                  : `Book ${selectedBook} Lesson Quizzes · 每课测验`}
              </h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                {isBook5
                  ? '22 questions per lesson across Listening (5), Reading (9) & Writing (8): vocabulary meaning, Pinyin & tones, radicals (偏旁部首) with matching, word matching, strict 看拼音写汉字 dictation, stroke writing, contextual spelling, sentence scrambles (连词成句), and linter-checked 造句.'
                  : `10 questions per lesson across Listening (3), Reading (4) & Writing (3): audio recognition, Pinyin & tones, character matching, context compounds, strict 看拼音写汉字 dictation, stroke recall, and sentence scrambles (连词成句).`}
              </p>
            </div>
            {isBook5
              ? BOOK5_UNITS.map((unit) => {
                  const unitQuizzes = lessonQuizzes.filter((q) => q.unitNumber === unit.number);
                  if (unitQuizzes.length === 0) return null;
                  const unitDone = unitQuizzes.filter((q) => stats.countByQuiz.has(q.id)).length;
                  return (
                    <div key={unit.id} className="space-y-2.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-sm font-semibold">
                          <span className="text-[var(--seal-text)]">{unit.titleZh}</span>
                          <span className="text-[var(--ink-muted)] font-normal ml-2">
                            {unit.title}: {unit.subtitle}
                          </span>
                        </h3>
                        <span className="font-mono text-[0.6875rem] text-[var(--ink-muted)] tabular-nums">
                          {unitDone}/{unitQuizzes.length} practiced
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        {unitQuizzes.map(renderQuizCard)}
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
                    <div key={`b${selectedBook}-u${unitNum}`} className="space-y-2.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-sm font-semibold">
                          <span style={{ color: `var(--book-${selectedBook}-text)` }}>
                            第{['一', '二', '三', '四'][unitNum - 1]}单元
                          </span>
                          <span className="text-[var(--ink-muted)] font-normal ml-2">
                            Unit {unitNum} · Lessons {startL}–{endL}
                          </span>
                        </h3>
                        <span className="font-mono text-[0.6875rem] text-[var(--ink-muted)] tabular-nums">
                          {unitDone}/{unitQuizzes.length} practiced
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        {unitQuizzes.map(renderQuizCard)}
                      </div>
                    </div>
                  );
                })}
          </section>
        )}

        {/* Review quizzes */}
        {reviewQuizzes.length > 0 && (
          <section className="space-y-3">
            <div>
              <h2 className="text-base font-semibold">Unit &amp; Final Review Quizzes · 综合练习测验</h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Scored quiz versions of 综合练习（一–四） and 总练习: strict Pinyin dictation,
                polyphone pronunciation, radical drills &amp; pairing, collocation matching, cloze,
                word order, sentence scrambles, True/False comprehension, stroke writing, and 造句.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {reviewQuizzes.map(renderQuizCard)}
            </div>
          </section>
        )}

        {/* Item calibration (from saved per-question outcomes) */}
        {Object.values(itemStats).some((s) => s.attempts > 0) && (
          <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold">Item Calibration · 题目校准</h2>
              <span className="text-xs text-[var(--ink-muted)] font-mono">
                {formatCount(flags.length)} flagged item{flags.length === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-xs text-[var(--ink-muted)]">
              Accuracy (p-value) and point-biserial discrimination from your saved attempts.
              Hardest items first; low discrimination can signal an ambiguous distractor.
            </p>
            <ul className="divide-y divide-[var(--border)] text-xs">
              {Object.values(itemStats)
                .filter((s) => s.attempts > 0)
                .sort((a, b) => a.pValue - b.pValue)
                .slice(0, 5)
                .map((s) => {
                  const meta = findQuestionPrompt(s.questionId);
                  const isFlagged = flags.some((f) => f.questionId === s.questionId);
                  return (
                    <li key={s.questionId} className="py-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium truncate">
                          {meta?.prompt ?? s.questionId}
                        </div>
                        <div className="text-[0.6875rem] text-[var(--ink-muted)]">
                          {meta?.skill ?? 'Item'} · {formatCount(s.attempts)} attempt{s.attempts === 1 ? '' : 's'}
                          {isFlagged ? ' · flagged for review' : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[0.6875rem]">
                        <span>p={s.pValue.toFixed(2)}</span>
                        <span>
                          r={s.discrimination === null ? '-' : s.discrimination.toFixed(2)}
                        </span>
                      </div>
                    </li>
                  );
                })}
            </ul>
          </section>
        )}

        {/* Recent attempts */}
        <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--ink-muted)]" />
              Recent Attempts
            </h2>
            <span className="text-xs text-[var(--ink-muted)] font-mono">
              {formatCount(attempts.length)} saved locally
            </span>
          </div>
          {recentAttempts.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">
              No attempts yet. Pick an HSK mock exam, lesson quiz, or review quiz above; results
              are stored in your browser&apos;s IndexedDB and included in JSON backups.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {recentAttempts.map((a, idx) => {
                const tone = scoreTone(a.scorePct);
                return (
                  <li
                    key={a.id ?? `${a.quizId}-${a.takenAt}-${idx}`}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{a.quizTitle}</div>
                      <div className="text-[0.6875rem] text-[var(--ink-muted)]">
                        {formatAttemptDate(a.takenAt)} · {a.correct}/{a.total} correct ·{' '}
                        {formatDuration(a.durationSec)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold" style={{ color: tone.color }}>
                        {a.scorePct}%
                      </span>
                      <button
                        type="button"
                        onClick={() => startQuiz(a.quizId)}
                        className="px-3 py-2 min-h-11 inline-flex items-center rounded-xl border border-[var(--border)] text-xs font-medium hover:bg-[var(--surface-muted)]"
                      >
                        Retake
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    );
  }

  // --------------------------------------------------------------- results
  if (screen === 'results' && result) {
    const tone = scoreTone(result.scorePct);
    const attemptNumber = activeQuizAttempts.length;
    const bestScore = stats.bestByQuiz.get(activeQuiz.id) ?? result.scorePct;
    const isHskMock = isHskMockQuiz(activeQuiz);
    const reviewQuestions = reviewScope === 'all' ? activeQuiz.questions : missedQuestions;
    const isBook5Lesson =
      activeQuiz.kind === 'lesson' &&
      (activeQuiz.bookNumber === undefined || activeQuiz.bookNumber === 5);

    return (
      <div className="max-w-[640px] mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => handleBackToList(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold hover:bg-[var(--surface-muted)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            All quizzes
          </button>
          <div className="flex flex-wrap gap-2">
            {isBook5Lesson && onOpenReader && activeQuiz.lessonId && (
              <button
                type="button"
                onClick={() => onOpenReader(activeQuiz.lessonId!)}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold hover:bg-[var(--surface-muted)]"
              >
                <BookOpen className="w-3.5 h-3.5" />
                Open Reader 课文
              </button>
            )}
            {activeQuiz.kind === 'review' && onOpenReview && activeQuiz.reviewId && (
              <button
                type="button"
                onClick={() => onOpenReview(activeQuiz.reviewId as UnitReviewData['id'])}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold hover:bg-[var(--surface-muted)]"
              >
                <PenTool className="w-3.5 h-3.5" />
                Open review drills
              </button>
            )}
          </div>
        </div>

        {saveError && (
          <div className="rounded-xl border border-[var(--amber)] bg-[var(--amber-soft)] px-4 py-3 text-xs text-[var(--ink)]">
            {saveError}
          </div>
        )}

        {/* Score hero */}
        <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-5 editorial-sheet">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div
              className="w-28 h-28 rounded-full shrink-0 flex items-center justify-center mx-auto sm:mx-0"
              style={{
                background: `conic-gradient(${tone.color} ${Math.round((Math.max(0, Math.min(100, result.scorePct)) / 100) * 360)}deg, var(--surface-muted) 0deg)`,
              }}
              role="img"
              aria-label={`Score ${result.scorePct} percent`}
            >
              <div className="w-[88px] h-[88px] rounded-full bg-[var(--surface)] flex flex-col items-center justify-center">
                <span className="font-mono text-2xl font-bold leading-none">{result.scorePct}%</span>
                <span className="text-[0.6875rem] text-[var(--ink-muted)] mt-1">
                  {formatCount(result.correct)}/{formatCount(result.total)}
                </span>
              </div>
            </div>
            <div className="flex-1 min-w-0 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold"
                  style={{ backgroundColor: 'var(--surface-muted)', color: tone.color }}
                >
                  <Trophy className="w-3.5 h-3.5" />
                  {tone.label}
                </span>
                {isHskMock && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--seal-soft)] text-[var(--seal-text)]">
                    <Award className="w-3.5 h-3.5" />
                    {sessionMode === 'exam' ? 'Exam Mode · 模考模式' : 'Study Mode · 练习模式'}
                  </span>
                )}
                <SealStamp
                  label={result.scorePct === 100 ? '满分' : result.scorePct >= 80 ? '优秀' : '完成'}
                  size="md"
                  animate
                />
              </div>
              <h1 className="text-xl sm:text-2xl font-bold mt-2">{activeQuiz.title}</h1>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">{activeQuiz.subtitle}</p>
              {isHskMock && activeQuiz.hskLevelLabel && (
                <p className="text-[0.6875rem] text-[var(--ink-muted)] mt-0.5">{activeQuiz.hskLevelLabel}</p>
              )}
              <div className="flex flex-wrap justify-center sm:justify-start gap-x-4 gap-y-1 mt-3 text-xs text-[var(--ink-muted)]">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--jade-text)]" />
                  {formatCount(result.correct)} of {formatCount(result.total)} correct
                </span>
                {resultMeta && (
                  <>
                    <span className="inline-flex items-center gap-1">
                      <Timer className="w-3.5 h-3.5" />
                      {formatDuration(resultMeta.durationSec)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <GraduationCap className="w-3.5 h-3.5" />
                      Attempt {formatCount(attemptNumber || 1)} · Best {bestScore}%
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={() =>
                startQuiz(
                  activeQuiz.id,
                  undefined,
                  true,
                  isHskMock ? sessionMode : undefined
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-11 rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold hover:opacity-95"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {isHskMock && sessionMode === 'exam' ? 'Retake exam' : 'Retry quiz'}
            </button>
            {isHskMock && (
              <button
                type="button"
                onClick={() =>
                  startQuiz(activeQuiz.id, undefined, true, sessionMode === 'exam' ? 'study' : 'exam')
                }
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-11 rounded-xl border border-[var(--seal)] text-[var(--seal-text)] text-xs font-semibold hover:bg-[var(--seal-soft)]"
              >
                {sessionMode === 'exam' ? (
                  <>
                    <BookOpen className="w-3.5 h-3.5" />
                    Practice Study Mode
                  </>
                ) : (
                  <>
                    <Timer className="w-3.5 h-3.5" />
                    Start Exam Mode
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleBackToList(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-11 rounded-xl border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-muted)]"
            >
              <ListChecks className="w-3.5 h-3.5" />
              Back to all quizzes
            </button>
            {missedLexemeIds.length > 0 && (
              <button
                type="button"
                onClick={handleAddMissedToFsrs}
                disabled={fsrsAdded !== null}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-11 rounded-xl border border-[var(--seal)] text-[var(--seal-text)] text-xs font-semibold hover:bg-[var(--seal-soft)] disabled:opacity-60 disabled:cursor-default"
              >
                <Target className="w-3.5 h-3.5" />
                {fsrsAdded !== null
                  ? `Added ${formatCount(fsrsAdded)} missed word${fsrsAdded === 1 ? '' : 's'} to FSRS`
                  : `Add ${formatCount(missedLexemeIds.length)} missed word${missedLexemeIds.length === 1 ? '' : 's'} to FSRS`}
              </button>
            )}
          </div>
          <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2.5 text-xs text-[var(--ink-muted)]">
            {examMode ? (
              <span>
                Exam Mode: automatic FSRS scheduling is paused so timed mock attempts do not alter
                your daily intervals. Use &ldquo;Add missed words to FSRS&rdquo; above if you want
                to enroll missed items manually.
              </span>
            ) : settings.fsrsQuizBridge ? (
              fsrsBridgeResult !== null && fsrsBridgeResult > 0 ? (
                <span>
                  FSRS bridge: updated {formatCount(fsrsBridgeResult)} linked card
                  {fsrsBridgeResult === 1 ? '' : 's'} (correct → Good, missed → Again). Turn this
                  off in Settings.
                </span>
              ) : (
                <span>
                  FSRS bridge is on: linked cards receive Good (correct) or Again (missed) for this
                  attempt. Turn it off in Settings.
                </span>
              )
            ) : (
              <span>
                FSRS bridge is off in Settings. Quiz outcomes do not change card scheduling.
              </span>
            )}
          </div>
        </section>

        {/* HSK 300-point scorecard */}
        {isHskMock && hskBreakdown && (
          <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold flex items-center gap-2">
                <Award className="w-4 h-4 text-[var(--seal-text)]" />
                HSK 300-Point Scorecard · 模拟成绩单
              </h2>
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                  hskBreakdown.passed
                    ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                    : 'bg-[var(--seal-soft)] text-[var(--seal-text)]'
                }`}
              >
                {hskBreakdown.passed ? 'Pass · 通过 (≥180)' : 'Below 180 · 继续练习'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[hskBreakdown.listening, hskBreakdown.reading, hskBreakdown.writing].map((sec) => {
                const meta = HSK_SECTION_META[sec.section];
                return (
                  <div
                    key={sec.section}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[0.6875rem] font-semibold border ${meta.badgeClass}`}
                      >
                        {meta.zh} {meta.label}
                      </span>
                      <span className="font-mono text-[0.6875rem] text-[var(--ink-muted)]">
                        {formatCount(sec.correct)}/{formatCount(sec.total)} correct
                      </span>
                    </div>
                    <div className="font-mono text-2xl font-bold">
                      {formatCount(sec.scaled100)}
                      <span className="text-sm font-normal text-[var(--ink-muted)]"> /100</span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                      <div
                        className="h-full w-full rounded-full origin-left transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
                        style={{
                          transform: `scaleX(${Math.max(0, Math.min(1, sec.scaled100 / 100))})`,
                          backgroundColor: sec.scaled100 >= 60 ? 'var(--jade-fill)' : 'var(--seal-fill)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-[var(--seal)] bg-[var(--seal-soft)] px-4 py-3">
              <div>
                <div className="text-[0.6875rem] font-medium text-[var(--ink-muted)]">
                  Total · 总分
                </div>
                <div
                  className="font-mono text-2xl font-bold"
                  style={{ color: hskBreakdown.passed ? 'var(--jade-text)' : 'var(--seal-text)' }}
                >
                  {formatCount(hskBreakdown.total300)}
                  <span className="text-sm font-normal text-[var(--ink-muted)]"> /300</span>
                </div>
              </div>
              <div className="text-xs text-[var(--ink-muted)] sm:text-right sm:max-w-md">
                {hskBreakdown.passed
                  ? 'At or above the 180/300 HSK pass threshold. '
                  : 'Below the 180/300 HSK pass threshold: review the missed items below. '}
                Formative practice estimate tied to this app&apos;s Book 5 content, not an official
                CTI/HSK exam score.
              </div>
            </div>
          </section>
        )}

        {/* Skill breakdown */}
        <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
          <h2 className="text-base font-semibold">Skill Breakdown · 能力分布</h2>
          <div className="space-y-3">
            {result.bySkill.map((stat) => {
              const pct = stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0;
              const color =
                pct >= 80 ? 'var(--jade-fill)' : pct >= 50 ? 'var(--amber-fill)' : 'var(--seal-fill)';
              return (
                <div key={stat.skill} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium">{stat.skill}</span>
                    <span className="font-mono text-[var(--ink-muted)]">
                      {formatCount(stat.correct)}/{formatCount(stat.total)} · {pct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                    <div
                      className="h-full w-full rounded-full origin-left transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
                      style={{
                        transform: `scaleX(${Math.max(0, Math.min(1, pct / 100))})`,
                        backgroundColor: color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Missed / full review */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">
              {reviewScope === 'all'
                ? 'Full Review & Explanations · 全部题目解析'
                : 'Review & Explanations · 错题解析'}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setReviewScope('missed')}
                aria-pressed={reviewScope === 'missed'}
                className={`px-3 py-2 min-h-11 inline-flex items-center rounded-xl text-xs font-semibold border transition-colors ${
                  reviewScope === 'missed'
                    ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                    : 'bg-[var(--surface)] text-[var(--ink-muted)] border-[var(--border)] hover:text-[var(--ink)]'
                }`}
              >
                Missed ({formatCount(missedQuestions.length)})
              </button>
              <button
                type="button"
                onClick={() => setReviewScope('all')}
                aria-pressed={reviewScope === 'all'}
                className={`px-3 py-2 min-h-11 inline-flex items-center rounded-xl text-xs font-semibold border transition-colors ${
                  reviewScope === 'all'
                    ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                    : 'bg-[var(--surface)] text-[var(--ink-muted)] border-[var(--border)] hover:text-[var(--ink)]'
                }`}
              >
                All questions ({formatCount(activeQuiz.questions.length)})
              </button>
            </div>
          </div>
          {reviewQuestions.length === 0 ? (
            <div className="rounded-2xl border border-[var(--jade)] bg-[var(--jade-soft)] p-5 flex items-center gap-3">
              <CheckCircle2 className="w-6 h-6 text-[var(--jade-text)] shrink-0" />
              <div>
                <div className="font-semibold text-sm">Perfect score: 全部答对！</div>
                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                  Every answer was correct. Switch to All questions to review each item, or retake
                  the quiz later to confirm retention.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {reviewQuestions.map((q) => {
                const userAnswer = answers[q.id];
                const ok = Boolean(result.questionResults[q.id]);
                const zaojuMissed =
                  q.kind === 'zaoju' && !ok && userAnswer
                    ? evaluateZaojuQuizAnswer(
                        userAnswer,
                        q.zaojuTargetWord ?? '',
                        q.zaojuMinChars ?? 6
                      )
                    : null;
                const userDisplay = answerDisplay(q, userAnswer);
                const correctDisplay = correctAnswerDisplay(q);
                return (
                  <article
                    key={q.id}
                    className={`rounded-2xl bg-[var(--surface)] border p-4 sm:p-5 space-y-2.5 ${
                      ok ? 'border-[var(--border)]' : 'border-[var(--seal)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded-full bg-[var(--seal-soft)] text-[var(--seal-text)] text-[0.6875rem] font-semibold">
                        {q.skill}
                      </span>
                      <div className="flex items-center gap-2">
                        {q.hskPart && (
                          <span className="text-[0.6875rem] text-[var(--ink-muted)]">{q.hskPart}</span>
                        )}
                        {reviewScope === 'all' && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.6875rem] font-semibold ${
                              ok
                                ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                                : 'bg-[var(--seal-soft)] text-[var(--seal-text)]'
                            }`}
                          >
                            {ok ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <XCircle className="w-3 h-3" />
                            )}
                            {ok ? 'Correct' : 'Missed'}
                          </span>
                        )}
                        {reviewScope !== 'all' && q.lexemeId && (
                          <span className="text-[0.6875rem] text-[var(--ink-muted)]">
                            Linked to FSRS item
                          </span>
                        )}
                      </div>
                    </div>
                    {q.promptZh && (
                      <div className="font-hanzi text-2xl leading-snug">{q.promptZh}</div>
                    )}
                    <div className="text-sm font-medium leading-relaxed">{q.prompt}</div>
                    {q.passageText && (
                      <details className="text-xs text-[var(--ink-muted)]">
                        <summary className="cursor-pointer font-semibold text-[var(--ink)]">
                          Show passage {q.passageTitle ? `· ${q.passageTitle}` : ''}
                        </summary>
                        <div className="font-hanzi text-base leading-relaxed whitespace-pre-line mt-2 p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--ink)]">
                          {q.passageText}
                        </div>
                      </details>
                    )}
                    {q.detail && (
                      <div className="text-sm text-[var(--ink-muted)] leading-relaxed">
                        {q.detail}
                      </div>
                    )}
                    {q.kind === 'zaoju' && q.zaojuTargetWord && (
                      <div className="text-xs text-[var(--ink-muted)]">
                        Target word: <span className="font-hanzi text-base text-[var(--ink)]">{q.zaojuTargetWord}</span>
                        {q.zaojuMinChars ? ` · at least ${q.zaojuMinChars} Hanzi chars` : ''}
                      </div>
                    )}
                    {zaojuMissed && zaojuMissed.reasons.length > 0 && (
                      <ul className="text-xs text-[var(--seal-text)] space-y-1 list-disc pl-5">
                        {zaojuMissed.reasons.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl border border-[var(--seal)] bg-[var(--seal-soft)] px-3 py-2">
                        <div className="text-[0.6875rem] font-medium text-[var(--ink-muted)]">
                          Your answer
                        </div>
                        <div
                          className={`mt-0.5 font-semibold break-words ${
                            q.kind !== 'matching' && q.kind !== 'true-false' && hasHanzi(userDisplay)
                              ? 'font-hanzi text-base'
                              : ''
                          }`}
                        >
                          {userDisplay}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[var(--jade)] bg-[var(--jade-soft)] px-3 py-2">
                        <div className="text-[0.6875rem] font-medium text-[var(--ink-muted)]">
                          Correct answer
                        </div>
                        <div
                          className={`mt-0.5 font-semibold break-words ${
                            q.kind !== 'matching' &&
                            q.kind !== 'true-false' &&
                            hasHanzi(correctDisplay)
                              ? 'font-hanzi text-base'
                              : ''
                          }`}
                        >
                          {correctDisplay}
                        </div>
                      </div>
                    </div>
                    {q.kind === 'zaoju' && (q.zaojuModels ?? []).length > 0 && (
                      <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
                        <div className="font-semibold text-[var(--ink-muted)] mb-1">
                          Model sentences · 参考例句
                        </div>
                        <ul className="space-y-1">
                          {(q.zaojuModels ?? []).map((m, i) => (
                            <li key={i} className="font-hanzi text-base leading-snug">
                              {m}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <p className="text-sm leading-relaxed text-[var(--ink)]">{q.explanation}</p>
                    {!ok && q.lexemeId && (
                      <button
                        type="button"
                        disabled={addedFsrsIds.has(q.lexemeId)}
                        onClick={() => void handleAddSingleMissedToFsrs(q.lexemeId!)}
                        className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl border text-xs font-semibold transition-colors ${
                          addedFsrsIds.has(q.lexemeId)
                            ? 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)] cursor-default'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                        }`}
                      >
                        <BookmarkCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {addedFsrsIds.has(q.lexemeId) ? 'Added to FSRS ✓' : 'Add to FSRS'}
                        </span>
                      </button>
                    )}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
                      <span className="text-[0.6875rem] text-[var(--ink-muted)]">
                        Found this item ambiguous or wrong?
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleFlagQuestion(q)}
                        disabled={flags.some(
                          (f) => f.quizId === activeQuiz.id && f.questionId === q.id
                        )}
                        className="px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] text-[0.6875rem] font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] disabled:opacity-60"
                      >
                        {flags.some(
                          (f) => f.quizId === activeQuiz.id && f.questionId === q.id
                        )
                          ? 'Flagged for item review'
                          : 'Flag for item review'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  // ------------------------------------------------------------------ quiz
  if (!question) {
    return (
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-6 text-center space-y-3">
        <p className="text-sm text-[var(--ink-muted)]">Quiz session ended.</p>
        <button
          type="button"
          onClick={() => handleBackToList(true)}
          className="px-4 py-2.5 min-h-11 rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold"
        >
          Back to all quizzes
        </button>
      </div>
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
  const answeredCount = examMode ? examAnsweredCount : questionIndex + (isChecked ? 1 : 0);
  const progressPct = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;
  const hintVisible = questionPolicy.allowHint && Boolean(hintOpen[question.id]);
  const showHintButton = questionPolicy.allowHint && Boolean(question.hint) && !isChecked;
  const zaojuHanziCount = countHanzi(currentAnswer);
  const zaojuMinChars = question.zaojuMinChars ?? 6;
  const detailIsPrompt = question.kind === 'pinyin-to-hanzi' || question.kind === 'stroke';
  const sectionMeta = question.hskSection ? HSK_SECTION_META[question.hskSection] : null;

  return (
    <div className="max-w-[640px] xl:max-w-[1040px] mx-auto space-y-5">
      {/* Top navigation + progress */}
      {examMode ? (
        <div
          data-exam-bar
          className={`sticky z-20 rounded-2xl bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border)] shadow-[var(--shadow-subtle)] px-4 py-3 space-y-2.5 ${
            focusedStudy
              ? 'top-[calc(var(--safe-top)+0.5rem)]'
              : 'top-[var(--mobile-header-h)] shell-desktop:top-[calc(var(--safe-top)+0.5rem)]'
          } studio-glass-edge`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => handleBackToList(false)}
                aria-label="Exit exam"
                className="w-11 h-11 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] inline-flex items-center justify-center shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">{activeQuiz.title}</div>
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                  {sectionMeta && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[0.6875rem] font-bold ${sectionMeta.badgeClass}`}
                    >
                      {sectionMeta.zh} {sectionMeta.label}
                    </span>
                  )}
                  <span className="text-[0.6875rem] font-mono text-[var(--ink-muted)] tabular-nums">
                    Q {formatCount(questionIndex + 1)} / {formatCount(totalQuestions)} ·{' '}
                    {formatCount(examAnsweredCount)} answered
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
              <span
                role="timer"
                aria-label={`Time remaining ${formatClock(timeLeftSec ?? 0)}`}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl font-mono text-xs font-bold border tabular-nums ${
                  timeLeftSec !== null && timeLeftSec <= 120
                    ? 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                }`}
              >
                <Timer className="w-3.5 h-3.5" />
                {formatClock(timeLeftSec ?? 0)}
              </span>
              {confirmSubmit ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--seal)] bg-[var(--seal-soft)] px-2.5 py-1.5"
                >
                  <span className="text-[0.6875rem] font-semibold text-[var(--seal-text)]">
                    {formatCount(totalQuestions - examAnsweredCount)} unanswered — submit anyway?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmSubmit(false);
                      void finishQuiz();
                    }}
                    disabled={saving}
                    data-quiz-submit="exam-confirm"
                    className="min-h-[44px] px-3 py-2 rounded-lg bg-[var(--seal-fill)] text-white text-[0.6875rem] font-semibold disabled:opacity-60"
                  >
                    {saving ? 'Scoring…' : 'Yes, submit'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmSubmit(false)}
                    className="min-h-[44px] px-3 py-2 rounded-lg border border-[var(--seal)] text-[0.6875rem] font-semibold text-[var(--seal-text)] hover:bg-[var(--surface)]"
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-11 rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                >
                  <Award className="w-3.5 h-3.5" />
                  {saving ? 'Scoring…' : 'Submit Exam'}
                </button>
              )}
            </div>
          </div>
          <div className="h-[2px] w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
            <div
              className={`h-full w-full rounded-full origin-left transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none ${
                timeLeftSec !== null && timeLeftSec <= 120
                  ? 'bg-[var(--seal-fill)]'
                  : 'bg-[var(--accent-fill)]'
              }`}
              style={{ transform: `scaleX(${Math.max(0, Math.min(1, progressPct / 100))})` }}
              role="progressbar"
              aria-label="Quiz progress"
              aria-valuemin={0}
              aria-valuemax={totalQuestions}
              aria-valuenow={answeredCount}
            />
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => handleBackToList(false)}
              aria-label="Close quiz"
              className="w-11 h-11 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] inline-flex items-center justify-center shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">{activeQuiz.title}</div>
              <div className="text-xs text-[var(--ink-muted)] tabular-nums">
                Question {formatCount(questionIndex + 1)} of {formatCount(totalQuestions)}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setManualFocus((v) => !v)}
              aria-pressed={manualFocus}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-11 rounded-xl border text-xs font-semibold transition-colors ${
                manualFocus
                  ? 'bg-[var(--ink)] border-[var(--ink)] text-[var(--bg)]'
                  : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              {manualFocus ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span>Focus</span>
            </button>
            {Boolean(activeQuiz.timeLimitSec) && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl font-mono text-xs font-semibold border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]">
                <Timer className="w-3.5 h-3.5" />
                Study Mode
              </span>
            )}
          </div>
        </div>
      )}

      {!examMode && (
        <div className="h-[2px] w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
          <div
            className="h-full w-full rounded-full origin-left transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none bg-[var(--accent-fill)]"
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, progressPct / 100))})` }}
            role="progressbar"
            aria-label="Quiz progress"
            aria-valuemin={0}
            aria-valuemax={totalQuestions}
            aria-valuenow={answeredCount}
          />
        </div>
      )}

          {/* Confirm abandon quiz inline banner */}
          {confirmAbandon && (
            <div
              role="alertdialog"
              aria-label="Leave quiz confirmation"
              className="rounded-xl border border-[var(--amber)] bg-[var(--amber-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink)]"
            >
              <span className="font-medium">
                Leave this quiz? Your {formatCount(examAnsweredCount)} saved answer
                {examAnsweredCount === 1 ? '' : 's'} will be cleared.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmAbandon(false)}
                  className="min-h-[44px] px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] font-semibold"
                >
                  Keep going
                </button>
                <button
                  type="button"
                  onClick={() => handleBackToList(true)}
                  className="min-h-[44px] px-3 rounded-xl bg-[var(--seal-fill)] text-white font-semibold"
                >
                  Leave quiz
                </button>
              </div>
            </div>
          )}

          {/* Compact mobile/tablet question map + clean desktop navigator */}
          {examMode && (
            <ExamQuestionMap
              items={activeQuiz.questions.map((q, idx) => ({
                id: q.id,
                index: idx,
                answered: isQuestionAnswered(q, answers[q.id], scramblePicks[q.id]),
              }))}
              currentIndex={questionIndex}
              examMode={examMode}
              onSelect={goToQuestion}
            />
          )}

          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_280px] gap-5 items-start">
          <div className="min-w-0 space-y-5">
          <section key={question.id} className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-5 sm:p-6 space-y-5 card-swap-enter editorial-sheet">
            {/* HSK section banner + part badge */}
            {(sectionMeta || question.hskPart) && (
              <div className="flex flex-wrap items-center gap-2">
                {sectionMeta && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${sectionMeta.badgeClass}`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    {sectionMeta.label} · {sectionMeta.zh}
                  </span>
                )}
                {question.hskPart && (
                  <span className="px-2.5 py-1 rounded-lg bg-[var(--surface-muted)] text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
                    {question.hskPart}
                  </span>
                )}
              </div>
            )}

            {/* Question header */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--surface-muted)] text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
                  {question.skill}
                </span>
                <h1
                  ref={questionHeadingRef}
                  tabIndex={-1}
                  className="text-lg sm:text-xl font-bold mt-2.5 leading-snug outline-none"
                >
                  {question.prompt}
                </h1>
              </div>
              {question.audioText && questionPolicy.allowAudio && (
                <div className="shrink-0 flex flex-col items-end gap-1">
                  <button
                    type="button"
                    onClick={() => void handlePlayAudio()}
                    disabled={audioExhausted}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                      speaking
                        ? 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]'
                        : 'border-[var(--border)] hover:bg-[var(--surface-muted)]'
                    }`}
                    aria-label={
                      audioExhausted
                        ? 'No audio plays left'
                        : speaking
                          ? 'Audio playing, replay'
                          : 'Play audio'
                    }
                  >
                    <Volume2 className="w-4 h-4" />
                    <span className="hidden sm:inline">
                      {speaking ? 'Playing…' : audioExhausted ? 'No plays left' : 'Listen'}
                    </span>
                  </button>
                  {audioLimit !== undefined && (
                    <span
                      className={`text-[0.6875rem] font-mono ${
                        audioExhausted ? 'text-[var(--seal-text)] font-semibold' : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      Plays left: {Math.max(0, audioLimit - audioUsed)} / {audioLimit}
                    </span>
                  )}
                </div>
              )}
            </div>

            {audioError && questionPolicy.allowAudio && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--seal)]/40 bg-[var(--seal-soft)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--seal-text)]"
              >
                <span>{audioError}</span>
                {!audioExhausted && (
                  <button
                    type="button"
                    onClick={() => void handlePlayAudio()}
                    className="min-h-[44px] px-3 rounded-xl bg-[var(--seal-fill)] text-white font-semibold"
                  >
                    Retry audio
                  </button>
                )}
              </div>
            )}

        {/* Passage context (reading comprehension) */}
        {question.passageText && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-2">
            {question.passageTitle && (
              <div className="text-xs font-semibold text-[var(--seal-text)]">
                {question.passageTitle}
              </div>
            )}
            <div className="font-hanzi text-lg leading-relaxed whitespace-pre-line">
              {question.passageText}
            </div>
          </div>
        )}

        {question.promptZh && (
          <div className="font-hanzi text-3xl sm:text-4xl leading-snug tracking-wide">
            {question.promptZh}
          </div>
        )}

        {question.detail && (
          <div
            className={`rounded-xl bg-[var(--bg)] border border-[var(--border)] px-4 py-3 leading-relaxed ${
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

        {/* Hint */}
        {showHintButton && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() =>
                setHintOpen((prev) => ({ ...prev, [question.id]: !prev[question.id] }))
              }
              aria-expanded={hintVisible}
              className="inline-flex items-center gap-1.5 px-2 py-2 min-h-11 text-xs font-semibold text-[var(--amber-text)] hover:underline"
            >
              <Lightbulb className="w-3.5 h-3.5" />
              {hintVisible ? 'Hide hint' : 'Show hint'}
            </button>
            {hintVisible && question.hint && (
              <div className="quiz-fade-in rounded-xl border border-[var(--amber)] bg-[var(--amber-soft)] px-3.5 py-2.5 text-xs text-[var(--ink)]">
                {question.hint}
              </div>
            )}
          </div>
        )}

        {/* Answer area: MCQ (unlabeled Picture-Match tiles when optionVisuals present) */}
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
                    return (
                      <button
                        key={`${opt}-${idx}`}
                        type="button"
                        data-quiz-option={idx}
                        disabled={isChecked}
                        aria-pressed={selected}
                        onClick={() => handleSelectOption(opt)}
                        className={`w-full flex items-center gap-3 text-left px-4 py-3 min-h-11 rounded-xl border transition-colors disabled:cursor-default ${
                          isRightOption
                            ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
                            : isWrongPick
                              ? 'border-[var(--seal)] bg-[var(--seal-soft)]'
                              : selected
                                ? 'border-[var(--ink)] bg-[var(--surface-muted)]'
                                : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)] hover:bg-[var(--surface-muted)]'
                        }`}
                      >
                        <span
                          className={`w-6 h-6 shrink-0 rounded-full border flex items-center justify-center text-[0.6875rem] font-mono font-semibold ${
                            isRightOption
                              ? 'border-[var(--jade-fill)] bg-[var(--jade-fill)] text-white'
                              : isWrongPick
                                ? 'border-[var(--seal-fill)] bg-[var(--seal-fill)] text-white'
                                : selected
                                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--bg)]'
                                  : 'border-[var(--border)] text-[var(--ink-muted)]'
                          }`}
                        >
                          {String.fromCharCode(65 + idx)}
                        </span>
                        <span className={hasHanzi(opt) ? 'font-hanzi text-lg leading-snug' : 'text-sm leading-snug'}>
                          {opt}
                        </span>
                        {isRightOption && (
                          <CheckCircle2 className="w-4 h-4 ml-auto text-[var(--jade-text)] shrink-0" />
                        )}
                        {isWrongPick && (
                          <XCircle className="w-4 h-4 ml-auto text-[var(--seal-text)] shrink-0" />
                        )}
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
                      className={`relative flex flex-col items-center justify-center gap-2 px-3 py-4 min-h-[88px] rounded-2xl border-2 transition-colors disabled:cursor-default ${
                        isRightOption
                          ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
                          : isWrongPick
                            ? 'border-[var(--seal)] bg-[var(--seal-soft)]'
                            : selected
                              ? 'border-[var(--ink)] bg-[var(--surface-muted)]'
                              : 'border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--seal)]'
                      }`}
                    >
                      <span
                        className={`absolute top-2.5 left-2.5 w-6 h-6 rounded-full border flex items-center justify-center text-[0.6875rem] font-mono font-semibold ${
                          isRightOption
                            ? 'border-[var(--jade-fill)] bg-[var(--jade-fill)] text-white'
                            : isWrongPick
                              ? 'border-[var(--seal-fill)] bg-[var(--seal-fill)] text-white'
                              : selected
                                ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--bg)]'
                                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]'
                        }`}
                      >
                        {String.fromCharCode(65 + idx)}
                      </span>
                      {isRightOption && (
                        <CheckCircle2 className="w-4 h-4 absolute top-2.5 right-2.5 text-[var(--jade-text)]" />
                      )}
                      {isWrongPick && (
                        <XCircle className="w-4 h-4 absolute top-2.5 right-2.5 text-[var(--seal-text)]" />
                      )}
                      <span className="text-4xl leading-none select-none" aria-hidden="true">
                        {visual?.glyph}
                      </span>
                      {isChecked && (
                        <span className="font-hanzi text-lg leading-snug font-semibold">{opt}</span>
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
                  className={`flex flex-col items-center justify-center gap-0.5 px-4 py-4 min-h-11 rounded-xl border transition-colors disabled:cursor-default ${
                    isRightOption
                      ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
                      : isWrongPick
                        ? 'border-[var(--seal)] bg-[var(--seal-soft)]'
                        : selected
                          ? 'border-[var(--ink)] bg-[var(--surface-muted)]'
                          : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  <span className="font-hanzi text-xl font-bold">{opt.zh}</span>
                  <span className="text-xs text-[var(--ink-muted)]">{opt.en}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Answer area: Sentence scramble */}
        {question.kind === 'scramble' && (
          <div className="space-y-3">
            <div className="text-xs font-semibold text-[var(--ink-muted)]">
              Your sentence · 你的句子
            </div>
            <div className="min-h-[60px] rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] p-3 flex flex-wrap items-center gap-2">
              {picks.length === 0 && (
                <span className="text-xs text-[var(--ink-muted)]">
                  Tap the tiles below in the correct order.
                </span>
              )}
              {picks.map((chunkIdx) => (
                <button
                  key={`picked-${chunkIdx}`}
                  type="button"
                  disabled={isChecked}
                  onClick={() => handleUnpickChunk(chunkIdx)}
                  aria-label={`Remove tile ${question.chunks?.[chunkIdx] ?? ''}`}
                  className="px-3 py-1.5 min-h-11 inline-flex items-center rounded-lg border border-[var(--seal)] bg-[var(--seal-soft)] font-hanzi text-lg leading-snug disabled:cursor-default"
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
                    className={`px-3 py-2 min-h-11 rounded-xl border font-hanzi text-lg leading-snug transition-colors ${
                      used
                        ? 'border-[var(--border)] bg-[var(--surface-muted)] text-[var(--ink-muted)] opacity-45'
                        : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    {chunk}
                  </button>
                );
              })}
            </div>
            {picks.length > 0 && !isChecked && (
              <button
                type="button"
                onClick={handleResetScramble}
                className="inline-flex items-center gap-1.5 px-2 py-2 min-h-11 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset tiles
              </button>
            )}
          </div>
        )}

        {/* Answer area: Matching (pairs) */}
        {question.kind === 'matching' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--ink-muted)]">
                Tap a word on the left, then tap its match on the right. Tap a paired word or a
                paired match to unpair it.
              </p>
              {(Object.keys(matchingMap).length > 0 || selectedLeftId) && !isChecked && (
                <button
                  type="button"
                  onClick={handleResetMatching}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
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
                      : 'border-[var(--seal)] bg-[var(--seal-soft)]'
                    : selected
                      ? 'border-[var(--seal)] bg-[var(--seal-soft)] ring-1 ring-[var(--seal)]'
                      : paired
                        ? 'border-[var(--jade)] bg-[var(--surface-muted)]'
                        : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)] hover:bg-[var(--surface-muted)]';
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-quiz-match-left={p.id}
                      disabled={isChecked}
                      aria-pressed={selected}
                      onClick={() => handleMatchingLeft(p.id)}
                      className={`w-full flex items-center gap-2.5 text-left px-3.5 py-2.5 min-h-11 rounded-xl border transition-colors disabled:cursor-default ${leftClass}`}
                    >
                      <span
                        className={`w-6 h-6 shrink-0 rounded-full border flex items-center justify-center text-[0.6875rem] font-mono font-semibold ${
                          paired
                            ? 'border-[var(--jade-fill)] bg-[var(--jade-fill)] text-white'
                            : selected
                              ? 'border-[var(--seal-fill)] bg-[var(--seal-fill)] text-white'
                              : 'border-[var(--border)] text-[var(--ink-muted)]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={
                            hasHanzi(p.left)
                              ? 'font-hanzi text-lg leading-snug block'
                              : 'text-sm leading-snug block'
                          }
                        >
                          {p.left}
                        </span>
                        {p.leftSub && (
                          <span className="block text-[0.6875rem] text-[var(--ink-muted)] font-mono">
                            {p.leftSub}
                          </span>
                        )}
                      </span>
                      {paired && (
                        <span className="text-[0.6875rem] text-[var(--jade-text)] font-semibold truncate max-w-[45%]">
                          {assigned}
                        </span>
                      )}
                      {isChecked &&
                        (correctAfter ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--jade-text)] shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 text-[var(--seal-text)] shrink-0" />
                        ))}
                    </button>
                  );
                })}
              </div>
              {/* Right column (deterministically shuffled) */}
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
                      : 'border-[var(--seal)] bg-[var(--seal-soft)]'
                    : paired
                      ? 'border-[var(--jade)] bg-[var(--surface-muted)]'
                      : selectedLeftId
                        ? 'border-[var(--seal)] bg-[var(--surface)] hover:bg-[var(--seal-soft)]'
                        : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)] hover:bg-[var(--surface-muted)]';
                  return (
                    <button
                      key={`${right}-${idx}`}
                      type="button"
                      data-quiz-match-right={idx}
                      disabled={isChecked}
                      onClick={() => handleMatchingRight(right)}
                      className={`w-full flex items-center gap-2.5 text-left px-3.5 py-2.5 min-h-11 rounded-xl border transition-colors disabled:cursor-default ${rightClass}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`w-6 h-6 shrink-0 rounded-full border flex items-center justify-center text-[0.6875rem] font-mono font-semibold ${
                          paired
                            ? 'border-[var(--jade-fill)] bg-[var(--jade-fill)] text-white'
                            : 'border-[var(--border)] text-[var(--ink-muted)]'
                        }`}
                      >
                        {paired ? ownerIndex + 1 : ''}
                      </span>
                      <span className="min-w-0 flex-1 text-sm leading-snug">{right}</span>
                      {isChecked &&
                        (correctAfter ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--jade-text)] shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 text-[var(--seal-text)] shrink-0" />
                        ))}
                    </button>
                  );
                })}
              </div>
            </div>
            {isChecked && (
              <div className="quiz-fade-in rounded-xl border border-[var(--jade)] bg-[var(--jade-soft)] px-3.5 py-2.5 text-xs">
                <div className="font-semibold text-[var(--jade-text)] mb-1">
                  Expected pairs · 正确配对
                </div>
                <ul className="space-y-0.5">
                  {matchingPairs.map((p) => (
                    <li key={p.id}>
                      <span className="font-hanzi text-base">{p.left}</span> → {p.right}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Answer area: Pinyin → Hanzi (strict dictation, typed or handwritten) */}
        {question.kind === 'pinyin-to-hanzi' && (
          <div className="space-y-3">
            <div
              className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--surface-muted)] p-1"
              role="tablist"
              aria-label="Answer input method"
            >
              <button
                type="button"
                role="tab"
                aria-selected={pinyinMode === 'type'}
                onClick={() => handlePinyinModeChange('type')}
                disabled={isChecked}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-11 rounded-lg text-xs font-semibold transition-colors disabled:cursor-default ${
                  pinyinMode === 'type'
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-[var(--shadow-subtle)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" />
                Type Hanzi 键盘
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={pinyinMode === 'write'}
                onClick={() => handlePinyinModeChange('write')}
                disabled={isChecked}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-11 rounded-lg text-xs font-semibold transition-colors disabled:cursor-default ${
                  pinyinMode === 'write'
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-[var(--shadow-subtle)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                Write Strokes 手写
              </button>
            </div>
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
                  className="w-full px-4 py-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] font-hanzi text-2xl tracking-wide text-center focus:border-[var(--seal)] disabled:opacity-75"
                />
                {LATIN_RE.test(currentAnswer) && (
                  <p role="alert" className="flex items-start gap-1.5 text-xs font-semibold text-[var(--seal-text)]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    Hanzi characters required: Pinyin is not accepted here.
                  </p>
                )}
                <p className="text-[0.6875rem] text-[var(--ink-muted)]">
                  Ignores spaces &amp; punctuation · Accepts valid 儿 variants · Hanzi only
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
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
                <p className="text-[0.6875rem] text-[var(--ink-muted)] text-center">
                  {strokeSummary
                    ? strokeSummaryLabel(strokeSummary)
                    : `Write the ${Array.from(question.answer).length === 1 ? 'character' : 'characters'} from memory. Complete the strokes to enable checking.`}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Answer area: Stroke writing (canvas recall) */}
        {question.kind === 'stroke' && (
          <div className="flex flex-col items-center gap-2">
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
                    : 'text-[var(--seal-text)] font-medium'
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
              className="w-full px-4 py-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] font-hanzi text-2xl tracking-wide text-center focus:border-[var(--seal)] disabled:opacity-75"
            />
            <p className="text-[0.6875rem] text-[var(--ink-muted)]">
              Ignores spaces &amp; punctuation · Accepts valid 儿 &amp; Pinyin variants
            </p>
          </div>
        )}

        {/* Answer area: Zaoju (sentence creation) */}
        {question.kind === 'zaoju' && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--amber)] bg-[var(--amber-soft)] text-xs font-semibold text-[var(--amber-text)]">
                <BookmarkCheck className="w-3.5 h-3.5" />
                Must include:{' '}
                <span className="font-hanzi text-base">{question.zaojuTargetWord}</span>
              </span>
              <span className="text-[0.6875rem] font-mono text-[var(--ink-muted)]">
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
              className="w-full px-4 py-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] font-hanzi text-xl leading-relaxed focus:border-[var(--seal)] disabled:opacity-75 resize-y"
            />
            <p className="text-[0.6875rem] text-[var(--ink-muted)]">
              Write at least {zaojuMinChars} Hanzi characters and include the target word. Grammar
              and usage tips are checked when you check your answer.
            </p>
            {isChecked && zaojuEvaluation && (
              <div
                className={`quiz-fade-in rounded-xl border px-3.5 py-3 text-xs space-y-2 ${
                  zaojuEvaluation.ok
                    ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
                    : 'border-[var(--seal)] bg-[var(--seal-soft)]'
                }`}
              >
                {zaojuEvaluation.reasons.length > 0 && (
                  <ul className="space-y-1 text-[var(--seal-text)] list-disc pl-5">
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
                        <li key={i} className="font-hanzi text-base leading-snug">
                          {m}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Study Mode feedback */}
        {!examMode && isChecked && (
          <div
            role="status"
            aria-live="polite"
            className={`quiz-fade-in rounded-xl border px-4 py-3.5 space-y-2 ${
              isCorrect
                ? 'border-[var(--jade)]/35 bg-[var(--jade-soft)]'
                : 'border-[var(--seal)]/35 bg-[var(--seal-soft)]'
            }`}
          >
            <div
              className="flex items-center gap-2 text-sm font-bold"
              style={{ color: isCorrect ? 'var(--jade-text)' : 'var(--seal-text)' }}
            >
              {isCorrect ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0" />
              )}
              {isCorrect
                ? 'Correct! 答对了'
                : 'Not quite: review the answer below. 再想想'}
            </div>
            {!isCorrect && (
              <div className="text-xs">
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
              <p className="text-sm leading-relaxed text-[var(--ink)]">{question.explanation}</p>
            )}
          </div>
        )}
      </section>

      {/* Bottom action bar */}
      {examMode ? (
        <div
          className={`sticky z-10 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 flex flex-wrap items-center justify-between gap-2 shadow-[var(--shadow-subtle)] shell-desktop:bottom-[calc(0.75rem+var(--safe-bottom))] ${
            focusedStudy
              ? 'bottom-[calc(0.75rem+var(--safe-bottom))]'
              : 'bottom-[calc(var(--mobile-nav-h)+0.75rem)]'
          } kb-open:bottom-[calc(var(--kb-inset)+0.75rem)]`}
        >
          <button
            type="button"
            onClick={() => goToQuestion(questionIndex - 1)}
            disabled={questionIndex === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-11 rounded-xl border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Previous
          </button>
          <div className="text-[0.6875rem] text-[var(--ink-muted)] font-mono text-center">
            {formatCount(examAnsweredCount)}/{formatCount(totalQuestions)} answered
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => goToQuestion(questionIndex + 1)}
              disabled={isLastQuestion}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-11 rounded-xl border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-45 disabled:cursor-not-allowed"
            >
              Next
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={requestExamSubmit}
              disabled={saving}
              data-quiz-submit="exam"
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 min-h-11 rounded-xl text-xs font-semibold hover:opacity-95 disabled:opacity-60 ${
                confirmSubmit
                  ? 'bg-[var(--seal-fill)] text-white ring-2 ring-[var(--seal)] ring-offset-1 ring-offset-[var(--surface)]'
                  : 'bg-[var(--seal-fill)] text-white'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              {saving
                ? 'Scoring exam…'
                : confirmSubmit
                  ? `Confirm Submit (${formatCount(totalQuestions - examAnsweredCount)} blank)`
                  : 'Submit Exam'}
            </button>
            {confirmSubmit && (
              <button
                type="button"
                onClick={() => setConfirmSubmit(false)}
                className="px-3.5 py-2.5 min-h-11 rounded-xl border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-muted)]"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      ) : (
        <div
          className={`sticky z-10 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 flex flex-wrap items-center justify-between gap-2 shadow-[var(--shadow-subtle)] shell-desktop:bottom-[calc(0.75rem+var(--safe-bottom))] ${
            focusedStudy
              ? 'bottom-[calc(0.75rem+var(--safe-bottom))]'
              : 'bottom-[calc(var(--mobile-nav-h)+0.75rem)]'
          } kb-open:bottom-[calc(var(--kb-inset)+0.75rem)]`}
        >
          <div className="text-[0.6875rem] text-[var(--ink-muted)] font-mono">
            {isLastQuestion
              ? 'Last question · checking shows explanations'
              : `Question ${formatCount(questionIndex + 1)} / ${formatCount(totalQuestions)}`}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isChecked ? (
              <>
                <button
                  type="button"
                  onClick={handleReveal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-11 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]"
                >
                  Show answer
                </button>
                <button
                  type="button"
                  onClick={handleCheck}
                  disabled={!canCheck}
                  data-quiz-check="study"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-11 rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Check answer
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void handleAdvance()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-11 rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60"
              >
                {saving ? (
                  'Scoring…'
                ) : isLastQuestion ? (
                  <>
                    <Trophy className="w-3.5 h-3.5" />
                    See results
                  </>
                ) : (
                  <>
                    Next question
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
          </div>

          {/* xl Question Navigator */}
          <aside
            aria-label="Question navigator"
            className="hidden xl:block xl:sticky xl:top-[calc(var(--safe-top)+6rem)] rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[var(--ink-muted)]">Questions</div>
              <div className="text-xs font-mono font-semibold tabular-nums text-[var(--ink-muted)]">
                {formatCount(answeredCount)}/{formatCount(totalQuestions)}
              </div>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {activeQuiz.questions.map((qItem, idx) => {
                const isCurrent = idx === questionIndex;
                const isItemChecked = !examMode && Boolean(checkedIds[qItem.id]);
                const isItemAnswered = isQuestionAnswered(
                  qItem,
                  answers[qItem.id],
                  scramblePicks[qItem.id]
                );
                const isItemCorrect = isItemChecked && Boolean(checkedOutcomes[qItem.id]);
                const stateLabel = isItemChecked
                  ? isItemCorrect
                    ? 'checked correct'
                    : 'checked wrong'
                  : isItemAnswered
                    ? 'answered'
                    : 'unanswered';
                const stateClass = isItemChecked
                  ? isItemCorrect
                    ? 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]'
                    : 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)]'
                  : isItemAnswered
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--accent)]';
                return (
                  <button
                    key={qItem.id}
                    type="button"
                    onClick={() => goToQuestion(idx)}
                    aria-current={isCurrent ? 'step' : undefined}
                    aria-label={`Question ${idx + 1}: ${stateLabel}${isCurrent ? ' (current)' : ''}`}
                    className={`min-w-[44px] min-h-[44px] rounded-xl border text-xs font-mono font-semibold transition-colors ${stateClass} ${
                      isCurrent
                        ? isItemChecked
                          ? 'ring-2 ring-[var(--ink)] ring-offset-1 ring-offset-[var(--surface)]'
                          : 'ring-2 ring-[var(--accent)] border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : ''
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </aside>
          </div>
    </div>
  );
}
