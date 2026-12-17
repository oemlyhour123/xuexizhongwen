import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  GitCompare,
  Layers,
  ListChecks,
  PenTool,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import type { NavTab } from '../components/Layout.tsx';
import {
  BOOK5_UNITS,
  getHanziLexemeId,
  UNIQUE_PREREQ_CATALOG,
} from '../data/curriculum.ts';
import type { AppSettings, PrereqStatusRecord } from '../lib/db.ts';
import {
  computeFourStrands,
  type DailyQueueResult,
  type LearningStrand,
  type ReviewLogEntry,
  type StudyRecord,
} from '../lib/fsrs.ts';
import type { UnitReviewData } from '../types/curriculum.ts';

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
  const [selectedUnitNum, setSelectedUnitNum] = useState(1);

  const recordMap = new Map(records.map((r) => [r.lexemeId, r]));
  const prereqMap = new Map(prereqs.map((p) => [p.char, p.status]));
  const strands = computeFourStrands(logs);

  const book5Prereqs = UNIQUE_PREREQ_CATALOG.filter((p) => p.inBook5);
  const book5KnownCount = book5Prereqs.filter((p) => prereqMap.get(p.char) === 'known').length;
  const book5FlaggedCount = book5Prereqs.filter(
    (p) => prereqMap.get(p.char) === 'needs-review'
  ).length;

  const totalCatalogKnown = UNIQUE_PREREQ_CATALOG.filter(
    (p) => prereqMap.get(p.char) === 'known'
  ).length;

  const lowestStrand = STRAND_META.slice().sort(
    (a, b) => strands[a.key].pct - strands[b.key].pct
  )[0];

  const activeUnit = BOOK5_UNITS.find((u) => u.number === selectedUnitNum) ?? BOOK5_UNITS[0];
  const unitAllIds = Array.from(
    new Set(
      activeUnit.lessons.flatMap((l) => [
        ...l.hanzi.map((h) => getHanziLexemeId(h)),
        ...l.vocab.map((v) => v.id),
      ])
    )
  );
  const unitEnrolledCount = unitAllIds.filter((id) => recordMap.has(id)).length;
  const unitFullyEnrolled = unitEnrolledCount === unitAllIds.length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--seal)]">
            《中文》第五册 · Full Book 5 Studio (12 Lessons · 4 Units)
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mt-0.5">
            Zhongwen Book 5 Studio
          </h1>
          <p className="text-sm text-[var(--ink-muted)] mt-1">
            FSRS retention target {Math.round(settings.desiredRetention * 100)}% · Adaptive Pinyin ·
            Offline Hanzi strokes
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate('quiz')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal)] hover:bg-[var(--seal)] hover:text-white transition-colors text-xs font-semibold"
          >
            <ListChecks className="w-3.5 h-3.5" />
            <span>测验 &amp; HSK Mock</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onNavigate('hanzi', {
                hanziMode: 'contrast',
                hanziContrastSubTab: 'polyphones',
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-xs font-semibold"
          >
            <GitCompare className="w-3.5 h-3.5 text-[var(--amber)]" />
            <span>比一比 &amp; 多音字 Trainer</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onNavigate('workshop', { workshopTab: 'reviews', reviewId: 'final-review' })
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold"
          >
            <span>总练习 Final Review</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Hero Row: Daily FSRS Review CTA + Books 1–4 Readiness Bridge */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 flex flex-col justify-between gap-4 shadow-2xs">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--seal-soft)] text-[var(--seal)] text-xs font-semibold">
                <RotateCcw className="w-3.5 h-3.5" />
                Daily FSRS Queue
              </div>
              <div className="mt-3 flex items-baseline gap-3">
                <span className="text-4xl font-bold font-mono">{queueInfo.queue.length}</span>
                <span className="text-sm text-[var(--ink-muted)]">
                  cards ready today ({queueInfo.reviewedTodayCount} done · {records.length} tracked)
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('review')}
              className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--seal)] text-white text-sm font-semibold shadow-xs hover:opacity-95"
            >
              <span>{queueInfo.queue.length > 0 ? 'Start Review' : 'Open Queue'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {queueInfo.backlogOverflow > 0 ? (
            <div className="rounded-xl bg-[var(--amber-soft)] border border-[var(--border)] px-3.5 py-2.5 text-xs text-[var(--ink)]">
              <strong className="text-[var(--amber)]">Backlog Smoother Active:</strong>{' '}
              {queueInfo.backlogOverflow} extra overdue cards are smoothed across coming days, and
              new cards are paused so today stays capped at {settings.maxReviewsPerDay}.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--border)] text-xs">
              <div>
                <div className="text-[var(--ink-muted)]">Due Reviews</div>
                <div className="font-mono font-semibold text-sm mt-0.5">{queueInfo.totalDueRaw}</div>
              </div>
              <div>
                <div className="text-[var(--ink-muted)]">New Budget</div>
                <div className="font-mono font-semibold text-sm mt-0.5">
                  {Math.max(0, settings.newPerDay - queueInfo.newTodayCount)} / {settings.newPerDay}
                </div>
              </div>
              <div>
                <div className="text-[var(--ink-muted)]">Mastered</div>
                <div className="font-mono font-semibold text-sm text-[var(--jade)] mt-0.5">
                  {records.filter((r) => r.fsrsCard.stability >= 2).length}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 flex flex-col justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--jade-soft)] text-[var(--jade)] text-xs font-semibold">
              <Compass className="w-3.5 h-3.5" />
              Books 1–4 Readiness Bridge
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-bold font-mono">{book5KnownCount}</span>
              <span className="text-sm text-[var(--ink-muted)]">
                / {book5Prereqs.length} Book 5 prereq Hanzi verified
              </span>
            </div>
            <p className="text-xs text-[var(--ink-muted)] mt-1.5">
              {totalCatalogKnown} / {UNIQUE_PREREQ_CATALOG.length} unique prereqs cleared ·{' '}
              {book5FlaggedCount} flagged for Pinyin &amp; FSRS.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('diagnostic')}
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-semibold"
          >
            <span>Run Rapid Diagnostic</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Four Strands Balance Widget */}
      <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Paul Nation’s Four Strands (7-Day Balance)</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Target = 25% each. Keeps flashcards balanced with reading, shadowing, and 造句 output.
            </p>
          </div>
          {logs.length > 0 ? (
            <button
              type="button"
              onClick={() => onNavigate(lowestStrand.targetTab)}
              className="text-xs font-semibold text-[var(--seal)] hover:underline inline-flex items-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Boost {lowestStrand.label} ({strands[lowestStrand.key].pct}%)
            </button>
          ) : (
            <span className="text-xs text-[var(--ink-muted)]">
              Start reading, reviewing, or writing 造句 to track your balance
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {STRAND_META.map((s) => {
            const val = strands[s.key];
            return (
              <div
                key={s.key}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 space-y-2"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold">{s.label}</div>
                    <div className="text-[11px] text-[var(--ink-muted)]">{s.sub}</div>
                  </div>
                  <div className="text-right font-mono text-xs">
                    <span className="font-bold">{val.pct}%</span>
                    <span className="text-[var(--ink-muted)] ml-1">({val.minutes}m)</span>
                  </div>
                </div>
                <div className="relative h-2 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${Math.min(100, val.pct)}%`, backgroundColor: s.color }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-[var(--ink)] opacity-60"
                    style={{ left: '25%' }}
                    title="25% optimal target"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Book 5 Curriculum Progression */}
      <section className="space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {BOOK5_UNITS.map((unit) => {
              const active = unit.number === activeUnit.number;
              return (
                <button
                  key={unit.id}
                  type="button"
                  onClick={() => setSelectedUnitNum(unit.number)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                      : 'bg-[var(--surface)] text-[var(--ink-muted)] border-[var(--border)] hover:text-[var(--ink)]'
                  }`}
                >
                  {unit.titleZh}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!unitFullyEnrolled && (
              <button
                type="button"
                onClick={() => onEnrollUnit(activeUnit.number)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--seal-soft)] text-[var(--seal)] text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Enroll Unit {activeUnit.number} ({unitAllIds.length - unitEnrolledCount} left)
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onNavigate('workshop', { workshopTab: 'reviews', reviewId: activeUnit.reviewId })
              }
              className="text-xs font-semibold text-[var(--seal)] hover:underline"
            >
              Open 综合练习({['一', '二', '三', '四'][activeUnit.number - 1]}) Review {activeUnit.number} →
            </button>
          </div>
        </div>

        <div className="text-xs text-[var(--ink-muted)]">
          {activeUnit.title} — {activeUnit.subtitle}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {activeUnit.lessons.map((lesson) => {
            const ids = Array.from(
              new Set([
                ...lesson.hanzi.map((h) => getHanziLexemeId(h)),
                ...lesson.vocab.map((v) => v.id),
              ])
            );
            const enrolledCount = ids.filter((id) => recordMap.has(id)).length;
            const masteredCount = ids.filter(
              (id) => (recordMap.get(id)?.fsrsCard.stability ?? 0) >= 2
            ).length;
            const fullyEnrolled = enrolledCount === ids.length;

            return (
              <div
                key={lesson.id}
                className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 flex flex-col justify-between gap-4 hover-lift transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-[var(--surface-muted)] text-[11px] font-semibold text-[var(--ink-muted)]">
                      第 {lesson.number} 课
                    </span>
                    <span className="font-mono text-xs text-[var(--ink-muted)]">
                      {lesson.hanzi.length}+{lesson.readingHanzi.length} 字 · {lesson.vocab.length} 词
                    </span>
                  </div>
                  <h3 className="text-lg font-bold mt-2 flex items-baseline gap-2">
                    <span className="font-kaiti text-xl">{lesson.title}</span>
                    <span className="text-xs font-normal text-[var(--ink-muted)]">
                      {lesson.titleEn}
                    </span>
                  </h3>
                  <div className="mt-3 space-y-1.5">
                    <div className="flex justify-between text-xs text-[var(--ink-muted)]">
                      <span>FSRS Enrolled: {enrolledCount}/{ids.length}</span>
                      <span className="text-[var(--jade)] font-medium">{masteredCount} mastered</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--jade)]"
                        style={{ width: `${Math.round((masteredCount / ids.length) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  {!fullyEnrolled ? (
                    <button
                      type="button"
                      onClick={() => onEnrollLesson(lesson.id)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--seal-soft)] text-[var(--seal)] text-xs font-semibold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Enroll Lesson {lesson.number} in FSRS
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-1 text-xs text-[var(--jade)] font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      All core items in FSRS
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onNavigate('reader', { lessonId: lesson.id })}
                      className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-medium"
                    >
                      <BookOpen className="w-3 h-3" />
                      课文
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('hanzi', { lessonId: lesson.id })}
                      className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-medium"
                    >
                      <Layers className="w-3 h-3" />
                      生字
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('workshop', { lessonId: lesson.id, workshopTab: 'zaoju' })
                      }
                      className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-medium"
                    >
                      <PenTool className="w-3 h-3" />
                      造句
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
