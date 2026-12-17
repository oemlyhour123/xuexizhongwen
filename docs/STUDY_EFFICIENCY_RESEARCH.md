# Study Efficiency Research — Retrieval Depth, Dual Coding, and HSK Alignment

**Companion to** [`docs/RESEARCH_AND_LIMITATIONS.md`](./RESEARCH_AND_LIMITATIONS.md)
**Scope** zhongwen5-studio (Zhongwen Book 5) benchmarked against [`piansah/Mandarin-WEB-V2`](https://github.com/piansah/Mandarin-WEB-V2)
**Status** Phase 3B research input. No implementation in this document; every recommendation is a specification for later phases.
**Audit date** 2026-12-17
**Audit snapshot** Commit `9c57c49` (HEAD when this audit ran). Every count and source-code line reference in §1–§5 describes that commit; references to `docs/RESEARCH_AND_LIMITATIONS.md` are to its updated companion version. Mid-audit, **uncommitted working-tree changes appeared** from a separate line of work implementing Phase 3B: new `src/components/WordVisualCard.tsx`, `src/components/StrokeQuizCanvas.tsx`, `src/data/wordVisuals.ts`, `src/lib/strokeGrading.ts`, and substantial edits to `src/data/quizBank.ts`, `src/lib/quizEngine.ts`, `src/pages/ReviewPage.tsx`, `src/lib/zaojuLinter.ts`, `src/components/Layout.tsx`, and `src/lib/db.ts`. Those in-progress changes are **not** reviewed, verified, or counted here; §1 describes the audited baseline and every "current state" claim in it should be re-measured once that work lands (the Appendix commands will likewise return different numbers on the post-Phase-3B tree).

---

## 0. Method, and how to distrust this document correctly

Three rules governed this report.

1. **No number is cited that was not recomputed.** Every count in §1 was produced by importing the real TypeScript modules with Node's type stripping and counting the live objects — not by reading the source and adding up by eye. The exact commands are in [Appendix A](#appendix-a--reproducing-every-number). `npm run verify` was also run; its output is reproduced there.
2. **Comparative claims about Mandarin-WEB-V2 come only from its source at `main`.** Files were fetched from `raw.githubusercontent.com` and read; nothing is inferred from its README, screenshots, or reputation. Where the README disagrees with the code, the code wins and the disagreement is recorded (§6.2).
3. **Research citations are used as design motivations, not as proof that this app works.** The existing limitations doc already says this; it applies doubly here. Nothing in §2–§5 has been validated on this app's learners.

A fourth, editorial rule: where the evidence is weaker than the claim it is being used to support, the claim is labelled *plausible* or *untested* rather than stated flatly.

### 0.1 Symbol map (the only names this report relies on)

| Symbol | File | What it actually is |
| --- | --- | --- |
| `QuizQuestionKind` | `src/lib/quizEngine.ts:1` | `'mcq' \| 'true-false' \| 'scramble' \| 'fill-blank'` — the complete type vocabulary of the quiz engine |
| `isAnswerCorrect` | `src/lib/quizEngine.ts:307` | String/Pinyin grader; accepts toneless Pinyin at `:288` |
| `computeItemStats` | `src/lib/quizEngine.ts:390` | p-value + point-biserial, gated at `n >= 4` (`:423`) |
| `pickDistractors` | `src/data/quizBank.ts:61` | Seeded sampler over a global pool; **no** semantic or POS filter |
| `VOCAB_GLOSS_POOL` / `HANZI_CHAR_POOL` | `src/data/quizBank.ts:152,154` | The global pools that `pickDistractors` samples |
| `buildLessonQuiz` | `src/data/quizBank.ts:191` | Six fixed sections → 15 items (14 when a lesson has one key sentence) |
| `buildReviewQuiz` | `src/data/quizBank.ts:406` | Ten optional sections, each `.slice()`-capped |
| `SkillStage` | `src/lib/fsrs.ts:14` | `'recognize' \| 'listen-tone' \| 'cloze' \| 'produce'` |
| `STAGE_ORDER` | `src/lib/fsrs.ts:50` | The stage ladder; `produce` is index 3 |
| `createScheduler` | `src/lib/fsrs.ts:52` | `ts-fsrs` v6 with `generatorParameters(...)` defaults |
| `aggregateQuizOutcomes` | `src/lib/fsrs.ts:299` | Quiz→FSRS bridge: any miss → `Again`, all clean → `Good` |
| `isSingleChar` | `src/pages/ReviewPage.tsx:80` | `lexeme.word.length === 1` — the gate on Stroke Recall |
| `produceMode` | `src/pages/ReviewPage.tsx:64` | `useState<'pinyin' \| 'stroke'>('pinyin')` |
| `lintZaojuSentence` | `src/lib/zaojuLinter.ts:113` | Offline 造句 linter — **22 rule families**; the `ime-homophone` family wraps **12** typo patterns |

---

## 1. Quantitative audit of current limitations

All figures in this section are measured against commit `9c57c49` (see the audit-snapshot note at the top).

### 1.1 Corpus inventory (measured, not estimated)

| Quantity | Value | Source |
| --- | --- | --- |
| Lessons | 12 (4 units × 3) | `curriculum.ts:26–36` |
| Unit reviews + final review | 5 | `BOOK5_REVIEWS.length` (asserted `!== 5` in `scripts/verify-corpus.mjs:151`) |
| `HanziItem` entries | **237** (171 main 生字 + 66 reading-only; 226 distinct characters) | `ALL_HANZI` |
| `HanziItem` with `radical`, `radicalName`, **and** `components` | **237 / 237 / 237** | computed over `ALL_HANZI` |
| Unique radicals across those items | **88** | `new Set(ALL_HANZI.map(h => h.radical)).size` |
| Vocab entries | **195** (192 distinct words) | `ALL_VOCAB` |
| Books 1–4 prerequisite entries | **597** (590 unique characters) | `PREREQS_CATALOG` / `UNIQUE_PREREQ_CATALOG` |
| Addressable FSRS lexemes | **890** | `LEXEME_MAP.size` |
| Distinct characters in Book 5 passages | **835** | `BOOK5_TEXT_CHAR_SET.size` |
| Unique chars across vocab ∪ hanzi | **412** | computed |
| Offline stroke JSON files | **1,570** | `public/hanzi-data/*.json` |
| Missing stroke JSON for Book 5 vocab+hanzi chars | **0 / 412** | computed |
| Look-alike pairs (比一比) | 30 | `BOOK5_LOOK_ALIKES` |
| Polyphones (多音字) | 24 | `BOOK5_POLYPHONES` |

**The structural asymmetry this table exposes.** The corpus knows, for every single character, its radical, its radical name, its component list, its stroke order, and 88 radical families. It knows 30 curated look-alike pairs and 24 polyphones. And yet — as §1.3 shows — **not one quiz item in the twelve lesson quizzes asks about a radical, a component, a stroke, or a look-alike.** The teaching data is roughly an order of magnitude richer than the assessment layer that reads it. That gap, not any missing content, is the central efficiency problem in this build.

### 1.2 Complete quiz inventory (17 quizzes, 266 items)

Generated by importing `ALL_QUIZZES` and counting `question.kind` per quiz.

| Quiz | Total | `mcq` | `fill-blank` | `true-false` | `scramble` |
| --- | --- | --- | --- | --- | --- |
| lesson-1 … lesson-12 (11 of 12) | 15 each | 13 | 2 | 0 | 0 |
| **lesson-3** | **14** | **12** | 2 | 0 | 0 |
| review-1 | 18 | 16 | 2 | 0 | 0 |
| review-2 | 19 | 15 | 0 | 4 | 0 |
| review-3 | 16 | 9 | 2 | 0 | 5 |
| review-4 | 15 | 5 | 2 | 8 | 0 |
| final-review | 19 | 17 | 2 | 0 | 0 |
| **Bank total** | **266** | **217 (81.6 %)** | **32 (12.0 %)** | **12 (4.5 %)** | **5 (1.9 %)** |

Two facts worth separating:

- **Per lesson quiz, 13 of 15 items (86.7 %) are passive four-option multiple choice.** Only 2 items are typed production.
- **Across the whole bank, 81.6 % of all items are MCQ.** The review quizzes diversify somewhat (true/false, 5 scrambles), but the twelve quizzes a learner actually meets week to week are almost entirely recognition.

`lesson-3` has 14 items rather than 15 for a mundane, verifiable reason: its sentence-comprehension section draws from `lesson.keySentences` and `lesson-3` has exactly **one** key sentence, so that section yields 1 item instead of 2 (`quizBank.ts:306–309`). It is not a bug, but it does mean the bank's per-lesson length is not constant, which matters for any future HSK-style scoring that assumes fixed item counts.

### 1.3 What the lesson quizzes structurally cannot ask

`QuizQuestionKind` is a closed union of four members (`quizEngine.ts:1`), and `QuizPage.tsx` has exactly four render branches (`:1223` mcq, `:1276` true-false, `:1314` scramble, `:1373` fill-blank). Therefore the following are not "rare" — they are **unrepresentable**:

| Missing item family | Status | Why it is missing |
| --- | --- | --- |
| Stroke writing (笔画书写) | **0 items** | No `'stroke'` kind; no HanziWriter instance exists anywhere in `QuizPage.tsx` |
| Interactive matching (连线/搭配) | **0 items** | No `'match'` kind. `collocationGroups` are flattened into MCQs (§1.4) |
| Strict 看拼音写汉字 (Hanzi-only grading) | **0 items** in lesson quizzes | The 2 fill-blanks accept Hanzi **or** Pinyin: `acceptedPinyin: [pinyinSyllables(...)]` (`quizBank.ts:299`) and `matchesAcceptedPinyin` returns `true` for toneless input (`quizEngine.ts:288`). A learner can type `chao1shi4` and be marked correct without writing 超市 |
| 连词成句 / 造句 in lesson quizzes | **0 items** | `scramble` is emitted only from `review.scrambles`, and only `review-3` has any (5). No quiz item is graded by `lintZaojuSentence` |
| 偏旁部首 / component analysis in lesson quizzes | **0 items** | Component drills are emitted only from `review.componentDrills` (`quizBank.ts:445`) |
| Listening with deferred audio (exam-style) | 0 items | Every listening item is replayable without limit; `audioText` is a plain button (`QuizPage.tsx:1157–1171`) |

### 1.4 Unit review coverage matrix (the specific holes)

Measured from `BOOK5_REVIEWS`:

| Section | review-1 | review-2 | review-3 | review-4 | final | Emitted into quiz? |
| --- | --- | --- | --- | --- | --- | --- |
| `pinyinDictation` (看拼音写词语) | 8 | 0 | 8 | 8 | 8 | First 2 only (`:411`) |
| `pronunciationMcqs` | 0 | 6 | 0 | 0 | 0 | First 4 (`:429`) |
| `componentDrills` | 7 | 7 | **0** | **0** | 6 | First 3 (`:445`) |
| `collocationGroups` | 2 groups / 10 items | 0 | 1 group / 8 items | 0 | 0 | Flattened to MCQ; first **4** of the concatenated list — all from group 1 (`:462–478`) |
| `typoFixes` | 0 | 6 | 0 | 0 | 0 | First 3 (`:481`) |
| `clozeBanks` | 1 / 8 items | 1 / 10 | 2 / 14 | 2 / 12 | 0 | First 5 total (`:514`) |
| `wordOrderMcqs` | 5 | 0 | 0 | 0 | 4 | First 4 (`:517`) |
| `scrambles` | **0** | **0** | 5 | **0** | **0** | First 5 (`:531`) |
| `trueFalseItems` | 0 | 6 | 0 | 5 | 0 | First 4 (`:559`) |
| `shortPassage` | 0 | 0 | 0 | 4 q | 0 | First 4 (`:564`) |

Three consequences:

1. **review-3 and review-4 have zero component drills**, and review-4 additionally has zero pronunciation, zero typo, zero collocation, zero word-order and zero scramble content. A learner finishing Unit 4 meets a review quiz whose 15 items are 8 true/false, 5 MCQ and 2 dictation — the shallowest assessment in the app, at the point where the corpus is largest.
2. **Only review-3 can ask 连词成句 at all.** The most productive sentence-level retrieval task in the bank exists in exactly one of seventeen quizzes.
3. **Collocation matching never happens.** `collocationGroups` exist in review-1 and review-3, but `buildReviewQuiz` concatenates the groups into a flat item list and keeps only `slice(0, 4)`; each kept item becomes a standalone "Which word completes this collocation?" MCQ whose `options` are every right-hand element of its group (`quizBank.ts:462–478`). In review-1 those four items all come from the first 5-pair group and present **5 options** each; in review-3 they present **8 options** each, and the second review-1 group (another 5 pairs) never reaches a quiz at all. A 5-pair matching grid — one tap per pair, five motor-accurate decisions — becomes four independent "pick the completion" guesses. The pedagogy (paradigmatic + syntagmatic association) is discarded; only the surface form survives.

### 1.5 Distractor quality

Distractors are drawn by `pickDistractors(correct, pool, 3, seed)` (`quizBank.ts:61`), which shuffles the pool with a seeded RNG and takes the first three strings that normalize differently. The pools are global: `VOCAB_GLOSS_POOL` (every gloss in the book), `HANZI_CHAR_POOL` (every character), `TYPO_CHAR_POOL`, `HANZI_PINYIN_POOL`.

Consequences, all observable in the data:

- **No part-of-speech matching.** A verb gloss can be offered against an adverb gloss. A learner can eliminate options on grammatical grounds without knowing the word — the item tests syntax taxonomy, not meaning.
- **No semantic proximity.** Distractors are usually from unrelated lessons. Discriminating 商店 from 大象 requires no fine-grained lexical knowledge; discriminating 商店 from 商场 would.
- **No orthographic proximity for character items.** `HANZI_CHAR_POOL` sampling almost never yields 棵 vs 颗 or 侨 vs 桥 — precisely the pairs the app curates in `BOOK5_LOOK_ALIKES` (30 pairs) and encodes in `zaojuLinter.ts:318–329`.
- **One genuine strength:** Pinyin distractors are *not* random. `buildPinyinOptions` (`quizBank.ts:119`) generates tone-shifted variants via `shiftPinyinTone` before falling back to the pool, so a Pinyin item really does test tone. This is the correct pattern and should be generalised, not replaced.

Net: the MCQ items are **valid but easy**, and their difficulty comes from the learner's uncertainty rather than from the options' design. This is the cheapest available win in the whole roadmap — the pools already contain the ingredients for POS-aware and look-alike-aware sampling.

### 1.6 FSRS review page (`src/pages/ReviewPage.tsx`)

| Observation | Evidence |
| --- | --- |
| Four stages, ladder order `recognize → listen-tone → cloze → produce` | `fsrs.ts:50`; header renders `currentRecord.skillStage` (`ReviewPage.tsx:309`) |
| **Zero visual imagery cues.** No `<img>`, no `imageUrl`, no illustration field anywhere in the review card or in the curriculum types | verified by search across `ReviewPage.tsx`, `QuizPage.tsx`, `HanziLabPage.tsx`, `types/curriculum.ts` — no matches |
| **Stroke Recall is buried.** The stroke canvas mounts only when `skillStage === 'produce'` **and** `produceMode === 'stroke'` **and** `isSingleChar` | `ReviewPage.tsx:114–124` |
| **Default is Pinyin.** `produceMode` initialises to `'pinyin'` and resets to `'pinyin'` on every card change | `ReviewPage.tsx:64`, `:104` |
| **Multi-character words are excluded.** `isSingleChar = lexeme.word.length === 1`, and the mode toggle is rendered only `{isSingleChar && ...}` | `ReviewPage.tsx:80`, `:398` |
| Stroke quiz tolerates 1.2 leniency, hints after 2 misses, then auto-reveals | `ReviewPage.tsx:143–150` |
| Mistake count is captured but **not used to suggest a rating** | `strokeSummary` is display-only (`:147`, `:469–471`) |
| Rating buttons show exact computed intervals — good feedback hygiene | `:531–554` |
| Keyboard: Space flip, 1–4 grade, R audio, P pinyin | `:176–205` |

The design intent behind the `isSingleChar` gate is defensible (HanziWriter renders one character; a word canvas needs sequencing), but the effect is that **the only handwriting path in FSRS is unreachable for the majority of review cards**, and it sits behind the *last* stage of the ladder, so a learner meets it only after three successful recognitions. For a learner whose actual weakness is production, the app defers the remedy until after the evidence that they do not need it.

### 1.7 Assessment alignment

| Capability | Present? | Evidence |
| --- | --- | --- |
| HSK-patterned mock exam | **No** | No page, route, or type mentions HSK anywhere in `src/` |
| Timed exam with countdown | **No** | No exam timer or countdown exists in `src/` (only an audio boundary-estimate timer in `audio.ts:142` and a sync debounce in `App.tsx:89`). Quiz duration is computed at submit and never enforced (`durationSec`, `QuizPage.tsx:371`) |
| 300-point / 100-per-section scoring | **No** | Scoring is `Math.round(correct / total * 100)` (`quizEngine.ts:376`) |
| Deferred feedback (no per-item reveal) | **No** | Feedback is immediate and per-item by design (`checkedIds`) |
| Listening play cap | **No** | `handlePlayAudio` has no counter (`QuizPage.tsx:294`) |
| Speaking section | **No** | Shadowing + ASR exist in Reader/Workshop only |

### 1.8 Remaining structural limits

| Limit | Current state | Impact |
| --- | --- | --- |
| Neural MP3 + word-boundary manifests | Runtime support complete; **no manifests committed**. `generate-audio.mjs` written, `msedge-tts` not installed, never run against the live service | Running box falls back to `onboundary` or a linear estimate |
| F0 pitch-contour feedback | **Absent.** ASR similarity ignores tone (`RESEARCH_AND_LIMITATIONS.md:76`) | Tone production is unassessed despite being the top beginner failure mode |
| Hanzi compound network graph | **Absent.** `compounds` are a flat array per character (`HanziLabPage.tsx:1052`) | No way to see at a glance that 侨 and 桥 share phonetic 乔 while diverging by radical (亻 vs 木), or that 棵/颗 split by radical |
| Printable TianZiGe worksheet | **Absent.** No print CSS or export path | Learners cannot take practice off-screen, which is where handwriting is actually tested |
| FSRS parameters fitted | **No.** `generatorParameters({request_retention, enable_fuzz, maximum_interval})` — every scheduler weight stays at its library default | Intervals are generic, not calibrated to this corpus or this learner |
| Quiz→FSRS bridge | **Coarse.** Any miss → `Again`; all clean → `Good` (`fsrs.ts:299–312`) | A single wrong tone on one item collapses a whole lexeme to a lapse |

---

## 2. Deep dive 1 — FSRS review and word pictures (dual coding and interference)

### 2.1 The theory, stated precisely

**Dual Coding Theory** (Paivio, 1971, 1986) holds that verbal and imaginal information are stored in partly separable but interconnected systems, and that material encoded in both is more retrievable than material encoded in one. The practical corollary is the **picture superiority effect**: pictures are recalled better than words in free recall and recognition (Paivio & Csapo, 1973; Nelson, Reed & Walling, 1976; meta-analytically Mintzer & Snodgrass, 1999), with the advantage concentrated in *nameable, concrete* items.

**Mayer's multimedia principles** (Mayer, 2009) convert this into design constraints, and — critically — into constraints that *limit* imagery:

- **Multimedia principle** — words + relevant pictures beat words alone.
- **Coherence principle** — adding interesting but irrelevant material *reduces* learning. Decorative stock photography is not neutral; it is negative.
- **Redundancy principle** — on-screen text duplicating narration hurts.
- **Spatial/temporal contiguity** — cue and referent must be adjacent in space and time.
- **Signalling** — the cue should point at the thing being learned, not merely coexist with it.

The last three are why "put a picture on every card" is a *worse* design than "put a picture on the cards where the picture is the concept".

### 2.2 The concrete/abstract asymmetry

For a **concrete** noun — 超市, 汽车, 铅笔, 狐狸 — a clean, decontextualised image creates a direct **Concept → L2 form** route. The learner retrieves 超市 from the *thing*, not from the English word "supermarket". That is the whole point: it removes L1 mediation from the retrieval path, which is the mechanism the app's own research table calls "orthography–phonology mapping" but which for vocabulary is better described as **concept-mediated access** (de Groot & Keijzer, 2000; Ellis & Beaton, 1993 — imageability and concreteness predict L2 word learnability).

For an **abstract or functional** word the same move inverts. Consider the items actually present in the Book 5 corpus: 因为, 所以, 极了 (vocab entries) and 虽然, 各种各样 (tokens in lesson text). These have low imageability and low context availability (Schwanenflugel, 1991); their meaning is a *relation*, not a referent. Forcing a picture onto them produces three distinct harms:

1. **Conceptual over-specification.** A photo of two people arguing, labelled 因为, teaches "因为 = the situation in this photo". The learner now has a spurious constraint: 因为 requires visible causation between animate agents. This is a *mislearning*, not a weak cue.
2. **Extraneous cognitive load** (Sweller, 1988; Mayer's coherence principle). The learner must decode the photograph's narrative before reaching the word. That decoding is task-irrelevant processing competing for the same working memory that should hold the target form.
3. **Semantic interference.** A picture that is thematically adjacent to a *different* taught item (a photo of a queue for 所以 that also reads as 然后) strengthens a competitor. In a 192-word corpus with tight topical clustering — Unit 1's three lessons are all commerce, Unit 2's three are all fables — thematic adjacency is the norm, so the interference risk is unusually high here. Picture–word interference is a well-established effect in lexical production (Schriefers, Meyer & Levelt, 1990); the design implication is to keep cues *distinctive within the corpus*, not merely relevant.

The asymmetry, summarised: **imagery is a retrieval route for referential vocabulary and a distractor for relational vocabulary.**

### 2.3 The front/back reveal rule

This is the operative specification, and it is stage-dependent because the *question being asked* differs by stage.

| Stage (`SkillStage`) | Question the learner answers | Visual cue on **front** | Visual cue on **back** | Rationale |
| --- | --- | --- | --- | --- |
| `recognize` (Hanzi → meaning) | "What does this character/word mean?" | **No** | **Yes** | A front image answers the question. Showing a photo of a supermarket next to 超市 converts meaning recall into picture naming. On the back the image confirms and adds the concept route *after* retrieval. |
| `listen-tone` (audio → tones) | "Which tones did you hear?" | **No** (until after first play) | **Yes** | A front image would let the learner identify the word by scene, bypassing tone discrimination entirely. After the first play, the image is a fair confirmation cue. |
| `cloze` (sentence with blank) | "Which word fits?" | **No** | **Yes** | The sentence already supplies context; a front image is a second, competing context. |
| `produce` (gloss → Mandarin) | "Produce the word" | **Yes, for concrete items** | **Yes** | Here the image *is* the prompt: Concept → L2. This is the stage where dual coding pays. |
| Stroke Recall (new, §3.4) | "Write it" | **Yes, for concrete items** | **Yes** + stroke canvas | Same logic: the concept drives the motor form. |

Two refinements that matter more than they look:

- **Listening gate.** `listen-tone` should show the image only *after* the first audio play (a `hasPlayed` flag), otherwise the picture is a semantic shortcut around the very discrimination being tested. This preserves the brief's "show on listening front" while closing the leak.
- **Abstract fallback.** Where `imageability` is low, the "cue" is not an image but a **minimal usage frame**: the target's collocational skeleton with the target masked (e.g. `____ ，我 不 去 。` for 因为; `…… 极了` for 极了). Same slot on the card, same reveal rule, different payload. A frame is a *cue to structure*, which is exactly what a function word needs.

### 2.4 Data model and policy (specification)

Minimum viable addition — no schema migration, since `LexemeEntry` is derived:

```ts
// types/curriculum.ts (proposed, additive)
export interface VisualCue {
  kind: 'image' | 'frame';
  /** image: relative path under /cues/…; frame: the masked pattern */
  ref: string;
  /** Mandatory. Doubles as the a11y label and as the audit trail. */
  alt: string;
  /** 1–5. Gate: image cues only at >= 4. */
  imageability: 1 | 2 | 3 | 4 | 5;
  /** Optional provenance for licensing. */
  credit?: string;
}
```

Policy, in priority order:

1. **Gate on imageability, not on availability.** If a word scores below 4, it gets a frame — even if a stock photo exists. Availability is not relevance.
2. **One concept per image.** No collages, no text in the image (redundancy principle), no faces mid-expression that add a second reading.
3. **Distinctiveness within the corpus.** Reject a cue if it is confusable with any other taught item's cue in the same unit. This is the interference control.
4. **Never on the `recognize` front.** Enforced in code by stage, not by author discipline.
5. **Cue-off check.** Each cue must be *removable*: a card with `cue: null` must still work. Otherwise the cue has become the answer.

### 2.5 How to know whether it worked

The honest answer is that the literature supports the *mechanism*, not this implementation. Proposed measurement, cheap and local:

- **Arms:** concrete-image vs concrete-frame vs no-cue, assigned by lexeme hash so the split is stable across sessions.
- **Primary metric:** first-pass accuracy at `produce` (the stage where the cue is on the front), not at `recognize`.
- **Guard metric:** accuracy on a **cue-removed** retest after 7 days. If the image arm wins on the cued test but loses on the uncued retest, the cue is a crutch and should be demoted to the back.
- **Interference metric:** error rate on the *other* items in the same unit. If cues help the cued word and hurt its neighbours, coherence is violated.

---

## 3. Deep dive 2 — writing strokes during FSRS review: good or not?

### 3.1 Verdict first

**Handwriting is the highest-value production task in the app and the worst possible default for every card.** Both halves of that sentence are load-bearing.

- As a **targeted, opt-in mode plus a one-tap post-reveal scratchpad**, handwriting is strongly justified by the evidence and directly addresses the app's weakest measured skill.
- As a **mandatory step on every FSRS card back**, it would multiply session time by roughly an order of magnitude, collapse the review queue through fatigue, and — most importantly — **conflate two forgetting curves that decay at different rates**, corrupting the FSRS signal for both.

### 3.2 Why it helps (the handwriting advantage)

- **Motor-orthographic encoding.** Guan, Liu, Chan, Ye & Perfetti (2011) showed that handwriting a Chinese character strengthens orthographic representation more than alphabetic coding (pinyin typing) does, with the advantage appearing in reading and writing measures rather than in phonological ones. Writing is not a slower way to view a character; it is a *different* encoding.
- **Reading depends on writing.** Tan, Spinks, Eden, Perfetti & Siok (2005, *PNAS*) demonstrated that in Chinese, reading skill is tied to writing circuitry — behavioural and imaging evidence that writing experience shapes reading networks. This is the strongest available argument that a recognition-only review loop is incomplete for Chinese specifically, not merely for output.
- **Handwriting beats passive animation in CFL learners.** Xu, Chang, Zhang & Perfetti (2013, *Foreign Language Annals*) compared handwriting, animated viewing, and radical knowledge in character learning for Chinese-as-a-foreign-language learners; handwriting produced the best outcomes. This is directly relevant: the app already has HanziWriter animation (`HanziLabPage.tsx:186`), and the evidence says animation alone is the weaker treatment.
- **Fine radical discrimination.** The corpus curates exactly the pairs this protects: 棵/颗 (木 tree vs 页 head/page; tree vs grain), 侨/桥 (亻 person vs 木 wood; overseas Chinese vs bridge). `zaojuLinter.ts:318–329` (棵/颗) and `:89–94` (华桥→华侨) already encode these as errors. Writing the radical by hand is the only task that forces the discrimination at production speed. Recognition items can be solved by whole-shape familiarity.
- **Character amnesia (提笔忘字).** The widely documented Chinese phenomenon of being unable to write a character one can read fluently (see Mair's *Language Log* commentaries on 提笔忘字) is precisely the failure mode a recognition-only SRS produces. A learner who has only ever tapped options is training the skill that decays slowest and testing the one that decays fastest.

### 3.3 Why forcing it on every card backfires

**(a) Time per card, measured against the app's own budget.**

| Task | Realistic time | Source of estimate |
| --- | --- | --- |
| 4-option recognition tap | 3–5 s | Typical MCQ latency; the app's `elapsedSec` floor is 2 s (`ReviewPage.tsx:162`) |
| Typed Pinyin (current `produce`) | 8–15 s | 1–3 syllables + tone digits |
| Handwriting a 1-character word, HanziWriter quiz | 20–30 s | 8–15 strokes at ~2 s each with correction |
| Handwriting a 2–3 character word, sequential | 40–75 s | 2–3 characters, plus per-character retries |

The queue config is `maxReviewsPerDay: 60`, `newPerDay: 12` (`fsrs.ts:44–48`). At 4 s/card, 60 reviews ≈ 4 minutes. At 30 s/card, the same queue is 30 minutes. That is a **5–10× blow-up** — not a marginal cost. And FSRS's own logic punishes the failure mode: an abandoned queue produces overdue backlog, which the app handles by pausing new cards (`fsrs.ts:226–230`), which in turn stalls progress. The scheduler would be doing exactly what it was designed to do, against a learner who is now avoiding the app.

**(b) Two forgetting curves, one rating.** Recognition stability and motor-production stability are not the same memory. A learner can hold 侨's meaning and reading for months while being unable to produce the strokes after three weeks — and vice versa. If a single 4-way rating is asked after a handwriting attempt, the rating describes *the motor trace*, and FSRS then schedules the *recognition* card using that number. The recognition interval becomes too short (wasted reps) or the motor interval too long (silent decay). `ts-fsrs` models one memory per card; the fix is either separate cards or a rating that is explicitly about the recognition question, with stroke performance recorded as a separate signal.

**(c) The standards themselves separate the two.** HSK 3.0's syllabus quantifies recognition and handwriting as distinct quotas, and the gap widens with level:

| HSK 3.0 band | Cumulative words | Characters — recognition | Characters — handwriting |
| --- | --- | --- | --- |
| 1 | 300 | 246 | 0 |
| 2 | 500 | 371 | 100 |
| **3** | **1000** | **655** | **250** |
| 4 | 2000 | 1096 | 400 |
| 5 | 3600 | 1527 | 550 |

At Band 3 the standard asks a learner to *recognise* roughly 2.6× as many characters as they must *write* (655 vs 250). An SRS that demands handwriting on every card inverts that ratio by design. The standards are telling us the intended proportion; the app should match it, not fight it.

**(d) It is the fourth rung, not the first.** The app's own ladder (`STAGE_ORDER`, `fsrs.ts:50`) already encodes a defensible sequence. Making stroke production a mandatory *back* on `recognize` cards would collapse the ladder into a single overloaded step — and would do so at the exact moment (`recognize`) when the learner has the least support.

### 3.4 Recommended hybrid architecture

**Layer 0 — unchanged.** Fast recognition, listening, cloze and Pinyin production stay the high-throughput default. Nothing in the default path gets slower.

**Layer 1 — Quick Stroke Scratchpad (one tap, post-reveal, zero friction).**

On the **Answer back**, beside the existing reveal content (`ReviewPage.tsx:493–528`), add a collapsed affordance: `✍ 写一写`. Tapping expands a 120 px single-character canvas pre-loaded with the **first character** of the word (or the whole word when length is 1). It is:

- **Optional and ephemeral** — no rating, no persistence, no queue effect. Skipping it costs one glance.
- **Auto-clearing** — on collapse, the canvas resets; no state to manage.
- **Immediately useful after a lapse** — this is the moment motor reinforcement is cheapest, because the learner has just failed and the correct form is on screen (temporal contiguity).
- **Non-blocking** — grading buttons remain enabled while the canvas is open.

Cost: one extra icon on the back. Benefit: the app's single most under-practised skill gets a home at the exact moment it is most valuable, for learners who want it, without touching the queue for learners who do not.

**Layer 2 — Stroke Recall Mode (书写复习), opt-in, its own queue.**

- **Sequential multi-character canvas.** Adopt the pattern verified in Mandarin-WEB-V2's `tulis/[id]` page (§6.2): the word is written **character by character in one canvas**, with a per-character progress indicator and a stroke counter. This removes the `isSingleChar` restriction (`ReviewPage.tsx:80`) that currently blocks 2+ character words — which is most vocabulary.
- **Mistake tolerance.** A word-level tolerance constant (Mandarin-WEB-V2 uses `WORD_MISTAKE_TOLERANCE = 3`) separates "clean" from "struggled" without requiring perfection. Per-character and per-word mistake counters must be kept separately, exactly as that implementation does, so a learner who fumbles one character is not marked as having failed the word.
- **Strict mode.** Optional toggle: hide the outline and reset the current character after 3 consecutive mistakes on one stroke. This is a *production-exam* simulation, appropriate for HSK 3.0 writing tasks and inappropriate as a default.
- **Mistake-calibrated rating suggestion.** The app already captures `summary.totalMistakes` (`ReviewPage.tsx:147`) and discards it. Instead:

| Attempt outcome | Suggested rating | Shown as |
| --- | --- | --- |
| 0 mistakes | **Easy** | "Clean — suggested: Easy" |
| ≤ tolerance, no hints | **Good** | "Good — suggested: Good" |
| Needed a hint, or > tolerance | **Hard** | "Struggled — suggested: Hard" |
| Strict-mode reset / abandoned | **Again** | "Reset — suggested: Again" |

The suggestion is **advisory, never automatic**: the learner still presses one of the four buttons. This preserves learner agency, keeps the FSRS input human, and — crucially — keeps the rating attached to a *handwriting attempt the learner chose to make*, so the conflation problem in §3.3(b) is contained to cards the learner has explicitly opted into.

- **Queue discipline.** Stroke Recall Mode draws from the same due set but is capped separately (e.g. 10 words/day), never blocks the recognition queue, and is excluded from `maxReviewsPerDay`. Otherwise one enthusiastic session creates a backlog that pauses new cards.

**What NOT to do.** Do not make stroke recall mandatory on `produce`. Do not rate the recognition card from a stroke attempt on a *different* card. Do not persist scratchpad strokes as evidence of mastery.

### 3.5 Acceptance criteria

1. Default review path shows no new required interaction (measured: median card time unchanged within ±10 %).
2. Scratchpad opens in ≤ 1 tap and never blocks grading.
3. Stroke Recall Mode supports words of length 1–4 with sequential per-character writing.
4. Mistake counters (per-stroke consecutive, per-character, per-word) are independent and exposed to the rating suggester.
5. Rating suggestions match the table in §3.4 for all four outcomes, with unit tests over synthetic mistake sequences.
6. Strict mode resets only the current character, never the whole word.

---

## 4. Deep dive 3 — upgrading quizzes for retrieval depth

### 4.1 The retrieval-effort spectrum

The testing effect is not uniform; its size tracks **retrieval effort**, provided the retrieval succeeds (Pyc & Rawson, 2009; Bjork & Bjork, 2011, "desirable difficulties"; Karpicke & Roediger, 2008). Recognition among four options is the *lowest*-effort form of retrieval that still counts as retrieval. Production is the highest. The app currently occupies the bottom of the spectrum and calls it a quiz.

| # | Task | Retrieval demand | Motor demand | Grading difficulty | Corpus already supports it? |
| --- | --- | --- | --- | --- | --- |
| 1 | Recognition MCQ (4 options) | Low | Tap | Trivial (string) | **Yes — 217 items exist** |
| 2 | Interactive matching (n pairs) | Low–mid | Tap × n | Trivial (pair ids) | **Yes — 18 collocation pairs, 30 look-alike pairs, 24 polyphones** |
| 3 | Strict 看拼音写汉字 (Hanzi only) | Mid–high | Type | Mid (exact Hanzi) | **Yes — 8 review dictation items exist today (among 32 fill-blanks), but accept Pinyin** |
| 4 | 偏旁部首 structural analysis | Mid | Tap/type | Trivial (radical string) | **Yes — 237 items with radical + components, 88 radicals** |
| 5 | 连词成句 syntax assembly | High | Tap × n | Trivial (canonical string) | **Partially — 5 scrambles in review-3 only** |
| 6 | Multi-char 笔画手写 | High | Draw | Mid (HanziWriter summary) | **Yes — 1,570 stroke files, 0 gaps** |
| 7 | Linter-checked 造句 | Highest | Type | Heuristic (`lintZaojuSentence`) | **Yes — 22 rule families, 12 homophone patterns inside `ime-homophone`** |

The ordering is also a **cost** ordering for the learner, which is why the recommendation is to add depth *in this order* but to keep the cheap tiers as the volume layer. A bank that is 100 % tier-6 items would be as badly designed as one that is 100 % tier-1.

### 4.2 The five additions

Each is specified as a new `QuizQuestionKind` value plus a grading rule plus a data dependency. All five are **additive**: existing items and variants keep working.

**Addition 1 — `stroke` (笔画书写).**

- Prompt: gloss + audio; learner writes in a HanziWriter canvas, character by character for multi-character words.
- Grading: `totalMistakes` against a per-item tolerance; strict variant requires 0.
- Feedback: stroke-by-stroke replay of the correct order after completion.
- Source: any lexeme whose characters all have stroke JSON — verified **412/412** covered.
- Why it belongs in quizzes and not only in review: a quiz has a *score*, and handwriting is the one skill where learners systematically overestimate themselves.

**Addition 2 — `match` (连线/搭配).**

- Prompt: two columns (left: 4–5 prompts, right: 4–5 shuffled responses), tap-to-pair, pairs lock on correct match.
- Grading: all-or-nothing per item, with partial credit recorded in `bySkill` for diagnostics.
- Source: `collocationGroups` (review-1: 2 groups/10 items; review-3: 1/8) — currently flattened to MCQ; plus look-alike pairs (30) for char↔pinyin↔gloss matching.
- Why: one item exercises 5 associations instead of 4 independent guesses, at lower total time than 5 MCQs. It is the single best effort-per-second addition available.

**Addition 3 — `write-hanzi` (看拼音写汉字, strict).**

- Prompt: Pinyin + gloss; learner types **Hanzi only**. `acceptedPinyin` is deliberately omitted.
- Grading: normalized exact match against `answer` + `acceptedAnswers` (traditional forms, variants). No Pinyin path.
- Optional handwriting input: a "write instead" toggle opens the stroke canvas and accepts completion as a correct answer, so the item does not punish learners who cannot type Chinese.
- Source: the bank's **32 existing `fill-blank` items** are **24 lesson fill-ins** (2 per lesson, `quizBank.ts:290–303`) plus **8 review dictations** (2 emitted from each of review-1, review-3, review-4 and final-review, `quizBank.ts:411–426`). The 8 review dictations are already 看拼音写词语 and should become `write-hanzi`; the 24 lesson fill-ins split between 看拼音写词语 and sentence-completion uses. Expansion covers all 192 distinct vocab words.
- Why: the current `acceptedPinyin` fallback (`quizEngine.ts:288`) makes 看拼音写词语 **not actually test writing**. This is the cheapest correctness fix in the roadmap: it is a data change, not an engine change.

**Addition 4 — `scramble` + `zaoju` (连词成句 and linter-graded 造句).**

- `scramble` already exists (`quizEngine.ts:1`) but only review-3 emits it. Extend emission to every lesson's `keySentences` and `mainText`.
- New `zaoju` kind: prompt gives a target word; learner writes a sentence; grading runs `lintZaojuSentence(sentence, targetWord)` (`zaojuLinter.ts:113`).
- Grading rule: **no `error`-severity issues** and target word present → correct. `tip`-severity issues are surfaced but do not fail the item (they are stylistic: punctuation, redundant 的, compound preference).
- Why `tip` must not fail: the linter's own documentation says a clean result means "no known pattern issues", not "correct" (`RESEARCH_AND_LIMITATIONS.md:73`). Failing on style tips would teach learners to distrust the tool.
- Source: **22 rule families** already encode the Book 5 error inventory (measure words, 极了 order, 越来越 redundancy, 因为…但是, 棵/颗, separable verbs, 是…的 placement), including one `ime-homophone` family wrapping **12** typo patterns.

**Addition 5 — `radical` (偏旁部首 structural analysis).**

- Two sub-forms, both already modelled in the data as `componentDrills` with `mode: 'add-radical' | 'extract-radical'`:
  - *Add*: "Which radical do you add to 「X」 to build 「Y」?" (4 radical options)
  - *Extract*: "Which radical do 「X」 and 「Y」 share?" (4 radical options)
- Source: `review.componentDrills` exist for review-1 (7), review-2 (7), final (6) — **and are absent from review-3 and review-4**. Additionally, all 237 `HanziItem`s carry `radical`, `radicalName` and `components`, so lesson-level radical items can be generated mechanically for every lesson, across 88 radical families.
- Why it matters beyond vocabulary: radical knowledge is the transfer mechanism. A learner who knows 木 marks trees can decode 棵/颗, 桥, 松, 桃 without being taught each. This is the highest-leverage item type per unit of authoring effort in the entire corpus.

### 4.3 Smart distractors (POS and look-alike)

Replace the single global-pool sampler with a **tiered distractor strategy**, in priority order, falling back only when a tier is exhausted:

1. **Look-alike / minimal-pair tier** (character items): same radical or shared component, or same Pinyin with different character. Source: `BOOK5_LOOK_ALIKES` (30 pairs) + `components` overlap + `HANZI_PINYIN_POOL` collisions. This is the tier that makes 侨/桥 and 棵/颗 items real.
2. **POS-matched tier** (gloss items): same part of speech, same lesson or unit. Requires adding `pos` to `VocabWord` — a small, additive schema change.
3. **Semantic-neighbour tier**: shared gloss token, same topic tag, or co-occurring in a `collocationGroup`.
4. **Tone-shift tier** (Pinyin items): keep `shiftPinyinTone` (`quizBank.ts:100`) — it already works and is the model for the other tiers.
5. **Global pool**: unchanged, as last resort.

Invariants that must hold (and are already tested for uniqueness): no two options normalize to the same string; the correct answer is present exactly once; no distractor is also in `acceptedAnswers`; no distractor is a substring-equal normalized form of the answer.

**Expected effect.** Difficulty rises without any new content. A learner who currently scores 90 % on recognition MCQs will score lower — and that lower score is *more informative*, because it now discriminates learners who know the word from learners who can eliminate three unrelated glosses.

### 4.4 Bank arithmetic (what the existing corpus can support)

| Addition | Available source items | New items at 1 per source |
| --- | --- | --- |
| `stroke` | 412 unique chars (0 missing JSON) | 412 character items, or ~192 word items |
| `radical` | 237 hanzi × (1 radical + components) | 237+ items across 88 radical families |
| `match` | 18 collocation pairs + 30 look-alike pairs + 24 polyphones | ~72 pair-sets → ~300 pairings |
| `write-hanzi` | 192 distinct vocab words + 8 existing dictations | 200 items |
| `scramble` | 23 lesson `keySentences` (11 lessons × 2 + lesson-3 × 1) + 5 review scrambles | **28 items** |
| `zaoju` | 192 vocab words × 1 prompt | 192 prompts, unlimited attempts |

No new authored content is required for any of these. That is the finding: **the bottleneck is item-type coverage, not corpus size.**

---

## 5. Deep dive 4 — HSK 2.0 (Level 3) and HSK 3.0 (Bands 2–3) alignment

### 5.1 Where Book 5 actually sits

| Measure | zhongwen5-studio (measured) | HSK 2.0 L3 | HSK 3.0 Band 2 | HSK 3.0 Band 3 |
| --- | --- | --- | --- | --- |
| Cumulative vocabulary | **~792 entries** (597 prereqs + 195 Book 5) | 600 words (300 new) | 500 | 1000 |
| Characters, recognition | 237 hanzi entries (226 distinct) + 590 prereq chars (**811 distinct in union**) | 618 | 371 | 655 |
| Characters, handwriting quota | not separated | not separated (10 writing items) | 100 | 250 |
| Grammar | lesson-authored notes + linter rules | L3 grammar list | 148 points | 244 points |

**Conclusion: Book 5 sits between HSK 2.0 Level 3 and Level 4, and squarely at HSK 3.0 Band 3.** Its ~792 cumulative vocabulary entries exceed HSK 2.0 L3's 600 and fall well short of L4's 1200; against HSK 3.0 it clears Band 2 (500) comfortably and lands on Band 3 (1000) as the nearest target. Its 237 explicitly taught characters plus 590 prerequisite characters means recognition coverage is broad relative to its word count — a textbook-shaped profile, not an exam-shaped one.

This matters for honesty: the app is **not** an HSK 3 course. It is a Book 5 course that happens to sit at HSK 3.0 Band 3 for vocabulary volume.

### 5.2 The three-section, 300-point blueprint

Modelled on the **HSK 3.0 Level 3 written-test shape** (Listening 30 / Reading 30 / Writing 10), scored with the familiar **300-point, 180-to-pass** convention from HSK 2.0 Level 3 (three sections × 100, no per-section minimum), with HSK 3.0's Band-3 handwriting quota and sentence-construction task folded into the writing section.

| Section | Points | Items | Time | Item types | Notes |
| --- | --- | --- | --- | --- | --- |
| **听力 Listening** | 100 | 30 | ~23 min | 12 word/picture-choice, 10 short dialogue, 8 passage comprehension | **Audio play capped at 2× in Exam Mode.** Cap is per item, enforced by a counter, and displayed ("1 of 2 plays used") |
| **阅读 Reading** | 100 | 30 | 30 min | 10 cloze, 10 sentence-comprehension, 6 连词成句-ordering, 4 passage | Passage items reuse the `shortPassage` structure already in the review data |
| **书写 Writing** | 100 | 10 | 20 min | 5 写汉字 (handwriting or typed Hanzi, strict), 5 连词成句 | Handwriting via the stroke canvas serves HSK 3.0's 250-character writing quota intent |
| **Speaking** (optional, unscored in v1) | — | 5 | ~7 min | Read-aloud + guided response | Marked *practice only*; the app has no tone-aware scorer (§1.8) |

Note on the shape: 30/30/10 is HSK 3.0 Level 3's written-test item count (Listening 30 q ≈ 23 min, Reading 30 q = 30 min, Writing 10 items = 20 min), not HSK 2.0 Level 3's 40/30/10. The 300/180 scoring rule is retained because it is the pass line learners recognise, and because three 100-point sections is the structure both systems share.

Scoring rules:

- **Section score** = `round(correct_equivalent / items × 100)`, summed to /300.
- **Pass** = **180/300**, with no per-section minimum (matching HSK 2.0 L3's rule).
- **Reported alongside**: per-section raw, per-skill breakdown (reusing `bySkill`), and time-per-item — because the diagnostic value of a mock is in *where* the time went, not only in the total.
- **Countdown timer**: hard limit per section, auto-submit on expiry, with a 5-minute and 1-minute warning. Pausable only in Study Mode.

### 5.3 Study Mode vs Exam Mode (deferred feedback)

| | Study Mode (default) | Exam Mode |
| --- | --- | --- |
| Feedback | Immediate per item + explanation | **None until section submit** |
| Audio replays | Unlimited | **2× cap** |
| Timer | Elapsed only | **Countdown, hard limit** |
| Navigation | Free, can revisit | Forward-only within a section |
| Scoring | Percentage + skill breakdown | **/300 with 180 pass line** |
| FSRS bridge | On (existing behaviour) | **Off** — a mock must not contaminate the review schedule |
| Item flags | Available | Available (post-exam only) |

The Exam-Mode/FSRS separation is not a detail. The existing bridge maps *any* miss to `Again` (`fsrs.ts:299–312`); under exam conditions, where the learner is time-pressured and cannot replay audio, misses are systematically inflated. Feeding those into the scheduler would corrupt intervals for the whole corpus.

### 5.4 The caveat, stated plainly

This is a **formative mock modelled on HSK structure using the Book 5 corpus**. It is:

- **not** an official HSK paper, past paper, or item bank;
- **not** normed — the 180/300 line is borrowed from the real exam's rule, but the difficulty of these items is not calibrated to it;
- **not** equivalent to a CTI/Hanban result, and no score from it should be presented as an HSK level;
- **not** comparable across learners, because the item pool is generated from a single textbook.

The UI must say this on the results screen, not only in the docs. A mock that looks like HSK and is labelled "HSK Mock" without qualification is the single most likely source of user misinterpretation in this entire roadmap.

---

## 6. Deep dive 5 — code-verified benchmark vs `piansah/Mandarin-WEB-V2`

### 6.1 Verification method

Source at `main` was read file by file from `raw.githubusercontent.com`; a shallow clone made during verification resolved `main` to commit `4ec63b23d9f637283b74060258f334dc540cae04` (2026-12-17). That commit is the reference state for the claims below. Where a fact could only be established by absence (e.g. "no images on flashcards"), the absence was checked by searching the component tree for `<img>`, `Image`, and image props.

### 6.2 Verified facts

**Stack.** `package.json`: `next 16.3.2`, `react 19.2.8`, `@supabase/supabase-js 2.112.3` + `@supabase/ssr`, Tailwind 4 (`@tailwindcss/postcss`), `shadcn 4.19.0`, `hanzi-writer 3.7.3`, `tesseract.js 7.0.0`, `jspdf` + `html2canvas-pro` (print/PDF export), `framer-motion`, `recharts`, `sonner`. Indonesian UI throughout (`mudah / ingat / sulit / lupa`, `Segera Hadir`, `Masal`…). README claims HSK 3.0 alignment.

**SRS (`src/lib/srs.ts`).** Customised SM-2, not FSRS:

- Ratings map to quality `0 | 3 | 4 | 5` (`Forgot / Hard / Good / Easy`).
- `DEFAULT_EASE_FACTOR = 2.5`, `MIN_EASE_FACTOR = 1.3`, `MAX_INTERVAL_DAYS = 365`.
- EF updated from the rating *before* the interval; `quality < 3` resets to 1 day and **leaves EF unchanged** (standard SM-2).
- Intervals: rep 0 → 1 day; rep 1 → 3 (q3) / 6 (q4) / 8 (q5); rep 2+ → `interval × 1.2` (q3) / `interval × EF` (q4) / `interval × EF × 1.3` (q5).
- Clamped to `[1, 365]`; dates in local timezone.
- No stability/difficulty model, no desired-retention parameter, no per-card forgetting-curve estimate.

**Flashcards (`flashcard-card.tsx`, `flashcard-settings-modal.tsx`, `use-flashcard-session.ts`).**

- **3-step progressive reveal**, `flip: 0 | 1 | 2`: face 0 = Hanzi only; face 1 = Hanzi + Pinyin; face 2 = detail (Hanzi, Pinyin, meaning, example sentence, optional note). Implemented as `rotateY(0/180/360deg)`.
- **4-way swipe on face 2 only** (`flip === 2`): right = hafal (memorised), left = lupa (forgot), up = sulit, down = ragu.
- **No word pictures.** No `<img>`, no image prop, no illustration field in `SwipeFlashcard`; the only decorative element is a mirrored Hanzi watermark.
- Settings modal exposes auto-play TTS, card order (sequential/shuffle), swipe enable, SRS reset.

**Writing (`src/app/dashboard/practice/tulis/[id]/page.tsx`, `src/components/hanzi-practice-sheet/practice-grid.tsx`).**

- Card type carries `chars: string[]` — the constituent characters of a word, "written sequentially in the same card".
- `WORD_MISTAKE_TOLERANCE = 3`; separate refs for `mistakeRef` (consecutive mistakes on the current stroke), `charMistakesRef` (this character), `wordMistakesRef` (whole word).
- `strictMode`: hides the outline (`outlineColor: transparent`, `showOutline: false`) and **resets the current character after 3 consecutive mistakes on one stroke**.
- Stroke progress counter rendered as `strokeProgress / strokeCount`; per-word "clean" classification is `wordMistakes + charMistakes <= WORD_MISTAKE_TOLERANCE`.
- **Printable TianZiGe worksheet**: `PracticeGrid` renders a 9 × 8 grid of 田字格 boxes (cross + diagonal guides, first column shows a faded guide character), fetching stroke JSON from `https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0/{char}.json` with an in-memory cache and print-safe fixed colours (for `html2canvas`).

**Quiz (`src/lib/quiz-generator.ts`, `practice/quiz/[key]/page.tsx`).**

- Exactly **three** question types: `hanzi-arti`, `pinyin-arti`, `hanzi-pinyin`.
- All are 4-option MCQ; distractors are random other cards (`generateDistractors` / `generatePinyinDistractors`), no POS or look-alike logic.
- Quiz page has **0 `<input>`, 0 `<textarea>`, 0 `<img>`** — pure tap-to-answer.
- No stroke writing, no matching, no sentence construction, no typed production.

**HSK mock (`src/app/dashboard/simulasi-hsk/page.tsx`).**

- A placeholder: banner "**Masih dalam konsep**" and a "**Segera Hadir**" hero. Four aspirational feature cards (standard HSK items, result analysis, recommendations, progress tracking). **No exam logic, no items, no timer, no scoring.**
- Note the mismatch: the README lists "HSK exam simulation" under Features. The code says it does not exist yet.

**Other modules (verified present).**

| Module | Evidence |
| --- | --- |
| Mini-games | `src/components/games/{match-board,snake-board,speedrun-board}.tsx` — MatchBoard (memory flip), SnakeBoard, SpeedrunBoard |
| Hanzi map (compound network) | `src/app/dashboard/peta-hanzi/`, `src/lib/hanzi-map.ts` (`GraphNode`, `GraphEdge`, depth/x/y layout), `components/hanzi-map/hanzi-map-graph.tsx` — an explorable character→word graph rooted at a character |
| Stories | `src/app/dashboard/cerita/[key]/page.tsx`, `src/lib/cerita-progress.ts` |
| Placement onboarding | `src/lib/placement.ts` — level question unlocks 1–5 tiers (`TIER_HSK`: pemula=[1,2], menengah=[3], lanjut=[4], master=[5], fasih=[6]) |
| TTS | `src/lib/tts.ts` — Edge neural voices (`zh-CN-XiaoxiaoNeural` etc.) with Supabase Storage caching, browser `speechSynthesis` fallback, 0.9/0.6/0.4 rates |
| ASR / pronunciation | `src/lib/pronunciation-scoring.ts` — Levenshtein similarity, `PRONUNCIATION_PASS_THRESHOLD = 80`, `scorePronunciation()` with a 0.75-substring tolerance; consumed by `use-flashcard-session.ts` via `SpeechRecognitionLike` |
| OCR | `src/components/ocr-scanner.tsx` — `createWorker("chi_sim", 1, …)`, PSM config |
| Grammar practice | `src/app/dashboard/practice/grammar/[slug]/page.tsx` — **redirects to `/dashboard/flashcard`** (feature removed) |
| PWA | `public/sw.js`, `public/manifest.json`, `src/components/service-worker-provider.tsx`, `src/hooks/use-service-worker.ts` — installable PWA; README states navigation is intentionally not cached (to avoid stale auth redirects) |

**Honest nuance on the HSK 3.0 claim.** The README says "aligned with the HSK 3.0 curriculum", but `src/lib/hsk-badge.ts` renders `HSK 1`…`HSK 6` badges and `src/lib/tier-unlock.ts` groups levels 1–6 into five tiers. Those are HSK 2.0-era level numbers; HSK 3.0's bands 1–9 (with 7–9 merged) are not represented in the shipped code. The alignment is a content-labelling claim, not a structural one.

### 6.3 Comparative table

| Dimension | zhongwen5-studio | Mandarin-WEB-V2 (verified) | Read |
| --- | --- | --- | --- |
| **SRS scheduler** | FSRS v6 (`ts-fsrs`) — stability/difficulty per card, desired retention 0.88, fuzz, 365-day cap, sibling burying, backlog smoothing, 3:1 new/review interleave, **default (unfitted) weights** | Customised SM-2 — quality 0/3/4/5, EF 2.5→1.3, intervals 1 → 3/6/8 → ×1.2 / ×EF / ×EF×1.3, 365-day cap, local-date due | **zhongwen5 wins on model**, loses on fitting. FSRS models forgetting; SM-2 approximates it |
| **Flashcard UX** | Single flip (front → answer), 4 rating buttons with exact interval previews, keyboard shortcuts (Space/1–4/R/P) | **3-step progressive reveal** (Hanzi → +Pinyin → +detail/example), 4-way swipe gestures | **Mandarin-WEB-V2 wins.** The 3-step reveal is a genuine graduated-hint design; zhongwen5's binary flip gives no partial-credit path |
| **Visuals / imagery** | None on cards | None on cards | **Parity at zero.** Neither app uses dual coding (§2) — this is open field for zhongwen5 |
| **Handwriting** | HanziWriter quiz in Hanzi Lab + (single-char only) Stroke Recall at FSRS stage 4; 1,570 offline stroke files; **no print export** | Sequential per-character canvas for multi-char words, `WORD_MISTAKE_TOLERANCE = 3`, strict mode with per-stroke reset, stroke counter, **printable 9×8 TianZiGe worksheet** (jsdelivr CDN) | **Mandarin-WEB-V2 wins on practice design**; zhongwen5 wins on offline data (0 network dependency vs CDN) |
| **Quiz variety** | 4 kinds (mcq / true-false / scramble / fill-blank), 266 items, 6 lesson skills (19 skill labels bank-wide), seeded variants, per-item calibration, explanations, flags | **3 kinds, all MCQ** (hanzi-arti, pinyin-arti, hanzi-pinyin), random distractors, no typed input | **zhongwen5 wins clearly** — more kinds, more items, calibration, explanations |
| **HSK mock exam** | None | **Placeholder** ("Masih dalam konsep / Segera Hadir") | **Parity at zero.** Both advertise nothing usable; whoever builds it first leads |
| **Games** | None | MatchBoard, SnakeBoard, SpeedrunBoard | Mandarin-WEB-V2 wins (motivation layer; low learning density) |
| **Hanzi network** | Flat `compounds` array per character | **Interactive compound graph** (`GraphNode`/`GraphEdge`, depth layout, expandable) | **Mandarin-WEB-V2 wins.** This is a real structural-pedagogy feature |
| **Grammar / output** | 造句 Workshop with offline linter (22 rule families), AI coach (optional), saved notebook, rewrite rubric | Grammar practice route **redirects to flashcards**; no production grader | **zhongwen5 wins decisively.** No competitor feature |
| **Reading / audio** | 4 registers per lesson, token karaoke running box, A-B loop, shadowing recorder, word-timing manifests (runtime ready, files not shipped) | Cerita story sets; TTS with Edge neural voices + browser fallback; no word-level karaoke | **zhongwen5 wins on reading**, Mandarin-WEB-V2 wins on **TTS voice quality** (neural Edge voices cached server-side) |
| **Offline / PWA / sync** | Vite PWA + service worker, `navigator.storage.persist()`, IndexedDB (Dexie v4), encrypted JSON backup, optional Supabase per-record sync, WebDAV; **fully local-first** | Next.js + Supabase (server-authoritative), installable PWA, service worker (navigation not cached); **no offline study** | **zhongwen5 wins.** A learner can study on a plane; Mandarin-WEB-V2 cannot |
| **Placement / onboarding** | Lesson/unit enrolment into FSRS; no level test | Placement test unlocking 1–5 tiers | Mandarin-WEB-V2 wins (minor) |
| **OCR / scanning** | None | Tesseract.js `chi_sim` scanner | Mandarin-WEB-V2 wins (adjacent utility, not core) |
| **Pronunciation feedback** | Browser ASR similarity hint, explicitly ungraded, tone-blind | Levenshtein score with pass threshold 80, also tone-blind | **Parity, both weak.** Neither gives F0/tone feedback |

### 6.4 What zhongwen5-studio should adopt now (Phase 3B) vs defer

**Adopt now — cheap, verified, and within existing data:**

| Item | Why now | Dependency |
| --- | --- | --- |
| Dual-coding cues with the front/back rule (§2.3) | Zero engine change; a data field + stage logic. Closes the "Visuals: 0" parity | Cue authoring + `imageability` gate |
| Quick Stroke Scratchpad on the answer back (§3.4) | ~1 component, no queue effect, immediate motor reinforcement | Existing HanziWriter + offline loader |
| Stroke Recall Mode with sequential multi-char canvas + tolerance + strict mode (§3.4) | Removes the `isSingleChar` block; adopts a design already verified in a working app | Refactor `ReviewPage` stroke path into a word canvas |
| Mistake-calibrated rating suggestions (§3.4) | `totalMistakes` is already captured and discarded | Suggestion table + tests |
| **9-kind quiz engine: existing 4 + `stroke`, `match`, `write-hanzi`, `zaoju`, `radical` (§4.2)** | The corpus already supports all five additions; no new content | `QuizQuestionKind` extension + render branches + grading |
| Strict Hanzi grading for 看拼音写词语 (§4.2, addition 3) | Correctness fix — the current fallback means the task is not testing writing | Data change only |
| POS/look-alike smart distractors (§4.3) | Difficulty without content; reuses `BOOK5_LOOK_ALIKES` | `pos` field on `VocabWord` |
| HSK-pattern mock exam, Study/Exam modes, /300 scoring, 180 pass, 2× audio cap (§5.2) | Nobody has one; the blueprint is fully specified above | Timer, section scorer, deferred feedback |

**Defer to a later phase — real value, disproportionate cost or missing prerequisites:**

| Item | Why defer |
| --- | --- |
| Neural MP3 + word-boundary manifests committed to Git | Requires `msedge-tts`/Azure run + Blob upload; runtime support already exists and degrades gracefully |
| F0 pitch-contour visualizer | Needs audio analysis (pitch tracking) and a tone-aware scorer; browser ASR ignores tones. Without it, a "pitch score" would be pseudo-precision |
| Hanzi compound network graph | High authoring + graph-layout cost; the flat `compounds` array already supports the *learning* need at lower fidelity |
| Printable TianZiGe worksheet export | Genuinely valuable (off-screen handwriting), but needs print CSS + PDF pipeline; the scratchpad and stroke mode come first |
| FSRS parameter fitting | Requires a meaningful review history per learner (hundreds of reviews) before fitting is anything but noise; ship the defaults, collect data, fit later |
| Speaking section scoring | Blocked on the F0 item; ship as unscored practice |

---

## 7. Risk register

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| Cue dependency: learners pass with images, fail without | Medium | Cue-off retest metric (§2.5); cues never on `recognize` front |
| Stroke Recall Mode tanks the review queue | Medium | Separate cap, excluded from `maxReviewsPerDay`, opt-in only |
| Mock exam mistaken for a real HSK result | **High** | Explicit on-screen caveat; never label a score as an HSK level; no "HSK 3 certified" language |
| New item kinds break variant generation | Medium | Existing integrity tests must extend to every new kind and all 3 variants |
| Linter-graded 造句 false positives | Medium | Fail only on `error` severity; expose rule IDs; never block saving |
| Smart distractors make items unfair (ambiguous near-synonyms) | Medium | Enforce the distractor invariants; flag + calibration loop already exists |
| Exam Mode contaminating FSRS | Low but severe | Bridge hard-off in Exam Mode |

---

## 8. References

Design motivations, not efficacy evidence for this app.

- Anderson, M. C., & Neely, J. H. (1996). Interference and inhibition in memory retrieval. In *Memory* (2nd ed.). Academic Press.
- Bjork, E. L., & Bjork, R. A. (2011). Making things hard on yourself, but in a good way: Creating desirable difficulties to enhance learning. In *Psychology and the Real World*. Worth.
- de Groot, A. M. B., & Keijzer, R. (2000). What is hard to learn is easy to forget: The roles of word concreteness, cognate status, and word frequency in foreign-language vocabulary learning and forgetting. *Language Learning, 50*(1), 1–56.
- Ellis, N. C., & Beaton, A. (1993). Psycholinguistic determinants of foreign language vocabulary learning. *Language Learning, 43*(4), 559–617.
- Guan, C. Q., Liu, Y., Chan, D. H. L., Ye, F., & Perfetti, C. A. (2011). Writing strengthens orthography and alphabetic-coding strengthens phonology in learning to read Chinese. *Journal of Educational Psychology, 103*(3), 509–522.
- Karpicke, J. D., & Roediger, H. L. (2008). The critical importance of retrieval for learning. *Science, 319*(5865), 966–968.
- Krashen, S. (1982). *Principles and Practice in Second Language Acquisition*. Pergamon.
- Logan, J. S., Lively, S. E., & Pisoni, D. B. (1997). Training Japanese listeners to identify English /r/ and /l/. *JASA, 102*(3), 1675–1684.
- Longcamp, M., Zerbato-Poudou, M.-T., & Velay, J.-L. (2005). The influence of writing practice on letter recognition in preschool children. *Acta Psychologica, 119*(1), 67–79.
- MacLeod, C. M., Gopie, N., Hourihan, K. L., Neary, K. R., & Ozubko, J. D. (2010). The production effect: Delineation of a phenomenon. *JEP: LMC, 36*(3), 671–685.
- Mair, V. H. (2014). Character amnesia (提笔忘字). *Language Log* commentary series.
- Mayer, R. E. (2009). *Multimedia Learning* (2nd ed.). Cambridge University Press.
- Mintzer, M. Z., & Snodgrass, J. G. (1999). The picture superiority effect: Support for the distinctiveness model. *American Journal of Psychology, 112*(1), 113–146.
- Nation, I. S. P. (2007). The four strands. *Innovation in Language Learning and Teaching, 1*(1), 1–12.
- Paivio, A. (1971). *Imagery and Verbal Processes*. Holt, Rinehart & Winston.
- Paivio, A. (1986). *Mental Representations: A Dual Coding Approach*. Oxford University Press.
- Paivio, A., & Csapo, K. (1973). Picture superiority in free recall: Imagery or dual coding? *Cognitive Psychology, 5*(2), 176–206.
- Pyc, M. A., & Rawson, K. A. (2009). Testing the retrieval effort hypothesis: Does greater difficulty correctly recalling information lead to higher levels of memory? *Journal of Memory and Language, 60*(4), 437–447.
- Roediger, H. L., & Karpicke, J. D. (2006). Test-enhanced learning. *Psychological Science, 17*(3), 249–255.
- Schmidt, R. (1990). The role of consciousness in second language learning. *Applied Linguistics, 11*(2), 129–158.
- Schriefers, H., Meyer, A. S., & Levelt, W. J. M. (1990). Exploring the time course of lexical access in language production: Picture-word interference studies. *Journal of Memory and Language, 29*(1), 86–102.
- Schwanenflugel, P. J. (1991). Why are abstract concepts hard to understand? In *The Psychology of Word Meanings*. Erlbaum.
- Slamecka, N. J., & Graf, P. (1978). The generation effect: Delineation of a phenomenon. *JEP: HLM, 4*(6), 592–604.
- Swain, M. (1995). Three functions of output in second language learning. In *Principle and Practice in Applied Linguistics*. Oxford University Press.
- Sweller, J. (1988). Cognitive load during problem solving: Effects on learning. *Cognitive Science, 12*(2), 257–285.
- Tan, L. H., Spinks, J. A., Eden, G. F., Perfetti, C. A., & Siok, W. T. (2005). Reading depends on writing, in Chinese. *PNAS, 102*(24), 8781–8785.
- Xu, Y., Chang, L.-Y., Zhang, J., & Perfetti, C. A. (2013). Reading, writing, and animation in character learning in Chinese as a foreign language. *Foreign Language Annals, 46*(3), 423–444.
- Ye, W., Su, J., & Cao, Q. (2023). Optimizing spaced repetition schedule by capturing the dynamics of memory. *IEEE Transactions on Knowledge and Data Engineering.* (FSRS; implemented via `ts-fsrs` v6.)
- 中外语言交流合作中心 (2021). 《国际中文教育中文水平等级标准》. Ministry of Education of the PRC. — HSK 3.0 bands, vocabulary and 汉字 recognition/handwriting quotas.
- HSK 3.0 exam structure and Band 2–3 character quotas; HSK 2.0 Level 3 structure and 180/300 pass rule. *Wikipedia*, "Hanyu Shuiping Kaoshi" (structure tables), consulted 2026-12-17.

---

## Appendix A — reproducing every number

All counts were produced by importing the live TypeScript modules. Node's type stripping runs the `.ts` sources directly; no build step, no fixtures.

```powershell
cd D:\01_PERSONNEL\07_CHINESE\04_PROJECTS\zhongwen5-studio

# Corpus verification (also run during this audit)
npm run verify
# → CORPUS VERIFICATION PASSED:
#   - Books 1–4 prerequisites: 597 entries
#   - Book 5 lessons checked: 12 (237 生字 entries, 195 vocab entries)
#   - Tokens verified: 5591 (4474 Hanzi tokens)
#   - Book 5 reviews: 5, 比一比 pairs: 30, 多音字: 24
#   - Critical polyphone locks verified: 13/13

# Per-quiz item counts by kind (§1.2)
node --experimental-strip-types --input-type=module -e "
const {ALL_QUIZZES} = await import('./src/data/quizBank.ts');
for (const q of ALL_QUIZZES) {
  const k = {}; for (const x of q.questions) k[x.kind] = (k[x.kind]||0)+1;
  console.log(q.id, q.questions.length, JSON.stringify(k));
}"

# Hanzi / radical / component coverage (§1.1)
node --experimental-strip-types --input-type=module -e "
const {ALL_HANZI} = await import('./src/data/curriculum.ts');
console.log(ALL_HANZI.length,
  ALL_HANZI.filter(h=>h.radical).length,
  ALL_HANZI.filter(h=>h.radicalName).length,
  ALL_HANZI.filter(h=>h.components?.length).length,
  new Set(ALL_HANZI.map(h=>h.radical)).size);"

# Review drill inventory (§1.4)
node --experimental-strip-types --input-type=module -e "
const {BOOK5_REVIEWS} = await import('./src/data/book5Reviews.ts');
for (const r of BOOK5_REVIEWS) console.log(r.id, {
  dict:(r.pinyinDictation||[]).length, pron:(r.pronunciationMcqs||[]).length,
  comp:(r.componentDrills||[]).length, collocGroups:(r.collocationGroups||[]).length,
  typo:(r.typoFixes||[]).length, scrambles:(r.scrambles||[]).length,
  tf:(r.trueFalseItems||[]).length });"

# Stroke-JSON coverage for every vocab + hanzi character (§1.1)
node --experimental-strip-types --input-type=module -e "
import fs from 'node:fs';
const {ALL_VOCAB, ALL_HANZI} = await import('./src/data/curriculum.ts');
const chars = new Set();
for (const v of ALL_VOCAB) for (const ch of v.word) if (/\p{Script=Han}/u.test(ch)) chars.add(ch);
for (const h of ALL_HANZI) chars.add(h.char);
const missing = [...chars].filter(ch =>
  !fs.existsSync('public/hanzi-data/u'+ch.codePointAt(0).toString(16).toLowerCase()+'.json'));
console.log(chars.size, missing.length);"
# → 412 0

# Stroke file count
(Get-ChildItem public\hanzi-data -File | Measure-Object).Count   # → 1570
```

**Note on Appendix reproducibility.** Outputs quoted above match a run against commit `9c57c49`. The review-drill printout in §1.4 additionally prints `collocGroups`, `typo`, `tf`; `collocGroups` counts groups, not items, so review-1 shows `collocGroups: 2` (10 items total) and review-3 shows `collocGroups: 1` (8 items).

**Note on `lesson-3`.** Its 14-item length is explained by `lesson.keySentences.length === 1`; the sentence-comprehension section at `quizBank.ts:306–309` slices `keySentences` to 2 and gets 1. Confirmed by counting `fillCandidates`/`keySentences` per lesson.

**Note on the Mandarin-WEB-V2 comparison.** Files were read from `https://raw.githubusercontent.com/piansah/Mandarin-WEB-V2/main/<path>`; the shallow clone used for the final cross-checks resolved `main` to commit `4ec63b23d9f637283b74060258f334dc540cae04` (2026-12-17). Claims in §6.2 describe that snapshot; a later upstream refactor could invalidate them. Re-verify before implementing against them.
