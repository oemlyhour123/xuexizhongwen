import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookmarkCheck,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  ListChecks,
  PenTool,
  RotateCcw,
  Target,
  Timer,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  evaluateZaojuQuizAnswer,
  type HskSection,
  type HskScoreBreakdown,
  type Quiz,
  type QuizQuestion,
  type QuizResult,
} from '../../lib/quizEngine.ts';
import { getBookIdFromNumber } from '../../data/bookCatalog.ts';
import type { ItemFlagRecord } from '../../lib/db.ts';
import type { ScriptMode } from '../../lib/scriptConverter.ts';
import {
  getFinalReviewQuizId,
  getMasteryQuizId,
  getUnitReviewQuizId,
  isFoundationBook,
  parseCanonicalLessonId,
  type StudyUnitNumber,
} from '../../lib/studyContext.ts';
import type { BookId, UnitReviewData } from '../../types/curriculum.ts';
import { SealStamp } from '../SealStamp.tsx';
import {
  Button,
  DisclosureRow,
  EmptyState,
  InlineNotice,
  ProgressLine,
  SectionHeader,
  SegmentedControl,
  StudySurface,
} from '../ui/index.ts';

export type ScorecardReviewScope = 'missed' | 'all';

export interface AssessmentScorecardProps {
  quiz: Quiz;
  result: QuizResult;
  resultMeta: { durationSec: number; takenAt: string } | null;
  answers: Record<string, string>;
  sessionMode: 'exam' | 'study';
  examMode: boolean;
  isHskMock: boolean;
  hskBreakdown: HskScoreBreakdown | null;
  attemptNumber: number;
  bestScore: number;
  reviewScope: ScorecardReviewScope;
  onReviewScopeChange: (scope: ScorecardReviewScope) => void;
  missedQuestions: QuizQuestion[];
  missedLexemeIds: string[];
  fsrsAdded: number | null;
  fsrsBridgeResult: number | null;
  fsrsBridgeEnabled: boolean;
  addedFsrsIds: Set<string>;
  saveError: string | null;
  flags: ItemFlagRecord[];
  onBackToList: () => void;
  onRetry: (mode?: 'exam' | 'study') => void;
  onAddMissedToFsrs: () => void;
  onAddSingleMissedToFsrs: (lexemeId: string) => void;
  onFlagQuestion: (question: QuizQuestion) => void;
  onOpenReader?: (lessonId: string) => void;
  onOpenLesson?: (bookId: BookId, lessonNumber: number) => void;
  onOpenQuiz?: (quizId: string) => void;
  onOpenReview?: (reviewId: UnitReviewData['id']) => void;
  scriptMode?: ScriptMode;
  formatDuration: (sec: number) => string;
  formatCount: (n: number) => string;
  scoreTone: (pct: number) => { color: string; label: string };
  hasHanzi: (text: string) => boolean;
  answerDisplay: (question: QuizQuestion, raw: string | undefined) => string;
  correctAnswerDisplay: (question: QuizQuestion) => string;
}

const HSK_SECTION_META: Record<HskSection, { label: string; zh: string }> = {
  listening: { label: 'Listening', zh: '听力' },
  reading: { label: 'Reading', zh: '阅读' },
  writing: { label: 'Writing', zh: '书写' },
};

export function AssessmentScorecard({
  quiz,
  result,
  resultMeta,
  answers,
  sessionMode,
  examMode,
  isHskMock,
  hskBreakdown,
  attemptNumber,
  bestScore,
  reviewScope,
  onReviewScopeChange,
  missedQuestions,
  missedLexemeIds,
  fsrsAdded,
  fsrsBridgeResult,
  fsrsBridgeEnabled,
  addedFsrsIds,
  saveError,
  flags,
  onBackToList,
  onRetry,
  onAddMissedToFsrs,
  onAddSingleMissedToFsrs,
  onFlagQuestion,
  onOpenReader,
  onOpenLesson,
  onOpenQuiz,
  onOpenReview,
  scriptMode,
  formatDuration,
  formatCount,
  scoreTone,
  hasHanzi,
  answerDisplay,
  correctAnswerDisplay,
}: AssessmentScorecardProps) {
  const tone = scoreTone(result.scorePct);
  const reviewQuestions = reviewScope === 'all' ? quiz.questions : missedQuestions;
  const quizBookId = getBookIdFromNumber(quiz.bookNumber ?? 5);
  const parsedLesson =
    quiz.kind === 'lesson' && quiz.lessonId
      ? parseCanonicalLessonId(quiz.lessonId, quizBookId)
      : null;
  const lessonNumber = parsedLesson?.lessonNumber ?? null;
  const lessonUnitNumber =
    lessonNumber !== null
      ? ((Math.floor((lessonNumber - 1) / 3) + 1) as StudyUnitNumber)
      : null;
  const isFoundationLesson = parsedLesson !== null && isFoundationBook(parsedLesson.bookId);
  const isBook5Lesson =
    quiz.kind === 'lesson' && (quiz.bookNumber === undefined || quiz.bookNumber === 5);
  const isBooks1To4Mastery = quiz.kind === 'hsk-mock' && !isHskMock;
  const isFinalQuiz = quiz.id === 'final-review' || quiz.id.endsWith('-final-test');
  const isUnitReviewQuiz =
    quiz.kind === 'review' &&
    !isFinalQuiz &&
    quiz.unitNumber !== undefined &&
    quiz.unitNumber >= 1 &&
    quiz.unitNumber <= 4;

  const stampLabel = isHskMock && hskBreakdown
    ? hskBreakdown.total300 >= 270
      ? '优秀'
      : hskBreakdown.passed
        ? '通过'
        : '完成'
    : result.scorePct === 100
      ? '满分'
      : result.scorePct >= 80
        ? '优秀'
        : isBooks1To4Mastery && result.scorePct >= 65
          ? '掌握'
          : '完成';

  const stampAriaLabel =
    stampLabel === '满分'
      ? 'Perfect score'
      : stampLabel === '优秀'
        ? 'Distinction score'
        : stampLabel === '通过'
          ? 'HSK practice threshold passed'
          : stampLabel === '掌握'
            ? 'Mastery threshold reached'
            : 'Assessment completed';

  const openLessonForCurrentBook = (bookId: BookId, targetLessonNumber: number) => {
    if (isFoundationBook(bookId)) {
      onOpenLesson?.(bookId, targetLessonNumber);
    } else if (onOpenReader) {
      onOpenReader(`lesson-${targetLessonNumber}`);
    } else if (onOpenLesson) {
      onOpenLesson('b5', targetLessonNumber);
    }
  };

  const canOpenCurrentBookLesson = isFoundationBook(quizBookId)
    ? Boolean(onOpenLesson)
    : Boolean(onOpenReader || onOpenLesson);

  const unitReviewTargetId =
    parsedLesson &&
    lessonUnitNumber !== null &&
    (lessonNumber === 3 || lessonNumber === 6 || lessonNumber === 9)
      ? getUnitReviewQuizId(parsedLesson.bookId, lessonUnitNumber)
      : null;
  const finalReviewTargetId =
    parsedLesson && lessonNumber === 12
      ? getFinalReviewQuizId(parsedLesson.bookId)
      : null;
  const masteryTargetId = getMasteryQuizId(quizBookId);
  const nextLessonTarget =
    parsedLesson && lessonNumber !== null && lessonNumber < 12 && lessonNumber % 3 !== 0
      ? lessonNumber + 1
      : null;
  const reviewNextLessonTarget =
    isUnitReviewQuiz && quiz.unitNumber !== undefined && quiz.unitNumber < 4
      ? quiz.unitNumber * 3 + 1
      : null;

  const scrollToReview = () => {
    onReviewScopeChange('missed');
    const el = document.getElementById('assessment-review-section');
    if (el) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    }
  };

  return (
    <div className="max-w-[720px] mx-auto space-y-6">
      {/* Top utility navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="secondary"
          size="sm"
          leadingIcon={<ArrowLeft className="w-4 h-4" />}
          onClick={onBackToList}
        >
          All assessments
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          {isBook5Lesson && onOpenReader && quiz.lessonId && (
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<BookOpen className="w-4 h-4" />}
              onClick={() => onOpenReader(quiz.lessonId!)}
            >
              Open Reader 课文
            </Button>
          )}
          {isFoundationLesson && onOpenLesson && parsedLesson && (
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<BookOpen className="w-4 h-4" />}
              onClick={() => onOpenLesson(parsedLesson.bookId, parsedLesson.lessonNumber)}
            >
              Open Lesson {parsedLesson.lessonNumber}
            </Button>
          )}
          {quiz.kind === 'review' && onOpenReview && quiz.reviewId && (
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<PenTool className="w-4 h-4" />}
              onClick={() => onOpenReview(quiz.reviewId as UnitReviewData['id'])}
            >
              Open review drills
            </Button>
          )}
        </div>
      </div>

      {saveError && (
        <InlineNotice tone="warning" role="alert" title="Could not save attempt">
          {saveError}
        </InlineNotice>
      )}

      {/* Primary Score Hero */}
      <StudySurface elevated padding="lg" className="space-y-6 editorial-sheet">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <SealStamp
                label={stampLabel}
                size="md"
                variant={
                  (isHskMock && hskBreakdown?.passed) || (!isHskMock && result.scorePct >= 80)
                    ? 'solid'
                    : 'outline'
                }
                scriptMode={scriptMode}
                ariaLabel={stampAriaLabel}
                animate
              />
              <span
                className="text-xs font-semibold"
                style={{ color: tone.color }}
              >
                {tone.label}
              </span>
              {isHskMock && (
                <span className="text-xs font-medium text-[var(--ink-muted)]">
                  · {sessionMode === 'exam' ? 'Exam Mode · 模考模式' : 'Study Mode · 练习模式'}
                </span>
              )}
              {isBooks1To4Mastery && (
                <span className="text-xs font-medium text-[var(--ink-muted)]">
                  · Book {quiz.bookNumber} Mastery Test
                </span>
              )}
            </div>

            <div className="flex items-baseline gap-3">
              <span className="font-mono text-4xl sm:text-5xl font-bold tracking-tight tabular-nums text-[var(--ink)]">
                {result.scorePct}%
              </span>
              <span className="text-sm text-[var(--ink-secondary-text)] tabular-nums">
                {formatCount(result.correct)} of {formatCount(result.total)} correct
              </span>
            </div>

            <h1 className="text-lg sm:text-xl font-semibold text-[var(--ink)] leading-snug">
              {quiz.title}
            </h1>
            <p className="text-sm text-[var(--ink-muted)]">
              {quiz.subtitle}
              {isHskMock && quiz.hskLevelLabel ? ` · ${quiz.hskLevelLabel}` : ''}
            </p>
          </div>

          {resultMeta && (
            <div className="flex sm:flex-col items-center sm:items-end gap-x-4 gap-y-1.5 text-xs text-[var(--ink-muted)] tabular-nums shrink-0 sm:text-right pt-1">
              <span className="inline-flex items-center gap-1.5 font-mono">
                <Timer className="w-3.5 h-3.5" aria-hidden="true" />
                {formatDuration(resultMeta.durationSec)}
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono">
                <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />
                Attempt {formatCount(attemptNumber || 1)} · Best {bestScore}%
              </span>
            </div>
          )}
        </div>

        {/* Inline skill summary bars for immediate scan */}
        <div className="space-y-3 pt-4 border-t border-[var(--divider)]">
          {result.bySkill.map((stat) => {
            const pct = stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0;
            const colorVar =
              pct >= 80 ? '--jade-fill' : pct >= 50 ? '--amber-fill' : '--seal-fill';
            return (
              <div key={stat.skill} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--ink)]">{stat.skill}</span>
                  <span className="font-mono tabular-nums text-[var(--ink-muted)]">
                    {formatCount(stat.correct)}/{formatCount(stat.total)} · {pct}%
                  </span>
                </div>
                <ProgressLine
                  value={pct}
                  max={100}
                  label={`${stat.skill} score`}
                  colorVar={colorVar}
                  size="normal"
                />
              </div>
            );
          })}
        </div>

        {/* Lead Actions */}
        <div className="flex flex-wrap items-center gap-2.5 pt-4 border-t border-[var(--divider)]">
          {missedQuestions.length > 0 ? (
            <Button
              variant="primary"
              size="md"
              leadingIcon={<ListChecks className="w-4 h-4" />}
              onClick={scrollToReview}
            >
              Review {formatCount(missedQuestions.length)} missed{' '}
              {missedQuestions.length === 1 ? 'question' : 'questions'}
            </Button>
          ) : (
            <Button
              variant="primary"
              size="md"
              leadingIcon={<RotateCcw className="w-4 h-4" />}
              onClick={() => onRetry(isHskMock ? sessionMode : undefined)}
            >
              {isHskMock && sessionMode === 'exam' ? 'Retake exam' : 'Retake quiz'}
            </Button>
          )}

          {missedQuestions.length > 0 && (
            <Button
              variant="secondary"
              size="md"
              leadingIcon={<RotateCcw className="w-4 h-4" />}
              onClick={() => onRetry(isHskMock ? sessionMode : undefined)}
            >
              {isHskMock && sessionMode === 'exam' ? 'Retake exam' : 'Retake'}
            </Button>
          )}

          {isHskMock && (
            <Button
              variant="secondary"
              size="md"
              leadingIcon={
                sessionMode === 'exam' ? (
                  <BookOpen className="w-4 h-4" />
                ) : (
                  <Timer className="w-4 h-4" />
                )
              }
              onClick={() => onRetry(sessionMode === 'exam' ? 'study' : 'exam')}
            >
              {sessionMode === 'exam' ? 'Practice Study Mode' : 'Start Exam Mode'}
            </Button>
          )}

          {missedLexemeIds.length > 0 && (
            <Button
              variant="secondary"
              size="md"
              disabled={fsrsAdded !== null}
              leadingIcon={<Target className="w-4 h-4" />}
              onClick={onAddMissedToFsrs}
            >
              {fsrsAdded !== null
                ? `Added ${formatCount(fsrsAdded)} to FSRS ✓`
                : `Add ${formatCount(missedLexemeIds.length)} missed word${missedLexemeIds.length === 1 ? '' : 's'} to FSRS`}
            </Button>
          )}
        </div>

        {/* FSRS Bridge Status */}
        <InlineNotice tone={examMode ? 'info' : fsrsBridgeEnabled ? 'success' : 'info'}>
          {examMode ? (
            <span>
              <strong>Exam Mode:</strong> automatic FSRS scheduling is paused so timed mock
              attempts do not alter your daily review intervals. Use &ldquo;Add missed words to
              FSRS&rdquo; to enroll specific items manually.
            </span>
          ) : fsrsBridgeEnabled ? (
            fsrsBridgeResult !== null && fsrsBridgeResult > 0 ? (
              <span>
                FSRS bridge updated <strong>{formatCount(fsrsBridgeResult)}</strong> linked card
                {fsrsBridgeResult === 1 ? '' : 's'} (correct → Good, missed → Again). Adjust in
                Settings.
              </span>
            ) : (
              <span>
                FSRS bridge is on: linked cards receive Good (correct) or Again (missed) for this
                attempt. Adjust in Settings.
              </span>
            )
          ) : (
            <span>
              FSRS bridge is off in Settings. Assessment outcomes do not change card scheduling.
            </span>
          )}
        </InlineNotice>
      </StudySurface>

      {/* HSK 300-point Scorecard — strictly gated by isHskMockQuiz() */}
      {isHskMock && hskBreakdown && (
        <StudySurface padding="md" className="space-y-4">
          <SectionHeader
            title="HSK practice score"
            headingAs="h2"
            action={
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                  hskBreakdown.passed
                    ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                    : 'bg-[var(--seal-soft)] text-[var(--seal-text)]'
                }`}
              >
                <Award className="w-3.5 h-3.5" aria-hidden="true" />
                {hskBreakdown.passed
                  ? 'Practice threshold reached (≥180)'
                  : 'Below 180 threshold'}
              </span>
            }
          />

          <div className="divide-y divide-[var(--divider)]">
            {[hskBreakdown.listening, hskBreakdown.reading, hskBreakdown.writing].map((sec) => {
              const meta = HSK_SECTION_META[sec.section];
              const colorVar = sec.scaled100 >= 60 ? '--jade-fill' : '--seal-fill';
              return (
                <div key={sec.section} className="py-3 space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <span className="text-sm font-semibold text-[var(--ink)]">{meta.label}</span>
                      <span lang="zh-Hans" className="font-hanzi text-xs text-[var(--ink-muted)]">
                        {meta.zh}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-3 font-mono tabular-nums">
                      <span className="text-xs text-[var(--ink-muted)]">
                        {formatCount(sec.correct)}/{formatCount(sec.total)}
                      </span>
                      <span className="text-base font-bold text-[var(--ink)]">
                        {formatCount(sec.scaled100)}
                        <span className="text-xs font-normal text-[var(--ink-muted)]"> / 100</span>
                      </span>
                    </div>
                  </div>
                  <ProgressLine
                    value={sec.scaled100}
                    max={100}
                    label={`${meta.label} scaled score`}
                    colorVar={colorVar}
                    size="normal"
                  />
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-[var(--ink-muted)]">Total · 总分</div>
              <div
                className="font-mono text-2xl font-bold tabular-nums"
                style={{ color: hskBreakdown.passed ? 'var(--jade-text)' : 'var(--seal-text)' }}
              >
                {formatCount(hskBreakdown.total300)}
                <span className="text-sm font-normal text-[var(--ink-muted)]"> / 300</span>
              </div>
            </div>
            <p className="text-xs text-[var(--ink-muted)] sm:text-right sm:max-w-sm leading-relaxed">
              {hskBreakdown.passed
                ? 'At or above the 180/300 HSK practice pass threshold. '
                : 'Below the 180/300 HSK practice pass threshold — focus on the missed items below. '}
              Formative practice estimate tied to this app&apos;s Book 5 content, not an official
              CTI/HSK exam score.
            </p>
          </div>
        </StudySurface>
      )}

      {/* Calm Post-Assessment Continuation Strip (scorecard only, never during active quiz/exam) */}
      <StudySurface padding="md" className="space-y-3" data-scorecard-next-steps="true">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-[var(--ink)]">Suggested next step</h2>
            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
              {missedQuestions.length > 0
                ? 'Review missed explanations first and queue weak words for spaced repetition before advancing.'
                : lessonNumber === 12
                  ? isFoundationBook(quizBookId)
                    ? `Lesson 12 complete — move on to the Book ${quiz.bookNumber ?? 5} Mastery Test.`
                    : 'Lesson 12 complete — continue to the Final Review or full HSK Capstone.'
                  : unitReviewTargetId
                    ? `Lesson ${lessonNumber} complete — consolidate with the Unit ${lessonUnitNumber} Review.`
                    : 'Keep your momentum going with the next study step below.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {missedQuestions.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<ListChecks className="w-4 h-4" />}
              onClick={scrollToReview}
            >
              Review {formatCount(missedQuestions.length)} missed
            </Button>
          )}

          {missedLexemeIds.length > 0 && fsrsAdded === null && (
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<Target className="w-4 h-4" />}
              onClick={onAddMissedToFsrs}
            >
              Add missed to Review
            </Button>
          )}

          {parsedLesson && isBook5Lesson && onOpenReader && quiz.lessonId && (
            <Button
              variant="quiet"
              size="sm"
              leadingIcon={<BookOpen className="w-4 h-4" />}
              onClick={() => onOpenReader(quiz.lessonId!)}
            >
              Return to Lesson {parsedLesson.lessonNumber}
            </Button>
          )}

          {parsedLesson && isFoundationLesson && onOpenLesson && (
            <Button
              variant="quiet"
              size="sm"
              leadingIcon={<BookOpen className="w-4 h-4" />}
              onClick={() => onOpenLesson(parsedLesson.bookId, parsedLesson.lessonNumber)}
            >
              Return to Lesson {parsedLesson.lessonNumber}
            </Button>
          )}

          {unitReviewTargetId && onOpenQuiz && (
            <Button
              variant={missedQuestions.length === 0 ? 'primary' : 'secondary'}
              size="sm"
              trailingIcon={<ArrowRight className="w-4 h-4" />}
              onClick={() => onOpenQuiz(unitReviewTargetId)}
            >
              Unit {lessonUnitNumber} Review
            </Button>
          )}

          {lessonNumber === 12 && finalReviewTargetId && onOpenQuiz && (
            <Button
              variant={missedQuestions.length === 0 ? 'primary' : 'secondary'}
              size="sm"
              trailingIcon={<ArrowRight className="w-4 h-4" />}
              onClick={() => onOpenQuiz(finalReviewTargetId)}
            >
              {isFoundationBook(quizBookId)
                ? `Book ${quiz.bookNumber} Mastery Test`
                : 'Final Review'}
            </Button>
          )}

          {lessonNumber === 12 &&
            !isFoundationBook(quizBookId) &&
            masteryTargetId !== finalReviewTargetId &&
            onOpenQuiz && (
              <Button
                variant="secondary"
                size="sm"
                trailingIcon={<Award className="w-4 h-4" />}
                onClick={() => onOpenQuiz(masteryTargetId)}
              >
                HSK Capstone
              </Button>
            )}

          {nextLessonTarget !== null && canOpenCurrentBookLesson && (
            <Button
              variant={missedQuestions.length === 0 ? 'primary' : 'secondary'}
              size="sm"
              trailingIcon={<ArrowRight className="w-4 h-4" />}
              onClick={() => openLessonForCurrentBook(quizBookId, nextLessonTarget)}
            >
              Next: Lesson {nextLessonTarget}
            </Button>
          )}

          {reviewNextLessonTarget !== null && canOpenCurrentBookLesson && (
            <Button
              variant={missedQuestions.length === 0 ? 'primary' : 'secondary'}
              size="sm"
              trailingIcon={<ArrowRight className="w-4 h-4" />}
              onClick={() => openLessonForCurrentBook(quizBookId, reviewNextLessonTarget)}
            >
              Next: Lesson {reviewNextLessonTarget}
            </Button>
          )}

          {isUnitReviewQuiz &&
            quiz.unitNumber === 4 &&
            masteryTargetId !== quiz.id &&
            onOpenQuiz && (
              <Button
                variant={missedQuestions.length === 0 ? 'primary' : 'secondary'}
                size="sm"
                trailingIcon={<Award className="w-4 h-4" />}
                onClick={() => onOpenQuiz(masteryTargetId)}
              >
                {isFoundationBook(quizBookId)
                  ? `Book ${quiz.bookNumber} Mastery Test`
                  : 'HSK Capstone'}
              </Button>
            )}

          {quiz.id === 'final-review' && masteryTargetId !== quiz.id && onOpenQuiz && (
            <Button
              variant={missedQuestions.length === 0 ? 'primary' : 'secondary'}
              size="sm"
              trailingIcon={<Award className="w-4 h-4" />}
              onClick={() => onOpenQuiz(masteryTargetId)}
            >
              HSK Capstone
            </Button>
          )}
        </div>
      </StudySurface>

      {/* Answer Review & Remediation */}
      <section id="assessment-review-section" className="space-y-4 scroll-mt-24">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <SectionHeader
            title={
              reviewScope === 'all'
                ? 'All questions & explanations'
                : 'Missed questions & explanations'
            }
            headingAs="h2"
          />
          <SegmentedControl<ScorecardReviewScope>
            ariaLabel="Filter reviewed questions"
            mode="pill"
            semantics="radiogroup"
            value={reviewScope}
            onChange={onReviewScopeChange}
            options={[
              { id: 'missed', label: `Missed (${formatCount(missedQuestions.length)})` },
              { id: 'all', label: `All (${formatCount(quiz.questions.length)})` },
            ]}
          />
        </div>

        {reviewQuestions.length === 0 ? (
          <StudySurface padding="md">
            <EmptyState
              chineseMark="满分"
              title="Every answer was correct"
              description="Switch to All questions to inspect explanations and model sentences, or retake later to confirm long-term retention."
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  leadingIcon={<Trophy className="w-4 h-4" />}
                  onClick={() => onReviewScopeChange('all')}
                >
                  Inspect all questions
                </Button>
              }
            />
          </StudySurface>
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
              const alreadyFlagged = flags.some(
                (f) => f.quizId === quiz.id && f.questionId === q.id
              );
              const isAddedToFsrs = q.lexemeId ? addedFsrsIds.has(q.lexemeId) : false;

              return (
                <article
                  key={q.id}
                  className={`rounded-[16px] bg-[var(--surface)] border p-4 sm:p-5 space-y-3 ${
                    ok ? 'border-[var(--border)]' : 'border-[var(--seal)]/50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--ink-muted)]">
                      {q.skill}
                      {q.hskPart ? ` · ${q.hskPart}` : ''}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold ${
                        ok ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'
                      }`}
                    >
                      {ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {ok ? 'Correct' : 'Missed'}
                    </span>
                  </div>

                  {q.promptZh && (
                    <div lang="zh-Hans" className="font-hanzi text-2xl leading-snug text-[var(--ink)]">
                      {q.promptZh}
                    </div>
                  )}
                  <div className="text-sm font-medium leading-relaxed text-[var(--ink)]">
                    {q.prompt}
                  </div>

                  {q.passageText && (
                    <DisclosureRow
                      title={q.passageTitle ? `Show passage · ${q.passageTitle}` : 'Show passage'}
                    >
                      <div
                        lang="zh-Hans"
                        className="font-hanzi text-base leading-relaxed whitespace-pre-line p-3 rounded-[10px] bg-[var(--bg)] border border-[var(--divider)] text-[var(--ink)]"
                      >
                        {q.passageText}
                      </div>
                    </DisclosureRow>
                  )}

                  {q.detail && (
                    <div className="text-sm text-[var(--ink-secondary-text)] leading-relaxed">
                      {q.detail}
                    </div>
                  )}

                  {q.kind === 'zaoju' && q.zaojuTargetWord && (
                    <div className="text-xs text-[var(--ink-muted)]">
                      Target word:{' '}
                      <span lang="zh-Hans" className="font-hanzi text-base text-[var(--ink)]">
                        {q.zaojuTargetWord}
                      </span>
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div
                      className={`rounded-[10px] border-l-[3px] px-3 py-2.5 ${
                        ok
                          ? 'border-[var(--jade-fill)] bg-[var(--jade-soft)]/70'
                          : 'border-[var(--seal-fill)] bg-[var(--seal-soft)]/70'
                      }`}
                    >
                      <div className="text-xs font-medium text-[var(--ink-muted)]">Your answer</div>
                      <div
                        className={`mt-1 font-semibold break-words text-[var(--ink)] ${
                          q.kind !== 'matching' && q.kind !== 'true-false' && hasHanzi(userDisplay)
                            ? 'font-hanzi text-base'
                            : 'text-sm'
                        }`}
                      >
                        {userDisplay}
                      </div>
                    </div>
                    <div className="rounded-[10px] border-l-[3px] border-[var(--jade-fill)] bg-[var(--jade-soft)]/70 px-3 py-2.5">
                      <div className="text-xs font-medium text-[var(--ink-muted)]">
                        Correct answer
                      </div>
                      <div
                        className={`mt-1 font-semibold break-words text-[var(--ink)] ${
                          q.kind !== 'matching' &&
                          q.kind !== 'true-false' &&
                          hasHanzi(correctDisplay)
                            ? 'font-hanzi text-base'
                            : 'text-sm'
                        }`}
                      >
                        {correctDisplay}
                      </div>
                    </div>
                  </div>

                  {q.kind === 'zaoju' && (q.zaojuModels ?? []).length > 0 && (
                    <div className="rounded-[10px] bg-[var(--bg)] border border-[var(--divider)] px-3.5 py-2.5 text-xs">
                      <div className="font-semibold text-[var(--ink-muted)] mb-1">
                        Model sentences · 参考例句
                      </div>
                      <ul className="space-y-1">
                        {(q.zaojuModels ?? []).map((m, i) => (
                          <li key={i} lang="zh-Hans" className="font-hanzi text-base leading-snug">
                            {m}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {q.explanation && (
                    <p className="text-sm leading-relaxed text-[var(--ink-secondary-text)]">
                      {q.explanation}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--divider)]">
                    <div className="flex items-center gap-2">
                      {!ok && q.lexemeId && (
                        <button
                          type="button"
                          disabled={isAddedToFsrs}
                          onClick={() => onAddSingleMissedToFsrs(q.lexemeId!)}
                          className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-[10px] border text-xs font-semibold cursor-pointer transition-colors duration-[var(--dur-fast)] ${
                            isAddedToFsrs
                              ? 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)] cursor-default'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                          }`}
                        >
                          <BookmarkCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{isAddedToFsrs ? 'Added to FSRS ✓' : 'Add to FSRS'}</span>
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onFlagQuestion(q)}
                      disabled={alreadyFlagged}
                      className="inline-flex items-center px-3 min-h-[44px] rounded-[10px] border border-transparent text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer disabled:opacity-60 disabled:cursor-default transition-colors duration-[var(--dur-fast)]"
                    >
                      {alreadyFlagged ? 'Flagged for review' : 'Flag ambiguous item'}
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
