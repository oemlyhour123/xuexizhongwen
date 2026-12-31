import { Check, Mic, Square, Volume2 } from 'lucide-react';
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import {
  createShadowingRecorder,
  playMandarinAudio,
  preparePlaybackAudioElement,
  stopAllAudio,
  type ShadowingRecorder,
  type VoiceGender,
} from '../../lib/audio.ts';
import { logStudyActivity } from '../../lib/db.ts';
import { createSpeechRecognizer, type SpeechRecognizer } from '../../lib/pronunciation.ts';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import {
  evaluateSpokenAttempt,
  getSpokenTargetCharacters,
  type SpeakingEvaluationResult,
} from '../../lib/speakingEvaluator.ts';
import { parseCanonicalLessonId } from '../../lib/studyContext.ts';
import { Button } from '../ui/index.ts';

type SpeakingState =
  | 'ready' | 'playing-model' | 'listening' | 'evaluating'
  | 'pass' | 'retry' | 'no-speech' | 'denied' | 'unsupported' | 'interrupted';

interface SpeakingPracticeProps {
  targetZh: string;
  targetPinyin?: string;
  translation?: string;
  heading?: string;
  previousMistake?: boolean;
  lessonId?: string;
  logPass?: boolean;
  showPinyin?: boolean;
  scriptMode: ScriptMode;
  voice: VoiceGender;
  beforeMedia?: () => void;
  interruptRef?: RefObject<(() => void) | null>;
  onContinue?: () => void;
  onSkip?: () => void;
  onRefreshData?: () => void | Promise<void>;
}

function speechErrorState(error: unknown): 'denied' | 'no-speech' | 'interrupted' {
  const message = error instanceof Error ? error.message : '';
  if (/denied|not.allowed|permission/i.test(message)) return 'denied';
  if (/no speech|timed out|no-speech/i.test(message)) return 'no-speech';
  return 'interrupted';
}

export function SpeakingPractice({
  targetZh, targetPinyin, translation, heading = 'Listen and repeat', previousMistake,
  lessonId, logPass = true, showPinyin = true, scriptMode, voice, beforeMedia, interruptRef,
  onContinue, onSkip, onRefreshData,
}: SpeakingPracticeProps) {
  const [state, setState] = useState<SpeakingState>('ready');
  const [result, setResult] = useState<SpeakingEvaluationResult | null>(null);
  const [notice, setNotice] = useState('');
  const [canRecord, setCanRecord] = useState(false);
  const [recording, setRecording] = useState(false);
  const [waitingForMic, setWaitingForMic] = useState(false);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const generationRef = useRef(0);
  const recognizerRef = useRef<SpeechRecognizer | null>(null);
  const recorderRef = useRef<ShadowingRecorder | null>(null);
  const clipUrlRef = useRef<string | null>(null);
  const comparisonRef = useRef<HTMLAudioElement | null>(null);
  const modelPlayingRef = useRef(false);
  const recognitionActiveRef = useRef(false);
  const recordingActiveRef = useRef(false);
  const loggedPassRef = useRef(false);

  const cancelMedia = useCallback(() => {
    generationRef.current += 1;
    recognizerRef.current?.abort();
    recorderRef.current?.cancel();
    comparisonRef.current?.pause();
    comparisonRef.current = null;
    if (modelPlayingRef.current) stopAllAudio();
    modelPlayingRef.current = false;
    recognitionActiveRef.current = false;
    recordingActiveRef.current = false;
  }, []);

  const interrupt = useCallback(() => {
    const captureWasActive = recognitionActiveRef.current || recordingActiveRef.current;
    cancelMedia();
    setRecording(false);
    setWaitingForMic(false);
    setState((current) => captureWasActive ? 'interrupted' : current === 'playing-model' ? 'ready' : current);
  }, [cancelMedia]);

  useLayoutEffect(() => {
    const recognizer = createSpeechRecognizer();
    recognizerRef.current = recognizer;
    const recorder = createShadowingRecorder(interrupt);
    recorderRef.current = recorder;
    setState(recognizer.isSupported ? 'ready' : 'unsupported');
    setCanRecord(recorder.isSupported);
    setResult(null);
    setNotice('');
    setRecording(false);
    setWaitingForMic(false);
    setDone(false);
    setClipUrl(null);
    loggedPassRef.current = false;
    if (interruptRef) interruptRef.current = interrupt;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') interrupt();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', interrupt);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', interrupt);
      if (interruptRef) interruptRef.current = null;
      cancelMedia();
      if (clipUrlRef.current) URL.revokeObjectURL(clipUrlRef.current);
      clipUrlRef.current = null;
    };
  }, [cancelMedia, interrupt, interruptRef, lessonId, targetZh, targetPinyin]);

  const startMedia = () => {
    cancelMedia();
    beforeMedia?.();
    stopAllAudio();
    setRecording(false);
    setWaitingForMic(false);
    setNotice('');
    return generationRef.current;
  };

  const playModel = async (rate: number) => {
    const run = startMedia();
    const fallback = recognizerRef.current?.isSupported ? 'ready' : 'unsupported';
    const returnState = state === 'pass' || state === 'retry' || state === 'denied' || state === 'unsupported'
      ? state : result?.verdict ?? fallback;
    modelPlayingRef.current = true;
    setState('playing-model');
    try {
      await playMandarinAudio({
        text: targetZh, voice, rate, expectedPinyin: targetPinyin,
        preferNeural: true, strictCompleteWord: true,
        onError: (_code, message) => {
          if (generationRef.current === run) setNotice(message);
        },
      });
    } catch {
      if (generationRef.current === run) setNotice('Model audio is unavailable right now.');
    } finally {
      if (generationRef.current === run) {
        modelPlayingRef.current = false;
        setState(returnState);
      }
    }
    return generationRef.current === run;
  };

  const completePass = async (evaluation: SpeakingEvaluationResult, durationSec: number, run: number) => {
    if (evaluation.verdict !== 'pass' || !lessonId || !logPass || loggedPassRef.current) return;
    const { canonicalLessonId } = parseCanonicalLessonId(lessonId);
    loggedPassRef.current = true;
    try {
      await logStudyActivity(`guided-speak-${canonicalLessonId}`, 'output', durationSec, 4);
      void onRefreshData?.();
    } catch {
      if (generationRef.current !== run) return;
      loggedPassRef.current = false;
      setNotice('Your speaking check passed. Progress could not be saved on this device.');
    }
  };

  const listen = async () => {
    const recognizer = recognizerRef.current;
    if (!recognizer?.isSupported) {
      setState('unsupported');
      return;
    }
    if (recognitionActiveRef.current) {
      recognizer.stop();
      return;
    }
    const run = startMedia();
    setResult(null);
    recognitionActiveRef.current = true;
    setState('listening');
    const started = Date.now();
    try {
      const { transcript } = await recognizer.listenOnce(10000);
      if (generationRef.current !== run) return;
      if (!transcript.trim()) {
        setState('no-speech');
        return;
      }
      setState('evaluating');
      const evaluation = evaluateSpokenAttempt(targetZh, transcript, targetPinyin);
      setResult(evaluation);
      setState(evaluation.verdict);
      await completePass(evaluation, (Date.now() - started) / 1000, run);
    } catch (error) {
      if (generationRef.current === run) setState(speechErrorState(error));
    } finally {
      if (generationRef.current === run) recognitionActiveRef.current = false;
    }
  };

  const toggleRecording = async () => {
    const recorder = recorderRef.current;
    if (!recorder?.isSupported) return;
    if (recordingActiveRef.current) {
      const run = generationRef.current;
      setRecording(false);
      setWaitingForMic(true);
      const clip = await recorder.stop();
      if (generationRef.current !== run) {
        if (clip) URL.revokeObjectURL(clip.url);
        return;
      }
      recordingActiveRef.current = false;
      setWaitingForMic(false);
      if (!clip) {
        setState('interrupted');
        return;
      }
      if (clipUrlRef.current) URL.revokeObjectURL(clipUrlRef.current);
      clipUrlRef.current = clip.url;
      setClipUrl(clip.url);
      return;
    }
    const run = startMedia();
    recordingActiveRef.current = true;
    setWaitingForMic(true);
    try {
      const started = await recorder.start();
      if (generationRef.current !== run) return;
      recordingActiveRef.current = started;
      setRecording(started);
      if (!started) setState('interrupted');
    } catch (error) {
      if (generationRef.current !== run) return;
      recordingActiveRef.current = false;
      setState(speechErrorState(error));
    } finally {
      if (generationRef.current === run) setWaitingForMic(false);
    }
  };

  const playComparison = () => {
    if (!clipUrl) return;
    const run = startMedia();
    const audio = new Audio(clipUrl);
    comparisonRef.current = audio;
    preparePlaybackAudioElement(audio);
    void audio.play().catch(() => {
      if (generationRef.current === run) setNotice('Could not play your recording. Try recording again.');
    });
  };

  const finish = (skip: boolean) => {
    cancelMedia();
    setDone(true);
    const next = skip ? onSkip ?? onContinue : onContinue;
    next?.();
  };

  const isListening = state === 'listening';
  const unsupported = state === 'unsupported' || recognizerRef.current?.isSupported === false;
  const display = getSpokenTargetCharacters(formatScript(targetZh, scriptMode));
  const matches = new Set(result?.matchedIndices);

  return (
    <section className="space-y-4 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--ink)] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-songti text-xl font-semibold">{heading}</h3>
        {previousMistake && <span className="rounded-full bg-[var(--amber-soft)] px-3 py-1 text-xs text-[var(--amber-text)]">Previous mistake</span>}
      </div>
      <div className="space-y-3 rounded-[16px] rounded-bl-sm border border-[var(--divider)] bg-[var(--bg)] p-4">
        {!done && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void playModel(1)} leadingIcon={<Volume2 className="size-4" aria-hidden="true" />}>Speaker 1.0x</Button>
            <Button variant="quiet" size="sm" onClick={() => void playModel(0.75)}>0.75x Slow</Button>
          </div>
        )}
        <p lang={scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans'} className="font-kaiti text-3xl font-medium leading-relaxed">
          {display.map(({ char, indices }, index) => (
            <span key={index} className={result && indices.length
              ? indices.every((position) => matches.has(position))
                ? 'rounded bg-[var(--jade-soft)] text-[var(--jade-text)]'
                : 'rounded bg-[var(--seal-soft)] text-[var(--seal-text)]'
              : undefined}>{char}</span>
          ))}
        </p>
        {showPinyin && targetPinyin && <p lang="zh-Latn" className="font-pinyin text-sm text-[var(--ink-muted)]">{targetPinyin}</p>}
        {translation && <p className="text-sm text-[var(--ink-secondary-text)]">{translation}</p>}
      </div>
      {!done && (
        <>
          <div aria-live="polite" className="space-y-2">
            {state === 'playing-model' && <p className="text-sm">Playing the model…</p>}
            {state === 'evaluating' && <p className="text-sm">Checking the recognized words…</p>}
            {state === 'no-speech' && <p className="text-sm">We didn’t catch your voice. Try again when you’re ready.</p>}
            {state === 'interrupted' && <p className="text-sm">Speaking practice was interrupted. Check your connection or microphone, then try again.</p>}
            {state === 'denied' && <p className="text-sm">Allow microphone access in your browser’s site settings, then try again. You can also listen and continue.</p>}
            {unsupported && state !== 'denied' && <p className="text-sm">Speech recognition is unavailable here. {canRecord ? 'Record yourself to compare with the model.' : 'Listen to the model or skip this prompt.'}</p>}
            {result && (state === 'pass' || state === 'retry') && (
              <div className={'space-y-1 rounded-xl px-4 py-3 ' + (state === 'pass'
                ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                : 'bg-[var(--amber-soft)] text-[var(--amber-text)]')}>
                <p className="flex items-center gap-2 font-semibold">
                  {state === 'pass' && <Check className="size-5" aria-hidden="true" />}
                  {state === 'pass' ? 'Great speaking!' : 'Almost — listen closely to the highlighted words.'}
                </p>
                <p className="break-words text-sm">You said: {result.transcript}</p>
                {result.missingChars.length > 0 && <p className="text-sm">Practice again: {result.missingChars.join(' · ')}</p>}
                <p className="text-sm">Browser speech check verifies recognized words. {result.usedPinyin && 'Pinyin matching ignores tones.'}</p>
              </div>
            )}
            {notice && <p className="text-sm text-[var(--danger-text)]">{notice}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 [&_button]:whitespace-normal [&_button]:py-2">
            {state === 'pass' ? (
              <Button variant="primary" onClick={() => finish(false)}>Continue</Button>
            ) : unsupported ? (
              canRecord && (
                <Button variant="primary" busy={waitingForMic} onClick={() => void toggleRecording()}
                  leadingIcon={recording ? <Square className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}>
                  {recording ? 'Stop recording' : 'Record & compare with model'}
                </Button>
              )
            ) : (
              <Button variant="primary" onClick={() => void listen()} aria-pressed={isListening}
                leadingIcon={isListening ? <Square className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}>
                {isListening ? 'Listening… Tap to stop' : state === 'ready' || state === 'playing-model' ? 'Tap to speak' : 'Try again'}
              </Button>
            )}
            {state === 'retry' && <Button variant="secondary" onClick={() => void playModel(0.75)}>Listen slower</Button>}
            {clipUrl && !recording && <Button variant="secondary" onClick={playComparison}>Play my recording</Button>}
            {state === 'denied' && <Button variant="secondary" onClick={async () => { if (await playModel(1)) finish(true); }}>Listen & continue</Button>}
            {state !== 'pass' && <Button variant="quiet" onClick={() => finish(true)}>Skip / Can’t speak right now</Button>}
          </div>
        </>
      )}
    </section>
  );
}
