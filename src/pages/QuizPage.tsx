import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CircleHelp,
  Clock,
  GraduationCap,
  Lightbulb,
  ListChecks,
  PenTool,
  RotateCcw,
  Sparkles,
  Target,
  Timer,
  Trophy,
  Volume2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BOOK5_UNITS } from '../data/curriculum.ts';
import {
  ALL_QUESTION_PROMPTS,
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
  listItemFlags,
  logStudyActivity,
  saveItemFlag,
  saveQuizAttempt,
  trackWordTap,
  type AppSettings,
  type ItemFlagRecord,
} from '../lib/db.ts';
import {
  computeItemStats,
  computeQuizResult,
  quizRatingForScore,
  type Quiz,
  type QuizAttemptRecord,
  type QuizQuestion,
  type QuizResult,
} from '../lib/quizEngine.ts';
import type { UnitReviewData } from '../types/curriculum.ts';

interface QuizPageProps {
  initialQuizId?: string;
  settings: AppSettings;
  onRefreshData: () => void;
  onOpenReader?: (lessonId: string) => void;
  onOpenReview?: (reviewId: UnitReviewData['id']) => void;
  onQuizChange?: (quizId?: string) => void;
}

type QuizFilter = 'all' | 'lesson' | 'review';

const HANZI_RE = /[\u3400-\u9fff]/;

function hasHanzi(text: string): boolean {
  return HANZI_RE.test(text);
}

function formatDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

function formatAttemptDate(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${d.toLocaleTimeString(
    undefined,
    { hour: '2-digit', minute: '2-digit' }
  )}`;
}

function scoreTone(pct: number): { color: string; label: string } {
  if (pct >= 85) return { color: 'var(--jade)', label: 'Strong mastery' };
  if (pct >= 65) return { color: 'var(--amber)', label: 'Solid — review misses' };
  return { color: 'var(--seal)', label: 'Needs more practice' };
}

function answerDisplay(question: QuizQuestion, raw: string | undefined): string {
  if (raw === undefined || raw.trim() === '') return '— skipped / not answered';
  if (question.kind === 'true-false') return raw === 'true' ? 'True 正确' : 'False 错误';
  return raw;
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
  settings,
  onRefreshData,
  onOpenReader,
  onOpenReview,
  onQuizChange,
}: QuizPageProps) {
  const initialValidQuizId =
    initialQuizId && QUIZ_BY_ID.has(initialQuizId) ? initialQuizId : null;
  const [screen, setScreen] = useState<'list' | 'quiz' | 'results'>(
    initialValidQuizId ? 'quiz' : 'list'
  );
  const [activeQuizId, setActiveQuizId] = useState<string | null>(initialValidQuizId);
  const [activeVariant, setActiveVariant] = useState(0);
  const [filter, setFilter] = useState<QuizFilter>('all');
  const [attempts, setAttempts] = useState<QuizAttemptRecord[]>([]);
  const [flags, setFlags] = useState<ItemFlagRecord[]>([]);
  const attemptsRef = useRef<QuizAttemptRecord[]>([]);

  // Active quiz session state
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [scramblePicks, setScramblePicks] = useState<Record<string, number[]>>({});
  const [hintOpen, setHintOpen] = useState<Record<string, boolean>>({});
  const [speaking, setSpeaking] = useState(false);
  const [saving, setSaving] = useState(false);

  // Results state
  const [result, setResult] = useState<QuizResult | null>(null);
  const [resultMeta, setResultMeta] = useState<{ durationSec: number; takenAt: string } | null>(null);
  const [fsrsAdded, setFsrsAdded] = useState<number | null>(null);
  const [fsrsBridgeResult, setFsrsBridgeResult] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const startedAtRef = useRef<number>(Date.now());
  const audioRunRef = useRef(0);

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
    setQuestionIndex(0);
    setAnswers({});
    setCheckedIds({});
    setScramblePicks({});
    setHintOpen({});
    setSpeaking(false);
    setResult(null);
    setResultMeta(null);
    setFsrsAdded(null);
    setFsrsBridgeResult(null);
    setSaveError(null);
    setSaving(false);
    startedAtRef.current = Date.now();
    audioRunRef.current += 1;
    stopAllAudio();
  }, []);

  const startQuiz = useCallback(
    (quizId: string, variant?: number, notify = true) => {
      if (!QUIZ_BY_ID.has(quizId)) return;
      resetSession();
      const priorAttempts = attemptsRef.current.filter((a) => a.quizId === quizId).length;
      const nextVariant = variant ?? priorAttempts % QUIZ_VARIANT_COUNT;
      setActiveVariant(nextVariant);
      setActiveQuizId(quizId);
      setScreen('quiz');
      if (notify) onQuizChange?.(quizId);
      scrollToTop();
    },
    [resetSession, onQuizChange]
  );

  useEffect(() => {
    if (initialQuizId && QUIZ_BY_ID.has(initialQuizId)) {
      startQuiz(initialQuizId, undefined, false);
    } else if (initialQuizId === undefined) {
      stopAudio();
      resetSession();
      setActiveQuizId(null);
      setScreen('list');
    }
  }, [initialQuizId, startQuiz, resetSession, stopAudio]);

  useEffect(() => {
    if (screen === 'list') return;
    scrollToTop();
  }, [questionIndex, screen]);

  const activeQuiz = useMemo(
    () => getQuizVariant(activeQuizId ?? undefined, activeVariant),
    [activeQuizId, activeVariant]
  );
  const itemStats = useMemo(() => computeItemStats(attempts), [attempts]);
  const question = activeQuiz?.questions[questionIndex];
  const totalQuestions = activeQuiz?.questions.length ?? 0;
  const isChecked = question ? Boolean(checkedIds[question.id]) : false;
  const currentAnswer = question ? answers[question.id] ?? '' : '';
  const picks = question ? scramblePicks[question.id] ?? [] : [];
  const isLastQuestion = totalQuestions > 0 && questionIndex >= totalQuestions - 1;

  const isCorrect = useMemo(() => {
    if (!question || !isChecked) return false;
    return computeQuizResult([question], answers).correct === 1;
  }, [question, isChecked, answers]);

  const canCheck = useMemo(() => {
    if (!question || isChecked) return false;
    if (question.kind === 'scramble') {
      return (question.chunks?.length ?? 0) > 0 && picks.length === (question.chunks?.length ?? 0);
    }
    return currentAnswer.trim().length > 0;
  }, [question, isChecked, picks, currentAnswer]);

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
    const runId = audioRunRef.current + 1;
    audioRunRef.current = runId;
    setSpeaking(true);
    try {
      await playMandarinAudio({
        text: question.audioText,
        voice: settings.voiceGender,
        rate: 0.95,
      });
    } finally {
      if (audioRunRef.current === runId) setSpeaking(false);
    }
  };

  const handleCheck = () => {
    if (!question || isChecked || !canCheck) return;
    setCheckedIds((prev) => ({ ...prev, [question.id]: true }));
    stopAudio();
  };

  const handleReveal = () => {
    if (!question || isChecked) return;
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

  const handleAdvance = async () => {
    if (!activeQuiz || !question || saving) return;
    if (!isChecked) {
      handleCheck();
      return;
    }
    stopAudio();
    if (!isLastQuestion) {
      setQuestionIndex((i) => i + 1);
      return;
    }

    setSaving(true);
    const durationSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
    const res = computeQuizResult(activeQuiz.questions, answers);
    const takenAt = new Date().toISOString();
    const bySkill: Record<string, { correct: number; total: number }> = {};
    for (const stat of res.bySkill) {
      bySkill[stat.skill] = { correct: stat.correct, total: stat.total };
    }

    setResult(res);
    setResultMeta({ durationSec, takenAt });
    setSaveError(null);
    setFsrsBridgeResult(null);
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
      if (settings.fsrsQuizBridge) {
        const bridge = await applyQuizOutcomesToFsrs(
          activeQuiz.questions.map((q) => ({
            lexemeId: q.lexemeId,
            correct: Boolean(res.questionResults[q.id]),
          })),
          settings.desiredRetention
        );
        setFsrsBridgeResult(bridge.updated);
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
      setSaving(false);
      setScreen('results');
      scrollToTop();
    }
  };

  const handleBackToList = () => {
    stopAudio();
    resetSession();
    setActiveQuizId(null);
    setScreen('list');
    onQuizChange?.(undefined);
    scrollToTop();
  };

  const handleAddMissedToFsrs = async () => {
    if (missedLexemeIds.length === 0) return;
    for (const lexemeId of missedLexemeIds) {
      await trackWordTap(lexemeId);
    }
    setFsrsAdded(missedLexemeIds.length);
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
      prompt: q.promptZh ? `${q.promptZh} — ${q.prompt}` : q.prompt,
      createdAt: new Date().toISOString(),
    });
    setFlags(await listItemFlags());
  };

  // ------------------------------------------------------------------ list
  if (screen === 'list' || !activeQuiz) {
    const lessonQuizzes = filter === 'review' ? [] : LESSON_QUIZZES;
    const reviewQuizzes = filter === 'lesson' ? [] : REVIEW_QUIZZES;
    const recentAttempts = attempts.slice(0, 6);

    const renderQuizCard = (quiz: Quiz) => {
      const best = stats.bestByQuiz.get(quiz.id);
      const count = stats.countByQuiz.get(quiz.id) ?? 0;
      const chips = quizSkillChips(quiz);
      const tone = best !== undefined ? scoreTone(best) : null;
      const isFinal = quiz.id === 'final-review';
      const isLesson = quiz.kind === 'lesson';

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
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                  isFinal
                    ? 'bg-[var(--seal)] text-white'
                    : isLesson
                      ? 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                      : 'bg-[var(--jade-soft)] text-[var(--jade)]'
                }`}
              >
                {isLesson
                  ? `第 ${quiz.id.replace('lesson-', '')} 课 · Lesson ${quiz.id.replace('lesson-', '')}`
                  : isFinal
                    ? '总练习 · Final Review'
                    : `Unit ${quiz.unitNumber} Review 综合练习`}
              </span>
              {best !== undefined && tone ? (
                <span
                  className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold"
                  style={{ color: tone.color }}
                >
                  <Trophy className="w-3.5 h-3.5" />
                  Best {best}%
                </span>
              ) : (
                <span className="text-[11px] font-medium text-[var(--ink-muted)]">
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
                  className="px-2 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[11px] text-[var(--ink-muted)]"
                >
                  {chip}
                </span>
              ))}
              {chips.length > 4 && (
                <span className="text-[11px] text-[var(--ink-muted)]">+{chips.length - 4} more</span>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)] font-mono">
              <span>{quiz.questions.length} questions</span>
              <span>
                {count > 0 ? `${count} attempt${count === 1 ? '' : 's'}` : 'Auto-graded + explained'}
              </span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => startQuiz(quiz.id)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-11 rounded-xl bg-[var(--seal)] text-white text-xs font-semibold hover:opacity-95"
              >
                {count > 0 ? 'Retake quiz' : 'Start quiz'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              {isLesson && onOpenReader && quiz.lessonId && (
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
              {!isLesson && onOpenReview && quiz.reviewId && (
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

    return (
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--seal)]">
              Quiz Studio · 测验中心
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mt-0.5">
              Scored Quizzes for Every Lesson &amp; Review
            </h1>
            <p className="text-sm text-[var(--ink-muted)] mt-1">
              {LESSON_QUIZZES.length} lesson quizzes + {REVIEW_QUIZZES.length} unit &amp; final
              reviews · immediate feedback, explanations, skill breakdown &amp; saved history.
              Retakes rotate between {QUIZ_VARIANT_COUNT} item/distractor variants.
            </p>
          </div>
        </div>

        {/* Stats strip */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
              <Target className="w-3.5 h-3.5 text-[var(--seal)]" />
              Practiced
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold">
              {stats.practiced}
              <span className="text-sm font-normal text-[var(--ink-muted)]">
                {' '}
                / {LESSON_QUIZZES.length + REVIEW_QUIZZES.length}
              </span>
            </div>
          </div>
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
              <ListChecks className="w-3.5 h-3.5 text-[var(--jade)]" />
              Attempts
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold">{stats.totalAttempts}</div>
          </div>
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
              <Sparkles className="w-3.5 h-3.5 text-[var(--amber)]" />
              Avg Score
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold">
              {stats.totalAttempts > 0 ? `${stats.avg}%` : '—'}
            </div>
          </div>
        </div>

        {/* Filter tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${LESSON_QUIZZES.length + REVIEW_QUIZZES.length})` },
              { id: 'lesson', label: `Lessons 1–12 (${LESSON_QUIZZES.length})` },
              { id: 'review', label: `Unit & Final Reviews (${REVIEW_QUIZZES.length})` },
            ] as Array<{ id: QuizFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              aria-pressed={filter === tab.id}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                filter === tab.id
                  ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                  : 'bg-[var(--surface)] text-[var(--ink-muted)] border-[var(--border)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Lesson quizzes grouped by unit */}
        {lessonQuizzes.length > 0 && (
          <section className="space-y-4">
            <div>
              <h2 className="text-base font-semibold">Per-Lesson Quizzes · 每课测验</h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Each quiz mixes vocabulary meaning, Pinyin &amp; tones, character forms, listening,
                typed spelling, and sentence comprehension from that lesson.
              </p>
            </div>
            {BOOK5_UNITS.map((unit) => {
              const unitQuizzes = lessonQuizzes.filter((q) => q.unitNumber === unit.number);
              if (unitQuizzes.length === 0) return null;
              return (
                <div key={unit.id} className="space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold">
                      <span className="text-[var(--seal)]">{unit.titleZh}</span>
                      <span className="text-[var(--ink-muted)] font-normal ml-2">
                        {unit.title} — {unit.subtitle}
                      </span>
                    </h3>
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
                Scored quiz versions of 综合练习（一–四） and 总练习 — Pinyin dictation, polyphone
                pronunciation, radicals, collocations, cloze, word order, scrambles, and
                True/False comprehension.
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
                {flags.length} flagged item{flags.length === 1 ? '' : 's'}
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
                  const meta = ALL_QUESTION_PROMPTS.get(s.questionId);
                  const isFlagged = flags.some((f) => f.questionId === s.questionId);
                  return (
                    <li key={s.questionId} className="py-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium truncate">
                          {meta?.prompt ?? s.questionId}
                        </div>
                        <div className="text-[11px] text-[var(--ink-muted)]">
                          {meta?.skill ?? 'Item'} · {s.attempts} attempt{s.attempts === 1 ? '' : 's'}
                          {isFlagged ? ' · flagged for review' : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[11px]">
                        <span>p={s.pValue.toFixed(2)}</span>
                        <span>
                          r={s.discrimination === null ? '—' : s.discrimination.toFixed(2)}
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
              {attempts.length} saved locally
            </span>
          </div>
          {recentAttempts.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">
              No attempts yet. Pick a lesson or review quiz above — results are stored in your
              browser&apos;s IndexedDB and included in JSON backups.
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
                      <div className="text-[11px] text-[var(--ink-muted)]">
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
                        className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium hover:bg-[var(--surface-muted)]"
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

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleBackToList}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold hover:bg-[var(--surface-muted)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            All quizzes
          </button>
          <div className="flex flex-wrap gap-2">
            {activeQuiz.kind === 'lesson' && onOpenReader && activeQuiz.lessonId && (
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
        <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div
              className="w-28 h-28 rounded-full shrink-0 flex items-center justify-center mx-auto sm:mx-0"
              style={{
                background: `conic-gradient(${tone.color} ${Math.round(result.scorePct * 3.6)}deg, var(--surface-muted) 0deg)`,
              }}
              role="img"
              aria-label={`Score ${result.scorePct} percent`}
            >
              <div className="w-[88px] h-[88px] rounded-full bg-[var(--surface)] flex flex-col items-center justify-center">
                <span className="font-mono text-2xl font-bold leading-none">{result.scorePct}%</span>
                <span className="text-[10px] text-[var(--ink-muted)] mt-1">
                  {result.correct}/{result.total}
                </span>
              </div>
            </div>
            <div className="flex-1 min-w-0 text-center sm:text-left">
              <div
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold"
                style={{ backgroundColor: 'var(--surface-muted)', color: tone.color }}
              >
                <Trophy className="w-3.5 h-3.5" />
                {tone.label}
              </div>
              <h1 className="text-xl sm:text-2xl font-bold mt-2">{activeQuiz.title}</h1>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">{activeQuiz.subtitle}</p>
              <div className="flex flex-wrap justify-center sm:justify-start gap-x-4 gap-y-1 mt-3 text-xs text-[var(--ink-muted)]">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--jade)]" />
                  {result.correct} of {result.total} correct
                </span>
                {resultMeta && (
                  <>
                    <span className="inline-flex items-center gap-1">
                      <Timer className="w-3.5 h-3.5" />
                      {formatDuration(resultMeta.durationSec)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <GraduationCap className="w-3.5 h-3.5" />
                      Attempt {attemptNumber || 1} · Best {bestScore}%
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={() => startQuiz(activeQuiz.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-11 rounded-xl bg-[var(--seal)] text-white text-xs font-semibold hover:opacity-95"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry quiz
            </button>
            <button
              type="button"
              onClick={handleBackToList}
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
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-11 rounded-xl border border-[var(--seal)] text-[var(--seal)] text-xs font-semibold hover:bg-[var(--seal-soft)] disabled:opacity-60 disabled:cursor-default"
              >
                <Target className="w-3.5 h-3.5" />
                {fsrsAdded !== null
                  ? `Added ${fsrsAdded} missed word${fsrsAdded === 1 ? '' : 's'} to FSRS`
                  : `Add ${missedLexemeIds.length} missed word${missedLexemeIds.length === 1 ? '' : 's'} to FSRS`}
              </button>
            )}
          </div>
          <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2.5 text-xs text-[var(--ink-muted)]">
            {settings.fsrsQuizBridge ? (
              fsrsBridgeResult !== null && fsrsBridgeResult > 0 ? (
                <span>
                  FSRS bridge: updated {fsrsBridgeResult} linked card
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
                FSRS bridge is off in Settings — quiz outcomes do not change card scheduling.
              </span>
            )}
          </div>
        </section>

        {/* Skill breakdown */}
        <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
          <h2 className="text-base font-semibold">Skill Breakdown · 能力分布</h2>
          <div className="space-y-3">
            {result.bySkill.map((stat) => {
              const pct = stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0;
              const color =
                pct >= 80 ? 'var(--jade)' : pct >= 50 ? 'var(--amber)' : 'var(--seal)';
              return (
                <div key={stat.skill} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium">{stat.skill}</span>
                    <span className="font-mono text-[var(--ink-muted)]">
                      {stat.correct}/{stat.total} · {pct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-[width]"
                      style={{ width: `${pct}%`, backgroundColor: color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Missed questions */}
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold">Review &amp; Explanations · 错题解析</h2>
            <span className="text-xs text-[var(--ink-muted)] font-mono">
              {missedQuestions.length} missed
            </span>
          </div>
          {missedQuestions.length === 0 ? (
            <div className="rounded-2xl border border-[var(--jade)] bg-[var(--jade-soft)] p-5 flex items-center gap-3">
              <CheckCircle2 className="w-6 h-6 text-[var(--jade)] shrink-0" />
              <div>
                <div className="font-semibold text-sm">Perfect score — 全部答对！</div>
                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                  Every answer was correct. Retake the quiz later to confirm retention, or move on
                  to the next lesson.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {missedQuestions.map((q) => {
                const userAnswer = answers[q.id];
                return (
                  <article
                    key={q.id}
                    className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 sm:p-5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded-full bg-[var(--seal-soft)] text-[var(--seal)] text-[11px] font-semibold">
                        {q.skill}
                      </span>
                      {q.lexemeId && (
                        <span className="text-[11px] text-[var(--ink-muted)]">
                          Linked to FSRS item
                        </span>
                      )}
                    </div>
                    {q.promptZh && (
                      <div className="font-kaiti text-2xl leading-snug">{q.promptZh}</div>
                    )}
                    <div className="text-sm font-medium leading-relaxed">{q.prompt}</div>
                    {q.passageText && (
                      <details className="text-xs text-[var(--ink-muted)]">
                        <summary className="cursor-pointer font-semibold text-[var(--ink)]">
                          Show passage {q.passageTitle ? `· ${q.passageTitle}` : ''}
                        </summary>
                        <div className="font-kaiti text-base leading-relaxed whitespace-pre-line mt-2 p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--ink)]">
                          {q.passageText}
                        </div>
                      </details>
                    )}
                    {q.detail && (
                      <div className="text-sm text-[var(--ink-muted)] leading-relaxed">
                        {q.detail}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl border border-[var(--seal)] bg-[var(--seal-soft)] px-3 py-2">
                        <div className="text-[10px] uppercase tracking-wide text-[var(--ink-muted)]">
                          Your answer
                        </div>
                        <div className={`mt-0.5 font-semibold ${hasHanzi(answerDisplay(q, userAnswer)) ? 'font-kaiti text-base' : ''}`}>
                          {answerDisplay(q, userAnswer)}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[var(--jade)] bg-[var(--jade-soft)] px-3 py-2">
                        <div className="text-[10px] uppercase tracking-wide text-[var(--ink-muted)]">
                          Correct answer
                        </div>
                        <div className={`mt-0.5 font-semibold ${hasHanzi(q.answer) ? 'font-kaiti text-base' : ''}`}>
                          {q.kind === 'true-false' ? (q.answer === 'true' ? 'True 正确' : 'False 错误') : q.answer}
                        </div>
                      </div>
                    </div>
                    <p className="text-sm leading-relaxed text-[var(--ink)]">{q.explanation}</p>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        Found this item ambiguous or wrong?
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleFlagQuestion(q)}
                        disabled={flags.some(
                          (f) => f.quizId === activeQuiz.id && f.questionId === q.id
                        )}
                        className="px-2.5 py-1 rounded-lg border border-[var(--border)] text-[11px] font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] disabled:opacity-60"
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
          onClick={handleBackToList}
          className="px-4 py-2 rounded-xl bg-[var(--seal)] text-white text-xs font-semibold"
        >
          Back to all quizzes
        </button>
      </div>
    );
  }

  const answeredCount = questionIndex + (isChecked ? 1 : 0);
  const progressPct = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;
  const hintVisible = Boolean(hintOpen[question.id]);
  const showHintButton = Boolean(question.hint) && !isChecked;

  return (
    <div className="space-y-4">
      {/* Top navigation + progress */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleBackToList}
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold hover:bg-[var(--surface-muted)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Exit quiz
        </button>
        <div className="text-right min-w-0">
          <div className="text-xs font-semibold truncate">{activeQuiz.title}</div>
          <div className="text-[11px] text-[var(--ink-muted)] font-mono">
            Question {questionIndex + 1} of {totalQuestions} · Variant{' '}
            {(activeQuiz.variant ?? 0) + 1}/{QUIZ_VARIANT_COUNT}
          </div>
        </div>
      </div>

      <div>
        <div className="h-2 rounded-full bg-[var(--surface-muted)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--seal)] transition-[width] duration-300"
            style={{ width: `${progressPct}%` }}
            role="progressbar"
            aria-label="Quiz progress"
            aria-valuemin={0}
            aria-valuemax={totalQuestions}
            aria-valuenow={answeredCount}
          />
        </div>
      </div>

      <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-5">
        {/* Question header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--surface-muted)] text-[11px] font-semibold text-[var(--ink-muted)]">
              {question.skill}
            </span>
            <h1 className="text-lg sm:text-xl font-bold mt-2.5 leading-snug">{question.prompt}</h1>
          </div>
          {question.audioText && (
            <button
              type="button"
              onClick={handlePlayAudio}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-xl border text-xs font-semibold transition-colors ${
                speaking
                  ? 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade)]'
                  : 'border-[var(--border)] hover:bg-[var(--surface-muted)]'
              }`}
              aria-label={speaking ? 'Audio playing — replay' : 'Play audio'}
            >
              <Volume2 className={`w-4 h-4 ${speaking ? 'animate-pulse' : ''}`} />
              <span className="hidden sm:inline">{speaking ? 'Playing…' : 'Listen'}</span>
            </button>
          )}
        </div>

        {/* Passage context (reading comprehension) */}
        {question.passageText && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-2">
            {question.passageTitle && (
              <div className="text-xs font-semibold text-[var(--seal)]">
                {question.passageTitle}
              </div>
            )}
            <div className="font-kaiti text-lg leading-relaxed whitespace-pre-line">
              {question.passageText}
            </div>
          </div>
        )}

        {question.promptZh && (
          <div className="font-kaiti text-3xl sm:text-4xl leading-snug tracking-wide">
            {question.promptZh}
          </div>
        )}

        {question.detail && (
          <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] px-4 py-3 text-sm sm:text-base leading-relaxed">
            {question.detail}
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
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--amber)] hover:underline"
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

        {/* Answer area: MCQ */}
        {question.kind === 'mcq' && (
          <div className="grid grid-cols-1 gap-2.5" role="group" aria-label="Answer options">
            {(question.options ?? []).map((opt, idx) => {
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
                  className={`w-full flex items-center gap-3 text-left px-4 py-3 rounded-xl border transition-colors disabled:cursor-default ${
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
                    className={`w-6 h-6 shrink-0 rounded-full border flex items-center justify-center text-[11px] font-mono font-semibold ${
                      isRightOption
                        ? 'border-[var(--jade)] bg-[var(--jade)] text-white'
                        : isWrongPick
                          ? 'border-[var(--seal)] bg-[var(--seal)] text-white'
                          : selected
                            ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--bg)]'
                            : 'border-[var(--border)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <span className={hasHanzi(opt) ? 'font-kaiti text-lg leading-snug' : 'text-sm leading-snug'}>
                    {opt}
                  </span>
                  {isRightOption && (
                    <CheckCircle2 className="w-4 h-4 ml-auto text-[var(--jade)] shrink-0" />
                  )}
                  {isWrongPick && (
                    <XCircle className="w-4 h-4 ml-auto text-[var(--seal)] shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        )}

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
                  className={`flex flex-col items-center justify-center gap-0.5 px-4 py-4 rounded-xl border transition-colors disabled:cursor-default ${
                    isRightOption
                      ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
                      : isWrongPick
                        ? 'border-[var(--seal)] bg-[var(--seal-soft)]'
                        : selected
                          ? 'border-[var(--ink)] bg-[var(--surface-muted)]'
                          : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  <span className="font-kaiti text-xl font-bold">{opt.zh}</span>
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
                  className="px-3 py-1.5 min-h-11 inline-flex items-center rounded-lg border border-[var(--seal)] bg-[var(--seal-soft)] font-kaiti text-lg leading-snug disabled:cursor-default"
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
                    className={`px-3 py-2 min-h-11 rounded-xl border font-kaiti text-lg leading-snug transition-colors ${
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
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset tiles
              </button>
            )}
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
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={isChecked}
              value={currentAnswer}
              onChange={(e) =>
                setAnswers((prev) => ({ ...prev, [question.id]: e.target.value }))
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (isChecked) {
                    void handleAdvance();
                  } else {
                    handleCheck();
                  }
                }
              }}
              placeholder="输入汉字 / Type Chinese characters…"
              className="w-full px-4 py-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] font-kaiti text-2xl tracking-wide text-center focus:border-[var(--seal)] disabled:opacity-75"
            />
            <p className="text-[11px] text-[var(--ink-muted)]">
              Spaces and punctuation are ignored when grading. Press Enter to check.
            </p>
          </div>
        )}

        {/* Feedback */}
        {isChecked && (
          <div
            role="status"
            aria-live="polite"
            className={`quiz-fade-in rounded-xl border p-4 space-y-2 ${
              isCorrect
                ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
                : 'border-[var(--seal)] bg-[var(--seal-soft)]'
            }`}
          >
            <div
              className="flex items-center gap-2 text-sm font-semibold"
              style={{ color: isCorrect ? 'var(--jade)' : 'var(--seal)' }}
            >
              {isCorrect ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{isCorrect ? 'Correct! 答对了' : 'Not quite 再想想'}</span>
            </div>
            {!isCorrect && (
              <div className="text-sm">
                <span className="text-[var(--ink-muted)]">Correct answer: </span>
                <span className="font-semibold font-kaiti text-lg">
                  {question.kind === 'true-false'
                    ? question.answer === 'true'
                      ? 'True 正确'
                      : 'False 错误'
                    : question.answer}
                </span>
              </div>
            )}
            {!isCorrect && currentAnswer.trim() !== '' && (
              <div className="text-xs text-[var(--ink-muted)]">
                Your answer: {answerDisplay(question, currentAnswer)}
              </div>
            )}
            <p className="text-sm leading-relaxed text-[var(--ink)]">{question.explanation}</p>
          </div>
        )}

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border)]">
          {!isChecked ? (
            <>
              <button
                type="button"
                onClick={handleReveal}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 min-h-11 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
              >
                <CircleHelp className="w-3.5 h-3.5" />
                I don&apos;t know — show answer
              </button>
              <button
                type="button"
                onClick={handleCheck}
                disabled={!canCheck}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-11 rounded-xl bg-[var(--seal)] text-white text-sm font-semibold hover:opacity-95 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Check answer
                <ArrowRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <span className="text-xs text-[var(--ink-muted)]">
                {questionIndex + 1} / {totalQuestions} answered
              </span>
              <button
                type="button"
                onClick={() => void handleAdvance()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-11 rounded-xl bg-[var(--seal)] text-white text-sm font-semibold hover:opacity-95 disabled:opacity-50"
              >
                {saving
                  ? 'Saving…'
                  : isLastQuestion
                    ? 'See results'
                    : 'Next question'}
                {isLastQuestion ? (
                  <Trophy className="w-4 h-4" />
                ) : (
                  <ArrowRight className="w-4 h-4" />
                )}
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
