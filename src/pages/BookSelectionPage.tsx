import { Compass, Settings } from 'lucide-react';
import { useMemo } from 'react';
import { AccountAvatar, GoogleMark } from '../components/account/index.ts';
import { LegalLinks } from '../components/LegalLinks.tsx';
import {
  BookSeriesShelf,
  type BookShelfProgress,
} from '../components/BookSeriesShelf.tsx';
import { Button, InlineNotice, StudyExpression } from '../components/ui/index.ts';
import {
  getBookIdFromNumber,
  getBookNumberFromId,
  type ZhongwenBookNumber,
} from '../data/bookCatalog.ts';
import { PREREQS_CATALOG } from '../data/curriculum.ts';
import type { AccountProfile } from '../lib/accountProfile.ts';
import { isSeedOnlyStudyRecords } from '../lib/activeBook.ts';
import type { AppSettings, PrereqStatusRecord } from '../lib/db.ts';
import type { ReviewLogEntry, StudyRecord } from '../lib/fsrs.ts';
import type { QuizAttemptRecord } from '../lib/quizEngine.ts';
import { formatScript } from '../lib/scriptConverter.ts';
import {
  getCanonicalQuizId,
  getFoundationReadCompleteKey,
  getLessonStudyContext,
} from '../lib/studyContext.ts';
import { isSupabaseConfigured } from '../lib/supabaseSync.ts';
import type { BookId } from '../types/curriculum.ts';

export interface BookSelectionPageProps {
  currentBookId?: BookId;
  suggestedBook?: BookId;
  reason?: 'clean' | 'ambiguous' | 'switch';
  invalidRouteNotice?: boolean;
  records: readonly StudyRecord[];
  prereqs: readonly PrereqStatusRecord[];
  logs: readonly ReviewLogEntry[];
  quizAttempts: readonly QuizAttemptRecord[];
  settings: AppSettings;
  onSelectBook: (bookId: BookId) => void;
  onOpenPlacement: () => void;
  onOpenSettings: () => void;
  /** Optional normalized account profile; shows a signed-in account pill when present. */
  accountProfile?: AccountProfile | null;
  /** Whether optional cloud sign-in is configured; defaults to the build's Supabase config. */
  supabaseEnabled?: boolean;
  /** Opens Settings at "Account & Study Data"; falls back to `onOpenSettings`. */
  onOpenAccount?: () => void;
}

const BOOK_NUMBERS: readonly ZhongwenBookNumber[] = [1, 2, 3, 4, 5];

export function BookSelectionPage({
  currentBookId,
  suggestedBook,
  reason = 'clean',
  invalidRouteNotice = false,
  records,
  prereqs,
  logs,
  quizAttempts,
  settings,
  onSelectBook,
  onOpenPlacement,
  onOpenSettings,
  accountProfile = null,
  supabaseEnabled = isSupabaseConfigured(),
  onOpenAccount,
}: BookSelectionPageProps) {
  const isTraditional = settings.scriptMode === 'traditional';
  const zhLang = isTraditional ? 'zh-Hant' : 'zh-Hans';
  const brandZh = formatScript('中文书房', settings.scriptMode);
  const handleOpenAccount = onOpenAccount ?? onOpenSettings;
  const accountLabel = accountProfile
    ? accountProfile.displayName.trim() || accountProfile.email.trim() || 'Account'
    : '';

  const selectedBookNumber =
    reason === 'switch' && currentBookId ? getBookNumberFromId(currentBookId) : undefined;
  const suggestedBookNumber = suggestedBook ? getBookNumberFromId(suggestedBook) : undefined;

  const progressByBook = useMemo<Partial<Record<ZhongwenBookNumber, BookShelfProgress>>>(() => {
    const attemptQuizIds = new Set(quizAttempts.map((a) => a.quizId));
    const readCompleteKeys = new Set(logs.map((l) => l.lexemeId));
    const prereqMap = new Map(prereqs.map((p) => [p.char, p.status]));
    const recordMap = new Map(records.map((r) => [r.lexemeId, r]));
    const seedOnly = isSeedOnlyStudyRecords(records, logs);

    const out: Partial<Record<ZhongwenBookNumber, BookShelfProgress>> = {};

    for (const bookNum of BOOK_NUMBERS) {
      const bookId = getBookIdFromNumber(bookNum);
      let completedLessons = 0;
      let quizLessons = 0;

      for (let lesson = 1; lesson <= 12; lesson += 1) {
        const hasQuiz = attemptQuizIds.has(getCanonicalQuizId(bookId, lesson));
        const hasRead = readCompleteKeys.has(getFoundationReadCompleteKey(bookId, lesson));
        if (hasQuiz) quizLessons += 1;
        if (hasQuiz || hasRead) completedLessons += 1;
      }

      if (completedLessons > 0) {
        out[bookNum] = {
          completed: completedLessons,
          total: 12,
          metricLabel:
            quizLessons > 0
              ? `${completedLessons}/12 lessons · ${quizLessons} quizzed`
              : `${completedLessons}/12 lessons read`,
        };
        continue;
      }

      if (bookNum < 5) {
        const bookChars = Array.from(
          new Set(PREREQS_CATALOG.filter((item) => item.book === bookNum).map((item) => item.char))
        );
        const knownChars = bookChars.filter((ch) => prereqMap.get(ch) === 'known').length;
        out[bookNum] =
          knownChars > 0
            ? {
                completed: knownChars,
                total: bookChars.length,
                metricLabel: `${knownChars}/${bookChars.length} chars known`,
              }
            : {
                completed: 0,
                total: 12,
                metricLabel: 'Not started yet',
              };
        continue;
      }

      // Book 5: never report untouched legacy seed rows as active progress
      if (seedOnly) {
        out[bookNum] = {
          completed: 0,
          total: 12,
          metricLabel: 'Not started yet',
        };
        continue;
      }

      const b5Ids = new Set<string>();
      for (let lesson = 1; lesson <= 12; lesson += 1) {
        for (const id of getLessonStudyContext('b5', lesson).enrollableLexemeIds) {
          b5Ids.add(id);
        }
      }
      let startedItems = 0;
      for (const id of b5Ids) {
        const rec = recordMap.get(id);
        if (!rec || rec.quarantined) continue;
        if (
          (rec.fsrsCard?.reps ?? 0) > 0 ||
          (rec.writingFsrsCard?.reps ?? 0) > 0 ||
          Boolean(rec.lastWrittenAt)
        ) {
          startedItems += 1;
        }
      }

      out[bookNum] =
        startedItems > 0
          ? {
              completed: startedItems,
              total: Math.max(1, b5Ids.size),
              metricLabel: `${startedItems} items started`,
            }
          : {
              completed: 0,
              total: 12,
              metricLabel: 'Not started yet',
            };
    }

    return out;
  }, [records, prereqs, logs, quizAttempts]);

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6 sm:space-y-8 pb-6">
      <header className="space-y-3 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm font-medium text-[var(--ink-secondary-text)]">
            <span lang={zhLang} className="font-songti font-semibold text-[var(--ink)] tracking-normal">
              {brandZh}
            </span>
            <span aria-hidden="true" className="text-[var(--ink-muted)]">
              ·
            </span>
            <span>Zhongwen Studio</span>
          </div>

          {accountProfile ? (
            <button
              type="button"
              onClick={handleOpenAccount}
              aria-label={`Account & Study Data: ${accountLabel}`}
              className="min-h-[44px] max-w-full min-w-0 inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] pl-1.5 pr-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--border-strong)] transition-colors cursor-pointer motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <AccountAvatar
                size="sm"
                avatarUrl={accountProfile.avatarUrl}
                initials={accountProfile.initials}
                label={accountLabel}
              />
              <span className="truncate max-w-[10rem] sm:max-w-[14rem]">{accountLabel}</span>
            </button>
          ) : supabaseEnabled ? (
            <button
              type="button"
              onClick={handleOpenAccount}
              aria-label="Sign in to sync your study data"
              className="min-h-[44px] inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--border-strong)] transition-colors cursor-pointer motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <GoogleMark className="w-3.5 h-3.5 shrink-0" />
              <span>Sign in to sync</span>
            </button>
          ) : null}
        </div>

        <div className="space-y-2 max-w-2xl">
          <h1 className="font-songti text-3xl sm:text-4xl font-semibold tracking-normal text-[var(--ink)] leading-[var(--leading-heading)]">
            Choose your textbook
          </h1>
          <p className="text-[0.9375rem] sm:text-base text-[var(--ink-secondary-text)] leading-[var(--leading-body)]">
            Start with the volume you are studying. You can switch books anytime.
          </p>
        </div>

        <div className="pt-0.5">
          <StudyExpression context="today" scriptMode={settings.scriptMode} />
        </div>
      </header>

      {invalidRouteNotice && (
        <InlineNotice tone="info">
          That textbook route was not found. Choose one of the five Zhongwen volumes below to
          continue.
        </InlineNotice>
      )}

      {reason === 'ambiguous' && !invalidRouteNotice && (
        <InlineNotice tone="info">
          You have study history across more than one volume. Pick which textbook you want to open
          today{suggestedBookNumber ? ` — Book ${suggestedBookNumber} is suggested based on recent activity.` : '.'}
        </InlineNotice>
      )}

      <section aria-label="Zhongwen textbook volumes">
        <BookSeriesShelf
          variant="cards"
          ctaMode="volume"
          showCapabilityBadge={true}
          selectedBook={selectedBookNumber}
          suggestedBook={suggestedBookNumber}
          progressByBook={progressByBook}
          onSelectBook={(bookNum) => onSelectBook(getBookIdFromNumber(bookNum))}
        />
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--divider)] pt-5">
        <Button
          variant="secondary"
          size="md"
          leadingIcon={<Compass className="w-4 h-4" aria-hidden="true" />}
          onClick={onOpenPlacement}
        >
          <span className="whitespace-normal leading-snug">Not sure? Take the 3-minute placement</span>
        </Button>

        <Button
          variant="quiet"
          size="sm"
          leadingIcon={<Settings className="w-4 h-4" aria-hidden="true" />}
          onClick={onOpenSettings}
        >
          Settings, sign-in &amp; backup
        </Button>

        <div className="w-full flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-1">
          <p className="text-xs text-[var(--ink-muted)]">
            Local-first · Guest mode works without an account
          </p>
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}
