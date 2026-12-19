import {
  Check,
  Eye,
  EyeOff,
  Languages,
  Layers,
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
import { ToneColoredWord } from '../components/ToneText.tsx';
import {
  getHanziInLesson,
  getHanziLexemeId,
  getLessonById,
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
  computeActiveTokenIndex,
  firstSpokenTokenIndex,
} from '../lib/karaoke.ts';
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
  createSpeechRecognizer,
  scorePronunciation,
  type PronunciationResult,
  type SpeechRecognizer,
} from '../lib/pronunciation.ts';
import { shouldShowPinyin, type PinyinMode } from '../lib/pinyinTools.ts';
import type { Sentence, TextToken } from '../types/curriculum.ts';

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

const PINYIN_MODES: Array<{ id: PinyinMode; label: string }> = [
  { id: 'adaptive', label: 'Adaptive' },
  { id: 'new-only', label: 'Bk5 New' },
  { id: 'full', label: 'Full' },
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

  // Dismiss the word inspector with Escape
  useEffect(() => {
    if (!selectedToken) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedToken(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedToken]);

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
    register,
    lessonId,
    showAllTranslations,
    revealedIds,
  ]);

  // During Play All, keep the active sentence comfortably in view
  useEffect(() => {
    if (!playingSentenceId) return;
    const el = sentenceArticleRef.current[playingSentenceId];
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const topBand = 132;
    const bottomBand = 96;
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

    if (lexemeId) {
      const res = await trackWordTap(lexemeId);
      if (res.tapCount >= 2) {
        tapNotice = `Tapped ${res.tapCount}× — prioritized for FSRS review`;
      } else if (res.autoAdded) {
        tapNotice = 'Added to FSRS review tracker';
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
    if (lexemeId) {
      const existing = recordMap.get(lexemeId) ?? createInitialRecord(lexemeId);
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
    const firstHanzi = Array.from(tok.text).find((c) => /\p{Script=Han}/u.test(c));
    const lessonMatch = firstHanzi ? getHanziInLesson(lessonId, firstHanzi) : undefined;
    const id =
      lexemeId ??
      (lessonMatch ? getHanziLexemeId(lessonMatch) : firstHanzi ? `c-${firstHanzi}` : undefined);
    if (id && !recordMap.has(id)) {
      await db.studyRecords.put(createInitialRecord(id, new Date(), 'recognize'));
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

  const matchedLexeme = selectedToken?.lexemeId ? LEXEME_MAP.get(selectedToken.lexemeId) : undefined;

  return (
    <div className="space-y-5">
      {/* Lesson & Register Header */}
      <div className="space-y-3">
        <LessonPicker
          selectedLessonId={lessonId}
          onSelectLesson={(id) => {
            stopPlayback();
            setLessonId(id);
            setSelectedToken(null);
            onLessonChange?.(id);
          }}
        />

        <div className="flex flex-wrap gap-1.5 bg-[var(--surface)] p-1 rounded-xl border border-[var(--border)] w-fit">
          {(
            [
              { id: 'main', label: '课文 Main' },
              { id: 'dialogue', label: '对话 Dialogue' },
              { id: 'reading', label: `阅读 ${lesson.readingTitle}` },
              { id: 'adult', label: '实战 Adult' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                stopPlayback();
                setRegister(tab.id);
              }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                register === tab.id
                  ? 'bg-[var(--seal-soft)] text-[var(--seal-text)] font-semibold'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Sticky Reading & HVPT Audio Toolbar */}
      <div className="sticky top-12 md:top-0 z-20 rounded-2xl bg-[var(--surface)]/95 backdrop-blur border border-[var(--border)] p-3 flex flex-wrap items-center justify-between gap-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[0.6875rem] font-semibold text-[var(--ink-muted)] mr-1">
            Pinyin:
          </span>
          {PINYIN_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onUpdateSettings({ pinyinMode: m.id })}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                settings.pinyinMode === m.id
                  ? 'bg-[var(--ink)] text-[var(--bg)]'
                  : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
              }`}
            >
              {m.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => onUpdateSettings({ toneColors: !settings.toneColors })}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
              settings.toneColors
                ? 'border-[var(--jade)] text-[var(--jade-text)] bg-[var(--jade-soft)]'
                : 'border-[var(--border)] text-[var(--ink-muted)]'
            }`}
          >
            Tones
          </button>

          <button
            type="button"
            onClick={() => setShowAllTranslations((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border ${
              showAllTranslations
                ? 'border-[var(--seal)] text-[var(--seal-text)] bg-[var(--seal-soft)]'
                : 'border-[var(--border)] text-[var(--ink-muted)]'
            }`}
          >
            <Languages className="w-3.5 h-3.5" />
            English
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border)] overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => setVoice('female')}
              className={`px-2.5 py-1 font-medium ${
                voice === 'female'
                  ? 'bg-[var(--seal-soft)] text-[var(--seal-text)]'
                  : 'text-[var(--ink-muted)]'
              }`}
              title="HVPT Voice A (Female)"
            >
              Voice A
            </button>
            <button
              type="button"
              onClick={() => setVoice('male')}
              className={`px-2.5 py-1 font-medium border-l border-[var(--border)] ${
                voice === 'male'
                  ? 'bg-[var(--seal-soft)] text-[var(--seal-text)]'
                  : 'text-[var(--ink-muted)]'
              }`}
              title="HVPT Voice B (Male)"
            >
              Voice B
            </button>
          </div>

          <select
            aria-label="Audio speed"
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
            className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-mono"
          >
            <option value={0.75}>0.75×</option>
            <option value={0.9}>0.90×</option>
            <option value={1.0}>1.00×</option>
            <option value={1.1}>1.10×</option>
          </select>

          <button
            type="button"
            onClick={handlePlayAll}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-11 rounded-xl text-xs font-semibold ${
              isPlayingAll
                ? 'bg-[var(--seal-fill)] text-white'
                : 'bg-[var(--jade-fill)] text-white'
            }`}
          >
            {isPlayingAll ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlayingAll ? 'Stop' : 'Play All'}
          </button>
        </div>
      </div>

      {micError && (
        <div className="rounded-xl bg-[var(--seal-soft)] border border-[var(--seal)] px-4 py-2.5 text-xs text-[var(--seal-text)]">
          {micError}
        </div>
      )}
      {/* Title Banner */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] px-5 py-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold flex items-baseline gap-2">
            <span className="font-hanzi text-2xl">
              {register === 'reading'
                ? lesson.readingTitle
                : register === 'adult'
                  ? lesson.adultDialogueTitle
                  : lesson.title}
            </span>
            <span className="text-sm font-normal text-[var(--ink-muted)]">
              {register === 'reading' ? lesson.readingTitleEn : lesson.titleEn}
            </span>
          </h2>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Tap any word for instant Pinyin, sandhi alerts &amp; FSRS tracking. While audio plays, the
            running box follows each word.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[var(--ink-muted)] font-mono">
            {formatCount(sentences.length)} segments
          </span>
          {onOpenQuiz && (
            <button
              type="button"
              onClick={() => onOpenQuiz(lessonId)}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-xl bg-[var(--seal-soft)] text-[var(--seal-text)] text-xs font-semibold hover:bg-[var(--seal-fill)] hover:text-white transition-colors"
            >
              <ListChecks className="w-3.5 h-3.5" />
              本课测验 Lesson Quiz
            </button>
          )}
        </div>
      </div>

      {/* Sentences Reader Stream */}
      <div className="space-y-3">
        {sentences.map((s) => {
          const isPlaying = playingSentenceId === s.id;
          const isLooping = loopSentenceId === s.id;
          const isRecording = recordingForId === s.id;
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
              className={`rounded-2xl bg-[var(--surface)] border p-4 sm:p-5 transition-colors ${
                isPlaying
                  ? 'border-[var(--seal)] ring-2 ring-[var(--seal-soft)]'
                  : 'border-[var(--border)]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  {s.speaker && (
                    <div className="text-xs font-semibold text-[var(--seal-text)] mb-1.5">
                      {s.speaker}：
                    </div>
                  )}

                  {/* Selectable prose with Ruby Pinyin + karaoke running box */}
                  <div
                    ref={(el) => {
                      sentenceTokensRef.current[s.id] = el;
                    }}
                    className="relative flex flex-wrap items-end gap-x-1 gap-y-2 leading-relaxed text-[22px] sm:text-[24px]"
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
                            {tok.text}
                          </span>
                        );
                      }

                      const showPy = shouldShowPinyin(settings.pinyinMode, tok, visibilityState);
                      const isNewWord = tok.source === 'book5-new' || tok.source === 'book5-reading';
                      const isSelected = selectedToken?.token === tok;
                      const isSpoken = isPlaying && activeTokenIdx === idx;

                      return (
                        <button
                          key={idx}
                          type="button"
                          data-token-idx={idx}
                          onClick={() => handleTapToken(tok)}
                          aria-current={isSpoken ? 'true' : undefined}
                          title={
                            tok.sandhi
                              ? `Tone sandhi: ${tok.pinyin} → ${tok.sandhi}`
                              : undefined
                          }
                          className={`group relative z-[1] inline-flex flex-col items-center px-1 py-0.5 rounded-lg transition-colors ${
                            isSelected
                              ? 'bg-[var(--seal-soft)] ring-1 ring-[var(--seal)]'
                              : 'hover:bg-[var(--surface-muted)]'
                          }`}
                        >
                          <span
                            className={`text-[0.6875rem] sm:text-xs font-mono leading-none mb-1 min-h-[13px] ${
                              showPy ? 'opacity-100' : 'opacity-0 group-hover:opacity-60'
                            } ${settings.toneColors ? `tone-${tok.tones[0] ?? 5}` : 'text-[var(--ink-muted)]'}`}
                          >
                            {tok.pinyin}
                          </span>
                          <span
                            className={`leading-tight ${
                              tok.sandhi
                                ? 'underline decoration-dotted decoration-[var(--accent)] underline-offset-4'
                                : isNewWord
                                  ? 'underline decoration-[var(--seal)]/40 decoration-2 underline-offset-4'
                                  : ''
                            }`}
                          >
                            <ToneColoredWord
                              text={tok.text}
                              tones={tok.tones}
                              enabled={settings.toneColors}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Sentence Controls Row */}
              <div className="mt-3 pt-2.5 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handlePlaySentence(s)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-11 rounded-lg bg-[var(--surface-muted)] hover:bg-[var(--border)] text-xs font-medium"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Listen
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleLoop(s)}
                    aria-pressed={isLooping}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-11 rounded-lg text-xs font-medium border ${
                      isLooping
                        ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)]'
                        : 'border-[var(--border)] text-[var(--ink-muted)]'
                    }`}
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    {isLooping ? 'Looping' : 'A-B Loop'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleRecord(s.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-11 rounded-lg text-xs font-medium border ${
                      isRecording
                        ? 'bg-[var(--seal-fill)] border-[var(--seal-fill)] text-white'
                        : 'border-[var(--border)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {isRecording ? <Square className="w-3 h-3" /> : <Mic className="w-3.5 h-3.5" />}
                    {isRecording ? 'Stop Rec' : 'Shadow'}
                  </button>
                  {asrSupported && (
                    <button
                      type="button"
                      onClick={() => void handleCheckPronunciation(s)}
                      disabled={listeningForId === s.id}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-11 rounded-lg text-xs font-medium border border-[var(--border)] text-[var(--ink-muted)] disabled:opacity-60"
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
                      onClick={() => new Audio(recordedAudio).play()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--amber-soft)] text-[var(--amber-text)] text-xs font-semibold"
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
                  className="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  {showTr ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showTr ? 'Hide English' : 'Translate'}
                </button>
              </div>

              {showTr && (
                <p className="mt-2.5 text-sm text-[var(--ink-muted)] bg-[var(--bg)] rounded-xl px-3.5 py-2 border border-[var(--border)]">
                  {s.translation}
                </p>
              )}

              {pronResults[s.id] && (
                <div className="mt-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2.5 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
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
                    className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface-muted)] px-3 py-2 text-[0.6875rem]"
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
                        className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] font-semibold"
                      >
                        Play saved
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteClip(clip.id)}
                        className="px-2 py-1 rounded-lg border border-[var(--border)] text-[var(--seal-text)] font-semibold"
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

      <details className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[0.6875rem] text-[var(--ink-muted)]">
        <summary className="cursor-pointer text-xs font-medium text-[var(--ink)]">
          Shadowing &amp; pronunciation privacy
        </summary>
        <p className="mt-2 leading-relaxed">
          Shadowing clips stay on this device in IndexedDB when “Save clips” is on (Settings) and
          are not included in JSON backups or WebDAV sync. Pronunciation checks use the browser’s
          speech service (it may send audio to that service), are not available in every browser,
          and are rough hints, not graded scores.
        </p>
      </details>

      {/* Tap-to-Inspect Word Popover */}
      {selectedToken && (
        <div
          role="dialog"
          aria-label="Word details"
          className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-5 right-4 left-4 md:left-auto md:w-96 z-40 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-popover)] p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-baseline gap-2.5">
                <span className="font-hanzi text-3xl font-bold">
                  <ToneColoredWord
                    text={selectedToken.token.text}
                    tones={selectedToken.token.tones}
                    enabled={settings.toneColors}
                  />
                </span>
                <span className="text-sm font-mono font-semibold text-[var(--seal-text)]">
                  {selectedToken.token.pinyin}
                </span>
                {selectedToken.token.sandhi && (
                  <span className="px-1.5 py-0.5 rounded bg-[var(--amber-soft)] text-[var(--amber-text)] text-[0.6875rem] font-mono">
                    spoken: {selectedToken.token.sandhi}
                  </span>
                )}
              </div>
              <div className="text-sm font-medium mt-1">{selectedToken.token.gloss}</div>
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
              className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)]"
              aria-label="Close word inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {matchedLexeme?.exampleSentence && (
            <div className="text-xs bg-[var(--bg)] rounded-xl p-2.5 border border-[var(--border)]">
              <div className="font-medium">{matchedLexeme.exampleSentence}</div>
              <div className="text-[var(--ink-muted)] mt-0.5">{matchedLexeme.exampleEnglish}</div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => playMandarinAudio({ text: selectedToken.token.text, voice, rate })}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-11 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-medium"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Speak
            </button>

            {matchedHanzi && (
              <button
                type="button"
                onClick={() => onOpenInHanziLab(matchedHanzi.char, matchedHanzi.lessonId)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-11 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] text-xs font-medium"
              >
                <Layers className="w-3.5 h-3.5" />
                Hanzi Lab ({matchedHanzi.char})
              </button>
            )}

            <button
              type="button"
              onClick={() => handleTrackForReview(selectedToken.token, selectedToken.lexemeId)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-11 rounded-lg bg-[var(--seal-soft)] text-[var(--seal-text)] text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              Review in FSRS
            </button>

            <button
              type="button"
              onClick={() => handleMarkKnown(selectedToken.token, selectedToken.lexemeId)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-11 rounded-lg bg-[var(--jade-soft)] text-[var(--jade-text)] text-xs font-semibold"
            >
              <Check className="w-3.5 h-3.5" />
              Mark Known
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
