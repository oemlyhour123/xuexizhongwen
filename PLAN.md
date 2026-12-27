# Multi-Book Study Experience Plan (`zhongwen5-studio`)

> **Goal:** Deliver a polished, responsive **Reader, Write, Listen, and Quiz** experience for **every book and lesson** (`Books 1–5`, 60 lessons total) styled in the **书房 · Warm Editorial Ink & Paper** aesthetic, while preserving 100% of existing Book 5 features, FSRS/cloud-sync data compatibility, and all 112 passing tests.
> **Scope:** Planning blueprint only. No deployment steps included.

---

## 1. Audited Baseline & Data Gaps

### 1.1 Current Inventory (Verified from Source)
| Asset / Capability | Book 5 (`b5`, L1–L12) | Books 1–4 (`b1`–`b4`, 48 lessons) | Source of Truth in Repo |
|---|---|---|---|
| **Lessons (`LessonData`)** | 12 complete lessons (266 sentences, 5,591 tokens) | **0 `LessonData` objects** (only title + 1 `keySentence` in `BOOK1_TO_4_LESSONS`) | [curriculum.ts](src/data/curriculum.ts), [zhongwenBridge.ts](src/data/zhongwenBridge.ts) |
| **Characters (`生字`)** | 237 entries (226 unique) with radical, components, etymology, compounds | 597 entries (590 unique, 8–15/lesson) in `PREREQS_BOOKS_1_TO_4` — **missing radical, components, etymology, glossed compounds** | [prereqsBooks1to4.ts](src/data/prereqsBooks1to4.ts) |
| **Stroke JSON (`hanzi-writer-data`)** | 100% local in `public/hanzi-data/` | **100% local (590/590)** already in `public/hanzi-data/` | [copy-hanzi-data.mjs](scripts/copy-hanzi-data.mjs) |
| **Vocabulary (`VocabWord`)** | 195 entries with pinyin, tones, gloss, POS, example sentence | **0 `VocabWord` entries** (`BOOK1_TO_4_GLOSSARY` has 243 `{word, book, lesson}` without pinyin/tones/gloss/examples) | [zhongwenBridge.ts](src/data/zhongwenBridge.ts) |
| **Poetry Recitation** | 4 poems + paraphrases (B5 L7 only, hardcoded `lesson-7`) | **Missing** B3 L7 (`古诗二首`) & B4 L7 (`古诗二首`) | [poetryParaphrases.ts](src/data/poetryParaphrases.ts) |
| **Illustrations** | 27 WebP plates (`public/illustrations/`) | **0 plates** (`extract-illustrations.py` targets Book 5 PDF only) | [lessonIllustrations.ts](src/data/lessonIllustrations.ts) |
| **Audio & Karaoke Timings** | `audioKey` on 266 sentences; **0 MP3/timing files committed** (relies on `VITE_AUDIO_BASE_URL` or Web Speech fallback) | **0 `audioKey`s, 0 MP3s, 0 timing manifests** (`generate-audio.mjs` scans Book 5 only) | [audio.ts](src/lib/audio.ts), [generate-audio.mjs](scripts/generate-audio.mjs) |
| **Quizzes & Assessments** | 22 quizzes (12 lesson, 5 review, 5 HSK) × 3 variants | 68 quizzes (48 lesson, 16 unit, 4 mastery) × 3 variants — **lacks passage comprehension** (no B1–B4 texts yet) | [quizBank.ts](src/data/quizBank.ts), [books1to4QuizBank.ts](src/data/books1to4QuizBank.ts) |
| **Grammar / 造句 / Unit Reviews** | 24 grammar points, zaoju prompts, 5 interactive `UnitReviewData`, 24 polyphones | **0 `GrammarPoint`s, 0 `ZaojuPrompt`s, 0 interactive `UnitReviewData`** (partial specs inside `books1to4QuizBank.ts`) | [book5Reviews.ts](src/data/book5Reviews.ts), [WorkshopPage.tsx](src/pages/WorkshopPage.tsx) |
| **Dual-Coding Visuals** | 112 concrete/action cues | Partial overlap only; missing B1–B4 beginner nouns (numbers, body, nature, family) | [wordVisuals.ts](src/data/wordVisuals.ts) |

### 1.2 Architecture & UX Gaps
1. **Book-locked routing & shell:** `src/lib/router.ts` parses `/:bookId/...`, but `src/App.tsx` keeps `bookId` pinned to `'b5'`; `StudioSidebar.tsx`, `MobileTabBar.tsx`, and `MoreSheet.tsx` hardcode `bookId: 'b5'`; `Dashboard.tsx` sends Books 1–4 clicks to Quiz instead of opening that book's lessons; `LessonPicker.tsx` only lists `BOOK5_UNITS`.
2. **No unified Listen mode:** Listening features are split across `ReaderPage.tsx` (`AudioController.tsx`) and `WorkshopPage.tsx` (`SpeakingWorkshop.tsx`). There is no dedicated lesson Listen workspace (blind/scaffolded listening, speed/loop playlist, shadowing + dictation) and no unified `Read · Write · Listen · Quiz` lesson-mode switcher.
3. **FSRS enrollment locked to Book 5:** `enrollLessonIntoFsrs()` and `enrollUnitIntoFsrs()` in `src/lib/db.ts` only search `ALL_LESSONS` / `BOOK5_UNITS`; Books 1–4 lessons cannot enroll their characters/vocab into FSRS or track per-book resume state (`LastStudyLocation` lacks `bookId`).
4. **Guided Write gap for pictograms & B1–B4:** `buildComponentPuzzle()` in `src/lib/hanziGuidedPractice.ts` returns `null` when `components.length < 2` (true for all B1–B4 chars today and for single-component pictograms like `一、人、山、水、日、月`).
5. **Minor Book 5 corpus debt:** `docs/ZHONGWEN_Z1_TO_Z5_AUDIT.md` flags 167 `book1-4`-tagged tokens containing characters outside Books 1–4 (47 Book 5 `生字` + 63 extension chars); `index.html` and sidebar branding hardcode `中文第五册`.
6. **Available reference textbooks for gap closure:** `zw1.pdf`, `zw2.pdf`, `student-book-3.pdf`, `zw4.pdf`, and `179403097-Zhongwen-Tomo-5.pdf` exist locally in `D:\01_PERSONNEL\07_CHINESE\05_REFERENCE LIBRARY\`.

---

## 2. Preservation Invariants (Non-Negotiable)

- **All 112 tests (`npm test`) and corpus checks (`npm run verify`) stay green** without weakening assertions.
- **Canonical ID backward compatibility:**
  - Book 5 lesson IDs stay `'lesson-1'`..`'lesson-12'`; Books 1–4 lesson IDs use `'b1-lesson-1'`..`'b4-lesson-12'` (matching existing `books1to4QuizBank.ts` quiz IDs 1-to-1).
  - Existing FSRS `lexemeId`s (`c-{char}` for Book 5 `生字`, `p-{char}` for Books 1–4 prereqs, `w-*` for Book 5 vocab) remain unchanged so IndexedDB (`zhongwen5-studio-db`) and Supabase (`study_records`, `zaoju_entries`, `quiz_attempts`, `review_logs`) never orphan records. New Books 1–4 vocab IDs use `b{1-4}-w-{slug}`.
- **Existing features preserved verbatim:** dual-track FSRS (2:1 unified queue), 5 Pinyin modes, Simplified/Traditional conversion, karaoke running box, poetry recitation frosted-blur, `HanziWriter` Trace/Ghost/Recall + Guided Build-Trace-Recall + Apple Pencil calibration, 90 quizzes × 3 variants, timed Exam Mode policy (zero audio/hint leaks), `WorkshopPage` (Grammar/造句/Speaking/Unit Reviews), `DiagnosticPage` (Placement/Flash-Check/Catalog), encrypted backup + WebDAV + Supabase LWW sync + non-destructive account-switch guard, PWA offline cache, and `shell-desktop` / `kb-open` / `immersive` / dock-clearance CSS contracts.

---

## 3. Target Schemas & Route Contract

### 3.1 Data Schemas (`src/types/curriculum.ts`)
```ts
export type BookNumber = 1 | 2 | 3 | 4 | 5;
export type BookId = 'b1' | 'b2' | 'b3' | 'b4' | 'b5';

export type LessonGenre = 'primer' | 'prose' | 'dialogue' | 'fable' | 'poetry' | 'biography';

export interface LessonData {
  id: string;                 // 'lesson-1'..'lesson-12' (b5) | 'b1-lesson-1'..'b4-lesson-12' (b1-b4)
  bookNumber?: BookNumber;    // defaults to 5 when omitted for legacy b5 callers
  bookId?: BookId;            // defaults to 'b5'
  genre?: LessonGenre;        // e.g. 'primer' for B1 L1-L6 识字
  number: number;             // 1..12
  title: string;
  titlePinyin: string;
  titleEn: string;
  unit: 1 | 2 | 3 | 4;
  mainText: Sentence[];       // required for all 60 lessons (chants/phrases for B1 L1-L6)
  dialogue: Sentence[];       // may be [] for books/lessons without a separate dialogue register
  readingTitle: string;       // '' when no separate 阅读 exists (B1 L1-L6)
  readingTitleEn: string;
  readingText: Sentence[];    // may be []
  adultDialogueTitle: string; // '' when absent
  adultDialogue: Sentence[];  // may be []
  hanzi: HanziItem[];         // required; single-element pictograms set components: [{ part, role: 'structural', hint }]
  readingHanzi: HanziItem[];
  vocab: VocabWord[];         // required for all 60 lessons (id: `b{book}-w-{slug}` for B1-B4)
  readingVocab: VocabWord[];
  keySentences: Sentence[];   // ≥1 sentence for every lesson (primer chants for B1 L1-L6)
  grammar: GrammarPoint[];    // optional/empty for B1 L1-L6; populated for B1 L7-B5 L12
  zaojuPrompts: ZaojuPrompt[];
  discussionQuestions: DiscussionQuestion[];
  listeningDrills?: LessonListeningDrill[]; // optional targeted tone/comprehension items for Listen mode
}

export interface LessonListeningDrill {
  id: string;
  kind: 'gist' | 'detail' | 'tone-pair' | 'dictation';
  audioText: string;
  audioKey?: string;
  prompt: string;
  options?: string[];
  answer: string;
  pinyin: string;
  explanation: string;
  lexemeId?: string;
}

export interface BookUnitMeta {
  id: string;                 // 'unit-1'..'unit-4' (b5) | 'b1-unit-1'..'b4-unit-4'
  bookNumber: BookNumber;
  number: 1 | 2 | 3 | 4;
  title: string;
  titleZh: string;
  subtitle: string;
  reviewQuizId: string;       // 'review-1' (b5) | 'b1-review-1' (b1-b4)
  workshopReviewId?: UnitReviewData['id'];
  lessons: LessonData[];
}
```

### 3.2 Persistence & Route Additions
- **`src/lib/db.ts` (`LastStudyLocation`):** Add optional `bookId?: BookId` and `'listen'` to `tab: 'reader' | 'hanzi' | 'listen' | 'workshop' | 'quiz' | 'review'`. No Dexie version bump needed (`settings` stores JSON in key `'app'`).
- **`src/lib/router.ts` (`AppTab` & Paths):**
  - Add `'listen'` to `AppTab` (`dashboard | reader | hanzi | listen | quiz | review | workshop | diagnostic`).
  - Canonical paths for every book `b1`..`b5`:
    - `/{book}` (Dashboard scoped to book; `/` aliases `b5` or last active book)
    - `/{book}/lesson/{1..12}` → **Reader**
    - `/{book}/hanzi[/{char}]?lesson={1..12}` → **Write (Hanzi Lab)**
    - `/{book}/listen/{1..12}` → **Listen**
    - `/{book}/quiz[/{quizId}]` → **Quiz** (auto-sets `quizBook` from `{book}`)
    - `/{book}/workshop/{grammar|zaoju|speaking|reviews}?lesson={1..12}` → **Workshop**
    - `/review`, `/diagnostic[?lesson=N&book=bN]` → cross-book tools.
  - Validate `bookId` against `b1`–`b5` and clamp lesson numbers `1..12` for all 5 books.

---

## 4. Step-by-Step Implementation Plan

### Phase 0 — Multi-Book Registry, Schema & Routing Foundation
**Files to edit / create:**
- Edit `src/types/curriculum.ts` (add `BookNumber`, `BookId`, `LessonGenre`, `LessonListeningDrill`, `BookUnitMeta`, optional fields on `LessonData`).
- Edit `src/data/bookCatalog.ts` (add `bookId: BookId`, `unitTitles`, `capabilities: { reader, write, listen, quiz, workshop }`, `getBookNumberFromId()`).
- Create `src/data/bookRegistry.ts` (unified lookup across Books 1–5: `getBookUnits(book)`, `getBookLessons(book)`, `getLessonByIdGlobal(lessonId)`, `getLessonByBookAndNumber(book, n)`, `getAllBooksLessons()`, `getLessonQuizId(book, n)`).
- Edit `src/data/curriculum.ts` (keep `ALL_LESSONS`, `BOOK5_UNITS`, `ALL_HANZI`, `ALL_VOCAB` untouched for Book 5 compatibility; register Books 1–4 `VocabWord`s and enriched `HanziItem`s into `LEXEME_MAP` without overwriting Book 5 `c-*` precedence or breaking `p-*` resolution).
- Edit `src/lib/router.ts` (add `'listen'` tab, `b1`–`b5` lesson clamping, `lessonId` ↔ `{bookId, number}` helpers).
- Edit `src/lib/db.ts` (extend `LastStudyLocation`, update `enrollLessonIntoFsrs(lessonId)` and `enrollUnitIntoFsrs(unitNumber, bookNumber = 5)` to work for all 5 books).
- Edit `src/data/tokenHelpers.ts` (add optional book-aware token helper defaults).

**Acceptance Criteria:**
- `parseAppRoute` and `buildAppPath` round-trip `/b1/lesson/3`, `/b2/hanzi/学?lesson=1`, `/b3/listen/7`, `/b4/quiz/b4-lesson-5`, and all legacy `/b5/...` & bare routes.
- `enrollLessonIntoFsrs('b1-lesson-7')` enrolls Book 1 Lesson 7 `p-{char}` and `b1-w-*` lexemes without duplicating or breaking existing `studyRecords`.
- All 112 existing tests pass unchanged.

---

### Phase 1 — Books 1–4 Content Pipeline & Data Gap Closure
**Files to create / edit:**
- Create `src/data/books/b1/` (`lesson01.ts`..`lesson12.ts`, `index.ts`), `src/data/books/b2/`, `src/data/books/b3/`, `src/data/books/b4/` (lazy-loadable per book via dynamic import or Vite `codeSplitting` chunks so initial bundle stays small).
- Create `src/data/books1to4HanziMeta.ts` (structured `radical`, `radicalName`, `components[]`, `etymologyNote`, and glossed `HanziCompound[]` with `pinyin` & `tones` for all 590 unique Books 1–4 `生字`, derived from `prereqsBooks1to4.ts` + `BOOK1_TO_4_GLOSSARY` + `EXTRA_BOOK1_TO_4_COMPOUNDS`).
- Edit `src/data/poetryParaphrases.ts` (generalize from `LESSON7_POEMS` to `POEMS_BY_LESSON_ID`, adding Book 3 L7 `古诗二首` and Book 4 L7 `古诗二首` while keeping `LESSON7_POEMS` exported as an alias).
- Edit `scripts/extract-illustrations.py` & `src/data/lessonIllustrations.ts` (extract WebP plates from `zw1.pdf`, `zw2.pdf`, `student-book-3.pdf`, `zw4.pdf` into `public/illustrations/b{1-4}-lesson-{n}-{register}.webp`; keep Book 5 filenames untouched; fall back to clean typographic chapter plates when a primer lesson has no plate).
- Edit `src/data/wordVisuals.ts` (add concrete/action cues for high-frequency Books 1–4 nouns/verbs to enrich Review and Listening Picture-Match).
- Edit `vite.config.ts` (add chunk groups `data-b1`..`data-b4` and expand Workbox `illustrations-cache-v1` `maxEntries` from `80` to `200`).
- Edit `scripts/verify-corpus.mjs` (verify all 60 lessons across Books 1–5: valid marked Pinyin, no mojibake, `tones.length === hanziCount`, `splitMarkedSyllables` match, unique vocab IDs, 100% local `public/hanzi-data/u*.json` coverage, and Book 1–4 + Book 5 polyphone locks).

**Content Authoring Strategy (from verified local PDFs):**
1. **Book 1 (L1–L6 `识字` primers):** Set `genre: 'primer'`; encode character chant lines & phrase groups in `mainText`, `keySentences`, and `vocab`; leave `dialogue`/`readingText`/`adultDialogue` empty (UI hides absent registers cleanly).
2. **Book 1 (L7–L12) & Books 2–4 (L1–L12):** Encode tokenized `mainText`, `readingText`, `keySentences`, `hanzi` (100% aligned with `PREREQS_BOOKS_1_TO_4` per book/lesson), `vocab` (aligned with `BOOK1_TO_4_GLOSSARY`), `grammar` (1–2 core patterns per lesson), `zaojuPrompts` (3–4 per lesson), and `listeningDrills` (3–4 per lesson). Assign deterministic `audioKey`s (`b{1-4}-l{n}-m{i}`, `b{1-4}-l{n}-r{i}`, `b{1-4}-l{n}-k{i}`).
3. **Token `source` semantics for Books 1–4:** Use `'book5-new'` → introduce `'book-new'` / `'book-reading'` / `'prior-book'` (or keep `'book1-4'` as prior-learned and `'book5-new'`/`'book-new'` normalized by helper `isCurrentLessonToken(token)`) so Textbook Pinyin and Adaptive Pinyin work identically in Books 1–4 without breaking Book 5 tests.

**Acceptance Criteria:**
- `npm run verify` validates all 60 lessons (Books 1–5), all 590 B1–B4 + 226 B5 unique `生字`, zero Pinyin/tone mismatches, and zero missing stroke JSON files.
- Initial JS bundle does not regress significantly (Books 1–4 lesson modules code-split cleanly).

---

### Phase 2 — Warm Editorial Ink & Paper Styling + Universal Book/Lesson Navigation
**Files to edit / create:**
- Edit `index.html` (update `<title>` to `中文 Studio · Zhongwen Books 1–5`).
- Edit `src/index.css`:
  - Preserve all 3-layer warm editorial paper/ink tokens (`#FAF7F2` / `#FFFEFA` / `#172433` light; `#111820` / `#18222C` / `#F6F1E8` dark; indigo/cinnabar/jade/book accents).
  - Add subtle paper-grain/rule editorial utility classes (`editorial-rule`, `book-spine-accent`, `lesson-mode-strip`) honoring `prefers-reduced-motion` and WCAG AA ≥4.5:1 contrast in both Paper (light) and Ink (dark) themes.
  - Ensure active book accent (`--active-book-accent`, `--active-book-soft`, `--active-book-text`) sets cleanly on `:root` via `data-book="1..5"` so bookplates, spines, and subtle chapter rules reflect the open volume without clashing with indigo primary interaction controls.
- Create `src/components/study/LessonModeBar.tsx`:
  - Compact, responsive 4-mode lesson bar (`Read 课文` · `Write 生字` · `Listen 听力` · `Quiz 测验`) anchored below the book/lesson header so a learner in *any* book & lesson jumps across all four core modes in one tap while keeping the exact same `(bookId, lessonId)` context.
  - Responsive: horizontal segmented bar on `sm+`, compact 4-column equal-width pill strip with ≥44px touch targets on `<sm`.
- Edit `src/components/LessonPicker.tsx`:
  - Accept `bookNumber: BookNumber` and `onSelectBook?: (book: BookNumber) => void`.
  - Render compact Book selector (`第一册`–`第五册`) + Units 1–4 tabs + 3 lesson chapters per unit on desktop (`md+`) and Book + Prev/Lesson `<select>`/Next bar on mobile (`<md`).
- Edit `src/components/shell/navConfig.ts`, `StudioSidebar.tsx`, `MobileHeader.tsx`, `MobileTabBar.tsx`, `MoreSheet.tsx`, `Layout.tsx`:
  - Pass current `bookId` through nav links instead of hardcoding `'b5'`.
  - Add `Listen` (`听力`, `Headphones` icon) to `STUDIO_NAV_ITEMS` (primary group) and mobile navigation (`Today · Read · Write · Listen · More`, keeping `Review` with due badge in `More` OR `Today · Review · Read · Write · More` with `Listen` inside `LessonModeBar` + `More` — **recommended:** keep `Today · Review · Read · Write · More` on the 5-slot mobile tab bar so daily FSRS Review stays 1 tap away, put `Listen` as top item in `More` AND always 1 tap away in `LessonModeBar` on every lesson page, and put `Listen` directly in `StudioSidebar` on desktop).
  - Show active volume label (`第一册`..`第五册`) in sidebar brand lockup and mobile header subtitle.
- Edit `src/pages/Dashboard.tsx` & `src/App.tsx`:
  - Wire `bookId` state across all tabs and persist active book in `lastStudyLocation`.
  - Make `BookSeriesShelf` on Dashboard switch the active book workspace (showing that book's 4 units, 12 lessons with `Read | Write | Listen | Quiz | Enroll` actions, and honest mastery/readiness metrics) rather than hardcoding Book 5.

**Acceptance Criteria:**
- Switching between Books 1–5 updates URL (`/b{1-5}/...`), sidebar volume label, `LessonPicker`, `Dashboard` curriculum table, and subtle book-spine color tokens without losing state.
- At 375px (iPhone SE), 390px (iPhone), 768px (iPad portrait), 1024px (iPad landscape), and 1440px (desktop): zero horizontal overflow, ≥44px touch targets, proper `shell-desktop` and dock/keyboard clearance.

---

### Phase 3 — Universal Responsive Reader (Books 1–5)
**Files to edit:**
- Edit `src/pages/ReaderPage.tsx`:
  - Resolve lesson via `getLessonByIdGlobal(lessonId)` and pass `bookNumber` to `LessonPicker` and `LessonModeBar`.
  - Dynamically hide empty registers in `ReaderToolbar` (e.g., Book 1 L1–L6 primers show `课文` only; Books 1–4 prose lessons show `课文` + `阅读`; Book 5 shows all 4 registers). Auto-reset `register` to `'main'` when switching to a lesson lacking the current register.
  - Add **Primer Reading Layout** for `genre === 'primer'` (Book 1 L1–L6 `识字`): spacious large-type character/phrase cards on warm paper with ruby Pinyin, tone colors, audio tap, and stroke-preview jump to Write.
  - Generalize `PoetryRecitationView` activation from hardcoded `lessonId === 'lesson-7'` to `Boolean(getPoemsForLesson(lesson.id).length)` so Book 3 L7, Book 4 L7, and Book 5 L7 all get full classical poetry recitation + frosted blur memorization.
  - Generalize Textbook/Adaptive Pinyin visibility & `WordInspector` provenance so Books 1–4 tokens highlight *current-lesson `生字`* in cinnabar, *earlier books/lessons* as prior knowledge, and link directly to `onOpenInHanziLab(char, lesson.id)` and `onOpenListen(lesson.id)`.
- Edit `src/components/study/ReaderToolbar.tsx` (accept `availableRegisters: RegisterTab[]`).
- Edit `src/components/PoetryRecitationView.tsx` (consume `POEMS_BY_LESSON_ID[lesson.id]`).
- Edit `src/components/study/WordInspector.tsx` (display book-accurate provenance badge for Books 1–4 & Book 5, plus direct Write button for any `生字` in the lesson).

**Acceptance Criteria:**
- Every lesson across Books 1–5 (60/60) opens in Reader with warm editorial paper sheet (`max-w-[680px]` prose measure, Songti/Noto Serif SC, balanced `2.25` annotated line height), Book/Study layout switch, Simplified/Traditional toggle, Aa typography popover, word tap inspector, karaoke running box, and `AudioController` floating pill.
- Book 1 L1–L6 primers and Book 3/4/5 L7 poetry lessons render specialized layouts cleanly; standard prose lessons render illustrations + paragraphs.

---

### Phase 4 — Universal Responsive Write Experience (Books 1–5)
**Files to edit:**
- Edit `src/pages/HanziLabPage.tsx`:
  - Resolve lesson via `getLessonByIdGlobal(lessonId)` across Books 1–5; include `LessonPicker` (book-aware) and `LessonModeBar`.
  - Support `p-{char}` as well as `c-{char}` lexeme IDs for writing FSRS mastery tiles, stroke grading (`recordStrokePracticeResult`), and per-lesson mastery progress.
  - Make Contrast mode (`比一比` / `多音字`) book-aware: show Book 1–4 curated look-alikes/synthesis sets (extracted into shared data from `books1to4QuizBank.ts`) alongside Book 5 sets, with a book filter.
- Edit `src/components/study/CharacterRail.tsx` (display `Book {N} · 第{lesson}课` and resolve canonical lexeme ID via `resolveCharacterLexemeId` / `getHanziLexemeId`).
- Edit `src/lib/hanziGuidedPractice.ts` & `src/components/GuidedHanziSession.tsx`:
  - When a character is a single-component pictogram (`components.length < 2`, e.g. `一`, `山`, `水`), gracefully skip `GuidedBuildStep` and run `Trace → Recall` with an etymology/radical flash header instead of failing or hiding the character.
- Edit `src/lib/hanziWordSentences.ts`:
  - Extend `CURATED_PRONUNCIATION_MAP` and `getWordExampleSentence()` across `getAllBooksLessons()` so every Book 1–4 character and glossary compound resolves a real textbook example sentence in the Write preview pane.

**Acceptance Criteria:**
- Every lesson across Books 1–5 (60/60) loads all lesson `生字` in `HanziLabPage` with 100% offline `public/hanzi-data/` stroke rendering, directional `StrokeGuideOverlay`, Trace/Ghost/Recall stages, Guided session, Apple Pencil / hand-preference calibration, and independent writing FSRS persistence.
- Both desktop split-pane (character rail + 米字格 canvas + preview/details) and mobile tabbed (`Write | Details | Preview`) layouts work with zero page-scroll hijacking (`touch-action: none` on `.hanzi-canvas`).

---

### Phase 5 — Dedicated & Integrated Responsive Listen Experience (Books 1–5)
**Files to create / edit:**
- Create `src/pages/ListenPage.tsx`:
  - Warm editorial listening studio for any `(bookId, lessonId)` with `LessonPicker` + `LessonModeBar` and 3 focused sub-modes (`SegmentedControl`):
    1. **Play & Follow (精听 / 泛听):** Playlist of all lesson registers (`课文`, `对话`, `阅读`, `重点句`) with **Scaffold Level** toggle (`Blind 盲听` → `Hanzi Only` → `Hanzi + Pinyin` → `Bilingual`), synchronized karaoke running box, tap-any-sentence seek, A–B sentence loop, playback speed (`0.75× · 1.0× · 1.15×`), and Female/Male voice toggle. Uses `AudioController` floating glass pill + `playMandarinAudio`.
    2. **Shadow & Speak (跟读):** Sentence-by-sentence listen → record → waveform playback → Web Speech ASR pronunciation match score (`scorePronunciation` + `readerMediaSession` scope guard), saving clips to Dexie `shadowingClips` keyed by canonical `lessonId`.
    3. **Listen & Check (听力训练):** Interactive auto-graded listening drills (`LessonListeningDrill[]` + generated tone-pair / word-recognition / sentence-dictation items drawn from the lesson's vocab & sentences), with audio replay counter, instant tone feedback, and one-tap "Add missed to Review" (`enrollLexemeIfMissing`). Logs `'input'` / `'fluency'` strands to `reviewLogs`.
- Edit `scripts/generate-audio.mjs`:
  - Iterate `getAllBooksLessons()` (all 5 books) with `--book 1..5` filter so neural MP3s + karaoke timing manifests can be generated for Books 1–4 as well as Book 5.
- Edit `src/lib/audio.ts`:
  - Keep graceful automatic fallback (CDN/local MP3 + timing manifest → Web Speech API `zh-CN` voice → clear actionable notice if no Mandarin voice exists) and remove Book 5-only `l1-m1` probe assumption by probing the active clip or manifest safely.
- Edit `src/App.tsx` (lazy-load `ListenPage`, wire `activeTab === 'listen'`, pass `lessonId`, `settings`, `records`, callbacks).

**Acceptance Criteria:**
- Every lesson across Books 1–5 (60/60) has working **Play & Follow**, **Shadow & Speak**, and **Listen & Check** flows with zero audio overlap (`stopAllAudio()` on tab/lesson/mode switch), clean mobile & desktop layout, and keyboard shortcuts (`Space` play/pause, `R` repeat sentence, `←/→` prev/next sentence) guarded by `isShortcutBlocked`.
- Offline / no-MP3 environments fall back smoothly to Web Speech synthesis without unhandled errors or broken progress bars.

---

### Phase 6 — Universal Responsive Quiz Experience & Cross-Mode Integration (Books 1–5)
**Files to edit:**
- Edit `src/pages/QuizPage.tsx`:
  - Sync `selectedBook` with app-level `bookId` (so switching books in Quiz or globally stays coherent).
  - Update `onOpenReader`, `onOpenHanziLab`, and `onOpenListen` remediation actions on `AssessmentScorecard` and quiz cards so Books 1–4 quizzes jump straight to `/b{1-4}/lesson/{n}`, `/b{1-4}/hanzi?lesson={n}`, and `/b{1-4}/listen/{n}` instead of only Book 5.
  - Keep all 90 existing quizzes (22 Book 5 + 68 Books 1–4) × 3 deterministic variants, timed Exam Mode, `examPolicy` zero-leak enforcement, and honest `AssessmentScorecard` labeling intact.
- Edit `src/data/books1to4QuizBank.ts`:
  - Once Phase 1 texts land, enrich Books 1–4 lesson quizzes (for non-primer lessons) and unit reviews with authentic passage-based reading/listening comprehension items drawn directly from the lesson's `mainText` / `readingText` (preserving 3 rotating variants, zero `visualCueWord` leaks on listening/meaning MCQs, and valid `LEXEME_MAP` `lexemeId`s).
- Create `tests/multibook-experience.test.mjs`:
  - Unit & invariant tests covering:
    1. Multi-book routing round-trips (`/b1`..`/b5` × `lesson`, `hanzi`, `listen`, `quiz`, `workshop`).
    2. All 60 lessons exist with non-empty `mainText`, `hanzi`, `vocab`, valid Pinyin/tones, and local stroke JSON.
    3. Canonical FSRS `lexemeId` resolution and `enrollLessonIntoFsrs` across Books 1–5 without breaking Book 5 IDs.
    4. Guided Write graceful fallback for single-component pictograms (`<2` components).
    5. Listen mode audio/ASR lifecycle guards and zero-leak Exam Mode across enriched Books 1–4 quizzes.
    6. Responsive & editorial UI invariants (`LessonModeBar`, book-aware `LessonPicker`, no hardcoded `'b5'` in shell links).

**Acceptance Criteria:**
- All 60 lessons link directly to their dedicated lesson quiz (and Books 1–5 unit reviews & mastery/HSK exams) from `Dashboard`, `Reader`, `Write`, `Listen`, and `Quiz`.
- `npm run verify`, `npm test` (existing 112 + new multi-book suite), and `npm run build` all pass with zero TypeScript or bundler errors.

---

## 5. Verification & Acceptance Checklist

| Check | Command / Verification | Pass Bar |
|---|---|---|
| **Corpus & Stroke Integrity** | `npm run prepare:hanzi && npm run verify` | 60/60 lessons, 590 B1–B4 + 226 B5 `生字`, 0 Pinyin/tone/mojibake/stroke-file errors |
| **Automated Test Suite** | `npm test` | 100% pass across all existing 112 tests + `tests/multibook-experience.test.mjs` |
| **Typecheck & Production Build** | `npm run build` | Clean `tsc -b` + `vite build`, per-book data chunks split |
| **Responsive Viewport Matrix** | Manual check at `375×667`, `390×844`, `768×1024`, `1024×768`, `1440×900` | Zero horizontal overflow, ≥44px touch targets, clear bottom dock/keyboard spacing, crisp Paper (light) & Ink (dark) contrast (WCAG AA ≥4.5:1) |
| **End-to-End 4-Mode Loop** | Test B1 L1 (primer), B1 L7, B2 L5, B3 L7 (poetry), B4 L12, B5 L1 & L7 | Seamless `Read → Write → Listen → Quiz → Review` loop, FSRS progress persisted across reload, no data loss on existing Book 5 state |
