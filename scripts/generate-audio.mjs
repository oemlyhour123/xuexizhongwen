/**
 * Optional on-demand HVPT audio generator for Book 5 (Lessons 1–12) sentences.
 * Generates female (zh-CN-XiaoxiaoNeural) and male (zh-CN-YunxiNeural) MP3 files
 * into public/audio/female/ and public/audio/male/, plus karaoke timing
 * manifests (Edge TTS WordBoundary timestamps aligned to sentence tokens) into
 * public/audio/timings/{voice}/{audioKey}.json.
 *
 * Usage:
 *   npm install -D msedge-tts
 *   npm run generate:audio
 *
 * Note: The runtime app automatically falls back to zh-CN Web Speech API and
 * estimated timing if static MP3/timing files are not present, so this script
 * is strictly optional.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_LESSONS } from '../src/data/curriculum.ts';
import { alignWordsToTokens } from '../src/lib/karaoke.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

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
    // Edge TTS reports offsets/durations in 100-nanosecond ticks.
    words.push({
      text: String(text),
      startMs: offset / 10000,
      endMs: (offset + duration) / 10000,
    });
  }
  return words;
}

async function synthItem(tts, item, outDir, timingDir, gender) {
  const audioFile = path.join(outDir, `${item.audioKey}.mp3`);
  const timingFile = path.join(timingDir, `${item.audioKey}.json`);
  if (fs.existsSync(audioFile) && fs.existsSync(timingFile)) return 'cached';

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

  fs.writeFileSync(audioFile, Buffer.concat(chunks));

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

async function main() {
  let MsEdgeTTS, OUTPUT_FORMAT;
  try {
    ({ MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts'));
  } catch {
    console.log('msedge-tts is not installed. Run `npm install -D msedge-tts` if you want pre-rendered neural MP3s + word-aligned karaoke timings.');
    console.log('The web app will use built-in zh-CN browser speech synthesis and estimated timing seamlessly without static audio.');
    return;
  }

  const voices = [
    { gender: 'female', voiceName: 'zh-CN-XiaoxiaoNeural' },
    { gender: 'male', voiceName: 'zh-CN-YunxiNeural' },
  ];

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

  for (const v of voices) {
    const outDir = path.join(rootDir, 'public', 'audio', v.gender);
    const timingDir = path.join(rootDir, 'public', 'audio', 'timings', v.gender);
    fs.mkdirSync(outDir, { recursive: true });
    fs.mkdirSync(timingDir, { recursive: true });
    const tts = new MsEdgeTTS();
    await tts.setMetadata(v.voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, {
      wordBoundaryEnabled: true,
    });

    for (const item of items) {
      try {
        const status = await synthItem(tts, item, outDir, timingDir, v.gender);
        if (status === 'cached') continue;
        console.log(`Generated [${v.gender}] ${item.audioKey}.mp3 (${status} timing)`);
      } catch (err) {
        console.warn(`Skipped ${item.audioKey} (${v.gender}):`, err?.message || err);
      }
    }
  }
}

main();
