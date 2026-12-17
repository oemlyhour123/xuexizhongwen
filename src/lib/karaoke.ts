export interface KaraokeTokenLike {
  text: string;
  source?: string;
}

/**
 * Maps an approximate spoken character offset to the index of the token that
 * should carry the moving "running box". Punctuation tokens are skipped so the
 * box always rests on a readable word.
 */
export function computeActiveTokenIndex(
  tokens: readonly KaraokeTokenLike[],
  charIndex: number
): number {
  if (tokens.length === 0) return -1;
  const totalChars = tokens.reduce((sum, tk) => sum + tk.text.length, 0);
  if (totalChars === 0) return -1;

  let target = Number.isFinite(charIndex) ? Math.floor(charIndex) : 0;
  if (target < 0) target = 0;

  const pickNonPunct = (from: number, step: 1 | -1): number => {
    for (let i = from; i >= 0 && i < tokens.length; i += step) {
      if (tokens[i].source !== 'punct') return i;
    }
    return -1;
  };

  if (target >= totalChars) {
    const last = pickNonPunct(tokens.length - 1, -1);
    return last >= 0 ? last : tokens.length - 1;
  }

  let cursor = 0;
  let hit = -1;
  for (let i = 0; i < tokens.length; i++) {
    const len = tokens[i].text.length;
    if (len === 0) continue;
    if (target >= cursor && target < cursor + len) {
      hit = i;
      break;
    }
    cursor += len;
  }
  if (hit === -1) return -1;
  if (tokens[hit].source !== 'punct') return hit;

  const forward = pickNonPunct(hit + 1, 1);
  if (forward >= 0) return forward;
  const backward = pickNonPunct(hit - 1, -1);
  return backward >= 0 ? backward : hit;
}

export function firstSpokenTokenIndex(tokens: readonly KaraokeTokenLike[]): number {
  return tokens.findIndex((tk) => tk.source !== 'punct');
}

export function charIndexFromFraction(totalChars: number, fraction: number): number {
  if (totalChars <= 0) return 0;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  return Math.min(totalChars, Math.floor(clamped * totalChars));
}

// ---------------------------------------------------------------------------
// Force-aligned / word-boundary karaoke timing manifests
// Stored as static JSON next to generated MP3s at:
//   /audio/timings/{voice}/{audioKey}.json
// ---------------------------------------------------------------------------

export type TimingSource = 'forced-alignment' | 'word-boundaries' | 'estimated';

export interface KaraokeTimingToken {
  /** Index into the sentence's token array (punctuation skipped). */
  tokenIndex: number;
  text: string;
  startMs: number;
  endMs: number;
}

export interface KaraokeTimingManifest {
  version: 1;
  audioKey: string;
  voice: string;
  durationMs: number;
  source: TimingSource;
  tokens: KaraokeTimingToken[];
}

export interface TimedWord {
  text: string;
  startMs: number;
  endMs: number;
}

export function normalizeAudioBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  return trimmed || '/audio';
}

export function audioClipUrl(voice: string, audioKey: string, baseUrl?: string): string {
  return `${normalizeAudioBaseUrl(baseUrl)}/${voice}/${audioKey}.mp3`;
}

export function timingManifestUrl(voice: string, audioKey: string, baseUrl?: string): string {
  return `${normalizeAudioBaseUrl(baseUrl)}/timings/${voice}/${audioKey}.json`;
}

export function isTimingManifest(value: unknown): value is KaraokeTimingManifest {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<KaraokeTimingManifest>;
  return (
    v.version === 1 &&
    typeof v.audioKey === 'string' &&
    typeof v.durationMs === 'number' &&
    Array.isArray(v.tokens)
  );
}

/**
 * Returns the token active at a given playback time (ms). Clamps to the first
 * or last token outside the spoken range and guarantees a monotonic result.
 */
export function tokenIndexAtTime(
  manifest: KaraokeTimingManifest,
  timeMs: number
): { tokenIndex: number; tokenFraction: number } {
  const list = manifest.tokens;
  if (list.length === 0) return { tokenIndex: -1, tokenFraction: 0 };
  const t = Number.isFinite(timeMs) ? timeMs : 0;

  if (t <= list[0].startMs) {
    return { tokenIndex: list[0].tokenIndex, tokenFraction: 0 };
  }
  const last = list[list.length - 1];
  if (t >= last.endMs) {
    return { tokenIndex: last.tokenIndex, tokenFraction: 1 };
  }

  // Prefer the token whose [start, end) range contains t.
  for (const tok of list) {
    if (t >= tok.startMs && t < tok.endMs) {
      const span = Math.max(1, tok.endMs - tok.startMs);
      return {
        tokenIndex: tok.tokenIndex,
        tokenFraction: Math.max(0, Math.min(1, (t - tok.startMs) / span)),
      };
    }
  }
  // In a gap between tokens: hold the most recent token.
  let prev = list[0];
  for (const tok of list) {
    if (tok.startMs <= t) prev = tok;
    else break;
  }
  return { tokenIndex: prev.tokenIndex, tokenFraction: 1 };
}

/** Builds a proportional (estimated) manifest used as a fallback. */
export function buildEstimatedManifest(
  tokens: readonly KaraokeTokenLike[],
  durationMs: number,
  audioKey: string,
  voice: string,
  source: TimingSource = 'estimated'
): KaraokeTimingManifest {
  const totalMs = Math.max(1, Number.isFinite(durationMs) ? durationMs : 1);
  const spoken = tokens
    .map((tk, idx) => ({ tk, idx }))
    .filter(({ tk }) => tk.source !== 'punct' && tk.text.length > 0);
  const totalChars = spoken.reduce((sum, { tk }) => sum + tk.text.length, 0);
  const out: KaraokeTimingToken[] = [];
  let cursorMs = 0;
  for (const { tk, idx } of spoken) {
    const share = totalChars > 0 ? tk.text.length / totalChars : 1 / spoken.length;
    const span = share * totalMs;
    const startMs = Math.round(cursorMs);
    const endMs = Math.round(cursorMs + span);
    out.push({ tokenIndex: idx, text: tk.text, startMs, endMs });
    cursorMs += span;
  }
  return {
    version: 1,
    audioKey,
    voice,
    durationMs: Math.round(totalMs),
    source,
    tokens: out,
  };
}

/**
 * Aligns engine-reported word boundaries (Edge TTS WordBoundary / ASR force
 * alignment output) onto sentence tokens by walking the spoken character
 * stream in order. Words are matched greedily to token text; unmatched tokens
 * inherit the neighbouring time span so no token is left without timing.
 */
export function alignWordsToTokens(
  tokens: readonly KaraokeTokenLike[],
  words: readonly TimedWord[],
  durationMs: number,
  audioKey: string,
  voice: string,
  source: TimingSource = 'word-boundaries'
): KaraokeTimingManifest {
  const cleanedWords = [...words]
    .filter((w) => Number.isFinite(w.startMs) && Number.isFinite(w.endMs) && w.endMs >= w.startMs)
    .sort((a, b) => a.startMs - b.startMs);
  if (cleanedWords.length === 0) {
    return buildEstimatedManifest(tokens, durationMs, audioKey, voice, 'estimated');
  }

  const strip = (s: string) => s.replace(/[\s，。！？、；：,.!?;:"'“”‘’（）()【】]/g, '');
  const fullStream = tokens
    .map((tk, idx) => ({ tk, idx }))
    .filter(({ tk }) => tk.source !== 'punct')
    .map(({ tk }) => tk.text)
    .join('');
  const wordStream = cleanedWords.map((w) => strip(w.text)).join('');

  // If the engine's word stream does not cover the sentence, fall back to a
  // proportional estimate rather than showing a misleading partial alignment.
  if (!wordStream || !fullStream.includes(wordStream.slice(0, Math.min(4, wordStream.length)))) {
    return buildEstimatedManifest(tokens, durationMs, audioKey, voice, 'estimated');
  }

  // Per-character timing from word boundaries (distributed evenly inside a word).
  const charStart: number[] = [];
  const charEnd: number[] = [];
  for (const w of cleanedWords) {
    const chars = Array.from(strip(w.text));
    if (chars.length === 0) continue;
    const span = Math.max(1, w.endMs - w.startMs);
    chars.forEach((_, i) => {
      charStart.push(w.startMs + (span * i) / chars.length);
      charEnd.push(w.startMs + (span * (i + 1)) / chars.length);
    });
  }

  const out: KaraokeTimingToken[] = [];
  let cursor = 0;
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.source === 'punct' || tk.text.length === 0) continue;
    const len = Array.from(tk.text).length;
    const s = charStart[cursor] ?? charStart[charStart.length - 1] ?? 0;
    const e = charEnd[cursor + len - 1] ?? charEnd[charEnd.length - 1] ?? durationMs;
    out.push({
      tokenIndex: i,
      text: tk.text,
      startMs: Math.round(s),
      endMs: Math.max(Math.round(s) + 1, Math.round(e)),
    });
    cursor += len;
  }

  return {
    version: 1,
    audioKey,
    voice,
    durationMs: Math.round(Math.max(1, durationMs)),
    source,
    tokens: out,
  };
}
