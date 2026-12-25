import {
  buildUnifiedQueue,
  isSameLocalDay,
  reviveFsrsCard,
  State,
  type QueueConfig,
  type ReviewTrack,
  type StudyRecord,
} from './fsrs.ts';

export type SessionMode = 'unified' | 'recognize' | 'writing';

export interface SessionPlanItem {
  key: string;
  lexemeId: string;
  track: ReviewTrack;
}

export interface RequeuedSessionItem {
  item: SessionPlanItem;
  dueAt: number;
}

export interface ReviewSessionState {
  mode: SessionMode;
  dayKey: string;
  items: SessionPlanItem[];
  completedKeys: string[];
  requeued: RequeuedSessionItem[];
  initialTotal: number;
  nextDueAt: number | null;
}

export interface SessionProgress {
  remaining: number;
  readyNow: number;
  waitingCount: number;
  completed: number;
  total: number;
  nextDueAt: number | null;
}

export function makeSessionItemKey(lexemeId: string, track: ReviewTrack): string {
  return `${lexemeId}::${track}`;
}

export function getLocalDayKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function minTimestamp(values: Array<number | null | undefined>): number | null {
  let min: number | null = null;
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      if (min === null || v < min) min = v;
    }
  }
  return min;
}

function parseIsoMs(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Materializes a fixed session plan from the current FSRS queues so that:
 * - Unified Review truly preserves its 2:1 recognition:writing interleaving as cards are graded
 * - A 12-item session counts down cleanly (12 -> 11 -> ... -> 0) instead of recomputing
 *   fresh items on every grade and inflating to 24 items
 */
export function createReviewSession(
  records: StudyRecord[],
  config: QueueConfig,
  mode: SessionMode,
  now: Date = new Date(),
  isWritable?: (lexemeId: string) => boolean,
  isPlayable?: (lexemeId: string) => boolean
): ReviewSessionState {
  const unified = buildUnifiedQueue(records, config, now, isWritable, isPlayable);

  let rawItems: SessionPlanItem[];
  let nextDueAt: number | null;

  if (mode === 'unified') {
    rawItems = unified.items.map((entry) => ({
      key: makeSessionItemKey(entry.record.lexemeId, entry.track),
      lexemeId: entry.record.lexemeId,
      track: entry.track,
    }));
    nextDueAt = minTimestamp([
      parseIsoMs(unified.recognitionQueue.nextDueAt),
      parseIsoMs(unified.writingQueue.nextDueAt),
    ]);
  } else if (mode === 'recognize') {
    rawItems = unified.recognitionQueue.queue.map((rec) => ({
      key: makeSessionItemKey(rec.lexemeId, 'recognition'),
      lexemeId: rec.lexemeId,
      track: 'recognition',
    }));
    nextDueAt = parseIsoMs(unified.recognitionQueue.nextDueAt);
  } else {
    rawItems = unified.writingQueue.queue.map((rec) => ({
      key: makeSessionItemKey(rec.lexemeId, 'writing'),
      lexemeId: rec.lexemeId,
      track: 'writing',
    }));
    nextDueAt = parseIsoMs(unified.writingQueue.nextDueAt);
  }

  return {
    mode,
    dayKey: getLocalDayKey(now),
    items: rawItems,
    completedKeys: [],
    requeued: [],
    initialTotal: rawItems.length,
    nextDueAt,
  };
}

/**
 * Promotes any same-day learning/relearning items whose `dueAt <= now` back into the
 * active queue, drops items whose records disappeared or were quarantined, and updates `nextDueAt`.
 */
export function syncSessionWithTime(
  session: ReviewSessionState,
  recordMap: ReadonlyMap<string, StudyRecord>,
  now: Date = new Date(),
  isPlayable?: (lexemeId: string) => boolean
): ReviewSessionState {
  const nowMs = now.getTime();
  const validItem = (item: SessionPlanItem): boolean => {
    const rec = recordMap.get(item.lexemeId);
    if (!rec || rec.quarantined) return false;
    if (isPlayable && !isPlayable(item.lexemeId)) return false;
    return true;
  };

  const promoted: SessionPlanItem[] = [];
  const stillWaiting: RequeuedSessionItem[] = [];
  const existingKeys = new Set<string>();

  for (const req of session.requeued) {
    if (!validItem(req.item)) continue;
    if (req.dueAt <= nowMs) {
      if (!existingKeys.has(req.item.key)) {
        existingKeys.add(req.item.key);
        promoted.push(req.item);
      }
    } else {
      stillWaiting.push(req);
    }
  }

  const remainingItems: SessionPlanItem[] = [];
  for (const item of session.items) {
    if (!validItem(item)) continue;
    if (existingKeys.has(item.key)) continue;
    existingKeys.add(item.key);
    remainingItems.push(item);
  }

  const nextItems = [...promoted, ...remainingItems];
  const nextDueAt = minTimestamp(stillWaiting.map((r) => r.dueAt));

  return {
    ...session,
    items: nextItems,
    requeued: stillWaiting,
    nextDueAt,
  };
}

/**
 * Advances a materialized session after grading one item.
 * If the resulting card stays in same-day Learning/Relearning (e.g. Again -> 1m step),
 * it is scheduled in `requeued` so it re-enters when `due <= now` without inflating `initialTotal`.
 */
export function advanceReviewSession(
  session: ReviewSessionState,
  gradedItem: SessionPlanItem,
  updatedRecord: StudyRecord,
  now: Date = new Date()
): ReviewSessionState {
  const nextItems = session.items.filter((i) => i.key !== gradedItem.key);
  const nextRequeued = session.requeued.filter((r) => r.item.key !== gradedItem.key);

  const trackCard =
    gradedItem.track === 'writing'
      ? updatedRecord.writingFsrsCard
        ? reviveFsrsCard(updatedRecord.writingFsrsCard)
        : null
      : reviveFsrsCard(updatedRecord.fsrsCard);

  const isSameDayLearning =
    trackCard !== null &&
    (trackCard.state === State.Learning || trackCard.state === State.Relearning) &&
    isSameLocalDay(trackCard.due, now);

  let nextCompleted = session.completedKeys;
  if (isSameDayLearning && trackCard) {
    const dueAt = trackCard.due.getTime();
    if (dueAt <= now.getTime()) {
      nextItems.push(gradedItem);
    } else {
      nextRequeued.push({ item: gradedItem, dueAt });
      nextRequeued.sort((a, b) => a.dueAt - b.dueAt);
    }
  } else if (!nextCompleted.includes(gradedItem.key)) {
    nextCompleted = [...nextCompleted, gradedItem.key];
  }

  const nextDueAt = minTimestamp(nextRequeued.map((r) => r.dueAt));

  return {
    ...session,
    items: nextItems,
    completedKeys: nextCompleted,
    requeued: nextRequeued,
    nextDueAt,
  };
}

export function getCurrentSessionItem(
  session: ReviewSessionState,
  recordMap: ReadonlyMap<string, StudyRecord>,
  now: Date = new Date(),
  isPlayable?: (lexemeId: string) => boolean
): { item: SessionPlanItem; record: StudyRecord } | null {
  const synced = syncSessionWithTime(session, recordMap, now, isPlayable);
  for (const item of synced.items) {
    const record = recordMap.get(item.lexemeId);
    if (record && !record.quarantined && (!isPlayable || isPlayable(item.lexemeId))) {
      return { item, record };
    }
  }
  return null;
}

export function getSessionProgress(session: ReviewSessionState): SessionProgress {
  const readyNow = session.items.length;
  const waitingCount = session.requeued.length;
  const remaining = readyNow + waitingCount;
  const completed = session.completedKeys.length;
  const total = Math.max(session.initialTotal, completed + remaining);
  return {
    remaining,
    readyNow,
    waitingCount,
    completed,
    total,
    nextDueAt: session.nextDueAt,
  };
}

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Generates 4 distinct tone-pattern choices that ALL match the exact syllable length
 * of the target word (e.g. 3-syllable words produce 3-syllable distractors, 4-syllable
 * chengyu produce 4-syllable distractors).
 */
export function buildEqualLengthToneChoices(
  tones: readonly number[],
  seedKey?: string
): string[] {
  if (tones.length === 0) return [];
  const expected = tones.join('-');
  const len = tones.length;
  const choices = new Set<string>([expected]);

  if (len === 1) {
    for (const t of [1, 2, 3, 4]) {
      choices.add(String(t));
    }
    return Array.from(choices).slice(0, 4).sort();
  }

  let state = deterministicHash(seedKey ?? expected) || 1;
  const nextInt = (max: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % max;
  };

  // First try single-syllable tone shifts (plausible minimal-pair distractors)
  for (let attempt = 0; attempt < 48 && choices.size < 4; attempt++) {
    const mutated = [...tones];
    const pos = attempt % len;
    const altTones = [1, 2, 3, 4].filter((t) => t !== mutated[pos]);
    mutated[pos] = altTones[nextInt(altTones.length)];
    // Occasionally perturb a second syllable for multi-syllable words so distractors vary naturally
    if (len >= 3 && attempt >= len && nextInt(2) === 0) {
      const pos2 = (pos + 1 + nextInt(len - 1)) % len;
      const alt2 = [1, 2, 3, 4].filter((t) => t !== mutated[pos2]);
      mutated[pos2] = alt2[nextInt(alt2.length)];
    }
    choices.add(mutated.join('-'));
  }

  // Deterministic fallback if somehow still under 4
  let fallbackCounter = 0;
  while (choices.size < 4 && fallbackCounter < 100) {
    const seq = Array.from({ length: len }, (_, idx) => ((fallbackCounter + idx) % 4) + 1);
    choices.add(seq.join('-'));
    fallbackCounter += 1;
  }

  return Array.from(choices).sort();
}

/**
 * Masks EVERY occurrence of `target` in `sentence` so repeated target words/characters
 * never leak in contextual cloze prompts.
 */
export function maskClozeOccurrences(sentence: string, target: string): string {
  if (!sentence) return '';
  if (!target) return sentence;
  if (sentence.includes(target)) {
    return sentence.split(target).join('____');
  }
  return `____ (${sentence})`;
}
