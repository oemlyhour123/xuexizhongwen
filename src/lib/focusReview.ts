import { LEXEME_MAP, type LexemeEntry } from '../data/curriculum.ts';
import type { ReviewLogEntry } from './fsrs.ts';
import { numberedToMarkedPinyin } from './pinyinTools.ts';
import { getLocalDayKey, maskClozeOccurrences } from './reviewSession.ts';
import { toTraditional } from './scriptConverter.ts';
import type { LessonEvidenceSummary as LessonEvidence } from './studyEvidence.ts';

export function computeStudyRhythm(logs: readonly ReviewLogEntry[], now = new Date()) {
  const studied = new Set(logs.flatMap(({ timestamp }) => {
    const date = new Date(timestamp);
    return Number.isFinite(date.getTime()) && date <= now ? [getLocalDayKey(date)] : [];
  }));
  const recentDots = Array.from({ length: 5 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + index - 4);
    return studied.has(getLocalDayKey(date));
  });
  return { activeDays: recentDots.filter(Boolean).length, recentDots, studiedToday: recentDots[4] };
}

export function computeLessonProgressRing(evidence: LessonEvidence) {
  const reading = evidence.steps['read-listen'];
  const applicable = evidence.orderedSteps.filter((step) => step.status !== 'not-applicable');
  const total = reading.totalCount || applicable.length;
  const completed = reading.totalCount
    ? Math.min(total, Math.max(0, reading.completedCount ?? 0))
    : applicable.filter((step) => step.status === 'complete').length;
  const unit = reading.totalCount ? 'sentences' : 'steps';
  return {
    unitLabel: reading.totalCount ? 'read' : 'done',
    pct: total ? Math.floor(100 * completed / total) : 0,
    completedLabel: completed + ' ' + unit + ' complete',
    totalLabel: total + ' ' + unit + ' total',
    remainingLabel: (total - completed) + ' ' + unit + ' remaining',
    isComplete: total > 0 && completed === total,
  };
}

const toneMarks = ['\u0304', '\u0301', '\u030c', '\u0300'];
const toneMarkPattern = /[\u0300\u0301\u0304\u030c]/gu;
const mandarinSyllables = new Set((
  'a ai an ang ao e ei en eng er o ou ' +
  'ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu ' +
  'pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu ' +
  'ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu ' +
  'fa fan fang fei fen feng fo fou fu ' +
  'da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo ' +
  'ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo ' +
  'na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nuo nü nüe ' +
  'la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lun luo lü lüe ' +
  'ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo ' +
  'ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo ' +
  'ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo ' +
  'ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun ' +
  'qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun ' +
  'xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun ' +
  'zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo ' +
  'cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ' +
  'sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo ' +
  'ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo ' +
  'za zai zan zang zao ze zei zen zeng zi zong zou zu zuan zui zun zuo ' +
  'ca cai can cang cao ce cen ceng ci cong cou cu cuan cui cun cuo ' +
  'sa sai san sang sao se sen seng si song sou su suan sui sun suo ' +
  'ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun ' +
  'wa wai wan wang wei wen weng wo wu'
).split(' '));

const neutralAlternatives: Record<string, readonly string[]> = {
  xi: ['qi', 'si'], de: ['te', 'ne'], le: ['ne', 'de'],
  men: ['meng', 'man'], ba: ['pa', 'ma'], ma: ['na', 'ba'],
  me: ['ne', 'mo'], ne: ['le', 'de'], a: ['ai', 'an'], la: ['na', 'ma'],
};

function canonicalPinyin(pinyin: string): string {
  return numberedToMarkedPinyin(pinyin.normalize('NFC'))
    .replace(/[\s'’·…-]+/gu, '').normalize('NFC');
}

function splitReadings(pinyin: string): string[] {
  return pinyin.split(/[/／]/u).map((reading) => reading.trim()).filter(Boolean);
}

function withoutTones(pinyin: string): string {
  return pinyin.normalize('NFD').replace(toneMarkPattern, '').normalize('NFC');
}

export function isLegalMandarinPinyin(pinyin: string): boolean {
  const groups = numberedToMarkedPinyin(pinyin).split(/[\s'’·…-]+/u).filter(Boolean);
  return groups.length > 0 && groups.every((group) => {
    const letters = group.normalize('NFC');
    const boundaries = new Set([0]);
    for (let end = 1; end <= letters.length; end += 1) {
      for (let start = Math.max(0, end - 7); start < end; start += 1) {
        if (!boundaries.has(start)) continue;
        const marked = letters.slice(start, end);
        if ((marked.normalize('NFD').match(toneMarkPattern)?.length ?? 0) > 1) continue;
        const syllable = withoutTones(marked);
        if (mandarinSyllables.has(syllable) ||
            (end === letters.length && syllable.endsWith('r') && mandarinSyllables.has(syllable.slice(0, -1)))) {
          boundaries.add(end);
          break;
        }
      }
    }
    return boundaries.has(letters.length);
  });
}

// Some characters list additional readings only in the English gloss.
function glossReadings(gloss: string): string[] {
  return [...gloss.matchAll(/\(([^()]*)\)/gu)].flatMap(([, note]) => {
    if (note.startsWith('also ')) {
      return splitReadings(note.slice(5)).map((part) => part.split(/\s/u)[0]).filter(isLegalMandarinPinyin);
    }
    const reading = note.replace(/ when stressed$/u, '');
    return reading !== withoutTones(reading) && !/\s/u.test(reading) && isLegalMandarinPinyin(reading)
      ? [reading]
      : [];
  });
}

export function sanitizePromptGloss(gloss: string, lexeme: LexemeEntry, mode: 'recognize' | 'recall'): string {
  // English glosses sometimes include Chinese examples, including mixed notes like “shi in 认识”.
  let clean = gloss.normalize('NFC').replace(/[（(][^（）()]*\p{Script=Han}[^（）()]*[）)]/gu, ' ')
    .replace(/\p{Script=Han}+(?:\s*[/+]\s*\p{Script=Han}+)*/gu, ' ');
  if (mode === 'recognize') {
    const readingKeys = new Set([...splitReadings(lexeme.pinyin), ...glossReadings(gloss)].map(canonicalPinyin));
    const isReading = (token: string) => readingKeys.has(canonicalPinyin(token)) ||
      ((token !== withoutTones(token) || /[1-5]$/u.test(token)) && isLegalMandarinPinyin(token));
    clean = clean.replace(/[（(]([^（）()]*)[）)]/gu, (note, content: string) =>
      (content.match(/\p{Script=Latin}[\p{Script=Latin}\p{M}'’\d:]*/gu) ?? []).some(isReading) ? ' ' : note
    ).replace(/\p{Script=Latin}[\p{Script=Latin}\p{M}'’\d:]*/gu, (token) =>
      isReading(token) ? ' ' : token
    );
  }
  clean = clean.replace(/\(\s*\)/gu, ' ').replace(/\s+/gu, ' ')
    .replace(/\s+([,;!?])/gu, '$1').replace(/^[\s,;:/+–—-]+|[\s,;:/+–—-]+$/gu, '')
    .trim();
  return /\p{Script=Latin}/u.test(clean) ? clean : 'Recall the word from this lesson';
}

function seedHash(key: string): number {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  return hash >>> 0;
}

export function buildPronunciationChoices(
  lexeme: LexemeEntry,
  pool?: readonly LexemeEntry[],
  seedKey = ''
): { correct: string; options: string[] } {
  const readings = splitReadings(lexeme.pinyin);
  // Use a uniform case across the whole answer set.
  const correct = numberedToMarkedPinyin(readings[0] ?? '').normalize('NFC');
  const answerKeys = new Set([...readings, ...glossReadings(lexeme.gloss)].map(canonicalPinyin));
  const canonical = canonicalPinyin(correct);
  const marked = correct.normalize('NFD');
  const variants = new Map<string, string>();
  const addVariant = (option: string) => {
    const key = canonicalPinyin(option);
    if (!answerKeys.has(key) && isLegalMandarinPinyin(option)) variants.set(key, option);
  };

  for (let index = 0; index < marked.length; index += 1) {
    if (!toneMarks.includes(marked[index])) continue;
    for (const mark of toneMarks) {
      addVariant((marked.slice(0, index) + mark + marked.slice(index + 1)).normalize('NFC'));
    }
  }

  // Neutral-only readings use sound contrasts while keeping their tone neutral.
  for (const option of neutralAlternatives[canonical] ?? []) addVariant(option);
  if (variants.size < 2) {
    for (const candidate of pool ?? []) {
      if (candidate.tones.length !== lexeme.tones.length ||
          candidate.tones.some((tone, index) => tone !== lexeme.tones[index])) continue;
      for (const reading of splitReadings(candidate.pinyin)) {
        const option = canonicalPinyin(reading);
        const distance = [...option].filter((char, index) => char !== canonical[index]).length;
        if (option.length === canonical.length && distance === 1) addVariant(numberedToMarkedPinyin(reading));
      }
    }
  }

  const seed = lexeme.lexemeId + ':' + seedKey;
  const distractors = [...variants.values()].sort(
    (a, b) => seedHash(seed + ':' + a) - seedHash(seed + ':' + b)
  ).slice(0, 2);
  distractors.splice(seedHash(seed) % 3, 0, correct);
  return { correct, options: distractors };
}

export type ClozeChoiceMode = 'sentence-cloze' | 'meaning-pick' | 'reveal-only';

export interface ClozeChoiceOption {
  lexemeId: string;
  word: string;
  pinyin: string;
  gloss: string;
  isCorrect: boolean;
}

export interface ClozeChoiceSet {
  mode: ClozeChoiceMode;
  /** Prompt shown before answering: masked sentence or English meaning. */
  prompt: string;
  /** Full example sentence when the prompt came from one. */
  sentence?: string;
  translation?: string;
  /** Four Hanzi-only options (empty for reveal-only). */
  options: ClozeChoiceOption[];
  correctLexemeId: string;
  answerWord: string;
  answerPinyin: string;
  answerGloss: string;
  /** True when the cloze is a real sentence blank with visible Hanzi context. */
  isSentenceCloze: boolean;
}

const HANZI_ONLY_PATTERN = /^\p{Script=Han}+$/u;

function isHanziOnlyWord(word: string): boolean {
  return HANZI_ONLY_PATTERN.test(word.normalize('NFC'));
}

function clozeWordKey(word: string): string {
  return toTraditional(word.normalize('NFC')).normalize('NFC');
}

/**
 * Builds a deterministic, Hanzi-only cloze multiple-choice exercise for ANY lexeme.
 *
 * - `sentence-cloze`: example sentence contains the word and leaves Hanzi context after masking.
 * - `meaning-pick`: unsuitable examples (missing word / non-Hanzi / no remaining Hanzi context,
 *   e.g. 先生, 吃惊, 一……就……, 哈) fall back to picking the word from its English meaning.
 * - `reveal-only`: when fewer than 4 distinct Hanzi options exist (tiny custom pools), the
 *   caller should reveal the answer without choices.
 */
function meaningKey(prompt: string): string {
  return prompt.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function buildClozeChoices(
  lexeme: LexemeEntry,
  pool?: readonly LexemeEntry[]
): ClozeChoiceSet {
  const word = lexeme.word.normalize('NFC');
  const answerWord = word;
  const answerPinyin = lexeme.pinyin;
  const answerGloss = lexeme.gloss;
  const targetKeys = new Set<string>([
    clozeWordKey(word),
    lexeme.traditional ? clozeWordKey(lexeme.traditional) : '',
    lexeme.lexemeId,
  ].filter(Boolean));

  const exampleSentence = lexeme.exampleSentence?.normalize('NFC');
  let sentenceClozeEligible = false;
  let maskedSentence = '';
  if (exampleSentence && isHanziOnlyWord(word) && exampleSentence.includes(word)) {
    maskedSentence = maskClozeOccurrences(exampleSentence, word);
    // The blank itself must leave at least one visible Hanzi character of context.
    sentenceClozeEligible = /\p{Script=Han}/u.test(maskedSentence);
  }

  const targetMeaning = sanitizePromptGloss(lexeme.gloss, lexeme, 'recall');
  const targetMeaningKey = meaningKey(targetMeaning);
  const poolEntries = pool ?? [...LEXEME_MAP.values()];
  const candidateMap = new Map<string, LexemeEntry>();
  const matchingGlosses: string[] = [];
  for (const candidate of poolEntries) {
    if (!candidate || !candidate.word) continue;
    const cWord = candidate.word.normalize('NFC');
    if (!isHanziOnlyWord(cWord)) continue;
    // Exclude the target and every alternate ID / traditional variant of it.
    if (targetKeys.has(candidate.lexemeId)) continue;
    const key = clozeWordKey(cWord);
    if (targetKeys.has(key)) continue;
    if (!sentenceClozeEligible && meaningKey(sanitizePromptGloss(candidate.gloss, candidate, 'recall')) === targetMeaningKey) {
      matchingGlosses.push(candidate.gloss);
      continue;
    }
    if (!candidateMap.has(key)) candidateMap.set(key, candidate);
  }

  const targetPos = lexeme.vocabItem?.pos ?? '';
  const targetLen = [...word].length;
  const seeded = [...candidateMap.values()].map((candidate) => {
    const cWord = candidate.word.normalize('NFC');
    let score = 0;
    if (targetPos && candidate.vocabItem?.pos === targetPos) score += 40;
    if ([...cWord].length === targetLen) score += 24;
    if (lexeme.lessonId && candidate.lessonId === lexeme.lessonId) score += 12;
    if (candidate.kind === lexeme.kind) score += 6;
    // Deterministic tie-break keeps generation stable across reloads/devices.
    const tie = seedHash(lexeme.lexemeId + ':' + cWord);
    return { candidate, score, tie };
  });
  seeded.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.tie - b.tie;
  });

  const compound = matchingGlosses.length && targetLen === 1
    ? [lexeme.gloss, ...matchingGlosses].flatMap((gloss) => gloss.match(/\p{Script=Han}{2,}/gu) ?? [])
        .find((text) => text.includes(word) && text.split(word).join('').length > 0)
    : undefined;
  const meaningPrompt = compound ? targetMeaning + ' (' + maskClozeOccurrences(compound, word) + ')' : targetMeaning;
  const distractors = seeded.slice(0, 3).map(({ candidate }) => candidate);
  const mode: ClozeChoiceMode =
    distractors.length < 3 ? 'reveal-only' : sentenceClozeEligible ? 'sentence-cloze' : 'meaning-pick';

  if (mode === 'reveal-only') {
    return {
      mode,
      prompt: sentenceClozeEligible
        ? maskedSentence
        : meaningPrompt,
      sentence: sentenceClozeEligible ? exampleSentence : undefined,
      translation: lexeme.exampleEnglish,
      options: [],
      correctLexemeId: lexeme.lexemeId,
      answerWord,
      answerPinyin,
      answerGloss,
      isSentenceCloze: false,
    };
  }

  const correctOption: ClozeChoiceOption = {
    lexemeId: lexeme.lexemeId,
    word,
    pinyin: answerPinyin,
    gloss: answerGloss,
    isCorrect: true,
  };
  const optionEntries: Array<{ option: ClozeChoiceOption; key: string }> = [
    { option: correctOption, key: clozeWordKey(word) },
    ...distractors.map((candidate) => ({
      key: clozeWordKey(candidate.word),
      option: {
        lexemeId: candidate.lexemeId,
        word: candidate.word.normalize('NFC'),
        pinyin: candidate.pinyin,
        gloss: candidate.gloss,
        isCorrect: false,
      },
    })),
  ];
  // Shuffle deterministically so the correct answer is not always first.
  const shuffleSeed = lexeme.lexemeId + ':cloze-order';
  optionEntries.sort((a, b) => seedHash(shuffleSeed + ':' + a.key) - seedHash(shuffleSeed + ':' + b.key));

  const isSentenceCloze = mode === 'sentence-cloze';
  return {
    mode,
    prompt: isSentenceCloze
      ? maskedSentence
      : meaningPrompt,
    sentence: isSentenceCloze ? exampleSentence : undefined,
    translation: lexeme.exampleEnglish,
    options: optionEntries.map((entry) => entry.option),
    correctLexemeId: lexeme.lexemeId,
    answerWord,
    answerPinyin,
    answerGloss,
    isSentenceCloze,
  };
}

export function checkChineseOrPinyinInput(rawInput: string, lexeme: LexemeEntry): {
  status: 'correct' | 'pinyin-unconverted' | 'wrong';
  feedback: string;
} {
  const input = rawInput.trim().normalize('NFC');
  const word = lexeme.word.normalize('NFC');
  const hanziMatches = input === word ||
    input === lexeme.traditional?.normalize('NFC') || input === toTraditional(word);
  const canonicalInput = canonicalPinyin(input);
  const pinyinMatches = [...splitReadings(lexeme.pinyin), ...glossReadings(lexeme.gloss)]
    .some((reading) => canonicalInput === canonicalPinyin(reading));
  if (input && (hanziMatches || pinyinMatches)) {
    return { status: 'correct', feedback: 'Correct' };
  }
  if (/^[a-zü][a-zü\s:'’-]*$/iu.test(input)) {
    return {
      status: 'pinyin-unconverted',
      feedback: 'Convert Pinyin to Chinese characters or add tone digits (1–4)',
    };
  }
  return { status: 'wrong', feedback: 'Try this word again' };
}

export function resolveAssistedReviewOutcome({
  assisted, selfChecked, selfCheckOutcome, baseSuggestedRating,
}: {
  assisted: boolean;
  selfChecked: boolean;
  selfCheckOutcome?: 'good' | 'again';
  baseSuggestedRating?: 1 | 2 | 3 | 4;
}): { clean: boolean; assisted: boolean; label: string; suggestedRating: 1 | 2 | 3 | 4 | undefined } {
  if (assisted) {
    return {
      clean: false,
      assisted: true,
      label: selfChecked ? 'Self-checked with a hint' : 'Completed with a hint',
      suggestedRating: 1,
    };
  }
  if (selfChecked) {
    return {
      clean: false,
      assisted: false,
      label: 'Self-checked on paper',
      suggestedRating: selfCheckOutcome === 'again' ? 1 : 3,
    };
  }
  if (baseSuggestedRating === undefined) {
    return { clean: false, assisted: false, label: '', suggestedRating: undefined };
  }
  if (baseSuggestedRating < 3) {
    return { clean: false, assisted: false, label: 'Try this word again', suggestedRating: baseSuggestedRating };
  }
  return { clean: true, assisted: false, label: 'Clean recall', suggestedRating: baseSuggestedRating };
}
