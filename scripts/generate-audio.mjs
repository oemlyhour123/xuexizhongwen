/**
 * Optional on-demand HVPT audio generator for Unit 1 sentences.
 * Generates female (zh-CN-XiaoxiaoNeural) and male (zh-CN-YunxiNeural) MP3 files
 * into public/audio/female/ and public/audio/male/.
 *
 * Usage:
 *   npm install -D msedge-tts
 *   npm run generate:audio
 *
 * Note: The runtime app automatically falls back to zh-CN Web Speech API
 * if static MP3 files are not present, so this script is strictly optional.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LESSON_01 } from '../src/data/lesson01.ts';
import { LESSON_02 } from '../src/data/lesson02.ts';
import { LESSON_03 } from '../src/data/lesson03.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function main() {
  let MsEdgeTTS, OUTPUT_FORMAT;
  try {
    ({ MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts'));
  } catch {
    console.log('msedge-tts is not installed. Run `npm install -D msedge-tts` if you want pre-rendered neural MP3s.');
    console.log('The web app will use built-in zh-CN browser speech synthesis seamlessly without static MP3s.');
    return;
  }

  const voices = [
    { gender: 'female', voiceName: 'zh-CN-XiaoxiaoNeural' },
    { gender: 'male', voiceName: 'zh-CN-YunxiNeural' },
  ];

  const items = [];
  for (const lesson of [LESSON_01, LESSON_02, LESSON_03]) {
    for (const group of [lesson.mainText, lesson.dialogue, lesson.readingText, lesson.adultDialogue, lesson.keySentences]) {
      for (const s of group) {
        if (!s.audioKey) continue;
        const text = s.tokens.map((tk) => tk.text).join('');
        items.push({ audioKey: s.audioKey, text });
      }
    }
  }

  for (const v of voices) {
    const outDir = path.join(rootDir, 'public', 'audio', v.gender);
    fs.mkdirSync(outDir, { recursive: true });
    const tts = new MsEdgeTTS();
    await tts.setMetadata(v.voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

    for (const item of items) {
      const target = path.join(outDir, `${item.audioKey}.mp3`);
      if (fs.existsSync(target)) continue;
      try {
        await tts.toFile(target, item.text);
        console.log(`Generated [${v.gender}] ${item.audioKey}.mp3`);
      } catch (err) {
        console.warn(`Skipped ${item.audioKey} (${v.gender}):`, err?.message || err);
      }
    }
  }
}

main();
