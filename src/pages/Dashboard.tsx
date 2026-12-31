import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  Award,
  Check,
  Clock,
  ListChecks,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookSeriesShelf, type BookShelfProgress } from '../components/BookSeriesShelf.tsx';
import { LegalLinks } from '../components/LegalLinks.tsx';
import type { NavTab } from '../components/Layout.tsx';
import { SealStamp } from '../components/SealStamp.tsx';
import { getSyncPresentation } from '../components/shell/navConfig.ts';
import { GuidedLessonPath } from '../components/study/GuidedLessonPath.tsx';
import { StudyPath } from '../components/study/StudyPath.tsx';
import { ToneColoredWord } from '../components/ToneText.tsx';
import {
  Button,
  ChapterHeading,
  DisclosureRow,
  IconButton,
  InlineNotice,
  ProgressLine,
  SectionHeader,
  SegmentedControl,
  StudyExpression,
  StudySurface,
  UnitMotif,
} from '../components/ui/index.ts';
import {
  getBookIdFromNumber,
  getBookNumberFromId,
  getBookVolumeMeta,
  type ZhongwenBookNumber,
} from '../data/bookCatalog.ts';
import {
  LEXEME_MAP,
  UNIQUE_PREREQ_CATALOG,
  getLessonById,
} from '../data/curriculum.ts';
import { getLessonIllustrations } from '../data/lessonIllustrations.ts';
import { getLessonBridgeStats } from '../data/zhongwenBridge.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import type { AppSettings, PrereqStatusRecord, ZaojuEntry } from '../lib/db.ts';
import {
  computeFourStrands,
  formatIntervalShort,
  type DailyQueueResult,
  type LearningStrand,
  type ReviewLogEntry,
  type StudyRecord,
} from '../lib/fsrs.ts';
import { computeLessonProgressRing, computeStudyRhythm } from '../lib/focusReview.ts';
import { isRecognitionMastered } from '../lib/hanziGuidedPractice.ts';
import { buildGuidedLessonPath, type GuidedPathTarget } from '../lib/guidedPath.ts';
import type { QuizAttemptRecord } from '../lib/quizEngine.ts';
import { buildFoundationReadingParts, buildReaderParts, loadCompletedReaderParts, loadLastReaderPart } from '../lib/readerParts.ts';
import type { AppRouteState } from '../lib/router.ts';
import {
  buildGlobalReviewSummary,
  normalizeEnrollmentOutcome,
  type EnrollmentOutcome,
  type GlobalReviewSummary,
} from '../lib/reviewSummary.ts';
import { formatScript } from '../lib/scriptConverter.ts';
import { extractHanziChars } from '../lib/strokeGrading.ts';
import {
  getBookUnitSummaries,
  getFinalReviewQuizId,
  getLessonStudyContext,
  getMasteryQuizId,
  isFoundationBook,
  parseCanonicalLessonId,
  type StudyUnitNumber,
} from '../lib/studyContext.ts';
import {
  computeLessonEvidence,
  hasBookMeaningfulActivity,
  type StudyStep,
} from '../lib/studyEvidence.ts';
import {
  buildLessonStudyPath,
  computeStudyRecommendation,
} from '../lib/studyPath.ts';
import type { SyncStatus } from '../lib/syncCoordinator.ts';
import type { BookId, UnitReviewData } from '../types/curriculum.ts';

interface DashboardProps {
  records: StudyRecord[];
  prereqs: PrereqStatusRecord[];
  logs: ReviewLogEntry[];
  quizAttempts?: QuizAttemptRecord[];
  zaojuEntries?: ZaojuEntry[];
  queueInfo: DailyQueueResult;
  reviewSummary?: GlobalReviewSummary;
  settings: AppSettings;
  activeBookId?: BookId;
  activeLessonNumber?: number;
  storagePersisted?: boolean;
  cloudEmail?: string | null;
  cloudLastSynced?: string | null;
  cloudSyncing?: boolean;
  cloudError?: string | null;
  syncStatus?: SyncStatus;
  onNavigate: (
    tab: NavTab,
    opts?: {
      bookId?: BookId;
      lessonId?: string;
      lessonMode?: AppRouteState['lessonMode'];
      practiceSkill?: AppRouteState['practiceSkill'];
      char?: string;
      workshopTab?: 'grammar' | 'zaoju' | 'speaking' | 'reviews';
      reviewId?: UnitReviewData['id'];
      quizId?: string;
      quizBook?: ZhongwenBookNumber;
      hanziMode?: 'lesson' | 'contrast';
      hanziContrastSubTab?: 'lookalikes' | 'polyphones';
      diagnosticLessonId?: string;
    }
  ) => void;
  onSwitchBook?: (bookId: BookId, opts?: { lessonNumber?: number }) => void;
  onOpenBookChooser?: () => void;
  onEnrollLesson: (lessonId: string) => Promise<EnrollmentOutcome | number | void> | void;
  onEnrollUnit: (
    unitNumber: number,
    bookId?: BookId
  ) => Promise<EnrollmentOutcome | number | void> | void;
  onRefreshData?: () => void;
  onOpenInHanziLab?: (char: string, lessonId: string) => void;
  onOpenQuiz?: (lessonId: string) => void;
}

const formatCount = (n: number) => new Intl.NumberFormat().format(n);
const isPlayableLexeme = (id: string) => LEXEME_MAP.has(id);
const isWritableLexeme = (id: string) =>
  extractHanziChars(LEXEME_MAP.get(id)?.word ?? '').length > 0;

const STRAND_META: Array<{
  key: LearningStrand;
  label: string;
  short: string;
  targetTab: NavTab;
  colorVar: string;
}> = [
  {
    key: 'input',
    label: 'Meaning-Focused Input',
    short: 'Input',
    targetTab: 'reader',
    colorVar: '--jade',
  },
  {
    key: 'language',
    label: 'Language-Focused Study',
    short: 'Study',
    targetTab: 'review',
    colorVar: '--accent',
  },
  {
    key: 'output',
    label: 'Meaning-Focused Output',
    short: 'Output',
    targetTab: 'workshop',
    colorVar: '--book-4',
  },
  {
    key: 'fluency',
    label: 'Fluency Development',
    short: 'Fluency',
    targetTab: 'reader',
    colorVar: '--book-2',
  },
];

const BOOK5_ALL_LEXEME_IDS = new Set(
  getBookUnitSummaries('b5').flatMap((u) =>
    u.lessons.flatMap((l) => l.enrollableLexemeIds)
  )
);

export function Dashboard({
  records,
  prereqs,
  logs,
  quizAttempts = [],
  zaojuEntries = [],
  queueInfo,
  reviewSummary,
  settings,
  activeBookId = 'b5',
  activeLessonNumber,
  storagePersisted,
  cloudEmail,
  cloudLastSynced,
  cloudSyncing,
  cloudError,
  syncStatus,
  onNavigate,
  onSwitchBook,
  onOpenBookChooser,
  onEnrollLesson,
  onEnrollUnit,
}: DashboardProps) {
  const isTraditional = settings.scriptMode === 'traditional';
  const zhLang = isTraditional ? 'zh-Hant' : 'zh-Hans';
  const activeBookNumber = getBookNumberFromId(activeBookId) as ZhongwenBookNumber;
  const bookMeta = getBookVolumeMeta(activeBookNumber);
  const isFoundation = isFoundationBook(activeBookId);

  const recordMap = useMemo(
    () => new Map(records.map((r) => [r.lexemeId, r])),
    [records]
  );
  const prereqMap = useMemo(
    () => new Map(prereqs.map((p) => [p.char, p.status])),
    [prereqs]
  );
  const strands = useMemo(() => computeFourStrands(logs), [logs]);

  const effectiveSummary = useMemo<GlobalReviewSummary>(() => {
    if (reviewSummary) return reviewSummary;
    return buildGlobalReviewSummary({
      records,
      logs,
      config: {
        newPerDay: settings.newPerDay,
        maxReviewsPerDay: settings.maxReviewsPerDay,
        desiredRetention: settings.desiredRetention,
      },
      now: new Date(),
      isPlayable: isPlayableLexeme,
      isWritable: isWritableLexeme,
    });
  }, [
    reviewSummary,
    records,
    logs,
    settings.newPerDay,
    settings.maxReviewsPerDay,
    settings.desiredRetention,
  ]);

  // Active lesson resolution stays strictly inside activeBookId.
  const focusLessonNumber = useMemo(() => {
    if (
      typeof activeLessonNumber === 'number' &&
      Number.isFinite(activeLessonNumber) &&
      activeLessonNumber >= 1 &&
      activeLessonNumber <= 12
    ) {
      return Math.floor(activeLessonNumber);
    }
    const loc = settings.lastStudyLocation;
    if (loc?.lessonId) {
      const parsed = parseCanonicalLessonId(loc.lessonId, activeBookId);
      if (parsed.bookId === activeBookId) {
        return parsed.lessonNumber;
      }
    }
    return 1;
  }, [activeLessonNumber, settings.lastStudyLocation, activeBookId]);

  const focusContext = useMemo(
    () => getLessonStudyContext(activeBookId, focusLessonNumber),
    [activeBookId, focusLessonNumber]
  );

  const unitSummaries = useMemo(
    () => getBookUnitSummaries(activeBookId),
    [activeBookId]
  );

  const activeUnitSummary = unitSummaries[focusContext.unitNumber - 1] ?? unitSummaries[0];

  const focusEvidence = useMemo(
    () =>
      computeLessonEvidence({
        context: focusContext,
        records: recordMap,
        prereqs: prereqMap,
        logs,
        quizAttempts,
        zaojuEntries,
      }),
    [focusContext, recordMap, prereqMap, logs, quizAttempts, zaojuEntries]
  );

  const studyPathSteps = useMemo(
    () => buildLessonStudyPath(focusEvidence, effectiveSummary.totalDueNow),
    [focusEvidence, effectiveSummary.totalDueNow]
  );

  const recommendation = useMemo(
    () =>
      computeStudyRecommendation({
        evidence: focusEvidence,
        globalReviewDueNow: effectiveSummary.totalDueNow,
        quizAttempts,
        logs,
        unitNumber: focusContext.unitNumber,
      }),
    [focusEvidence, effectiveSummary.totalDueNow, quizAttempts, logs, focusContext.unitNumber]
  );

  const bookHasActivity = useMemo(
    () =>
      hasBookMeaningfulActivity(activeBookId, {
        logs,
        quizAttempts,
        zaojuEntries,
      }),
    [activeBookId, logs, quizAttempts, zaojuEntries]
  );

  const focusPlate = !isFoundation
    ? getLessonIllustrations(focusContext.canonicalLessonId, 'main')[0] ?? null
    : null;

  const focusBridge = useMemo(
    () =>
      !isFoundation
        ? getLessonBridgeStats(focusContext.canonicalLessonId, prereqMap)
        : null,
    [isFoundation, focusContext.canonicalLessonId, prereqMap]
  );

  const [selectedUnitNumber, setSelectedUnitNumber] = useState<StudyUnitNumber>(
    focusContext.unitNumber
  );
  const [dashboardView, setDashboardView] = useState<'lessons' | 'progress'>('lessons');
  const [pathView, setPathView] = useState<'guided' | 'checklist'>('guided');
  const [enrollBusyKey, setEnrollBusyKey] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    tone: 'success' | 'info' | 'danger';
    message: string;
    retry?: () => void;
  } | null>(null);

  useEffect(() => {
    setSelectedUnitNumber(focusContext.unitNumber);
  }, [activeBookId, focusContext.unitNumber]);

  const todayFormatted = useMemo(
    () =>
      new Intl.DateTimeFormat('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(new Date()),
    []
  );

  const selectedUnit =
    unitSummaries.find((u) => u.unitNumber === selectedUnitNumber) ?? unitSummaries[0];

  const unitLessonEvidences = useMemo(
    () =>
      selectedUnit.lessons.map((ctx) => ({
        context: ctx,
        evidence: computeLessonEvidence({
          context: ctx,
          records: recordMap,
          prereqs: prereqMap,
          logs,
          quizAttempts,
          zaojuEntries,
        }),
      })),
    [selectedUnit, recordMap, prereqMap, logs, quizAttempts, zaojuEntries]
  );

  const unitEnrolledCount = unitLessonEvidences.reduce(
    (sum, item) => sum + item.evidence.review.enrolledCount,
    0
  );
  const unitTotalCount = unitLessonEvidences.reduce(
    (sum, item) => sum + item.evidence.review.totalCount,
    0
  );
  const unitFullyEnrolled = unitTotalCount > 0 && unitEnrolledCount === unitTotalCount;

  const book5MasteredCount = useMemo(
    () =>
      records.filter(
        (r) =>
          isRecognitionMastered(r) &&
          BOOK5_ALL_LEXEME_IDS.has(r.lexemeId)
      ).length,
    [records]
  );
  const book5Prereqs = useMemo(
    () => UNIQUE_PREREQ_CATALOG.filter((p) => p.inBook5),
    []
  );
  const book5Cleared = book5Prereqs.filter(
    (p) => prereqMap.get(p.char) === 'known'
  ).length;

  const seriesProgress = useMemo<
    Partial<Record<ZhongwenBookNumber, BookShelfProgress>>
  >(() => {
    const out: Partial<Record<ZhongwenBookNumber, BookShelfProgress>> = {};
    for (const b of [1, 2, 3, 4] as const) {
      const items = UNIQUE_PREREQ_CATALOG.filter((p) => p.book === b);
      const known = items.filter((p) => prereqMap.get(p.char) === 'known').length;
      const pct = items.length ? Math.round((known / items.length) * 100) : 0;
      out[b] = {
        completed: known,
        total: items.length,
        metricLabel: `${pct}% ready`,
      };
    }
    out[5] = {
      completed: book5MasteredCount,
      total: BOOK5_ALL_LEXEME_IDS.size,
      metricLabel: `${formatCount(book5MasteredCount)} / ${formatCount(BOOK5_ALL_LEXEME_IDS.size)} mastered`,
    };
    return out;
  }, [prereqMap, book5MasteredCount]);

  const lowestStrand = useMemo(
    () =>
      STRAND_META.slice().sort(
        (a, b) => strands[a.key].pct - strands[b.key].pct
      )[0],
    [strands]
  );

  // Preview up to 4 due words for quick optional peek (unclamped glosses).
  const dueWordPreview = useMemo(() => {
    const out: Array<NonNullable<ReturnType<typeof LEXEME_MAP.get>>> = [];
    const seen = new Set<string>();
    for (const rec of queueInfo.queue) {
      if (out.length >= 4) break;
      if (seen.has(rec.lexemeId)) continue;
      const entry = LEXEME_MAP.get(rec.lexemeId);
      if (!entry) continue;
      seen.add(rec.lexemeId);
      out.push(entry);
    }
    return out;
  }, [queueInfo.queue]);

  const handleSafeEnrollLesson = useCallback(
    async (lessonId: string, label: string) => {
      if (enrollBusyKey !== null) return;
      setEnrollBusyKey(lessonId);
      setActionFeedback(null);
      try {
        const res = await onEnrollLesson(lessonId);
        const outcome = normalizeEnrollmentOutcome(
          res,
          `No enrollable cards are available for ${label} yet.`
        );
        if (outcome.status === 'error') {
          setActionFeedback({
            tone: 'danger',
            message: outcome.error || `Could not enroll ${label}. Please try again.`,
            retry: () => void handleSafeEnrollLesson(lessonId, label),
          });
        } else if (outcome.status === 'added') {
          setActionFeedback({
            tone: 'success',
            message: `Added ${formatCount(outcome.added)} ${outcome.added === 1 ? 'card' : 'cards'} from ${label} to your review schedule.`,
          });
        } else if (outcome.status === 'unavailable') {
          setActionFeedback({
            tone: 'info',
            message: outcome.error || `No enrollable cards found in ${label}.`,
          });
        } else {
          setActionFeedback({
            tone: 'info',
            message: `${label} is already enrolled in your review schedule.`,
          });
        }
      } catch (err) {
        setActionFeedback({
          tone: 'danger',
          message:
            err instanceof Error
              ? `Could not enroll ${label}: ${err.message}`
              : `Could not enroll ${label}. Please try again.`,
          retry: () => void handleSafeEnrollLesson(lessonId, label),
        });
      } finally {
        setEnrollBusyKey(null);
      }
    },
    [enrollBusyKey, onEnrollLesson]
  );

  const handleSafeEnrollUnit = useCallback(
    async (unitNumber: StudyUnitNumber) => {
      if (enrollBusyKey !== null) return;
      const busyKey = `${activeBookId}-unit-${unitNumber}`;
      setEnrollBusyKey(busyKey);
      setActionFeedback(null);
      try {
        const res = await onEnrollUnit(unitNumber, activeBookId);
        const outcome = normalizeEnrollmentOutcome(
          res,
          `No enrollable cards are available for ${bookMeta.titleEn} Unit ${unitNumber}.`
        );
        if (outcome.status === 'error') {
          setActionFeedback({
            tone: 'danger',
            message:
              outcome.error ||
              `Could not enroll ${bookMeta.titleEn} Unit ${unitNumber}. Please try again.`,
            retry: () => void handleSafeEnrollUnit(unitNumber),
          });
        } else if (outcome.status === 'added') {
          setActionFeedback({
            tone: 'success',
            message: `Added ${formatCount(outcome.added)} ${outcome.added === 1 ? 'card' : 'cards'} from ${bookMeta.titleEn} Unit ${unitNumber} to your review schedule.`,
          });
        } else if (outcome.status === 'unavailable') {
          setActionFeedback({
            tone: 'info',
            message:
              outcome.error ||
              `No enrollable cards found in ${bookMeta.titleEn} Unit ${unitNumber}.`,
          });
        } else {
          setActionFeedback({
            tone: 'info',
            message: `${bookMeta.titleEn} Unit ${unitNumber} is already enrolled.`,
          });
        }
      } catch (err) {
        setActionFeedback({
          tone: 'danger',
          message:
            err instanceof Error
              ? `Could not enroll ${bookMeta.titleEn} Unit ${unitNumber}: ${err.message}`
              : `Could not enroll ${bookMeta.titleEn} Unit ${unitNumber}. Please try again.`,
          retry: () => void handleSafeEnrollUnit(unitNumber),
        });
      } finally {
        setEnrollBusyKey(null);
      }
    },
    [activeBookId, bookMeta.titleEn, enrollBusyKey, onEnrollUnit]
  );

  const handleSelectStep = useCallback(
    (step: StudyStep) => {
      switch (step) {
        case 'prepare':
          onNavigate('diagnostic', {
            bookId: activeBookId,
            diagnosticLessonId: focusContext.canonicalLessonId,
          });
          return;
        case 'read-listen':
          onNavigate('reader', {
            bookId: activeBookId,
            lessonId: focusContext.canonicalLessonId,
          });
          return;
        case 'write':
          onNavigate('hanzi', {
            bookId: activeBookId,
            lessonId: focusContext.canonicalLessonId,
          });
          return;
        case 'output':
          if (!isFoundation) {
            onNavigate('workshop', {
              bookId: 'b5',
              lessonId: focusContext.canonicalLessonId,
              workshopTab: 'zaoju',
            });
          }
          return;
        case 'quiz':
          onNavigate('quiz', {
            bookId: activeBookId,
            quizId: focusContext.canonicalQuizId,
            lessonId: focusContext.canonicalLessonId,
          });
          return;
        case 'review':
          if (focusEvidence.review.missingCount > 0 && effectiveSummary.totalDueNow === 0) {
            void handleSafeEnrollLesson(
              focusContext.canonicalLessonId,
              `${bookMeta.titleEn} Lesson ${focusContext.lessonNumber}`
            );
          } else {
            onNavigate('review');
          }
          return;
      }
    },
    [
      activeBookId,
      bookMeta.titleEn,
      effectiveSummary.totalDueNow,
      focusContext,
      focusEvidence.review.missingCount,
      handleSafeEnrollLesson,
      isFoundation,
      onNavigate,
    ]
  );

  const handleRecommendationPrimary = () => {
    if (recommendation.step === 'next-book') {
      if (onSwitchBook) {
        onSwitchBook(recommendation.bookId, {
          lessonNumber: recommendation.lessonNumber ?? 1,
        });
      } else {
        onNavigate('dashboard', { bookId: recommendation.bookId });
      }
      return;
    }
    if (recommendation.targetTab === 'diagnostic') {
      onNavigate('diagnostic', {
        bookId: recommendation.bookId,
        diagnosticLessonId: focusContext.canonicalLessonId,
      });
      return;
    }
    if (recommendation.targetTab === 'quiz') {
      onNavigate('quiz', {
        bookId: recommendation.bookId,
        quizId: recommendation.quizId ?? focusContext.canonicalQuizId,
        lessonId: focusContext.canonicalLessonId,
      });
      return;
    }
    if (recommendation.targetTab === 'review') {
      onNavigate('review');
      return;
    }
    const targetLessonId = getLessonStudyContext(
      recommendation.bookId,
      recommendation.lessonNumber ?? focusContext.lessonNumber
    ).canonicalLessonId;
    onNavigate(recommendation.targetTab, {
      bookId: recommendation.bookId,
      lessonId: targetLessonId,
      ...(recommendation.targetTab === 'workshop' ? { workshopTab: 'zaoju' } : {}),
    });
  };

  const handleSeriesBookSelect = (bookNum: ZhongwenBookNumber) => {
    const targetBookId = getBookIdFromNumber(bookNum);
    if (onSwitchBook) {
      onSwitchBook(targetBookId);
    } else {
      onNavigate('dashboard', { bookId: targetBookId });
    }
  };

  const sync = getSyncPresentation(
    syncStatus,
    Boolean(cloudSyncing),
    cloudEmail ?? null,
    cloudLastSynced ?? null,
    cloudError ?? null,
    Boolean(storagePersisted)
  );
  const syncTitle = cloudEmail
    ? `${cloudEmail}${
        cloudError
          ? ` · error: ${cloudError}`
          : cloudLastSynced
            ? ` · last synced ${new Date(cloudLastSynced).toLocaleString()}`
            : ''
      }`
    : storagePersisted
      ? 'Storage persisted on this device'
      : 'Stored locally in IndexedDB';

  const openSyncSettings = () => {
    window.dispatchEvent(new Event('zhongwen5-open-sync-settings'));
  };

  const titleZhDisplay = formatScript(
    focusContext.titleZh || bookMeta.titleZh,
    settings.scriptMode
  );
  const volumeTitleZh = formatScript(bookMeta.titleZh, settings.scriptMode);
  const unitTagZh = formatScript(
    activeUnitSummary?.title ?? `Unit ${focusContext.unitNumber}`,
    settings.scriptMode
  );

  const waitLabel =
    effectiveSummary.isWaitingForNextStep && effectiveSummary.futureNextDueAt !== null
      ? formatIntervalShort(new Date(effectiveSummary.futureNextDueAt), new Date())
      : null;

  const finalReviewQuizId = getFinalReviewQuizId(activeBookId);
  const masteryQuizId = getMasteryQuizId(activeBookId);

  const sectionOptions = [
    { id: 'lessons' as const, label: 'Lessons & Review', controlsId: 'curriculum-section' },
    { id: 'progress' as const, label: 'Progress & Series', controlsId: 'dashboard-progress-panel' },
  ];

  const unitOptions = unitSummaries.map((u) => ({
    id: String(u.unitNumber),
    label: `Unit ${u.unitNumber}`,
  }));

  const rhythm = computeStudyRhythm(logs);
  const ring = computeLessonProgressRing(focusEvidence);
  const readerProgress = (() => {
    const id = focusContext.canonicalLessonId;
    const last = loadLastReaderPart(id, 'main');
    if (isFoundation) {
      const parts = buildFoundationReadingParts(focusContext.keySentence, focusContext.targetChars);
      return 100 * Math.max(0, parts.findIndex((part) => part.id === last)) / parts.length;
    }
    const parts = buildReaderParts(getLessonById(id), 'main');
    const completed = new Set(loadCompletedReaderParts(id, 'main'));
    const count = parts.filter((part) => completed.has(part.id)).length;
    return Math.max(parts.some((part) => part.id === last) ? 10 : 0, parts.length ? 100 * count / parts.length : 0);
  })();
  const guidedPath = buildGuidedLessonPath({
    evidence: focusEvidence, logs, quizAttempts, readerPartProgress: readerProgress,
  });
  const resumePractice = settings.lastStudyLocation?.tab === 'practice' && settings.lastStudyLocation.lessonId
    ? parseCanonicalLessonId(settings.lastStudyLocation.lessonId, activeBookId)
    : undefined;
  const openGuidedTarget = ({ tab, ...target }: GuidedPathTarget) => {
    if (tab === 'dashboard' && target.bookId !== activeBookId && onSwitchBook) {
      onSwitchBook(target.bookId, { lessonNumber: 1 });
      return;
    }
    onNavigate(tab, tab === 'diagnostic' ? { ...target, diagnosticLessonId: target.lessonId } : target);
  };
  const editorialRing = (
    <div
      role="img"
      aria-label={(focusEvidence.steps['read-listen'].totalCount ? 'Reading progress, ' : 'Lesson progress, ') +
        ring.pct + '%. ' + ring.completedLabel + ', ' + ring.totalLabel + ', ' + ring.remainingLabel}
      className="relative size-[72px] grid place-items-center rounded-full bg-[var(--surface)] border border-[var(--border)] shadow-md text-[var(--ink)]"
    >
      <svg viewBox="0 0 64 64" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
        <circle cx="32" cy="32" r="26" fill="none" stroke="var(--divider)" strokeWidth="4" />
        <circle cx="32" cy="32" r="26" fill="none" stroke={ring.isComplete ? 'var(--jade-fill)' : 'var(--accent-fill)'}
          strokeWidth="4" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - ring.pct}
          className="transition-[stroke-dashoffset] motion-reduce:transition-none" />
      </svg>
      <span className="grid gap-0.5 text-center leading-none">
        <span className="text-sm font-semibold leading-none tabular-nums">{ring.pct}%</span>
        <span className="text-xs leading-none">{ring.unitLabel}</span>
      </span>
    </div>
  );
  const applicableSteps = studyPathSteps.filter((step) => step.status !== 'not-applicable');
  const completeSteps = applicableSteps.filter((step) => step.status === 'complete').length;
  const activeBookProgress = seriesProgress[activeBookNumber];

  return (
    <div className="space-y-8 pb-4">
      {/* Inline sync / enrollment notices */}
      {sync.status === 'error' && (
        <InlineNotice
          tone="danger"
          role="alert"
          title="Cloud sync needs attention"
          action={
            <Button variant="secondary" size="sm" onClick={openSyncSettings}>
              Open Sync Settings
            </Button>
          }
        >
          {cloudError || 'Your changes remain saved locally on this device.'}
        </InlineNotice>
      )}

      {actionFeedback && (
        <InlineNotice
          tone={actionFeedback.tone}
          role={actionFeedback.tone === 'danger' ? 'alert' : 'status'}
          action={
            <div className="flex items-center gap-2">
              {actionFeedback.retry && (
                <Button variant="secondary" size="sm" onClick={actionFeedback.retry}>
                  Retry
                </Button>
              )}
              <Button
                variant="quiet"
                size="sm"
                onClick={() => setActionFeedback(null)}
              >
                Dismiss
              </Button>
            </div>
          }
        >
          {actionFeedback.message}
        </InlineNotice>
      )}

      {/* 1. Active Book & Current Chapter Header */}
      <section className="@container space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--divider)]">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              aria-hidden="true"
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: `var(${bookMeta.accentVar})` }}
            />
            <span className="text-xs font-semibold text-[var(--ink-secondary-text)]">
              Today · {bookMeta.titleEn}
            </span>
            <span
              lang={zhLang}
              className="font-songti text-xs font-medium tracking-normal"
              style={{ color: `var(${bookMeta.textVar})` }}
            >
              {volumeTitleZh}
            </span>
            <span className="text-xs text-[var(--ink-muted)]">
              · {todayFormatted}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div
              role="img"
              aria-label={rhythm.activeDays + ' study days in the past five days' + (rhythm.studiedToday ? ', including today' : '')}
              className="flex gap-1.5"
            >
              {rhythm.recentDots.map((active, index) => (
                <span key={index} className={active
                  ? 'size-2 rounded-full bg-[var(--jade-fill)]'
                  : 'size-2 rounded-full border border-[var(--ink-muted)]'} />
              ))}
            </div>
            {onOpenBookChooser && (
              <button
                type="button"
                onClick={onOpenBookChooser}
                className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--ink-secondary-text)] hover:border-[var(--border-strong)] hover:text-[var(--ink)] transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Switch book</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl ariaLabel="Study path view" semantics="radiogroup" value={pathView} onChange={setPathView}
            options={[{ id: 'guided', label: 'Guided Path' }, { id: 'checklist', label: 'Checklist' }]} />
          {pathView === 'guided' && (
            <Button variant="quiet" size="sm" className="@[920px]:hidden" onClick={() => onNavigate('review')}>
              Memory Review · {formatCount(effectiveSummary.totalDueNow)} due
            </Button>
          )}
          {resumePractice?.bookId === activeBookId && (
            <Button variant="quiet" className="min-h-[44px]" onClick={() => onNavigate('practice', {
              bookId: activeBookId, lessonId: resumePractice.canonicalLessonId,
            })}>Resume Practice</Button>
          )}
        </div>

        {pathView === 'checklist' && <div className="editorial-sheet study-surface-clean rounded-[20px] border border-[var(--border)] bg-[var(--surface)] overflow-hidden grid grid-cols-1 @[860px]:grid-cols-12">
          <div className="row-start-2 @[860px]:row-start-1 @[860px]:col-span-7 space-y-5 min-w-0 p-5 sm:p-8">
            <ChapterHeading
              number={focusContext.lessonNumber}
              titleZh={titleZhDisplay}
              pinyin={focusContext.pinyin}
              titleEn={focusContext.titleEn}
              motifUnit={focusContext.unitNumber}
              unitTagZh={unitTagZh}
              unitTagEn={`Unit ${focusContext.unitNumber}`}
              ruleColor={`var(${bookMeta.accentVar})`}
              scriptLang={zhLang}
              headingAs="h1"
              size="lg"
              trailing={
                bookHasActivity ? (
                  <SealStamp
                    label="开卷"
                    size="sm"
                    scriptMode={settings.scriptMode}
                    ariaLabel={`Active study in ${bookMeta.titleEn}`}
                  />
                ) : undefined
              }
            />

            <div className="space-y-3">
              <div className="space-y-1">
                <h2 className="text-lg sm:text-xl font-semibold text-[var(--ink)] leading-snug">
                  {recommendation.title}
                </h2>
                <p className="text-sm text-[var(--ink-secondary-text)] leading-relaxed max-w-[60ch]">
                  {recommendation.detail}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <Button
                  variant="primary"
                  size="md"
                  onClick={handleRecommendationPrimary}
                  className="min-h-[48px]"
                  trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                >
                  {recommendation.ctaLabel}
                </Button>
                {recommendation.step === 'review' && (
                  <Button
                    variant="quiet"
                    size="md"
                    onClick={() =>
                      onNavigate('reader', {
                        bookId: activeBookId,
                        lessonId: focusContext.canonicalLessonId,
                      })
                    }
                  >
                    Continue Lesson {focusContext.lessonNumber}
                  </Button>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <StudyExpression
                context="today"
                scriptMode={settings.scriptMode}
              />
              {focusBridge && focusBridge.predecessors.length > 0 && (
                <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                  Builds on{' '}
                  {focusBridge.predecessors
                    .slice(0, 2)
                    .map(
                      (p) =>
                        `B${p.book}·L${p.lesson} 《${formatScript(p.lessonMeta?.title ?? '', settings.scriptMode)}》`
                    )
                    .join(' · ')}{' '}
                  · {focusBridge.b14SharePct}% Books 1–4 foundation
                </p>
              )}
            </div>

          </div>

          <div className="row-start-1 @[860px]:col-span-5 min-w-0 p-4 sm:p-6 @[860px]:border-l border-[var(--divider)] bg-[var(--surface-muted)]">
            <figure className="relative">
              <div className="aspect-[4/3] overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--canvas-paper)]">
                {focusPlate ? (
                  <img
                    src={focusPlate.src}
                    alt={focusPlate.alt}
                    width={focusPlate.width}
                    height={focusPlate.height}
                    className="w-full h-full object-cover dark:brightness-90"
                  />
                ) : (
                  <div className="grid h-full content-center justify-items-center gap-2 px-4 text-center">
                    <span className="text-sm font-semibold text-[var(--ink-secondary-text)]">{bookMeta.titleEn}</span>
                    <span lang={zhLang} className="font-songti text-3xl sm:text-5xl text-[var(--ink)]">{volumeTitleZh}</span>
                  </div>
                )}
              </div>
              <div className="absolute right-2 bottom-0">{editorialRing}</div>
              <figcaption className="min-h-11 pt-2 pr-[88px] flex flex-wrap items-baseline gap-x-2 text-xs text-[var(--ink-muted)]">
                {focusPlate?.captionZh && (
                  <span lang={zhLang} className="font-songti">{formatScript(focusPlate.captionZh, settings.scriptMode)}</span>
                )}
                {focusPlate?.captionEn || (focusPlate ? '' : 'Lesson ' + focusContext.lessonNumber)}
              </figcaption>
            </figure>
          </div>
        </div>}
      </section>

      <div className="@container">
        <div className="grid grid-cols-1 @[920px]:grid-cols-12 gap-6 items-start">
          {pathView === 'guided' ? (
            <div className="@[920px]:col-span-7 min-w-0">
              <GuidedLessonPath path={guidedPath} context={focusContext} volume={bookMeta} illustration={focusPlate}
                scriptMode={settings.scriptMode} editorialRing={editorialRing} onNavigate={openGuidedTarget} />
            </div>
          ) : <StudyPath
            steps={studyPathSteps}
            accentVar={bookMeta.accentVar}
            scriptMode={settings.scriptMode}
            onSelectStep={handleSelectStep}
            className="@[920px]:col-span-7 min-w-0"
            action={<StepSummaryPips completed={completeSteps} total={applicableSteps.length} />}
          />}
          <section aria-label="Memory Review" className="@[920px]:col-span-5 @[920px]:sticky @[920px]:top-4 min-w-0 space-y-3">
            <div className="rounded-[20px] border border-[var(--border)] bg-[var(--accent-fill)] text-[var(--ink-on-fill)] dark:bg-[var(--surface-raised)] dark:text-[var(--ink)] shadow-sm p-5 sm:p-6 space-y-4">
              <h2 className="text-lg font-semibold">Memory Review</h2>
              <div className="flex flex-wrap items-baseline gap-2">
                <strong className="text-5xl leading-none tabular-nums">{formatCount(effectiveSummary.totalDueNow)}</strong>
                <span className="text-sm">due now</span>
                {effectiveSummary.newAvailableCount > 0 && (
                  <span className="text-sm">including {formatCount(effectiveSummary.newAvailableCount)} new</span>
                )}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums">
                <span>Recognition <strong>{formatCount(effectiveSummary.recognitionDueNow)}</strong></span>
                <span>Writing <strong>{formatCount(effectiveSummary.writingDueNow)}</strong></span>
                {effectiveSummary.recognitionDueNow + effectiveSummary.writingDueNow > effectiveSummary.totalDueNow && (
                  <span>(tracks may overlap)</span>
                )}
              </div>
              {effectiveSummary.totalDueNow > 0 ? (
                <p className="text-sm">Review the cards ready now, one at a time.</p>
              ) : effectiveSummary.isWaitingForNextStep && waitLabel ? (
                <p className="flex items-center gap-2 text-sm"><Clock className="size-4 shrink-0" aria-hidden="true" /> Next learning step in {waitLabel}</p>
              ) : effectiveSummary.canShowTodayCompleteSeal ? (
                <div className="flex items-center gap-2 text-sm">
                  <span className="inline-flex shrink-0 rounded-lg bg-[var(--surface)] p-1">
                    <SealStamp label="今日完成" size="sm" scriptMode={settings.scriptMode} ariaLabel="Today's reviews completed" />
                  </span>
                  <span>Caught up today · {formatCount(effectiveSummary.todayReviewedCount)} reviewed</span>
                </div>
              ) : (
                <p className="text-sm">{records.length === 0
                  ? 'Enroll ' + bookMeta.titleEn + ' Lesson 1 below to start spaced review.'
                  : 'Your queues are clear for now.'}</p>
              )}
              <button type="button" onClick={() => onNavigate('review')}
                className="w-full min-h-[48px] rounded-[12px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-semibold hover:bg-[var(--surface-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current">
                Open Review
              </button>
            </div>

            {(effectiveSummary.backlogOverflow > 0 || dueWordPreview.length > 0) && (
              <div className="divide-y divide-[var(--divider)]">
                {effectiveSummary.backlogOverflow > 0 && (
                  <DisclosureRow
                    title="Backlog smoothing active"
                    subtitle={`${formatCount(effectiveSummary.backlogOverflow)} extra overdue cards spread across coming days`}
                    badge={
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--amber-text)]">
                        <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        Capped
                      </span>
                    }
                  >
                    <p className="text-xs text-[var(--ink-secondary-text)] leading-relaxed">
                      Today&apos;s recognition queue is capped at{' '}
                      <strong className="font-semibold text-[var(--ink)]">
                        {formatCount(settings.maxReviewsPerDay)} reviews
                      </strong>
                      . The remaining{' '}
                      <strong className="font-semibold text-[var(--ink)]">
                        {formatCount(effectiveSummary.backlogOverflow)} overdue cards
                      </strong>{' '}
                      stay queued across coming days without losing FSRS progress.
                    </p>
                  </DisclosureRow>
                )}

                {dueWordPreview.length > 0 && (
                  <DisclosureRow
                    title={`Preview scheduled due words (${formatCount(dueWordPreview.length)})`}
                    subtitle="Scheduled by FSRS for review now"
                  >
                    <div className="divide-y divide-[var(--divider)]">
                      {dueWordPreview.map((entry) => (
                        <div key={entry.lexemeId} className="flex items-center gap-3 py-2">
                          <ToneColoredWord
                            text={formatScript(entry.word, settings.scriptMode)}
                            tones={entry.tones}
                            enabled={settings.toneColors}
                            className="font-hanzi text-base font-semibold text-[var(--ink)] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs text-[var(--ink)] leading-snug break-words">
                              {entry.gloss}
                            </div>
                            <div
                              lang="zh-Latn"
                              className="font-pinyin text-xs text-[var(--ink-muted)] truncate"
                            >
                              {entry.pinyin}
                            </div>
                          </div>
                          <IconButton
                            label={`Play ${entry.word}`}
                            onClick={() =>
                              playMandarinAudio({
                                text: entry.word,
                                voice: settings.voiceGender,
                                expectedPinyin: entry.pinyin,
                                tones: entry.tones,
                                preferNeural: true,
                                strictCompleteWord: true,
                              })
                            }
                          >
                            <Volume2 className="w-4 h-4" aria-hidden="true" />
                          </IconButton>
                        </div>
                      ))}
                    </div>
                  </DisclosureRow>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Section switcher: Current Book Curriculum vs Progress & Series */}
      <div id="dashboard-sections-tabs" className="scroll-mt-4">
        <SegmentedControl
          mode="underline"
          semantics="tabs"
          ariaLabel="Dashboard sections"
          options={sectionOptions}
          value={dashboardView}
          onChange={setDashboardView}
        />
      </div>

      {/* 5. Current Book Curriculum (4 units × 3 lessons for active book) */}
      <section
        id="curriculum-section"
        className={`${dashboardView === 'lessons' ? '' : 'hidden'} space-y-5 scroll-mt-4`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <SegmentedControl
            mode="pill"
            semantics="tabs"
            ariaLabel={`${bookMeta.titleEn} units`}
            options={unitOptions}
            value={String(selectedUnitNumber)}
            onChange={(next) => setSelectedUnitNumber(Number(next) as StudyUnitNumber)}
            className="max-w-full overflow-x-auto scrollbar-none"
          />

          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 min-w-0">
            <span className="text-xs font-mono text-[var(--ink-muted)] tabular-nums">
              {formatCount(unitEnrolledCount)}/{formatCount(unitTotalCount)} enrolled
            </span>
            {!unitFullyEnrolled && unitTotalCount > 0 && (
              <Button
                variant="secondary"
                size="sm"
                disabled={enrollBusyKey !== null}
                onClick={() => void handleSafeEnrollUnit(selectedUnit.unitNumber)}
              >
                {enrollBusyKey === `${activeBookId}-unit-${selectedUnit.unitNumber}`
                  ? 'Enrolling…'
                  : `Enroll Unit ${selectedUnit.unitNumber}`}
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5 px-0.5">
            <UnitMotif unit={selectedUnit.unitNumber} className="h-6 w-6 shrink-0" />
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              {activeBookId !== 'b5' && `Unit ${selectedUnit.unitNumber} · `}
              <span lang={activeBookId === 'b5' ? 'en' : zhLang} className="font-songti tracking-normal">
                {formatScript(selectedUnit.title, settings.scriptMode)}
              </span>
            </h3>
          </div>

          <StudySurface padding="none" className="divide-y divide-[var(--divider)] overflow-hidden">
            {unitLessonEvidences.map(({ context: lesson, evidence }) => {
              const lessonLabel = `${bookMeta.titleEn} Lesson ${lesson.lessonNumber}`;
              const enrolled = evidence.review.enrolledCount;
              const total = evidence.review.totalCount;
              const fullyEnrolled = total > 0 && enrolled === total;
              const busy = enrollBusyKey === lesson.canonicalLessonId;

              const statusParts: string[] = [];
              if (evidence.readListen.readComplete) statusParts.push('Read');
              if (evidence.write.writtenCount > 0) {
                statusParts.push(`Written ${evidence.write.writtenCount}/${evidence.write.totalCount}`);
              }
              if (evidence.quiz.bestScore !== null) {
                statusParts.push(`Quiz ${Math.round(evidence.quiz.bestScore)}%`);
              }
              if (statusParts.length === 0) {
                statusParts.push(
                  enrolled > 0
                    ? `${formatCount(enrolled)}/${formatCount(total)} enrolled`
                    : `${formatCount(total)} ${total === 1 ? 'card' : 'cards'}`
                );
              }

              return (
                <div
                  key={lesson.canonicalLessonId}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-[var(--bg)] transition-colors duration-[var(--dur-fast)]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate('reader', {
                        bookId: activeBookId,
                        lessonId: lesson.canonicalLessonId,
                      })
                    }
                    className="flex-1 min-w-0 flex items-center gap-3 text-left min-h-[48px] cursor-pointer rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-[2px] focus-visible:outline-[var(--focus-ring)]"
                  >
                    {evidence.coreComplete ? (
                      <span
                        className="w-5 h-5 rounded-full bg-[var(--jade-fill)] text-[var(--ink-on-fill)] flex items-center justify-center shrink-0"
                        aria-hidden="true"
                      >
                        <Check className="w-3 h-3" />
                      </span>
                    ) : enrolled > 0 ||
                      evidence.readListen.readComplete ||
                      evidence.write.writtenCount > 0 ||
                      evidence.quiz.attemptCount > 0 ? (
                      <span
                        className="w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0"
                        style={{ borderColor: `var(${bookMeta.accentVar})` }}
                        aria-hidden="true"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: `var(${bookMeta.accentVar})` }}
                        />
                      </span>
                    ) : (
                      <span
                        className="w-5 h-5 rounded-full border border-[var(--border-strong)] shrink-0"
                        aria-hidden="true"
                      />
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
                        <span className="font-mono text-xs tabular-nums text-[var(--ink-muted)]">
                          {String(lesson.lessonNumber).padStart(2, '0')}
                        </span>
                        {lesson.titleZh && (
                          <span
                            lang={zhLang}
                            className="font-songti text-base font-semibold tracking-normal text-[var(--ink)]"
                          >
                            {formatScript(lesson.titleZh, settings.scriptMode)}
                          </span>
                        )}
                        <span className="text-xs text-[var(--ink-muted)]">{lesson.titleEn}</span>
                        {evidence.quiz.bestScore !== null && evidence.quiz.bestScore >= 80 && (
                          <SealStamp
                            label="优秀"
                            size="sm"
                            scriptMode={settings.scriptMode}
                            ariaLabel="Excellent quiz score"
                          />
                        )}
                      </div>
                      <div className="text-xs text-[var(--ink-muted)] tabular-nums">
                        {statusParts.join(' · ')}
                      </div>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-8 sm:pl-0">
                    <Button
                      variant="quiet"
                      size="sm"
                      onClick={() =>
                        onNavigate('reader', {
                          bookId: activeBookId,
                          lessonId: lesson.canonicalLessonId,
                        })
                      }
                    >
                      Read
                    </Button>
                    <Button
                      variant="quiet"
                      size="sm"
                      onClick={() =>
                        onNavigate('hanzi', {
                          bookId: activeBookId,
                          lessonId: lesson.canonicalLessonId,
                        })
                      }
                    >
                      Write
                    </Button>
                    {fullyEnrolled || total === 0 ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          onNavigate('quiz', {
                            bookId: activeBookId,
                            quizId: lesson.canonicalQuizId,
                            lessonId: lesson.canonicalLessonId,
                          })
                        }
                      >
                        Quiz
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={enrollBusyKey !== null}
                        onClick={() =>
                          void handleSafeEnrollLesson(lesson.canonicalLessonId, lessonLabel)
                        }
                      >
                        {busy ? 'Adding…' : 'Enroll'}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Unit Review Row */}
            <div className="px-4 py-3.5 bg-[var(--surface-muted)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <ListChecks
                  className="w-5 h-5 text-[var(--ink-muted)] shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--ink)]">
                    Unit {selectedUnit.unitNumber} Review ·{' '}
                    <span lang={zhLang} className="font-songti tracking-normal">
                      {formatScript('综合练习', settings.scriptMode)}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--ink-muted)]">
                    {isFoundation
                      ? `Official review quiz for ${bookMeta.titleEn} Unit ${selectedUnit.unitNumber}`
                      : 'Dictation, cloze, word order & pronunciation'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 pl-8 sm:pl-0">
                {!isFoundation && (
                  <Button
                    variant="quiet"
                    size="sm"
                    onClick={() =>
                      onNavigate('workshop', {
                        bookId: 'b5',
                        workshopTab: 'reviews',
                        reviewId: selectedUnit.unitReviewQuizId as UnitReviewData['id'],
                      })
                    }
                  >
                    Open Review
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    onNavigate('quiz', {
                      bookId: activeBookId,
                      quizId: selectedUnit.unitReviewQuizId,
                    })
                  }
                >
                  Unit Quiz
                </Button>
              </div>
            </div>

            {/* Final Review / Volume Mastery Test Row (Lesson 12 never loops to L1) */}
            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <Award
                  className="w-5 h-5 text-[var(--ink-muted)] shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--ink)]">
                    {isFoundation
                      ? `${bookMeta.titleEn} Mastery Test`
                      : 'Final Review & HSK Capstone'}
                  </div>
                  <div className="text-xs text-[var(--ink-muted)]">
                    <span lang={zhLang} className="font-songti tracking-normal">
                      {formatScript('总练习', settings.scriptMode)}
                    </span>{' '}
                    · All 12 lessons, 4 units
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-8 sm:pl-0">
                {!isFoundation && (
                  <Button
                    variant="quiet"
                    size="sm"
                    onClick={() =>
                      onNavigate('quiz', {
                        bookId: 'b5',
                        quizId: finalReviewQuizId,
                      })
                    }
                  >
                    Final Review
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    onNavigate('quiz', {
                      bookId: activeBookId,
                      quizId: masteryQuizId,
                    })
                  }
                >
                  {isFoundation ? 'Mastery Test' : 'HSK Mock'}
                </Button>
              </div>
            </div>
          </StudySurface>
        </div>
      </section>

      {/* 6. Progress & Series Secondary Tab */}
      <section
        id="dashboard-progress-panel"
        className={`${dashboardView === 'progress' ? '' : 'hidden'} space-y-8`}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-0 sm:divide-x sm:divide-[var(--divider)]">
          <div className="sm:pr-8 space-y-2.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">
              {isFoundation
                ? `${bookMeta.titleEn} character readiness`
                : 'Book 5 lexical mastery'}
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-semibold tabular-nums text-[var(--ink)]">
                {formatCount(activeBookProgress?.completed ?? 0)}
              </span>
              <span className="text-sm text-[var(--ink-muted)] tabular-nums">
                / {formatCount(activeBookProgress?.total ?? 0)}{' '}
                {isFoundation ? 'characters ready' : 'words & characters'}
              </span>
            </div>
            <ProgressLine
              value={activeBookProgress?.completed ?? 0}
              max={Math.max(1, activeBookProgress?.total ?? 1)}
              label={`${bookMeta.titleEn} progress`}
              colorVar="--jade-fill"
              size="normal"
            />
            <p className="text-xs text-[var(--ink-muted)] tabular-nums">
              Global recognition queue: {formatCount(effectiveSummary.recognitionDueNow)} due ·{' '}
              {formatCount(effectiveSummary.recognitionNewAvailable)} new available
            </p>
          </div>

          <div className="sm:pl-8 space-y-2.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">
              Global writing recall queue
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-semibold tabular-nums text-[var(--ink)]">
                {formatCount(effectiveSummary.writingDueNow)}
              </span>
              <span className="text-sm text-[var(--ink-muted)]">writing cards due</span>
            </div>
            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
              Writing recall is scheduled independently from recognition so stroke practice stays focused.
            </p>
            <div className="pt-0.5">
              <Button
                variant="quiet"
                size="sm"
                className="-ml-3"
                trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                onClick={() =>
                  onNavigate('hanzi', {
                    bookId: activeBookId,
                    lessonId: focusContext.canonicalLessonId,
                  })
                }
              >
                Practice writing
              </Button>
            </div>
          </div>
        </div>

        {/* Four Strands 7-day balance */}
        <div className="pt-6 border-t border-[var(--divider)] space-y-4">
          <SectionHeader
            title="Four Strands · 7-Day Balance"
            description="Balances spaced review with reading, listening, and output."
            headingAs="h3"
            action={
              logs.length > 0 ? (
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => onNavigate(lowestStrand.targetTab)}
                >
                  Boost {lowestStrand.short}
                </Button>
              ) : (
                <span className="text-xs text-[var(--ink-muted)]">Target 25% each</span>
              )
            }
          />

          <div className="space-y-1">
            {STRAND_META.map((s) => {
              const val = strands[s.key];
              const ratio = Math.max(0, Math.min(1, val.pct / 100));
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => onNavigate(s.targetTab)}
                  className="w-full min-h-[48px] py-2 px-1 -mx-1 rounded-[8px] hover:bg-[var(--surface-muted)] text-left group space-y-1.5 flex flex-col justify-center cursor-pointer transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-[2px] focus-visible:outline-[var(--focus-ring)]"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-[var(--ink)] group-hover:text-[var(--accent-text)] transition-colors">
                      {s.label}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-[var(--ink-muted)]">
                      {val.pct}% · {formatCount(val.minutes)}m
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`${s.label} 7-day share`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={val.pct}
                    className="relative h-[4px] w-full rounded-full bg-[var(--surface-muted)] overflow-hidden"
                  >
                    <div
                      className="h-full w-full origin-left rounded-full transition-transform duration-[var(--dur-progress)] ease-[var(--ease-out)] motion-reduce:transition-none"
                      style={{
                        transform: `scaleX(${ratio})`,
                        backgroundColor: `var(${s.colorVar})`,
                      }}
                    />
                    <div
                      className="absolute inset-y-0 w-px bg-[var(--ink-muted)]"
                      style={{ left: '25%' }}
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* One shared Zhongwen Series shelf — switches active book cleanly */}
        <div className="pt-6 border-t border-[var(--divider)] space-y-4">
          <SectionHeader
            title={
              <>
                <span lang={zhLang} className="font-songti tracking-normal">
                  {formatScript('《中文》', settings.scriptMode)}
                </span>{' '}
                Series · Books 1–5
              </>
            }
            description="Select any volume to switch your active Today workspace."
            headingAs="h3"
            action={
              <div className="flex items-center gap-1">
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => onNavigate('diagnostic', { bookId: activeBookId })}
                >
                  Foundations
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('quiz', { bookId: activeBookId, quizBook: activeBookNumber })}
                >
                  All 90 Quizzes
                </Button>
              </div>
            }
          />

          <BookSeriesShelf
            variant="cards"
            selectedBook={activeBookNumber}
            progressByBook={seriesProgress}
            onSelectBook={handleSeriesBookSelect}
            ariaLabel="Zhongwen Books 1 to 5 series"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)] pt-1">
            <span className="tabular-nums">
              Book 5 readiness: {formatCount(book5Cleared)} / {formatCount(book5Prereqs.length)}{' '}
              prerequisite characters from Books 1–4 marked known.
            </span>
            <button
              type="button"
              onClick={() => onNavigate('diagnostic', { bookId: activeBookId })}
              className="min-h-[44px] px-2 -mr-2 inline-flex items-center font-medium text-[var(--accent-text)] hover:underline cursor-pointer rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-[2px] focus-visible:outline-[var(--focus-ring)]"
            >
              Review prerequisite grid
            </button>
          </div>
        </div>
      </section>

      {/* Calm storage & sync status footer */}
      <footer className="pt-4 border-t border-[var(--divider)]">
        <button
          type="button"
          className="min-h-[44px] max-w-full min-w-0 inline-flex items-center gap-2 px-2 -ml-2 rounded-[8px] text-xs text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[2px] focus-visible:outline-[var(--focus-ring)]"
          aria-label={`${syncTitle}. Open sync and storage settings`}
          title={syncTitle}
          onClick={openSyncSettings}
        >
          <span className={`w-2 h-2 rounded-full shrink-0 ${sync.dotClass}`} aria-hidden="true" />
          <span className={`font-medium shrink-0 ${sync.textClass}`}>{sync.label}</span>
          {cloudEmail && (
            <span className="hidden sm:inline truncate min-w-0 text-[var(--ink-muted)]">
              · {cloudEmail}
            </span>
          )}
        </button>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0">
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}

function StepSummaryPips({ completed, total }: { completed: number; total: number }) {
  return (
    <div className="flex flex-col items-end gap-1 text-xs tabular-nums text-[var(--ink-muted)]">
      <span>{completed} of {total} complete</span>
      <span className="flex gap-1" aria-hidden="true">
        {Array.from({ length: total }, (_, index) => (
          <span key={index} className={index < completed
            ? 'size-1.5 rounded-full bg-[var(--jade-fill)]'
            : 'size-1.5 rounded-full border border-[var(--ink-muted)]'} />
        ))}
      </span>
    </div>
  );
}
