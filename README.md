# Zhongwen Book 5 Studio (中文第五册)

A local-first Mandarin study studio built for the **complete *Zhongwen* Book 5 curriculum** (`Units 1–4`, Lessons 1–12, Reviews 1–4, Final Review `总练习`), paired with a 597-entry Books 1–4 Readiness Bridge.

## Features

- **Dashboard & Daily Queue**: Unit 1–4 progression switcher, per-unit/lesson FSRS enrollment, Four Strands 7-day study balance tracker, and daily FSRS v6 scheduling (`ts-fsrs`).
- **Four-Register Smart Reader with Karaoke Running Box**: Main text, dialogue, reading passage, and parallel adult dialogue for all 12 lessons with adaptive pinyin hiding, token-level tone coloring, audio playback, shadowing recorder, and direct deep-linking to the Hanzi Lab. While sentence audio plays (Listen, A-B Loop, or Play All), a **moving running box** follows the currently spoken word using Web Speech boundary events plus a timed fallback (or MP3 progress), with reduced-motion support and auto-scroll.
- **Quiz Studio (17 Scored Quizzes)**: Auto-generated, auto-graded quizzes for **every lesson (12)** plus **every unit review & final review (5)**. Lesson quizzes mix vocabulary meaning, Pinyin & tones, character forms, listening discrimination, typed spelling, and sentence comprehension; review quizzes convert 综合练习（一–四）and 总练习 into Pinyin dictation, polyphone pronunciation, radicals, collocations, typo fixes, cloze, word order, scrambles, and True/False comprehension. Includes hints, immediate feedback with explanations, skill breakdown, results review, persisted attempt history (Dexie v2 `quizAttempts`), and an option to add missed words to FSRS.
- **Hanzi Stroke Lab + Contrast Trainer**: Interactive stroke order animation and writing practice (`hanzi-writer` + offline stroke JSONs), plus a dedicated **比一比 Look-Alike (30 pairs)** & **多音字 Polyphone (24 chars)** Context Trainer.
- **Bookmarkable Multi-Book Routing & True Offline PWA**: Clean URLs (`/`, `/b5/lesson/4`, `/b5/hanzi/超`, `/b5/quiz/lesson-1`), `React.lazy()` route code-splitting, Service Worker caching (`vite-plugin-pwa`) for offline study + `hanzi-data` stroke JSONs, `navigator.storage.persist()`, and a streamlined 5-tab mobile nav with a `更多 More` studio sheet.
- **FSRS v6 Spaced Repetition & Optional Supabase Cloud Sync**: Local-first IndexedDB storage (`dexie` v4) works offline immediately in guest mode; optional Magic Link / Google sign-in merges FSRS cards, quiz attempts, and `造句` logs per-record across devices via Supabase Postgres + RLS (`supabase/migrations/001_init_sync.sql`), plus AES-256-GCM encrypted JSON backup/restore.
- **Grammar, 造句 Coach & Reviews Workshop**: Pattern snowball & substitution drills across Lessons 1–12, a 26-measure-word reference table, a 22-rule offline Tier-1 L2 sentence linter, and interactive drills for all 4 Unit Reviews (`综合练习 一–四`) plus the Final Review (`总练习`). Each review links directly to its scored quiz.
- **Books 1–4 Readiness Diagnostic**: Prerequisite mastery bridge across 597 prior vocabulary/character entries filterable by Book 5 all-units or Units 1–4 individually.
- **Research, UX Audit & Limitations**: Repository documentation covering the learning-science basis, UX audit fixes, honest limitations, and deployment roadmap. See [docs/RESEARCH_AND_LIMITATIONS.md](docs/RESEARCH_AND_LIMITATIONS.md) and [docs/VERCEL_SUPABASE_SETUP.md](docs/VERCEL_SUPABASE_SETUP.md).

## Quick Start

```bash
npm install
npm run dev
```

`npm run dev` automatically runs `npm run prepare:hanzi` to copy character stroke JSON files from `node_modules/hanzi-writer-data` into `public/hanzi-data/` before starting the Vite dev server.

## Research, UX Audit & Limitations

[docs/RESEARCH_AND_LIMITATIONS.md](docs/RESEARCH_AND_LIMITATIONS.md) covers:

- **Research basis** — retrieval practice, FSRS spaced repetition, comprehensible input / Four Strands, bimodal reading-while-listening, high-variability phonetic training, output & corrective feedback, and orthographic awareness.
- **UI/UX audit applied** — findings and fixes from the `ui-ux-pro-max` heuristic review (note: its Python search CLI could not run because Python is unavailable in this environment, so the skill’s built-in quick-reference rules and manual review were applied).
- **Limitations** — audio/TTS voice variance, estimated karaoke timing, heuristic quiz distractors, string-match grading, FSRS bridge gaps, offline linter/optional AI coach limits, in-session recordings, browser-local IndexedDB storage, browser compatibility, curriculum scope, and formative-assessment validity — each with a mitigation/status note.
- **Roadmap** — force-aligned audio timing, item calibration, smarter grading, two-way FSRS bridge, pronunciation feedback, and portable backup/sync.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Prepare Hanzi stroke data and start the Vite development server |
| `npm run verify` | Verify corpus integrity and tone/pinyin mappings (`scripts/verify-corpus.mjs`) |
| `npm test` | Run core tests (`node --test tests/core.test.mjs`) |
| `npm run build` | Prepare Hanzi stroke data, run `tsc -b`, and build `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run prepare:hanzi` | Copy stroke JSON files from `hanzi-writer-data` into `public/hanzi-data/` |
| `npm run generate:audio` | Optional: pre-render `zh-CN` neural MP3s + timing JSONs into `public/audio/` (supports `AZURE_SPEECH_KEY` or `msedge-tts`; falls back to Web Speech API otherwise) |
| `npm run upload:audio` | Optional: upload `public/audio/` to Vercel Blob and print `VITE_AUDIO_BASE_URL` |

**iOS/iPadOS silent-mode audio:** Safari's `speechSynthesis` is muted by the hardware Ring/Silent switch, so iPhone/iPad playback uses real HTML audio instead: the serverless `/api/tts` endpoint (`api/tts.mjs`, using `AZURE_SPEECH_KEY`/`AZURE_SPEECH_REGION` when set or the bundled `msedge-tts` dependency otherwise), then bundled `/mandarin/{codePoint}.mp3` character clips, with Web Speech only as a last resort. `/api/tts` responses are cached immutably by the CDN and PWA. See [`docs/VERCEL_SUPABASE_SETUP.md`](docs/VERCEL_SUPABASE_SETUP.md#step-4-set-vercel-environment-variables--redeploy).

## Generated Files

`public/hanzi-data/`, `public/audio/`, `node_modules/`, and `dist/` are intentionally ignored in Git and generated locally as needed.
