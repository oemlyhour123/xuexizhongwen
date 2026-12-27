import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronRight,
  Clock,
  ListChecks,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { BookSeriesShelf, type BookShelfProgress } from '../components/BookSeriesShelf.tsx';
import { LessonStudio } from '../components/LessonStudio.tsx';
import type { NavTab } from '../components/Layout.tsx';
import { SealStamp } from '../components/SealStamp.tsx';
import { getSyncPresentation } from '../components/shell/navConfig.ts';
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
  StudySurface,
} from '../components/ui/index.ts';
import type { ZhongwenBookNumber } from '../data/bookCatalog.ts';
import {
  ALL_LESSONS,
  BOOK5_UNITS,
  getHanziLexemeId,
  getUnitForLesson,
  HANZI_BY_CHAR,
  LEXEME_MAP,
  UNIQUE_PREREQ_CATALOG,
} from '../data/curriculum.ts';
import { getLessonIllustrations } from '../data/lessonIllustrations.ts';
import { getLessonBridgeStats } from '../data/zhongwenBridge.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import type { AppSettings, PrereqStatusRecord } from '../lib/db.ts';
import {
  buildWritingQueue,
  computeFourStrands,
  type DailyQueueResult,
  type LearningStrand,
  type ReviewLogEntry,
  type StudyRecord,
} from '../lib/fsrs.ts';
import type { QuizAttemptRecord } from '../lib/quizEngine.ts';
import { extractHanziChars } from '../lib/strokeGrading.ts';
import type { SyncStatus } from '../lib/syncCoordinator.ts';
import type { LessonData, TextToken, UnitReviewData } from '../types/curriculum.ts';

interface DashboardProps {
  records: StudyRecord[];
  prereqs: PrereqStatusRecord[];
  logs: ReviewLogEntry[];
  quizAttempts?: QuizAttemptRecord[];
  queueInfo: DailyQueueResult;
  settings: AppSettings;
  storagePersisted?: boolean;
  cloudEmail?: string | null;
  cloudLastSynced?: string | null;
  cloudSyncing?: boolean;
  cloudError?: string | null;
  syncStatus?: SyncStatus;
  onNavigate: (
    tab: NavTab,
    opts?: {
      lessonId?: string;
      char?: string;
      workshopTab?: 'grammar' | 'zaoju' | 'reviews';
      reviewId?: UnitReviewData['id'];
      quizId?: string;
      quizBook?: ZhongwenBookNumber;
      hanziMode?: 'lesson' | 'contrast';
      hanziContrastSubTab?: 'lookalikes' | 'polyphones';
      diagnosticLessonId?: string;
    }
  ) => void;
  onEnrollLesson: (lessonId: string) => void;
  onEnrollUnit: (unitNumber: number) => void;
  /** Refresh local records after cross-book studio enrollment. */
  onRefreshData?: () => void;
  onOpenInHanziLab?: (char: string, lessonId: string) => void;
  onOpenQuiz?: (lessonId: string) => void;
}

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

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
    colorVar: '--jade-fill',
  },
  {
    key: 'language',
    label: 'Language-Focused Study',
    short: 'Study',
    targetTab: 'review',
    colorVar: '--tone-4',
  },
  {
    key: 'output',
    label: 'Meaning-Focused Output',
    short: 'Output',
    targetTab: 'workshop',
    colorVar: '--seal-fill',
  },
  {
    key: 'fluency',
    label: 'Fluency Development',
    short: 'Fluency',
    targetTab: 'reader',
    colorVar: '--amber-fill',
  },
];

const BOOK5_LESSONS = BOOK5_UNITS.flatMap((unit) => unit.lessons);

function lessonLexemeIds(lesson: LessonData): string[] {
  return Array.from(
    new Set([
      ...lesson.hanzi.map((h) => getHanziLexemeId(h)),
      ...lesson.vocab.map((v) => v.id),
    ])
  );
}

const BOOK5_LEXEME_IDS = new Set(BOOK5_LESSONS.flatMap(lessonLexemeIds));

function formatUpcomingTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return null;
  const diffMs = ts - Date.now();
  const target = new Date(ts);
  const clock = target.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (diffMs <= 0) return 'now';
  const diffMins = Math.max(1, Math.round(diffMs / 60_000));
  if (diffMins < 60) return `in ${diffMins} min (${clock})`;
  const now = new Date();
  if (
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate()
  ) {
    return `at ${clock}`;
  }
  return `${target.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} at ${clock}`;
}

function getTabLabel(tab: string | undefined): string {
  switch (tab) {
    case 'reader':
      return 'Reader';
    case 'hanzi':
      return 'Hanzi Lab';
    case 'workshop':
      return 'Workshop';
    case 'quiz':
      return 'Assessments';
    case 'diagnostic':
      return 'Foundations';
    default:
      return 'Review';
  }
}

export function Dashboard({
  records,
  prereqs,
  logs,
  quizAttempts = [],
  queueInfo,
  settings,
  storagePersisted,
  cloudEmail,
  cloudLastSynced,
  cloudSyncing,
  cloudError,
  syncStatus,
  onNavigate,
  onEnrollLesson,
  onEnrollUnit,
  onRefreshData,
  onOpenInHanziLab,
  onOpenQuiz,
}: DashboardProps) {
  const recordMap = useMemo(() => new Map(records.map((r) => [r.lexemeId, r])), [records]);
  const prereqMap = useMemo(
    () => new Map(prereqs.map((p) => [p.char, p.status])),
    [prereqs]
  );
  const strands = useMemo(() => computeFourStrands(logs), [logs]);

  const book5Prereqs = useMemo(
    () => UNIQUE_PREREQ_CATALOG.filter((p) => p.inBook5),
    []
  );
  const book5Cleared = book5Prereqs.filter((p) => prereqMap.get(p.char) === 'known').length;
  const book5Total = book5Prereqs.length;

  const masteredCount = useMemo(
    () =>
      records.filter(
        (r) => !r.quarantined && r.fsrsCard.stability >= 2 && BOOK5_LEXEME_IDS.has(r.lexemeId)
      ).length,
    [records]
  );
  const totalLexemes = BOOK5_LEXEME_IDS.size;

  const hasMeaningfulActivity =
    logs.length > 0 ||
    quizAttempts.length > 0 ||
    records.some((r) => (r.fsrsCard?.reps ?? 0) > 0 || Boolean(r.lastReviewedAt) || Boolean(r.lastWrittenAt));

  const isFirstSession = !hasMeaningfulActivity;

  const seriesProgress = useMemo<Partial<Record<ZhongwenBookNumber, BookShelfProgress>>>(() => {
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
      completed: masteredCount,
      total: totalLexemes,
      metricLabel: `${formatCount(masteredCount)} / ${formatCount(totalLexemes)} mastered`,
    };
    return out;
  }, [prereqMap, masteredCount, totalLexemes]);

  const writingDueCount = useMemo(() => {
    const now = new Date();
    return buildWritingQueue(
      records,
      {
        newPerDay: settings.newPerDay,
        maxReviewsPerDay: settings.maxReviewsPerDay,
        desiredRetention: settings.desiredRetention,
      },
      now,
      (id) => LEXEME_MAP.has(id) && extractHanziChars(LEXEME_MAP.get(id)?.word ?? '').length > 0
    ).queue.length;
  }, [records, settings.newPerDay, settings.maxReviewsPerDay, settings.desiredRetention]);

  const lowestStrand = useMemo(
    () => STRAND_META.slice().sort((a, b) => strands[a.key].pct - strands[b.key].pct)[0],
    [strands]
  );

  // Resume from actual last meaningful study location, then latest active lesson, then Lesson 1.
  const { focusLesson, activeUnitNumber, resumeSourceLabel } = useMemo(() => {
    const loc = settings.lastStudyLocation;
    if (loc?.lessonId) {
      const matched = ALL_LESSONS.find((l) => l.id === loc.lessonId);
      if (matched) {
        return {
          focusLesson: matched,
          activeUnitNumber: getUnitForLesson(matched.id).number,
          resumeSourceLabel: `Resume ${getTabLabel(loc.tab)}`,
        };
      }
    }

    let latestTs = 0;
    let recentLesson: LessonData | null = null;
    for (const rec of records) {
      const ts = Math.max(
        rec.lastReviewedAt ? Date.parse(rec.lastReviewedAt) : 0,
        rec.lastWrittenAt ? Date.parse(rec.lastWrittenAt) : 0
      );
      if (ts > latestTs) {
        const entry = LEXEME_MAP.get(rec.lexemeId);
        const found = entry ? ALL_LESSONS.find((l) => l.id === entry.lessonId) : undefined;
        if (found) {
          latestTs = ts;
          recentLesson = found;
        }
      }
    }
    if (recentLesson) {
      return {
        focusLesson: recentLesson,
        activeUnitNumber: getUnitForLesson(recentLesson.id).number,
        resumeSourceLabel: 'Continue studying',
      };
    }

    const latestEnrolled = BOOK5_UNITS.flatMap((unit) =>
      unit.lessons.map((lesson) => ({ unitNumber: unit.number, lesson }))
    )
      .filter(({ lesson }) => lessonLexemeIds(lesson).some((id) => recordMap.has(id)))
      .sort((a, b) => b.lesson.number - a.lesson.number)[0];

    const fallbackLesson = latestEnrolled?.lesson ?? BOOK5_UNITS[0].lessons[0];
    return {
      focusLesson: fallbackLesson,
      activeUnitNumber: latestEnrolled?.unitNumber ?? 1,
      resumeSourceLabel: latestEnrolled ? 'Current lesson' : 'Start here',
    };
  }, [settings.lastStudyLocation, records, recordMap]);

  const focusBridge = useMemo(
    () => getLessonBridgeStats(focusLesson.id, prereqMap),
    [focusLesson.id, prereqMap]
  );
  const focusPlate = getLessonIllustrations(focusLesson.id, 'main')[0] ?? null;

  const [selectedUnitNumber, setSelectedUnitNumber] = useState(activeUnitNumber);
  const [dashboardView, setDashboardView] = useState<'lessons' | 'progress'>('lessons');
  const [actionFeedback, setActionFeedback] = useState<{
    tone: 'success' | 'danger';
    message: string;
    retry?: () => void;
  } | null>(null);

  const todayFormatted = useMemo(
    () =>
      new Intl.DateTimeFormat('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(new Date()),
    []
  );

  // Real lexical familiarity: share of focus-passage tokens already mastered.
  const { knownPct, focusIds, focusMastered } = useMemo(() => {
    const focusVocabMap = new Map(focusLesson.vocab.map((v) => [v.word, v.id]));
    const focusHanziMap = new Map(
      focusLesson.hanzi.map((h) => [h.char, getHanziLexemeId(h)])
    );
    const prereqKnown = (ch: string) => prereqMap.get(ch) === 'known';
    const charMastered = (ch: string) => {
      if (prereqKnown(ch)) return true;
      const id =
        focusHanziMap.get(ch) ??
        (HANZI_BY_CHAR.get(ch) ? getHanziLexemeId(HANZI_BY_CHAR.get(ch)!) : undefined);
      return id ? (recordMap.get(id)?.fsrsCard.stability ?? 0) >= 2 : false;
    };
    const tokenKnown = (token: TextToken) => {
      const matchedId = focusVocabMap.get(token.text) ?? focusHanziMap.get(token.text);
      if (matchedId) {
        return (recordMap.get(matchedId)?.fsrsCard.stability ?? 0) >= 2;
      }
      if (token.source === 'book1-4') {
        return Array.from(token.text).every(prereqKnown);
      }
      return Array.from(token.text).every(charMastered);
    };

    const focusTokens = [...focusLesson.mainText, ...focusLesson.dialogue]
      .flatMap((s) => s.tokens)
      .filter((t) => t.source !== 'punct');
    const knownTokens = focusTokens.filter(tokenKnown).length;
    const pct = focusTokens.length > 0 ? Math.round((knownTokens / focusTokens.length) * 100) : 0;

    const ids = lessonLexemeIds(focusLesson);
    const mastered = ids.filter((id) => (recordMap.get(id)?.fsrsCard.stability ?? 0) >= 2).length;
    return { knownPct: pct, focusIds: ids, focusMastered: mastered };
  }, [focusLesson, prereqMap, recordMap]);

  const focusIdSet = useMemo(() => new Set(focusIds), [focusIds]);

  const nextLesson = useMemo(() => {
    const idx = BOOK5_LESSONS.findIndex((l) => l.id === focusLesson.id);
    if (idx >= 0 && idx + 1 < BOOK5_LESSONS.length) return BOOK5_LESSONS[idx + 1];
    return BOOK5_LESSONS.find((l) => l.id !== focusLesson.id) ?? focusLesson;
  }, [focusLesson]);

  // Evidence for the 4 daily path steps of the focus lesson
  const stepEvidence = useMemo(() => {
    const readinessDone =
      focusBridge.flaggedCount === 0 &&
      (book5Cleared > 0 || focusBridge.uniqueB14Chars.length === 0);

    const readingDone = logs.some(
      (l) =>
        (l.strand === 'input' || l.strand === 'fluency') &&
        (l.lexemeId.includes(focusLesson.id) || focusIdSet.has(l.lexemeId))
    );

    const writtenHanziCount = focusLesson.hanzi.filter((h) => {
      const rec = recordMap.get(getHanziLexemeId(h));
      return Boolean(rec && ((rec.writingFsrsCard?.reps ?? 0) > 0 || rec.lastWrittenAt));
    }).length;
    const writingDone = writtenHanziCount > 0;

    const lessonQuizAttempts = quizAttempts.filter((a) => a.quizId === focusLesson.id);
    const bestQuizScore =
      lessonQuizAttempts.length > 0
        ? Math.max(...lessonQuizAttempts.map((a) => a.scorePct))
        : null;
    const quizDone = lessonQuizAttempts.length > 0;

    return {
      readinessDone,
      readingDone,
      writingDone,
      writtenHanziCount,
      quizDone,
      bestQuizScore,
    };
  }, [focusBridge, book5Cleared, logs, focusLesson, focusIdSet, recordMap, quizAttempts]);

  const selectedUnit =
    BOOK5_UNITS.find((unit) => unit.number === selectedUnitNumber) ?? BOOK5_UNITS[0];
  const unitIds = Array.from(new Set(selectedUnit.lessons.flatMap(lessonLexemeIds)));
  const unitEnrolled = unitIds.filter((id) => recordMap.has(id)).length;
  const unitFullyEnrolled = unitEnrolled === unitIds.length;

  // Separate scheduled due words from suggested lesson words
  const { dueWords, suggestedWords } = useMemo(() => {
    const due: Array<NonNullable<ReturnType<typeof LEXEME_MAP.get>>> = [];
    const seen = new Set<string>();
    for (const record of queueInfo.queue) {
      if (due.length >= 5) break;
      if (seen.has(record.lexemeId)) continue;
      const entry = LEXEME_MAP.get(record.lexemeId);
      if (!entry) continue;
      seen.add(record.lexemeId);
      due.push(entry);
    }

    const suggested: Array<NonNullable<ReturnType<typeof LEXEME_MAP.get>>> = [];
    if (due.length < 5) {
      const backfillIds = [
        ...focusLesson.vocab.map((v) => v.id),
        ...focusLesson.hanzi.map((h) => getHanziLexemeId(h)),
      ];
      for (const id of backfillIds) {
        if (due.length + suggested.length >= 5) break;
        if (seen.has(id)) continue;
        const entry = LEXEME_MAP.get(id);
        if (!entry) continue;
        seen.add(id);
        suggested.push(entry);
      }
    }
    return { dueWords: due, suggestedWords: suggested };
  }, [queueInfo.queue, focusLesson]);

  const recognitionDue = queueInfo.queue.length;
  const hasDueCards = recognitionDue > 0 || writingDueCount > 0;
  const relearningWaitingCount = queueInfo.learningDueCount ?? 0;
  const nextDueLabel = formatUpcomingTime(queueInfo.nextDueAt);
  const isRelearningWaiting = !hasDueCards && relearningWaitingCount > 0 && Boolean(nextDueLabel);
  const isLessonIncomplete = focusMastered < focusIds.length;
  const isCaughtUpToday = !isFirstSession && !hasDueCards && !isRelearningWaiting;

  const scrollToElement = (id: string) => {
    window.requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
        block: 'start',
      });
    });
  };

  const handleSafeEnrollLesson = (lessonId: string, label: string) => {
    try {
      onEnrollLesson(lessonId);
      setActionFeedback({ tone: 'success', message: `${label} enrolled in your review schedule.` });
    } catch (err) {
      setActionFeedback({
        tone: 'danger',
        message:
          err instanceof Error
            ? `Could not enroll ${label}: ${err.message}`
            : `Could not enroll ${label}. Please try again.`,
        retry: () => handleSafeEnrollLesson(lessonId, label),
      });
    }
  };

  const handleSafeEnrollUnit = (unitNumber: number) => {
    try {
      onEnrollUnit(unitNumber);
      setActionFeedback({
        tone: 'success',
        message: `Unit ${unitNumber} enrolled in your review schedule.`,
      });
    } catch (err) {
      setActionFeedback({
        tone: 'danger',
        message:
          err instanceof Error
            ? `Could not enroll Unit ${unitNumber}: ${err.message}`
            : `Could not enroll Unit ${unitNumber}. Please try again.`,
        retry: () => handleSafeEnrollUnit(unitNumber),
      });
    }
  };

  // Primary-action decision table (Section 6.4)
  const primaryFeature = (() => {
    if (isFirstSession) {
      return {
        state: 'first-session' as const,
        primaryLabel: 'Start Lesson 1',
        primaryAction: () => {
          if (records.length === 0) {
            try {
              onEnrollLesson('lesson-1');
            } catch {
              // Navigate regardless; Reader handles un-enrolled lessons gracefully.
            }
          }
          onNavigate('reader', { lessonId: 'lesson-1' });
        },
        secondaryLabel: 'Take the 3-minute placement',
        secondaryAction: () => onNavigate('diagnostic'),
      };
    }
    if (records.length === 0) {
      return {
        state: 'no-enrollments' as const,
        primaryLabel: 'Enroll Lesson 1',
        primaryAction: () => handleSafeEnrollLesson('lesson-1', 'Lesson 1'),
        secondaryLabel: 'Browse curriculum',
        secondaryAction: () => {
          setDashboardView('lessons');
          scrollToElement('book5-curriculum');
        },
      };
    }
    if (hasDueCards) {
      return {
        state: 'due' as const,
        primaryLabel: 'Start review',
        primaryAction: () => onNavigate('review'),
        secondaryLabel: 'Continue current lesson',
        secondaryAction: () => onNavigate('reader', { lessonId: focusLesson.id }),
      };
    }
    if (isRelearningWaiting) {
      return {
        state: 'relearning' as const,
        primaryLabel: 'Continue studying',
        primaryAction: () => onNavigate('reader', { lessonId: focusLesson.id }),
        secondaryLabel: 'Open Review',
        secondaryAction: () => onNavigate('review'),
      };
    }
    if (isLessonIncomplete) {
      return {
        state: 'incomplete' as const,
        primaryLabel: 'Continue lesson',
        primaryAction: () => onNavigate('reader', { lessonId: focusLesson.id }),
        secondaryLabel: 'Practice writing',
        secondaryAction: () => onNavigate('hanzi', { lessonId: focusLesson.id }),
      };
    }
    return {
      state: 'caught-up' as const,
      primaryLabel: 'Explore next lesson',
      primaryAction: () => onNavigate('reader', { lessonId: nextLesson.id }),
      secondaryLabel: 'Review progress',
      secondaryAction: () => {
        setDashboardView('progress');
        scrollToElement('dashboard-sections-tabs');
      },
    };
  })();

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

  const steps = [
    {
      key: 'readiness',
      label: 'Readiness',
      sub:
        focusBridge.flaggedCount > 0
          ? `${formatCount(focusBridge.flaggedCount)} to check`
          : `${formatCount(book5Cleared)} / ${formatCount(book5Total)} checked`,
      completed: stepEvidence.readinessDone,
      onClick: () =>
        focusBridge.flaggedCount > 0
          ? onNavigate('diagnostic', { diagnosticLessonId: focusLesson.id })
          : onNavigate('diagnostic'),
    },
    {
      key: 'read',
      label: 'Read & listen',
      sub: stepEvidence.readingDone ? 'Read logged' : '4 registers · audio',
      completed: stepEvidence.readingDone,
      onClick: () => onNavigate('reader', { lessonId: focusLesson.id }),
    },
    {
      key: 'write',
      label: 'Practice & write',
      sub: `${formatCount(stepEvidence.writtenHanziCount)} / ${formatCount(focusLesson.hanzi.length)} practiced`,
      completed: stepEvidence.writingDone,
      onClick: () => onNavigate('hanzi', { lessonId: focusLesson.id }),
    },
    {
      key: 'quiz',
      label: 'Lesson quiz',
      sub:
        stepEvidence.bestQuizScore !== null
          ? `Best ${stepEvidence.bestQuizScore}%`
          : 'Start',
      completed: stepEvidence.quizDone,
      onClick: () =>
        onNavigate('quiz', { quizId: focusLesson.id, lessonId: focusLesson.id }),
    },
  ];

  const sectionOptions = [
    { id: 'lessons' as const, label: 'Lessons & Review', controlsId: 'book5-curriculum' },
    { id: 'progress' as const, label: 'Progress & Series', controlsId: 'dashboard-progress-panel' },
  ];

  const unitOptions = BOOK5_UNITS.map((unit) => ({
    id: String(unit.number),
    label: `Unit ${unit.number}`,
  }));

  const handleSeriesBookSelect = (b: ZhongwenBookNumber) => {
    if (b === 5) {
      setDashboardView('lessons');
      scrollToElement('book5-curriculum');
    } else {
      onNavigate('quiz', { quizBook: b });
    }
  };

  return (
    <div className="space-y-8 pb-4">
      {/* Page Header — semantic h1 always present; visible bar on desktop, compact on phone */}
      <header className="flex items-baseline justify-between gap-4 shell-desktop:pb-4 shell-desktop:border-b shell-desktop:border-[var(--divider)]">
        <div className="min-w-0 flex items-baseline gap-3">
          <h1 className="sr-only shell-desktop:not-sr-only text-[var(--type-page)] font-semibold leading-[var(--leading-heading)] text-[var(--ink)]">
            Today
          </h1>
          <span
            lang="zh-Hans"
            className="hidden shell-desktop:inline font-songti text-sm text-[var(--ink-muted)]"
          >
            中文第五册
          </span>
        </div>
        <div className="hidden shell-desktop:block text-sm text-[var(--ink-muted)] tabular-nums shrink-0">
          {todayFormatted}
        </div>
      </header>

      {/* Inline error / action notices */}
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

      {/* Today Feature — 7/5 desktop split, compact immediate action on phone */}
      <section className="@container">
        <div className="grid grid-cols-1 @[860px]:grid-cols-12 gap-6 @[860px]:gap-10 items-start">
          {/* Left: Chapter identity, honest queue summary, primary action */}
          <div className="@[860px]:col-span-7 space-y-5 min-w-0">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-2 flex-1">
                <div className="text-xs font-medium text-[var(--ink-muted)]">
                  {resumeSourceLabel} · Unit {activeUnitNumber}
                  <span className="shell-desktop:hidden"> · {todayFormatted}</span>
                </div>

                <ChapterHeading
                  number={focusLesson.number}
                  titleZh={focusLesson.title}
                  pinyin={focusLesson.titlePinyin}
                  titleEn={focusLesson.titleEn}
                  size="lg"
                  headingAs="h2"
                  ruleColor="var(--seal)"
                />

                {focusBridge.predecessors.length > 0 && (
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed pt-0.5">
                    Builds on{' '}
                    {focusBridge.predecessors
                      .slice(0, 2)
                      .map((p) => `B${p.book}·L${p.lesson} 《${p.lessonMeta?.title ?? ''}》`)
                      .join(' · ')}{' '}
                    · {focusBridge.b14SharePct}% Books 1–4 foundation
                  </p>
                )}
              </div>

              {/* Compact side illustration on phones / tablets below 860px content width */}
              {focusPlate && (
                <div className="@[860px]:hidden w-16 h-16 sm:w-24 sm:h-24 rounded-[12px] overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)] shrink-0">
                  <img
                    src={focusPlate.src}
                    alt={focusPlate.alt}
                    width={focusPlate.width}
                    height={focusPlate.height}
                    className="w-full h-full object-cover dark:brightness-90 dark:contrast-105"
                  />
                </div>
              )}
            </div>

            {/* Review Queue Summary — visibly distinguishes recognition vs writing */}
            <div className="pt-1 space-y-2.5">
              {primaryFeature.state === 'first-session' && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                    <Sparkles className="w-4 h-4 text-[var(--amber-text)] shrink-0" aria-hidden="true" />
                    <span>Welcome to Zhongwen Book 5 Studio</span>
                  </div>
                  <p className="text-sm text-[var(--ink-secondary-text)] leading-relaxed max-w-xl">
                    Begin with Lesson 1 reading and flashcards, or take the 3-minute Books 1–4
                    placement to calibrate Adaptive Pinyin.
                  </p>
                </div>
              )}

              {primaryFeature.state === 'no-enrollments' && (
                <div className="space-y-1">
                  <div className="text-base font-semibold text-[var(--ink)]">
                    No lessons enrolled yet
                  </div>
                  <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
                    Enroll Lesson 1 to start your spaced-repetition schedule, or browse Units 1–4 below.
                  </p>
                </div>
              )}

              {primaryFeature.state === 'due' && (
                <div className="space-y-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <span className="text-xl sm:text-2xl font-semibold text-[var(--ink)] tabular-nums">
                      {recognitionDue > 0
                        ? `${formatCount(recognitionDue)} recognition ready`
                        : `${formatCount(writingDueCount)} writing ready`}
                    </span>
                    {queueInfo.newTodayCount > 0 && (
                      <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                        {formatCount(queueInfo.newTodayCount)} new today
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums text-[var(--ink-secondary-text)]">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full bg-[var(--jade-fill)] shrink-0"
                        aria-hidden="true"
                      />
                      Recognition: <strong className="font-semibold text-[var(--ink)]">{formatCount(recognitionDue)}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-xs bg-[var(--seal-fill)] shrink-0"
                        aria-hidden="true"
                      />
                      Writing: <strong className="font-semibold text-[var(--ink)]">{formatCount(writingDueCount)}</strong>
                    </span>
                  </div>
                </div>
              )}

              {primaryFeature.state === 'relearning' && (
                <div className="flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-[var(--amber-text)] shrink-0 mt-1" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <div className="text-base font-semibold text-[var(--ink)] tabular-nums">
                      {formatCount(relearningWaitingCount)}{' '}
                      {relearningWaitingCount === 1 ? 'relearning card' : 'relearning cards'} waiting
                    </div>
                    <p className="text-sm text-[var(--ink-muted)]">
                      Next review {nextDueLabel}. Keep reading while the interval finishes.
                    </p>
                  </div>
                </div>
              )}

              {(primaryFeature.state === 'incomplete' || primaryFeature.state === 'caught-up') && (
                <div className="flex items-center gap-3">
                  <SealStamp label="今日完成" size="sm" />
                  <div className="min-w-0">
                    <div className="text-base font-semibold text-[var(--jade-text)]">
                      {isCaughtUpToday && !isLessonIncomplete
                        ? 'All caught up for today'
                        : 'Today’s review queue is clear'}
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] tabular-nums">
                      {formatCount(queueInfo.reviewedTodayCount)} reviewed today · Recognition: 0 · Writing: 0
                    </div>
                  </div>
                </div>
              )}

              {/* Primary & Supporting Action */}
              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <Button
                  variant="primary"
                  size="md"
                  onClick={primaryFeature.primaryAction}
                  trailingIcon={<ArrowRight className="w-4 h-4" />}
                >
                  {primaryFeature.primaryLabel}
                </Button>
                <Button
                  variant="quiet"
                  size="md"
                  onClick={primaryFeature.secondaryAction}
                >
                  {primaryFeature.secondaryLabel}
                </Button>
              </div>
            </div>

            {/* Expandable backlog smoothing & vocabulary preview (keeps above-the-fold calm) */}
            {(queueInfo.backlogOverflow > 0 || dueWords.length > 0 || suggestedWords.length > 0) && (
              <div className="border-t border-[var(--divider)] pt-1">
                {queueInfo.backlogOverflow > 0 && (
                  <DisclosureRow
                    title="Backlog smoothing active"
                    subtitle={`${formatCount(queueInfo.backlogOverflow)} extra overdue cards spread across coming days`}
                    badge={
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--amber-text)]">
                        <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        Capped
                      </span>
                    }
                  >
                    <p className="text-xs text-[var(--ink-secondary-text)] leading-relaxed">
                      To keep daily study sustainable, today&apos;s recognition queue is capped at{' '}
                      <strong className="font-semibold text-[var(--ink)]">
                        {formatCount(settings.maxReviewsPerDay)} reviews
                      </strong>
                      . The remaining{' '}
                      <strong className="font-semibold text-[var(--ink)]">
                        {formatCount(queueInfo.backlogOverflow)} overdue cards
                      </strong>{' '}
                      stay queued automatically across coming days without losing FSRS progress.
                    </p>
                  </DisclosureRow>
                )}

                {(dueWords.length > 0 || suggestedWords.length > 0) && (
                  <DisclosureRow
                    title={
                      dueWords.length > 0
                        ? `Preview scheduled due words (${formatCount(dueWords.length)})`
                        : `Preview suggested words from L${focusLesson.number} (${formatCount(suggestedWords.length)})`
                    }
                    subtitle={
                      dueWords.length > 0 && suggestedWords.length > 0
                        ? `Plus ${formatCount(suggestedWords.length)} suggested from Lesson ${focusLesson.number}`
                        : dueWords.length > 0
                          ? 'Scheduled by FSRS for review now'
                          : 'Not currently due — for quick familiarization'
                    }
                  >
                    <div className="space-y-4">
                      {dueWords.length > 0 && (
                        <div>
                          <div className="text-xs font-semibold text-[var(--ink-muted)] mb-1.5">
                            Scheduled due now
                          </div>
                          <div className="divide-y divide-[var(--divider)]">
                            {dueWords.map((entry) => (
                              <div key={entry.lexemeId} className="flex items-center gap-3 py-2">
                                <ToneColoredWord
                                  text={entry.word}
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
                                    playMandarinAudio({ text: entry.word, voice: settings.voiceGender })
                                  }
                                >
                                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                                </IconButton>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {suggestedWords.length > 0 && (
                        <div>
                          <div className="text-xs font-semibold text-[var(--ink-muted)] mb-1.5">
                            Suggested from Lesson {focusLesson.number} (not currently due)
                          </div>
                          <div className="divide-y divide-[var(--divider)]">
                            {suggestedWords.map((entry) => (
                              <div key={entry.lexemeId} className="flex items-center gap-3 py-2">
                                <ToneColoredWord
                                  text={entry.word}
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
                                    playMandarinAudio({ text: entry.word, voice: settings.voiceGender })
                                  }
                                >
                                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                                </IconButton>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </DisclosureRow>
                )}
              </div>
            )}
          </div>

          {/* Right: Lesson illustration plate + quiet passage familiarity readout (desktop >= 860px) */}
          <div className="hidden @[860px]:flex @[860px]:col-span-5 flex-col gap-3 min-w-0">
            {focusPlate ? (
              <figure className="space-y-2">
                <div className="aspect-[4/3] w-full rounded-[14px] overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)]">
                  <img
                    src={focusPlate.src}
                    alt={focusPlate.alt}
                    width={focusPlate.width}
                    height={focusPlate.height}
                    className="w-full h-full object-cover dark:brightness-90 dark:contrast-105"
                  />
                </div>
                {(focusPlate.captionZh || focusPlate.captionEn) && (
                  <figcaption className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-[var(--ink-muted)]">
                    {focusPlate.captionZh && (
                      <span lang="zh-Hans" className="font-songti">
                        {focusPlate.captionZh}
                      </span>
                    )}
                    {focusPlate.captionEn && <span>{focusPlate.captionEn}</span>}
                  </figcaption>
                )}
              </figure>
            ) : (
              <StudySurface padding="md" className="space-y-3">
                <div className="text-xs font-medium text-[var(--ink-muted)]">
                  Current lesson familiarity
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-semibold tabular-nums text-[var(--ink)]">
                    {knownPct}%
                  </span>
                  <span className="text-sm text-[var(--ink-muted)]">of passage tokens known</span>
                </div>
                <ProgressLine
                  value={knownPct}
                  max={100}
                  label={`Lesson ${focusLesson.number} passage familiarity`}
                  colorVar="--jade-fill"
                  size="normal"
                />
                <div className="text-xs text-[var(--ink-muted)] tabular-nums">
                  {formatCount(focusMastered)} / {formatCount(focusIds.length)} new words mastered
                </div>
              </StudySurface>
            )}

            {focusPlate && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-[var(--ink-secondary-text)] tabular-nums">
                    <strong className="font-semibold text-[var(--ink)]">{knownPct}%</strong> of this
                    passage known
                  </span>
                  <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                    {formatCount(focusMastered)}/{formatCount(focusIds.length)} mastered
                  </span>
                </div>
                <ProgressLine
                  value={knownPct}
                  max={100}
                  label={`Lesson ${focusLesson.number} passage familiarity`}
                  colorVar="--jade-fill"
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Daily Study Path — open band with hairline top rule */}
      <section className="pt-6 border-t border-[var(--divider)] space-y-4">
        <SectionHeader
          title="Your study path"
          headingAs="h2"
          action={
            <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)] @[860px]:hidden">
              {knownPct}% known · {formatCount(focusMastered)}/{formatCount(focusIds.length)}
            </span>
          }
        />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
          {steps.map((step, index) => (
            <button
              key={step.key}
              type="button"
              onClick={step.onClick}
              className="group min-h-[72px] p-3.5 rounded-[12px] border border-[var(--divider)] bg-[var(--surface)]/75 hover:bg-[var(--surface)] hover:border-[var(--border-strong)] text-left flex flex-col justify-between gap-2.5 cursor-pointer transition-[background-color,border-color] duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-[2px] focus-visible:outline-[var(--focus-ring)]"
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <div className="flex items-center gap-2 min-w-0">
                  {step.completed ? (
                    <span
                      className="w-5 h-5 rounded-full bg-[var(--jade-fill)] text-[var(--ink-on-fill)] flex items-center justify-center shrink-0"
                      aria-hidden="true"
                    >
                      <Check className="w-3 h-3" />
                    </span>
                  ) : (
                    <span
                      className="w-5 h-5 rounded-full border border-[var(--border-strong)] flex items-center justify-center shrink-0 text-xs font-mono tabular-nums text-[var(--ink-muted)] group-hover:border-[var(--accent-fill)] group-hover:text-[var(--accent-text)]"
                      aria-hidden="true"
                    >
                      {index + 1}
                    </span>
                  )}
                  <span className="text-sm font-semibold text-[var(--ink)] truncate">
                    {step.label}
                  </span>
                </div>
                <ChevronRight
                  className="w-4 h-4 shrink-0 text-[var(--ink-muted)] group-hover:text-[var(--ink)] group-hover:translate-x-0.5 transition-[color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)] motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </div>
              <div className="flex items-baseline justify-between gap-2 min-w-0">
                <span className="text-xs text-[var(--ink-muted)] tabular-nums truncate">
                  {step.sub}
                </span>
                {step.completed && (
                  <span className="sr-only">Completed</span>
                )}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Dashboard Sections switcher: Lessons & Review vs Progress & Series */}
      <div id="dashboard-sections-tabs" className="scroll-mt-4">
        <SegmentedControl
          mode="underline"
          semantics="tabs"
          ariaLabel="Dashboard sections"
          options={sectionOptions}
          value={dashboardView}
          onChange={(next) => setDashboardView(next)}
        />
      </div>

      {/* Curriculum Panel (kept mounted, hidden via CSS) */}
      <section
        id="book5-curriculum"
        className={`${dashboardView === 'lessons' ? '' : 'hidden'} space-y-5 scroll-mt-4`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <SegmentedControl
            mode="pill"
            semantics="tabs"
            ariaLabel="Book 5 units"
            options={unitOptions}
            value={String(selectedUnitNumber)}
            onChange={(next) => setSelectedUnitNumber(Number(next))}
            className="max-w-full overflow-x-auto scrollbar-none"
          />

          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 min-w-0">
            <span className="text-xs font-mono text-[var(--ink-muted)] tabular-nums">
              {formatCount(unitEnrolled)}/{formatCount(unitIds.length)} enrolled
            </span>
            {!unitFullyEnrolled && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleSafeEnrollUnit(selectedUnit.number)}
              >
                Enroll Unit {selectedUnit.number}
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-0.5">
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              Unit {selectedUnit.number} ·{' '}
              <span lang="zh-Hans" className="font-songti">
                {selectedUnit.titleZh}
              </span>
            </h3>
            <span className="text-xs text-[var(--ink-muted)]">{selectedUnit.subtitle}</span>
          </div>

          <StudySurface padding="none" className="divide-y divide-[var(--divider)] overflow-hidden">
            {selectedUnit.lessons.map((lesson) => {
              const ids = lessonLexemeIds(lesson);
              const lessonEnrolled = ids.filter((id) => recordMap.has(id)).length;
              const lessonMastered = ids.filter(
                (id) => (recordMap.get(id)?.fsrsCard.stability ?? 0) >= 2
              ).length;
              const ratio = ids.length ? lessonMastered / ids.length : 0;
              const fullyEnrolledLesson = lessonEnrolled === ids.length;
              const masteredDone = ratio >= 0.8;

              return (
                <div
                  key={lesson.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-[var(--bg)]/60 transition-colors duration-[var(--dur-fast)]"
                >
                  <button
                    type="button"
                    onClick={() => onNavigate('reader', { lessonId: lesson.id })}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left min-h-[48px] cursor-pointer rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-[2px] focus-visible:outline-[var(--focus-ring)]"
                  >
                    {masteredDone ? (
                      <span
                        className="w-5 h-5 rounded-full bg-[var(--jade-fill)] text-[var(--ink-on-fill)] flex items-center justify-center shrink-0"
                        aria-hidden="true"
                      >
                        <Check className="w-3 h-3" />
                      </span>
                    ) : lessonEnrolled > 0 ? (
                      <span
                        className="w-5 h-5 rounded-full border-2 border-[var(--accent-fill)] flex items-center justify-center shrink-0"
                        aria-hidden="true"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-fill)]" />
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
                          {String(lesson.number).padStart(2, '0')}
                        </span>
                        <span
                          lang="zh-Hans"
                          className="font-songti text-base font-semibold text-[var(--ink)]"
                        >
                          {lesson.title}
                        </span>
                        <span className="text-xs text-[var(--ink-muted)]">{lesson.titleEn}</span>
                        {masteredDone && <SealStamp label="已掌握" size="sm" />}
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                          {lessonMastered > 0
                            ? `${formatCount(lessonMastered)}/${formatCount(ids.length)} mastered`
                            : lessonEnrolled > 0
                              ? `${formatCount(lessonEnrolled)}/${formatCount(ids.length)} enrolled`
                              : `${formatCount(ids.length)} words`}
                        </span>
                        {lessonMastered > 0 && (
                          <div className="w-20 shrink-0">
                            <ProgressLine
                              value={lessonMastered}
                              max={ids.length}
                              label={`Lesson ${lesson.number} mastery`}
                              colorVar="--jade-fill"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0 pl-8 sm:pl-0">
                    <Button
                      variant="quiet"
                      size="sm"
                      onClick={() => onNavigate('reader', { lessonId: lesson.id })}
                    >
                      Read
                    </Button>
                    <Button
                      variant="quiet"
                      size="sm"
                      onClick={() => onNavigate('hanzi', { lessonId: lesson.id })}
                    >
                      Write
                    </Button>
                    {fullyEnrolledLesson ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          onNavigate('quiz', { quizId: lesson.id, lessonId: lesson.id })
                        }
                      >
                        Quiz
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="text-[var(--seal-text)] border-[var(--seal)]/35 hover:bg-[var(--seal-soft)]"
                        onClick={() =>
                          handleSafeEnrollLesson(lesson.id, `Lesson ${lesson.number}`)
                        }
                      >
                        Enroll
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Unit Review row */}
            <div className="px-4 py-3.5 bg-[var(--surface-muted)]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <ListChecks
                  className="w-5 h-5 text-[var(--ink-muted)] shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--ink)]">
                    Unit {selectedUnit.number} Review ·{' '}
                    <span lang="zh-Hans" className="font-songti">
                      综合练习
                    </span>
                  </div>
                  <div className="text-xs text-[var(--ink-muted)]">
                    Dictation, cloze, word order &amp; pronunciation
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 pl-8 sm:pl-0">
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() =>
                    onNavigate('workshop', {
                      workshopTab: 'reviews',
                      reviewId: selectedUnit.reviewId,
                    })
                  }
                >
                  Open Review
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('quiz', { quizId: selectedUnit.reviewId })}
                >
                  Quiz
                </Button>
              </div>
            </div>

            {/* Final Review & HSK Capstone row */}
            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0 pl-8">
                <div className="text-sm font-semibold text-[var(--ink)]">
                  Final Review &amp; HSK Capstone
                </div>
                <div className="text-xs text-[var(--ink-muted)]">
                  <span lang="zh-Hans" className="font-songti">
                    总练习
                  </span>{' '}
                  · All 12 lessons, 4 units
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 pl-8 sm:pl-0">
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() =>
                    onNavigate('workshop', { workshopTab: 'reviews', reviewId: 'final-review' })
                  }
                >
                  Final Review
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('quiz', { quizId: 'hsk-book5-full' })}
                >
                  HSK Mock
                </Button>
              </div>
            </div>
          </StudySurface>
        </div>

        {/* Books 1–5 Studio — token-unified quick practice for all 60 lessons */}
        <div
          id="books-1-5-studio"
          className="pt-6 border-t border-[var(--divider)] space-y-4 scroll-mt-4"
        >
          <SectionHeader
            title="Books 1–5 Studio"
            description="Cover-card volume library plus quick Reader · Write · Listen · Quiz practice for all 60 lessons."
            headingAs="h3"
          />
          <BookSeriesShelf
            variant="cards"
            selectedBook={5}
            progressByBook={seriesProgress}
            onSelectBook={handleSeriesBookSelect}
            ariaLabel="Zhongwen Books 1 to 5 studio shelf"
          />
          <LessonStudio
            settings={settings}
            records={records}
            onRefreshData={onRefreshData}
            onOpenReader={(lessonId) => onNavigate('reader', { lessonId })}
            onOpenInHanziLab={
              onOpenInHanziLab ??
              ((char, lessonId) =>
                onNavigate('hanzi', { lessonId, char, hanziMode: 'lesson' }))
            }
            onOpenQuiz={
              onOpenQuiz ??
              ((lessonId) => onNavigate('quiz', { quizId: lessonId, lessonId }))
            }
          />
        </div>
      </section>

      {/* Progress & Series Panel (kept mounted, hidden via CSS) */}
      <section
        id="dashboard-progress-panel"
        className={`${dashboardView === 'progress' ? '' : 'hidden'} space-y-8`}
      >
        {/* Recognition & Writing summary — open two-column typographic layout */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-0 sm:divide-x sm:divide-[var(--divider)]">
          <div className="sm:pr-8 space-y-2.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">
              Book 5 lexical mastery
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-semibold tabular-nums text-[var(--ink)]">
                {formatCount(masteredCount)}
              </span>
              <span className="text-sm text-[var(--ink-muted)] tabular-nums">
                / {formatCount(totalLexemes)} words &amp; characters
              </span>
            </div>
            <ProgressLine
              value={masteredCount}
              max={totalLexemes}
              label="Book 5 lexical mastery"
              colorVar="--jade-fill"
              size="normal"
            />
            <p className="text-xs text-[var(--ink-muted)] tabular-nums">
              Recognition queue: {formatCount(recognitionDue)} due · {formatCount(queueInfo.newTodayCount)} new today
            </p>
          </div>

          <div className="sm:pl-8 space-y-2.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">
              Writing recall schedule
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-semibold tabular-nums text-[var(--ink)]">
                {formatCount(writingDueCount)}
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
                trailingIcon={<ArrowRight className="w-4 h-4" />}
                onClick={() => onNavigate('hanzi', { lessonId: focusLesson.id })}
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
                  className="w-full min-h-[48px] py-2 px-1 -mx-1 rounded-[8px] hover:bg-[var(--surface-muted)]/50 text-left group space-y-1.5 flex flex-col justify-center cursor-pointer transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-[2px] focus-visible:outline-[var(--focus-ring)]"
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
                      className="absolute inset-y-0 w-px bg-[var(--ink-muted)]/60"
                      style={{ left: '25%' }}
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Zhongwen Series · Books 1–5 */}
        <div className="pt-6 border-t border-[var(--divider)] space-y-4">
          <SectionHeader
            title={
              <>
                <span lang="zh-Hans" className="font-songti">
                  《中文》
                </span>{' '}
                Series · Books 1–5
              </>
            }
            description="Books 1–4 track prerequisite readiness. Book 5 tracks lexical mastery."
            headingAs="h3"
            action={
              <div className="flex items-center gap-1">
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => onNavigate('diagnostic')}
                >
                  Foundations
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('quiz', { quizBook: 5 })}
                >
                  All 90 Quizzes
                </Button>
              </div>
            }
          />

          <BookSeriesShelf
            variant="cards"
            selectedBook={5}
            progressByBook={seriesProgress}
            onSelectBook={handleSeriesBookSelect}
            ariaLabel="Zhongwen Books 1 to 5 series"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)] pt-1">
            <span className="tabular-nums">
              Readiness detail: {formatCount(book5Cleared)} / {formatCount(book5Total)} Book 5
              prerequisite characters from Books 1–4 marked known.
            </span>
            <button
              type="button"
              onClick={() => onNavigate('diagnostic')}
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
          className="min-h-[44px] inline-flex items-center gap-2 px-2 -ml-2 rounded-[8px] text-xs text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[2px] focus-visible:outline-[var(--focus-ring)]"
          aria-label={`${syncTitle}. Open sync and storage settings`}
          title={syncTitle}
          onClick={openSyncSettings}
        >
          <span className={`w-2 h-2 rounded-full shrink-0 ${sync.dotClass}`} aria-hidden="true" />
          <span className={`font-medium ${sync.textClass}`}>{sync.label}</span>
          {cloudEmail && (
            <span className="hidden sm:inline text-[var(--ink-muted)]">· {cloudEmail}</span>
          )}
        </button>
      </footer>
    </div>
  );
}
