import {
  AlertCircle,
  ArrowLeftRight,
  Bookmark,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  Image,
  Keyboard,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Volume2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { SealStamp } from '../components/SealStamp.tsx';
import { InteractiveSentence } from '../components/study/InteractiveSentence.tsx';
import { RatingDock } from '../components/study/RatingDock.tsx';
import { StrokeQuizCanvas, type StrokeQuizSummary, type StrokeState } from '../components/StrokeQuizCanvas.tsx';
import { ToneColoredWord } from '../components/ToneText.tsx';
import {
  Button,
  DisclosureRow,
  EmptyState,
  Field,
  IconButton,
  InlineNotice,
  ProgressLine,
  SegmentedControl,
  StudyExpression,
  StudySurface,
  TextInput,
  type SegmentedOption,
} from '../components/ui/index.ts';
import { WordVisualCard } from '../components/WordVisualCard.tsx';
import { getBookNumberFromId, getBookVolumeMeta } from '../data/bookCatalog.ts';
import { LEXEME_MAP, resolveCharacterLexemeId, type LexemeEntry } from '../data/curriculum.ts';
import { playMandarinAudio, stopAllAudio } from '../lib/audio.ts';
import {
  commitReviewGrade,
  getTrackRevisionFingerprint,
  recordStrokePracticeResult,
  type AppSettings,
  type TrackRevisionFingerprint,
  type ZaojuEntry,
} from '../lib/db.ts';
import {
  buildUnifiedQueue,
  formatIntervalShort,
  isSameLocalDay,
  previewSchedules,
  previewWritingSchedules,
  Rating,
  type DailyQueueResult,
  type Grade,
  type ReviewTrack,
  type StudyRecord,
} from '../lib/fsrs.ts';
import { numberedToMarkedPinyin } from '../lib/pinyinTools.ts';
import { buildClozeChoices, buildPronunciationChoices, checkChineseOrPinyinInput, resolveAssistedReviewOutcome, sanitizePromptGloss, type ClozeChoiceSet } from '../lib/focusReview.ts';
import { readPenOnlyPreference, writePenOnlyPreference, WRITING_PREFS_EVENT } from '../lib/strokeCalibration.ts';
import {
  advanceReviewSession,
  buildEqualLengthToneChoices,
  createReviewSession,
  getCurrentSessionItem,
  getLocalDayKey,
  getReviewSessionLifecycle,
  getSessionProgress,
  maskClozeOccurrences,
  syncSessionWithTime,
  type ReviewSessionState,
  type SessionMode,
} from '../lib/reviewSession.ts';
import {
  buildGlobalReviewSummary,
  getActiveBookEnrollmentSummary,
  normalizeEnrollmentOutcome,
  type EnrollmentOutcome,
  type GlobalReviewSummary,
} from '../lib/reviewSummary.ts';
import { isReviewStrokeRecallActive } from '../lib/recallAutoplay.ts';
import { useRecallAutoplay } from '../lib/useRecallAutoplay.ts';
import { isShortcutBlocked } from '../lib/shortcutGuard.ts';
import { extractHanziChars } from '../lib/strokeGrading.ts';
import type { BookId } from '../types/curriculum.ts';

interface ReviewPageProps {
  queueInfo: DailyQueueResult;
  records: StudyRecord[];
  zaojuEntries?: ZaojuEntry[];
  settings: AppSettings;
  activeBookId?: BookId;
  reviewSummary?: GlobalReviewSummary;
  onOpenBookChooser?: () => void;
  onRefreshData: () => void;
  onEnrollLesson: (lessonId: string) => Promise<EnrollmentOutcome | number | void> | void;
  onEnrollUnit?: (
    unitNumber: number,
    bookId?: BookId
  ) => Promise<EnrollmentOutcome | number | void> | void;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onExitReview?: () => void;
  onFocusModeChange?: (focused: boolean) => void;
}

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

const isPlayableLexeme = (id: string) => LEXEME_MAP.has(id);

/** Lean review speech: neural MP3 with active-reading pinyin and complete-word playback. */
const lexemeSpeech = (entry: LexemeEntry) => ({
  text: entry.word,
  expectedPinyin: entry.pinyin,
  tones: entry.tones,
  lexemeId: entry.lexemeId,
  preferNeural: true,
  strictCompleteWord: true,
});

type OptimisticTrackEntry = {
  /** Fingerprint of the raw DB record this optimistic overlay applies on top of. */
  baseFingerprint: TrackRevisionFingerprint;
  record: StudyRecord;
};
type OptimisticOverlay = Record<string, Partial<Record<ReviewTrack, OptimisticTrackEntry>>>;

const SESSION_MODE_OPTIONS: readonly SegmentedOption<SessionMode>[] = [
  { id: 'unified', label: 'Mixed' },
  { id: 'recognize', label: 'Recognize' },
  { id: 'writing', label: 'Write' },
];

const PRODUCE_MODE_OPTIONS: readonly SegmentedOption<'pinyin' | 'stroke'>[] = [
  {
    id: 'pinyin',
    label: (
      <span className="inline-flex items-center gap-1.5">
        <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Pinyin</span>
      </span>
    ),
    ariaLabel: 'Pinyin production',
  },
  {
    id: 'stroke',
    label: (
      <span className="inline-flex items-center gap-1.5">
        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Stroke Recall</span>
      </span>
    ),
    ariaLabel: 'Stroke recall',
  },
];

function initialSessionModeForSetting(
  strokeDefault: AppSettings['reviewStrokeDefault']
): SessionMode {
  if (strokeDefault === 'off') return 'recognize';
  if (strokeDefault === 'recall') return 'writing';
  return 'unified';
}

function useXlViewport() {
  const [isXlViewport, setIsXlViewport] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(min-width: 1280px)');
    const onChange = () => setIsXlViewport(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return isXlViewport;
}

function stageEyebrowLabel(activeTrack: ReviewTrack, skillStage: StudyRecord['skillStage']): string {
  if (activeTrack === 'writing') return 'Writing recall';
  if (skillStage === 'listen-tone') return 'Tone discrimination';
  if (skillStage === 'cloze') return 'Contextual cloze';
  if (skillStage === 'produce') return 'Active production';
  return 'Recognition';
}

export function ReviewPage({
  queueInfo,
  records,
  zaojuEntries = [],
  settings,
  activeBookId = 'b5',
  reviewSummary,
  onOpenBookChooser,
  onRefreshData,
  onEnrollLesson,
  onEnrollUnit,
  onUpdateSettings,
  onFocusModeChange,
  onExitReview,
}: ReviewPageProps) {
  const [revealed, setRevealed] = useState(false);
  const [selectedToneChoice, setSelectedToneChoice] = useState<string | null>(null);
  const [selectedClozeChoice, setSelectedClozeChoice] = useState<string | null>(null);
  const [clozeChecked, setClozeChecked] = useState(false);
  const [produceInput, setProduceInput] = useState('');
  const [produceModeState, setProduceModeState] = useState<{
    cardKey: string | null;
    mode: 'pinyin' | 'stroke';
  }>(() => ({ cardKey: null, mode: settings.reviewStrokeDefault === 'recall' ? 'stroke' : 'pinyin' }));
  const [cardOccurrence, setCardOccurrence] = useState(0);
  const [produceCheck, setProduceCheck] = useState<ReturnType<typeof checkChineseOrPinyinInput> | null>(null);
  const [sessionMode, setSessionMode] = useState<SessionMode>(() =>
    initialSessionModeForSetting(settings.reviewStrokeDefault)
  );
  const [focusMode, setFocusMode] = useState(true);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [penOnly, setPenOnly] = useState(readPenOnlyPreference);
  const [pronunciationChoice, setPronunciationChoice] = useState<string | null>(null);
  const [hintSignal, setHintSignal] = useState(0);
  const [cardAssisted, setCardAssisted] = useState(false);
  const [writingCharIndex, setWritingCharIndex] = useState(0);
  const [paperStep, setPaperStep] = useState<'write' | 'compare' | null>(null);
  const [paperResult, setPaperResult] = useState<'good' | 'again' | null>(null);
  const [tracing, setTracing] = useState(false);
  const [traced, setTraced] = useState(false);
  const composingRef = useRef(false);
  const optionsButtonRef = useRef<HTMLButtonElement>(null);
  const optionsPanelRef = useRef<HTMLDivElement>(null);
  const focusHeadingRef = useRef<HTMLHeadingElement>(null);
  const [strokeSummary, setStrokeSummary] = useState<StrokeQuizSummary | null>(null);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [sideGuidedRevealed, setSideGuidedRevealed] = useState(false);
  const [scratchpadDone, setScratchpadDone] = useState<string | null>(null);
  const [replaySignal, setReplaySignal] = useState(0);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const [isGrading, setIsGrading] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [enrollBusyKey, setEnrollBusyKey] = useState<string | null>(null);
  const [enrollFeedback, setEnrollFeedback] = useState<{
    tone: 'success' | 'info' | 'danger';
    message: string;
  } | null>(null);
  const isXlViewport = useXlViewport();
  const cardStartRef = useRef<number>(Date.now());
  const gradingRef = useRef(false);
  const sessionGenerationRef = useRef(0);
  const pinnedKeyRef = useRef<string | null>(null);
  const answerRegionRef = useRef<HTMLDivElement | null>(null);
  const focusAnswerOnRevealRef = useRef(false);
  const [optimisticOverlay, setOptimisticOverlay] = useState<OptimisticOverlay>({});

  const isWritableLexeme = useCallback(
    (id: string) => extractHanziChars(LEXEME_MAP.get(id)?.word ?? '').length > 0,
    []
  );

  const queueConfig = useMemo(
    () => ({
      newPerDay: settings.newPerDay,
      maxReviewsPerDay: settings.maxReviewsPerDay,
      desiredRetention: settings.desiredRetention,
    }),
    [settings.newPerDay, settings.maxReviewsPerDay, settings.desiredRetention]
  );

  // Optimistic per-track overlay: immediately reflects a committed grade before the
  // async DB refresh lands, merges recognition/writing independently, and self-prunes
  // as soon as the raw DB snapshot advances past the base fingerprint it patched.
  const mergedRecords = useMemo(() => {
    if (Object.keys(optimisticOverlay).length === 0) return records;
    const rawIds = new Set(records.map((r) => r.lexemeId));
    const out: StudyRecord[] = [];
    for (const base of records) {
      const ov = optimisticOverlay[base.lexemeId];
      if (!ov) {
        out.push(base);
        continue;
      }
      let merged = base;
      for (const track of ['recognition', 'writing'] as const) {
        const entry = ov[track];
        if (!entry) continue;
        if (getTrackRevisionFingerprint(base, track) !== entry.baseFingerprint) continue;
        if (track === 'writing') {
          merged = {
            ...merged,
            writingFsrsCard: entry.record.writingFsrsCard,
            writingLapses: entry.record.writingLapses,
            lastWrittenAt: entry.record.lastWrittenAt,
          };
        } else {
          merged = {
            ...merged,
            fsrsCard: entry.record.fsrsCard,
            skillStage: entry.record.skillStage,
            lapses: entry.record.lapses,
            lastReviewedAt: entry.record.lastReviewedAt,
            lastErrorType: entry.record.lastErrorType,
            requestedReviewAt: entry.record.requestedReviewAt,
            tapCount: entry.record.tapCount,
          };
        }
      }
      out.push(merged);
    }
    for (const [id, ov] of Object.entries(optimisticOverlay)) {
      if (rawIds.has(id)) continue;
      let synthetic: StudyRecord | undefined;
      for (const track of ['recognition', 'writing'] as const) {
        const entry = ov[track];
        if (!entry) continue;
        if (getTrackRevisionFingerprint(undefined, track) !== entry.baseFingerprint) continue;
        synthetic = entry.record;
      }
      if (synthetic) out.push(synthetic);
    }
    return out;
  }, [records, optimisticOverlay]);

  useEffect(() => {
    setOptimisticOverlay((prev) => {
      const rawById = new Map(records.map((r) => [r.lexemeId, r]));
      let changed = false;
      const next: OptimisticOverlay = {};
      for (const [id, ov] of Object.entries(prev)) {
        const base = rawById.get(id);
        const kept: Partial<Record<ReviewTrack, OptimisticTrackEntry>> = {};
        for (const track of ['recognition', 'writing'] as const) {
          const entry = ov[track];
          if (!entry) continue;
          if (getTrackRevisionFingerprint(base, track) === entry.baseFingerprint) kept[track] = entry;
          else changed = true;
        }
        if (Object.keys(kept).length > 0) next[id] = kept;
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [records]);

  const recordMap = useMemo(() => new Map(mergedRecords.map((r) => [r.lexemeId, r])), [mergedRecords]);

  const [session, setSession] = useState<ReviewSessionState>(() =>
    createReviewSession(
      records,
      queueConfig,
      initialSessionModeForSetting(settings.reviewStrokeDefault),
      new Date(),
      isWritableLexeme,
      isPlayableLexeme
    )
  );

  const rebuildSession = useCallback(
    (mode: SessionMode, nowDate: Date = new Date()) => {
      sessionGenerationRef.current += 1;
      setSession(
        createReviewSession(
          mergedRecords,
          queueConfig,
          mode,
          nowDate,
          isWritableLexeme,
          isPlayableLexeme
        )
      );
    },
    [mergedRecords, queueConfig, isWritableLexeme]
  );

  // Sync materialized session on time ticks, midnight rollover, or fresh enrollments.
  // Only an `initial-empty` plan may auto-rebuild; a `finished` session stays finished
  // until the learner explicitly starts the next batch or the local day changes.
  useEffect(() => {
    const nowDate = new Date(clockNowMs);
    const todayKey = getLocalDayKey(nowDate);
    setSession((prev) => {
      if (prev.mode !== sessionMode || prev.dayKey !== todayKey) {
        return createReviewSession(
          mergedRecords,
          queueConfig,
          sessionMode,
          nowDate,
          isWritableLexeme,
          isPlayableLexeme
        );
      }
      const pinned = pinnedKeyRef.current;
      const lifecycle = getReviewSessionLifecycle(prev, recordMap, nowDate, isPlayableLexeme, pinned);
      const synced = syncSessionWithTime(prev, recordMap, nowDate, isPlayableLexeme, pinned);
      if (lifecycle === 'initial-empty' && synced.items.length === 0 && synced.requeued.length === 0) {
        const fresh = createReviewSession(
          mergedRecords,
          queueConfig,
          sessionMode,
          nowDate,
          isWritableLexeme,
          isPlayableLexeme
        );
        if (fresh.items.length > 0) return fresh;
      }
      return synced;
    });
  }, [clockNowMs, mergedRecords, recordMap, queueConfig, sessionMode, isWritableLexeme]);

  const effectiveSummary = useMemo<GlobalReviewSummary>(() => {
    if (reviewSummary) return reviewSummary;
    return buildGlobalReviewSummary({
      records,
      logs: [],
      config: queueConfig,
      now: new Date(clockNowMs),
      isPlayable: isPlayableLexeme,
      isWritable: isWritableLexeme,
    });
  }, [reviewSummary, records, queueConfig, clockNowMs, isWritableLexeme]);

  // Wake up automatically when a same-day Learning/Relearning card becomes due, on tab visibility, or midnight
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onVis = () => {
      if (document.visibilityState === 'visible') setClockNowMs(Date.now());
    };
    document.addEventListener('visibilitychange', onVis);

    const nowDate = new Date();
    const nextMidnight = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate() + 1,
      0,
      0,
      2
    ).getTime();
    const nextCandidates = [nextMidnight];
    if (session.nextDueAt !== null) nextCandidates.push(session.nextDueAt + 350);
    if (effectiveSummary.futureNextDueAt !== null) {
      nextCandidates.push(effectiveSummary.futureNextDueAt + 350);
    }
    const wakeAt = Math.min(...nextCandidates);
    const delay = Math.max(1000, Math.min(wakeAt - Date.now(), 6 * 60 * 60 * 1000));
    const timer = window.setTimeout(() => setClockNowMs(Date.now()), delay);

    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.clearTimeout(timer);
    };
  }, [session.nextDueAt, effectiveSummary.futureNextDueAt, clockNowMs]);

  // Live overview of both queues for mode-switch buttons when caught up
  const liveUnified = useMemo(
    () =>
      buildUnifiedQueue(
        records,
        queueConfig,
        new Date(clockNowMs),
        isWritableLexeme,
        isPlayableLexeme
      ),
    [records, queueConfig, clockNowMs, isWritableLexeme]
  );

  const activeBookMeta = getBookVolumeMeta(getBookNumberFromId(activeBookId));
  const bookEnrollment = useMemo(
    () => getActiveBookEnrollmentSummary(activeBookId, records),
    [activeBookId, records]
  );

  const handleEnrollLessonClick = useCallback(
    async (lessonId: string, label: string) => {
      if (enrollBusyKey !== null) return;
      setEnrollBusyKey(lessonId);
      setEnrollFeedback(null);
      try {
        const result = await onEnrollLesson(lessonId);
        const outcome = normalizeEnrollmentOutcome(
          result,
          `No enrollable cards are available for ${label} yet.`
        );
        if (outcome.status === 'error') {
          setEnrollFeedback({
            tone: 'danger',
            message: outcome.error || `Could not enroll ${label}. Please try again.`,
          });
        } else if (outcome.status === 'added') {
          setEnrollFeedback({
            tone: 'success',
            message: `Added ${formatCount(outcome.added)} ${outcome.added === 1 ? 'card' : 'cards'} from ${label} to your review queue.`,
          });
        } else if (outcome.status === 'unavailable') {
          setEnrollFeedback({
            tone: 'info',
            message: outcome.error || `No enrollable cards found in ${label}.`,
          });
        } else {
          setEnrollFeedback({
            tone: 'info',
            message: `${label} is already enrolled in your review queue.`,
          });
        }
      } catch (err) {
        setEnrollFeedback({
          tone: 'danger',
          message:
            err instanceof Error
              ? `Could not enroll ${label}: ${err.message}`
              : `Could not enroll ${label}. Please try again.`,
        });
      } finally {
        setEnrollBusyKey(null);
      }
    },
    [enrollBusyKey, onEnrollLesson]
  );

  const handleEnrollUnitClick = useCallback(
    async (unitNumber: number) => {
      if (!onEnrollUnit || enrollBusyKey !== null) return;
      const busyKey = `${activeBookId}-unit-${unitNumber}`;
      setEnrollBusyKey(busyKey);
      setEnrollFeedback(null);
      try {
        const result = await onEnrollUnit(unitNumber, activeBookId);
        const outcome = normalizeEnrollmentOutcome(
          result,
          `No enrollable cards are available for ${activeBookMeta.titleEn} Unit ${unitNumber}.`
        );
        if (outcome.status === 'error') {
          setEnrollFeedback({
            tone: 'danger',
            message:
              outcome.error ||
              `Could not enroll ${activeBookMeta.titleEn} Unit ${unitNumber}. Please try again.`,
          });
        } else if (outcome.status === 'added') {
          setEnrollFeedback({
            tone: 'success',
            message: `Added ${formatCount(outcome.added)} ${outcome.added === 1 ? 'card' : 'cards'} from ${activeBookMeta.titleEn} Unit ${unitNumber} to your review queue.`,
          });
        } else if (outcome.status === 'unavailable') {
          setEnrollFeedback({
            tone: 'info',
            message:
              outcome.error ||
              `No enrollable cards found in ${activeBookMeta.titleEn} Unit ${unitNumber}.`,
          });
        } else {
          setEnrollFeedback({
            tone: 'info',
            message: `${activeBookMeta.titleEn} Unit ${unitNumber} is already enrolled.`,
          });
        }
      } catch (err) {
        setEnrollFeedback({
          tone: 'danger',
          message:
            err instanceof Error
              ? `Could not enroll ${activeBookMeta.titleEn} Unit ${unitNumber}: ${err.message}`
              : `Could not enroll ${activeBookMeta.titleEn} Unit ${unitNumber}. Please try again.`,
        });
      } finally {
        setEnrollBusyKey(null);
      }
    },
    [activeBookId, activeBookMeta.titleEn, enrollBusyKey, onEnrollUnit]
  );

  const pinnedKey = pinnedKeyRef.current;
  const currentEntry = useMemo(
    () => getCurrentSessionItem(session, recordMap, new Date(clockNowMs), isPlayableLexeme, pinnedKey),
    [session, recordMap, clockNowMs, pinnedKey]
  );
  // Pin whatever is currently on screen so a due requeue can never preempt it on re-sync.
  pinnedKeyRef.current = currentEntry?.item.key ?? null;

  const progress = useMemo(() => getSessionProgress(session), [session]);
  const sessionLifecycle = useMemo(
    () => getReviewSessionLifecycle(session, recordMap, new Date(clockNowMs), isPlayableLexeme, pinnedKey),
    [session, recordMap, clockNowMs, pinnedKey]
  );

  const currentRecord = currentEntry?.record;
  const activeTrack: ReviewTrack = currentEntry?.item.track ?? 'recognition';
  const lexeme = currentRecord ? LEXEME_MAP.get(currentRecord.lexemeId) : undefined;
  const currentHasHanzi = lexeme ? extractHanziChars(lexeme.word).length > 0 : false;
  const defaultProduceMode: 'pinyin' | 'stroke' =
    settings.reviewStrokeDefault === 'recall' ? 'stroke' : 'pinyin';
  const currentCardIdentity = currentEntry
    ? JSON.stringify([currentEntry.item.key, currentEntry.item.expectedFingerprint])
    : null;
  const produceMode: 'pinyin' | 'stroke' =
    produceModeState.cardKey === currentCardIdentity ? produceModeState.mode : defaultProduceMode;
  const setProduceMode = useCallback(
    (mode: 'pinyin' | 'stroke') => {
      setProduceModeState({ cardKey: currentCardIdentity, mode });
    },
    [currentCardIdentity]
  );

  const isPronunciation = activeTrack === 'recognition' && currentRecord?.skillStage === 'recognize';
  const isTone = activeTrack === 'recognition' && currentRecord?.skillStage === 'listen-tone';
  const isCloze = activeTrack === 'recognition' && currentRecord?.skillStage === 'cloze';
  const isClozePreReveal = isCloze && !revealed;
  const clozeChoiceSet: ClozeChoiceSet | null = useMemo(
    () => (lexeme && isCloze ? buildClozeChoices(lexeme) : null),
    [lexeme, isCloze]
  );
  const isTyping = activeTrack === 'recognition' && currentRecord?.skillStage === 'produce' &&
    (produceMode === 'pinyin' || !currentHasHanzi);
  const isFocusWriting = activeTrack === 'writing' ||
    (activeTrack === 'recognition' && currentRecord?.skillStage === 'produce' && !isTyping);
  const exerciseMode = tracing
    ? 'trace'
    : paperStep
      ? `paper-${paperStep}`
      : revealed
        ? 'revealed'
        : isFocusWriting
          ? 'writing'
          : isTyping
            ? 'typing'
            : activeTrack;
  const pronunciation = useMemo(() => lexeme && isPronunciation
    ? buildPronunciationChoices(lexeme, undefined, activeTrack)
    : null, [lexeme, isPronunciation, activeTrack]);
  const reviewRecallAutoplayEnabled = !paperStep && isReviewStrokeRecallActive({
    hasCard: Boolean(currentRecord),
    hasLexeme: Boolean(lexeme),
    revealed,
    hasHanzi: currentHasHanzi,
    activeTrack,
    skillStage: currentRecord?.skillStage,
    produceMode,
  });

  const reviewRecallOccurrenceKey =
    reviewRecallAutoplayEnabled && currentRecord && lexeme
      ? `${currentRecord.lexemeId}::${activeTrack}::${cardOccurrence}::${currentRecord.skillStage}::${produceMode}`
      : null;

  const {
    notifyManualPlayback: notifyReviewManualPlayback,
    cancelPendingAutoplay: cancelReviewAutoplay,
  } = useRecallAutoplay({
    enabled: reviewRecallAutoplayEnabled,
    occurrenceKey: reviewRecallOccurrenceKey,
    ignoreRetryKeys: ['r'],
    play: (onBlocked) => {
      if (!lexeme) return;
      void playMandarinAudio({
        ...lexemeSpeech(lexeme),
        voice: settings.voiceGender,
        silentOnAutoplayBlock: true,
        onAutoplayBlocked: onBlocked,
      });
    },
  });

  const playManualReviewAudio = useCallback(() => {
    if (!lexeme) return;
    notifyReviewManualPlayback();
    void playMandarinAudio({ ...lexemeSpeech(lexeme), voice: settings.voiceGender });
  }, [lexeme, notifyReviewManualPlayback, settings.voiceGender]);

  const now = useMemo(
    () => new Date(clockNowMs),
    [currentRecord?.lexemeId, activeTrack, revealed, clockNowMs]
  );

  const pinnedZaoju = useMemo(() => {
    if (!lexeme) return undefined;
    return zaojuEntries.find(
      (entry) =>
        !entry.deletedAt &&
        entry.pinnedToFsrs &&
        (entry.lexemeId === lexeme.lexemeId || entry.targetWord === lexeme.word)
    );
  }, [lexeme, zaojuEntries]);

  useEffect(() => {
    onFocusModeChange?.(focusMode && Boolean(currentRecord && lexeme));
    return () => onFocusModeChange?.(false);
  }, [focusMode, currentRecord, lexeme, onFocusModeChange]);

  const closeOptions = useCallback(() => {
    setOptionsOpen(false);
    optionsButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!optionsOpen) return;
    optionsPanelRef.current?.focus();
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        closeOptions();
      }
    };
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node &&
          !optionsPanelRef.current?.contains(event.target) &&
          !optionsButtonRef.current?.contains(event.target)) closeOptions();
    };
    window.addEventListener('keydown', dismissOnEscape);
    window.addEventListener('pointerdown', dismissOutside);
    return () => {
      window.removeEventListener('keydown', dismissOnEscape);
      window.removeEventListener('pointerdown', dismissOutside);
    };
  }, [optionsOpen, closeOptions]);

  useEffect(() => {
    const sync = () => setPenOnly(readPenOnlyPreference());
    window.addEventListener(WRITING_PREFS_EVENT, sync);
    return () => window.removeEventListener(WRITING_PREFS_EVENT, sync);
  }, []);

  useEffect(() => {
    setCardAssisted(false);
  }, [currentCardIdentity, cardOccurrence]);

  const handleRecallStrokeState = useCallback((state: StrokeState) => {
    if (state.assisted) setCardAssisted(true);
    setWritingCharIndex(state.charIndex);
  }, []);

  const schedulePreview = useMemo(() => {
    if (!currentRecord) return null;
    return activeTrack === 'writing'
      ? previewWritingSchedules(currentRecord, now, settings.desiredRetention)
      : previewSchedules(currentRecord, now, settings.desiredRetention);
  }, [currentRecord, activeTrack, now, settings.desiredRetention]);

  const toneChoices = useMemo(() => {
    if (!lexeme) return [];
    return buildEqualLengthToneChoices(lexeme.tones, lexeme.lexemeId);
  }, [lexeme]);

  // Reset answers before painting a replacement occurrence after a refresh.
  useLayoutEffect(() => {
    setRevealed(false);
    setSelectedToneChoice(null);
    setSelectedClozeChoice(null);
    setClozeChecked(false);
    setProduceInput('');
    setPronunciationChoice(null);
    setHintSignal(0);
    setWritingCharIndex(0);
    setPaperStep(null);
    setPaperResult(null);
    setTracing(false);
    setTraced(false);
    setOptionsOpen(false);
    composingRef.current = false;
    setProduceCheck(null);
    setStrokeSummary(null);
    setScratchpadOpen(false);
    setSideGuidedRevealed(false);
    setScratchpadDone(null);
    setGradeError(null);
    setReplaySignal(0);
    focusAnswerOnRevealRef.current = false;
    setProduceModeState({
      cardKey: currentCardIdentity,
      mode: settings.reviewStrokeDefault === 'recall' ? 'stroke' : 'pinyin',
    });
    cardStartRef.current = Date.now();
    stopAllAudio();

    if (
      currentRecord &&
      lexeme &&
      activeTrack === 'recognition' &&
      currentRecord.skillStage === 'listen-tone'
    ) {
      playMandarinAudio({
        ...lexemeSpeech(lexeme),
        voice: settings.voiceGender,
        silentOnAutoplayBlock: true,
      });
    }
  }, [currentRecord?.lexemeId, currentCardIdentity, activeTrack, cardOccurrence, settings.reviewStrokeDefault]);

  // Move focus cleanly to revealed answer when learner triggers reveal
  useEffect(() => {
    if (!revealed || !focusAnswerOnRevealRef.current) return;
    focusAnswerOnRevealRef.current = false;
    const raf = window.requestAnimationFrame(() => {
      answerRegionRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [revealed]);

  const revealAnswer = useCallback(
    (playAudio = true, moveFocus = true) => {
      cancelReviewAutoplay();
      if (moveFocus) focusAnswerOnRevealRef.current = true;
      setRevealed(true);
      if (playAudio && lexeme) {
        playMandarinAudio({ ...lexemeSpeech(lexeme), voice: settings.voiceGender });
      }
    },
    [cancelReviewAutoplay, lexeme, settings.voiceGender]
  );

  const handleStrokeComplete = useCallback(
    (summary: StrokeQuizSummary) => {
      cancelReviewAutoplay();
      if (summary.assisted) setCardAssisted(true);
      setStrokeSummary(summary);
      focusAnswerOnRevealRef.current = true;
      setRevealed(true);
      if (lexeme) {
        playMandarinAudio({
          ...lexemeSpeech(lexeme),
          voice: settings.voiceGender,
          silentOnAutoplayBlock: true,
        });
      }
    },
    [cancelReviewAutoplay, lexeme, settings.voiceGender]
  );

  const handleScratchpadComplete = useCallback(
    async (summary: StrokeQuizSummary) => {
      if (!currentRecord) return;
      const gen = sessionGenerationRef.current;
      const lexemeId = currentRecord.lexemeId;
      try {
        const res = await recordStrokePracticeResult(
          lexemeId,
          summary.totalMistakes,
          summary.chars.length,
          summary.hintsUsed,
          settings.desiredRetention
        );
        if (summary.chars.length > 1) {
          const recordById = new Map(records.map((r) => [r.lexemeId, r]));
          const today = new Date();
          const updatedCharIds = new Set<string>();
          for (let i = 0; i < summary.chars.length; i += 1) {
            const chId = resolveCharacterLexemeId(summary.chars[i]);
            if (!chId || chId === lexemeId || updatedCharIds.has(chId)) continue;
            const charRec = recordById.get(chId);
            if (charRec && !isSameLocalDay(charRec.lastWrittenAt, today)) {
              updatedCharIds.add(chId);
              await recordStrokePracticeResult(
                chId,
                summary.charMistakes[i] ?? 0,
                1,
                summary.hintsUsed,
                settings.desiredRetention
              );
            }
          }
        }
        if (sessionGenerationRef.current === gen) {
          setScratchpadDone(`Writing FSRS updated · next write in ${res.nextInterval}`);
        }
        onRefreshData();
      } catch (err) {
        if (sessionGenerationRef.current === gen) {
          setGradeError(
            err instanceof Error
              ? `Could not save stroke practice: ${err.message}`
              : 'Could not save stroke practice. Please try again.'
          );
        }
      }
    },
    [currentRecord, records, settings.desiredRetention, onRefreshData]
  );

  const handleSessionMode = useCallback(
    (next: SessionMode) => {
      if (next === sessionMode) return;
      sessionGenerationRef.current += 1;
      cancelReviewAutoplay();
      setCardOccurrence((c) => c + 1);
      setSessionMode(next);
      setRevealed(false);
      setStrokeSummary(null);
      setScratchpadOpen(false);
      setSideGuidedRevealed(false);
      setScratchpadDone(null);
      setGradeError(null);
      setReplaySignal(0);
      stopAllAudio();
      rebuildSession(next, new Date());
    },
    [cancelReviewAutoplay, sessionMode, rebuildSession]
  );

  const handleGrade = useCallback(
    async (grade: Grade) => {
      const expectedFingerprint = currentEntry?.item.expectedFingerprint;
      if (!currentEntry || !expectedFingerprint || !currentRecord || !lexeme || gradingRef.current) return;
      cancelReviewAutoplay();
      gradingRef.current = true;
      setIsGrading(true);
      setGradeError(null);
      const gen = sessionGenerationRef.current;
      const gradedTrack: ReviewTrack = activeTrack;
      const gradedItem = currentEntry.item;
      const gradedRecord = currentRecord;
      const gradedLexemeId = currentRecord.lexemeId;
      try {
        const nowDate = new Date();
        const elapsedSec = Math.max(2, Math.round((nowDate.getTime() - cardStartRef.current) / 1000));
        const result = await commitReviewGrade({
          lexemeId: gradedLexemeId,
          track: gradedTrack,
          grade,
          expectedFingerprint,
          now: nowDate,
          desiredRetention: settings.desiredRetention,
          durationSec: elapsedSec,
          strand:
            gradedTrack === 'recognition' && gradedRecord.skillStage === 'listen-tone'
              ? 'fluency'
              : 'language',
        });
        if (sessionGenerationRef.current !== gen) {
          onRefreshData();
          return;
        }
        if (!result.ok || !result.updated) {
          // Another device (or tab) advanced this track while the card was open.
          // Drop the stale overlay for this track and reload the freshest record.
          setOptimisticOverlay((prev) => {
            const ov = prev[gradedLexemeId];
            if (!ov || !ov[gradedTrack]) return prev;
            const next = { ...prev };
            const tracks = { ...ov };
            delete tracks[gradedTrack];
            if (Object.keys(tracks).length > 0) next[gradedLexemeId] = tracks;
            else delete next[gradedLexemeId];
            return next;
          });
          setGradeError(
            'This card was already updated. Refreshing the review session…'
          );
          onRefreshData();
          return;
        }
        const updated = result.updated;
        const rawBase = records.find((r) => r.lexemeId === gradedLexemeId);
        const existingOverlay = optimisticOverlay[gradedLexemeId]?.[gradedTrack];
        const baseFingerprint =
          existingOverlay &&
          getTrackRevisionFingerprint(rawBase, gradedTrack) === existingOverlay.baseFingerprint
            ? existingOverlay.baseFingerprint
            : getTrackRevisionFingerprint(rawBase, gradedTrack);
        setOptimisticOverlay((prev) => ({
          ...prev,
          [gradedLexemeId]: {
            ...prev[gradedLexemeId],
            [gradedTrack]: { baseFingerprint, record: updated },
          },
        }));
        sessionGenerationRef.current += 1;
        setCardOccurrence((c) => c + 1);
        setSession((prev) => advanceReviewSession(prev, gradedItem, updated, grade, nowDate));
        setClockNowMs(nowDate.getTime());
        onRefreshData();
      } catch (err) {
        if (sessionGenerationRef.current === gen) {
          setGradeError(
            err instanceof Error
              ? `Could not save your rating: ${err.message}`
              : 'Could not save your rating. Your card is still here — please try again.'
          );
        }
      } finally {
        gradingRef.current = false;
        setIsGrading(false);
      }
    },
    [
      cancelReviewAutoplay,
      currentEntry,
      currentRecord,
      activeTrack,
      lexeme,
      settings.desiredRetention,
      onRefreshData,
      records,
      optimisticOverlay,
    ]
  );

  const strokeFeatureEnabled = settings.reviewStrokeDefault !== 'off';
  const showSideStrokePad =
    isXlViewport &&
    (activeTrack === 'writing' ||
      (activeTrack === 'recognition' &&
        currentHasHanzi &&
        (strokeFeatureEnabled ||
          (currentRecord?.skillStage === 'produce' && produceMode === 'stroke'))));

  const isInlineProduceStroke =
    activeTrack === 'recognition' &&
    currentRecord?.skillStage === 'produce' &&
    produceMode === 'stroke' &&
    !showSideStrokePad;

  // Keyboard shortcuts guarded with isShortcutBlocked: Space (flip), 1-4 (grade), R (audio), P (pinyin), W (write)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (composingRef.current || optionsOpen || tracing || paperStep || isShortcutBlocked(e)) return;

      if (e.code === 'Space') {
        if (currentRecord && !revealed) {
          e.preventDefault();
          if (focusMode && isFocusWriting) {
            cancelReviewAutoplay();
            setPaperStep('write');
          } else if (!focusMode || !isTyping) {
            if (isPronunciation) setPronunciationChoice(null);
            if (isCloze) {
              setSelectedClozeChoice(null);
              setClozeChecked(false);
            }
            revealAnswer(true, true);
          }
        }
      } else if (e.key.toLowerCase() === 'r') {
        // Pre-reveal audio would give away the cloze word, so only replay after reveal.
        if ((!isPronunciation && !isCloze) || revealed) playManualReviewAudio();
      } else if (e.key.toLowerCase() === 'p') {
        onUpdateSettings({
          pinyinMode: settings.pinyinMode === 'off' ? 'textbook' : 'off',
        });
      } else if (isCloze && !revealed && clozeChoiceSet && /^[1-4]$/.test(e.key)) {
        const option = clozeChoiceSet.options[Number(e.key) - 1];
        if (option) {
          e.preventDefault();
          setSelectedClozeChoice(option.lexemeId);
          setClozeChecked(false);
        }
      } else if (
        !focusMode && e.key.toLowerCase() === 'w' &&
        activeTrack === 'recognition' &&
        !isClozePreReveal &&
        currentHasHanzi &&
        strokeFeatureEnabled &&
        !isInlineProduceStroke
      ) {
        if (showSideStrokePad) {
          setSideGuidedRevealed((v) => !v);
        } else {
          setScratchpadOpen((v) => !v);
        }
      } else if (revealed && currentRecord && !gradingRef.current) {
        if (e.key === '1') void handleGrade(Rating.Again);
        else if (e.key === '2') void handleGrade(Rating.Hard);
        else if (e.key === '3') void handleGrade(Rating.Good);
        else if (e.key === '4') void handleGrade(Rating.Easy);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [
    optionsOpen,
    tracing,
    paperStep,
    focusMode,
    isFocusWriting,
    isPronunciation,
    isTone,
    isCloze,
    isClozePreReveal,
    clozeChoiceSet,
    isTyping,
    cancelReviewAutoplay,
    currentRecord,
    activeTrack,
    currentHasHanzi,
    strokeFeatureEnabled,
    isInlineProduceStroke,
    showSideStrokePad,
    lexeme,
    revealed,
    settings.pinyinMode,
    playManualReviewAudio,
    revealAnswer,
    handleGrade,
    onUpdateSettings,
  ]);

  const handleVerifyProducePinyin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lexeme || composingRef.current || revealed || !produceInput.trim()) return;
    const result = checkChineseOrPinyinInput(produceInput, lexeme);
    setProduceCheck(result);
    if (result.status !== 'pinyin-unconverted') revealAnswer(true, true);
  };

  const produceCompositionHandlers = {
    onCompositionStart: () => { composingRef.current = true; },
    onCompositionEnd: () => { composingRef.current = false; },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter' && (composingRef.current || event.nativeEvent.isComposing ||
          event.nativeEvent.keyCode === 229)) event.preventDefault();
    },
  };

  // Shared active-book enrollment block for empty & caught-up states
  const renderEnrollmentSection = (defaultOpen: boolean) => {
    const { unenrolledUnits } = bookEnrollment;
    const hasUnenrolled = unenrolledUnits.length > 0;

    if (!hasUnenrolled && !onOpenBookChooser) return null;

    return (
      <div className="pt-5 border-t border-[var(--divider)] text-left space-y-3">
        {enrollFeedback && (
          <InlineNotice
            tone={enrollFeedback.tone}
            role={enrollFeedback.tone === 'danger' ? 'alert' : 'status'}
            action={
              <Button variant="quiet" size="sm" onClick={() => setEnrollFeedback(null)}>
                Dismiss
              </Button>
            }
          >
            {enrollFeedback.message}
          </InlineNotice>
        )}

        {hasUnenrolled ? (
          <DisclosureRow
            title={`Enroll ${activeBookMeta.titleEn} Units & Lessons`}
            subtitle="Add new recognition and writing cards to your FSRS queue"
            defaultOpen={defaultOpen}
            className="border-b-0"
          >
            <div className="divide-y divide-[var(--divider)]">
              {unenrolledUnits.map((unit) => {
                const unitBusyKey = `${activeBookId}-unit-${unit.unitNumber}`;
                return (
                  <div key={unit.unitNumber} className="py-4 first:pt-2 last:pb-1 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--ink)]">
                          {activeBookId !== 'b5' && `Unit ${unit.unitNumber} · `}
                          <span lang={activeBookId === 'b5' ? 'en' : 'zh-Hans'} className="font-songti">
                            {unit.title}
                          </span>
                        </div>
                        <div className="text-xs text-[var(--ink-muted)] tabular-nums">
                          {formatCount(unit.enrolledCount)} / {formatCount(unit.totalCount)} enrolled
                        </div>
                      </div>
                      {onEnrollUnit && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={enrollBusyKey !== null}
                          leadingIcon={<Plus className="w-3.5 h-3.5" />}
                          onClick={() => void handleEnrollUnitClick(unit.unitNumber)}
                        >
                          {enrollBusyKey === unitBusyKey
                            ? 'Enrolling…'
                            : `Enroll Unit ${unit.unitNumber}`}
                        </Button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {unit.unenrolledLessons.map((lessonItem) => {
                        const l = lessonItem.context;
                        const label = `${activeBookMeta.titleEn} Lesson ${l.lessonNumber}`;
                        const busy = enrollBusyKey === l.canonicalLessonId;
                        return (
                          <button
                            key={l.canonicalLessonId}
                            type="button"
                            disabled={enrollBusyKey !== null}
                            onClick={() =>
                              void handleEnrollLessonClick(l.canonicalLessonId, label)
                            }
                            className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent-text)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                          >
                            <Plus
                              className="w-3.5 h-3.5 shrink-0 text-[var(--ink-muted)]"
                              aria-hidden="true"
                            />
                            <span>
                              {busy ? (
                                `Adding L${l.lessonNumber}…`
                              ) : (
                                <>
                                  L{l.lessonNumber}
                                  {l.titleZh ? (
                                    <>
                                      {' '}
                                      · <span lang="zh-Hans">{l.titleZh}</span>
                                    </>
                                  ) : (
                                    ` · ${l.titleEn}`
                                  )}
                                </>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </DisclosureRow>
        ) : (
          <p className="text-xs text-[var(--ink-muted)]">
            All cards in {activeBookMeta.titleEn} are already enrolled.
          </p>
        )}

        {onOpenBookChooser && (
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-xs text-[var(--ink-muted)]">
              Want to enroll lessons from another volume?
            </span>
            <button
              type="button"
              onClick={onOpenBookChooser}
              className="min-h-[44px] px-2.5 inline-flex items-center gap-1.5 rounded-[8px] text-xs font-medium text-[var(--accent-text)] hover:bg-[var(--surface-muted)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Switch book</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  if (!currentEntry || !currentRecord || !lexeme) {
    const waitingTimestamps = [progress.nextDueAt, effectiveSummary.futureNextDueAt].filter(
      (ts): ts is number => ts !== null && Number.isFinite(ts) && ts > clockNowMs
    );
    const earliestWaitMs =
      waitingTimestamps.length > 0 ? Math.min(...waitingTimestamps) : null;
    const isWaiting =
      (progress.waitingCount > 0 && progress.nextDueAt !== null) ||
      (effectiveSummary.isWaitingForNextStep && earliestWaitMs !== null);

    // 1. Same-day Learning/Relearning card waiting for its short step timer across either track
    if (isWaiting && earliestWaitMs !== null) {
      const waitLabel = formatIntervalShort(new Date(earliestWaitMs), new Date(clockNowMs));
      const waitingCount = Math.max(progress.waitingCount, 1);
      return (
        <div className="max-w-[600px] mx-auto pt-4">
          <StudySurface elevated padding="lg" className="text-center space-y-5">
            <div className="w-12 h-12 rounded-[14px] bg-[var(--amber-soft)] text-[var(--amber-text)] inline-flex items-center justify-center mx-auto">
              <Clock className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-semibold text-[var(--ink)]">
                {progress.waitingCount > 0
                  ? `${formatCount(waitingCount)} Learning ${waitingCount === 1 ? 'Card' : 'Cards'} Coming Back`
                  : 'Next Learning Step Scheduled'}
              </h1>
              <p className="text-sm text-[var(--ink-muted)] leading-relaxed max-w-md mx-auto">
                Your next short relearning step is scheduled in{' '}
                <strong className="text-[var(--ink)] font-mono tabular-nums">{waitLabel}</strong>.
                This study stage will resume automatically when it becomes due.
              </p>
              <div className="pt-1 flex justify-center">
                <StudyExpression
                  context="readiness-review"
                  scriptMode={settings.scriptMode}
                  compact
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 max-w-sm mx-auto py-3 border-y border-[var(--divider)]">
              <div className="space-y-0.5">
                <div className="text-lg font-semibold font-mono tabular-nums text-[var(--ink)]">
                  {formatCount(effectiveSummary.totalDueNow)}
                </div>
                <div className="text-xs text-[var(--ink-muted)]">Available now</div>
              </div>
              <div className="space-y-0.5">
                <div className="text-lg font-semibold font-mono tabular-nums text-[var(--ink)]">
                  {formatCount(effectiveSummary.newAvailableCount)}
                </div>
                <div className="text-xs text-[var(--ink-muted)]">New cards</div>
              </div>
              <div className="space-y-0.5">
                <div className="text-lg font-semibold font-mono tabular-nums text-[var(--amber-text)]">
                  {waitLabel}
                </div>
                <div className="text-xs text-[var(--ink-muted)]">Scheduled later</div>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-2.5 pt-1">
              {progress.waitingCount > 0 && (
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => {
                    setSession((prev) => ({
                      ...prev,
                      items: [...prev.requeued.map((r) => r.item), ...prev.items],
                      requeued: [],
                      nextDueAt: null,
                    }));
                  }}
                >
                  Review Learning Card Now
                </Button>
              )}
              {sessionLifecycle === 'finished' && (
                <Button
                  variant={progress.waitingCount > 0 ? 'secondary' : 'primary'}
                  size="md"
                  onClick={() => rebuildSession(sessionMode, new Date())}
                >
                  Start next batch
                </Button>
              )}
              <Button
                variant="secondary"
                size="md"
                onClick={() => setClockNowMs(Date.now())}
              >
                Check Due Timer
              </Button>
            </div>
          </StudySurface>
        </div>
      );
    }

    // 2. Zero enrolled records — calm first-run onboarding
    if (records.length === 0) {
      return (
        <div className="max-w-[640px] mx-auto pt-4">
          <StudySurface elevated padding="lg" className="space-y-4">
            <EmptyState
              chineseMark="始"
              title="Begin Your Review Deck"
              description={`Enroll a ${activeBookMeta.titleEn} lesson or unit below to schedule independent recognition and writing reviews with FSRS.`}
              className="py-4"
            />
            <div className="flex justify-center">
              <StudyExpression
                context="readiness-review"
                scriptMode={settings.scriptMode}
              />
            </div>
            {renderEnrollmentSection(true)}
          </StudySurface>
        </div>
      );
    }

    // 3. Track Exhausted / Session Complete / All Caught Up
    const hasRecognizeLeft =
      sessionMode !== 'recognize' && liveUnified.recognitionQueue.queue.length > 0;
    const hasWritingLeft =
      sessionMode !== 'writing' && liveUnified.writingQueue.queue.length > 0;
    const hasOtherTrackRemaining = hasRecognizeLeft || hasWritingLeft;
    const showCompleteSeal =
      !hasOtherTrackRemaining && effectiveSummary.canShowTodayCompleteSeal;
    const scheduledLaterLabel =
      effectiveSummary.futureNextDueAt !== null
        ? formatIntervalShort(
            new Date(effectiveSummary.futureNextDueAt),
            new Date(clockNowMs)
          )
        : '0';

    return (
      <div className="max-w-[640px] mx-auto pt-4">
        <StudySurface elevated padding="lg" className="text-center space-y-6">
          <div className="space-y-3">
            {showCompleteSeal && (
              <div className="flex justify-center">
                <SealStamp
                  label="今日完成"
                  size="md"
                  animate
                  scriptMode={settings.scriptMode}
                  ariaLabel="Today's reviews completed"
                />
              </div>
            )}
            <h1 className="text-2xl font-semibold text-[var(--ink)]">
              {hasOtherTrackRemaining
                ? sessionMode === 'recognize'
                  ? 'Recognition Queue Clear'
                  : sessionMode === 'writing'
                    ? 'Writing Queue Clear'
                    : 'Current Queue Clear'
                : showCompleteSeal
                  ? 'All Caught Up for Today'
                  : 'Nothing Due Right Now'}
            </h1>
            <p className="text-sm text-[var(--ink-muted)] leading-relaxed max-w-md mx-auto">
              {hasOtherTrackRemaining
                ? 'Cards are still waiting in your other track. Switch tracks below to finish today’s session.'
                : showCompleteSeal
                  ? 'FSRS spaced your recognition and writing intervals independently so today’s work stays light and durable.'
                  : 'Enroll a lesson below or return when your next spaced-repetition interval comes due.'}
            </p>
            <div className="flex justify-center pt-1">
              <StudyExpression
                context="readiness-review"
                scriptMode={settings.scriptMode}
                compact
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 max-w-sm mx-auto py-3 border-y border-[var(--divider)]">
            <div className="space-y-0.5">
              <div className="text-xl font-semibold font-mono tabular-nums text-[var(--ink)]">
                {formatCount(effectiveSummary.totalDueNow)}
              </div>
              <div className="text-xs text-[var(--ink-muted)]">Available now</div>
            </div>
            <div className="space-y-0.5">
              <div className="text-xl font-semibold font-mono tabular-nums text-[var(--ink)]">
                {formatCount(effectiveSummary.newAvailableCount)}
              </div>
              <div className="text-xs text-[var(--ink-muted)]">New cards</div>
            </div>
            <div className="space-y-0.5">
              <div className="text-xl font-semibold font-mono tabular-nums text-[var(--ink)]">
                {scheduledLaterLabel}
              </div>
              <div className="text-xs text-[var(--ink-muted)]">Scheduled later</div>
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-x-6 gap-y-1 text-xs text-[var(--ink-muted)] tabular-nums">
            <span>
              Recognition today:{' '}
              <strong className="text-[var(--ink)] font-semibold">
                {formatCount(queueInfo.reviewedTodayCount)}
              </strong>
            </span>
            <span>
              Writing today:{' '}
              <strong className="text-[var(--ink)] font-semibold">
                {formatCount(liveUnified.writingQueue.reviewedTodayCount)}
              </strong>
            </span>
          </div>

          {sessionLifecycle === 'finished' && (
            <div className="flex justify-center">
              <Button
                variant="primary"
                size="md"
                onClick={() => rebuildSession(sessionMode, new Date())}
              >
                Start next batch
              </Button>
            </div>
          )}

          {hasOtherTrackRemaining && (
            <div className="flex flex-wrap justify-center gap-2.5">
              {hasRecognizeLeft && (
                <Button
                  variant={hasWritingLeft ? 'secondary' : 'primary'}
                  size="md"
                  onClick={() => handleSessionMode('recognize')}
                >
                  Switch to Recognize ({formatCount(liveUnified.recognitionQueue.queue.length)} left)
                </Button>
              )}
              {hasWritingLeft && (
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => handleSessionMode('writing')}
                >
                  Switch to Write ({formatCount(liveUnified.writingQueue.queue.length)} left)
                </Button>
              )}
            </div>
          )}

          {renderEnrollmentSection(false)}
        </StudySurface>
      </div>
    );
  }

  const renderPronunciationChoices = () => pronunciation && (
    <div aria-label="Pronunciation choices" role="group" className="space-y-2">
      {pronunciation.options.map((choice) => {
        const selected = pronunciationChoice === choice;
        const correct = revealed && choice === pronunciation.correct;
        const incorrect = revealed && selected && !correct;
        return (
          <button key={choice} type="button" aria-pressed={selected} disabled={revealed}
            data-result={correct ? 'correct' : incorrect ? 'incorrect' : undefined}
            onClick={() => setPronunciationChoice(choice)}
            className="focus-pronunciation-choice min-h-[54px] w-full text-lg font-pinyin">
            <span lang="zh-Latn">{choice}</span>
            {correct ? <Check className="size-5" aria-label="Correct" />
              : incorrect ? <X className="size-5" aria-label="Incorrect" />
              : <span className="focus-choice-marker" aria-hidden="true">{selected ? '●' : '○'}</span>}
          </button>
        );
      })}
    </div>
  );

  const recognitionGloss = sanitizePromptGloss(lexeme.gloss, lexeme, 'recognize');
  const recallGloss = sanitizePromptGloss(lexeme.gloss, lexeme, 'recall');
  const clozeGloss = sanitizePromptGloss(lexeme.exampleEnglish || lexeme.gloss, lexeme, 'recall');
  const clozeCorrect =
    isCloze && clozeChoiceSet !== null && selectedClozeChoice === clozeChoiceSet.correctLexemeId;
  const isCorrect = isPronunciation
    ? pronunciationChoice === pronunciation?.correct
    : isTone
      ? selectedToneChoice === lexeme.tones.join('-')
      : isCloze
        ? clozeCorrect
        : produceCheck?.status === 'correct';
  const checked = isPronunciation ? pronunciationChoice !== null : isTone
    ? selectedToneChoice !== null : isCloze
      ? clozeChecked
      : produceCheck !== null && produceCheck.status !== 'pinyin-unconverted';
  const outcome = resolveAssistedReviewOutcome({
    assisted: cardAssisted,
    selfChecked: paperResult !== null,
    selfCheckOutcome: paperResult ?? undefined,
    baseSuggestedRating: strokeSummary?.suggestedRating ??
      (checked ? (isCorrect ? Rating.Good : Rating.Again) : undefined),
  });

  const handleClozeSelect = (lexemeId: string) => {
    if (revealed) return;
    setSelectedClozeChoice(lexemeId);
    setClozeChecked(false);
  };

  const handleClozeCheck = () => {
    if (!selectedClozeChoice || revealed) return;
    setClozeChecked(true);
    revealAnswer(true, true);
  };

  // Unassessed reveal: drop any pending selection so the learner grades themselves.
  const handleClozeShowAnswer = () => {
    setSelectedClozeChoice(null);
    setClozeChecked(false);
    revealAnswer(true, true);
  };

  const renderClozeExercise = () => {
    if (!clozeChoiceSet) return null;
    const { mode, prompt, options, sentence, answerPinyin, answerGloss, isSentenceCloze } = clozeChoiceSet;
    const promptBlock = isSentenceCloze ? (
      <div
        lang="zh-Hans"
        className="font-hanzi text-xl sm:text-2xl font-medium text-[var(--ink)] leading-[var(--leading-chinese)] max-w-lg mx-auto py-2"
      >
        {prompt}
      </div>
    ) : (
      <div className="space-y-1.5">
        <div className="text-xs font-medium text-[var(--ink-muted)] tracking-[0.02em]">
          Choose the word that matches the meaning
        </div>
        <div className="text-lg sm:text-xl font-semibold text-[var(--ink)] max-w-md mx-auto">{prompt}</div>
      </div>
    );
    if (mode === 'reveal-only' || options.length === 0) {
      return <div className="text-center space-y-2 py-2">{promptBlock}</div>;
    }
    return (
      <div className="space-y-4">
        <div className="text-center space-y-1.5">
          {promptBlock}
          {revealed && isSentenceCloze && clozeChoiceSet.translation && (
            <p className="text-sm text-[var(--ink-muted)] max-w-md mx-auto">{clozeChoiceSet.translation}</p>
          )}
        </div>
        <div role="group" aria-label="Cloze choices" className="space-y-2 max-w-md mx-auto">
          {options.map((option, index) => {
            const selected = selectedClozeChoice === option.lexemeId;
            const isAnswer = revealed && option.lexemeId === clozeChoiceSet.correctLexemeId;
            const isWrongChoice = revealed && clozeChecked && selected && !isAnswer;
            const toneClass = isAnswer
              ? 'border-[var(--jade)] bg-[var(--jade-soft)]'
              : isWrongChoice
                ? 'border-[var(--danger)] bg-[var(--danger-soft)]'
                : selected
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)]';
            return (
              <button
                key={option.lexemeId}
                type="button"
                aria-pressed={selected}
                disabled={revealed}
                data-result={isAnswer ? 'correct' : isWrongChoice ? 'incorrect' : undefined}
                onClick={() => handleClozeSelect(option.lexemeId)}
                className={`min-h-[58px] w-full rounded-[14px] border px-3.5 py-2.5 flex items-center gap-3 text-left cursor-pointer disabled:cursor-default transition-[background-color,border-color,color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[var(--focus-ring)] ${toneClass}`}
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] font-mono text-xs font-semibold text-[var(--ink-muted)]"
                >
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span lang="zh-Hans" className="block font-hanzi text-2xl font-semibold text-[var(--ink)]">
                    {option.word}
                  </span>
                  {revealed && (
                    <span className="block text-xs text-[var(--ink-muted)]">
                      <span lang="zh-Latn" className="font-pinyin">{option.pinyin}</span>
                      {' · '}
                      {option.gloss}
                    </span>
                  )}
                </span>
                {isAnswer ? (
                  <Check className="size-5 shrink-0 text-[var(--jade-text)]" aria-label="Correct" />
                ) : isWrongChoice ? (
                  <X className="size-5 shrink-0 text-[var(--danger-text)]" aria-label="Incorrect" />
                ) : null}
              </button>
            );
          })}
        </div>
        {revealed && (
          <div
            role="status"
            className="panel-reveal rounded-[14px] border border-[var(--divider)] bg-[var(--surface-muted)] p-3.5 max-w-md mx-auto text-center space-y-1.5"
          >
            {sentence && (
              <p lang="zh-Hans" className="font-hanzi text-lg text-[var(--ink)] leading-[var(--leading-chinese)]">
                {sentence}
              </p>
            )}
            <p className="text-sm text-[var(--ink)]">
              <span lang="zh-Hans" className="font-hanzi font-semibold">{clozeChoiceSet.answerWord}</span>
              {' · '}
              <span lang="zh-Latn" className="font-pinyin text-[var(--accent-text)]">{answerPinyin}</span>
              {' · '}
              {answerGloss}
            </p>
          </div>
        )}
      </div>
    );
  };

  if (focusMode) {
    const hanzi = extractHanziChars(lexeme.word);
    const wordAnswer = (
      <p className="text-center text-[var(--ink)]">
        <span lang="zh-Hans" className="font-hanzi text-2xl">{lexeme.word}</span>
        {' · '}<span lang="zh-Latn" className="font-pinyin">{lexeme.pinyin}</span>
        {' · '}{lexeme.gloss}
      </p>
    );
    const traceAvailable = isFocusWriting && currentHasHanzi && !traced &&
      (outcome.suggestedRating === 1 ||
        (activeTrack === 'writing' ? currentRecord.writingLapses ?? 0 : currentRecord.lapses) > 0);
    const finishTrace = () => {
      setTracing(false);
      setTraced(true);
      window.requestAnimationFrame(() => answerRegionRef.current?.focus({ preventScroll: true }));
    };
    let prompt = 'Recall the missing word';
    if (tracing) prompt = 'Trace each stroke in order';
    else if (isPronunciation) prompt = 'Select the correct pronunciation';
    else if (isTone) prompt = 'Listen and select the tones';
    else if (isCloze) {
      prompt = clozeChoiceSet?.isSentenceCloze
        ? 'Select the word that completes the sentence'
        : 'Select the word that matches the meaning';
    }
    else if (isFocusWriting) prompt = 'Write “' + recallGloss + '” from memory';
    else if (isTyping) prompt = 'Type “' + recallGloss + '” in Chinese';

    const promptAudio = (
      <IconButton label="Play audio prompt" variant="secondary" data-recall-replay="true" onClick={playManualReviewAudio}>
        <Volume2 className="size-4" aria-hidden="true" />
      </IconButton>
    );

    return (
      <div data-review-stage="true" className="focus-practice-shell min-h-[100dvh] mx-auto max-w-[672px]">
        <header className="relative z-30 grid grid-cols-[44px_1fr_44px] gap-3 items-center">
          <button
            type="button"
            aria-label="Exit review"
            className="focus-review-icon min-h-[44px] min-w-[44px]"
            onClick={() => onExitReview ? onExitReview() : setFocusMode(false)}
          >
            <X className="size-5" aria-hidden="true" />
          </button>
          <ProgressLine label="Daily review progress" value={progress.completed}
            max={Math.max(1, progress.total)} size="thin" colorVar="--accent-fill" />
          <button ref={optionsButtonRef} type="button" aria-label="Review options"
            aria-controls="review-focus-options" aria-expanded={optionsOpen}
            className="focus-review-icon min-h-[44px] min-w-[44px]"
            onClick={() => optionsOpen ? closeOptions() : setOptionsOpen(true)}>
            <MoreHorizontal className="size-5" aria-hidden="true" />
          </button>
          {optionsOpen && (
            <div id="review-focus-options" ref={optionsPanelRef} tabIndex={-1}
              role="group" aria-label="Review options"
              className="absolute top-full right-0 mt-2 w-[min(100%,320px)] rounded-[16px] border border-[var(--border-strong)] bg-[var(--surface-raised)] p-3 shadow-lg space-y-2">
              <SegmentedControl mode="pill" semantics="radiogroup" ariaLabel="Review track mode"
                options={SESSION_MODE_OPTIONS} value={sessionMode}
                onChange={(next) => { handleSessionMode(next); closeOptions(); }} />
              {currentHasHanzi && activeTrack === 'recognition' && currentRecord.skillStage === 'produce' && (
                <SegmentedControl mode="pill" semantics="radiogroup" ariaLabel="Production input mode"
                  options={PRODUCE_MODE_OPTIONS} value={produceMode}
                  onChange={(mode) => {
                    setProduceMode(mode);
                    setPaperStep(null);
                    setWritingCharIndex(0);
                  }} />
              )}
              <Button variant="quiet" fullWidth aria-pressed={settings.reviewShowVisuals}
                onClick={() => onUpdateSettings({ reviewShowVisuals: !settings.reviewShowVisuals })}>
                Visuals {settings.reviewShowVisuals ? 'on' : 'off'}
              </Button>
              <Button variant="quiet" fullWidth aria-pressed={penOnly}
                onClick={() => writePenOnlyPreference(!penOnly)}>
                Pencil Only {penOnly ? 'on' : 'off'}
              </Button>
              <Button variant="quiet" fullWidth onClick={() => {
                closeOptions();
                setFocusMode(false);
              }}>Exit full focus</Button>
            </div>
          )}
        </header>

        <section className="focus-practice-prompt text-center space-y-2">
          <div className="flex justify-center items-center gap-2">
            <h1 ref={focusHeadingRef} tabIndex={-1} className="font-semibold text-lg sm:text-2xl text-[var(--ink)]">
              {prompt}
            </h1>
            {!revealed && (isFocusWriting || isTyping) && promptAudio}
          </div>
          {isFocusWriting && !revealed && !paperStep && (
            <div className="flex flex-wrap justify-center gap-2" aria-label="Characters in this word">
              {hanzi.map((char, index) => (
                <span key={index}
                  aria-label={'Character ' + (index + 1) + (index < writingCharIndex ? ' completed' : ' pending')}
                  aria-current={index === writingCharIndex ? 'step' : undefined}
                  className={'font-hanzi min-w-7 text-xl border-b-2 ' +
                    (index === writingCharIndex ? 'border-[var(--accent-fill)]' : 'border-transparent')}>
                  {index < writingCharIndex ? char : '＿'}
                </span>
              ))}
            </div>
          )}
        </section>

        <div key={`${currentEntry.item.key}::${cardOccurrence}`} className="focus-practice-stage card-swap-enter space-y-3">
          {tracing ? (
            <StrokeQuizCanvas key={`${currentEntry.item.key}::${cardOccurrence}::${exerciseMode}::focus-trace`} word={lexeme.word} theme={settings.theme} mode="guided"
              focusLayout maxSize={460} onComplete={finishTrace} />
          ) : isFocusWriting && !revealed && !paperStep ? (
            <StrokeQuizCanvas key={`${currentEntry.item.key}::${cardOccurrence}::${exerciseMode}::focus-recall`} word={lexeme.word} theme={settings.theme} mode="recall"
              focusLayout maxSize={460} maskTargetChars externalHintSignal={hintSignal}
              onStrokeStateChange={handleRecallStrokeState} onComplete={handleStrokeComplete} />
          ) : paperStep && !revealed ? (
            <div className="space-y-3 text-center">
              {paperStep === 'compare' ? wordAnswer : (
                <p className="text-[var(--ink-secondary-text)]">Write on paper, then reveal</p>
              )}
            </div>
          ) : null}

          {isPronunciation && pronunciation && (
            <section aria-label="Pronunciation choices" className="space-y-2">
              <p lang="zh-Hans" className="focus-recognize-word text-center font-hanzi text-5xl">{lexeme.word}</p>
              {renderPronunciationChoices()}
            </section>
          )}

          {isTone && !revealed && (
            <div className="text-center space-y-3">
              <Button variant="secondary" onClick={playManualReviewAudio} leadingIcon={<Volume2 className="size-4" />}>
                Play audio
              </Button>
              <p className="text-sm text-[var(--ink-muted)]">{recognitionGloss}</p>
              <div className="flex flex-wrap justify-center gap-2">
                {toneChoices.map((choice) => (
                  <Button key={choice} variant="secondary" onClick={() => {
                    setSelectedToneChoice(choice);
                    revealAnswer(false, true);
                  }}>Tone {choice}</Button>
                ))}
              </div>
            </div>
          )}

          {isCloze && (
            <section aria-label="Cloze choices" className="space-y-2">
              {renderClozeExercise()}
            </section>
          )}

          {!isPronunciation && !isTone && !isCloze && !isFocusWriting && !isTyping && !revealed && (
            <div className="text-center space-y-2">
              <p lang="zh-Hans" className="font-hanzi text-2xl">
                {lexeme.exampleSentence ? maskClozeOccurrences(lexeme.exampleSentence, lexeme.word) : recallGloss}
              </p>
              {lexeme.exampleEnglish && <p className="text-sm text-[var(--ink-muted)]">{clozeGloss}</p>}
            </div>
          )}

          {isTyping && !revealed && (
            <form id="review-focus-produce" onSubmit={handleVerifyProducePinyin} className="space-y-2">
              <Field id="review-produce-pinyin" label="Chinese characters or Pinyin with tones">
                <TextInput id="review-produce-pinyin" type="text" inputMode="text" enterKeyHint="done"
                  lang="zh-CN" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  value={produceInput} onChange={(event) => {
                    setProduceInput(event.target.value);
                    setProduceCheck(null);
                  }}
                  {...produceCompositionHandlers}
                  className="min-h-[50px] text-lg"
                />
              </Field>
              {produceCheck && <p role="status" className="text-sm text-[var(--ink-secondary-text)]">{produceCheck.feedback}</p>}
            </form>
          )}
        </div>

        <footer className="focus-practice-actions space-y-2">
          {gradeError && <InlineNotice tone="danger" title="Rating not saved" role="alert">{gradeError}</InlineNotice>}
          {tracing ? (
            <Button variant="quiet" fullWidth onClick={finishTrace}>Skip tracing</Button>
          ) : revealed ? (
            <>
              <div ref={answerRegionRef} tabIndex={-1}
                className="panel-reveal rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-3 text-center space-y-2 focus:outline-none">
                {(outcome.assisted || paperResult || strokeSummary) ? (
                  <p className="font-semibold text-[var(--ink)]">{outcome.label}</p>
                ) : checked ? (
                  <p className="font-semibold text-[var(--ink)]">{isCorrect ? 'Correct' : 'Try this word again'}</p>
                ) : null}
                <div className="flex items-center justify-center gap-2">
                  {wordAnswer}
                  <IconButton label="Replay audio" variant="quiet" data-recall-replay="true" onClick={playManualReviewAudio}>
                    <Volume2 className="size-4" aria-hidden="true" />
                  </IconButton>
                </div>
                {traceAvailable && (
                  <Button variant="secondary" disabled={isGrading} onClick={() => {
                    stopAllAudio();
                    setTracing(true);
                    window.requestAnimationFrame(() => focusHeadingRef.current?.focus({ preventScroll: true }));
                  }}>Trace once</Button>
                )}
                {settings.reviewShowVisuals && (
                  <WordVisualCard word={lexeme.word} gloss={lexeme.gloss} pos={lexeme.vocabItem?.pos}
                    radical={lexeme.hanziItem?.radical} radicalName={lexeme.hanziItem?.radicalName}
                    className="mx-auto max-w-sm" />
                )}
                {(lexeme.exampleSentence || pinnedZaoju) && (
                  <details className="text-left text-sm">
                    <summary className="min-h-[44px] content-center cursor-pointer text-[var(--ink-secondary-text)]">Example sentences</summary>
                    {lexeme.exampleSentence && (
                      <InteractiveSentence sentence={lexeme.exampleSentence} targetWord={lexeme.word}
                        lessonId={lexeme.lessonId} scriptMode={settings.scriptMode} toneColors={settings.toneColors}
                        voiceGender={settings.voiceGender} records={records} onRefreshData={onRefreshData}
                        popoverMode="inline" showPinyin={Boolean(lexeme.examplePinyin)}
                        sentencePinyin={lexeme.examplePinyin} translation={lexeme.exampleEnglish} showAudioButton />
                    )}
                    {pinnedZaoju && <p className="mt-2">Your saved sentence · <span lang="zh-Hans">{pinnedZaoju.input}</span></p>}
                  </details>
                )}
              </div>
              {schedulePreview && <RatingDock schedulePreview={schedulePreview} now={now} isGrading={isGrading}
                suggestedRating={outcome.suggestedRating} maxWidthClass="max-w-[672px]" onGrade={(grade) => void handleGrade(grade)} />}
            </>
          ) : isFocusWriting ? (
            paperStep === 'write' ? (
              <Button fullWidth size="lg" variant="primary" className="min-h-[50px]" onClick={() => setPaperStep('compare')}>Reveal answer</Button>
            ) : paperStep === 'compare' ? (
              <div className="grid grid-cols-[1fr_2fr] gap-2">
                <Button variant="secondary" onClick={() => {
                  setPaperResult('again');
                  setPaperStep(null);
                  revealAnswer(true, true);
                }}>Again</Button>
                <Button variant="primary" onClick={() => {
                  setPaperResult('good');
                  setPaperStep(null);
                  revealAnswer(true, true);
                }}>Got it (self-checked)</Button>
              </div>
            ) : (
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="quiet" onClick={() => {
                  setCardAssisted(true);
                  setHintSignal((signal) => signal + 1);
                }}>Show hint</Button>
                <Button variant="quiet" onClick={() => {
                  cancelReviewAutoplay();
                  setPaperStep('write');
                }}>Self-check</Button>
              </div>
            )
          ) : isTyping ? (
            <Button type="submit" form="review-focus-produce" variant="primary" size="lg" fullWidth className="min-h-[50px]"
              disabled={!produceInput.trim()}>Check</Button>
          ) : isPronunciation ? (
            <>
              <Button variant="primary" size="lg" fullWidth className="min-h-[50px]" disabled={!pronunciationChoice}
                onClick={() => revealAnswer(true, true)}>Check</Button>
              <Button variant="quiet" fullWidth onClick={() => {
                setPronunciationChoice(null);
                revealAnswer(true, true);
              }}>Show answer</Button>
            </>
          ) : isCloze ? (
            <>
              <Button variant="primary" size="lg" fullWidth className="min-h-[50px]" disabled={!selectedClozeChoice}
                onClick={handleClozeCheck}>Check</Button>
              <Button variant="quiet" fullWidth onClick={handleClozeShowAnswer}>Show answer</Button>
            </>
          ) : (
            <Button variant="primary" size="lg" fullWidth className="min-h-[50px]" onClick={() => revealAnswer(true, true)}>Show answer</Button>
          )}
        </footer>
      </div>
    );
  }

  const hasHanzi = extractHanziChars(lexeme.word).length > 0;
  const visualCueProps = {
    word: lexeme.word,
    pos: lexeme.vocabItem?.pos,
    gloss: lexeme.gloss,
    radical: lexeme.hanziItem?.radical,
    radicalName: lexeme.hanziItem?.radicalName,
  };

  const sessionTotal = Math.max(1, progress.total);

  const sidePadIsRecall =
    activeTrack === 'writing' ||
    (activeTrack === 'recognition' &&
      currentRecord.skillStage === 'produce' &&
      produceMode === 'stroke');

  // Keep desktop guided stroke pad collapsed/masked on recognition fronts until revealed or explicitly opened.
  // Cloze prompts stay blocked pre-reveal so the pad can never spoil the missing word.
  const canShowGuidedSideCanvas =
    sidePadIsRecall || revealed || (!isPronunciation && !isClozePreReveal && sideGuidedRevealed);

  // Strictly guarantee at most ONE active StrokeQuizCanvas across all viewports & drawers
  const showInlineRecognitionDrawer =
    activeTrack === 'recognition' &&
    hasHanzi &&
    strokeFeatureEnabled &&
    !showSideStrokePad &&
    !isInlineProduceStroke;

  const eyebrow = stageEyebrowLabel(activeTrack, currentRecord.skillStage);
  const stageWidthClass = showSideStrokePad ? 'max-w-[672px] xl:max-w-[1080px]' : 'max-w-[672px]';

  return (
    <div
      data-review-stage="true"
      className={`${stageWidthClass} mx-auto space-y-5 sm:space-y-6 pb-8`}
    >
      {/* Calm Session Toolbar */}
      <header className="space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-[var(--type-section)] sm:text-2xl font-semibold text-[var(--ink)] tracking-[-0.015em]">
            Review
          </h1>
          <div className="flex items-center gap-1">
            <Button
              variant="quiet"
              size="sm"
              aria-pressed={settings.reviewShowVisuals}
              leadingIcon={<Image className="w-4 h-4" />}
              onClick={() =>
                onUpdateSettings({ reviewShowVisuals: !settings.reviewShowVisuals })
              }
              className={
                settings.reviewShowVisuals
                  ? 'text-[var(--accent-text)] bg-[var(--accent-soft)] hover:bg-[var(--surface-selected)]'
                  : 'text-[var(--ink-muted)]'
              }
            >
              Visuals
            </Button>
            <Button
              variant="quiet"
              size="sm"
              aria-pressed={focusMode}
              leadingIcon={
                focusMode ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )
              }
              onClick={() => setFocusMode((v) => !v)}
              className={
                focusMode
                  ? 'text-[var(--ink)] bg-[var(--surface-muted)]'
                  : 'text-[var(--ink-muted)]'
              }
            >
              Focus
            </Button>
          </div>
        </div>

        <SegmentedControl
          mode="underline"
          semantics="tabs"
          ariaLabel="Review track mode"
          options={SESSION_MODE_OPTIONS}
          value={sessionMode}
          onChange={handleSessionMode}
        />

        <ProgressLine
          label="Daily review progress"
          value={progress.completed}
          max={sessionTotal}
          size="normal"
          colorVar="--accent-fill"
        />

        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <span className="text-sm font-semibold font-mono tabular-nums text-[var(--ink)]">
              {formatCount(progress.remaining)} remaining
            </span>
            {progress.waitingCount > 0 && (
              <span className="text-xs font-medium text-[var(--amber-text)]">
                ({formatCount(progress.waitingCount)} relearning)
              </span>
            )}
            <span className="text-xs text-[var(--ink-muted)]" aria-hidden="true">
              ·
            </span>
            <span
              className={`text-xs font-medium ${
                activeTrack === 'writing'
                  ? 'text-[var(--accent-text)]'
                  : 'text-[var(--ink-muted)]'
              }`}
            >
              {eyebrow}
              {activeTrack === 'writing' && (
                <>
                  {' '}
                  <span lang="zh-Hans" className="font-hanzi">
                    书写
                  </span>
                </>
              )}
            </span>
          </div>

          <div className="hidden fine-pointer:flex items-center gap-2 font-mono text-xs text-[var(--ink-muted)]">
            <span>[Space] Reveal</span>
            <span aria-hidden="true">·</span>
            <span>[1–4] Rate</span>
            <span aria-hidden="true">·</span>
            <span>[R] Audio</span>
            <span aria-hidden="true">·</span>
            <span>[P] Pinyin</span>
            <span aria-hidden="true">·</span>
            <span>[W] Write</span>
          </div>
        </div>
      </header>

      {gradeError && (
        <InlineNotice tone="danger" title="Rating not saved" role="alert">
          {gradeError}
        </InlineNotice>
      )}

      {/* Retrieval Stage (single column up to xl; 7/5 split with sticky pad on xl) */}
      <div
        className={
          showSideStrokePad
            ? 'grid grid-cols-1 xl:grid-cols-12 gap-5 items-start'
            : undefined
        }
      >
        <StudySurface
          key={`${currentRecord.lexemeId}-${activeTrack}`}
          elevated
          padding="none"
          className={`p-5 sm:p-8 space-y-6 card-swap-enter ${
            showSideStrokePad ? 'xl:col-span-7 min-w-0' : ''
          }`}
        >
          {/* PROMPT SECTION BY SKILL STAGE */}
          {isPronunciation && (
            <div className="text-center space-y-4">
              <h2 className="text-lg font-semibold">Select the correct pronunciation</h2>
              <p lang="zh-Hans" className="font-hanzi text-5xl">{lexeme.word}</p>
              {renderPronunciationChoices()}
            </div>
          )}

          {activeTrack === 'recognition' && currentRecord.skillStage === 'listen-tone' && (
            <div className="text-center space-y-5 py-2">
              <div className="text-xs font-medium text-[var(--ink-muted)] tracking-[0.02em]">
                Tone discrimination · Listen and identify tones
              </div>
              <div className="flex justify-center">
                <Button
                  variant="primary"
                  size="lg"
                  leadingIcon={<Volume2 className="w-5 h-5" />}
                  onClick={() =>
                    playMandarinAudio({ ...lexemeSpeech(lexeme), voice: settings.voiceGender })
                  }
                >
                  Play Audio ({formatCount(lexeme.tones.length)}{' '}
                  {lexeme.tones.length === 1 ? 'syllable' : 'syllables'})
                </Button>
              </div>
              <div className="text-sm text-[var(--ink-secondary-text)]">
                Meaning hint: <span className="font-medium text-[var(--ink)]">{recognitionGloss}</span>
              </div>
              {settings.reviewShowVisuals && (
                <div className="flex justify-center">
                  <WordVisualCard {...visualCueProps} gloss={recognitionGloss} hideWordText className="w-full max-w-sm" />
                </div>
              )}
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {toneChoices.map((tc) => {
                  const expected = lexeme.tones.join('-');
                  const chosen = selectedToneChoice === tc;
                  const correct = tc === expected;
                  const answered = Boolean(selectedToneChoice);

                  return (
                    <button
                      key={tc}
                      type="button"
                      onClick={() => {
                        setSelectedToneChoice(tc);
                        revealAnswer(false, true);
                      }}
                      className={`min-h-[48px] px-4 py-2 rounded-[12px] border font-mono text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-[background-color,border-color,color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[var(--focus-ring)] ${
                        answered
                          ? correct
                            ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)]'
                            : chosen
                              ? 'bg-[var(--danger-soft)] border-[var(--danger)] text-[var(--danger-text)]'
                              : 'border-[var(--divider)] text-[var(--ink-muted)]'
                          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent-text)]'
                      }`}
                    >
                      {answered && correct && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                      {answered && chosen && !correct && (
                        <X className="w-4 h-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>Tone {tc}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {isCloze && (
            <section aria-label="Cloze choices" className="space-y-4 py-2 sm:py-4">
              <div className="text-center text-xs font-medium text-[var(--ink-muted)] tracking-[0.02em]">
                {clozeChoiceSet?.isSentenceCloze
                  ? 'Contextual cloze · Choose the missing word'
                  : 'Meaning match · Choose the word'}
              </div>
              {renderClozeExercise()}
              {settings.reviewShowVisuals && clozeChoiceSet?.isSentenceCloze && (
                <div className="flex justify-center pt-1">
                  <WordVisualCard {...visualCueProps} gloss={recallGloss} hideWordText hideEnglishLabel={!revealed} className="w-full max-w-sm" />
                </div>
              )}
            </section>
          )}

          {activeTrack === 'recognition' && currentRecord.skillStage === 'produce' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-medium text-[var(--ink-muted)] tracking-[0.02em]">
                  Active production
                </div>
                {hasHanzi && (
                  <SegmentedControl
                    mode="pill"
                    semantics="radiogroup"
                    ariaLabel="Production input mode"
                    options={PRODUCE_MODE_OPTIONS}
                    value={produceMode}
                    onChange={setProduceMode}
                  />
                )}
              </div>

              <div className="text-center space-y-3 py-1">
                <div className="text-2xl font-semibold text-[var(--ink)]">{recallGloss}</div>
                <div className="flex justify-center">
                  <Button
                    variant="secondary"
                    size="sm"
                    data-recall-replay="true"
                    leadingIcon={<Volume2 className="w-4 h-4" />}
                    onClick={playManualReviewAudio}
                  >
                    Audio Prompt
                  </Button>
                </div>
              </div>

              {settings.reviewShowVisuals && (
                <div className="flex justify-center">
                  <WordVisualCard {...visualCueProps} gloss={recallGloss} hideWordText className="w-full max-w-sm" />
                </div>
              )}

              {isTyping ? (
                <form onSubmit={handleVerifyProducePinyin} className="space-y-3 max-w-md mx-auto">
                  <Field
                    id="review-produce-pinyin"
                    label={
                      <span className="flex items-baseline justify-between gap-2">
                        <span>Type Pinyin + tone digits (1–4)</span>
                        <span
                          lang="zh-Latn"
                          className="font-pinyin text-sm font-medium text-[var(--accent-text)]"
                        >
                          {numberedToMarkedPinyin(produceInput) || '—'}
                        </span>
                      </span>
                    }
                  >
                    <div className="flex gap-2">
                      <TextInput
                        id="review-produce-pinyin"
                        type="text"
                        inputMode="text"
                        enterKeyHint="done"
                        lang="zh-CN"
                        {...produceCompositionHandlers}
                        spellCheck={false}
                        autoComplete="off"
                        value={produceInput}
                        onChange={(e) => setProduceInput(e.target.value)}
                        placeholder="e.g. chao1shi4"
                        autoCapitalize="none"
                        autoCorrect="off"
                        className="flex-1 font-mono"
                      />
                      <Button type="submit" variant="primary" size="sm">
                        Check
                      </Button>
                    </div>
                  </Field>
                  {produceCheck && (
                    <p
                      role="status"
                      className={`inline-flex items-start gap-1.5 text-sm font-medium ${
                        produceCheck.status === 'correct'
                          ? 'text-[var(--jade-text)]'
                          : 'text-[var(--danger-text)]'
                      }`}
                    >
                      {produceCheck.status === 'correct' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      <span>{produceCheck.feedback}</span>
                    </p>
                  )}
                </form>
              ) : showSideStrokePad ? (
                <p className="text-center text-sm text-[var(--ink-muted)] py-2">
                  Write the word on the stroke pad →
                </p>
              ) : (
                <div className="flex flex-col items-center space-y-2.5">
                  <StrokeQuizCanvas
                    key={`${currentEntry.item.key}::${cardOccurrence}::${exerciseMode}::inline-recall`}
                    word={lexeme.word}
                    theme={settings.theme}
                    mode="recall"
                    maskTargetChars
                    size={200}
                    onStrokeStateChange={handleRecallStrokeState}
                    onComplete={handleStrokeComplete}
                  />
                  {strokeSummary && (
                    <p className="text-xs text-[var(--jade-text)] font-medium inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {strokeSummary.totalMistakes === 0
                          ? 'Clean stroke recall with no mistakes.'
                          : `Completed with ${strokeSummary.totalMistakes} stroke ${
                              strokeSummary.totalMistakes === 1 ? 'mistake' : 'mistakes'
                            }.`}
                      </span>
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTrack === 'writing' && (
            <div className="space-y-5">
              <div className="text-center space-y-3 py-1">
                <div className="text-xs font-medium text-[var(--accent-text)] tracking-[0.02em]">
                  Writing recall · <span lang="zh-Hans">书写</span>
                </div>
                <div className="text-2xl font-semibold text-[var(--ink)]">{recallGloss}</div>
                <div className="flex justify-center">
                  <Button
                    variant="secondary"
                    size="sm"
                    data-recall-replay="true"
                    leadingIcon={<Volume2 className="w-4 h-4" />}
                    onClick={playManualReviewAudio}
                  >
                    Audio Prompt
                  </Button>
                </div>
              </div>
              {settings.reviewShowVisuals && (
                <div className="flex justify-center">
                  <WordVisualCard {...visualCueProps} gloss={recallGloss} hideWordText className="w-full max-w-sm" />
                </div>
              )}
              {showSideStrokePad ? (
                <p className="text-center text-sm text-[var(--ink-muted)] py-2">
                  Write the characters on the stroke pad →
                </p>
              ) : (
                <StrokeQuizCanvas
                  key={`${currentEntry.item.key}::${cardOccurrence}::${exerciseMode}::writing-recall`}
                  word={lexeme.word}
                  theme={settings.theme}
                  mode="recall"
                  maskTargetChars
                  size={224}
                  replaySignal={replaySignal}
                  onStrokeStateChange={handleRecallStrokeState}
                  onComplete={handleStrokeComplete}
                />
              )}
            </div>
          )}

          {/* Pre-reveal inline Write Characters drawer (below xl, recognition track only, single-canvas safe) */}
          {!revealed && !isPronunciation && !isCloze && showInlineRecognitionDrawer && (
            <div className="space-y-3">
              <div className="flex justify-center">
                <Button
                  variant="quiet"
                  size="sm"
                  aria-expanded={scratchpadOpen}
                  leadingIcon={<Pencil className="w-4 h-4" />}
                  onClick={() => setScratchpadOpen((v) => !v)}
                  className={
                    scratchpadOpen
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] hover:bg-[var(--surface-selected)]'
                      : 'text-[var(--ink-muted)]'
                  }
                >
                  {scratchpadOpen ? (
                    'Hide Write Drawer'
                  ) : (
                    <>
                      <span className="hidden fine-pointer:inline font-mono text-xs mr-1">
                        [W]
                      </span>
                      Write Characters
                    </>
                  )}
                </Button>
              </div>
              {scratchpadOpen && (
                <div className="rounded-[14px] border border-[var(--divider)] bg-[var(--bg)] p-4 space-y-3 panel-reveal">
                  <p className="text-xs text-[var(--ink-muted)] text-center leading-relaxed">
                    Guided multi-character stroke pad — completing updates your independent Writing
                    FSRS track.
                  </p>
                  <StrokeQuizCanvas
                    key={`${currentEntry.item.key}::${cardOccurrence}::${exerciseMode}::pre-pad`}
                    word={lexeme.word}
                    theme={settings.theme}
                    mode="guided"
                    maskTargetChars={currentRecord.skillStage !== 'recognize'}
                    size={184}
                    onComplete={(summary) => {
                      void handleScratchpadComplete(summary);
                    }}
                  />
                  {scratchpadDone && (
                    <p
                      role="status"
                      className="text-xs text-[var(--jade-text)] text-center font-medium"
                    >
                      {scratchpadDone}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* REVEAL ACTION OR REVEALED ANSWER */}
          {!revealed ? (
            <div className="pt-2 flex flex-col items-center gap-2">
              {isPronunciation && (
                <Button fullWidth size="lg" variant="primary" disabled={!pronunciationChoice}
                  onClick={() => revealAnswer(true, true)}>Check</Button>
              )}
              {isCloze && clozeChoiceSet && clozeChoiceSet.options.length > 0 && (
                <Button fullWidth size="lg" variant="primary" disabled={!selectedClozeChoice}
                  onClick={handleClozeCheck}>Check</Button>
              )}
              <Button
                variant={isPronunciation || isCloze ? "quiet" : "primary"}
                size="lg"
                leadingIcon={<Eye className="w-4 h-4" />}
                onClick={() => {
                  if (isPronunciation) {
                    setPronunciationChoice(null);
                    revealAnswer(true, true);
                  } else if (isCloze) {
                    handleClozeShowAnswer();
                  } else {
                    revealAnswer(true, true);
                  }
                }}
                className="min-w-[200px]"
              >
                Show Answer
              </Button>
              <span className="hidden fine-pointer:inline text-xs font-mono text-[var(--ink-muted)]">
                [Space]
              </span>
            </div>
          ) : (
            <div
              ref={answerRegionRef}
              tabIndex={-1}
              className="pt-6 border-t border-[var(--divider)] space-y-5 panel-reveal focus:outline-none"
            >
              <div className="text-center space-y-2.5">
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
                  <span lang="zh-Hans" className="font-hanzi text-4xl sm:text-5xl font-semibold">
                    <ToneColoredWord
                      text={lexeme.word}
                      tones={lexeme.tones}
                      enabled={settings.toneColors}
                    />
                  </span>
                  <IconButton
                    label="Replay audio"
                    variant="secondary"
                    data-recall-replay="true"
                    onClick={playManualReviewAudio}
                  >
                    <Volume2 className="w-4 h-4" />
                  </IconButton>
                </div>

                <div
                  lang="zh-Latn"
                  className="font-pinyin text-lg font-medium text-[var(--accent-text)]"
                >
                  {lexeme.pinyin}
                </div>

                <div className="text-lg font-medium text-[var(--ink)]">{lexeme.gloss}</div>
              </div>

              {settings.reviewShowVisuals &&
                activeTrack === 'recognition' &&
                currentRecord.skillStage === 'recognize' && (
                  <div className="flex justify-center">
                    <WordVisualCard {...visualCueProps} className="w-full max-w-sm" />
                  </div>
                )}

              {lexeme.hanziItem?.etymologyNote && (
                <p className="text-sm text-[var(--ink-muted)] leading-relaxed text-center max-w-md mx-auto">
                  {lexeme.hanziItem.etymologyNote}
                </p>
              )}

              {lexeme.exampleSentence && (
                <div className="rounded-[14px] border border-[var(--divider)] bg-[var(--surface-muted)] p-4 max-w-md mx-auto text-left">
                  <InteractiveSentence
                    sentence={lexeme.exampleSentence}
                    targetWord={lexeme.word}
                    lessonId={lexeme.lessonId}
                    scriptMode={settings.scriptMode}
                    toneColors={settings.toneColors}
                    voiceGender={settings.voiceGender}
                    records={records}
                    onRefreshData={onRefreshData}
                    popoverMode="inline"
                    showPinyin={Boolean(lexeme.examplePinyin)}
                    sentencePinyin={lexeme.examplePinyin}
                    translation={lexeme.exampleEnglish}
                    showAudioButton
                  />
                </div>
              )}

              {pinnedZaoju && (
                <div className="border-l-[3px] border-[var(--amber-fill)] bg-[var(--amber-soft)] rounded-r-[12px] p-3.5 max-w-md mx-auto flex items-start justify-between gap-2.5 text-left">
                  <div className="min-w-0 space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--amber-text)]">
                      <Bookmark className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Your saved sentence · 造句</span>
                    </div>
                    <div
                      lang="zh-Hans"
                      className="font-hanzi text-sm sm:text-[0.9375rem] font-medium text-[var(--ink)] leading-[var(--leading-chinese)]"
                    >
                      {pinnedZaoju.input}
                    </div>
                    {pinnedZaoju.aiFeedback?.corrected && (
                      <div lang="zh-Hans" className="text-xs text-[var(--jade-text)] font-medium">
                        ⇒ {pinnedZaoju.aiFeedback.corrected}
                      </div>
                    )}
                  </div>
                  <IconButton
                    label="Play pinned 造句 audio"
                    variant="quiet"
                    onClick={() =>
                      playMandarinAudio({
                        text: pinnedZaoju.input,
                        voice: settings.voiceGender,
                        preferNeural: true,
                        strictCompleteWord: true,
                      })
                    }
                  >
                    <Volume2 className="w-4 h-4" />
                  </IconButton>
                </div>
              )}

              {(outcome.assisted || paperResult) && (
                <p className="text-center text-sm font-semibold text-[var(--ink)]">{outcome.label}</p>
              )}

              {strokeSummary && (
                <p className="text-center text-xs sm:text-[0.8125rem] font-medium text-[var(--jade-text)] flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {strokeSummary.clean
                      ? 'Clean stroke recall: no hints, within the mistake budget.'
                      : `Stroke recall recorded ${strokeSummary.totalMistakes} ${
                          strokeSummary.totalMistakes === 1 ? 'mistake' : 'mistakes'
                        } and ${strokeSummary.hintsUsed} ${
                          strokeSummary.hintsUsed === 1 ? 'hint' : 'hints'
                        }.`}
                  </span>
                </p>
              )}

              {/* Lapse-to-Lab loop on writing track: instant guided stroke replay before grading */}
              {activeTrack === 'writing' &&
                (!strokeSummary ||
                  strokeSummary.suggestedRating === 1 ||
                  strokeSummary.totalMistakes > 0) && (
                  <div className="flex justify-center">
                    <Button
                      variant="secondary"
                      size="sm"
                      leadingIcon={<Play className="w-3.5 h-3.5" />}
                      onClick={() => setReplaySignal((n) => n + 1)}
                      className="border-[var(--accent)] text-[var(--accent-text)] bg-[var(--accent-soft)] hover:bg-[var(--surface-selected)]"
                    >
                      Guided Stroke Replay (10s)
                    </Button>
                  </div>
                )}

              {/* Post-reveal inline Write Characters reinforcement drawer (below xl) */}
              {showInlineRecognitionDrawer && (
                <div className="space-y-3 pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    fullWidth
                    aria-expanded={scratchpadOpen}
                    leadingIcon={<Pencil className="w-4 h-4" />}
                    onClick={() => setScratchpadOpen((v) => !v)}
                    className={
                      scratchpadOpen
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : currentRecord.lapses > 0
                          ? 'border-[var(--amber)] text-[var(--amber-text)] bg-[var(--amber-soft)] hover:bg-[var(--surface-muted)]'
                          : ''
                    }
                  >
                    {scratchpadOpen ? (
                      'Hide Write Characters Drawer'
                    ) : currentRecord.lapses > 0 ? (
                      <>
                        <span className="hidden fine-pointer:inline font-mono text-xs mr-1">
                          [W]
                        </span>
                        Write Characters — Reinforce Lapsed Item
                      </>
                    ) : (
                      <>
                        <span className="hidden fine-pointer:inline font-mono text-xs mr-1">
                          [W]
                        </span>
                        Write Characters
                      </>
                    )}
                  </Button>
                  {scratchpadOpen && (
                    <div className="rounded-[14px] border border-[var(--divider)] bg-[var(--bg)] p-4 space-y-3 panel-reveal">
                      <p className="text-xs text-[var(--ink-muted)] text-center leading-relaxed">
                        Guided multi-character stroke pad — completing updates your independent
                        Writing FSRS track.
                      </p>
                      <StrokeQuizCanvas
                        key={`${currentEntry.item.key}::${cardOccurrence}::${exerciseMode}::post-pad`}
                        word={lexeme.word}
                        theme={settings.theme}
                        mode="guided"
                        size={184}
                        onComplete={(summary) => {
                          void handleScratchpadComplete(summary);
                        }}
                      />
                      {scratchpadDone && (
                        <p
                          role="status"
                          className="text-xs text-[var(--jade-text)] text-center font-medium"
                        >
                          {scratchpadDone}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </StudySurface>

        {/* Desktop sticky Stroke Pad (xl only) — single canvas host, masked on recognition fronts */}
        {showSideStrokePad && (
          <aside
            aria-label="Writing practice pad"
            className="xl:col-span-5 xl:sticky xl:top-[calc(var(--safe-top)+1rem)]"
          >
            <StudySurface padding="md" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[var(--ink-muted)] inline-flex items-center gap-1.5">
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Stroke Pad</span>
                </div>
                {sidePadIsRecall && (
                  <span className="text-xs font-mono text-[var(--ink-muted)]">
                    {activeTrack === 'writing' ? 'Writing' : 'Stroke Recall'}
                  </span>
                )}
              </div>

              {sidePadIsRecall ? (
                <StrokeQuizCanvas
                  key={`${currentEntry.item.key}::${cardOccurrence}::${exerciseMode}::side-recall`}
                  word={lexeme.word}
                  theme={settings.theme}
                  mode="recall"
                  maskTargetChars
                  size={320}
                  replaySignal={replaySignal}
                  onStrokeStateChange={handleRecallStrokeState}
                  onComplete={handleStrokeComplete}
                />
              ) : canShowGuidedSideCanvas ? (
                <StrokeQuizCanvas
                  key={`${currentEntry.item.key}::${cardOccurrence}::${exerciseMode}::side-guided`}
                  word={lexeme.word}
                  theme={settings.theme}
                  mode="guided"
                  size={320}
                  onComplete={(summary) => {
                    void handleScratchpadComplete(summary);
                  }}
                />
              ) : (
                <div className="rounded-[14px] border border-dashed border-[var(--border)] bg-[var(--bg)] p-6 text-center space-y-4">
                  <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
                    {isClozePreReveal ? (
                      'The stroke pad stays hidden until you answer this cloze so it never spoils the missing word.'
                    ) : (
                      <>
                        Guided stroke pad stays hidden before reveal so it never spoils{' '}
                        <strong className="text-[var(--ink)]">{currentRecord.skillStage}</strong>{' '}
                        prompts.
                      </>
                    )}
                  </p>
                  {!isClozePreReveal && (
                    <Button
                      variant="secondary"
                      size="sm"
                      leadingIcon={<Pencil className="w-4 h-4" />}
                      onClick={() => setSideGuidedRevealed(true)}
                    >
                      <span className="hidden fine-pointer:inline font-mono text-xs mr-1">
                        [W]
                      </span>
                      Open Guided Stroke Pad
                    </Button>
                  )}
                </div>
              )}

              {sidePadIsRecall && strokeSummary && (
                <p
                  role="status"
                  className="text-xs text-[var(--jade-text)] font-medium text-center inline-flex items-center justify-center gap-1.5 w-full"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {strokeSummary.totalMistakes === 0
                      ? 'Clean stroke recall with no mistakes.'
                      : `Completed with ${strokeSummary.totalMistakes} stroke ${
                          strokeSummary.totalMistakes === 1 ? 'mistake' : 'mistakes'
                        }.`}
                  </span>
                </p>
              )}

              {!sidePadIsRecall && scratchpadDone && (
                <p
                  role="status"
                  className="text-xs text-[var(--jade-text)] text-center font-medium"
                >
                  {scratchpadDone}
                </p>
              )}
            </StudySurface>
          </aside>
        )}
      </div>

      {/* Quiet dual-track stability footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)] px-1">
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
          <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            Read:{' '}
            <strong className="text-[var(--ink)]">
              {currentRecord.fsrsCard.stability.toFixed(2)}d
            </strong>{' '}
            ({formatCount(currentRecord.lapses)} lapses)
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Write:{' '}
            <strong className="text-[var(--ink)]">
              {currentRecord.writingFsrsCard
                ? `${currentRecord.writingFsrsCard.stability.toFixed(2)}d`
                : 'New'}
            </strong>{' '}
            ({formatCount(currentRecord.writingLapses ?? 0)} lapses)
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Dual-track FSRS &amp; sibling burying active</span>
        </span>
      </div>

      {/* Measured sticky bottom FSRS rating dock (2x2 on phone, 4-col on tablet/desktop) */}
      {revealed && schedulePreview && (
        <RatingDock
          schedulePreview={schedulePreview}
          now={now}
          isGrading={isGrading}
          suggestedRating={outcome.suggestedRating}
          maxWidthClass={stageWidthClass}
          onGrade={(grade) => void handleGrade(grade)}
        />
      )}
    </div>
  );
}
