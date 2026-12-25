import { ArrowRight, Check, ChevronRight, ListChecks, Sparkles, Volume2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { handleRovingTabKeyDown } from '../components/AccessibleTabs.tsx';
import { BookSeriesShelf, type BookShelfProgress } from '../components/BookSeriesShelf.tsx';
import type { NavTab } from '../components/Layout.tsx';
import { SealStamp } from '../components/SealStamp.tsx';
import { ToneColoredWord } from '../components/ToneText.tsx';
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
}

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

const STRAND_META: Array<{
  key: LearningStrand;
  label: string;
  short: string;
  targetTab: NavTab;
  color: string;
}> = [
  { key: 'input', label: 'Meaning-Focused Input', short: 'Input', targetTab: 'reader', color: 'var(--jade)' },
  { key: 'language', label: 'Language-Focused Study', short: 'Study', targetTab: 'review', color: 'var(--tone-4)' },
  { key: 'output', label: 'Meaning-Focused Output', short: 'Output', targetTab: 'workshop', color: 'var(--seal)' },
  { key: 'fluency', label: 'Fluency Development', short: 'Fluency', targetTab: 'reader', color: 'var(--amber)' },
];

const UNIT_TAB_IDS = BOOK5_UNITS.map((u) => String(u.number));
const SECTION_TAB_IDS = ['lessons', 'progress'] as const;

function lessonLexemeIds(lesson: LessonData): string[] {
  return Array.from(
    new Set([
      ...lesson.hanzi.map((h) => getHanziLexemeId(h)),
      ...lesson.vocab.map((v) => v.id),
    ])
  );
}

const BOOK5_LEXEME_IDS = new Set(
  BOOK5_UNITS.flatMap((unit) => unit.lessons.flatMap(lessonLexemeIds))
);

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
}: DashboardProps) {
  const recordMap = useMemo(() => new Map(records.map((r) => [r.lexemeId, r])), [records]);
  const prereqMap = useMemo(
    () => new Map(prereqs.map((p) => [p.char, p.status])),
    [prereqs]
  );
  const strands = computeFourStrands(logs);

  const book5Prereqs = UNIQUE_PREREQ_CATALOG.filter((p) => p.inBook5);
  const book5Cleared = book5Prereqs.filter((p) => prereqMap.get(p.char) === 'known').length;
  const book5Total = book5Prereqs.length;

  const masteredCount = records.filter(
    (r) => !r.quarantined && r.fsrsCard.stability >= 2 && BOOK5_LEXEME_IDS.has(r.lexemeId)
  ).length;
  const totalLexemes = BOOK5_LEXEME_IDS.size;

  const isFirstSession =
    logs.length === 0 &&
    quizAttempts.length === 0 &&
    records.every((r) => (r.fsrsCard?.reps ?? 0) === 0 && !r.lastReviewedAt);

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
        footnote: '17 quizzes',
      };
    }
    out[5] = {
      completed: masteredCount,
      total: totalLexemes,
      metricLabel: `${formatCount(masteredCount)}/${formatCount(totalLexemes)}`,
      footnote: 'Active',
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

  const lowestStrand = STRAND_META.slice().sort(
    (a, b) => strands[a.key].pct - strands[b.key].pct
  )[0];

  // Resume from actual last meaningful study location, then latest active lesson, then Lesson 1.
  const { focusLesson, activeUnitNumber, resumeSourceLabel } = useMemo(() => {
    const loc = settings.lastStudyLocation;
    if (loc?.lessonId) {
      const matched = ALL_LESSONS.find((l) => l.id === loc.lessonId);
      if (matched) {
        const tabLabel =
          loc.tab === 'reader'
            ? 'Reader'
            : loc.tab === 'hanzi'
              ? 'Hanzi Lab'
              : loc.tab === 'workshop'
                ? 'Workshop'
                : loc.tab === 'quiz'
                  ? 'Quiz'
                  : 'Review';
        return {
          focusLesson: matched,
          activeUnitNumber: getUnitForLesson(matched.id).number,
          resumeSourceLabel: `Resume ${tabLabel}`,
        };
      }
    }

    // Fallback to most recently reviewed/written lesson in studyRecords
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
        resumeSourceLabel: 'Continue Studying',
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
      resumeSourceLabel: 'Continue Studying',
    };
  }, [settings.lastStudyLocation, records, recordMap]);

  const focusBridge = useMemo(
    () => getLessonBridgeStats(focusLesson.id, prereqMap),
    [focusLesson.id, prereqMap]
  );
  const focusPlate = getLessonIllustrations(focusLesson.id, 'main')[0] ?? null;

  const [selectedUnitNumber, setSelectedUnitNumber] = useState(activeUnitNumber);
  const [dashboardView, setDashboardView] = useState<"lessons" | "progress">("lessons");

  // Real lexical familiarity: share of focus-passage tokens already mastered.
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
  const knownPct =
    focusTokens.length > 0 ? Math.round((knownTokens / focusTokens.length) * 100) : 0;

  const focusIds = useMemo(() => lessonLexemeIds(focusLesson), [focusLesson]);
  const focusIdSet = useMemo(() => new Set(focusIds), [focusIds]);
  const focusMastered = focusIds.filter(
    (id) => (recordMap.get(id)?.fsrsCard.stability ?? 0) >= 2
  ).length;

  // Derive real persisted evidence for all 4 steps of the focus lesson!
  const stepEvidence = useMemo(() => {
    const readinessDone =
      focusBridge.flaggedCount === 0 && (book5Cleared > 0 || focusBridge.uniqueB14Chars.length === 0);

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

  // Separate scheduled due words from suggested/recommended lesson words (F-24)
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

  const isCaughtUpToday =
    !isFirstSession && queueInfo.queue.length === 0 && writingDueCount === 0;

  const startDaily = () => {
    if (records.length === 0) onEnrollLesson('lesson-1');
    onNavigate('review');
  };

  const effectiveSyncStatus: SyncStatus =
    syncStatus ??
    (cloudSyncing
      ? 'syncing'
      : cloudError
        ? 'error'
        : cloudEmail
          ? 'synced'
          : 'local');

  const syncLabel =
    effectiveSyncStatus === 'syncing'
      ? 'Syncing...'
      : effectiveSyncStatus === 'pending'
        ? 'Sync Pending'
        : effectiveSyncStatus === 'offline'
          ? 'Offline (Queued)'
          : effectiveSyncStatus === 'error'
            ? 'Sync Error'
            : effectiveSyncStatus === 'synced'
              ? 'Supabase Synced'
              : 'Local IndexedDB';

  const syncDotClass =
    effectiveSyncStatus === 'error'
      ? 'bg-[var(--seal-fill)]'
      : effectiveSyncStatus === 'syncing' ||
          effectiveSyncStatus === 'pending' ||
          effectiveSyncStatus === 'offline'
        ? 'bg-[var(--amber)]'
        : effectiveSyncStatus === 'synced' || storagePersisted
          ? 'bg-[var(--jade)]'
          : 'bg-[var(--ink-muted)]/60';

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

  const steps = [
    {
      key: 'readiness',
      label: '1. Readiness',
      sub:
        focusBridge.flaggedCount > 0
          ? `L${focusLesson.number}: ${formatCount(focusBridge.flaggedCount)} B1-4 flagged`
          : `${formatCount(book5Cleared)}/${formatCount(book5Total)} Bk 1–4`,
      completed: stepEvidence.readinessDone,
      onClick: () =>
        focusBridge.flaggedCount > 0
          ? onNavigate('diagnostic', { diagnosticLessonId: focusLesson.id })
          : onNavigate('diagnostic'),
    },
    {
      key: 'read',
      label: '2. Read & Listen',
      sub: stepEvidence.readingDone ? 'Read logged · 4 registers' : '4 registers · audio',
      completed: stepEvidence.readingDone,
      onClick: () => onNavigate('reader', { lessonId: focusLesson.id }),
    },
    {
      key: 'write',
      label: '3. Practice & Write',
      sub:
        stepEvidence.writtenHanziCount > 0
          ? `${formatCount(stepEvidence.writtenHanziCount)}/${formatCount(focusLesson.hanzi.length)} practiced`
          : `${formatCount(focusLesson.hanzi.length)} 生字 · stroke lab`,
      completed: stepEvidence.writingDone,
      onClick: () => onNavigate('hanzi', { lessonId: focusLesson.id }),
    },
    {
      key: 'quiz',
      label: '4. Quiz',
      sub:
        stepEvidence.bestQuizScore !== null
          ? `Best ${stepEvidence.bestQuizScore}% · retake`
          : 'Lesson & HSK',
      completed: stepEvidence.quizDone,
      onClick: () =>
        onNavigate('quiz', { quizId: focusLesson.id, lessonId: focusLesson.id }),
    },
  ];

  return (
    <div className="space-y-4">
      {/* macOS-style header on canvas */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1
            lang="zh-Hans"
            className="font-songti text-2xl sm:text-[1.75rem] font-bold text-[var(--ink)] leading-tight tracking-wide sr-only shell-desktop:not-sr-only"
          >
            中文第五册
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)] mt-1">
            <span className="hidden shell-desktop:inline">Zhongwen Book 5 Studio</span>
            <span className="hidden shell-desktop:inline" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              className="min-h-[44px] inline-flex items-center gap-1.5 px-2 -ml-2 rounded-lg hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors text-left"
              aria-label={`${syncTitle}. Open sync and storage settings`}
              title={syncTitle}
              onClick={() => window.dispatchEvent(new Event('zhongwen5-open-sync-settings'))}
            >
              <span className={`w-2 h-2 rounded-full ${syncDotClass}`} aria-hidden="true" />
              <span>{syncLabel}</span>
            </button>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Book 5 units"
          className="inline-grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] shrink-0"
        >
          {BOOK5_UNITS.map((unit) => {
            const active = selectedUnitNumber === unit.number;
            return (
              <button
                key={unit.id}
                type="button"
                role="tab"
                data-tab-id={String(unit.number)}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onKeyDown={(e) =>
                  handleRovingTabKeyDown(e, UNIT_TAB_IDS, String(selectedUnitNumber), (next) =>
                    setSelectedUnitNumber(Number(next))
                  )
                }
                onClick={() => setSelectedUnitNumber(unit.number)}
                className={`min-h-[44px] px-3 rounded-lg text-xs tabular-nums transition-colors ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                Unit {unit.number}
              </button>
            );
          })}
        </div>
      </header>

      {/* First-session onboarding banner */}
      {isFirstSession && (
        <section className="rounded-2xl bg-[var(--amber-soft)]/70 border border-[var(--amber)]/45 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Sparkles className="w-5 h-5 text-[var(--amber-text)] shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <div className="text-sm font-semibold text-[var(--ink)]">
                Welcome to Zhongwen Book 5 Studio
              </div>
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                Start with the 3-minute Books 1–4 Placement to calibrate Adaptive Pinyin, or jump
                straight into Lesson 1 reading &amp; FSRS flashcards.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('diagnostic')}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold"
            >
              3-Min Placement
            </button>
            <button
              type="button"
              onClick={() => onNavigate('reader', { lessonId: 'lesson-1' })}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)]"
            >
              Read Lesson 1
            </button>
          </div>
        </section>
      )}

      {/* Primary focus card */}
      <div className="flex flex-col gap-6">
        <section className="order-2 md:order-1 editorial-sheet rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-4 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--ink-muted)]">
                  {resumeSourceLabel} · Unit {activeUnitNumber}, Lesson {focusLesson.number}
                </div>
                <h2
                  lang="zh-Hans"
                  className="font-hanzi text-xl sm:text-2xl font-semibold text-[var(--ink)] mt-0.5"
                >
                  第{focusLesson.number}课 {focusLesson.title}
                </h2>
                <div className="text-sm text-[var(--ink-muted)]">{focusLesson.titleEn}</div>
                {focusBridge.predecessors.length > 0 && (
                  <div className="text-xs text-[var(--ink-muted)] mt-1">
                    Builds on{' '}
                    {focusBridge.predecessors
                      .slice(0, 2)
                      .map((p) => `B${p.book}·L${p.lesson} 《${p.lessonMeta?.title ?? ''}》`)
                      .join(' · ')}{' '}
                    · {focusBridge.b14SharePct}% Books 1-4 foundation
                  </div>
                )}
              </div>
              {focusPlate && (
                <div className="hidden sm:block w-20 h-20 rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--bg)] p-1 shrink-0 shadow-[var(--shadow-subtle)]">
                  <img
                    src={focusPlate.src}
                    alt={focusPlate.alt}
                    width={focusPlate.width}
                    height={focusPlate.height}
                    loading="lazy"
                    className="w-full h-full object-cover rounded-lg dark:brightness-90 dark:contrast-105"
                  />
                </div>
              )}
            </div>

            <div className="sm:text-right shrink-0">
              <div className="text-[var(--ink)]">
                <span className="text-2xl font-semibold tabular-nums">{knownPct}%</span>
                <span className="text-sm font-normal text-[var(--ink-muted)]"> known</span>
              </div>
              <div className="text-xs text-[var(--ink-muted)] tabular-nums">
                {formatCount(focusMastered)}/{formatCount(focusIds.length)} new words mastered
              </div>
              <div className="h-1.5 w-28 sm:ml-auto rounded-full bg-[var(--surface-muted)] overflow-hidden mt-1.5">
                <div
                  className="h-full w-full origin-left rounded-full bg-[var(--jade-fill)] transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
                  style={{ transform: `scaleX(${Math.max(0, Math.min(1, knownPct / 100))})` }}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {steps.map((step, index) => (
              <button
                key={step.key}
                type="button"
                onClick={step.onClick}
                className="group flex items-center justify-between sm:flex-col sm:items-start gap-2 p-3 min-h-[52px] rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)] hover:bg-[var(--surface)] text-left transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {step.completed ? (
                    <span className="w-5 h-5 rounded-full bg-[var(--jade-fill)] text-white flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                  ) : (
                    <span className="w-5 h-5 rounded-full border border-[var(--border)] flex items-center justify-center shrink-0 text-xs font-mono tabular-nums text-[var(--ink-muted)] group-hover:border-[var(--accent)] group-hover:text-[var(--ink)] transition-colors">
                      {index + 1}
                    </span>
                  )}
                  <span className="text-xs font-semibold text-[var(--ink)]">{step.label}</span>
                </div>
                <div className="flex items-center gap-2 sm:w-full sm:justify-between min-w-0">
                  <span className="text-xs text-[var(--ink-muted)] tabular-nums truncate">
                    {step.sub}
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0 text-[var(--ink-muted)] group-hover:text-[var(--ink)] group-hover:translate-x-0.5 transition-[color,translate,transform] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none" />
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Secondary row */}
        <div
          className={`contents md:grid md:gap-4 md:order-2 ${
            dashboardView === 'progress' ? 'md:grid-cols-2' : 'md:grid-cols-1'
          }`}
        >
          {/* Today's FSRS queue */}
          <section className="order-1 md:order-none rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-5 flex flex-col justify-between gap-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--ink)]">Today&apos;s FSRS Queue</h2>
              <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                {formatCount(masteredCount)}/{formatCount(totalLexemes)} mastered
              </span>
            </div>

            <div>
              {isCaughtUpToday ? (
                <div className="flex items-center gap-2.5">
                  <SealStamp label="今日完成" size="sm" />
                  <div>
                    <div className="text-base font-semibold text-[var(--jade-text)]">
                      All caught up for today
                    </div>
                    <div className="text-xs text-[var(--ink-muted)]">
                      {formatCount(queueInfo.reviewedTodayCount)} reviewed today · Enroll another
                      lesson or practice in Reader.
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-baseline gap-2">
                    <span className="text-display-stat text-4xl font-semibold tracking-tight tabular-nums text-[var(--ink)]">
                      {formatCount(queueInfo.queue.length)}
                    </span>
                    <span className="text-sm text-[var(--ink-muted)]">cards due</span>
                  </div>
                  <div className="text-xs text-[var(--ink-muted)] mt-1">
                    {formatCount(queueInfo.newTodayCount)} new today · {formatCount(writingDueCount)}{' '}
                    writing due
                  </div>
                </>
              )}
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                <span className="px-2 py-0.5 rounded-full bg-[var(--jade-soft)] text-[var(--jade-text)] text-xs font-semibold tabular-nums">
                  Recognition: {formatCount(queueInfo.queue.length)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--seal-soft)] text-[var(--seal-text)] text-xs font-semibold tabular-nums">
                  Writing: {formatCount(writingDueCount)}
                </span>
              </div>
              {queueInfo.backlogOverflow > 0 && (
                <p className="text-xs text-[var(--amber-text)] mt-2">
                  Backlog smoother active: {formatCount(queueInfo.backlogOverflow)} extra overdue
                  cards spread across coming days, capped at{' '}
                  {formatCount(settings.maxReviewsPerDay)} reviews today.
                </p>
              )}
            </div>

            {(dueWords.length > 0 || suggestedWords.length > 0) && (
              <details>
                <summary className="min-h-[44px] flex items-center cursor-pointer text-xs text-[var(--accent-text)] font-medium select-none py-2.5">
                  {dueWords.length > 0
                    ? `Preview ${formatCount(dueWords.length)} scheduled due ${
                        dueWords.length === 1 ? 'word' : 'words'
                      }${suggestedWords.length > 0 ? ` + ${suggestedWords.length} suggested` : ''}`
                    : `Preview ${formatCount(suggestedWords.length)} suggested words from L${focusLesson.number}`}
                </summary>
                <div className="mt-2 border-t border-[var(--border)] space-y-2 pt-2">
                  {dueWords.length > 0 && (
                    <div>
                      <div className="text-xs font-semibold text-[var(--ink-muted)] mb-1">
                        Scheduled Due Now
                      </div>
                      <div className="divide-y divide-[var(--border)]">
                        {dueWords.map((entry) => (
                          <div key={entry.lexemeId} className="flex items-center gap-3 py-2">
                            <ToneColoredWord
                              text={entry.word}
                              tones={entry.tones}
                              enabled={settings.toneColors}
                              className="font-hanzi text-base font-semibold text-[var(--ink)] shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div
                                className="text-xs text-[var(--ink)] leading-snug break-words"
                                title={entry.gloss}
                              >
                                {entry.gloss}
                              </div>
                              <div className="text-xs font-mono text-[var(--ink-muted)] truncate">
                                {entry.pinyin}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                playMandarinAudio({ text: entry.word, voice: settings.voiceGender })
                              }
                              aria-label={`Play ${entry.word}`}
                              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--seal-text)] transition-colors"
                            >
                              <Volume2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {suggestedWords.length > 0 && (
                    <div>
                      <div className="text-xs font-semibold text-[var(--ink-muted)] mb-1">
                        Suggested from L{focusLesson.number} (not currently due)
                      </div>
                      <div className="divide-y divide-[var(--border)]">
                        {suggestedWords.map((entry) => (
                          <div key={entry.lexemeId} className="flex items-center gap-3 py-2">
                            <ToneColoredWord
                              text={entry.word}
                              tones={entry.tones}
                              enabled={settings.toneColors}
                              className="font-hanzi text-base font-semibold text-[var(--ink)] shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div
                                className="text-xs text-[var(--ink)] leading-snug break-words"
                                title={entry.gloss}
                              >
                                {entry.gloss}
                              </div>
                              <div className="text-xs font-mono text-[var(--ink-muted)] truncate">
                                {entry.pinyin}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                playMandarinAudio({ text: entry.word, voice: settings.voiceGender })
                              }
                              aria-label={`Play ${entry.word}`}
                              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--seal-text)] transition-colors"
                            >
                              <Volume2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </details>
            )}

            <button
              type="button"
              onClick={startDaily}
              className="w-full inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-xl bg-[var(--seal-fill)] text-white text-sm font-semibold hover:opacity-95 transition-[opacity,box-shadow,transform] duration-150 ease-[var(--ease-out)] shadow-[0_2px_8px_rgba(184,59,40,0.22)] hover:shadow-[0_4px_14px_rgba(184,59,40,0.3)]"
            >
              <span>
                {records.length === 0
                  ? 'Enroll Lesson 1 & Start Review'
                  : isCaughtUpToday
                    ? 'Open Review & Enroll More'
                    : 'Start Review'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </section>

          {/* Four Strands 7-day balance */}
          <section
            className={`${dashboardView === "progress" ? "" : "hidden"} order-3 md:order-none rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-5 flex flex-col justify-between gap-4`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--ink)]">Four Strands · 7-Day Balance</h2>
              {logs.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onNavigate(lowestStrand.targetTab)}
                  className="min-h-[44px] inline-flex items-center text-xs font-medium text-[var(--accent-text)] hover:underline"
                >
                  Boost {lowestStrand.short}
                </button>
              ) : (
                <span className="text-xs text-[var(--ink-muted)]">Target 25% each</span>
              )}
            </div>

            <div className="space-y-1">
              {STRAND_META.map((s) => {
                const val = strands[s.key];
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => onNavigate(s.targetTab)}
                    className="w-full min-h-[44px] py-2 text-left group space-y-1.5 flex flex-col justify-center"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--ink)] group-hover:text-[var(--accent-text)] transition-colors">
                        {s.label}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-[var(--ink-muted)]">
                        {val.pct}% · {formatCount(val.minutes)}m
                      </span>
                    </div>
                    <div className="relative h-[3px] w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                      <div
                        className="h-full w-full origin-left rounded-full transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
                        style={{
                          transform: `scaleX(${Math.min(1, val.pct / 100)})`,
                          backgroundColor: s.color,
                        }}
                      />
                      <div
                        className="absolute inset-y-0 w-px bg-[var(--ink-muted)]/50"
                        style={{ left: '25%' }}
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-[var(--ink-muted)]">
              Balances FSRS review with reading, shadowing, and <span lang="zh-Hans">造句</span> output.
            </p>
          </section>
        </div>
      </div>

      {/* Section switcher: lessons/review vs progress/series */}
      <div
        role="tablist"
        aria-label="Dashboard sections"
        className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]"
      >
        {(
          [
            { id: 'lessons', label: 'Lessons & Review' },
            { id: 'progress', label: 'Progress & Series' },
          ] as const
        ).map((tab) => {
          const active = dashboardView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              data-tab-id={tab.id}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onKeyDown={(e) =>
                handleRovingTabKeyDown(e, SECTION_TAB_IDS, dashboardView, (next) =>
                  setDashboardView(next as 'lessons' | 'progress')
                )
              }
              onClick={() => setDashboardView(tab.id)}
              className={`min-h-[44px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Zhongwen Series · Books 1–5 */}
      <section className={`${dashboardView === "progress" ? "" : "hidden"} space-y-2.5`}>
        <div className="flex flex-wrap items-end justify-between gap-2 px-1">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)]">
              <span lang="zh-Hans" className="font-songti">《中文》</span> Series · Books 1–5
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Foundation quizzes (Books 1–4) → Full studio (Book 5)
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('diagnostic')}
              className="min-h-[44px] px-2.5 rounded-lg text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors"
            >
              Bridge Diagnostic
            </button>
            <button
              type="button"
              onClick={() => onNavigate('quiz', { quizBook: 5 })}
              className="min-h-[44px] px-2.5 rounded-lg text-xs font-semibold text-[var(--accent-text)] hover:underline"
            >
              All 90 Quizzes
            </button>
          </div>
        </div>
        <BookSeriesShelf
          variant="cards"
          selectedBook={5}
          progressByBook={seriesProgress}
          onSelectBook={(b) => {
            if (b === 5) {
              setDashboardView('lessons');
              window.requestAnimationFrame(() => {
                document.getElementById('book5-curriculum')?.scrollIntoView({
                  behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                    ? 'auto'
                    : 'smooth',
                  block: 'start',
                });
              });
            } else {
              onNavigate('quiz', { quizBook: b });
            }
          }}
          ariaLabel="Zhongwen Books 1 to 5 series"
        />
      </section>

      {/* Curriculum list */}
      <div
        id="book5-curriculum"
        className={`${dashboardView === "lessons" ? "" : "hidden"} space-y-2 scroll-mt-4`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="text-xs font-semibold text-[var(--ink-muted)] min-w-0">
            Unit {selectedUnit.number} · <span lang="zh-Hans">{selectedUnit.titleZh}</span>
            <span className="hidden sm:inline font-normal"> — {selectedUnit.subtitle}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-xs text-[var(--ink-muted)] tabular-nums">
              {formatCount(unitEnrolled)}/{formatCount(unitIds.length)} enrolled
            </span>
            {!unitFullyEnrolled && (
              <button
                type="button"
                onClick={() => onEnrollUnit(selectedUnit.number)}
                className="min-h-[44px] px-2 text-xs font-semibold text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
              >
                Enroll Unit
              </button>
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] divide-y divide-[var(--border)] overflow-hidden">
          {selectedUnit.lessons.map((lesson) => {
            const ids = lessonLexemeIds(lesson);
            const lessonEnrolled = ids.filter((id) => recordMap.has(id)).length;
            const lessonMastered = ids.filter(
              (id) => (recordMap.get(id)?.fsrsCard.stability ?? 0) >= 2
            ).length;
            const ratio = ids.length ? lessonMastered / ids.length : 0;
            const fullyEnrolledLesson = lessonEnrolled === ids.length;

            return (
              <div
                key={lesson.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-[var(--bg)]/60 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onNavigate('reader', { lessonId: lesson.id })}
                  className="flex-1 min-w-0 flex items-center gap-3 text-left min-h-[48px]"
                >
                  {ratio >= 0.8 ? (
                    <span className="w-5 h-5 rounded-full bg-[var(--jade-fill)] text-white flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                  ) : lessonEnrolled > 0 ? (
                    <span className="w-5 h-5 rounded-full border border-[var(--accent)] flex items-center justify-center shrink-0">
                      <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
                    </span>
                  ) : (
                    <span className="w-5 h-5 rounded-full border border-[var(--border)] shrink-0" />
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline flex-wrap gap-x-1.5 gap-y-0.5">
                      <span className="font-mono text-xs text-[var(--ink-muted)] mr-0.5">
                        L{lesson.number}
                      </span>
                      <span lang="zh-Hans" className="font-songti text-base font-semibold text-[var(--ink)]">
                        {lesson.title}
                      </span>
                      <span className="text-xs text-[var(--ink-muted)] hidden sm:inline">
                        {lesson.titleEn}
                      </span>
                      {ratio >= 0.8 && <SealStamp label="已掌握" size="sm" className="ml-1" />}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                        {lessonMastered > 0
                          ? `${formatCount(lessonMastered)}/${formatCount(ids.length)} mastered`
                          : `${formatCount(ids.length)} words`}
                      </span>
                      {lessonMastered > 0 && (
                        <span className="relative w-16 h-[3px] rounded-full bg-[var(--surface-muted)] overflow-hidden shrink-0">
                          <span
                            className="block h-full w-full origin-left rounded-full bg-[var(--jade)] transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
                            style={{ transform: `scaleX(${ratio})` }}
                          />
                        </span>
                      )}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onNavigate('reader', { lessonId: lesson.id })}
                    className="min-h-[44px] px-2.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors"
                  >
                    Read
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('hanzi', { lessonId: lesson.id })}
                    className="min-h-[44px] px-2.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors"
                  >
                    Write
                  </button>
                  {fullyEnrolledLesson ? (
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('quiz', { quizId: lesson.id, lessonId: lesson.id })
                      }
                      className="min-h-[44px] px-2.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors"
                    >
                      Quiz
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onEnrollLesson(lesson.id)}
                      className="min-h-[44px] px-3 rounded-lg bg-[var(--seal-soft)] text-[var(--seal-text)] text-xs font-semibold hover:bg-[var(--seal-fill)] hover:text-white transition-colors"
                    >
                      Enroll
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Unit review row */}
          <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <ListChecks className="w-5 h-5 text-[var(--ink-muted)] shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--ink)]">
                  Unit {selectedUnit.number} Review · <span lang="zh-Hans">综合练习</span>
                </div>
                <div className="text-xs text-[var(--ink-muted)]">
                  Dictation, cloze, word order &amp; pronunciation
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() =>
                  onNavigate('workshop', {
                    workshopTab: 'reviews',
                    reviewId: selectedUnit.reviewId,
                  })
                }
                className="min-h-[44px] px-2.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors"
              >
                Open Review
              </button>
              <button
                type="button"
                onClick={() => onNavigate('quiz', { quizId: selectedUnit.reviewId })}
                className="min-h-[44px] px-2.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors"
              >
                Quiz
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Capstone row */}
      <div
        className={`${dashboardView === "progress" ? "" : "hidden"} rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3`}
      >
        <div>
          <div className="text-sm font-semibold text-[var(--ink)]">
            Final Review &amp; HSK Capstone
          </div>
          <div className="text-xs text-[var(--ink-muted)]">
            <span lang="zh-Hans">总练习</span> · All 12 lessons, 4 units
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() =>
              onNavigate('workshop', { workshopTab: 'reviews', reviewId: 'final-review' })
            }
            className="min-h-[44px] px-2.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors"
          >
            Final Review
          </button>
          <button
            type="button"
            onClick={() => onNavigate('quiz', { quizId: 'hsk-book5-full' })}
            className="min-h-[44px] px-2.5 rounded-lg text-xs font-semibold text-[var(--accent-text)] hover:underline"
          >
            HSK Mock
          </button>
        </div>
      </div>
    </div>
  );
}
