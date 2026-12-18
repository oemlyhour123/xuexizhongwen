# UX/UI Learning Audit — Zhongwen Book 5 Studio

**Baseline audited:** commit `b551b59552024c3772a206eea26ad032a914bfa2` (`b551b59`). All file:line citations below refer to git blobs at that commit, read-only. The audit does not include uncommitted working-tree changes from parallel work.

**Scope:** the tracked web app under `src/` (54 files: 53 authored source files plus `src/vite-env.d.ts`), `index.html`, `public/manifest.webmanifest`, and existing docs; reviewed against the installed UX/UI skill criteria (`unslop-anything` deterministic detector, `emil-design-eng`, `mobile-native`, `impeccable`, `ui-ux-pro-max`) and the three requested reference UX directions.

**Boundary:** no `.ts`, `.tsx`, `.css`, `.html`, or test files were edited for this audit. No browser, device, build, typecheck, or test run was performed; findings are static code inspection plus a read-only deterministic scan of baseline blobs.

---

## 1. Executive UX/UI Learning Diagnosis

Zhongwen Book 5 Studio already feels like a **study desk, not a generic SaaS dashboard**. Its strongest asset is a coherent visual identity: rice-paper background `#FAF8F4`, vermilion seal `#C83E2B`, jade `#1F7A5C`, warm amber `#B45309`, and Kaiti display type for Hanzi (`src/index.css:4-24`, `src/index.css:69-71`). The tone-color semantics, visible `:focus-visible` seal ring (`src/index.css:126-130`), calm Review header, and study-specific controls all support learning rather than decoration. That identity should be preserved, not traded for a louder or more generic interface.

The main opportunities are **craft and learning-flow clarity**:

1. **Accessibility semantics are the biggest code-level gap.** The baseline has 14 noticeable findings: 2 clickable `<div>` overlays/panels (`src/components/Layout.tsx:367`, `:371`) and 12 placeholder-only inputs. Beyond the detector, the mobile More drawer and Settings modal have no `role="dialog"`, `aria-modal`, Escape handling, focus trap, or focus restore; navigation items are `<button>` elements rather than real links.
2. **Mobile-native behavior is close, but edge cases remain.** The shell has `viewport-fit=cover`, `100dvh`, 16px form controls, touch-action rules, and safe-area utilities, yet `index.html` lacks `interactive-widget=resizes-content` and `color-scheme`, browser theme color is not synced to the in-app theme setting, and bottom sheets need safe-area testing on notched hardware.
3. **Motion is mostly restrained, but not fully GPU-friendly or preference-safe.** Progress bars animate `width` or `transition-all` (`src/pages/Dashboard.tsx:285`, `src/pages/QuizPage.tsx:1442`, `:1495`, `:1795`); looping `animate-pulse` is not covered by the reduced-motion CSS (`src/pages/QuizPage.tsx:1889`, `src/pages/ReaderPage.tsx:930`); there is no shared `--ease-out` press token.
4. **The requested learning-hub and focus-study patterns are not yet implemented at baseline.** Zero baseline matches exist for `seigaiha`, `Words for Today`, `Learning Path`, or `Focus Mode`. The Dashboard is already a useful study hub with the FSRS queue, Four Strands, unit pills, and lesson cards, but it needs a calmer editorial hierarchy, a progressive Unit 1–4 path, and a concrete “Words for Today” list. The Workshop grammar cards already show pattern/pitfall/examples, but they do not yet have ruby-aligned amber highlights, example audio buttons on the right, a bottom Next CTA, or focused study chrome.

**Deterministic scan total:** 78 raw findings = **14 noticeable + 64 minor** as reported by the detector. Triage: **76 actionable** (14 noticeable + 62 minor) and **2 benign false positives** inside the minor bucket (`src/data/lesson11.ts:204`, `src/pages/QuizPage.tsx:1`). The visual direction should move toward **calm cultural restraint** while making the study loop more direct: rice-paper space, one seal accent per action cluster, Kaiti Hanzi as the hero, minimal chrome during active study, and no generic sparkle/arrow/eyebrow decoration.

---

## 2. Deterministic Code Audit & Complete 78-Finding Triage Table

**Method.** The installed `unslop-anything` detector (`scripts/detect.js`) was applied read-only to the tracked `src/**/*.{ts,tsx,css}` blobs at `b551b59` (54 files scanned; 53 authored files plus `src/vite-env.d.ts`). The raw detector output contains 78 hits. The counts below are the exact baseline results, not projections from the current working tree.

### 2.1 Triage summary

| Rule | Family | Detector severity | Raw hits | Triage | Count after triage |
| --- | --- | --- | --- | --- | --- |
| `placeholder-label` | accessibility | noticeable | 12 | Actionable | 12 |
| `clickable-div` | accessibility | noticeable | 2 | Actionable | 2 |
| `tracked-caps-label` | looks-generated | minor | 24 | Actionable | 24 |
| `em-dash` | copy | minor | 12 | Actionable | 12 |
| `sparkle-icon` | looks-generated | minor | 11 | Actionable | 11 |
| `template-punctuation` | looks-generated | minor | 8 | Actionable | 8 |
| `animate-layout` | motion | minor | 3 | Actionable | 3 |
| `decorative-pulse` | motion | minor | 2 | Actionable | 2 |
| `transition-all` | motion | minor | 1 | Actionable | 1 |
| `status-dot` | looks-generated | minor | 1 | Actionable | 1 |
| `welcome-back` | copy | minor | 1 | Benign, triaged out | 0 |
| `default-lucide` | looks-generated | minor | 1 | Benign, triaged out | 0 |
| **Total** | | **14 noticeable + 64 minor** | **78** | **76 actionable + 2 benign** | **76** |

**Why the two benign hits are excluded:**

- `src/data/lesson11.ts:204` is a translated textbook dialogue line containing greetings (“Hello, Grandpa!” / “Hello, have a seat!”), not a prime-screen “welcome back” UI banner. It should not be rewritten as interface copy; if desired, suppress only the per-line detector rule in config with a comment referencing the dialogue-data context, rather than weakening the rule globally.
- `src/pages/QuizPage.tsx:1` is the opening of the single Lucide import block. It is not an actual Sparkles/feature icon usage; the actual Sparkles usages are separately listed at `:16`, `:1008`, and `:2463`. No code change is needed for the import-header hit itself.

### 2.2 Complete 78-finding triage table

Every raw detector hit is listed below with its exact baseline `file:line`, severity, triage decision, and concrete remediation. The two benign rows are retained in the table so the count reconciles to 78.

| # | Rule (family) | Severity | Triage | Exact file:line | Remediation |
| --- | --- | --- | --- | --- | --- |
| 1 | `clickable-div` (accessibility) | noticeable | Actionable | `src/components/Layout.tsx:367` | Replace backdrop `<div onClick>` with `<button type="button" aria-label="Close study tools">`; give the panel `role="dialog" aria-modal="true"` + labelled heading, focus trap, Escape, and focus restore. |
| 2 | `clickable-div` (accessibility) | noticeable | Actionable | `src/components/Layout.tsx:371` | Make the panel a dialog sibling above the backdrop button; remove the click-to-close `<div>` semantics and `stopPropagation`; add Escape handling and initial focus to the close button. |
| 3 | `placeholder-label` (accessibility) | noticeable | Actionable | `src/components/Layout.tsx:580` | Add a persistent `<label htmlFor>` for the AI endpoint URL; keep the example as placeholder/hint only. |
| 4 | `placeholder-label` (accessibility) | noticeable | Actionable | `src/components/Layout.tsx:588` | Associate a visible label for the AI API key via `<label htmlFor>`; use appropriate password `autocomplete`. |
| 5 | `placeholder-label` (accessibility) | noticeable | Actionable | `src/components/Layout.tsx:595` | Add a persistent label for the AI model field instead of relying on the example placeholder. |
| 6 | `placeholder-label` (accessibility) | noticeable | Actionable | `src/components/Layout.tsx:726` | Label the Supabase magic-link email field and add `autocomplete="email"`; connect any helper text via `aria-describedby`. |
| 7 | `placeholder-label` (accessibility) | noticeable | Actionable | `src/components/Layout.tsx:765` | Add a persistent label for the backup passphrase and link the explanation text with `aria-describedby`. |
| 8 | `placeholder-label` (accessibility) | noticeable | Actionable | `src/components/Layout.tsx:819` | Add a persistent label for the WebDAV endpoint URL. |
| 9 | `placeholder-label` (accessibility) | noticeable | Actionable | `src/components/Layout.tsx:827` | Add a persistent label for the WebDAV username with appropriate `autocomplete`. |
| 10 | `placeholder-label` (accessibility) | noticeable | Actionable | `src/components/Layout.tsx:835` | Add a persistent label for the WebDAV password with appropriate password `autocomplete`. |
| 11 | `placeholder-label` (accessibility) | noticeable | Actionable | `src/pages/DiagnosticPage.tsx:300` | Give the Hanzi/Pinyin/gloss search a visible or visually hidden `<label>` / `aria-label`; keep the placeholder as an example only. |
| 12 | `placeholder-label` (accessibility) | noticeable | Actionable | `src/pages/HanziLabPage.tsx:1013` | Add an explicit label (`<label htmlFor>` or `aria-label`) for the Pinyin answer input; keep the example as a separate hint. |
| 13 | `placeholder-label` (accessibility) | noticeable | Actionable | `src/pages/ReviewPage.tsx:476` | Associate the production Pinyin input with the prompt via `<label htmlFor>` or `aria-labelledby`; keep the format example as placeholder. |
| 14 | `placeholder-label` (accessibility) | noticeable | Actionable | `src/pages/WorkshopPage.tsx:459` | Give the ?? textarea a persistent `<label>` or `aria-label` naming the target word/task. |
| 15 | `animate-layout` (motion) | minor | Actionable | `src/pages/QuizPage.tsx:1442` | Keep width static and animate `transform: scaleX(pct)` with `transition-transform`; update progressbar `aria-valuenow`. |
| 16 | `animate-layout` (motion) | minor | Actionable | `src/pages/QuizPage.tsx:1495` | Replace `transition-[width]` + width style with transform-only `scaleX` on an origin-left fill. |
| 17 | `animate-layout` (motion) | minor | Actionable | `src/pages/QuizPage.tsx:1795` | Replace width transition with `scaleX` on an `origin-left` fill; keep the track?s progressbar attributes in sync. |
| 18 | `decorative-pulse` (motion) | minor | Actionable | `src/pages/QuizPage.tsx:1889` | Replace looping `animate-pulse` with a static active color/icon state or one-shot cue; disable motion under reduced-motion. |
| 19 | `decorative-pulse` (motion) | minor | Actionable | `src/pages/ReaderPage.tsx:930` | Communicate recording via persistent seal surface + Stop icon/text, not infinite `animate-pulse`. |
| 20 | `em-dash` (copy) | minor | Actionable | `src/components/Layout.tsx:433` | Rewrite as two sentences: ?Local-first IndexedDB storage. Tune FSRS limits, audio and optional AI Coach.? |
| 21 | `em-dash` (copy) | minor | Actionable | `src/pages/QuizPage.tsx:1394` | Use a semicolon or period: ?FSRS bridge is off in Settings; quiz outcomes do not change card scheduling.? |
| 22 | `em-dash` (copy) | minor | Actionable | `src/pages/QuizPage.tsx:1470` | Use a comma or parentheses instead of the dash in the formative-estimate note. |
| 23 | `em-dash` (copy) | minor | Actionable | `src/pages/QuizPage.tsx:1544` | Use a colon or period: ?Perfect score. ?????? (or ?Perfect score: ??????). |
| 24 | `em-dash` (copy) | minor | Actionable | `src/pages/QuizPage.tsx:2356` | Use a period/colon: ?Hanzi characters required. Pinyin is not accepted here.? |
| 25 | `em-dash` (copy) | minor | Actionable | `src/pages/ReaderPage.tsx:996` | Use a comma/colon: ?Rough ASR hint, not a graded score.? |
| 26 | `em-dash` (copy) | minor | Actionable | `src/pages/ReviewPage.tsx:341` | Use a colon: ?Recognition: Recall Pronunciation & Meaning?. |
| 27 | `em-dash` (copy) | minor | Actionable | `src/pages/ReviewPage.tsx:355` | Use a colon: ?Tone-Pair Discrimination: Listen & Identify Tones?. |
| 28 | `em-dash` (copy) | minor | Actionable | `src/pages/ReviewPage.tsx:405` | Use a colon: ?Contextual Cloze: Recall Missing Word?. |
| 29 | `em-dash` (copy) | minor | Actionable | `src/pages/ReviewPage.tsx:425` | Use a colon: ?Active Production: {lexeme.gloss}?. |
| 30 | `em-dash` (copy) | minor | Actionable | `src/pages/ReviewPage.tsx:525` | Use a colon: ?Stroke Recall ??: Write from Meaning?. |
| 31 | `em-dash` (copy) | minor | Actionable | `src/pages/ReviewPage.tsx:665` | Use a colon: ?Guided scratchpad: trace each stroke with the outline on.? |
| 32 | `sparkle-icon` (looks-generated) | minor | Actionable | `src/pages/Dashboard.tsx:12` | Drop the `Sparkles` import once the Dashboard usage is replaced. |
| 33 | `sparkle-icon` (looks-generated) | minor | Actionable | `src/pages/Dashboard.tsx:255` | Replace `Sparkles` on the Boost link with an action-specific icon (e.g. `Activity`/`Gauge`) or text only. |
| 34 | `sparkle-icon` (looks-generated) | minor | Actionable | `src/pages/DiagnosticPage.tsx:7` | Drop the `Sparkles` import once the Diagnostic usage is replaced. |
| 35 | `sparkle-icon` (looks-generated) | minor | Actionable | `src/pages/DiagnosticPage.tsx:312` | Replace `Sparkles` on ?Mark Filtered Known? with an action icon such as `CheckCheck` (decorative icons `aria-hidden`). |
| 36 | `sparkle-icon` (looks-generated) | minor | Actionable | `src/pages/QuizPage.tsx:16` | Drop the `Sparkles` import once the Quiz usages are replaced. |
| 37 | `sparkle-icon` (looks-generated) | minor | Actionable | `src/pages/QuizPage.tsx:1008` | Replace `Sparkles` in the Avg Score summary with `BarChart3`/`TrendingUp`, or remove the icon. |
| 38 | `sparkle-icon` (looks-generated) | minor | Actionable | `src/pages/QuizPage.tsx:2463` | Replace `Sparkles` on the Must-include badge with a text badge/no icon or an informational icon. |
| 39 | `sparkle-icon` (looks-generated) | minor | Actionable | `src/pages/ReviewPage.tsx:8` | Drop the `Sparkles` import once the Review usage is replaced. |
| 40 | `sparkle-icon` (looks-generated) | minor | Actionable | `src/pages/ReviewPage.tsx:703` | Replace `Sparkles` in the sibling-burying stats banner with `Info` or text only. |
| 41 | `sparkle-icon` (looks-generated) | minor | Actionable | `src/pages/WorkshopPage.tsx:9` | Drop the `Sparkles` import once the Workshop usage is replaced. |
| 42 | `sparkle-icon` (looks-generated) | minor | Actionable | `src/pages/WorkshopPage.tsx:497` | Replace `Sparkles` on the AI Coach button with a `Bot`/`MessageSquare`-type action icon or text-only cue. |
| 43 | `status-dot` (looks-generated) | minor | Actionable | `src/pages/HanziLabPage.tsx:813` | Pair the mastered dot with text or a check-shaped cue and an accessible label; never rely on color alone. |
| 44 | `template-punctuation` (looks-generated) | minor | Actionable | `src/components/Layout.tsx:230` | Split `Book 5 ? 12 Lessons ? FSRS` into separate spans/lines or use plain prose without middle-dot chains. |
| 45 | `template-punctuation` (looks-generated) | minor | Actionable | `src/data/quizBank.ts:2145` | Split `????????? ? 36 questions ? 45 min` into structured fields or lines instead of middle-dot joining. |
| 46 | `template-punctuation` (looks-generated) | minor | Actionable | `src/pages/Dashboard.tsx:113` | Break the header meta into separate elements; remove the middle-dot joins (`???`, `Full Book 5 Studio`, `12 Lessons`, `4 Units`). |
| 47 | `template-punctuation` (looks-generated) | minor | Actionable | `src/pages/Dashboard.tsx:152` | Remove the trailing `ArrowRight` glued to the ???? Final Review? label; the label already says where it goes. |
| 48 | `template-punctuation` (looks-generated) | minor | Actionable | `src/pages/Dashboard.tsx:234` | Remove the trailing `ArrowRight` from ?Run Rapid Diagnostic?; the label names the action. |
| 49 | `template-punctuation` (looks-generated) | minor | Actionable | `src/pages/HanziLabPage.tsx:488` | Use a plain sentence-case label such as ?Next pair? without the glued `?`. |
| 50 | `template-punctuation` (looks-generated) | minor | Actionable | `src/pages/HanziLabPage.tsx:674` | Use ?Next sentence? without the glued `?`. |
| 51 | `template-punctuation` (looks-generated) | minor | Actionable | `src/pages/WorkshopPage.tsx:309` | Use ?Show next step? / ?Expand next? without the glued `?`. |
| 52 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/components/Layout.tsx:376` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 53 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/components/WordVisualCard.tsx:91` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 54 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/Dashboard.tsx:112` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 55 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/HanziLabPage.tsx:430` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 56 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/HanziLabPage.tsx:971` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 57 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/QuizPage.tsx:969` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 58 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/QuizPage.tsx:987` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 59 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/QuizPage.tsx:1000` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 60 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/QuizPage.tsx:1007` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 61 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/QuizPage.tsx:1455` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 62 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/QuizPage.tsx:1638` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 63 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/QuizPage.tsx:1652` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 64 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/QuizPage.tsx:1848` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 65 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/ReaderPage.tsx:650` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 66 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/ReaderPage.tsx:1071` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 67 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/ReviewPage.tsx:340` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 68 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/ReviewPage.tsx:354` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 69 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/ReviewPage.tsx:404` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 70 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/ReviewPage.tsx:424` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 71 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/ReviewPage.tsx:524` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 72 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/WorkshopPage.tsx:296` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 73 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/WorkshopPage.tsx:330` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 74 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/WorkshopPage.tsx:421` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 75 | `tracked-caps-label` (looks-generated) | minor | Actionable | `src/pages/WorkshopPage.tsx:518` | Remove `uppercase tracking-*` and render this as a sentence-case caption/body label, or delete the redundant eyebrow when the following heading carries the section. |
| 76 | `transition-all` (motion) | minor | Actionable | `src/pages/Dashboard.tsx:285` | Replace `transition-all` and inline width with `transition-transform` and `scaleX(pct)` on an origin-left fill. |
| 77 | `default-lucide` (looks-generated) | minor | Benign ? triaged out | `src/pages/QuizPage.tsx:1` | Benign false positive: import-block opener for the single Lucide icon family, not a generic feature-icon usage. No change required here. |
| 78 | `welcome-back` (copy) | minor | Benign ? triaged out | `src/data/lesson11.ts:204` | Benign false positive: translated lesson dialogue containing greetings, not a UI welcome banner. Exclude with a scoped ignore/config comment if desired; do not rewrite curriculum copy. |

---

## 3. Accessibility, Mobile-Native, and Motion Engineering Audit

### 3.1 Viewport, color-scheme, and theme-color sync

**Verified baseline**

- `index.html:5` sets `width=device-width, initial-scale=1.0, viewport-fit=cover`, but does **not** include `interactive-widget=resizes-content`.
- `index.html` has no `<meta name="color-scheme" content="light dark">`; only two static `theme-color` metas exist at `index.html:6-7` (`#FAF8F4` for light, `#121110` for dark, keyed only to `prefers-color-scheme`).
- `src/App.tsx:221-230` only toggles the `dark` class on `<html>`; there is no `theme-color` update anywhere in `src/` (grep finds theme-color only in `index.html:6-7`). If a learner chooses Light or Dark inside the app while their OS is in the opposite mode, browser/PWA chrome does not follow the chosen theme.

**Remediation**

1. Use `content="width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content"` so the layout viewport can resize with the on-screen keyboard on supporting browsers.
2. Add a `color-scheme` meta (`light dark`) and set `color-scheme: light` / `color-scheme: dark` on the html state if native form controls, scrollbars, and browser surfaces should match the in-app theme.
3. In the theme effect (`src/App.tsx:221-230`), compute the effective theme from `settings.theme` and `prefers-color-scheme`, then update the matching `meta[name="theme-color"]` content to the effective CSS variable value (`#FAF8F4` light / `#121110` dark). Listen for changes to `(prefers-color-scheme: dark)` while `settings.theme === 'system'` so chrome updates when the OS switches. Keep `public/manifest.webmanifest` values consistent with the chosen defaults.

### 3.2 Dialog semantics, Escape, focus management, and navigation semantics

**Verified baseline gaps**

- **Mobile More drawer:** `src/components/Layout.tsx:366-423`. The backdrop is a clickable `<div>` (`:367-370`, click closes at `:369`); the panel is another `<div>` (`:371-374`) that stops click propagation at `:373`. There is no `role="dialog"`, `aria-modal="true"`, accessible dialog name, Escape handler, initial focus, focus trap, or focus restore. This accounts for both `clickable-div` noticeable findings.
- **Settings modal:** `src/components/Layout.tsx:426-869`. The backdrop/overlay is a `<div>` at `:427` and the sheet is a `<div>` at `:428`; a close button exists at `:436-446`, and the close icon has `aria-label` at `:443`, but there is still no dialog role, modal semantics, Escape handling, focus trap, or background inertness.
- **Keyboard handlers:** across `src/`, the only `onKeyDown` handlers are in `src/pages/QuizPage.tsx:2338` and `:2436`; Review has a window `keydown` listener for study shortcuts (`src/pages/ReviewPage.tsx:155-184`). None closes these overlays on Escape.
- **Navigation semantics:** sidebar, bottom mobile nav, and More menu items are `<button>` elements with click handlers and `aria-current="page"` (`src/components/Layout.tsx:239-260`, `:328-348`, `:395-416`), not anchors with `href`. They work, but they lose native link behavior (open in new tab, copy link, browser link hints, standard link role in screen readers). The router already exposes `buildAppPath` (`src/lib/router.ts:160`) for real URLs.

**Remediation**

1. Prefer native `<dialog>` for Settings and the mobile More sheet, or add `role="dialog" aria-modal="true" aria-labelledby="..."` plus a labelled close button. Make the backdrop an actual `<button type="button" aria-label="Close ...">` rather than a clickable div; keep the panel as a sibling above it so clicks inside the panel do not need `stopPropagation`.
2. On open: move focus to the dialog heading or first control; trap Tab/Shift+Tab inside; on close (button, backdrop, or Escape) restore focus to the opener. Add an Escape `keydown` handler while either overlay is open, call `preventDefault()` where appropriate, and make the background inert (`inert` or equivalent) so screen-reader users cannot traverse beneath the modal.
3. Render navigation entries as `<a href={buildAppPath(...)} aria-current={active ? 'page' : undefined}>` with client-side interception (or router-aware link handling). Keep the More toggle as a `<button aria-expanded aria-controls>` because it opens a menu/sheet, not navigation itself.

### 3.3 Form labels and screen-reader cues

**Verified baseline:** 12 inputs/textarea have placeholder text as their only label (all are noticeable findings):

- Settings (`src/components/Layout.tsx`): `:580` AI endpoint URL, `:588` API key, `:595` AI model, `:726` Supabase magic-link email, `:765` backup passphrase, `:819` WebDAV endpoint URL, `:827` WebDAV username, `:835` WebDAV password.
- Other study surfaces: `src/pages/DiagnosticPage.tsx:300` Hanzi/pinyin/gloss search, `src/pages/HanziLabPage.tsx:1013` pinyin input, `src/pages/ReviewPage.tsx:476` production pinyin input, `src/pages/WorkshopPage.tsx:459` 造句 textarea.

**Remediation**

- Give every field a persistent visible `<label htmlFor="...">` (or wrap it in `<label>`) and matching `id`; where visual design intentionally relies on adjacent headings, add `aria-label`/`aria-labelledby` and still keep a visible hint. Do not rely on placeholders, which disappear on input and are not announced as labels consistently.
- Add sensible `autocomplete` and `inputMode` where relevant (URLs, username, password, email), avoid placing secrets in accessible descriptions, and preserve the existing “stored locally” explanatory text.
- Also add text or a shape/icon backup to the color-only mastered dot at `src/pages/HanziLabPage.tsx:813` (the `status-dot` finding) and label progress elements with `role="progressbar"`, `aria-valuemin`, `aria-valuemax`, and `aria-valuenow`.

### 3.4 Motion performance, GPU-composited progress bars, and press feedback

**Verified baseline**

- **Animated layout properties:** `src/pages/Dashboard.tsx:283-287` uses `transition-all` with inline `width`; `src/pages/QuizPage.tsx:1442`, `:1495`, and `:1795-1796` use `transition-[width]` with inline `width`. These trigger layout/paint work each frame instead of compositing a transform.
- **Press feedback:** `src/index.css:91-94` applies an immediate `transform: scale(0.98)` on active buttons/`role="button"` elements, with no transition. It is tactile and lightweight, but abrupt because there is no shared easing token. `src/index.css` defines no `--ease-out` custom property; the only explicit curve is the running-box `cubic-bezier(0.2, 0.8, 0.2, 1)` at `:142-145`, and the quiz fade uses the keyword `ease-out` at `:172`.
- **Reduced motion coverage:** `src/index.css:149-157` disables the running-box transition and active-button scale; `:175-179` disables `.quiz-fade-in`. It does **not** cover Tailwind `animate-pulse` at `src/pages/QuizPage.tsx:1889` and `src/pages/ReaderPage.tsx:930`, nor `animate-spin` in Settings sync at `src/components/Layout.tsx:705` (the latter is a loader, not one of the 78 findings, but must still respect reduced-motion if animated). The running-box also animates `width` and `height` (`src/index.css:142-146`), which is a candidate for transform-based tuning if profiling shows jank.

**Remediation**

1. Replace width-animated progress fills with a full-width track and a transform-only fill, for example:
   - `className="h-full w-full origin-left rounded-full transition-transform duration-300 ease-[var(--ease-out)]"`
   - `style={{ transform: `scaleX(${Math.min(100, pct) / 100})` }}`
   - Keep the accessible progressbar attributes on the track and update `aria-valuenow` from the same percentage.
2. Define a single motion token in `src/index.css`, for example `--ease-out: cubic-bezier(0.23, 1, 0.32, 1);`, and use it for press/reveal transitions. Add a short transform/background transition for button press (`transition: transform 140ms var(--ease-out), background-color 140ms var(--ease-out), color 140ms var(--ease-out);`) and retain `scale(0.98)` or a similarly restrained press depth. Avoid `transition-all`.
3. In `@media (prefers-reduced-motion: reduce)`, explicitly disable looping animations on pulse/spin decorations (or apply `motion-reduce:animate-none`), remove nonessential progress transitions, and keep the existing focus outline and state changes intact. A small global rule scoped to app motion utilities is safer than forgetting individual components.
4. For `.reader-running-box`, keep transform/opacity on the compositor where possible; if width/height transitions are required for the outline, keep them short and verify on a mid-range phone that karaoke highlighting does not drop frames.

### 3.5 Mobile-native strengths, remaining gaps, and mandatory real-hardware checks

**Verified strengths at baseline:** viewport-fit cover (`index.html:5`), `100vh`/`100dvh` shell (`src/index.css:64-67`), 16px inputs to reduce iOS focus zoom (`src/index.css:77-82`), transparent tap highlight and `overscroll-behavior` (`src/index.css:48-59`), `touch-action: manipulation` and disabled text selection on buttons (`src/index.css:84-89`), `touch-action: none` on Hanzi canvases (`src/index.css:102-107`), safe-area helpers (`src/index.css:109-116`) used by the mobile header and bottom nav (`src/components/Layout.tsx:287`, `:322`), and 44px minimum control patterns in several touch surfaces.

**Remaining mobile risks:** hover styles are mostly Tailwind `hover:` classes outside a hover-capable media query (only `.hover-lift` is gated at `src/index.css:96-100`); mobile bottom sheets use `p-4`/`p-5` and fixed padding (`Layout.tsx:372`, `:428`) rather than bottom safe-area padding; fixed bottom bars can be obscured by the virtual keyboard; and `100dvh` alone does not guarantee keyboard-safe forms.

**Must test on real mobile hardware — desktop emulation, `tsc`, unit tests, and Vite build cannot replace these:**

| Real-device check | Devices/browsers | Pass criteria / what to look for |
| --- | --- | --- |
| Sticky hover on touch | iOS Safari/PWA, Android Chrome | Tap a nav item, lesson card, Review rating, and Settings toggle; hover-only styles must not remain stuck after tap (gate `hover:` with `@media (hover: hover) and (pointer: fine)` or use `@media (hover: none)` resets). |
| Notched safe-area insets | iPhone with notch/Dynamic Island, Android gesture-nav device, portrait and landscape | Header content clears the top cutout; bottom nav, sticky quiz bars, More drawer, and Settings sheet clear the home indicator and side insets; `env(safe-area-inset-*)` values must be exercised in standalone/PWA mode, not just desktop browser. |
| Virtual keyboard viewport resizing | iOS Safari and Android Chrome | Focus Review pinyin input, Workshop textarea, Diagnostic search, and Settings fields; focused field stays visible, sticky bottom actions and bottom nav do not cover it, and the layout does not jump or leave a blank gap after dismiss. Test with `interactive-widget=resizes-content` and without it. |
| Stroke canvas touch responsiveness | iOS Safari/PWA, Android Chrome, stylus/finger | Writing in `StrokeQuizCanvas` and Review scratchpad tracks strokes without scroll hijacking, dropped strokes, palm rejection glitches, or startup lag; verify portrait/landscape resize, DPR sharpness, and edge-gesture conflicts. |
| Screen reader focus traversal | VoiceOver (iOS), TalkBack (Android), at least one desktop SR for cross-check | Focus order follows visual order; drawer/settings trap focus and return it on close; Escape/close closes them; all 12 inputs announce a persistent name; bottom nav links announce current page; progress bars and mastered status have non-color labels; no unlabeled icon controls. |

---

## 4. Pedagogical & Learning Flow Diagnosis vs. Reference UI Patterns

### 4.1 Reference directions and baseline fit

| Reference direction | Baseline evidence at `b551b59` | Diagnosis | Grounded next step |
| --- | --- | --- | --- |
| **1. Warm Editorial Learning Hub & Progressive Path** — rice-paper space, seal accents, restrained seigaiha corner framing, collapsible Unit 1–4 path with completion/active/unstarted nodes, “Words for Today”, bottom Learn CTA | Palette and Kaiti foundation are present (`src/index.css:4-24`, `:69-71`); Dashboard has header, FSRS queue with Start Review CTA (`Dashboard.tsx:108-180`), Four Strands (`:240-293`), unit pills (`:304-318`), and lesson cards with enroll/reader/hanzi/workshop actions (`:350-451`). Baseline has **no** `seigaiha`, `Words for Today`, or `Learning Path` strings/markup. | Identity is right, but the hub is card-dense and action-split; the learner does not get one obvious “study these words now” list or a collapsible path showing which unit/lesson is done, active, or unstarted. | Add a compact collapsible Unit 1–4 path driven by existing `BOOK5_UNITS` and study records; surface “Words for Today” from existing due queue/focus vocab; put one bottom Learn CTA in the thumb zone; add a single subtle seigaiha corner motif, not full-page wallpaper. |
| **2. Calm Cultural Restraint** — high whitespace, authentic seal-chop identity (“五”), editorial hierarchy without SaaS clutter or nested cards | Rice-paper, seal, jade, and Kaiti are authentic and calm; focus ring and neutral surfaces are consistent. However: 24 tracked-uppercase eyebrow labels, 12 em dashes, 8 middle-dot/arrow template labels, 11 Sparkles hits, one color-only dot, and multiple pill/stat clusters add generated-dashboard noise. | The visual identity is worth keeping, but the page speaks in template punctuation and repeated uppercase eyebrows rather than editorial typography. Nested cards (`rounded-xl` inside `rounded-2xl` panels) flatten hierarchy. | Subtract: sentence-case section labels without letter spacing; period/comma punctuation; remove arrow/middle-dot labels and decorative Sparkles; reserve seal for primary actions/identity; use whitespace and one clear heading scale. Nest cards only when a real grouping boundary exists. |
| **3. Focused Grammar & Active Study Chrome** — minimal study chrome, optional Focus Mode hiding bottom nav, circular warm-amber Pinyin button (“a” with macron), amber-bordered Grammar Pattern card with ruby-aligned Pinyin on key morphemes, centered Example(s) divider, warm-amber highlighted target phrases in both Hanzi and Pinyin, right-aligned example audio buttons, bottom Next CTA | Workshop grammar section exists (`WorkshopPage.tsx:259-290`): seal mono pattern (`:265`), title/explanation (`:266-267`), amber-soft L1 pitfall (`:270-273`), example buttons stacking Hanzi/pinyin/English with a right-side Volume2 icon (`:276-289`). Review has a calm header, shortcut hints, keyboard shortcuts, and in-card rating buttons (`ReviewPage.tsx:155-184`, `:292-336`, `:620-...`). Quiz has exit/progress chrome and sticky bottom actions (`QuizPage.tsx:1748-1798`, `:2591-2670`). Baseline has no Focus Mode or ruby-aligned grammar highlighting. | Grammar content is present but reads as a generic list of example buttons rather than a focused pattern lesson. During active Review/Quiz, the persistent global mobile nav remains visible, competing with the study task. | Build a reusable focus-chrome state that hides the mobile bottom nav while active; make the Pinyin toggle a circular amber `aria-pressed` control labelled `ā`; restructure the grammar pattern as an amber-bordered card with `<ruby>/<rt>` or aligned syllable spans; highlight the same target phrase in Hanzi and Pinyin in warm amber; give each example a dedicated right-aligned audio button; add a bottom Next CTA. |

### 4.2 Dashboard Learning Hub & “Words for Today”

The baseline Dashboard already has the right data seams: `queueInfo` (available queue count and daily cap) and `records` are passed into `Dashboard` (`src/pages/Dashboard.tsx:31-71`), `BOOK5_UNITS` drives unit selection and enrollment (`:95-105`, `:304-342`), and lesson vocabularies are already modeled by `VocabWord` (`word`, `pinyin`, `tones`, `gloss`, `exampleSentence`, etc. in `src/types/curriculum.ts:58-72`). Audio playback already exists as `playMandarinAudio` (`src/lib/audio.ts:240`). This means the hub redesign does not need a new backend or data model.

**Recommended shape:**

- **Editorial header:** keep the 《中文》第五册 identity and rice-paper canvas, reduce the eyebrow to sentence case, and let the primary heading carry the page. Keep the quiet utility actions but avoid competing primary styles.
- **Collapsible Learning Path:** replace the unit pill strip plus tall lesson-card wall with Unit 1–4 accordions. Each unit header shows completion count (`records`/enrollment), and each lesson row has a node state: completed (jade seal/check with text), active/current (seal outline), or unstarted (neutral). Ground states in existing `recordMap` and `unitEnrolledCount` logic; do not infer mastery from a decorative dot.
- **“Words for Today”:** a compact editorial list, not a stat card. Use due queue items first, then top up from the focus lesson’s vocabulary. Each row: large Kaiti Hanzi, pinyin + gloss stacked underneath, a one-tap audio button, and a quick-study action. Use existing `VocabWord` fields and `playMandarinAudio`; keep the list to a handful of priority items and link to Review for the full queue.
- **Bottom Learn CTA:** one sticky, safe-area-aware primary button inside the content column (not covering the mobile nav), labelled with the next concrete action (“Start Review” when due cards exist, otherwise “Learn next words”). Keep the existing queue CTA semantics (`Dashboard.tsx:177-180`) but make it the single clear destination.
- **Seigaiha restraint:** one low-contrast wave corner motif behind a header or empty-state edge, built with lightweight CSS/SVG, never behind dense text or repeating across entire cards. Preserve `#FAF8F4` as the dominant field; avoid new saturated accent colors.

### 4.3 Calm Cultural Restraint

Keep the seal-chop red (`#C83E2B` light; `#EF6451` in dark tokens) for the chop/primary action and jade (`#1F7A5C`) for mastery/positive progress; do not introduce gradient SaaS accents. The baseline already uses subtle soft tokens (`--seal-soft`, `--jade-soft`, `--amber-soft`, `src/index.css:11-16`). The restraint work is subtractive:

- Remove 24 tracked-uppercase label treatments (see table) in favor of sentence-case caption/body typography.
- Replace 12 em dashes in short copy with periods, commas, or colons; keep lone `—` only for missing data.
- Remove middle-dot metadata chains and arrows glued to labels; let spacing or separate lines carry meta.
- Replace Sparkles with action-specific icons or text labels (cleaning up unused imports), and replace the color-only mastered dot with a text/icon-backed indicator.
- Reduce card nesting: group lessons inside one path surface with dividers rather than each lesson being a mini dashboard of nested pills.

### 4.4 Workshop Focused Grammar Card

Baseline `WorkshopPage.tsx:259-290` provides pattern, explanation, amber L1 pitfall, and example rows, but the example row is a single `<button>` with `ex.zh` / `ex.pinyin` / `ex.en` stacked and one right-aligned Volume2 icon. The reference pattern calls for a stronger instructional card:

1. **Pattern card:** warm amber border around the target grammar pattern (`g.pattern`) and explanation, with the pattern keeping the mono/editorial treatment. Use semantic headings and sufficient contrast in both light and dark tokens.
2. **Ruby-aligned Pinyin on key morphemes:** render the Hanzi/Pinyin example pairs with `<ruby>`/`<rt>` (or paired inline spans where ruby is unsuitable) so Pinyin sits directly above the morpheme it annotates instead of a separate generic line. Use the existing `GrammarExample` data (`zh`, `pinyin`, `en`, `src/types/curriculum.ts:74-78`); if a safe substring alignment is needed, build a small tested mapper from Hanzi to Pinyin syllable spans rather than altering curriculum strings. Do not highlight purely by character index without verifying multi-character words and punctuation.
3. **Centered “Examples” divider:** a quiet editorial divider between pattern explanation and examples, with sentence-case label or no label if the examples are self-evident.
4. **Amber target highlighting in both scripts:** identify the target phrase in each example once, then wrap the matching Hanzi span and matching Pinyin syllable span in a shared warm-amber highlight class. Keep contrast accessible on `--bg`, dark mode, and amber-soft backgrounds.
5. **Right-aligned audio button per example:** separate playback from any future row selection: each example row has a dedicated audio `<button type="button" aria-label="Play example ...">` aligned right, with the Volume2 icon and a visible focus ring. The row itself can remain clickable only if it is an actual button with clear action semantics.
6. **Bottom Next CTA:** place a single primary “Next” action at the bottom of the card/section, in the thumb zone, with the next grammar point/step named explicitly. Use `aria-label` only when the visible label needs extra context.
7. **Focus Mode:** optional toggle/state enters a focused study session hiding the mobile bottom nav (and nonessential page chrome) while leaving Exit, progress/context, the circular amber Pinyin toggle (`ā`, `aria-pressed`), the card, and Next/Submit controls. Use a proper state transition rather than deleting navigation from the DOM permanently; restore focus and nav on exit.

### 4.5 Active Review & Quiz Focus Mode

**Review baseline:** The calm header (`ReviewPage.tsx:292-336`) and keyboard shortcuts (`:155-184`) are strong. It already supports Pinyin toggling via `P` key (`:171-174`) and has a Pinyin button around `:436`; it also renders 4 FSRS rating buttons in-card (`:620-...`) and optional stroke practice (`:650-...`). Missing: a touch-first circular amber Pinyin toggle, hiding global mobile nav during the session, reducing header/stats noise, and consistent exit behavior.

**Quiz baseline:** Top bar includes Exit quiz (`QuizPage.tsx:1748-1757`), title/timer, progress bar (`:1793-1799`), and sticky bottom action bars for exam submit/Next (`:2591-2670`). It has no Focus Mode; on mobile the Layout bottom nav (`Layout.tsx:320-363`) remains underneath, competing with the quiz’s own controls.

**Focus Mode recommendation (Review, Quiz, Workshop):**

- Add a session-level `focusMode` state (default on for active Review/Quiz on small screens, or a user-toggleable “Focus” control remembered in `AppSettings`). In Layout, hide the mobile header and bottom nav when active, while keeping an always-reachable Exit/Back action and the main content safe-area padding. Keep desktop shortcuts and layout intact.
- Provide the circular warm-amber Pinyin toggle labeled `ā` (with macron) as a real `<button aria-pressed={pinyinVisible} aria-label="Toggle Pinyin">`; amber border/background tokens from `--amber`/`--amber-soft`; minimum 44px target. It should sit within thumb reach and not jump when toggled.
- Keep one primary bottom action bar per step (Show Answer → rating in Review; Submit/Next in Quiz; Next in Workshop), with safe-area bottom padding and enough inset that the virtual keyboard or home indicator never covers it.
- Preserve keyboard flow: Space to reveal, 1–4 to grade, R for audio, P for Pinyin; do not trigger shortcuts while focus is in an input/textarea/select (the guard already exists at `ReviewPage.tsx:158-161`).
- Exit should confirm only when there is unsaved quiz progress, and focus should return to the originating control.

---

## 5. Code Review Summary Table

Top 10 concrete design-engineering upgrades, ordered from accessibility/state fundamentals to motion and editorial polish, judged against `emil-design-eng` standards: make interactions obvious, tactile, compositor-friendly, accessible, and quiet.

| Before | After | Why |
| --- | --- | --- |
| More drawer and Settings are clickable `<div>` overlays/panels with no dialog semantics, Escape close, focus trap, or focus restore (`Layout.tsx:367-374`, `:427-428`; only QuizPage has `onKeyDown` at `QuizPage.tsx:2338`, `:2436`). | Use native `<dialog>` or `role="dialog" aria-modal="true" aria-labelledby`, make the backdrop a real close `<button>`, add Escape handling, move/trap/restore focus, and make the background inert. | Keyboard and screen-reader users otherwise cannot reliably enter, exit, or avoid tabbing behind overlays; modal behavior must be complete, not visually implied. |
| 12 inputs/textarea rely on placeholders alone (`Layout.tsx:580`, `:588`, `:595`, `:726`, `:765`, `:819`, `:827`, `:835`; `DiagnosticPage.tsx:300`; `HanziLabPage.tsx:1013`; `ReviewPage.tsx:476`; `WorkshopPage.tsx:459`). | Add persistent `<label htmlFor>`/wrapping labels or `aria-label`/`aria-labelledby` as appropriate, with matching ids and useful `autocomplete`/`inputMode`. | Placeholders vanish while typing and are inconsistently announced; persistent labels improve touch comprehension, screen-reader naming, and autofill. |
| Primary navigation uses `<button onClick>` for route changes (`Layout.tsx:239-260`, `:328-348`, `:395-416`) even though `buildAppPath` exists (`router.ts:160`). | Render route navigation as `<a href={buildAppPath(...)} aria-current="page">` with client-side interception; keep only menu toggles as buttons. | Links preserve native open-in-new-tab, copy-link, link hints, and expected assistive-technology semantics; users can navigate predictably. |
| Viewport lacks `interactive-widget=resizes-content`; no `color-scheme` meta; theme-color is static media-query meta only (`index.html:5-7`) while the app toggles `.dark` (`App.tsx:221-230`). | Add the viewport widget and `color-scheme`, and update `meta[name="theme-color"]` from the effective in-app/system theme, listening for OS scheme changes. | Keyboard-visible forms and browser/PWA chrome should match the learner’s actual theme and not be obscured by the virtual keyboard. |
| Progress bars animate `width` / `transition-all` (`Dashboard.tsx:285-286`; `QuizPage.tsx:1442`, `:1495`, `:1795-1796`). | Keep track width static; animate `transform: scaleX(pct)` on an `origin-left` fill with a named transform transition, while updating `aria-valuenow`. | Transform is GPU-composited and avoids layout/paint every frame, keeping progress smooth on mid-range phones. |
| Press state is an immediate `scale(0.98)` with no motion token (`index.css:91-94`); no `--ease-out` custom property exists. | Add `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` and a short transform/background/color transition for button press; keep scale restrained and never transition `all`. | Tactile feedback feels intentional and responsive rather than abrupt, while named properties avoid accidental layout animation. |
| Reduced-motion CSS covers only the running box, active-button scale, and quiz fade (`index.css:149-157`, `:175-179`); `animate-pulse` still runs at `QuizPage.tsx:1889` and `ReaderPage.tsx:930`. | Add explicit reduced-motion shutdown for looping pulse/ping/spin motion (and optional progress transitions), preserving instant state changes and focus rings. | Motion-sensitive learners should not receive perpetual pulsing/looping animation; state can be communicated statically and accessibly. |
| Hover styling is mostly unguarded Tailwind `hover:` classes; only `.hover-lift` checks pointer capability (`index.css:96-100`). Bottom sheets use fixed padding (`Layout.tsx:372`, `:428`) with safe-area helpers only on mobile header/nav (`:287`, `:322`). | Guard hover effects with `@media (hover: hover) and (pointer: fine)`, add safe-area-aware bottom padding to sheets and sticky bars, and verify 44px targets on real devices. | Touch devices can retain sticky hover and crowded sheets can collide with notches/home indicators; mobile-native feel depends on these platform details. |
| Editorial hierarchy relies on 24 tracked-uppercase eyebrows, 12 em dashes, and 8 middle-dot/arrow labels. | Use sentence-case body/caption labels without letter spacing, plain periods/commas, separate meta lines instead of dot chains, and labels without glued arrows. | Tracked caps and template punctuation read as generated-dashboard clutter and hurt scannability; cleaner editorial type better fits the rice-paper/Kaiti identity. |
| 11 Sparkles hits and one color-only status dot add generic AI/decorative cues (`Dashboard.tsx:255`, `DiagnosticPage.tsx:312`, `QuizPage.tsx:1008`, `:2463`, `ReviewPage.tsx:703`, `WorkshopPage.tsx:497`; `HanziLabPage.tsx:813`). | Replace Sparkles with action-specific icons/text labels (and remove unused imports); pair the mastered dot with text or a shape/check and an accessible label. | Icons should name what happens next; status must never depend on color alone for color-blind or screen-reader users. |

---

## 6. Implementation Roadmap & Verification Boundary

### 6.1 Suggested sequence

1. **Phase 1 — Accessibility & mobile shell (highest leverage).** Fix dialogs/drawer focus and Escape semantics, semantic nav links, 12 persistent input labels, viewport `interactive-widget`/`color-scheme`, dynamic `theme-color`, safe-area sheet padding, and hover gating. Add tests only through normal repo conventions in the implementation pass (not this audit).
2. **Phase 2 — Motion & editorial cleanup.** Replace width progress bars with `scaleX`, add `--ease-out` press feedback, extend reduced-motion coverage, then sweep the 62 actionable minor hits: tracked caps, em dashes, template punctuation, Sparkles, color-only status dot, `transition-all`. Keep the 2 benign hits explicitly triaged rather than silently deleting data.
3. **Phase 3 — Learning-flow patterns.** Implement the Dashboard collapsible Unit 1–4 path and “Words for Today” from existing queue/vocab/audio data; add restrained corner seigaiha framing; build Workshop grammar ruby highlights and example audio buttons; add reusable Focus Mode hiding global mobile nav during active Review/Quiz/Workshop with circular amber `ā` Pinyin toggle and bottom primary CTA.
4. **Phase 4 — Verify and iterate.** Re-run the deterministic detector on the new commit, add targeted accessibility/component tests where a test harness exists, then complete the real-device matrix in §3.5 before calling the redesign done.

### 6.2 Verification boundary: what code checks can and cannot prove

| Check | What it covers | What it does **not** prove |
| --- | --- | --- |
| Deterministic static scan (e.g. `unslop-anything` detector over `src/`) | Rule-level presence/absence of the 78 listed patterns and regression of these exact classes of issues. | Visual hierarchy, runtime keyboard behavior, focus order, touch feel, real contrast in rendered themes, or screen-reader announcements. |
| `npx tsc -b` / `npm run build` (baseline script: `prepare:hanzi && tsc -b && vite build`) | Type correctness, module resolution, production bundle generation. | Device viewport/keyboard behavior, sticky hover, safe-area insets, canvas touch response, or assistive-technology traversal. |
| `npm test` (baseline: `node --test tests/core.test.mjs`) | Pure logic, grading, storage/backup/sync helpers, and other existing unit/integration coverage. | DOM focus trapping, real mobile gestures, or screen-reader semantics unless specifically tested. |
| `npm run verify` | Corpus, Pinyin/tone mapping, review-bank, and local stroke-data integrity. | UX/interaction quality or rendered mobile behavior. |
| **Real mobile hardware (mandatory before UI sign-off)** | Sticky hover on touch, notched safe-area insets, virtual keyboard viewport resizing, stroke canvas touch responsiveness, screen-reader focus traversal (§3.5). | Automated CI cannot substitute for this hardware pass; run on actual iOS and Android devices/PWAs. |

**Audit execution record:** baseline source/docs read only; deterministic scan run read-only against `b551b59` blobs; no edits to `.ts`, `.tsx`, `.css`, `.html`, or test files; no build/test/device verification claimed.
