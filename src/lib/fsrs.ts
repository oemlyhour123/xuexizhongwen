import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Grades,
  Rating,
  State,
  type Card,
  type Grade,
  type RecordLog,
  type ReviewLog,
} from 'ts-fsrs';

export type SkillStage = 'recognize' | 'listen-tone' | 'cloze' | 'produce';
export type LearningStrand = 'input' | 'language' | 'output' | 'fluency';
export type ReviewTrack = 'recognition' | 'writing';

export interface StudyRecord {
  lexemeId: string;
  fsrsCard: Card; // Recognition FSRS card (preserved for backward compatibility)
  writingFsrsCard?: Card; // Independent Writing / Stroke-Recall FSRS card
  writingLapses?: number;
  lastWrittenAt?: string;
  skillStage: SkillStage;
  lapses: number;
  tapCount: number;
  lastReviewedAt?: string;
  updatedAt?: string;
  lastErrorType?: 'tone' | 'lookalike' | 'measure-word' | 'grammar';
}

export interface ReviewLogEntry {
  id?: number;
  clientId?: string;
  lexemeId: string;
  rating: number;
  strand: LearningStrand;
  durationSec: number;
  timestamp: string;
}

export interface QueueConfig {
  newPerDay: number;
  maxReviewsPerDay: number;
  desiredRetention: number;
}

export const DEFAULT_QUEUE_CONFIG: QueueConfig = {
  newPerDay: 12,
  maxReviewsPerDay: 60,
  desiredRetention: 0.88,
};

const STAGE_ORDER: SkillStage[] = ['recognize', 'listen-tone', 'cloze', 'produce'];

export function createScheduler(desiredRetention = 0.88) {
  const clamped = Math.min(0.95, Math.max(0.75, desiredRetention));
  const params = generatorParameters({
    request_retention: clamped,
    enable_fuzz: true,
    maximum_interval: 365,
  });
  return fsrs(params);
}

/**
 * IndexedDB / JSON serialization may coerce Date objects to ISO strings; revive them cleanly.
 */
export function reviveFsrsCard(raw: Card): Card {
  return {
    ...raw,
    due: raw.due instanceof Date ? raw.due : new Date(raw.due),
    last_review: raw.last_review
      ? raw.last_review instanceof Date
        ? raw.last_review
        : new Date(raw.last_review)
      : undefined,
  };
}

export function createInitialRecord(
  lexemeId: string,
  now: Date = new Date(),
  initialStage: SkillStage = 'recognize'
): StudyRecord {
  return {
    lexemeId,
    fsrsCard: createEmptyCard(now),
    skillStage: initialStage,
    lapses: 0,
    tapCount: 0,
    updatedAt: now.toISOString(),
  };
}

export function previewSchedules(
  record: StudyRecord,
  now: Date = new Date(),
  desiredRetention = 0.88
): RecordLog {
  const scheduler = createScheduler(desiredRetention);
  const revived = reviveFsrsCard(record.fsrsCard);
  return scheduler.repeat(revived, now);
}

export function formatIntervalShort(due: Date, now: Date): string {
  const diffMs = Math.max(0, due.getTime() - now.getTime());
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(diffMs / 86400000);
  if (days < 30) return `${days}d`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}mo`;
  return `${(days / 365).toFixed(1)}y`;
}

export function gradeRecord(
  record: StudyRecord,
  grade: Grade,
  now: Date = new Date(),
  desiredRetention = 0.88
): { updated: StudyRecord; log: ReviewLog } {
  const scheduler = createScheduler(desiredRetention);
  const revived = reviveFsrsCard(record.fsrsCard);
  const outcome = scheduler.next(revived, now, grade);
  const nextCard = outcome.card;

  let nextStage = record.skillStage;
  const stageIdx = STAGE_ORDER.indexOf(record.skillStage);

  if (grade === Rating.Again) {
    // Step back one skill stage if a lapse happens on a higher production stage
    if (stageIdx > 0) {
      nextStage = STAGE_ORDER[stageIdx - 1];
    }
  } else if (
    (grade === Rating.Good && nextCard.stability >= 1.5) ||
    (grade === Rating.Easy && nextCard.reps >= 1)
  ) {
    if (stageIdx < STAGE_ORDER.length - 1) {
      nextStage = STAGE_ORDER[stageIdx + 1];
    }
  }

  const nowIso = now.toISOString();
  return {
    updated: {
      ...record,
      fsrsCard: nextCard,
      skillStage: nextStage,
      lapses: grade === Rating.Again ? record.lapses + 1 : record.lapses,
      lastReviewedAt: nowIso,
      updatedAt: nowIso,
    },
    log: outcome.log,
  };
}

export function isSameLocalDay(isoOrDate: string | Date | undefined, now: Date): boolean {
  if (!isoOrDate) return false;
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export interface DailyQueueResult {
  queue: StudyRecord[];
  totalDueRaw: number;
  backlogOverflow: number;
  reviewedTodayCount: number;
  newTodayCount: number;
}

/**
 * Builds today's review queue with:
 * 1) Sibling burying (never show two cards with the same lexemeId or already reviewed today)
 * 2) Daily cap on new & review items
 * 3) Backlog smoothing (if overdue items exceed maxReviewsPerDay, prioritizes most-retrievable/lowest-interval items
 *    and smooths overflow across coming days rather than triggering an "Again" storm)
 */
export function buildDailyQueue(
  records: StudyRecord[],
  config: QueueConfig = DEFAULT_QUEUE_CONFIG,
  now: Date = new Date()
): DailyQueueResult {
  const reviewedToday = new Set<string>();
  let newTodayCount = 0;

  for (const r of records) {
    if (isSameLocalDay(r.lastReviewedAt, now)) {
      reviewedToday.add(r.lexemeId);
      if (r.fsrsCard.reps === 1) {
        newTodayCount += 1;
      }
    }
  }

  const dueReviews: StudyRecord[] = [];
  const newCards: StudyRecord[] = [];

  for (const r of records) {
    // Sibling burying: skip if already reviewed today
    if (reviewedToday.has(r.lexemeId)) continue;

    const card = reviveFsrsCard(r.fsrsCard);
    if (card.state === State.New) {
      newCards.push(r);
    } else if (card.due.getTime() <= now.getTime()) {
      dueReviews.push(r);
    }
  }

  // Sort due reviews by lowest stability / earliest due first so fragile items don't decay while smoothing backlog
  dueReviews.sort((a, b) => {
    const da = reviveFsrsCard(a.fsrsCard);
    const db = reviveFsrsCard(b.fsrsCard);
    if (da.stability !== db.stability) return da.stability - db.stability;
    return da.due.getTime() - db.due.getTime();
  });

  const remainingReviewBudget = Math.max(0, config.maxReviewsPerDay - reviewedToday.size);
  const cappedReviews = dueReviews.slice(0, remainingReviewBudget);
  const backlogOverflow = Math.max(0, dueReviews.length - cappedReviews.length);

  // If user already faces a backlog, pause introducing brand-new cards automatically
  const remainingNewBudget =
    backlogOverflow > 0
      ? 0
      : Math.max(0, Math.min(config.newPerDay - newTodayCount, config.maxReviewsPerDay - reviewedToday.size - cappedReviews.length));

  const cappedNew = newCards.slice(0, remainingNewBudget);

  // Interleave reviews and new cards smoothly (3 reviews : 1 new)
  const queue: StudyRecord[] = [];
  let ri = 0;
  let ni = 0;
  while (ri < cappedReviews.length || ni < cappedNew.length) {
    for (let k = 0; k < 3 && ri < cappedReviews.length; k++) {
      queue.push(cappedReviews[ri++]);
    }
    if (ni < cappedNew.length) {
      queue.push(cappedNew[ni++]);
    }
  }

  return {
    queue,
    totalDueRaw: dueReviews.length,
    backlogOverflow,
    reviewedTodayCount: reviewedToday.size,
    newTodayCount,
  };
}

export function getWritingCard(record: StudyRecord, now: Date = new Date()): Card {
  return record.writingFsrsCard ? reviveFsrsCard(record.writingFsrsCard) : createEmptyCard(now);
}

export function previewWritingSchedules(
  record: StudyRecord,
  now: Date = new Date(),
  desiredRetention = 0.88
): RecordLog {
  const scheduler = createScheduler(desiredRetention);
  return scheduler.repeat(getWritingCard(record, now), now);
}

export function gradeWritingRecord(
  record: StudyRecord,
  grade: Grade,
  now: Date = new Date(),
  desiredRetention = 0.88
): { updated: StudyRecord; log: ReviewLog } {
  const scheduler = createScheduler(desiredRetention);
  const outcome = scheduler.next(getWritingCard(record, now), now, grade);
  const nowIso = now.toISOString();

  return {
    updated: {
      ...record,
      writingFsrsCard: outcome.card,
      writingLapses: (record.writingLapses ?? 0) + (grade === Rating.Again ? 1 : 0),
      lastWrittenAt: nowIso,
      updatedAt: nowIso,
    },
    log: outcome.log,
  };
}

/**
 * Builds today's independent writing / stroke-recall queue with:
 * 1) Writing sibling burying (`lastWrittenAt` same local day)
 * 2) Optional `isWritable` filter (skips non-Hanzi items)
 * 3) Recognition-first ordering for new writing items (`fsrsCard.reps > 0` before unseen)
 * 4) Daily cap + backlog smoothing + 3:1 review:new interleaving
 */
export function buildWritingQueue(
  records: StudyRecord[],
  config: QueueConfig = DEFAULT_QUEUE_CONFIG,
  now: Date = new Date(),
  isWritable?: (lexemeId: string) => boolean
): DailyQueueResult {
  const writableRecords = isWritable ? records.filter((r) => isWritable(r.lexemeId)) : records;
  const writtenToday = new Set<string>();
  let newTodayCount = 0;

  for (const r of writableRecords) {
    if (isSameLocalDay(r.lastWrittenAt, now)) {
      writtenToday.add(r.lexemeId);
      if (r.writingFsrsCard && reviveFsrsCard(r.writingFsrsCard).reps === 1) {
        newTodayCount += 1;
      }
    }
  }

  const dueReviews: StudyRecord[] = [];
  const newCards: StudyRecord[] = [];

  for (const r of writableRecords) {
    if (writtenToday.has(r.lexemeId)) continue;

    if (!r.writingFsrsCard) {
      newCards.push(r);
      continue;
    }

    const card = reviveFsrsCard(r.writingFsrsCard);
    if (card.state === State.New) {
      newCards.push(r);
    } else if (card.due.getTime() <= now.getTime()) {
      dueReviews.push(r);
    }
  }

  // Sort due writing reviews by lowest writing stability / earliest due first
  dueReviews.sort((a, b) => {
    const da = getWritingCard(a, now);
    const db = getWritingCard(b, now);
    if (da.stability !== db.stability) return da.stability - db.stability;
    return da.due.getTime() - db.due.getTime();
  });

  // Prioritize new writing items whose recognition track has already been studied
  newCards.sort((a, b) => {
    const aRecognized = (a.fsrsCard?.reps ?? 0) > 0 ? 0 : 1;
    const bRecognized = (b.fsrsCard?.reps ?? 0) > 0 ? 0 : 1;
    return aRecognized - bRecognized;
  });

  const remainingReviewBudget = Math.max(0, config.maxReviewsPerDay - writtenToday.size);
  const cappedReviews = dueReviews.slice(0, remainingReviewBudget);
  const backlogOverflow = Math.max(0, dueReviews.length - cappedReviews.length);

  const remainingNewBudget =
    backlogOverflow > 0
      ? 0
      : Math.max(
          0,
          Math.min(
            config.newPerDay - newTodayCount,
            config.maxReviewsPerDay - writtenToday.size - cappedReviews.length
          )
        );

  const cappedNew = newCards.slice(0, remainingNewBudget);

  // Interleave writing reviews and new writing cards (3 reviews : 1 new)
  const queue: StudyRecord[] = [];
  let ri = 0;
  let ni = 0;
  while (ri < cappedReviews.length || ni < cappedNew.length) {
    for (let k = 0; k < 3 && ri < cappedReviews.length; k++) {
      queue.push(cappedReviews[ri++]);
    }
    if (ni < cappedNew.length) {
      queue.push(cappedNew[ni++]);
    }
  }

  return {
    queue,
    totalDueRaw: dueReviews.length,
    backlogOverflow,
    reviewedTodayCount: writtenToday.size,
    newTodayCount,
  };
}

export interface UnifiedQueueItem {
  record: StudyRecord;
  track: ReviewTrack;
}

export interface UnifiedQueueResult {
  items: UnifiedQueueItem[];
  recognitionQueue: DailyQueueResult;
  writingQueue: DailyQueueResult;
}

/**
 * Interleaves recognition and writing tracks smoothly (2 recognition : 1 writing),
 * skipping duplicate lexemeIds within the same unified session.
 */
export function buildUnifiedQueue(
  records: StudyRecord[],
  config: QueueConfig = DEFAULT_QUEUE_CONFIG,
  now: Date = new Date(),
  isWritable?: (lexemeId: string) => boolean
): UnifiedQueueResult {
  const recognitionQueue = buildDailyQueue(records, config, now);
  const writingQueue = buildWritingQueue(records, config, now, isWritable);

  const items: UnifiedQueueItem[] = [];
  const seen = new Set<string>();
  const rRef = { i: 0 };
  const wRef = { i: 0 };

  const pushNext = (
    list: StudyRecord[],
    ref: { i: number },
    track: ReviewTrack
  ): boolean => {
    while (ref.i < list.length) {
      const rec = list[ref.i++];
      if (!seen.has(rec.lexemeId)) {
        seen.add(rec.lexemeId);
        items.push({ record: rec, track });
        return true;
      }
    }
    return false;
  };

  while (rRef.i < recognitionQueue.queue.length || wRef.i < writingQueue.queue.length) {
    for (let k = 0; k < 2; k++) {
      if (!pushNext(recognitionQueue.queue, rRef, 'recognition')) break;
    }
    pushNext(writingQueue.queue, wRef, 'writing');
  }

  return { items, recognitionQueue, writingQueue };
}

export function computeFourStrands(
  logs: ReviewLogEntry[],
  now: Date = new Date(),
  windowDays = 7
): Record<LearningStrand, { minutes: number; pct: number }> {
  const cutoff = now.getTime() - windowDays * 86400000;
  const totals: Record<LearningStrand, number> = {
    input: 0,
    language: 0,
    output: 0,
    fluency: 0,
  };

  for (const log of logs) {
    const ts = new Date(log.timestamp).getTime();
    if (ts >= cutoff) {
      totals[log.strand] += Math.max(1, log.durationSec);
    }
  }

  const grandTotal = totals.input + totals.language + totals.output + totals.fluency;
  const toEntry = (sec: number) => ({
    minutes: Math.round((sec / 60) * 10) / 10,
    pct: grandTotal > 0 ? Math.round((sec / grandTotal) * 100) : 0,
  });

  return {
    input: toEntry(totals.input),
    language: toEntry(totals.language),
    output: toEntry(totals.output),
    fluency: toEntry(totals.fluency),
  };
}

export interface QuizOutcome {
  lexemeId?: string;
  correct: boolean;
}

/**
 * Two-way FSRS bridge: maps per-question quiz outcomes to one FSRS grade per
 * linked lexeme. Any miss on a lexeme maps to Again; all correct maps to Good.
 */
export function aggregateQuizOutcomes(
  outcomes: readonly QuizOutcome[]
): Array<{ lexemeId: string; rating: Grade }> {
  const anyWrong = new Map<string, boolean>();
  for (const outcome of outcomes) {
    if (!outcome.lexemeId) continue;
    const prev = anyWrong.get(outcome.lexemeId) ?? false;
    anyWrong.set(outcome.lexemeId, prev || !outcome.correct);
  }
  return Array.from(anyWrong.entries()).map(([lexemeId, wrong]) => ({
    lexemeId,
    rating: wrong ? Rating.Again : Rating.Good,
  }));
}

export { Grades, Rating, State, type Card, type Grade, type ReviewLog };
