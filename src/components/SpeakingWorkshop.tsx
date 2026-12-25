import { Eye, EyeOff, Mic, Pause, Play, Square, Trash2, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createShadowingRecorder,
  playMandarinAudio,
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
import type { LessonData } from '../types/curriculum.ts';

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

const WAVEFORM_BAR_COUNT = 24;

const SELF_EVAL_ITEMS = [
  'Target grammar used',
  'Tones clear',
  'Natural pace',
] as const;

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function deterministicWaveform(seed: number, count: number): number[] {
  const bars: number[] = [];
  let state = Math.max(1, seed | 0);
  for (let i = 0; i < count; i += 1) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    const rand = (state % 1000) / 1000;
    const envelope = Math.sin(((i + 0.5) / count) * Math.PI);
    const amp = 0.18 + Math.min(0.82, (0.28 + 0.54 * rand) * (0.55 + 0.45 * envelope));
    bars.push(Math.max(0.18, Math.min(1, amp)));
  }
  return bars;
}

async function computeWaveformBars(blob: Blob, count = WAVEFORM_BAR_COUNT): Promise<number[]> {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtx) {
    return deterministicWaveform(blob.size || 42, count);
  }

  let ctx: AudioContext | null = null;
  try {
    const arrayBuffer = await blob.arrayBuffer();
    ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    if (!channelData || channelData.length === 0) {
      return deterministicWaveform(blob.size || 42, count);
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
      return deterministicWaveform(blob.size || 42, count);
    }

    return rawPeaks.map((peak) => Math.max(0.18, Math.min(1, peak / maxPeak)));
  } catch {
    return deterministicWaveform(blob.size || 42, count);
  } finally {
    if (ctx) {
      ctx.close().catch(() => {
        // ignore close failures
      });
    }
  }
}

interface CompactWaveformPlayerProps {
  blob: Blob;
  label: string;
  onDelete: () => void;
}

function CompactWaveformPlayer({ blob, label, onDelete }: CompactWaveformPlayerProps) {
  const [bars, setBars] = useState<number[]>(() =>
    deterministicWaveform(blob.size || 42, WAVEFORM_BAR_COUNT)
  );
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setBars(deterministicWaveform(blob.size || 42, WAVEFORM_BAR_COUNT));
    void computeWaveformBars(blob, WAVEFORM_BAR_COUNT).then((next) => {
      if (!cancelled) setBars(next);
    });
    return () => {
      cancelled = true;
    };
  }, [blob]);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob);
    const audio = new Audio(objectUrl);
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
    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 flex items-center gap-3">
      <button
        type="button"
        onClick={handleTogglePlay}
        aria-label={playing ? `Pause ${label}` : `Play ${label}`}
        className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] flex items-center justify-center shrink-0 text-[var(--ink)] transition-colors"
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>

      <div
        className="h-7 flex items-center gap-[3px] flex-1 min-w-0"
        role="img"
        aria-label={`${label} audio waveform`}
      >
        {bars.map((amp, i) => {
          const isPlayed = i / bars.length < playedFraction;
          return (
            <span
              key={i}
              style={{ height: `${Math.round(amp * 100)}%` }}
              className={`flex-1 rounded-full transition-colors duration-150 ease-[var(--ease-out)] ${
                isPlayed ? 'bg-[var(--accent-fill)]' : 'bg-[var(--border)]'
              }`}
            />
          );
        })}
      </div>

      <span className="font-mono text-xs tabular-nums text-[var(--ink-muted)] shrink-0">
        {formatClock(currentTime)} / {formatClock(duration)}
      </span>

      <button
        type="button"
        onClick={onDelete}
        aria-label={`Delete ${label}`}
        className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full hover:bg-[var(--surface-muted)] flex items-center justify-center shrink-0 text-[var(--ink-muted)] hover:text-[var(--seal-text)] transition-colors"
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  );
}

export function SpeakingWorkshop({ lesson, settings, onRefreshData }: SpeakingWorkshopProps) {
  const [revealedEnglish, setRevealedEnglish] = useState<Record<string, boolean>>({});
  const [rubricChecks, setRubricChecks] = useState<Record<string, [boolean, boolean, boolean]>>({});
  const [persistedClips, setPersistedClips] = useState<Record<string, ShadowingClipRecord>>({});
  const [sessionClips, setSessionClips] = useState<Record<string, SessionClip>>({});
  const [recordingKey, setRecordingKey] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordError, setRecordError] = useState<string | null>(null);

  const recorderRef = useRef<ShadowingRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const sessionClipsRef = useRef<Record<string, SessionClip>>({});
  sessionClipsRef.current = sessionClips;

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

  // Cancel active recording if the learner switches lessons mid-take.
  useEffect(() => {
    stopTimer();
    recorderRef.current?.cancel();
    setRecordingKey(null);
    setElapsedSec(0);
    setRecordError(null);
  }, [lesson.id, stopTimer]);

  // Clean up timer, recorder, and session object URLs on unmount.
  useEffect(() => {
    return () => {
      stopTimer();
      recorderRef.current?.cancel();
      for (const clip of Object.values(sessionClipsRef.current)) {
        URL.revokeObjectURL(clip.url);
      }
    };
  }, [stopTimer]);

  const handleToggleRecord = async (key: string) => {
    setRecordError(null);

    if (recordingKey === key) {
      stopTimer();
      const measuredSec = Math.max(
        1,
        Math.round((Date.now() - startedAtRef.current) / 1000)
      );
      const result = await recorderRef.current?.stop();
      setRecordingKey(null);
      setElapsedSec(0);

      if (!result || result.blob.size === 0) {
        if (result?.url) URL.revokeObjectURL(result.url);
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
        } catch (err) {
          // Keep temporary URL alive so a failed DB save remains playable & recoverable.
          setRecordError(
            err instanceof Error
              ? `Could not save recording locally (${err.message}). Keeping it for this session.`
              : 'Could not save recording locally. Keeping it for this session.'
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
      }

      await logStudyActivity(key, 'output', Math.max(5, measuredSec), 3);
      onRefreshData();
      return;
    }

    if (recordingKey !== null) {
      stopTimer();
      recorderRef.current?.cancel();
      setRecordingKey(null);
      setElapsedSec(0);
    }

    if (!recorderRef.current) {
      recorderRef.current = createShadowingRecorder((reason) => {
        stopTimer();
        setRecordingKey(null);
        setElapsedSec(0);
        setRecordError(reason);
      });
    }
    const recorder = recorderRef.current;
    if (!recorder.isSupported) {
      setRecordError('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      await recorder.start();
      startedAtRef.current = Date.now();
      setRecordingKey(key);
      setElapsedSec(0);
      timerRef.current = window.setInterval(() => {
        setElapsedSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }, 1000);
    } catch (err) {
      stopTimer();
      setRecordingKey(null);
      setElapsedSec(0);
      setRecordError(
        err instanceof Error ? err.message : 'Microphone access was denied or unavailable.'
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
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
        <h2 className="text-base font-semibold text-[var(--ink)]">
          想一想，说一说 · Speaking Prompts
        </h2>
        <p className="text-xs text-[var(--ink-muted)]">
          {settings.saveShadowingClips
            ? 'Recordings are saved locally in this browser.'
            : 'Session-only mode: recordings clear when you leave this page.'}
        </p>
      </div>

      {recordError && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--seal)]/35 bg-[var(--seal-soft)] px-4 py-2.5 text-xs font-medium text-[var(--seal-text)]"
        >
          {recordError}
        </div>
      )}

      {lesson.discussionQuestions.length === 0 ? (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-6 text-sm text-[var(--ink-muted)]">
          No speaking prompts are listed for this lesson.
        </div>
      ) : (
        lesson.discussionQuestions.map((prompt, idx) => {
          const key = promptKey(idx);
          const isEnglishVisible = Boolean(revealedEnglish[key]);
          const isRecording = recordingKey === key;
          const activeClip = settings.saveShadowingClips
            ? persistedClips[key] ?? sessionClips[key]
            : sessionClips[key] ?? persistedClips[key];
          const checks = rubricChecks[key] ?? [false, false, false];

          return (
            <section
              key={key}
              className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--ink-muted)]">
                  Prompt {idx + 1}
                </span>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      playMandarinAudio({ text: prompt.zh, voice: settings.voiceGender })
                    }
                    className="min-h-[44px] px-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink)] transition-colors"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                    <span>Play Prompt</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setRevealedEnglish((prev) => ({ ...prev, [key]: !prev[key] }))
                    }
                    aria-expanded={isEnglishVisible}
                    className="min-h-[44px] px-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors"
                  >
                    {isEnglishVisible ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Hide English</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Show English</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="font-hanzi text-xl font-medium leading-relaxed text-[var(--ink)]">
                  {prompt.zh}
                </p>
                {isEnglishVisible && (
                  <p className="text-sm text-[var(--ink-muted)] leading-relaxed">{prompt.en}</p>
                )}
              </div>

              <div className="flex items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => void handleToggleRecord(key)}
                  aria-label={isRecording ? `Stop recording prompt ${idx + 1}` : `Record response for prompt ${idx + 1}`}
                  aria-pressed={isRecording}
                  className={`w-14 h-14 rounded-full bg-[var(--seal-fill)] text-white inline-flex items-center justify-center shadow-[var(--shadow-subtle)] hover:opacity-95 transition-opacity shrink-0 ${
                    isRecording
                      ? 'ring-4 ring-[var(--seal-soft)] ring-offset-2 ring-offset-[var(--surface)]'
                      : ''
                  }`}
                >
                  {isRecording ? (
                    <Square className="w-5 h-5 fill-current" />
                  ) : (
                    <Mic className="w-6 h-6" />
                  )}
                </button>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--ink)]">
                    {isRecording ? 'Recording response' : activeClip ? 'Record again' : 'Tap to record'}
                  </div>
                  <div className="font-mono text-xs tabular-nums text-[var(--ink-muted)]">
                    {isRecording
                      ? formatClock(elapsedSec)
                      : activeClip
                        ? `Saved ${new Date(activeClip.createdAt).toLocaleDateString()}`
                        : '0:00'}
                  </div>
                </div>
              </div>

              {activeClip && (
                <CompactWaveformPlayer
                  blob={activeClip.blob}
                  label={`prompt ${idx + 1} recording`}
                  onDelete={() => void handleDeleteClip(key)}
                />
              )}

              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] divide-y divide-[var(--border)] overflow-hidden">
                {SELF_EVAL_ITEMS.map((criterion, cIdx) => (
                  <label
                    key={criterion}
                    className="min-h-[44px] px-3.5 flex items-center gap-3 cursor-pointer text-xs font-medium text-[var(--ink)]"
                  >
                    <input
                      type="checkbox"
                      checked={checks[cIdx]}
                      onChange={(e) => {
                        const next: [boolean, boolean, boolean] = [...checks];
                        next[cIdx] = e.target.checked;
                        setRubricChecks((prev) => ({ ...prev, [key]: next }));
                      }}
                      className="w-4 h-4 rounded accent-[var(--accent)]"
                    />
                    <span>{criterion}</span>
                  </label>
                ))}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}
