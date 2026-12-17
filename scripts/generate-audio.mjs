/**
 * Optional on-demand HVPT audio generator for Book 5 (Lessons 1–12) sentences.
 * Generates female (zh-CN-XiaoxiaoNeural) and male (zh-CN-YunxiNeural) MP3 files
 * into public/audio/female/ and public/audio/male/, plus karaoke timing
 * manifests into public/audio/timings/{voice}/{audioKey}.json.
 *
 * Engines:
 *   1. Official Azure Speech REST API when AZURE_SPEECH_KEY + AZURE_SPEECH_REGION are set.
 *   2. Unofficial free `msedge-tts` (`npm install -D msedge-tts`) with word-boundary metadata.
 *
 * Usage:
 *   npm run generate:audio
 *   node scripts/generate-audio.mjs --limit 5 --voice female
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_LESSONS } from '../src/data/curriculum.ts';
import { alignWordsToTokens, buildEstimatedManifest } from '../src/lib/karaoke.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadLocalEnv() {
  for (const name of ['.env.local', '.env']) {
    const file = path.join(rootDir, name);
    if (!fs.existsSync(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m || process.env[m[1]]) continue;
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

function parseArgs(argv) {
  let limit = Infinity;
  let voiceFilter = 'all';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--limit' && argv[i + 1]) {
      const n = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(n) && n > 0) limit = n;
    } else if (argv[i] === '--voice' && argv[i + 1]) {
      const v = argv[++i].toLowerCase();
      if (v === 'female' || v === 'male' || v === 'all') voiceFilter = v;
    }
  }
  return { limit, voiceFilter };
}

function escapeXml(str) {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function collectJsonObjects(buffer) {
  const objects = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let start = -1;
  for (let i = 0; i < buffer.length; i++) {
    const ch = buffer[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        const candidate = buffer.slice(start, i + 1);
        try {
          objects.push(JSON.parse(candidate));
        } catch {
          // ignore partial/non-JSON chunk
        }
        start = -1;
      }
    }
  }
  return objects;
}

function extractWordBoundaries(rawMetadata) {
  const events = [];
  for (const obj of collectJsonObjects(rawMetadata)) {
    if (Array.isArray(obj?.Metadata)) events.push(...obj.Metadata);
    else if (obj?.Type) events.push(obj);
  }
  const words = [];
  for (const ev of events) {
    if (ev.Type !== 'WordBoundary' && ev.Type !== 'wordBoundary') continue;
    const data = ev.Data ?? ev.data;
    if (!data) continue;
    const offset = Number(data.Offset ?? data.offset ?? 0);
    const duration = Number(data.Duration ?? data.duration ?? 0);
    const text = data.text?.Text ?? data.text?.text ?? data.Text ?? data.text ?? '';
    if (!text) continue;
    words.push({
      text: String(text),
      startMs: offset / 10000,
      endMs: (offset + duration) / 10000,
    });
  }
  return words;
}

async function synthViaAzure(item, voiceName, gender, azureKey, azureRegion, outFile, timingFile) {
  const ssml = `<speak version="1.0" xml:lang="zh-CN"><voice xml:lang="zh-CN" name="${voiceName}">${escapeXml(item.text)}</voice></speak>`;
  const endpoint = `https://${azureRegion}.tts.speech.microsoft.com/cognitiveservices/v1`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': azureKey,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      'User-Agent': 'zhongwen5-studio',
    },
    body: ssml,
  });
  if (!res.ok) {
    throw new Error(`Azure TTS HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 120)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(outFile, buf);
  const estDurationMs = Math.max(650, item.text.length * 230);
  const manifest = buildEstimatedManifest(item.tokens, estDurationMs, item.audioKey, gender, 'estimated');
  fs.writeFileSync(timingFile, JSON.stringify(manifest, null, 2));
  return 'estimated';
}

async function synthViaEdgeOnce(tts, item, outFile, timingFile, gender) {
  const { audioStream, metadataStream } = tts.toStream(item.text);
  const chunks = [];
  let rawMetadata = '';

  await new Promise((resolve, reject) => {
    audioStream.on('data', (chunk) => chunks.push(chunk));
    if (metadataStream) {
      metadataStream.on('data', (chunk) => {
        rawMetadata += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      });
    }
    let audioDone = false;
    let metaDone = !metadataStream;
    const maybeResolve = () => {
      if (audioDone && metaDone) resolve();
    };
    audioStream.on('close', () => {
      audioDone = true;
      maybeResolve();
    });
    audioStream.on('end', () => {
      audioDone = true;
      maybeResolve();
    });
    audioStream.on('error', reject);
    if (metadataStream) {
      metadataStream.on('close', () => {
        metaDone = true;
        maybeResolve();
      });
      metadataStream.on('end', () => {
        metaDone = true;
        maybeResolve();
      });
      metadataStream.on('error', () => {
        metaDone = true;
        maybeResolve();
      });
    }
  });

  if (chunks.length === 0) {
    throw new Error('Empty audio stream received from msedge-tts');
  }

  fs.writeFileSync(outFile, Buffer.concat(chunks));

  const words = extractWordBoundaries(rawMetadata);
  const durationMs =
    words.length > 0
      ? Math.max(...words.map((w) => w.endMs))
      : Math.max(650, item.text.length * 230);
  const manifest = alignWordsToTokens(
    item.tokens,
    words,
    durationMs,
    item.audioKey,
    gender,
    words.length > 0 ? 'word-boundaries' : 'estimated'
  );
  fs.writeFileSync(timingFile, JSON.stringify(manifest, null, 2));
  return words.length > 0 ? 'aligned' : 'estimated';
}

async function withRetries(fn, retries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

async function main() {
  loadLocalEnv();
  const { limit, voiceFilter } = parseArgs(process.argv.slice(2));

  const azureKey = (process.env.AZURE_SPEECH_KEY ?? '').trim();
  const azureRegion = (process.env.AZURE_SPEECH_REGION ?? '').trim();
  const useAzure = Boolean(azureKey && azureRegion);

  let MsEdgeTTS;
  let OUTPUT_FORMAT;
  if (!useAzure) {
    try {
      ({ MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts'));
    } catch {
      console.log('Neither Azure Speech keys nor msedge-tts are configured.');
      console.log('Set AZURE_SPEECH_KEY + AZURE_SPEECH_REGION or run `npm install -D msedge-tts`.');
      return;
    }
  }

  const allVoices = [
    { gender: 'female', voiceName: 'zh-CN-XiaoxiaoNeural' },
    { gender: 'male', voiceName: 'zh-CN-YunxiNeural' },
  ];
  const voices =
    voiceFilter === 'all' ? allVoices : allVoices.filter((v) => v.gender === voiceFilter);

  const items = [];
  const seenKeys = new Set();
  for (const lesson of ALL_LESSONS) {
    for (const group of [lesson.mainText, lesson.dialogue, lesson.readingText, lesson.adultDialogue, lesson.keySentences]) {
      for (const s of group) {
        if (!s.audioKey || seenKeys.has(s.audioKey)) continue;
        seenKeys.add(s.audioKey);
        const text = s.tokens.map((tk) => tk.text).join('');
        items.push({
          audioKey: s.audioKey,
          text,
          tokens: s.tokens.map((tk) => ({ text: tk.text, source: tk.source })),
        });
      }
    }
  }

  let processed = 0;
  for (const v of voices) {
    const outDir = path.join(rootDir, 'public', 'audio', v.gender);
    const timingDir = path.join(rootDir, 'public', 'audio', 'timings', v.gender);
    fs.mkdirSync(outDir, { recursive: true });
    fs.mkdirSync(timingDir, { recursive: true });

    let tts = null;
    if (!useAzure) {
      tts = new MsEdgeTTS();
      await tts.setMetadata(v.voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, {
        wordBoundaryEnabled: true,
      });
    }

    for (const item of items) {
      if (processed >= limit) break;
      const outFile = path.join(outDir, `${item.audioKey}.mp3`);
      const timingFile = path.join(timingDir, `${item.audioKey}.json`);
      if (fs.existsSync(outFile) && fs.existsSync(timingFile)) continue;

      try {
        const status = await withRetries(() =>
          useAzure
            ? synthViaAzure(item, v.voiceName, v.gender, azureKey, azureRegion, outFile, timingFile)
            : synthViaEdgeOnce(tts, item, outFile, timingFile, v.gender)
        );
        processed += 1;
        console.log(`Generated [${v.gender}] ${item.audioKey}.mp3 (${status} timing)`);
      } catch (err) {
        processed += 1;
        console.warn(`Skipped ${item.audioKey} (${v.gender}):`, err?.message || err);
      }
    }
  }
}

main();
