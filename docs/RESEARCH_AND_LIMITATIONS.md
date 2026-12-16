# Research Basis, UI/UX Audit & Limitations

This document mirrors the in-app **Research & Limits** page (`src/pages/ResearchPage.tsx`) and records the evidence base, the UI/UX audit that drove the latest iteration, and the honest limits of the current build.

Zhongwen Book 5 Studio is a **local-first formative study tool**. It is not a standardized proficiency exam and does not replace a teacher.

---

## 1. Research basis

| Principle | Source (starting point) | How it is applied in the app |
| --- | --- | --- |
| Retrieval practice & testing effect | Roediger & Karpicke (2006); Karpicke & Roediger (2008) | 17 scored quizzes (12 lesson quizzes + 4 unit reviews + final review) require active recall before revealing answers, then give immediate corrective feedback and explanations. |
| Spaced repetition | Free Spaced Repetition Scheduler (FSRS v6 via `ts-fsrs`); target retention 0.88 | Daily queue with backlog smoothing, sibling burying, per-card stability/difficulty, and a Four Strands balance tracker. |
| Comprehensible input & narrow reading | Krashen (1982); Nation (2007) Four Strands | Four registers per lesson (main text, dialogue, reading passage, adult dialogue), adaptive Pinyin hiding, tap-to-gloss tokens, and reading-while-listening audio for every sentence. |
| Bimodal input: reading while listening | Dual coding & orthography–phonology mapping research | Token-level karaoke “running box” that follows the spoken word, A-B sentence loop, and a shadowing recorder for fluency practice. |
| High-variability phonetic training (HVPT) | Logan, Lively & Pisoni (1997) | Voice A (female) / Voice B (male) switching, tone-shifted Pinyin distractors in quizzes, listening-discrimination items, 24-polyphone context trainer, and 30 look-alike pairs. |
| Output, noticing & corrective feedback | Swain (1995) Output Hypothesis; Schmidt (1990) Noticing Hypothesis | 造句 coach with a rule-cited offline linter, optional AI Coach, saved 造句 notebook, and post-quiz explanations. |
| Orthographic awareness & character structure | Phonetic–semantic component instruction; stroke-order research | Hanzi Lab stroke animation, component roles, etymology notes, compound words, and contrast drills backed by offline stroke JSON. |

These are design motivations, not evidence that this specific app has been validated in a controlled efficacy trial.

---

## 2. UI/UX audit applied

### Method

Every page was reviewed against the `ui-ux-pro-max` skill’s heuristic checklist (hierarchy, feedback, consistency, accessibility, motion, touch ergonomics, responsive navigation) plus direct component and code inspection.

> **Environment note:** the skill’s local Python search CLI (`scripts/search.py`) could not be executed because Python is not installed in the build environment. The audit therefore used the skill’s built-in quick-reference rules and manual code/browser review rather than querying its local dataset.

### Findings and fixes

1. **Audio-text synchrony** — The Reader previously highlighted only the whole sentence article; there was no cue for which word was being spoken. Added a translucent jade **running box** that glides between tokens, driven by Web Speech `onboundary` events plus a monotonic timing fallback (or HTML audio `currentTime / duration`), with auto-scroll and a reduced-motion override.
2. **Assessment & feedback loop** — Review drills were unscored one-off widgets and no per-lesson quizzes existed. Added a scored quiz engine and **Quiz Studio** with progress bar, hints, immediate feedback, explanations, skill breakdown, results review, and persisted attempt history.
3. **Keyboard & screen-reader accessibility** — Added a global `:focus-visible` seal outline, `aria-pressed` / `aria-current` / `aria-expanded` states, an `aria-live` feedback region, and a labelled progress bar; mobile nav items gained `aria-label`s.
4. **Motion preferences** — Added `prefers-reduced-motion` overrides so the running box does not animate, quiz fades are removed, button press scale is disabled, and scroll jumps are instant.
5. **Touch ergonomics & mobile density** — Gave primary quiz actions, answer tiles, and Reader playback controls a 44px minimum height, made quiz options full-width rows, compacted mobile bottom navigation to an 8-column grid with 52px targets, and kept inputs at 16px to avoid iOS focus zoom.
6. **Information hierarchy & progress feedback** — Added question counter + progress bar, distinct correct (jade) / incorrect (seal) answer states, a score ring, and score-tone labels.
7. **Discoverability** — Added quiz entry points in the sidebar/mobile nav, Dashboard header, Reader lesson header, and each review’s drills header.
8. **Data transparency** — Added a Dexie v2 `quizAttempts` table included in JSON export/import and documented storage, privacy, and scoring caveats in the app and here.
9. **Visual system consistency** — New surfaces reuse the existing rice-paper palette, Kaiti display type for Hanzi prompts, and tone-color semantics in both light and dark themes.

---

## 3. Limitations & caveats

Impact levels are editorial judgments about how much an issue can affect learning.

### High impact

- **TTS quality and voice availability vary by browser and OS.** Sentence playback first tries `/audio/{voice}/{audioKey}.mp3` and then falls back to the browser’s `zh-CN` Web Speech voice. Availability, pronunciation quality, and Chinese voice support differ across Chrome, Edge, Safari, iOS, and Linux; rate is clamped to 0.6–1.5×.
  *Mitigation:* Voice A/B selection, graceful fallback, and the optional `npm run generate:audio` script for consistent neural MP3s.
- **Karaoke running-box timing is estimated, not force-aligned.** The box position comes from Web Speech `onboundary` offsets when the engine emits them; otherwise it uses a linear per-character estimate or MP3 playback fraction. It can drift on long sentences, pauses, numbers/Latin text, or multi-character words, never shows sub-word progress, and skips punctuation tokens.
  *Mitigation:* boundary events take priority, the timing estimate is monotonic, 170ms transitions smooth small jitter, and reduced-motion users get a static highlight.
- **Progress lives only in this browser profile’s IndexedDB.** Study records, settings, review logs, 造句 entries, and quiz attempts are local via Dexie. Clearing site data, private browsing, or switching devices loses progress; there is no cloud sync or automatic backup.
  *Mitigation:* Export/Import JSON in Settings covers records, prereqs, review logs, 造句 entries, quiz attempts (optional for older backups), and settings. Dexie schema is versioned (v2 added `quizAttempts`). In-session recordings are excluded.

### Medium impact

- **Quiz generation uses templates and heuristic distractors.** Items are deterministically generated from lesson data with seeded shuffles. Pinyin distractors are tone-shifted variants; meaning/character/sentence distractors come from other Book 5 items. Items are not human-calibrated (no difficulty/discrimination statistics), some near-synonym glosses or easy distractors may be ambiguous, and retakes show the same seeded set/order.
  *Mitigation:* balanced skill mix, explanations quoting the source, integrity tests that verify unique options containing the answer, and staying inside taught Book 5 content.
- **Auto-grading is normalized string matching, not semantic grading.** Spaces and punctuation are stripped before comparison; only the canonical answer (plus explicitly listed variants such as a traditional form) is accepted. Synonyms, alternative grammatical word orders, and Pinyin-without-Hanzi input are rejected. Subjective rewrite/correction tasks stay ungraded in Workshop.
- **Quiz results do not directly update FSRS card state.** Finishing a quiz writes one language-strand activity log and a quiz-attempt row; missed words can be tap-weighted into FSRS from the results screen. Per-question accuracy is not converted into FSRS ratings per card, and scheduler parameters use defaults rather than being fitted to the learner.
- **The offline 造句 linter is rule-based and cannot judge everything.** It detects common L1 pitfall patterns (measure words, word order, IME homophones, redundancies, date order, etc.) but does not understand meaning, tone, register, or novel errors, and can produce false positives or misses.
- **AI feedback depends on a third-party API and your own key.** The AI 造句 coach is disabled until an endpoint, API key, and model are entered in Settings. When used, the sentence and target word are sent from the browser to that endpoint; the app cannot guarantee the provider’s accuracy, availability, cost, or data handling, and it does not work offline.
- **Shadowing recordings require microphone permission, stay in-session, and get no ASR score.** MediaRecorder/`getUserMedia` need a secure context and explicit permission. Clips are in-memory blob URLs, lost on reload, and not analysed for pronunciation accuracy.
- **Browser and device support varies.** The app relies on Web Speech (including boundary events), MediaRecorder, IndexedDB, and modern CSS (`color-mix()`). Safari/iOS may require a direct user gesture, expose different voices, or omit boundary events.

### Low impact

- **Coverage is Book 5 plus a prerequisite bridge.** The corpus covers Zhongwen Book 5 (12 lessons, 4 unit reviews, final review) and a 597-entry Books 1–4 prerequisite catalog. Glosses/explanations are English-medium; example sentences and grammar notes are authored study summaries aligned to lesson themes, not page scans or official textbook reproductions. Nine rare glyphs lack stroke data in `hanzi-writer-data` and cannot animate.
- **Quizzes are formative retrieval practice, not standardized exams.** Scores are not normed or comparable across different quizzes/learners, and repeated attempts benefit from item familiarity. A high score is evidence of recall on these items, not a substitute for teacher assessment or formal proficiency testing.

---

## 4. Roadmap to reduce limitations

1. **Force-aligned karaoke timing** — generate neural audio with word-level timestamps so the running box follows exact boundaries instead of estimates.
2. **Item review, calibration & variant pools** — teacher review of generated items, difficulty/discrimination tracking, and alternate variants across retakes.
3. **Smarter response grading** — synonym/alternate-structure accept lists, Pinyin-to-Hanzi tolerant checking, and rubric-assisted grading with human confirmation for open rewrites.
4. **Two-way FSRS bridge** — map per-question quiz outcomes into FSRS ratings for linked lexemes with an opt-out.
5. **Pronunciation feedback & saved recordings** — optional ASR pronunciation hints and IndexedDB/OPFS persistence for shadowing clips with privacy controls.
6. **Portable backup & sync** — encrypted backup files, optional user-owned cloud sync, and migration tests across Dexie schema versions.

---

## 5. Verification

- `npm test` — includes karaoke token-mapping tests, quiz-engine grading/scoring tests, and quiz-bank integrity tests across all 17 quizzes (every canonical answer scores 100%, empty answers score 0%, MCQ options are unique and contain the answer, scramble tiles match the canonical sentence).
- `npm run verify` — corpus integrity, Pinyin/tone mappings, review banks, and local stroke data.
- `npm run build` — TypeScript project build and production Vite bundle.
