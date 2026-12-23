# iPhone 13 Pro Max & iPad Air 13-inch (M2) UX/UI Usage-Efficiency Audit

**Project:** `zhongwen5-studio` (中文·第五册 Studio)  
**Repository:** `D:\01_PERSONNEL\01_GITHUB\03_PROJECTS\zhongwen5-studio`  
**Commit audited:** `2e8b0fc` (`main`), clean working tree before this report  
**Audit date:** 2026-12-23  
**Reviewed & refined by:** Orchestrator Neon (verified citations, corrected safe-area/header/fold math, added missed iPhone daily-loop & iPad 13" findings)  
**Deliverable:** `docs/IPHONE_IPAD_UX_EFFICIENCY_AUDIT.md` (read-only audit; no application code changed)

---

## 1. Header & Audit Scope

### 1.1 Objective

Produce an implementation-ready, evidence-based UX/UI usage-efficiency audit of `zhongwen5-studio` for two Apple touch devices in **Safari and standalone PWA**:

| Device | Orientation / mode | Logical viewport (CSS px) | Notes |
| --- | --- | --- | --- |
| iPhone 13 Pro Max | Portrait | `428 × 926` | iOS Safari + Add-to-Home-Screen standalone |
| iPhone 13 Pro Max | Landscape | `926 × 428` | 47px left/right safe-area insets, 21px bottom (portrait is 34px) |
| iPhone 13 Pro Max | Portrait + software keyboard | `428 × 590` visual viewport (assumed) | `~336px` keyboard height assumption; layout viewport remains `428 × 926` |
| iPad Air 13-inch (M2, 6th gen) | Portrait | `1024 × 1366` | iPadOS Safari + standalone PWA |
| iPad Air 13-inch (M2, 6th gen) | Landscape | `1366 × 1024` | 24px top / 20px bottom safe-area insets |
| iPad Air 13-inch (M2, 6th gen) | Slide Over | `320 × 1024` (landscape host) | Width-driven results; `320 × 1366` portrait-host is equivalent |
| iPad Air 13-inch (M2, 6th gen) | 1/2 Split View | `678 × 1024` | Portrait-host split |
| iPad Air 13-inch (M2, 6th gen) | 2/3 Split View | `908 × 1024` | Portrait-host split |

Also considered as context: Apple Pencil, Magic Keyboard / trackpad, Stage Manager resizable windows (widths 320–1366), Safari vs standalone safe-area behavior, and PWA install/update surfaces.

### 1.2 What was audited

- Global shell, responsive breakpoints, navigation, overlays: `src/components/Layout.tsx`, `src/App.tsx`, `src/index.css`, `index.html`, `public/manifest.webmanifest`, `vite.config.ts`.
- All 7 pages: `src/pages/Dashboard.tsx`, `ReaderPage.tsx`, `HanziLabPage.tsx`, `DiagnosticPage.tsx`, `ReviewPage.tsx`, `QuizPage.tsx`, `WorkshopPage.tsx`.
- Shared study components: `src/components/StrokeQuizCanvas.tsx`, `PoetryRecitationView.tsx`, `SpeakingWorkshop.tsx`, `BookSeriesShelf.tsx`, `LessonPicker.tsx`, `PwaUpdateBanner.tsx`, `WordVisualCard.tsx`.
- Platform libraries that affect on-device study loops: `src/lib/audio.ts`, `src/lib/pronunciation.ts`, plus the CSS safe-area/form rules in `src/index.css`.

### 1.3 Citation conventions

- Source locations are **repo-relative** `path:line` or `path:start-end` against commit `2e8b0fc`.
- Apple HIG citations use the local reference set at  
  `C:\Users\User\.t3\userdata\providers\antigravity\ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32\config\skills\apple-design-hig\references\hig\`  
  written below as `references/hig/<file>.md › <Heading> (line N)`. All direct quotes are under 15 words.
- WCAG references are to **WCAG 2.2** success criteria by number and level.
- Impeccable 5-dimension scoring uses the local `impeccable/reference/audit.md` rubric: **Accessibility, Performance, Theming, Responsive Design, Implementation Integrity (CRITICAL)**, each 0–4, total `/20`; bands: 18–20 Excellent, 14–17 Good, 10–13 Acceptable, 6–9 Poor, 0–5 Critical.

### 1.4 Severity scale used throughout

| Tag | Definition | Examples in this report |
| --- | --- | --- |
| **P0** | Blocks or hides a core task/control on a target device state; content is unreachable or un-tappable | Sidebar footer unreachable in iPhone landscape; Reader toolbar under header; immersive mode ignores top safe area; audio pill covers sidebar Settings |
| **P1** | High-friction failure or accessibility/touch-size violation affecting a primary study loop | HanziLab canvas crushed at 1024; hover-only pinyin; no keyboard avoidance; missing `inputMode`/`enterKeyHint`; sub-44pt targets; sheet semantics; audio/recording resilience |
| **P2** | Moderate friction, polish, or secondary-flow defect with workable alternatives | PWA metadata/icon gaps; update banner overlap; Review vertical density; Diagnostic brush scroll trap; Workshop table/forms; Pencil/pointer differentiation; toolbar crowding; canvas init sizing |
| **P3** | Low-risk polish, consistency, or minimum-legibility items | `title`-only tooltips; token hit width; inconsistent hover-capability gating; anchor press feedback; 10px badges |

### 1.5 Method, assumptions, and limitations

- **Static source audit only.** No browser or physical device session was available in this environment. Every geometry number is derived from verified class names, layout rules, and documented viewport/safe-area assumptions below; CSS pixel ratios are 1 CSS px = 1 logical point at the audited viewports. Anything requiring OS/WebKit runtime confirmation is explicitly deferred to **§8 Physical Hardware Verification Checklist** and is not presented as an observed measurement.
- **Tailwind v4 defaults** used for arithmetic: spacing unit `1 = 4px`; `w-64 = 256px`; `top-12 = 48px`; `4.25rem = 68px`; `8.75rem = 140px`; `4.5rem = 72px`; `top-0 = 0px`; `bottom-5 = 20px`; `bottom-20 = 80px`; borders `1px`; `box-sizing: border-box`.
- **Breakpoints:** `sm = 640px`, `md = 768px`, `lg = 1024px`. Base padding on `<main>` inner wrappers is `px-4 = 16px`, `sm:px-6 = 24px`, `lg:px-8 = 32px`; non-immersive wrapper is `max-w-[960px]`, immersive wrapper is `max-w-[760px]` (`src/components/Layout.tsx:487-492`).
- **Safe-area assumptions (standalone):** iPhone 13 Pro Max portrait `47px` top / `34px` bottom; landscape `47px` left & right / `21px` bottom; iPad Air 13 M2 `24px` top / `20px` bottom. In Safari, browser chrome sits outside the page viewport, so `env(safe-area-inset-top)` is treated as `0` for top calculations.
- **Keyboard assumption:** `~336px` keyboard height is a typical iPhone 13 Pro Max portrait figure; stated results scale with actual keyboard height and are verified in §8.
- **No code, assets, tests, or configuration were modified.** Only this document is new.

---

## 2. Executive Summary

### 2.1 Bottom line

`zhongwen5-studio` is a **desktop-first study app with a mobile skin**, not a size-class-adaptive iOS/iPadOS interface. The primary learning controls are often carefully built (44pt buttons, clear labels, robust theming, good motion hygiene), but the **shell geometry breaks at exactly the widths Apple's devices actually use**:

- **iPhone 13 Pro Max portrait** works in Safari, but in **standalone** the 47px top inset makes the mobile header **`92px`** tall (`47 + 34 + 10 + 1`; unlayered `.pt-safe` overrides `py-2.5`'s top padding) while Reader's sticky toolbar still pins at `48px` → **`44px` of the toolbar is hidden behind the header** (`P0-02`). Focus mode (Review/Quiz) removes the header but also drops top safe padding → **content starts 31px inside the 47px unsafe band** (`P0-03`). FSRS Daily Review is also buried two taps deep inside `More`, and the Dashboard's `Start Review` button lands below the fold (`P1-09`).
- **iPhone 13 Pro Max landscape (926×428)** crosses `md` (768px), so the app swaps to the **desktop sidebar**. The sidebar's content is `≈496.5px` tall against a `428px` viewport, with no `overflow-y-auto`, so **cloud status, theme, and Settings are unreachable**; the sidebar also ignores the `47px` left inset (`P0-01`). The Reader pill overlaps the sidebar by **93px** (`P0-04`).
- **iPad Air 13 M2 portrait (1024×1366)** crosses `lg` (1024px), so HanziLab switches to a 12-column 3-pane grid whose center canvas is crushed to **192px** vs the intended 260px (−26.2%, `P1-01`), with 4 action buttons squeezed into `42px` columns and 3-stage drill tabs into `58px` columns (`P1-10`). The Reader pill is centered to the viewport, not the content column, so it **overlaps the sidebar by 44px** and physically covers **≈32px of the Settings button width** (`P0-04`).
- **iPad Split View**: at **2/3 Split (908px)** the desktop sidebar still appears (256px = **28.2%** of window), the More sheet and bottom nav are `md:hidden`, the Reader pill overlaps the sidebar by **102px** (covering **≈90px** of Settings), and the toolbar pins at `top-0` under the **24px** status bar (`P0-02`, `P0-04`, `P1-07`). At **Slide Over (320px)** the Reader pill's children need `≈300px` inside a `268px` inner width → **≈32px overflow** (`P0-04`). In **iPad Air 13" landscape (1366×1024)**, `max-w-[960px]` and `640–680px` study columns leave **47–53%** of the canvas blank (`P2-09`).
- **Virtual keyboard**: `index.html:7` declares `interactive-widget=resizes-content`, which WebKit on iOS does not implement (confirm on device, §8), and `src/` contains **no `visualViewport` listener**. With a ~336px keyboard the visual viewport is `590px` tall while the layout viewport stays `926px`; the fixed bottom nav, Reader pill, and sticky Quiz bars stay in the layout viewport, **behind the keyboard** (`P1-03`).
- **Touch target inventory** found **59 verified sub-44pt controls** across every page and shell component (excluding the audited Poetry/Speaking primary controls), including **14×14px** bare model-audio buttons, **16px** Settings utility links/summaries, **20×20px** volume buttons, **22×22px** icon buttons, **25px** Dashboard Four Strands rows, **24.5–32px** text actions, and **28×28px** modal close buttons (`P1-05`, full inventory in §6).

### 2.2 Finding counts

| Severity | Count | IDs |
| --- | ---: | --- |
| **P0** | **4** | `P0-01`, `P0-02`, `P0-03`, `P0-04` |
| **P1** | **10** | `P1-01` … `P1-10` |
| **P2** | **9** | `P2-01` … `P2-09` |
| **P3** | **5** | `P3-01` … `P3-05` |
| **Total** | **28** | Master index in §4/§5 |

### 2.3 Dual-device usage-efficiency scorecards (0–4 per dimension, `/24`)

Rubric: `0` unusable; `1` major failure / task blocked in a common state; `2` workable with repeated friction or workarounds; `3` good with isolated gaps; `4` excellent. Equal weights.

| Dimension | iPhone 13 Pro Max | iPad Air 13 M2 (6th gen) | Evidence summary |
| --- | :---: | :---: | --- |
| 1. Viewport & Safe-Area Fit | **1** | **1** | Sticky toolbar/header overlap (`P0-02`), immersive top inset ignored and landscape right-edge inset ignored (`P0-03`), pill mis-centered/overflow (`P0-04`), landscape sidebar clipping + no left inset (`P0-01`) |
| 2. Touch Target & Reachability | **2** | **2** | Primary controls often 44pt, but many 20–40px targets across Diagnostic/Workshop/Layout/Reader (`P1-05`, §6); bottom nav is within thumb reach on mobile shell |
| 3. Navigation & Multitasking Continuity | **2** | **1** | Portrait bottom nav + More sheet works; landscape switches to clipped sidebar (`P0-01`). iPad: `md` sidebar at 678–908 splits, no hide control, More sheet unavailable in 2/3 Split (`P1-07`, `P1-06`) |
| 4. Keyboard & Input Ergonomics | **1** | **2** | No `visualViewport` keyboard avoidance (`P1-03`); zero `inputMode`/`enterKeyHint` attributes (`P1-04`); Review pinyin flow hidden under keyboard. iPad gains hardware-keyboard shortcuts in Review (`ReviewPage.tsx:296-325`) but still lacks field semantics |
| 5. Study-Flow Density & Scroll Cost | **2** | **1** | Reader pill/toolbar consume/cover reading area (`P0-02`, `P0-04`, `P2-07`); Review grades below fold (`P2-03`); Diagnostic brush traps scroll (`P2-04`); HanziLab 3-pane crush at iPad portrait (`P1-01`) |
| 6. PWA / Platform Integration | **2** | **2** | Standalone meta + `viewport-fit=cover` present, but PWA icon/theme metadata gaps (`P2-01`), update banner overlap/small targets (`P2-02`), audio/recording/ASR resilience (`P1-08`), Pencil/pointer parity (`P2-06`) |
| **Total** | **10 / 24 (41.7%)** | **9 / 24 (37.5%)** | Both devices sit in the **“major rework required”** band for this rubric (0–11) |

### 2.4 Impeccable 5-dimension health score (`/20`)

| Impeccable dimension | Score | Basis |
| --- | :---: | --- |
| Accessibility | **2 / 4** | Good labeling/focus-visible/reduced-motion/16px inputs and many 44pt controls, offset by extensive sub-44pt targets (`P1-05`), hover-only pinyin (`P1-02`), unlabeled Workshop text fields and missing focus containment (`P1-04`, `P1-06`), `title`-only affordances (`P3-01`) |
| Performance | **3 / 4** | Composited progress bars (`ReviewPage.tsx:476-488`, `QuizPage.tsx:2170-2177`), CSS-variable theming, CacheFirst Workbox rules for illustrations, hanzi stroke data and local/CDN audio (`vite.config.ts:18-66`), no layout-thrashing code found; minor init-only canvas sizing (`P2-08`) |
| Theming | **2 / 4** | Strong CSS variables, dynamic `theme-color` meta (`index.html:10`), tone colors, reduced-transparency and high-contrast media blocks (`index.css:359-380`); however manifest `theme_color` is stale `#C83E2B` vs `#FAF7F2` and icon set is SVG-only (`P2-01`) |
| Responsive Design | **1 / 4** | Breakpoints proxy for device type instead of size classes (`P1-07`); landscape shell failure (`P0-01`); HanziLab 1024 crush (`P1-01`); tablet Split View/safe-area failures (`P0-02`, `P0-04`) |
| Implementation Integrity **(CRITICAL)** | **1 / 4** | Fake non-draggable grabber and non-swipe-dismissible sheet (`P1-06`, `Layout.tsx:563-565`), hover-only visibility (`P1-02`), unsupported `interactive-widget` relied on without `visualViewport` (`P1-03`), missing PWA icon variants (`P2-01`), no audio interruption handling (`P1-08`) |
| **Total** | **9 / 20 (45%)** | **Poor** band (6–9) on the Impeccable scale; next band “Acceptable” starts at 10 |

### 2.5 Top 5 P0/P1 findings and measured impact

| Rank | ID | Finding | Device states | Source-verified impact |
| :---: | --- | --- | --- | --- |
| 1 | **P0-01** | Compact-height desktop sidebar clips footer/status and ignores the 47px left safe area | iPhone landscape 926×428 | Sidebar content `77 + 328 + 33.5 + 58 ≈ 496.5px` against `428px`; brand+nav end at `405px`, leaving `23px` for `≈91.5px` of status+footer → **≈68.5px clipped**, so **Settings/theme/cloud status cannot be reached**; the first 47px of the sidebar sits under the left inset |
| 2 | **P0-02** | Sticky Reader toolbar and Quiz exam bar pin without accounting for the sticky header / status bar | iPhone portrait standalone (428), iPad 1/2 Split (678), Slide Over (320), iPad portrait/landscape/2-3 Split (≥768) | Standalone mobile header is `47+34+10+1 = 92px` tall (unlayered `.pt-safe` overrides `py-2.5` top padding, leaving `0px` breathing gap); toolbar sticks at `top-12 = 48px` → **`44px` of the ≈62px toolbar is covered**; at 678/320 with 24px safe top: `69−48 = 21px` covered. At `md:top-0` on iPad: **24px of toolbar / exam bar is under the status bar** |
| 3 | **P0-03** | Immersive focus mode unmounts chrome but keeps only `py-4` (16px) top padding; shell adds no horizontal safe-area padding | iPhone portrait + landscape, iPad portrait/landscape/Split/Slide Over standalone (Review/Quiz focus and Reader) | `47px` iPhone top inset vs `16px` immersive top padding → **31px of top content in the unsafe band**; iPad `24−16 = 8px`. In immersive mode the `max-w-[760px] mx-auto` wrapper happens to clear the 47px landscape side insets (83px margin at 926px), but in normal iPhone-landscape mode `<main>` has only `sm:px-6` = 24px right padding vs the 47px right inset → **23px of content in the right inset band**; sticky exam bar sits at `y=0` |
| 4 | **P0-04** | Reader audio pill centered to viewport at ≥768px and over-wide for 320px | iPad portrait 1024, 2/3 Split 908, iPhone landscape 926, Slide Over 320 | Pill left edge `W/2−300`; sidebar overlap `556−W/2` = **44px (1024), 93px (926), 102px (908)**; z-30 pill covers **≈32px, ≈81px, ≈90px** of the 112px Settings footer button width respectively. At 320: inner `288−20 = 268px` vs children `≈300px` → **≈32px overflow** |
| 5 | **P1-03** | No virtual-keyboard avoidance; fixed bars stay under the keyboard | iPhone portrait typing (Review, Quiz, Workshop), iPad on-screen keyboard | Keyboard `≈336px` leaves visual viewport `926−336 = 590px` while layout viewport stays `926px`; after 92px header only **498px** remains; fixed bottom nav (`83px` tall), Reader pill (`bottom 68+34 = 102px`) and sticky Quiz bars stay anchored to the layout viewport → hidden behind the keyboard while typing |

### 2.6 Highest-leverage remediation

1. **Stop switching the shell on width alone.** Gate the desktop sidebar on a height-aware/`lg` condition, make it scrollable, and add safe-left padding (`P0-01`, `P1-07`).
2. **Introduce one sticky-offset contract** for header/status-bar/safe-area so Reader and Quiz toolbars never pin under chrome (`P0-02`, `P0-03`).
3. **Anchor overlays to the content column**, not the viewport: Reader pill, word popover, update banner (`P0-04`, `P2-02`).
4. **Add a `visualViewport` keyboard hook** plus `inputMode`/`enterKeyHint` and real labels on all inputs (`P1-03`, `P1-04`).
5. **Raise every interactive control in §6 to ≥44×44pt** with padding/pseudo-elements while keeping visual density (`P1-05`).

---

## 3. Eight-State Device Geometry & Viewport-vs-Container Math Matrix

### 3.1 Layout primitives, breakpoints, and formulas

Verified layout primitives:

- Shell root: `flex flex-col md:flex-row` (`src/components/Layout.tsx:357`).
- Desktop sidebar: `hidden md:flex md:w-64 md:flex-col md:sticky md:top-0 md:h-screen` (`Layout.tsx:360`); brand `px-5 py-5` (`:361`); nav `flex-1 p-3 space-y-1` (`:371`); 7 links `px-3 py-2.5 text-sm` (`:381`); status row `px-4 py-2 text-[0.6875rem] border-t` (`:402-425`); footer `p-3 border-t flex items-center gap-2` with two `flex-1 px-3 py-2 text-xs border` buttons (`:427-444`). No `overflow-y-auto` on the sidebar or nav; no left/right `env(safe-area-inset-*)` padding anywhere in the sidebar or `.pt-safe`/`.pb-safe` (`src/index.css:254-261`).
- Mobile header: `md:hidden sticky top-0 z-30 pt-safe ... px-4 py-2.5` (`Layout.tsx:451`). `.pt-safe { padding-top: env(safe-area-inset-top) }` (`src/index.css:259-261`) is unlayered CSS and overrides the layered `py-2.5` top padding, leaving `0px` top padding in Safari and `0px` breathing gap below the notch in standalone; with `34px` header buttons (`p-2` + `w-4 h-4` + `border`, `Layout.tsx:462,470`), header height = `safe_top + 34 + 10 + 1 = safe_top + 45px` (`92px` standalone at 47px inset; `45px` in Safari; `69px` at 24px iPad inset).
- `<main>`: non-immersive inner wrapper `max-w-[960px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8`; immersive inner wrapper `max-w-[760px] mx-auto px-4 sm:px-6 py-4 sm:py-6` (`Layout.tsx:487-492`). `<main>` itself has bottom padding only (`:481-485`).
- Bottom nav: `md:hidden fixed bottom-0 inset-x-0 ... pb-safe ... grid grid-cols-5`, tabs `min-h-[49px]` (`Layout.tsx:499-544`); `.pb-safe { padding-bottom: max(0.75rem, env(safe-area-inset-bottom)) }` (`index.css:255-257`).
- More sheet and overlay roots are `md:hidden` (`Layout.tsx:548-549`) and are conditionally unmounted when `hideMobileNav || immersiveMode` (`:499`, `:548`; wired from `App.tsx:401-402`).
- Reader toolbar: `sticky top-12 md:top-0 ... px-3 py-2 flex flex-wrap` (`ReaderPage.tsx:1022-1024`), min content row height 44px (`min-h-[44px]` buttons), so toolbar height ≈ `8+8+44+2 = 62px`.
- Reader audio pill: `fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-5 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-[600px] ... px-2.5 py-1.5` (`ReaderPage.tsx:2687`).
- Quiz exam bar: `sticky top-0 z-20 ... px-4 py-3` (`QuizPage.tsx:2080`); bottom action bars `sticky ... bottom-[calc(0.75rem+env(safe-area-inset-bottom))]` when focused, else `bottom-[calc(4.5rem+env(safe-area-inset-bottom))]`, `md:bottom-3` (`QuizPage.tsx:3101-3108`, `:3161-3167`).
- HanziLab workspace: `grid grid-cols-1 lg:grid-cols-12 gap-4 items-start`; rail `hidden lg:block lg:col-span-3 lg:sticky lg:top-4`; center `lg:col-span-4 lg:sticky lg:top-4`, card `p-4`, canvas wrapper `w-full max-w-[260px] aspect-square`; right pane `lg:col-span-5` (verified `:1601-1603`, `:1647-1648`, `:1699`, summary `:1601`; the right pane is the remaining 5 columns) (`HanziLabPage.tsx:1601-1648,1699`).
- Bottom nav visibility: visible only `<768px` and when `!(hideMobileNav || immersiveMode)`; More sheet only `<768px`; sidebar only `≥768px` and `!immersiveMode`.

Breakpoint table:

| Range | Name | Horizontal padding (`<main>` inner) | Shell | Reader toolbar sticky `top` | Reader pill bottom | Notable page changes |
| --- | --- | --- | --- | --- | --- | --- |
| `<640px` | base | `16px` (`px-4`) | Mobile header + bottom nav + More | `48px` (`top-12`) | `68px + safe_bottom` | Card `p-6`, prompt `text-6xl`, speed cycle button |
| `640–767px` | `sm` | `24px` (`sm:px-6`) | Same mobile shell | `48px` | `68px + safe_bottom` | Card `sm:p-8`, prompt `sm:text-7xl`, Dashboard tabs `sm:min-h-[36px]` |
| `768–1023px` | `md` | `24px` (`sm:px-6`; `lg` not active) | Desktop sidebar `256px`; header/bottom nav/More hidden | `0px` (`md:top-0`) | `20px` (`md:bottom-5`) | Bottom-nav offsets retained elsewhere (`4.5rem`) |
| `≥1024px` | `lg` | `32px` (`lg:px-8`) | Desktop sidebar `256px` | `0px` | `20px` | HanziLab 12-col 3-pane; wrapper caps at `960px` |

Formulas (used in every row):

```text
sidebar_w      = 256 if W >= 768 else 0
main_w         = W - sidebar_w
pad            = 16 if W < 640, 24 if 640 <= W < 1024, 32 if W >= 1024
wrapper_max    = 760 (immersive) or 960 (normal)
content_w      = min(wrapper_max, main_w) - 2*pad
header_h       = safe_top + 45        # standalone (34px buttons + 10px pb + 1px border); 45 in Safari; 55+safe_top once py-2.5 top padding is restored
bottom_nav_h   = 49 + max(12, safe_bottom)
pill_left      = W/2 - min(600, W - 32)/2        # at md+ W>=768 => W/2 - 300
pill_overlap   = max(0, 256 - pill_left)
pill_center_x  = W/2
content_center = 256 + main_w/2 = W/2 + 128      # at md+
```

### 3.2 Eight-state geometry matrix

| # | Device / state | Viewport (W×H) | Shell & active breakpoints | Safe insets (standalone) | Chrome heights | `<main>` inner content width | Critical geometry outcome |
| :-: | --- | --- | --- | --- | --- | --- | --- |
| 1 | iPhone 13 Pro Max portrait | `428 × 926` | Base mobile shell (header + bottom nav + More); `px-4` | top `47`, bottom `34` | Header `92` standalone (`45` Safari); bottom nav `83` standalone (`61` Safari) | `428 − 32 = 396px` | Reader toolbar pinned at `48px` is **`44px` behind the `92px` header** standalone (`0` overlap in Safari: `48 > 45`, though `0px` top padding makes header lopsided); immersive top padding `16` leaves **31px** under the 47px top inset; keyboard visual viewport `590px` (`P0-02`, `P0-03`, `P1-03`) |
| 2 | iPhone 13 Pro Max landscape | `926 × 428` | `md` active, `<lg`: desktop sidebar `256`; header/bottom nav/More hidden; `sm:px-6` | left/right `47`, bottom `21`, top `0` | Sidebar sticky `h-screen = 428`; no mobile chrome | `926 − 256 − 48 = 622px` | Sidebar content `≈496.5px > 428px` → **≈68.5px clipped** (footer/status unreachable, `P0-01`); sidebar ignores 47px left inset; Reader pill overlaps sidebar **93px** and covers **≈81px** of Settings (`P0-04`); sidebar spans x `0–256` under the 47px left inset, and main content right edge at `926−24 = 902` leaves **23px** (`902−879`) of content in the 47px right inset band (`P0-01`, `P0-03`) |
| 3 | iPhone 13 Pro Max portrait + software keyboard | layout `428 × 926`; visual `428 × 590` (assumed 336px keyboard) | Base mobile shell; layout viewport does not resize on iOS Safari | top `47`, bottom `34` | Header `92`; bottom nav `83`; Reader pill bottom `68 + 34 = 102`; Quiz bars bottom `12+34 = 46` (focused) / `72+34 = 106` (non-focused) | `396px` | Visual viewport `590px`; usable band below header `590 − 92 = 498px`; fixed bottom nav (y from `843–926`), Reader pill (`bottom 102 → 58px tall spans 766–824`), and sticky bottom bars remain anchored to layout viewport bottom → **inside the keyboard zone (0–336px from bottom)**; no `visualViewport` code in `src/` (`P1-03`) |
| 4 | iPad Air 13 M2 portrait | `1024 × 1366` | `lg` + `md`: desktop sidebar `256`; `lg:px-8` | top `24`, bottom `20` | Header hidden; no bottom nav | `1024 − 256 − 64 = 704px` | Reader toolbar & Quiz exam bar at `top-0` → **24px under status bar** standalone (`P0-02`); immersive top `16` vs `24` → **8px unsafe** (`P0-03`); pill left `212` overlaps sidebar **44px**, covering **≈32px** of Settings (`P0-04`); HanziLab center canvas **192px** (`224−32`) vs 260 max = **−68px / −26.2%**, rail tiles `(140−6)/2 = 67px` (`P1-01`) |
| 5 | iPad Air 13 M2 landscape | `1366 × 1024` | `lg` + `md`: desktop sidebar `256`; `max-w-960` caps wrapper | top `24`, bottom `20` | Header hidden; no bottom nav | `min(960, 1110) − 64 = 896px` | Toolbar/exam bar at `top-0` → **24px under status bar** (`P0-02`); immersive `8px` unsafe top (`P0-03`); pill left `683 − 300 = 383` → **no sidebar overlap** (`383 > 256`) but center `683` is **128px left of content center 811** (`P0-04`); HanziLab canvas `288 − 32 = 256px` (≈max), rail tile `(188−6)/2 = 91px` |
| 6 | iPad Slide Over | `320 × 1024` (portrait-host `320 × 1366` identical in width) | Base (<640): mobile header + bottom nav + More; `px-4`; `sm`/`md` inactive | assumed window top `0`, bottom `20` (if 0, see notes) | Header `45` (69 if 24px top inset); bottom nav `69` (61 if safe bottom 0) | `320 − 32 = 288px` | Toolbar `top 48` clears `45px` header by 3px (overlap **`21px`** if 24px window top inset); pill outer `288` / inner `268` vs children `≈300` → **≈32px overflow** (`P0-04`); pill bottom `88` clears `69` nav by 19px; Reader toolbar packs 12 controls into 288px → heavy wrap (`P2-07`) |
| 7 | iPad 1/2 Split View | `678 × 1024` | `sm` active, `md` inactive: mobile header + bottom nav + More; `sm:px-6` | top `24`, bottom `20` | Header `69`; bottom nav `69` | `678 − 48 = 630px` | Reader toolbar `top 48` → **`21px` behind `69px` header** (`P0-02`); pill width `min(600, 646) = 600`, x `39–639`, bottom `88` clears nav `69` by 19px; no sidebar, centered to content; immersive top `16` vs `24` → 8px unsafe (`P0-03`) |
| 8 | iPad 2/3 Split View | `908 × 1024` | `md` active, `<lg` (1024): desktop sidebar `256` (**28.2%** of width); header/bottom nav/More hidden; `sm:px-6` | top `24`, bottom `20` | Sidebar sticky `h-screen = 1024` (fits `≈496.5`); no mobile chrome | `908 − 256 − 48 = 604px` | Toolbar/exam bar at `top-0` → **24px under status bar** (`P0-02`); pill left `154` overlaps sidebar **102px**, covering **≈90px** of Settings (`P0-04`); HanziLab stays single-column (`lg` inactive); no More sheet at any width ≥768 (`P1-07`, `P1-06`) |

### 3.3 Supporting arithmetic

#### 3.3.1 Sidebar vertical stack (iPhone landscape `428px` height)

| Segment | Source | Height |
| --- | --- | ---: |
| Brand block | `Layout.tsx:361-369`: `px-5 py-5` (20+20), 36px seal (`w-9 h-9`), 1px bottom border | `36 + 40 + 1 = 77px` |
| Nav | `Layout.tsx:371-399`: `p-3` 24 + `7 × 40px` links (`py-2.5` 20 + `text-sm` line-height 20) + `6 × 4px` gaps (`space-y-1`) | `24 + 280 + 24 = 328px` |
| Status row | `Layout.tsx:402-425`: `py-2` 16 + 11px text normal line ≈16.5 + 1px border | `≈33.5px` |
| Footer | `Layout.tsx:427-445`: `p-3` 24 + button height (`py-2` 16 + `text-xs` 16 + border 2 = 34) | `≈58px` |
| **Total** | | **`≈496.5px`** |
| Brand + nav | `77 + 328` | `405px` |
| Remaining at 428px | | `23px` |
| Status + footer deficit | `23 − (33.5 + 58)` | **`≈68.5px` clipped** |

The `<aside>` is `md:h-screen` with no `overflow-y-auto` and its parent is the page's flex column (`Layout.tsx:357-360`); the `<nav>` is `flex-1` with no overflow scrolling (`:371`). Content below the fold is simply outside the 428px sticky box. Sidebar buttons are also only `34px` high (`:431`, `:440`) and the sidebar has no left `env(safe-area-inset-left)` padding (`:360-444`; `index.css:254-261` has only `.pb-safe` and `.pt-safe`).

#### 3.3.2 Sticky toolbar vs header / status bar

| State | Header bottom / status inset | Toolbar sticky `top` | Covered toolbar height |
| --- | ---: | ---: | ---: |
| iPhone portrait, standalone | `47 + 34 + 10 + 1 = 92px` | `48px` (`top-12`) | **`44px` of ≈62px** |
| iPhone portrait, Safari | `0 + 34 + 10 + 1 = 45px` | `48px` | `0px` (3px gap; 0px top padding due to `.pt-safe`) |
| Slide Over 320, top inset 0 | `45px` | `48px` | `0px` (3px gap; **`21px`** if 24px window inset) |
| 1/2 Split 678, standalone | `24 + 34 + 10 + 1 = 69px` | `48px` | **`21px`** |
| iPhone landscape 926 (header hidden) | top inset `0` (layout starts at x=0; left inset ignored separately) | `0px` (`md:top-0`) | `0px` top; sidebar spans under 47px left inset |
| iPad portrait 1024 / landscape 1366 / 2/3 Split 908, standalone | status inset `24px` | `0px` (`md:top-0`) | **`24px`** |
| Same iPad states, Safari (safe top 0) | `0px` | `0px` | `0px` |

Quiz exam bar (`QuizPage.tsx:2080`) uses `sticky top-0 z-20` with **no breakpoint offset**: with the mobile header mounted (non-focused exam) it scrolls under the `z-30` header (header heights `45px` Safari / `92px` standalone / `69px` 1/2 Split at 24px inset); with `focusedStudy` it becomes immersive (`Layout.tsx:450,490`, `App.tsx:402`) and instead sits under the `47px` iPhone portrait / `24px` iPad status-bar area because the immersive wrapper has only `py-4` (16px).

#### 3.3.3 Reader audio pill positioning and overflow

Pill geometry at `md+`: `max-w-[600px]`, `left-1/2 -translate-x-1/2`, `w-[calc(100%-2rem)]`; for `W ≥ 768`, `W − 32 ≥ 736 > 600`, so width = `600px` and left edge = `W/2 − 300`. Sidebar right edge = `256px`. Footer buttons occupy `x = 12…244`: p-3 = 12px, gap `8px`, each button `(256 − 24 − 8)/2 = 112px` wide → Theme `x = 12…124`, Settings `x = 132…244`. Pill bottom `20px`, height ≈ `44 (tallest child) + 12 (py-1.5) + 2 (border) = 58px` → vertical band `bottom 20…78px`; footer buttons occupy bottom `12…46px` (`p-3` bottom 12 + 34px button height) → vertical overlap is real.

| Width state | Pill outer / left edge | Sidebar overlap (`556 − W/2`) | Settings button width covered | Pill center vs content center |
| --- | --- | ---: | ---: | --- |
| `1024` iPad portrait | `600px`, x `212…812` | **`44px`** | x `212…244` = **`32px`** of 112px | `512` vs `640`: **128px left** |
| `1366` iPad landscape | `600px`, x `383…983` | `0px` (`383 > 256`) | `0px` | `683` vs `811`: **128px left** |
| `926` iPhone landscape | `600px`, x `163…763` | **`93px`** | x `163…244` = **`81px`** of 112px | `463` vs `591`: **128px left** |
| `908` 2/3 Split | `600px`, x `154…754` | **`102px`** | x `154…244` = **`90px`** of 112px | `454` vs `582`: **128px left** |
| `678` 1/2 Split | `600px`, x `39…639` | `0px` (mobile shell) | n/a | `339` vs `339`: aligned |
| `428` iPhone portrait | `396px`, x `16…412` | `0px` | n/a | aligned |
| `320` Slide Over | `288px` outer, x `16…304`; inner `288 − 2×10 = 268px` | `0px` (mobile shell) | n/a | aligned |

320px child-width estimate (fixed non-shrinking parts): play `44px` (`w-11 h-11 shrink-0`, `ReaderPage.tsx:2694`); A-B toggle `px-3` 24 + icon 14 + gap 6 + text "A-B Loop" 8 chars × ~6.6px ≈ 53 → `≈97px` (`:2709`); mobile speed button `min-w-[52px]` = `52px` (`:2748`); Shadow `px-3` 24 + icon 14 + gap 6 + "Shadow" 6 × ~6.6 ≈ 40 → `≈84px` (`:2761`, summary estimate `≈88px`); four `gap-1.5` gaps = `24px`. Total `≈44 + 97 + 52 + 84 + 24 = 301px` (summary baseline `≈300px`). `301 − 268 = ≈33px` overflow (reported as `≈32px` using summary's rounded 300px). Text widths are approximate; the structural mismatch (`min-w 52` + `shrink-0` play + nowrap labels + gaps > 268) is source-verified, exact pixel overflow is verified in §8.

#### 3.3.4 HanziLab `lg` 12-column arithmetic

Grid: `lg:grid-cols-12 gap-4` (`gap 16px`). Total column gaps = `11 × 16 = 176px`.

| Width state | Inner width | Column `(inner − 176)/12` | Rail `span-3` (`3c+32`) | Center `span-4` (`4c+48`) | Center card inner (`−32 p-4`) | Canvas vs `max-w-[260px]` | Rail inner (`−24 p-3`) → 2-col tile `(inner−6)/2` |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| iPad portrait `1024` (`lg` active) | `704px` | `(704−176)/12 = 44px` | `164px` | `224px` | **`192px`** | **−68px / −26.2%** (`192/260 = 73.8%`) | `140px` → **`67px`** |
| iPad landscape `1366` (`lg` active) | `896px` | `(896−176)/12 = 60px` | `212px` | `288px` | `256px` | −4px / −1.5% (fills canvas) | `188px` → `91px` |
| 2/3 Split `908` (`lg` inactive) | `604px` | n/a (single col) | hidden | `100%` | `604 − 32 = 572px` capped by wrapper `max-w-[260px]` | full `260px` wrapper | n/a |
| Slide Over `320` (`lg` inactive) | `288px` | n/a | hidden | `100%` | `288 − 32 = 256px` wrapper → `256px` | fits wrapper (≈260) | n/a |
| iPhone portrait `428` (`lg` inactive) | `396px` | n/a | hidden | `100%` | wrapper `min(260, 396−?)` → `260px` | full | n/a |

**Why 1024px is the failure point:** the grid activates at `lg = 1024px` exactly when the viewport can be as narrow as `1024px`; with the sidebar taking `256px` and `lg:px-8` taking `64px`, only `704px` remains for 12 columns and 11 gaps. The `span-4` center pane (`224px`) minus `p-4` padding (`32px`) leaves `192px` for a canvas whose own container allows `260px`. Fixing center to `span-5` still yields only `5×44 + 4×16 = 284px` → `252px` inner; combining `gap-3` (12px) with `span-5` gives column `(704−132)/12 = 47.67px` → `5×47.67+4×12 = 286.3px` → `254.3px` inner (≈98% of 260px), or defer 3-pane to `xl`/container ≥900px. See `P1-01`.

---

## 4. Global Shell, Navigation & Platform Audit

### 4.1 Master finding index (28 findings)

Every finding is listed once here and detailed either below (shell/navigation/platform) or in §5 (page/component-scoped, same fields). Counts match §2.2: **P0 = 4, P1 = 10, P2 = 9, P3 = 5, total 28**.

| ID | Sev | Finding | Primary evidence | Detailed in |
| --- | :---: | --- | --- | --- |
| **P0-01** | P0 | Landscape/compact-height desktop sidebar clips status, theme, Settings; ignores 47px left safe inset | `src/components/Layout.tsx:360-445` | §4.2 |
| **P0-02** | P0 | Reader sticky toolbar and Quiz exam bar pin under sticky header / status bar | `ReaderPage.tsx:1022`, `QuizPage.tsx:2080`, `Layout.tsx:451` | §4.2 |
| **P0-03** | P0 | Immersive focus mode ignores top safe area; shell ignores horizontal safe insets | `Layout.tsx:480-492`, `App.tsx:401-402` | §4.2 |
| **P0-04** | P0 | Reader audio pill is viewport-centred: overlaps sidebar and Settings; overflows at 320px | `ReaderPage.tsx:2687-2789` | §4.2 |
| **P1-01** | P1 | HanziLab 3-pane `lg` grid crushes canvas to 192px at iPad portrait 1024; rail tiles 67px; 32px arrows | `HanziLabPage.tsx:1601-1699`, `:1614`, `:1622` | §5.3 |
| **P1-02** | P1 | Reader pinyin for non-shown tokens is hover-only (`opacity-0 group-hover:opacity-60`) | `ReaderPage.tsx:1937-1947` | §5.2 |
| **P1-03** | P1 | No virtual-keyboard avoidance; fixed bars stay behind iOS keyboard | `index.html:7`, `Layout.tsx:480-543`, `ReaderPage.tsx:2687` | §4.3 |
| **P1-04** | P1 | Form input ergonomics: no `inputMode`/`enterKeyHint`; unlabeled Workshop inputs; inconsistent autocorrect/autocapitalise attributes | §6.2 | §4.3 |
| **P1-05** | P1 | Systemic sub-44pt touch targets across shell, Diagnostic, Workshop, Quiz, Reader | §6.1 | §4.3 |
| **P1-06** | P1 | More/Settings sheets lack swipe-to-dismiss and a working grabber; dialogs do not trap/restore focus | `Layout.tsx:548-577`, `:145-169`, `:834-870` | §4.3 |
| **P1-07** | P1 | Width-only breakpoints proxy for device/orientation; sidebar at 768–1023 has no hide/collapse control | `Layout.tsx:360`, `:499-502`; no size-class/container logic in `src/index.css` | §4.3 |
| **P1-08** | P1 | Audio/recording/ASR lacks interruption, background and mime-type resilience | `audio.ts:131`, `:190-198`, `:418`, `:440`; `pronunciation.ts:160-204` | §4.3 |
| **P1-09** | P1 | FSRS Daily Review buried 2 taps deep inside `More` (dot-only badge) & pushed below iPhone Dashboard fold | `Layout.tsx:74-86`, `:537-542`; `Dashboard.tsx:307-347`, `:350-495` | §4.3 |
| **P1-10** | P1 | Container-unaware `sm:`/`md:`/`lg:` column crush (`HanziLab`, `BookSeriesShelf`, `Diagnostic`) & ~390px HanziLab iPhone pushdown | `HanziLabPage.tsx:721-791`, `:1568`, `:1668`, `:1721`; `BookSeriesShelf.tsx:32,53,84`; `DiagnosticPage.tsx:1316-1409` | §4.3 |
| **P2-01** | P2 | PWA metadata gaps: no `apple-touch-icon`, SVG-only “any maskable” icon, stale manifest theme colour | `index.html:28-29`, `public/manifest.webmanifest:7-16`, `vite.config.ts:10-12` | §4.4 |
| **P2-02** | P2 | PWA update banner overlaps bottom nav/pill, uses sub-44pt actions, no safe-area offset | `PwaUpdateBanner.tsx:13-37`, `App.tsx:554` | §4.4 |
| **P2-03** | P2 | Review card density pushes pinyin/rating actions below the fold on iPhone | `ReviewPage.tsx:585-592`, `:725-734`, `:829-834`, `:964-990` | §5.5 |
| **P2-04** | P2 | Diagnostic brush mode traps page scroll (`touch-none` over the grid); small tile controls | `DiagnosticPage.tsx:1315-1319`, `:1368-1409` | §5.4 |
| **P2-05** | P2 | Workshop measure-word table scrolls horizontally; dense small buttons/selects and unlabeled text fields | `WorkshopPage.tsx:945-968`, `:2114-2131`, `:2196-2214`, `:2426-2447` | §5.7 |
| **P2-06** | P2 | Apple Pencil/pointer parity: mouse leniency 1.3 vs finger/Pencil 1.05; StrokeQuizCanvas fixed 1.2 | `HanziLabPage.tsx:1700-1702`, `StrokeQuizCanvas.tsx:139`, `:178` | §4.4 |
| **P2-07** | P2 | Reader sticky toolbar wraps into a multi-row bar at narrow widths, consuming reading area | `ReaderPage.tsx:1022-1162` | §5.2 |
| **P2-08** | P2 | `StrokeQuizCanvas` sizes only at init; no resize/orientation observer | `StrokeQuizCanvas.tsx:126` | §5.8 |
| **P2-09** | P2 | Under-utilized 13-inch iPad Air M2 landscape canvas, sub-scale Apple Pencil canvas, & touch/keyboard shortcut leakage | `Layout.tsx:491`, `ReviewPage.tsx:474,578,756,798,820,834,983`, `QuizPage.tsx:2075`, `ReaderPage.tsx:1328`, `HanziLabPage.tsx:328`, `DiagnosticPage.tsx:1058,1149,1160,1168` | §4.4 |
| **P3-01** | P3 | `title`-only tooltips for status, sandhi notes and tile provenance | `Layout.tsx:402-425`, `ReaderPage.tsx:1926-1929`, `DiagnosticPage.tsx:1326-1334` | §4.5 |
| **P3-02** | P3 | Reader token hit area below 44pt (inline `px-1 py-0.5`) | `ReaderPage.tsx:1931` | §5.2 |
| **P3-03** | P3 | Hover capability gating inconsistent between custom CSS `(hover:hover) and (pointer:fine)` and Tailwind v4's default `(hover:hover)` | `index.css:222-229`, `:1-2`, `package.json:27`, `ReaderPage.tsx:1939` | §4.5 |
| **P3-04** | P3 | Anchor-based controls (`<a>` nav rows/tabs) get no press feedback; only `button`/`[role=button]` scale | `index.css:208-220`, `Layout.tsx:376-386`, `:508-523` | §4.5 |
| **P3-05** | P3 | 10px badges below the 11pt HIG floor; 11px labels widespread | `DiagnosticPage.tsx:578`, `:998`, `HanziLabPage.tsx:1884`, `BookSeriesShelf.tsx:109` | §4.5 |

---

### 4.2 P0 — Blocking failures on target device states

#### P0-01 — Compact-height sidebar clips status, theme and Settings and ignores the left safe inset
- **Severity / phase:** P0 · Phase 1.
- **Affects:** iPhone 13 Pro Max landscape `926×428` (Safari and standalone); Stage Manager windows `≥768px` wide with height `≲540px`.
- **Where:** `src/components/Layout.tsx:360` (`hidden md:flex md:w-64 md:flex-col md:sticky md:top-0 md:h-screen`), `:361-369` brand block (`px-5 py-5`, 36px seal + 20/20 padding + 1px border = **77px**), `:371` (`nav` `flex-1 p-3 space-y-1`; 7 links in `:372-399`), `:381` row geometry (`px-3 py-2.5 text-sm` = 20px line + 20px padding = 40px), `:402-425` status row (`px-4 py-2 text-[0.6875rem]` → ≈16px line + 16px padding + 1px border ≈ **33.5px**), `:427-445` footer (`p-3` 24px + `border-t` 1px + `px-3 py-2 text-xs` buttons: 16px line + 16px padding + 2px border = **34px** → **58px** incl. padding; ≈59px with border). No `overflow-y-auto` on `<aside>` or `<nav>`, no `env(safe-area-inset-left/right)` in the sidebar, and `src/index.css:254-261` defines only `.pb-safe`/`.pt-safe`.
- **Verified geometry / impact:** Nav min-height = `24 (p-3 top+bottom) + 7×40 (rows) + 6×4 (space-y-1 gaps) = 24 + 280 + 24 = 328px`. Brand + nav end at `77 + 328 = 405px` of the `428px` sticky sidebar height, leaving **23px**. Status + footer need `≈33.5 + 58 = 91.5px`; deficit `91.5 − 23 = 68.5px` (total content `≈496.5px > 428px`, matching §2.5/§3.2). Because `<aside>` is `md:h-screen` with no internal scroll, the status row and both footer buttons (**Toggle color theme**, **Settings**) are laid out below the 428px box and cannot be scrolled into view. In addition the sidebar spans `x = 0…256`, so its first `47px` (seal mark, icon and label starts, status dot) sit under the iPhone landscape left safe-area/rounded-corner band.
- **HIG / WCAG basis:** `references/hig/sidebars.md › Desktop (macOS) (line 50)` warns against critical actions at the bottom of a sidebar; `references/hig/sidebars.md › Best practices (line 24)` recommends letting people hide the sidebar; `references/hig/layout.md › Guides and safe areas (line 80)` (respect the safe area); `references/hig/layout.md › Size classes (line 66)` (layout by available space, not device/orientation). WCAG 2.2: **1.4.10 Reflow (AA)** (settings/theme reachable without clipping at the available height), **1.3.4 Orientation (AA)** (portrait works but landscape blocks core settings), **2.4.11 Focus Not Obscured (Minimum) (AA)**.
- **Concrete fix:**
  1. Gate the desktop sidebar on height as well as width, or fall back to the mobile shell in compact-height windows: e.g. `useMediaQuery('(min-width: 768px) and (min-height: 560px)')` (or a Tailwind custom variant `md-tall:[@media(min-width:768px)_and_(min-height:560px)]:flex`) so `926×428` keeps the header + bottom nav + More sheet instead of the sidebar.
  2. If the sidebar stays visible, make it scrollable: `aside … overflow-y-auto overscroll-contain min-h-0`, `nav … flex-none` (not `flex-1` collapsing), replace `h-screen` with `h-[100dvh]`, and shrink rows below 560px height (e.g. `py-2` → 36px rows: `77 + (24 + 7×36 + 24) + 91.5 = 468.5px`, still taller than 428px, so scrolling or the mobile shell is still required).
  3. Add safe-area padding: `pl-[env(safe-area-inset-left)]` on `aside` with `w-[calc(16rem+env(safe-area-inset-left))]` (so inner content keeps 256px), plus `pr-[env(safe-area-inset-right)]` where the sidebar meets the home-indicator side in reverse orientation, and `padding-inline` maxima on nav rows/footer.

#### P0-02 — Reader toolbar and Quiz exam bar pin under the header / status bar
- **Severity / phase:** P0 · Phase 1.
- **Affects:** iPhone 13 Pro Max portrait standalone (`428×926`); iPad Air 1/2 Split (`678`), Slide Over (`320`), 2/3 Split (`908`), portrait (`1024`) and landscape (`1366`) standalone. iPhone portrait **Safari** clears because `env(safe-area-inset-top) = 0`.
- **Where:** `src/pages/ReaderPage.tsx:1022` (`sticky top-12 md:top-0 …`, toolbar `z-20`, `:1023`), `src/pages/QuizPage.tsx:2080` (exam bar `sticky top-0 z-20 … px-4 py-3`), `src/components/Layout.tsx:451` (mobile header `md:hidden sticky top-0 z-30 pt-safe … px-4 py-2.5`), `src/index.css:259-261` (`.pt-safe { padding-top: env(safe-area-inset-top); }`), `Layout.tsx:359,450` (immersive mode unmounts header and sidebar), `src/App.tsx:401-402`, `QuizPage.tsx:440-445` (exam/focus sets `immersiveMode`).
- **Verified geometry / impact:**
  - **Unlayered `.pt-safe` cascade bug:** `.pt-safe { padding-top: env(safe-area-inset-top); }` (`src/index.css:259-261`) is unlayered CSS, so it overrides Tailwind `@layer utilities` `py-2.5`'s `padding-top`. That leaves **`0px` top padding** in Safari browser mode (lopsided header) and **`0px` breathing gap** below the 47px notch in standalone PWA.
  - Mobile header height (consistent with `34px` header buttons at `Layout.tsx:462,470`): standalone = `env(safe-area-inset-top) 47 + content row 34 + bottom padding 10 + border 1 = 92px`; Safari = `0 + 34 + 10 + 1 = 45px`.
  - Reader toolbar pinned at `top-12 = 48px`: in iPhone portrait standalone the header covers `92 − 48 = 44px` of the toolbar's top (toolbar height ≈ `44 + 16 + 2 = 62px`); the top 44px (register tabs and first row of controls) sit under the `z-30` header while the page scrolls.
  - At `678` and `320` with a 24px top inset, header height = `24 + 34 + 10 + 1 = 69px`; overlap = `69 − 48 = 21px`.
  - At `md+` (`1024`, `1366`, `908`) the header/sidebar split is replaced by the desktop shell and the toolbar uses `md:top-0`; in standalone the first `24px` (iPad status bar) sit under the status-bar/rounded top edge.
  - Quiz exam bar at `top-0 z-20`: with the mobile header mounted (non-focused exam on `<768px`) it scrolls under the `z-30` header by the same `44px` (428 standalone) / `21px` (678, 320). In `examMode`, `focusedStudy` sets `immersiveMode`, the header unmounts, and the bar sticks at `y = 0` directly under the `47px` (iPhone portrait) / `24px` (iPad) status-bar area (see P0-03).
- **HIG / WCAG basis:** `references/hig/status-bars.md › Best practices (line 13)` — do not obscure content with the status bar; `references/hig/layout.md › Guides and safe areas (line 80)`; `references/hig/toolbars.md › Best practices (line 24)` (items must be distinguishable and activatable); WCAG **2.4.11 Focus Not Obscured (Minimum) (AA)**, **1.4.10 Reflow (AA)**.
- **Concrete fix:**
  1. Fix `.pt-safe` in `src/index.css:259` so top padding is never stripped: `.pt-safe { padding-top: calc(0.625rem + env(safe-area-inset-top)); }` (or `max(0.625rem, env(safe-area-inset-top))`), and add one sticky-offset contract: `--safe-top: env(safe-area-inset-top, 0px); --mobile-header-h: calc(55px + var(--safe-top));` (matching `10px top + 34px buttons + 10px bottom + 1px border`).
  2. Reader toolbar: `sticky top-[var(--mobile-header-h)] md:top-[var(--safe-top)] z-20` (in immersive mode, where the header is absent, `top-[var(--safe-top)]`).
  3. Quiz exam bar: `sticky top-[var(--mobile-header-h)] z-20` when not focused, `top-[var(--safe-top)]` when `focusedStudy`; keep `z-20` below the header's `z-30` once the offset matches the real header height.
  4. In immersive mode give the wrapper top padding `calc(var(--safe-top) + 1rem)` (P0-03) so the first content row clears the status bar even before scrolling, and add `scroll-padding-top` to `<main>` for anchored scrolls.

#### P0-03 — Immersive focus mode ignores the top safe area; shell has no horizontal safe-area padding
- **Severity / phase:** P0 · Phase 1.
- **Affects:** Review and Quiz focus/exam modes on iPhone 13 Pro Max portrait standalone (`428×926`, 47px top inset) and on iPad Air standalone (`24px` top inset) in portrait, landscape, 1/2 Split, 2/3 Split and Slide Over; iPhone landscape normal-mode right edge (`47px` right inset).
- **Where:** `src/components/Layout.tsx:480-492` (`<main>` has bottom padding only; immersive inner wrapper `max-w-[760px] mx-auto px-4 sm:px-6 py-4 sm:py-6`; non-immersive wrapper `max-w-[960px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8`), `Layout.tsx:359,450,499` (chrome unmounted when `immersiveMode`), `App.tsx:401-402`, `ReviewPage.tsx:162-165`, `QuizPage.tsx:440-445`, `index.html:7` (`viewport-fit=cover`), `index.css:254-261` (only `.pb-safe`/`.pt-safe`).
- **Verified geometry / impact:**
  - Immersive wrapper top padding is `py-4 = 16px` below `sm` and `sm:py-6 = 24px` at ≥640px. Against the iPhone portrait standalone inset `47px`: `47 − 16 = 31px` of the first focus content row begins inside the status-bar/notch band. Against the iPad inset `24px`: at `428/320` (`<640`) `24 − 16 = 8px`; at `678/908/1024/1366` (`sm:py-6`) the wrapper padding equals the inset (0px gap) **but** the Quiz exam bar uses `sticky top-0` (`:2080`) and still paints from `y = 0` under the status bar, and the first row touches the safe-area boundary with no breathing room.
  - Horizontal: in immersive mode the `max-w-[760px] mx-auto` wrapper centres itself; at `926` landscape that gives `(926−760)/2 = 83px` side margins, which incidentally clears the 47px side insets. In **non-immersive** mode `<main>` spans the full remaining width with only `sm:px-6 = 24px` content padding: at iPhone landscape the content's right edge is `926 − 24 = 902px`, while the right safe band begins at `926 − 47 = 879px` → **23px of content** lies inside the right inset band. Together with P0-01 (sidebar under the left 47px inset), both landscape edges are affected.
- **HIG / WCAG basis:** `references/hig/layout.md › Guides and safe areas (line 80)`; `references/hig/status-bars.md › Best practices (line 13)`; `references/hig/designing-for-ipados.md › Best practices (line 34)` (adapt to orientation/multitasking); WCAG **1.4.10 Reflow (AA)**, **2.4.11 Focus Not Obscured (Minimum) (AA)**.
- **Concrete fix:** Make the wrappers safe-area-aware: immersive `pt-[calc(env(safe-area-inset-top)+1rem)] sm:pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pl-[calc(env(safe-area-inset-left)+1rem)] pr-[calc(env(safe-area-inset-right)+1rem)]` with `sm:px-6` equivalents; non-immersive `pl-[calc(env(safe-area-inset-left)+1rem)] pr-[calc(env(safe-area-inset-right)+1rem)] sm:pl-[calc(env(safe-area-inset-left)+1.5rem)] sm:pr-[calc(env(safe-area-inset-right)+1.5rem)] lg:pl-[calc(env(safe-area-inset-left)+2rem)] lg:pr-[calc(env(safe-area-inset-right)+2rem)]`. Keep the `+1rem/+1.5rem` visual gutter (bare `env()` is 0 in non-notch browsers). Use `max()` if the sidebar already contributes width on the left.

#### P0-04 — Reader audio pill is viewport-centred, overlaps the sidebar/Settings and overflows at 320px
- **Severity / phase:** P0 · Phase 1.
- **Affects:** iPad Air portrait `1024`, 2/3 Split `908` and iPhone landscape `926` (overlaps sidebar footer/Settings); Slide Over `320×1024` (horizontal overflow); iPad landscape `1366` (mis-centred relative to content); every `md+` state (128px left of content centre).
- **Where:** `src/pages/ReaderPage.tsx:2687` (`fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-5 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-[600px] … px-2.5 py-1.5 flex items-center justify-between gap-1.5`), children `:2694` play `w-11 h-11 shrink-0` (44px), `:2709-…` A-B Loop `min-h-44 px-3` with text, `:2748` mobile speed `min-w-[52px]`, `:2761-…` Shadow `min-h-44 px-3 whitespace-nowrap` (full details in §3.3.3), sidebar footer `Layout.tsx:427-444`.
- **Verified geometry / impact (full table in §3.3.3):**
  - `max-w-[600px]` applies whenever `W − 32 > 600` (`W > 632`), so all `md+` states and `678`. At `md+` the pill's left edge is `W/2 − 300`, while the content centre is `256 + (W − 256)/2 = W/2 + 128` → the pill centre is **128px left** of content centre at every `md+` width.
  - Sidebar overlap = `256 − (W/2 − 300) = 556 − W/2`: **44px at 1024**, **93px at 926**, **102px at 908**; `0px` at `1366` (`383 > 256`) and at `678`/`428`/`320` (mobile shell, no sidebar).
  - Vertical overlap with the sidebar footer: pill bottom `20px`, height `≈44 + 12 + 2 = 58px` → occupies bottom `20…78px`; footer buttons occupy bottom `12…46px` → 26px of vertical overlap. The Settings button spans `x = 132…244` (112px wide, computed in §3.3.3). Covered Settings width = **32px at 1024**, **81px at 926**, **90px at 908**.
  - The `z-30` pill paints above the non-positioned `<aside>` and its footer; taps in the overlap land on the pill, not Settings.
  - At `320px`: pill outer width `320 − 2×16 = 288px`; inner width `288 − 2×10 (px-2.5) = 268px`. Fixed non-shrinking children: play 44 + A-B Loop ≈`24 + 14 + 6 + “A-B Loop” 8×6.6≈53` = 97 + mobile speed `min-w-[52px]` = 52 + Shadow ≈`24 + 14 + 6 + “Shadow” 6×6.6≈40` = 84 + four `gap-1.5` = 24 → **≈301px** (summary rounds to ≈300px) → **≈33px overflow** (reported as ≈32px). The flex container has no `flex-wrap`, labels use `whitespace-nowrap`, and there is no `min-w-0`/`truncate`; content clips or overflows the right edge.
- **HIG / WCAG basis:** `references/hig/layout.md › Guides and safe areas (line 80)`; `references/hig/toolbars.md › Best practices (line 24)`; `references/hig/layout.md › Size classes (line 66)`. WCAG **1.4.10 Reflow (AA)** (320 CSS px width; ≈301px needed in 268px), **2.4.11 Focus Not Obscured (Minimum) (AA)** (Settings is covered by an overlapping interactive layer), **2.5.8 Target Size (Minimum) (AA)** (partially covered control).
- **Concrete fix:**
  1. Anchor the pill to the content column at `md+`: e.g. `md:left-[calc(256px+(100vw-256px)/2)] md:right-auto md:-translate-x-1/2 md:w-[min(600px,calc(100vw-256px-4rem))]` (1024 → x 340–940; 926 → 291–891; 908 → 288–876; 1366 → 511–1111; all clear the 256px sidebar and stay within content padding), or better move it from `fixed` to `position: sticky; bottom: …` inside the Reader content column so it inherits `<main>` geometry and can never overlap the sidebar.
  2. Remove the overlap with the sidebar footer as a side effect of (1); do not rely on z-index to hide it.
  3. Let the pill reflow at narrow widths: add `flex-wrap` with `rounded-3xl` when wrapped, drop `whitespace-nowrap`/add `truncate` on A-B Loop and Shadow labels, collapse A-B Loop to icon-only below `sm` (keep `aria-label`), and use `gap-1` below `sm`; e.g. at 320 with icon-only A-B: `44 + 44 + 52 + 72 + 3×4 = 224px < 268px`.

---

### 4.3 P1 — High-friction, accessibility and platform failures

#### P1-03 — No virtual-keyboard avoidance; fixed bars stay under the iOS keyboard
- **Severity / phase:** P1 · Phase 2.
- **Affects:** iPhone 13 Pro Max portrait with software keyboard (visual viewport `428×590` at the ~336px keyboard assumption); iPad with on-screen/floating/split keyboard; every text-entry state (Review pinyin, Quiz pinyin/zaoju, Workshop zaoju/correction/rewrite/dictionary/cloze, HanziLab pinyin, Diagnostic search, Settings fields).
- **Where:** `index.html:7` (`interactive-widget=resizes-content`); zero `visualViewport`/`keyboard` listeners in `src/`; `src/components/Layout.tsx:480-496` (no keyboard padding), `:499-543` (bottom nav `fixed bottom-0 inset-x-0`), `ReaderPage.tsx:2687` (pill `fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))]`), `QuizPage.tsx:3101-3108` and `:3161-3167` (sticky bottom bars with fixed `0.75rem`/`4.5rem` + env offsets), `PwaUpdateBanner.tsx:16` (`fixed bottom-20`), `ReviewPage.tsx:725-734`, `QuizPage.tsx:2839-2865`, `WorkshopPage.tsx:1043-1054`.
- **Verified geometry / impact:** iOS Safari does not implement Chromium's `interactive-widget=resizes-content` (to be confirmed on device in §8). With the software keyboard the **visual viewport** shrinks to `≈428×590` while the **layout viewport** stays `428×926`; fixed elements and `dvh` containers keep sizing to the layout viewport.
  - Bottom nav (`y = 843…926`, 49 + 34px) and Reader pill (standalone bottom `102px`, y ≈ 766…824) lie inside the keyboard-covered band (`y = 590…926`).
  - Quiz bottom bars: focused `bottom = 12 + 34 = 46px` (inside the band); non-focused `72 + 34 = 106px` (y ≈ 762…820, also covered).
  - `<main>`'s bottom padding (`pb-[calc(4.5rem+env(safe-area-inset-bottom))]`, `Layout.tsx:484`) reserves space for the nav, not the keyboard, and nothing scrolls the focused field above the keyboard. In Review the pinyin input is near the top of the card, but Check/Show Answer/rating fall into the covered band; in Workshop the zaoju textarea (`:1043`) and correction/rewrite inputs (`:2114`, `:2196`) are mid-page and their action rows get covered by the keyboard.
- **HIG / WCAG basis:** `references/hig/virtual-keyboards.md › Mobile (iOS, iPadOS) (line 52)` (use the keyboard layout guide so important interface parts stay visible); `references/hig/virtual-keyboards.md › Best practices (line 54)` (place custom controls above the keyboard thoughtfully); WCAG **2.4.11 Focus Not Obscured (Minimum) (AA)**, **1.4.10 Reflow (AA)**.
- **Concrete fix:** Add a shared `useVisualViewport()` hook (in `src/lib` or `Layout.tsx`) listening to `window.visualViewport` `resize`/`scroll`; compute `keyboardInset = Math.max(0, window.innerHeight - (vv.height + vv.offsetTop))` and set `--kb-inset` on `document.documentElement`; when `keyboardInset > 120`: (a) hide bottom nav, Reader pill and PWA banner; (b) shift Quiz sticky bottom bars to `bottom: calc(var(--kb-inset) + 0.75rem)`; (c) on `focusin`, after a 50–100ms tick call `scrollIntoView({ block: 'center' })` on the field; (d) add `padding-bottom: var(--kb-inset)` to `<main>`. Keep `interactive-widget` for Chromium as progressive enhancement. Verify real keyboard heights on device (§8).

#### P1-04 — Form input ergonomics: no `inputMode`/`enterKeyHint`, unlabeled Workshop fields, inconsistent attributes
- **Severity / phase:** P1 · Phase 2.
- **Affects:** All text-entry states on iPhone/iPad (inventory in §6.2).
- **Where:** `ReviewPage.tsx:725-734` (pinyin `type="text"`, label `:721`, `autoCapitalize="none"`, `autoCorrect="off"`, but no `inputMode`/`enterKeyHint`/`spellCheck`/`autoComplete`); `QuizPage.tsx:2839-2865` (pinyin answer: label, `lang="zh-CN"`, `autoComplete="off"`, `autoCapitalize="off"`, `spellCheck={false}`, Enter handler `:2851-2862`, no `inputMode`/`enterKeyHint`); `QuizPage.tsx:2936-…` (fill-blank, same pattern); `QuizPage.tsx:2988-2999` (zaoju textarea); `HanziLabPage.tsx:1920-1932` (tone-number pinyin, labelled, `autoCapitalize="none"`, `autoCorrect="off"`, `min-h-[44px]`, no `inputMode`/`enterKeyHint`); `WorkshopPage.tsx:1043-1054` (zaoju textarea, labelled); `:1528-1536` (dictionary input, placeholder only, no id/label); `:1784-1795` (typo correction, wrapped in `<label>` at `:1782`, `w-12`, `py-1`); `:2114-2122` (sentence-correction `type="text"`, placeholder only, **no id/label/aria-label**); `:2196-2205` (rewrite `type="text"`, placeholder only, **no id/label/aria-label**); selects `:1730-1744` (`aria-label`), `:1861`/`:2426-2447` (`aria-label`), Settings controls `Layout.tsx:913-1368` (all wrapped in `<label>` but none has `enterKeyHint`/`inputMode`). A repo-wide search of `src/` finds **zero** `inputMode` and **zero** `enterKeyHint` attributes.
- **Verified geometry / impact:** `index.css:192-196` forces 16px inputs (good; prevents iOS focus zoom), but without `enterKeyHint` the return key stays a generic “return”, costing an extra dismissal tap or an imprecise bottom-bar tap per answer. Placeholder-only inputs (`WorkshopPage.tsx:2114-2122`, `:2196-2205`, `:1528-1536`) lose their only label once text is typed and expose no accessible name. `ReviewPage`/`HanziLabPage` inputs opt out of autocapitalise/autocorrect but do not disable `spellCheck` or `autoComplete`; the Quiz pinyin input disables both but Workshop correction/rewrite/dictionary inputs set none of these, so iOS may autocapitalise or autocorrect Chinese/English answers. Compact inputs (`ReviewPage.tsx:733` `px-3 py-2` = `24 + 16 + 2 = 42px` tall; `WorkshopPage.tsx:1535` `px-2.5 py-1.5 text-sm` = `20 + 12 + 2 = 34px`; `:1784-1795` `w-12 py-1 text-base` = `24 + 8 + 2 = 34px`) are under the 44pt default.
- **HIG / WCAG basis:** `references/hig/keyboards.md › Best practices (line 24)` (respect standard keyboard shortcuts/return conventions); `references/hig/virtual-keyboards.md › Mobile (iOS, iPadOS) (line 52)`; `references/hig/accessibility.md › Mobility (line 72)`; WCAG **1.3.1 Info and Relationships (A)**, **3.3.2 Labels or Instructions (A)**, **4.1.2 Name, Role, Value (A)**, **2.5.5 Target Size (Enhanced) (AAA)** / **2.5.8 (AA)**.
- **Concrete fix:** Standardise a `Field` wrapper/contract: pinyin inputs → `inputMode="text"` (there is no standard `latin` value; do not use `inputMode="none"`), `autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}`, `autoComplete="off"`, `enterKeyHint="done"` (Review/HanziLab) or `"next"`/`"go"` (Quiz exam vs check, matching the Enter handler at `:2851-2862`); Hanzi inputs → `lang="zh-CN"`, `inputMode="text"`, `enterKeyHint="next"/"done"`; Workshop correction/rewrite/dictionary inputs → add `id` + `<label htmlFor>` (or `aria-label`), `spellCheck={false}`, `autoComplete="off"`, `enterKeyHint="done"`; make every field `min-h-11` and/or a 44px hit wrapper; implementation note: never use `autoFocus` on load for these pages (it would summon the keyboard over the page).

#### P1-05 — Systemic sub-44pt touch targets
- **Severity / phase:** P1 · Phase 2.
- **Affects:** Both devices, Safari and standalone; every page except the fully-audited Poetry/Speaking primary controls.
- **Where / measured impact:** complete inventory and arithmetic in **§6.1**. Summary of worst offenders: Workshop model-audio buttons **14×14px** (`WorkshopPage.tsx:2148-2158`, `:2265-2275`), Workshop numbered-list volume **22×22** (`:1521`), pronunciation audio **22×22** unlabeled (`:1594-1597`), other volume buttons **26×26** (`:2063-2074`), Diagnostic tile volume **20×20** (`DiagnosticPage.tsx:1368-1377`), Diagnostic mark buttons **≈24.5px** tall (`:1388-1409`), PWA dismiss **26×26** and Update **≈28px** tall (`PwaUpdateBanner.tsx:25`, `:33`), Settings close **28×28** (`Layout.tsx:860-870`), Diagnostic mode/filters **≈28px** tall (`DiagnosticPage.tsx:658`, `:671`, `:684`, `:717`), HanziLab rail arrows **32×32** (`HanziLabPage.tsx:1614`, `:1622`), Quiz exit **40×40** (`QuizPage.tsx:2088`), Quiz header Submit **40px** tall (`:2156`), Quiz confirm-submit buttons **≈24.5px / 26.5px** tall (`:2138`, `:2145`), StrokeQuizCanvas char tiles **40px** tall (`StrokeQuizCanvas.tsx:384`), Workshop Focus/All **38px** (`:830`, `:842`), progress dots **28×36** (`:861`), Workshop undo-toast/saved-card actions **36px** tall (`:1245`, `:1356`, `:1365`, `:1374`, `:1388`, `:1401`), Workshop correction/compare/rewrite/confirm buttons **≈30px** tall (`:2123-2131`, `:2206-2214`, `:2249-2258`), cloze selects **≈22px** (`:2426-2447`), Dashboard unit tabs **36px** at `sm+` (`Dashboard.tsx:336`), mobile header theme/settings **34×34** (`Layout.tsx:459-474`), sidebar footer buttons **34px** tall (`:431`, `:440`).
- **HIG / WCAG basis:** `references/hig/accessibility.md › Mobility (lines 72-77)` — iOS/iPadOS default control `44x44 pt`, minimum `28x28 pt`; line 79 on spacing; WCAG **2.5.5 Target Size (Enhanced) (AAA)** = 44×44 CSS px and **2.5.8 Target Size (Minimum) (AA)** = 24×24 CSS px. Many controls (14px, 20px, 22px, ≈24.5px) are below even the 24px AA floor; 22px icon buttons sit without compensating spacing.
- **Concrete fix:** Introduce shared `IconButton` (`inline-flex items-center justify-center min-w-11 min-h-11`) and replace all `p-0.5`/`p-1`/`p-1.5`/`p-2` icon buttons; for inline text buttons use `min-h-11 py-2.5`; for selects and compact chips use a 44px wrapper (pseudo-element hit area `::after { position: absolute; inset: -8px }` where visual density matters, ensuring no overlapping hit areas); keep 44px rows on `sm+` (Dashboard tabs) since iPad is not height-constrained. Per-item values in §6.1 and acceptance criteria in §9.

#### P1-06 — Sheet/dialog semantics: fake grabber, no swipe-to-dismiss, no focus containment/restore
- **Severity / phase:** P1 · Phase 2.
- **Affects:** iPhone portrait/landscape (More sheet), iPad 1/2 Split `678` and Slide Over `320` (More sheet), all states (Settings modal); VoiceOver / Full Keyboard Access users everywhere.
- **Where:** `Layout.tsx:548-565` — More sheet root `fixed inset-0 z-40 flex items-end` (`md:hidden`), backdrop `<button tabIndex={-1}>` (`:550-556`), panel `role="dialog" aria-modal="true"` at `:557-562` (`rounded-t-3xl max-h-[85dvh] overflow-y-auto pb-[calc(1.5rem+env(safe-area-inset-bottom))]`), static grabber `div` at `:563-565`; close button `:570-577` (`min-w-[44px] min-h-[44px]`); `:150-169` the only modal effect: Escape listener (`:154-159`) and `document.body.style.overflow = 'hidden'` (`:161-168`), no focus move, no trap, no restore, no `inert`; Settings modal `:833-870` (`fixed inset-0 z-50 … items-end sm:items-center p-0 sm:p-4` at `:834`, panel `role="dialog" aria-modal="true"` `:845-849` with `max-h-[90dvh] overflow-y-auto p-5` — **missing bottom safe-area padding `pb-[calc(1.25rem+env(safe-area-inset-bottom))]` on mobile `items-end`, leaving bottom WebDAV/backup controls behind the Home Indicator** — close `p-1.5` at `:860-870`); missing `overscroll-behavior: contain` on scrollable drawers/panels (`Layout.tsx:561`, `:849`, `WorkshopPage.tsx:1259`, `HanziLabPage.tsx:1628`, which also uses `100vh` instead of `100dvh`); no pointer/touch drag handlers exist for either sheet.
- **Verified geometry / impact:** The `w-9 h-1` grabber (`:564`) visually promises a drag that does nothing; no swipe handler exists, so the only ways to dismiss are the explicit buttons, the backdrop tap, or Escape. Focus is not moved into either dialog on open and remains on the background trigger; Tab/Full Keyboard Access can traverse behind the overlay; closing does not restore focus to the triggering control. Screen readers get `aria-modal="true"` but focus remains outside.
- **HIG / WCAG basis:** `references/hig/sheets.md › Mobile (iOS, iPadOS) (lines 50-58)`: detents/grabber “Include a grabber in a resizable sheet.” (line 56), “Support swiping to dismiss a sheet.” (line 58), medium detent for progressive disclosure (line 54); `references/hig/sheets.md › Best practices (line 30)`; WCAG **2.1.1 Keyboard (A)** (Escape works; focus keep/trap missing), **2.4.3 Focus Order (A)**, **2.4.7 Focus Visible (AA)** (focus can move behind overlay), **4.1.2 Name, Role, Value (A)**.
- **Concrete fix:** Build one `<Sheet>` primitive with: (1) real drag — pointer events on the panel header/grabber, `touch-action: none` on the drag surface, translateY following the pointer, velocity threshold to dismiss, spring/timing honouring `prefers-reduced-motion`, plus `role="separator"`/`aria-label="Drag to resize sheet"` or a grabber treated as a drag handle; (2) close button, backdrop and Escape remain as alternatives; (3) focus management: save `document.activeElement` on open, focus the dialog container (`tabIndex={-1}`) or first focusable, trap Tab/Shift+Tab, restore focus on close, and mark the app root `inert` while open; (4) optional medium/large detents (`max-h-[85dvh]` as the large detent snap point); (5) keep the `role="dialog"`/`aria-modal` wiring as-is and verify in VoiceOver. For Settings on iPad, `references/hig/sheets.md › Best practices (line 60)` prefers a form/page sheet — the `sm:items-center sm:max-w-lg` presentation is acceptable as long as the focus trap/restore is applied.

#### P1-07 — Width-only breakpoints proxy device/orientation; sidebar has no hide/collapse control
- **Severity / phase:** P1 · Phase 2.
- **Affects:** iPhone 13 Pro Max landscape `926` (sidebar = 27.6% of width), iPad 2/3 Split `908` (sidebar = 28.2%), iPad 1/2 Split `678` (mobile shell; no compact sidebar), iPad portrait `1024` (`lg` triggers 3-pane at the narrowest tablet width), Stage Manager resizes.
- **Where:** `Layout.tsx:360` (`hidden md:flex … w-64`), `:451` (`md:hidden` header), `:499-502` (`md:hidden` bottom nav), `:548-549` (`md:hidden` More sheet); no container queries or custom size-class variants in `src/index.css` (verified: only the default Tailwind breakpoints are used); `HanziLabPage.tsx:1601` (`lg:grid-cols-12`); `ReaderPage.tsx:2687` (`md:bottom-5`, `left-1/2`) and `:1022` (`md:top-0`). No sidebar hide/collapse button, no edge-swipe gesture, no persisted sidebar state.
- **Verified geometry / impact:** The shell is decided only by `min-width`: `<768` → mobile chrome; `≥768` → desktop sidebar (256px) regardless of height or window role. At `908` the sidebar takes `256/908 = 28.2%` and content is `604px`; at `926` it takes `27.6%` and content is `622px`. At `1024` portrait content is `704px` yet HanziLab activates its 3-pane layout (P1-01). Conversely, at `678` the app shows only the mobile shell, leaving 630px of content with no compact sidebar/tab adaptation. Users cannot reclaim the 256px in any state.
- **HIG / WCAG basis:** `references/hig/layout.md › Size classes (line 66)` (layout based on size classes, not device type or orientation) and `(lines 70-72)` (consider all size-class combinations; keep functionality the same as size classes change); `references/hig/sidebars.md › Best practices (line 24)` (let people hide the sidebar; edge swipe on iPadOS); `references/hig/sidebars.md › Tablet (iPadOS) (line 40)` (consider a tab bar first); `references/hig/tab-bars.md › Tablet (iPadOS) (line 56)` (prefer a tab bar for navigation); WCAG **1.3.4 Orientation (AA)**, **1.4.10 Reflow (AA)**.
- **Concrete fix:** Drive the shell from container/size-class modes instead of three width breakpoints: `compact` (width <768px or height <560px) → header + bottom nav; `medium` (768–1099px, or height <560px on wide windows) → collapsible sidebar (icon rail or hidden by default with a 44×44 toggle) and full-width content; `regular` (≥1100px and height ≥560px) → permanent sidebar. Implement via a `ResizeObserver`/container query on the shell root or Tailwind custom variants; add a `PanelLeft` toggle button with `aria-expanded` + left-edge swipe-to-open gesture and persist preference; move HanziLab's 3-pane grid to `xl` or a content-width container query (≥860–900px).

#### P1-08 — Audio, recording and speech recognition lack iOS lifecycle/interruption resilience
- **Severity / phase:** P1 · Phase 2.
- **Affects:** Reader narration/shadowing, SpeakingWorkshop, Review listening, HanziLab audio, Workshop audio — anywhere `playMandarinAudio`, `createSpeechRecognizer`, or the MediaRecorder wrapper is used.
- **Where:** `src/lib/audio.ts:131` (`window.speechSynthesis.cancel()` before every utterance), `:189-198` (2.5s start watchdog calls `cancel()` + `finish()`, resolving silently), `:230-231` (`onend`/`onerror` → `finish`; no `interrupted`/pause/resume handling), `:206-219` (estimate timer using `performance.now()`), `:418` (`new MediaRecorder(activeStream)` without `mimeType` negotiation), `:440` (`const mimeType = mr.mimeType || 'audio/webm'` hard fallback), `src/lib/pronunciation.ts:152-211` (`SpeechRecognition || webkitSpeechRecognition`, `listenOnce(timeoutMs = 7000)`, `onresult`/`onerror`/`onend` at `:188-201`, 7s timeout at `:202-204`, `rec.start()` at `:206`). Grep confirms zero `visibilitychange`/`pagehide`/`interrupted` handlers in `src/`.
- **Verified impact (behavioral):**
  1. Web Speech utterances are cancelled by iOS on audio interruptions (phone call, Siri, other app audio) or backgrounding; WebKit may not deliver `onend`, so the karaoke estimate timer (`audio.ts:206-219`) keeps advancing off `performance.now()` while the engine is silent, leaving the UI “playing”. No `visibilitychange`/pause path exists.
  2. The 2.5s watchdog (`:190-198`) silently resolves if voices are not loaded or autoplay is blocked, so the caller cannot show an error/retry state.
  3. `MediaRecorder` without an explicit `mimeType` relies on the browser default (on modern iOS this is `audio/mp4`); the `'audio/webm'` fallback at `:440` would label a non-WebM recording as WebM if `mr.mimeType` is ever empty, risking playback failure of saved shadowing clips; WebM is not the format iOS records.
  4. `SpeechRecognition` may be unavailable or permission-limited in standalone web apps; the 7s fixed timeout has no interim status and no user-cancel other than the timer.
  These are runtime-dependent; concrete device tests are listed in §8.
- **HIG / WCAG basis:** `references/hig/multitasking.md › Best practices (lines 22-27)` (respond smoothly to audio interruptions: pause for primary interruptions, duck/pause for short ones, resume after); `(line 18)` (be prepared for switching away); `references/hig/designing-for-ipados.md › Best practices (line 33)`; WCAG **1.4.2 Audio Control (A)** (keep a pause/stop mechanism), **4.1.3 Status Messages (AA)** (announce stop/error states).
- **Concrete fix:** Add an audio state machine: listen for `visibilitychange`/`pagehide` → cancel/pause playback, reset UI to paused/idle and notify callers; register `voiceschanged` and surface a visible “voice unavailable/retry” state instead of silent watchdog resolution; branch on `SpeechSynthesisErrorEvent.error` (`interrupted`, `not-allowed`, `network`) and resume/retry. For recording, negotiate a supported MIME type: `['audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/webm;codecs=opus','audio/webm'].find(t => MediaRecorder.isTypeSupported(t))`, pass `{ mimeType }` to `new MediaRecorder(stream, options)` when found, and fall back to `'audio/mp4'` when `mr.mimeType` is empty. For ASR, abort on `visibilitychange`, allow manual stop, show listening status, and map `not-allowed`/`service-not-allowed` to actionable copy.

#### P1-09 — FSRS Daily Review buried 2 taps deep inside `More` & pushed below the iPhone Dashboard fold
- **Severity / phase:** P1 · Phase 2.
- **Affects:** iPhone 13 Pro Max portrait (`428×926`) and any `compact` / 1/2 Split / Slide Over window using the mobile bottom nav.
- **Where:** `src/components/Layout.tsx:74-86` (`PRIMARY_MOBILE_TABS` holds `Learn` / `Read` / `Write` / `Quiz`, while `review` sits inside `MORE_MOBILE_TABS`), `:537-542` (only an anonymous `w-2 h-2` dot on `More` with no numeric `dueCount`), `src/pages/Dashboard.tsx:307-347` (duplicates the mobile header brand title, consuming `≈126px`), and `:350-495` (`Continue Studying` uses `grid-cols-1` 4-step stack taking `≈436px`, pushing `Today's FSRS Queue` down to `y ≈ 726px` and `Start Review` to `y ≈ 900–960px`, below the `843px` standalone bottom-nav edge and `~740px` Safari fold).
- **Verified geometry / impact:** The highest-frequency daily study loop requires **2 taps** (`More` → `FSRS Daily Review`) with no visible queue count on the tab bar, or **1–2 scrolls** on Dashboard to reach `Start Review`.
- **HIG / WCAG basis:** `references/hig/tab-bars.md › Best practices (lines 20-22, 32)` (avoid overflow/More tabs for frequent destinations; reserve a numeric badge for critical pending information).
- **Concrete fix:** Elevate `Review` (`复习`) with a live numeric `dueCount` badge to the primary bottom nav (e.g., merging or repositioning secondary items into `More`), or place a compact `Today's FSRS Queue` + `Start Review` CTA card at the top of `Dashboard` on `<md` while hiding the duplicated mobile brand heading and switching the 4-step strip to a compact `grid-cols-2` layout.

#### P1-10 — Container-unaware `sm:`/`md:`/`lg:` column crush & ~390px HanziLab iPhone pushdown
- **Severity / phase:** P1 · Phase 2.
- **Affects:** iPad Air 13" portrait (`1024×1366`), iPad 2/3 Split (`908px`), iPhone 13 Pro Max landscape (`926px`), iPad Air 13" landscape (`1366px` for HanziLab buttons), and iPhone 13 Pro Max portrait (`428px` HanziLab fold).
- **Where & verified arithmetic:**
  - `src/pages/HanziLabPage.tsx:1721` (`grid-cols-2 sm:grid-cols-4 gap-2`): inside the `192px`-inner `lg:col-span-4` card at iPad portrait `1024px`, 4 columns = `(192 − 24)/4 = 42px` each for `Animate`/`Practice`/`Hint Stroke`/`Clear`; even in iPad landscape `1366px` (`256px` inner), `(256 − 24)/4 = 58px` still crushes `"Hint Stroke"`.
  - `src/pages/HanziLabPage.tsx:1668` (`grid-cols-3 gap-1`): inside `192px` inner width → `≈58px` columns for `"1. Trace 描红"` / `"2. Ghost 半临"` / `"3. Recall 默写"`.
  - `src/pages/HanziLabPage.tsx:721-791`, `:1568`: on iPhone portrait `428px`, `LessonPicker` + 3-row stacked `grid-cols-1` mode switcher + mobile character carousel consume `≈390px` above the 米字格 canvas, pushing the canvas and its 4 action buttons below the fold.
  - `src/components/BookSeriesShelf.tsx:32`, `:53`, `:84`: `md:grid-cols-5` + `md:min-w-0` overrides `min-w-[154px]` inside `604–704px` on iPad 2/3 Split (`908px`), iPhone landscape (`926px`), and iPad portrait (`1024px`) → **`112.8–132.8px` cards**, truncating badges, themes, and metrics.
  - `src/pages/DiagnosticPage.tsx:1316-1409`: `md:grid-cols-6` inside `604–704px` → **`92.3–109px` tiles** (`68–85px` inner width) → nested 2-col `Known`/`Review` buttons shrink to **`32–40px` wide × `24.5px` tall**.
- **HIG / WCAG basis:** `references/hig/layout.md › Size classes (line 66)` (adapt layout to actual available space, not viewport width proxy); WCAG **1.4.10 Reflow (AA)**, **2.5.8 Target Size (Minimum) (AA)**.
- **Concrete fix:** Use CSS `@container` queries (`@container` on `<main>` / cards) instead of viewport `sm:`/`md:`/`lg:`; keep HanziLab action buttons 2×2 until card width `≥340px`; keep `BookSeriesShelf` horizontal-scroll or 3-col until content `≥840px`; cap `DiagnosticPage` grid at 4 cols until content `≥840px`; collapse HanziLab's `LessonPicker` + mode tabs into a compact single-row header on `<sm`.

---

### 4.4 P2 — Moderate friction, platform integration and secondary-shell defects

#### P2-01 — PWA metadata and icon gaps
- **Severity / phase:** P2 · Phase 3.
- **Where:** `index.html:28-29` (SVG favicon + manifest link only; no `<link rel="apple-touch-icon">`), `index.html:10-12` (`theme-color` `#FAF7F2`, capable/status-bar meta present), `public/manifest.webmanifest:1-17` (`display: "standalone"`, `background_color: "#FAF8F4"`, `theme_color: "#C83E2B"`, single icon `/icon.svg` with `sizes:"any"`, `type:"image/svg+xml"`, `purpose:"any maskable"`), `vite.config.ts:10-12` (`VitePWA({ registerType: 'prompt', manifest: false, … })`).
- **Verified impact:** iOS Home Screen uses `apple-touch-icon` (PNG) and does not reliably use SVG manifest icons for the home-screen tile; with none declared, the tile falls back to a generated letter/screenshot; `manifest:false` means the plugin does not synthesize icons. The manifest `theme_color` (`#C83E2B`, seal red) disagrees with the app's `<meta name="theme-color">` (`#FAF7F2`) and `background_color` (`#FAF8F4`), so install/launch surfaces can flash or show an inconsistent colour. `purpose:"any maskable"` on one SVG gives the maskable case no safe-zone treatment, and `sizes:"any"` is not honoured by iOS icon selection.
- **HIG / WCAG basis:** `references/hig/app-icons.md › Specifications (line 88)` (`1024x1024 px` for iOS/iPadOS) and `(line 90)` (system-derived variants); `references/hig/designing-for-ios.md › Best practices (line 34)` (adapt to appearance).
- **Concrete fix:** Generate PNGs from the SVG at 1024×1024 (master), 180×180 (`apple-touch-icon`), 192×192 and 512×512 (`purpose:"any"`), plus a separate 512×512 maskable with ≥20% safe-zone padding; add `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`; align `manifest.theme_color` with the paper surface (`#FAF7F2`) and `background_color` with the launch background; keep `mobile-web-app-capable` alongside the legacy apple meta; optional dark/tinted variants.

#### P2-02 — PWA update banner overlaps bottom nav/pill and uses sub-44pt actions with no safe-area offset
- **Severity / phase:** P2 · Phase 3.
- **Where:** `src/components/PwaUpdateBanner.tsx:13-16` (`fixed bottom-20 md:bottom-5 right-4 z-50 max-w-sm … px-4 py-3 flex items-center gap-3 text-xs`), `:22-29` Update (`px-3 py-1.5` + 14px icon ≈ **28px** tall), `:30-37` dismiss (`p-1.5` + 14px icon ≈ **26×26px**), rendered at `App.tsx:554` in every mode; no `env(safe-area-inset-*)`, no hide when immersive/keyboard.
- **Verified geometry / impact:**
  - Mobile (`<768px`): `bottom-20 = 80px`. Bottom nav height = `49 + env(safe-area-inset-bottom)` → **83px standalone** iPhone (49+34), 61px Safari, 69px at 678/320 (49+20). The banner's bottom edge at 80px overlaps the nav's top **3px** in iPhone standalone (clears by 11px at 678/320; 19px in Safari). Estimated banner height = `2 lines × 12px × 1.5 + 24 (py-3) + 2 border = 62px` → occupies bottom `80…142px`. Reader pill band on mobile: bottom `4.25rem + env(safe-area-inset-bottom)` = 68 + env (the pill's `md:bottom-5` does not apply below 768px), height ≈58px → spans bottom `68…126px` → vertical overlap `46px`; horizontal: `max-w-sm = 384px` at `right-4` → x `40…424` at 428, pill x `16…412` → the `z-50` banner covers the pill's right half (Shadow/A-B area).
  - `md+`: `bottom-5 = 20px` → banner spans bottom `20…82px`; right-aligned x `W − 16 − 384 … W − 16`. At `908` (2/3 Split) the pill spans x `288…876`, bottom `20…78` → banner x `508…892` overlaps pill x `508…876` (368px wide) and vertically `20…78`. At `1024` pill x `340…940` → banner x `624…1008` overlaps 316px. At `1366` pill x `511…1111` → banner x `966…1350` overlaps 145px.
  - Update and dismiss are below 44pt (28px, 26px) and dismiss is below the 24pt AA floor.
- **HIG / WCAG basis:** `references/hig/accessibility.md › Mobility (lines 72-76)`; `references/hig/layout.md › Guides and safe areas (line 80)`; WCAG **2.5.5 Target Size (Enhanced) (AAA)** (44px), **2.5.8 Target Size (Minimum) (AA)** (24px), **2.4.11 Focus Not Obscured (Minimum) (AA)**.
- **Concrete fix:** Align the banner with content/overlay layering: at `md+` position it inside the content column or bottom-left, set `bottom: calc(env(safe-area-inset-bottom) + 5.5rem)` when the Reader pill is present, `bottom: calc(env(safe-area-inset-bottom) + 4.75rem)` above the mobile nav; or render it as a top inline status strip under the header (the header already has `z-30`, banner `z-50` is fine). Make Update `min-h-11 px-4` and dismiss a 44×44 button with `aria-label`; hide while `immersiveMode` or keyboard open; add “Later”.

#### P2-06 — Apple Pencil / pointer parity gaps & stale leniency ref bug
- **Severity / phase:** P2 · Phase 3.
- **Where:** `src/pages/HanziLabPage.tsx:485` (`w.quiz({ leniency: pointerLeniencyRef.current, ... })`), `:1698-1702` (`onPointerDown` on the canvas wrapper sets `pointerLeniencyRef.current = e.pointerType === 'mouse' ? 1.3 : 1.05`); `src/components/StrokeQuizCanvas.tsx:139` (`leniency: 1.2` in `HanziWriter.create`) and `:177-178` (`writer.quiz({ leniency: 1.2, … })`); no `pointerType`/pressure/tilt branch or palm-rejection filter in `StrokeQuizCanvas` and no left/right-handed layout setting in either component.
- **Verified impact:** Two defects compound: (1) **inverted calibration** — `touch` (`1.05`) is *stricter* than `mouse` (`1.30`) despite fingertip occlusion on iPhone, while Review/Quiz hard-code `1.2`; (2) **stale ref runtime bug** — `onPointerDown` at `HanziLabPage.tsx:1701` mutates `pointerLeniencyRef.current` *after* `w.quiz()` was already initialized with the old value at `:485`, so switching pointer types mid-drill has no effect until the next stage starts. Apple Pencil behaves no better than a finger (no optional palm-rejection `pointerType === 'pen'` filter or pressure/tilt response) and there is no left/right-handed placement preference for the rail/controls.
- **HIG / WCAG basis:** `references/hig/apple-pencil-and-scribble.md › Best practices (lines 20-28)` (let people switch Pencil/finger; mark on touch; respond to tilt/pressure/azimuth; left- and right-handed experience); `references/hig/apple-pencil-and-scribble.md › Hover (line 34)`; `references/hig/pointing-devices.md › Best practices (line 20)` (consistent experience across input types) and `› Tablet (iPadOS) (line 36)`; WCAG **2.5.7 Dragging Movements (AA)** context.
- **Concrete fix:** Centralise stroke tolerance in one helper (e.g. `getStrokeLeniency(inputType)`), calibrate one fair default (never penalizing fingertip occlusion harder than mouse/trackpad), re-initialize or pass updated tolerance cleanly before `quiz()` starts so switching pointers works immediately, add an optional **Apple Pencil palm-rejection toggle** (`pointerType === 'pen'` canvas filter) for iPad Air 13" M2, optionally use `event.pressure` for stroke width when `pointerType === 'pen'`, and add a left/right-handed preference; verify stroke acceptance per input device in §8.

#### P2-09 — Under-utilized 13-inch iPad Air M2 landscape canvas, sub-scale Apple Pencil canvas, & shortcut hint leakage
- **Severity / phase:** P2 · Phase 3.
- **Affects:** iPad Air 13" M2 landscape (`1366×1024`) and portrait (`1024×1366`); iPhone 13 Pro Max portrait (`428×926`) touch-only UI.
- **Where:** `src/components/Layout.tsx:491` (`max-w-[960px]` leaves `150px` dead space inside the `1110px` main pane at `1366px` landscape); `src/pages/ReviewPage.tsx:474` (`max-w-2xl` = `672px`), `src/pages/QuizPage.tsx:2075` (`max-w-[640px]`), `src/pages/ReaderPage.tsx:1328` (`max-w-[680px]`); `src/pages/HanziLabPage.tsx:328` (`max 248px` canvas) and `src/pages/ReviewPage.tsx:756`, `:798`, `:834` (`184–224px` canvas); `src/pages/ReviewPage.tsx:578`, `:820`, `:983` and `src/pages/DiagnosticPage.tsx:1058`, `:1149`, `:1160`, `:1168` (bracketed keyboard hints rendered on touch-only devices).
- **Verified geometry / impact:** Single-column `640–680px` study strips leave **47–53%** of the 13-inch iPad Air landscape screen empty; a `184–248px` writing square occupies **`<3%` of the iPad Air 13" display area** for Apple Pencil practice. Touch-only iPhone users see `[1–4]`/`[W]`/`[K]`/`[R]`/`[Space]` hints they cannot press, while iPad Magic Keyboard users lack global navigation shortcuts (`Cmd+1..7`, `Cmd+,`).
- **HIG / WCAG basis:** `references/hig/designing-for-ipados.md › Best practices (lines 31-33)` (take advantage of the large display; support multi-input combinations); `references/hig/keyboards.md › Best practices (line 24)`.
- **Concrete fix:** Widen `<main>` on `xl:` (`max-w-[1200px]`), introduce iPad dual-pane layouts (Reader + inline Word/生字 side inspector; Review + side-by-side `300–340px` Apple Pencil stroke pad; Quiz + question navigator), scale Apple Pencil canvases to `300–360px` on `xl:`/`pen`, gate bracketed keyboard hints behind `@media (hover: hover) and (pointer: fine)` (or hardware-keyboard detection), and add iPad Magic Keyboard navigation shortcuts.

> **Where the remaining P2 findings are detailed:** P2-03 (Review density/fold), P2-04 (Diagnostic brush scroll trap), P2-05 (Workshop table/controls), P2-07 (Reader toolbar wrapping) and P2-08 (StrokeQuizCanvas resize) originate in the page-level audits in **§5.3–§5.8**; the master index in §4.1 and the phase plan in §9 are the canonical list.

---

### 4.5 P3 — Low-risk polish and consistency

#### P3-01 — `title`-only tooltips for status, sandhi notes and provenance
- **Where:** `Layout.tsx:402-425` (sidebar status `div` has `title` with email/sync detail or “Storage persisted on this device”/“Stored locally in IndexedDB”; the `div` is not focusable and has no `aria-label`), `ReaderPage.tsx:1926-1929` (sandhi `title` on token button: `Tone sandhi: ${tok.pinyin} → ${tok.sandhi}`), `DiagnosticPage.tsx:1326-1334` (`title` on tile with Book/Lesson/pinyin/gloss — and another `title={item.gloss}` at `:1382`), `Dashboard.tsx:315` (`title={syncTitle}` on a non-focusable `span`), `Dashboard.tsx:462` (`title={entry.gloss}` on a truncated `div`).
- **Impact:** Touch users never see `title` content; keyboard/VoiceOver users get inconsistent exposure; the sandhi hint (useful pedagogical info) and sync detail are effectively hidden on iPhone/iPad.
- **HIG / WCAG basis:** `references/hig/apple-pencil-and-scribble.md › Hover (line 34)`; WCAG **1.4.13 Content on Hover or Focus (AAA)**, **1.3.1 Info and Relationships (A)**.
- **Fix:** Replace with persistent/tappable affordances: make sandhi an inline dotted-underlined hint that reveals a small popover on tap/focus (`aria-expanded`), show sync detail via a “Storage & sync” row in Settings, render provenance as a visible badge or info button, and keep `title` only as a redundant enhancement.

#### P3-02 — Reader token hit width below 44pt
- **Where:** `ReaderPage.tsx:1931` (token button `px-1 py-0.5`, text size from `readerTextClass` `:279-280` / `FONT_SIZE_OPTIONS` `:115-119` = 20/22/26px). Single-Hanzi token width = `font-size + 2×4px` = **28–34px** (below 44pt); height is sufficient because the pinyin span always reserves `13px + 4px` above the Hanzi (`:1938`): `13 + 4 + (20–26 × 1.25 leading-tight) + 4 ≈ 46–53.5px`. Detail and fix in §5.2 (P3-02): add a horizontal pseudo-element hit expander without disturbing inline flow; verify adjacent tokens do not overlap irreconcilably.

#### P3-03 — Hover capability gating is inconsistent between custom CSS and Tailwind v4 utilities
- **Where:** `src/index.css:222-229` gates `.hover-lift` and `.book-volume-card:hover` on `@media (hover: hover) and (pointer: fine)`; the project uses Tailwind CSS `^4.3.5` (`package.json:27`) with `@import "tailwindcss"` and only a `dark` custom variant (`src/index.css:1-2`), so Tailwind's default `hover:`/`group-hover:` variants compile under `@media (hover: hover)` alone; examples: `ReaderPage.tsx:1939` (`group-hover:opacity-60`), `Layout.tsx:384` (`hover:bg-[var(--surface-muted)]`), `PwaUpdateBanner.tsx:33` (`hover:opacity-100`), `WorkshopPage.tsx:2478` (`hover:border-[var(--seal)]`).
- **Verified impact:** On hybrid Apple setups (iPad + Magic Keyboard trackpad, Pencil hover), media features describe the primary input rather than the current pointer; custom lift cards and Tailwind hover utilities therefore can disagree about when hover styling applies. This is a polish/consistency issue (the real content-access bug is P1-02).
- **HIG / WCAG basis:** `references/hig/pointing-devices.md › Best practices (line 20)`; `references/hig/apple-pencil-and-scribble.md › Hover (line 34)`; WCAG **1.4.13 (AAA)**.
- **Fix:** Define one hover contract (e.g. `@custom-variant can-hover (@media (hover: hover) and (pointer: fine));` applied to custom hover effects and, if desired, migrating Tailwind hover utilities to `can-hover:`), or relax the custom CSS to Tailwind's `(hover: hover)`; never gate information behind hover (P1-02).

#### P3-04 — Anchor controls receive no press feedback and lack touch-callout suppression
- **Where:** `src/index.css:208-220`: `button, [role="button"] { transition: transform 120ms var(--ease-out); }` and `button:active:not(:disabled), [role="button"]:active:not(:disabled) { transform: scale(0.97); }`; anchors are excluded, and `<a>` navigation controls lack `-webkit-touch-callout: none` and `user-select: none`. Anchor-based controls include sidebar nav links (`Layout.tsx:376-397`), bottom-nav links (`:508-523`), More sheet link rows (`:586`, `:620`, `:658`), and any `<a>` link tabs in pages. Many other controls are `<button>` and get the press scale; links do not, and long-pressing a mobile bottom tab in iOS Safari can trigger the system link preview sheet.
- **Impact:** Inconsistent tactile feedback and accidental Safari link-preview popovers make the bottom nav/sidebar feel less native on touch.
- **HIG / WCAG basis:** `references/hig/designing-for-ios.md › Best practices (line 35)` (support interactions that fit how people hold/touch the device); feedback consistency.
- **Fix:** Extend the press-scale layer to `a[href]` (e.g. `a[href]:active { transform: scale(0.97); }` with `transition: transform 120ms var(--ease-out)`), and add `-webkit-touch-callout: none; user-select: none; -webkit-user-select: none;` on navigation `<a>` controls (`Layout.tsx:376, 508, 586, 620, 658`); guard transforms under `@media (prefers-reduced-motion: reduce) { … transform: none; }`.

#### P3-05 — 10px/11px micro-text below the 11pt HIG floor
- **Where (verified 10px = `text-[0.625rem]`):** `DiagnosticPage.tsx:578` (`{flagged} flagged` badge), `DiagnosticPage.tsx:998`, `HanziLabPage.tsx:1884` (`B5·L7` origin badge), `BookSeriesShelf.tsx:109` (HSK/Studio badge). `text-[0.6875rem]` (11px) is widespread (verified examples: `Layout.tsx:393`, `:403`, `:517`, `:531`, `:582`, `:654`; `ReviewPage.tsx:978`, `:986`; `QuizPage.tsx:2127`, `:2888`, `:3118`; `WorkshopPage.tsx:2108`; `DiagnosticPage.tsx:745`; `HanziLabPage.tsx:1606`, `:1634`, `:1679`).
- **Impact:** HIG lists 11pt as the minimum legible size on iOS/iPadOS; the 10px badges fall below the floor before any zoom, and 11px at the minimum leaves no headroom. Mostly secondary metadata, hence P3.
- **HIG / WCAG basis:** `references/hig/typography.md › Ensuring legibility (line 14)` and table `(lines 16-19)` (`iOS, iPadOS | 17 pt | 11 pt`); WCAG **1.4.4 Resize Text (AA)** (200% zoom must remain usable).
- **Fix:** Raise the four `text-[0.625rem]` instances to `text-[0.6875rem]` or `text-xs` (12px); prefer `text-xs leading-snug` for metadata; use `rem`-based sizes so browser zoom scales; verify at 200% zoom and with larger Dynamic Type in §8.

---

### 4.6 Shell/platform acceptance snapshot

| Contract | Current behaviour (evidence) | Required after Phase 1–2 |
| --- | --- | --- |
| Shell mode | Width-only `md`/`lg` (`Layout.tsx:360,451,499`) | Mode from width + height / container size class; sidebar hideable |
| Sidebar height | `h-screen`, no scroll, content ≈496.5px vs 428px (`Layout.tsx:360-445`) | Scrollable and/or mobile shell when height <560px; aria-hidden safe padding |
| Header height | `env(top) + 45px` (`:451`, `index.css:259-261` overrides `py-2.5` top padding) | Restore `.pt-safe` top padding and expose `--mobile-header-h: calc(55px + var(--safe-top))`; content scroll-padding matches |
| Reader toolbar / Quiz exam bar | `top-12 md:top-0` / `top-0` (`ReaderPage.tsx:1022`, `QuizPage.tsx:2080`) | `top: var(--mobile-header-h)` or `var(--safe-top)` when header unmounted |
| Immersive wrapper | `py-4 sm:py-6`, no safe padding (`Layout.tsx:490`) | `calc(env(safe-area-inset-top) + 1rem/1.5rem)` etc. |
| Overlay anchoring | Pill viewport-centred (`ReaderPage.tsx:2687`); popover fixed (`:2794`); banner viewport-right (`PwaUpdateBanner.tsx:16`) | Anchored to content column / portal layer aware of sidebar and safe areas |
| Keyboard | No `visualViewport` handling; fixed offsets | `--kb-inset` hook; hide/move overlays; focus scroll |
| Sheet/dialog | Static grabber, no drag, no focus trap/restore (`Layout.tsx:150-169`, `:548-565`, `:833-870`) | Swipe/detents, focus trap+restore, `inert` background |
| Touch targets | Many 14–40px controls (§6.1) | ≥44×44pt hit areas with spacing |
| Inputs | Zero `inputMode`/`enterKeyHint`; some placeholder-only | Field contract per §6.2 |
| Audio/ASR | No visibility/interruption handling; mime fallback `'audio/webm'` | Pause/abort/restore state machine; negotiated mime |
| PWA | No apple-touch-icon; SVG-only manifest icon; theme mismatch | PNG icon set, apple-touch-icon, aligned colours |

---

## 5. Module-by-Module Audit (7 Pages + Shared Study Components)

Notation: “inner width” follows §3.3 (`<main>` content box after the wrapper padding). Finding IDs match §4.1. Each page section lists only findings scoped to that page/component; shell-wide findings still apply and are cross-referenced. The cross-flow summary is in §5.9.

### 5.1 Dashboard (`src/pages/Dashboard.tsx`)

**Strengths:** compact sync-status header (`:313-319`); clear 4-tab unit selector (`:322-345`); FSRS queue summary; full-width `Start Review` CTA with `min-h-11` (`:486-495`) and a 44px `Boost` link-button (`:503-509`); queued-word preview uses accessible `<details>`/`<summary>` (`:445-450`) and 44×44px play buttons (`:470-479`); volume words list.

**Page findings**
- **P1-05 (touch target)** — Unit tabs `min-h-[44px] sm:min-h-[36px] px-3` at `Dashboard.tsx:336`: at `sm+` (678 Split, 926 landscape, all iPad states) tab height drops to **36px**, and the tablist has `p-1` + `gap-1` inside (`:325`). Width is ample (`≈ (W−sidebar−padding−16)/4`), so the height reduction is unnecessary. Also the `<summary>` at `:447` is `py-1 text-xs` (≈16 + 8 = **≈24px** tall) with only text width as the hit area. And the Four Strands rows (`:519-548`) are `<button>` elements containing `text-xs` (`16px`) + `space-y-1.5` (`6px`) + `h-[3px]` bar (`3px`) = **`25px` tall** (`BELOW-28`, row 52 in §6.1). **Fix:** keep `min-h-11` at all breakpoints; make the `<summary>` and each Four Strands row `min-h-11 flex items-center`/`py-2.5` (≥44px).
- **P1-09 (daily loop / fold)** — `Dashboard.tsx:307-347` duplicates the mobile header brand title (`≈126px`), and `:350-495` stacks the 4-step `Continue Studying` grid (`grid-cols-1`, `≈436px`), pushing `Today's FSRS Queue` down to `y ≈ 726px` and `Start Review` to `y ≈ 900–960px` — **below the `843px` standalone bottom-nav edge and `~740px` Safari fold** on iPhone 13 Pro Max portrait. See `P1-09` in §4.3.
- **No P0 or P2 page-specific findings** beyond those in §4.2–4.4.

**Efficiency:** one tap to switch units, **1–2 scrolls** to reach `Start Review` on iPhone portrait Dashboard (or **2 taps** via `More` → `FSRS Daily Review`, `P1-09`), plus 36px unit tabs at `sm+`, `≈24px` `<summary>`, and `25px` Four Strands rows.

### 5.2 Reader (`src/pages/ReaderPage.tsx`)

**Strengths:** toolbar register tabs and controls are `min-h-[44px]` (`:1051`, `:1074`, …); audio pill controls meet 44px (`:2694`, `:2709-…`, `:2748`, `:2761-…`); token buttons expose `aria-pressed` and are real buttons; word-details popover is a labelled dialog (`:2792-2794`) inset `right-4 left-4` on mobile and `md:w-[360px] md:left-auto` on desktop; pinyin/word audio is on demand.

**Page findings**
- **P0-02** — sticky toolbar under header/status bar (`ReaderPage.tsx:1022`); resolved in §4.2.
- **P0-04** — pill viewport-centring / overlap / 320px overflow (`:2687`); resolved in §4.2.
- **P1-02 — Pinyin for non-shown tokens is hover-only.** `ReaderPage.tsx:1937-1947`: the pinyin span is always rendered (`text-[0.6875rem] font-mono leading-none mb-1 min-h-[13px]`), and when `showPy` is false its class is `opacity-0 group-hover:opacity-60` (`:1939`). `showPy` comes from `shouldShowPinyin(settings.pinyinMode, tok, visibilityState)` (`:1905-1909`; logic at `src/lib/pinyinTools.ts:130-146`: `off`/punctuation false, `full` true, `new-only` limited to Book-5-new/reading/proper, `textbook` hides mastered lexemes, `adaptive` further hides known words). On touch there is no hover state, and Tailwind's `group-hover` variant is gated under `@media (hover: hover)` in v4, so the pinyin can never be peeked on iPhone/iPad; even with a trackpad it relies on hover, contrary to HIG `apple-pencil-and-scribble.md › Hover (line 34)`. **Fix:** make tapping a token with hidden pinyin reveal that token's pinyin (toggle or popover), also show pinyin in the word-details dialog (`:2791-…`) and/or add a toolbar “Peek pinyin” toggle; add `focus-visible:opacity-100 group-focus-visible:opacity-100` for keyboard.
- **P2-07 — Sticky toolbar crowds and wraps at narrow widths.** `ReaderPage.tsx:1022` (`flex flex-wrap items-center justify-between gap-2 … px-3 py-2`), register control `:1027-1061` (`inline-flex flex-wrap gap-0.5 bg-… p-1`, 4 tabs `min-h-[44px] px-2.5 text-xs whitespace-nowrap`), right controls `:1063-1162` (`flex flex-wrap items-center gap-1.5`: layout toggle `book`/`list`, script toggle 简/繁, English toggle, Aa font-size popover). Estimated register widths at 12px font: labels `课文 Text` (≈64px), `对话 Dialogue` (≈86px), `阅读 Reading` (≈80px), `成人对话 Adult` (≈82px) + `px-2.5` 20px each → ≈84+106+100+102 = 392 + 3×2 gap + 8 container padding ≈ **406px**; at `428` inner `396px` this exceeds the row by ≈10px → wraps; at `320` inner `288px` the register control wraps to 2 rows and the right controls to 2 rows → sticky toolbar ≈ **130–180px** tall (estimated; measure in §8). At `678` (630px) and `1024` (704px) the row likely fits. **Fix:** one horizontally scrollable row on `<sm` (`flex-nowrap overflow-x-auto scrollbar-none`), shorten labels/icon-only tabs with `aria-label`, move script/English/Aa into an overflow “Aa” menu on narrow widths; measure sticky height in §8.
- **P3-02 — Token hit width below 44pt.** `ReaderPage.tsx:1931` (`inline-flex flex-col items-center px-1 py-0.5`): single-Hanzi token width at `text-[20px]`/`22px`/`26px` (`:279-280`, `:115-119`) is `font + 8px` = **28/30/34px** with adjacent tokens touching in inline flow → below the 44pt AAA target and below it at the 20px setting. Height passes because the hidden pinyin span always reserves `min-h-[13px] mb-1` (`:1938`): `13 + 4 + line` (25/27.5/32.5px `leading-tight`) `+ 4 = 46/48.5/53.5px`. **Fix:** add an invisible horizontal hit expander via `::after` (`absolute inset-[-4px_-6px]`) or `min-w-11` in study mode while keeping visual density; confirm neighbouring expanders don't make the adjacent token unreachable (WCAG 2.5.8 has an inline-text exception; 2.5.5 AAA is still missed).
- **Word-details popover** (`:2791-2794`): `fixed bottom-[calc(8.75rem+env(safe-area-inset-bottom))] md:bottom-24 right-4 left-4 md:left-auto md:w-[360px] z-40 … p-4 space-y-3`, `role="dialog"`, with a close button `:2843` (`aria-label="Close word inspector"`); no `max-h`/`overflow-y-auto`, so a long entry (provenance + polyphone evolution) can exceed the short landscape viewport (428px tall): `bottom = 92px` (md:bottom-24) and content height >336px would overflow the top with no scroll. **Fix (preventive, part of P0-04 overlap remediation):** add `max-h-[min(70dvh,32rem)] overflow-y-auto overscroll-contain`, keep its bottom above the pill (`md:bottom-24`), and confirm it does not cover the pill's controls on `md+` (at 1024 pill bottom 20–78, popover bottom 96 → clears; at landscape 926 content short viewport, `max-h` bounds it).
- **P1-04 / P1-05 / P1-08 / P3-01 / P3-05** — shared/global as described in §4.3–4.5 (pinyin peek, audio interruptions, sandhi `title`, 11px labels).

**Efficiency:** the Reader is the most content-dense study surface; three geometry issues stack on top of each other on iPhone standalone (header 90px, toolbar 42px hidden behind it while sticky, pill bottom 102px) and two on iPad portrait (toolbar 24px under status bar, pill covers part of the sidebar). Fixing P0-02/P0-04 and making hidden pinyin tappable (P1-02) yields the biggest reading-efficiency gain without changing the page design.

### 5.3 HanziLab (`src/pages/HanziLabPage.tsx`)

**Strengths:** lesson/mode/drill tabs are 44px-class (`:779`, `:810`, `:826`, `:952`, `:990`, `:1679`); character tiles have `min-h-[44px]` (`:569`), `aria-pressed` and detailed `aria-label` (`:566-567`); separate mobile/horizontal selector (`min-w-[54px] min-h-[44px]`) and desktop rail tile (`w-full`); stage tabs 44px; canvas wrapper is responsive (`w-full max-w-[260px] aspect-square`, `:1698-1699`).

**Page findings**
- **P1-01 — 3-pane `lg` grid crushes the writing canvas and rail at iPad portrait 1024.** `HanziLabPage.tsx:1601` (`lg:grid-cols-12 gap-4`), `:1614`/`:1622` rail prev/next arrows `min-h-8 min-w-8` (32×32px), `:1628` rail scroll `lg:max-h-[calc(100vh-9.5rem)] overflow-y-auto`, `:1629`/`:1633-1640` rail tiles `grid grid-cols-2 gap-1.5` with `w-full min-h-[44px] px-1.5 py-1.5`, `:1647` center column `lg:col-span-4 lg:sticky lg:top-4`, `:1648` card `p-4`, `:1698-1699` canvas wrapper, `:1700-1702` pointer leniency.
  - Arithmetic (same as §3.3.4): at `1024` portrait, inner width = `704px`; 12 columns with `gap-4` → `(704 − 11×16)/12 = 44px`; rail `span-3` = `3×44 + 2×16 = 164px`; center `span-4` = `4×44 + 3×16 = 224px`; center card `p-4` leaves **`224 − 32 = 192px`** for a canvas whose wrapper intends `260px` → **−68px / −26.2%** (192/260 = 73.8%). Rail inner `164 − 24 = 140px` → two-column tiles `(140 − 6)/2 = 67px` wide; at `1366` landscape (inner 896px): column `60px`, rail `212px` (inner `188px`, tiles `91px`), center `288px` (inner `256px` ≈ 260). At `<lg` (`908`, `678`, `428`, `320`) the layout is single-column; canvas wrapper caps at `260px` (`908`: fits, `428`: inner 396 → 260 wrapper; `320`: inner 288 → wrapper `256px` after card `p-4`? — the card's inner is `288 − 32 = 256px`, wrapper ≤ 256px, fits).
  - **Fix:** defer the 3-pane layout to `xl`/a container-query at content width ≥860px; if kept at `lg`, change to `gap-3` and `col-span-5` for the center → `5×47.67 + 4×12 = 286.3px` card → `254.3px` inner (≈98% of 260px), and give the rail a minimum `160px`; or use an explicit template `lg:grid-cols-[minmax(160px,1fr)_minmax(286px,2fr)_minmax(0,2fr)]`.
- **P1-10** — container-unaware control crush & iPhone pushdown: 4 action buttons (`grid-cols-2 sm:grid-cols-4`, `:1721`) shrink to `42px` columns inside `192px` inner card width at iPad portrait `1024px` (and `58px` even in `1366px` landscape); 3-stage drill bar (`grid-cols-3`, `:1668`) squeezes `"1. Trace 描红"` etc. into `≈58px` columns; on iPhone portrait `428px`, `LessonPicker` + 3-row stacked mode tabs + mobile char carousel (`:721-791`, `:1568`) consume `≈390px` above the 米字格 canvas, pushing the canvas below the fold; rail scroll container (`:1628`) uses `100vh` instead of `100dvh`. See §4.3.
- **P1-05** — rail arrows `min-h-8 min-w-8` = 32×32 at `:1614`, `:1622` (below 44, above 24); include in §6.1. (Other controls on the page are 44px-class.)
- **P2-06** — inverted pointer leniency and stale `pointerLeniencyRef` runtime bug at `:485`, `:1700-1702`; see §4.4.
- **P2-09** — canvas capped at `248px` (`HanziLabPage.tsx:328`), leaving `<3%` of iPad Air 13" area for Apple Pencil writing; see §4.4.
- **P3-05** — 10px origin badge at `:1884`.
- **P2-08** — Stroke quiz inside HanziLab mounts `StrokeQuizCanvas`; inherits init-only sizing (§5.8).
- **Input note (P1-04 positive)** — the tone-number input at `:1920-1932` is labelled (`hanzi-pinyin-input`), has `autoCapitalize="none"`, `autoCorrect="off"` and `min-h-[44px]`; only `enterKeyHint`/`inputMode` is missing (§6.2).

**Efficiency:** HanziLab is nearly touch-clean; the single dominant defect is P1-01 (the primary writing canvas shrinks to 192px precisely on iPad portrait). Fixing the grid plus Pencil leniency gives a fully usable Pencil loop.

### 5.4 Diagnostic (`src/pages/DiagnosticPage.tsx`)

**Strengths:** three clear modes (Placement / Grid / Flash); grid search has `sr-only` label + `type="search"` (`:1185-1194`) and lesson filter is a labelled `min-h-11` select (`:1196-1203`); bulk “Undo Last Bulk Update” banner persists (`:745-758`); tile buttons carry `aria-label` and `title` provenance. The placement-book checkbox is wrapped in a wide label (`:798-806`), but that label has no vertical padding (`20px` row — see P1-05 / §6.1).

**Page findings**
- **P2-04 — Brush mode traps page scroll.** `DiagnosticPage.tsx:1306-1310` (when `brushMode !== 'click'`, copy says “Drag across characters to paint them — release to save.”), `:1315-1319` (`className={\`grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5 ${brushMode !== 'click' ? 'select-none touch-none' : ''}\`}` with `onPointerMove={handleGridPointerMove}`). `touch-action: none` on the entire grid prevents vertical page scrolling for any touch that starts on a tile; the only scrollable gutters are the `gap-2.5 = 10px` gaps and outer margins, which is very hard to hit on a 428px or 320px screen. **Fix:** use `touch-action: pan-y` when quick-mark mode is active (so vertical scroll still works), or restrict paint-dragging to `pointerType === 'pen'` / a long-press armed state; keep tap-to-mark as the default; ensure brush mode can be exited with one tap.
- **P1-05 — Small controls on filters/tiles.** Mode tabs (`:658`, `:671`, `:684`) `px-3 py-1.5 text-xs` = 16 + 12 = **28px** tall and filter chips (`:717`, with 1px border) = **30px** tall (add `min-h-11`); placement checkbox label (`:798-806`) has no `min-h` → **≈20px** row; tile character/audio button (`:1355-1367`, single Hanzi at `text-2xl` = 24px wide) is ≈24px wide; Undo banner Undo `min-h-9` = 36px (`:745`) and dismiss `p-1.5` + 14px icon = 26×26 (`:754-757`); bulk-mark buttons `min-h-9` = 36px (`:1253`, `:1268`); brush-mode buttons `px-2.5 py-1.5 min-h-9 text-[0.6875rem]` = 36px tall (`:1290`); tile volume button `p-1` + 12px icon = **20×20** (`:1368-1377`); mark buttons `py-1 text-[0.6875rem]` ≈ **24–24.5px** tall (`:1388-1409`). Full values in §6.1.
- **P1-04** — search input (`:1188-1195`) has label/type but no `inputMode="search"`/`enterKeyHint="search"` and no autocorrect/spellcheck attributes; lesson select (`:1198-1211`) is labelled and 44px, no numeric hints needed — full inventory in §6.2.
- **P3-01** — `title` provenance (`:1326-1334`, `:1382`); **P3-05** — 10px badges (`:578`, `:998`).

**Efficiency:** Diagnostic is used in bursts (placement, then bulk marking). In brush mode, each scroll attempt starting over a tile fails — the highest-friction interaction on the page — and the per-tile volume/mark controls are among the smallest in the app (20×20 and ≈24.5px). A `pan-y` fix plus 44px controls removes most mis-taps.

### 5.5 Review (`src/pages/ReviewPage.tsx`)

**Strengths:** focus mode hides global chrome (`App.tsx:401-402`, `ReviewPage.tsx:162-165`); header controls 44px (`:514`, `:526`, `:538`, `:554`, `:568`); pinyin input is labelled (`:721`) with `autoCapitalize="none"`/`autoCorrect="off"` (`:731-732`), Check is `min-h-[44px]` (`:735-740`); Show Answer `min-h-[44px] px-6 py-3` (`:852-862`); rating buttons `px-3 py-2.5 min-h-[44px]` (`:975`); guided replay and scratchpad toggles 44px (`:951-958`, `:995-1013`); keyboard shortcuts for hardware keyboards (`:296-325`: Space reveals, `1–4` grade, `R` audio, `P` pinyin, `W` scratchpad).

**Page findings**
- **P2-03 — Vertical density pushes rating below the fold on iPhone.** `ReviewPage.tsx:474` root `max-w-2xl`, `:585` card `p-6 sm:p-8 space-y-6`, `:592` prompt `text-6xl sm:text-7xl`, `:725-734` pinyin input (42px tall), `:792-801` writing recall `StrokeQuizCanvas size={224}`, `:829-834` scratchpad `size={184}`, `:858` Show Answer, `:964-990` rating grid `grid-cols-2 sm:grid-cols-4 gap-2` with `min-h-[44px]` buttons.
  - Arithmetic at iPhone portrait `428` (inner `396px`): card `p-6` = 24px each side → card inner `348px`. Above the fold in focus mode (no header): safe top 47 + wrapper top 16 = 63px offset; usable to bottom safe 34 + 16 = 50 → 813px content band. Approximate tall stack for the writing stage: prompt (`text-6xl` ≈60px line + 2×12 header) + gap 24 + recall canvas 224 + summary text ≈24 + scratchpad toggle 44 + hint 16 + open scratchpad card (184 canvas + 24 padding + 16 caption + spacing ≈ 236) + gap 24 + Show Answer 48 + gap 24 → exceeds the 813px band before the rating grid (4 × 44px rows in `grid-cols-2` on iPhone = 2 rows ≈ 96px + gap 8 + Suggested badges). Even with the scratchpad closed (saving ≈236px), the rating grid lands near/below the fold on long prompts/visual cards; with it open it is clearly below. At `sm+` (`678` Split, iPad): `sm:p-8` = 32px padding (card inner `630 − 64 = 566px` at 678; `704 − 64 = 640px` at 1024) and `sm:grid-cols-4` gives one 44px row of ratings.
  - **Fix:** reduce padding to `p-4 sm:p-6`, `space-y-4`; prompt `text-4xl sm:text-6xl`; make canvases `max-w-[min(224px,60vw)]`/scale with viewport; keep scratchpad closed by default on `<sm` (already toggle, ensure no auto-open); move the rating grid into a sticky bottom action bar within the immersive safe area (`position: sticky; bottom: calc(env(safe-area-inset-bottom) + 0.75rem)`) so it is always reachable once answered; verify fold in §8.
- **P1-04** — pinyin input `:725-734`: has label + `autoCapitalize="none"`/`autoCorrect="off"` but lacks `enterKeyHint="done"`/`inputMode="text"`/`spellCheck={false}`/`autoComplete="off"`. Height = `24px line (Tailwind preflight inherits line-height 1.5) + 16px py-2 + 2px border = 42px` — 2px short of 44; add `min-h-11`. Fix via §4.3 and §6.2 #25.
- **P2-08** — writing recall and scratchpad canvases use `StrokeQuizCanvas` with fixed `size` props (`:798`, `:834`); rotating/splitting mid-card leaves old size; §5.8.
- **P0-03** — focus mode top safe area; §4.2.
- **P1-05** — page controls are largely 44px; the rating `Suggested` badge is non-interactive; no additional sub-44px control was verified on this page except the input row (`24 + 16 + 2 = 42px`), which is inventoried in §6.2 and folded into P1-04.

**Efficiency:** Review has the best target hygiene in the app; its cost is vertical. A sticky rating bar + smaller prompt/padding removes the most frequent scroll on the highest-frequency daily loop.

### 5.6 Quiz (`src/pages/QuizPage.tsx`)

**Strengths:** quiz list, pinyin mode tabs `min-h-11` (`:2806`, `:2821`), large answer input `px-4 py-3.5 text-2xl` (`:2864`), zaoju chunk builder with 44px picked-tile buttons (`:2596`), bottom action bars use `min-h-11` buttons (`:3113`, `:3126`, `:3136`, `:3153`), exam mode hides shell chrome (`:440-445`), exit button is labelled (`:2087`).

**Page findings**
- **P0-02** — exam bar `sticky top-0 z-20` (`:2078-2080`) under the mobile header / status bar; §4.2.
- **P0-03** — in focused exam mode the bar sits at `y = 0` under the 47/24px status-bar area; the page wrapper `max-w-[640px] mx-auto space-y-5` (`:2075`) inside the immersive wrapper starts at `py-4 = 16px`; §4.2.
- **P1-03** — bottom action bars `:3103-3107` and `:3162-3166`: `sticky z-10 … md:bottom-3` with `bottom-[calc(0.75rem+env(safe-area-inset-bottom))]` when focused and `bottom-[calc(4.5rem+env(safe-area-inset-bottom))]` otherwise; while the keyboard is open both sit in the keyboard band; §4.3.
- **P1-04** — pinyin answer input `:2839-2865` lacks `inputMode`/`enterKeyHint`; Enter handler `:2851-2862` (exam: go to next unless last; non-exam: advance if checked, else check); fill-blank input `:2936-2962` same pattern; zaoju textarea `:2988-2999`; §4.3/§6.2.
- **P1-05** — exam exit button `w-10 h-10` = **40×40** (`:2088`); header Submit Exam `px-3.5 py-2 min-h-10` = **40px** tall (`:2156`); “Yes, submit”/“Keep working” confirm buttons `px-2.5 py-1 text-[0.6875rem]` ≈ **24.5px** tall (`:2138`, `:2145`). Full inventory in §6.1.
- **P2-08** — writing questions mount `StrokeQuizCanvas` (`:2878-2887`, `size={208}`, and `:2901-2910`, `size={216}`) with init-only sizing; §5.8.
- **P1-08** — audio buttons/pronunciation questions in Quiz rely on global audio/ASR code; §4.3.

**Efficiency:** the quiz flow is tap-light (type → “next”/submit), but the exam bar is the one control the user needs during a timed exam and it is partially hidden in both shell modes; with `enterKeyHint="next"/"go"` the virtual keyboard also becomes a viable advancing control (matching the existing Enter handler).

### 5.7 Workshop (`src/pages/WorkshopPage.tsx`)

**Strengths:** sub-tabs `min-h-44` (`:781`); zaoju textarea has real label + `htmlFor` (`:1037-1054`); the `Show all` toggle is `min-h-11` (`:1412-1421`); cloze select has `aria-label` (`:2428`); lesson exercises stack to a single column on phones (`flex-col sm:flex-row` at `:2113`, `:2195`); typo inputs are wrapped in `<label>` (`:1782-1796`).

**Page findings**
- **P2-05 — Measure-word table horizontal scroll + dense small controls/forms.** `WorkshopPage.tsx:938-968`: heading (`:941`, `Book 5 Measure Word Quick Reference` with computed count) and table wrapper `:945` (`overflow-x-auto`) containing `<table className="w-full text-xs text-left border-collapse">` (`:946`) with four columns (`MW`, `Pinyin`, `Typical Nouns`, `Slide / Exam Pitfall`; `:949-952`); no `min-w` is declared on the table, so at 396px/288px the browser compresses columns or forces horizontal panning inside the wrapper (`overflow-x-auto`) when prose cells cannot wrap to a readable width — either way, cell text is `text-xs` (12px) and the four-column table on iPhone creates either tiny columns or nested horizontal scrolling. **Fix:** replace the table with stacked definition rows below `sm` (`grid` per MW, two-line wrap), keep the table at `md+`; raise cell text to `text-sm`.
  - Small controls on this page (full values in §6.1): Focus/All `min-h-[38px]` (`:830`, `:842`); progress dots `min-w-7 min-h-9` = 28×36 (`:861`); cancel-edit `min-h-[36px]` (`:1030`); undo toast button `min-h-[36px]` (`:1245`); saved-notebook actions `min-h-[36px]` ×5 (`:1356`, `:1365`, `:1374`, `:1388`, `:1401`); dictionary/correction/rewrite inputs `py-1.5` ≈ 34–38px tall (`:1535`, `:2121`, `:2204`); typos input `w-12 px-2 py-1 text-base` = 8 + 24 + 2 = **34px** tall × 48px wide (`:1794`); `Show Answer`/`Hint & Answer` inline text buttons `text-[0.6875rem] underline` ≈ 16–17px tall (`:1549-1557`, `:1798-1806`); numbered-list volume `p-1` + 14px icon = **22×22** (`:1521`); pronunciation audio `p-1` + 14px icon = **22×22** and **unlabeled** (`:1586-1597`); other sentence audio `p-1.5` + 14px icon = **26×26** (`:2063-2074`, also unlabeled); Compare Model `px-3 py-1.5 text-xs` = 16 + 12 + 2 = **30px** tall (`:2123-2131`); rewrite Show Model = **30px** (`:2206-2214`); Confirm my rewrite `px-3 py-1.5` ≈ **28–31px** tall (`:2249-2258`); model audio 1 **no className → 14×14** unlabeled (`:2148-2158`); model audio 2 **14×14** unlabeled (`:2265-2275`); cloze selects `mx-1 px-2 py-0.5 text-xs` ≈ **22px** tall (`:2426-2447`); zaoju practice link cards `p-3` (`:2474-2482`, adequate as cards).
- **P1-04 — Unlabelled inputs.** `:2114-2122` (correction, placeholder only), `:2196-2205` (rewrite, placeholder only), `:1528-1536` (dictionary, placeholder only); none has `id`/`aria-label`/label or autocorrect/spellcheck attributes; zaoju textarea `:1043-1054` is labelled but lacks `enterKeyHint="done"`; typo input `:1784-1795` lacks Chinese `inputMode`/`enterKeyHint`. All four Workshop selects are labelled via `aria-label` (`:1731`, `:1862`, `:2428`) and the Settings controls are wrapped in `<label>` (`Layout.tsx:911-1368`) but none carries `enterKeyHint`/`inputMode`. **Fix:** §4.3 contract.
- **P1-03** — typing in zaoju/correction/rewrite triggers keyboard overlap; §4.3.
- **P3-05** — 11px labels widely, e.g. `:2108`, `:2127`; the 10px check found none on this page (all flagged 10px instances are listed in §4.5).

**Efficiency:** Workshop is the densest page in the app; its per-item controls are mostly 22–38px and several icon-only audio buttons are both tiny and unlabeled. On iPhone the correction/rewrite rows stack vertically (good), but each still requires precise taps on 30px buttons; the cloze selects at 22px are the smallest interactive elements on the page.

### 5.8 Shared study components

| Component / file | Verified controls & line refs | Findings |
| --- | --- | --- |
| `src/components/StrokeQuizCanvas.tsx` | `:126` `canvasSize = Math.max(160, Math.min(size, Math.floor(el.clientWidth || size)))` computed once at init, `HanziWriter.create` at `:129-…`, no `ResizeObserver`/`window.resize` listener; `:139` `leniency: 1.2`; `:177-178` `writer.quiz({ leniency: 1.2, … })`; `:384` char tiles `inline-flex items-center justify-center min-w-[40px] h-10 px-2 …` (40px tall); `:393-399` tile jump handler; `:520` hint controls `min-h-44 min-w-44` | **P2-08** init-only sizing: rotating iPhone/iPad, entering Split View or Stage Manager resize leaves the SVG at the canvas size chosen at mount; add `ResizeObserver` on the wrapper and re-create `HanziWriter` on debounced size change (or render a responsive square with `viewBox` and scale). **P2-06** fixed leniency 1.2 ignores pointer type. **P1-05** tiles 40px tall (`:384`). |
| `src/components/PoetryRecitationView.tsx` | `:227-…` wrapper `max-w-[680px] mx-auto space-y-4`; poem selector `role="tablist"` `inline-flex flex-wrap gap-0.5` (`:230-234`) with buttons `min-h-[44px] px-3` (`:238-244`) | Targets conform; 4-poem row wraps at 320px (flex-wrap) and remains usable. Audio uses global `audio.ts` → **P1-08**. No page-specific P0–P2. |
| `src/components/SpeakingWorkshop.tsx` | Audio player play/pause `min-w-[44px] min-h-[44px] w-11 h-11` (`:201-208`); waveform `h-7 flex items-center … flex-1 min-w-0` with `role="img"` + `aria-label` (`:210-214`); self-eval checkboxes wrapped in `min-h-[44px]` labels (`:564-580`) | Targets conform; recording/speech recognition uses `audio.ts`/`pronunciation.ts` → **P1-08**; verify mic interruption/backgrounding in §8. |
| `src/components/BookSeriesShelf.tsx` | Cards `min-w-[154px] shrink-0 snap-start md:min-w-0 min-h-[104px] pl-4 pr-3 py-3 … book-volume-card` (`:84`), roving tabindex/arrow keys (`:34-47`), `role="tab"` (`:71-73`); `md:grid-cols-4`/`5` (`:32`, `:53`); `text-[0.625rem]` at `:109` | Horizontal snap shelf works well on phones (`<768px`), **but `md:min-w-0` overrides `min-w-[154px]` at `md+`**, crushing 5 columns into `112.8–132.8px` cards inside `604–704px` on iPad 2/3 Split (`908px`), iPhone landscape (`926px`), and iPad portrait (`1024px`) → **P1-10**. **P3-05** 10px badge at `:109`. |
| `src/components/LessonPicker.tsx` | unit tabs `role="tablist"` `flex flex-wrap items-center gap-1 -mb-px` (`:24-30`); lesson buttons below | No page-specific finding beyond shared shell; unit tabs wrap on 320/428 (verify 44px hit in §8; not counted separately). |
| `src/components/PwaUpdateBanner.tsx` | `:13-16` fixed; `:22-29` Update ≈28px; `:30-37` dismiss ≈26px; `role="status" aria-live="polite"` | **P2-02**, **P1-05**, and **P1-03** (fixed bottom offset stays under keyboard). |
| `src/components/WordVisualCard.tsx` | `:84-104` dashed placeholder variant; `:114-143` icon category card; labels at `text-[0.6875rem]` (`:94`, `:143`) | Non-interactive; 11px labels are at the HIG minimum (no 10px found). No separate finding. |

**Shared canvas conclusion:** both drawing surfaces (HanziLab + StrokeQuizCanvas used by Review, Quiz, HanziLab drill, scratchpad) mix pointer-dependent leniency (P2-06) with init-only sizing (P2-08); consolidating stroke-tuning and sizing in one wrapper would resolve both and keep behaviour identical across Review, Quiz and HanziLab.

### 5.9 Daily Study-Flow Tap & Scroll Efficiency

Estimates per typical session action, from verified control counts and the geometry in §3. “Scrolls” and “covered px” are source-derived estimates; confirm on hardware in §8. “Covered px” = viewport pixels occluded by chrome/overlay at the moment the user acts.

| # | Step (daily flow) | State | Taps to complete | Forced scrolls / occlusion | Covered px (worst) | Primary findings | Target after remediation |
| :---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | Launch PWA → Dashboard → switch unit | iPhone portrait standalone | 1 tap (unit) | 0 | header `92px` + nav `83px` as layout chrome | — | keep |
| 1b | Same on iPhone landscape | `926×428` | 1 (sidebar nav) | Sidebar content needs ≈68.5px more than 428px; status/theme/Settings unreachable; pill covers 81px of Settings width | **≈68.5px clipped**; 81/112px of Settings covered | **P0-01**, **P0-04**, **P1-07** | compact-height mobile shell or scrollable sidebar, pill anchored to content → 0 clipped |
| 2 | Dashboard → Start Review | iPhone portrait | 1 tap (Dashboard) or **2 taps** (`More` → Review) | **1–2 scrolls on Dashboard** (`Start Review` at `y ≈ 900–960px`, below `843px` standalone nav / `~740px` Safari fold); no numeric badge on `More` | focus mode removes header/nav; first row starts 31px inside top inset | **P1-09**, **P0-03** | primary nav `Review` tab + due badge + compact above-the-fold queue card + safe-area top → 1 tap / 0 scrolls |
| 3 | Review card → type pinyin → Check → Show Answer → rate | iPhone portrait (428) + keyboard | 3 actions + 1 keyboard dismissal (unless Done) | Keyboard band covers ≈336px; fixed chrome anchored to layout viewport; rating below fold | keyboard covers bottom 336px; bottom-nav/pill offsets (83–102px) behind keyboard | **P1-03**, **P1-04**, **P2-03** | visualViewport hook, enterKeyHint, sticky rating bar → 0 extra scrolls |
| 4 | Review card → reveal → scroll to rating | iPhone portrait | 1–2 swipes (more if scratchpad open) | 1–2 | card inner 348px; stack >813px band with scratchpad | **P2-03** | sticky rating bar → 0 swipes |
| 5 | Reader → open lesson → register → tap token → read pinyin → play | iPhone portrait standalone | 2–4 | 0 forced for playback, but pinyin peek impossible on touch; wrapped toolbar consumes ≈130–180px sticky; **`44px` of toolbar hidden behind `92px` header** | header `92px`; toolbar top **`44px` hidden**; pill 58px | **P0-02**, **P1-02**, **P2-07**, **P3-02** | sticky offset below header, single-row toolbar, tap-to-peek pinyin |
| 5b | Reader on iPad portrait `1024` | `1024×1366` | 1–2 | Toolbar 24px under status bar; pill overlaps sidebar 44px and covers 32px of Settings | 24px toolbar hidden; 32/112px Settings covered | **P0-02**, **P0-04** | safe-top offset; pill/content column anchoring |
| 5c | Reader on Slide Over `320` | `320×1024` | 2–4 | Toolbar wraps 2–3 rows; pill children ≈301px > 268px inner → ≈33px overflow; toolbar **`21px` behind `69px` header** (24px inset) | ≈33px overflow; **`21px` toolbar hidden** | **P0-02**, **P0-04**, **P2-07** | wrap to 2 rows / icon-only controls; 0 overflow |
| 6 | Reader landscape iPhone → tap token → Settings | `926×428` | 2 | Settings unreachable (footer clipped) and pill covers 81px of its width | 68.5px clipped; 81/112px covered | **P0-01**, **P0-04** | as row 1b |
| 7 | HanziLab → lesson → char → write strokes → next char | iPad portrait `1024` | 2–3 | 0 scroll; canvas 192px vs 260 → cramped strokes; 4 action buttons in `42px` cols; 3-stage tabs in `58px` cols; rail tiles 67px; arrows 32px | −68px / −26.2% canvas | **P1-01**, **P1-10**, **P1-05**, **P2-06** | 3-pane only at content ≥860px or wider center span → 260px canvas |
| 7b | HanziLab strokes on iPhone portrait | `428` | 2–3 | **1 scroll** (`LessonPicker` + 3-row mode tabs + mobile carousel consume `≈390px` above canvas, pushing canvas & 4 action buttons below fold) | `≈390px` chrome above canvas | **P1-10**, **P2-06** | collapse header/tabs into single row on `<sm` → canvas above fold |
| 8 | Diagnostic → grid → search/filter → brush-mark tiles → undo | iPhone portrait | 3–6 + N marks | Brush mode `touch-none` blocks scroll over tiles; only 10px gaps scroll | grid scroll trapped | **P2-04**, **P1-05** | `pan-y` scroll; 44px volume/mark controls |
| 9 | Quiz → pinyin → type answer → Enter/next ×N → submit exam | iPhone portrait standalone | 1 per question + submit + confirm (if blanks) | Exam bar **`44px` behind `92px` header** (non-focused) or at y=0 under 47px inset (focused); bottom action bar 46px bottom & behind keyboard | `44–47px` bar hidden; keyboard band 336px | **P0-02**, **P0-03**, **P1-03**, **P1-04**, **P1-05** | bar below safe header, enterKeyHint “next/go”, 44px confirm buttons |
| 10 | Workshop → zaoju → type → lint → save | iPhone portrait | 3–5 | Keyboard covers action band; long page | keyboard band 336px | **P1-03**, **P1-04**, **P2-05** | keyboard-aware + hints + 44px controls |
| 11 | Workshop → corrections / rewrites (2–4 items) | iPhone portrait | 4–8 | Each input tapped individually; Compare/Show Model ≈30px; model audio 14×14 unlabeled | 14px audio target; 30px buttons | **P2-05**, **P1-05**, **P1-04** | 44px hit areas, labelled inputs, stacked layout |
| 12 | Workshop → integrated cloze (6–10 blanks) | iPhone portrait | 1 per blank | Selects ≈22px tall; keyboard not required | <24px target | **P1-05**, **P2-05** | 44px select/chip per blank |
| 13 | Diagnostic wheel / Undo toast, Workshop undo / saved-card actions | iPhone portrait | 1 | small 36px buttons | 36px tall | **P1-05** | 44px |

**Flow takeaway:** the highest-frequency loops — Review and Quiz/Reader on iPhone, HanziLab and Reader on iPad portrait — coincide with the shell geometry failures. Phase 1 (P0-01…04) plus keyboard avoidance (P1-03) removes the forced scrolls/occlusions; Phase 2 target-size and input work removes the per-question tap tax; Phase 3 PWA/Pencil/Workbench density fixes finish the polish.

## 6. Verified Sub-44pt Touch Target & Form Input Ergonomics Inventory

Everything in this section is computed from the class strings in source at commit `2e8b0fc`; §8 turns each row into an on-device measurement step.

**How sizes are computed (Tailwind CSS v4.3.5, `package.json:27`):**

- Spacing unit = `0.25rem` = **4px** (`p-1` = 4px, `p-1.5` = 6px, `p-2` = 8px, `py-0.5` = 2px per side, `py-1` = 4px per side, `py-1.5` = 6px per side, `py-2` = 8px per side, `py-2.5` = 10px per side, `px-3` = 12px per side).
- Default line-heights from Tailwind's type scale: `text-xs` = 12px font / **16px** line; `text-sm` = 14px / **20px**; `text-base` = 16px / **24px**; `text-2xl` = 24px / **32px**. Arbitrary sizes such as `text-[0.6875rem]` (11px) set no line-height, so they inherit `html { line-height: 1.5 }` from Tailwind preflight → **16.5px**.
- Form controls are forced to **16px font** by `src/index.css:192-196` and inherit `line-height: 1.5` through Tailwind v4 preflight's `font: inherit` (`node_modules/tailwindcss/preflight.css:243-249`), so an input/select with no `text-*` or `leading-*` class has a **24px** line box; a bordered `py-2` field is `24 + 16 + 2 = 42px` tall and a bordered `py-1` select is `24 + 8 + 2 = 32px`.
- `1px` border is added for each `border` utility. Widths are content widths unless a `w-*`/`min-w-*` is present.
- Hover/touch CTA rows are not included here unless they are focusable controls (static labels are not targets).

**Verdict legend (apply both HIG and WCAG; neither substitutes for the other):**

| Verdict | Meaning | Benchmarks |
| --- | --- | --- |
| **BELOW-44** | 28.0–43.9px in at least one dimension | Misses HIG **44×44pt default** (`references/hig/accessibility.md › Mobility (line 76)`; `references/hig/buttons.md › Best practices (line 24)`); meets HIG 28×28 absolute floor and WCAG **2.5.5 Target Size (Enhanced) AAA** (44×44 CSS px) is missed |
| **BELOW-28** | 24.0–27.9px in at least one dimension | Misses HIG **28×28pt minimum** (`references/hig/accessibility.md › Mobility (line 76)`); meets WCAG **2.5.8 Target Size (Minimum) AA** (24×24 CSS px) numerically, subject to spacing |
| **BELOW-24** | < 24.0px in at least one dimension | Misses both the HIG 28×28 minimum and the WCAG **2.5.8 (AA)** 24×24 floor (unless a spacing/inline exception applies — verify with Accessibility Inspector in §8) |
| **PASS-44** | ≥ 44×44px | Meets the HIG default and WCAG 2.5.5 AAA |

**WCAG exception caveat:** `2.5.8` exempts targets in a sentence or block of text (inline exception) and targets with sufficient spacing (≥24px circle per target without intersecting another target's circle); `2.5.5` has similar inline/spacing/essential exceptions. This audit therefore reports both the **HIG minimum (28×28)** and the **HIG default (44×44)** separately rather than relying on a single exception to dismiss a control. Inline Reader tokens and inline cloze selects are marked where the inline exception could apply; the summary badges, toolbars and icon buttons are not inline text and do not qualify.

### 6.1 Touch target inventory (59 sub-44pt controls verified in source)

| # | Area / Control (source) | Computed target size (arithmetic) | Verdict | Finding |
| :---: | --- | --- | :---: | :---: |
| 1 | **Shell** · Sidebar nav links — `src/components/Layout.tsx:381` (`px-3 py-2.5 text-sm`) | height `20 + 2×10 = 40px` × width `232px` (`256 − 2×12` nav padding) | BELOW-44 | P1-05 |
| 2 | **Shell** · Sidebar footer **Toggle color theme** / **Settings** — `Layout.tsx:431`, `:440` (`px-3 py-2 text-xs border`) | height `16 + 2×8 + 2 = 34px`; width `(256 − 24 p-3 − 8 gap − 2 border)/2 ≈ 111px` | BELOW-44 | P1-05 (also unreachable at 428px height in iPhone landscape: P0-01) |
| 3 | **Shell** · Mobile header theme / settings buttons — `Layout.tsx:462`, `:470` (`p-2`, icon `w-4 h-4`, `border`) | `(8 + 16 + 8) + 2×1 = 34×34px` | BELOW-44 | P1-05 |
| 4 | **Shell** · Settings modal close — `Layout.tsx:866` (`p-1.5`, icon `w-4 h-4`, no border) | `(6 + 16 + 6) = 28×28px` | BELOW-44 (sits exactly on the 28pt HIG floor) | P1-05 |
| 5 | **Reader** · Token buttons — `src/pages/ReaderPage.tsx:1931` (`px-1 py-0.5`; font 20/22/26px from `:115-119`) | width `font + 2×4 = 28/30/34px`; height `13 (min-h pinyin) + 4 (mb-1) + 25/27.5/32.5 (×1.25 leading-tight) + 4 = 46/48.5/53.5px` | BELOW-44 (width only; inline text) | P3-02 |
| 6 | **HanziLab** · Rail previous / next arrows — `src/pages/HanziLabPage.tsx:1614`, `:1622` (`min-h-[32px] min-w-[32px]`) | `32×32px` | BELOW-44 | P1-05 |
| 7 | **Diagnostic** · Mode tabs (Flash / Grid / Placement) — `src/pages/DiagnosticPage.tsx:658`, `:671`, `:684` (`px-3 py-1.5 text-xs`) | height `16 + 2×6 = 28px` | BELOW-44 (on the 28pt floor) | P1-05 |
| 8 | **Diagnostic** · Filter chips — `DiagnosticPage.tsx:717` (`px-3 py-1.5 text-xs border`) | height `16 + 12 + 2 = 30px` | BELOW-44 | P1-05 |
| 9 | **Diagnostic** · Grid search input — `DiagnosticPage.tsx:1188-1195` (`px-3.5 py-2 border`, 16px forced font) | height `24 + 16 + 2 = 42px` | BELOW-44 | P1-04 / P1-05 |
| 10 | **Diagnostic** · Placement book checkbox row — `DiagnosticPage.tsx:798-806` (`flex items-center`, no `py`/`min-h`; checkbox `w-4 h-4`) | height `max(16px checkbox, 20px text-sm line) ≈ 20px` | BELOW-24 | P1-05 |
| 11 | **Diagnostic** · “Undo” in undo banner — `DiagnosticPage.tsx:745` (`min-h-9`) | height `36px` | BELOW-44 | P1-05 |
| 12 | **Diagnostic** · Undo banner dismiss — `DiagnosticPage.tsx:754-757` (`p-1.5`, 14px icon) | `(6 + 14 + 6) = 26×26px` | BELOW-28 | P1-05 |
| 13 | **Diagnostic** · Bulk-mark buttons — `DiagnosticPage.tsx:1253`, `:1268` (`min-h-9`) | height `36px` | BELOW-44 | P1-05 |
| 14 | **Diagnostic** · Brush-mode buttons — `DiagnosticPage.tsx:1290` (`min-h-9`) | height `36px` | BELOW-44 | P1-05 |
| 15 | **Diagnostic** · Tile char + pinyin audio button — `DiagnosticPage.tsx:1355-1367` (no padding; `text-2xl` 24/32 Hanzi + `text-[0.6875rem]` 11/16.5 pinyin) | height `32 + 16.5 = 48.5px` ✓; width `max(24px Hanzi, mono pinyin ≈ 6.6px × 2–6 chars) ≈ 24–40px` | BELOW-44 (width only) | P1-05 |
| 16 | **Diagnostic** · Tile volume button — `DiagnosticPage.tsx:1368-1377` (`p-1`, icon `w-3 h-3` = 12px) | `(4 + 12 + 4) = 20×20px` | BELOW-24 | P1-05 |
| 17 | **Diagnostic** · Tile “Known” / “Review” mark buttons — `DiagnosticPage.tsx:1388-1409` (`py-1 text-[0.6875rem] font-semibold`, no border) | height `16.5 + 2×4 = 24.5px` | BELOW-28 | P1-05 |
| 18 | **Review** · Produce-pinyin input — `src/pages/ReviewPage.tsx:733` (`px-3 py-2 border`, 16px forced font) | height `24 + 16 + 2 = 42px` | BELOW-44 | P1-04 (input row) |
| 19 | **Quiz** · Exam exit button — `src/pages/QuizPage.tsx:2088` (`w-10 h-10`) | `40×40px` | BELOW-44 | P1-05 |
| 20 | **Quiz** · “Yes, submit” confirm — `QuizPage.tsx:2138` (`px-2.5 py-1 text-[0.6875rem]`, no border) | height `16.5 + 2×4 = 24.5px` | BELOW-28 | P1-05 |
| 21 | **Quiz** · “Keep working” confirm — `QuizPage.tsx:2145` (same + `border`) | height `24.5 + 2 = 26.5px` | BELOW-28 | P1-05 |
| 22 | **Quiz** · Header “Submit Exam” — `QuizPage.tsx:2156` (`px-3.5 py-2 min-h-10`) | height `max(40, 16+16=32) = 40px` | BELOW-44 | P1-05 |
| 23 | **Workshop** · Grammar layout **Focus** / **All** — `src/pages/WorkshopPage.tsx:830`, `:842` (`min-h-[38px]`) | height `38px` | BELOW-44 | P1-05 |
| 24 | **Workshop** · Grammar pattern step dots — `WorkshopPage.tsx:861` (`min-w-7 min-h-9`) | `28×36px` | BELOW-44 | P1-05 |
| 25 | **Workshop** · Cancel edit — `WorkshopPage.tsx:1030` (`min-h-[36px]`) | height `36px` | BELOW-44 | P1-05 |
| 26 | **Workshop** · Undo toast “Undo” — `WorkshopPage.tsx:1245` (`min-h-[36px]`) | height `36px` | BELOW-44 | P1-05 |
| 27 | **Workshop** · Saved-zaoju action buttons ×5 (`:1356`, `:1365`, `:1374`, `:1388`, `:1401`) | `min-h-[36px]` → height `36px` | BELOW-44 | P1-05 |
| 28 | **Workshop** · Numbered-list volume — `WorkshopPage.tsx:1521` (`p-1`, icon `w-3.5 h-3.5` = 14px; `aria-label` `:1522`) | `(4 + 14 + 4) = 22×22px` | BELOW-24 | P1-05 |
| 29 | **Workshop** · Dictionary “Show Answer” text button — `WorkshopPage.tsx:1554` (`text-[0.6875rem] underline`, no padding) | height `≈16.5px` (line only) | BELOW-24 | P1-05 |
| 30 | **Workshop** · Pronunciation prompt audio — `WorkshopPage.tsx:1586-1597` (`p-1`, 14px icon, **no `aria-label`**) | `22×22px` | BELOW-24 | P1-05 · P1-04 |
| 31 | **Workshop** · Pronunciation option buttons — `WorkshopPage.tsx:1608` (`px-2.5 py-1.5 text-xs border`) | height `16 + 12 + 2 = 30px` | BELOW-44 | P1-05 |
| 32 | **Workshop** · Collocation `<select>` — `WorkshopPage.tsx:1736` (`px-2 py-1.5 border`, 16px forced font) | height `24 + 12 + 2 = 38px` | BELOW-44 | P1-05 |
| 33 | **Workshop** · Typo correction input — `WorkshopPage.tsx:1794` (`w-12 px-2 py-1 text-base border`, 16px forced font) | height `24 + 8 + 2 = 34px` × width `48px` | BELOW-44 | P1-04 · P1-05 |
| 34 | **Workshop** · “Hint & Answer” text button — `WorkshopPage.tsx:1803` (`text-[0.6875rem] underline`, no padding) | height `≈16.5px` | BELOW-24 | P1-05 |
| 35 | **Workshop** · Chunk-order tokens — `WorkshopPage.tsx:2040` (`px-3 py-1.5 text-xs border`) | height `16 + 12 + 2 = 30px` | BELOW-44 | P1-05 |
| 36 | **Workshop** · Solved/expected sentence audio — `WorkshopPage.tsx:2063-2074` (`p-1.5`, 14px icon, **no `aria-label`**) | `(6 + 14 + 6) = 26×26px` | BELOW-28 | P1-05 · P1-04 |
| 37 | **Workshop** · Correction input — `WorkshopPage.tsx:2121` (`px-3 py-1.5 text-sm border`) | height `20 + 12 + 2 = 34px` | BELOW-44 | P1-04 · P1-05 |
| 38 | **Workshop** · “Compare Model” / “Hide Model” — `WorkshopPage.tsx:2128` (`px-3 py-1.5 text-xs border`) | height `16 + 12 + 2 = 30px` | BELOW-44 | P1-05 |
| 39 | **Workshop** · Model correction audio — `WorkshopPage.tsx:2148-2158` (**no `className` on button**, 14px icon, **no `aria-label`**) | `14×14px` (icon box only) | BELOW-24 | P1-05 · P1-04 |
| 40 | **Workshop** · Rewrite input — `WorkshopPage.tsx:2204` (`px-3 py-1.5 text-sm border`) | height `20 + 12 + 2 = 34px` | BELOW-44 | P1-04 · P1-05 |
| 41 | **Workshop** · “Show Model” / “Hide Model” — `WorkshopPage.tsx:2211` (`px-3 py-1.5 text-xs border`) | height `16 + 12 + 2 = 30px` | BELOW-44 | P1-05 |
| 42 | **Workshop** · Rewrite rubric checkbox rows — `WorkshopPage.tsx:2234-2246` (`flex items-center gap-2`, no `py`/`min-h`) | height `max(16px checkbox, ≈16px text-xs line) ≈ 16–20px` | BELOW-24 | P1-05 |
| 43 | **Workshop** · “Confirm my rewrite” — `WorkshopPage.tsx:2255` (`px-3 py-1.5`, text size inherited from `text-xs` card, no border) | height `16 + 12 = 28px` | BELOW-44 (on the 28pt floor) | P1-05 |
| 44 | **Workshop** · Model rewrite audio — `WorkshopPage.tsx:2265-2275` (**no `className`**, 14px icon, **no `aria-label`**) | `14×14px` | BELOW-24 | P1-05 · P1-04 |
| 45 | **Workshop** · Dialogue cloze `<select>` — `WorkshopPage.tsx:2433` (`mx-1 px-2 py-0.5 text-xs border`) | height `16 + 4 + 2 = 22px` | BELOW-24 (inline in dialogue) | P1-05 |
| 46 | **Workshop** · Blank `<select>` in MW exercises — `WorkshopPage.tsx:1867` (`mx-1.5 px-2 py-1 border`, 16px font, no `text-*` class) | height `24 + 8 + 2 = 32px` | BELOW-44 | P1-05 |
| 47 | **Shared** · `StrokeQuizCanvas` jumpable character tiles — `src/components/StrokeQuizCanvas.tsx:384` (`min-w-[40px] h-10`) | `40×40px` (interactive when `mode === 'guided'` or completed, `:383`) | BELOW-44 | P1-05 |
| 48 | **Shared** · PWA update banner “Update” — `src/components/PwaUpdateBanner.tsx:25` (`px-3 py-1.5`, `text-xs` container) | height `16 + 12 = 28px` | BELOW-44 | P1-05 (also P2-02) |
| 49 | **Shared** · PWA update banner dismiss — `PwaUpdateBanner.tsx:33` (`p-1.5`, 14px icon) | `(6 + 14 + 6) = 26×26px` | BELOW-28 | P1-05 (also P2-02) |
| 50 | **Dashboard** · Unit tabs at `sm+` — `src/pages/Dashboard.tsx:336` (`min-h-[44px] sm:min-h-[36px]`) | 44px at `<640` ✓; **36px** at `≥640` (iPad, landscape, Split View) | BELOW-44 at `sm+` | P1-05 |
| 51 | **Dashboard** · Queued-words `<summary>` — `Dashboard.tsx:447` (`text-xs py-1`) | height `16 + 8 = 24px` | BELOW-28 | P1-05 |
| 52 | **Dashboard** · Four Strands clickable rows — `Dashboard.tsx:519-548` (`text-xs` + `space-y-1.5` + `h-[3px]` bar) | height `16 + 6 + 3 = 25px` | BELOW-28 | P1-05 |
| 53 | **Shell** · Settings `Delete all saved shadowing recordings` button — `Layout.tsx:1137-1143` (`text-xs underline`, no padding) | height `16px` | BELOW-24 | P1-05 |
| 54 | **Shell** · Settings `Advanced: Manual WebDAV File Sync` `<summary>` — `Layout.tsx:1317` (`text-xs`, no padding) | height `16px` | BELOW-24 | P1-05 |
| 55 | **Shell** · Settings Sync / Auth / Backup / WebDAV action buttons ×8 — `Layout.tsx:1196`, `:1204`, `:1235`, `:1244`, `:1284`, `:1292`, `:1384`, `:1392` (`px-3 py-2 text-xs`) | height `32–34px` (with/without border) | BELOW-44 | P1-05 |
| 56 | **Reader** · `Poetry Mode` toggle button — `ReaderPage.tsx:1372` (`min-h-[36px]`) | height `36px` | BELOW-44 | P1-05 |
| 57 | **Reader** · `Lesson Quiz` link button — `ReaderPage.tsx:1381` (`min-h-[36px]`) | height `36px` | BELOW-44 | P1-05 |
| 58 | **Review** · Empty-state `Enroll Unit` buttons — `ReviewPage.tsx:422` (`px-3 py-1.5 text-xs`) | height `16 + 12 = 28px` | BELOW-44 | P1-05 |
| 59 | **Review** · Empty-state `Enroll Lesson` buttons — `ReviewPage.tsx:435` (`px-3 py-1.5 text-xs`) | height `16 + 12 = 28px` | BELOW-44 | P1-05 |

**Inventory totals:** **59** sub-44pt controls/missing-size rows; **39** BELOW-44 (28–43.9px), **8** BELOW-28 (24–27.9px: rows 12, 17, 20, 21, 36, 49, 51, 52) and **12** BELOW-24 (<24px: rows 10, 16, 28, 29, 30, 34, 39, 42, 44, 45, 53, 54). All 59 miss the HIG 44×44pt default; 20 miss the HIG 28×28pt minimum; 12 are below the 24px WCAG 2.5.8 floor before any spacing exception. Rows 5, 15 and 45 include inline prose controls where WCAG's inline exception may apply. Separately, the 4 icon-only audio buttons at rows 30, 36, 39 and 44 have no accessible name (P1-04).

**Controls confirmed ≥44×44px (positive baseline; do not regress during Phase 2):**

| Area | Controls at ≥44px (source) |
| --- | --- |
| Shell | Mobile bottom-nav links + More `min-h-[49px]` (`Layout.tsx:517`, `:531`; widths `428/5 = 85.6px`); More sheet rows `min-h-[48px]` (`:590` onward, 8 rows verified at `:590`, `:624`, `:662`, `:693`, `:721`, `:750`, `:778`, `:800`); More close `min-w-[44px] min-h-[44px]` (`:573`) |
| Reader | Register tabs / layout toggle / script toggle / English toggle / Aa button `min-h-[44px]` (`:1051`, `:1074`, `:1124`, `:1138`, `:1155`); font options `min-h-[44px]` (`:1188`); pill play `w-11 h-11` (`:2694`), A-B Loop and Shadow `min-h-[44px]` |
| HanziLab | Lesson/mode/drill tabs `min-h-[44px]` (`:569` mobile `min-w-[54px]`, `:779`, `:810`, `:826`, `:842`, `:871`, `:952`); rail tiles `w-full min-h-[44px]` (`:569`); pinyin input + Verify `min-h-[44px]` (`:1931`, `:1935`) |
| Diagnostic | Lesson filter `<select>` `min-h-11` (`:1203`) |
| Review | Track tabs `min-h-[44px]` (`:514`, `:526`, `:538`); Visuals / Focus 44px (`:548-568`); Audio Prompt `min-h-[44px]` (`:705`, `:781`); Show Answer `min-h-[44px]` (`:858`); four rating buttons `min-h-[44px]` (`:975`) |
| Quiz | Non-exam close `w-11 h-11` (`:2183-2190`); missed-word checkbox label `min-h-[44px]` (`:1997-2006`); focus controls `min-h-11` (`:2199-2215`); Previous / Submit / Cancel / Next bottom-bar buttons `min-h-11` (`:3113`, `:3126`, `:3136`, `:3153`, `:3179`, `:3188`); pinyin and fill-blank inputs `px-4 py-3.5 text-2xl` ≈ `32 + 28 + 2 = 62px` (`:2864`, `:2938`) |
| Workshop | Sub-tabs `min-h-[44px]` (`:781`); grammar pinyin toggle `w-11 h-11` (`:885`); Show all `min-h-11` (`:1412-1421`); primary action buttons `min-h-[44px]` (`:904`, `:919`, `:1163`, `:1174`, `:1185`) |
| Dashboard | Start Review `min-h-11` (`:489`); unit tabs 44px below `sm` (`:336`) |
| Shared | `SpeakingWorkshop` play/pause `w-11 h-11` (`:205`) and self-eval labels `min-h-[44px]` (`:564-580`); `PoetryRecitationView` poem tabs `min-h-[44px]` (`:238-244`); `StrokeQuizCanvas` hint controls `min-h-44 min-w-44` (`:520`) |

### 6.2 Form control & input-ergonomics inventory (34 controls in `src/`)

**Repo-wide verification:** scanning every `*.tsx` under `src/` finds **34** form controls: **19** `<input>` text-entry (including 2 `type="number"` and 1 `type="search"`), **2** `<textarea>`, **6** `<select>`, **5** `type="checkbox"`, **1** `type="range"`, **1** `type="file"`. The same scan finds **zero** `inputMode` and **zero** `enterKeyHint` attributes anywhere in `src/`. Three text fields have **no programmatic label at all** (placeholder only): `WorkshopPage.tsx:1528`, `:2114`, `:2196`.

| # | Field (`file:line`) | Programmatic name | `type` / semantic attributes present | Missing attributes | Height (computed) | Issue → finding |
| :---: | --- | --- | --- | --- | --- | --- |
| 1 | `Layout.tsx:913` Settings number field 1 | `<label className="space-y-1">` wrapper `:911-921` | `number`; no hints | `inputMode="numeric"`, `enterKeyHint="done"` | `24 + 16 + 2 = 42px` (`px-3 py-2`, 16px font) | No numeric hint → full keyboard; below 44px default → P1-04 / P1-05 |
| 2 | `Layout.tsx:924` Settings number field 2 | `<label>` wrapper `:922` | `number`; no hints | same as #1 | `24 + 16 + 2 = 42px` | same as #1 |
| 3 | `Layout.tsx:942` Settings range slider | `<label>` wrapper `:938-953` | `range` | n/a (`inputMode`/`enterKeyHint` not applicable) | native track, row ≥44px | PASS |
| 4 | `Layout.tsx:956` Settings `<select>` | `<label>` wrapper `:954` | `<select>` | n/a for keyboard type | `24 + 16 + 2 = 42px` (`px-3 py-2`, 16px font) | Native picker; height below 44 default → P1-05 (minor) |
| 5 | `Layout.tsx:1020` Settings `<select>` (stroke default) | `aria-label="Default stroke practice in review"` `:1028` | `<select>` | n/a | `min-h-[44px]` | PASS |
| 6 | `Layout.tsx:1049` AI endpoint | `<label htmlFor="settings-ai-endpoint">` `:1043-1048` | `url`; placeholder `https://api.openai.com/v1` | `inputMode="url"`, `enterKeyHint="done"`, `autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}` | `24 + 16 + 2 = 42px` | No URL keyboard/return hint; below 44px → P1-04/P1-05 |
| 7 | `Layout.tsx:1066` AI API key | `<label htmlFor="settings-ai-api-key">` `:1060-1065` | `password`; placeholder `sk-…` | `autoComplete="off"`, `enterKeyHint="done"`, `autoCapitalize="none"`, `spellCheck={false}` | `24 + 16 + 2 = 42px` | Key field may trigger password-manager/AutoFill heuristics; no Done key → P1-04 |
| 8 | `Layout.tsx:1082` AI model name | `<label htmlFor="settings-ai-model">` `:1076-1081` | `text`; placeholder `gpt-4o-mini` | `autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}`, `enterKeyHint="done"` | `24 + 16 + 2 = 42px` | Model ID may be autocapitalised on iOS → P1-04 |
| 9 | `Layout.tsx:1222` Magic-link email | `<label htmlFor="settings-magic-link-email" className="sr-only">` `:1219-1221` | `email`; `autoComplete="email"`; placeholder `you@example.com` | `inputMode="email"` (type=email already selects email keyboard), `enterKeyHint="send"/"go"`, `autoCapitalize="none"`, `spellCheck={false}` | `24 + 16 + 2 = 42px` | No return-key hint; below 44px → P1-04 |
| 10 | `Layout.tsx:1256` Settings checkbox | `<label className="flex items-center gap-2 text-xs">` `:1255-1262` | `checkbox` | n/a | `16px` box inside label with unspecified py → ≈16–20px row | P1-05 |
| 11 | `Layout.tsx:1270` Backup passphrase | `<label htmlFor="settings-backup-passphrase">` `:1264-1269` | `password`; `autoComplete="new-password"`; placeholder | `enterKeyHint="done"`, `autoCapitalize="none"`, `spellCheck={false}` | `24 + 16 + 2 = 42px` | No Done hint → P1-04 |
| 12 | `Layout.tsx:1297` Restore file picker | Paired with button `:1290` (file input is visually hidden) | `file` | n/a | n/a | PASS (native picker) |
| 13 | `Layout.tsx:1334` WebDAV URL | `<label htmlFor="settings-webdav-url">` `:1328-1333` | `url`; placeholder `https://cloud.example.com/.../zhongwen5-backup.json` (long URL) | `inputMode="url"`, `enterKeyHint="done"`, `autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}` | `24 + 16 + 2 = 42px` | URL autocapitalise/spellcheck; no Done hint → P1-04 |
| 14 | `Layout.tsx:1351` WebDAV username | `<label htmlFor="settings-webdav-username">` `:1345-1350` | `text`; `autoComplete="username"`; placeholder `username` | `autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}`, `enterKeyHint="next"` | `24 + 16 + 2 = 42px` | Username may be capitalised/autocorrected → P1-04 |
| 15 | `Layout.tsx:1368` WebDAV password | `<label htmlFor="settings-webdav-password">` `:1362-1367` | `password`; `autoComplete="current-password"`; placeholder `password` | `enterKeyHint="done"` | `24 + 16 + 2 = 42px` | No Done hint → P1-04 |
| 16 | `SpeakingWorkshop.tsx:568` Self-evaluation checkbox | Wrapped in `<label className="… min-h-[44px]">` `:564-580` | `checkbox` | n/a | `min-h-[44px]` row | PASS |
| 17 | `DiagnosticPage.tsx:799` Placement book checkbox | `<label className="flex items-center gap-2.5 min-w-[190px] cursor-pointer">` `:798-806` | `checkbox`; `w-4 h-4` | — (label lacks padding) | `≈20px` row | P1-05 |
| 18 | `DiagnosticPage.tsx:1188` Grid search | `<label htmlFor="diagnostic-search" className="sr-only">` `:1185-1187` | `search`; placeholder `Search Hanzi, Pinyin, or English gloss...` | `inputMode="search"`, `enterKeyHint="search"`, `autoCorrect="off"`, `autoCapitalize="off"`, `spellCheck={false}` | `24 + 16 + 2 = 42px` | Return key is generic Return, not “search” → P1-04 |
| 19 | `DiagnosticPage.tsx:1198` Lesson prereq filter | `aria-label="Book 5 Lesson Prereq Filter"` `:1200` + wrapped label `:1196` | `<select>`; `min-h-11` | n/a | `min-h-11 = 44px` | PASS |
| 20 | `HanziLabPage.tsx:1920` Tone-number pinyin | `<label htmlFor="hanzi-pinyin-input">` `:1912-1914` | `text`; `autoCapitalize="none"`, `autoCorrect="off"`; placeholder `Type pinyin + tone 1-5 (e.g. chao1)` | `inputMode="text"`, `enterKeyHint="done"`, `spellCheck={false}`, `autoComplete="off"` | `min-h-[44px]` | Form submits with Verify; Return key shows generic Return → P1-04 |
| 21 | `QuizPage.tsx:1998` Missed-word checkbox | Wrapped in `<label className="… min-h-[44px]">` `:1997-2006` | `checkbox` | n/a | `min-h-[44px]` row | PASS |
| 22 | `QuizPage.tsx:2841` Pinyin answer input | `<label htmlFor=…>` above (`:2833-2838`) | `text`; `lang="zh-CN"`, `autoComplete="off"`, `autoCapitalize="off"`, `spellCheck={false}`; Enter handler `:2851-2862` (exam → next; checked → advance; else check) | `inputMode="text"`, `enterKeyHint="next"` (exam) / `"go"` or `"done"` (check) matching the Enter handler | `32 + 28 + 2 = 62px` | Return key does not match the primary Enter action; every question costs an on-screen tap unless the user guesses Return → P1-04 |
| 23 | `QuizPage.tsx:2938` Fill-blank answer input | `<label htmlFor=…>` above | `text`; `lang="zh-CN"`, `autoComplete="off"`, `autoCapitalize="off"`, `spellCheck={false}`; same Enter handler | same as #22 | `≈62px` (`px-4 py-3.5 text-2xl`) | same as #22 → P1-04 |
| 24 | `QuizPage.tsx:2988` Zaoju textarea | `<label htmlFor={`quiz-zaoju-${question.id}`}>` `:2982-2987` | `textarea`; `lang="zh-CN"`; `rows={3}`; placeholder | `enterKeyHint="done"`, `autoCorrect="off"`, `spellCheck={false}`, `autoCapitalize="off"` | `rows=3`, `text-xl` + `py-3` → well over 44px | Spellcheck/autocorrect can corrupt Chinese composition; no Done hint → P1-04 |
| 25 | `ReviewPage.tsx:725` Produce-pinyin input | `<label htmlFor="review-produce-pinyin">` `:721` | `text`; `autoCapitalize="none"`, `autoCorrect="off"`; placeholder `e.g. chao1shi4` | `inputMode="text"`, `enterKeyHint="done"`, `spellCheck={false}`, `autoComplete="off"` | `24 + 16 + 2 = 42px` | No Done key; typing pinyin then tapping Check costs a dismissal or an extra tap → P1-04 |
| 26 | `WorkshopPage.tsx:1043` Zaoju textarea | `<label htmlFor="workshop-zaoju-input">` `:1037-1042` | `textarea`; `rows={3}`; placeholder `Write a Chinese sentence using …` | `lang="zh-CN"`, `autoCorrect="off"`, `autoCapitalize="off"`, `spellCheck={false}`, `enterKeyHint="done"` | `rows=3`, `text-lg py-2` → well over 44px | No `lang`/autocorrect guard for Chinese; no Done hint → P1-04 |
| 27 | `WorkshopPage.tsx:1528` Dictionary recall input | **None** — placeholder only | `text` | **label/`id`/`aria-label`**; `inputMode="text"`, `enterKeyHint="done"`, `autoCorrect="off"`, `autoCapitalize="off"`, `spellCheck={false}` | `20 + 12 + 2 = 34px` | Unlabelled after typing; no accessible name; below 44px → P1-04 / P1-05 |
| 28 | `WorkshopPage.tsx:1730` Collocation `<select>` | `aria-label={`Match for ${item.left}`}` `:1731` | `<select>` | n/a | `24 + 12 + 2 = 38px` (`px-2 py-1.5`, 16px font) | Below 44px → P1-05 |
| 29 | `WorkshopPage.tsx:1784` Typo correction input | Wrapped in `<label>` `:1782-1796` | `text`; placeholder `改`; `w-12 px-2 py-1 text-base` | `lang="zh-CN"`, `autoCorrect="off"`, `autoCapitalize="off"`, `spellCheck={false}`, `enterKeyHint="next"/"done"` | `24 + 8 + 2 = 34px` × 48px | Chinese character entry without `lang` guard; narrow field; below 44px → P1-04 / P1-05 |
| 30 | `WorkshopPage.tsx:1861` Blank `<select>` | `aria-label={`Blank ${item.id}`}` `:1862` | `<select>` | n/a | `24 + 8 + 2 = 32px` (`mx-1.5 px-2 py-1`, no `text-*` class) | Below 44px → P1-05 |
| 31 | `WorkshopPage.tsx:2114` Sentence-correction input | **None** — placeholder only (`Type the corrected sentence...`) | `text` | **label/`id`/`aria-label`**; `lang="zh-CN"`, `autoCorrect="off"`, `autoCapitalize="off"`, `spellCheck={false}`, `enterKeyHint="done"` | `20 + 12 + 2 = 34px` | Unlabelled; iOS will capitalise/autocorrect Chinese sentence answers; below 44px → P1-04 / P1-05 |
| 32 | `WorkshopPage.tsx:2196` Rewrite/transformation input | **None** — placeholder only (`Write your transformation...`) | `text` | same as #31 | `20 + 12 + 2 = 34px` | same as #31 → P1-04 / P1-05 |
| 33 | `WorkshopPage.tsx:2235` Rewrite rubric checkbox | Wrapped in `<label className="flex items-center gap-2">` `:2234-2246` | `checkbox` | — (label lacks padding/min-h) | `≈16–20px` row | Below 24px → P1-05 |
| 34 | `WorkshopPage.tsx:2426` Dialogue cloze `<select>` | `aria-label={`Dialogue blank ${b.id}`}` `:2428` | `<select>`; `text-xs` | n/a | `16 + 4 + 2 = 22px` (`mx-1 px-2 py-0.5`) | Smallest interactive element on Workshop; below 24px → P1-05 (inline in dialogue; exception possible) |

**What the form inventory establishes:**

1. **Labels are mostly solid, but three Workshop text fields lose their name once typed.** 31 of 34 controls have a programmatic name (wrapped `<label>`, `htmlFor`, or `aria-label`); the three exceptions are the dictionary, correction and rewrite inputs (`WorkshopPage.tsx:1528`, `:2114`, `:2196`). Placeholders vanish on first keystroke and are not reliable accessible names (WCAG **3.3.2**, **4.1.2**; `references/hig/text-fields.md › Best practices (line 16)` explicitly notes placeholders disappear and recommends a separate label).
2. **No control asks iOS for the right keyboard or return key.** Zero `inputMode` and zero `enterKeyHint` in `src/`. The clearest costs: number fields (#1–2), URL fields (#6, #13), search (#18) and the four answer/verification inputs where Return already has a handler in code (#20, #22, #23, #25) but the key still reads “return”. HIG: choose the keyboard that matches the content (`references/hig/virtual-keyboards.md › Best practices (line 18)`) and customise the Return key when it clarifies the flow (`(line 22)`); `references/hig/text-fields.md › Best practices (line 34)`.
3. **Autocorrect/spellcheck protection is inconsistent.** Quiz inputs set `lang="zh-CN"`, `autoComplete="off"`, `autoCapitalize="off"`, `spellCheck={false}`; Review and HanziLab set only `autoCapitalize="none"` + `autoCorrect="off"`; Workshop text fields and Settings URL/username/model fields set none. iOS will apply autocapitalisation/autocorrection and spellcheck underlines to Chinese and identifier fields where those attributes are absent (WCAG **1.3.1**, **3.3.2**).
4. **Heights:** of the 21 text-entry controls (19 inputs + 2 textareas), only HanziLab's pinyin input (`min-h-[44px]`), Quiz's two answer inputs (≈62px) and the two multi-row textareas meet the 44px default; the remaining 16 are ≈34–42px tall. All 6 selects are native iOS pickers (acceptable interaction), but four render below 44px.
5. **iOS zoom and tap delay are already handled globally** — `index.css:192-196` forces 16px input font (prevents Safari focus zoom) and `:199-205` applies `touch-action: manipulation` to `a, button, input, select, textarea` (removes double-tap zoom/300ms delay). Do not remove these while fixing heights.
6. **Nothing sets `autoFocus` on page load** for these pages, so the keyboard does not ambush navigation; keep it that way when adding `enterKeyHint` (see §9).

---

## 7. What Works Well (Preserve These During Remediation)

The failures above are concentrated in the **shell geometry, keyboard layer and secondary controls**. The study UI's core interaction patterns are above average for a mobile web app and should be preserved while fixing P0–P3.

| Area | Verified strength (source) | Why it matters on iPhone / iPad |
| --- | --- | --- |
| **Primary study controls already meet 44pt** | Reader register tabs, toggles and Aa button `min-h-[44px]` (`ReaderPage.tsx:1051`, `:1074`, `:1124`, `:1138`, `:1155`); Review track tabs, Visuals/Focus, Audio Prompt, Show Answer and four rating buttons `min-h-[44px]` (`ReviewPage.tsx:514`, `:526`, `:538`, `:548-568`, `:705`, `:781`, `:858`, `:975`); HanziLab lesson/mode/drill tabs and rail tiles `min-h-[44px]` (`HanziLabPage.tsx:569`, `:779`, `:810`, `:826`, `:842`, `:871`, `:952`); Quiz bottom action bar and non-exam close `min-h-11` / `w-11 h-11` (`QuizPage.tsx:2183-2190`, `:3113`, `:3136`, `:3153`); Workshop sub-tabs and grammar pinyin toggle (`WorkshopPage.tsx:781`, `:885`); More-sheet rows `min-h-[48px]` (`Layout.tsx:590` onward) and bottom-nav links `min-h-[49px]` (`Layout.tsx:517`, `:531`) | The highest-frequency actions in Review, Reader, HanziLab, Quiz and navigation already clear the HIG 44×44 default and WCAG 2.5.5 AAA. Phase 2 should raise the remaining controls to this existing standard, not redesign the standards-compliant ones |
| **Touch-first global CSS** | Inputs forced to 16px (`index.css:192-196`) prevents iOS focus zoom; `touch-action: manipulation` on `a, button, input, select, textarea` (`:199-205`) removes double-tap zoom and the 300ms click delay without disabling pinch-zoom | Removes two classic iOS web-app irritations at the root; the remaining viewport work (P0/P1) is layout, not baseline input behaviour |
| **Visible keyboard focus ring** | `:where(button, a, input, select, textarea, [tabindex]):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 0.5rem; }` (`index.css:271-275`) | Magic Keyboard / trackpad and Full Keyboard Access users on iPad get a consistent ring on every interactive element; keep this when refactoring buttons/links |
| **Motion and material preferences honoured** | `prefers-reduced-motion: reduce` (`index.css:382-406`, including `.quiz-fade-in`, `.seal-stamp-animate`, `.reader-page-enter`, `.book-volume-card` and button transforms), `prefers-reduced-transparency: reduce` strips `backdrop-blur` (`:359-369`), `prefers-contrast: more` strengthens borders and muted ink (`:371-380`) | Matches iOS accessibility settings without extra JS; Safari on iOS honours these media queries, keeping glass header/pill/sheets legible for users who reduce transparency or increase contrast |
| **Safe-area primitives and standalone meta already exist** | `.pb-safe` / `.pt-safe` (`index.css:254-261`); bottom nav uses `.pb-safe` (`Layout.tsx:502`); More sheet uses bottom inset padding (`Layout.tsx:561`); `<meta name="viewport" … viewport-fit=cover …>` plus `apple-mobile-web-app-capable` and `apple-mobile-web-app-status-bar-style` (`index.html:5-12`) | The P0 safe-area defects are missing applications of existing primitives, not a missing foundation — `--safe-top` / `--safe-bottom` custom properties can be layered on top without new dependencies |
| **Dynamic theme colour and design tokens** | CSS variables for paper/ink surfaces and tone colours (`src/index.css`); `App.tsx:239-258` toggles the `dark` class and writes the computed `--bg` into `#app-theme-color` on theme or system change; dynamic `theme-color` meta at `index.html:10` | Status-bar/browser chrome tracks the app's actual surface in both themes; keep this hook when adding `apple-touch-icon` / manifest colours (P2-01) |
| **GPU-friendly progress feedback** | Review daily progress and Quiz progress use `transform: scaleX(...)` on `origin-left` bars with `role="progressbar"` and `aria-valuemin/max/now` (`ReviewPage.tsx:476-488`, `QuizPage.tsx:2164-2177`) | Animations stay on the compositor (no layout thrash on iPhone), and VoiceOver reads progress as a real progressbar |
| **Answer fields avoid iOS zoom and offer a hardware Enter path** | Quiz pinyin/fill-blank inputs disable autocomplete/autocapitalise/spellcheck and include an Enter-key handler (`QuizPage.tsx:2841-2862`, `:2938-2958`); pinyin inputs opt out of autocapitalisation (`ReviewPage.tsx:731-732`, `HanziLabPage.tsx:1929-1930`); Review exposes hardware-keyboard shortcuts Space, `1–4`, `R`, `P`, `W` with an input-focus guard (`ReviewPage.tsx:296-325`) | With Magic Keyboard on iPad, a learner can reveal, grade and replay without touching the screen; the remaining gap is only the on-screen Return-key label (`enterKeyHint`, P1-04) |
| **Programmatic names on 31 of 34 form controls** | All Settings fields (`Layout.tsx:911-1375`), HanziLab pinyin (`HanziLabPage.tsx:1912`), Diagnostic search (`DiagnosticPage.tsx:1185`) and lesson filter (`:1196-1200`), Quiz fields (`QuizPage.tsx:1997`, `:2833-2845`, `:2982-2990`), Review pinyin (`ReviewPage.tsx:721`), Workshop zaoju (`WorkshopPage.tsx:1037-1045`) and all three Workshop selects (`:1731`, `:1862`, `:2428`) are named | VoiceOver and Full Keyboard Access can reach and announce them; only three Workshop inputs need labels (P1-04) |
| **ARIA on icon-only controls and dialogs (partial but good)** | Sidebar/header theme and settings `aria-label` (`Layout.tsx:432`, `:463`, `:471`); More close `:574`; Reader pill play/pause `:2693`; word-details popover `role="dialog" aria-label="Word details"` (`ReaderPage.tsx:2792-2794`); Diagnostic tile volume `aria-label={`Speak ${item.char}`}` (`DiagnosticPage.tsx:1374`); Quiz exam exit `aria-label="Exit exam"` (`QuizPage.tsx:2087`); both sheets/modals use `role="dialog" aria-modal="true"` with `aria-labelledby` (`Layout.tsx:557-561`, `:845-849`) | Screen-reader users get meaningful names on most icon buttons; extend the same pattern to the four unlabeled Workshop audio buttons and add focus containment (P1-04, P1-06) |
| **Offline resilience intended and cached** | `VitePWA({ registerType: 'prompt', … })` (`vite.config.ts:10-12`) with `CacheFirst` runtime caches for illustrations (60 entries), Hanzi stroke data (1,800 entries), local audio and CDN audio (600 entries each) (`vite.config.ts:18-66`) plus precache of app shell (`:14-16`); update banner exposes `role="status" aria-live="polite"` (`PwaUpdateBanner.tsx:13-16`) | A daily-driver study app works on a train without network; fix the banner's position/size (P2-02) and icon metadata (P2-01) without discarding the caching strategy |
| **Reader tokens are semantic buttons** | Token is a real `<button type="button">` with `aria-current` when spoken, `title` for sandhi, and press/hover styling (`ReaderPage.tsx:1916-1946`); word details includes tone-coloured Hanzi and alternate-script display (`:2796-2810`) | Tapping is the right primitive on touch; only the pinyin affordance (hover-only, P1-02) and token width (P3-02) need work |
| **Shared study components respect 44px** | `SpeakingWorkshop` play/pause `w-11 h-11` (`SpeakingWorkshop.tsx:205`) and waveform `role="img"` + `aria-label` (`:210-214`) and self-eval `min-h-[44px]` labels (`:564-580`); `PoetryRecitationView` poem tabs `min-h-[44px]` (`PoetryRecitationView.tsx:238-244`); `BookSeriesShelf` cards `min-w-[154px] … min-h-[104px]` with roving tabindex/arrow keys (`BookSeriesShelf.tsx:34-47`, `:84`) | These are the model for fixing the other components: proper roles, 44px targets, keyboard support |
| **Review copy and pacing already calm** | Focus mode unmounts global chrome (`App.tsx:401-402`, `ReviewPage.tsx:162-165`), calm header and progress bar (`ReviewPage.tsx:476-490`), suggested-rating badges and exact interval previews on grade buttons (`:964-990`) | The review loop's information design is strong; P2-03 is a vertical-density fix (padding, prompt size, sticky rating row), not a redesign |

---

## 8. Physical Hardware Verification Checklist

The audit's geometry values are derived from source classes and Tailwind v4's scale; **every P0 and every numerically claimed P1 should be confirmed on real hardware** before sign-off. Simulators are acceptable for layout screenshots but **not** for safe-area insets under standalone mode (iPhone 13 Pro Max notch/rounded corners), Apple Pencil pressure/tilt/hover, speech recognition permission prompts, audio interruption, or Home Screen icon rendering.

### 8.1 Test rig

| Item | Requirement |
| --- | --- |
| iPhone | iPhone 13 Pro Max, current iOS, **Safari** and **Add to Home Screen standalone** builds of the same deployment. Turn off Display Zoom if enabled; portrait and landscape; rotation unlocked. |
| iPad | iPad Air 13-inch (M2, 6th generation), current iPadOS, **Safari** and standalone; Magic Keyboard with Trackpad (or equivalent); Apple Pencil paired; Stage Manager enabled; Test both portrait and landscape in full screen, **1/2 Split (≈678pt)**, **2/3 Split (≈908pt)**, and **Slide Over (≈320pt)**. Actual widths vary by iPadOS version — record the measured `innerWidth` with the probe below, do not assume exactly 678/908/320. |
| Mac | Safari Web Inspector (Develop → [device] → [page]) attached to the iPhone/iPad; a second display or QuickTime recording to capture measurements; Accessibility Inspector (Xcode) or VoiceOver rotor for target/label checks. |
| Network | Both online and offline (Airplane Mode + Wi-Fi off after first load) to exercise the service worker and update banner. |
| Keyboard | Software keyboard on (hardware keyboard disconnected or “Connect Hardware Keyboard” off on iPad); also test with hardware keyboard connected to verify the soft-keyboard checks are skipped and `enterKeyHint`/Return mapping behaves. |

**Probe A — viewport, visual viewport, safe-area insets, standalone flag** (paste into Safari Web Inspector console on the device; keep the console open while rotating, splitting, and opening the keyboard):

```js
(() => {
  const vv = window.visualViewport;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;inset:0;pointer-events:none;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const report = {
    innerW: innerWidth, innerH: innerHeight, dpr: devicePixelRatio,
    visual: vv ? { w: Math.round(vv.width), h: Math.round(vv.height), top: Math.round(vv.offsetTop), left: Math.round(vv.offsetLeft) } : null,
    safe: { top: cs.paddingTop, right: cs.paddingRight, bottom: cs.paddingBottom, left: cs.paddingLeft },
    standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  };
  probe.remove();
  console.table(report);
  return report;
})();
```

**Probe B — every rendered target smaller than 44×44 CSS px** (run on each page/state; compare the output with the 51 rows in §6.1):

```js
[...document.querySelectorAll('button, a[href], input, select, textarea, summary, [role="button"]')]
  .map(el => {
    const r = el.getBoundingClientRect();
    return { tag: el.tagName, label: (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 44), w: +r.width.toFixed(1), h: +r.height.toFixed(1), visible: r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' };
  })
  .filter(x => x.visible && (x.w < 44 || x.h < 44))
  .sort((a, b) => a.w * a.h - b.w * b.h);
```

**Probe C — `inputMode`, `enterKeyHint` and autocorrect attributes actually present** (run on Review, Quiz question, Workshop tabs, HanziLab, Diagnostic grid, Settings):

```js
[...document.querySelectorAll('input, textarea, select')].map(el => ({ id: el.id || null, type: el.type, inputMode: el.inputMode, enterKeyHint: el.enterKeyHint || null, lang: el.lang || null, autocomplete: el.autocomplete || null, placeholder: el.placeholder || null }));
```

Record each result against the table in §6.2. In the DOM, `el.inputMode` and `el.enterKeyHint` return an empty string when the corresponding attribute is absent (which is the case for every control at `2e8b0fc`); after the fix, verify both the IDL property and `getAttribute('inputmode')`/`getAttribute('enterkeyhint')`.

### 8.2 Viewport, safe-area and orientation checks

**P0-01 — Landscape sidebar clipping (iPhone 13 Pro Max landscape `926×428`, Safari + standalone)**
- [ ] Open the app in landscape and run Probe A: record `innerWidth ≈ 926`, `innerHeight ≈ 428`, `safe.left ≈ 47px`, `safe.bottom ≈ 21px` (standalone; in Safari the top/bottom chrome may reduce height and change insets — record what the device reports).
- [ ] Confirm the desktop sidebar (`aside`, 256px) is displayed at 926px width; confirm the sidebar's first 47px (seal mark/icon/label start) sit under the rounded-corner/left safe band.
- [ ] Scroll inside the sidebar with one finger: verify whether **cloud status, Toggle color theme, and Settings** can be brought into view. **Fail (current):** status row and footer buttons sit below the 428px sticky viewport and nothing scrolls; Settings cannot be opened from landscape once the mobile header/More sheet are hidden (`md:hidden`).
- [ ] If the fix chooses a compact-height fallback: confirm header + bottom nav + More sheet return at `926×428` and Settings is reachable from More. If the fix keeps a scrollable sidebar: confirm all footer/status items are reachable, tap targets are ≥44px, and the sidebar adds safe-left padding so content starts at `≥ x = 47px`.
- [ ] Rotate portrait → landscape → portrait mid-scroll: no clipped or overlapping footer, no horizontal page scroll (`document.documentElement.scrollWidth <= innerWidth`).

**P0-02 — Reader toolbar / Quiz exam bar pinning (iPhone portrait standalone, iPad Split/Slide Over, iPad ≥768)**
- [ ] **iPhone portrait standalone**, open Reader. Measure the mobile header height in Web Inspector (`header.getBoundingClientRect().height`) and the toolbar's top edge after scrolling the article so the toolbar is stuck. **Expected current failure:** header ≈ `47 + 34 + 10 + 1 = 92px` (`.pt-safe` overrides `py-2.5` top padding); toolbar stuck at `y = 48px` (`top-12`) → **top 44px hidden**. Pass after fix: toolbar `y ≥ header bottom` (≈`102px` once `py-2.5` top padding is restored) and its full height (≈62px) is visible and tappable.
- [ ] **iPhone portrait Safari** (not standalone): header ≈ `45px` (with 0px top padding bug), toolbar at 48px → currently clears by 3px; confirm the fix restores symmetric top/bottom header padding (`55px`) and sets toolbar offset to match (`--mobile-header-h`).
- [ ] **iPad 1/2 Split (≈678) and Slide Over (≈320)**: mobile header is still shown; with a 24px safe top the header is ≈`69px`. Verify whether the Reader toolbar (48px) is overlapped by ≈`21px`. Pass after fix: no overlap at either width; toolbar wraps without covering the header.
- [ ] **iPad portrait, landscape, 2/3 Split (≥768)**: Reader toolbar uses `top-0`; in standalone confirm its top 24px sits under the status bar/rounded top edge. Pass after fix: toolbar top ≥ safe-area top and content scrolls underneath the status bar only as translucent backdrop.
- [ ] **Quiz exam bar**: open a quiz in exam mode twice — once without focus mode (if available from the quiz list) and once in focused exam mode. In non-focused mode on iPhone portrait standalone, scroll the question and check whether the exam bar's top `44px` sits under the `z-30` header. In focused exam mode, check that the bar does not sit at `y = 0` under the 47px (iPhone) / 24px (iPad) status-bar band. Pass: bar is fully visible and its Submit/Exit controls are tappable at all times.

**P0-03 — Immersive focus top inset and landscape horizontal insets**
- [ ] Start a Review session (focus mode) on iPhone portrait standalone. Scroll to the top of the card and measure the distance from the screen's top edge to the first visible content pixel/control. **Expected current failure:** first content row begins ≈ `16px` below the top edge while the status-bar/notch band extends to `47px` → ≈31px of content under the unsafe band. Pass: content begins at `≥47px` (safe top + gutter).
- [ ] Repeat on iPad in portrait, landscape, 1/2 Split, 2/3 Split, Slide Over standalone: content top must be ≥ safe-area top (24px, or 0 in Split/Slide Over if iPadOS reports 0 — record Probe A). Check especially the first row at 320px width (current `py-4 = 16px` vs 24px top inset → 8px).
- [ ] **iPhone landscape normal mode (non-immersive):** open any long page scrolled or unscrolled, run Probe A (`safe.right ≈ 47px`), and measure the rightmost content edge. Current `<main>` padding is `sm:px-6 = 24px` → content extends to `W − 24`, i.e. 23px inside the right safe band. Pass after fix: right content edge ≤ `W − 47` (or inset + gutter).
- [ ] In immersive mode with a 760px max-width wrapper, confirm at `926×428` that no content sits inside the 47px left/right bands (margins ≈83px currently; verify no regression if max-width changes).

**P0-04 — Reader audio pill anchoring, overlap and 320px overflow**
- [ ] Open a Reader lesson with sentences at **iPad portrait (1024) standalone**: locate pill via Web Inspector (`getBoundingClientRect()`). Record `left`, `right`, `bottom`, height. **Expected current:** left = `W/2 − 300 = 212px` → 44px over the 256px sidebar, covering ≈32px of the Settings button (`x = 132…244`). Pass after fix: pill left ≥ 256 + gutter (or pill moved into content flow), no overlap with sidebar footer buttons; tap Settings repeatedly to confirm no tap is intercepted by the pill.
- [ ] Repeat at **iPhone landscape 926** (overlap 93px, Settings covered ≈81px), **iPad 2/3 Split ≈908** (overlap 102px, covered ≈90px), **iPad landscape 1366** (pill clears sidebar at left = 383px but is 128px left of content centre — verify it is centred over `<main>`, not the viewport), and **1/2 Split 678** (no sidebar; pill is 600px wide inside 678px — verify it stays within the 630px content column and does not touch the edges).
- [ ] **Slide Over ≈320×1024**: measure pill `scrollWidth` vs `clientWidth` and the visibility of every pill child (Play, A-B Loop, speed, Shadow). **Expected current:** children need ≈301px in a 268px inner width → ≈33px overflow/clipping; verify after fix that all controls are fully visible, tappable at ≥44px, and labels are not truncated into ambiguity (keep `aria-label`).
- [ ] Rotate iPad between portrait/landscape and Split positions while audio plays: pill must re-anchor without overlapping the sidebar, Settings, or the PWA update banner.
- [ ] Confirm the pill does not cover the Reader word-details popover controls or the last paragraph text when scrolled to the end (add bottom padding to the reading column if needed).

**P1-07 — Breakpoint/size-class behaviour**
- [ ] At every width in the matrix (428, 926, 320, 678, 908, 1024, 1366), record with Probe A the actual widths and note which shell is shown (mobile header+bottom nav vs sidebar). Confirm 1/2 Split shows mobile shell (no compact sidebar) and 2/3 Split shows a 256px sidebar occupying ≈28.2% of the window; confirm 926 landscape shows the sidebar occupying 27.6%.
- [ ] After the fix, verify a collapse/hide affordance exists at 768–1099px (or compact-height windows), its hit area is ≥44×44px, its state (`aria-expanded`) is announced by VoiceOver, and the choice persists across navigation/rotation.
- [ ] In Stage Manager, drag-resize the Studio window continuously from wide to narrow and back; verify the shell switches modes without clipped buttons or double headers at the transition.

**P2-07 — Reader toolbar wrapping**
- [ ] On iPhone portrait (396px content), landscape (622px), Slide Over 320 (288px): count toolbar rows once stuck. Verify it does not consume more than two rows at 428 and is single-row where the fix promises; every toolbar item remains tappable at ≥44px and no label is clipped.

### 8.3 Virtual keyboard and text-entry checks

**P1-03 — Keyboard avoidance (`~336px` keyboard assumption on iPhone 13 Pro Max portrait)**
- [ ] iPhone portrait, Review focus mode: tap the pinyin input. Before typing, run Probe A; record `innerHeight`, `visualViewport.height`, `visualViewport.offsetTop`. Record the **actual keyboard height** on this device/iOS (do not assume 336px — it changes by QuickType bar/language). With keyboard open, verify whether the Check button, Show Answer, and the rating row can be brought into view and tapped without dismissing the keyboard.
- [ ] While the keyboard is open, check the fixed chrome: bottom nav (non-immersive pages), Reader pill, PWA banner, and the Quiz bottom action bars should either be hidden or lifted above `visualViewport.height`; none should be visible behind the keyboard or overlap the keyboard top edge.
- [ ] Navigate to: Reader (tap a token, then open word details), HanziLab pinyin input, Diagnostic search (Grid), Workshop zaoju/correction/rewrite, Quiz pinyin and zaoju, Settings fields. In each, confirm the focused field remains visible (≥24px above the keyboard top) and its primary action (Verify/Check/Compare/Show Model/Save) is reachable.
- [ ] iPad with on-screen keyboard (undocked/floating, then docked Split at 678 and 320 Slide Over): verify layouts do not hide fields behind the floating keyboard; when a hardware keyboard is attached, it should not pump the layout or add extra bottom padding.
- [ ] Close the keyboard (Done/return/dismiss): verify all hidden fixed chrome returns and no stray `--kb-inset` padding remains.
- [ ] Confirm `interactive-widget=resizes-content` behaviour in iOS Safari: does `innerHeight` change with the keyboard? Record the result — the fix must not depend on it being honoured.

**P1-04 + §6.2 — Keyboard type, return hint, labels and attributes**
- [ ] For every text-entry state, run Probe C and compare with §6.2. Pass: Review pinyin → Done; HanziLab pinyin → Done; Quiz exam → Next/Go (matches Enter handler), Quiz non-exam → Check when unchecked / Next when checked; Diagnostic search → Search; Settings URL fields → URL keyboard + Done; Settings number fields → numeric keypad; email → email keyboard with Send/Go; Workshop inputs → Done.
- [ ] Type pinyin with the software keyboard: verify autocapitalisation is off, no red spellcheck underline, and the Return key label matches the expected action above. In Quiz, press Return: verify exam advances to the next question, non-exam checks first then advances/continues as coded (`QuizPage.tsx:2851-2862`).
- [ ] Type Chinese into Workshop correction/rewrite/zaoju/typo inputs: verify Pinyin composition candidates appear in Chinese (not autocorrected to English), and `lang="zh-CN"`/autocorrect settings apply.
- [ ] VoiceOver swipe through each form: every control (#1–34) must announce a meaningful name; the three Workshop placeholder-only inputs must announce a label after the fix. Placeholder-only input #27/#31/#32 is a fail until fixed.
- [ ] Verify all 21 text-entry/select rows in §6.2 are ≥44px tall after the fix (Probe B), and that numeric/URL/email keyboards appear as specified (`references/hig/virtual-keyboards.md › Best practices (lines 18, 22)`).
- [ ] Rotation and Split View while a field is focused: the field must not disappear behind the keyboard or chrome.

### 8.4 Touch targets, gestures, sheets and overlays

**P1-05 — Target inventory**
- [ ] Run Probe B on every page and sheet in both orientations. Compare worst offenders with §6.1: Workshop model audio (currently 14×14), numbered-list volume (22×22), pronunciation audio (22×22), other-sentence audio (26×26), Diagnostic tile volume (20×20) and mark buttons (≈24.5px), cloze selects (22px), PWA Update/close (28×26), Settings close (28×28), mobile header theme/settings (34×34), sidebar footer (34px), HanziLab rail arrows (32×32), Quiz exit (40×40), Submit Exam (40px), confirm buttons (≈24.5/26.5px), StrokeQuizCanvas tiles (40×40), Dashboard tabs (36px at `sm+`), `<summary>` (24px).
- [ ] For each fixed control, measure the actual hit box in Web Inspector (including pseudo-element expanders if used): **≥44×44px** and no unintended overlap with neighbouring targets (tap 10× around edges; misfires = fail).
- [ ] Confirm inline expanders (Reader tokens P3-02, cloze selects) do not steal taps from adjacent tokens or select text; test at all three Reader font sizes A−/A/A+.
- [ ] With Apple Pencil and fingertip separately, tap the Workshop audio icons, Diagnostic volume/mark buttons, and HanziLab arrows: each must respond on first tap from an ordinary grip without precision zooming.

**P1-06 — More sheet / Settings modal**
- [ ] Open the More sheet on iPhone portrait. Attempt the natural swipe-down gesture starting on the grabber/header: currently nothing tracks the finger (fake grabber). After fix: sheet follows the finger 1:1, dismisses past a velocity/distance threshold, can be caught mid-drag, and reduces motion when Reduce Motion is on.
- [ ] Confirm a non-gesture alternative remains (Close button, backdrop, Escape) — WCAG 2.1.1 and HIG `references/hig/accessibility.md › Mobility (line 83)` on alternatives to gestures.
- [ ] With VoiceOver on: open More; focus must move into the dialog (title or first row), swiping must not escape to content behind the backdrop, and closing must return focus to the More button. Repeat for Settings opened from header, sidebar, and More; on iPad also in Split View and with Full Keyboard Access (Tab/Shift+Tab trap; Escape closes).
- [ ] Confirm background scroll remains locked while a sheet is open, and restored on close at the previous scroll position.
- [ ] Check the drag surface uses `touch-action: none` only on the header/handle so list scrolling inside the sheet still works.

**P2-02 — PWA update banner geometry**
- [ ] Trigger an update (deploy a new build while the installed PWA is open, or use the service worker "Update on reload" dev flow to surface the banner). On iPhone portrait standalone, measure the banner bottom edge vs the bottom-nav top edge. **Expected current:** banner bottom = `bottom-20 = 80px` from the bottom edge; the standalone tab bar is `49px` row + `34px` bottom safe area = **83px** tall, so the banner overlaps the nav's top edge by ≈3px (in Safari the nav is 61px → clears). Confirm the exact nav top with Web Inspector and, after fix, ≥8px clearance above nav.
- [ ] Open Reader and trigger the banner: verify it does not overlap the audio pill at 428, 678, 908, 1024, 1366. Pass: zero intersecting pixels with pill and with sidebar footer.
- [ ] Verify Update and dismiss hit areas are ≥44×44px after fix, announce via VoiceOver (status live region), and that hiding for immersive mode/keyboard works.
- [ ] Confirm dismissing the banner does not accidentally activate the nav or pill beneath (tap-through test).

**P3-02 / P3-04 — Inline tokens and press feedback**
- [ ] In Reader on iPhone, tap single-character tokens at each font size (20/22/26px); confirm hit width is ≥44px after the expander fix (measure the computed `::after` box or use Probe B) and adjacent tokens remain individually selectable.
- [ ] Compare press feedback on bottom-nav `<a>` links, More sheet link rows, sidebar links vs `<button>` controls. After fix both should give the same press state with Reduce Motion honoured (no transform under reduced motion).

### 8.5 Study-page functional checks

**P1-01 — HanziLab 3-pane at iPad portrait**
- [ ] iPad portrait `1024` standalone: open HanziLab → lesson mode → any lesson with a rail. Measure the canvas wrapper width and rail tile widths. **Expected current:** canvas 192px (vs 260px max, −26.2%), rail 164px with tiles 67px and arrows 32px. Pass after fix: canvas ≥ 240–260px (container-query/`xl` promotion or widening center span), rail tiles ≥ 44px wide, arrows ≥ 44×44px, no horizontal page scroll.
- [ ] Check Stage Manager widths between 1024 and 1366 to find the exact width where the 3-pane layout now activates; confirm no intermediate width produces a canvas <224px or rail <160px.
- [ ] Verify same at 1366 landscape (current canvas 256px ✓) that nothing regresses (rail ≈212px/tile ≈91px).
- [ ] Below the 3-pane threshold (908, 678, 428, 320): confirm single-column layout and canvas `min(260px, available)`, capped at 256px at 320.

**P1-02 — Reader pinyin visibility on touch**
- [ ] On iPhone and iPad (touch only, no pointer hover), with pinyin display mode set to “on tap”/flagged mode, tap a token whose pinyin is normally hidden: confirm pinyin is now discoverable (tap-to-peek, persistent hint, or always-on in study mode) and does not depend on hover. Verify with Magic Keyboard trackpad hover that pointer users still get the hover affordance where appropriate.
- [ ] Confirm VoiceOver reads the pinyin/sandhi without requiring hover; check `ReaderPage.tsx:1926-1947` sandhi note is exposed (ties to P3-01).

**P2-03 — Review fold and density**
- [ ] iPhone portrait focus mode, each answer mode (recognition, writing recall with scratchpad closed/open, pinyin production): after revealing the answer, confirm all four rating buttons are fully visible without scrolling, or are pinned in a bottom bar above the home indicator. Record scrolls needed: target = 0.
- [ ] Confirm the sticky rating row does not cover the last line of the revealed answer (content bottom padding equals bar height + safe bottom) and does not sit behind the keyboard when the pinyin input is focused.
- [ ] At 678 (1/2 Split) and iPad portrait, confirm `sm:p-8` padding and 4-column rating grid still produce a single-row rating bar and no clipped card.

**P2-04 — Diagnostic brush mode scroll**
- [ ] On iPhone portrait, Grid mode, switch brush mode to paint. Start a vertical swipe on a tile: verify the page scrolls (with `touch-action: pan-y` or pen-only painting), while a horizontal drag/pen stroke paints marks. Tap-to-mark remains the default and brush mode can be exited in one tap.
- [ ] Confirm after fix that accidental marks are not created during a scroll gesture and that the Undo banner can reverse a bulk mark.
- [ ] VoiceOver/TalkBack-equivalent: each tile's mark state and buttons announce correctly; brush mode has a non-gesture alternative.

**P2-05 — Workshop table and dense controls**
- [ ] iPhone portrait (396px inner) and Slide Over 320 (288px inner): open the measure-word reference. Verify table readability: after fix, stacked definition rows below `sm` with no horizontal scroll inside the card; cell text ≥12px (prefer `text-sm`). Record whether the current table forces inner horizontal panning.
- [ ] Open the integrated cloze section and select answers with one thumb; confirm selects are ≥44px tall or have a 44px hit wrapper without reflowing dialogue lines into unreadable fragments.
- [ ] For corrections/rewrites: confirm correction input, Compare Model, rewrite input, Show Model, Confirm my rewrite and model audio all meet 44px and that inputs remain visible above the keyboard while typing (P1-03).

**P2-06 — Pencil/pointer parity**
- [ ] HanziLab stroke tracing: draw the same mis-tapped stroke with fingertip, Apple Pencil, and trackpad/mouse (iPad with Magic Keyboard). Record whether the stroke is accepted/rejected differently at leniency 1.05 vs 1.3. Pass after fix: one calibrated tolerance policy across HanziLab and `StrokeQuizCanvas`; if Pencil is treated differently it is because it is more precise, never more lenient.
- [ ] Review/Quiz strokes via `StrokeQuizCanvas` with Pencil vs finger: same stroke → same grading outcome.
- [ ] If pressure/tilt is used for stroke width, verify it is Pencil-only and visual result matches expectations. Check Pencil hover on iPad shows the tooltip/hover affordance where intended.
- [ ] Hold the iPad left-handed and right-handed: rail/controls reachable; no palm rejection issue while the hand rests on the screen during stroke tracing.

**P2-08 — Canvas resize**
- [ ] On iPad, open a writing question in Review or Quiz and a HanziLab stroke drill. Rotate portrait → landscape, enter Split View, drag the divider, and enter/exit Stage Manager. The canvas must re-fit (square, crisp, properly centred, no clipped SVG) after each resize, not remain at the size chosen at mount.
- [ ] Repeat with the Review scratchpad open and closed (`size={184}` vs recall `size={224}`), and Quiz writing canvases (`size={208}` / `216`).
- [ ] Confirm debounced re-creation does not erase the learner's in-progress strokes mid-write or drop `onComplete` callbacks (test partial strokes through a resize).

### 8.6 Audio, recording, speech recognition, lifecycle

**P1-08 — Audio resilience**
- [ ] Start a Reader sentence playback, then trigger an interruption: incoming call (or a Siri/Stopwatch alert), Control Center audio from another app, and lock the screen. On return, verify the UI is not stuck in “playing”, the karaoke estimate timer is not advancing, and a replay/pause control is available. Document current failure modes (silent watchdog, UI stuck, no `visibilitychange` handling).
- [ ] Turn device volume to 0 or put iPhone on silent/Ring-Silent switch: verify behaviour is intended for a language app (audio should still play or explain why). Record the deliverable.
- [ ] First playback after a fresh launch in the standalone PWA, with no earlier playback gesture in the session (start from a cold launch, navigate to Reader and tap Play): verify Play actually produces sound; if voices load late, confirm the UI surfaces “voice loading/unavailable — retry” instead of silently resolving after the 2.5s watchdog.
- [ ] Verify all voice choices in Settings play on iOS (Web Speech voices can be missing in standalone Safari): `Voice A (Female)` / `Voice B (Male)`. If a chosen voice is unavailable, fallback must be visible/documented.
- [ ] SpeakingWorkshop recording on iPhone standalone: grant microphone permission, record a clip, play it back, reload the app and play it back from storage. Confirm the recorded MIME type matches what iOS actually records (e.g. `audio/mp4`) and that no `audio/webm` mislabel breaks playback. Repeat after denying microphone permission and after revoking it in Settings — copy must explain how to re-enable.
- [ ] Speech recognition/pronunciation practice: accept permission, speak, then stay silent past 7s (timeout), then deny permission, then background the app mid-listen. Verify the UI has interim “listening” status, an abort/cancel path, a clear timeout message, and a visible error for `not-allowed`/`service-not-allowed` (rather than a silent failure). Note: Web Speech recognition availability in standalone web apps may vary — record actual behaviour on the test iOS version.
- [ ] Audio during backgrounding: start playback/recording, press Home, return after 30s. Recording must either stop cleanly or continue per design; playback state must reconcile on foreground.

### 8.7 PWA install, icons, theme and platform surfaces

**P2-01 — Install metadata**
- [ ] Clear old install, open in Safari, check `<link rel="apple-touch-icon">` is present (currently absent) and the PNG is served at 200. Add to Home Screen: the icon must be the intended school/seal artwork — not a screenshot or letter fallback — at both iPhone and iPad Home Screen sizes.
- [ ] Launch standalone: splash/launch background colour must match `--bg` (manifest `background_color` `#FAF8F4`); check the manifest `theme_color` (currently `#C83E2B`) no longer flashes seal-red on launch, and that installed-app chrome matches `#FAF7F2`/dark `--bg`.
- [ ] Verify icons declared in the manifest include 192×192 and 512×512 `purpose: "any"` plus a maskable variant with safe zone; optionally add dark/tinted variants and check them on iOS versions that support Home Screen icon tinting.

**P2-01 / P3-03 / P3-05 — Theme, hover gating, text legibility**
- [ ] Toggle theme Light → Dark → System in Settings and switch iOS appearance while the app is open: validate `theme-color` meta updates (`App.tsx:239-258`), tone colours remain legible, and high-contrast/reduced-transparency settings render correctly (Settings → Accessibility → Display & Text Size → Increase Contrast / Reduce Transparency).
- [ ] With Magic Keyboard trackpad attached to iPad, hover over Reader tokens, cards, update banner, Workshop links: confirm hover styling appears only when a pointer that supports hover is over the element; touch taps leave no sticky hover. Compare with custom CSS hover-lift cards.
- [ ] Identify all 10px badges (`DiagnosticPage.tsx:578`, `:998`, `HanziLabPage.tsx:1884`, `BookSeriesShelf.tsx:109`): confirm they are raised to ≥11px after fix and remain legible at 200% browser zoom.

### 8.8 Accessibility and input modes

- [ ] **VoiceOver (iPhone and iPad):** audit the daily loop — Dashboard → Review (reveal, rate) → Reader (select token, play, next sentence) → HanziLab → Diagnostic mark → Quiz answer/submit → Workshop saved item. Every control must announce a role, name and state; icon-only controls must not be announced as unlabeled buttons; live regions (progress, undo toast, update banner) must announce once, not spam.
- [ ] **Dynamic Type / text size:** set Settings → Accessibility → Display & Text Size → Larger Text to a mid accessibility size, and separately use Safari page zoom 200% (or system text size). Check no clipped labels, no overlapping header/pill, and no required action hidden behind chrome at 320×568-equivalent reflow (WCAG 1.4.4, 1.4.10). Record where fixed px sizes break layout first.
- [ ] **Full Keyboard Access** on iPad: navigate the shell and one study page using Tab/arrow keys; focus ring must be visible on every focusable control; sheets/modals must contain focus; Escape must close them and return focus to the trigger.
- [ ] **Hardware keyboard shortcuts in Review:** with Magic Keyboard, press Space, 1–4, R, P, W when not in an input; verify each action fires once and does not fire while typing in the pinyin field (`ReviewPage.tsx:299-301` guard). Check shortcuts work in both Safari and standalone.
- [ ] **Voice Control** (iPhone): "Tap Settings", "Tap Show Answer" — verify names used by Voice Control match visible labels/aria-labels.
- [ ] **Orientation lock (WCAG 1.3.4):** with iPhone portrait-orientation lock enabled, landscape-only tasks must still be completable in portrait; with rotation allowed, all features remain reachable in landscape (this is the P0-01 acceptance test).
- [ ] **P3-01 tooltips:** on touch-only devices, sandhi notes, sync/storage detail and Diagnostic provenance must be reachable without `title`. Verify VoiceOver exposes the sync status text and sandhi hint.
- [ ] **P3-04 press feedback & reduced motion:** enable Reduce Motion; press bottom-nav links and buttons — transitions are removed, no scale animation plays; state changes (active tab) still clearly visible.

### 8.9 Verification summary and sign-off matrix

| Check group | Primary finding IDs | Blocking for release? | Minimum devices/states |
| --- | --- | :---: | --- |
| 8.2 viewport & safe areas | P0-01, P0-02, P0-03, P0-04, P1-07, P2-07 | **Yes** (all P0) | iPhone portrait (Safari + standalone), landscape standalone; iPad portrait, landscape, 1/2 Split, 2/3 Split, Slide Over (standalone) |
| 8.3 keyboard & inputs | P1-03, P1-04, §6.2 | **Yes** (P1) | iPhone portrait with software keyboard; iPad Split with software keyboard; hardware keyboard for Return/shortcut checks |
| 8.4 targets & sheets | P1-05, P1-06, P2-02, P3-02, P3-04 | **Yes** (P1) | iPhone portrait/landscape; iPad portrait and 1/2 Split for sheets |
| 8.5 study pages | P1-01, P1-02, P2-03, P2-04, P2-05, P2-06, P2-08 | **Yes** for P1-01/P1-02; P2 before Phase 3 close | iPad portrait + Stage Manager resize; iPhone portrait; Pencil + trackpad |
| 8.6 audio/ASR/lifecycle | P1-08 | **Yes** (P1) | iPhone standalone + Safari, iPad standalone; incoming-call/Siri interruption; mic allow/deny |
| 8.7 PWA/platform | P2-01, P2-02, P3-03, P3-05 | Before Phase 3 close | Clean install on both devices; dark/light; iPad with trackpad |
| 8.8 accessibility | P3-01, P3-05, cross-cutting | **Yes** for VoiceOver/keyboard/sheets; polish items before Phase 4 close | VoiceOver on both devices; Full Keyboard Access on iPad; 200% zoom; Reduce Motion/Transparency/Increase Contrast |

**Evidence to attach to the PR/issue for each failing then passing check:** device + iOS/iPadOS version, Safari vs standalone, orientation/Split width from Probe A, a screenshot or measured bounding boxes, and a one-line before/after for the specific numeric threshold in §6 or §3. Any check that cannot be reproduced on the stated matrix must be recorded as “not verified” rather than assumed passing.

---

## 9. Prioritized Phased Remediation Blueprint

**Mapping rule:** every one of the **28** findings from §4.1 appears in exactly one phase. Phases are ordered by user-blocking severity and dependency: Phase 1 restores viewport integrity (4 P0), Phase 2 fixes touch/input/platform resilience (10 P1), Phase 3 addresses secondary-platform and density friction (9 P2), Phase 4 applies consistency polish (5 P3). Effort is relative engineering size for one developer familiar with the codebase: **S** ≤ 0.5 day, **M** 0.5–2 days, **L** > 2 days (including device verification per §8).

| Phase | Theme | IDs | Count | Effort profile |
| --- | --- | --- | :---: | --- |
| **1** | Viewport, safe-area & overlay integrity | P0-01, P0-02, P0-03, P0-04 | **4** | 2×S, 2×M |
| **2** | Touch, input, sheets, keyboard & platform resilience | P1-01 … P1-10 | **10** | 3×S, 4×M, 3×L |
| **3** | Platform polish, study-page density & drawing fidelity | P2-01 … P2-09 | **9** | 7×S, 2×M |
| **4** | Consistency & accessibility polish | P3-01 … P3-05 | **5** | 5×S |
| **Total** | | **P0–P3** | **28** | — |

### Phase 1 — Viewport, Safe-Area & Overlay Integrity (P0, release-blocking)

| ID | Scope / files | Concrete change (aligned with §4.2) | Effort | Acceptance criteria (verify in §8.2) |
| --- | --- | --- | :---: | --- |
| **P0-01** | `src/components/Layout.tsx:356-447`, `src/index.css:254-261` | Gate the desktop sidebar on height as well as width (`(min-width:768px) and (min-height:560px)` or a Tailwind height-aware variant), so `926×428` keeps the mobile header + bottom nav + More sheet. If the sidebar remains in any compact-height state: `overflow-y-auto overscroll-contain` on `aside`, `h-[100dvh]` instead of `h-screen`, `pl-[env(safe-area-inset-left)]` with `w-[calc(16rem+env(safe-area-inset-left))]` and matching right inset, keep `nav` non-collapsing | M | At all iPhone landscape sizes and Stage Manager heights `<560px`, Settings, theme toggle, and sync status are reachable (via More or scroll) with ≥44px targets; no sidebar item sits under the left 47px safe band; no clipped footer at 428px height |
| **P0-02** | `src/index.css`, `ReaderPage.tsx:1022`, `QuizPage.tsx:2080`, `Layout.tsx:451` | Fix unlayered `.pt-safe` (`padding-top: calc(0.625rem + env(safe-area-inset-top))` so `py-2.5` top padding is not stripped) and add `--safe-top: env(safe-area-inset-top, 0px)` and `--mobile-header-h: calc(55px + var(--safe-top))`; Reader toolbar `sticky top-[var(--mobile-header-h)] md:top-[var(--safe-top)]` (immersive: `top-[var(--safe-top)]`); Quiz exam bar `top-[var(--mobile-header-h)]` when not focused, `top-[var(--safe-top)]` when `focusedStudy`; add `scroll-padding-top` on the scroll container | S | iPhone portrait standalone: toolbar and exam bar stick immediately below the `102px` header (zero covered px; current `92px` header covers `44px`); 678/320 with 24px inset: zero overlap; iPad standalone ≥768: toolbar/exam bar top ≥ 24px safe top; Safari (no inset) symmetric `55px` header |
| **P0-03** | `src/components/Layout.tsx:480-496`, `src/index.css:254-261` | Make both wrappers safe-area aware: immersive `pt-[calc(env(safe-area-inset-top)+1rem)] sm:pt-[calc(env(safe-area-inset-top)+1.5rem)]` with left/right `calc(env(...)+gutter)` and bottom `calc(env(safe-area-inset-bottom)+1.25rem)`; non-immersive horizontal padding `calc(env(safe-area-inset-left/right)+gutter)` at `px-4/sm:px-6/lg:px-8`; rely on the fixed sticky offsets for P0-02 | S | Review/Quiz focus mode on iPhone portrait standalone: first content row starts ≥47px from top; iPad: ≥24px (or actual safe inset); iPhone landscape normal mode: right content edge ≤ `W − 47px`; no horizontal page scroll in any state |
| **P0-04** | `src/pages/ReaderPage.tsx:2682-2789` | Anchor the audio pill to the content column instead of the viewport: ideally move it to `position: sticky; bottom: …` inside the Reader content column; if kept `fixed`, compute `md:left-[calc(256px+(100vw-256px)/2)] md:w-[min(600px,calc(100vw-256px-4rem))]` and remove the viewport-centre assumptions. At `<sm` allow wrapping (`flex-wrap`, rounded-3xl when wrapped), drop `whitespace-nowrap`, truncate A-B Loop/Shadow, collapse A-B Loop to icon-only below `sm` with `aria-label` | M | Pill never intersects the 256px sidebar or its footer buttons at 908/926/1024/1366; centred on `<main>` at all `md+` widths; at 320px all pill controls fully visible and tappable (≥44px) with zero overflow/clipping; rotation while playing keeps all controls usable |

**Phase 1 exit gate:** all four P0 rows pass §8.2 on iPhone 13 Pro Max (Safari + standalone, portrait + landscape) and iPad Air 13 M2 (portrait, landscape, 1/2 Split, 2/3 Split, Slide Over, standalone); no regression in Safari where `env()` insets are 0; existing 44px controls remain 44px.

### Phase 2 — Touch, Input, Sheets, Keyboard & Platform Resilience (P1)

| ID | Scope / files | Concrete change (aligned with §4.3 and §5) | Effort | Acceptance criteria (verify in §8.3–§8.6) |
| --- | --- | --- | :---: | --- |
| **P1-01** | `src/pages/HanziLabPage.tsx:1601`, `:1614-1640`, `:1647-1699` | Defer the 3-pane layout to `xl` or a container query at content width ≥860px; if retained at `lg`, use `gap-3`, center `col-span-5`, and a minimum rail of 160px (or explicit `grid-cols-[minmax(160px,1fr)_minmax(286px,2fr)_minmax(0,2fr)]`); never render the center canvas below 240px | M | iPad portrait 1024: canvas ≥240px (target 260px), rail tiles ≥44px wide, arrows ≥44×44px; 1366 landscape unchanged (canvas ≈256px); single column below the 3-pane threshold at 908/678/428/320 |
| **P1-02** | `src/pages/ReaderPage.tsx:1937-1947` (and token interaction `:1916-1935`) | Replace hover-only reveal with a touch-first affordance: tap-to-peek pinyin (toggle or popover anchored to the token), a persistent pinyin state in study mode, or a dedicated “show pinyin” per-token press; keep hover as an enhancement only; expose sandhi/pinyin to VoiceOver | S | On touch-only iPhone/iPad with pinyin hidden mode, a single tap makes a token's pinyin readable; no information is gated behind hover; VoiceOver announces pinyin/sandhi; pointer hover still works on iPad with trackpad |
| **P1-03** | New `useVisualViewport` hook; `Layout.tsx:480-543`, `ReaderPage.tsx:2687`, `QuizPage.tsx:3101-3108`, `:3161-3167`, `PwaUpdateBanner.tsx:16`, all text-entry pages | Listen to `window.visualViewport` `resize`/`scroll`; compute `keyboardInset = max(0, innerHeight − (vv.height + vv.offsetTop))`; publish `--kb-inset` on `<html>`; when inset >120px hide bottom nav, Reader pill and PWA banner, shift Quiz sticky bars to `bottom: calc(var(--kb-inset) + 0.75rem)`, add `padding-bottom: var(--kb-inset)` to `<main>`; on `focusin` scroll the field into the visual viewport after a short tick; keep `interactive-widget` for Chromium only | L | With the keyboard open on iPhone portrait (record actual height) and iPad Split: focused field visible above keyboard; no fixed chrome visible behind the keyboard; Quiz/Workshop action buttons reachable without manual scroll hacks; closing keyboard restores layout exactly; hardware keyboard causes no jump |
| **P1-04** | `ReviewPage.tsx:725-734`, `QuizPage.tsx:2839-2865`, `:2936-2962`, `:2988-2999`, `HanziLabPage.tsx:1920-1932`, `DiagnosticPage.tsx:1188-1195`, `WorkshopPage.tsx:1043-1054`, `:1528-1536`, `:1784-1795`, `:2114-2122`, `:2196-2205`, `Layout.tsx:911-1375` | Standardise a `Field` contract per §6.2: pinyin inputs `inputMode="text"`, `enterKeyHint="done"` (Review/HanziLab) or `"next"/"go"` matching Quiz's Enter handler, `autoComplete="off"`, `spellCheck={false}`, `autoCapitalize="none"`, `autoCorrect="off"`; add `id` + `<label htmlFor>` or `aria-label` to the three Workshop inputs (dictionary `:1528`, correction `:2114`, rewrite `:2196`); add `enterKeyHint="done"` to zaoju textareas and Workshop inputs, `lang="zh-CN"`/autocorrect guards to Chinese fields; Settings URL/username/model fields get autocomplete/capitalise/spellcheck/Done hints, number fields `inputMode="numeric"`; Diagnostic search `enterKeyHint="search"`; make every text input `min-h-11`; never auto-focus on page load | M | Probe C matches §6.2 for every field; iOS keyboard type and Return key match the action; the three previously unlabeled inputs announce names in VoiceOver; no red spellcheck underline or autocapitalisation in pinyin/URL/Chinese fields; all text inputs ≥44px tall |
| **P1-05** | Shared `IconButton` primitive; `Layout.tsx:381-470`, `:573-577`, `:866-870`; `ReaderPage.tsx:1931`; `HanziLabPage.tsx:1614-1625`; `DiagnosticPage.tsx:658-717`, `:745-757`, `:798-806`, `:1253-1409`; `QuizPage.tsx:2088`, `:2138-2156`; `WorkshopPage.tsx:830-861`, `:1030`, `:1245-1401`, `:1521-1557`, `:1586-1618`, `:1736`, `:1794-1806`, `:1867`, `:2040-2074`, `:2121-2148`, `:2204-2214`, `:2234-2275`, `:2433`; `StrokeQuizCanvas.tsx:384`; `PwaUpdateBanner.tsx:25-37`; `Dashboard.tsx:336`, `:447` | Raise every control in §6.1 to ≥44×44px via padding, `min-h-11`/`min-w-11`, or pseudo-element hit expanders where visual density must be preserved; add `aria-label` to the four unlabeled Workshop audio buttons (`:1586-1597`, `:2063-2074`, `:2148-2158`, `:2265-2275`); keep 44px Dashboard tabs at all widths; make `<summary>` a 44px row; increase gaps where expanders could collide | L | Probe B returns zero visible controls smaller than 44×44 on every page/sheet at 428, 926, 320, 678, 908, 1024, 1366 widths; pseudo-element expanders do not overlap neighbours' hit areas; all icon-only audio buttons announce a name; VoiceOver and Pencil tap tests pass |
| **P1-06** | New `<Sheet>` primitive; `Layout.tsx:548-577`, `:833-870`, `:145-169` | Implement real drag-to-resize/dismiss on the sheet header/grabber (`pointer` events, `touch-action: none` only on handle, velocity threshold, reduced-motion honoured, `role="separator"` or drag-handle semantics), keep close button/backdrop/Escape as alternatives; add focus management: save trigger, focus dialog (`tabIndex={-1}`), trap Tab/Shift+Tab, restore focus on close, mark background `inert`; optionally add medium/large detents | L | Swipe-down dismisses More sheet and Settings; Close/backdrop/Escape still work; VoiceOver focus enters the dialog and cannot move behind backdrop; focus returns to trigger on close; background scroll lock restores position; Full Keyboard Access Tab cycles only inside the dialog |
| **P1-07** | `src/components/Layout.tsx:357-360`, `:451`, `:499-502`, `:548-549`; new shell-mode hook; `HanziLabPage.tsx:1601` | Replace width-only breakpoints with size-class modes: `compact` (<768px or height <560px) → header + bottom nav; `medium` (768–1099px or compact height) → collapsible sidebar / hidden by default with a ≥44px toggle, persisted state; `regular` (≥1100px and height ≥560px) → permanent sidebar. Drive via `ResizeObserver`/container query on shell root; add `aria-expanded` toggle, optional left-edge swipe-open; promote HanziLab 3-pane to container ≥860px | L | 926 landscape and 908 2/3 Split no longer force a 256px sidebar (or can hide it to reclaim full width); 678 1/2 Split gets the same compact layout; toggle works with VoiceOver/keyboard and persists; no clipped chrome at any width/height; Stage Manager resize transitions cleanly without flicker or double chrome |
| **P1-08** | `src/lib/audio.ts:131`, `:189-231`, `:418`, `:440`, `:206-219`; `src/lib/pronunciation.ts:152-211` | Add audio state machine: `visibilitychange`/`pagehide` cancels or pauses and resets UI; handle interruption/`onerror` error codes (`interrupted`, `not-allowed`, `synthesis-unavailable`); stop silent 2.5s watchdog resolution and surface retry/unavailable state; negotiate `MediaRecorder` MIME (`audio/mp4;codecs=mp4a.40.2`, `audio/mp4`, `audio/webm;codecs=opus`, `audio/webm`) and never label non-WebM as `'audio/webm'`; ASR: abort on background, show listening/timeout/denied states, allow manual stop, map errors to actionable copy | L | §8.6 checks pass: playback state reconciles after interruption/background; no UI stuck “playing”; first-play failure shows retry; recording saved, reloaded and replayable on iPhone/iPad standalone; ASR timeout/denial shows clear status and can be cancelled; no `'audio/webm'` mislabel on iOS recordings |
| **P1-09** | `src/components/Layout.tsx:74-86`, `:537-542`; `src/pages/Dashboard.tsx:307-347`, `:350-495` | Elevate `Review` (`复习`) with live numeric `dueCount` badge into primary bottom nav (or move secondary tab to `More`); on `<md` move a compact `Today's FSRS Queue` + `Start Review` CTA card above the fold, hide duplicate mobile brand heading, and switch `Continue Studying` 4-step strip to `grid-cols-2` | M | On iPhone 13 Pro Max portrait, `FSRS Review` is reachable in **1 tap** from any tab with numeric due count visible, and Dashboard's `Start Review` button sits above the fold (`0` scrolls) |
| **P1-10** | `src/pages/HanziLabPage.tsx:721-791`, `:1568`, `:1628`, `:1668`, `:1721`; `src/components/BookSeriesShelf.tsx:32,53,84`; `src/pages/DiagnosticPage.tsx:1316-1409` | Switch inner grids to CSS `@container` queries instead of viewport `sm:`/`md:`/`lg:`; keep HanziLab 4 action buttons 2×2 until card width ≥340px and use `100dvh` on rail; keep `BookSeriesShelf` horizontal-scroll/3-col until content ≥840px; cap `DiagnosticPage` grid at 4 cols until content ≥840px; collapse HanziLab `LessonPicker` + mode tabs into compact single-row header on `<sm` | M | No crushed 42px/58px buttons or 112px book cards at 908/926/1024px; HanziLab canvas starts above the fold on iPhone 428×926 portrait; Diagnostic `Known`/`Review` tiles stay ≥44pt wide |

**Phase 2 exit gate:** all ten P1 rows pass §8.3–§8.6; the Daily Study-Flow table (§5.9) rows 2, 3, 4, 7, 7b, 9, 10, 11, 12, 13 show zero forced scrolls, zero hidden controls behind the keyboard, and zero sub-44px controls. Re-run Phase 1 checks to confirm no regression.

### Phase 3 — Platform Polish, Study-Page Density & Drawing Fidelity (P2)

| ID | Scope / files | Concrete change (aligned with §4.4 and §5) | Effort | Acceptance criteria (verify in §8.4–§8.7) |
| --- | --- | --- | :---: | --- |
| **P2-01** | `index.html:28-29`, `public/manifest.webmanifest:7-16`, `vite.config.ts:10-12`, new PNG icons | Generate PNGs from `icon.svg`: 1024×1024 master, 180×180 `apple-touch-icon`, 192×192 + 512×512 (`purpose:"any"`), separate 512×512 maskable with ≥20% safe zone; add `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`; align manifest `theme_color` with `--bg` paper (`#FAF7F2`) and `background_color` with launch background; keep dynamic `theme-color` meta | S | Clean Add to Home Screen shows the intended icon on iPhone and iPad; launching shows no red flash; manifest lists all required sizes/purposes; Lighthouse/DevTools installability checks pass without warnings about the icon or theme colour |
| **P2-02** | `src/components/PwaUpdateBanner.tsx:13-37`, `App.tsx:554` | Reposition banner into content flow/column or offset above nav/pill using safe-area-aware `bottom`; make Update and dismiss ≥44×44px with labels; hide when immersive or keyboard inset active; optionally add “Later”; keep `role="status" aria-live="polite"` | S | Banner clears bottom nav by ≥8px at 428 standalone, clears Reader pill at 428/678/908/1024/1366, does not appear over Quiz focus mode; both actions are ≥44px; VoiceOver announces once; dismiss does not tap-through |
| **P2-03** | `src/pages/ReviewPage.tsx:474`, `:585-592`, `:725-734`, `:792-801`, `:829-834`, `:858-864`, `:964-990` | Reduce card padding (`p-4 sm:p-6`), `space-y-4`, prompt `text-4xl sm:text-6xl`; scale canvases to `min(224px, 60vw)`; keep scratchpad closed by default on `<sm`; move the 4-button rating grid into a sticky bottom action bar above safe bottom (with matching content bottom padding) | S | iPhone portrait: after Show Answer, all four rating buttons are visible without scrolling (0 swipes) in recognition, pinyin and writing modes with scratchpad closed; sticky bar never covers revealed content or sits behind keyboard; 678/1024 retain single-row ratings |
| **P2-04** | `src/pages/DiagnosticPage.tsx:1306-1319` (and grid pointer handlers around it) | Replace `touch-none` with `touch-action: pan-y` during brush mode, or restrict paint-dragging to `pointerType === 'pen'` / long-press armed state; keep tap-to-mark default; ensure brush mode exits in one tap and accidental scroll never marks | S | On iPhone portrait with brush mode active, a vertical swipe starting on a tile scrolls the page; horizontal/Pencil strokes paint; tap marks still work; no accidental marks during scroll; Undo banner reverses bulk marks |
| **P2-05** | `src/pages/WorkshopPage.tsx:938-968`, `:1730-1736`, `:1861-1867`, `:2426-2447`, `:2040-2047` | Replace 4-column table with stacked definition rows below `sm` (keep table at `md+`), raise cell text to `text-sm`; raise selects and small controls per §6.1; verify keyboard/scroll at 320 and 428 | M | No inner horizontal scroll at 428 or 320; table text ≥12px (prefer 14px at `md+`); selects ≥44px hit area without breaking dialogue lines; dense controls have no overlap |
| **P2-06** | `src/pages/HanziLabPage.tsx:1698-1702`, `src/components/StrokeQuizCanvas.tsx:139`, `:177-178` | Centralise stroke tolerance helper; calibrate one default for finger/Pencil shared across HanziLab and StrokeQuizCanvas (do not make mouse/finger differ arbitrarily; never treat Pencil as more lenient); optionally use Pencil pressure for stroke width; add left/right-handed layout preference if rail blocks strokes for left-handed writers | S | The same imperfect stroke produced by Pencil, finger, and trackpad is graded consistently (document tolerance); Pencil hover/tilt/pressure behave as designed; left-handed testers can reach rail and canvas without palm obstruction |
| **P2-07** | `src/pages/ReaderPage.tsx:1022-1162` | Restructure the sticky toolbar for narrow widths: single row at 428 via icon-only toggles with `aria-label` or an overflow menu; allow max two rows at 320; never wrap the right controls into a third row; keep all controls ≥44px and labelled | S | At 428 the stuck toolbar occupies ≤1 row (or a compact 2-row bar no taller than ≈96px while the fix is phased); at 320 controls remain reachable and labelled; every toolbar control retains ≥44px hit area and `aria-pressed`/`aria-expanded` state |
| **P2-08** | `src/components/StrokeQuizCanvas.tsx:126-135` (and `:384` tiles if layout shifts) | Observe the wrapper with `ResizeObserver` (debounced); re-create `HanziWriter` when the available square size changes materially (or make the SVG viewBox-driven and scale); preserve in-progress quiz state across re-creation where feasible | S | Rotating iPad, entering/leaving Split View, or resizing Stage Manager updates the canvas to the available square without clipping/blur; Review, Quiz, and HanziLab writing surfaces reflect the new size; no lost completion callbacks |
| **P2-09** | `src/components/Layout.tsx:491`; `src/pages/ReviewPage.tsx:474,578,756,798,820,834,983`; `src/pages/QuizPage.tsx:2075`; `src/pages/ReaderPage.tsx:1328`; `src/pages/HanziLabPage.tsx:328`; `src/pages/DiagnosticPage.tsx:1058,1149,1160,1168` | Widen `<main>` to `xl:max-w-[1200px]`, add iPad dual-pane layouts (Reader + inline inspector, Review + side-by-side 300–340px Apple Pencil pad, Quiz + question navigator), scale Apple Pencil canvases to `300–360px` on `xl:`/`pen`, gate bracketed keyboard hints behind `@media (hover: hover) and (pointer: fine)`, and add iPad Magic Keyboard shortcuts (`Cmd+1..7`, `Cmd+,`) | M | iPad Air 13" landscape uses dual-pane workspace instead of 640–680px single strip; Pencil canvases ≥300px on iPad; touch-only iPhone hides `[1–4]`/`[W]`/`[K]`/`[R]`/`[Space]` hints; Magic Keyboard shortcuts navigate cleanly |

**Phase 3 exit gate:** §8.4–§8.7 pass for all P2 rows; the PWA installs with correct icon/colours; no banner/pill/nav intersections at any matrix width; Review requires zero scrolls to rate on iPhone portrait.

### Phase 4 — Consistency & Accessibility Polish (P3)

| ID | Scope / files | Concrete change (aligned with §4.5 and §5) | Effort | Acceptance criteria |
| --- | --- | --- | :---: | --- |
| **P3-01** | `Layout.tsx:402-425`, `ReaderPage.tsx:1926-1929`, `DiagnosticPage.tsx:1326-1334`, `:1382`, `Dashboard.tsx:315`, `:462` | Replace `title`-only information with touch/keyboard reachable affordances: visible sync/storage row in Settings or a focusable status button/popover; tappable/focusable sandhi hint on Reader tokens; visible provenance badge or info button on Diagnostic tiles; keep `title` as redundant enhancement only | S | All information previously only in `title` is reachable by tap, keyboard focus, and VoiceOver on iPhone/iPad; hover tooltips remain optional extras; no new targets under 44px |
| **P3-02** | `src/pages/ReaderPage.tsx:1931-1935` | Add an invisible horizontal hit expander (`::after` with negative inline insets or `min-w-11` in study mode) to single-Hanzi tokens, balancing so adjacent expanders do not make neighbours unreachable; verify at 20/22/26px font sizes | S | Single-Hanzi token hit width ≥44px (measured via pseudo-element box) at all three font sizes; adjacent tokens remain individually tappable in mid-sentence; line layout density is visually unchanged; VoiceOver unaffected |
| **P3-03** | `src/index.css:1-2`, `:222-229`; `package.json:27` | Define one hover contract: either add `@custom-variant can-hover (@media (hover: hover) and (pointer: fine));` and migrate custom/Tailwind hover usage consistently, or relax custom CSS to `(hover: hover)`; never use hover to gate information (P1-02) | S | On iPad + Magic Keyboard trackpad and with finger-only input, hover styling applies consistently across `hover-lift` cards and Tailwind `hover:`/`group-hover:` controls; no sticky hover after tap on touch-only iPhone/iPad |
| **P3-04** | `src/index.css:208-220` | Extend press feedback to anchors: `a[href]:active { transform: scale(0.97); }` with the same `transition: transform 120ms var(--ease-out)`, and disable under `prefers-reduced-motion: reduce` | S | Bottom-nav links, More-sheet link rows, sidebar links and inline links show the same press feedback as buttons; Reduce Motion removes the transform; focus-visible ring still visible |
| **P3-05** | `DiagnosticPage.tsx:578`, `:998`; `HanziLabPage.tsx:1884`; `BookSeriesShelf.tsx:109`; plus `text-[0.6875rem]` metadata labels across `Layout.tsx`, `ReviewPage.tsx`, `QuizPage.tsx`, `WorkshopPage.tsx`, `DiagnosticPage.tsx`, `HanziLabPage.tsx` | Raise the four `text-[0.625rem]` (10px) badges to at least `text-[0.6875rem]`/`text-xs`; prefer `text-xs leading-snug` for metadata; use `rem` sizes so zoom scales; verify Dynamic Type/200% zoom | S | No text below 11px equivalent at default zoom; metadata remains legible at 200% zoom and mid accessibility Dynamic Type sizes; no clipped badges in tight rows at 320px |

**Phase 4 exit gate:** §8.4 and §8.8 pass for all P3 rows; a final sweep with Probe B shows zero sub-44px targets and zero unlabeled icon buttons; `prefers-reduced-motion`, `prefers-reduced-transparency`, and `prefers-contrast: more` still produce the expected rendering.

### 9.1 Sequencing, dependencies and regression guardrails

1. **Phase 1 → Phase 2 order is mandatory for P0-02/P0-03/P1-03.** Introduce the safe-area and sticky-offset custom properties once in Phase 1; Phase 2's keyboard hook (`--kb-inset`) builds on the same `<main>` padding system. Do not add keyboard padding ad hoc inside individual pages.
2. **P0-01 and P1-07 share the shell-mode decision.** If Phase 1 implements the height-aware sidebar gate, Phase 2 turns it into the full `compact`/`medium`/`regular` mode system with a user-controlled collapse toggle and persisted state. Land them in the same release train to avoid a second shell rewrite.
3. **P1-05 and P3-02 both use hit expanders.** Build the `IconButton`/hit-expander pattern once (Phase 2) and apply it to Reader tokens in Phase 4; test neighbouring targets with Probe B to ensure expanders never overlap other targets' hit boxes.
4. **P1-04 and P1-05 overlap on input heights.** Change field props (`min-h-11`, hints, labels) in one pass per file to avoid editing the same inputs twice.
5. **P1-08 and P2-01/P2-02 touch the same PWA shell.** Verify the update banner after both phases; it must not cover the Reader pill on the narrower Split widths (P0-04 fix) or reappear during focus mode (P1-03/P2-02).
6. **Regression guardrails to run after every phase:**
   - Probe A/B/C in §8.1 on the eight-state matrix (iPhone portrait, landscape, portrait+keyboard; iPad portrait, landscape, Slide Over `~320`, 1/2 Split `~678`, 2/3 Split `~908`).
   - `git diff --stat` review per phase, plus the repository's existing typecheck/unit/e2e build commands (no new runtime dependencies required for any phase; P1-06 drag can use native pointer events; P1-03 uses `visualViewport`; P2-01 adds static PNG assets only).
   - Manual smoke of the Daily Study-Flow rows in §5.9 with screen recording for before/after evidence.
   - Safari (non-standalone) re-check of the same matrix to ensure the fixes degrade cleanly when `env(safe-area-inset-*)` values are `0px` and the status-bar layout differs.
7. **Definition of done for the audit:** all 28 findings closed with the §8 evidence attached; Probe B reports zero sub-44px visible targets (all 59 rows in §6.1 fixed); Probe C matches §6.2; Phase 1–4 gates signed off; scorecards re-scored. **Target after Phase 1–2:** iPhone ≥ 18/24, iPad ≥ 17/24, Impeccable ≥ 15/20. **Target after Phase 3–4:** iPhone ≥ 21/24, iPad ≥ 20/24, Impeccable ≥ 18/20. (Targets are goals, not current measurements; current scores are `10/24`, `9/24`, and `9/20` in §2.3–§2.4.)

---

*End of audit. All citations were verified against `zhongwen5-studio` at commit `2e8b0fc` and the local HIG references listed in §1.3; no application source, configuration, or test files were modified in producing this report.*
