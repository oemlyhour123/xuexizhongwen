# `LessonStudio` Completion Plan: Books 1–4 Full Readings & Reliable 5-Book Mandarin Audio

> **Scope:** Complete all 48 Books 1–4 full lesson readings from local reference PDFs and guarantee reliable, audible Mandarin playback across Books 1–5, centered on [`src/components/LessonStudio.tsx`](src/components/LessonStudio.tsx). Preserve all existing Book 5 features, FSRS IDs, and the 112 baseline tests. No deployment steps.

---

## Implementation decisions

The steps below supersede the proposed transcription and audio pipeline later in this document.

1. Use `src/lib/originalReading.ts` to map each edition by SHA-256, front matter offset and 13 page boundaries. Keep each validated PDF in a separate local Dexie database (books keyed by book number, with a file Blob). Never publish or sync PDF bytes.
2. In `src/components/OriginalReading.tsx` and its stylesheet, render original pages with PDF.js and provide navigation and zoom. Integrate into `src/components/LessonStudio.tsx`. Check all 48 first pages and reject mismatched files.
3. For every character in all 60 decks, serve `public/mandarin/{decimalCodePoint}.mp3` via `src/lib/audio.ts` with browser speech fallback. Verify with `tests/lesson-audio.test.mjs` and Chrome playback at 1? and 0.65? with speech synthesis disabled. Sentence playback still uses the existing speech engine.
4. Run tests, corpus verification, production build, dependency audit, mobile and desktop checks before publishing.

## Earlier design proposals

## 1. Current Baseline & Root Gaps

| Area | Current State | Exact Gap |
|---|---|---|
| **Books 1–4 Readings** | [`src/components/LessonStudio.tsx`](src/components/LessonStudio.tsx) (`lesson()`) reads `getBook1To4Lesson(b, n)` from [`src/data/zhongwenBridge.ts`](src/data/zhongwenBridge.ts). | Books 1–4 have at most **1 `keySentence`** (0 lines for B1 L1–L6 `识字`), no full `课文` or `阅读`, and runtime `pinyin-pro` output without polyphone verification. |
| **Book 5 Readings in `LessonStudio`** | Reads `ALL_LESSONS[n - 1].mainText` + `hanzi` from [`src/data/curriculum.ts`](src/data/curriculum.ts). | Omits `readingText` (`阅读`) and never passes `Sentence.audioKey` to `playMandarinAudio()`. |
| **Audio Assets (`public/audio/`)** | `public/audio/` does not exist; `VITE_AUDIO_BASE_URL` is unset. [`scripts/generate-audio.mjs`](scripts/generate-audio.mjs) scans `ALL_LESSONS` (Book 5) sentences only. | 0 committed/hosted MP3s for Books 1–5; 0 clips for Books 1–4 readings or single-character `生字` items used in `LessonStudio` Reader & Listen modes. |
| **Audio Playback (`src/lib/audio.ts`)** | Falls back to `window.speechSynthesis` when no MP3 base is ready. Startup probes hardcoded `/audio/female/l1-m1.mp3` asynchronously. | (1) First-tap race before `probeLocalAudioAvailability()` resolves skips local MP3s; (2) Web Speech fails silently or times out on browsers/OSes without a local `zh-CN` voice or before `voiceschanged` fires; (3) bare single-char `q.w.char` synthesis clips short syllables and misreads polyphones. |
| **Listen Mode UX (`LessonStudio.tsx`)** | `play(text, rate)` omits `audioKey`; Listen buttons stay `disabled={!!answer || (m === 2 && !heard)}`. | If audio errors or fails to start, `heard` stays `false` and Listen mode deadlocks with no recovery or retry feedback. |

---

## 2. Exact File Paths

### Local PDF Sources (Read-Only Inputs)
- **Book 1 (`b1`, L1–L6 `识字` primers, L7–L12 `课文` + `阅读`):** `D:\01_PERSONNEL\07_CHINESE\05_REFERENCE LIBRARY\zw1.pdf` (35.7 MB, image-heavy — extract/verify via page rendering + vision/OCR against `PREREQS_BOOKS_1_TO_4`)
- **Book 2 (`b2`, L1–L12 `课文` + `阅读`):** `D:\01_PERSONNEL\07_CHINESE\05_REFERENCE LIBRARY\zw2.pdf`
- **Book 3 (`b3`, L1–L12 `课文` + `阅读`, incl. L7 `古诗二首`):** `D:\01_PERSONNEL\07_CHINESE\05_REFERENCE LIBRARY\student-book-3.pdf`
- **Book 4 (`b4`, L1–L12 `课文` + `阅读`, incl. L7 `古诗二首`):** `D:\01_PERSONNEL\07_CHINESE\05_REFERENCE LIBRARY\zw4.pdf`
- **Book 5 (`b5`, already complete in `src/data/lesson01.ts`–`lesson12.ts`):** `D:\01_PERSONNEL\07_CHINESE\05_REFERENCE LIBRARY\179403097-Zhongwen-Tomo-5.pdf`

### Repository Files to Create / Update
- **Create:**
  - `src/data/books1to4/book1Readings.ts` (Book 1 L1–L12)
  - `src/data/books1to4/book2Readings.ts` (Book 2 L1–L12)
  - `src/data/books1to4/book3Readings.ts` (Book 3 L1–L12)
  - `src/data/books1to4/book4Readings.ts` (Book 4 L1–L12)
  - `src/data/books1to4/index.ts` (`BOOKS1_TO_4_READINGS`, `getBook1To4Reading(book, lesson)`)
  - `public/audio/manifest.json` + `public/audio/female/*.mp3` (+ optional `public/audio/male/*.mp3`, `public/audio/timings/{voice}/*.json`)
  - `tests/lesson-studio.test.mjs`
- **Update:**
  - `src/types/curriculum.ts`
  - `src/components/LessonStudio.tsx`
  - `src/components/LessonStudio.css`
  - `src/lib/karaoke.ts`
  - `src/lib/audio.ts`
  - `scripts/generate-audio.mjs`
  - `scripts/upload-audio-blob.mjs`
  - `scripts/verify-corpus.mjs`
  - `vite.config.ts`
  - `vercel.json`
  - `package.json` (register `tests/lesson-studio.test.mjs` in `"test"`)

---

## 3. Target Schemas

### 3.1 Books 1–4 Full Lesson Reading Schema (`src/types/curriculum.ts`)
```ts
export interface StudioReadingLine {
  id: string;         // Deterministic: 'b{1-4}-l{1-12}-{m|r}{1..k}', e.g. 'b1-l7-m1'
  text: string;       // Verbatim Simplified Chinese sentence/chant line from PDF
  pinyin: string;     // Tone-marked Pinyin verified against PDF & polyphone readings
  en: string;         // Clear, faithful English translation
  audioKey: string;   // Must equal `id` (maps to /{voice}/{audioKey}.mp3)
  speaker?: string;   // Optional speaker label for dialogue lines
}

export interface Book1To4LessonReading {
  book: 1 | 2 | 3 | 4;
  lesson: number;                  // 1..12
  lessonId: string;                // 'b1-lesson-1'..'b4-lesson-12' (matches books1to4QuizBank & db.ts)
  kind: 'primer' | 'text' | 'poetry'; // 'primer' for B1 L1-L6; 'poetry' for B3 L7 & B4 L7; else 'text'
  title: string;                   // Must match BOOK1_TO_4_LESSONS[book, lesson].title
  titlePinyin: string;
  titleEn: string;
  mainLines: StudioReadingLine[];  // Non-empty for all 48 lessons (primer word/chant rows for B1 L1-L6; full 课文 for B1 L7-B4 L12)
  readingTitle?: string;           // Verbatim 阅读 title when present in PDF
  readingTitlePinyin?: string;
  readingTitleEn?: string;
  readingLines: StudioReadingLine[]; // Full 阅读 lines ([] when lesson has no 阅读, e.g. B1 L1-L6)
}
```

### 3.2 Deterministic Audio Key & Manifest Schema (`src/lib/karaoke.ts` + `public/audio/manifest.json`)
- **Book 5 sentence clips (unchanged):** `l{1..12}-{m|d|r|a|k}{i}` (already on `Sentence.audioKey`).
- **Books 1–4 sentence clips:** `b{1..4}-l{1..12}-{m|r}{i}` (matches `StudioReadingLine.audioKey`).
- **Single-character / `生字` clips (all 5 books):** `charAudioKey(char: string, pinyin: string): string` → `c-u{codePointHex}-{toneAscii}` (e.g., `c-u957f-chang2`, `c-u957f-zhang3`, `c-u4e00-yi1`). Deduplicates ~820 unique `(char, reading)` pairs while disambiguating polyphones.
- **Audio availability manifest (`public/audio/manifest.json`):**
  ```ts
  export interface AudioAssetManifest {
    version: 1;
    voices: Array<'female' | 'male'>;
    clipCount: number;
    keys: string[]; // Sorted list of available audioKeys (or prefix-indexed lookup)
  }
  ```

### 3.3 `LessonStudio.tsx` Unified Lesson Projection
```ts
interface StudioLine {
  id: string;
  text: string;
  pinyin: string;
  en: string;
  audioKey: string;
  speaker?: string;
}

interface StudioWord {
  char: string;
  pinyin: string;
  gloss: string;
  audioKey: string; // charAudioKey(char, pinyin)
}

interface StudioLessonView {
  lessonId: string;         // 'b1-lesson-1'..'b4-lesson-12' | 'lesson-1'..'lesson-12'
  kind: 'primer' | 'text' | 'poetry';
  title: string;
  titlePinyin: string;
  titleEn: string;
  mainLines: StudioLine[];
  readingTitle?: string;
  readingTitleEn?: string;
  readingLines: StudioLine[];
  words: StudioWord[];
}
```

---

## 4. Implementation Steps

### Step 1 — Extract & Author Books 1–4 Full Readings from Local PDFs
1. Add `StudioReadingLine` and `Book1To4LessonReading` to `src/types/curriculum.ts`.
2. Extract verbatim Simplified Chinese texts (`课文` + `阅读`, and `识字` chants/word groups for Book 1 L1–L6) from the 4 local PDFs (`zw1.pdf`, `zw2.pdf`, `student-book-3.pdf`, `zw4.pdf`), rendering scanned pages (especially `zw1.pdf`) where text layers are absent/garbled.
3. Cross-check every lesson against `BOOK1_TO_4_LESSONS` (`src/data/zhongwenBridge.ts`) and `PREREQS_BOOKS_1_TO_4` (`src/data/prereqsBooks1to4.ts`):
   - Lesson `title` and `readingTitle` match verbatim.
   - All lesson `生字` appear accurately in `mainLines` (or primer groups) with matching tone-marked Pinyin; polyphones (`长`, `乐`, `行`, `数`, `觉`, `看`, `重`, `还`, `得`, `着`, `的`, `地`, `只`, `种`, `好`, `发`, `为`) are explicitly verified.
   - Assign deterministic `id` & `audioKey` (`b{book}-l{lesson}-m{idx}`, `b{book}-l{lesson}-r{idx}`).
4. Write `src/data/books1to4/book{1..4}Readings.ts` and barrel `src/data/books1to4/index.ts` exporting `BOOKS1_TO_4_READINGS` and `getBook1To4Reading(book, lesson)`.
5. Add a `data-b14-readings` chunk group in `vite.config.ts` so Books 1–4 reading data splits cleanly.

### Step 2 — Extend Audio Generation & Static/CDN Asset Pipeline (All 5 Books)
1. Add `charAudioKey(char, pinyin)` and `AudioAssetManifest` helpers to `src/lib/karaoke.ts`.
2. Update `scripts/generate-audio.mjs`:
   - Collect all audio items across **Books 1–5**:
     - Book 5 `ALL_LESSONS` (`mainText`, `dialogue`, `readingText`, `adultDialogue`, `keySentences`)
     - Books 1–4 `BOOKS1_TO_4_READINGS` (`mainLines`, `readingLines`)
     - Deduplicated single-character `生字` from `ALL_LESSONS` (`hanzi` + `readingHanzi`) and `PREREQS_BOOKS_1_TO_4` using `charAudioKey(char, pinyin)` (synthesize via SSML `<phoneme>` on Azure or curated short carrier/exact reading verification on Edge TTS so polyphones pronounce accurately).
   - Add `--book <1-5|all>` and `--scope <sentences|chars|all>` CLI flags.
   - Write `public/audio/manifest.json` listing generated voices & keys after generation.
   - Generate at minimum the full `female` voice pack (`zh-CN-XiaoxiaoNeural`, 24 kHz 48 kbps mono MP3) into `public/audio/female/` (plus `male` when `VITE_AUDIO_BASE_URL` / Vercel Blob is configured via `scripts/upload-audio-blob.mjs`).
3. Update `vite.config.ts` Workbox `local-audio-cache-v1` and `cdn-audio-cache-v1` `maxEntries` from `600` to `3500`, and add immutable `Cache-Control` headers for `/audio/(.*)` in `vercel.json`.

### Step 3 — Harden `src/lib/audio.ts` for Reliable Audible Playback
1. **Eliminate local-audio probe race:** Replace the fire-and-forget `l1-m1` HEAD probe with a cached `ensureAudioManifest(baseUrl)` promise (`GET {baseUrl}/manifest.json`, short 1200 ms timeout) awaited inside `playMandarinAudio()` before deciding MP3 vs Web Speech; check `manifest.keys.has(audioKey)` before issuing an `<audio>` request so missing clips fall back immediately with zero 404 latency.
2. **Reliable Web Speech fallback (when MP3 unavailable/offline):**
   - Wait up to `500 ms` for `speechSynthesis.onvoiceschanged` on first call if `getVoices()` is initially empty (common on Chromium/Edge cold start).
   - If `getMandarinVoiceCount() === 0`, emit a clear `synthesis-unavailable` error message instead of silently playing English TTS or hanging until the 4.5 s watchdog.
   - Keep `unlockMobileAudio()` synchronous inside user click gesture and ensure `el.muted = false`, `el.volume = 1`, `el.playbackRate = rate` before `el.play()`.
3. **Prevent silent failures:** Ensure `onStart` only fires on confirmed `<audio>` `playing` or `SpeechSynthesisUtterance` `start`, and never fires on error/timeout. Export `getAudioPlaybackDiagnostics()` (manifest ready, clip count, zh-CN voice count) for tests and inline UI hints.

### Step 4 — Upgrade `src/components/LessonStudio.tsx` & `LessonStudio.css`
1. **Wire full readings for all 5 books:**
   - Replace `getBook1To4Lesson()` single-line fallback in `lesson(b, n)` with `getBook1To4Reading(b, n)` for Books 1–4 and `ALL_LESSONS[n - 1]` (`mainText` + `readingText`) for Book 5, returning `StudioLessonView`.
   - Attach `audioKey` to every line (`s.audioKey`) and every word (`charAudioKey(w.char, w.pinyin)`).
2. **Reader mode (`m === 0`) upgrades:**
   - Add passage switcher (`课文 Main` / `阅读 Reading`) whenever `readingLines.length > 0` (hidden automatically for B1 L1–L6 primers); display `readingTitle` / `readingTitleEn`.
   - Add **Play All / Stop** sequential sentence player + speed toggle (`0.75×` / `1.0×`) + active-playing line highlight (`aria-current="true"`).
   - Keep Pinyin & English toggles, per-line tap-to-play, and `生字` word grid (each passing its `audioKey`).
3. **Listen mode (`m === 2`) reliability & UX upgrades:**
   - Pass `audioKey: q.w.audioKey` (and optional sentence replay button for context) to `playMandarinAudio()`.
   - Track `playbackState: 'idle' | 'playing' | 'error'` alongside `heard`.
   - If playback errors (`synthesis-unavailable`, `network`, `not-allowed`, `timeout`), show an inline recovery banner with **Retry audio** and a **Show pinyin cue & continue** fallback so Listen mode can never deadlock on muted/no-TTS devices.
   - Stop active playback cleanly on book change, lesson change, mode change, question change, and unmount (`stopAllAudio()`).
4. **Styling (`src/components/LessonStudio.css`):**
   - Style passage toggle, Play All / speed controls, active-line highlight (`border-color: var(--seal)` + subtle tint), poetry stanza spacing (`kind === 'poetry'`), and inline audio status/recovery row in both light & dark modes with ≥44 px touch targets and zero mobile horizontal overflow.

### Step 5 — Corpus Verification & Automated Tests
1. Extend `scripts/verify-corpus.mjs` to validate all 48 `Book1To4LessonReading` entries:
   - Exact count = 48 (4 books × 12 lessons), all IDs & `audioKey`s unique and matching `b{1-4}-l{1-12}-{m|r}{i}`.
   - Non-empty `mainLines` for all 48 lessons; non-empty `readingLines` for all 42 non-primer lessons (B1 L7–L12, B2–B4 L1–L12).
   - Valid tone-marked Pinyin (no mojibake, valid charset, syllable count matches Hanzi count per line).
   - Every lesson's `title` matches `BOOK1_TO_4_LESSONS`, and every `PREREQS_BOOKS_1_TO_4` character for `(book, lesson)` appears in that lesson's text or primer lines.
   - When `public/audio/manifest.json` exists, verify 100% of Books 1–5 sentence & character `audioKey`s are present in the manifest and on disk.
2. Add `tests/lesson-studio.test.mjs` (registered in `package.json`) testing:
   - All 60 lessons (Books 1–5 × 12) return non-empty readings, `words`, valid `audioKey`s, and `readingLines` where applicable.
   - `charAudioKey()` produces distinct keys for polyphones (`长 cháng` vs `长 zhǎng`, `乐 lè` vs `乐 yuè`).
   - `src/lib/audio.ts` manifest-gated MP3 resolution, zero-race first-tap playback, and Web Speech fallback + `synthesis-unavailable` reporting when no `zh-CN` voices exist.
   - `LessonStudio.tsx` passes `audioKey` to `playMandarinAudio`, cleans up audio on navigation/unmount, and never deadlocks Listen mode on audio failure.

---

## 5. Acceptance Criteria

| Criterion | Verification Method | Pass Bar |
|---|---|---|
| **Books 1–4 Full Readings Complete** | `npm run verify` + spot-check against `zw1.pdf`, `zw2.pdf`, `student-book-3.pdf`, `zw4.pdf` | 48/48 Books 1–4 lessons populated: B1 L1–L6 full `识字` primers; B1 L7–B4 L12 full `课文` + `阅读` with verified marked Pinyin, English, and deterministic `audioKey`s; 0 mojibake or syllable mismatches. |
| **Book 5 + Books 1–4 Unified in `LessonStudio.tsx`** | Manual check + `tests/lesson-studio.test.mjs` | All 60 lessons open in `LessonStudio` with full `课文`, `阅读` switcher (when present), `生字` grid, Write (`StrokeQuizCanvas`), Listen, Quiz, and working `＋ Add to review` (`enrollLessonIntoFsrs`). |
| **Reliable Audible Mandarin Audio (All 5 Books)** | Local preview (`npm run preview`) + browser test (Desktop Chrome/Edge + mobile/no-TTS fallback) | Clicking any sentence, Play All, word tile, or Listen prompt in Books 1–5 plays real audible Mandarin MP3 via `audioKey` on first tap with zero 404/race failures; speed (`0.75×`/`1.0×`) works; stopping/switching cancels immediately with zero overlap. |
| **No Listen-Mode Deadlock** | Automated test + offline/blocked-audio check | When MP3 and `zh-CN` Web Speech are both unavailable, `LessonStudio` displays a clear status message with Retry + fallback cue instead of permanently disabled answer buttons. |
| **Zero Regressions** | `npm run verify && npm test && npm run build` | All 135 existing tests + `tests/lesson-studio.test.mjs` pass; clean `tsc -b` + `vite build`; Books 1–4 reading bundle code-splits cleanly. |
