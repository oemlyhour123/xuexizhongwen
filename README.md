# Zhongwen Book 5 Studio (中文第五册)

A local-first Mandarin study studio built for the **complete *Zhongwen* Book 5 curriculum** (`Units 1–4`, Lessons 1–12, Reviews 1–4, Final Review `总练习`), paired with a 597-entry Books 1–4 Readiness Bridge.

## Features

- **Dashboard & Daily Queue**: Unit 1–4 progression switcher, per-unit/lesson FSRS enrollment, Four Strands 7-day study balance tracker, and daily FSRS v6 scheduling (`ts-fsrs`).
- **Four-Register Smart Reader**: Main text, dialogue, reading passage, and parallel adult dialogue for all 12 lessons with adaptive pinyin hiding, token-level tone coloring, audio playback, shadowing recorder, and direct deep-linking to the Hanzi Lab.
- **Hanzi Stroke Lab + Contrast Trainer**: Interactive stroke order animation and writing practice (`hanzi-writer` + offline stroke JSONs), plus a dedicated **比一比 Look-Alike (30 pairs)** & **多音字 Polyphone (24 chars)** Context Trainer.
- **FSRS v6 Spaced Repetition**: Review queue stored locally in IndexedDB via Dexie (`dexie`), with JSON backup export/restore.
- **Grammar, 造句 Coach & Reviews Workshop**: Pattern snowball & substitution drills across Lessons 1–12, a 26-measure-word reference table, a 22-rule offline Tier-1 L2 sentence linter, and interactive drills for all 4 Unit Reviews (`综合练习 一–四`) plus the Final Review (`总练习`).
- **Books 1–4 Readiness Diagnostic**: Prerequisite mastery bridge across 597 prior vocabulary/character entries filterable by Book 5 all-units or Units 1–4 individually.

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
