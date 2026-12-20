import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Languages,
  ListChecks,
  Mic,
  Pause,
  Play,
  Plus,
  Repeat,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LessonPicker } from '../components/LessonPicker.tsx';
import { PoetryRecitationView } from '../components/PoetryRecitationView.tsx';
import { ToneColoredWord } from '../components/ToneText.tsx';
import {
  getHanziInLesson,
  getHanziLexemeId,
  getLessonById,
  HANZI_BY_CHAR,
  LEXEME_MAP,
  resolveLexemeId,
} from '../data/curriculum.ts';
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
  getShadowingClipsForLesson,
  logStudyActivity,
  saveShadowingClip,
  setPrereqKnowledge,
  trackWordTap,
  updateLatestClipFeedback,
  type AppSettings,
  type PrereqStatusRecord,
  type ShadowingClipRecord,
} from '../lib/db.ts';
import { createInitialRecord, type StudyRecord } from '../lib/fsrs.ts';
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
import { formatScript, toTraditional, type ScriptMode } from '../lib/scriptConverter.ts';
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
  onLessonChange?: (lessonId: string) => void;
}

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

const SPEED_OPTIONS = [0.75, 1.0, 1.15] as const;

const formatSpeedLabel = (val: number) => `${val === 1 ? '1.0' : val}×`;

const FONT_SIZE_OPTIONS = [
  { id: 'sm' as const, label: 'A−', pxLabel: '20px', textClass: 'text-[20px]' },
  { id: 'md' as const, label: 'A', pxLabel: '22px', textClass: 'text-[22px]' },
  { id: 'lg' as const, label: 'A+', pxLabel: '26px', textClass: 'text-[26px]' },
];

const PINYIN_MODES: Array<{ id: PinyinMode; label: string }> = [
  { id: 'new-only', label: 'New 生字 Only' },
  { id: 'adaptive', label: 'Unmastered Only' },
  { id: 'full', label: 'All' },
  { id: 'off', label: 'Off' },
];

export function ReaderPage({
  initialLessonId = 'lesson-1',
  records,
  prereqs,
  settings,
  onUpdateSettings,
  onRefreshData,
  onOpenInHanziLab,
  onOpenQuiz,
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
  const [activeSentenceId, setActiveSentenceId] = useState<string | null>(null);

  const scriptMode: ScriptMode = settings.scriptMode ?? 'simplified';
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
  const sentenceTokensRef = useRef<Record<string, HTMLDivElement | null>>({});
  const sentenceArticleRef = useRef<Record<string, HTMLElement | null>>({});

  const [selectedToken, setSelectedToken] = useState<{
    token: TextToken;
    lexemeId?: string;
    tapNotice?: string;
  } | null>(null);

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
  const recordedUrlsRef = useRef<Record<string, string>>({});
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
  }, [lessonId]);

  useEffect(() => {
    recordedUrlsRef.current = recordedUrls;
  }, [recordedUrls]);

  useEffect(() => {
    recorderRef.current = createShadowingRecorder();
    const recognizer = createSpeechRecognizer();
    recognizerRef.current = recognizer;
    setAsrSupported(recognizer.isSupported);
    return () => {
      playRunRef.current += 1;
      playAllActiveRef.current = false;
      loopActiveRef.current = null;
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
    return { prereqKnownChars, prereqNeedsReviewChars, masteredLexemeIds };
  }, [prereqs, records]);

  const recordMap = useMemo(() => new Map(records.map((r) => [r.lexemeId, r])), [records]);

  const getResolvedLexemeId = useCallback(
    (tok: TextToken, existingLexemeId?: string): string | undefined => {
      if (existingLexemeId) return existingLexemeId;
      const firstHanzi = Array.from(tok.text).find((c) => /\p{Script=Han}/u.test(c));
      if (!firstHanzi) return undefined;
      const lessonMatch = getHanziInLesson(lessonId, firstHanzi);
      if (lessonMatch) return getHanziLexemeId(lessonMatch);
      return `c-${firstHanzi}`;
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

  // Measure the active token's box relative to its sentence container
  useLayoutEffect(() => {
    if (!spokenToken) {
      setBoxRect(null);
      return;
    }
    const container = sentenceTokensRef.current[spokenToken.sentenceId];
    const el = container?.querySelector<HTMLElement>(
      `[data-token-idx="${spokenToken.tokenIdx}"]`
    );
    if (!container || !el) {
      setBoxRect(null);
      return;
    }
    setBoxRect({
      sentenceId: spokenToken.sentenceId,
      tokenIdx: spokenToken.tokenIdx,
      left: el.offsetLeft,
      top: el.offsetTop,
      width: el.offsetWidth,
      height: el.offsetHeight,
    });
  }, [
    spokenToken,
    measureTick,
    settings.pinyinMode,
    settings.toneColors,
    readerFontSize,
    scriptMode,
    register,
    lessonId,
    showAllTranslations,
    revealedIds,
    forceProseOnLesson7,
  ]);

  // During Play All, keep the active sentence comfortably in view above the floating pill
  useEffect(() => {
    if (!playingSentenceId) return;
    const el = sentenceArticleRef.current[playingSentenceId];
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const topBand = 132;
    const bottomBand = 148;
    if (rect.top < topBand || rect.bottom > window.innerHeight - bottomBand) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    }
  }, [playingSentenceId]);

  const handlePlaySentence = async (s: Sentence) => {
    const runId = playRunRef.current + 1;
    playRunRef.current = runId;
    playAllActiveRef.current = false;
    setIsPlayingAll(false);
    loopActiveRef.current = null;
    setLoopSentenceId(null);
    setActiveSentenceId(s.id);

    beginSentenceKaraoke(s);
    const text = sentencePlainText(s);
    await playMandarinAudio({
      text,
      audioKey: s.audioKey,
      voice,
      rate,
      onProgress: progressHandlerFor(s, runId),
    });
    await logStudyActivity(`read-${s.id}`, 'input', Math.max(4, Math.round(text.length * 0.4)));
    onRefreshData();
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
    const text = sentencePlainText(s);

    while (loopActiveRef.current === s.id && playRunRef.current === runId) {
      beginSentenceKaraoke(s);
      await playMandarinAudio({
        text,
        audioKey: s.audioKey,
        voice,
        rate,
        onProgress: progressHandlerFor(s, runId),
      });
      await logStudyActivity(`shadow-${s.id}`, 'fluency', Math.max(4, Math.round(text.length * 0.4)));
      if (loopActiveRef.current !== s.id || playRunRef.current !== runId) break;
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

    const runId = playRunRef.current + 1;
    playRunRef.current = runId;
    loopActiveRef.current = null;
    setLoopSentenceId(null);
    playAllActiveRef.current = true;
    setIsPlayingAll(true);

    for (const s of sentences) {
      if (!playAllActiveRef.current || playRunRef.current !== runId) break;
      beginSentenceKaraoke(s);
      const text = sentencePlainText(s);
      await playMandarinAudio({
        text,
        audioKey: s.audioKey,
        voice,
        rate,
        onProgress: progressHandlerFor(s, runId),
      });
      await logStudyActivity(`listen-${s.id}`, 'input', Math.max(4, Math.round(text.length * 0.4)));
      if (!playAllActiveRef.current || playRunRef.current !== runId) break;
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
    if (!rec?.isSupported) {
      setMicError('Speech recognition is not available in this browser.');
      return;
    }
    if (recordingForId) {
      setMicError('Stop the recording before checking pronunciation.');
      return;
    }
    setMicError(null);
    stopPlayback();
    setListeningForId(s.id);
    try {
      const { transcript } = await rec.listenOnce(7000);
      const target = sentencePlainText(s);
      const targetPinyin = s.tokens
        .filter((tk) => tk.source !== 'punct')
        .map((tk) => tk.pinyin)
        .join(' ');
      const result = scorePronunciation(target, transcript, targetPinyin);
      setPronResults((prev) => ({ ...prev, [s.id]: result }));
      // Only attach feedback to a clip recorded in this session.
      if (settings.saveShadowingClips && recordedUrlsRef.current[s.id]) {
        await updateLatestClipFeedback(s.id, transcript, result.score);
        await reloadClipsForLesson();
      }
    } catch (err) {
      setMicError(err instanceof Error ? err.message : 'Pronunciation check failed.');
    } finally {
      setListeningForId(null);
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

    // Only track tap priority on words already enrolled in FSRS; bare taps never auto-enroll.
    if (lexemeId && recordMap.has(lexemeId)) {
      const res = await trackWordTap(lexemeId);
      if (res.tapCount >= 2) {
        tapNotice = `Tapped ${res.tapCount}× — prioritized for FSRS review`;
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
      const existing = recordMap.get(id) ?? createInitialRecord(id);
      const boosted = {
        ...existing,
        updatedAt: new Date().toISOString(),
        fsrsCard: {
          ...existing.fsrsCard,
          stability: Math.max(existing.fsrsCard.stability, 5),
          reps: Math.max(existing.fsrsCard.reps, 1),
          due: new Date(Date.now() + 7 * 86400000),
        },
      };
      await db.studyRecords.put(boosted);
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
      const now = new Date();
      const existing = recordMap.get(id);
      if (!existing) {
        await db.studyRecords.put(createInitialRecord(id, now, 'recognize'));
      } else if (existing.fsrsCard.stability >= 3.0) {
        const fresh = createInitialRecord(id, now, existing.skillStage);
        await db.studyRecords.put({
          ...existing,
          updatedAt: now.toISOString(),
          fsrsCard: fresh.fsrsCard,
        });
      }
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

  return (
    <div className="space-y-5">
      {/* Lesson Picker */}
      <LessonPicker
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
        className={`sticky top-12 md:top-0 ${
          aaOpen ? 'z-40' : 'z-20'
        } rounded-2xl bg-[var(--surface)]/85 backdrop-blur-xl border border-[var(--border)] shadow-[var(--shadow-subtle)] px-3 py-2 flex flex-wrap items-center justify-between gap-2`}
      >
        {/* 4-Register Segmented Control */}
        <div
          role="tablist"
          aria-label="Reading registers"
          className="bg-[var(--surface-muted)] p-1 rounded-xl inline-flex flex-wrap gap-0.5"
        >
          {(
            [
              { id: 'main', label: `${formatScript('课文', scriptMode)} Text` },
              { id: 'dialogue', label: `${formatScript('对话', scriptMode)} Dialogue` },
              { id: 'reading', label: `${formatScript('阅读', scriptMode)} Reading` },
              { id: 'adult', label: `${formatScript('成人对话', scriptMode)} Adult` },
            ] as const
          ).map((tab) => {
            const active = register === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  stopPlayback();
                  setRegister(tab.id);
                }}
                className={`min-h-[44px] px-2.5 rounded-lg text-xs inline-flex items-center whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Right Controls: Script Toggle, English Toggle, Aa Popover */}
        <div className="flex items-center gap-1.5 relative">
          <div
            role="group"
            aria-label="Chinese script"
            className="bg-[var(--surface-muted)] p-0.5 rounded-xl inline-flex border border-[var(--border)]"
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
            onClick={() => setShowAllTranslations((v) => !v)}
            className={`min-h-[44px] inline-flex items-center gap-1.5 px-2.5 rounded-xl border text-xs font-medium transition-colors ${
              showAllTranslations
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            <Languages className="w-3.5 h-3.5" />
            <span>English</span>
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
                aria-label="Typography and reading options"
                className="absolute right-0 top-[calc(100%+0.5rem)] z-30 w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-popover)] p-4 space-y-4"
              >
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

      {/* Centered Editorial Reading Column */}
      <div className="max-w-[680px] mx-auto space-y-5 pb-28">
        {micError && (
          <div className="rounded-xl bg-[var(--seal-soft)] border border-[var(--seal)] px-4 py-2.5 text-xs text-[var(--seal-text)]">
            {micError}
          </div>
        )}

        {isPoetryEligible && !forceProseOnLesson7 ? (
          <PoetryRecitationView
            lesson={lesson}
            initialRegister={register === 'reading' ? 'reading' : 'main'}
            scriptMode={scriptMode}
            pinyinMode={settings.pinyinMode}
            toneColors={settings.toneColors}
            visibilityState={visibilityState}
            playingSentenceId={playingSentenceId}
            onPlaySentence={handlePlaySentence}
            onTapToken={handleTapToken}
            onSwitchToStandardReader={() => setForceProseOnLesson7(true)}
          />
        ) : (
          <>
            {/* Quiet Editorial Header */}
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

            {/* Single Calm Editorial Sheet */}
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
                      {s.tokens.map((tok, idx) => {
                        if (tok.source === 'punct') {
                          return (
                            <span
                              key={idx}
                              className="relative z-[1] text-[var(--ink-muted)] select-text pb-0.5"
                            >
                              {formatScript(tok.text, scriptMode)}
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
                        const displayText = formatScript(tok.text, scriptMode);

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
                            title={
                              tok.sandhi
                                ? `Tone sandhi: ${tok.pinyin} → ${tok.sandhi}`
                                : undefined
                            }
                            className={`group relative z-[1] inline-flex flex-col items-center px-1 py-0.5 rounded-lg transition-colors ${
                              isSelected
                                ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]'
                                : 'hover:bg-[var(--surface-muted)]'
                            }`}
                          >
                            <span
                              className={`text-[0.6875rem] font-mono leading-none mb-1 min-h-[13px] ${
                                showPy ? 'opacity-100' : 'opacity-0 group-hover:opacity-60'
                              } ${
                                settings.toneColors
                                  ? `tone-${tok.tones[0] ?? 5}`
                                  : 'text-[var(--ink-muted)]'
                              }`}
                            >
                              {tok.pinyin}
                            </span>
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
                                enabled={settings.toneColors}
                              />
                            </span>
                          </button>
                        );
                      })}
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
                            disabled={listeningForId === s.id}
                            className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-lg hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] font-medium disabled:opacity-60 transition-colors"
                          >
                            <Mic className="w-3.5 h-3.5" />
                            {listeningForId === s.id ? 'Listening…' : 'Check pron.'}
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

            <details className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-1 text-[0.6875rem] text-[var(--ink-muted)]">
              <summary className="cursor-pointer min-h-[44px] flex items-center text-xs font-medium text-[var(--ink)]">
                Shadowing &amp; pronunciation privacy
              </summary>
              <p className="pb-3 leading-relaxed">
                Shadowing clips stay on this device in IndexedDB when “Save clips” is on (Settings)
                and are not included in JSON backups or WebDAV sync. Pronunciation checks use the
                browser’s speech service (it may send audio to that service), are not available in
                every browser, and are rough hints, not graded scores.
              </p>
            </details>
          </>
        )}
      </div>

      {/* Bottom Floating Audio Pill (Apple Podcasts-style) */}
      {sentences.length > 0 && targetSentence && (
        <div
          role="region"
          aria-label="Audio playback controls"
          className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-5 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-[600px] rounded-full bg-[var(--surface)]/90 backdrop-blur-xl border border-[var(--border)] shadow-[var(--shadow-popover)] px-2.5 py-1.5 flex items-center justify-between gap-1.5"
        >
          {/* Play / Pause */}
          <button
            type="button"
            onClick={() => (isAudioActive ? stopPlayback() : void handlePlayAll())}
            aria-label={isAudioActive ? 'Pause playback' : 'Play all sentences'}
            className="w-11 h-11 rounded-full bg-[var(--seal-fill)] text-white flex items-center justify-center shrink-0 hover:opacity-90 transition-opacity"
          >
            {isAudioActive ? (
              <Pause className="w-4 h-4" />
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
            className={`min-h-[44px] px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              isTargetLooping
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            <span>{isTargetLooping ? 'Looping' : 'A-B Loop'}</span>
          </button>

          {/* Speed Selector: Segmented on sm+, tap-to-cycle on narrow mobile */}
          <div
            role="group"
            aria-label="Playback speed"
            className="hidden sm:inline-flex items-center rounded-full bg-[var(--surface-muted)] p-0.5 border border-[var(--border)]"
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
            className="sm:hidden min-h-[44px] min-w-[52px] px-2.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-xs font-mono font-semibold tabular-nums text-[var(--ink)] inline-flex items-center justify-center"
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
            className={`min-h-[44px] px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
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
          <span className="hidden sm:inline font-mono text-xs tabular-nums text-[var(--ink-muted)] px-1.5 whitespace-nowrap">
            {targetIdx + 1}/{sentences.length}
          </span>
        </div>
      )}

      {/* 1-Tap Floating Word Popover */}
      {selectedToken && (
        <div
          role="dialog"
          aria-label="Word details"
          className="fixed bottom-[calc(8.75rem+env(safe-area-inset-bottom))] md:bottom-24 right-4 left-4 md:left-auto md:w-[360px] z-40 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-popover)] p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-hanzi text-3xl font-bold leading-none">
                  <ToneColoredWord
                    text={formatScript(selectedToken.token.text, scriptMode)}
                    tones={selectedToken.token.tones}
                    enabled={settings.toneColors}
                  />
                </span>
                {selectedAlternateScript && (
                  <span className="text-xs font-hanzi text-[var(--ink-muted)]">
                    {selectedAlternateScript.label} {selectedAlternateScript.text}
                  </span>
                )}
                <span className="text-sm font-mono font-semibold text-[var(--accent-text)]">
                  {selectedToken.token.pinyin}
                </span>
                {selectedToken.token.sandhi && (
                  <span className="px-1.5 py-0.5 rounded bg-[var(--amber-soft)] text-[var(--amber-text)] text-[0.6875rem] font-mono">
                    spoken: {selectedToken.token.sandhi}
                  </span>
                )}
              </div>
              <div className="text-sm font-medium text-[var(--ink)] mt-1.5">
                {selectedToken.token.gloss}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                <span className="px-2 py-0.5 rounded-md bg-[var(--surface-muted)] text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
                  {selectedToken.token.source}
                </span>
                {selectedToken.tapNotice && (
                  <span className="text-[0.6875rem] text-[var(--amber-text)] font-medium">
                    {selectedToken.tapNotice}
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
              onClick={() =>
                void handleTrackForReview(selectedToken.token, selectedToken.lexemeId)
              }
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
              onClick={() =>
                void playMandarinAudio({ text: selectedToken.token.text, voice, rate })
              }
              className="inline-flex items-center gap-1 px-2.5 min-h-[44px] rounded-xl border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink)]"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Speak
            </button>

            <button
              type="button"
              onClick={() => void handleMarkKnown(selectedToken.token, selectedToken.lexemeId)}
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
        </div>
      )}
    </div>
  );
}
