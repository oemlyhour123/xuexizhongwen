import {
  AudioLines,
  BookMarked,
  BookOpen,
  Brain,
  CheckCircle2,
  ClipboardCheck,
  FlaskConical,
  GraduationCap,
  Headphones,
  Layers,
  Lightbulb,
  ListChecks,
  Mic,
  Microscope,
  ShieldAlert,
  Sparkles,
  SpellCheck,
  SquarePen,
  Target,
  Volume2,
} from 'lucide-react';
import { useMemo, useState } from 'react';

type Severity = 'high' | 'medium' | 'low';

interface EvidenceCard {
  title: string;
  source: string;
  applied: string;
  icon: typeof Brain;
}

interface AuditFix {
  area: string;
  finding: string;
  change: string;
}

interface Limitation {
  id: string;
  category: string;
  title: string;
  severity: Severity;
  detail: string;
  mitigation: string;
  icon: typeof Volume2;
}

const EVIDENCE_CARDS: EvidenceCard[] = [
  {
    title: 'Retrieval practice & the testing effect',
    source: 'Roediger & Karpicke (2006); Karpicke & Roediger (2008)',
    applied:
      '17 scored quizzes (12 lessons + 4 unit reviews + final) require active recall before revealing answers, then give immediate corrective feedback and explanations.',
    icon: Target,
  },
  {
    title: 'Spaced repetition with FSRS',
    source: 'Free Spaced Repetition Scheduler (FSRS v6 via ts-fsrs); target retention 0.88',
    applied:
      'Daily review queue with backlog smoothing, sibling burying, per-card stability/difficulty, and a Four Strands balance tracker so flashcards do not crowd out reading and output.',
    icon: Brain,
  },
  {
    title: 'Comprehensible input & narrow reading',
    source: 'Krashen (1982); Nation (2007) Four Strands',
    applied:
      'Four registers per lesson (main text, dialogue, reading, adult dialogue), adaptive Pinyin hiding, tap-to-gloss tokens, and reading-while-listening audio for every sentence.',
    icon: BookOpen,
  },
  {
    title: 'Bimodal input: reading while listening',
    source: 'Dual coding & orthography–phonology mapping research',
    applied:
      'A token-level karaoke “running box” tracks the spoken word during audio playback, paired with A-B sentence loop and a shadowing recorder for fluency practice.',
    icon: AudioLines,
  },
  {
    title: 'High-variability phonetic training (HVPT)',
    source: 'Logan, Lively & Pisoni (1997)',
    applied:
      'Voice A (female) / Voice B (male) switching, tone-shifted Pinyin distractors in quizzes, listening-discrimination items, 24-polyphone context trainer, and 30 look-alike pairs.',
    icon: Headphones,
  },
  {
    title: 'Output, noticing & corrective feedback',
    source: 'Swain (1995) Output Hypothesis; Schmidt (1990) Noticing Hypothesis',
    applied:
      '造句 coach with a rule-cited offline linter, optional AI Coach, saved 造句 notebook, and post-quiz explanations that highlight why an answer was wrong.',
    icon: SquarePen,
  },
  {
    title: 'Orthographic awareness & character structure',
    source: 'Phonetic–semantic component instruction; stroke-order research',
    applied:
      'Hanzi Lab stroke animation, component roles, etymology notes, compound words, and contrast drills for look-alikes and polyphones — all backed by offline stroke JSON.',
    icon: Layers,
  },
];

const AUDIT_FIXES: AuditFix[] = [
  {
    area: 'Audio-text synchrony',
    finding:
      'The Reader only highlighted the whole sentence article during playback; learners had no visual cue for which word was being spoken.',
    change:
      'Added a translucent jade “running box” that glides between spoken tokens using Web Speech boundary events plus a monotonic timing fallback, with auto-scroll and a reduced-motion override.',
  },
  {
    area: 'Assessment & feedback loop',
    finding:
      'Review drills were unscored one-off widgets and there were no per-lesson quizzes, so progress could not be measured or revisited.',
    change:
      'Built a scored quiz engine and Quiz Studio: 17 auto-generated quizzes, progress bar, hints, immediate feedback, explanations, skill breakdown, results review, and saved attempt history.',
  },
  {
    area: 'Keyboard & screen-reader accessibility',
    finding:
      'No consistent visible focus ring existed, and several toggle buttons lacked state semantics; quiz feedback needed live-region announcement.',
    change:
      'Added a global `:focus-visible` seal outline, `aria-pressed` / `aria-current` / `aria-expanded` states, `aria-live` feedback, and a labelled progress bar.',
  },
  {
    area: 'Motion preferences',
    finding:
      'Press-scale and karaoke transitions ignored `prefers-reduced-motion`, which can cause discomfort for motion-sensitive users.',
    change:
      'Added reduced-motion overrides: no running-box glide, no quiz fade-in, no press scale, and instant scrolling.',
  },
  {
    area: 'Touch ergonomics & mobile density',
    finding:
      'Reader playback controls were short (py-1) touch targets, and adding two more tabs risked crowding the 6-column mobile bottom nav.',
    change:
      'Gave primary quiz actions, answer tiles, and Reader playback controls a 44px minimum height, made quiz options full-width rows, compacted mobile nav to an 8-column grid with 52px targets and aria-labels, and kept inputs at 16px to prevent iOS focus zoom.',
  },
  {
    area: 'Information hierarchy & progress feedback',
    finding:
      'Quiz-like actions gave no sense of progress, and correct/incorrect states were not visually distinct.',
    change:
      'Added question counter + progress bar, distinct correct (jade) / incorrect (seal) option states, a score ring, and score-tone labels.',
  },
  {
    area: 'Discoverability',
    finding:
      'New quiz features would be easy to miss if they lived only in one tab.',
    change:
      'Added entry points in the sidebar/mobile nav, Dashboard header, Reader lesson header, and each review’s drills header.',
  },
  {
    area: 'Data transparency',
    finding:
      'Quiz attempts would be invisible to the existing backup/restore flow and undocumented for learners.',
    change:
      'Added a Dexie v2 `quizAttempts` table included in JSON export/import, and documented storage limits, privacy, and scoring caveats on this page.',
  },
  {
    area: 'Visual system consistency',
    finding:
      'New surfaces could drift from the rice-paper palette, Kaiti display type, and tone-color semantics.',
    change:
      'Reused existing CSS variables (`--seal`, `--jade`, `--amber`, surfaces) and Kaiti for Hanzi prompts; feedback semantics match the rest of the studio in light and dark themes.',
  },
];

const LIMITATIONS: Limitation[] = [
  {
    id: 'tts',
    category: 'Audio & speech synthesis',
    title: 'TTS quality and voice availability vary by browser and OS',
    severity: 'high',
    detail:
      'Sentence playback first tries pre-rendered files at /audio/{voice}/{audioKey}.mp3. If those are not generated locally, it falls back to the browser’s zh-CN Web Speech voice. Voice availability, pronunciation quality, and even whether a Chinese voice exists differ across Chrome, Edge, Safari, iOS, and Linux; playback rate is clamped to 0.6–1.5×.',
    mitigation:
      'Voice A/B selection, graceful fallback to installed zh-CN voices, and an optional `npm run generate:audio` script for consistent neural MP3s. The Research page lists this so learners do not treat TTS as a pronunciation authority.',
    icon: Volume2,
  },
  {
    id: 'karaoke',
    category: 'Karaoke running box',
    title: 'Running-box timing uses word boundaries when available, otherwise an estimate',
    severity: 'medium',
    detail:
      'Sentence playback loads word-level timing manifests from /audio/timings/{voice}/{audioKey}.json when present. `npm run generate:audio` is written to create those manifests from Edge TTS WordBoundary timestamps, but it needs the optional msedge-tts package, was not run against the live Edge service in this build, and no manifest files are committed yet. Until you generate them, playback falls back to Web Speech `onboundary` offsets or a linear estimate / `currentTime / duration` fraction, which can drift on long sentences, pauses, or Latin text.',
    mitigation:
      'Manifest loading, token alignment, and fallback logic are covered by unit tests; manifests take priority and show a “Word-aligned timing” badge. The generator’s metadata parsing still needs a live run with msedge-tts before relying on exact timing.',
    icon: AudioLines,
  },
  {
    id: 'storage',
    category: 'Data & persistence',
    title: 'Progress lives in this browser profile’s IndexedDB unless you export or sync it',
    severity: 'medium',
    detail:
      'Study records, settings, review logs, 造句 entries, quiz attempts, item flags, and shadowing clips are stored locally via Dexie (schema v3) in one browser profile/device. Clearing site data, private browsing, or switching devices loses progress. There is no automatic cloud sync or scheduled backup; WebDAV sync is manual and opt-in.',
    mitigation:
      'Settings offers plain or passphrase-encrypted JSON backup (PBKDF2-SHA256 + AES-256-GCM) and schema v1/v2 migration on import. Secrets (AI key, WebDAV password) are excluded from exports and never restored from a file. Shadowing audio blobs stay out of JSON backups and WebDAV sync.',
    icon: BookMarked,
  },
  {
    id: 'quiz-generation',
    category: 'Quiz generation',
    title: 'Items and distractors are template-generated, with local calibration only',
    severity: 'medium',
    detail:
      'Questions are deterministically generated from lesson data using seeded shuffles. Retakes rotate across 3 variants that resample items, distractors, and order, but items are still not reviewed by a teacher and difficulty/discrimination statistics are computed only from your own local attempts. Small samples make those statistics unstable, some near-synonym glosses may still be ambiguous, and there is no teacher review screen or cross-learner item bank yet.',
    mitigation:
      'Quiz Studio shows per-item accuracy (p-value) and point-biserial discrimination from saved attempts (discrimination stays empty below 4 attempts), and lets you flag ambiguous items. Flags are stored in IndexedDB and included in backups but are only counted on screen. Integrity tests verify unique options and canonical answers for every variant.',
    icon: ListChecks,
  },
  {
    id: 'grading',
    category: 'Grading',
    title: 'Auto-grading matches normalized strings and Pinyin, not meaning',
    severity: 'medium',
    detail:
      'Typed answers and scrambles are compared after stripping spaces and punctuation. Accepted-answer lists (traditional forms, variants, synonyms) are honored. Typed fill-blank answers also accept Pinyin, but the Pinyin check is strict: Hanzi/Pinyin mixes, malformed or partial tone numbers, mixed tone marks and numbers, and wrong supplied tones are rejected; unmarked Pinyin is still accepted tone-insensitively, and Pinyin is only checked for syllables matching the expected word. Alternative grammatical word orders and unlisted synonyms are rejected. Open rewrites in Workshop are not auto-graded.',
    mitigation:
      'Accepted-answer and per-syllable accepted-Pinyin lists in the data model; the Pinyin parser validates the input format, syllable letters, and any supplied tones, and rejects mixed Hanzi/Latin input. Explanations show the expected form, and Workshop rewrites get a self-check rubric with similarity feedback and explicit human confirmation.',
    icon: SpellCheck,
  },
  {
    id: 'fsrs-bridge',
    category: 'Memory model',
    title: 'The quiz-to-FSRS bridge is simple and scheduler parameters are not fitted',
    severity: 'low',
    detail:
      'Per-question outcomes now update linked FSRS cards: a lexeme missed anywhere in the quiz gets Again and a clean lexeme gets Good. This is a coarse mapping (it does not distinguish question difficulty or partial mastery), and FSRS scheduler parameters still use defaults rather than being fitted to your review history.',
    mitigation:
      'The bridge is on by default and can be turned off in Settings; the results screen reports how many cards were updated. Manual “Add missed words to FSRS” remains for tap-weighting, and the Four Strands tracker credits quiz time.',
    icon: Brain,
  },
  {
    id: 'linter',
    category: '造句 feedback',
    title: 'The offline 造句 linter is rule-based and cannot judge everything',
    severity: 'medium',
    detail:
      'The Tier-1 linter uses pattern rules for common L1 pitfalls (measure words, word order, IME homophones, redundancies, date order, etc.). It does not understand meaning, tone, register, or novel errors, and it can produce false positives or miss ungrammatical sentences that happen not to match a rule.',
    mitigation:
      'Findings expose rule IDs and spans so learners can judge them, saving is never blocked, and a clean lint result is presented as “no known pattern issues” rather than proof of correctness. The optional Tier-2 AI coach gives a second opinion.',
    icon: SpellCheck,
  },
  {
    id: 'ai-coach',
    category: 'Optional AI Coach',
    title: 'AI feedback depends on a third-party API and your own key',
    severity: 'medium',
    detail:
      'The AI 造句 coach is disabled until an endpoint, API key, and model are entered in Settings. When used, the sentence and target word are sent from your browser to that endpoint; the app cannot guarantee the provider’s accuracy, availability, cost, or data handling, and it does not work offline.',
    mitigation:
      'Off by default; the key is stored only in local IndexedDB and never bundled or transmitted anywhere else. All core study features and the offline linter work with the coach left blank.',
    icon: Sparkles,
  },
  {
    id: 'recording',
    category: 'Shadowing recorder',
    title: 'Recordings need microphone permission; ASR hints are optional and rough',
    severity: 'medium',
    detail:
      'Shadowing uses MediaRecorder and getUserMedia, which need a secure context and microphone permission. Clips are saved in IndexedDB and survive reloads unless saving is off or you delete them, but they exist only in this browser profile, count against browser storage quota, and are not included in JSON backups or WebDAV sync. Optional pronunciation hints use the browser Speech Recognition API when supported (mainly Chromium-based browsers); some implementations send audio to a remote speech service, and the LCS similarity score ignores tones and is a rough hint, not a validated pronunciation assessment.',
    mitigation:
      'Save-clips toggle and “Delete all saved recordings” control local persistence (Settings also refreshes an open Reader). The Check pron. button appears only when Speech Recognition exists, reports the recognized text and missing characters, attaches feedback only to a clip recorded in this session, and labels itself as an ungraded ASR hint.',
    icon: Mic,
  },
  {
    id: 'webdav-sync',
    category: 'Backup & WebDAV sync',
    title: 'WebDAV sync is manual, CORS-dependent, and not tested against a live provider',
    severity: 'medium',
    detail:
      'Settings can upload or download one backup file over WebDAV, but it is manual only: upload overwrites the remote file, download replaces local data, and there is no automatic conflict merge or background sync. Browser requests need a CORS-enabled WebDAV endpoint and a URL pointing at an existing/writable file. WebDAV credentials are stored unencrypted in this browser’s IndexedDB, and the flow has only been checked with mocked fetch tests, not against a real WebDAV server.',
    mitigation:
      'Credentials are excluded from backup exports and never restored from imported files; URL validation, HTTP error messages, and optional encrypted payloads are implemented. The WebDAV flow has unit tests for request shape and error handling only — verify it with your own server before trusting it.',
    icon: BookMarked,
  },
  {
    id: 'compatibility',
    category: 'Browser & device support',
    title: 'Feature availability varies across browsers and operating systems',
    severity: 'medium',
    detail:
      'The app relies on Web Speech (speechSynthesis + boundary events), MediaRecorder, IndexedDB, and modern CSS (`color-mix()`). Safari/iOS may require a direct user gesture before audio, may expose different voices, and may omit boundary events. Very old browsers may not support every feature.',
    mitigation:
      'Explicit user-gesture playback buttons, capability detection for recording, speech recognition, and timing manifests, timed fallbacks when boundary events are absent, graceful visual fallbacks, and reduced-motion support. Offline assets cover Hanzi stroke data.',
    icon: Microscope,
  },
  {
    id: 'scope',
    category: 'Curriculum scope & content',
    title: 'Coverage is Book 5 plus a prereq bridge, with authored study notes',
    severity: 'low',
    detail:
      'The corpus covers Zhongwen Book 5 (12 lessons, 4 unit reviews, final review) and a 597-entry Books 1–4 prerequisite catalog. Glosses and explanations are English-medium; example sentences and grammar notes are authored study summaries aligned to lesson themes rather than page scans or official textbook reproductions. Nine rare glyphs lack stroke data in hanzi-writer-data and cannot animate.',
    mitigation:
      '`npm run verify` checks corpus counts, pinyin/tone mappings, and review banks; Hanzi Lab communicates unavailable stroke data; learners should pair the studio with their licensed textbook and teacher guidance.',
    icon: GraduationCap,
  },
  {
    id: 'validity',
    category: 'Assessment validity',
    title: 'Quizzes are formative retrieval practice, not standardized exams',
    severity: 'low',
    detail:
      'Scores reflect performance on auto-generated practice items from this app. They are not normed, not comparable across different quizzes or learners, and repeated attempts benefit from item familiarity. A high score is evidence of recall on these items — not a substitute for teacher assessment or formal proficiency testing.',
    mitigation:
      'Scores are framed as formative feedback with skill breakdowns and explanations; the results screen emphasizes reviewing misses rather than ranking; the research page states this limitation explicitly.',
    icon: FlaskConical,
  },
];

const ROADMAP: Array<{ title: string; text: string; status: 'done' | 'partial' }> = [
  {
    title: 'Word-boundary karaoke timing',
    status: 'partial',
    text: 'Runtime support is implemented and tested: the Reader loads `/audio/timings/{voice}/{audioKey}.json` manifests, aligns words to tokens, and shows a “Word-aligned timing” badge. `npm run generate:audio` is written to request Edge TTS WordBoundary timestamps, but msedge-tts is not installed here, the generator was not run against the live service, and no manifest files are committed. Playback still uses estimated timing until those files exist.',
  },
  {
    title: 'Item review, calibration & variant pools',
    status: 'partial',
    text: 'Retakes rotate across 3 seeded variants (items, distractors, order). Quiz Studio shows per-item accuracy (p-value) and point-biserial discrimination from your local attempts, and missed items can be flagged. There is no teacher review screen, flag-management workflow, or cross-learner calibration yet.',
  },
  {
    title: 'Smarter response grading',
    status: 'done',
    text: 'Typed fill-blank answers accept Pinyin with or without tone marks/numbers and honor accepted-answer/synonym lists on all question kinds. The Pinyin parser rejects mixed Hanzi/Latin input, malformed or partial tone numbers, and wrong supplied tones. Workshop rewrites show similarity feedback plus a self-check rubric that requires explicit human confirmation.',
  },
  {
    title: 'Two-way FSRS bridge',
    status: 'done',
    text: 'Quiz outcomes map to linked FSRS cards (missed lexeme → Again, all-correct lexeme → Good) with an opt-out toggle in Settings; the results screen reports how many cards were updated. The mapping is coarse and scheduler parameters are still defaults.',
  },
  {
    title: 'Pronunciation feedback & saved recordings',
    status: 'done',
    text: 'Shadowing clips persist in IndexedDB (Dexie v3) with a save toggle and a delete-all control that refreshes an open Reader. A Check pron. button uses the browser Speech Recognition API when supported and reports a rough LCS similarity hint with missing characters; it is not available in every browser and may use a remote speech service.',
  },
  {
    title: 'Portable backup & sync',
    status: 'partial',
    text: 'PBKDF2-SHA256 + AES-256-GCM encrypted backups, schema v1/v2 migration, secret stripping on export, and optional WebDAV upload/download are implemented and covered by unit/mock tests. WebDAV is manual (overwrite/replace, no merge), needs server CORS, and has not been tested against a live provider.',
  },
];

const SEVERITY_META: Record<Severity, { label: string; className: string }> = {
  high: {
    label: 'High impact',
    className: 'bg-[var(--seal-soft)] text-[var(--seal)] border-[var(--seal)]',
  },
  medium: {
    label: 'Medium',
    className: 'bg-[var(--amber-soft)] text-[var(--amber)] border-[var(--amber)]',
  },
  low: {
    label: 'Low',
    className: 'bg-[var(--jade-soft)] text-[var(--jade)] border-[var(--jade)]',
  },
};

function jumpToSection(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

export function ResearchPage() {
  const [severityFilter, setSeverityFilter] = useState<'all' | Severity>('all');

  const severityCounts = useMemo(() => {
    const counts: Record<Severity, number> = { high: 0, medium: 0, low: 0 };
    for (const item of LIMITATIONS) counts[item.severity] += 1;
    return counts;
  }, []);

  const visibleLimitations = useMemo(
    () =>
      severityFilter === 'all'
        ? LIMITATIONS
        : LIMITATIONS.filter((item) => item.severity === severityFilter),
    [severityFilter]
  );

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--seal)]">
          Research Brief · 研究、UX 审核与局限说明
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
          Research Basis, UX Audit &amp; Honest Limitations
        </h1>
        <p className="text-sm text-[var(--ink-muted)] max-w-3xl leading-relaxed">
          What this studio is built on, what the latest UI/UX audit changed, and where the current
          implementation stops. Zhongwen Book 5 Studio is a local-first formative study tool — not a
          standardized exam or a replacement for a teacher.
        </p>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'research-evidence', label: 'Research basis' },
            { id: 'research-ux-audit', label: 'UX audit applied' },
            { id: 'research-limitations', label: 'Limitations' },
            { id: 'research-roadmap', label: 'Roadmap' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => jumpToSection(item.id)}
              className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { value: EVIDENCE_CARDS.length, label: 'Evidence principles mapped to features', icon: Brain },
          { value: AUDIT_FIXES.length, label: 'UX audit findings fixed in this iteration', icon: ClipboardCheck },
          { value: LIMITATIONS.length, label: 'Limitations documented with mitigations', icon: ShieldAlert },
          { value: 17, label: 'Auto-generated quizzes (12 lessons + 5 reviews)', icon: ListChecks },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4"
            >
              <Icon className="w-4 h-4 text-[var(--seal)]" />
              <div className="mt-2 font-mono text-2xl font-bold">{stat.value}</div>
              <div className="text-[11px] text-[var(--ink-muted)] mt-0.5 leading-snug">
                {stat.label}
              </div>
            </div>
          );
        })}
      </div>

      {/* Research evidence */}
      <section id="research-evidence" className="scroll-mt-24 space-y-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Brain className="w-5 h-5 text-[var(--seal)]" />
            1. Research Basis · 学习科学依据
          </h2>
          <p className="text-sm text-[var(--ink-muted)] mt-1 max-w-3xl">
            Each major feature maps to an established principle from second-language acquisition,
            cognitive psychology, or memory science. Citations are starting points for further
            reading, not claims of a controlled efficacy trial for this app.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {EVIDENCE_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <article
                key={card.title}
                className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-2.5"
              >
                <div className="flex items-start gap-3">
                  <span className="w-9 h-9 shrink-0 rounded-xl bg-[var(--seal-soft)] text-[var(--seal)] flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold leading-snug">{card.title}</h3>
                    <div className="text-[11px] text-[var(--ink-muted)] mt-0.5">{card.source}</div>
                  </div>
                </div>
                <p className="text-sm leading-relaxed text-[var(--ink)]">
                  <span className="font-semibold text-[var(--ink-muted)]">Applied here: </span>
                  {card.applied}
                </p>
              </article>
            );
          })}
        </div>
      </section>

      {/* UX audit */}
      <section id="research-ux-audit" className="scroll-mt-24 space-y-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-[var(--jade)]" />
            2. UI/UX Audit Applied · 界面与体验审核
          </h2>
          <p className="text-sm text-[var(--ink-muted)] mt-1 max-w-3xl">
            Findings come from reviewing every page against the{' '}
            <span className="font-semibold text-[var(--ink)]">ui-ux-pro-max</span> heuristic
            checklist (hierarchy, feedback, consistency, accessibility, motion, touch ergonomics,
            responsive navigation) plus direct inspection of the components.
          </p>
          <div className="mt-2 rounded-xl border border-[var(--amber)] bg-[var(--amber-soft)] px-4 py-3 text-xs leading-relaxed">
            <span className="font-semibold text-[var(--amber)]">Method note: </span>
            the skill’s Python search CLI (<code className="font-mono">scripts/search.py</code>)
            could not run in this environment because Python is not installed. The audit therefore
            applied the skill’s built-in quick-reference rules and manual code review instead of
            querying the local dataset.
          </div>
        </div>
        <div className="space-y-3">
          {AUDIT_FIXES.map((item, idx) => (
            <article
              key={item.area}
              className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <span className="font-mono text-xs text-[var(--ink-muted)]">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  {item.area}
                </h3>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--jade-soft)] text-[var(--jade)] text-[11px] font-semibold">
                  <CheckCircle2 className="w-3 h-3" />
                  Fixed
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                  <div className="text-[10px] uppercase tracking-wide font-semibold text-[var(--ink-muted)] mb-1">
                    Finding
                  </div>
                  <p className="leading-relaxed text-[var(--ink-muted)]">{item.finding}</p>
                </div>
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                  <div className="text-[10px] uppercase tracking-wide font-semibold text-[var(--jade)] mb-1">
                    Change applied
                  </div>
                  <p className="leading-relaxed">{item.change}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Limitations */}
      <section id="research-limitations" className="scroll-mt-24 space-y-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-[var(--seal)]" />
            3. Limitations &amp; Caveats · 局限与注意事项
          </h2>
          <p className="text-sm text-[var(--ink-muted)] mt-1 max-w-3xl">
            Every limitation below is a real constraint of the current build. Each entry explains
            what can go wrong and what is already done to soften it. Impact levels are editorial
            judgments about how much the issue can affect learning.
          </p>
        </div>

        {/* Severity filter */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${LIMITATIONS.length})` },
              { id: 'high', label: `High impact (${severityCounts.high})` },
              { id: 'medium', label: `Medium (${severityCounts.medium})` },
              { id: 'low', label: `Low (${severityCounts.low})` },
            ] as Array<{ id: 'all' | Severity; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSeverityFilter(tab.id)}
              aria-pressed={severityFilter === tab.id}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                severityFilter === tab.id
                  ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                  : 'bg-[var(--surface)] text-[var(--ink-muted)] border-[var(--border)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          {visibleLimitations.map((item) => {
            const Icon = item.icon;
            const meta = SEVERITY_META[item.severity];
            return (
              <article
                key={item.id}
                className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="w-9 h-9 shrink-0 rounded-xl bg-[var(--surface-muted)] text-[var(--ink-muted)] flex items-center justify-center">
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                        {item.category}
                      </div>
                      <h3 className="text-sm font-bold leading-snug mt-0.5">{item.title}</h3>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold shrink-0 ${meta.className}`}
                  >
                    {meta.label}
                  </span>
                </div>
                <p className="text-sm leading-relaxed">{item.detail}</p>
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2.5 text-xs leading-relaxed">
                  <span className="font-semibold text-[var(--jade)]">Mitigation / current status: </span>
                  <span className="text-[var(--ink-muted)]">{item.mitigation}</span>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Roadmap */}
      <section id="research-roadmap" className="scroll-mt-24 space-y-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Lightbulb className="w-5 h-5 text-[var(--amber)]" />
            4. Roadmap — Reducing These Limitations · 改进方向
          </h2>
          <p className="text-sm text-[var(--ink-muted)] mt-1 max-w-3xl">
            Concrete next steps that would directly address the high- and medium-impact limitations
            above.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {ROADMAP.map((step, idx) => (
            <article
              key={step.title}
              className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 sm:p-5 flex gap-3"
            >
              <span className="w-7 h-7 shrink-0 rounded-full bg-[var(--jade-soft)] text-[var(--jade)] font-mono text-xs font-bold flex items-center justify-center">
                {idx + 1}
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold">{step.title}</h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      step.status === 'done'
                        ? 'bg-[var(--jade-soft)] text-[var(--jade)]'
                        : 'bg-[var(--amber-soft)] text-[var(--amber)]'
                    }`}
                  >
                    {step.status === 'done' ? 'Implemented' : 'In progress'}
                  </span>
                </div>
                <p className="text-sm text-[var(--ink-muted)] leading-relaxed mt-1">{step.text}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <div className="rounded-2xl border border-dashed border-[var(--border)] p-4 text-xs text-[var(--ink-muted)] leading-relaxed">
        This page is mirrored in the repository documentation at{' '}
        <code className="font-mono">docs/RESEARCH_AND_LIMITATIONS.md</code>. Corpus integrity is
        checked by <code className="font-mono">npm run verify</code>, and logic tests (including
        timing-manifest, quiz-variant, grading, pronunciation, backup crypto/migration, and FSRS
        bridge tests) run with <code className="font-mono">npm test</code>.
      </div>
    </div>
  );
}
