# Zhongwen Studio — Architecture & Execution Plan (Neon)

**Repository:** `D:\01_PERSONNEL\01_GITHUB\03_PROJECTS\zhongwen5-studio` (`main`, baseline `d942556`)
**Design Paradigm:** One active book · one active lesson · one ordered learning path · one shared review system
**Audit Input:** Astra 6.3 (`high`) read-only audit (`[Audit: Book-First Entry, Study Order \& Chinese Cultural UX/UI (Astra ...](t3-thread://v2/b1bc7d02-24c0-4725-9d6b-20a3eb904511/thread:delegated-task:command%3Amcp%3A427b449f-a400-4d5a-aa1d-5484adab9938%3Adelegate-task%3A843bae28-ffae-4550-a4fb-b41003df83f7)`)

---

## 1. Baseline & Audit Synthesis (from `d942556`)

### Verified Curriculum Inventory
- **Books 1–4 (Foundation):** 48 lessons, 16 units, 48 lesson quizzes, 16 unit/final reviews, 4 mastery tests; 42 authored key sentences, 6 character primers (Book 1 L1–L6), optional browser-local private PDFs; 597 prerequisite entries (590 unique chars).
- **Book 5 (Full Studio):** 12 lessons, 4 units, 12 lesson quizzes, 5 unit/final reviews, 5 HSK mock exams; full authored Reader, Hanzi Lab, Workshop (`语法 · 造句 · Speaking`).
- **Assets & Gates:** 755 distinct primary lesson-deck characters with bundled audio & local stroke data; 5 authentic `420×588` (5:7) WebP covers (168,292 bytes total); 128/128 baseline tests passing; 0 production vulnerabilities.

### Top 10 Audit Findings Addressed
| # | Priority | Issue | Target Fix |
|---|---|---|---|
| 1 | **P0** | Unconditional Book 5 L1 auto-seed in `src/lib/db.ts:484-493` (`ensureSeeded()`) | Remove only `if (count === 0) await enrollLessonIntoFsrs('lesson-1')`; keep orphan migration & existing records; exclude seed-only records from returning-learner detection. |
| 2 | **P0** | Book-prefixed URLs (`/b1/lesson/3`, `/b2/hanzi?lesson=5`) silently render Book 5 `LESSON_01` | Add `resolveCanonicalRoute()` in `src/lib/router.ts` and route `/b1`–`/b4` to `FoundationLessonPage` / `LessonStudio`. |
| 3 | **P0** | Inaccurate Dashboard step completion (`l.lexemeId.includes(focusLesson.id)` matches `lesson-10/11/12`, single prereq/written char/quiz attempt false positives) | Replace with exact-equality pure rules in `src/lib/studyEvidence.ts` & `src/lib/studyPath.ts`. |
| 4 | **P1** | Overlapping decision systems on Today (hero + 4-step path + Book 5 curriculum + 2 shelves + standalone `LessonStudio`) | Single active-book Today hierarchy in `src/pages/Dashboard.tsx`; move `LessonStudio` into Foundation lesson routes. |
| 5 | **P1** | Inconsistent book selection (Foundation shelf cards jump to Assessments, shell links hardcode `bookId: 'b5'`, mobile header lacks active-book indicator, Book 5 branding in `index.html`/`manifest.webmanifest`/`App.tsx:806`) | Owner-scoped `activeBook.ts`, `BookSelectionPage` at `/books` (and clean `/`), dynamic `activeBookId` across shell, neutral five-book branding. |
| 6 | **P1** | Foundation quick practice lacks durable progress (`StrokeQuizCanvas` missing `onComplete`, Listen/meaning drills local-only, full quiz link Book 5-only) | Controlled `LessonStudio`, durable `read-complete-*` & `listen-complete-*` activity logs, wired `StrokeQuizCanvas.onComplete`, honest **Quick meaning check** + official lesson quiz CTA for all 5 books. |
| 7 | **P1** | Readiness character-set mismatch (Book 5 L1 = 146 chars in `zhongwenBridge.ts` vs 152 in `DiagnosticPage.tsx`; Foundation per-book unique counts vs global `UNIQUE_PREREQ_CATALOG`) | Unify default Book 5 readiness on `getLessonBridgeStats().uniqueB14Chars`; derive Foundation lesson chars from deduplicated exact `book`+`lesson` `PREREQS_CATALOG`. |
| 8 | **P1** | Review enrollment & queue bugs (unawaited sync `try/catch` enrollment, Book 5-only enrollment in `ReviewPage.tsx`, premature `今日完成` seal, contradictory `!hasDueCards && learningDueCount > 0`) | Unified `src/lib/reviewSummary.ts`, awaited enrollment returning explicit result, Foundation unit enrollment via 3 canonical lesson IDs, future `nextDueAt` waiting across both tracks. |
| 9 | **P2** | Missing Workshop (`造句`/Speaking) stage on Today, buried `Mark Lesson Read` in `ReaderPage.tsx`, `nextLesson` loops from L12 to L1 | 6-stage `循序渐进 · Your study path` including `output` for Book 5, visible `Mark lesson read` at reading end, L12 → Final Review / Mastery Test. |
| 10 | **P2/P3** | Cultural craft & seal honesty (CJK positive tracking in `SealStamp.tsx`, premature seals, Foundation `WordDefinitionPopover` jumping to Book 5 Hanzi Lab, Xuan-paper texture, `线装书` frame, `四君子` motifs, learning expressions) | `SealStamp` CJK tracking fix & earned-only gating, Foundation-aware `WordDefinitionPopover`, subtle Xuan-paper grain, `线装书` cover frame, `UnitMotif.tsx`, `studyExpressions.ts` + `StudyExpression.tsx`. |

---

## 2. Shared TypeScript Contracts

### 2.1 `src/lib/studyContext.ts` (H1)
- Exports:
  - `isFoundationBook(bookId: BookId): boolean` (`bookId !== 'b5'`)
  - `getCanonicalLessonId(bookId: BookId, lessonNumber: number): string` (`'lesson-N'` for `b5`, `'b{1..4}-lesson-N'` for Foundation — NEVER `qualifyBookId()` colon format!)
  - `parseCanonicalLessonId(lessonId: string, fallbackBookId?: BookId): { bookId: BookId; bookNumber: BookNumber; lessonNumber: number; canonicalLessonId: string }`
  - `getCanonicalQuizId(bookId: BookId, lessonNumber: number): string`
  - `getUnitLessonIds(bookId: BookId, unitNumber: 1 | 2 | 3 | 4): string[]`
  - `getUnitReviewQuizId(bookId: BookId, unitNumber: 1 | 2 | 3 | 4): string`
  - `getFinalReviewQuizId(bookId: BookId): string`
  - `getMasteryQuizId(bookId: BookId): string`
  - `resolveQuizBook(quizId: string): BookId | null`
  - `getFoundationReadCompleteKey(bookId: BookId, lessonNumber: number): string` (`'read-complete-b{1..4}-lesson-{N}'`)
  - `getFoundationListenCompleteKey(bookId: BookId, lessonNumber: number): string` (`'listen-complete-b{1..4}-lesson-{N}'`)
  - `getLessonStudyContext(bookId: BookId, lessonNumber: number): LessonStudyContext`
  - `getBookUnitSummaries(bookId: BookId)`

```ts
export interface LessonStudyContext {
  bookId: BookId;
  bookNumber: BookNumber;
  lessonNumber: number;
  unitNumber: 1 | 2 | 3 | 4;
  canonicalLessonId: string;
  canonicalQuizId: string;
  titleZh: string;
  titleEn: string;
  pinyin?: string;
  readingMode: 'primer' | 'key-sentence' | 'full-reader';
  keySentence?: string;
  keySentenceEn?: string;
  hasFullWorkshop: boolean;
  hasPdfSupport: boolean;
  targetChars: string[];
  enrollableLexemeIds: string[];
  writableLexemeIds: string[];
  preparationChars: string[];
  sentenceIds: string[];
}
```

### 2.2 `src/lib/activeBook.ts` (H2)
```ts
export interface BookPreferenceV1 {
  version: 1;
  activeBook: BookId;
  lastLessonByBook: Partial<Record<BookId, number>>;
}

export type BootResolutionResult =
  | { kind: 'route'; bookId: BookId; lessonNumber?: number; source: 'url' | 'legacy-quiz' | 'preference' | 'inferred' }
  | { kind: 'chooser'; suggestedBook?: BookId; reason: 'clean' | 'ambiguous' };
```
- Owner-scoped `localStorage` key: `zhongwen_studio_book_pref_v1:${ownerScope}` (`user:${userId}` or `guest`), guarded reads/writes with memory fallback.
- `isSeedOnlyStudyRecords(records, logs)`: detects untouched legacy auto-seed records without deleting them.
- 6-step boot priority: (1) explicit valid book URL → (2) legacy quiz URL → (3) valid persisted preference → (4) unambiguous meaningful historical activity → (5) ambiguous activity chooser with suggestion → (6) clean chooser with no preselected volume.
- Never write preferences while `accountAdoptPrompt` is open; never let late sync overwrite an explicit route.

### 2.3 `src/lib/studyEvidence.ts` & `src/lib/studyPath.ts` (H5)
```ts
export type StudyStep = 'prepare' | 'read-listen' | 'write' | 'output' | 'quiz' | 'review';
export type StepStatus = 'available' | 'in-progress' | 'complete' | 'not-applicable';

export interface StepEvidence {
  step: StudyStep;
  label: string;
  zhLabel: string;
  status: StepStatus;
  completedCount?: number;
  totalCount?: number;
  recommended: boolean;
  detail: string;
  ctaLabel: string;
  sealLabel?: string;
}

export interface StudyRecommendation {
  step: StudyStep | 'unit-review' | 'final-review' | 'next-book';
  title: string;
  detail: string;
  ctaLabel: string;
  bookId: BookId;
  lessonNumber?: number;
  quizId?: string;
  targetTab: AppTab;
}
```
- Exact equality matching ONLY (never `.includes(lessonId)`).
- Preparation: Book 5 uses `getLessonBridgeStats().uniqueB14Chars`; Foundation uses deduplicated exact `book`+`lesson` `PREREQS_CATALOG`. `complete` only when all chars are `known` and `flagged === 0` (`已备`).
- Read & Listen: exact `read-complete-${canonicalLessonId}` log equality (`已读`); listen checks real sentence IDs (Book 5) or `listen-complete-b{1..4}-lesson-{N}` (Foundation).
- Write & Recall: unique `writableLexemeIds` with `(writingFsrsCard?.reps ?? 0) > 0 || Boolean(lastWrittenAt)`. Mastery seal (`写会`) strictly uses `computeHanziMastery(rec).tier === 'mastered'` without session-only shortcut; practiced seal (`已练`) when saved writing attempt exists.
- Output: `not-applicable` on Books 1–4; on Book 5 matches active non-deleted non-empty `zaojuEntries` by exact `lessonId` or `speak-${lessonId}-${promptIndex}` log.
- Quiz: exact `attempt.quizId === canonicalQuizId`; local meaning drills never count; `优秀` ≥80%, `完成` attempted & saved.
- Review: missing canonical non-quarantined enrollment count; enrollment alone is not review completion.
- Recommendation: due global cards first (with lesson continuation secondary) → first unfinished step in order → unit review after 3-lesson unit → Final Review / Mastery Test after L12 (never loops to L1) → explicit next-volume offer (never auto-switch).

### 2.4 `src/lib/reviewSummary.ts` (H11)
- Single pure builder wrapping `buildDailyQueue` + `buildUnifiedQueue` with one shared `now` clock.
- Exposes `recognitionDueNow`, `writingDueNow`, `totalDueNow`, `newAvailableCount`, `futureNextDueAt: number | null`, `isWaitingForNextStep: boolean` (`totalDueNow === 0 && futureNextDueAt !== null`), `todayReviewedCount`, `canShowTodayCompleteSeal` (`todayReviewedCount > 0 && totalDueNow === 0 && !isWaitingForNextStep`).
- Supports active-book enrollment for both Book 5 and Books 1–4 (Foundation units iterate their 3 canonical `b{1..4}-lesson-{N}` IDs using `enrollLessonIntoFsrs`, never Book 5-only `enrollUnitIntoFsrs`).

### 2.5 Cultural System (M1, M4, M5, M6)
- `src/data/studyExpressions.ts` & `src/components/ui/StudyExpression.tsx`: Exact 6 curated learning expressions (`学而时习之`, `循序渐进`, `温故而知新`, `字正腔圆`, `读书百遍，其义自见`, `熟能生巧`), NO invented author attributions, respects `scriptMode` & `lang`, hidden during exams, >=12px.
- `src/components/ui/UnitMotif.tsx`: Inline SVGs for `四君子` — Unit 1 `梅` (Plum), 2 `兰` (Orchid), 3 `竹` (Bamboo), 4 `菊` (Chrysanthemum); `currentColor`, `aria-hidden="true"`, `focusable="false"`, <4 KB gzip combined, no animations, no network requests.
- `src/components/ui/ChapterHeading.tsx`: Accessible chapter numbering in heading name, optional `motifUnit`, optional `unitTagZh` vertical margin tag at `lg:` (horizontal on compact).
- `src/components/SealStamp.tsx`: Normal CJK letter-spacing (`tracking-normal`), optional `scriptMode`, `ariaLabel`, `lang`, `prefers-reduced-motion` safe.
- `src/index.css` & `src/components/LessonStudio.css`: Subtle Xuan-paper SVG data-URI grain on outer canvas (`~2%` Paper / `<1.5%` Ink, clean reading/stroke/quiz surfaces), `.book-frame-stitched` (`线装书` narrow spine + 4 stitch marks surrounding covers), strict `.ls-*` scoping, zero forbidden patterns (`<11px`, `animate-pulse`, `transition-all`, `scale(0)`).

---

## 3. Workstream Ownership & Waves

| Wave | Owner | Workstreams | Files |
|---|---|---|---|
| **1** | Helium (`high`) | `H1` | `src/lib/studyContext.ts`, minimal `src/data/bookCatalog.ts` |
| **1** | DeepSeek (`medium`) | `M1, M4, M5, M6` | `src/index.css`, `src/components/LessonStudio.css`, `src/data/studyExpressions.ts`, `src/components/ui/StudyExpression.tsx`, `src/components/ui/UnitMotif.tsx`, `src/components/ui/ChapterHeading.tsx`, `src/components/ui/index.ts`, `src/components/SealStamp.tsx` |
| **2** | Helium (`high`) | `H2, H3, H5` | `src/lib/activeBook.ts`, `src/lib/db.ts` (seed branch only), `src/lib/router.ts`, `src/lib/studyEvidence.ts`, `src/lib/studyPath.ts` |
| **2** | DeepSeek (`medium`) | `M2, M7` | `src/components/BookCoverImage.tsx`, `src/components/BookSeriesShelf.tsx`, `index.html`, `public/manifest.webmanifest`, `src/components/shell/SettingsPanel.tsx` |
| **3A** | Helium (`high`) | `H4, H6` + `App.tsx` wire | `src/pages/BookSelectionPage.tsx`, `src/pages/FoundationLessonPage.tsx`, `src/components/LessonStudio.tsx`, `src/components/Layout.tsx`, `src/components/shell/{navConfig,StudioSidebar,MobileHeader,MobileTabBar,MoreSheet}.tsx`, `src/App.tsx` |
| **3A** | DeepSeek (`medium`) | `M3` | `src/components/study/StudyStepRow.tsx` |
| **3B** | Helium (`high`) | `H8, H10` | `src/lib/placementRecommendation.ts`, `src/pages/DiagnosticPage.tsx`, `src/pages/QuizPage.tsx`, `src/components/study/AssessmentScorecard.tsx` |
| **3B** | Helium (`high`) | `H9` | `src/pages/{ReaderPage,HanziLabPage,WorkshopPage}.tsx`, `src/components/SpeakingWorkshop.tsx`, `src/components/study/WordDefinitionPopover.tsx` |
| **4A** | Helium (`high`) | `H7, H11` | `src/lib/reviewSummary.ts`, `src/components/study/StudyPath.tsx`, `src/pages/Dashboard.tsx`, `src/pages/ReviewPage.tsx`, `src/App.tsx` |
| **4B** | DeepSeek (`medium`) | `M8` | `tests/{study-context,active-book,study-path,cultural-ui}.test.mjs`, deliberate updates to `tests/{core,book-library}.test.mjs` |
| **4B** | Helium (`high`) | `H12` | `tests/book-navigation.integration.test.mjs`, cross-page fixes |
| **4C** | Coordinator | Register & verify | `package.json` `"test"` script; `npm run verify`, `npm test`, `npm run build`, `npm audit --omit=dev` |
| **5** | ChatGPT (`gpt-6.3-astra` `high`) | Final Review | Code/security/invariant diff audit + headless Playwright walkthrough (`320×568`, `390×844`, `768×1024`, `1024×768`, `1440×900` × Paper & Ink) |

---

## 4. High-Risk Off-Limits Guardrails
Do NOT modify:
- `src/lib/supabaseSync.ts`, `src/lib/syncCoordinator.ts`, `src/lib/syncMerge.ts`, `supabase/migrations/*`
- `src/lib/fsrs.ts`
- `src/lib/db.ts` Dexie schema v4 versions/tables/migrations (only removing lines 489–492 unconditional `enrollLessonIntoFsrs('lesson-1')` in `ensureSeeded()`)
- `src/lib/backupCrypto.ts`, `src/lib/backupValidation.ts`, `src/lib/backupFormat.ts`
- `src/lib/examPolicy.ts`, `src/lib/quizSession.ts`, `src/components/StrokeQuizCanvas.tsx` (exam restrictions)
- `src/App.tsx` account-adoption / switch confirmation guard (`ConfirmAction`, `dismissible={false}`, `handleConfirmMergeLocalToAccount`, `handleStartFreshFromCloud`)
- `src/lib/originalReading.ts`, `src/components/OriginalReading.tsx`
- Authored curriculum/quiz banks (`src/data/curriculum.ts`, `src/data/quizzes.ts`, `src/data/zhongwenBridge.ts`) — zero fabricated Khmer glosses, quotes, or passages.

---

## 5. Verification Gates & Acceptance Criteria
- **Every Wave:** `npx.cmd tsc --noEmit` + relevant build/test check.
- **Wave 4C / Final Gate:**
  - `npm.cmd run verify` PASS
  - `npm.cmd test` PASS (128 baseline + 5 new suites, all 10 `tests/redesign-ui.test.mjs` invariants intact)
  - `npm.cmd run build` PASS
  - `npm.cmd audit --omit=dev` 0 vulnerabilities
- **Acceptance Criteria:**
  - **A. Book-first:** Clean `/` shows 5 covers, zero preselection, 0 Book 5 auto-seeded `studyRecords`; active book persists per owner across reloads/restarts; deep links take precedence; Back/Forward/Ctrl-click open expected book; account switch isolates preference.
  - **B. Curriculum & Nav:** All 60 lessons open with correct book & title; Foundation never renders Book 5; all 68 Foundation + 22 Book 5 assessments reachable; Book 1 L1–L6 show Character primer; 42 Foundation lessons show authored key sentence; L12 leads to Final Review / Mastery Test (no L1 loop).
  - **C. Study Evidence:** Exact equality (`lesson-1` never matches `lesson-10/11/12`); Dashboard & Foundations share identical default 146-char L1 bridge prereq set; single known/written char cannot clear multi-char step; assisted strokes cannot earn independent mastery; deleted 造句 excluded; failed audio excluded; local drill ≠ official quiz.
  - **D. FSRS & Persistence:** Idempotent enrollment; Foundation unit enrollment covers 3 canonical lessons; awaited enrollment surfaces failures honestly; unified global counts & future `nextDueAt` waiting across both tracks; `今日完成` seal only when verified today + zero remaining due/waiting across both tracks.
  - **E. Visual & A11y:** 5 viewports × 2 themes, zero horizontal overflow, >=44px controls (inline prose tokens keep `::after` expanded hit-box), >=11px text, AA contrast, keyboard focus & restoration, reduced motion, covers <400 KB, `UnitMotif` <4 KB gzip, zero forbidden CSS patterns.
  - **F. Rollback:** Clean baseline commit `d942556` on `origin/main`; nothing committed or pushed until Wave 5 passes and user approves.
