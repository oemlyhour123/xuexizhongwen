# Zhongwen Studio — UX/UI Redesign & Interactive Learning Platform Plan

> **Scope:** Comprehensive UX/UI redesign and functional upgrade across the Today Dashboard, Reader, Focused Hanzi Lab Workspace, Interactive Example Sentences, and Authentic-Cover Book Library (Books 1–5, 60 lessons), grounded in the six reference screenshots and the repository at `D:/01_PERSONNEL/01_GITHUB/03_PROJECTS/zhongwen5-studio` (baseline commit `e4f0591`).
>
> **Status:** `Stage 1 (Neon) — Pending Approval before Stage 2 (DeepSeek 1214: opencode/deepseek-v4.1-flash)`
>
> **Guardrail:** No implementation edits, asset extraction, or Stage 2 delegation occur until this plan is explicitly approved. Prior `PLAN.md` history remains intact in git commit `e4f0591`.

---

## 1. Current System Assessment

### 1.1 Frontend Stack & Build Tooling
| Layer | Package / Tool | Version | Role |
|---|---|---|---|
| UI Library | `react` / `react-dom` | `19.3.1` | SPA rendering with lazy-loaded route pages |
| Language | `typescript` | `7.0.2` | Strict static typing (`tsc -b`) |
| Bundler | `vite` (Rolldown) | `8.4.3` | Dev server, chunk splitting (`vendor-react`, `vendor-hanzi`, `vendor-pinyin`, `vendor-supabase`, `vendor-storage`, `data-quizbank`, `data-reviews`) |
| Styling | `tailwindcss` / `@tailwindcss/vite` | `4.3.5` | CSS-first Tailwind v4 with custom variants (`dark`, `hover`, `shell-desktop`, `fine-pointer`, `kb-open`, `immersive`) |
| Icons | `lucide-react` | `1.91.0` | Standardized UI iconography (`stroke-width: 1.6`) |
| Handwriting | `hanzi-writer` / `hanzi-writer-data` | `3.7.3` / `2.0.1` | Stroke animation, tracing, recall quiz & offline JSON stroke data |
| Phonetics | `pinyin-pro` | `3.29.5` | Runtime Pinyin fallback |
| PDF Reader | `pdfjs-dist` | `6.5.438` | Device-local rendering of Books 1–4 textbook PDFs |
| Spaced Repetition | `ts-fsrs` | `6.0.1` | Dual-track recognition + writing FSRS scheduling |
| PWA / Offline | `vite-plugin-pwa` | `2.0.0` | Service worker precaching + runtime caching (`CacheFirst`) |
| Cloud Client | `@supabase/supabase-js` | `2.120.1` | Optional multi-device auth & incremental sync |

### 1.2 Routing & Shell Architecture
- **Router (`src/lib/router.ts`):** Pure, Node-testable URL parser/serializer supporting:
  - `/` — Today Dashboard (`dashboard`)
  - `/b5/lesson/:n` (alias `/b5/reader/:n`) — Annotated Reader (`reader`)
  - `/b5/hanzi[/:char][?lesson=N|mode=contrast&sub=lookalikes|polyphones]` — Hanzi Lab (`hanzi`)
  - `/b5/quiz[/:id][?book=1..5]` — Assessments (`quiz`)
  - `/review` — Spaced Repetition Review (`review`)
  - `/b5/workshop/{grammar|zaoju|speaking|reviews}` — Workshop (`workshop`)
  - `/diagnostic[?lesson=N]` — Foundations (`diagnostic`)
- **Persistent Shell (`src/components/Layout.tsx`):**
  - Desktop/tablet (`shell-desktop`: `min-width: 768px and min-height: 560px`): collapsible `src/components/shell/StudioSidebar.tsx` (`16rem` expanded, `4.25rem` collapsed, persisted in `localStorage` under `zhongwen5-sidebar-collapsed`).
  - Mobile & compact landscape: `src/components/shell/MobileHeader.tsx`, `src/components/shell/MobileTabBar.tsx`, `src/components/shell/MoreSheet.tsx`.
  - Shared settings drawer: `src/components/shell/SettingsPanel.tsx` and navigation config `src/components/shell/navConfig.ts`.
  - Virtual-keyboard & focus-mode infrastructure: `src/lib/useVisualViewport.ts` publishes `--kb-inset` and `data-kb-open="true"`; `Layout.tsx` publishes `data-immersive="true"` to collapse shell chrome during focused drills/exams.

### 1.3 Styling & Existing Component Library
- **Design Tokens (`src/index.css`):** Existing 3-layer system (`书房 · The Modern Chinese Study`) with Paper light theme (`#FAF7F2` / `#FFFEFA` / `#EEEDE6`) and Ink dark theme (`#111820` / `#18222C` / `#222F3A`), WCAG AA Mandarin tone colors (`--tone-1`..`--tone-5`), Books 1–5 palette tokens (`--book-1`..`--book-5`), z-index ladder (`--z-content: 0` through `--z-skip-link: 100`), motion tokens, and translucent glass / editorial sheet materials.
- **UI Primitives (`src/components/ui/`, 14 components exported from `src/components/ui/index.ts`):** `ActionDock`, `Button`, `ChapterHeading`, `DisclosureRow`, `EmptyState`, `Field` (`Field`, `TextInput`), `IconButton`, `InlineNotice`, `PageHeader`, `ProgressLine`, `SectionHeader`, `SegmentedControl`, `StatusLine`, `StudySurface`.
- **Study Components (`src/components/study/`, 6 components):** `AssessmentScorecard`, `AudioController`, `CharacterRail`, `RatingDock`, `ReaderToolbar`, `WordInspector`.
- **Additional Shared Components:** `AccessibleTabs`, `AppErrorBoundary`, `BookSeriesShelf`, `ConfirmAction`, `ExamQuestionMap`, `GuidedBuildStep`, `GuidedHanziSession`, `GuidedTraceStep`, `LessonPicker`, `LessonStudio` (`+ LessonStudio.css`), `OriginalReading` (`+ OriginalReading.css`), `PoetryRecitationView`, `PwaUpdateBanner`, `ReaderOptionsPanel`, `SealStamp`, `Sheet`, `SpeakingWorkshop`, `StrokeGuideOverlay`, `StrokeQuizCanvas`, `ToneText`, `WordVisualCard`.

### 1.4 Backend, Local Storage & Sync Architecture
- **Local-First IndexedDB (`src/lib/db.ts`, `zhongwen5-studio-db`, Dexie v4):** 8 tables — `studyRecords`, `prereqStatus`, `reviewLogs`, `zaojuEntries`, `quizAttempts`, `shadowingClips`, `itemFlags`, `settings`. Includes orphan-alias migration (`migrateOrphanLexemeRecords()`), pre-restore snapshot recovery, and account-owner switching guards (`App.tsx` + `ConfirmAction`).
- **Private Local PDF Store (`src/lib/originalReading.ts`):** Separate IndexedDB database storing validated Books 1–4 PDF `Blob`s locally (never uploaded or synced).
- **Optional Supabase Cloud Sync (`src/lib/supabaseSync.ts`, `src/lib/syncCoordinator.ts`, `src/lib/syncMerge.ts`):** 7 RLS-protected PostgreSQL tables defined in `supabase/migrations/001_init_sync.sql` and hardened with `updated_at` LWW triggers (`preserve_newer_updated_at()`) in `supabase/migrations/002_safe_incremental_sync.sql`: `study_records`, `prereq_status`, `review_logs`, `zaoju_entries`, `quiz_attempts`, `item_flags`, `user_settings`.
- **Optional WebDAV Encrypted Backup (`src/lib/cloudSync.ts`, `src/lib/backupCrypto.ts`, `src/lib/backupFormat.ts`, `src/lib/backupValidation.ts`):** Client-side encrypted JSON backup/restore excluding secrets and shadowing blobs.
- **Deployment (`vercel.json`):** Static Vite SPA build with immutable cache headers for `/assets/` and `/hanzi-data/`.

### 1.5 Curriculum Corpus & Media Assets
- **Book 5 Full Lessons (`src/data/lesson01.ts`–`lesson12.ts`, `curriculum.ts`):** 12 lessons across 4 units with pre-tokenized passages (`mainText`, `dialogue`, `readingText`, `adultDialogue`, `keySentences`), `hanzi`, `readingHanzi`, `vocab` (including `pos`!), `readingVocab`, `grammar`, `zaojuPrompts`, `discussionQuestions`.
- **Books 1–4 Catalog & Bridge:** `src/data/prereqsBooks1to4.ts` (597 entries), `src/data/zhongwenBridge.ts` (48 lessons metadata, glossary, genealogy, polyphone evolution), `src/data/books1to4QuizBank.ts` (68 quizzes across Books 1–4), `src/data/bookCatalog.ts` (5 volumes, 90 total quizzes including Book 5's 22).
- **Book 5 Reviews & Examples:** `src/data/book5Reviews.ts` (look-alikes, polyphones, unit/final reviews), `src/data/quizBank.ts`, `src/data/compoundExampleSentences.ts` (279 curated compound sentences), `src/lib/hanziWordSentences.ts` (sentence & pronunciation resolver).
- **Media Assets:**
  - `public/illustrations/` — 27 extracted Book 5 WebP plates (via `scripts/extract-illustrations.py` + `src/data/lessonIllustrations.ts`).
  - `public/mandarin/` — 755 bundled character MP3 clips (`{decimalCodePoint}.mp3`).
  - `public/hanzi-data/` — 1,756 stroke order JSON files copied by `scripts/copy-hanzi-data.mjs`.
  - Local Reference Library (`D:\01_PERSONNEL\07_CHINESE\05_REFERENCE LIBRARY\`): all 5 Jinan University Press 《中文》(修订版) PDFs verified present with authentic cover artwork on page 1:
    - `zw1.pdf` (115 pages, `544×755.2 pt`, cover image `4501×3144`)
    - `zw2.pdf` (132 pages, `595×842 pt`, cover image `725×1020`)
    - `student-book-3.pdf` (136 pages, `595×842 pt`, cover image `726×1019`)
    - `zw4.pdf` (154 pages, `595×842 pt`, cover image `724×1021`)
    - `179403097-Zhongwen-Tomo-5.pdf` (157 pages, `595×842 pt`, cover image `724×1026`)
  - **Baseline Note on Khmer:** No Khmer (`km`) dictionary data exists anywhere in `src/` today; Khmer support will be modeled as an optional structured field (`km?: string`) on lexicon entries and rendered cleanly whenever populated (zero fabricated translations).

### 1.6 Verified Baseline Health
- `npm test` passed **113 / 113** tests across 7 suites: `tests/core.test.mjs`, `tests/neon-core.test.mjs`, `tests/neon-persistence.test.mjs`, `tests/helium-core.test.mjs`, `tests/helium-learning.test.mjs`, `tests/redesign-ui.test.mjs`, and `tests/lesson-audio.test.mjs`.
- Local Python toolchain verified: `py` launcher with `pymupdf` and `Pillow` installed (matching `scripts/extract-illustrations.py`).
- Git working tree clean on `main` at commit `e4f0591`.

---

## 2. Identified UX/UI Problems (Mapped to Reference Images 1–6)

### Images 1 & 2 — Learning Interface (`Dashboard.tsx`, `App.tsx`, `LessonStudio.tsx`)
1. **Stacked Dual-Dashboard Clash:** `src/App.tsx:837` renders `<LessonStudio theme={settings.theme} />` directly above `<Dashboard />`. `LessonStudio.css` uses hardcoded legacy palette/font values (`#fbf7ed`, `#a33826`, `#282823`, `Georgia`) that clash visually with `书房 · The Modern Chinese Study` tokens and push the Today hero below the fold.
2. **High Click Cost & Buried Book Library:** `BookSeriesShelf` is hidden inside the secondary `Progress & Series` tab at the bottom of `Dashboard.tsx`, forcing extra clicks to reach Books 1–5 from the home screen.
3. **Weak Row Hierarchy & Fragmented 4-Mode Access:** Lesson rows display three competing small buttons (`Read`, `Write`, `Quiz`/`Enroll`) with minimal scannable progress framing and no unified Books 1–5 `Reader / Write / Listen / Quiz` launch surface aligned to the main design system.

### Image 3 — Reader & Contextual Study Flow (`ReaderPage.tsx`, `LessonPicker.tsx`, `ReaderToolbar.tsx`, `WordInspector.tsx`)
1. **Excessive Stacked Top Chrome (~180px):** `LessonPicker` Row 1 (unit tabs) + `LessonPicker` Row 2 (lesson pills) + `ReaderToolbar` consume ~22% of a `1280×800` laptop viewport before the first line of text appears.
2. **Underutilized Desktop Margin Inspector:** When no word is selected, the sticky right column (`xl:sticky`, up to `360px`) displays only generic placeholder copy and 3 counts, while useful lesson characters and vocabulary stay collapsed inside `DisclosureRow` at the bottom of the page.
3. **Incomplete Word Inspection:** `WordInspector.tsx` does not display Part of Speech (`pos`), optional Khmer gloss (`km`), or distinct contextual meaning vs. dictionary definition, and renders `matchedLexeme.exampleSentence` as static unclickable text.
4. **Cross-Mode Continuity Gaps:** Moving from reading Lesson *N* directly to Lesson *N*'s Writing or Quiz takes unnecessary clicks (only a small `Lesson Quiz` link sits inside the passage card header).

### Image 4 — Focused Learning Workspace (`HanziLabPage.tsx`, `CharacterRail.tsx`)
1. **Severe Vertical Viewport Overflow:** On desktop (`1280×800` and `1440×900`), the 2-row `LessonPicker` (~115px) + layout padding + calligraphy desk card (~700px+ driven by `xl:max-w-[340px]` canvas, stacked metadata, 3-stage bar, 4-button row, 2-button `Pencil Only` / `Right-Handed` row, and status bar) totals ~860–940px, clipping bottom controls off-screen.
2. **Right-Pane Vertical Clipping:** `Words & 造句` stacks compound chips, active word card, example sentence, `造句` composer, and `Saved 造句` without a viewport-bounded scroll container, visibly cutting off saved sentences at the bottom right.
3. **Non-Collapsible 3-Column Squeeze:** `CharacterRail` cannot collapse on desktop to give writing and sentence inspection extra horizontal breathing room on compact laptops/iPads.

### Image 5 — Interactive Example Sentences (`HanziLabPage.tsx`, `hanziWordSentences.ts`, `WordInspector.tsx`, `WorkshopPage.tsx`, `ReviewPage.tsx`)
1. **Static Unclickable Sentences:** `renderHighlightedWord()` in `HanziLabPage.tsx` wraps only the target compound (e.g. `称象`) while surrounding words (`我`, `有个`, `好`, `主意`, `像`, `曹冲`, `那样`, `切成`, `小块`, `一块`, `算出来`, `就行了`) cannot be clicked or inspected.
2. **No Multi-Character Segmenter or Unified Word Lexicon:** Outside pre-tokenized Book 5 `Sentence.tokens`, example sentences in `HanziLabPage`, `WordInspector`, `WorkshopPage`, `ReviewPage`, and `LessonStudio` have no multi-character Chinese segmentation engine and no unified structured lookup for POS, Pinyin, tones, English, optional Khmer, contextual meaning, audio, and FSRS saving.

### Image 6 — Interactive Book Library (`BookSeriesShelf.tsx`, `QuizPage.tsx`, `DiagnosticPage.tsx`, `bookCatalog.ts`)
1. **Text-Only Rectangular Volume Cards:** Books 1–5 are plain boxes with a 4px left color stripe—no authentic textbook covers, no visual differentiation across volumes, no visible HSK/difficulty pill on the card face, and no bottom-pinned `Continue Learning` / `Start Learning` CTA.
2. **No Cover Asset Pipeline or Fallback Component:** Authentic 《中文》(修订版) covers exist on page 1 of all five local reference PDFs, but there is no `public/covers/*.webp` asset pipeline, no caching config for `/covers/`, and no resilient `BookCoverImage` component with graceful fallback on missing/errored assets.

---

## 3. Reusable Design System Specification

Extends the existing 3-layer CSS token architecture in `src/index.css` (**Primitive → Semantic → Component**). No raw hex colors or legacy font stacks are permitted in redesigned components (including `LessonStudio.css`).

### 3.1 Color Palette (Light "Paper" & Dark "Ink")
| Role | Token(s) | Light Mode | Dark Mode | Usage |
|---|---|---|---|---|
| Canvas / Page | `--bg` (`--paper-canvas`) | `#FAF7F2` | `#111820` | App background |
| Primary Surface | `--surface` (`--paper-sheet`) | `#FFFEFA` | `#18222C` | Study sheets, cards, popovers |
| Grouped / Track | `--surface-muted` (`--paper-grouped`) | `#EEEDE6` | `#222F3A` | Segmented tracks, subtle chips |
| Navigation Surface | `--surface-navigation` | `#F4F2EB` | `#141E27` | Sidebar chrome |
| Selected Surface | `--surface-selected` | `#E4EBF6` | `#233750` | Active nav, selected word token |
| Primary / Secondary / Muted Ink | `--ink`, `--ink-secondary-text`, `--ink-muted` | `#172433` / `#3D4B58` / `#56616B` | `#F6F1E8` / `#D0D9E0` / `#ACBBC6` | Strict hierarchy, WCAG AA contrast |
| Borders & Dividers | `--border`, `--border-strong`, `--divider` | `rgb(23 36 51 / .13)` / `#747F88` / `rgb(23 36 51 / .10)` | `rgb(225 235 245 / .15)` / `#8395A6` / `rgb(225 235 245 / .11)` | Subtle hairline framing |
| Primary Accent (Indigo) | `--accent`, `--accent-fill`, `--accent-text`, `--accent-soft` | `#264F86` / `#264F86` / `#214578` / `#E4EBF6` | `#AACDFF` / `#396AAD` / `#AACDFF` / `#233750` | Primary actions, active indicators |
| Achievement / Identity (Cinnabar) | `--seal`, `--seal-fill`, `--seal-text`, `--seal-soft` | `#AE372C` / `#AE372C` / `#9C3126` / `#F7E5DE` | `#FFAA95` / `#BE4635` / `#FFAA95` / `#422B29` | Seals, chapter rules, Book 5 |
| Positive / Caution / Error | `--jade*`, `--amber*`, `--danger*` | `#186951` / `#805008` / `#982339` | `#7DDDBD` / `#F6CC80` / `#FFACBE` | Progress, warnings, inline errors |
| Mandarin Tones 1–5 | `--tone-1`..`--tone-5` | `#9D2C25`, `#805008`, `#08614C`, `#204F94`, `#555D6A` | `#FFAA95`, `#F6CC80`, `#7DDDBD`, `#98C7FF`, `#BCC3D0` | Accessible tone coloring (`.tone-1..5`) |
| Books 1–5 Accents | `--book-1`..`--book-5` (`+ -fill, -text, -soft`) | Jade, Amber, Indigo, Plum `#733E73`, Cinnabar | Tuned high-contrast equivalents | Volume spines, HSK badges, fallback covers |

### 3.2 Typography Hierarchy
- **Font Families:** `--font-ui` (system humanist sans), `--font-editorial` (`Noto Serif SC`, Songti SC), `--font-hanzi-ui` (PingFang SC / Noto Sans SC), `--font-pinyin` (Segoe UI / Noto Sans), `--font-writing` (`Kaiti SC` / `LXGW WenKai`), `--font-numeric` (tabular monospace).
- **Scale (Strict 12px minimum — zero sub-11px classes):**
  - Caption / metadata / POS badge: `--type-caption` (`0.75rem` / 12px)
  - Meta / compact label: `--type-meta` (`0.8125rem` / 13px)
  - UI Label / control: `--type-label` (`0.875rem` / 14px)
  - Body / interactive sentence: `--type-body` (`1rem` / 16px; `1.0625rem`–`1.25rem` for Hanzi examples)
  - Lead / passage preview: `--type-lead` (`1.125rem`)
  - Section heading: `--type-section` (`1.375rem`)
  - Page title: `--type-page` (`clamp(1.625rem, 2.3vw, 2.125rem)`)
  - Chapter / Character display: `--type-chapter` / `--type-character`
- **Rules:** `letter-spacing: normal` on all CJK text; `tabular-nums` on counts, scores, and progress metrics; `text-wrap: balance` on headings.

### 3.3 Spacing & Workspace Geometry Tokens
- Base scale: `--space-1` (`4px`), `--space-2` (`8px`), `--space-3` (`12px`), `--space-4` (`16px`), `--space-5` (`20px`), `--space-6` (`24px`), `--space-8` (`32px`), `--space-10` (`40px`), `--space-12` (`48px`), `--space-16` (`64px`), `--space-20` (`80px`).
- **New Workspace Tokens in `src/index.css`:**
  ```css
  --workspace-bar-h: 52px;
  --workspace-pane-gap: 1rem;
  --canvas-desk-size: clamp(196px, calc(100dvh - 420px), 276px);
  ```

### 3.4 Border Radius & Shadows
- **Radii:** `--radius-xs` (`4px` — seals/badges), `--radius-sm` (`8px` — chips/inner pills/tokens), `--radius-md` (`12px` — buttons/inputs/tiles), `--radius-lg` (`18px` — study sheets/book cards), `--radius-sheet` (`24px` — mobile bottom sheets). Inner radii remain tighter than their parent container.
- **Shadows (background-tinted):** `--shadow-subtle`, `--shadow-card`, `--shadow-card-hover`, `--shadow-popover`, plus **new**:
  ```css
  --shadow-book-cover:
    inset 3px 0 0 rgb(255 255 255 / 0.22),
    0 6px 16px rgb(23 36 51 / 0.14),
    0 1px 3px rgb(23 36 51 / 0.08);
  ```
  (Dark-mode override uses deeper tinted black alpha `0.36` / `0.22` and subtle edge highlight `rgb(255 255 255 / 0.08)`.)

### 3.5 Interactive Components & States
- **Buttons (`Button`, `IconButton`):** Variants `primary` (Indigo fill), `secondary` (surface + hairline border), `quiet` (transparent hover wash). Mandatory `min-h-[44px]` touch targets, fine-pointer hover (`@custom-variant hover`), tactile press (`scale(0.98)`), visible keyboard ring (`2px solid var(--focus-ring)` with `outline-offset: 3px`), explicit property transitions only (`transition-[background-color,border-color,color,transform]`, never `transition-all`).
- **Cards:** `StudySurface` for elevated/flat panels; Book Cover Cards with uniform `5:7` cover frame, HSK badge, title, thin progress line, and bottom-pinned (`mt-auto`) `Continue Learning` / `Start Learning` button so CTAs align on one horizontal baseline; Study Path Step Cards; Lesson Rows.
- **Navigation:** Collapsible `StudioSidebar`, `MobileHeader`, `MobileTabBar`, `MoreSheet`, `SegmentedControl` (`pill` and `underline` with roving tabindex), upgraded `LessonPicker` supporting `compactBar` popover mode for single-row workspace headers.
- **Popovers & Dialogs:** `WordDefinitionPopover` (floating collision-aware popover or inline docked card on desktop; bottom `Sheet` on mobile), `ReaderOptionsPanel` (restores focus to `Aa` trigger), `ConfirmAction`. Strict z-index scale (`--z-content: 0`, `--z-inline-highlight: 2`, `--z-sticky: 10`, `--z-shell: 20`, `--z-dock: 30`, `--z-popover: 40`, `--z-notice: 45`, `--z-sheet: 50`, `--z-confirm: 60`, `--z-skip-link: 100`).
- **Loading States:** New `Skeleton` component (`src/components/ui/Skeleton.tsx`) using calm horizontal opacity shimmer (`.skeleton-shimmer` keyframes, reduced-motion safe, strictly no `animate-pulse`).
- **Empty States:** `EmptyState` with editorial Chinese mark, plain-language copy, and a single clear CTA.
- **Error States:** `InlineNotice` (`info`, `warning`, `danger`, `success`), `StatusLine`, graceful cover fallback in `BookCoverImage`, inline audio recovery actions.

### 3.6 Responsive Breakpoints
- **Shell Switch:** `shell-desktop` = `(min-width: 768px) and (min-height: 560px)` (keeps phone landscape and short split-view windows on the compact mobile shell).
- **Container Queries:** `@[680px]` (4-book shelf grid), `@[840px]` (5-book shelf grid), `@[860px]` (Hanzi Lab 3-column desk, Diagnostic 6-col catalog, Dashboard hero split), `@[1060px]` (expanded Hanzi Lab desk spacing).
- **Viewport Breakpoints:** `sm` (`640px`), `md` (`768px`), `lg` (`1024px`), `xl` (`1280px` — Reader margin inspector & ExamQuestionMap rail).

---

## 4. Proposed User Workflows

### Workflow A — Daily Entry & Cross-Book Study (`Today`)
1. Learner lands on `/` and immediately sees the clean **Today** hero (active lesson, recognition vs. writing review counts, single primary CTA `Start review` or `Continue lesson`) and the 4-step study path above the fold — with zero legacy stacked `<LessonStudio>` chrome pushing it down.
2. Below the fold (or via section tabs), learner switches cleanly between:
   - **Lessons & Review:** Book 5 unit curriculum rows with clear progress cues and `Read / Write / Quiz` shortcuts.
   - **Books 1–5 Studio:** Token-unified `LessonStudio` panel integrated inside `Dashboard` (accessible via a tab or toggle) for quick 4-mode access (`Reader / Write / Listen / Quiz`) across all 60 lessons.
   - **Progress & Series:** Four Strands balance + upgraded **Book Library** with authentic 《中文》 covers and `Continue Learning` / `Start Learning` CTAs.

### Workflow B — Distraction-Free Reading (`Reader`)
1. Learner opens a lesson via a single compact `LessonPicker` workspace bar (`Prev · Lesson dropdown/popover · Next`) paired with register tabs (`课文 / 对话 / 阅读 / 成人对话`), reclaiming ~95px of vertical reading height.
2. Direct `Write` and `Quiz` quick-links in the workspace bar allow jumping straight to the same lesson in Hanzi Lab or Assessments without navigating through the sidebar.
3. Clicking any word in the passage opens the enriched `WordInspector` (desktop sticky margin column / mobile bottom sheet) showing Hanzi, Pinyin + audio, **POS badge**, **English definition**, **Khmer definition** (when available), **contextual meaning**, tone sandhi, FSRS actions (`Add to review` / `Mark known`), Books 1–4 origins, components, and an **interactive clickable example sentence**.
4. When no token is selected on desktop, the sticky right margin renders a calm **Lesson Quick-Reference** (`生字` / `词语` quick tabs) so learners can scan vocabulary beside the passage without scrolling to the page bottom.

### Workflow C — Focused Zero-Scroll Writing Workspace (`Hanzi Lab`)
1. On desktop (`shell-desktop` + `@[860px]`), Stroke Lab renders inside a **viewport-locked split-panel workspace** (`h-[calc(100dvh-var(--safe-top)-var(--safe-bottom)-2rem)] max-h-[960px] overflow-hidden`), eliminating outer page vertical scrolling at `1280×800` and `1440×900`.
2. **Left Rail (`CharacterRail`):** Independently scrollable, with a desktop **Collapse / Expand toggle** persisted in `localStorage` (`zhongwen5-hanzi-rail-collapsed`) so the writing canvas and sentence pane expand smoothly when collapsed.
3. **Center Desk (Calligraphy 米字格):** Fluid square canvas (`--canvas-desk-size`), compact inline header combining active character, pinyin, audio, **Pencil Only** icon toggle, and **Hand** toggle, followed immediately by `Trace / Ghost / Recall`, `Animate / Practice / Hint / Clear`, and a single compact status line — 100% visible without scrolling.
4. **Right Contextual Pane (`Words & 造句` | `Components & Pinyin`):** Independently scrollable pane (`overflow-y-auto overscroll-contain`). Houses compound chips, active word card, **`InteractiveSentence`** example sentence with seamless inline/popover word lookup, compact `造句` composer, and collapsible `Saved 造句` disclosure (default collapsed when > 1 item or compact expandable list) so nothing clips off-screen.
5. On mobile/narrow tablets, natural vertical page scrolling + `Write / Details / Words` tab bar are preserved with `44px+` touch targets and keyboard inset clearance.

### Workflow D — Interactive Example Sentences (Platform-Wide)
1. Every example sentence rendered in `HanziLabPage` (`Words & 造句`, `Word Web`, `Polyphones`), `WordInspector`, `ReaderPage` (reference `句子` tab), `WorkshopPage` (grammar examples), `ReviewPage` (flashcard **back** only — never spoiling the prompt front), and `LessonStudio` uses `InteractiveSentence`.
2. Multi-character Chinese words are segmented accurately (e.g. `我有个好主意：像曹冲称象那样，切成小块，一块一块算出来就行了！` segments into meaningful words including `有个` or `有`/`个`, `主意`, `曹冲`, `称象`, `那样`, `切成`, `小块`, `一块`, `算出来`, `就行`, `了` — never blindly splitting compounds into isolated characters).
3. Clicking any word highlights it in-place (`--surface-selected` + subtle ring) and displays `WordDefinitionPopover` with:
   - Simplified (+ Traditional if different) characters
   - Tone-colored Pinyin + pronunciation audio button
   - Part of Speech (`pos`) pill
   - English definition
   - Khmer definition (`km`, rendered only when present)
   - Contextual meaning (when context differs from dictionary gloss or explains usage in the sentence)
   - Curriculum provenance / `Open in Hanzi Lab` link (if in Book 5)
   - FSRS Save button (`Add to review` / `In Review` / `Add constituent chars to review`)
4. Clicking another word swaps the highlight and popover content immediately without closing the workspace or losing scroll position. `Escape`, clicking outside, or re-clicking the active word dismisses it.

### Workflow E — Visual Book Library (`Dashboard`, `Assessments`, `Foundations`)
1. Learner views a consistent responsive grid of authentic 《中文》 book cover cards (`5:7` portrait aspect ratio, zero distortion).
2. Each card presents: **Book cover** (with automatic editorial fallback if missing/failed), **HSK / difficulty badge** (`HSK 1`, `HSK 1-2`, `HSK 2`, `HSK 2-3`, `HSK 3`), **Chinese & English title**, **learning progress bar + metric**, and a bottom-aligned **`Continue Learning`** (when `completed > 0`) or **`Start Learning`** (when `completed === 0`) button.
3. On `QuizPage`, the compact `variant="tabs"` switcher displays crisp mini cover thumbnails alongside volume labels while retaining full keyboard roving-tabindex navigation.

---

## 5. Proposed Component Architecture

```mermaid
flowchart TD
  subgraph Data["Structured Curriculum & Lexicon Layer"]
    BC["bookCatalog.ts (coverSrc, hskBadge, difficultyLabel)"]
    VL["wordLexicon.ts (Trie + Map singleton)"]
    EWL["exampleWordLexicon.ts (pos, en, km?, contextNote?)"]
    CURR["curriculum.ts / prereqsBooks1to4.ts / zhongwenBridge.ts"]
    HWS["hanziWordSentences.ts (+ optional tokens[])"]
    SEG["chineseSegmenter.ts (FMM Trie + target lock + Intl.Segmenter)"]
    CURR --> VL
    EWL --> VL
    VL --> SEG
    HWS --> SEG
  end

  subgraph SharedUI["Reusable Design System & Feature Components"]
    SKEL["ui/Skeleton.tsx"]
    BCI["BookCoverImage.tsx (5:7 WebP + fallback)"]
    BSS["BookSeriesShelf.tsx (cards & thumbnail tabs)"]
    IS["study/InteractiveSentence.tsx"]
    WDP["study/WordDefinitionPopover.tsx (inline / floating / Sheet)"]
    LP["LessonPicker.tsx (+ compactBar popover mode)"]
    CR["study/CharacterRail.tsx (+ collapsible desktop rail)"]
    SKEL --> BCI
    BCI --> BSS
    BC --> BSS
    SEG --> IS
    IS --> WDP
  end

  subgraph Pages["Redesigned Learning Workspaces"]
    APP["App.tsx (no stacked legacy LessonStudio)"]
    DASH["Dashboard.tsx (Today + Books 1–5 Studio + Book Library)"]
    LS["LessonStudio.tsx (token-migrated, InteractiveSentence)"]
    READ["ReaderPage.tsx (+ Quick-Ref idle margin & enriched WordInspector)"]
    HL["HanziLabPage.tsx (viewport-locked desktop split workspace)"]
    QUIZ["QuizPage.tsx (cover switcher)"]
    DIAG["DiagnosticPage.tsx (Books 1–4 cover cards)"]
    WS["WorkshopPage.tsx (interactive grammar examples)"]
    REV["ReviewPage.tsx (interactive back-face examples)"]
    APP --> DASH
    DASH --> LS
    DASH --> BSS
    LP --> READ
    LP --> HL
    CR --> HL
    IS --> HL
    IS --> READ
    IS --> WS
    IS --> REV
    IS --> LS
    WDP --> READ
    BSS --> QUIZ
    BSS --> DIAG
  end
```

---

## 6. Exact Files to Create or Modify

### 6.1 Files to Create (10 code/test files + 5 generated WebP assets)
| File Path | Purpose | Risk |
|---|---|---|
| `scripts/extract-book-covers.py` | Renders page 1 of all 5 local reference PDFs to uniform `420×588` (5:7) portrait WebP covers (`public/covers/book-1.webp`..`book-5.webp`, quality 84, method 6) | Low |
| `public/covers/book-1.webp` .. `book-5.webp` | Optimized authentic 《中文》 Books 1–5 cover images (~25–45 KiB each, ~175 KiB total) | Low |
| `src/components/ui/Skeleton.tsx` | Calm shimmer loading placeholder (`prefers-reduced-motion` safe, no `animate-pulse`) | Low |
| `src/components/BookCoverImage.tsx` | Aspect-locked `5:7` cover renderer with `loading="lazy"`, `decoding="async"`, skeleton fade-in, and automatic editorial typographic fallback on missing/errored image | Low |
| `src/data/exampleWordLexicon.ts` | Curated multi-character vocabulary entries for example sentences & high-frequency words (`pos`, `en`, optional verified `km`, optional `contextNote`), covering all words in `COMPOUND_EXAMPLE_SENTENCES` and Book 5 grammar/key examples | Low |
| `src/data/wordLexicon.ts` | Cached singleton Trie + Map merging `VOCAB_BY_WORD`, `ALL_HANZI` compounds/characters, `EXAMPLE_WORD_LEXICON`, `PREREQS_CATALOG`, and `BOOK1_TO_4_GLOSSARY` with strict precedence | Low |
| `src/lib/chineseSegmenter.ts` | Pure Node-safe Forward Maximum Matching (FMM) segmenter honoring `targetWord` lock, optional `preTokens?: TextToken[]` passthrough, `Intl.Segmenter('zh-Hans')` fallback, and `pinyin-pro` reading fallback | Low |
| `src/components/study/WordDefinitionPopover.tsx` | Contextual word card supporting `inline` (docked below sentence), `floating` (collision-aware desktop popover), and mobile `Sheet` via existing `Sheet.tsx`; displays Hanzi, Traditional, Pinyin + Audio, POS, English, optional Khmer, contextual meaning, curriculum link, and safe FSRS enrollment | Low |
| `src/components/study/InteractiveSentence.tsx` | Clickable multi-character Chinese sentence component highlighting target word + active clicked word, seamless word-to-word swap, keyboard arrow/Escape navigation, and sentence playback trigger | Low |
| `tests/interactive-sentences.test.mjs` | Automated unit & contract tests for multi-char segmentation, target-word lock, Image 5 exact sentence, POS/English/Khmer schema, polyphone accuracy, and `LEXEME_MAP` FSRS safety | Low |
| `tests/book-library.test.mjs` | Automated tests verifying all 5 WebP cover assets exist with valid `RIFF`/`WEBP` headers and 5:7 aspect ratio, `bookCatalog.ts` cover metadata, `BookCoverImage` fallback, and `BookSeriesShelf` invariants | Low |

### 6.2 Files to Modify (17 files, all verified in repo)
| File Path | Planned Change | Risk |
|---|---|---|
| `src/index.css` | Add `--workspace-bar-h`, `--workspace-pane-gap`, `--canvas-desk-size`, `--shadow-book-cover` (light & dark), `.skeleton-shimmer` keyframes (disabled in `prefers-reduced-motion`), and `.interactive-word-token` styling | Low |
| `src/components/ui/index.ts` | Export `Skeleton` and `SkeletonProps` | Low |
| `src/data/bookCatalog.ts` | Extend `BookVolumeMeta` with `coverSrc`, `coverAlt`, `coverWidth`, `coverHeight`, `difficultyLabel` | Low |
| `src/components/BookSeriesShelf.tsx` | Upgrade `variant="cards"` to authentic cover-card library grid (cover + HSK badge + title + progress line + bottom-pinned `Continue Learning` / `Start Learning` CTA) and `variant="tabs"` to compact cover-thumbnail switcher while keeping `@container`, `@[840px]:grid-cols-5`, `@[680px]:grid-cols-4`, and roving tabindex | Low |
| `src/lib/hanziWordSentences.ts` | Include optional `tokens?: TextToken[]` on `WordExampleSentence` when sourced from `LessonData` sentences | Low |
| `src/components/LessonPicker.tsx` | Add optional `layout="bar"` (single-row compact dropdown/popover bar) to reclaim ~95px vertical height in Reader & Hanzi Lab while preserving default unit-tab mode and mobile Prev/Select/Next | Medium |
| `src/components/study/CharacterRail.tsx` | Add optional desktop `collapsed` + `onToggleCollapsed` prop with compact rail toggle and denser desktop tile padding | Medium |
| `src/pages/HanziLabPage.tsx` | Viewport-locked desktop split workspace (`Stroke Lab`), fluid `--canvas-desk-size` canvas, inline header pen/hand toggles, collapsible `Saved 造句` disclosure, replace static `renderHighlightedWord()` with `InteractiveSentence` in `Words & 造句`, `Word Web`, and `Polyphones`; preserve all `tests/core.test.mjs` invariants | Medium |
| `src/components/study/WordInspector.tsx` | Add POS badge, optional Khmer definition line, contextual meaning distinction, and `InteractiveSentence` for example sentence | Medium |
| `src/pages/ReaderPage.tsx` | Use compact `LessonPicker` bar, add `Write` / `Quiz` lesson quick-links, show default `Lesson Quick-Ref` (`生字`/`词语`) in idle right margin inspector, wire `InteractiveSentence` in `句子` reference tab and `WordInspector` | Medium |
| `src/App.tsx` | Remove top-level `<LessonStudio />` prepend above `<Dashboard />` (line 837); pass `onRefreshData` and navigation handlers cleanly to `Dashboard` | Medium |
| `src/pages/Dashboard.tsx` | Integrate token-unified `LessonStudio` cleanly inside Dashboard (as a dedicated `Books 1–5 Studio` view/panel, preserving `Lessons & Review` and `Progress & Series` tabs + all `tests/core.test.mjs` invariants) and surface upgraded cover-card `BookSeriesShelf` | Medium |
| `src/components/LessonStudio.tsx` & `src/components/LessonStudio.css` | Replace hardcoded `#fbf7ed`/`#a33826`/`#282823`/`Georgia` styles with 3-layer design tokens from `src/index.css`; integrate `InteractiveSentence` for reading lines and cover thumbnails for book selector | Low |
| `src/pages/QuizPage.tsx` | Pass `progressByBook` + action labels into upgraded `BookSeriesShelf` (`variant="tabs"` with thumbnails) | Low |
| `src/pages/DiagnosticPage.tsx` | Pass action labels into upgraded Books 1–4 `BookSeriesShelf` (`variant="cards"` with covers) | Low |
| `src/pages/WorkshopPage.tsx` & `src/pages/ReviewPage.tsx` | Upgrade static grammar example sentences (`WorkshopPage`) and flashcard-back example sentences (`ReviewPage`) to `InteractiveSentence`; keep flashcard fronts strictly non-spoiling | Medium |
| `vite.config.ts`, `vercel.json`, `package.json`, `scripts/verify-corpus.mjs` | Add `/covers/` Workbox `CacheFirst` rule (`covers-cache-v1`), `navigateFallbackDenylist` entry, immutable Vercel header, register new test files in `package.json` `"test"`, and validate covers + lexicon entries in `scripts/verify-corpus.mjs` | Low |

---

## 7. Database Schema Changes

**No Dexie (`zhongwen5-studio-db` v4) or Supabase (`001_init_sync.sql`, `002_safe_incremental_sync.sql`) schema changes are required.** All existing tables, migrations, RLS policies, LWW triggers, and backup schemas remain 100% untouched.

### Critical `LEXEME_MAP` & Orphan-Prevention Rule (Review Saving)
- `src/lib/db.ts` (`enrollLexemeIfMissing` and `migrateOrphanLexemeRecords`) enforces that every saved `studyRecords.lexemeId` exists in `LEXEME_MAP` (otherwise records are quarantined on reload).
- Therefore, when a student clicks **Add to review** inside `WordDefinitionPopover`:
  1. If `resolveLexemeId(segment.text, segment.lexemeId)` resolves to an existing `LEXEME_MAP` key (all Book 5 `vocab`, Book 5 `hanzi`, and all 597 Books 1–4 `prereq` characters `p-<char>`), enroll that exact canonical ID directly via `enrollLexemeIfMissing(id, { requestReview: true })`.
  2. If the clicked word is a multi-character compound **not** directly keyed in `LEXEME_MAP` (e.g., `算出来`), resolve its constituent Hanzi via `resolveCharacterLexemeId(ch)` into `constituentLexemeIds`. The button clearly labels what will be saved (e.g., `Add 算 · 出 · 来 to review`) and enrolls each un-enrolled constituent canonical ID. Never insert unmapped IDs into `studyRecords`.
- **UI Preference Persistence:** Desktop `CharacterRail` collapsed state stores strictly in `localStorage` (`zhongwen5-hanzi-rail-collapsed`), matching `SIDEBAR_STORAGE_KEY` in `Layout.tsx`, avoiding any `AppSettings` or cloud-sync payload changes.

---

## 8. API & Data Contracts

No backend REST/RPC endpoints change. All new contracts are strongly typed frontend data structures:

```ts
// 1. src/data/bookCatalog.ts — Extended BookVolumeMeta
export interface BookVolumeMeta {
  // ...existing fields preserved unchanged...
  coverSrc: string;        // e.g. '/covers/book-1.webp'
  coverAlt: string;        // e.g. 'Zhongwen Book 1 Revised Edition textbook cover'
  coverWidth: number;      // 420
  coverHeight: number;     // 588 (exact 5:7 portrait ratio)
  difficultyLabel: string; // e.g. 'Beginner · HSK 1'
}

// 2. src/lib/hanziWordSentences.ts — Optional pre-tokenized passthrough
export interface WordExampleSentence {
  // ...existing fields preserved unchanged...
  tokens?: TextToken[];
}

// 3. src/data/exampleWordLexicon.ts & src/data/wordLexicon.ts
export interface LexiconEntry {
  word: string;
  traditional?: string;
  pinyin: string;
  tones: ToneNum[];
  pos: string;            // e.g. 'noun', 'verb', 'adjective', 'phrase', 'proper noun'
  en: string;             // English definition
  km?: string;            // Optional Khmer definition (rendered only when populated)
  contextNote?: string;   // Optional contextual/grammatical note
  lexemeId?: string;      // Canonical LEXEME_MAP key if directly enrolled
  source: 'book5-vocab' | 'book5-hanzi' | 'book1-4' | 'example-lexicon' | 'fallback';
}

// 4. src/lib/chineseSegmenter.ts
export interface SegmentedWord {
  key: string;                    // Unique within sentence: `${index}-${text}`
  text: string;
  traditional?: string;
  pinyin: string;
  tones: ToneNum[];
  sandhi?: string;
  pos: string;
  en: string;
  km?: string;                    // Populated only when verified Khmer exists
  contextualMeaning?: string;     // Context-specific gloss when distinct from `en`
  lexemeId?: string;              // Direct LEXEME_MAP id if present
  constituentLexemeIds: string[]; // Canonical per-char LEXEME_MAP fallbacks
  isTarget: boolean;              // Matches highlighted targetWord
  isPunct: boolean;
  source: LexiconEntry['source'] | 'pre-tokenized' | 'punct';
}

export interface SegmentSentenceOptions {
  targetWord?: string;
  preTokens?: TextToken[];
  lessonId?: string;
}

// 5. src/components/BookCoverImage.tsx
export interface BookCoverImageProps {
  src?: string;
  alt: string;
  titleZh: string;
  titleEn: string;
  hskBadge: string;
  accentVar: string;
  softVar: string;
  textVar: string;
  size?: 'card' | 'thumb';
  priority?: boolean;
  className?: string;
}

// 6. src/components/study/WordDefinitionPopover.tsx
export interface WordDefinitionPopoverProps {
  segment: SegmentedWord;
  scriptMode: ScriptMode;
  toneColors: boolean;
  voiceGender: VoiceGender;
  recordMap: Map<string, StudyRecord>;
  displayMode: 'inline' | 'floating' | 'sheet';
  anchorEl?: HTMLElement | null;
  onRefreshData: () => void;
  onOpenInHanziLab?: (char: string, lessonId: string) => void;
  onClose: () => void;
}

// 7. src/components/study/InteractiveSentence.tsx
export interface InteractiveSentenceProps {
  sentence: string;
  targetWord?: string;
  preTokens?: TextToken[];
  lessonId?: string;
  scriptMode?: ScriptMode;
  toneColors?: boolean;
  voiceGender?: VoiceGender;
  records?: StudyRecord[];
  onRefreshData?: () => void;
  popoverMode?: 'inline' | 'floating';
  showPinyin?: boolean;
  sentencePinyin?: string;
  translation?: string;
  showAudioButton?: boolean;
  onOpenInHanziLab?: (char: string, lessonId: string) => void;
  className?: string;
}
```

---

## 9. Incremental Implementation Sequence (Stage 2 — DeepSeek 1214)

Execute sequentially; verify each step before advancing to the next.

1. **Step 2.1 — Design System Foundation & Loading Primitives**
   - Files: `src/index.css`, `src/components/ui/Skeleton.tsx`, `src/components/ui/index.ts`.
   - Deliver: Workspace geometry tokens, `--shadow-book-cover`, `.skeleton-shimmer`, `.interactive-word-token`, `Skeleton` component export.
   - Verify: `npm run build && npm test`.

2. **Step 2.2 — Authentic Book Cover Asset Pipeline & Book Library**
   - Files: `scripts/extract-book-covers.py`, `public/covers/book-{1..5}.webp`, `src/data/bookCatalog.ts`, `src/components/BookCoverImage.tsx`, `src/components/BookSeriesShelf.tsx`, `vite.config.ts`, `vercel.json`, `tests/book-library.test.mjs`.
   - Deliver: Uniform `420×588` 5:7 WebP covers extracted via `py scripts/extract-book-covers.py` (using exact page 1 render + LANCZOS resize + WebP quality 84), resilient fallback cover component, upgraded cover cards (HSK badge + title + progress + bottom-pinned CTA) and cover-thumbnail tabs, Workbox `/covers/` caching.
   - Verify: `node --test tests/book-library.test.mjs && npm test && npm run build`.

3. **Step 2.3 — Structured Multi-Character Lexicon & Segmentation Engine**
   - Files: `src/data/exampleWordLexicon.ts`, `src/data/wordLexicon.ts`, `src/lib/chineseSegmenter.ts`, `src/lib/hanziWordSentences.ts`, `tests/interactive-sentences.test.mjs`.
   - Deliver: Trie-based FMM segmenter with `targetWord` lock + `preTokens` passthrough + `Intl.Segmenter` fallback, complete curated entries for Book 5 example sentences (including Image 5 sentence `我有个好主意：像曹冲称象那样，切成小块，一块一块算出来就行了！`), optional `km` field ready for Khmer glosses, `LEXEME_MAP`-safe constituent ID resolution.
   - Verify: `node --test tests/interactive-sentences.test.mjs && npm run verify`.

4. **Step 2.4 — Reusable Interactive Sentence & Word Popover Components**
   - Files: `src/components/study/WordDefinitionPopover.tsx`, `src/components/study/InteractiveSentence.tsx`.
   - Deliver: Clickable tokens, target + selection highlight, inline/floating desktop popover + mobile `Sheet`, audio pronunciation trigger, POS/English/optional Khmer/contextual meaning, safe FSRS enrollment, Escape & arrow-key support, seamless word-to-word swap.
   - Verify: `npm run build && npm test`.

5. **Step 2.5 — Focused Zero-Scroll Hanzi Lab & Reader Workspace Upgrades**
   - Files: `src/components/LessonPicker.tsx`, `src/components/study/CharacterRail.tsx`, `src/pages/HanziLabPage.tsx`, `src/components/study/WordInspector.tsx`, `src/pages/ReaderPage.tsx`.
   - Deliver: Compact single-row `LessonPicker` workspace bar, collapsible desktop `CharacterRail`, viewport-locked desktop Stroke Lab with fluid canvas & inline pen/hand toggles, collapsible `Saved 造句`, Reader idle margin `Lesson Quick-Ref` + `Write`/`Quiz` shortcuts + enriched `WordInspector` (POS, optional Khmer, contextual meaning, clickable example sentence), `InteractiveSentence` integrated throughout.
   - Verify: `npm test && npm run build` (strictly keeping all `tests/core.test.mjs` and `tests/redesign-ui.test.mjs` assertions green).

6. **Step 2.6 — Unified Dashboard, Token-Migrated `LessonStudio` & Cross-App Integration**
   - Files: `src/App.tsx`, `src/pages/Dashboard.tsx`, `src/components/LessonStudio.tsx`, `src/components/LessonStudio.css`, `src/pages/QuizPage.tsx`, `src/pages/DiagnosticPage.tsx`, `src/pages/WorkshopPage.tsx`, `src/pages/ReviewPage.tsx`.
   - Deliver: Remove `<LessonStudio>` prepend from `App.tsx` and integrate the token-migrated `LessonStudio` cleanly inside `Dashboard.tsx`; wire cover-card `BookSeriesShelf` across `Dashboard`, `QuizPage`, `DiagnosticPage`; wire `InteractiveSentence` in `WorkshopPage` grammar examples, `ReviewPage` card backs (never fronts), and `LessonStudio` reading lines.
   - Verify: `npm test && npm run build`.

7. **Step 2.7 — Corpus Verification, Test Registration & Final Build Gate**
   - Files: `package.json`, `scripts/verify-corpus.mjs`.
   - Deliver: Register `tests/interactive-sentences.test.mjs` and `tests/book-library.test.mjs` in `package.json` `"test"` script; add cover file & lexicon schema checks in `scripts/verify-corpus.mjs`.
   - Verify: `npm run verify && npm test && npm run build`.

*(Followed by Stage 3 — Astra 6.3 git diff & security audit, and Stage 4 — Final E2E walkthrough across desktop/tablet/mobile, light/dark themes, and deploy check.)*

---

## 10. Dependency Requirements & Compatibility Analysis

- **New npm dependencies:** **None.** Reuses React 19, Tailwind v4, `lucide-react`, `pinyin-pro`, `hanzi-writer`, `dexie`, `ts-fsrs`, and `vite-plugin-pwa`.
- **Asset Generation Tooling (local dev only):** `py` + `pymupdf` + `Pillow` (already verified installed; matches `scripts/extract-illustrations.py`). Not required at runtime or in CI/Vercel builds because extracted WebP files are committed to `public/covers/`.
- **Cover Licensing & Portability Note:** Covers are extracted from the owner's local Jinan University Press 《中文》(修订版) reference PDFs for personal/educational use, matching the existing `public/illustrations/` convention. `BookCoverImage` supports drop-in replacement with licensed/custom imagery or pure editorial fallback cards with zero code changes.
- **Browser & Platform Compatibility:**
  - `Intl.Segmenter` is strictly optional behind `typeof Intl !== 'undefined' && 'Segmenter' in Intl`; deterministic FMM Trie handles 100% of curated lexicon matches in all browsers and Node.
  - Uses `100dvh` (not `100vh`), container queries (`@container`), `overscroll-contain`, `touch-action: manipulation`, and `prefers-reduced-motion` fallbacks for iOS Safari / iPadOS / Chromium / Firefox.

---

## 11. Risk Classification

| Risk Tier | Scope | Owner / Guardrail |
|---|---|---|
| **Low** | CSS tokens, `Skeleton`, `extract-book-covers.py`, `public/covers/*.webp`, `BookCoverImage`, `BookSeriesShelf`, `exampleWordLexicon.ts`, `wordLexicon.ts`, `chineseSegmenter.ts`, `WordDefinitionPopover`, `InteractiveSentence`, `LessonStudio.css`, new tests | Stage 2 (DeepSeek 1214) |
| **Medium** | `LessonPicker`, `CharacterRail`, `HanziLabPage`, `ReaderPage`, `WordInspector`, `Dashboard`, `App.tsx` (only removing `<LessonStudio>` prepend + passing props), `QuizPage`, `DiagnosticPage`, `WorkshopPage`, `ReviewPage`, `vite.config.ts`, `vercel.json`, `scripts/verify-corpus.mjs` | Stage 2 (DeepSeek 1214) with strict invariant preservation + Stage 3 Audit |
| **High (Off-Limits in Stage 2)** | `src/lib/supabaseSync.ts`, `src/lib/syncCoordinator.ts`, `src/lib/syncMerge.ts`, `supabase/migrations/*`, `src/lib/fsrs.ts`, `src/lib/db.ts` schema v4 / migrations, `src/App.tsx` `ConfirmAction` account-adoption flow, `src/lib/backupCrypto.ts`, `src/lib/examPolicy.ts`, `src/components/StrokeQuizCanvas.tsx` exam mode | **DO NOT MODIFY** in Stage 2; any needed change escalates to Stage 3 (Astra 6.3) |

---

## 12. Testing Strategy & Preserved Test Invariants

### 12.1 Mandatory Existing Source Invariants (Do Not Break)
Existing static-contract tests in `tests/core.test.mjs` and `tests/redesign-ui.test.mjs` assert the following exact patterns:
- **`Dashboard.tsx`:** Keep `sr-only shell-desktop:not-sr-only`, `grid-cols-2 sm:grid-cols-4`, `id="book5-curriculum"`, `ariaLabel="Dashboard sections"`, `Lessons & Review` / `Progress & Series`, CSS hiding (`dashboardView === 'progress' ? '' : 'hidden'` & `dashboardView === 'lessons' ? '' : 'hidden'`), `setDashboardView('lessons')` before scrolling to `#book5-curriculum` when Book 5 is clicked, `getLessonIllustrations`, and `transition-[color,transform]`.
- **`BookSeriesShelf.tsx`:** Keep `@container`, `@[840px]:grid-cols-5`, `@[680px]:grid-cols-4`, and **no** `md:grid-cols-5` / `md:min-w-0`.
- **`HanziLabPage.tsx`:** Keep `@[860px]:grid-cols-12`, `@[860px]:col-span-4`, `@[860px]:col-span-5`, `@[340px]:grid-cols-4`, `@[860px]:max-h-[calc(100dvh-9.5rem)] overflow-y-auto overscroll-contain pr-1 space-y-2`, `grid grid-cols-3 gap-1 w-full sm:w-auto`, single `id="hanzi-pinyin-input"`, single `id="hanzi-preview-zaoju-input"`, `desktopRightTab` CSS toggle (`'preview' | 'details'`), `contrastView` (`'quiz' | 'reference'`), `DisclosureRow` for `All Lesson Compounds · 本课词语网`, no `min-h-[32px]`, and `GuidedHanziSession` / `StrokeGuideOverlay` / `--mastery-gold-border` hooks.
- **`ReaderPage.tsx`:** Keep `compact` on `LessonPicker`, `showPy || isSelected`, `group-focus-visible:opacity-100`, `DisclosureRow` titled `"Lesson reference"` wrapping `"End-of-lesson reference sheet"`, `restoreFocusRef={aaTriggerRef}`, `editorial-sheet`, `rec.abort()`, `'Stop listening'`, `asrRunRef.current === runId`.
- **`QuizPage.tsx` & `ReviewPage.tsx`:** Keep single `<ExamQuestionMap`, `isHskMockQuiz()`, `examMode={examMode}`, `showSideStrokePad` mutual exclusivity, and keyboard-inset bottom bar lifts.
- **`App.tsx`:** Keep non-dismissible `ConfirmAction` guest-data adoption flow and `ready`-gated `theme-transitioning`.
- **Forbidden Patterns Sweep (enforced by tests across redesigned files):**
  - No sub-11px text classes (`text-[10px]`, `text-[11px]`, `text-[0.625rem]`, etc.)
  - No `animate-pulse`
  - No `transition-all` or `transition: all`
  - No `scale(0)`

### 12.2 New Automated Tests
1. **`tests/interactive-sentences.test.mjs`:**
   - Image 5 exact sentence (`我有个好主意：像曹冲称象那样，切成小块，一块一块算出来就行了！`) segments multi-character words accurately (`主意`, `曹冲`, `称象`, `那样`, `切成`, `小块`, `一块`, `算出来`, `就行`), never splitting them into isolated characters.
   - `targetWord` boundary lock always produces an exact `isTarget: true` segment.
   - Pre-tokenized `TextToken[]` passthrough preserves exact Reader Pinyin, tones, and `sandhi`.
   - Every returned non-punct segment contains non-empty `pinyin`, `pos`, and `en`; `km` is omitted/undefined unless actually populated.
   - Polyphone compounds resolve accurately (`有空` → `yǒu kòng`, `银行` → `yín háng`, `找到` / `找得到` → `zhǎo de dào`).
   - All `lexemeId` and `constituentLexemeIds` resolve cleanly inside `LEXEME_MAP` (zero orphan IDs).
2. **`tests/book-library.test.mjs`:**
   - `public/covers/book-1.webp` through `book-5.webp` exist, are non-empty, have valid `RIFF`/`WEBP` signatures, and exact `420×588` (5:7) dimensions.
   - Every `BookVolumeMeta` entry in `ZHONGWEN_BOOK_VOLUMES` declares valid `coverSrc`, `coverAlt`, `coverWidth`, `coverHeight`, `hskBadge`, and `difficultyLabel`.
   - `BookCoverImage` uses `loading="lazy"`, `decoding="async"`, `aspect-[5/7]`, and renders an editorial fallback on `onError` or missing `src`.
   - `BookSeriesShelf` renders `Continue Learning` / `Start Learning` CTAs and preserves all container-query invariants.

### 12.3 Cross-Device QA Checklist (Stage 4)
- Viewports: `1440×900` (desktop), `1280×800` (laptop), `1024×768` / `768×1024` (tablet), `390×844` (phone).
- Themes: Paper light + Ink dark (check contrast, book-cover shadows, popover clarity, tone colors).
- Interactions: Click multiple words in sequence inside an example sentence without closing; press `Escape` to close; add word to review and reload to verify zero quarantine notices; collapse/expand `CharacterRail` and confirm persistence; simulate broken cover URL to confirm graceful fallback; test offline PWA caching for `/covers/*.webp`.

---

## 13. Acceptance Criteria & Rollback Considerations

### 13.1 Acceptance Criteria
| Area | Criterion | Verification Method | Pass Bar |
|---|---|---|---|
| **Images 1 & 2 — Learning Interface** | Clean unified Today Dashboard (no legacy stacked `<LessonStudio>` clash); Books 1–5 4-mode access aligned to 3-layer tokens | Visual inspection (`1440×900`, `1280×800`, `390×844`) + `npm test` | Zero hardcoded `#fbf7ed`/`Georgia` styles; Today hero & 4-step path visible above the fold; all 60 lessons reachable in ≤2 clicks |
| **Image 3 — Reader** | Compact single-row workspace bar, direct `Write`/`Quiz` shortcuts, useful idle margin panel, enriched `WordInspector` | Visual walkthrough + `tests/redesign-ui.test.mjs` | Header chrome reduced by ≥80px; POS/Pinyin/English/optional Khmer/contextual meaning & interactive example sentence visible in inspector |
| **Image 4 — Focused Workspace** | Zero outer vertical scroll in desktop Stroke Lab; collapsible `CharacterRail`; bounded scrollable right pane | Chrome check at `1280×800` & `1440×900` | Calligraphy desk, `Trace/Ghost/Recall`, `Animate/Practice/Hint/Clear`, and status line 100% visible without scrolling; `Saved 造句` never clipped |
| **Image 5 — Interactive Sentences** | Multi-character clickable Chinese words across platform with full definition popover & safe FSRS save | `tests/interactive-sentences.test.mjs` + interactive click-through | All words clickable; multi-char compounds intact; highlight active word; swap word-to-word without closing; audio + FSRS enrollment produce zero orphan/quarantine records |
| **Image 6 — Book Library** | 5 authentic 《中文》 5:7 covers with HSK badge, progress, Continue/Start CTA, graceful fallback | `tests/book-library.test.mjs` + broken-image test | 5 valid WebP covers in `public/covers/`; zero broken links or stretched ratios; clean editorial fallback on error; bottom-aligned CTAs |
| **Design System & Accessibility** | Token compliance, 44px touch targets, keyboard focus, reduced motion, no forbidden patterns | `npm test` + manual keyboard/dark-mode check | Zero sub-11px text, zero `animate-pulse`, zero `transition-all`, zero `scale(0)`; all interactive controls `>=44px` |
| **Zero Regressions** | Full verification pipeline green | `npm run verify && npm test && npm run build` | 113 baseline tests + 2 new suites all pass; clean `tsc -b` + `vite build`; Dexie/Supabase untouched |

### 13.2 Rollback Considerations
- **Safe Baseline:** Commit `e4f0591` on `main` is the clean rollback anchor.
- **No Destructive Migrations:** Because Dexie v4, Supabase SQL migrations, RLS policies, and backup schemas remain untouched, rolling back any UI or asset step requires zero data recovery.
- **Atomic Commits:** Stage 2 executes in 7 discrete steps; any individual step can be cleanly reverted (`git revert <commit>` or `git checkout e4f0591 -- <paths>`).
- **Independent Cover Assets:** `public/covers/*.webp` can be swapped or removed without crashing `BookSeriesShelf` because `BookCoverImage` automatically renders the editorial fallback cover.
