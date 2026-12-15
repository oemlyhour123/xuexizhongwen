# Zhongwen Book 5 Studio (中文第五册)

A local-first Mandarin study studio built for **Phase 1** of *Zhongwen* Book 5 (`Unit 1`: Lessons 1–3 + Unit 1 Review) and a 597-entry Books 1–4 Readiness Bridge.

## Features

- **Dashboard & Daily Queue**: Unit 1 mastery tracking, daily review limits, and FSRS v6 scheduling (`ts-fsrs`).
- **Dual-Track Reader**: Parallel lesson reader with token-level pinyin/tone annotations, audio playback, and direct deep-linking to the Hanzi Lab.
- **Hanzi Stroke Lab**: Interactive character stroke order animations and writing practice powered by `hanzi-writer` and `hanzi-writer-data`.
- **FSRS v6 Spaced Repetition**: Review queue stored locally in IndexedDB via Dexie (`dexie`), with JSON backup export/restore.
- **Grammar & Zaoju Workshop**: Sentence-building practice, structural linting, and Unit 1 review exercises.
- **Books 1–4 Readiness Diagnostic**: Prerequisite mastery bridge across 597 prior vocabulary and character entries.

## Quick Start

```bash
npm install
npm run dev
```

`npm run dev` automatically runs `npm run prepare:hanzi` to copy character stroke JSON files from `node_modules/hanzi-writer-data` into `public/hanzi-data/` before starting the Vite dev server.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Prepare Hanzi stroke data and start the Vite development server |
| `npm run verify` | Verify corpus integrity and tone/pinyin mappings (`scripts/verify-corpus.mjs`) |
| `npm test` | Run core tests (`node --test tests/core.test.mjs`) |
| `npm run build` | Prepare Hanzi stroke data, run `tsc -b`, and build `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run prepare:hanzi` | Copy stroke JSON files from `hanzi-writer-data` into `public/hanzi-data/` |
| `npm run generate:audio` | Optional: pre-render `zh-CN` neural MP3 files into `public/audio/` (requires `npm install -D msedge-tts`; falls back to browser `zh-CN` Web Speech API otherwise) |

## Generated Files

`public/hanzi-data/`, `public/audio/`, `node_modules/`, and `dist/` are intentionally ignored in Git and generated locally as needed.
