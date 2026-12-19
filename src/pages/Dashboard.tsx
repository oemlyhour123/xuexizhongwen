import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  Compass,
  Layers,
  ListChecks,
  PenTool,
  Plus,
  Volume2,
} from 'lucide-react';
import { useState } from 'react';
import type { NavTab } from '../components/Layout.tsx';
import { ToneColoredWord } from '../components/ToneText.tsx';
import {
  BOOK5_UNITS,
  getHanziLexemeId,
  LEXEME_MAP,
  UNIQUE_PREREQ_CATALOG,
} from '../data/curriculum.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import type { AppSettings, PrereqStatusRecord } from '../lib/db.ts';
import {
  computeFourStrands,
  type DailyQueueResult,
  type LearningStrand,
  type ReviewLogEntry,
  type StudyRecord,
} from '../lib/fsrs.ts';
import type { LessonData, UnitReviewData } from '../types/curriculum.ts';

interface DashboardProps {
  records: StudyRecord[];
  prereqs: PrereqStatusRecord[];
  logs: ReviewLogEntry[];
  queueInfo: DailyQueueResult;
  settings: AppSettings;
  onNavigate: (
    tab: NavTab,
    opts?: {
      lessonId?: string;
      char?: string;
      workshopTab?: 'grammar' | 'zaoju' | 'reviews';
      reviewId?: UnitReviewData['id'];
      hanziMode?: 'lesson' | 'contrast';
      hanziContrastSubTab?: 'lookalikes' | 'polyphones';
    }
  ) => void;
  onEnrollLesson: (lessonId: string) => void;
  onEnrollUnit: (unitNumber: number) => void;
}

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

const STRAND_META: Array<{
  key: LearningStrand;
  label: string;
  sub: string;
  targetTab: NavTab;
  color: string;
}> = [
  { key: 'input', label: 'Meaning-Focused Input', sub: 'Smart Reader & Listening', targetTab: 'reader', color: 'var(--jade)' },
  { key: 'language', label: 'Language-Focused Study', sub: 'FSRS, Hanzi Lab & Grammar', targetTab: 'review', color: 'var(--tone-4)' },
  { key: 'output', label: 'Meaning-Focused Output', sub: '造句 Coach & Role-Play', targetTab: 'workshop', color: 'var(--seal)' },
  { key: 'fluency', label: 'Fluency Development', sub: 'Shadowing & Rapid Recall', targetTab: 'reader', color: 'var(--amber)' },
];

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
  queueInfo,
  settings,
  onNavigate,
  onEnrollLesson,
  onEnrollUnit,
}: DashboardProps) {
  const recordMap = new Map(records.map((r) => [r.lexemeId, r]));
  const prereqMap = new Map(prereqs.map((p) => [p.char, p.status]));
  const strands = computeFourStrands(logs);

  const book5Prereqs = UNIQUE_PREREQ_CATALOG.filter((p) => p.inBook5);
  const book5Cleared = book5Prereqs.filter((p) => prereqMap.get(p.char) === 'known').length;
  const book5Total = book5Prereqs.length;
  const book5FlaggedCount = book5Prereqs.filter(
    (p) => prereqMap.get(p.char) === 'needs-review'
  ).length;

  const masteredCount = records.filter(
    (r) => r.fsrsCard.stability >= 2 && BOOK5_LEXEME_IDS.has(r.lexemeId)
  ).length;
  const totalLexemes = BOOK5_LEXEME_IDS.size;

  const lowestStrand = STRAND_META.slice().sort(
    (a, b) => strands[a.key].pct - strands[b.key].pct
  )[0];

  // Latest enrolled lesson decides which unit starts expanded (Unit 1 when empty).
  const latestEnrolled = BOOK5_UNITS.flatMap((unit) =>
    unit.lessons.map((lesson) => ({ unitNumber: unit.number, lesson }))
  )
    .filter(({ lesson }) => lessonLexemeIds(lesson).some((id) => recordMap.has(id)))
    .sort((a, b) => b.lesson.number - a.lesson.number)[0];

  const focusLesson = latestEnrolled?.lesson ?? BOOK5_UNITS[0].lessons[0];
  const activeUnitNumber = latestEnrolled?.unitNumber ?? 1;

  const [expandedUnits, setExpandedUnits] = useState<Set<number>>(
    () => new Set([activeUnitNumber])
  );

  const toggleUnit = (unitNumber: number) => {
    setExpandedUnits((prev) => {
      const next = new Set(prev);
      if (next.has(unitNumber)) next.delete(unitNumber);
      else next.add(unitNumber);
      return next;
    });
  };

  // Words for Today: due queue first, then top up from the focus lesson's core vocab.
  const todayWords = (() => {
    const picked: string[] = [];
    const seen = new Set<string>();
    for (const record of queueInfo.queue) {
      if (picked.length >= 6) break;
      if (seen.has(record.lexemeId) || !LEXEME_MAP.has(record.lexemeId)) continue;
      seen.add(record.lexemeId);
      picked.push(record.lexemeId);
    }
    if (picked.length < 5) {
      const backfillIds = [
        ...focusLesson.vocab.map((v) => v.id),
        ...focusLesson.hanzi.map((h) => getHanziLexemeId(h)),
      ];
      for (const id of backfillIds) {
        if (picked.length >= 6) break;
        if (seen.has(id) || !LEXEME_MAP.has(id)) continue;
        seen.add(id);
        picked.push(id);
      }
    }
    return picked
      .map((id) => LEXEME_MAP.get(id))
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  })();

  const startDaily = () => {
    if (records.length === 0) onEnrollLesson('lesson-1');
    onNavigate('review');
  };

  return (
    <div className="space-y-6">
      {/* Editorial Hero */}
      <header className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="shrink-0 w-12 h-12 rounded-md bg-[var(--seal-fill)] text-white flex items-center justify-center ring-1 ring-inset ring-white/25 shadow-xs">
              <span className="font-songti text-2xl leading-none">五</span>
            </div>
            <div className="min-w-0">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">中文第五册学习工作台</h1>
              <p className="text-sm text-[var(--ink-muted)] mt-1">
                Zhongwen Book 5 Studio, 12 lessons across 4 units
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={startDaily}
            className="shrink-0 inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2.5 rounded-xl bg-[var(--seal-fill)] text-white text-sm font-semibold shadow-xs hover:opacity-95 transition-opacity"
          >
            <span>{records.length === 0 ? 'Enroll Lesson 1 & Start' : 'Start Daily Review'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium">
          <button
            type="button"
            onClick={() => onNavigate('reader', { lessonId: focusLesson.id })}
            className="inline-flex items-center gap-1.5 text-[var(--ink-muted)] hover:text-[var(--seal-text)] transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Adaptive Reader
          </button>
          <button
            type="button"
            onClick={() => onNavigate('quiz')}
            className="inline-flex items-center gap-1.5 text-[var(--ink-muted)] hover:text-[var(--seal-text)] transition-colors"
          >
            <ListChecks className="w-3.5 h-3.5" />
            Quiz &amp; HSK Mock
          </button>
          <button
            type="button"
            onClick={() => onNavigate('diagnostic')}
            className="inline-flex items-center gap-1.5 text-[var(--ink-muted)] hover:text-[var(--seal-text)] transition-colors"
          >
            <Compass className="w-3.5 h-3.5" />
            Books 1-4 Bridge
          </button>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden flex flex-col sm:flex-row divide-y divide-[var(--border)] sm:divide-y-0 sm:divide-x">
          <div className="flex-1 px-4 py-2.5">
            <div className="text-[0.6875rem] text-[var(--ink-muted)]">Due Today</div>
            <div className="font-mono text-lg font-bold tabular-nums leading-tight">
              {formatCount(queueInfo.queue.length)}
            </div>
          </div>
          <div className="flex-1 px-4 py-2.5">
            <div className="text-[0.6875rem] text-[var(--ink-muted)]">New Today</div>
            <div className="font-mono text-lg font-bold tabular-nums leading-tight">
              {formatCount(queueInfo.newTodayCount)}
            </div>
          </div>
          <div className="flex-1 px-4 py-2.5">
            <div className="text-[0.6875rem] text-[var(--ink-muted)]">Mastered</div>
            <div className="font-mono text-lg font-bold tabular-nums leading-tight text-[var(--jade-text)]">
              {formatCount(masteredCount)}
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                {' '}
                / {formatCount(totalLexemes)}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('diagnostic')}
            className="flex-1 px-4 py-2.5 text-left hover:bg-[var(--surface-muted)] transition-colors"
          >
            <div className="text-[0.6875rem] text-[var(--ink-muted)]">Books 1-4 Ready</div>
            <div className="font-mono text-lg font-bold tabular-nums leading-tight text-[var(--seal-text)]">
              {formatCount(book5Cleared)}
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                {' '}
                / {formatCount(book5Total)}
              </span>
            </div>
          </button>
        </div>

        {queueInfo.backlogOverflow > 0 && (
          <p className="text-[0.6875rem] text-[var(--amber-text)]">
            Backlog smoother active: {formatCount(queueInfo.backlogOverflow)} extra overdue cards are
            spread across coming days, and new cards are paused so today stays capped at{' '}
            {formatCount(settings.maxReviewsPerDay)}.
          </p>
        )}
      </header>

      {/* Core Learning Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Progressive Unit 1-4 Learning Path */}
        <section className="lg:col-span-7 rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
          <div className="px-4 sm:px-5 pt-4 pb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold">Progressive Learning Path</h2>
            <span className="text-[0.6875rem] text-[var(--ink-muted)]">
              {records.length === 0
                ? 'Start with Unit 1, Lesson 1'
                : `${formatCount(masteredCount)} of ${formatCount(totalLexemes)} words mastered`}
            </span>
          </div>

          {BOOK5_UNITS.map((unit, unitIdx) => {
            const unitIds = Array.from(
              new Set(unit.lessons.flatMap(lessonLexemeIds))
            );
            const enrolledCount = unitIds.filter((id) => recordMap.has(id)).length;
            const fullyEnrolled = enrolledCount === unitIds.length;
            const expanded = expandedUnits.has(unit.number);

            return (
              <section
                key={unit.id}
                className={`border-t border-[var(--border)] ${unitIdx === 0 ? 'border-t-0' : ''}`}
              >
                <div className="flex items-center gap-3 px-4 sm:px-5 py-3.5">
                  <button
                    type="button"
                    onClick={() => toggleUnit(unit.number)}
                    aria-expanded={expanded}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left"
                  >
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-200 ${
                        expanded ? '' : '-rotate-90'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span className="font-hanzi text-base font-bold">{unit.titleZh}</span>
                        <span className="text-[0.6875rem] text-[var(--ink-muted)]">
                          {unit.title}
                        </span>
                      </div>
                      <div className="text-[0.6875rem] text-[var(--ink-muted)] truncate">
                        {unit.subtitle}
                      </div>
                    </div>
                  </button>

                  <div className="shrink-0 flex items-center gap-2">
                    <span className="hidden sm:inline font-mono text-[0.6875rem] text-[var(--ink-muted)] tabular-nums">
                      {formatCount(enrolledCount)}/{formatCount(unitIds.length)}
                    </span>
                    {!fullyEnrolled && (
                      <button
                        type="button"
                        onClick={() => onEnrollUnit(unit.number)}
                        className="inline-flex items-center gap-1 min-h-9 px-2.5 rounded-lg bg-[var(--seal-soft)] text-[var(--seal-text)] text-[0.6875rem] font-semibold hover:bg-[var(--seal-fill)] hover:text-white transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Enroll Unit
                      </button>
                    )}
                  </div>
                </div>

                {expanded && (
                  <div className="px-4 sm:px-5 pb-5">
                    <div className="relative">
                      <div
                        aria-hidden="true"
                        className="absolute left-[9px] top-3 bottom-3 border-l-2 border-[var(--border)]"
                      />
                      <div className="space-y-3">
                        {unit.lessons.map((lesson) => {
                          const ids = lessonLexemeIds(lesson);
                          const lessonEnrolled = ids.filter((id) => recordMap.has(id)).length;
                          const lessonMastered = ids.filter(
                            (id) => (recordMap.get(id)?.fsrsCard.stability ?? 0) >= 2
                          ).length;
                          const ratio = ids.length ? lessonMastered / ids.length : 0;
                          const fullyEnrolledLesson = lessonEnrolled === ids.length;
                          const nodeState =
                            ratio >= 0.8 ? 'mastered' : lessonEnrolled > 0 ? 'active' : 'new';

                          return (
                            <div key={lesson.id} className="relative pl-8">
                              <div className="absolute left-0 top-2.5">
                                {nodeState === 'mastered' ? (
                                  <span
                                    className="w-5 h-5 rounded-full bg-[var(--jade-fill)] text-white flex items-center justify-center"
                                    aria-label="Lesson mastered"
                                  >
                                    <Check className="w-3 h-3" />
                                  </span>
                                ) : nodeState === 'active' ? (
                                  <span
                                    className="w-5 h-5 rounded-full border border-[var(--seal)] bg-[var(--seal-soft)] flex items-center justify-center"
                                    aria-label="Lesson in progress"
                                  >
                                    <PenTool className="w-2.5 h-2.5 text-[var(--seal-text)]" />
                                  </span>
                                ) : (
                                  <span className="block w-5 h-5 rounded-full border border-[var(--border)] bg-[var(--surface)]" />
                                )}
                              </div>

                              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex items-baseline gap-2 flex-wrap">
                                      <span className="font-mono text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
                                        L{lesson.number}
                                      </span>
                                      <span className="font-hanzi text-lg font-bold">
                                        {lesson.title}
                                      </span>
                                      <span className="text-[0.6875rem] text-[var(--ink-muted)]">
                                        {lesson.titleEn}
                                      </span>
                                    </div>
                                    <div className="text-[0.6875rem] text-[var(--ink-muted)] mt-0.5">
                                      {lessonMastered > 0
                                        ? `${formatCount(lessonMastered)} of ${formatCount(ids.length)} words mastered`
                                        : `${formatCount(ids.length)} words to learn`}
                                    </div>
                                  </div>
                                  {fullyEnrolledLesson && (
                                    <span className="text-[0.6875rem] font-semibold text-[var(--jade-text)]">
                                      In FSRS
                                    </span>
                                  )}
                                </div>

                                <div className="mt-2.5 h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                                  <div
                                    className="h-full w-full origin-left rounded-full bg-[var(--jade)] transition-transform duration-300"
                                    style={{ transform: `scaleX(${ratio})` }}
                                  />
                                </div>

                                <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => onNavigate('reader', { lessonId: lesson.id })}
                                    className="inline-flex items-center justify-center gap-1 min-h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-xs font-medium transition-colors"
                                  >
                                    <BookOpen className="w-3.5 h-3.5" />
                                    Read
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onNavigate('hanzi', { lessonId: lesson.id })}
                                    className="inline-flex items-center justify-center gap-1 min-h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-xs font-medium transition-colors"
                                  >
                                    <Layers className="w-3.5 h-3.5" />
                                    Hanzi
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onNavigate('workshop', {
                                        lessonId: lesson.id,
                                        workshopTab: 'zaoju',
                                      })
                                    }
                                    className="inline-flex items-center justify-center gap-1 min-h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-xs font-medium transition-colors"
                                  >
                                    <PenTool className="w-3.5 h-3.5" />
                                    Write
                                  </button>
                                  {fullyEnrolledLesson ? (
                                    <button
                                      type="button"
                                      onClick={() => onNavigate('quiz', { lessonId: lesson.id })}
                                      className="inline-flex items-center justify-center gap-1 min-h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-xs font-medium transition-colors"
                                    >
                                      <ListChecks className="w-3.5 h-3.5" />
                                      Quiz
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => onEnrollLesson(lesson.id)}
                                      className="inline-flex items-center justify-center gap-1 min-h-11 rounded-lg bg-[var(--seal-soft)] text-[var(--seal-text)] hover:bg-[var(--seal-fill)] hover:text-white text-xs font-semibold transition-colors"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      Enroll
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Unit Review milestone */}
                      <div className="relative pl-8 pt-3">
                        <div className="absolute left-0 top-4 w-5 h-5 rounded-full border border-[var(--seal)]/50 bg-[var(--surface)] flex items-center justify-center">
                          <ListChecks className="w-2.5 h-2.5 text-[var(--seal-text)]" />
                        </div>
                        <div className="rounded-xl border border-dashed border-[var(--border)] px-3.5 py-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold">
                              Unit {unit.number} Review · 综合练习
                            </div>
                            <div className="text-[0.6875rem] text-[var(--ink-muted)]">
                              Dictation, cloze, word order &amp; pronunciation check
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                onNavigate('workshop', {
                                  workshopTab: 'reviews',
                                  reviewId: unit.reviewId,
                                })
                              }
                              className="inline-flex items-center gap-1 min-h-9 px-2.5 rounded-lg bg-[var(--surface-muted)] hover:bg-[var(--border)] text-[0.6875rem] font-semibold transition-colors"
                            >
                              Open Review
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigate('quiz')}
                              className="inline-flex items-center gap-1 min-h-9 px-2.5 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-[0.6875rem] font-semibold transition-colors"
                            >
                              Review Quiz
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            );
          })}

          {/* Capstone bar below Unit 4 */}
          <div className="border-t border-[var(--border)] bg-[var(--ink)] text-[var(--bg)] px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold">Final Review &amp; HSK Capstone</div>
              <div className="text-[0.6875rem] opacity-70">All 12 lessons, 4 units</div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onNavigate('workshop', { workshopTab: 'reviews', reviewId: 'final-review' })
                }
                className="inline-flex items-center min-h-9 px-3 rounded-lg border border-[var(--bg)]/30 hover:border-[var(--bg)]/60 text-[0.6875rem] font-semibold transition-colors"
              >
                Final Review
              </button>
              <button
                type="button"
                onClick={() => onNavigate('quiz')}
                className="inline-flex items-center min-h-9 px-3 rounded-lg bg-[var(--bg)] text-[var(--ink)] text-[0.6875rem] font-semibold"
              >
                HSK Capstone Mock
              </button>
            </div>
          </div>
        </section>

        {/* Words for Today */}
        <section className="lg:col-span-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 flex flex-col self-start">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold">Words for Today · 今日词汇</h2>
            <span className="font-mono text-[0.6875rem] text-[var(--ink-muted)] tabular-nums">
              {formatCount(todayWords.length)}
            </span>
          </div>
          <p className="text-xs text-[var(--ink-muted)] mt-1">
            Due reviews first, topped up from {focusLesson.title}.
          </p>

          <div className="mt-4 divide-y divide-[var(--border)] border-y border-[var(--border)]">
            {todayWords.map((entry) => {
              const isSingleHanzi = Array.from(entry.word).length === 1;
              return (
                <div key={entry.lexemeId} className="flex items-center gap-3 py-2.5">
                  <div className="w-14 sm:w-16 shrink-0">
                    <ToneColoredWord
                      text={entry.word}
                      tones={entry.tones}
                      enabled={settings.toneColors}
                      className="font-hanzi text-2xl sm:text-3xl font-bold leading-none"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className="text-sm font-semibold text-[var(--ink)] line-clamp-2 leading-snug"
                      title={entry.gloss}
                    >
                      {entry.gloss}
                    </div>
                    <div className="text-xs font-mono text-[var(--seal-text)] truncate">
                      {entry.pinyin}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        playMandarinAudio({ text: entry.word, voice: settings.voiceGender })
                      }
                      aria-label={`Play ${entry.word}`}
                      className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--seal-text)] transition-colors"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        isSingleHanzi
                          ? onNavigate('hanzi', {
                              lessonId: entry.lessonId,
                              char: entry.word,
                              hanziMode: 'lesson',
                            })
                          : onNavigate('reader', { lessonId: entry.lessonId })
                      }
                      aria-label={isSingleHanzi ? `Study strokes for ${entry.word}` : `Read ${entry.word} in context`}
                      className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors"
                    >
                      {isSingleHanzi ? (
                        <PenTool className="w-4 h-4" />
                      ) : (
                        <BookOpen className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}

            {todayWords.length === 0 && (
              <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                Enroll a lesson to seed today&apos;s vocabulary.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={startDaily}
            className="mt-4 w-full inline-flex items-center justify-center gap-2 min-h-11 rounded-xl bg-[var(--seal-fill)] text-white text-sm font-semibold hover:opacity-95 transition-opacity"
          >
            <BookOpen className="w-4 h-4" />
            <span>Learn Today&apos;s Words</span>
          </button>
          <p className="text-[0.6875rem] text-[var(--ink-muted)] mt-2">
            {book5FlaggedCount > 0
              ? `${formatCount(book5FlaggedCount)} prereq characters flagged for Pinyin & FSRS.`
              : 'All flagged prereqs cleared.'}
          </p>
        </section>
      </div>

      {/* Four Strands Balance Strip */}
      <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Paul Nation&apos;s Four Strands (7-Day Balance)</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Target = 25% each. Keeps flashcards balanced with reading, shadowing, and 造句 output.
            </p>
          </div>
          {logs.length > 0 ? (
            <button
              type="button"
              onClick={() => onNavigate(lowestStrand.targetTab)}
              className="text-xs font-semibold text-[var(--seal-text)] hover:underline inline-flex items-center gap-1"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Boost {lowestStrand.label} ({strands[lowestStrand.key].pct}%)
            </button>
          ) : (
            <span className="text-xs text-[var(--ink-muted)]">
              Start reading, reviewing, or writing 造句 to track your balance
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 divide-y divide-[var(--border)] sm:divide-y-0 sm:divide-x">
          {STRAND_META.map((s) => {
            const val = strands[s.key];
            return (
              <div
                key={s.key}
                className="py-3 sm:py-0 sm:px-4 sm:first:pl-0 sm:last:pr-0 space-y-2"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <div className="text-xs font-semibold">{s.label}</div>
                  <div className="font-mono text-xs tabular-nums">
                    <span className="font-bold">{val.pct}%</span>
                  </div>
                </div>
                <div className="text-[0.6875rem] text-[var(--ink-muted)]">{s.sub}</div>
                <div className="relative h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                  <div
                    className="h-full w-full origin-left rounded-full transition-transform duration-300"
                    style={{
                      transform: `scaleX(${Math.min(1, val.pct / 100)})`,
                      backgroundColor: s.color,
                    }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-[var(--ink)] opacity-60"
                    style={{ left: '25%' }}
                    title="25% optimal target"
                  />
                </div>
                <div className="font-mono text-[0.6875rem] text-[var(--ink-muted)] tabular-nums">
                  {formatCount(val.minutes)}m
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
