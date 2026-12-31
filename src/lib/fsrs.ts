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

/**
 * Durable Hanzi Lab drill progress for one canonical lexeme:
 * Trace -> Ghost -> Recall => Known (写会). Timestamps are ISO strings.
 */
export interface HanziDrillProgress {
  traceAt?: string;
  ghostAt?: string;
  recallAt?: string;
  masteredAt?: string;
  knownPromotedAt?: string;
}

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
  requestedReviewAt?: string;
  updatedAt?: string;
  lastErrorType?: 'tone' | 'lookalike' | 'measure-word' | 'grammar';
  quarantined?: boolean;
  /** Durable Trace -> Ghost -> Recall progress from Hanzi Lab. */
  hanziDrill?: HanziDrillProgress;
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

/**
 * Creates a valid graduated State.Review (numeric 2) FSRS card for items the learner
 * explicitly marks as already known, with realistic stability, difficulty, and future due date.
 */
export function createKnownFsrsCard(now: Date = new Date()): Card {
  const scheduledDays = 14;
  const due = new Date(now.getTime() + scheduledDays * 86400000);
  return {
    ...createEmptyCard(now),
    due,
    stability: scheduledDays,
    difficulty: 4.5,
    scheduled_days: scheduledDays,
    learning_steps: 0,
    reps: 1,
    lapses: 0,
    state: State.Review,
    last_review: now,
  };
}

/**
 * Promotes a lexeme's recognition card to Known without shortening an already-long
 * schedule. A graduated Review card with stability >= 14 days or a due date more than
 * 14 days out is preserved as-is; otherwise a standard 14-day Known card is created,
 * keeping the largest rep/lapse counters.
 */
export function promoteCardToKnownPreservingSchedule(
  existing: StudyRecord | undefined,
  now: Date = new Date()
): StudyRecord {
  const nowIso = now.toISOString();
  const knownCard = createKnownFsrsCard(now);
  const existingCard = existing ? reviveFsrsCard(existing.fsrsCard) : null;
  const horizonMs = now.getTime() + 14 * 86400000;

  let nextCard: Card;
  if (
    existingCard &&
    existingCard.state === State.Review &&
    (existingCard.stability >= 14 || existingCard.due.getTime() > horizonMs)
  ) {
    nextCard = {
      ...existingCard,
      state: State.Review,
      reps: Math.max(1, existingCard.reps),
      lapses: Math.max(0, existingCard.lapses),
      last_review: existingCard.last_review ?? now,
    };
  } else {
    nextCard = {
      ...knownCard,
      reps: Math.max(knownCard.reps, existingCard?.reps ?? 0),
      lapses: Math.max(knownCard.lapses, existingCard?.lapses ?? 0),
    };
  }

  if (existing) {
    return {
      ...existing,
      fsrsCard: nextCard,
      skillStage:
        existing.skillStage && existing.skillStage !== 'recognize'
          ? existing.skillStage
          : 'listen-tone',
      lastReviewedAt: nowIso,
      updatedAt: nowIso,
      quarantined: false,
    };
  }

  return {
    lexemeId: '',
    fsrsCard: nextCard,
    skillStage: 'listen-tone',
    lapses: 0,
    tapCount: 0,
    lastReviewedAt: nowIso,
    updatedAt: nowIso,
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
  nextDueAt?: string | null;
  learningDueCount?: number;
}

function isIntraDayLearningCard(card: Card): boolean {
  return card.state === State.Learning || card.state === State.Relearning;
}

/**
 * Builds today's review queue with:
 * 1) Same-day Learning/Relearning re-entry (cards graded Again/Hard in Learning or Relearning
 *    become eligible again as soon as `due <= now`, independent of sibling burying)
 * 2) Sibling burying for graduated Review cards already reviewed today
 * 3) Daily cap on new & review items
 * 4) Backlog smoothing (if overdue items exceed maxReviewsPerDay, prioritizes most-retrievable/lowest-interval items
 *    and smooths overflow across coming days rather than triggering an "Again" storm)
 */
export function buildDailyQueue(
  records: StudyRecord[],
  config: QueueConfig = DEFAULT_QUEUE_CONFIG,
  now: Date = new Date(),
  isPlayable?: (lexemeId: string) => boolean
): DailyQueueResult {
  const playable = records.filter((r) => !r.quarantined && (!isPlayable || isPlayable(r.lexemeId)));
  const reviewedToday = new Set<string>();
  let newTodayCount = 0;

  for (const r of playable) {
    if (isSameLocalDay(r.lastReviewedAt, now)) {
      reviewedToday.add(r.lexemeId);
      if (r.fsrsCard.reps === 1) {
        newTodayCount += 1;
      }
    }
  }

  const dueLearning: StudyRecord[] = [];
  const dueReviews: StudyRecord[] = [];
  const newCards: StudyRecord[] = [];
  let earliestUpcomingLearningMs: number | null = null;

  for (const r of playable) {
    const card = reviveFsrsCard(r.fsrsCard);

    if (isIntraDayLearningCard(card)) {
      if (card.due.getTime() <= now.getTime()) {
        dueLearning.push(r);
      } else if (isSameLocalDay(card.due, now)) {
        const dueMs = card.due.getTime();
        if (earliestUpcomingLearningMs === null || dueMs < earliestUpcomingLearningMs) {
          earliestUpcomingLearningMs = dueMs;
        }
      }
      continue;
    }

    // Sibling burying: skip graduated Review cards already reviewed today
    if (reviewedToday.has(r.lexemeId)) continue;

    if (card.state === State.New) {
      newCards.push(r);
    } else if (card.due.getTime() <= now.getTime()) {
      dueReviews.push(r);
    }
  }

  dueLearning.sort((a, b) => reviveFsrsCard(a.fsrsCard).due.getTime() - reviveFsrsCard(b.fsrsCard).due.getTime());

  // Sort due reviews by lowest stability / earliest due first so fragile items don't decay while smoothing backlog
  dueReviews.sort((a, b) => {
    const da = reviveFsrsCard(a.fsrsCard);
    const db = reviveFsrsCard(b.fsrsCard);
    if (da.stability !== db.stability) return da.stability - db.stability;
    return da.due.getTime() - db.due.getTime();
  });

  // Prioritize explicitly requested new items before default enrollment order
  newCards.sort((a, b) => {
    const aReq = a.requestedReviewAt ? Date.parse(a.requestedReviewAt) : 0;
    const bReq = b.requestedReviewAt ? Date.parse(b.requestedReviewAt) : 0;
    if (aReq !== bReq) return bReq - aReq;
    return 0;
  });

  const remainingReviewBudget = Math.max(0, config.maxReviewsPerDay - reviewedToday.size);
  const cappedReviews = dueReviews.slice(0, remainingReviewBudget);
  const backlogOverflow = Math.max(0, dueReviews.length - cappedReviews.length);

  // If user already faces a backlog, pause introducing brand-new cards automatically
  const remainingNewBudget =
    backlogOverflow > 0
      ? 0
      : Math.max(
          0,
          Math.min(
            config.newPerDay - newTodayCount,
            config.maxReviewsPerDay - reviewedToday.size - cappedReviews.length
          )
        );

  const cappedNew = newCards.slice(0, remainingNewBudget);

  // Place ready same-day learning steps first, then interleave reviews and new cards (3 reviews : 1 new)
  const queue: StudyRecord[] = [...dueLearning];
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
    totalDueRaw: dueLearning.length + dueReviews.length,
    backlogOverflow,
    reviewedTodayCount: reviewedToday.size,
    newTodayCount,
    nextDueAt: earliestUpcomingLearningMs !== null ? new Date(earliestUpcomingLearningMs).toISOString() : null,
    learningDueCount: dueLearning.length,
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
  const writableRecords = records.filter(
    (r) => !r.quarantined && (!isWritable || isWritable(r.lexemeId))
  );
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

  const dueLearning: StudyRecord[] = [];
  const dueReviews: StudyRecord[] = [];
  const newCards: StudyRecord[] = [];
  let earliestUpcomingLearningMs: number | null = null;

  for (const r of writableRecords) {
    if (r.writingFsrsCard) {
      const card = reviveFsrsCard(r.writingFsrsCard);
      if (isIntraDayLearningCard(card)) {
        if (card.due.getTime() <= now.getTime()) {
          dueLearning.push(r);
        } else if (isSameLocalDay(card.due, now)) {
          const dueMs = card.due.getTime();
          if (earliestUpcomingLearningMs === null || dueMs < earliestUpcomingLearningMs) {
            earliestUpcomingLearningMs = dueMs;
          }
        }
        continue;
      }
      if (writtenToday.has(r.lexemeId)) continue;
      if (card.state === State.New) {
        newCards.push(r);
      } else if (card.due.getTime() <= now.getTime()) {
        dueReviews.push(r);
      }
      continue;
    }

    if (writtenToday.has(r.lexemeId)) continue;
    newCards.push(r);
  }

  dueLearning.sort((a, b) => getWritingCard(a, now).due.getTime() - getWritingCard(b, now).due.getTime());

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

  // Place ready same-day writing learning steps first, then interleave (3 reviews : 1 new)
  const queue: StudyRecord[] = [...dueLearning];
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
    totalDueRaw: dueLearning.length + dueReviews.length,
    backlogOverflow,
    reviewedTodayCount: writtenToday.size,
    newTodayCount,
    nextDueAt: earliestUpcomingLearningMs !== null ? new Date(earliestUpcomingLearningMs).toISOString() : null,
    learningDueCount: dueLearning.length,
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
  isWritable?: (lexemeId: string) => boolean,
  isPlayable?: (lexemeId: string) => boolean
): UnifiedQueueResult {
  const recognitionQueue = buildDailyQueue(records, config, now, isPlayable);
  const writingQueue = buildWritingQueue(
    records,
    config,
    now,
    isWritable
      ? (id) => (!isPlayable || isPlayable(id)) && isWritable(id)
      : isPlayable
  );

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

export type TrackRevisionFingerprint = string;

function fingerprintCard(card: unknown): string {
  if (!card || typeof card !== 'object') return 'none';
  const c = card as Record<string, unknown>;
  const datePart = (v: unknown): string => {
    if (v instanceof Date) return String(v.getTime());
    if (typeof v === 'string' || typeof v === 'number') {
      const t = new Date(v).getTime();
      return Number.isFinite(t) ? String(t) : String(v);
    }
    return '';
  };
  return [
    datePart(c.due),
    datePart(c.last_review),
    String(c.stability ?? ''),
    String(c.difficulty ?? ''),
    String(c.elapsed_days ?? ''),
    String(c.scheduled_days ?? ''),
    String(c.reps ?? ''),
    String(c.lapses ?? ''),
    String(c.state ?? ''),
    String(c.learning_steps ?? ''),
  ].join('~');
}

/**
 * Stable revision fingerprint for ONE FSRS track of a record.
 * Deliberately excludes the other track's fields and the record-wide `updatedAt`,
 * so a writing review and a recognition review on two devices never conflict.
 */
export function getTrackRevisionFingerprint(
  record: StudyRecord | null | undefined,
  track: ReviewTrack
): TrackRevisionFingerprint {
  if (!record) return `${track}|missing`;
  if (track === 'writing') {
    return [
      'writing',
      record.lexemeId,
      fingerprintCard(record.writingFsrsCard),
      String(record.writingLapses ?? 0),
      String(record.lastWrittenAt ?? ''),
    ].join('|');
  }
  return [
    'recognition',
    record.lexemeId,
    fingerprintCard(record.fsrsCard),
    String(record.skillStage ?? ''),
    String(record.lapses ?? 0),
    String(record.lastReviewedAt ?? ''),
    String(record.lastErrorType ?? ''),
  ].join('|');
}
