import { handleRovingTabKeyDown } from '../components/AccessibleTabs.tsx';
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  ListChecks,
  Mic,
  Play,
  Plus,
  Repeat,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LessonPicker } from '../components/LessonPicker.tsx';
import { PoetryRecitationView } from '../components/PoetryRecitationView.tsx';
import { ReaderOptionsPanel } from '../components/ReaderOptionsPanel.tsx';
import { SealStamp } from '../components/SealStamp.tsx';
import { ToneColoredPinyin, ToneColoredWord } from '../components/ToneText.tsx';
import { AudioController, READER_SPEED_OPTIONS } from '../components/study/AudioController.tsx';
import { InteractiveSentence } from '../components/study/InteractiveSentence.tsx';
import { ReaderPartView } from '../components/study/ReaderPartView.tsx';
import { ReaderToolbar, type RegisterTab } from '../components/study/ReaderToolbar.tsx';
import {
  renderWordInspectorContent,
  useIsXlDesktop,
  WordInspectorSheet,
  type ReaderTokenSelection,
} from '../components/study/WordInspector.tsx';
import {
  Button,
  ChapterHeading,
  DisclosureRow,
  EmptyState,
  InlineNotice,
  ProgressLine,
  SegmentedControl,
  StudyExpression,
} from '../components/ui/index.ts';
import {
  BOOK5_UNITS,
  getHanziInLesson,
  getHanziLexemeId,
  getLessonById,
  HANZI_BY_CHAR,
  LEXEME_MAP,
  resolveCharacterLexemeId,
  resolveLexemeId,
} from '../data/curriculum.ts';
import {
  getLessonIllustrations,
  type LessonIllustration,
} from '../data/lessonIllustrations.ts';
import { LESSON7_POEMS, type PoemMeta } from '../data/poetryParaphrases.ts';
import {
  buildTextbookVisibilityState,
  getLessonBridgeStats,
  getPolyphoneEvolution,
  getTokenProvenance,
} from '../data/zhongwenBridge.ts';
import {
  createShadowingRecorder,
  playMandarinAudio,
  preparePlaybackAudioElement,
  stopAllAudio,
  type AudioProgressInfo,
  type PlayMandarinAudioOptions,
  type ShadowingRecorder,
  type VoiceGender,
} from '../lib/audio.ts';
import {
  db,
  deleteShadowingClip,
  enrollLexemeIfMissing,
  enrollLessonIntoFsrs,
  getShadowingClipsForLesson,
  getLearnerDataRevision,
  getLocalAccountOwner,
  logStudyActivity,
  markLexemeKnown,
  saveShadowingClip,
  setPrereqKnowledge,
  trackWordTap,
  updateLatestClipFeedback,
  type AppSettings,
  type PrereqStatusRecord,
  type ShadowingClipRecord,
} from '../lib/db.ts';
import type { ReviewLogEntry, StudyRecord } from '../lib/fsrs.ts';
import { isRecognitionMastered } from '../lib/hanziGuidedPractice.ts';
import {
  computeActiveTokenIndex,
  firstSpokenTokenIndex,
} from '../lib/karaoke.ts';
import { shouldShowPinyin, type PinyinMode } from '../lib/pinyinTools.ts';
import {
  createSpeechRecognizer,
  scorePronunciation,
  type PronunciationResult,
  type SpeechRecognizer,
} from '../lib/pronunciation.ts';
import {
  createReaderMediaContext,
  isAsrResultAttachable,
  isReaderMediaRunCurrent,
  switchReaderMediaScope,
} from '../lib/readerMediaSession.ts';
import {
  areAllFragmentsListened,
  buildFragmentSentence,
  buildPartWordCheck,
  buildReaderParts,
  canMarkWholeLessonRead,
  getReaderListeningLogKeys,
  getReaderRegisterSentences,
  loadCompletedReaderParts,
  loadLastReaderPart,
  loadReaderPassageMode,
  loadReaderFragmentProgress,
  saveCompletedReaderParts,
  saveLastReaderPart,
  saveReaderPassageMode,
  saveReaderFragmentProgress,
  type ReaderPartItem,
  type ReaderPassageMode,
} from '../lib/readerParts.ts';
import {
  convertTokensToScript,
  formatScript,
  toTraditional,
  type ScriptMode,
} from '../lib/scriptConverter.ts';
import { getCanonicalLessonId } from '../lib/studyContext.ts';
import { isShortcutBlocked } from '../lib/shortcutGuard.ts';
import type { HanziItem, Sentence, TextToken } from '../types/curriculum.ts';

interface ReaderPageProps {
  ownerScopeKey: string;
  learnerData: { revision: string; localOwner: string | null };
  initialLessonId?: string;
  preferParts?: boolean;
  records: StudyRecord[];
  logs?: ReviewLogEntry[];
  prereqs: PrereqStatusRecord[];
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onRefreshData: () => void;
  onOpenInHanziLab: (char: string, lessonId: string) => void;
  onOpenHanziLab?: (lessonId: string) => void;
  onOpenWorkshop?: (lessonId: string) => void;
  onOpenQuiz?: (lessonId: string) => void;
  onOpenFinalReview?: () => void;
  onOpenDiagnostic?: (lessonId: string) => void;
  onLessonChange?: (lessonId: string) => void;
}

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

const FONT_SIZE_OPTIONS = [
  { id: 'sm' as const, label: 'A−', pxLabel: '20px', textClass: 'text-[20px]' },
  { id: 'md' as const, label: 'A', pxLabel: '22px', textClass: 'text-[22px]' },
  { id: 'lg' as const, label: 'A+', pxLabel: '26px', textClass: 'text-[26px]' },
];

const PINYIN_MODES: Array<{ id: PinyinMode; label: string }> = [
  { id: 'textbook', label: 'Textbook (生字 + Flagged)' },
  { id: 'adaptive', label: 'Adaptive (Unmastered)' },
  { id: 'new-only', label: 'New 生字 Only' },
  { id: 'full', label: 'All Pinyin' },
  { id: 'off', label: 'Pinyin Off' },
];

const REGISTER_HEADER_LABELS: Record<RegisterTab, { zh: string; en: string }> = {
  main: { zh: '课文', en: 'Text' },
  dialogue: { zh: '对话', en: 'Dialogue' },
  reading: { zh: '阅读', en: 'Reading' },
  adult: { zh: '成人对话', en: 'Adult' },
};

const CIRCLED_NUMS = [
  '①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩',
  '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳',
];

function sentenceBadgeLabel(index: number): string {
  return CIRCLED_NUMS[index] ?? String(index + 1);
}

interface ParagraphGroup {
  key: string;
  items: Array<{ sentence: ReaderPartItem; index: number }>;
}

function groupSentencesIntoParagraphs(
  sentences: ReaderPartItem[],
  lessonId: string,
  register: RegisterTab
): ParagraphGroup[] {
  if (register === 'dialogue' || register === 'adult') {
    return sentences.map((sentence, index) => ({
      key: sentence.id,
      items: [{ sentence, index }],
    }));
  }

  // Lesson 6 main text contains two distinct idioms: 守株待兔 (0..2) and 刻舟求剑 (3..4).
  if (lessonId === 'lesson-6' && register === 'main' && sentences.length === 5) {
    return [
      {
        key: 'l6-idiom-1',
        items: sentences.slice(0, 3).map((sentence, i) => ({ sentence, index: i })),
      },
      {
        key: 'l6-idiom-2',
        items: sentences.slice(3, 5).map((sentence, i) => ({ sentence, index: i + 3 })),
      },
    ];
  }

  const sizes: number[] = [];
  let remaining = sentences.length;
  while (remaining > 0) {
    if (remaining === 4) {
      sizes.push(2, 2);
      break;
    }
    if (remaining === 2) {
      sizes.push(2);
      break;
    }
    if (remaining === 1) {
      sizes.push(1);
      break;
    }
    sizes.push(3);
    remaining -= 3;
  }

  const groups: ParagraphGroup[] = [];
  let cursor = 0;
  for (let g = 0; g < sizes.length; g += 1) {
    const size = sizes[g];
    const items = sentences
      .slice(cursor, cursor + size)
      .map((sentence, offset) => ({ sentence, index: cursor + offset }));
    groups.push({ key: items[0]?.sentence.id ?? `p-${g}`, items });
    cursor += size;
  }
  return groups;
}

function readerSentenceAudio(item: ReaderPartItem) {
  return item.isFragment ? {
    expectedPinyin: item.tokens.map((token) => token.sandhi || token.pinyin).filter(Boolean).join(' '),
    preferNeural: true,
    strictCompleteWord: true,
  } : { audioKey: item.audioKey };
}

function IllustrationPlate({
  plate,
  scriptMode,
  variant,
  onImageLoad,
}: {
  plate: LessonIllustration;
  scriptMode: ScriptMode;
  variant: 'float-portrait' | 'centered' | 'grid';
  onImageLoad?: () => void;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) return null;

  const layoutClass =
    variant === 'float-portrait'
      ? 'sm:float-right sm:ml-6 sm:mb-4 sm:w-[215px] md:w-[245px] max-w-[260px] mx-auto mb-6'
      : variant === 'centered'
        ? 'max-w-[500px] mx-auto my-6'
        : 'w-full';

  return (
    <figure className={`space-y-2 ${layoutClass}`}>
      <div className="rounded-[12px] border border-[var(--divider)] bg-[var(--bg)] p-2">
        <img
          src={plate.src}
          alt={plate.alt}
          width={plate.width}
          height={plate.height}
          loading="lazy"
          onLoad={onImageLoad}
          onError={() => setFailed(true)}
          className="w-full h-auto rounded-[8px] object-contain dark:brightness-90 dark:contrast-105"
        />
      </div>
      <figcaption className="text-center text-xs text-[var(--ink-muted)] font-hanzi leading-snug">
        {formatScript(plate.captionZh, scriptMode)} · {plate.captionEn}
      </figcaption>
    </figure>
  );
}

export function ReaderPage({
  ownerScopeKey,
  learnerData,
  initialLessonId = 'lesson-1',
  preferParts = false,
  records,
  logs,
  prereqs,
  settings,
  onUpdateSettings,
  onRefreshData,
  onOpenInHanziLab,
  onOpenHanziLab,
  onOpenWorkshop,
  onOpenQuiz,
  onOpenFinalReview,
  onOpenDiagnostic,
  onLessonChange,
}: ReaderPageProps) {
  const isXlDesktop = useIsXlDesktop();
  const [lessonId, setLessonId] = useState(initialLessonId);
  const [register, setRegister] = useState<RegisterTab>('main');
  const [showAllTranslations, setShowAllTranslations] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [rate, setRate] = useState(1.0);
  const [voice, setVoice] = useState<VoiceGender>(settings.voiceGender);
  const [aaOpen, setAaOpen] = useState(false);
  const aaTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [passageMode, setPassageMode] = useState<ReaderPassageMode>(() => preferParts ? 'parts' : loadReaderPassageMode());
  const [recitationOpen, setRecitationOpen] = useState(false);
  const [partSelections, setPartSelections] = useState<Record<string, string>>({});
  const [completedParts, setCompletedParts] = useState<Record<string, string[]>>({});
  const [activeSentenceId, setActiveSentenceId] = useState<string | null>(null);
  const [refTab, setRefTab] = useState<'hanzi' | 'vocab' | 'sentences' | 'bridge'>('hanzi');
  const [quickRefTab, setQuickRefTab] = useState<'hanzi' | 'vocab'>('hanzi');
  const [isLessonRead, setIsLessonRead] = useState(false);
  const [justMarkedRead, setJustMarkedRead] = useState(false);
  const [markingRead, setMarkingRead] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [enrollingLesson, setEnrollingLesson] = useState(false);
  const [enrollNotice, setEnrollNotice] = useState<string | null>(null);
  const [revealedRefSentenceIds, setRevealedRefSentenceIds] = useState<Set<string>>(new Set());

  const scriptMode: ScriptMode = settings.scriptMode ?? 'simplified';
  const readerView = settings.readerView ?? 'book';
  const toneColorScope = settings.toneColorScope ?? 'pinyin-only';
  const hanziToneColorsEnabled = settings.toneColors && toneColorScope === 'hanzi';
  const readerFontSize = settings.readerFontSize ?? 'md';
  const readerTextClass =
    FONT_SIZE_OPTIONS.find((opt) => opt.id === readerFontSize)?.textClass ?? 'text-[22px]';

  const [playingSentenceId, setPlayingSentenceId] = useState<string | null>(null);
  const [isPlayingAll, setIsPlayingAll] = useState(false);
  const [loopSentenceId, setLoopSentenceId] = useState<string | null>(null);

  // Karaoke "running box" state: token currently being spoken + its measured box
  const [spokenToken, setSpokenToken] = useState<{
    sentenceId: string;
    tokenIdx: number;
  } | null>(null);
  const [boxRect, setBoxRect] = useState<{
    sentenceId: string;
    tokenIdx: number;
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [measureTick, setMeasureTick] = useState(0);
  const playRunRef = useRef(0);
  const bookProseRef = useRef<HTMLDivElement | null>(null);
  const sentenceTokensRef = useRef<Record<string, HTMLDivElement | null>>({});
  const sentenceArticleRef = useRef<Record<string, HTMLElement | null>>({});
  const sentenceInlineRef = useRef<Record<string, HTMLSpanElement | null>>({});

  const [selectedToken, setSelectedToken] = useState<ReaderTokenSelection | null>(null);
  const [expandedOriginChar, setExpandedOriginChar] = useState<string | null>(null);

  useEffect(() => {
    setExpandedOriginChar(null);
  }, [selectedToken]);

  // Shadowing local recorder state
  const recorderRef = useRef<ShadowingRecorder | null>(null);
  const recordSeqRef = useRef(0);
  const [recordingForId, setRecordingForId] = useState<string | null>(null);
  const [recordedUrls, setRecordedUrls] = useState<Record<string, string>>({});
  const [playingRecordedId, setPlayingRecordedId] = useState<string | null>(null);
  const [playingClipId, setPlayingClipId] = useState<number | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [savedClips, setSavedClips] = useState<ShadowingClipRecord[]>([]);
  const [listeningForId, setListeningForId] = useState<string | null>(null);
  const [pronResults, setPronResults] = useState<Record<string, PronunciationResult>>({});
  const [asrSupported, setAsrSupported] = useState(false);
  const [timingSource, setTimingSource] = useState<string | null>(null);
  const recognizerRef = useRef<SpeechRecognizer | null>(null);
  const asrRunRef = useRef(0);
  const recordedUrlsRef = useRef<Record<string, string>>({});
  const recordedTakeIdRef = useRef<Record<string, number>>({});
  const mediaCtxRef = useRef(createReaderMediaContext(initialLessonId));
  const interruptSpeakingRef = useRef<(() => void) | null>(null);
  const clipPlaybackRef = useRef<{ audio: HTMLAudioElement; cleanup: () => void } | null>(null);
  const fragmentProgressRef = useRef(new Map<string, ReturnType<typeof loadReaderFragmentProgress>>());
  const pendingFragmentCreditsRef = useRef(new Set<string>());
  const readerMountedRef = useRef(false);
  useLayoutEffect(() => {
    readerMountedRef.current = true;
    return () => {
      readerMountedRef.current = false;
      fragmentProgressRef.current.clear();
      pendingFragmentCreditsRef.current.clear();
    };
  }, []);
  const loopActiveRef = useRef<string | null>(null);
  const playAllActiveRef = useRef(false);

  const reloadClipsForLesson = useCallback(async () => {
    try {
      const clips = await getShadowingClipsForLesson(lessonId);
      if (mediaCtxRef.current.lessonId === lessonId) setSavedClips(clips);
    } catch {
      if (mediaCtxRef.current.lessonId === lessonId) setSavedClips([]);
    }
  }, [lessonId]);

  useEffect(() => {
    setLessonId(initialLessonId);
  }, [initialLessonId]);

  useEffect(() => {
    if (preferParts) setPassageMode('parts');
  }, [preferParts, initialLessonId]);

  useEffect(() => {
    setRecitationOpen(false);
    setJustMarkedRead(false);
    setReadError(null);
    setEnrollNotice(null);
    setRevealedRefSentenceIds(new Set());
  }, [lessonId]);

  useEffect(() => {
    setVoice(settings.voiceGender);
  }, [settings.voiceGender]);

  // Check whether the user has already stamped this lesson as read (exact equality only)
  useEffect(() => {
    const readKey = `read-complete-${lessonId}`;
    if (logs) {
      setIsLessonRead(logs.some((entry) => entry.lexemeId === readKey));
      return;
    }
    let cancelled = false;
    db.reviewLogs
      .where('lexemeId')
      .equals(readKey)
      .count()
      .then((count) => {
        if (!cancelled) setIsLessonRead(count > 0);
      })
      .catch(() => {
        if (!cancelled) setIsLessonRead(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId, logs]);

  useEffect(() => {
    recordedUrlsRef.current = recordedUrls;
  }, [recordedUrls]);

  useEffect(() => {
    recorderRef.current = createShadowingRecorder((reason) => {
      recordSeqRef.current += 1;
      setRecordingForId(null);
      setAudioNotice(reason);
    });
    const recognizer = createSpeechRecognizer();
    recognizerRef.current = recognizer;
    setAsrSupported(recognizer.isSupported);
    return () => {
      playRunRef.current += 1;
      playAllActiveRef.current = false;
      loopActiveRef.current = null;
      asrRunRef.current += 1;
      recognizerRef.current?.abort();
      recordSeqRef.current += 1;
      recorderRef.current?.cancel();
      Object.values(recordedUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
      recordedUrlsRef.current = {};
      clipPlaybackRef.current?.audio.pause();
      clipPlaybackRef.current?.cleanup();
      stopAllAudio();
    };
  }, []);

  // Load persisted shadowing clips for the current lesson
  useEffect(() => {
    void reloadClipsForLesson();
  }, [reloadClipsForLesson]);

  // Refresh clips when Settings deletes all saved recordings
  useEffect(() => {
    const onClipsChanged = () => void reloadClipsForLesson();
    window.addEventListener('zhongwen5-clips-changed', onClipsChanged);
    return () => window.removeEventListener('zhongwen5-clips-changed', onClipsChanged);
  }, [reloadClipsForLesson]);

  // Re-measure the running box when the viewport resizes
  useEffect(() => {
    const onResize = () => setMeasureTick((t) => t + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Escape closes inline desktop word inspector (mobile Sheet handles its own Escape)
  useEffect(() => {
    if (!selectedToken || !isXlDesktop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || aaOpen) return;
      setSelectedToken(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedToken, isXlDesktop, aaOpen]);

  const lesson = getLessonById(lessonId);
  const lessonUnitNumber = Math.min(4, Math.max(1, Math.ceil(lesson.number / 3))) as 1 | 2 | 3 | 4;
  const lessonUnitMeta = BOOK5_UNITS.find((u) => u.number === lessonUnitNumber);
  const lessonUnitTagZh = lessonUnitMeta
    ? formatScript(lessonUnitMeta.titleZh.split('·')[0].trim(), scriptMode)
    : undefined;

  const canonicalLessonId = getCanonicalLessonId('b5', lesson.number);
  const parts = useMemo(() => buildReaderParts(lesson, register), [lesson, register]);
  const fullItems = useMemo(() => getReaderRegisterSentences(lesson, register)
    .map((sentence) => buildFragmentSentence(sentence, 0, sentence.tokens.length, sentence.id)), [lesson, register]);
  const partScope = lessonId + '.' + register;
  const storedPartId = useMemo(() => loadLastReaderPart(lessonId, register), [lessonId, register]);
  const lastPartId = partSelections[partScope] ?? storedPartId;
  const activePart = parts.find((part) => part.id === lastPartId) ?? parts[0];
  const inParts = passageMode === 'parts';
  const partIndex = parts.findIndex((part) => part.id === activePart?.id);
  const canMarkRead = canMarkWholeLessonRead(register, partIndex, parts.length, passageMode);
  const fragmentOwnerScope = JSON.stringify([ownerScopeKey, learnerData.revision]);
  const selectedPoemId = inParts && recitationOpen ? activePart?.poemId ?? null : null;
  const visibleItems = inParts ? activePart?.items ?? fullItems : fullItems;
  const isPoetryEligible = parts.some((part) => part.poemId !== undefined);
  const fragmentsBySentenceId = useMemo(() => {
    const index = new Map<string, ReaderPartItem[]>();
    for (const item of parts.flatMap((part) => part.items)) {
      const fragments = index.get(item.sentenceId) ?? [];
      fragments.push(item);
      index.set(item.sentenceId, fragments);
    }
    return index;
  }, [parts]);
  const storedCompletedIds = useMemo(() => loadCompletedReaderParts(lessonId, register), [lessonId, register]);
  const completedIds = new Set(completedParts[partScope] ?? storedCompletedIds);
  const wordCheck = useMemo(() => activePart && inParts ? buildPartWordCheck(activePart, lesson) : undefined,
    [activePart, inParts, lesson]);

  const visibilityState = useMemo(() => {
    const prereqKnownChars = new Set<string>();
    const prereqNeedsReviewChars = new Set<string>();
    for (const p of prereqs) {
      if (p.status === 'known') prereqKnownChars.add(p.char);
      if (p.status === 'needs-review') prereqNeedsReviewChars.add(p.char);
    }
    const masteredLexemeIds = new Set<string>();
    for (const r of records) {
      // Keep pinyin visible until recognition stability reaches three days.
      if (isRecognitionMastered(r) && r.fsrsCard.stability >= 3) {
        masteredLexemeIds.add(r.lexemeId);
      }
    }
    return buildTextbookVisibilityState(
      prereqKnownChars,
      prereqNeedsReviewChars,
      masteredLexemeIds,
      lesson.number
    );
  }, [prereqs, records, lesson.number]);

  const prereqStatusMap = useMemo(
    () => new Map(prereqs.map((p) => [p.char, p.status])),
    [prereqs]
  );

  const lessonBridge = useMemo(
    () => getLessonBridgeStats(lesson.id, prereqStatusMap),
    [lesson.id, prereqStatusMap]
  );

  const recordMap = useMemo(() => new Map(records.map((r) => [r.lexemeId, r])), [records]);

  const getResolvedLexemeId = useCallback(
    (tok: TextToken, existingLexemeId?: string): string | undefined => {
      const resolved = resolveLexemeId(tok.text, existingLexemeId);
      if (resolved && LEXEME_MAP.has(resolved)) return resolved;
      const firstHanzi = Array.from(tok.text).find((c) => /\p{Script=Han}/u.test(c));
      if (!firstHanzi) return undefined;
      const lessonMatch = getHanziInLesson(lessonId, firstHanzi);
      if (lessonMatch) {
        const lid = getHanziLexemeId(lessonMatch);
        if (LEXEME_MAP.has(lid)) return lid;
      }
      return resolveCharacterLexemeId(firstHanzi);
    },
    [lessonId]
  );

  const sentencePlainText = (s: Sentence) => s.tokens.map((tk) => tk.text).join('');

  const stopPlayback = useCallback(() => {
    playRunRef.current += 1;
    playAllActiveRef.current = false;
    loopActiveRef.current = null;
    clipPlaybackRef.current?.audio.pause();
    clipPlaybackRef.current?.cleanup();
    stopAllAudio();
    setIsPlayingAll(false);
    setPlayingSentenceId(null);
    setLoopSentenceId(null);
    setSpokenToken(null);
    setTimingSource(null);
  }, []);

  const interruptReaderMedia = useCallback(() => {
    stopPlayback();
    asrRunRef.current += 1;
    recognizerRef.current?.abort();
    setListeningForId(null);
    recordSeqRef.current += 1;
    recorderRef.current?.cancel();
    setRecordingForId(null);
  }, [stopPlayback]);

  const interruptAllMedia = useCallback(() => {
    interruptSpeakingRef.current?.();
    interruptReaderMedia();
  }, [interruptReaderMedia]);

  const setPart = (id: string, nextRegister = register) => {
    saveLastReaderPart(lessonId, nextRegister, id);
    setPartSelections((previous) => ({ ...previous, [lessonId + '.' + nextRegister]: id }));
  };

  const completeParts = (ids: readonly string[]) => {
    const updated = [...new Set([...completedIds, ...ids])];
    setCompletedParts((previous) => ({ ...previous, [partScope]: updated }));
    saveCompletedReaderParts(lessonId, register, updated);
  };
  const completePart = (id: string) => completeParts([id]);

  const selectPart = (id: string) => {
    interruptAllMedia();
    setPart(id);
  };

  const selectRegister = (next: RegisterTab) => {
    if (next === register) return;
    interruptAllMedia();
    setRegister(next);
    setRecitationOpen(false);
  };

  const selectPoem = (id: PoemMeta['id']) => {
    if (id === selectedPoemId) return;
    const poem = LESSON7_POEMS.find((entry) => entry.id === id);
    if (!poem) return;
    interruptAllMedia();
    setRegister(poem.register);
    setPart(id, poem.register);
  };

  const changePassageMode = (mode: ReaderPassageMode) => {
    if (mode === passageMode && !recitationOpen) return;
    interruptAllMedia();
    setRecitationOpen(false);
    saveReaderPassageMode(mode);
    setPassageMode(mode);
  };

  const openPoetryFromFullText = () => {
    changePassageMode('parts');
    setRecitationOpen(true);
  };

  const toggleRecitation = () => {
    interruptAllMedia();
    setRecitationOpen((open) => !open);
  };

  useLayoutEffect(() => {
    const { context, changed } = switchReaderMediaScope(mediaCtxRef.current, {
      lessonId, register, selectedPoemId,
      partId: inParts ? activePart?.id ?? null : null,
    });
    if (!changed) {
      setActiveSentenceId((current) => visibleItems.some(({ id }) => id === current) ? current : visibleItems[0]?.id ?? null);
      return;
    }
    mediaCtxRef.current = context;
    interruptAllMedia();
    setSelectedToken(null);
    setAudioNotice(null);
    setActiveSentenceId(visibleItems[0]?.id ?? null);
  }, [lessonId, register, selectedPoemId, inParts, activePart, visibleItems, interruptAllMedia]);

  const recordListening = useCallback(async (item: ReaderPartItem, kind: 'read' | 'listen' | 'shadow') => {
    if (!readerMountedRef.current) return;
    const { sentenceId } = item;
    const creditKey = partScope + '.' + sentenceId;
    let duration = item.charEnd - item.charStart;
    let fragmentProgress: ReturnType<typeof loadReaderFragmentProgress> | undefined;
    if (item.isFragment) {
      fragmentProgress = fragmentProgressRef.current.get(partScope) ??
        loadReaderFragmentProgress(fragmentOwnerScope, lessonId, register,
          logs ?? [], fragmentsBySentenceId.keys());
      fragmentProgressRef.current.set(partScope, fragmentProgress);
      fragmentProgress.listened.add(item.fragmentId);
      saveReaderFragmentProgress(fragmentOwnerScope, lessonId, register, fragmentProgress);
      if (pendingFragmentCreditsRef.current.has(creditKey) ||
          !areAllFragmentsListened(sentenceId, fragmentsBySentenceId, fragmentProgress.listened)) return;
      pendingFragmentCreditsRef.current.add(creditKey);
      duration = fragmentsBySentenceId.get(sentenceId)?.at(-1)?.charEnd ?? duration;
    }
    try {
      const credited = await db.transaction('rw', db.settings, db.reviewLogs, async () => {
        if (await getLearnerDataRevision() !== learnerData.revision ||
            await getLocalAccountOwner() !== learnerData.localOwner || !readerMountedRef.current) return false;
        if (item.isFragment &&
            await db.reviewLogs.where('lexemeId').anyOf(getReaderListeningLogKeys(sentenceId)).first()) return true;
        await logStudyActivity(kind + '-' + sentenceId, kind === 'shadow' ? 'fluency' : 'input',
          Math.max(4, Math.round(duration * 0.4)));
        return true;
      });
      if (fragmentProgress && credited && readerMountedRef.current) {
        fragmentProgress.credited.add(sentenceId);
        saveReaderFragmentProgress(fragmentOwnerScope, lessonId, register, fragmentProgress);
      }
    } catch {
      // Retain the completed fragments so the next playback can retry logging.
    } finally {
      if (fragmentProgress) pendingFragmentCreditsRef.current.delete(creditKey);
    }
  }, [fragmentOwnerScope, fragmentsBySentenceId, learnerData, lessonId, logs, partScope, register]);

  const beginSentenceKaraoke = (s: Sentence) => {
    setActiveSentenceId(s.id);
    setPlayingSentenceId(s.id);
    const firstIdx = firstSpokenTokenIndex(s.tokens);
    setSpokenToken(firstIdx >= 0 ? { sentenceId: s.id, tokenIdx: firstIdx } : null);
  };

  const progressHandlerFor = (s: Sentence, runId: number) => (info: AudioProgressInfo) => {
    if (playRunRef.current !== runId) return;
    setTimingSource(info.timingSource ?? null);
    const tokenIdx =
      typeof info.tokenIndex === 'number' && info.tokenIndex >= 0
        ? info.tokenIndex
        : computeActiveTokenIndex(s.tokens, info.charIndex);
    if (tokenIdx < 0) return;
    setSpokenToken((prev) =>
      prev && prev.sentenceId === s.id && prev.tokenIdx === tokenIdx
        ? prev
        : { sentenceId: s.id, tokenIdx }
    );
  };

  // Measure the active token's box relative to its positioned container (Book or Study view)
  useLayoutEffect(() => {
    if (!spokenToken) {
      setBoxRect(null);
      return;
    }
    const useBookContainer =
      !inParts && readerView === 'book';
    const container = useBookContainer
      ? bookProseRef.current
      : sentenceTokensRef.current[spokenToken.sentenceId];
    const selector = useBookContainer
      ? `[data-sentence-id="${spokenToken.sentenceId}"][data-token-idx="${spokenToken.tokenIdx}"]`
      : `[data-token-idx="${spokenToken.tokenIdx}"]`;
    const el = container?.querySelector<HTMLElement>(selector);
    if (!container || !el) {
      setBoxRect(null);
      return;
    }
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    setBoxRect({
      sentenceId: spokenToken.sentenceId,
      tokenIdx: spokenToken.tokenIdx,
      left: eRect.left - cRect.left,
      top: eRect.top - cRect.top,
      width: eRect.width,
      height: eRect.height,
    });
  }, [
    spokenToken,
    measureTick,
    settings.pinyinMode,
    settings.toneColors,
    toneColorScope,
    readerView,
    readerFontSize,
    scriptMode,
    register,
    lessonId,
    showAllTranslations,
    revealedIds,
    activeSentenceId,
    inParts,
  ]);

  // During Play All, keep the active sentence comfortably in view above the floating controller
  useEffect(() => {
    if (!playingSentenceId) return;
    const el =
      !inParts && readerView === 'book'
        ? sentenceInlineRef.current[playingSentenceId]
        : sentenceArticleRef.current[playingSentenceId];
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const topBand = 132;
    const bottomBand = 152;
    if (rect.top < topBand || rect.bottom > window.innerHeight - bottomBand) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    }
  }, [playingSentenceId, readerView, inParts]);

  const handlePlaySentence = async (sentence: Sentence) => {
    const s = visibleItems.find((item) => item.id === sentence.id);
    if (!s) return;
    interruptAllMedia();
    const runId = playRunRef.current + 1;
    playRunRef.current = runId;
    playAllActiveRef.current = false;
    setIsPlayingAll(false);
    loopActiveRef.current = null;
    setLoopSentenceId(null);
    setActiveSentenceId(s.id);

    beginSentenceKaraoke(s);
    setAudioNotice(null);
    let failed = false;
    const text = sentencePlainText(s);
    await playMandarinAudio({
      text,
      ...readerSentenceAudio(s),
      voice,
      rate,
      onProgress: progressHandlerFor(s, runId),
      onError: (_code, msg) => {
        failed = true;
        if (playRunRef.current === runId) setAudioNotice(msg);
      },
    });
    if (!failed && playRunRef.current === runId) {
      await recordListening(s, 'read');
      onRefreshData();
    }
    if (playRunRef.current === runId) {
      setPlayingSentenceId(null);
      setSpokenToken(null);
    }
  };

  const handleToggleLoop = async (s: ReaderPartItem) => {
    if (loopSentenceId === s.id) {
      stopPlayback();
      return;
    }

    interruptAllMedia();
    const runId = playRunRef.current + 1;
    playRunRef.current = runId;
    playAllActiveRef.current = false;
    setIsPlayingAll(false);
    loopActiveRef.current = s.id;
    setLoopSentenceId(s.id);
    setActiveSentenceId(s.id);
    setAudioNotice(null);
    let aborted = false;
    const text = sentencePlainText(s);

    while (loopActiveRef.current === s.id && playRunRef.current === runId) {
      beginSentenceKaraoke(s);
      await playMandarinAudio({
        text,
        ...readerSentenceAudio(s),
        voice,
        rate,
        onProgress: progressHandlerFor(s, runId),
        onError: (_code, msg) => {
          aborted = true;
          if (playRunRef.current === runId) setAudioNotice(msg);
        },
      });
      if (aborted || loopActiveRef.current !== s.id || playRunRef.current !== runId) break;
      await recordListening(s, 'shadow');
      if (aborted || loopActiveRef.current !== s.id || playRunRef.current !== runId) break;
      await new Promise((r) => setTimeout(r, 700));
    }
    if (playRunRef.current === runId) {
      loopActiveRef.current = null;
      setLoopSentenceId(null);
      setPlayingSentenceId(null);
      setSpokenToken(null);
      onRefreshData();
    }
  };

  const handlePlayAll = useCallback(async () => {
    if (isPlayingAll) {
      stopPlayback();
      return;
    }

    interruptAllMedia();
    const runId = playRunRef.current + 1;
    playRunRef.current = runId;
    loopActiveRef.current = null;
    setLoopSentenceId(null);
    playAllActiveRef.current = true;
    setIsPlayingAll(true);
    setAudioNotice(null);
    let aborted = false;

    for (const s of visibleItems) {
      if (!playAllActiveRef.current || playRunRef.current !== runId) break;
      beginSentenceKaraoke(s);
      const text = sentencePlainText(s);
      await playMandarinAudio({
        text,
        ...readerSentenceAudio(s),
        voice,
        rate,
        onProgress: progressHandlerFor(s, runId),
        onError: (_code, msg) => {
          aborted = true;
          if (playRunRef.current === runId) setAudioNotice(msg);
        },
      });
      if (aborted || !playAllActiveRef.current || playRunRef.current !== runId) break;
      await recordListening(s, 'listen');
      if (aborted || !playAllActiveRef.current || playRunRef.current !== runId) break;
      await new Promise((r) => setTimeout(r, 400));
    }

    if (playRunRef.current === runId) {
      playAllActiveRef.current = false;
      setIsPlayingAll(false);
      setPlayingSentenceId(null);
      setSpokenToken(null);
      onRefreshData();
    }
  }, [
    isPlayingAll,
    stopPlayback,
    interruptAllMedia,
    visibleItems,
    recordListening,
    voice,
    rate,
    onRefreshData,
  ]);

  // Keyboard shortcut: Space toggles Play/Stop when not inside an input, button, IME, or modal dialog
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.code !== 'Space') return;
      if (isShortcutBlocked(e)) return;
      if (visibleItems.length === 0) return;
      e.preventDefault();
      if (isPlayingAll || playingSentenceId || loopSentenceId) {
        stopPlayback();
      } else {
        void handlePlayAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visibleItems.length, isPlayingAll, playingSentenceId, loopSentenceId, stopPlayback, handlePlayAll]);

  const handleToggleRecord = async (sentenceId: string) => {
    const sentence = visibleItems.find((item) => item.id === sentenceId);
    if (!sentence) return;
    setActiveSentenceId(sentenceId);
    setAudioNotice(null);
    const rec = recorderRef.current;
    if (!rec?.isSupported) {
      setAudioNotice('Microphone recording is unavailable in this browser context.');
      return;
    }

    if (recordingForId === sentenceId) {
      const myStopSeq = recordSeqRef.current + 1;
      recordSeqRef.current = myStopSeq;
      const result = await rec.stop();
      if (recordSeqRef.current !== myStopSeq) {
        if (result) URL.revokeObjectURL(result.url);
        return;
      }
      setRecordingForId(null);
      if (result) {
        const oldUrl = recordedUrlsRef.current[sentenceId];
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        setRecordedUrls((prev) => ({ ...prev, [sentenceId]: result.url }));
        recordedTakeIdRef.current[sentenceId] = mediaCtxRef.current.takeId;
        if (settings.saveShadowingClips) {
          try {
            await saveShadowingClip({
              lessonId,
              sentenceId,
              audioKey: sentence?.audioKey,
              blob: result.blob,
              mimeType: result.mimeType,
              createdAt: new Date().toISOString(),
            });
            await reloadClipsForLesson();
          } catch {
            if (recordSeqRef.current === myStopSeq) setAudioNotice('Recording is available for this session only (local save failed).');
          }
        }
        await logStudyActivity(`rec-${sentenceId}`, 'output', 6);
        onRefreshData();
      }
      return;
    }

    if (recordingForId) {
      setAudioNotice('Stop the current recording before starting another.');
      return;
    }

    interruptAllMedia();
    const myRecordSeq = recordSeqRef.current + 1;
    recordSeqRef.current = myRecordSeq;
    try {
      setRecordingForId(sentenceId);
      const started = await rec.start();
      if (!started || recordSeqRef.current !== myRecordSeq) {
        if (recordSeqRef.current === myRecordSeq) {
          setRecordingForId((cur) => (cur === sentenceId ? null : cur));
        }
        return;
      }
    } catch (err) {
      if (recordSeqRef.current !== myRecordSeq) return;
      setRecordingForId((cur) => (cur === sentenceId ? null : cur));
      setAudioNotice(err instanceof Error ? err.message : 'Microphone permission denied.');
    }
  };

  const handleCheckPronunciation = async (s: Sentence) => {
    setActiveSentenceId(s.id);
    const rec = recognizerRef.current;
    if (recordingForId) {
      setAudioNotice('Stop the recording before checking pronunciation.');
      return;
    }
    if (!rec?.isSupported) {
      setAudioNotice('Speech recognition is not available in this browser.');
      return;
    }
    if (listeningForId === s.id) {
      asrRunRef.current += 1;
      rec.abort();
      setListeningForId(null);
      return;
    }
    setAudioNotice(null);
    interruptAllMedia();
    const capturedScope = mediaCtxRef.current;
    const capturedTake = {
      lessonId,
      sentenceId: s.id,
      takeId: recordedTakeIdRef.current[s.id] ?? capturedScope.takeId,
    };
    const runId = asrRunRef.current + 1;
    asrRunRef.current = runId;
    setListeningForId(s.id);
    try {
      const { transcript } = await rec.listenOnce(7000);
      if (asrRunRef.current !== runId || !isReaderMediaRunCurrent(mediaCtxRef.current, capturedScope)) return;
      const target = sentencePlainText(s);
      const targetPinyin = s.tokens
        .filter((tk) => tk.source !== 'punct')
        .map((tk) => tk.pinyin)
        .join(' ');
      const result = scorePronunciation(target, transcript, targetPinyin);
      setPronResults((prev) => ({ ...prev, [s.id]: result }));
      // Attach ASR feedback ONLY if the sentence recording belongs to the same active take (F-15/F-16).
      if (
        settings.saveShadowingClips &&
        recordedUrlsRef.current[s.id] &&
        isAsrResultAttachable(
          mediaCtxRef.current,
          capturedTake,
          recordedTakeIdRef.current[s.id] ?? null
        )
      ) {
        await updateLatestClipFeedback(s.id, transcript, result.score);
        await reloadClipsForLesson();
      }
    } catch (err) {
      if (
        asrRunRef.current === runId &&
        !(err instanceof Error && err.message === 'Listening cancelled.')
      ) {
        setAudioNotice(err instanceof Error ? err.message : 'Pronunciation check failed.');
      }
    } finally {
      if (asrRunRef.current === runId) {
        setListeningForId(null);
      }
    }
  };

  const handleDeleteClip = async (id: number | undefined) => {
    if (id === undefined) return;
    const clip = savedClips.find((c) => c.id === id);
    await deleteShadowingClip(id);
    await reloadClipsForLesson();
    if (clip) {
      const remaining = savedClips.filter((c) => c.id !== id && c.sentenceId === clip.sentenceId);
      const sessionUrl = recordedUrlsRef.current[clip.sentenceId];
      if (remaining.length === 0 && sessionUrl) {
        URL.revokeObjectURL(sessionUrl);
        setRecordedUrls((prev) => {
          const next = { ...prev };
          delete next[clip.sentenceId];
          return next;
        });
      }
    }
  };

  const playReaderClip = (url: string, onClose: () => void) => {
    interruptAllMedia();
    const audio = new Audio(url);
    preparePlaybackAudioElement(audio);
    const cleanup = () => {
      if (clipPlaybackRef.current?.audio !== audio) return;
      clipPlaybackRef.current = null;
      onClose();
    };
    clipPlaybackRef.current = { audio, cleanup };
    audio.onended = cleanup;
    audio.onerror = cleanup;
    void audio.play().catch(cleanup);
  };

  const playSessionRecording = (sentenceId: string, url: string) => {
    playReaderClip(url, () => setPlayingRecordedId(null));
    setPlayingRecordedId(sentenceId);
  };

  const playClipBlob = (clip: ShadowingClipRecord) => {
    const url = URL.createObjectURL(clip.blob);
    playReaderClip(url, () => {
      URL.revokeObjectURL(url);
      setPlayingClipId(null);
    });
    if (clip.id !== undefined) setPlayingClipId(clip.id);
  };

  const playAuxiliaryAudio = (options: PlayMandarinAudioOptions) => {
    interruptAllMedia();
    void playMandarinAudio(options);
  };

  const handleTapToken = async (tok: TextToken) => {
    if (tok.source === 'punct') return;
    interruptAllMedia();
    const scope = mediaCtxRef.current;
    const lexemeId = resolveLexemeId(tok.text, tok.lexemeId);
    setSelectedToken({ token: tok, lexemeId });
    void playMandarinAudio({
      text: tok.text,
      voice,
      rate,
      ...(tok.sandhi || tok.pinyin ? { expectedPinyin: tok.sandhi || tok.pinyin } : {}),
      ...(lexemeId ? { lexemeId } : {}),
      preferNeural: Boolean(lexemeId),
      strictCompleteWord: Boolean(lexemeId),
    });
    if (lexemeId && recordMap.has(lexemeId)) {
      const { tapCount } = await trackWordTap(lexemeId);
      if (tapCount >= 2 && isReaderMediaRunCurrent(mediaCtxRef.current, scope)) {
        setSelectedToken((selected) => selected?.token === tok
          ? { ...selected, tapNotice: 'Tapped ' + tapCount + '× — logged for adaptive Pinyin' }
          : selected);
      }
      onRefreshData();
    }
  };

  const handleMarkKnown = async (tok: TextToken, lexemeId?: string) => {
    const id = getResolvedLexemeId(tok, lexemeId);
    if (id) {
      await markLexemeKnown(id);
    }
    for (const ch of Array.from(tok.text)) {
      if (/\p{Script=Han}/u.test(ch)) {
        await setPrereqKnowledge(ch, 'known');
      }
    }
    onRefreshData();
    setSelectedToken(null);
  };

  const handleTrackForReview = async (tok: TextToken, lexemeId?: string) => {
    const id = getResolvedLexemeId(tok, lexemeId);
    if (id) {
      await enrollLexemeIfMissing(id, { requestReview: true });
    }
    for (const ch of Array.from(tok.text)) {
      if (/\p{Script=Han}/u.test(ch)) {
        await setPrereqKnowledge(ch, 'needs-review');
      }
    }
    onRefreshData();
  };

  const matchedHanzi = useMemo(() => {
    if (!selectedToken) return undefined;
    for (const ch of Array.from(selectedToken.token.text)) {
      const hit = getHanziInLesson(lessonId, ch);
      if (hit) return hit;
    }
    return undefined;
  }, [selectedToken, lessonId]);

  const tokenHanziInfos = useMemo(() => {
    if (!selectedToken) return [];
    const seen = new Set<string>();
    const list: HanziItem[] = [];
    for (const ch of Array.from(selectedToken.token.text)) {
      if (!/\p{Script=Han}/u.test(ch) || seen.has(ch)) continue;
      seen.add(ch);
      const info = HANZI_BY_CHAR.get(ch) ?? getHanziInLesson(lessonId, ch);
      if (info) list.push(info);
    }
    return list;
  }, [selectedToken, lessonId]);

  const selectedAlternateScript = useMemo(() => {
    if (!selectedToken) return null;
    const canonical = selectedToken.token.text;
    const trad = toTraditional(canonical);
    if (trad === canonical) return null;
    return scriptMode === 'simplified'
      ? { label: 'Trad.', text: trad }
      : { label: 'Simp.', text: canonical };
  }, [selectedToken, scriptMode]);

  const matchedLexeme = selectedToken?.lexemeId ? LEXEME_MAP.get(selectedToken.lexemeId) : undefined;
  const resolvedSelectedId = selectedToken
    ? getResolvedLexemeId(selectedToken.token, selectedToken.lexemeId)
    : undefined;
  const selectedRecord = resolvedSelectedId ? recordMap.get(resolvedSelectedId) : undefined;
  const isSelectedTracked = Boolean(selectedRecord);
  const isSelectedMastered = isRecognitionMastered(selectedRecord);
  const isSelectedLearning = isSelectedTracked && !isSelectedMastered;

  const illustrations = useMemo(
    () => getLessonIllustrations(lessonId, register),
    [lessonId, register]
  );

  const paragraphGroups = useMemo(
    () => groupSentencesIntoParagraphs(visibleItems, lessonId, register),
    [visibleItems, lessonId, register]
  );

  const lessonEnrollIds = useMemo(
    () =>
      Array.from(
        new Set([
          ...lesson.hanzi.map((h) => getHanziLexemeId(h)),
          ...lesson.vocab.map((v) => v.id),
        ])
      ),
    [lesson]
  );

  const allLessonEnrolled = useMemo(
    () => lessonEnrollIds.length > 0 && lessonEnrollIds.every((id) => recordMap.has(id)),
    [lessonEnrollIds, recordMap]
  );

  const handleEnrollLexeme = async (lexemeId: string) => {
    if (recordMap.has(lexemeId)) return;
    await enrollLexemeIfMissing(lexemeId);
    onRefreshData();
  };

  const handleEnrollLesson = async () => {
    setEnrollingLesson(true);
    setEnrollNotice(null);
    try {
      const added = await enrollLessonIntoFsrs(lesson.id);
      onRefreshData();
      setEnrollNotice(
        added > 0
          ? `Added ${added} item${added === 1 ? '' : 's'} to Review`
          : 'All lesson items are already enrolled'
      );
    } finally {
      setEnrollingLesson(false);
    }
  };

  const handleMarkLessonRead = async () => {
    if (markingRead || isLessonRead || !canMarkRead || !visibleItems.length) return;
    const scope = mediaCtxRef.current;
    setMarkingRead(true);
    setReadError(null);
    try {
      await logStudyActivity(`read-complete-${canonicalLessonId}`, 'input', 60, 4);
      if (inParts && activePart) completePart(activePart.id);
      if (mediaCtxRef.current.lessonId === scope.lessonId) {
        setIsLessonRead(true);
        setJustMarkedRead(true);
      }
      onRefreshData();
    } catch (err) {
      if (mediaCtxRef.current.lessonId !== scope.lessonId) return;
      setReadError(
        err instanceof Error
          ? `Could not save reading completion (${err.message}). Please try again.`
          : 'Could not save reading completion. Please try again.'
      );
    } finally {
      setMarkingRead(false);
    }
  };

  const targetSentence =
    visibleItems.find((s) => s.id === (playingSentenceId ?? loopSentenceId ?? activeSentenceId)) ??
    visibleItems[0];
  const targetIdx = Math.max(
    0,
    visibleItems.findIndex((s) => s.id === targetSentence?.id)
  );
  const isAudioActive = Boolean(isPlayingAll || playingSentenceId || loopSentenceId);
  const isTargetLooping = Boolean(targetSentence && loopSentenceId === targetSentence.id);
  const isTargetRecording = Boolean(targetSentence && recordingForId === targetSentence.id);

  const cycleSpeed = () => {
    const idx = READER_SPEED_OPTIONS.indexOf(rate as (typeof READER_SPEED_OPTIONS)[number]);
    const next = READER_SPEED_OPTIONS[(idx + 1) % READER_SPEED_OPTIONS.length];
    setRate(next);
  };

  const selectedTokenProvenance = selectedToken
    ? getTokenProvenance(selectedToken.token, lesson.number)
    : null;
  const selectedTokenPolyEvolution = selectedToken
    ? (Array.from(selectedToken.token.text)
        .map((ch) => getPolyphoneEvolution(ch))
        .find((e): e is NonNullable<typeof e> => Boolean(e)) ?? null)
    : null;

  const inspectorProps =
    selectedToken && selectedTokenProvenance
      ? {
          selected: selectedToken,
          tokenProvenance: selectedTokenProvenance,
          tokenPolyEvolution: selectedTokenPolyEvolution,
          scriptMode,
          toneColors: settings.toneColors,
          selectedAlternateScript,
          tokenHanziInfos,
          matchedHanzi,
          matchedLexeme,
          isSelectedLearning,
          isSelectedMastered,
          expandedOriginChar,
          onToggleOriginChar: (ch: string) =>
            setExpandedOriginChar((cur) => (cur === ch ? null : ch)),
          onSpeak: (text: string) => playAuxiliaryAudio({ text, voice, rate }),
          onTrackForReview: (tok: TextToken, lid?: string) => void handleTrackForReview(tok, lid),
          onMarkKnown: (tok: TextToken, lid?: string) => void handleMarkKnown(tok, lid),
          onOpenInHanziLab,
          onClose: () => setSelectedToken(null),
          records,
          onRefreshData,
          voiceGender: voice,
          lessonId: lesson.id,
        }
      : null;

  const activeRegisterTitle =
    register === 'reading'
      ? lesson.readingTitle
      : register === 'adult'
        ? lesson.adultDialogueTitle
        : lesson.title;

  const activeRegisterTitleEn =
    register === 'reading'
      ? lesson.readingTitleEn
      : register === 'adult'
        ? 'Contemporary Adult Dialogue'
        : lesson.titleEn;

  const optionsPanelContent = (
    <>
      {/* Reading group */}
      <section className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
          Reading
        </h3>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[var(--ink-secondary-text)]">Layout</div>
          <div
            role="group"
            aria-label="Reader layout"
            className="grid grid-cols-2 gap-1 bg-[var(--surface-muted)] p-1 rounded-[10px]"
          >
            <button
              type="button"
              aria-pressed={readerView === 'book'}
              onClick={() => onUpdateSettings({ readerView: 'book' })}
              className={`min-h-[44px] px-2.5 rounded-[8px] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                readerView === 'book'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <span className="font-hanzi">{formatScript('书页', scriptMode)}</span>
              <span>Book</span>
            </button>
            <button
              type="button"
              aria-pressed={readerView === 'study'}
              onClick={() => {
                onUpdateSettings({ readerView: 'study' });
                if (recitationOpen) toggleRecitation();
              }}
              className={`min-h-[44px] px-2.5 rounded-[8px] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                readerView === 'study'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <span className="font-hanzi">{formatScript('逐句', scriptMode)}</span>
              <span>Study</span>
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[var(--ink-secondary-text)]">Script</div>
          <div
            role="group"
            aria-label="Chinese script"
            className="grid grid-cols-2 gap-1 bg-[var(--surface-muted)] p-1 rounded-[10px]"
          >
            <button
              type="button"
              aria-pressed={scriptMode === 'simplified'}
              onClick={() => onUpdateSettings({ scriptMode: 'simplified' })}
              className={`min-h-[44px] px-2.5 rounded-[8px] text-xs font-medium font-hanzi cursor-pointer transition-colors ${
                scriptMode === 'simplified'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              简体 Simplified
            </button>
            <button
              type="button"
              aria-pressed={scriptMode === 'traditional'}
              onClick={() => onUpdateSettings({ scriptMode: 'traditional' })}
              className={`min-h-[44px] px-2.5 rounded-[8px] text-xs font-medium font-hanzi cursor-pointer transition-colors ${
                scriptMode === 'traditional'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              繁體 Traditional
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[var(--ink-secondary-text)]">Text size</div>
          <div
            role="group"
            aria-label="Reader font size"
            className="grid grid-cols-3 gap-1 bg-[var(--surface-muted)] p-1 rounded-[10px]"
          >
            {FONT_SIZE_OPTIONS.map((opt) => {
              const active = readerFontSize === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdateSettings({ readerFontSize: opt.id })}
                  className={`min-h-[44px] rounded-[8px] flex flex-col items-center justify-center cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span className="text-sm leading-tight">{opt.label}</span>
                  <span className="text-[0.6875rem] font-mono tabular-nums text-[var(--ink-muted)]">
                    {opt.pxLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Pinyin group */}
      <section className="space-y-3 border-t border-[var(--divider)] pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
          Pinyin &amp; Tones
        </h3>

        <div className="grid grid-cols-2 gap-1.5">
          {PINYIN_MODES.map((m) => {
            const active = settings.pinyinMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdateSettings({ pinyinMode: m.id })}
                className={`min-h-[44px] px-2.5 rounded-[10px] border text-xs cursor-pointer transition-colors ${
                  m.id === 'textbook' ? 'col-span-2' : ''
                } ${
                  active
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)] font-semibold'
                    : 'bg-[var(--bg)] border-[var(--border)] text-[var(--ink-secondary-text)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-pressed={settings.toneColors}
          onClick={() => onUpdateSettings({ toneColors: !settings.toneColors })}
          className={`min-h-[44px] w-full flex items-center justify-between px-3 rounded-[10px] border text-xs font-medium cursor-pointer transition-colors ${
            settings.toneColors
              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)] font-semibold'
              : 'bg-[var(--bg)] border-[var(--border)] text-[var(--ink)]'
          }`}
        >
          <span>Tone colors</span>
          <span className="font-mono text-xs uppercase">
            {settings.toneColors ? 'On' : 'Off'}
          </span>
        </button>

        {settings.toneColors && (
          <div
            role="group"
            aria-label="Tone color scope"
            className="grid grid-cols-2 gap-1 bg-[var(--surface-muted)] p-1 rounded-[10px]"
          >
            <button
              type="button"
              aria-pressed={toneColorScope === 'pinyin-only'}
              onClick={() => onUpdateSettings({ toneColorScope: 'pinyin-only' })}
              className={`min-h-[44px] px-2 rounded-[8px] text-xs cursor-pointer transition-colors ${
                toneColorScope === 'pinyin-only'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              Pinyin only
            </button>
            <button
              type="button"
              aria-pressed={toneColorScope === 'hanzi'}
              onClick={() => onUpdateSettings({ toneColorScope: 'hanzi' })}
              className={`min-h-[44px] px-2 rounded-[8px] text-xs cursor-pointer transition-colors ${
                toneColorScope === 'hanzi'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              Full Hanzi
            </button>
          </div>
        )}
      </section>

      {/* Audio group */}
      <section className="space-y-2.5 border-t border-[var(--divider)] pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
          Audio
        </h3>
        <div
          role="group"
          aria-label="Audio voice"
          className="grid grid-cols-2 gap-1 bg-[var(--surface-muted)] p-1 rounded-[10px]"
        >
          <button
            type="button"
            aria-pressed={voice === 'female'}
            onClick={() => {
              setVoice('female');
              onUpdateSettings({ voiceGender: 'female' });
            }}
            className={`min-h-[44px] px-2 rounded-[8px] text-xs cursor-pointer transition-colors ${
              voice === 'female'
                ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            Voice A (Female)
          </button>
          <button
            type="button"
            aria-pressed={voice === 'male'}
            onClick={() => {
              setVoice('male');
              onUpdateSettings({ voiceGender: 'male' });
            }}
            className={`min-h-[44px] px-2 rounded-[8px] text-xs cursor-pointer transition-colors ${
              voice === 'male'
                ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            Voice B (Male)
          </button>
        </div>
      </section>
    </>
  );

  const renderSavedClips = (sentenceId: string) =>
    savedClips
      .filter((c) => c.sentenceId === sentenceId)
      .slice(0, 3)
      .map((clip) => {
        const isClipPlaying = clip.id !== undefined && playingClipId === clip.id;
        return (
          <div
            key={clip.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--surface-muted)] px-3 py-1.5 text-xs"
          >
            <span className="text-[var(--ink-secondary-text)]">
              Saved clip · {new Date(clip.createdAt).toLocaleDateString()}
              {typeof clip.score === 'number' ? ` · ${clip.score}% hint` : ''}
              {clip.transcript ? ` · “${clip.transcript}”` : ''}
            </span>
            <span className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => playClipBlob(clip)}
                className="min-h-[44px] px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] font-semibold cursor-pointer hover:bg-[var(--bg)] transition-colors"
              >
                {isClipPlaying ? 'Playing…' : 'Play saved'}
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteClip(clip.id)}
                className="min-h-[44px] px-3 rounded-[8px] border border-[var(--border)] text-[var(--danger-text)] font-semibold cursor-pointer hover:bg-[var(--danger-soft)] transition-colors"
                aria-label="Delete saved clip"
              >
                Delete
              </button>
            </span>
          </div>
        );
      });

  const renderPronunciationResult = (sentenceId: string) => {
    const res = pronResults[sentenceId];
    if (!res) return null;
    return (
      <div className="rounded-[10px] bg-[var(--surface)] border border-[var(--divider)] px-3.5 py-2.5 text-xs space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-[var(--ink)]">
            Pronunciation hint: {res.score}% match
            {res.usedPinyin ? ' (pinyin recognized)' : ''}
          </span>
          <span className="text-[var(--ink-muted)]">
            Rough ASR hint, not a graded score
          </span>
        </div>
        <div className="text-[var(--ink-secondary-text)]">
          Heard: {res.transcript || '(nothing)'}
        </div>
        {res.missing.length > 0 && (
          <div className="text-[var(--amber-text)]">Missing: {res.missing.join(' ')}</div>
        )}
      </div>
    );
  };

  const renderPartItemActions = (item: ReaderPartItem) => (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        <Button variant="quiet" size="sm" onClick={() => void handlePlaySentence(item)}>Listen</Button>
        <Button variant="quiet" size="sm" aria-pressed={loopSentenceId === item.id} onClick={() => void handleToggleLoop(item)}>
          {loopSentenceId === item.id ? 'Stop loop' : 'A-B Loop'}
        </Button>
        {asrSupported && (
          <Button variant="quiet" size="sm" aria-pressed={listeningForId === item.id}
            onClick={() => void handleCheckPronunciation(item)}>
            {listeningForId === item.id ? 'Stop listening' : 'Pronunciation'}
          </Button>
        )}
        {recordedUrls[item.id] && (
          <Button variant="quiet" size="sm" onClick={() => playSessionRecording(item.id, recordedUrls[item.id])}>
            {playingRecordedId === item.id ? 'Playing take…' : 'Play my take'}
          </Button>
        )}
      </div>
      {renderPronunciationResult(item.id)}
      {renderSavedClips(item.id)}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Compact Lesson Picker workspace bar with direct Write / Quiz quick-links */}
      <LessonPicker
        compact
        layout="bar"
        selectedLessonId={lessonId}
        onSelectLesson={(id) => {
          interruptAllMedia();
          setLessonId(id);
          setRecitationOpen(false);
          setSelectedToken(null);
          onLessonChange?.(id);
        }}
        rightSlot={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onOpenInHanziLab(lesson.hanzi[0]?.char ?? '超', lessonId)}
            >
              Write
            </Button>
            {onOpenQuiz && (
              <Button variant="secondary" size="sm" onClick={() => onOpenQuiz(lessonId)}>
                Quiz
              </Button>
            )}
          </>
        }
      />

      {/* Sticky Editorial Register Toolbar + Consolidated ReaderOptionsPanel */}
      <ReaderToolbar
        register={register}
        onSelectRegister={selectRegister}
        readerView={readerView}
        onChangeReaderView={(view) => {
          onUpdateSettings({ readerView: view });
          if (view === 'study' && recitationOpen) toggleRecitation();
        }}
        scriptMode={scriptMode}
        onChangeScriptMode={(mode) => onUpdateSettings({ scriptMode: mode })}
        showAllTranslations={showAllTranslations}
        onToggleTranslations={() => setShowAllTranslations((v) => !v)}
        aaOpen={aaOpen}
        onToggleAa={() => setAaOpen((o) => !o)}
        aaTriggerRef={aaTriggerRef}
        optionsPanel={
          <ReaderOptionsPanel
            open={aaOpen}
            title="Reading & Typography"
            onClose={() => setAaOpen(false)}
            restoreFocusRef={aaTriggerRef}
          >
            {optionsPanelContent}
          </ReaderOptionsPanel>
        }
      />

      <div className="mx-auto flex max-w-[1080px]">
        <SegmentedControl ariaLabel="Reader passage" semantics="radiogroup" value={passageMode}
          onChange={changePassageMode} options={[
            { id: 'parts', label: 'Parts' },
            { id: 'full', label: 'Full text' },
          ]} />
      </div>

      {/* Main Reading Spread + Wide-Desktop Margin Inspector */}
      <div
        className="grid grid-cols-1 xl:grid-cols-[minmax(0,680px)_minmax(300px,360px)] gap-8 xl:gap-10 items-start justify-center pt-2"
        style={{
          paddingBottom: 'calc(var(--bottom-clearance) + var(--floating-accessory-h, 76px) + 3rem)',
        }}
      >
        <div className="min-w-0 max-w-[680px] w-full mx-auto xl:mx-0 space-y-6">
          {audioNotice && (
            <InlineNotice
              tone="danger"
              title="Audio notice"
              action={
                targetSentence ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handlePlaySentence(targetSentence)}
                  >
                    Retry
                  </Button>
                ) : undefined
              }
            >
              <span>{audioNotice}</span>{' '}
              <span className="text-[var(--ink-muted)]">
                Check Settings → Test Voice if Mandarin audio stays silent.
              </span>
            </InlineNotice>
          )}

          {visibleItems.length === 0 ? (
            <div className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] editorial-sheet">
              <EmptyState
                chineseMark="无"
                title={`No passages in ${REGISTER_HEADER_LABELS[register].en}`}
                description={`Lesson ${lesson.number} doesn't include a ${REGISTER_HEADER_LABELS[register].en.toLowerCase()} section yet.`}
                action={
                  <Button
                    variant="primary"
                    onClick={() => selectRegister('main')}
                  >
                    Go to 课文 Text
                  </Button>
                }
              />
            </div>
          ) : inParts && activePart ? (
            <ReaderPartView
              key={partScope}
              parts={parts}
              part={activePart}
              visibleItems={visibleItems}
              completedIds={completedIds}
              lessonId={canonicalLessonId}
              scriptMode={scriptMode}
              voice={voice}
              textClass={readerTextClass}
              readerView={readerView}
              toneColors={settings.toneColors}
              hanziToneColors={hanziToneColorsEnabled}
              showPinyin={(token) => shouldShowPinyin(settings.pinyinMode, token, visibilityState)}
              showTranslations={showAllTranslations}
              revealedIds={revealedIds}
              activeId={activeSentenceId ?? targetSentence?.id ?? null}
              selectedToken={selectedToken?.token}
              spokenToken={spokenToken}
              playingAll={isPlayingAll}
              lessonRead={isLessonRead}
              markingRead={markingRead}
              illustration={illustrations.filter(({ id }) => activePart.illustrationIds.includes(id)).map((plate) => (
                <IllustrationPlate key={plate.id} plate={plate} scriptMode={scriptMode} variant="centered" />
              ))}
              recitation={selectedPoemId ? (
                <PoetryRecitationView
                  lesson={lesson}
                  initialRegister={register === 'reading' ? 'reading' : 'main'}
                  selectedPoemId={selectedPoemId}
                  onSelectedPoemChange={selectPoem}
                  scriptMode={scriptMode}
                  pinyinMode={settings.pinyinMode}
                  toneColors={settings.toneColors}
                  toneColorScope={toneColorScope}
                  visibilityState={visibilityState}
                  playingSentenceId={playingSentenceId}
                  onPlaySentence={handlePlaySentence}
                  onTapToken={handleTapToken}
                  onSwitchToStandardReader={toggleRecitation}
                />
              ) : undefined}
              onToggleRecitation={isPoetryEligible ? toggleRecitation : undefined}
              wordCheck={wordCheck}
              renderItemActions={renderPartItemActions}
              registerItem={(id, element) => { sentenceArticleRef.current[id] = element; }}
              onTapToken={(item, token) => {
                setActiveSentenceId(item.id);
                void handleTapToken(token);
              }}
              onSelectItem={setActiveSentenceId}
              onToggleTranslation={(id) => setRevealedIds((ids) => {
                const next = new Set(ids);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })}
              onSelectPart={selectPart}
              onNextPart={(nextId) => {
                completePart(activePart.id);
                selectPart(nextId);
              }}
              canMarkRead={canMarkRead}
              onCompleteSection={() => completePart(activePart.id)}
              onMarkLessonRead={() => void handleMarkLessonRead()}
              onListenPart={() => void handlePlayAll()}
              interruptReaderMedia={interruptReaderMedia}
              interruptSpeakingRef={interruptSpeakingRef}
              onBeforeAuxiliaryAudio={interruptAllMedia}
              onRefreshData={onRefreshData}
            />
          ) : readerView === 'book' ? (
            <article
              key={`${lessonId}-${register}`}
              className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] px-5 sm:px-10 py-8 sm:py-10 reader-page-enter editorial-sheet"
            >
              {/* Running Book Metadata */}
              <div className="border-b border-[var(--divider)] pb-3 mb-7 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <div className="flex flex-wrap items-center gap-2 font-hanzi">
                  <span className="font-songti font-semibold text-[var(--ink)]">
                    {formatScript('中文 · 第五册', scriptMode)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {formatScript(REGISTER_HEADER_LABELS[register].zh, scriptMode)}{' '}
                    <span className="font-sans">{REGISTER_HEADER_LABELS[register].en}</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {isPoetryEligible && (
                    <button
                      type="button"
                      onClick={() => openPoetryFromFullText()}
                      className="inline-flex items-center min-h-[44px] px-2.5 rounded-[8px] text-[var(--accent-text)] font-semibold hover:bg-[var(--accent-soft)] cursor-pointer transition-colors"
                    >
                      Poetry Mode
                    </button>
                  )}
                  {onOpenQuiz && (
                    <button
                      type="button"
                      onClick={() => onOpenQuiz(lessonId)}
                      className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-[8px] font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Lesson Quiz</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Signature Chapter Heading */}
              <header className="mb-8">
                <ChapterHeading
                  number={lesson.number}
                  titleZh={formatScript(activeRegisterTitle, scriptMode)}
                  pinyin={
                    register === 'main' || register === 'dialogue' ? lesson.titlePinyin : undefined
                  }
                  titleEn={activeRegisterTitleEn}
                  scriptLang={scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans'}
                  size="md"
                  ruleColor="var(--seal)"
                  motifUnit={lessonUnitNumber}
                  unitTagZh={lessonUnitTagZh}
                  trailing={
                    isLessonRead ? (
                      <SealStamp
                        label="已读"
                        scriptMode={scriptMode}
                        ariaLabel="Lesson marked read"
                        size="sm"
                        animate={justMarkedRead}
                      />
                    ) : undefined
                  }
                />
              </header>

              {/* Continuous Flowing Prose + Integrated Textbook Illustrations */}
              <div ref={bookProseRef} className="relative">
                {playingSentenceId &&
                  spokenToken &&
                  boxRect &&
                  boxRect.sentenceId === playingSentenceId && (
                    <span
                      aria-hidden="true"
                      data-testid="reader-running-box"
                      className="reader-running-box"
                      style={{
                        transform: `translate3d(${boxRect.left}px, ${boxRect.top}px, 0)`,
                        width: boxRect.width,
                        height: boxRect.height,
                      }}
                    />
                  )}

                {/* Single Plate (portrait floats beside prose; landscape centers cleanly) */}
                {illustrations.length === 1 && (
                  <IllustrationPlate
                    plate={illustrations[0]}
                    scriptMode={scriptMode}
                    variant={
                      illustrations[0].orientation === 'portrait' ? 'float-portrait' : 'centered'
                    }
                    onImageLoad={() => setMeasureTick((t) => t + 1)}
                  />
                )}

                {/* Two plates and short register -> balanced 2-up spread */}
                {illustrations.length >= 2 && paragraphGroups.length < 2 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-6">
                    {illustrations.slice(0, 2).map((plate) => (
                      <IllustrationPlate
                        key={plate.id}
                        plate={plate}
                        scriptMode={scriptMode}
                        variant="grid"
                        onImageLoad={() => setMeasureTick((t) => t + 1)}
                      />
                    ))}
                  </div>
                )}

                <div
                  className={
                    register === 'dialogue' || register === 'adult' ? 'space-y-5' : 'space-y-7'
                  }
                >
                  {paragraphGroups.map((group, groupIdx) => {
                    const splitIdx =
                      lessonId === 'lesson-6' && register === 'main'
                        ? 1
                        : Math.ceil(paragraphGroups.length / 2);
                    const leadingPlate =
                      illustrations.length >= 2 && paragraphGroups.length >= 2
                        ? groupIdx === 0
                          ? illustrations[0]
                          : groupIdx === splitIdx
                            ? illustrations[1]
                            : null
                        : null;

                    const activeItemInGroup = group.items.find(
                      ({ sentence }) => sentence.id === activeSentenceId
                    );
                    const activeInGroupSentence = activeItemInGroup?.sentence ?? null;

                    return (
                      <div key={group.key} className="space-y-3">
                        {leadingPlate && (
                          <div className={groupIdx > 0 ? 'clear-both pt-2' : ''}>
                            <IllustrationPlate
                              plate={leadingPlate}
                              scriptMode={scriptMode}
                              variant="centered"
                              onImageLoad={() => setMeasureTick((t) => t + 1)}
                            />
                          </div>
                        )}

                        <div
                          className={`relative z-[1] font-editorial-zh leading-[2.2] text-[var(--ink)] ${readerTextClass}`}
                        >
                          {group.items.map(({ sentence: s, index: sIdx }) => {
                            const isPlaying = playingSentenceId === s.id;
                            const isFocused = activeSentenceId === s.id;
                            const convertedTexts = convertTokensToScript(s.tokens, scriptMode);

                            return (
                              <span
                                key={s.id}
                                ref={(el) => {
                                  sentenceInlineRef.current[s.id] = el;
                                }}
                                className={`rounded-[8px] transition-colors ${
                                  register === 'dialogue' || register === 'adult'
                                    ? 'flex items-baseline gap-2 flex-wrap sm:flex-nowrap'
                                    : 'inline'
                                }`}
                              >
                                <span
                                  className={
                                    register === 'dialogue' || register === 'adult'
                                      ? 'shrink-0 flex items-center gap-1.5 min-w-[78px]'
                                      : 'inline'
                                  }
                                >
                                  <button
                                    type="button"
                                    onClick={() => setActiveSentenceId(s.id)}
                                    aria-pressed={isFocused}
                                    aria-label={`Focus sentence ${sIdx + 1}`}
                                    title={`Sentence ${sIdx + 1}`}
                                    className={`relative z-[2] inline-flex items-center justify-center align-baseline mr-1 text-xs font-sans leading-none min-w-[26px] min-h-[26px] px-1 rounded-[6px] cursor-pointer transition-colors ${
                                      isPlaying || isFocused
                                        ? 'text-[var(--accent-text)] bg-[var(--surface-selected)] font-semibold'
                                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                                    }`}
                                  >
                                    {sentenceBadgeLabel(sIdx)}
                                  </button>

                                  {s.speaker && (
                                    <span className="relative z-[1] text-[0.78em] font-semibold text-[var(--ink-secondary-text)] mr-1 font-hanzi">
                                      {formatScript(s.speaker, scriptMode)}：
                                    </span>
                                  )}
                                </span>

                                <span
                                  className={
                                    register === 'dialogue' || register === 'adult'
                                      ? 'min-w-0 flex-1'
                                      : 'inline'
                                  }
                                >
                                  {s.tokens.map((tok, idx) => {
                                    const displayText = convertedTexts[idx] ?? tok.text;
                                    if (tok.source === 'punct') {
                                      return (
                                        <span
                                          key={idx}
                                          className="relative z-[1] text-[var(--ink)] select-text"
                                        >
                                          {displayText}
                                        </span>
                                      );
                                    }

                                    const showPy = shouldShowPinyin(
                                      settings.pinyinMode,
                                      tok,
                                      visibilityState
                                    );
                                    const isNewWord =
                                      tok.source === 'book5-new' || tok.source === 'book5-reading';
                                    const isSelected = selectedToken?.token === tok;
                                    const isSpoken =
                                      isPlaying &&
                                      spokenToken?.sentenceId === s.id &&
                                      spokenToken?.tokenIdx === idx;

                                    return (
                                      <button
                                        key={idx}
                                        type="button"
                                        data-sentence-id={s.id}
                                        data-token-idx={idx}
                                        onClick={() => {
                                          setActiveSentenceId(s.id);
                                          void handleTapToken(tok);
                                        }}
                                        aria-current={isSpoken ? 'true' : undefined}
                                        aria-pressed={isSelected}
                                        aria-label={`${displayText}${tok.pinyin ? `, ${tok.pinyin}` : ''}${tok.sandhi ? `, spoken ${tok.sandhi}` : ''}`}
                                        title={
                                          tok.sandhi
                                            ? `Tone sandhi: ${tok.pinyin} → ${tok.sandhi}`
                                            : undefined
                                        }
                                        className={`group relative inline-flex flex-col items-center align-bottom reader-token-hit min-w-[32px] min-h-[44px] justify-end px-[3px] rounded-[6px] cursor-pointer transition-colors leading-none ${
                                          isSelected
                                            ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]'
                                            : 'hover:bg-[var(--surface-muted)]'
                                        }`}
                                      >
                                        {(showPy || isSelected) && (
                                          <ToneColoredPinyin
                                            pinyin={tok.pinyin}
                                            tones={tok.tones}
                                            text={tok.text}
                                            enabled={settings.toneColors}
                                            className={`text-[0.6875rem] leading-none mb-0.5 whitespace-nowrap ${
                                              settings.toneColors ? '' : 'text-[var(--ink-muted)]'
                                            }`}
                                          />
                                        )}
                                        <span
                                          className={`leading-[1.35] ${
                                            tok.sandhi
                                              ? 'underline decoration-dotted decoration-[var(--accent-fill)] underline-offset-4'
                                              : isNewWord
                                                ? 'underline decoration-[var(--ink-muted)] decoration-1 underline-offset-4'
                                                : ''
                                          }`}
                                        >
                                          <ToneColoredWord
                                            text={displayText}
                                            tones={tok.tones}
                                            enabled={hanziToneColorsEnabled}
                                          />
                                        </span>
                                      </button>
                                    );
                                  })}
                                </span>
                                {register === 'main' || register === 'reading' ? ' ' : null}
                              </span>
                            );
                          })}
                        </div>

                        {/* Paragraph English translations when global English toggle is ON */}
                        {showAllTranslations && (
                          <div className="clear-both border-l-2 border-[var(--divider)] pl-4 py-1 space-y-1.5 text-sm text-[var(--ink-secondary-text)] leading-relaxed">
                            {group.items.map(({ sentence: s, index: sIdx }) => (
                              <p key={s.id} className="flex items-baseline gap-2">
                                <span className="text-xs font-sans text-[var(--accent-text)] shrink-0">
                                  {sentenceBadgeLabel(sIdx)}
                                </span>
                                <span>
                                  {s.speaker ? `${formatScript(s.speaker, scriptMode)}: ` : ''}
                                  {s.translation}
                                </span>
                              </p>
                            ))}
                          </div>
                        )}

                        {/* Quiet contextual active-sentence action bar */}
                        {activeInGroupSentence &&
                          (() => {
                            const s = activeInGroupSentence;
                            const sIdx = activeItemInGroup!.index;
                            const isPlaying = playingSentenceId === s.id;
                            const isLooping = loopSentenceId === s.id;
                            const showTr = !showAllTranslations && revealedIds.has(s.id);
                            const recordedAudio = recordedUrls[s.id];

                            return (
                              <div className="clear-both rounded-[12px] bg-[var(--bg)] border border-[var(--divider)] px-3.5 py-2 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-[var(--ink-muted)]">
                                  <div className="flex flex-wrap items-center gap-0.5">
                                    <span className="px-2 py-0.5 rounded-[6px] bg-[var(--surface-muted)] text-[var(--ink)] font-semibold mr-1.5">
                                      {sentenceBadgeLabel(sIdx)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => void handlePlaySentence(s)}
                                      className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] font-medium cursor-pointer transition-colors"
                                    >
                                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>Listen</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleToggleLoop(s)}
                                      aria-pressed={isLooping}
                                      className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] font-medium cursor-pointer transition-colors ${
                                        isLooping
                                          ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold'
                                          : 'hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                                      }`}
                                    >
                                      <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>{isLooping ? 'Looping' : 'A-B Loop'}</span>
                                    </button>
                                    {asrSupported && (
                                      <button
                                        type="button"
                                        onClick={() => void handleCheckPronunciation(s)}
                                        aria-pressed={listeningForId === s.id}
                                        className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] font-medium cursor-pointer transition-colors ${
                                          listeningForId === s.id
                                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)] font-semibold'
                                            : 'hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                                        }`}
                                      >
                                        <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>
                                          {listeningForId === s.id
                                            ? 'Stop listening'
                                            : 'Pronunciation'}
                                        </span>
                                      </button>
                                    )}
                                    {isPlaying && timingSource === 'manifest' && (
                                      <span className="px-2 py-0.5 rounded-[6px] bg-[var(--jade-soft)] text-[var(--jade-text)] text-xs font-medium">
                                        Word-aligned
                                      </span>
                                    )}
                                    {recordedAudio && (
                                      <button
                                        type="button"
                                        onClick={() => playSessionRecording(s.id, recordedAudio)}
                                        className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] bg-[var(--amber-soft)] text-[var(--amber-text)] text-xs font-semibold cursor-pointer"
                                      >
                                        <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                                        <span>
                                          {playingRecordedId === s.id ? 'Playing take…' : 'Play Mine'}
                                        </span>
                                      </button>
                                    )}
                                  </div>

                                  {!showAllTranslations && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRevealedIds((prev) => {
                                          const next = new Set(prev);
                                          if (next.has(s.id)) next.delete(s.id);
                                          else next.add(s.id);
                                          return next;
                                        });
                                      }}
                                      className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] text-xs font-medium cursor-pointer transition-colors"
                                    >
                                      {showTr ? (
                                        <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                      ) : (
                                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                      )}
                                      <span>{showTr ? 'Hide English' : 'Translate'}</span>
                                    </button>
                                  )}
                                </div>

                                {showTr && (
                                  <p className="text-sm text-[var(--ink-secondary-text)] border-t border-[var(--divider)] pt-2 leading-relaxed">
                                    {s.translation}
                                  </p>
                                )}

                                {renderPronunciationResult(s.id)}
                                {renderSavedClips(s.id)}
                              </div>
                            );
                          })()}
                      </div>
                    );
                  })}
                </div>

                <div className="clear-both" />
              </div>
            </article>
          ) : (
            /* Study mode: consistent baseline + numbered sentence margin */
            <div className="space-y-5">
              <header className="px-1 flex flex-wrap items-start justify-between gap-4">
                <ChapterHeading
                  number={lesson.number}
                  titleZh={formatScript(activeRegisterTitle, scriptMode)}
                  titleEn={activeRegisterTitleEn}
                  scriptLang={scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans'}
                  size="sm"
                  ruleColor="var(--accent)"
                  motifUnit={lessonUnitNumber}
                  unitTagZh={lessonUnitTagZh}
                />
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs text-[var(--ink-muted)] font-mono tabular-nums">
                    {formatCount(visibleItems.length)} sentences
                  </span>
                  {isPoetryEligible && (
                    <button
                      type="button"
                      onClick={() => openPoetryFromFullText()}
                      className="inline-flex items-center min-h-[44px] px-3 rounded-[8px] bg-[var(--surface-selected)] text-[var(--accent-text)] text-xs font-semibold cursor-pointer"
                    >
                      Poetry Mode
                    </button>
                  )}
                  {onOpenQuiz && (
                    <button
                      type="button"
                      onClick={() => onOpenQuiz(lessonId)}
                      className="inline-flex items-center gap-1 min-h-[44px] px-2.5 text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Lesson Quiz</span>
                    </button>
                  )}
                </div>
              </header>

              <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] divide-y divide-[var(--divider)] overflow-hidden editorial-sheet">
                {visibleItems.map((s, sIdx) => {
                  const isPlaying = playingSentenceId === s.id;
                  const isLooping = loopSentenceId === s.id;
                  const isActive = activeSentenceId === s.id;
                  const showTr = showAllTranslations || revealedIds.has(s.id);
                  const recordedAudio = recordedUrls[s.id];
                  const activeTokenIdx =
                    isPlaying && spokenToken?.sentenceId === s.id ? spokenToken.tokenIdx : -1;
                  const overlayRect =
                    isPlaying && boxRect && boxRect.sentenceId === s.id ? boxRect : null;
                  const convertedTexts = convertTokensToScript(s.tokens, scriptMode);

                  return (
                    <article
                      key={s.id}
                      ref={(el) => {
                        sentenceArticleRef.current[s.id] = el;
                      }}
                      onClick={() => setActiveSentenceId(s.id)}
                      className={`group/sentence px-4 sm:px-6 py-5 transition-colors ${
                        isPlaying
                          ? ''
                          : isActive
                            ? 'bg-[var(--surface-muted)]'
                            : ''
                      }`}
                    >
                      <div className="flex items-start gap-3 sm:gap-4">
                        <span
                          aria-hidden="true"
                          className={`font-mono text-xs tabular-nums pt-3.5 w-6 shrink-0 select-none ${
                            isPlaying || isActive
                              ? 'text-[var(--accent-text)] font-semibold'
                              : 'text-[var(--ink-muted)]'
                          }`}
                        >
                          {String(sIdx + 1).padStart(2, '0')}
                        </span>

                        <div className="min-w-0 flex-1 space-y-2.5">
                          {s.speaker && (
                            <div className="text-xs font-semibold text-[var(--ink-secondary-text)] font-hanzi">
                              {formatScript(s.speaker, scriptMode)}：
                            </div>
                          )}

                          {/* Selectable tokens with ruby Pinyin + karaoke running box */}
                          <div
                            ref={(el) => {
                              sentenceTokensRef.current[s.id] = el;
                            }}
                            className={`relative flex flex-wrap items-end gap-x-1 gap-y-2 font-editorial-zh leading-[1.9] ${readerTextClass}`}
                          >
                            {isPlaying && activeTokenIdx >= 0 && overlayRect && (
                              <span
                                aria-hidden="true"
                                data-testid="reader-running-box"
                                className="reader-running-box"
                                style={{
                                  transform: `translate3d(${overlayRect.left}px, ${overlayRect.top}px, 0)`,
                                  width: overlayRect.width,
                                  height: overlayRect.height,
                                }}
                              />
                            )}
                            {s.tokens.map((tok, idx) => {
                              const displayText = convertedTexts[idx] ?? tok.text;
                              if (tok.source === 'punct') {
                                return (
                                  <span
                                    key={idx}
                                    className="relative z-[1] text-[var(--ink-muted)] select-text pb-0.5"
                                  >
                                    {displayText}
                                  </span>
                                );
                              }

                              const showPy = shouldShowPinyin(
                                settings.pinyinMode,
                                tok,
                                visibilityState
                              );
                              const isNewWord =
                                tok.source === 'book5-new' || tok.source === 'book5-reading';
                              const isSelected = selectedToken?.token === tok;
                              const isSpoken = isPlaying && activeTokenIdx === idx;

                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  data-token-idx={idx}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveSentenceId(s.id);
                                    void handleTapToken(tok);
                                  }}
                                  aria-current={isSpoken ? 'true' : undefined}
                                  aria-pressed={isSelected}
                                  aria-label={`${displayText}${tok.pinyin ? `, ${tok.pinyin}` : ''}${tok.sandhi ? `, spoken ${tok.sandhi}` : ''}`}
                                  title={
                                    tok.sandhi
                                      ? `Tone sandhi: ${tok.pinyin} → ${tok.sandhi}`
                                      : undefined
                                  }
                                  className={`group relative z-[1] inline-flex flex-col items-center min-w-[44px] min-h-[44px] justify-center px-1 py-0.5 rounded-[8px] cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]'
                                      : 'hover:bg-[var(--surface-muted)]'
                                  }`}
                                >
                                  <ToneColoredPinyin
                                    pinyin={tok.pinyin}
                                    tones={tok.tones}
                                    text={tok.text}
                                    enabled={settings.toneColors}
                                    className={`text-[0.6875rem] leading-none mb-1 min-h-[13px] ${
                                      showPy || isSelected
                                        ? 'opacity-100'
                                        : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                                    } ${settings.toneColors ? '' : 'text-[var(--ink-muted)]'}`}
                                  />
                                  <span
                                    className={`leading-tight ${
                                      tok.sandhi
                                        ? 'underline decoration-dotted decoration-[var(--accent-fill)] underline-offset-4'
                                        : isNewWord
                                          ? 'underline decoration-[var(--ink-muted)] decoration-1 underline-offset-4'
                                          : ''
                                    }`}
                                  >
                                    <ToneColoredWord
                                      text={displayText}
                                      tones={tok.tones}
                                      enabled={hanziToneColorsEnabled}
                                    />
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          {showTr && (
                            <p className="text-sm text-[var(--ink-secondary-text)] border-l-2 border-[var(--divider)] pl-3 py-0.5 leading-relaxed">
                              {s.translation}
                            </p>
                          )}

                          {/* Per-sentence actions: primary Listen always visible; secondary revealed on active/focus/selected/recorded */}
                          <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-[var(--ink-muted)]">
                            <div className="flex flex-wrap items-center gap-0.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handlePlaySentence(s);
                                }}
                                className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] font-medium cursor-pointer transition-colors ${
                                  isPlaying
                                    ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold'
                                    : 'hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                                }`}
                              >
                                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Listen</span>
                              </button>

                              <div
                                className={`flex flex-wrap items-center gap-0.5 transition-opacity duration-[var(--dur-fast)] ${
                                  isActive ||
                                  isPlaying ||
                                  isLooping ||
                                  listeningForId === s.id ||
                                  recordedAudio
                                    ? 'opacity-100'
                                    : 'opacity-100 sm:opacity-0 sm:group-hover/sentence:opacity-100 sm:group-focus-within/sentence:opacity-100'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleToggleLoop(s);
                                  }}
                                  aria-pressed={isLooping}
                                  className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] font-medium cursor-pointer transition-colors ${
                                    isLooping
                                      ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold'
                                      : 'hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                                  }`}
                                >
                                  <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{isLooping ? 'Looping' : 'A-B Loop'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleToggleRecord(s.id);
                                  }}
                                  aria-pressed={recordingForId === s.id}
                                  className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] font-medium cursor-pointer transition-colors ${
                                    recordingForId === s.id
                                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)] font-semibold'
                                      : 'hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                                  }`}
                                >
                                  <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{recordingForId === s.id ? 'Stop' : 'Shadow'}</span>
                                </button>
                                {asrSupported && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleCheckPronunciation(s);
                                    }}
                                    aria-pressed={listeningForId === s.id}
                                    className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] font-medium cursor-pointer transition-colors ${
                                      listeningForId === s.id
                                        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)] font-semibold'
                                        : 'hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                                    }`}
                                  >
                                    <span>
                                      {listeningForId === s.id
                                        ? 'Stop listening'
                                        : 'Pronunciation'}
                                    </span>
                                  </button>
                                )}
                                {isPlaying && timingSource === 'manifest' && (
                                  <span className="px-2 py-0.5 rounded-[6px] bg-[var(--jade-soft)] text-[var(--jade-text)] text-xs font-medium">
                                    Word-aligned
                                  </span>
                                )}
                                {recordedAudio && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      playSessionRecording(s.id, recordedAudio);
                                    }}
                                    className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] bg-[var(--amber-soft)] text-[var(--amber-text)] text-xs font-semibold cursor-pointer"
                                  >
                                    <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                                    <span>
                                      {playingRecordedId === s.id ? 'Playing take…' : 'Play Mine'}
                                    </span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {!showAllTranslations && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setRevealedIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(s.id)) next.delete(s.id);
                                    else next.add(s.id);
                                    return next;
                                  });
                                }}
                                className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] text-xs font-medium cursor-pointer transition-colors"
                              >
                                {showTr ? (
                                  <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                <span>{showTr ? 'Hide English' : 'Translate'}</span>
                              </button>
                            )}
                          </div>

                          {renderPronunciationResult(s.id)}
                          {renderSavedClips(s.id)}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* Visible end-of-passage completion & continuation bar */}
          {(!inParts || activePart?.id === parts.at(-1)?.id) && <section
            data-reading-completion="true"
            aria-label="Reading completion and next steps"
            className="rounded-[16px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <StudyExpression context="reading" scriptMode={scriptMode} />

              <div className="shrink-0">
                {canMarkRead && isLessonRead ? (
                  <div className="inline-flex items-center gap-2 min-h-[44px] px-2" role="status">
                    <SealStamp
                      label="已读"
                      scriptMode={scriptMode}
                      ariaLabel="Lesson marked read"
                      size="md"
                      animate={justMarkedRead}
                    />
                    <span className="text-xs font-medium text-[var(--ink-secondary-text)]">
                      Read
                    </span>
                  </div>
                ) : canMarkRead && !inParts && visibleItems.length > 0 ? (
                  <Button
                    variant="primary"
                    size="sm"
                    busy={markingRead}
                    busyLabel="Saving…"
                    onClick={() => void handleMarkLessonRead()}
                    leadingIcon={<Check className="w-3.5 h-3.5" aria-hidden="true" />}
                  >
                    Mark lesson read
                  </Button>
                ) : !inParts && register !== 'main' && parts.length > 0 ? (
                  parts.every(({ id }) => completedIds.has(id)) ? (
                    <span role="status" className="text-sm text-[var(--ink-muted)]">Section complete</span>
                  ) : (
                    <Button variant="primary" size="sm" onClick={() => completeParts(parts.map(({ id }) => id))}>
                      Mark section complete
                    </Button>
                  )
                ) : null}
              </div>
            </div>

            {readError && (
              <InlineNotice tone="danger" role="alert">
                {readError}
              </InlineNotice>
            )}

            <div className="border-t border-[var(--divider)] pt-3 flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  onOpenHanziLab
                    ? onOpenHanziLab(lesson.id)
                    : onOpenInHanziLab(lesson.hanzi[0]?.char ?? '超', lesson.id)
                }
                trailingIcon={<ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                Continue to Hanzi Lab
              </Button>
              {onOpenWorkshop && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenWorkshop(lesson.id)}
                >
                  Try 造句 Workshop
                </Button>
              )}
              {(onOpenQuiz || (lesson.number === 12 && onOpenFinalReview)) && (
                <Button
                  variant="quiet"
                  size="sm"
                  leadingIcon={<ListChecks className="w-3.5 h-3.5" aria-hidden="true" />}
                  onClick={() =>
                    lesson.number === 12
                      ? onOpenFinalReview
                        ? onOpenFinalReview()
                        : onOpenQuiz?.('final-review')
                      : onOpenQuiz?.(lesson.id)
                  }
                >
                  {lesson.number === 12 ? 'Final Review' : 'Take Lesson Quiz'}
                </Button>
              )}
            </div>
          </section>}

          {/* End-of-lesson completion & collapsed reference disclosure */}
          <div className="border-t border-[var(--divider)] pt-2 space-y-2">
            <DisclosureRow
              title="Lesson reference"
              subtitle={`${lesson.hanzi.length} ${formatScript('生字', scriptMode)} · ${lesson.vocab.length} ${formatScript('词语', scriptMode)} · Bridge`}
              badge={
                isLessonRead ? (
                  <SealStamp
                    label="已读"
                    scriptMode={scriptMode}
                    ariaLabel="Lesson marked read"
                    size="sm"
                    animate={justMarkedRead}
                  />
                ) : undefined
              }
            >
              <section
                aria-label="End-of-lesson reference sheet"
                className="space-y-5 pt-2"
              >
                {/* Header & Completion Actions */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="font-songti text-lg font-semibold text-[var(--ink)]">
                      {formatScript('课后生字 · 词语 · 句子', scriptMode)}
                    </h3>
                    <div className="text-xs text-[var(--ink-muted)] flex flex-wrap items-center gap-2">
                      <span>{lessonBridge.b14SharePct}% Books 1–4 foundation</span>
                      {lessonBridge.flaggedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setRefTab('bridge')}
                          className="min-h-[32px] px-2 rounded-[6px] bg-[var(--amber-soft)] text-[var(--amber-text)] text-xs font-semibold cursor-pointer"
                        >
                          {formatCount(lessonBridge.flaggedCount)} flagged
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {allLessonEnrolled ? (
                      <span
                        role="status"
                        className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-[10px] bg-[var(--jade-soft)] text-[var(--jade-text)] text-xs font-semibold"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>All enrolled</span>
                      </span>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        busy={enrollingLesson}
                        busyLabel="Enrolling…"
                        onClick={() => void handleEnrollLesson()}
                        leadingIcon={<Plus className="w-3.5 h-3.5" />}
                      >
                        Enroll Lesson
                      </Button>
                    )}

                    {canMarkRead && isLessonRead ? (
                      <div className="inline-flex items-center gap-2 min-h-[44px] px-2" role="status">
                        <SealStamp
                          label="已读"
                          scriptMode={scriptMode}
                          ariaLabel="Lesson marked read"
                          size="md"
                          animate={justMarkedRead}
                        />
                        <span className="text-xs text-[var(--ink-muted)]">Read</span>
                      </div>
                    ) : canMarkRead ? (
                      <Button
                        variant="primary"
                        size="sm"
                        busy={markingRead}
                        busyLabel="Saving…"
                        onClick={() => void handleMarkLessonRead()}
                        leadingIcon={<Check className="w-3.5 h-3.5" />}
                      >
                        Mark Lesson Read
                      </Button>
                    ) : null}
                  </div>
                </div>

                {enrollNotice && !allLessonEnrolled && (
                  <p role="status" className="text-xs text-[var(--jade-text)] font-medium">
                    {enrollNotice}
                  </p>
                )}

                {/* 4 Reference Tabs */}
                <SegmentedControl
                  ariaLabel="Lesson reference tabs"
                  mode="underline"
                  semantics="tabs"
                  value={refTab}
                  onChange={setRefTab}
                  options={[
                    {
                      id: 'hanzi',
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="font-hanzi">{formatScript('生字', scriptMode)}</span>
                          <span className="font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                            {lesson.hanzi.length + lesson.readingHanzi.length}
                          </span>
                        </span>
                      ),
                    },
                    {
                      id: 'vocab',
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="font-hanzi">{formatScript('词语', scriptMode)}</span>
                          <span className="font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                            {lesson.vocab.length + lesson.readingVocab.length}
                          </span>
                        </span>
                      ),
                    },
                    {
                      id: 'sentences',
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="font-hanzi">{formatScript('句子', scriptMode)}</span>
                          <span className="font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                            {lesson.keySentences.length}
                          </span>
                        </span>
                      ),
                    },
                    {
                      id: 'bridge',
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="font-hanzi">
                            {formatScript('温故', scriptMode)} Z1–Z4
                          </span>
                          <span className="font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                            {lessonBridge.uniqueB14Chars.length}
                          </span>
                        </span>
                      ),
                    },
                  ]}
                />

                {/* Tab Panel: 生字 Characters */}
                {refTab === 'hanzi' && (
                  <div className="space-y-5">
                    {[
                      {
                        label: `${formatScript('课文生字', scriptMode)} · Main Characters`,
                        items: lesson.hanzi,
                      },
                      ...(lesson.readingHanzi.length > 0
                        ? [
                            {
                              label: `${formatScript('阅读生字', scriptMode)} · Reading Characters`,
                              items: lesson.readingHanzi,
                            },
                          ]
                        : []),
                    ].map((group) => (
                      <div key={group.label} className="space-y-2.5">
                        <div className="text-xs font-medium text-[var(--ink-muted)] font-hanzi">
                          {group.label}
                        </div>
                        <div className="divide-y divide-[var(--divider)] rounded-[14px] bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
                          {group.items.map((h) => {
                            const lexId = getHanziLexemeId(h);
                            const inFsrs = recordMap.has(lexId);
                            const displayChar = formatScript(h.char, scriptMode);
                            const showTradHint = h.traditional && h.traditional !== h.char;

                            return (
                              <div
                                key={`${group.label}-${lexId}`}
                                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                              >
                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                  <div className="w-11 h-11 rounded-[10px] bg-[var(--bg)] border border-[var(--divider)] flex items-center justify-center shrink-0 font-kaiti text-2xl text-[var(--ink)]">
                                    {displayChar}
                                  </div>
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex flex-wrap items-baseline gap-2">
                                      <span
                                        lang="zh-Latn"
                                        className={`font-pinyin text-sm font-medium ${
                                          settings.toneColors
                                            ? `tone-${h.tone}`
                                            : 'text-[var(--accent-text)]'
                                        }`}
                                      >
                                        {h.pinyin}
                                      </span>
                                      {showTradHint && (
                                        <span className="text-xs font-hanzi text-[var(--ink-muted)]">
                                          繁 {h.traditional}
                                        </span>
                                      )}
                                      <span className="text-xs text-[var(--ink-muted)] font-hanzi">
                                        {h.radical} · {h.radicalName}
                                      </span>
                                    </div>
                                    <p className="text-xs text-[var(--ink-secondary-text)] leading-snug">
                                      {h.gloss}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      playAuxiliaryAudio({
                                        text: h.char,
                                        voice,
                                        rate,
                                        expectedPinyin: h.pinyin,
                                        tones: [h.tone],
                                        lexemeId: lexId,
                                        preferNeural: true,
                                        strictCompleteWord: true,
                                      })
                                    }
                                    aria-label={`Play pronunciation of ${h.char}`}
                                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-[8px] hover:bg-[var(--surface-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                                  >
                                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                  {inFsrs ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-[var(--jade-soft)] text-[var(--jade-text)] text-xs font-medium">
                                      <Check className="w-3 h-3" aria-hidden="true" />
                                      <span>In Review</span>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void handleEnrollLexeme(lexId)}
                                      className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)] text-xs font-semibold cursor-pointer hover:bg-[var(--surface-muted)] transition-colors"
                                    >
                                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>Add</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onOpenInHanziLab(h.char, lesson.id)}
                                    aria-label={`Open ${h.char} in Hanzi Lab`}
                                    className="min-h-[44px] px-2.5 inline-flex items-center gap-1 rounded-[8px] text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                                  >
                                    <span>Lab</span>
                                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Tab Panel: 词语 Words */}
                {refTab === 'vocab' && (
                  <div className="space-y-5">
                    {[
                      {
                        label: `${formatScript('课文词语', scriptMode)} · Core Vocabulary`,
                        items: lesson.vocab,
                      },
                      ...(lesson.readingVocab.length > 0
                        ? [
                            {
                              label: `${formatScript('阅读词语', scriptMode)} · Reading Vocabulary`,
                              items: lesson.readingVocab,
                            },
                          ]
                        : []),
                    ].map((group) => (
                      <div key={group.label} className="space-y-2">
                        <div className="text-xs font-medium text-[var(--ink-muted)] font-hanzi">
                          {group.label}
                        </div>
                        <div className="divide-y divide-[var(--divider)] rounded-[14px] bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
                          {group.items.map((v) => {
                            const inFsrs = recordMap.has(v.id);
                            const displayWord = formatScript(v.word, scriptMode);

                            return (
                              <div
                                key={v.id}
                                className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex flex-wrap items-baseline gap-2">
                                    <span className="font-songti text-base font-semibold text-[var(--ink)]">
                                      {displayWord}
                                    </span>
                                    <ToneColoredPinyin
                                      pinyin={v.pinyin}
                                      tones={v.tones}
                                      text={v.word}
                                      enabled={settings.toneColors}
                                      className={`text-xs ${
                                        settings.toneColors ? '' : 'text-[var(--ink-muted)]'
                                      }`}
                                    />
                                    <span className="text-xs text-[var(--ink-muted)]">{v.pos}</span>
                                  </div>
                                  <p className="text-xs text-[var(--ink-secondary-text)] leading-snug">
                                    {v.gloss}
                                  </p>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      playAuxiliaryAudio({
                                        text: v.word,
                                        voice,
                                        rate,
                                        expectedPinyin: v.pinyin,
                                        tones: v.tones,
                                        lexemeId: v.id,
                                        preferNeural: true,
                                        strictCompleteWord: true,
                                      })
                                    }
                                    aria-label={`Play pronunciation of ${v.word}`}
                                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-[8px] hover:bg-[var(--surface-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                                  >
                                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                  {inFsrs ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-[var(--jade-soft)] text-[var(--jade-text)] text-xs font-medium">
                                      <Check className="w-3 h-3" aria-hidden="true" />
                                      <span>In Review</span>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void handleEnrollLexeme(v.id)}
                                      className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)] text-xs font-semibold cursor-pointer hover:bg-[var(--surface-muted)] transition-colors"
                                    >
                                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>Add</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Tab Panel: 句子 Key Sentences */}
                {refTab === 'sentences' && (
                  <div className="divide-y divide-[var(--divider)] rounded-[14px] bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
                    {lesson.keySentences.map((ks) => {
                      const showTr = showAllTranslations || revealedRefSentenceIds.has(ks.id);
                      const isPlaying = playingSentenceId === ks.id;

                      return (
                        <div key={ks.id} className="px-4 py-3.5 space-y-2">
                          <InteractiveSentence
                            sentence={ks.tokens.map((t) => t.text).join('')}
                            preTokens={ks.tokens}
                            targetWord={lesson.hanzi[0]?.char}
                            lessonId={lesson.id}
                            scriptMode={scriptMode}
                            toneColors={settings.toneColors}
                            voiceGender={voice}
                            records={records}
                            onRefreshData={onRefreshData}
                            popoverMode="inline"
                            beforeAudio={interruptAllMedia}
                            showPinyin={ks.tokens.some(
                              (tok) =>
                                tok.source !== 'punct' &&
                                shouldShowPinyin(settings.pinyinMode, tok, visibilityState)
                            )}
                            translation={showTr ? ks.translation : undefined}
                            onOpenInHanziLab={onOpenInHanziLab}
                          />

                          <div className="flex flex-wrap items-center gap-1 text-xs text-[var(--ink-muted)]">
                            <button
                              type="button"
                              onClick={() => playAuxiliaryAudio({ text: sentencePlainText(ks), audioKey: ks.audioKey, voice, rate })}
                              className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] font-medium cursor-pointer transition-colors ${
                                isPlaying
                                  ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold'
                                  : 'hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Listen</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRevealedRefSentenceIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(ks.id)) next.delete(ks.id);
                                  else next.add(ks.id);
                                  return next;
                                });
                              }}
                              className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[8px] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] font-medium cursor-pointer transition-colors"
                            >
                              {showTr ? (
                                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              <span>{showTr ? 'Hide English' : 'Translate'}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Tab Panel: 温故 Z1–Z4 Bridge */}
                {refTab === 'bridge' && (
                  <div className="space-y-5">
                    <div className="rounded-[14px] bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="text-sm font-semibold text-[var(--ink)]">
                          Books 1–4 Foundation: {lessonBridge.b14SharePct}%
                        </div>
                        <div className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                          {formatCount(lessonBridge.b14Occurrences)} /{' '}
                          {formatCount(lessonBridge.totalHanziOccurrences)} occurrences
                        </div>
                      </div>

                      <ProgressLine
                        value={lessonBridge.b14SharePct}
                        max={100}
                        label="Books 1-4 character share in this lesson"
                        colorVar="--jade-fill"
                        size="normal"
                      />

                      <div className="flex flex-wrap gap-2">
                        {([1, 2, 3, 4] as const).map((bookNum) => (
                          <span
                            key={bookNum}
                            className="px-2.5 py-1 rounded-[8px] bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium tabular-nums text-[var(--ink-secondary-text)]"
                          >
                            Book {bookNum}: {formatCount(lessonBridge.b14ByBook[bookNum])}
                          </span>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                          {formatCount(lessonBridge.clearedCount)} known ·{' '}
                          {formatCount(lessonBridge.flaggedCount)} flagged ·{' '}
                          {formatCount(lessonBridge.unassessedCount)} unassessed
                        </span>
                        {onOpenDiagnostic && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => onOpenDiagnostic(lesson.id)}
                            trailingIcon={<ArrowRight className="w-3.5 h-3.5" />}
                          >
                            Check L{lesson.number} B1–4 Prereqs
                          </Button>
                        )}
                      </div>

                      {lessonBridge.flaggedChars.length > 0 && (
                        <div className="space-y-2 pt-2 border-t border-[var(--divider)]">
                          <div className="text-xs font-semibold text-[var(--amber-text)]">
                            Flagged Books 1–4 characters in this lesson:
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {lessonBridge.flaggedChars.map((ch) => (
                              <button
                                key={ch}
                                type="button"
                                onClick={() => {
                                  const charLexemeId = resolveCharacterLexemeId(ch);
                                  const charEntry = charLexemeId
                                    ? LEXEME_MAP.get(charLexemeId)
                                    : undefined;
                                  playAuxiliaryAudio({
                                    text: ch,
                                    voice,
                                    rate,
                                    ...(charEntry?.pinyin ? { expectedPinyin: charEntry.pinyin } : {}),
                                    ...(charEntry?.tones ? { tones: charEntry.tones } : {}),
                                    ...(charLexemeId ? { lexemeId: charLexemeId } : {}),
                                    preferNeural: true,
                                    strictCompleteWord: true,
                                  });
                                }}
                                className="min-h-[44px] px-3 rounded-[10px] bg-[var(--amber-soft)] border border-transparent hover:border-[var(--amber)] text-sm font-hanzi font-semibold text-[var(--amber-text)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                                aria-label={`Hear pronunciation of ${ch}`}
                              >
                                <span>{formatScript(ch, scriptMode)}</span>
                                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {lessonBridge.predecessors.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-[0.04em]">
                          Builds on Books 1–4
                        </div>
                        <div className="divide-y divide-[var(--divider)] rounded-[14px] bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
                          {lessonBridge.predecessors.map((p) => (
                            <div key={`${p.book}-${p.lesson}`} className="p-4 space-y-2">
                              <div className="flex flex-wrap items-baseline gap-2">
                                <span className="text-xs font-mono font-semibold text-[var(--ink-muted)] shrink-0">
                                  B{p.book}·L{p.lesson}
                                </span>
                                <span className="font-songti text-sm font-semibold text-[var(--ink)]">
                                  《{formatScript(p.lessonMeta?.title ?? '', scriptMode)}》
                                </span>
                                {p.lessonMeta?.titleEn && (
                                  <span className="text-xs text-[var(--ink-muted)]">
                                    {p.lessonMeta.titleEn}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[var(--ink-secondary-text)] leading-relaxed">
                                {p.connection}
                              </p>
                              {p.lessonMeta?.keySentence && (
                                <div className="rounded-[10px] bg-[var(--bg)] border border-[var(--divider)] px-3 py-2 flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="font-hanzi text-sm text-[var(--ink)]">
                                      {formatScript(p.lessonMeta.keySentence, scriptMode)}
                                    </div>
                                    {p.lessonMeta.keySentenceEn && (
                                      <div className="text-xs text-[var(--ink-muted)]">
                                        {p.lessonMeta.keySentenceEn}
                                      </div>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      playAuxiliaryAudio({
                                        text: p.lessonMeta!.keySentence!,
                                        voice,
                                        rate,
                                      })
                                    }
                                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-[8px] hover:bg-[var(--surface-muted)] text-[var(--accent-text)] shrink-0 cursor-pointer"
                                    aria-label={`Listen to ${p.lessonMeta.keySentence}`}
                                  >
                                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </DisclosureRow>

            <DisclosureRow title="Shadowing & pronunciation privacy">
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                Shadowing clips stay on this device in IndexedDB when “Save clips” is on (Settings)
                and are not included in JSON backups or WebDAV sync. Pronunciation checks use your
                browser&apos;s speech service (it may send audio to that service), are not available
                in every browser, and are rough hints, not graded scores.
              </p>
            </DisclosureRow>
          </div>
        </div>

        {/* Wide-desktop margin inspector (sticky, never shifts reading column) */}
        <aside
          aria-label="Word and Hanzi inspector"
          className="hidden xl:block xl:sticky xl:top-[calc(var(--safe-top)+5.5rem)] max-h-[calc(100dvh-var(--safe-top)-7.5rem)] overflow-y-auto overscroll-contain pt-2"
        >
          {inspectorProps ? (
            <div
              key={inspectorProps.selected.token.text}
              className="border-l border-[var(--divider)] pl-6 panel-reveal"
            >
              {renderWordInspectorContent(inspectorProps)}
            </div>
          ) : (
            <div className="border-l border-[var(--divider)] pl-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
                  Lesson Quick-Ref
                </div>
                <div
                  role="tablist"
                  aria-label="Lesson quick reference"
                  className="inline-flex items-center gap-0.5 rounded-[10px] bg-[var(--surface-muted)] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={quickRefTab === 'hanzi'}
                    tabIndex={quickRefTab === 'hanzi' ? 0 : -1}
                    onKeyDown={(event) => handleRovingTabKeyDown(event, ['hanzi', 'vocab'], quickRefTab,
                      (next) => setQuickRefTab(next === 'hanzi' ? 'hanzi' : 'vocab'))}
                    onClick={() => setQuickRefTab('hanzi')}
                    className={`min-h-[44px] px-3 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
                      quickRefTab === 'hanzi'
                        ? 'bg-[var(--surface)] text-[var(--accent-text)] font-semibold shadow-[var(--shadow-subtle)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    生字
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={quickRefTab === 'vocab'}
                    tabIndex={quickRefTab === 'vocab' ? 0 : -1}
                    onKeyDown={(event) => handleRovingTabKeyDown(event, ['hanzi', 'vocab'], quickRefTab,
                      (next) => setQuickRefTab(next === 'hanzi' ? 'hanzi' : 'vocab'))}
                    onClick={() => setQuickRefTab('vocab')}
                    className={`min-h-[44px] px-3 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
                      quickRefTab === 'vocab'
                        ? 'bg-[var(--surface)] text-[var(--accent-text)] font-semibold shadow-[var(--shadow-subtle)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    词语
                  </button>
                </div>
              </div>
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                Tap any word in the passage for its reading, tone sandhi, and character breakdown —
                or scan this lesson&apos;s key vocabulary here.
              </p>

              {quickRefTab === 'hanzi' ? (
                <div role="tabpanel" aria-label="Lesson 生字" className="border-t border-[var(--divider)] pt-2">
                  {lesson.hanzi.length === 0 ? (
                    <p className="text-xs text-[var(--ink-muted)] py-3">No new characters listed for this lesson.</p>
                  ) : (
                    <ul className="divide-y divide-[var(--divider)]">
                      {lesson.hanzi.map((h) => (
                        <li key={`quick-hanzi-${h.char}`}>
                          <button
                            type="button"
                            onClick={() => onOpenInHanziLab(h.char, lesson.id)}
                            aria-label={`Open ${h.char} in Hanzi Lab`}
                            className="w-full min-h-[44px] flex items-center gap-2.5 py-1.5 text-left rounded-[8px] hover:bg-[var(--surface-muted)] transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                          >
                            <span
                              lang="zh-Hans"
                              className="font-hanzi text-xl leading-none font-medium text-[var(--ink)] w-7 text-center shrink-0"
                            >
                              <ToneColoredWord
                                text={formatScript(h.char, scriptMode)}
                                tones={[h.tone]}
                                enabled={hanziToneColorsEnabled}
                              />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span lang="zh-Latn" className="font-pinyin text-xs text-[var(--accent-text)] block truncate">
                                {h.pinyin}
                              </span>
                              <span className="text-xs text-[var(--ink-secondary-text)] block truncate">
                                {h.gloss}
                              </span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <div role="tabpanel" aria-label="Lesson 词语" className="border-t border-[var(--divider)] pt-2">
                  {lesson.vocab.length === 0 ? (
                    <p className="text-xs text-[var(--ink-muted)] py-3">No vocabulary listed for this lesson.</p>
                  ) : (
                    <ul className="divide-y divide-[var(--divider)]">
                      {lesson.vocab.map((v) => {
                        const target = Array.from(v.word).map(ch => getHanziInLesson(lesson.id, ch)).find(Boolean);
                        return (
                        <li key={`quick-vocab-${v.id}`}>
                          <button
                            type="button"
                            onClick={() => target
                              ? onOpenInHanziLab(target.char, target.lessonId)
                              : playAuxiliaryAudio({
                                  text: v.word,
                                  voice,
                                  rate,
                                  expectedPinyin: v.pinyin,
                                  tones: v.tones,
                                  lexemeId: v.id,
                                  preferNeural: true,
                                  strictCompleteWord: true,
                                })}
                            aria-label={target ? `Open ${target.char} from ${v.word} in Hanzi Lab` : `Listen to ${v.word}`}
                            className="w-full min-h-[44px] flex items-center gap-2.5 py-1.5 text-left rounded-[8px] hover:bg-[var(--surface-muted)] transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                          >
                            <span
                              lang="zh-Hans"
                              className="font-hanzi text-base leading-tight font-medium text-[var(--ink)] w-14 text-left shrink-0 break-all"
                            >
                              <ToneColoredWord
                                text={formatScript(v.word, scriptMode)}
                                tones={v.tones}
                                enabled={hanziToneColorsEnabled}
                              />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span lang="zh-Latn" className="font-pinyin text-xs text-[var(--accent-text)] block truncate">
                                {v.pinyin}
                              </span>
                              <span className="text-xs text-[var(--ink-secondary-text)] block truncate">
                                {v.gloss}
                              </span>
                            </span>
                            {!target && <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />}
                          </button>
                        </li>
                      )
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Measured floating Audio Controller (only persistent floating control in Reader) */}
      {visibleItems.length > 0 && targetSentence && (
        <AudioController
          isAudioActive={isAudioActive}
          isTargetLooping={isTargetLooping}
          isTargetRecording={isTargetRecording}
          rate={rate}
          currentIndex={targetIdx}
          totalCount={visibleItems.length}
          onTogglePlayAll={() => (isAudioActive ? stopPlayback() : void handlePlayAll())}
          onToggleLoop={() => void handleToggleLoop(targetSentence)}
          onSelectRate={setRate}
          onCycleSpeed={cycleSpeed}
          onToggleRecord={() => void handleToggleRecord(targetSentence.id)}
        />
      )}

      {/* Responsive mobile/tablet inspector sheet (only mounted below xl) */}
      {!isXlDesktop && inspectorProps && (
        <WordInspectorSheet open={Boolean(selectedToken)} {...inspectorProps} />
      )}
    </div>
  );
}
