export type VoiceGender = 'female' | 'male';

// Keep active audio & utterance pinned at module scope to prevent Chrome GC mid-sentence cutoff
let activeAudioEl: HTMLAudioElement | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let activeToken = 0;

export function hasActiveSpeech(): boolean {
  return Boolean(activeAudioEl || activeUtterance);
}

export function stopAllAudio(): void {
  activeToken += 1;
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.currentTime = 0;
    activeAudioEl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  activeUtterance = null;
}

function pickZhVoice(gender: VoiceGender): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const zhVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('zh'));
  if (zhVoices.length === 0) return null;

  const zhCn = zhVoices.filter((v) => v.lang.toLowerCase().includes('cn') || v.lang.toLowerCase().includes('hans'));
  const pool = zhCn.length > 0 ? zhCn : zhVoices;

  const femaleHints = ['xiaoxiao', 'tingting', 'yaoyao', 'huihui', 'meijia', 'female', 'woman'];
  const maleHints = ['yunxi', 'yunjian', 'kangkang', 'yunyang', 'male', 'man'];
  const targetHints = gender === 'female' ? femaleHints : maleHints;

  const matched = pool.find((v) => targetHints.some((h) => v.name.toLowerCase().includes(h)));
  if (matched) return matched;
  return gender === 'male' && pool.length > 1 ? pool[1] : pool[0];
}

function speakWithWebSpeech(
  text: string,
  voice: VoiceGender,
  rate: number,
  token: number
): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.lang = 'zh-CN';
    utt.rate = Math.min(1.5, Math.max(0.6, rate));
    utt.pitch = voice === 'male' ? 0.92 : 1.04;

    const chosen = pickZhVoice(voice);
    if (chosen) utt.voice = chosen;

    activeUtterance = utt;
    utt.onend = () => {
      if (activeToken === token) activeUtterance = null;
      resolve();
    };
    utt.onerror = () => {
      if (activeToken === token) activeUtterance = null;
      resolve();
    };
    window.speechSynthesis.speak(utt);
  });
}

export async function playMandarinAudio(options: {
  text: string;
  audioKey?: string;
  voice?: VoiceGender;
  rate?: number;
}): Promise<void> {
  const { text, audioKey, voice = 'female', rate = 1.0 } = options;
  stopAllAudio();
  const token = activeToken;

  if (audioKey && typeof window !== 'undefined') {
    const src = `/audio/${voice}/${audioKey}.mp3`;
    const played = await new Promise<boolean>((resolve) => {
      const el = new Audio(src);
      el.playbackRate = rate;
      if ('preservesPitch' in el) {
        (el as HTMLAudioElement & { preservesPitch: boolean }).preservesPitch = true;
      }
      activeAudioEl = el;

      el.onended = () => {
        if (activeToken === token) activeAudioEl = null;
        resolve(true);
      };
      el.onerror = () => {
        if (activeToken === token) activeAudioEl = null;
        resolve(false);
      };
      el.play().catch(() => {
        if (activeToken === token) activeAudioEl = null;
        resolve(false);
      });
    });
    if (played || activeToken !== token) return;
  }

  if (activeToken !== token) return;
  await speakWithWebSpeech(text, voice, rate, token);
}

export interface ShadowingRecorder {
  isSupported: boolean;
  start: () => Promise<void>;
  stop: () => Promise<string | null>;
}

export function createShadowingRecorder(): ShadowingRecorder {
  const isSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let chunks: BlobPart[] = [];

  return {
    isSupported,
    async start() {
      if (!isSupported) {
        throw new Error('Microphone recording is not supported in this browser.');
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.start();
    },
    stop() {
      return new Promise((resolve) => {
        if (!recorder) {
          resolve(null);
          return;
        }
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
          stream?.getTracks().forEach((tr) => tr.stop());
          stream = null;
          recorder = null;
          resolve(URL.createObjectURL(blob));
        };
        recorder.stop();
      });
    },
  };
}
