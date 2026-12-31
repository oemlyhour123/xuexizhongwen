import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Award,
  Compass,
  ListChecks,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { LessonStudio, type LessonStudioMode } from '../components/LessonStudio.tsx';
import { SealStamp } from '../components/SealStamp.tsx';
import { Button, ChapterHeading, StudyExpression } from '../components/ui/index.ts';
import {
  getBookIdFromNumber,
  getBookNumberFromId,
  getBookVolumeMeta,
  type ZhongwenBookNumber,
} from '../data/bookCatalog.ts';
import type { StudyExpressionContext } from '../data/studyExpressions.ts';
import type { AppSettings } from '../lib/db.ts';
import type { ReviewLogEntry, StudyRecord } from '../lib/fsrs.ts';
import type { QuizAttemptRecord } from '../lib/quizEngine.ts';
import { formatScript } from '../lib/scriptConverter.ts';
import {
  getBookUnitSummaries,
  getFoundationReadCompleteKey,
  getLessonStudyContext,
  getMasteryQuizId,
  getUnitReviewQuizId,
} from '../lib/studyContext.ts';
import type { BookId } from '../types/curriculum.ts';
import type { CharacterTileEntry } from '../lib/lessonVocabulary.ts';

export type FoundationLessonMode = LessonStudioMode;

export interface FoundationLessonPageProps {
  bookId: Exclude<BookId, 'b5'>;
  lessonNumber: number;
  initialMode?: FoundationLessonMode;
  initialWritingChar?: string;
  records: StudyRecord[];
  logs: ReviewLogEntry[];
  quizAttempts: QuizAttemptRecord[];
  settings: AppSettings;
  onSelectLesson: (lessonNumber: number) => void;
  onModeChange?: (mode: FoundationLessonMode) => void;
  onOpenQuiz: (quizId: string) => void;
  onOpenInHanziLab: (char: string, lessonId: string) => void;
  onPracticeWriting: (entry: CharacterTileEntry) => void;
  onOpenDiagnostic: (lessonId: string) => void;
  onOpenBookChooser: () => void;
  onEnrollLesson: (lessonId: string) => Promise<number | void> | void;
  onRefreshData: () => void | Promise<void>;
  onSwitchToNextBook?: (nextBookId: BookId) => void;
}

function expressionContextForMode(mode: FoundationLessonMode): StudyExpressionContext {
  switch (mode) {
    case 'read':
    case 'reader':
      return 'reading';
    case 'write':
      return 'writing';
    case 'listen':
    case 'speak':
      return 'listen-speak';
    case 'quiz':
    default:
      return 'study-path';
  }
}

export function FoundationLessonPage({
  bookId,
  lessonNumber,
  initialMode = 'words',
  initialWritingChar,
  records,
  logs,
  quizAttempts,
  settings,
  onSelectLesson,
  onModeChange,
  onOpenQuiz,
  onOpenInHanziLab,
  onPracticeWriting,
  onOpenDiagnostic,
  onOpenBookChooser,
  onEnrollLesson,
  onRefreshData,
  onSwitchToNextBook,
}: FoundationLessonPageProps) {
  const [activeMode, setActiveMode] = useState<FoundationLessonMode>(initialMode);

  useEffect(() => {
    setActiveMode(initialMode);
  }, [initialMode, initialWritingChar, bookId, lessonNumber]);

  const bookNumber = getBookNumberFromId(bookId) as ZhongwenBookNumber;
  const volumeMeta = getBookVolumeMeta(bookNumber);
  const ctx = useMemo(
    () => getLessonStudyContext(bookId, lessonNumber),
    [bookId, lessonNumber]
  );
  const unitSummaries = useMemo(() => getBookUnitSummaries(bookId), [bookId]);
  const unitMeta = unitSummaries[ctx.unitNumber - 1];
  const isTraditional = settings.scriptMode === 'traditional';
  const zhLang = isTraditional ? 'zh-Hant' : 'zh-Hans';

  const readCompleteKey = getFoundationReadCompleteKey(bookId, lessonNumber);
  const isReadComplete = useMemo(
    () => logs.some((l) => l.lexemeId === readCompleteKey),
    [logs, readCompleteKey]
  );

  const unitReviewQuizId = getUnitReviewQuizId(bookId, ctx.unitNumber);
  const masteryQuizId = getMasteryQuizId(bookId);
  const nextBookNumber = (bookNumber + 1) as ZhongwenBookNumber;
  const nextBookId = getBookIdFromNumber(nextBookNumber);

  const handleModeChange = (nextMode: FoundationLessonMode) => {
    setActiveMode(nextMode);
    onModeChange?.(nextMode);
  };

  const titleZhDisplay = formatScript(ctx.titleZh, settings.scriptMode);
  const unitTitleDisplay = formatScript(unitMeta?.title ?? `Unit ${ctx.unitNumber}`, settings.scriptMode);
  const volumeTitleDisplay = formatScript(volumeMeta.titleZh, settings.scriptMode);

  return (
    <div className="mx-auto w-full max-w-[920px] space-y-5 sm:space-y-6 pb-8">
      {/* Top context links */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenBookChooser}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-medium text-[var(--ink-secondary-text)] hover:border-[var(--border-strong)] hover:text-[var(--ink)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <span
            aria-hidden="true"
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: `var(${volumeMeta.accentVar})` }}
          />
          <span lang={zhLang} className="font-songti font-semibold" style={{ color: `var(${volumeMeta.textVar})` }}>
            {volumeTitleDisplay}
          </span>
          <span className="text-[var(--ink-muted)]">· {volumeMeta.titleEn}</span>
          <ArrowLeftRight className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
        </button>

        <Button
          variant="quiet"
          size="sm"
          leadingIcon={<Compass className="w-4 h-4" aria-hidden="true" />}
          onClick={() => onOpenDiagnostic(ctx.canonicalLessonId)}
        >
          Foundations readiness
        </Button>
      </div>

      {/* Chapter heading with 四君子 motif & earned-only 已读 seal */}
      <ChapterHeading
        number={lessonNumber}
        titleZh={titleZhDisplay}
        titleEn={ctx.titleEn}
        motifUnit={ctx.unitNumber}
        unitTagZh={unitTitleDisplay}
        unitTagEn={`Unit ${ctx.unitNumber}`}
        ruleColor={`var(${volumeMeta.accentVar})`}
        scriptLang={zhLang}
        headingAs="h1"
        size="md"
        trailing={
          isReadComplete ? (
            <SealStamp
              label="已读"
              size="md"
              scriptMode={settings.scriptMode}
              ariaLabel="Lesson reading completed"
            />
          ) : undefined
        }
      />

      {/* Lesson navigation bar (1–12 within active Foundation book) */}
      <nav
        aria-label={`Book ${bookNumber} lessons`}
        className="flex flex-wrap items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-2.5 sm:p-3"
      >
        <Button
          variant="secondary"
          size="sm"
          disabled={lessonNumber <= 1}
          leadingIcon={<ArrowLeft className="w-4 h-4" aria-hidden="true" />}
          onClick={() => onSelectLesson(Math.max(1, lessonNumber - 1))}
        >
          Prev
        </Button>

        <label className="sr-only" htmlFor="foundation-lesson-select">
          Select lesson in Book {bookNumber}
        </label>
        <select
          id="foundation-lesson-select"
          value={lessonNumber}
          onChange={(e) => onSelectLesson(Number(e.target.value))}
          className="min-h-[44px] min-w-0 flex-1 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm sm:text-base font-medium text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          {Array.from({ length: 12 }, (_, idx) => {
            const num = idx + 1;
            const info = getLessonStudyContext(bookId, num);
            return (
              <option key={num} value={num}>
                Lesson {num}: {formatScript(info.titleZh, settings.scriptMode)} · {info.titleEn}
              </option>
            );
          })}
        </select>

        {lessonNumber < 12 ? (
          <Button
            variant="secondary"
            size="sm"
            trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
            onClick={() => onSelectLesson(lessonNumber + 1)}
          >
            Next
          </Button>
        ) : (
          <Button
            variant="primary"
            size="sm"
            leadingIcon={<Award className="w-4 h-4" aria-hidden="true" />}
            onClick={() => onOpenQuiz(masteryQuizId)}
          >
            Mastery Test
          </Button>
        )}
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <StudyExpression
          context={expressionContextForMode(activeMode)}
          scriptMode={settings.scriptMode}
          compact
        />
        {lessonNumber % 3 === 0 && (
          <Button
            variant="quiet"
            size="sm"
            leadingIcon={<ListChecks className="w-4 h-4" aria-hidden="true" />}
            onClick={() => onOpenQuiz(unitReviewQuizId)}
          >
            Take Unit {ctx.unitNumber} Review
          </Button>
        )}
      </div>

      {/* Controlled Lesson Studio workspace */}
      <LessonStudio
        book={bookNumber}
        lessonNumber={lessonNumber}
        initialMode={activeMode}
        initialWritingChar={initialWritingChar}
        hideSelectors={true}
        settings={settings}
        records={records}
        logs={logs}
        quizAttempts={quizAttempts}
        onModeChange={handleModeChange}
        onOpenQuiz={onOpenQuiz}
        onOpenInHanziLab={onOpenInHanziLab}
        onPracticeWriting={(entry) => {
          setActiveMode('write');
          onPracticeWriting(entry);
        }}
        onEnrollLesson={onEnrollLesson}
        onRefreshData={onRefreshData}
      />

      {/* End-of-volume continuation at Lesson 12 (never loops back to Lesson 1) */}
      {lessonNumber === 12 && (
        <section
          aria-label="Volume completion next steps"
          className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-4"
        >
          <div className="space-y-1">
            <h2 className="font-songti text-xl font-semibold text-[var(--ink)]">
              End of {volumeMeta.titleEn}
            </h2>
            <p className="text-sm text-[var(--ink-secondary-text)] leading-[var(--leading-body)]">
              Finish Unit 4 with a review or take the full {volumeMeta.titleEn} Mastery Test before
              moving on to Book {nextBookNumber}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              size="md"
              leadingIcon={<ListChecks className="w-4 h-4" aria-hidden="true" />}
              onClick={() => onOpenQuiz(unitReviewQuizId)}
            >
              Unit 4 Review
            </Button>
            <Button
              variant="primary"
              size="md"
              leadingIcon={<Award className="w-4 h-4" aria-hidden="true" />}
              onClick={() => onOpenQuiz(masteryQuizId)}
            >
              Take Book {bookNumber} Mastery Test
            </Button>
            {onSwitchToNextBook && (
              <Button
                variant="quiet"
                size="md"
                trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                onClick={() => onSwitchToNextBook(nextBookId)}
              >
                Open Book {nextBookNumber}
              </Button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
