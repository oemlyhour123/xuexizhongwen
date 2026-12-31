/**
 * On-demand Mandarin speech endpoint used by iOS/iPadOS Safari playback.
 *
 * iOS runs Web Speech synthesis outside the page's media audio session, so the
 * hardware Ring/Silent switch mutes `speechSynthesis` even when the page has
 * `navigator.audioSession.type = 'playback'`. HTMLAudioElement media plays
 * regardless of the switch, so the client fetches an MP3 here and plays it in
 * an <audio> element.
 *
 * Uses Azure Speech when AZURE_SPEECH_KEY + AZURE_SPEECH_REGION are configured,
 * otherwise falls back to the same Edge neural TTS engine used by
 * scripts/generate-audio.mjs. Successful responses are immutable so Vercel's
 * CDN and the browser cache each (text, voice) clip after the first synthesis.
 */

import { toAzureSapiPinyin, validateTtsPinyin } from '../src/lib/ttsPinyin.mjs';

export { sanitizeTtsPinyin, toAzureSapiPinyin, TTS_MAX_PINYIN_LENGTH } from '../src/lib/ttsPinyin.mjs';

export const TTS_API_VERSION = '2';
export const TTS_MAX_TEXT_LENGTH = 180;
export const TTS_MAX_AUDIO_BYTES = 4 * 1024 * 1024;
/**
 * Hard deadline for the whole synthesis attempt (connect + synthesis + audio).
 * Kept below the client's 8s per-clip load watchdog so a timed-out request
 * returns a cacheable-safe 502 JSON error instead of a platform timeout.
 */
export const TTS_SYNTHESIS_TIMEOUT_MS = 7500;
/** Azure gets at most this long so Edge still has time within the shared deadline. */
export const TTS_AZURE_CUTOFF_MS = 3500;

export const TTS_VOICES = Object.freeze({
  female: 'zh-CN-XiaoxiaoNeural',
  male: 'zh-CN-YunxiNeural',
});

const TTS_QUERY_KEYS = new Set(['text', 'voice', 'v', 'pinyin']);
export function sanitizeTtsText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasSpeakableTtsText(text) {
  return /[\p{Script=Han}A-Za-z0-9\u00C0-\u024F]/u.test(text);
}

/** Escape text before placing it inside an SSML <voice> element. */
export function escapeSsmlText(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Validate and normalize `/api/tts` query parameters. Accepts only fixed
 * neural voices and bounded plain text so the endpoint cannot be used to send
 * arbitrary SSML or unbounded payloads upstream.
 */
export function parseTtsQuery(searchParams) {
  // Reject unknown/duplicate parameters and stale cache versions so callers
  // cannot multiply CDN cache keys (and paid synthesis calls) with junk params.
  const seen = new Set();
  for (const key of searchParams.keys()) {
    if (!TTS_QUERY_KEYS.has(key) || seen.has(key)) {
      return { ok: false, status: 400, error: 'invalid_params' };
    }
    seen.add(key);
  }
  if (searchParams.get('v') !== TTS_API_VERSION) {
    return { ok: false, status: 400, error: 'invalid_version' };
  }
  const text = sanitizeTtsText(searchParams.get('text'));
  const rawVoice = searchParams.get('voice');
  if (!text) return { ok: false, status: 400, error: 'missing_text' };
  if ([...text].length > TTS_MAX_TEXT_LENGTH) {
    return { ok: false, status: 400, error: 'text_too_long' };
  }
  if (!hasSpeakableTtsText(text)) {
    return { ok: false, status: 400, error: 'unsupported_text' };
  }
  if (rawVoice !== 'female' && rawVoice !== 'male') {
    return { ok: false, status: 400, error: 'invalid_voice' };
  }
  let pinyin = null;
  if (seen.has('pinyin')) {
    pinyin = validateTtsPinyin(searchParams.get('pinyin'), text);
    if (!pinyin) return { ok: false, status: 400, error: 'invalid_pinyin' };
  }
  return {
    ok: true,
    text,
    voiceKey: rawVoice,
    voiceName: TTS_VOICES[rawVoice],
    pinyin,
    expectedHanCount: (text.match(/\p{Script=Han}/gu) ?? []).length,
  };
}

/** Read a fetch body while enforcing the audio size cap during streaming. */
async function readLimitedBody(res, maxBytes) {
  const rawLength = res.headers?.get?.('content-length');
  const declared = rawLength ? Number(rawLength) : NaN;
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error('tts_audio_too_large');
  }
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.isBuffer(value) ? value : Buffer.from(value);
        total += buf.length;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            // ignore cancel failures after size overflow
          }
          throw new Error('tts_audio_too_large');
        }
        chunks.push(buf);
      }
    } finally {
      try {
        reader.releaseLock?.();
      } catch {
        // ignore lock release failures
      }
    }
    return Buffer.concat(chunks, total);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('tts_audio_too_large');
  return buf;
}

async function synthesizeWithAzure(text, voiceName, opts = {}) {
  const key = (process.env.AZURE_SPEECH_KEY ?? '').trim();
  const region = (process.env.AZURE_SPEECH_REGION ?? '').trim();
  if (!key || !region) return null;
  const spoken = opts.phoneme
    ? `<phoneme alphabet="sapi" ph="${escapeSsmlText(opts.phoneme)}">${escapeSsmlText(text)}</phoneme>`
    : escapeSsmlText(text);
  const ssml = `<speak version="1.0" xml:lang="zh-CN"><voice xml:lang="zh-CN" name="${voiceName}">${spoken}</voice></speak>`;
  const timeoutMs = Math.max(100, Math.min(opts.timeoutMs ?? TTS_AZURE_CUTOFF_MS, TTS_AZURE_CUTOFF_MS));
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;
  try {
    const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'zhongwen5-studio',
      },
      body: ssml,
      signal: controller?.signal,
    });
    if (!res.ok) {
      throw new Error(`Azure TTS HTTP ${res.status}`);
    }
    return await readLimitedBody(res, TTS_MAX_AUDIO_BYTES);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function synthesizeWithEdge(text, voiceName, timeoutMs = TTS_SYNTHESIS_TIMEOUT_MS) {
  const budget = Math.max(100, Math.min(timeoutMs, TTS_SYNTHESIS_TIMEOUT_MS));
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
  // msedge-tts accepts its own connect/idle deadlines; the Promise timer below
  // additionally caps the total attempt (connect + metadata request + audio),
  // so a slow handshake can no longer outlive the serverless function limit.
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: budget,
    synthesisTimeoutMs: budget,
  });
  let audioStream = null;
  let metadataStream = null;
  let timer = null;
  const closeAll = () => {
    try {
      audioStream?.destroy?.();
    } catch {
      // ignore destroy failures
    }
    try {
      metadataStream?.destroy?.();
    } catch {
      // ignore destroy failures
    }
    try {
      tts.close();
    } catch {
      // ignore socket close failures
    }
  };
  try {
    return await new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      let settled = false;
      const finish = (err, value) => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        if (err) reject(err);
        else resolve(value);
      };
      timer = setTimeout(() => finish(new Error('tts_timeout')), budget);
      tts
        .setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, {
          wordBoundaryEnabled: false,
        })
        .then(() => {
          if (settled) return;
          const streams = tts.toStream(escapeSsmlText(text));
          audioStream = streams.audioStream;
          metadataStream = streams.metadataStream;
          // Metadata is unused here, but drain any stream so the socket cannot stall.
          metadataStream?.on?.('data', () => {});
          metadataStream?.resume?.();
          audioStream.on('data', (chunk) => {
            if (settled) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            total += buf.length;
            if (total > TTS_MAX_AUDIO_BYTES) {
              finish(new Error('tts_audio_too_large'));
              return;
            }
            chunks.push(buf);
          });
          audioStream.once('end', () => finish(null, Buffer.concat(chunks)));
          audioStream.once('error', (err) => finish(err));
          audioStream.once('close', () => {
            if (total > 0) finish(null, Buffer.concat(chunks));
          });
        })
        .catch((err) => finish(err));
    });
  } finally {
    if (timer !== null) clearTimeout(timer);
    closeAll();
  }
}

/**
 * Synthesizes speech and reports which engine actually produced the audio.
 * One shared 7.5s deadline covers both providers; Azure is cut off at 3.5s so
 * Edge always gets a chance. Azure errors fall back to Edge instead of failing.
 */
export async function synthesizeSpeechWithMeta(text, voiceName, opts = {}) {
  const startedAt = Date.now();
  const totalBudget = Math.max(100, opts.timeoutMs ?? TTS_SYNTHESIS_TIMEOUT_MS);
  const deadline = startedAt + totalBudget;
  const sapiPinyin = opts.pinyin ? toAzureSapiPinyin(opts.pinyin, text) : '';

  let azureAudio = null;
  const azureBudget = Math.min(TTS_AZURE_CUTOFF_MS, deadline - Date.now());
  if (azureBudget > 30) {
    try {
      azureAudio = await synthesizeWithAzure(text, voiceName, {
        phoneme: sapiPinyin || null,
        timeoutMs: azureBudget,
      });
    } catch {
      // Any Azure failure (network, HTTP error, timeout) falls back to Edge.
      azureAudio = null;
    }
  }
  if (azureAudio && azureAudio.length > 128) {
    return {
      audio: azureAudio,
      provider: 'azure',
      phonemeApplied: Boolean(sapiPinyin),
    };
  }

  const edgeBudget = deadline - Date.now();
  if (edgeBudget <= 30) throw new Error('tts_timeout');
  const edgeAudio = await synthesizeWithEdge(text, voiceName, edgeBudget);
  if (!edgeAudio || edgeAudio.length < 128) throw new Error('empty_tts_audio');
  return {
    audio: edgeAudio,
    provider: 'edge',
    phonemeApplied: false,
  };
}

export async function synthesizeSpeech(text, voiceName, opts = {}) {
  const { audio } = await synthesizeSpeechWithMeta(text, voiceName, opts);
  return audio;
}

/** Parse a single byte range against the synthesized representation. */
export function parseByteRange(rangeHeader, totalLength) {
  const match = typeof rangeHeader === 'string' && /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match || (!match[1] && !match[2])) return { kind: 'full' };
  if (totalLength <= 0) return { kind: 'unsatisfiable' };

  const [, first, last] = match;
  if (!first) {
    const suffix = Number(last);
    if (suffix === 0) return { kind: 'unsatisfiable' };
    return { kind: 'partial', start: Math.max(0, totalLength - suffix), end: totalLength - 1 };
  }

  const start = Number(first);
  const end = last ? Number(last) : totalLength - 1;
  if (start >= totalLength || end < start) return { kind: 'unsatisfiable' };
  return { kind: 'partial', start, end: Math.min(end, totalLength - 1) };
}

export default async function handler(req, res) {
  const headOnly = req.method === 'HEAD';
  if (req.method !== 'GET' && !headOnly) {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'method_not_allowed' }));
    return;
  }
  let parsed;
  try {
    const url = new URL(req.url ?? '/api/tts', 'https://internal.local');
    parsed = parseTtsQuery(url.searchParams);
  } catch {
    parsed = { ok: false, status: 400, error: 'bad_request' };
  }
  if (!parsed.ok) {
    res.statusCode = parsed.status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(headOnly ? undefined : JSON.stringify({ error: parsed.error }));
    return;
  }
  try {
    const result = await synthesizeSpeechWithMeta(parsed.text, parsed.voiceName, {
      pinyin: parsed.pinyin,
    });
    // A valid pinyin hint that fell back to Edge was NOT phoneme-enforced, so
    // never let a CDN/browser cache that potentially wrong-reading clip.
    const cacheable = !(parsed.pinyin && !result.phonemeApplied);
    const total = result.audio.length;
    const range = parseByteRange(req.headers?.range ?? req.headers?.Range, total);
    res.setHeader('Accept-Ranges', 'bytes');
    if (range.kind === 'unsatisfiable') {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${total}`);
      res.setHeader('Cache-Control', 'no-store');
      res.end();
      return;
    }

    let audio = result.audio;
    if (range.kind === 'partial') {
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${total}`);
      audio = audio.subarray(range.start, range.end + 1);
    } else {
      res.statusCode = 200;
    }
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(audio.length));
    res.setHeader('X-TTS-Cacheable', cacheable ? '1' : '0');
    res.setHeader(
      'Cache-Control',
      cacheable && range.kind === 'full'
        ? 'public, max-age=31536000, s-maxage=31536000, immutable'
        : 'no-store'
    );
    res.end(headOnly ? undefined : audio);
  } catch (err) {
    console.error('[api/tts] synthesis failed:', err?.message || err);
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(headOnly ? undefined : JSON.stringify({ error: 'tts_unavailable' }));
  }
}
