# Research Basis, UI/UX Audit & Limitations

This document mirrors the in-app **Research & Limits** page (`src/pages/ResearchPage.tsx`) and records the evidence base, the UI/UX audit that drove the latest iteration, and the honest limits of the current build.

Zhongwen Book 5 Studio is a **local-first formative study tool**. It is not a standardized proficiency exam and does not replace a teacher.

> **Companion document:** [`docs/STUDY_EFFICIENCY_RESEARCH.md`](./STUDY_EFFICIENCY_RESEARCH.md) is the quantitative baseline audit and Phase 3B specification (recomputing item counts per quiz kind, review-drill coverage, and radical/stroke coverage at commit `9c57c49`, grounding Dual-Coding and handwriting research, detailing the multi-modal quiz engine and HSK-pattern mock exams, and benchmarking this project against [`piansah/Mandarin-WEB-V2`](https://github.com/piansah/Mandarin-WEB-V2) from source).

---

## 1. Research basis

| Principle | Source (starting point) | How it is applied in the app |
| --- | --- | --- |
| Retrieval practice & testing effect | Roediger & Karpicke (2006); Karpicke & Roediger (2008) | 22 scored quizzes (12 lesson quizzes + 4 unit reviews + final review + 5 HSK-pattern mock exams) require active recall before revealing answers, then give immediate corrective feedback and explanations. |
| Spaced repetition | Free Spaced Repetition Scheduler (FSRS v6 via `ts-fsrs`); target retention 0.88 | Daily queue with backlog smoothing, sibling burying, per-card stability/difficulty, and a Four Strands balance tracker. |
| Comprehensible input & narrow reading | Krashen (1982); Nation (2007) Four Strands | Four registers per lesson (main text, dialogue, reading passage, adult dialogue), adaptive Pinyin hiding, tap-to-gloss tokens, and reading-while-listening audio for every sentence. |
| Bimodal input: reading while listening | Dual coding & orthography–phonology mapping research | Token-level karaoke “running box” that follows the spoken word, A-B sentence loop, and a shadowing recorder for fluency practice. |
| High-variability phonetic training (HVPT) | Logan, Lively & Pisoni (1997) | Voice A (female) / Voice B (male) switching, tone-shifted Pinyin distractors in quizzes, listening-discrimination items, 24-polyphone context trainer, and 30 look-alike pairs. |
| Output, noticing & corrective feedback | Swain (1995) Output Hypothesis; Schmidt (1990) Noticing Hypothesis | 造句 coach with a rule-cited offline linter, optional AI Coach, saved 造句 notebook, and post-quiz explanations. |
| Orthographic awareness & character structure | Phonetic–semantic component instruction; stroke-order research | Hanzi Lab stroke animation, component roles, etymology notes, compound words, and contrast drills backed by offline stroke JSON. |

These are design motivations, not evidence that this specific app has been validated in a controlled efficacy trial. The quantitative audit of how thinly each principle is currently *assessed* (as opposed to taught) is in [`docs/STUDY_EFFICIENCY_RESEARCH.md`](./STUDY_EFFICIENCY_RESEARCH.md) §1.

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
8. **Data transparency** — Added Dexie `quizAttempts`, schema v4 (`updatedAt` / `clientId` sync metadata), `navigator.storage.persist()` on boot, JSON backup export/import, and documented storage, privacy, and scoring caveats in the app and here.
9. **Visual system consistency** — New surfaces reuse the existing rice-paper palette, Kaiti display type for Hanzi prompts, and tone-color semantics in both light and dark themes.
10. **Phase 3A production & cloud sync foundation** — Added `vercel.json` caching/SPA rules, bookmarkable multi-book URL routing (`/b5/lesson/:num`, `/b5/quiz/:id`, etc.), `React.lazy()` + manual vendor/corpus code splitting, Service Worker offline PWA (`vite-plugin-pwa` with prompt update toast), streamlined 5-tab mobile bottom nav (`More` drawer for secondary tools), optional remote `VITE_AUDIO_BASE_URL` + Vercel Blob upload script, and optional Supabase RLS per-record cloud sync.
11. **Remaining partial roadmap items** — Pre-generated MP3/timing manifests are not committed into Git (generated locally via `npm run generate:audio` + `npm run upload:audio`), F0 tone pitch-contour feedback and Book 6+ content are deferred to Phase 3B, and per-question quiz calibration remains local.

---

## 3. Limitations & caveats

Impact levels are editorial judgments about how much an issue can affect learning. This iteration made changes for all six roadmap items; three are complete and three are partial. The entries below describe the remaining limits.

### High impact

- **TTS quality and voice availability vary by browser and OS.** Sentence playback first tries `/audio/{voice}/{audioKey}.mp3`; on iPhone/iPad it then uses real HTMLAudio media from `/api/tts` (neural MP3) and bundled `/mandarin/{codePoint}.mp3` character clips before Web Speech, because iOS runs `speechSynthesis` on a separate audio session that the hardware Ring/Silent switch mutes. Other browsers fall back to the browser’s `zh-CN` Web Speech voice. Availability, pronunciation quality, and Chinese voice support differ across Chrome, Edge, Safari, iOS, and Linux; rate is clamped to 0.6–1.5×. `/api/tts` depends on either Azure Speech credentials or the unofficial `msedge-tts` Edge endpoint; if both are unavailable, iOS still plays the bundled character clips (audible in silent mode, though less natural).
  *Mitigation:* Voice A/B selection, iOS real-media fallback chain (`/api/tts` → character clips → Web Speech), graceful fallback, and the optional `npm run generate:audio` script for consistent neural MP3s.

### Medium impact

- **Running-box timing uses word boundaries when available, otherwise an estimate.** Playback loads word-level timing manifests from `{VITE_AUDIO_BASE_URL || /audio}/timings/{voice}/{audioKey}.json`. `npm run generate:audio` supports `msedge-tts` WordBoundary timestamps (or official Azure Speech TTS) and `npm run upload:audio` uploads clips/manifests to Vercel Blob, though no pre-rendered files are shipped in Git yet. Until generated and uploaded, the box falls back to Web Speech `onboundary` offsets or a linear estimate / MP3 playback fraction.
  *Mitigation:* manifest loading, token alignment, CDN URL configuration, and fallbacks are covered by unit tests; manifests show a “Word-aligned timing” badge once uploaded.
- **Progress lives in IndexedDB locally unless you sign in to Supabase or export a backup.** Study records, settings, review logs, 造句 entries, quiz attempts, item flags, and shadowing clips are stored locally via Dexie (schema v4) with `navigator.storage.persist()` requested on boot. Optional **Supabase Cloud Sync** performs per-record LWW + append-only UUID merge across devices once `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` are configured; manual WebDAV remains available under Advanced.
  *Mitigation:* Settings offers Supabase sign-in + sync status, plain or passphrase-encrypted JSON backup (PBKDF2-SHA256 150k iterations + AES-256-GCM), and schema v1/v2 migration on import. Secrets (AI key, WebDAV password) are stripped from exports and synced settings. Shadowing audio blobs remain local-only.
- **Quiz generation uses templates and heuristic distractors, with local calibration only.** Items are generated from lesson data with seeded shuffles. Retakes rotate across 3 variants that resample items, distractors, and order, but items are still not reviewed by a teacher and difficulty/discrimination statistics are computed only from your own local attempts. Small samples make those statistics unstable (discrimination stays empty below 4 attempts), some near-synonym glosses may still be ambiguous, and there is no teacher review screen or cross-learner item bank yet.
  *Mitigation:* Quiz Studio shows per-item accuracy (p-value) and point-biserial discrimination from saved attempts, and lets you flag ambiguous items. Flags are stored in IndexedDB and included in backups but are only counted on screen. Integrity tests verify unique options and canonical answers for every variant.
- **Auto-grading matches normalized strings and Pinyin, not meaning.** Spaces and punctuation are stripped before comparison. Accepted-answer lists (traditional forms, variants, synonyms) are honored. Typed fill-blank answers also accept Pinyin, but the Pinyin check is strict: Hanzi/Pinyin mixes, malformed or partial tone numbers, mixed tone marks and numbers, and wrong supplied tones are rejected; unmarked Pinyin is accepted tone-insensitively, and Pinyin is only checked against syllables of the expected word. Alternative grammatical word orders and unlisted synonyms are still rejected. Open rewrites in Workshop are not auto-graded.
  *Mitigation:* accepted-answer and per-syllable accepted-Pinyin lists in the data model; the Pinyin parser validates the input format, syllable letters, and any supplied tones, and rejects mixed Hanzi/Latin input. Explanations show the expected form, and Workshop rewrites get a self-check rubric with similarity feedback and explicit human confirmation.
- **The quiz-to-FSRS bridge is simple and scheduler parameters are not fitted.** Per-question outcomes update linked FSRS cards: a lexeme missed anywhere in the quiz gets Again and a clean lexeme gets Good. This is a coarse mapping (it does not distinguish question difficulty or partial mastery), and FSRS scheduler parameters still use defaults rather than being fitted to your review history.
  *Mitigation:* the bridge is on by default and can be turned off in Settings; the results screen reports how many cards were updated. Manual “Add missed words to FSRS” remains for tap-weighting, and the Four Strands tracker credits quiz time.
- **The offline 造句 linter is rule-based and cannot judge everything.** It detects common L1 pitfall patterns (measure words, word order, IME homophones, redundancies, date order, etc.) but does not understand meaning, tone, register, or novel errors, and can produce false positives or misses.
  *Mitigation:* findings expose rule IDs and spans, saving is never blocked, and a clean lint result means “no known pattern issues”.
- **AI feedback depends on a third-party API and your own key.** The AI 造句 coach is disabled until an endpoint, API key, and model are entered in Settings. When used, the sentence and target word are sent from the browser to that endpoint; the app cannot guarantee the provider’s accuracy, availability, cost, or data handling, and it does not work offline.
  *Mitigation:* off by default; the key is stored only in local IndexedDB. All core study features and the offline linter work with the coach left blank.
- **Recordings need microphone permission; ASR hints are optional and rough.** Shadowing uses MediaRecorder and `getUserMedia`, which need a secure context and microphone permission. Clips are saved in IndexedDB and survive reloads unless saving is off or you delete them, but they exist only in this browser profile, count against browser storage quota, and are not included in JSON backups or WebDAV sync. Optional pronunciation hints use the browser Speech Recognition API when supported (mainly Chromium-based browsers); some implementations send audio to a remote speech service, and the LCS similarity score ignores tones and is a rough hint, not a validated pronunciation assessment.
  *Mitigation:* save-clips toggle and “Delete all saved recordings” control local persistence (Settings also refreshes an open Reader). The Check pron. button appears only when Speech Recognition exists, reports the recognized text and missing characters, attaches feedback only to a clip recorded in this session, and labels itself as an ungraded ASR hint.
- **WebDAV sync is manual, CORS-dependent, and not tested against a live provider.** Settings can upload or download one backup file over WebDAV, but upload overwrites the remote file, download replaces local data, and there is no automatic conflict merge or background sync. Browser requests need a CORS-enabled WebDAV endpoint and a URL pointing at an existing/writable file. WebDAV credentials are stored unencrypted in this browser’s IndexedDB, and the flow has only been checked with mocked fetch tests, not against a real WebDAV server.
  *Mitigation:* credentials are excluded from backup exports and never restored from imported files; URL validation, HTTP error messages, and optional encrypted payloads are implemented. Verify the flow with your own server before trusting it.
- **Browser and device support varies.** The app relies on Web Speech (including boundary events), MediaRecorder, IndexedDB, Speech Recognition (optional), and modern CSS (`color-mix()`). Safari/iOS may require a direct user gesture, expose different voices, omit boundary events, or lack Speech Recognition.
  *Mitigation:* capability detection for recording, speech recognition, and timing manifests, with timed/estimated fallbacks and reduced-motion support.

### Low impact

- **Coverage is Book 5 plus a prerequisite bridge.** The corpus covers Zhongwen Book 5 (12 lessons, 4 unit reviews, final review) and a 597-entry Books 1–4 prerequisite catalog. Glosses/explanations are English-medium; example sentences and grammar notes are authored study summaries aligned to lesson themes, not page scans or official textbook reproductions. Nine rare glyphs lack stroke data in `hanzi-writer-data` and cannot animate.
- **Quizzes are formative retrieval practice, not standardized exams.** Scores are not normed or comparable across different quizzes/learners, and repeated attempts benefit from item familiarity. A high score is evidence of recall on these items, not a substitute for teacher assessment or formal proficiency testing.

---

## 4. Roadmap status

1. **Word-boundary karaoke timing — partial.** Runtime support is implemented and tested: the Reader loads `/audio/timings/{voice}/{audioKey}.json`, aligns words to tokens, and shows a “Word-aligned timing” badge. `generate-audio.mjs` is written to request Edge TTS WordBoundary timestamps, but `msedge-tts` is not installed here, the generator was not run against the live service, and no manifest files are committed. Playback still uses estimated timing until those files exist.
2. **Item review, calibration & variant pools — partial.** Retakes rotate across 3 seeded variants (items, distractors, order). Quiz Studio shows per-item accuracy and point-biserial discrimination from your local attempts, and missed items can be flagged. There is no teacher review screen, flag-management workflow, or cross-learner calibration yet.
3. **Smarter response grading — implemented.** Typed fill-blank answers accept Pinyin with or without tone marks/numbers and honor accepted-answer/synonym lists on all question kinds. The Pinyin parser rejects mixed Hanzi/Latin input, malformed or partial tone numbers, and wrong supplied tones. Workshop rewrites show similarity feedback plus a self-check rubric that requires explicit human confirmation.
4. **Two-way FSRS bridge — implemented.** Quiz outcomes update linked FSRS cards (missed lexeme → Again, all-correct lexeme → Good) with an opt-out toggle in Settings; the results screen reports how many cards were updated. The mapping is coarse and scheduler parameters are still defaults.
5. **Pronunciation feedback & saved recordings — implemented.** Shadowing clips persist in IndexedDB (Dexie v3) with a save toggle and delete-all control that refreshes an open Reader. A Check pron. button uses browser Speech Recognition when supported and reports a rough similarity hint with missing characters; it is not available in every browser and may use a remote speech service.
6. **Portable backup, offline PWA & cloud sync — implemented (setup optional).** Prompt-to-update Service Worker PWA (`vite-plugin-pwa`), `navigator.storage.persist()`, PBKDF2-SHA256 + AES-256-GCM encrypted backups, schema v1/v2 migration, secret stripping, and Supabase multi-device per-record sync (LWW + UUID append-only merge with RLS) are implemented. Requires adding Supabase env vars on Vercel to activate cloud login (setup guide in `docs/VERCEL_SUPABASE_SETUP.md`).

### Phase 3B implemented upgrades

Research motivations, comparative analysis vs `Mandarin-WEB-V2`, and baseline gaps are documented in [`docs/STUDY_EFFICIENCY_RESEARCH.md`](./STUDY_EFFICIENCY_RESEARCH.md). Shipped Phase 3B upgrades:

7. **Dual-Coding FSRS visuals — implemented.** 174 curated entries in `src/data/wordVisuals.ts` pair concrete/action items with decontextualized Unicode glyph + scene cards (`WordVisualCard.tsx`) while keeping abstract/function words (`因为`, `所以`, `虽然`, `各种各样`, `极了`) as minimal grammar frames with no forced imagery. Recognition fronts hide the visual cue until the answer back; Production, Listening, Cloze, and Stroke Recall fronts show the cue with Hanzi stripped (`hideWordText`). Toggleable in Settings (`reviewShowVisuals`).
8. **Hybrid stroke recall — implemented.** `StrokeQuizCanvas.tsx` + `strokeGrading.ts` lift the `isSingleChar` limit to sequential multi-character offline `HanziWriter` practice with Hint/Outline/Strict controls. FSRS Review keeps fast recognition as the default while adding (a) a collapsed 1-tap guided **Practice Strokes** scratchpad on Standard answer backs, and (b) an opt-in **Stroke Recall 书写** session mode with mistake-calibrated FSRS rating suggestions (1–4) that the learner confirms. Configurable in Settings (`reviewStrokeDefault`).
9. **8-kind multi-modal Quiz Engine — implemented.** Expanded `QuizQuestionKind` in `src/lib/quizEngine.ts` with `matching`, strict Hanzi-only `pinyin-to-hanzi` (type or stroke canvas), multi-char `stroke`, and linter-evaluated `zaoju` alongside `mcq`, `true-false`, `scramble`, and `fill-blank`. All 12 lesson quizzes now include 22 questions across Listening, Reading & Radicals (偏旁部首 MCQs & matching), and Writing (strict dictation, stroke writing, scramble, 造句); all 5 review quizzes include interactive collocation matching, radicals, stroke writing, scrambles, and 造句; POS/look-alike smart distractors replace pure global sampling, and `zaojuLinter.ts` fixes short-noun compound false positives (`书包`).
10. **HSK-pattern Mock Exams — implemented.** Added 5 timed mock exams (`hsk-unit-1`..`4` at 24 questions / 25 min and `hsk-book5-full` at 36 questions / 45 min) with 3 variants each, HSK 300-point section scaling (Listening /100, Reading /100, Writing /100; ≥180 pass), `2×` audio replay cap in Exam Mode, deferred feedback until Submit, and automatic FSRS bridge pause in Exam Mode so mock attempts do not alter spaced-repetition intervals. These remain formative Book 5 practice mocks, not normed CTI/Hanban exams.

Still deferred beyond Phase 3B: committed neural MP3/word-boundary manifests, F0 pitch-contour feedback, Hanzi compound network graph, printable TianZiGe worksheet export, and fitted FSRS parameters.

---

## 5. Verification

- `npm test` — karaoke token-mapping and timing-manifest tests, strict Pinyin grading/calibration tests, matching/strict dictation/stroke/造句/HSK scoring tests, stroke grading & dual-coding visual tests, `zaojuLinter` tests, quiz-bank integrity tests across all 22 quizzes (including 5 HSK mocks) and their 3 variants, pronunciation hint tests, backup encryption, secret stripping, and schema-migration tests, mocked WebDAV upload/download tests, and FSRS bridge mapping tests.
- `npm run verify` — corpus integrity, Pinyin/tone mappings, review banks, and local stroke data.
- `npm run build` — TypeScript project build and production Vite bundle.

---

## Companion UX/UI Learning Audit

The latest baseline UX/UI review is recorded in [`docs/UX_UI_AUDIT.md`](./UX_UI_AUDIT.md). It was performed read-only against commit `b551b59552024c3772a206eea26ad032a914bfa2` (`b551b59`) against the installed `unslop-anything`, `emil-design-eng`, `mobile-native`, `impeccable`, and `ui-ux-pro-max` criteria and the three reference UX directions (Warm Editorial Learning Hub, Calm Cultural Restraint, Focused Grammar & Active Study Chrome).

- **Deterministic scan:** 78 raw findings across `src/` = 14 noticeable + 64 minor; triage yields 76 actionable (14 noticeable + 62 minor) and 2 benign false positives (`src/data/lesson11.ts:204` textbook dialogue greeting; `src/pages/QuizPage.tsx:1` icon-library import header).
- **Highest-leverage gaps:** 12 placeholder-only inputs; two clickable `<div>` overlay/panel elements; mobile More drawer and Settings modal lack dialog semantics, Escape close, focus trap, and focus restore; navigation uses route-changing `<button>`s instead of links.
- **Mobile-native and motion:** `index.html` lacks `interactive-widget=resizes-content` and a `color-scheme` meta; `theme-color` is static media-query meta rather than synced to the in-app theme; progress bars animate `width` instead of `transform: scaleX`; reduced-motion does not cover looping `animate-pulse`; no shared `--ease-out` press token exists.
- **Reference-direction gaps:** the rice-paper/seal/jade/Kaiti identity should be preserved, but baseline has no seigaiha framing, collapsible Unit 1–4 learning path, “Words for Today” list, Focus Mode hiding mobile nav, or ruby-aligned amber grammar highlights with example audio buttons and a bottom Next CTA.
- **Verification boundary:** static scan, typecheck/build, unit tests, and corpus verification cannot replace real iOS/Android hardware checks for sticky hover, notched safe-area insets, virtual keyboard resizing, stroke-canvas touch responsiveness, and screen-reader focus traversal.

This append-only companion does not change any existing research, limitation, or verification statement above; the full findings table, code review summary, roadmap, and real-device checklist are in [`docs/UX_UI_AUDIT.md`](./UX_UI_AUDIT.md).
