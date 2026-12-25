import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Languages,
  ListChecks,
  Mic,
  Play,
  Plus,
  Repeat,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { handleRovingTabKeyDown } from '../components/AccessibleTabs.tsx';
import { LessonPicker } from '../components/LessonPicker.tsx';
import { PoetryRecitationView } from '../components/PoetryRecitationView.tsx';
import { SealStamp } from '../components/SealStamp.tsx';
import { ToneColoredPinyin, ToneColoredWord } from '../components/ToneText.tsx';
import {
  getHanziInLesson,
  getHanziLexemeId,
  getLessonById,
  HANZI_BY_CHAR,
  LEXEME_MAP,
  resolveCharacterLexemeId,
  resolveLexemeId,
} from '../data/curriculum.ts';
import { LESSON7_POEMS, type PoemMeta } from '../data/poetryParaphrases.ts';
import {
  getLessonIllustrations,
  type LessonIllustration,
} from '../data/lessonIllustrations.ts';
import {
  buildTextbookVisibilityState,
  getLessonBridgeStats,
  getPolyphoneEvolution,
  getTokenProvenance,
  type TokenProvenanceKind,
} from '../data/zhongwenBridge.ts';
import {
  createShadowingRecorder,
  playMandarinAudio,
  stopAllAudio,
  type AudioProgressInfo,
  type ShadowingRecorder,
  type VoiceGender,
} from '../lib/audio.ts';
import {
  db,
  deleteShadowingClip,
  enrollLexemeIfMissing,
  enrollLessonIntoFsrs,
  getShadowingClipsForLesson,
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
import type { StudyRecord } from '../lib/fsrs.ts';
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
  switchReaderMediaScope,
} from '../lib/readerMediaSession.ts';
import { convertTokensToScript, formatScript, toTraditional, type ScriptMode } from '../lib/scriptConverter.ts';
import type { HanziItem, Sentence, TextToken } from '../types/curriculum.ts';

type RegisterTab = 'main' | 'dialogue' | 'reading' | 'adult';

interface ReaderPageProps {
  initialLessonId?: string;
  records: StudyRecord[];
  prereqs: PrereqStatusRecord[];
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onRefreshData: () => void;
  onOpenInHanziLab: (char: string, lessonId: string) => void;
  onOpenQuiz?: (lessonId: string) => void;
  onOpenDiagnostic?: (lessonId: string) => void;
  onLessonChange?: (lessonId: string) => void;
}

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

function provenanceBadgeClass(kind: TokenProvenanceKind): string {
  switch (kind) {
    case 'book1-4':
      return 'bg-[var(--jade-soft)] text-[var(--jade-text)]';
    case 'book5-current':
      return 'bg-[var(--seal-soft)] text-[var(--seal-text)]';
    case 'book5-upcoming':
    case 'extension':
      return 'bg-[var(--amber-soft)] text-[var(--amber-text)]';
    default:
      return 'bg-[var(--surface-muted)] text-[var(--ink-muted)]';
  }
}

const SPEED_OPTIONS = [0.75, 1.0, 1.15] as const;

const formatSpeedLabel = (val: number) => `${val === 1 ? '1.0' : val}×`;

const FONT_SIZE_OPTIONS = [
  { id: 'sm' as const, label: 'A−', pxLabel: '20px', textClass: 'text-[20px]' },
  { id: 'md' as const, label: 'A', pxLabel: '22px', textClass: 'text-[22px]' },
  { id: 'lg' as const, label: 'A+', pxLabel: '26px', textClass: 'text-[26px]' },
];

const PINYIN_MODES: Array<{ id: PinyinMode; label: string }> = [
  { id: 'textbook', label: 'Book 5 (生字 + Flagged)' },
  { id: 'adaptive', label: 'Unmastered Only' },
  { id: 'new-only', label: 'New 生字 Only' },
  { id: 'full', label: 'All' },
  { id: 'off', label: 'Off' },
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
  items: Array<{ sentence: Sentence; index: number }>;
}

function groupSentencesIntoParagraphs(
  sentences: Sentence[],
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
  const layoutClass =
    variant === 'float-portrait'
      ? 'sm:float-right sm:ml-6 sm:mb-4 sm:w-[215px] md:w-[245px] max-w-[260px] mx-auto mb-5'
      : variant === 'centered'
        ? 'max-w-[500px] mx-auto my-5'
        : 'w-full';

  return (
    <figure
      className={`rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2 ${layoutClass}`}
    >
      <img
        src={plate.src}
        alt={plate.alt}
        width={plate.width}
        height={plate.height}
        loading="lazy"
        onLoad={onImageLoad}
        className="w-full h-auto rounded-lg object-contain dark:brightness-90 dark:contrast-105"
      />
      <figcaption className="mt-1.5 text-center text-[0.6875rem] text-[var(--ink-muted)] font-hanzi leading-snug">
        {formatScript(plate.captionZh, scriptMode)} · {plate.captionEn}
      </figcaption>
    </figure>
  );
}

export function ReaderPage({
  initialLessonId = 'lesson-1',
  records,
  prereqs,
  settings,
  onUpdateSettings,
  onRefreshData,
  onOpenInHanziLab,
  onOpenQuiz,
  onOpenDiagnostic,
  onLessonChange,
}: ReaderPageProps) {
  const [lessonId, setLessonId] = useState(initialLessonId);
  const [register, setRegister] = useState<RegisterTab>('main');
  const [showAllTranslations, setShowAllTranslations] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [rate, setRate] = useState(1.0);
  const [voice, setVoice] = useState<VoiceGender>(settings.voiceGender);
  const [aaOpen, setAaOpen] = useState(false);
  const [forceProseOnLesson7, setForceProseOnLesson7] = useState(false);
  const [selectedPoemId, setSelectedPoemId] = useState<PoemMeta['id']>('youziyin');
  const [activeSentenceId, setActiveSentenceId] = useState<string | null>(null);
  const [refTab, setRefTab] = useState<'hanzi' | 'vocab' | 'sentences' | 'bridge'>('hanzi');
  const [isLessonRead, setIsLessonRead] = useState(false);
  const [justMarkedRead, setJustMarkedRead] = useState(false);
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

  const [selectedToken, setSelectedToken] = useState<{
    token: TextToken;
    lexemeId?: string;
    tapNotice?: string;
  } | null>(null);
  const [expandedOriginChar, setExpandedOriginChar] = useState<string | null>(null);

  useEffect(() => {
    setExpandedOriginChar(null);
  }, [selectedToken]);

  // Shadowing local recorder state
  const recorderRef = useRef<ShadowingRecorder | null>(null);
  const [recordingForId, setRecordingForId] = useState<string | null>(null);
  const [recordedUrls, setRecordedUrls] = useState<Record<string, string>>({});
  const [micError, setMicError] = useState<string | null>(null);
  const [savedClips, setSavedClips] = useState<ShadowingClipRecord[]>([]);
  const [listeningForId, setListeningForId] = useState<string | null>(null);
  const [pronResults, setPronResults] = useState<Record<string, PronunciationResult>>({});
  const [asrSupported, setAsrSupported] = useState(false);
  const [timingSource, setTimingSource] = useState<string | null>(null);
  const recognizerRef = useRef<SpeechRecognizer | null>(null);
  const asrRunRef = useRef(0);
  const recordedUrlsRef = useRef<Record<string, string>>({});
  const recordedTakeIdRef = useRef<Record<string, number>>({});
  const mediaCtxRef = useRef(createReaderMediaContext(initialLessonId, 'main', 'youziyin'));
  const loopActiveRef = useRef<string | null>(null);
  const playAllActiveRef = useRef(false);

  const reloadClipsForLesson = useCallback(async () => {
    try {
      setSavedClips(await getShadowingClipsForLesson(lessonId));
    } catch {
      setSavedClips([]);
    }
  }, [lessonId]);

  useEffect(() => {
    setLessonId(initialLessonId);
  }, [initialLessonId]);

  useEffect(() => {
    setForceProseOnLesson7(false);
    setJustMarkedRead(false);
    setEnrollNotice(null);
    setRevealedRefSentenceIds(new Set());
  }, [lessonId]);

  // Check whether the user has already stamped this lesson as read
  useEffect(() => {
    let cancelled = false;
    db.reviewLogs
      .where('lexemeId')
      .equals(`read-complete-${lessonId}`)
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
  }, [lessonId]);

  useEffect(() => {
    recordedUrlsRef.current = recordedUrls;
  }, [recordedUrls]);

  useEffect(() => {
    recorderRef.current = createShadowingRecorder((reason) => {
      setRecordingForId(null);
      setMicError(reason);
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
      recorderRef.current?.cancel();
      Object.values(recordedUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
      recordedUrlsRef.current = {};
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

  // Dismiss typography popover or word inspector with Escape
  useEffect(() => {
    if (!aaOpen && !selectedToken) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (aaOpen) {
        setAaOpen(false);
      } else if (selectedToken) {
        setSelectedToken(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aaOpen, selectedToken]);

  const lesson = getLessonById(lessonId);

  const sentences: Sentence[] = useMemo(() => {
    switch (register) {
      case 'dialogue':
        return lesson.dialogue;
      case 'reading':
        return lesson.readingText;
      case 'adult':
        return lesson.adultDialogue;
      default:
        return lesson.mainText;
    }
  }, [lesson, register]);

  // Cancel active playback, recording & ASR whenever lesson/register/poem switches (F-15).
  useEffect(() => {
    const { context, changed } = switchReaderMediaScope(mediaCtxRef.current, {
      lessonId,
      register,
      selectedPoemId:
        lessonId === 'lesson-7' && (register === 'main' || register === 'reading') && !forceProseOnLesson7
          ? selectedPoemId
          : null,
    });
    if (!changed) return;
    mediaCtxRef.current = context;
    playRunRef.current += 1;
    playAllActiveRef.current = false;
    loopActiveRef.current = null;
    stopAllAudio();
    setIsPlayingAll(false);
    setPlayingSentenceId(null);
    setLoopSentenceId(null);
    setSpokenToken(null);
    asrRunRef.current += 1;
    recognizerRef.current?.abort();
    setListeningForId(null);
    recorderRef.current?.cancel();
    setRecordingForId(null);
  }, [lessonId, register, selectedPoemId, forceProseOnLesson7]);

  useEffect(() => {
    setActiveSentenceId((prev) => {
      if (prev && sentences.some((s) => s.id === prev)) return prev;
      return sentences[0]?.id ?? null;
    });
  }, [sentences]);

  const visibilityState = useMemo(() => {
    const prereqKnownChars = new Set<string>();
    const prereqNeedsReviewChars = new Set<string>();
    for (const p of prereqs) {
      if (p.status === 'known') prereqKnownChars.add(p.char);
      if (p.status === 'needs-review') prereqNeedsReviewChars.add(p.char);
    }
    const masteredLexemeIds = new Set<string>();
    for (const r of records) {
      if (r.fsrsCard.stability >= 3.0) {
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

  const stopPlayback = () => {
    playRunRef.current += 1;
    playAllActiveRef.current = false;
    loopActiveRef.current = null;
    stopAllAudio();
    setIsPlayingAll(false);
    setPlayingSentenceId(null);
    setLoopSentenceId(null);
    setSpokenToken(null);
    setTimingSource(null);
  };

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
      readerView === 'book' &&
      !(lessonId === 'lesson-7' && (register === 'main' || register === 'reading') && !forceProseOnLesson7);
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
    forceProseOnLesson7,
  ]);

  // During Play All, keep the active sentence comfortably in view above the floating pill
  useEffect(() => {
    if (!playingSentenceId) return;
    const el =
      readerView === 'book'
        ? sentenceInlineRef.current[playingSentenceId]
        : sentenceArticleRef.current[playingSentenceId];
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const topBand = 132;
    const bottomBand = 148;
    if (rect.top < topBand || rect.bottom > window.innerHeight - bottomBand) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    }
  }, [playingSentenceId, readerView]);

  const handlePlaySentence = async (s: Sentence) => {
    const runId = playRunRef.current + 1;
    playRunRef.current = runId;
    playAllActiveRef.current = false;
    setIsPlayingAll(false);
    loopActiveRef.current = null;
    setLoopSentenceId(null);
    setActiveSentenceId(s.id);

    beginSentenceKaraoke(s);
    setMicError(null);
    let failed = false;
    const text = sentencePlainText(s);
    await playMandarinAudio({
      text,
      audioKey: s.audioKey,
      voice,
      rate,
      onProgress: progressHandlerFor(s, runId),
      onError: (_code, msg) => {
        failed = true;
        setMicError(msg);
      },
    });
    if (!failed && playRunRef.current === runId) {
      await logStudyActivity(`read-${s.id}`, 'input', Math.max(4, Math.round(text.length * 0.4)));
      onRefreshData();
    }
    if (playRunRef.current === runId) {
      setPlayingSentenceId(null);
      setSpokenToken(null);
    }
  };

  const handleToggleLoop = async (s: Sentence) => {
    if (loopSentenceId === s.id) {
      stopPlayback();
      return;
    }

    const runId = playRunRef.current + 1;
    playRunRef.current = runId;
    playAllActiveRef.current = false;
    setIsPlayingAll(false);
    loopActiveRef.current = s.id;
    setLoopSentenceId(s.id);
    setActiveSentenceId(s.id);
    setMicError(null);
    let aborted = false;
    const text = sentencePlainText(s);

    while (loopActiveRef.current === s.id && playRunRef.current === runId) {
      beginSentenceKaraoke(s);
      await playMandarinAudio({
        text,
        audioKey: s.audioKey,
        voice,
        rate,
        onProgress: progressHandlerFor(s, runId),
        onError: (_code, msg) => {
          aborted = true;
          setMicError(msg);
        },
      });
      if (aborted || loopActiveRef.current !== s.id || playRunRef.current !== runId) break;
      await logStudyActivity(`shadow-${s.id}`, 'fluency', Math.max(4, Math.round(text.length * 0.4)));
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

  const handlePlayAll = async () => {
    if (isPlayingAll) {
      stopPlayback();
      return;
    }

    // When Lesson 7 poetry view is active, Play All plays ONLY the selected poem (F-15).
    const activePoemMode =
      lessonId === 'lesson-7' &&
      (register === 'main' || register === 'reading') &&
      !forceProseOnLesson7;
    const targetSentences: Sentence[] = activePoemMode
      ? (() => {
          const poem = LESSON7_POEMS.find((p) => p.id === selectedPoemId) ?? LESSON7_POEMS[0];
          const map = new Map<string, Sentence>();
          for (const s of [...lesson.mainText, ...lesson.readingText]) map.set(s.id, s);
          return poem.sentenceIds
            .map((id) => map.get(id))
            .filter((s): s is Sentence => Boolean(s));
        })()
      : sentences;

    const runId = playRunRef.current + 1;
    playRunRef.current = runId;
    loopActiveRef.current = null;
    setLoopSentenceId(null);
    playAllActiveRef.current = true;
    setIsPlayingAll(true);
    setMicError(null);
    let aborted = false;

    for (const s of targetSentences) {
      if (!playAllActiveRef.current || playRunRef.current !== runId) break;
      beginSentenceKaraoke(s);
      const text = sentencePlainText(s);
      await playMandarinAudio({
        text,
        audioKey: s.audioKey,
        voice,
        rate,
        onProgress: progressHandlerFor(s, runId),
        onError: (_code, msg) => {
          aborted = true;
          setMicError(msg);
        },
      });
      if (aborted || !playAllActiveRef.current || playRunRef.current !== runId) break;
      await logStudyActivity(`listen-${s.id}`, 'input', Math.max(4, Math.round(text.length * 0.4)));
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
  };

  const handleToggleRecord = async (sentenceId: string) => {
    setActiveSentenceId(sentenceId);
    setMicError(null);
    const rec = recorderRef.current;
    if (!rec?.isSupported) {
      setMicError('Microphone recording is unavailable in this browser context.');
      return;
    }

    if (recordingForId === sentenceId) {
      const result = await rec.stop();
      setRecordingForId(null);
      if (result) {
        const oldUrl = recordedUrlsRef.current[sentenceId];
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        setRecordedUrls((prev) => ({ ...prev, [sentenceId]: result.url }));
        recordedTakeIdRef.current[sentenceId] = mediaCtxRef.current.takeId;
        if (settings.saveShadowingClips) {
          const sentence = sentences.find((s) => s.id === sentenceId);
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
            setMicError('Recording is available for this session only (local save failed).');
          }
        }
        await logStudyActivity(`rec-${sentenceId}`, 'output', 6);
        onRefreshData();
      }
      return;
    }

    if (recordingForId) {
      setMicError('Stop the current recording before starting another.');
      return;
    }

    try {
      stopPlayback();
      asrRunRef.current += 1;
      recognizerRef.current?.abort();
      setListeningForId(null);
      setRecordingForId(sentenceId);
      await rec.start();
    } catch (err) {
      setRecordingForId(null);
      setMicError(err instanceof Error ? err.message : 'Microphone permission denied.');
    }
  };

  const handleCheckPronunciation = async (s: Sentence) => {
    setActiveSentenceId(s.id);
    const rec = recognizerRef.current;
    if (recordingForId) {
      setMicError('Stop the recording before checking pronunciation.');
      return;
    }
    if (!rec?.isSupported) {
      setMicError('Speech recognition is not available in this browser.');
      return;
    }
    if (listeningForId === s.id) {
      asrRunRef.current += 1;
      rec.abort();
      setListeningForId(null);
      return;
    }
    setMicError(null);
    stopPlayback();
    const capturedTake = {
      lessonId,
      sentenceId: s.id,
      takeId: mediaCtxRef.current.takeId,
    };
    const runId = asrRunRef.current + 1;
    asrRunRef.current = runId;
    setListeningForId(s.id);
    try {
      const { transcript } = await rec.listenOnce(7000);
      if (asrRunRef.current !== runId) return;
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
        setMicError(err instanceof Error ? err.message : 'Pronunciation check failed.');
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

  const playClipBlob = (clip: ShadowingClipRecord) => {
    const url = URL.createObjectURL(clip.blob);
    const audio = new Audio(url);
    const cleanup = () => URL.revokeObjectURL(url);
    audio.onended = cleanup;
    audio.onerror = cleanup;
    void audio.play().catch(cleanup);
  };

  const handleTapToken = async (tok: TextToken) => {
    if (tok.source === 'punct') return;
    const lexemeId = resolveLexemeId(tok.text, tok.lexemeId);
    let tapNotice: string | undefined;

    // Only track tap counts on words already enrolled in FSRS; bare taps never auto-enroll.
    if (lexemeId && recordMap.has(lexemeId)) {
      const res = await trackWordTap(lexemeId);
      if (res.tapCount >= 2) {
        tapNotice = `Tapped ${res.tapCount}× — logged for adaptive Pinyin`;
      }
      onRefreshData();
    }

    // A tapped word takes over audio: clear any sentence playback UI first
    if (playingSentenceId || isPlayingAll || loopSentenceId) {
      playRunRef.current += 1;
      playAllActiveRef.current = false;
      loopActiveRef.current = null;
      setIsPlayingAll(false);
      setPlayingSentenceId(null);
      setLoopSentenceId(null);
      setSpokenToken(null);
    }

    setSelectedToken({ token: tok, lexemeId, tapNotice });
    await playMandarinAudio({ text: tok.text, voice, rate });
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
  const isSelectedMastered = Boolean(
    selectedRecord && selectedRecord.fsrsCard.stability >= 3.0
  );
  const isSelectedLearning = isSelectedTracked && !isSelectedMastered;

  const isPoetryEligible =
    lessonId === 'lesson-7' && (register === 'main' || register === 'reading');

  const illustrations = useMemo(
    () => getLessonIllustrations(lessonId, register),
    [lessonId, register]
  );

  const paragraphGroups = useMemo(
    () => groupSentencesIntoParagraphs(sentences, lessonId, register),
    [sentences, lessonId, register]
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
        added > 0 ? `Added ${added} item${added === 1 ? '' : 's'} to FSRS` : 'All enrolled'
      );
    } finally {
      setEnrollingLesson(false);
    }
  };

  const handleMarkLessonRead = async () => {
    await logStudyActivity(`read-complete-${lesson.id}`, 'input', 60, 4);
    setIsLessonRead(true);
    setJustMarkedRead(true);
    onRefreshData();
  };

  const targetSentence =
    sentences.find((s) => s.id === (playingSentenceId ?? loopSentenceId ?? activeSentenceId)) ??
    sentences[0];
  const targetIdx = Math.max(
    0,
    sentences.findIndex((s) => s.id === targetSentence?.id)
  );
  const isAudioActive = Boolean(isPlayingAll || playingSentenceId || loopSentenceId);
  const isTargetLooping = Boolean(targetSentence && loopSentenceId === targetSentence.id);
  const isTargetRecording = Boolean(targetSentence && recordingForId === targetSentence.id);

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(rate as (typeof SPEED_OPTIONS)[number]);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setRate(next);
  };

  type ReaderTokenSelection = NonNullable<typeof selectedToken>;
  const renderWordInspectorContent = (
    selected: ReaderTokenSelection,
    tokenProvenance: ReturnType<typeof getTokenProvenance>,
    tokenPolyEvolution: ReturnType<typeof getPolyphoneEvolution>
  ) => (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-hanzi text-3xl font-bold leading-none">
              <ToneColoredWord
                text={formatScript(selected.token.text, scriptMode)}
                tones={selected.token.tones}
                enabled={settings.toneColors}
              />
            </span>
            {selectedAlternateScript && (
              <span className="text-xs font-hanzi text-[var(--ink-muted)]">
                {selectedAlternateScript.label} {selectedAlternateScript.text}
              </span>
            )}
            <span className="text-sm font-mono font-semibold text-[var(--accent-text)]">
              {selected.token.pinyin}
            </span>
            {selected.token.sandhi && (
              <span className="px-2 py-0.5 rounded bg-[var(--amber-soft)] text-[var(--amber-text)] text-[0.6875rem] font-mono leading-snug">
                Tone sandhi: {selected.token.pinyin} → {selected.token.sandhi}
              </span>
            )}
          </div>
          <div className="text-sm font-medium text-[var(--ink)] mt-1.5">
            {selected.token.gloss}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
            <span
              className={`px-2 py-0.5 rounded-md text-[0.6875rem] font-semibold ${provenanceBadgeClass(
                tokenProvenance.kind
              )}`}
            >
              {tokenProvenance.badgeLabel || selected.token.source}
            </span>
            {selected.tapNotice && (
              <span className="text-[0.6875rem] text-[var(--amber-text)] font-medium">
                {selected.tapNotice}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSelectedToken(null)}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] shrink-0"
          aria-label="Close word inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Books 1-4 Origin & Glossary Words */}
      {tokenProvenance.kind === 'book1-4' &&
        (tokenProvenance.charOrigins.length > 1 ||
          tokenProvenance.glossaryWords.length > 0) && (
          <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] px-2.5 py-2 text-[0.6875rem] space-y-1.5">
            {tokenProvenance.charOrigins.length > 1 && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap gap-1">
                  {tokenProvenance.charOrigins.map((o) => (
                    <button
                      key={o.char}
                      type="button"
                      aria-expanded={expandedOriginChar === o.char}
                      onClick={() =>
                        setExpandedOriginChar((cur) => (cur === o.char ? null : o.char))
                      }
                      title={`Book ${o.book} · L${o.lesson} 《${o.lessonTitle}》 (${o.pinyin}: ${o.gloss})`}
                      className={`min-h-[44px] px-2.5 py-1 rounded border font-hanzi text-left transition-colors ${
                        expandedOriginChar === o.char
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)] font-semibold'
                          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
                      }`}
                    >
                      {formatScript(o.char, scriptMode)} B{o.book}·L{o.lesson}
                    </button>
                  ))}
                </div>
                {expandedOriginChar &&
                  (() => {
                    const origin = tokenProvenance.charOrigins.find(
                      (o) => o.char === expandedOriginChar
                    );
                    if (!origin) return null;
                    return (
                      <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] px-2.5 py-2 text-[0.6875rem] text-[var(--ink)] leading-snug break-words">
                        Book {origin.book} · L{origin.lesson} 《{origin.lessonTitle}》 —{' '}
                        {origin.pinyin}: {origin.gloss}
                      </div>
                    );
                  })()}
              </div>
            )}
            {tokenProvenance.glossaryWords.length > 0 && (
              <div className="text-[var(--ink-muted)]">
                Books 1-4 例词:{' '}
                <span className="font-hanzi text-[var(--ink)]">
                  {tokenProvenance.glossaryWords
                    .map((w) => formatScript(w, scriptMode))
                    .join(' · ')}
                </span>
              </div>
            )}
          </div>
        )}

      {/* Polyphone Evolution Callout */}
      {tokenPolyEvolution && (
        <div className="rounded-xl bg-[var(--amber-soft)] border border-[var(--border)] px-2.5 py-2 text-[0.6875rem] text-[var(--amber-text)] flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            <strong>多音字 Evolution:</strong> {tokenPolyEvolution.summary}
          </span>
        </div>
      )}

      {/* Radical & Component Breakdown */}
      {tokenHanziInfos.length > 0 && (
        <div className="space-y-1.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] p-2.5">
          {tokenHanziInfos.map((info) => (
            <div key={info.char} className="space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {tokenHanziInfos.length > 1 && (
                  <span className="font-hanzi text-xs font-semibold text-[var(--ink)]">
                    {formatScript(info.char, scriptMode)}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-md bg-[var(--surface-muted)] text-[0.6875rem] font-medium text-[var(--ink)]">
                  Radical: {info.radical} ({info.radicalName})
                </span>
              </div>
              {info.components.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {info.components.map((c, cIdx) => (
                    <span
                      key={cIdx}
                      className="px-2 py-0.5 rounded-md bg-[var(--surface)] border border-[var(--border)] text-[0.6875rem] text-[var(--ink-muted)]"
                    >
                      {c.part} · {c.hint}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {matchedLexeme?.exampleSentence && (
        <div className="text-xs bg-[var(--bg)] rounded-xl p-2.5 border border-[var(--border)]">
          <div className="font-medium font-hanzi text-[var(--ink)]">
            {formatScript(matchedLexeme.exampleSentence, scriptMode)}
          </div>
          <div className="text-[var(--ink-muted)] mt-0.5">{matchedLexeme.exampleEnglish}</div>
        </div>
      )}

      {/* Action Row: + Add to FSRS toggle, Speak, Mark Known */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleTrackForReview(selected.token, selected.lexemeId)}
          className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
            isSelectedLearning
              ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
              : 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
          }`}
        >
          {isSelectedLearning ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>In FSRS (Learning)</span>
            </>
          ) : (
            <>
              <Plus className="w-3.5 h-3.5" />
              <span>Add to FSRS</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => void playMandarinAudio({ text: selected.token.text, voice, rate })}
          className="inline-flex items-center gap-1 px-2.5 min-h-[44px] rounded-xl border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink)]"
        >
          <Volume2 className="w-3.5 h-3.5" />
          Speak
        </button>

        <button
          type="button"
          onClick={() => void handleMarkKnown(selected.token, selected.lexemeId)}
          className="inline-flex items-center gap-1 px-2.5 min-h-[44px] rounded-xl border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          <Check className="w-3.5 h-3.5" />
          Mark Known
        </button>
      </div>

      {matchedHanzi && (
        <button
          type="button"
          onClick={() => onOpenInHanziLab(matchedHanzi.char, matchedHanzi.lessonId)}
          className="inline-flex items-center gap-1 min-h-[44px] text-xs font-medium text-[var(--accent-text)] hover:underline"
        >
          <span>Open in Hanzi Lab</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )}
    </>
  );

  return (
    <div className="space-y-3.5">
      {/* Lesson Picker */}
      <LessonPicker
        compact
        selectedLessonId={lessonId}
        onSelectLesson={(id) => {
          stopPlayback();
          setLessonId(id);
          setForceProseOnLesson7(false);
          setSelectedToken(null);
          onLessonChange?.(id);
        }}
      />

      {/* Backdrop for Aa Typography Popover (outside backdrop-blur containing block) */}
      {aaOpen && (
        <button
          type="button"
          aria-label="Close typography menu"
          onClick={() => setAaOpen(false)}
          className="fixed inset-0 z-[35] cursor-default bg-transparent"
        />
      )}

      {/* Top Frosted Sticky Toolbar */}
      <div
        className={`sticky top-[var(--mobile-header-h)] shell-desktop:top-[calc(var(--safe-top)+0.5rem)] ${
          aaOpen ? 'z-40' : 'z-20'
        } rounded-2xl bg-[var(--surface)]/85 backdrop-blur-xl backdrop-saturate-[180%] border border-[var(--border)] px-3 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 shadow-[inset_0_1px_0_var(--glass-edge),var(--shadow-subtle)]`}
      >
        {/* 4-Register Segmented Control */}
        <div
          role="tablist"
          aria-label="Reading registers"
          onKeyDown={(e) =>
            handleRovingTabKeyDown(
              e,
              ['main', 'dialogue', 'reading', 'adult'],
              register,
              (id) => {
                stopPlayback();
                setRegister(id as RegisterTab);
              }
            )
          }
          className="min-w-0 flex-1 sm:flex-initial bg-[var(--surface-muted)] p-1 rounded-xl inline-flex flex-nowrap overflow-x-auto scrollbar-none max-w-full gap-0.5"
        >
          {(
            [
              { id: 'main', zh: formatScript('课文', scriptMode), suffix: 'Text' },
              { id: 'dialogue', zh: formatScript('对话', scriptMode), suffix: 'Dialogue' },
              { id: 'reading', zh: formatScript('阅读', scriptMode), suffix: 'Reading' },
              { id: 'adult', zh: formatScript('成人对话', scriptMode), suffix: 'Adult' },
            ] as const
          ).map((tab) => {
            const active = register === tab.id;
            const label = `${tab.zh} ${tab.suffix}`;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-tab-id={tab.id}
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                aria-label={label}
                onClick={() => {
                  stopPlayback();
                  setRegister(tab.id);
                }}
                className={`min-h-[44px] px-2.5 rounded-lg text-xs inline-flex items-center whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                }`}
              >
                {tab.zh}
                <span className="hidden xl:inline"> {tab.suffix}</span>
              </button>
            );
          })}
        </div>

        {/* Right Controls: View Toggle, Script Toggle, English Toggle, Aa Popover */}
        <div className="flex items-center gap-1.5 relative shrink-0">
          <div
            role="group"
            aria-label="Reader layout"
            className="hidden sm:inline-flex bg-[var(--surface-muted)] p-0.5 rounded-xl border border-[var(--border)]"
          >
            <button
              type="button"
              aria-pressed={readerView === 'book'}
              aria-label="Book layout"
              onClick={() => onUpdateSettings({ readerView: 'book' })}
              className={`min-h-[44px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                readerView === 'book'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
              }`}
            >
              <span className="font-hanzi">{formatScript('书页', scriptMode)}</span>
              <span className="hidden xl:inline">Book</span>
            </button>
            <button
              type="button"
              aria-pressed={readerView === 'study'}
              aria-label="Study layout"
              onClick={() => {
                onUpdateSettings({ readerView: 'study' });
                if (isPoetryEligible && !forceProseOnLesson7) {
                  setForceProseOnLesson7(true);
                }
              }}
              className={`min-h-[44px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                readerView === 'study'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
              }`}
            >
              <span className="font-hanzi">{formatScript('逐句', scriptMode)}</span>
              <span className="hidden xl:inline">Study</span>
            </button>
          </div>

          <div
            role="group"
            aria-label="Chinese script"
            className="hidden sm:inline-flex bg-[var(--surface-muted)] p-0.5 rounded-xl border border-[var(--border)]"
          >
            <button
              type="button"
              aria-pressed={scriptMode === 'simplified'}
              onClick={() => onUpdateSettings({ scriptMode: 'simplified' })}
              className={`min-h-[44px] min-w-[44px] px-2.5 rounded-lg text-xs font-medium font-hanzi transition-colors ${
                scriptMode === 'simplified'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
              }`}
            >
              简
            </button>
            <button
              type="button"
              aria-pressed={scriptMode === 'traditional'}
              onClick={() => onUpdateSettings({ scriptMode: 'traditional' })}
              className={`min-h-[44px] min-w-[44px] px-2.5 rounded-lg text-xs font-medium font-hanzi transition-colors ${
                scriptMode === 'traditional'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
              }`}
            >
              繁
            </button>
          </div>

          <button
            type="button"
            aria-pressed={showAllTranslations}
            aria-label="Toggle English translations"
            onClick={() => setShowAllTranslations((v) => !v)}
            className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-2.5 rounded-xl border text-xs font-medium transition-colors ${
              showAllTranslations
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            <Languages className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">English</span>
          </button>

          <div className="relative">
            <button
              type="button"
              aria-expanded={aaOpen}
              aria-haspopup="dialog"
              aria-label="Typography and reading options"
              onClick={() => setAaOpen((o) => !o)}
              className={`min-h-[44px] min-w-[44px] px-3 rounded-xl border text-xs font-semibold transition-colors inline-flex items-center justify-center ${
                aaOpen
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              Aa
            </button>

            {aaOpen && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Typography and reading options"
                className="absolute right-0 top-[calc(100%+0.5rem)] z-30 w-72 max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-var(--mobile-header-h)-2rem)] overflow-y-auto overscroll-contain rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-popover)] p-4 space-y-4 origin-top-right popover-enter studio-glass-edge"
              >
                  {/* Compact <sm sheet groups for layout & script */}
                  <div className="sm:hidden space-y-3 pb-3 border-b border-[var(--border)]">
                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-[var(--ink-muted)]">Reader layout</div>
                      <div
                        role="group"
                        aria-label="Reader layout"
                        className="grid grid-cols-2 gap-1 bg-[var(--surface-muted)] p-1 rounded-xl border border-[var(--border)]"
                      >
                        <button
                          type="button"
                          aria-pressed={readerView === 'book'}
                          onClick={() => onUpdateSettings({ readerView: 'book' })}
                          className={`min-h-[44px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
                            readerView === 'book'
                              ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                              : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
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
                            if (isPoetryEligible && !forceProseOnLesson7) {
                              setForceProseOnLesson7(true);
                            }
                          }}
                          className={`min-h-[44px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
                            readerView === 'study'
                              ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                              : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                          }`}
                        >
                          <span className="font-hanzi">{formatScript('逐句', scriptMode)}</span>
                          <span>Study</span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-[var(--ink-muted)]">Chinese script</div>
                      <div
                        role="group"
                        aria-label="Chinese script"
                        className="grid grid-cols-2 gap-1 bg-[var(--surface-muted)] p-1 rounded-xl border border-[var(--border)]"
                      >
                        <button
                          type="button"
                          aria-pressed={scriptMode === 'simplified'}
                          onClick={() => onUpdateSettings({ scriptMode: 'simplified' })}
                          className={`min-h-[44px] min-w-[44px] px-2.5 rounded-lg text-xs font-medium font-hanzi transition-colors ${
                            scriptMode === 'simplified'
                              ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                              : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                          }`}
                        >
                          简
                        </button>
                        <button
                          type="button"
                          aria-pressed={scriptMode === 'traditional'}
                          onClick={() => onUpdateSettings({ scriptMode: 'traditional' })}
                          className={`min-h-[44px] min-w-[44px] px-2.5 rounded-lg text-xs font-medium font-hanzi transition-colors ${
                            scriptMode === 'traditional'
                              ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                              : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                          }`}
                        >
                          繁
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Font Size */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[var(--ink-muted)]">
                      Font Size
                    </div>
                    <div
                      role="group"
                      aria-label="Reader font size"
                      className="grid grid-cols-3 gap-1 bg-[var(--surface-muted)] p-1 rounded-xl border border-[var(--border)]"
                    >
                      {FONT_SIZE_OPTIONS.map((opt) => {
                        const active = readerFontSize === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => onUpdateSettings({ readerFontSize: opt.id })}
                            className={`min-h-[44px] rounded-lg flex flex-col items-center justify-center transition-colors ${
                              active
                                ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                                : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                            }`}
                          >
                            <span className="text-sm leading-tight">{opt.label}</span>
                            <span className="text-[0.6875rem] font-mono tabular-nums opacity-75">
                              {opt.pxLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Book 5 Adaptive Pinyin */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[var(--ink-muted)]">
                      Adaptive Pinyin
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {PINYIN_MODES.map((m) => {
                        const active = settings.pinyinMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => onUpdateSettings({ pinyinMode: m.id })}
                            className={`min-h-[44px] px-2.5 rounded-xl border text-xs transition-colors ${
                              m.id === 'textbook' ? 'col-span-2' : ''
                            } ${
                              active
                                ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)] font-semibold'
                                : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Tone Colors */}
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      aria-pressed={settings.toneColors}
                      onClick={() => onUpdateSettings({ toneColors: !settings.toneColors })}
                      className={`min-h-[44px] w-full flex items-center justify-between px-3 rounded-xl border text-xs font-medium transition-colors ${
                        settings.toneColors
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)] font-semibold'
                          : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--ink)]'
                      }`}
                    >
                      <span>Tone Colors</span>
                      <span className="font-mono text-[0.6875rem] uppercase">
                        {settings.toneColors ? 'On' : 'Off'}
                      </span>
                    </button>

                    {settings.toneColors && (
                      <div
                        role="group"
                        aria-label="Tone color scope"
                        className="grid grid-cols-2 gap-1 bg-[var(--surface-muted)] p-1 rounded-xl border border-[var(--border)]"
                      >
                        <button
                          type="button"
                          aria-pressed={toneColorScope === 'pinyin-only'}
                          onClick={() => onUpdateSettings({ toneColorScope: 'pinyin-only' })}
                          className={`min-h-[44px] px-2 rounded-lg text-xs transition-colors ${
                            toneColorScope === 'pinyin-only'
                              ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                              : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                          }`}
                        >
                          Pinyin Only
                        </button>
                        <button
                          type="button"
                          aria-pressed={toneColorScope === 'hanzi'}
                          onClick={() => onUpdateSettings({ toneColorScope: 'hanzi' })}
                          className={`min-h-[44px] px-2 rounded-lg text-xs transition-colors ${
                            toneColorScope === 'hanzi'
                              ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                              : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                          }`}
                        >
                          Full Hanzi
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Voice (HVPT) */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[var(--ink-muted)]">
                      Voice (HVPT)
                    </div>
                    <div
                      role="group"
                      aria-label="Audio voice"
                      className="grid grid-cols-2 gap-1 bg-[var(--surface-muted)] p-1 rounded-xl border border-[var(--border)]"
                    >
                      <button
                        type="button"
                        aria-pressed={voice === 'female'}
                        onClick={() => setVoice('female')}
                        className={`min-h-[44px] px-2 rounded-lg text-xs transition-colors ${
                          voice === 'female'
                            ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                        }`}
                      >
                        Voice A (Female)
                      </button>
                      <button
                        type="button"
                        aria-pressed={voice === 'male'}
                        onClick={() => setVoice('male')}
                        className={`min-h-[44px] px-2 rounded-lg text-xs transition-colors ${
                          voice === 'male'
                            ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                        }`}
                      >
                        Voice B (Male)
                      </button>
                    </div>
                  </div>
                </div>
            )}
          </div>
        </div>
      </div>

      {/* Editorial Reading Column + xl Inspector Pane */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,680px)_minmax(300px,1fr)] gap-6 items-start justify-center pb-28">
        <div className="min-w-0 max-w-[680px] w-full mx-auto xl:mx-0 space-y-5">
        {micError && (
          <div className="rounded-xl bg-[var(--seal-soft)] border border-[var(--seal)] px-4 py-2.5 text-xs text-[var(--seal-text)]">
            {micError}
          </div>
        )}

        {isPoetryEligible && !forceProseOnLesson7 ? (
          <PoetryRecitationView
            lesson={lesson}
            initialRegister={register === 'reading' ? 'reading' : 'main'}
            selectedPoemId={selectedPoemId}
            onSelectedPoemChange={setSelectedPoemId}
            scriptMode={scriptMode}
            pinyinMode={settings.pinyinMode}
            toneColors={settings.toneColors}
            toneColorScope={toneColorScope}
            visibilityState={visibilityState}
            playingSentenceId={playingSentenceId}
            onPlaySentence={handlePlaySentence}
            onTapToken={handleTapToken}
            onSwitchToStandardReader={() => setForceProseOnLesson7(true)}
          />
        ) : readerView === 'book' ? (
          <article
            key={`${lessonId}-${register}`}
            className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] px-5 sm:px-9 py-6 sm:py-8 reader-page-enter editorial-sheet"
          >
            {/* Running Book Header */}
            <div className="border-b border-[var(--border)] pb-3 mb-6 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
              <div className="flex flex-wrap items-center gap-2 font-hanzi">
                <span className="font-songti font-semibold text-[var(--ink)] tracking-wide">
                  {formatScript('中文 · 第五册', scriptMode)}
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatScript(`第${lesson.number}课`, scriptMode)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-hanzi">
                  {formatScript(REGISTER_HEADER_LABELS[register].zh, scriptMode)}{' '}
                  <span className="font-sans">{REGISTER_HEADER_LABELS[register].en}</span>
                </span>
                {isPoetryEligible && forceProseOnLesson7 && (
                  <button
                    type="button"
                    onClick={() => setForceProseOnLesson7(false)}
                    className="inline-flex items-center min-h-[44px] px-2.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold hover:opacity-90 transition-opacity"
                  >
                    Poetry Mode
                  </button>
                )}
                {onOpenQuiz && (
                  <button
                    type="button"
                    onClick={() => onOpenQuiz(lessonId)}
                    className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-lg font-semibold text-[var(--accent-text)] hover:underline"
                  >
                    <ListChecks className="w-3.5 h-3.5" />
                    Lesson Quiz
                  </button>
                )}
              </div>
            </div>

            {/* Book Title */}
            <header className="mb-6">
              <h2 className="font-songti text-2xl sm:text-[1.85rem] font-bold text-[var(--ink)] leading-tight">
                {formatScript(
                  register === 'reading'
                    ? lesson.readingTitle
                    : register === 'adult'
                      ? lesson.adultDialogueTitle
                      : lesson.title,
                  scriptMode
                )}
              </h2>
              {(register === 'main' || register === 'dialogue') && (
                <p className="font-mono text-xs text-[var(--accent-text)] mt-1">
                  {lesson.titlePinyin}
                </p>
              )}
              <p className="text-sm text-[var(--ink-muted)] mt-0.5">
                {register === 'reading'
                  ? lesson.readingTitleEn
                  : register === 'adult'
                    ? 'Contemporary Adult Dialogue'
                    : lesson.titleEn}
              </p>
            </header>

            {/* Continuous Flowing Prose + Integrated Textbook Illustrations */}
            <div ref={bookProseRef} className="relative">
              {playingSentenceId && spokenToken && boxRect && boxRect.sentenceId === playingSentenceId && (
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

              {/* If 2 plates exist and only 1 paragraph, show a balanced 2-up spread */}
              {illustrations.length >= 2 && paragraphGroups.length < 2 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-5">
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

              <div className={register === 'dialogue' || register === 'adult' ? 'space-y-4' : 'space-y-6'}>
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
                    <div key={group.key} className="space-y-2.5">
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
                        className={`relative z-[1] font-editorial-zh leading-[2.15] text-[var(--ink)] ${readerTextClass} ${
                          register === 'main' || register === 'reading' ? 'indent-0' : ''
                        }`}
                      >
                        {group.items.map(({ sentence: s, index: sIdx }) => {
                          const isPlaying = playingSentenceId === s.id;
                          const isFocused = activeSentenceId === s.id;

                          return (
                            <span
                              key={s.id}
                              ref={(el) => {
                                sentenceInlineRef.current[s.id] = el;
                              }}
                              className={`rounded-lg transition-colors ${
                                isPlaying
                                  ? 'bg-[var(--accent-soft)]/30 box-decoration-clone'
                                  : ''
                              } ${
                                register === 'dialogue' || register === 'adult'
                                  ? 'block'
                                  : 'inline'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setActiveSentenceId(s.id)}
                                aria-pressed={isFocused}
                                aria-label={`Focus sentence ${sIdx + 1}`}
                                title={`Sentence ${sIdx + 1} — click for audio & translation`}
                                className={`relative z-[2] inline-flex items-center justify-center align-baseline mr-1 text-[0.75rem] font-sans leading-none px-1 py-0.5 rounded-md transition-colors ${
                                  isPlaying || isFocused
                                    ? 'text-[var(--accent-text)] bg-[var(--accent-soft)] font-semibold'
                                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                                }`}
                              >
                                {sentenceBadgeLabel(sIdx)}
                              </button>

                              {s.speaker && (
                                <span className="relative z-[1] text-[0.9em] font-semibold text-[var(--ink-muted)] mr-1 font-hanzi">
                                  {formatScript(s.speaker, scriptMode)}：
                                </span>
                              )}

                              {(() => {
                                const convertedTexts = convertTokensToScript(s.tokens, scriptMode);
                                return s.tokens.map((tok, idx) => {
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
                                    className={`group relative inline-flex flex-col items-center align-bottom reader-token-hit min-w-[32px] min-h-[44px] justify-end px-[3px] rounded-md transition-colors leading-none ${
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
                                        className={`text-[0.6875rem] font-mono leading-none mb-0.5 whitespace-nowrap ${
                                          settings.toneColors ? '' : 'text-[var(--ink-muted)]'
                                        }`}
                                      />
                                    )}
                                    <span
                                      className={`leading-[1.35] ${
                                        tok.sandhi
                                          ? 'underline decoration-dotted decoration-[var(--accent)] underline-offset-4'
                                          : isNewWord
                                            ? 'underline decoration-[var(--ink-muted)]/35 decoration-1 underline-offset-4'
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
                              });
                              })()}
                              {register === 'main' || register === 'reading' ? ' ' : null}
                            </span>
                          );
                        })}
                      </div>

                      {/* Paragraph English Translations when global English toggle is ON */}
                      {showAllTranslations && (
                        <div className="clear-both rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2.5 space-y-1.5 text-sm text-[var(--ink-muted)] leading-relaxed">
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

                      {/* Single Contextual Active-Sentence Bar */}
                      {activeInGroupSentence && (() => {
                        const s = activeInGroupSentence;
                        const sIdx = activeItemInGroup!.index;
                        const isPlaying = playingSentenceId === s.id;
                        const isLooping = loopSentenceId === s.id;
                        const showTr = !showAllTranslations && revealedIds.has(s.id);
                        const recordedAudio = recordedUrls[s.id];

                        return (
                          <div className="clear-both rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-[var(--ink-muted)]">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="px-1.5 py-0.5 rounded bg-[var(--surface-muted)] text-[var(--ink)] font-semibold mr-1">
                                  {sentenceBadgeLabel(sIdx)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handlePlaySentence(s)}
                                  className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-lg hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] font-medium transition-colors"
                                >
                                  <Volume2 className="w-3.5 h-3.5" />
                                  Listen
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleLoop(s)}
                                  aria-pressed={isLooping}
                                  className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-lg font-medium transition-colors ${
                                    isLooping
                                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                                      : 'hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                                  }`}
                                >
                                  <Repeat className="w-3.5 h-3.5" />
                                  {isLooping ? 'Looping' : 'A-B Loop'}
                                </button>
                                {asrSupported && (
                                  <button
                                    type="button"
                                    onClick={() => void handleCheckPronunciation(s)}
                                    aria-pressed={listeningForId === s.id}
                                    className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-lg hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] font-medium transition-colors"
                                  >
                                    <Mic className="w-3.5 h-3.5" />
                                    {listeningForId === s.id ? 'Stop listening' : 'Check pron.'}
                                  </button>
                                )}
                                {isPlaying && timingSource === 'manifest' && (
                                  <span className="px-2 py-0.5 rounded-full bg-[var(--jade-soft)] text-[var(--jade-text)] text-[0.6875rem] font-semibold">
                                    Word-aligned
                                  </span>
                                )}
                                {recordedAudio && (
                                  <button
                                    type="button"
                                    onClick={() => void new Audio(recordedAudio).play()}
                                    className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-lg bg-[var(--amber-soft)] text-[var(--amber-text)] text-xs font-semibold"
                                  >
                                    <Play className="w-3 h-3" />
                                    Play Mine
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
                                  className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-lg hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] text-xs transition-colors"
                                >
                                  {showTr ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                  {showTr ? 'Hide English' : 'Translate'}
                                </button>
                              )}
                            </div>

                            {showTr && (
                              <p className="text-sm text-[var(--ink-muted)] border-t border-[var(--border)] pt-2">
                                {s.translation}
                              </p>
                            )}

                            {pronResults[s.id] && (
                              <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] px-3 py-2 text-xs space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold text-[var(--ink)]">
                                    Pronunciation hint: {pronResults[s.id].score}% match
                                    {pronResults[s.id].usedPinyin ? ' (pinyin recognized)' : ''}
                                  </span>
                                  <span className="text-[0.6875rem] text-[var(--ink-muted)]">
                                    Rough ASR hint, not a graded score
                                  </span>
                                </div>
                                <div className="text-[var(--ink-muted)]">
                                  Heard: {pronResults[s.id].transcript || '(nothing)'}
                                </div>
                                {pronResults[s.id].missing.length > 0 && (
                                  <div className="text-[var(--amber-text)]">
                                    Missing: {pronResults[s.id].missing.join(' ')}
                                  </div>
                                )}
                              </div>
                            )}

                            {savedClips
                              .filter((c) => c.sentenceId === s.id)
                              .slice(0, 3)
                              .map((clip) => (
                                <div
                                  key={clip.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--surface-muted)] px-3 py-1.5 text-[0.6875rem]"
                                >
                                  <span className="text-[var(--ink-muted)]">
                                    Saved clip · {new Date(clip.createdAt).toLocaleDateString()}
                                    {typeof clip.score === 'number' ? ` · ${clip.score}% hint` : ''}
                                    {clip.transcript ? ` · “${clip.transcript}”` : ''}
                                  </span>
                                  <span className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => playClipBlob(clip)}
                                      className="min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] font-semibold"
                                    >
                                      Play saved
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteClip(clip.id)}
                                      className="min-h-[44px] px-3 rounded-lg border border-[var(--border)] text-[var(--seal-text)] font-semibold"
                                      aria-label="Delete saved clip"
                                    >
                                      Delete
                                    </button>
                                  </span>
                                </div>
                              ))}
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
          <>
            {/* Quiet Editorial Header (Study View) */}
            <header className="px-1 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-hanzi text-2xl sm:text-[1.75rem] font-semibold text-[var(--ink)] leading-tight">
                  {formatScript(
                    register === 'reading'
                      ? lesson.readingTitle
                      : register === 'adult'
                        ? lesson.adultDialogueTitle
                        : lesson.title,
                    scriptMode
                  )}
                </h2>
                <p className="text-sm text-[var(--ink-muted)] mt-0.5">
                  {register === 'reading' ? lesson.readingTitleEn : lesson.titleEn}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[var(--ink-muted)] font-mono tabular-nums">
                  {formatCount(sentences.length)} segments
                </span>
                {isPoetryEligible && forceProseOnLesson7 && (
                  <button
                    type="button"
                    onClick={() => setForceProseOnLesson7(false)}
                    className="inline-flex items-center min-h-[44px] px-3 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold hover:opacity-90 transition-opacity"
                  >
                    Poetry Recitation Mode
                  </button>
                )}
                {onOpenQuiz && (
                  <button
                    type="button"
                    onClick={() => onOpenQuiz(lessonId)}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-lg text-xs font-semibold text-[var(--accent-text)] hover:underline"
                  >
                    <ListChecks className="w-3.5 h-3.5" />
                    Lesson Quiz
                  </button>
                )}
              </div>
            </header>

            {/* Single Calm Editorial Sheet (Study View) */}
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] divide-y divide-[var(--border)] overflow-hidden">
              {sentences.map((s) => {
                const isPlaying = playingSentenceId === s.id;
                const isLooping = loopSentenceId === s.id;
                const isActive = !isPlaying && activeSentenceId === s.id;
                const showTr = showAllTranslations || revealedIds.has(s.id);
                const recordedAudio = recordedUrls[s.id];
                const activeTokenIdx =
                  isPlaying && spokenToken?.sentenceId === s.id ? spokenToken.tokenIdx : -1;
                const overlayRect =
                  isPlaying && boxRect && boxRect.sentenceId === s.id ? boxRect : null;

                return (
                  <article
                    key={s.id}
                    ref={(el) => {
                      sentenceArticleRef.current[s.id] = el;
                    }}
                    className={`px-5 sm:px-7 py-5 transition-colors ${
                      isPlaying
                        ? 'bg-[var(--accent-soft)]/35'
                        : isActive
                          ? 'bg-[var(--surface-muted)]/35'
                          : ''
                    }`}
                  >
                    {s.speaker && (
                      <div className="text-xs font-semibold text-[var(--ink-muted)] mb-1.5 font-hanzi">
                        {formatScript(s.speaker, scriptMode)}：
                      </div>
                    )}

                    {/* Selectable prose with Ruby Pinyin + karaoke running box */}
                    <div
                      ref={(el) => {
                        sentenceTokensRef.current[s.id] = el;
                      }}
                      className={`relative flex flex-wrap items-end gap-x-1 gap-y-2 font-hanzi leading-[1.9] ${readerTextClass}`}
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
                      {(() => {
                        const convertedTexts = convertTokensToScript(s.tokens, scriptMode);
                        return s.tokens.map((tok, idx) => {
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
                            className={`group relative z-[1] inline-flex flex-col items-center min-w-[44px] min-h-[44px] justify-center px-1 py-0.5 rounded-lg transition-colors ${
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
                              className={`text-[0.6875rem] font-mono leading-none mb-1 min-h-[13px] ${
                                showPy || isSelected
                                  ? 'opacity-100'
                                  : 'opacity-0 group-hover:opacity-70 group-focus-visible:opacity-100'
                              } ${settings.toneColors ? '' : 'text-[var(--ink-muted)]'}`}
                            />
                            <span
                              className={`leading-tight ${
                                tok.sandhi
                                  ? 'underline decoration-dotted decoration-[var(--accent)] underline-offset-4'
                                  : isNewWord
                                    ? 'underline decoration-[var(--ink-muted)]/40 decoration-1 underline-offset-4'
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
                      });
                      })()}
                    </div>

                    {/* Compact Calm Per-Sentence Footer */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handlePlaySentence(s)}
                          className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-lg hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] font-medium transition-colors"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          Listen
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleLoop(s)}
                          aria-pressed={isLooping}
                          className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-lg font-medium transition-colors ${
                            isLooping
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                              : 'hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                          }`}
                        >
                          <Repeat className="w-3.5 h-3.5" />
                          {isLooping ? 'Looping' : 'A-B Loop'}
                        </button>
                        {asrSupported && (
                          <button
                            type="button"
                            onClick={() => void handleCheckPronunciation(s)}
                            aria-pressed={listeningForId === s.id}
                            className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-lg hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] font-medium transition-colors"
                          >
                            <Mic className="w-3.5 h-3.5" />
                            {listeningForId === s.id ? 'Stop listening' : 'Check pron.'}
                          </button>
                        )}
                        {isPlaying && timingSource === 'manifest' && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--jade-soft)] text-[var(--jade-text)] text-[0.6875rem] font-semibold">
                            Word-aligned timing
                          </span>
                        )}
                        {recordedAudio && (
                          <button
                            type="button"
                            onClick={() => void new Audio(recordedAudio).play()}
                            className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-lg bg-[var(--amber-soft)] text-[var(--amber-text)] text-xs font-semibold"
                          >
                            <Play className="w-3 h-3" />
                            Play Mine
                          </button>
                        )}
                      </div>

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
                        className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-lg hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] text-xs transition-colors"
                      >
                        {showTr ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        {showTr ? 'Hide English' : 'Translate'}
                      </button>
                    </div>

                    {showTr && (
                      <p className="mt-2.5 text-sm text-[var(--ink-muted)] bg-[var(--bg)] rounded-xl px-3.5 py-2.5 border border-[var(--border)]">
                        {s.translation}
                      </p>
                    )}

                    {pronResults[s.id] && (
                      <div className="mt-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2.5 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--ink)]">
                            Pronunciation hint: {pronResults[s.id].score}% match
                            {pronResults[s.id].usedPinyin ? ' (pinyin recognized)' : ''}
                          </span>
                          <span className="text-[0.6875rem] text-[var(--ink-muted)]">
                            Rough ASR hint, not a graded score
                          </span>
                        </div>
                        <div className="text-[var(--ink-muted)]">
                          Heard: {pronResults[s.id].transcript || '(nothing)'}
                        </div>
                        {pronResults[s.id].missing.length > 0 && (
                          <div className="text-[var(--amber-text)]">
                            Missing: {pronResults[s.id].missing.join(' ')}
                          </div>
                        )}
                      </div>
                    )}

                    {savedClips
                      .filter((c) => c.sentenceId === s.id)
                      .slice(0, 3)
                      .map((clip) => (
                        <div
                          key={clip.id}
                          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface-muted)] px-3 py-1.5 text-[0.6875rem]"
                        >
                          <span className="text-[var(--ink-muted)]">
                            Saved clip · {new Date(clip.createdAt).toLocaleDateString()}
                            {typeof clip.score === 'number' ? ` · ${clip.score}% hint` : ''}
                            {clip.transcript ? ` · “${clip.transcript}”` : ''}
                          </span>
                          <span className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => playClipBlob(clip)}
                              className="min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] font-semibold"
                            >
                              Play saved
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteClip(clip.id)}
                              className="min-h-[44px] px-3 rounded-lg border border-[var(--border)] text-[var(--seal-text)] font-semibold"
                              aria-label="Delete saved clip"
                            >
                              Delete
                            </button>
                          </span>
                        </div>
                      ))}
                  </article>
                );
              })}
            </div>
          </>
        )}

        {/* End-of-Lesson Textbook Reference Sheet (生字 · 词语 · 句子) */}
        <details className="group rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] overflow-hidden">
          <summary className="min-h-[44px] px-4 py-3 cursor-pointer flex items-center justify-between gap-2 text-sm font-semibold text-[var(--ink)] select-none list-none [&::-webkit-details-marker]:hidden">
            <span>
              Lesson Reference · {lesson.hanzi.length} 生字 · {lesson.vocab.length} 词语 · Bridge
            </span>
            <ChevronDown
              className="w-4 h-4 shrink-0 text-[var(--ink-muted)] transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
        <section
          aria-label="End-of-lesson reference sheet"
          className="p-5 sm:p-6 space-y-4 border-t border-[var(--border)]"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
                <h3 className="font-songti text-lg font-semibold text-[var(--ink)]">
                  {formatScript('课后生字 · 词语 · 句子', scriptMode)}
                </h3>
              </div>
              <p className="text-xs text-[var(--ink-muted)] flex flex-wrap items-center gap-2">
                <span>End-of-lesson reference sheet · Lesson {lesson.number}</span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--jade-soft)] text-[var(--jade-text)] text-[0.6875rem] font-semibold">
                  {lessonBridge.b14SharePct}% Books 1-4 foundation
                </span>
                {lessonBridge.flaggedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setRefTab('bridge')}
                    className="px-2 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber-text)] text-[0.6875rem] font-semibold hover:opacity-90 transition-opacity"
                  >
                    {formatCount(lessonBridge.flaggedCount)} flagged
                  </button>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {allLessonEnrolled ? (
                <span className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl bg-[var(--jade-soft)] text-[var(--jade-text)] text-xs font-semibold">
                  <Check className="w-3.5 h-3.5" />
                  All enrolled
                </span>
              ) : (
                <button
                  type="button"
                  disabled={enrollingLesson}
                  onClick={() => void handleEnrollLesson()}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink)] disabled:opacity-60 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {enrollingLesson ? 'Enrolling…' : 'Enroll Lesson to FSRS'}
                </button>
              )}

              {isLessonRead ? (
                <div className="inline-flex items-center gap-2 min-h-[44px] px-2">
                  <SealStamp
                    label={formatScript('已读', scriptMode)}
                    size="md"
                    animate={justMarkedRead}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleMarkLessonRead()}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  <Check className="w-3.5 h-3.5" />
                  Mark Lesson Read
                </button>
              )}
            </div>
          </div>

          {enrollNotice && !allLessonEnrolled && (
            <p className="text-xs text-[var(--jade-text)]">{enrollNotice}</p>
          )}

          {/* 4 Reference Tabs */}
          <div
            role="tablist"
            aria-label="Lesson reference tabs"
            className="bg-[var(--surface-muted)] p-1 rounded-xl inline-flex flex-wrap gap-0.5 border border-[var(--border)]"
          >
            {(
              [
                {
                  id: 'hanzi' as const,
                  label: `${formatScript('生字', scriptMode)} Characters`,
                  count: lesson.hanzi.length + lesson.readingHanzi.length,
                },
                {
                  id: 'vocab' as const,
                  label: `${formatScript('词语', scriptMode)} Words`,
                  count: lesson.vocab.length + lesson.readingVocab.length,
                },
                {
                  id: 'sentences' as const,
                  label: `${formatScript('句子', scriptMode)} Key Sentences`,
                  count: lesson.keySentences.length,
                },
                {
                  id: 'bridge' as const,
                  label: `${formatScript('温故', scriptMode)} Z1–Z4`,
                  count: lessonBridge.uniqueB14Chars.length,
                },
              ]
            ).map((tab) => {
              const active = refTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setRefTab(tab.id)}
                  className={`min-h-[44px] px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                  }`}
                >
                  <span className="font-hanzi">{tab.label}</span>
                  <span className="font-mono text-[0.6875rem] opacity-75 tabular-nums">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Tab Panel: 生字 Characters */}
          {refTab === 'hanzi' && (
            <div className="space-y-4">
              {[
                { label: `${formatScript('课文生字', scriptMode)} · Main Characters`, items: lesson.hanzi },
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
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {group.items.map((h) => {
                      const lexId = getHanziLexemeId(h);
                      const inFsrs = recordMap.has(lexId);
                      const displayChar = formatScript(h.char, scriptMode);
                      const showTradHint = h.traditional && h.traditional !== h.char;

                      return (
                        <div
                          key={`${group.label}-${lexId}`}
                          className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 flex flex-col justify-between gap-2.5"
                        >
                          <div className="flex items-start gap-3">
                            <div className="w-12 h-12 rounded-lg bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center shrink-0 font-kaiti text-2xl text-[var(--ink)]">
                              {displayChar}
                            </div>
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-baseline gap-2">
                                <span
                                  className={`font-mono text-xs font-semibold ${
                                    settings.toneColors
                                      ? `tone-${h.tone}`
                                      : 'text-[var(--accent-text)]'
                                  }`}
                                >
                                  {h.pinyin}
                                </span>
                                {showTradHint && (
                                  <span className="text-[0.6875rem] font-hanzi text-[var(--ink-muted)]">
                                    繁 {h.traditional}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[var(--ink)] leading-snug">{h.gloss}</p>
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                <span className="px-1.5 py-0.5 rounded bg-[var(--surface-muted)] text-[0.6875rem] text-[var(--ink-muted)] font-hanzi">
                                  {h.radical} · {h.radicalName}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[var(--border)]">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  void playMandarinAudio({ text: h.char, voice, rate })
                                }
                                aria-label={`Play pronunciation of ${h.char}`}
                                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                              </button>
                              {inFsrs ? (
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--jade-soft)] text-[var(--jade-text)] text-[0.6875rem] font-semibold">
                                  <Check className="w-3 h-3" />
                                  In FSRS
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleEnrollLexeme(lexId)}
                                  className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] text-[0.6875rem] font-semibold hover:opacity-90"
                                >
                                  <Plus className="w-3 h-3" />
                                  FSRS
                                </button>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => onOpenInHanziLab(h.char, lesson.id)}
                              className="inline-flex items-center gap-1 min-h-[44px] px-2 rounded-lg text-xs font-medium text-[var(--accent-text)] hover:underline"
                            >
                              <span>Hanzi Lab</span>
                              <ArrowRight className="w-3.5 h-3.5" />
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
            <div className="space-y-4">
              {[
                { label: `${formatScript('课文词语', scriptMode)} · Core Vocabulary`, items: lesson.vocab },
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
                  <div className="divide-y divide-[var(--border)] rounded-xl bg-[var(--bg)] border border-[var(--border)] overflow-hidden">
                    {group.items.map((v) => {
                      const inFsrs = recordMap.has(v.id);
                      const displayWord = formatScript(v.word, scriptMode);

                      return (
                        <div
                          key={v.id}
                          className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span className="font-hanzi text-base font-semibold text-[var(--ink)]">
                                {displayWord}
                              </span>
                              <ToneColoredPinyin
                                pinyin={v.pinyin}
                                tones={v.tones}
                                text={v.word}
                                enabled={settings.toneColors}
                                className={`font-mono text-xs ${
                                  settings.toneColors ? '' : 'text-[var(--ink-muted)]'
                                }`}
                              />
                              <span className="px-1.5 py-0.5 rounded bg-[var(--surface-muted)] text-[0.6875rem] font-medium text-[var(--ink-muted)]">
                                {v.pos}
                              </span>
                            </div>
                            <p className="text-xs text-[var(--ink-muted)] leading-snug">
                              {v.gloss}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                void playMandarinAudio({ text: v.word, voice, rate })
                              }
                              aria-label={`Play pronunciation of ${v.word}`}
                              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                            {inFsrs ? (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--jade-soft)] text-[var(--jade-text)] text-[0.6875rem] font-semibold">
                                <Check className="w-3 h-3" />
                                In FSRS
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleEnrollLexeme(v.id)}
                                className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] text-[0.6875rem] font-semibold hover:opacity-90"
                              >
                                <Plus className="w-3 h-3" />
                                FSRS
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
            <div className="divide-y divide-[var(--border)] rounded-xl bg-[var(--bg)] border border-[var(--border)] overflow-hidden">
              {lesson.keySentences.map((ks) => {
                const showTr = showAllTranslations || revealedRefSentenceIds.has(ks.id);
                const isPlaying = playingSentenceId === ks.id;

                return (
                  <div key={ks.id} className="px-4 py-3.5 space-y-2">
                    <div className="flex flex-wrap items-end gap-x-0.5 gap-y-1.5 font-editorial-zh text-lg leading-[1.95]">
                      {ks.tokens.map((tok, idx) => {
                        if (tok.source === 'punct') {
                          return (
                            <span key={idx} className="text-[var(--ink-muted)]">
                              {formatScript(tok.text, scriptMode)}
                            </span>
                          );
                        }
                        const showPy = shouldShowPinyin(
                          settings.pinyinMode,
                          tok,
                          visibilityState
                        );
                        return (
                          <span key={idx} className="inline-flex flex-col items-center leading-none px-[1px]">
                            {showPy && (
                              <ToneColoredPinyin
                                pinyin={tok.pinyin}
                                tones={tok.tones}
                                text={tok.text}
                                enabled={settings.toneColors}
                                className={`text-[0.6875rem] font-mono leading-none mb-0.5 ${
                                  settings.toneColors ? '' : 'text-[var(--ink-muted)]'
                                }`}
                              />
                            )}
                            <span className="leading-[1.35]">
                              <ToneColoredWord
                                text={formatScript(tok.text, scriptMode)}
                                tones={tok.tones}
                                enabled={hanziToneColorsEnabled}
                              />
                            </span>
                          </span>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
                      <button
                        type="button"
                        onClick={() => void handlePlaySentence(ks)}
                        className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-lg font-medium transition-colors ${
                          isPlaying
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                            : 'hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Listen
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
                        className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-lg hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors"
                      >
                        {showTr ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        {showTr ? 'Hide English' : 'Translate'}
                      </button>
                    </div>

                    {showTr && (
                      <p className="text-sm text-[var(--ink-muted)] pt-1 border-t border-[var(--border)]">
                        {ks.translation}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Tab Panel: 温故 Z1–Z4 Bridge */}
          {refTab === 'bridge' && (
            <div className="space-y-4">
              {/* Foundation Mix & Readiness Card */}
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-4 space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="text-sm font-semibold text-[var(--ink)]">
                    Books 1-4 Foundation: {lessonBridge.b14SharePct}%
                  </div>
                  <div className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                    {formatCount(lessonBridge.b14Occurrences)} /{' '}
                    {formatCount(lessonBridge.totalHanziOccurrences)} character occurrences
                  </div>
                </div>

                <div
                  className="h-2 rounded-full bg-[var(--seal-soft)] overflow-hidden"
                  role="progressbar"
                  aria-label="Books 1-4 character share in this lesson"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={lessonBridge.b14SharePct}
                >
                  <div
                    className="h-full w-full origin-left rounded-full bg-[var(--jade-fill)] transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
                    style={{
                      transform: `scaleX(${Math.max(0, Math.min(1, lessonBridge.b14SharePct / 100))})`,
                    }}
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {([1, 2, 3, 4] as const).map((bookNum) => (
                    <span
                      key={bookNum}
                      className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[0.6875rem] font-medium tabular-nums text-[var(--ink-muted)]"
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
                    <button
                      type="button"
                      onClick={() => onOpenDiagnostic(lesson.id)}
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)] hover:bg-[var(--surface-muted)] text-xs font-semibold text-[var(--accent-text)] transition-colors"
                    >
                      <span>Check L{lesson.number} B1-4 Prereqs</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {lessonBridge.flaggedChars.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-[var(--border)]">
                    <div className="text-[0.6875rem] font-semibold text-[var(--amber-text)]">
                      Flagged Books 1-4 characters in this lesson (tap to listen):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {lessonBridge.flaggedChars.map((ch) => (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => void playMandarinAudio({ text: ch, voice, rate })}
                          className="min-h-[44px] px-3 rounded-xl bg-[var(--amber-soft)] border border-[var(--amber)]/40 text-sm font-hanzi font-semibold text-[var(--amber-text)] inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity"
                          aria-label={`Hear pronunciation of ${ch}`}
                        >
                          <span>{formatScript(ch, scriptMode)}</span>
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Thematic Predecessors */}
              {lessonBridge.predecessors.length > 0 && (
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-[var(--ink-muted)]">
                    Builds on Books 1-4
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {lessonBridge.predecessors.map((p) => (
                      <div
                        key={`${p.book}-${p.lesson}`}
                        className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] text-[0.6875rem] font-semibold text-[var(--ink-muted)] shrink-0">
                            Book {p.book} · L{p.lesson}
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
                        <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                          {p.connection}
                        </p>
                        {p.lessonMeta?.keySentence && (
                          <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] px-3 py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-hanzi text-sm text-[var(--ink)]">
                                {formatScript(p.lessonMeta.keySentence, scriptMode)}
                              </div>
                              {p.lessonMeta.keySentenceEn && (
                                <div className="text-[0.6875rem] text-[var(--ink-muted)]">
                                  {p.lessonMeta.keySentenceEn}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                void playMandarinAudio({
                                  text: p.lessonMeta!.keySentence!,
                                  voice,
                                  rate,
                                })
                              }
                              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-muted)] text-[var(--accent-text)] shrink-0 transition-colors"
                              aria-label={`Listen to ${p.lessonMeta.keySentence}`}
                            >
                              <Volume2 className="w-4 h-4" />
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
        </details>

        <details className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-1 text-[0.6875rem] text-[var(--ink-muted)]">
          <summary className="cursor-pointer min-h-[44px] flex items-center text-xs font-medium text-[var(--ink)]">
            Shadowing &amp; pronunciation privacy
          </summary>
          <p className="pb-3 leading-relaxed">
            Shadowing clips stay on this device in IndexedDB when “Save clips” is on (Settings)
            and are not included in JSON backups or WebDAV sync. Pronunciation checks use the
            browser's speech service (it may send audio to that service), are not available in
            every browser, and are rough hints, not graded scores.
          </p>
        </details>
        </div>

        {/* Inline Word & Hanzi Inspector (xl iPad / desktop) */}
        <aside
          aria-label="Word and Hanzi inspector"
          className="hidden xl:block xl:sticky xl:top-[calc(var(--safe-top)+5.5rem)] max-h-[calc(100dvh-var(--safe-top)-7.5rem)] overflow-y-auto overscroll-contain rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-4 space-y-3"
        >
          {selectedToken ? (
            (() => {
              const tokenProvenance = getTokenProvenance(selectedToken.token, lesson.number);
              const tokenPolyEvolution =
                Array.from(selectedToken.token.text)
                  .map((ch) => getPolyphoneEvolution(ch))
                  .find((e): e is NonNullable<typeof e> => Boolean(e)) ?? null;
              return (
                <div key={selectedToken.token.text} className="space-y-3 panel-reveal">
                  {renderWordInspectorContent(selectedToken, tokenProvenance, tokenPolyEvolution)}
                </div>
              );
            })()
          ) : (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
                Word &amp; Hanzi Inspector
              </div>
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                Tap any word in the reading pane to inspect its provenance, polyphone evolution,
                radical breakdown, example sentence, and FSRS actions here.
              </p>
            </div>
          )}
        </aside>
      </div>

      {/* Bottom Floating Audio Pill (Apple Podcasts-style) */}
      {sentences.length > 0 && targetSentence && (
        <div className="fixed kb-open:hidden bottom-[calc(var(--mobile-nav-h)+0.75rem)] shell-desktop:bottom-[calc(1.25rem+var(--safe-bottom))] left-[var(--main-left-offset)] right-[var(--safe-right)] z-30 px-4 pointer-events-none flex justify-center">
          <div className="pointer-events-auto w-full max-w-[600px] @container">
            <div
              role="region"
              aria-label="Audio playback controls"
              className="w-full rounded-full bg-[var(--surface)]/90 backdrop-blur-xl backdrop-saturate-[180%] border border-[var(--border)] px-2 @[340px]:px-2.5 py-1.5 flex items-center justify-between gap-1 @[340px]:gap-1.5 shadow-[inset_0_1px_0_var(--glass-edge),var(--shadow-popover)]"
            >
              {/* Play / Stop */}
              <button
                type="button"
                onClick={() => (isAudioActive ? stopPlayback() : void handlePlayAll())}
                aria-label={isAudioActive ? 'Stop playback' : 'Play all sentences'}
                className={`w-11 h-11 rounded-full bg-[var(--seal-fill)] text-white flex items-center justify-center shrink-0 hover:opacity-90 transition-opacity ${
                  isAudioActive ? 'ring-4 ring-[var(--seal-soft)]' : ''
                }`}
              >
                {isAudioActive ? (
                  <Square className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 translate-x-[0.5px]" />
                )}
              </button>

              {/* A-B Loop Toggle */}
              <button
                type="button"
                aria-pressed={isTargetLooping}
                aria-label={isTargetLooping ? 'Stop A-B loop' : 'Loop current sentence'}
                onClick={() => void handleToggleLoop(targetSentence)}
                className={`min-w-[44px] min-h-[44px] px-2.5 @[340px]:px-3 rounded-full text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  isTargetLooping
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span className="hidden @[340px]:inline">
                  {isTargetLooping ? 'Looping' : 'A-B Loop'}
                </span>
              </button>

              {/* Speed Selector: Segmented on wide containers, tap-to-cycle on narrow containers */}
              <div
                role="group"
                aria-label="Playback speed"
                className="hidden @[540px]:inline-flex items-center rounded-full bg-[var(--surface-muted)] p-0.5 border border-[var(--border)]"
              >
                {SPEED_OPTIONS.map((opt) => {
                  const active = rate === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setRate(opt)}
                      className={`min-h-[44px] px-2.5 rounded-full text-xs font-mono tabular-nums transition-colors ${
                        active
                          ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                      }`}
                    >
                      {formatSpeedLabel(opt)}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={cycleSpeed}
                aria-label={`Playback speed ${formatSpeedLabel(rate)}. Tap to change`}
                className="@[540px]:hidden min-h-[44px] min-w-[52px] px-2.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-xs font-mono font-semibold tabular-nums text-[var(--ink)] inline-flex items-center justify-center"
              >
                {formatSpeedLabel(rate)}
              </button>

              {/* Shadowing Record */}
              <button
                type="button"
                aria-pressed={isTargetRecording}
                aria-label={
                  isTargetRecording ? 'Stop shadowing recording' : 'Record shadowing audio'
                }
                onClick={() => void handleToggleRecord(targetSentence.id)}
                className={`min-h-[44px] px-2.5 @[340px]:px-3 rounded-full text-xs font-medium inline-flex items-center gap-1 @[340px]:gap-1.5 transition-colors whitespace-nowrap ${
                  isTargetRecording
                    ? 'bg-[var(--seal-fill)] text-white'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                }`}
              >
                {isTargetRecording ? (
                  <Square className="w-3.5 h-3.5" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
                <span>{isTargetRecording ? 'Stop' : 'Shadow'}</span>
              </button>

              {/* Quiet Progress Counter */}
              <span className="hidden @[540px]:inline font-mono text-xs tabular-nums text-[var(--ink-muted)] px-1.5 whitespace-nowrap">
                {targetIdx + 1}/{sentences.length}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 1-Tap Floating Word Popover (below xl; xl uses inline inspector aside) */}
      {selectedToken && (() => {
        const tokenProvenance = getTokenProvenance(selectedToken.token, lesson.number);
        const tokenPolyEvolution =
          Array.from(selectedToken.token.text)
            .map((ch) => getPolyphoneEvolution(ch))
            .find((e): e is NonNullable<typeof e> => Boolean(e)) ?? null;

        return (
          <div
            role="dialog"
            aria-label="Word details"
            className="xl:hidden fixed bottom-[calc(var(--mobile-nav-h)+5.25rem)] shell-desktop:bottom-[calc(6rem+var(--safe-bottom))] right-[calc(1rem+var(--safe-right))] left-[calc(1rem+var(--safe-left))] shell-desktop:left-auto shell-desktop:w-[360px] max-h-[min(30rem,calc(100dvh-var(--mobile-header-h)-var(--mobile-nav-h)-6rem))] shell-desktop:max-h-[min(32rem,calc(100dvh-var(--safe-top)-7rem-var(--safe-bottom)))] overflow-y-auto overscroll-contain z-40 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-popover)] p-4 space-y-3 sheet-popover-enter studio-glass-edge"
          >
            {renderWordInspectorContent(selectedToken, tokenProvenance, tokenPolyEvolution)}
          </div>
        );
      })()}
    </div>
  );
}
