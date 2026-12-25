import { lintZaojuSentence, type LintIssue } from './zaojuLinter.ts';

export type QuizQuestionKind =
  | 'mcq'
  | 'true-false'
  | 'scramble'
  | 'fill-blank'
  | 'matching'
  | 'pinyin-to-hanzi'
  | 'stroke'
  | 'zaoju';

export interface MatchingPair {
  id: string;
  left: string;
  right: string;
  leftSub?: string;
}

export type HskSection = 'listening' | 'reading' | 'writing';

export interface HskSectionScore {
  section: HskSection;
  correct: number;
  total: number;
  scaled100: number;
}

export interface HskScoreBreakdown {
  listening: HskSectionScore;
  reading: HskSectionScore;
  writing: HskSectionScore;
  total300: number;
  passed: boolean;
}

export interface ZaojuQuizEvaluation {
  ok: boolean;
  reasons: string[];
  issues: LintIssue[];
  hanziCount: number;
}

export interface QuizQuestion {
  id: string;
  kind: QuizQuestionKind;
  /** Human-readable skill label used for the results breakdown and badges. */
  skill: string;
  prompt: string;
  /** Optional secondary prompt line (sentence with a blank, context hint, etc.). */
  detail?: string;
  /** Text spoken by the audio replay button. */
  audioText?: string;
  /** Optional reading passage shown above a comprehension question. */
  passageTitle?: string;
  passageText?: string;
  /** Show the prompt in a larger Kaiti font (for Chinese prompt sentences). */
  promptZh?: string;
  /** mcq / true-false: answer options (mcq) or ['true', 'false']. */
  options?: string[];
  /**
   * mcq: optional unlabeled visual tiles keyed by canonical option text
   * (Listening Picture-Match). `options` / `answer` stay canonical strings so
   * grading is unchanged; the UI hides option text until checked.
   */
  optionVisuals?: Record<string, { glyph: string; category: string }>;
  /** scramble: tiles in display order. */
  chunks?: string[];
  /** Canonical correct answer (option text, 'true'/'false', or full sentence). */
  answer: string;
  /** Additional accepted typed variants (e.g. traditional form or synonyms). */
  acceptedAnswers?: string[];
  /**
   * Accepted Pinyin spellings for typed answers. Each spelling is a list of
   * syllables (for example [['chāo', 'shì']] or [['chao1', 'shi4']]).
   */
  acceptedPinyin?: string[][];
  /** Optional hint (pinyin, first character, …) revealed on demand. */
  hint?: string;
  explanation: string;
  /** Linked FSRS lexeme id for missed-question remediation. */
  lexemeId?: string;
  /** HSK-pattern section grouping (listening / reading / writing). */
  hskSection?: HskSection;
  /** HSK-pattern part badge, e.g. "听力第一部分 · 听词辨义". */
  hskPart?: string;
  /** Word shown through WordVisualCard (hidden Hanzi) as a dual-coding cue. */
  visualCueWord?: string;
  /** matching: left/right pairs to connect interactively. */
  pairs?: MatchingPair[];
  /** Maximum audio replays allowed (exam mode, e.g. HSK listening = 2). */
  maxAudioPlays?: number;
  /** stroke: the word whose characters the learner must write. */
  strokeTarget?: string;
  /** zaoju: the word the learner's sentence must include. */
  zaojuTargetWord?: string;
  /** zaoju: minimum Hanzi character count. */
  zaojuMinChars?: number;
  /** zaoju: model sentences shown after checking. */
  zaojuModels?: string[];
}

export interface Quiz {
  id: string;
  /** Variant index used for retakes (0 = canonical item set). */
  variant?: number;
  kind: 'lesson' | 'review' | 'hsk-mock';
  bookNumber?: 1 | 2 | 3 | 4 | 5;
  title: string;
  subtitle: string;
  lessonId?: string;
  unitNumber?: number;
  reviewId?: string;
  /** HSK mock exam: countdown limit in seconds. */
  timeLimitSec?: number;
  /** HSK mock exam: level band label shown in the UI. */
  hskLevelLabel?: string;
  questions: QuizQuestion[];
}

export interface QuizSkillStat {
  skill: string;
  correct: number;
  total: number;
}

export interface QuizResult {
  total: number;
  answered: number;
  correct: number;
  scorePct: number;
  bySkill: QuizSkillStat[];
  wrongQuestionIds: string[];
  /** Per-question correctness for calibration and the FSRS bridge. */
  questionResults: Record<string, boolean>;
}

export interface QuizAttemptRecord {
  id?: number;
  clientId?: string;
  quizId: string;
  quizTitle: string;
  correct: number;
  total: number;
  scorePct: number;
  durationSec: number;
  takenAt: string;
  wrongQuestionIds: string[];
  bySkill: Record<string, { correct: number; total: number }>;
  /** Optional (older attempts lack it) per-question outcomes for calibration. */
  questionResults?: Record<string, { correct: boolean }>;
  /** Variant index used for this attempt. */
  variant?: number;
}

export interface ItemCalibration {
  questionId: string;
  attempts: number;
  correct: number;
  /** Proportion correct (difficulty index, 0–1). */
  pValue: number;
  /** Point-biserial discrimination; null when there are too few attempts. */
  discrimination: number | null;
}

export function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleSeeded<T>(items: readonly T[], seed: number): T[] {
  const rng = createRng(seed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Normalizes a learner response for comparison: trims, lowercases, drops spaces
 * and common Chinese/ASCII punctuation while preserving Hanzi and tone marks.
 */
export function normalizeQuizAnswer(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。！？、；：""''“”‘’（）()【】\[\],.!?;:'"`~·…—\-_/\\]/g, '');
}

const PINYIN_MARKED_VOWELS: Record<string, { base: string; tone: number }> = {
  ā: { base: 'a', tone: 1 }, á: { base: 'a', tone: 2 }, ǎ: { base: 'a', tone: 3 }, à: { base: 'a', tone: 4 },
  ē: { base: 'e', tone: 1 }, é: { base: 'e', tone: 2 }, ě: { base: 'e', tone: 3 }, è: { base: 'e', tone: 4 },
  ī: { base: 'i', tone: 1 }, í: { base: 'i', tone: 2 }, ǐ: { base: 'i', tone: 3 }, ì: { base: 'i', tone: 4 },
  ō: { base: 'o', tone: 1 }, ó: { base: 'o', tone: 2 }, ǒ: { base: 'o', tone: 3 }, ò: { base: 'o', tone: 4 },
  ū: { base: 'u', tone: 1 }, ú: { base: 'u', tone: 2 }, ǔ: { base: 'u', tone: 3 }, ù: { base: 'u', tone: 4 },
  ǖ: { base: 'v', tone: 1 }, ǘ: { base: 'v', tone: 2 }, ǚ: { base: 'v', tone: 3 }, ǜ: { base: 'v', tone: 4 },
  ü: { base: 'v', tone: 0 },
};

function foldPinyinChar(ch: string): { base: string; tone: number } | null {
  const lower = ch.toLowerCase();
  if (lower >= 'a' && lower <= 'z') return { base: lower, tone: 0 };
  return PINYIN_MARKED_VOWELS[lower] ?? null;
}

/**
 * Folds Pinyin to plain letters: lowercase, no tone marks, no tone numbers,
 * no spaces/punctuation, and ü/v are equivalent. Use only for display/dedupe;
 * grading uses the stricter parser below.
 */
export function normalizePinyinAnswer(raw: string): string {
  let out = '';
  for (const ch of Array.from(raw.toLowerCase())) {
    const folded = foldPinyinChar(ch);
    if (folded) out += folded.base;
  }
  return out;
}

interface ExpectedSyllable {
  letters: string;
  tone: number; // 1–4, or 5 for neutral/unmarked
}

function parseExpectedSyllable(raw: string): ExpectedSyllable | null {
  let letters = '';
  let tone = 0;
  let trailingDigit: number | null = null;
  for (const ch of Array.from(raw.trim().toLowerCase())) {
    if (ch >= '1' && ch <= '5') {
      trailingDigit = Number(ch);
      continue;
    }
    if (ch === '0') {
      trailingDigit = 5;
      continue;
    }
    if (ch === ' ' || ch === "'" || ch === '’' || ch === '-') continue;
    const folded = foldPinyinChar(ch);
    if (!folded) continue;
    letters += folded.base;
    if (folded.tone > 0) tone = folded.tone;
  }
  if (!letters) return null;
  const resolvedTone = tone > 0 ? tone : trailingDigit ?? 5;
  return { letters, tone: resolvedTone };
}

type ParsedUserPinyin =
  | { kind: 'digits'; syllables: Array<{ letters: string; tone: number }> }
  | { kind: 'plain'; chars: Array<{ base: string; tone: number }>; marked: boolean }
  | { kind: 'invalid' };

function parseUserPinyin(raw: string): ParsedUserPinyin {
  const lower = raw.trim().toLowerCase();
  if (!lower) return { kind: 'invalid' };
  // Mixed Hanzi + Latin is never a valid Pinyin spelling.
  if (/\p{Script=Han}/u.test(lower)) return { kind: 'invalid' };

  let hasDigit = false;
  let hasMark = false;
  for (const ch of Array.from(lower)) {
    if (ch >= '1' && ch <= '5') {
      hasDigit = true;
      continue;
    }
    const folded = foldPinyinChar(ch);
    if (folded) {
      if (folded.tone > 0) hasMark = true;
      continue;
    }
    if (ch === ' ' || ch === "'" || ch === '’' || ch === '-' || ch === '\t') continue;
    return { kind: 'invalid' };
  }
  // Do not mix tone numbers and tone marks in one answer.
  if (hasDigit && hasMark) return { kind: 'invalid' };

  if (hasDigit) {
    const tokens = lower.split(/[\s'’\-]+/).filter(Boolean);
    const syllables: Array<{ letters: string; tone: number }> = [];
    for (const token of tokens) {
      const parts = token.match(/[a-zü]+[1-5]/g);
      if (!parts || parts.join('') !== token) return { kind: 'invalid' };
      for (const part of parts) {
        const tone = Number(part.slice(-1));
        const lettersRaw = part.slice(0, -1);
        let letters = '';
        for (const ch of Array.from(lettersRaw)) {
          const folded = foldPinyinChar(ch);
          if (!folded) return { kind: 'invalid' };
          letters += folded.base;
        }
        if (!letters) return { kind: 'invalid' };
        syllables.push({ letters, tone });
      }
    }
    if (syllables.length === 0) return { kind: 'invalid' };
    return { kind: 'digits', syllables };
  }

  const chars: Array<{ base: string; tone: number }> = [];
  for (const ch of Array.from(lower)) {
    if (ch === ' ' || ch === "'" || ch === '’' || ch === '-' || ch === '\t') continue;
    const folded = foldPinyinChar(ch);
    if (!folded) return { kind: 'invalid' };
    chars.push(folded);
  }
  if (chars.length === 0) return { kind: 'invalid' };
  return { kind: 'plain', chars, marked: hasMark };
}

function matchesAcceptedPinyin(answer: string, accepted: string[][]): boolean {
  const parsed = parseUserPinyin(answer);
  if (parsed.kind === 'invalid') return false;

  for (const spelling of accepted) {
    const expected = spelling
      .map((syl) => parseExpectedSyllable(syl))
      .filter((s): s is ExpectedSyllable => s !== null);
    if (expected.length === 0) continue;
    const expectedLetters = expected.map((s) => s.letters).join('');

    if (parsed.kind === 'digits') {
      if (parsed.syllables.length !== expected.length) continue;
      let ok = true;
      for (let i = 0; i < expected.length; i++) {
        const got = parsed.syllables[i];
        const want = expected[i];
        if (got.letters !== want.letters || got.tone !== want.tone) {
          ok = false;
          break;
        }
      }
      if (ok) return true;
      continue;
    }

    const joined = parsed.chars.map((c) => c.base).join('');
    if (joined !== expectedLetters) continue;
    if (!parsed.marked) return true; // toneless Pinyin is allowed

    // Check only syllables where the learner supplied a tone mark.
    let cursor = 0;
    let ok = true;
    for (const want of expected) {
      const slice = parsed.chars.slice(cursor, cursor + want.letters.length);
      cursor += want.letters.length;
      const marks = slice.map((c) => c.tone).filter((t) => t > 0);
      if (marks.length > 0 && marks.some((t) => t !== want.tone)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

/**
 * Serializes a matching answer as canonical JSON with keys sorted by pair id.
 * JSON keeps commas, pipes or equals signs inside English glosses safe.
 */
export function serializeMatchingAnswer(
  input: readonly MatchingPair[] | Readonly<Record<string, string>>
): string {
  const entries: Array<[string, string]> = Array.isArray(input)
    ? (input as readonly MatchingPair[]).map((pair) => [pair.id, pair.right] as [string, string])
    : Object.entries(input as Readonly<Record<string, string>>);
  const sorted: Record<string, string> = {};
  for (const [id, right] of [...entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    sorted[id] = right;
  }
  return JSON.stringify(sorted);
}

/** Safely parses a serialized matching answer back into a Record. */
export function parseMatchingAnswer(raw: string): Record<string, string> {
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string') out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Grades a 造句 (sentence-creation) response: target-word inclusion, minimum
 * Hanzi count and zero linter errors. Linter tips are surfaced but never fail.
 */
export function evaluateZaojuQuizAnswer(
  raw: string,
  targetWord: string,
  minChars = 6
): ZaojuQuizEvaluation {
  const text = typeof raw === 'string' ? raw : '';
  const hanziCount = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const issues = lintZaojuSentence(text, targetWord || undefined);
  const reasons: string[] = [];
  if (text.trim().length === 0) {
    reasons.push('Write a sentence in Chinese Hanzi.');
  }
  if (targetWord && !text.includes(targetWord)) {
    reasons.push(`Your sentence must include the target word 「${targetWord}」.`);
  }
  if (hanziCount < minChars) {
    reasons.push(`Write at least ${minChars} Hanzi characters (you wrote ${hanziCount}).`);
  }
  const errors = issues.filter((issue) => issue.severity === 'error');
  const seenMsg = new Set(reasons);
  for (const error of errors) {
    if (error.ruleId === 'missing-target' && targetWord) continue;
    const msg = `${error.span ? `「${error.span}」: ` : ''}${error.message} → ${error.suggestion}`;
    if (!seenMsg.has(msg)) {
      seenMsg.add(msg);
      reasons.push(msg);
    }
  }
  return { ok: reasons.length === 0, reasons, issues, hanziCount };
}

const NON_ERHUA_SUFFIX_WORDS = new Set([
  '女儿',
  '婴儿',
  '幼儿',
  '孤儿',
  '少儿',
  '健儿',
  '宠儿',
  '胎儿',
  '新生儿',
  '男儿',
  '孩儿',
]);
const ERHUA_CAPABLE_STEMS = new Set([
  '一点',
  '一会',
  '这',
  '那',
  '哪',
  '好玩',
  '玩',
  '花',
  '画',
  '鸟',
  '门',
  '歌',
  '事',
  '块',
  '边',
  '头',
  '味',
  '活',
  '词',
]);

function matchesErhuaVariant(candidate: string, userTarget: string): boolean {
  const normCand = normalizeQuizAnswer(candidate);
  const normUser = normalizeQuizAnswer(userTarget);
  if (normCand === normUser) return true;
  if (
    normCand.endsWith('儿') &&
    normCand.length >= 2 &&
    !NON_ERHUA_SUFFIX_WORDS.has(normCand) &&
    normCand.slice(0, -1) === normUser
  ) {
    return true;
  }
  if (
    normUser.endsWith('儿') &&
    normUser.length >= 2 &&
    ERHUA_CAPABLE_STEMS.has(normCand) &&
    normUser.slice(0, -1) === normCand
  ) {
    return true;
  }
  return false;
}

export function isAnswerCorrect(question: QuizQuestion, answer: string | undefined): boolean {
  if (answer === undefined || answer === null) return false;
  if (normalizeQuizAnswer(answer).length === 0) return false;
  const target = normalizeQuizAnswer(answer);
  const accepted = question.acceptedAnswers ?? [];
  const candidates = [question.answer, ...accepted];

  if (question.kind === 'matching') {
    const got = parseMatchingAnswer(answer);
    const expectedPairs: MatchingPair[] =
      question.pairs && question.pairs.length > 0
        ? question.pairs
        : Object.entries(parseMatchingAnswer(question.answer)).map(([id, right]) => ({
            id,
            left: id,
            right,
          }));
    if (expectedPairs.length === 0) return false;
    return expectedPairs.every((pair) => {
      const gotRight = got[pair.id];
      return (
        typeof gotRight === 'string' &&
        normalizeQuizAnswer(gotRight) === normalizeQuizAnswer(pair.right)
      );
    });
  }

  if (question.kind === 'pinyin-to-hanzi') {
    // Strict Hanzi-only dictation: Latin letters / Pinyin are never accepted.
    if (/[a-zA-Z]/.test(answer)) return false;
    if (!/\p{Script=Han}/u.test(answer)) return false;
    return candidates.some((c) => matchesErhuaVariant(c, target));
  }

  if (question.kind === 'stroke') {
    const trimmed = answer.trim();
    if (trimmed.length === 0 || trimmed === '__stroke_failed__') return false;
    return candidates.some((c) => normalizeQuizAnswer(c) === target);
  }

  if (question.kind === 'zaoju') {
    return evaluateZaojuQuizAnswer(
      answer,
      question.zaojuTargetWord ?? '',
      question.zaojuMinChars ?? 6
    ).ok;
  }
  // Exact normalized match against the answer and any accepted variants/synonyms.
  // MCQ/TF still require the canonical option unless acceptedAnswers is set.
  if (
    question.kind === 'fill-blank'
      ? candidates.some((c) => matchesErhuaVariant(c, target))
      : candidates.some((c) => normalizeQuizAnswer(c) === target)
  ) {
    // guard: an empty accepted option must not accept arbitrary input
    if (question.kind !== 'fill-blank' && question.kind !== 'scramble' && accepted.length === 0) {
      return normalizeQuizAnswer(question.answer) === target;
    }
    return true;
  }
  // Tolerant Pinyin-to-Hanzi check for typed fill-blank answers.
  if (question.acceptedPinyin && question.acceptedPinyin.length > 0) {
    return matchesAcceptedPinyin(answer, question.acceptedPinyin);
  }
  return false;
}

/**
 * Simple similarity ratio (0..1) for rubric-assisted open responses, using a
 * normalized longest common subsequence on Hanzi/letters.
 */
export function responseSimilarity(input: string, model: string): number {
  const normalize = (s: string) => Array.from(normalizeQuizAnswer(s));
  const a = normalize(input);
  const b = normalize(model);
  if (a.length === 0 || b.length === 0) return 0;
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1] + 1
          : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[a.length][b.length] / Math.max(a.length, b.length);
}

export function computeQuizResult(
  questions: readonly QuizQuestion[],
  answers: Readonly<Record<string, string>>
): QuizResult {
  const skillMap = new Map<string, { correct: number; total: number }>();
  let correct = 0;
  let answered = 0;
  const wrongQuestionIds: string[] = [];
  const questionResults: Record<string, boolean> = {};

  for (const q of questions) {
    const response = answers[q.id];
    const hasResponse = response !== undefined && normalizeQuizAnswer(response).length > 0;
    if (hasResponse) answered += 1;
    const ok = hasResponse && isAnswerCorrect(q, response);
    if (ok) correct += 1;
    else wrongQuestionIds.push(q.id);
    questionResults[q.id] = ok;

    const bucket = skillMap.get(q.skill) ?? { correct: 0, total: 0 };
    bucket.total += 1;
    if (ok) bucket.correct += 1;
    skillMap.set(q.skill, bucket);
  }

  const total = questions.length;
  const scorePct = total > 0 ? Math.round((correct / total) * 100) : 0;
  const bySkill: QuizSkillStat[] = Array.from(skillMap.entries()).map(([skill, stat]) => ({
    skill,
    correct: stat.correct,
    total: stat.total,
  }));

  return { total, answered, correct, scorePct, bySkill, wrongQuestionIds, questionResults };
}

function scoreHskSection(
  questions: readonly QuizQuestion[],
  answers: Readonly<Record<string, string>>,
  section: HskSection
): HskSectionScore {
  const sectionQuestions = questions.filter((q) => q.hskSection === section);
  let correct = 0;
  for (const q of sectionQuestions) {
    const response = answers[q.id];
    if (
      response !== undefined &&
      normalizeQuizAnswer(response).length > 0 &&
      isAnswerCorrect(q, response)
    ) {
      correct += 1;
    }
  }
  const total = sectionQuestions.length;
  const scaled100 = total > 0 ? Math.round((correct / total) * 100) : 0;
  return { section, correct, total, scaled100 };
}

/**
 * HSK-style 300-point formative scorecard: each section is scaled to 100 and
 * summed; 180/300 is the conventional pass threshold.
 */
export function computeHskScoreBreakdown(
  questions: readonly QuizQuestion[],
  answers: Readonly<Record<string, string>>
): HskScoreBreakdown {
  const listening = scoreHskSection(questions, answers, 'listening');
  const reading = scoreHskSection(questions, answers, 'reading');
  const writing = scoreHskSection(questions, answers, 'writing');
  const total300 = listening.scaled100 + reading.scaled100 + writing.scaled100;
  return { listening, reading, writing, total300, passed: total300 >= 180 };
}

/**
 * Computes per-item difficulty (p-value) and point-biserial discrimination from
 * saved quiz attempts that include per-question outcomes.
 */
export function computeItemStats(
  attempts: readonly QuizAttemptRecord[]
): Record<string, ItemCalibration> {
  const buckets = new Map<string, { perAttempt: number[] }>();
  const attemptScores = new Map<number, number>();

  attempts.forEach((attempt, attemptIdx) => {
    const qr = attempt.questionResults;
    if (!qr) return;
    const totalScore = attempt.total > 0 ? attempt.correct / attempt.total : 0;
    attemptScores.set(attemptIdx, totalScore);
    for (const [qid, res] of Object.entries(qr)) {
      if (!res || typeof res.correct !== 'boolean') continue;
      const bucket = buckets.get(qid) ?? { perAttempt: [] };
      bucket.perAttempt[attemptIdx] = res.correct ? 1 : 0;
      buckets.set(qid, bucket);
    }
  });

  const out: Record<string, ItemCalibration> = {};
  for (const [qid, bucket] of buckets.entries()) {
    const entries: Array<{ x: number; y: number }> = [];
    bucket.perAttempt.forEach((x, idx) => {
      if (x === undefined) return;
      const y = attemptScores.get(idx);
      if (y === undefined) return;
      entries.push({ x, y });
    });
    const n = entries.length;
    const correct = entries.reduce((sum, e) => sum + e.x, 0);
    const pValue = n > 0 ? correct / n : 0;

    let discrimination: number | null = null;
    if (n >= 4) {
      const xs = entries.map((e) => e.x);
      const ys = entries.map((e) => e.y);
      const meanX = xs.reduce((s, v) => s + v, 0) / n;
      const meanY = ys.reduce((s, v) => s + v, 0) / n;
      const cov = entries.reduce((s, e) => s + (e.x - meanX) * (e.y - meanY), 0);
      const varX = xs.reduce((s, v) => s + (v - meanX) ** 2, 0);
      const varY = ys.reduce((s, v) => s + (v - meanY) ** 2, 0);
      if (varX > 0 && varY > 0) {
        discrimination = Math.round((cov / Math.sqrt(varX * varY)) * 100) / 100;
      }
    }

    out[qid] = { questionId: qid, attempts: n, correct, pValue, discrimination };
  }
  return out;
}

/** Maps a quiz score to a 1–4 self-grade equivalent for study-log rating. */
export function quizRatingForScore(scorePct: number): number {
  if (scorePct >= 85) return 4;
  if (scorePct >= 65) return 3;
  if (scorePct >= 40) return 2;
  return 1;
}
