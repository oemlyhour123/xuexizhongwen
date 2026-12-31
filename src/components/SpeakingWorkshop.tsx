import { Eye, EyeOff, Mic, Pause, Play, Square, Trash2, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  createShadowingRecorder,
  playMandarinAudio,
  preparePlaybackAudioElement,
  stopAllAudio,
  type ShadowingRecorder,
} from '../lib/audio.ts';
import {
  deleteShadowingClip,
  getShadowingClipsForLesson,
  logStudyActivity,
  saveShadowingClip,
  type AppSettings,
  type ShadowingClipRecord,
} from '../lib/db.ts';
import { SpeakingPractice } from './study/SpeakingPractice.tsx';
import type { LessonData } from '../types/curriculum.ts';
import {
  Button,
  ChapterHeading,
  EmptyState,
  IconButton,
  InlineNotice,
  SectionHeader,
  SegmentedControl,
  StatusLine,
  StudyExpression,
  StudySurface,
} from './ui/index.ts';

export interface SpeakingWorkshopProps {
  lesson: LessonData;
  settings: AppSettings;
  onRefreshData: () => void;
}

interface SessionClip {
  url: string;
  blob: Blob;
  mimeType: string;
  createdAt: string;
}

type RecorderPhase = 'idle' | 'requesting' | 'recording' | 'processing';

const WAVEFORM_BAR_COUNT = 28;

const SELF_EVAL_ITEMS = [
  'Target grammar used',
  'Tones clear',
  'Natural pace',
] as const;

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Deterministic decorative fallback used only when Web Audio waveform decoding
 * is unavailable or fails. Not presented as measured microphone activity.
 */
function decorativeFallbackWaveform(seed: number, count: number): number[] {
  const bars: number[] = [];
  let state = Math.max(1, seed | 0);
  for (let i = 0; i < count; i += 1) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    const rand = (state % 1000) / 1000;
    const envelope = Math.sin(((i + 0.5) / count) * Math.PI);
    const amp = 0.2 + Math.min(0.8, (0.28 + 0.54 * rand) * (0.55 + 0.45 * envelope));
    bars.push(Math.max(0.2, Math.min(1, amp)));
  }
  return bars;
}

async function computeWaveformBars(
  blob: Blob,
  count = WAVEFORM_BAR_COUNT
): Promise<{ bars: number[]; measured: boolean }> {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtx) {
    return { bars: decorativeFallbackWaveform(blob.size || 42, count), measured: false };
  }

  let ctx: AudioContext | null = null;
  try {
    const arrayBuffer = await blob.arrayBuffer();
    ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    if (!channelData || channelData.length === 0) {
      return { bars: decorativeFallbackWaveform(blob.size || 42, count), measured: false };
    }

    const blockSize = Math.max(1, Math.floor(channelData.length / count));
    const rawPeaks: number[] = [];
    let maxPeak = 0;

    for (let i = 0; i < count; i += 1) {
      const start = i * blockSize;
      const end = Math.min(channelData.length, start + blockSize);
      let peak = 0;
      for (let j = start; j < end; j += 1) {
        const val = Math.abs(channelData[j]);
        if (val > peak) peak = val;
      }
      rawPeaks.push(peak);
      if (peak > maxPeak) maxPeak = peak;
    }

    if (maxPeak <= 0.0001) {
      return { bars: decorativeFallbackWaveform(blob.size || 42, count), measured: false };
    }

    return {
      bars: rawPeaks.map((peak) => Math.max(0.16, Math.min(1, peak / maxPeak))),
      measured: true,
    };
  } catch {
    return { bars: decorativeFallbackWaveform(blob.size || 42, count), measured: false };
  } finally {
    if (ctx) {
      ctx.close().catch(() => {
        // ignore close failures
      });
    }
  }
}

interface WaveformPlaybackRowProps {
  blob: Blob;
  label: string;
  storageNote: string;
  isTemporary?: boolean;
  onDelete: () => void;
}

function WaveformPlaybackRow({
  blob,
  label,
  storageNote,
  isTemporary = false,
  onDelete,
}: WaveformPlaybackRowProps) {
  const [waveState, setWaveState] = useState<{ bars: number[]; measured: boolean }>(() => ({
    bars: decorativeFallbackWaveform(blob.size || 42, WAVEFORM_BAR_COUNT),
    measured: false,
  }));
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setWaveState({
      bars: decorativeFallbackWaveform(blob.size || 42, WAVEFORM_BAR_COUNT),
      measured: false,
    });
    void computeWaveformBars(blob, WAVEFORM_BAR_COUNT).then((next) => {
      if (!cancelled) setWaveState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [blob]);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob);
    const audio = new Audio(objectUrl);
    preparePlaybackAudioElement(audio);
    audioRef.current = audio;

    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);

    const syncDuration = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime || 0);
      syncDuration();
    };
    const onEnded = () => {
      setPlaying(false);
      setCurrentTime(0);
    };
    const onPause = () => setPlaying(false);
    const onPlay = () => setPlaying(true);

    audio.addEventListener('loadedmetadata', syncDuration);
    audio.addEventListener('durationchange', syncDuration);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('play', onPlay);

    return () => {
      audio.pause();
      audio.removeEventListener('loadedmetadata', syncDuration);
      audio.removeEventListener('durationchange', syncDuration);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('play', onPlay);
      audioRef.current = null;
      URL.revokeObjectURL(objectUrl);
    };
  }, [blob]);

  const handleTogglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().catch(() => {
        setPlaying(false);
      });
    } else {
      audio.pause();
    }
  };

  const playedFraction =
    duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : playing ? 0.01 : 0;

  return (
    <div className="space-y-2.5 pt-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--ink-secondary-text)]">
          Saved response
        </span>
        <span
          className={`text-xs ${
            isTemporary ? 'text-[var(--amber-text)] font-medium' : 'text-[var(--ink-muted)]'
          }`}
        >
          {storageNote}
        </span>
      </div>

      <div className="flex items-center gap-3">
        <IconButton
          label={playing ? `Pause ${label}` : `Play ${label}`}
          variant="secondary"
          onClick={handleTogglePlay}
          className="rounded-full"
        >
          {playing ? (
            <Pause className="w-4 h-4" />
          ) : (
            <Play className="w-4 h-4 ml-0.5" />
          )}
        </IconButton>

        <div
          className="h-8 flex items-center gap-[3px] flex-1 min-w-0"
          role="img"
          aria-label={
            waveState.measured
              ? `${label} audio waveform`
              : `${label} decorative playback indicator`
          }
        >
          {waveState.bars.map((amp, i) => {
            const isPlayed = i / waveState.bars.length < playedFraction;
            return (
              <span
                key={i}
                style={{ height: `${Math.round(amp * 100)}%` }}
                className={`flex-1 rounded-full transition-colors duration-150 ease-[var(--ease-out)] ${
                  isPlayed
                    ? 'bg-[var(--accent-fill)]'
                    : waveState.measured
                      ? 'bg-[var(--border-strong)]'
                      : 'bg-[var(--border)]'
                }`}
              />
            );
          })}
        </div>

        <span className="font-mono text-xs tabular-nums text-[var(--ink-muted)] shrink-0">
          {playing || currentTime > 0
            ? `${formatClock(currentTime)} / ${formatClock(duration)}`
            : duration > 0
              ? formatClock(duration)
              : '--:--'}
        </span>

        <IconButton
          label={`Delete ${label}`}
          variant="quiet"
          onClick={onDelete}
          className="hover:text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
        >
          <Trash2 className="w-4 h-4" />
        </IconButton>
      </div>
    </div>
  );
}

function classifyRecorderError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('denied') || lower.includes('permission') || lower.includes('notallowed')) {
    return 'Microphone permission was blocked. Allow microphone access in your browser settings, then tap Record to try again.';
  }
  if (lower.includes('notfound') || lower.includes('no microphone') || lower.includes('device')) {
    return 'No microphone was detected. Connect a microphone and try again.';
  }
  if (lower.includes('busy') || lower.includes('in use') || lower.includes('notreadable')) {
    return 'Your microphone is currently in use by another app. Close it and tap Record again.';
  }
  return message || 'Microphone access was denied or unavailable. Please try again.';
}

function getGuidedPrompts(lesson: LessonData) {
  const prompts = new Map<string, { id: string; text: string; pinyin: string; translation: string }>();
  for (const sentence of [...lesson.keySentences, ...lesson.dialogue]) {
    const text = sentence.tokens.map((token) => token.text).join('');
    const length = (text.match(/\p{Script=Han}/gu) ?? []).length;
    if (!length || (!lesson.keySentences.includes(sentence) && length > 24) || prompts.has(text)) continue;
    prompts.set(text, {
      id: sentence.id,
      text,
      pinyin: sentence.tokens.map((token) => token.sandhi || token.pinyin).filter(Boolean).join(' '),
      translation: sentence.translation,
    });
  }
  return [...prompts.values()];
}

export function SpeakingWorkshop(props: SpeakingWorkshopProps) {
  const prompts = useMemo(() => getGuidedPrompts(props.lesson), [props.lesson]);
  const [mode, setMode] = useState<'guided' | 'free'>(() => prompts.length ? 'guided' : 'free');
  const activeMode = prompts.length ? mode : 'free';
  return (
    <div className="space-y-5">
      <SegmentedControl ariaLabel="Speaking workshop mode" value={activeMode} onChange={(next) => {
        stopAllAudio();
        setMode(next);
      }} options={[
        { id: 'guided', label: 'Guided Repeat', disabled: !prompts.length },
        { id: 'free', label: 'Free Discussion' },
      ]} />
      {activeMode === 'guided' && <GuidedRepeat key={props.lesson.id} prompts={prompts} {...props} />}
      <div hidden={activeMode !== 'free'}><FreeDiscussion {...props} active={activeMode === 'free'} /></div>
    </div>
  );
}

function GuidedRepeat({ prompts, lesson, settings, onRefreshData }: SpeakingWorkshopProps & {
  prompts: ReturnType<typeof getGuidedPrompts>;
}) {
  const [index, setIndex] = useState(0);
  const prompt = prompts[index];
  const next = () => setIndex(index + 1);
  if (!prompt) {
    return (
      <StudySurface padding="md" className="space-y-3">
        <p className="font-semibold text-[var(--ink)]">You reached the end of Guided Repeat.</p>
        <Button variant="secondary" onClick={() => setIndex(0)}>Repeat from the start</Button>
      </StudySurface>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[var(--ink-muted)]" aria-live="polite">Prompt {index + 1} of {prompts.length}</p>
        <Button variant="quiet" size="sm" disabled={index === 0} onClick={() => setIndex(index - 1)}>Previous prompt</Button>
      </div>
      <SpeakingPractice key={prompt.id} targetZh={prompt.text} targetPinyin={prompt.pinyin} translation={prompt.translation}
        lessonId={lesson.id} voice={settings.voiceGender} scriptMode={settings.scriptMode}
        onContinue={next} onSkip={next} onRefreshData={onRefreshData} />
    </div>
  );
}

function FreeDiscussion({ lesson, settings, onRefreshData, active }: SpeakingWorkshopProps & { active: boolean }) {
  const [revealedEnglish, setRevealedEnglish] = useState<Record<string, boolean>>({});
  const [rubricChecks, setRubricChecks] = useState<Record<string, [boolean, boolean, boolean]>>({});
  const [persistedClips, setPersistedClips] = useState<Record<string, ShadowingClipRecord>>({});
  const [sessionClips, setSessionClips] = useState<Record<string, SessionClip>>({});
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [phase, setPhase] = useState<RecorderPhase>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [interruptedKey, setInterruptedKey] = useState<string | null>(null);
  const [interruptedReason, setInterruptedReason] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const recorderRef = useRef<ShadowingRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const startSeqRef = useRef<number>(0);
  const activeKeyRef = useRef<string | null>(null);
  const sessionClipsRef = useRef<Record<string, SessionClip>>({});
  sessionClipsRef.current = sessionClips;
  activeKeyRef.current = activeKey;

  const promptKey = useCallback((idx: number) => `speak-${lesson.id}-${idx}`, [lesson.id]);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const loadClips = useCallback(async () => {
    const prefix = `speak-${lesson.id}-`;
    const rows = await getShadowingClipsForLesson(lesson.id);
    const latestByKey: Record<string, ShadowingClipRecord> = {};
    for (const row of rows) {
      if (row.sentenceId.startsWith(prefix) && !latestByKey[row.sentenceId]) {
        latestByKey[row.sentenceId] = row;
      }
    }
    setPersistedClips(latestByKey);
  }, [lesson.id]);

  useEffect(() => {
    let active = true;
    const prefix = `speak-${lesson.id}-`;
    void getShadowingClipsForLesson(lesson.id).then((rows) => {
      if (!active) return;
      const latestByKey: Record<string, ShadowingClipRecord> = {};
      for (const row of rows) {
        if (row.sentenceId.startsWith(prefix) && !latestByKey[row.sentenceId]) {
          latestByKey[row.sentenceId] = row;
        }
      }
      setPersistedClips(latestByKey);
    });

    const onClipsChanged = () => {
      void loadClips();
    };
    window.addEventListener('zhongwen5-clips-changed', onClipsChanged);
    return () => {
      active = false;
      window.removeEventListener('zhongwen5-clips-changed', onClipsChanged);
    };
  }, [lesson.id, loadClips]);

  // Release the microphone before another lesson or speaking mode becomes active.
  useLayoutEffect(() => {
    startSeqRef.current += 1;
    stopTimer();
    recorderRef.current?.cancel();
    setActiveKey(null);
    setPhase('idle');
    setElapsedSec(0);
    setRecordError(null);
    setInterruptedKey(null);
    setInterruptedReason(null);
    setStatusMessage(null);
  }, [lesson.id, active, stopTimer]);

  // Clean up timer, recorder, and session object URLs on unmount.
  useEffect(() => {
    return () => {
      startSeqRef.current += 1;
      stopTimer();
      recorderRef.current?.cancel();
      for (const clip of Object.values(sessionClipsRef.current)) {
        URL.revokeObjectURL(clip.url);
      }
    };
  }, [stopTimer]);

  const handleToggleRecord = async (key: string) => {
    if (phase === 'requesting' || phase === 'processing') return;

    setRecordError(null);
    setStatusMessage(null);
    if (interruptedKey === key) {
      setInterruptedKey(null);
      setInterruptedReason(null);
    }

    if (phase === 'recording' && activeKey === key) {
      stopTimer();
      setPhase('processing');
      const measuredSec = Math.max(
        1,
        Math.round((Date.now() - startedAtRef.current) / 1000)
      );

      let result: Awaited<ReturnType<ShadowingRecorder['stop']>> = null;
      try {
        result = (await recorderRef.current?.stop()) ?? null;
      } catch (err) {
        setActiveKey(null);
        setPhase('idle');
        setElapsedSec(0);
        setRecordError(
          err instanceof Error
            ? `Could not finish recording (${err.message}). Please try again.`
            : 'Could not finish recording. Please try again.'
        );
        return;
      }

      if (!result || result.blob.size === 0) {
        if (result?.url) URL.revokeObjectURL(result.url);
        setActiveKey(null);
        setPhase('idle');
        setElapsedSec(0);
        return;
      }

      if (settings.saveShadowingClips) {
        try {
          const savedId = await saveShadowingClip({
            lessonId: lesson.id,
            sentenceId: key,
            blob: result.blob,
            mimeType: result.mimeType,
            createdAt: new Date().toISOString(),
          });
          URL.revokeObjectURL(result.url);
          const allForLesson = await getShadowingClipsForLesson(lesson.id);
          const older = allForLesson.filter(
            (row) => row.sentenceId === key && row.id !== undefined && row.id !== savedId
          );
          await Promise.all(older.map((row) => deleteShadowingClip(row.id!)));

          setSessionClips((prev) => {
            if (!prev[key]) return prev;
            URL.revokeObjectURL(prev[key].url);
            const next = { ...prev };
            delete next[key];
            return next;
          });

          await loadClips();
          setStatusMessage('Recording saved locally in this browser.');
        } catch (err) {
          // Keep temporary URL alive so a failed DB save remains playable & recoverable.
          setRecordError(
            err instanceof Error
              ? `Could not save recording locally (${err.message}). Keeping it playable for this session.`
              : 'Could not save recording locally. Keeping it playable for this session.'
          );
          setSessionClips((prev) => {
            if (prev[key]) URL.revokeObjectURL(prev[key].url);
            return {
              ...prev,
              [key]: {
                url: result.url,
                blob: result.blob,
                mimeType: result.mimeType,
                createdAt: new Date().toISOString(),
              },
            };
          });
        }
      } else {
        setSessionClips((prev) => {
          if (prev[key]) URL.revokeObjectURL(prev[key].url);
          return {
            ...prev,
            [key]: {
              url: result.url,
              blob: result.blob,
              mimeType: result.mimeType,
              createdAt: new Date().toISOString(),
            },
          };
        });
        setStatusMessage('Recording ready for this session only.');
      }

      setActiveKey(null);
      setPhase('idle');
      setElapsedSec(0);
      await logStudyActivity(key, 'output', Math.max(5, measuredSec), 3);
      onRefreshData();
      return;
    }

    if (phase === 'recording' && activeKey !== null) {
      startSeqRef.current += 1;
      stopTimer();
      recorderRef.current?.cancel();
      setActiveKey(null);
      setPhase('idle');
      setElapsedSec(0);
    }

    if (!recorderRef.current) {
      recorderRef.current = createShadowingRecorder((reason) => {
        startSeqRef.current += 1;
        stopTimer();
        setInterruptedKey(activeKeyRef.current);
        setInterruptedReason(reason || 'Recording was interrupted before completion.');
        setActiveKey(null);
        setPhase('idle');
        setElapsedSec(0);
      });
    }
    const recorder = recorderRef.current;
    if (!recorder.isSupported) {
      setRecordError('Microphone recording is not supported in this browser.');
      return;
    }

    const myStartSeq = startSeqRef.current + 1;
    startSeqRef.current = myStartSeq;
    setActiveKey(key);
    setPhase('requesting');
    try {
      const started = await recorder.start();
      if (!started || startSeqRef.current !== myStartSeq) {
        if (startSeqRef.current === myStartSeq) {
          stopTimer();
          setActiveKey(null);
          setPhase('idle');
          setElapsedSec(0);
        }
        return;
      }
      startedAtRef.current = Date.now();
      setPhase('recording');
      setElapsedSec(0);
      timerRef.current = window.setInterval(() => {
        setElapsedSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }, 1000);
    } catch (err) {
      if (startSeqRef.current !== myStartSeq) return;
      stopTimer();
      setActiveKey(null);
      setPhase('idle');
      setElapsedSec(0);
      setRecordError(
        classifyRecorderError(
          err instanceof Error ? err.message : 'Microphone access was denied or unavailable.'
        )
      );
    }
  };

  const handleDeleteClip = async (key: string) => {
    const persisted = persistedClips[key];
    if (persisted?.id !== undefined) {
      await deleteShadowingClip(persisted.id);
      await loadClips();
    }
    setSessionClips((prev) => {
      if (!prev[key]) return prev;
      URL.revokeObjectURL(prev[key].url);
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setStatusMessage('Recording removed.');
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="想一想，说一说 · Speaking"
        description={
          settings.saveShadowingClips
            ? 'Recordings are saved locally in this browser.'
            : 'Session-only mode: recordings clear when you leave this page.'
        }
      />

      <StudyExpression context="listen-speak" scriptMode={settings.scriptMode} />

      {recordError && (
        <InlineNotice tone="danger" role="alert" title="Recording issue">
          {recordError}
        </InlineNotice>
      )}

      {statusMessage && !recordError && (
        <StatusLine tone="success" message={statusMessage} role="status" />
      )}

      {lesson.discussionQuestions.length === 0 ? (
        <StudySurface padding="md">
          <EmptyState
            chineseMark="说"
            title="No speaking prompts in this lesson"
            description="Choose another lesson above to practice spoken responses and self-checks."
          />
        </StudySurface>
      ) : (
        <div className="space-y-6">
          {lesson.discussionQuestions.map((prompt, idx) => {
            const key = promptKey(idx);
            const isEnglishVisible = Boolean(revealedEnglish[key]);
            const isThisActive = activeKey === key;
            const isRequesting = isThisActive && phase === 'requesting';
            const isRecording = isThisActive && phase === 'recording';
            const isProcessing = isThisActive && phase === 'processing';
            const isInterrupted = interruptedKey === key;
            const isBlockedByOther =
              (phase === 'requesting' || phase === 'processing') && !isThisActive;

            const persistedClip = persistedClips[key];
            const sessionClip = sessionClips[key];
            const activeClip = settings.saveShadowingClips
              ? persistedClip ?? sessionClip
              : sessionClip ?? persistedClip;
            const isTemporaryClip = Boolean(activeClip && activeClip === sessionClip);
            const checks = rubricChecks[key] ?? [false, false, false];
            const checkedCount = checks.filter(Boolean).length;

            const storageNote = !activeClip
              ? ''
              : isTemporaryClip
                ? 'Session only · clears when you leave'
                : `Saved locally · ${new Date(activeClip.createdAt).toLocaleDateString()}`;

            return (
              <StudySurface key={key} padding="lg" className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <ChapterHeading
                    number={idx + 1}
                    titleZh={prompt.zh}
                    titleEn={isEnglishVisible ? prompt.en : undefined}
                    size="sm"
                    headingAs="h3"
                    ruleColor="var(--seal)"
                    className="flex-1 min-w-0"
                  />

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      leadingIcon={<Volume2 className="w-4 h-4" />}
                      onClick={() =>
                        playMandarinAudio({ text: prompt.zh, voice: settings.voiceGender })
                      }
                    >
                      Play prompt
                    </Button>
                    <Button
                      variant="quiet"
                      size="sm"
                      aria-expanded={isEnglishVisible}
                      leadingIcon={
                        isEnglishVisible ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )
                      }
                      onClick={() =>
                        setRevealedEnglish((prev) => ({ ...prev, [key]: !prev[key] }))
                      }
                    >
                      {isEnglishVisible ? 'Hide English' : 'Show English'}
                    </Button>
                  </div>
                </div>

                {/* Interrupted state banner */}
                {isInterrupted && interruptedReason && (
                  <InlineNotice
                    tone="warning"
                    role="alert"
                    title="Recording interrupted"
                  >
                    {interruptedReason} Tap Record to capture a new take.
                  </InlineNotice>
                )}

                {/* Tactile recorder strip (open hairline-bounded deck — no nested card box) */}
                <div className="border-y border-[var(--divider)] py-6 flex flex-col items-center text-center gap-3">
                  <div className="text-sm font-medium text-[var(--ink-secondary-text)]">
                    {isRequesting && 'Requesting microphone permission…'}
                    {isRecording && (
                      <span className="inline-flex items-center gap-2 text-[var(--seal-text)] font-semibold">
                        <span
                          className="w-2.5 h-2.5 rounded-[2px] bg-[var(--seal-fill)] shrink-0"
                          aria-hidden="true"
                        />
                        <span>Recording · </span>
                        <span className="font-mono tabular-nums" aria-live="off">
                          {formatClock(elapsedSec)}
                        </span>
                      </span>
                    )}
                    {isProcessing && 'Saving response…'}
                    {!isThisActive &&
                      (activeClip ? 'Ready to record again' : 'Ready to record')}
                  </div>

                  <button
                    type="button"
                    disabled={isRequesting || isProcessing || isBlockedByOther}
                    aria-busy={isRequesting || isProcessing || undefined}
                    onClick={() => void handleToggleRecord(key)}
                    aria-label={
                      isRecording
                        ? `Stop recording prompt ${idx + 1}`
                        : isRequesting
                          ? `Waiting for microphone permission for prompt ${idx + 1}`
                          : isProcessing
                            ? `Saving recording for prompt ${idx + 1}`
                            : `Record response for prompt ${idx + 1}`
                    }
                    aria-pressed={isRecording}
                    className={`min-h-[52px] px-6 rounded-full inline-flex items-center justify-center gap-2.5 font-semibold text-sm cursor-pointer disabled:cursor-not-allowed disabled:opacity-55 transition-[background-color,border-color,color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[var(--focus-ring)] ${
                      isRecording
                        ? 'bg-[var(--danger-fill)] text-[var(--ink-on-fill)]'
                        : 'bg-[var(--seal-fill)] text-[var(--ink-on-fill)]'
                    }`}
                  >
                    {isRecording ? (
                      <>
                        <Square className="w-4 h-4 fill-current shrink-0" aria-hidden="true" />
                        <span>Stop recording</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          {isRequesting
                            ? 'Waiting for mic…'
                            : isProcessing
                              ? 'Saving…'
                              : activeClip
                                ? 'Record again'
                                : 'Start recording'}
                        </span>
                      </>
                    )}
                  </button>

                  {isRequesting && (
                    <p className="text-xs text-[var(--ink-muted)] max-w-sm">
                      Approve the browser microphone prompt to begin recording your spoken answer.
                    </p>
                  )}
                </div>

                {/* Saved response playback */}
                {active && activeClip && (
                  <WaveformPlaybackRow
                    blob={activeClip.blob}
                    label={`prompt ${idx + 1} recording`}
                    storageNote={storageNote}
                    isTemporary={isTemporaryClip}
                    onDelete={() => void handleDeleteClip(key)}
                  />
                )}

                {/* Self-check list (flat divided rows — no nested card box) */}
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--ink-secondary-text)]">
                      Self-check
                    </span>
                    <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                      {checkedCount} / {SELF_EVAL_ITEMS.length}
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                    {SELF_EVAL_ITEMS.map((criterion, cIdx) => (
                      <label
                        key={criterion}
                        className="min-h-[44px] py-2 flex items-center gap-3 cursor-pointer text-sm text-[var(--ink)] hover:bg-[var(--surface-muted)] rounded-[6px] px-1 transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={checks[cIdx]}
                          onChange={(e) => {
                            const next: [boolean, boolean, boolean] = [...checks];
                            next[cIdx] = e.target.checked;
                            setRubricChecks((prev) => ({ ...prev, [key]: next }));
                          }}
                          className="w-4 h-4 rounded accent-[var(--accent)] shrink-0"
                        />
                        <span>{criterion}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </StudySurface>
            );
          })}
        </div>
      )}
    </div>
  );
}
