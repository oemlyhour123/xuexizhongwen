import { resolveCharacterLexemeId } from './curriculum.ts';
import { PREREQS_BOOKS_1_TO_4 } from './prereqsBooks1to4.ts';
import {
  BOOK1_TO_4_GLOSSARY,
  BOOK1_TO_4_LESSONS,
  EXTRA_BOOK1_TO_4_COMPOUNDS,
  getBook1To4Lesson,
} from './zhongwenBridge.ts';
import { QUIZ_VARIANT_COUNT, shiftPinyinTone } from './quizBank.ts';
import { getPrereqContext } from '../lib/prereqContext.ts';
import {
  hashString,
  normalizeQuizAnswer,
  serializeMatchingAnswer,
  shuffleSeeded,
  type HskSection,
  type MatchingPair,
  type Quiz,
  type QuizQuestion,
} from '../lib/quizEngine.ts';
import type { PrereqChar } from '../types/curriculum.ts';

type Book14 = 1 | 2 | 3 | 4;
type Unit14 = 1 | 2 | 3 | 4;

const HANZI_ONLY_RE = /^[\u3400-\u4dbf\u4e00-\u9fff]+$/;
const UNIT_NUMERAL = ['一', '二', '三', '四'] as const;

// ============================================================================
// Book 1-4 character & glossary indexes (deduplicated per book, earliest wins)
// ============================================================================

const BOOK_CHARS_MAP: Record<Book14, PrereqChar[]> = {
  1: [],
  2: [],
  3: [],
  4: [],
};

const BOOK_LESSON_CHARS_MAP = new Map<string, PrereqChar[]>();

(() => {
  for (const book of [1, 2, 3, 4] as const) {
    const seen = new Set<string>();
    const sorted = PREREQS_BOOKS_1_TO_4.filter((p) => p.book === book).sort(
      (a, b) => a.lesson - b.lesson
    );
    for (const entry of sorted) {
      if (seen.has(entry.char)) continue;
      seen.add(entry.char);
      BOOK_CHARS_MAP[book].push(entry);
      const lk = `${book}-${entry.lesson}`;
      let list = BOOK_LESSON_CHARS_MAP.get(lk);
      if (!list) {
        list = [];
        BOOK_LESSON_CHARS_MAP.set(lk, list);
      }
      list.push(entry);
    }
  }
})();

function getBookChars(book: Book14): PrereqChar[] {
  return BOOK_CHARS_MAP[book];
}

function getLessonChars(book: Book14, lesson: number): PrereqChar[] {
  return BOOK_LESSON_CHARS_MAP.get(`${book}-${lesson}`) ?? [];
}

function getUnitChars(book: Book14, unit: Unit14): PrereqChar[] {
  const start = (unit - 1) * 3 + 1;
  return [
    ...getLessonChars(book, start),
    ...getLessonChars(book, start + 1),
    ...getLessonChars(book, start + 2),
  ];
}

function pickUniqueStrings(
  correct: string,
  candidates: readonly string[],
  count: number,
  seed: number
): string[] {
  const seen = new Set<string>([normalizeQuizAnswer(correct)]);
  const out: string[] = [];
  for (const cand of shuffleSeeded(candidates, seed)) {
    const norm = normalizeQuizAnswer(cand);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(cand);
    if (out.length >= count) break;
  }
  return out;
}

function pickRotated<T>(pool: readonly T[], count: number, seed: number): T[] {
  if (pool.length <= count) return [...shuffleSeeded(pool, seed)];
  return shuffleSeeded(pool, seed).slice(0, count);
}

function pickContextCompound(ch: string, book: Book14): string | null {
  // 1. Official Z1-Z4 glossary word from this book (or any book 1-4)
  const bookGlossary = BOOK1_TO_4_GLOSSARY.filter(
    (g) => g.book === book && g.word.includes(ch) && g.word.length >= 2 && g.word.length <= 4
  );
  const nonRepeatBook = bookGlossary.find((g) => g.word.split(ch).length === 2);
  if (nonRepeatBook) return nonRepeatBook.word;
  if (bookGlossary.length > 0) return bookGlossary[0].word;

  const anyGlossary = BOOK1_TO_4_GLOSSARY.filter(
    (g) => g.word.includes(ch) && g.word.length >= 2 && g.word.length <= 4
  );
  const nonRepeatAny = anyGlossary.find((g) => g.word.split(ch).length === 2);
  if (nonRepeatAny) return nonRepeatAny.word;

  // 2. Curated everyday compounds
  const extra = EXTRA_BOOK1_TO_4_COMPOUNDS[ch] ?? [];
  const nonRepeatExtra = extra.find(
    (w) => HANZI_ONLY_RE.test(w) && w.length >= 2 && w.split(ch).length === 2
  );
  if (nonRepeatExtra) return nonRepeatExtra;

  // 3. Full prereqContext fallback
  const ctx = getPrereqContext(ch).compounds;
  const nonRepeatCtx = ctx.find(
    (w) => HANZI_ONLY_RE.test(w) && w.length >= 2 && w.split(ch).length === 2
  );
  if (nonRepeatCtx) return nonRepeatCtx;
  return ctx.find((w) => w.includes(ch) && w.length >= 2) ?? null;
}

// ============================================================================
// Curated Authentic Textbook Exercises (zw1, zw2, student-book-3, zw4)
// ============================================================================

interface SynthesisSpec {
  id: string;
  unit: Unit14;
  parts: string;
  answer: string;
  options: string[];
  pinyin: string;
  gloss: string;
}

const B1_SYNTHESIS: SynthesisSpec[] = [
  { id: 'syn-hao', unit: 3, parts: '女 + 子', answer: '好', options: ['好', '妈', '奶', '字'], pinyin: 'hǎo', gloss: 'good' },
  { id: 'syn-ma', unit: 3, parts: '女 + 马', answer: '妈', options: ['妈', '奶', '好', '鸟'], pinyin: 'mā', gloss: 'mom' },
  { id: 'syn-men', unit: 3, parts: '亻 + 门', answer: '们', options: ['们', '门', '他', '你'], pinyin: 'men', gloss: 'plural suffix' },
  { id: 'syn-nao', unit: 4, parts: '门 + 市', answer: '闹', options: ['闹', '门', '园', '间'], pinyin: 'nào', gloss: 'lively; noisy' },
  { id: 'syn-qiu', unit: 2, parts: '禾 + 火', answer: '秋', options: ['秋', '冬', '春', '季'], pinyin: 'qiū', gloss: 'autumn' },
  { id: 'syn-ji', unit: 4, parts: '禾 + 子', answer: '季', options: ['季', '秋', '禾', '字'], pinyin: 'jì', gloss: 'season' },
  { id: 'syn-di', unit: 2, parts: '土 + 也', answer: '地', options: ['地', '他', '她', '田'], pinyin: 'dì', gloss: 'earth; ground' },
  { id: 'syn-zao', unit: 3, parts: '日 + 十', answer: '早', options: ['早', '草', '星', '春'], pinyin: 'zǎo', gloss: 'early; morning' },
];

interface LookAlikeQuizSpec {
  id: string;
  unit: Unit14;
  pair: [string, string];
  clueSentence: string;
  answer: string;
  explanation: string;
}

const B1_LOOKALIKES: LookAlikeQuizSpec[] = [
  { id: 'la-sitian', unit: 1, pair: ['四', '田'], clueSentence: '水（____）里有很多禾苗。', answer: '田', explanation: '田 (tián, field) has the cross inside; 四 (sì, four) has two curved strokes inside.' },
  { id: 'la-xiaoshao', unit: 1, pair: ['小', '少'], clueSentence: '今天来了多（____）个学生？', answer: '少', explanation: '多少 (duōshǎo, how many) uses 少 (shǎo, few), which has an extra diagonal stroke.' },
  { id: 'la-renru', unit: 2, pair: ['人', '入'], clueSentence: '小明是走（____）公园的。', answer: '入', explanation: '入 (rù, enter) has the right stroke extending above the left stroke; 人 (rén, person) meets at the top left.' },
  { id: 'la-yunqu', unit: 2, pair: ['云', '去'], clueSentence: '我每天都（____）学校。', answer: '去', explanation: '去 (qù, go) has 土 on top; 云 (yún, cloud) has 二 on top.' },
  { id: 'la-maniao', unit: 2, pair: ['马', '鸟'], clueSentence: '小（____）在天上飞。', answer: '鸟', explanation: '鸟 (niǎo, bird) has the head and eye dot on top; 马 (mǎ, horse) has no top dot.' },
  { id: 'la-datai', unit: 2, pair: ['大', '太'], clueSentence: '天上有（____）阳。', answer: '太', explanation: '太阳 (tàiyáng, sun) uses 太 (tài), which adds a dot below 大 (dà).' },
  { id: 'la-manai', unit: 3, pair: ['妈', '奶'], clueSentence: '我祝爷爷和（____）奶身体好。', answer: '奶', explanation: '奶奶 (nǎinai, grandma) uses 奶; 妈 (mā, mom) uses 马 on the right.' },
  { id: 'la-youzuo', unit: 3, pair: ['右', '左'], clueSentence: '前面是东，后面是西，（____）面是南。', answer: '右', explanation: '右 (yòu, right) has 口 underneath; 左 (zuǒ, left) has 工 underneath.' },
  { id: 'la-houshi', unit: 3, pair: ['后', '石'], clueSentence: '（____）面是西。', answer: '后', explanation: '后面 (hòumiàn, behind) uses 后; 石 (shí, stone) has a horizontal top stroke.' },
  { id: 'la-caozao', unit: 4, pair: ['草', '早'], clueSentence: '花园里有绿（____）和红花。', answer: '草', explanation: '绿草 (lǜcǎo, green grass) uses 草 with the grass radical 艹 on top.' },
  { id: 'la-xuejia', unit: 4, pair: ['学', '家'], clueSentence: '这是我的（____）。', answer: '家', explanation: '家 (jiā, home/family) has 豕 under 宀; 学 (xué, study) has three dots and 子.' },
  { id: 'la-tongxiang', unit: 4, pair: ['同', '向'], clueSentence: '我们认方（____）。', answer: '向', explanation: '方向 (fāngxiàng, direction) uses 向 (with a top dot); 同 (tóng, same) has no top dot.' },
  { id: 'la-xiashen', unit: 4, pair: ['夏', '身'], clueSentence: '祝爷爷奶奶（____）体好。', answer: '身', explanation: '身体 (shēntǐ, body/health) uses 身; 夏 (xià, summer) means summer.' },
  { id: 'la-xiaoshui', unit: 4, pair: ['小', '水'], clueSentence: '小明是（____）学生。', answer: '小', explanation: '小学生 (xiǎoxuéshēng, primary school student) uses 小; 水 (shuǐ) means water.' },
];

interface CollocationSet {
  id: string;
  unit: Unit14 | 'final';
  skill: string;
  prompt: string;
  pairs: Array<{ left: string; right: string }>;
  explanation: string;
}

const B2_COLLOCATIONS: CollocationSet[] = [
  {
    id: 'b2-col-u1',
    unit: 1,
    skill: 'Collocations · 连一连',
    prompt: 'Link each verb to its matching object (zw2 综合练习一 p. 23).',
    pairs: [
      { left: '讲', right: '中文' },
      { left: '画', right: '画儿' },
      { left: '写', right: '汉字' },
      { left: '读', right: '儿歌' },
    ],
    explanation: 'Standard Book 2 verb-object pairings: 讲中文, 画画儿, 写汉字, 读儿歌.',
  },
  {
    id: 'b2-col-final',
    unit: 'final',
    skill: 'Collocations · 连一连',
    prompt: 'Match each character to form a Book 2 compound word (zw2 总练习 p. 97).',
    pairs: [
      { left: '喜', right: '欢' },
      { left: '昨', right: '天' },
      { left: '玩', right: '具' },
      { left: '告', right: '诉' },
      { left: '月', right: '亮' },
      { left: '收', right: '拾' },
      { left: '海', right: '洋' },
    ],
    explanation: 'Official Book 2 compound words: 喜欢, 昨天, 玩具, 告诉, 月亮, 收拾, 海洋.',
  },
];

interface McqExerciseSpec {
  id: string;
  unit: Unit14 | 'final';
  skill: string;
  prompt: string;
  detail?: string;
  options: string[];
  answer: string;
  explanation: string;
  lexemeChar?: string;
}

const B2_ODD_ONE_OUT: McqExerciseSpec[] = [
  { id: 'b2-odd-1', unit: 2, skill: 'Word Category · 找不同', prompt: 'Which word does NOT belong to the group? (zw2 综合练习二 p. 47)', detail: '面包 · 牛奶 · 玩具 · 水果', options: ['面包', '牛奶', '玩具', '水果'], answer: '玩具', explanation: '面包, 牛奶, and 水果 are food and drinks; 玩具 (toy) is not.' },
  { id: 'b2-odd-2', unit: 2, skill: 'Word Category · 找不同', prompt: 'Which word does NOT belong to the group? (zw2 综合练习二 p. 47)', detail: '哥哥 · 朋友 · 姐姐 · 奶奶', options: ['哥哥', '朋友', '姐姐', '奶奶'], answer: '朋友', explanation: '哥哥, 姐姐, and 奶奶 are family members; 朋友 (friend) is not.' },
  { id: 'b2-odd-3', unit: 2, skill: 'Word Category · 找不同', prompt: 'Which word does NOT belong to the group? (zw2 综合练习二 p. 47)', detail: '书包 · 本子 · 笔 · 东西', options: ['书包', '本子', '笔', '东西'], answer: '东西', explanation: '书包, 本子, and 笔 are school supplies; 东西 (things) is a general noun.' },
];

const B2_CLOZE: McqExerciseSpec[] = [
  { id: 'b2-cl-1', unit: 3, skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word to fill in the blank (zw2 综合练习三 p. 69).', detail: '小鱼（____）不会飞？', options: ['为什么', '哪里', '什么', '谁'], answer: '为什么', explanation: '为什么 asks "why" — Why cannot little fish fly?', lexemeChar: '为' },
  { id: 'b2-cl-2', unit: 3, skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word to fill in the blank (zw2 综合练习三 p. 69).', detail: '老师在（____）？— 老师在教室外面。', options: ['哪里', '为什么', '什么', '谁'], answer: '哪里', explanation: '哪里 asks "where", matching the location answer 在教室外面.', lexemeChar: '哪' },
  { id: 'b2-cl-3', unit: 3, skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word to fill in the blank (zw2 综合练习三 p. 69).', detail: '我（____）笔写字。', options: ['用', '给', '跟', '在'], answer: '用', explanation: '用 (to use) marks the tool: I write characters with a pen.', lexemeChar: '用' },
  { id: 'b2-cl-4', unit: 3, skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word to fill in the blank (zw2 综合练习三 p. 69).', detail: '妈妈（____）我买了一张生日卡。', options: ['给', '用', '跟', '在'], answer: '给', explanation: '给 (for/to) marks the recipient: Mom bought a birthday card for me.', lexemeChar: '给' },
  { id: 'b2-cl-5', unit: 3, skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word to fill in the blank (zw2 综合练习三 p. 69).', detail: '月亮会不会（____）人走？', options: ['跟', '用', '给', '在'], answer: '跟', explanation: '跟 means "to follow / with", matching Lesson 8 月亮会不会跟人走.', lexemeChar: '跟' },
  { id: 'b2-cl-6', unit: 'final', skill: 'Character Choice · 选字填空', prompt: 'Choose the right character (zw2 总练习 p. 97).', detail: '大脑会思（____）。', options: ['考', '老', '教', '学'], answer: '考', explanation: '思考 (sīkǎo, to think) uses 考, not 老.' },
  { id: 'b2-cl-7', unit: 'final', skill: 'Character Choice · 选字填空', prompt: 'Choose the right character (zw2 总练习 p. 97).', detail: '我（____）白了爷爷的话。', options: ['明', '朋', '名', '目'], answer: '明', explanation: '明白 (míngbai, to understand) uses 明 (日 + 月).', lexemeChar: '明' },
  { id: 'b2-cl-8', unit: 'final', skill: 'Character Choice · 选字填空', prompt: 'Choose the right character (zw2 总练习 p. 97).', detail: '妈妈在家里（____）拾房间。', options: ['收', '叫', '放', '打'], answer: '收', explanation: '收拾房间 (shōushi fángjiān, tidy the room) uses 收.', lexemeChar: '收' },
];

const B3_COLLOCATIONS: CollocationSet[] = [
  {
    id: 'b3-col-u3',
    unit: 3,
    skill: 'Collocations · 连一连',
    prompt: 'Link characters to form Book 3 words (zw3 综合练习三 p. 74).',
    pairs: [
      { left: '奇', right: '怪' },
      { left: '试', right: '验' },
      { left: '故', right: '乡' },
      { left: '决', right: '心' },
      { left: '方', right: '便' },
      { left: '古', right: '代' },
      { left: '发', right: '明' },
      { left: '公', right: '元' },
    ],
    explanation: 'Official Book 3 compounds: 奇怪, 试验, 故乡, 决心, 方便, 古代, 发明, 公元.',
  },
  {
    id: 'b3-col-u4',
    unit: 4,
    skill: 'Collocations · 连一连',
    prompt: 'Link characters to form Book 3 Unit 4 words (zw3 综合练习四 p. 99).',
    pairs: [
      { left: '仍', right: '然' },
      { left: '立', right: '刻' },
      { left: '结', right: '果' },
      { left: '专', right: '心' },
    ],
    explanation: 'Unit 4 key compounds: 仍然, 立刻, 结果, 专心.',
  },
  {
    id: 'b3-col-final',
    unit: 'final',
    skill: 'Collocations · 连一连',
    prompt: 'Match each verb to its Book 3 phrase (zw3 总练习 p. 103).',
    pairs: [
      { left: '量', right: '体温' },
      { left: '讲', right: '故事' },
      { left: '钓', right: '鱼' },
      { left: '采', right: '花蜜' },
      { left: '做', right: '试验' },
      { left: '打', right: '针' },
      { left: '下', right: '大雪' },
    ],
    explanation: 'Book 3 verb-object phrases: 量体温, 讲故事, 钓鱼, 采花蜜, 做试验, 打针, 下大雪.',
  },
];

const B3_CLOZE: McqExerciseSpec[] = [
  { id: 'b3-cl-1', unit: 1, skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word to complete the sentence (zw3 综合练习一 p. 25).', detail: '我吃了早饭（____）去上学。', options: ['就', '真', '起来', '现在'], answer: '就', explanation: '就 marks an immediate next action after finishing breakfast.' },
  { id: 'b3-cl-2', unit: 1, skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word to complete the sentence (zw3 综合练习一 p. 26).', detail: '（____）十二点了，妈妈在家等我们吃饭呢。', options: ['现在', '就', '真', '起来'], answer: '现在', explanation: '现在 (now) gives the current time: It is 12 o\'clock now.', lexemeChar: '现' },
  { id: 'b3-cl-3', unit: 1, skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word to complete the sentence (zw3 综合练习一 p. 26).', detail: '街道交通（____）忙。', options: ['真', '就', '起来', '现在'], answer: '真', explanation: '真 (really) intensifies the adjective 忙: Street traffic is really busy.' },
  { id: 'b3-cl-4', unit: 3, skill: 'Character Choice · 选字填空', prompt: 'Choose the right character (zw3 综合练习三 p. 75).', detail: '红（____）停，绿灯行。', options: ['灯', '纸', '楼', '床'], answer: '灯', explanation: '红灯停，绿灯行 (Stop at red lights, go at green lights) uses 灯.', lexemeChar: '灯' },
  { id: 'b3-cl-5', unit: 3, skill: 'Character Choice · 选字填空', prompt: 'Choose the right character (zw3 综合练习三 p. 74).', detail: '科学家瓦特是（____）国人。', options: ['英', '中', '美', '法'], answer: '英', explanation: 'James Watt (瓦特) was British (英国人).' },
  { id: 'b3-cl-6', unit: 4, skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word (zw3 综合练习四 p. 100).', detail: '小猫（____），一条鱼也没有钓到。', options: ['三心二意', '专心', '马上', '立刻'], answer: '三心二意', explanation: '三心二意 (half-hearted / distracted) explains why the kitten caught no fish.' },
  { id: 'b3-cl-7', unit: 3, skill: 'Context Cloze · 选词填空', prompt: 'Choose the right adjective (zw3 综合练习三 p. 75).', detail: '（____）的科学家', options: ['有名', '好吃', '绿色', '宽宽'], answer: '有名', explanation: '有名的科学家 means "famous scientist".' },
  { id: 'b3-cl-8', unit: 3, skill: 'Context Cloze · 选词填空', prompt: 'Choose the right adjective (zw3 综合练习三 p. 75).', detail: '（____）的街道', options: ['宽宽', '好吃', '绿色', '古老'], answer: '宽宽', explanation: '宽宽的街道 means "wide street", from Book 3 Lesson 1.' },
];

interface ErrorFixSpec {
  id: string;
  unit: Unit14;
  flawed: string;
  answer: string;
  hint: string;
  explanation: string;
}

const B3_ERROR_FIX: ErrorFixSpec[] = [
  { id: 'b3-ef-1', unit: 3, flawed: '爷爷是飞机来坐的。', answer: '爷爷是坐飞机来的。', hint: 'Put the means of transport (坐飞机) before 来.', explanation: 'In Chinese, 坐飞机 comes before 来: 爷爷是坐飞机来的。' },
  { id: 'b3-ef-2', unit: 3, flawed: '红红不明白还是。', answer: '红红还是不明白。', hint: '还是 goes before the negated verb.', explanation: 'The adverb 还是 precedes 不明白: 红红还是不明白。' },
];

interface TrueFalseSpec {
  id: string;
  statement: string;
  answer: 'true' | 'false';
  explanation: string;
}

const B3_TRUE_FALSE: TrueFalseSpec[] = [
  { id: 'b3-tf-1', statement: '过马路时，看见红灯要停，看见绿灯往前走。', answer: 'true', explanation: 'Matches Book 3 Lesson 1 红绿灯: stop on red, walk forward on green.' },
  { id: 'b3-tf-2', statement: '水有时是“汽”，有时是“云”，有时是“雪”。', answer: 'true', explanation: 'Matches Book 3 Lesson 5 我是谁 about water changing state.' },
  { id: 'b3-tf-3', statement: '瓦特的奶奶也不知道壶盖为什么会动。', answer: 'true', explanation: 'In Book 3 Lesson 8, Watt\'s grandmother could not explain why the lid lifted.' },
  { id: 'b3-tf-4', statement: '造纸术是中国古代四大发明之一。', answer: 'true', explanation: 'Matches Book 3 Lesson 9 蔡伦造纸: papermaking is one of the Four Great Inventions.' },
  { id: 'b3-tf-5', statement: '龟兔赛跑时，乌龟不停地向前爬，得了第一名。', answer: 'true', explanation: 'Matches Book 3 Lesson 10 龟兔赛跑: the tortoise kept crawling and won first place.' },
  { id: 'b3-tf-6', statement: '小猫钓鱼不专心，也钓到了一条大鱼。', answer: 'false', explanation: 'False: the kitten caught nothing while distracted (三心二意) and only caught a big fish after focusing (专心).' },
];

const B4_COLLOCATIONS: CollocationSet[] = [
  {
    id: 'b4-col-u1',
    unit: 1,
    skill: 'Collocations · 连一连',
    prompt: 'Match each modifier to the noun it describes (zw4 综合练习一 p. 31).',
    pairs: [
      { left: '长长的', right: '石桥' },
      { left: '美丽的', right: '花' },
      { left: '绿色的', right: '树' },
      { left: '明净的', right: '湖' },
    ],
    explanation: 'Book 4 Unit 1 descriptions: 长长的石桥, 美丽的花, 绿色的树, 明净的湖.',
  },
  {
    id: 'b4-col-u3',
    unit: 3,
    skill: 'Collocations · 连一连',
    prompt: 'Match each verb to its object (zw4 综合练习三 p. 88).',
    pairs: [
      { left: '数', right: '星星' },
      { left: '做', right: '游戏' },
      { left: '爬', right: '树' },
      { left: '砸', right: '水缸' },
      { left: '想', right: '办法' },
      { left: '付', right: '钱' },
    ],
    explanation: 'Book 4 Unit 3 phrases: 数星星, 做游戏, 爬树, 砸水缸, 想办法, 付钱.',
  },
  {
    id: 'b4-col-final',
    unit: 'final',
    skill: 'Collocations · 连一连',
    prompt: 'Link characters to form Book 4 words (zw4 综合练习三 p. 87).',
    pairs: [
      { left: '睡', right: '眠' },
      { left: '辛', right: '苦' },
      { left: '聪', right: '明' },
      { left: '游', right: '戏' },
      { left: '办', right: '法' },
      { left: '夜', right: '晚' },
      { left: '努', right: '力' },
      { left: '著', right: '名' },
    ],
    explanation: 'Official Book 4 words: 睡眠, 辛苦, 聪明, 游戏, 办法, 夜晚, 努力, 著名.',
  },
];

const B4_MEASURE_AND_DE: McqExerciseSpec[] = [
  { id: 'b4-mw-1', unit: 2, skill: 'Measure Words · 量词', prompt: 'Choose the correct measure word (zw4 综合练习二 p. 58).', detail: '两（____）邮票', options: ['张', '封', '本', '头'], answer: '张', explanation: 'Flat objects like stamps (邮票) take 张.' },
  { id: 'b4-mw-2', unit: 2, skill: 'Measure Words · 量词', prompt: 'Choose the correct measure word (zw4 综合练习二 p. 58).', detail: '三（____）信', options: ['封', '张', '本', '群'], answer: '封', explanation: 'Sealed letters (信) take 封.' },
  { id: 'b4-mw-3', unit: 2, skill: 'Measure Words · 量词', prompt: 'Choose the correct measure word (zw4 综合练习二 p. 58).', detail: '一（____）老牛', options: ['头', '群', '封', '张'], answer: '头', explanation: 'Large livestock like cattle (老牛) take 头.' },
  { id: 'b4-mw-4', unit: 2, skill: 'Measure Words · 量词', prompt: 'Choose the correct measure word (zw4 综合练习二 p. 58).', detail: '一（____）猴子', options: ['群', '头', '封', '本'], answer: '群', explanation: '群 counts a group/troop of monkeys (一群猴子).' },
  { id: 'b4-de-1', unit: 4, skill: 'Particles · 的 / 地 / 得', prompt: 'Choose the right particle (zw4 综合练习四 p. 116).', detail: '飞船飞（____）非常快。', options: ['得', '的', '地', '了'], answer: '得', explanation: '得 links the verb 飞 to the degree complement 非常快.' },
  { id: 'b4-de-2', unit: 4, skill: 'Particles · 的 / 地 / 得', prompt: 'Choose the right particle (zw4 综合练习四 p. 116).', detail: '宇航员安全（____）回到了地球。', options: ['地', '的', '得', '着'], answer: '地', explanation: '地 turns 安全 into an adverb modifying the verb 回到.' },
  { id: 'b4-de-3', unit: 4, skill: 'Particles · 的 / 地 / 得', prompt: 'Choose the right particle (zw4 综合练习四 p. 116).', detail: '白云飘在高高（____）蓝天上。', options: ['的', '地', '得', '了'], answer: '的', explanation: '的 links the adjective 高高 to the noun 蓝天.' },
  { id: 'b4-cl-1', unit: 4, skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word (zw4 综合练习四 p. 116).', detail: '大自然的（____）到处都有。', options: ['语言', '蓝天', '晴天', '安静'], answer: '语言', explanation: 'From Book 4 Lesson 11 大自然的语言.' },
  { id: 'b4-cl-2', unit: 'final', skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word (zw4 总练习 p. 118).', detail: '月球是一个非常（____）的世界。', options: ['安静', '努力', '聪明', '语言'], answer: '安静', explanation: 'The moon is a very quiet (安静) world.' },
  { id: 'b4-cl-3', unit: 'final', skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word (zw4 总练习 p. 118).', detail: '司马光砸缸救人，真是一个（____）的孩子。', options: ['聪明', '安静', '努力', '奇妙'], answer: '聪明', explanation: 'Sima Guang broke the vat to save his friend — a clever (聪明) child.' },
  { id: 'b4-cl-4', unit: 'final', skill: 'Context Cloze · 选词填空', prompt: 'Choose the right word (zw4 总练习 p. 118).', detail: '张衡（____）学习，长大后成了著名的天文学家。', options: ['努力', '安静', '可爱', '奇妙'], answer: '努力', explanation: 'Zhang Heng studied diligently (努力) and became a famous astronomer.' },
];

const B4_TYPO_FIX: McqExerciseSpec[] = [
  { id: 'b4-tp-1', unit: 'final', skill: 'Typo Fix · 改错别字', prompt: 'Which character fixes the typo in quotes? (zw4 总练习 p. 117)', detail: '小马看见一头老牛在河边“渴”水。', options: ['喝', '渴', '河', '可'], answer: '喝', explanation: '喝水 (hēshuǐ, drink water) uses mouth radical 口; 渴 (kě) means thirsty.' },
  { id: 'b4-tp-2', unit: 'final', skill: 'Typo Fix · 改错别字', prompt: 'Which character fixes the typo in quotes? (zw4 总练习 p. 117)', detail: '我很喜欢信封上的“由”票。', options: ['邮', '由', '油', '游'], answer: '邮', explanation: '邮票 (yóupiào, postage stamp) uses 邮 with 阝.' },
  { id: 'b4-tp-3', unit: 'final', skill: 'Typo Fix · 改错别字', prompt: 'Which character fixes the typo in quotes? (zw4 总练习 p. 117)', detail: '“乔”两边的石柱上有很多小狮子。', options: ['桥', '乔', '高', '校'], answer: '桥', explanation: '桥 (qiáo, bridge) adds the wood radical 木.' },
  { id: 'b4-tp-4', unit: 'final', skill: 'Typo Fix · 改错别字', prompt: 'Which character fixes the typo in quotes? (zw4 总练习 p. 117)', detail: '司马光一点儿也不惊“荒”。', options: ['慌', '荒', '黄', '忙'], answer: '慌', explanation: '惊慌 (jīnghuāng, panicked) adds the heart radical 忄.' },
  { id: 'b4-tp-5', unit: 1, skill: 'Typo Fix · 改错别字', prompt: 'Which character fixes the typo in quotes? (zw4 综合练习一 p. 32)', detail: '走“玩”长廊，登上万寿山。', options: ['完', '玩', '园', '圆'], answer: '完', explanation: '走完 (finish walking) uses 完 (complete), not 玩 (play).' },
  { id: 'b4-tp-6', unit: 1, skill: 'Typo Fix · 改错别字', prompt: 'Which character fixes the typo in quotes? (zw4 综合练习一 p. 32)', detail: '大“听”的画和里面的是一样的。', options: ['厅', '听', '庭', '亭'], answer: '厅', explanation: '大厅 (dàtīng, great hall) uses 厅, not 听 (listen).' },
];

export interface ScrambleSpec {
  chunks: string[];
  answer: string;
  en: string;
  sourceRef?: string;
}

export const LESSON_SCRAMBLES: Record<string, ScrambleSpec> = {
  // Book 1 (L7-L12)
  '1-7': { chunks: ['我', '是', '小学生'], answer: '我是小学生。', en: 'I am a primary school student.' },
  '1-8': { chunks: ['我', '去', '学校'], answer: '我去学校。', en: 'I go to school.' },
  '1-9': { chunks: ['这', '是', '我的', '家'], answer: '这是我的家。', en: 'This is my home.' },
  '1-10': { chunks: ['我家', '有个', '小', '花园'], answer: '我家有个小花园。', en: 'My home has a small garden.' },
  '1-11': { chunks: ['前面', '是', '东，', '后面', '是', '西'], answer: '前面是东，后面是西。', en: 'East is in front, west is behind.' },
  '1-12': { chunks: ['新年', '真', '热闹'], answer: '新年真热闹。', en: 'New Year is so lively.' },
  // Book 2 (L1-L12)
  '2-1': { chunks: ['我', '在中文学校', '学习'], answer: '我在中文学校学习。', en: 'I study at Chinese school.' },
  '2-2': { chunks: ['这', '是', '你的', '书', '吗'], answer: '这是你的书吗？', en: 'Is this your book?' },
  '2-3': { chunks: ['他', '是', '谁'], answer: '他是谁？', en: 'Who is he?' },
  '2-4': { chunks: ['小朋友', '讲', '礼貌'], answer: '小朋友讲礼貌。', en: 'Children have good manners.' },
  '2-5': { chunks: ['妈妈', '买了', '面包'], answer: '妈妈买了面包。', en: 'Mom bought bread.' },
  '2-6': { chunks: ['我', '会收拾', '小房间'], answer: '我会收拾小房间。', en: 'I can tidy the small room.' },
  '2-7': { chunks: ['用手', '不用脑，', '工作', '做不好'], answer: '用手不用脑，工作做不好。', en: 'Using hands without thinking, work cannot be done well.' },
  '2-8': { chunks: ['月亮', '会不会', '跟人', '走'], answer: '月亮会不会跟人走？', en: 'Does the moon follow people?' },
  '2-9': { chunks: ['为什么', '河水', '会', '流动'], answer: '为什么河水会流动？', en: 'Why does river water flow?' },
  '2-10': { chunks: ['我', '要', '种', '瓜'], answer: '我要种瓜。', en: 'I want to plant melons.' },
  '2-11': { chunks: ['长江', '从西', '流到', '东'], answer: '长江从西流到东。', en: 'The Yangtze River flows from west to east.' },
  '2-12': { chunks: ['我', '想去', '中国', '旅游'], answer: '我想去中国旅游。', en: 'I want to travel to China.' },
  // Book 3 (L1-L12)
  '3-1': { chunks: ['看见', '绿灯', '往前', '走'], answer: '看见绿灯往前走。', en: 'When you see the green light, walk forward.' },
  '3-2': { chunks: ['我', '高高兴兴地', '走出了', '书店'], answer: '我高高兴兴地走出了书店。', en: 'I happily walked out of the bookstore.' },
  '3-3': { chunks: ['我', '去', '医院', '看病'], answer: '我去医院看病。', en: 'I go to the hospital to see a doctor.' },
  '3-4': { chunks: ['一边', '说话', '一边', '听'], answer: '一边说话一边听。', en: 'Speak and listen at the same time.' },
  '3-5': { chunks: ['你们', '知道', '我是谁', '吗'], answer: '你们知道我是谁吗？', en: 'Do you know who I am?' },
  '3-6': { chunks: ['大家', '尝一尝', '就', '知道了'], answer: '大家尝一尝就知道了。', en: 'Everyone will know once they taste it.' },
  '3-7': { chunks: ['床前', '明月光，', '疑是', '地上霜'], answer: '床前明月光，疑是地上霜。', en: 'Moonlight before my bed looks like frost on the ground.' },
  '3-8': { chunks: ['水蒸气', '能让', '壶盖', '动起来'], answer: '水蒸气能让壶盖动起来。', en: 'Steam can make the kettle lid move.' },
  '3-9': { chunks: ['纸', '是', '蔡伦', '发明的'], answer: '纸是蔡伦发明的。', en: 'Paper was invented by Cai Lun.' },
  '3-10': { chunks: ['兔子', '飞快地', '跑了', '出去'], answer: '兔子飞快地跑了出去。', en: 'The hare ran out swiftly.' },
  '3-11': { chunks: ['我', '怎么', '钓不到', '鱼呢'], answer: '我怎么钓不到鱼呢？', en: 'Why cannot I catch any fish?' },
  '3-12': { chunks: ['人们', '又被', '他', '欺骗了'], answer: '人们又被他欺骗了。', en: 'People were deceived by him again.' },
  // Book 4 (L1-L12)
  '4-1': { chunks: ['我的', '中文水平', '是不是', '有了很大提高'], answer: '我的中文水平是不是有了很大提高？', en: 'Has my Chinese improved a lot?' },
  '4-2': { chunks: ['这儿的', '景色', '可', '真美啊'], answer: '这儿的景色可真美啊！', en: 'The scenery here is really beautiful!' },
  '4-3': { chunks: ['凡尔赛宫', '有七百多间', '大厅', '和房间'], answer: '凡尔赛宫有七百多间大厅和房间。', en: 'Versailles has over 700 halls and rooms.' },
  '4-4': { chunks: ['太阳', '不晒', '草', '不绿'], answer: '太阳不晒草不绿。', en: 'Without sunshine, the grass is not green.' },
  '4-5': { chunks: ['河水', '既不像老牛说的', '那样浅，', '也不像松鼠说的那样深'], answer: '河水既不像老牛说的那样浅，也不像松鼠说的那样深。', en: 'The river is neither as shallow as the ox said nor as deep as the squirrel said.' },
  '4-6': { chunks: ['月亮', '不是', '还在天上', '吗'], answer: '月亮不是还在天上吗？', en: 'Isn\'t the moon still in the sky?' },
  '4-7': { chunks: ['春眠', '不觉晓，', '处处', '闻啼鸟'], answer: '春眠不觉晓，处处闻啼鸟。', en: 'Sleeping in spring I miss dawn; everywhere I hear singing birds.' },
  '4-8': { chunks: ['他们', '在花园里玩儿，', '有的做游戏，', '有的爬树'], answer: '他们在花园里玩儿，有的做游戏，有的爬树。', en: 'They played in the garden; some played games, some climbed trees.' },
  '4-9': { chunks: ['爷爷', '过来', '了'], answer: '爷爷过来了。', en: 'Grandpa came over.' },
  '4-10': { chunks: ['什么', '弯弯', '挂', '天边'], answer: '什么弯弯挂天边？', en: 'What hangs curved at the horizon?' },
  '4-11': { chunks: ['他们', '正在', '忙着', '搬家呢'], answer: '他们正在忙着搬家呢。', en: 'They are busy moving house.' },
  '4-12': { chunks: ['一九六九年七月二十日，', '他们', '登上了', '月球'], answer: '一九六九年七月二十日，他们登上了月球。', en: 'On July 20, 1969, they landed on the moon.' },
};

export const BOOK_EXTRA_SCRAMBLES: Record<Book14, ScrambleSpec[]> = {
  1: [
    LESSON_SCRAMBLES['1-7'],
    LESSON_SCRAMBLES['1-10'],
    LESSON_SCRAMBLES['1-11'],
    LESSON_SCRAMBLES['1-12'],
  ],
  2: [
    { chunks: ['我们一家', '去', '买', '东西'], answer: '我们一家去买东西。', en: 'Our family goes shopping.', sourceRef: 'zw2 p. 47' },
    { chunks: ['妈妈', '买了', '玩具'], answer: '妈妈买了玩具。', en: 'Mom bought toys.', sourceRef: 'zw2 p. 47' },
    { chunks: ['我', '会', '收拾', '小房间'], answer: '我会收拾小房间。', en: 'I can tidy the small room.', sourceRef: 'zw2 p. 47' },
    { chunks: ['你们', '想', '去', '哪儿'], answer: '你们想去哪儿？', en: 'Where do you want to go?', sourceRef: 'zw2 p. 95' },
    { chunks: ['我', '不', '去', '动物园'], answer: '我不去动物园。', en: 'I am not going to the zoo.', sourceRef: 'zw2 p. 95' },
    { chunks: ['外面', '要', '下雨', '了'], answer: '外面要下雨了。', en: 'It is about to rain outside.', sourceRef: 'zw2 p. 95' },
  ],
  3: [
    { chunks: ['兔子', '不停地', '向前', '跑'], answer: '兔子不停地向前跑。', en: 'The hare ran forward without stopping.', sourceRef: 'zw3 p. 100' },
    { chunks: ['小猫', '怎么', '钓不到', '鱼'], answer: '小猫怎么钓不到鱼？', en: 'Why cannot the kitten catch fish?', sourceRef: 'zw3 p. 100' },
    { chunks: ['大家', '又被', '放羊的孩子', '欺骗了'], answer: '大家又被放羊的孩子欺骗了。', en: 'Everyone was fooled again by the shepherd boy.', sourceRef: 'zw3 p. 100' },
    { chunks: ['人们', '被', '那个坏孩子', '骗了'], answer: '人们被那个坏孩子骗了。', en: 'People were fooled by that naughty boy.', sourceRef: 'zw3 p. 104' },
    { chunks: ['小乌龟', '慢慢地', '向前', '爬'], answer: '小乌龟慢慢地向前爬。', en: 'The little tortoise crawled forward slowly.', sourceRef: 'zw3 p. 104' },
    { chunks: ['我', '能用', '中文', '写信'], answer: '我能用中文写信。', en: 'I can write letters in Chinese.', sourceRef: 'zw3 p. 104' },
    { chunks: ['妈妈', '一尝', '就', '知道了'], answer: '妈妈一尝就知道了。', en: 'Mom knew as soon as she tasted it.', sourceRef: 'zw3 p. 104' },
  ],
  4: [
    { chunks: ['月球上', '到处', '都是', '阳光'], answer: '月球上到处都是阳光。', en: 'Sunlight is everywhere on the moon.', sourceRef: 'zw4 p. 118' },
    { chunks: ['这儿的', '景色', '可', '真美啊'], answer: '这儿的景色可真美啊！', en: 'The scenery here is really beautiful!', sourceRef: 'zw4 p. 118' },
    { chunks: ['我的', '中文水平', '是不是', '有了很大提高'], answer: '我的中文水平是不是有了很大提高？', en: 'Has my Chinese improved a lot?', sourceRef: 'zw4 p. 118' },
    { chunks: ['大自然', '也', '有', '语言', '吗'], answer: '大自然也有语言吗？', en: 'Does nature also have a language?', sourceRef: 'zw4 p. 118' },
    LESSON_SCRAMBLES['4-4'],
    LESSON_SCRAMBLES['4-6'],
    LESSON_SCRAMBLES['4-11'],
    LESSON_SCRAMBLES['4-12'],
  ],
};

// ============================================================================
// Reusable question builders (strictly auto-gradable, zero visualCueWord leaks)
// ============================================================================

function buildAudioToHanzi(
  id: string,
  target: PrereqChar,
  pool: readonly PrereqChar[],
  seed: number,
  section: HskSection,
  part: string,
  maxAudioPlays?: number
): QuizQuestion {
  const distractors = pickUniqueStrings(
    target.char,
    pool.filter((c) => c.char !== target.char).map((c) => c.char),
    3,
    seed
  );
  const options = shuffleSeeded([target.char, ...distractors], seed + 17);
  return {
    id,
    kind: 'mcq',
    skill: 'Listening · 听音辨字',
    prompt: 'Listen and choose the matching character.',
    audioText: target.char,
    options,
    answer: target.char,
    hint: `Meaning: ${target.gloss}`,
    explanation: `${target.char} (${target.pinyin}) means "${target.gloss}" (Book ${target.book} · L${target.lesson}).`,
    lexemeId: resolveCharacterLexemeId(target.char),
    hskSection: section,
    hskPart: part,
    ...(maxAudioPlays ? { maxAudioPlays } : {}),
  };
}

function buildAudioToMeaning(
  id: string,
  target: PrereqChar,
  pool: readonly PrereqChar[],
  seed: number,
  section: HskSection,
  part: string,
  maxAudioPlays?: number
): QuizQuestion {
  const distractors = pickUniqueStrings(
    target.gloss,
    pool.filter((c) => c.char !== target.char).map((c) => c.gloss),
    3,
    seed
  );
  const options = shuffleSeeded([target.gloss, ...distractors], seed + 29);
  return {
    id,
    kind: 'mcq',
    skill: 'Listening · 听音辨义',
    prompt: 'Listen and choose the English meaning.',
    audioText: target.char,
    options,
    answer: target.gloss,
    explanation: `${target.char} (${target.pinyin}) means "${target.gloss}" (Book ${target.book} · L${target.lesson}).`,
    lexemeId: resolveCharacterLexemeId(target.char),
    hskSection: section,
    hskPart: part,
    ...(maxAudioPlays ? { maxAudioPlays } : {}),
  };
}

function buildPinyinMcq(
  id: string,
  target: PrereqChar,
  pool: readonly PrereqChar[],
  seed: number,
  opts: {
    listening: boolean;
    section: HskSection;
    part: string;
    maxAudioPlays?: number;
  }
): QuizQuestion {
  const shifted = [1, 2, 3].map((s) => shiftPinyinTone(target.pinyin, s));
  const poolPinyins = pool.filter((c) => c.char !== target.char).map((c) => c.pinyin);
  const distractors = pickUniqueStrings(target.pinyin, [...shifted, ...poolPinyins], 3, seed);
  const options = shuffleSeeded([target.pinyin, ...distractors], seed + 41);
  return {
    id,
    kind: 'mcq',
    skill: opts.listening ? 'Listening · 听音辨调' : 'Pinyin & Tones · 拼音声调',
    prompt: opts.listening
      ? 'Listen and choose the exact Pinyin and tone.'
      : 'Choose the exact Pinyin and tone for this character.',
    ...(opts.listening ? { audioText: target.char } : { promptZh: target.char }),
    options,
    answer: target.pinyin,
    explanation: `${target.char} is pronounced ${target.pinyin} (${target.gloss}) — Book ${target.book} · L${target.lesson}.`,
    lexemeId: resolveCharacterLexemeId(target.char),
    hskSection: opts.section,
    hskPart: opts.part,
    ...(opts.maxAudioPlays ? { maxAudioPlays: opts.maxAudioPlays } : {}),
  };
}

function buildMeaningMcq(
  id: string,
  target: PrereqChar,
  pool: readonly PrereqChar[],
  seed: number,
  section: HskSection,
  part: string
): QuizQuestion {
  const distractors = pickUniqueStrings(
    target.gloss,
    pool.filter((c) => c.char !== target.char).map((c) => c.gloss),
    3,
    seed
  );
  const options = shuffleSeeded([target.gloss, ...distractors], seed + 53);
  return {
    id,
    kind: 'mcq',
    skill: 'Vocabulary · 词义辨析',
    prompt: 'Choose the correct English meaning.',
    promptZh: target.char,
    options,
    answer: target.gloss,
    explanation: `${target.char} (${target.pinyin}) means "${target.gloss}".`,
    lexemeId: resolveCharacterLexemeId(target.char),
    hskSection: section,
    hskPart: part,
  };
}

function buildCharMatching(
  id: string,
  primaryPool: readonly PrereqChar[],
  fallbackPool: readonly PrereqChar[],
  seed: number,
  section: HskSection,
  part: string,
  label: string
): QuizQuestion {
  const ordered = [
    ...shuffleSeeded(primaryPool, seed),
    ...shuffleSeeded(fallbackPool, seed + 103),
  ];
  const pairs: MatchingPair[] = [];
  const usedLeft = new Set<string>();
  const usedRight = new Set<string>();

  for (const ch of ordered) {
    if (pairs.length >= 4) break;
    const normRight = normalizeQuizAnswer(ch.gloss);
    if (usedLeft.has(ch.char) || !normRight || usedRight.has(normRight)) continue;
    usedLeft.add(ch.char);
    usedRight.add(normRight);
    pairs.push({
      id: `${id}-p${pairs.length + 1}`,
      left: ch.char,
      right: ch.gloss,
      leftSub: ch.pinyin,
    });
  }

  return {
    id,
    kind: 'matching',
    skill: `Matching · ${label}`,
    prompt: 'Match each character to its English meaning.',
    pairs,
    answer: serializeMatchingAnswer(pairs),
    explanation: pairs.map((p) => `${p.left} (${p.leftSub}) = ${p.right}`).join(' · '),
    hskSection: section,
    hskPart: part,
  };
}

function buildCollocationMatching(
  id: string,
  spec: CollocationSet,
  seed: number,
  section: HskSection,
  part: string
): QuizQuestion {
  const chosen = pickRotated(spec.pairs, 4, seed);
  const pairs: MatchingPair[] = chosen.map((p, idx) => ({
    id: `${id}-p${idx + 1}`,
    left: p.left,
    right: p.right,
  }));
  return {
    id,
    kind: 'matching',
    skill: spec.skill,
    prompt: spec.prompt,
    pairs,
    answer: serializeMatchingAnswer(pairs),
    explanation: spec.explanation,
    hskSection: section,
    hskPart: part,
  };
}

function buildContextBlankMcq(
  id: string,
  target: PrereqChar,
  book: Book14,
  pool: readonly PrereqChar[],
  seed: number,
  section: HskSection,
  part: string
): QuizQuestion {
  const compound = pickContextCompound(target.char, book);
  if (!compound) {
    return buildMeaningMcq(id, target, pool, seed, section, part);
  }
  const blanked = compound.replace(target.char, '____');
  const distractors = pickUniqueStrings(
    target.char,
    pool.filter((c) => c.char !== target.char).map((c) => c.char),
    3,
    seed
  );
  const options = shuffleSeeded([target.char, ...distractors], seed + 71);
  return {
    id,
    kind: 'mcq',
    skill: 'Context · 选字组词',
    prompt: 'Choose the character that completes this word.',
    detail: `${blanked} (${target.gloss})`,
    options,
    answer: target.char,
    hint: `Pinyin: ${target.pinyin}`,
    explanation: `${compound} — ${target.char} (${target.pinyin}) means "${target.gloss}".`,
    lexemeId: resolveCharacterLexemeId(target.char),
    hskSection: section,
    hskPart: part,
  };
}

function buildStrictDictation(
  id: string,
  target: PrereqChar,
  section: HskSection,
  part: string
): QuizQuestion {
  return {
    id,
    kind: 'pinyin-to-hanzi',
    skill: 'Dictation · 看拼音写汉字',
    prompt: '看拼音写汉字 · Type or write the matching Hanzi.',
    detail: `${target.pinyin} — ${target.gloss}`,
    audioText: target.char,
    answer: target.char,
    hint: `Book ${target.book} · L${target.lesson}`,
    explanation: `${target.pinyin} (${target.gloss}) is written ${target.char}.`,
    lexemeId: resolveCharacterLexemeId(target.char),
    hskSection: section,
    hskPart: part,
  };
}

function buildStrokeQuestion(
  id: string,
  target: PrereqChar,
  section: HskSection,
  part: string
): QuizQuestion {
  return {
    id,
    kind: 'stroke',
    skill: 'Stroke Recall · 笔顺书写',
    prompt: `Write ${target.char} (${target.pinyin}) in correct stroke order.`,
    detail: target.gloss,
    audioText: target.char,
    strokeTarget: target.char,
    answer: target.char,
    explanation: `${target.char} (${target.pinyin}: ${target.gloss}) — Book ${target.book} · L${target.lesson}.`,
    lexemeId: resolveCharacterLexemeId(target.char),
    hskSection: section,
    hskPart: part,
  };
}

function buildScrambleQuestion(
  id: string,
  spec: ScrambleSpec,
  seed: number,
  section: HskSection,
  part: string
): QuizQuestion {
  return {
    id,
    kind: 'scramble',
    skill: 'Word Order · 连词成句',
    prompt: spec.sourceRef
      ? `Put the tiles in order to form the sentence (${spec.sourceRef}).`
      : 'Put the tiles in order to form the textbook sentence.',
    detail: spec.en,
    audioText: spec.answer,
    chunks: shuffleSeeded(spec.chunks, seed),
    answer: spec.answer,
    explanation: `${spec.answer} (${spec.en})`,
    hskSection: section,
    hskPart: part,
  };
}

function buildMcqFromSpec(
  id: string,
  spec: McqExerciseSpec,
  seed: number,
  section: HskSection,
  part: string
): QuizQuestion {
  return {
    id,
    kind: 'mcq',
    skill: spec.skill,
    prompt: spec.prompt,
    ...(spec.detail ? { detail: spec.detail } : {}),
    options: shuffleSeeded(spec.options, seed),
    answer: spec.answer,
    explanation: spec.explanation,
    ...(spec.lexemeChar ? { lexemeId: resolveCharacterLexemeId(spec.lexemeChar) } : {}),
    hskSection: section,
    hskPart: part,
  };
}

function buildSynthesisMcq(
  id: string,
  spec: SynthesisSpec,
  seed: number,
  section: HskSection,
  part: string
): QuizQuestion {
  return {
    id,
    kind: 'mcq',
    skill: 'Composition · 照例子写汉字',
    prompt: 'Combine these parts to form a Book 1 character (zw1 总练习 p. 80).',
    detail: `${spec.parts} → ____`,
    options: shuffleSeeded(spec.options, seed),
    answer: spec.answer,
    hint: `${spec.pinyin} — ${spec.gloss}`,
    explanation: `${spec.parts} → ${spec.answer} (${spec.pinyin}: ${spec.gloss}).`,
    lexemeId: resolveCharacterLexemeId(spec.answer),
    hskSection: section,
    hskPart: part,
  };
}

function buildSynthesisFillBlank(
  id: string,
  spec: SynthesisSpec,
  section: HskSection,
  part: string
): QuizQuestion {
  return {
    id,
    kind: 'fill-blank',
    skill: 'Composition · 照例子写汉字',
    prompt: 'Combine these parts and type the resulting character (zw1 总练习 p. 80).',
    detail: `${spec.parts} → ____ (${spec.pinyin}, ${spec.gloss})`,
    answer: spec.answer,
    acceptedAnswers: [spec.answer],
    explanation: `${spec.parts} → ${spec.answer} (${spec.pinyin}: ${spec.gloss}).`,
    lexemeId: resolveCharacterLexemeId(spec.answer),
    hskSection: section,
    hskPart: part,
  };
}

function buildLookAlikeMcq(
  id: string,
  spec: LookAlikeQuizSpec,
  bookPool: readonly PrereqChar[],
  seed: number,
  section: HskSection,
  part: string
): QuizQuestion {
  const pairSet = new Set(spec.pair);
  const extras = pickUniqueStrings(
    spec.answer,
    bookPool.filter((c) => !pairSet.has(c.char)).map((c) => c.char),
    2,
    seed
  );
  const options = shuffleSeeded([...spec.pair, ...extras], seed + 13);
  return {
    id,
    kind: 'mcq',
    skill: 'Look-Alikes · 比一比',
    prompt: `Compare ${spec.pair[0]} / ${spec.pair[1]} and choose the right character.`,
    detail: spec.clueSentence,
    options,
    answer: spec.answer,
    explanation: spec.explanation,
    lexemeId: resolveCharacterLexemeId(spec.answer),
    hskSection: section,
    hskPart: part,
  };
}

// ============================================================================
// 1. Per-Lesson Quizzes (48 quizzes: 10 questions = 3 Listening / 4 Reading / 3 Writing)
// ============================================================================

export function buildBook1To4LessonQuiz(
  book: Book14,
  lesson: number,
  variant = 0
): Quiz {
  const id = `b${book}-lesson-${lesson}`;
  const meta = getBook1To4Lesson(book, lesson);
  const lessonChars = getLessonChars(book, lesson);
  const bookPool = getBookChars(book);
  const unit = Math.ceil(lesson / 3) as Unit14;
  const seed = hashString(`${id}#${variant}`);

  const picked = shuffleSeeded(lessonChars, seed + 11);
  const at = (i: number) => picked[i % picked.length];

  const questions: QuizQuestion[] = [
    // Listening (3)
    buildAudioToHanzi(`${id}-l1`, at(0), bookPool, seed + 101, 'listening', '听力 · 听音辨字'),
    buildAudioToMeaning(`${id}-l2`, at(1), bookPool, seed + 102, 'listening', '听力 · 听音辨义'),
    buildPinyinMcq(`${id}-l3`, at(2), bookPool, seed + 103, {
      listening: true,
      section: 'listening',
      part: '听力 · 听音辨调',
    }),
    // Reading (4)
    buildMeaningMcq(`${id}-r1`, at(3), bookPool, seed + 201, 'reading', '阅读 · 词义辨析'),
    buildPinyinMcq(`${id}-r2`, at(4), bookPool, seed + 202, {
      listening: false,
      section: 'reading',
      part: '阅读 · 拼音声调',
    }),
    buildCharMatching(
      `${id}-r3`,
      picked,
      bookPool,
      seed + 203,
      'reading',
      '阅读 · 字义连线',
      '字义连线'
    ),
    buildContextBlankMcq(`${id}-r4`, at(5), book, bookPool, seed + 204, 'reading', '阅读 · 选字组词'),
    // Writing (3)
    buildStrictDictation(`${id}-w1`, at(6), 'writing', '书写 · 看拼音写汉字'),
    buildStrokeQuestion(`${id}-w2`, at(7), 'writing', '书写 · 笔顺书写'),
  ];

  const scrambleSpec = LESSON_SCRAMBLES[`${book}-${lesson}`];
  if (scrambleSpec) {
    questions.push(
      buildScrambleQuestion(`${id}-w3`, scrambleSpec, seed + 303, 'writing', '书写 · 连词成句')
    );
  } else {
    questions.push(
      buildStrokeQuestion(`${id}-w3`, at(8), 'writing', '书写 · 笔顺书写')
    );
  }

  return {
    id,
    variant,
    kind: 'lesson',
    bookNumber: book,
    lessonId: id,
    unitNumber: unit,
    title: `Book ${book} · 第${lesson}课 ${meta?.title ?? `Lesson ${lesson}`}`,
    subtitle: `${meta?.titleEn ?? `Lesson ${lesson}`} · ${lessonChars.length} 生字`,
    questions,
  };
}

// ============================================================================
// 2. Unit Reviews 综合练习 (16 quizzes: 14 questions = 3 Listening / 7 Reading / 4 Writing)
// ============================================================================

export function buildBook1To4UnitReview(
  book: Book14,
  unit: Unit14,
  variant = 0
): Quiz {
  const id = `b${book}-review-${unit}`;
  const startLesson = (unit - 1) * 3 + 1;
  const endLesson = unit * 3;
  const unitChars = getUnitChars(book, unit);
  const bookPool = getBookChars(book);
  const seed = hashString(`${id}#${variant}`);
  const picked = shuffleSeeded(unitChars, seed + 19);
  const at = (i: number) => picked[i % picked.length];

  // Listening (3)
  const listening: QuizQuestion[] = [
    buildAudioToHanzi(`${id}-l1`, at(0), bookPool, seed + 111, 'listening', '听力 · 听音辨字'),
    buildAudioToHanzi(`${id}-l2`, at(1), bookPool, seed + 112, 'listening', '听力 · 听音辨字'),
    buildPinyinMcq(`${id}-l3`, at(2), bookPool, seed + 113, {
      listening: true,
      section: 'listening',
      part: '听力 · 听音辨调',
    }),
  ];

  // Reading (7): authentic 综合练习 items first, topped up cleanly from unit pool
  const reading: QuizQuestion[] = [];
  if (book === 1) {
    const las = shuffleSeeded(
      B1_LOOKALIKES.filter((x) => x.unit === unit),
      seed + 210
    ).slice(0, 2);
    las.forEach((la, i) => {
      reading.push(
        buildLookAlikeMcq(`${id}-r-la-${i + 1}`, la, bookPool, seed + 220 + i, 'reading', '阅读 · 比一比')
      );
    });
    const syns = shuffleSeeded(
      B1_SYNTHESIS.filter((s) => s.unit === unit),
      seed + 230
    ).slice(0, 2);
    syns.forEach((s, i) => {
      reading.push(
        buildSynthesisMcq(`${id}-r-syn-${i + 1}`, s, seed + 240 + i, 'reading', '阅读 · 照例子写汉字')
      );
    });
  } else if (book === 2) {
    for (const col of B2_COLLOCATIONS.filter((c) => c.unit === unit)) {
      reading.push(buildCollocationMatching(`${id}-r-col`, col, seed + 210, 'reading', '阅读 · 连一连'));
    }
    for (const odd of shuffleSeeded(B2_ODD_ONE_OUT.filter((o) => o.unit === unit), seed + 220).slice(0, 2)) {
      reading.push(buildMcqFromSpec(`${id}-r-${odd.id}`, odd, seed + 225, 'reading', '阅读 · 找不同'));
    }
    for (const cl of shuffleSeeded(B2_CLOZE.filter((c) => c.unit === unit), seed + 230).slice(0, 3)) {
      reading.push(buildMcqFromSpec(`${id}-r-${cl.id}`, cl, seed + 235, 'reading', '阅读 · 选词填空'));
    }
  } else if (book === 3) {
    for (const col of B3_COLLOCATIONS.filter((c) => c.unit === unit)) {
      reading.push(buildCollocationMatching(`${id}-r-col`, col, seed + 210, 'reading', '阅读 · 连一连'));
    }
    for (const cl of shuffleSeeded(B3_CLOZE.filter((c) => c.unit === unit), seed + 220).slice(0, 3)) {
      reading.push(buildMcqFromSpec(`${id}-r-${cl.id}`, cl, seed + 225, 'reading', '阅读 · 选词填空'));
    }
    for (const ef of B3_ERROR_FIX.filter((e) => e.unit === unit).slice(0, 1)) {
      reading.push({
        id: `${id}-r-${ef.id}`,
        kind: 'fill-blank',
        skill: 'Error Correction · 改病句',
        prompt: 'Rewrite the sentence with the correct word order (zw3 综合练习三 p. 75).',
        detail: ef.flawed,
        answer: ef.answer,
        acceptedAnswers: [ef.answer],
        hint: ef.hint,
        explanation: ef.explanation,
        hskSection: 'reading',
        hskPart: '阅读 · 改病句',
      });
    }
  } else {
    for (const col of B4_COLLOCATIONS.filter((c) => c.unit === unit)) {
      reading.push(buildCollocationMatching(`${id}-r-col`, col, seed + 210, 'reading', '阅读 · 连一连'));
    }
    for (const tp of B4_TYPO_FIX.filter((t) => t.unit === unit).slice(0, 2)) {
      reading.push(buildMcqFromSpec(`${id}-r-${tp.id}`, tp, seed + 220, 'reading', '阅读 · 改错别字'));
    }
    for (const mw of shuffleSeeded(B4_MEASURE_AND_DE.filter((m) => m.unit === unit), seed + 230).slice(0, 3)) {
      reading.push(buildMcqFromSpec(`${id}-r-${mw.id}`, mw, seed + 235, 'reading', '阅读 · 语言运用'));
    }
  }

  // Always include one 4-pair unit character matching item if room
  if (reading.length < 7) {
    reading.push(
      buildCharMatching(`${id}-r-match`, picked, bookPool, seed + 260, 'reading', '阅读 · 字义连线', '单元生字连线')
    );
  }
  let fillIdx = 0;
  while (reading.length < 7) {
    const ch = at(3 + fillIdx);
    reading.push(
      fillIdx % 2 === 0
        ? buildContextBlankMcq(`${id}-r-ctx-${fillIdx}`, ch, book, bookPool, seed + 270 + fillIdx, 'reading', '阅读 · 选字组词')
        : buildMeaningMcq(`${id}-r-mean-${fillIdx}`, ch, bookPool, seed + 280 + fillIdx, 'reading', '阅读 · 词义辨析')
    );
    fillIdx += 1;
  }

  // Writing (4): 1 dictation + 2 stroke + 1 scramble (or synthesis fill-blank for B1 U1-U2)
  const writing: QuizQuestion[] = [
    buildStrictDictation(`${id}-w1`, at(7), 'writing', '书写 · 看拼音写汉字'),
    buildStrokeQuestion(`${id}-w2`, at(8), 'writing', '书写 · 笔顺书写'),
    buildStrokeQuestion(`${id}-w3`, at(9), 'writing', '书写 · 笔顺书写'),
  ];

  const unitScrambles = [startLesson, startLesson + 1, startLesson + 2]
    .map((ln) => LESSON_SCRAMBLES[`${book}-${ln}`])
    .filter((s): s is ScrambleSpec => Boolean(s));

  if (unitScrambles.length > 0) {
    const pickScramble = shuffleSeeded(unitScrambles, seed + 305)[0];
    writing.push(
      buildScrambleQuestion(`${id}-w4`, pickScramble, seed + 310, 'writing', '书写 · 连词成句')
    );
  } else {
    const synFallback =
      B1_SYNTHESIS.find((s) => s.unit === unit) ?? shuffleSeeded(B1_SYNTHESIS, seed + 311)[0];
    writing.push(
      buildSynthesisFillBlank(`${id}-w4`, synFallback, 'writing', '书写 · 照例子写汉字')
    );
  }

  return {
    id,
    variant,
    kind: 'review',
    bookNumber: book,
    unitNumber: unit,
    title: `Book ${book} · 综合练习（${UNIT_NUMERAL[unit - 1]}）`,
    subtitle: `Unit ${unit} Review (Lessons ${startLesson}–${endLesson})`,
    questions: [...listening, ...reading.slice(0, 7), ...writing],
  };
}

// ============================================================================
// 3. Comprehensive Book Mastery Tests 总练习 (4 tests: 20 questions = 6/8/6, 20 min)
// ============================================================================

export function buildBook1To4FinalTest(book: Book14, variant = 0): Quiz {
  const id = `b${book}-final-test`;
  const bookPool = getBookChars(book);
  const seed = hashString(`${id}#${variant}`);

  // Sample evenly across units 1-4 so every final test covers the whole book
  const byUnit = ([1, 2, 3, 4] as const).flatMap((u) =>
    shuffleSeeded(getUnitChars(book, u), seed + u * 31).slice(0, 4)
  );
  const sample = shuffleSeeded(byUnit, seed + 401);
  const at = (i: number) => sample[i % sample.length];

  // Listening (6): 3 audio-to-Hanzi + 2 audio-to-meaning + 1 audio-to-Pinyin (twice-only)
  const listening: QuizQuestion[] = [
    buildAudioToHanzi(`${id}-l1`, at(0), bookPool, seed + 501, 'listening', '听力 · 听音辨字', 2),
    buildAudioToHanzi(`${id}-l2`, at(1), bookPool, seed + 502, 'listening', '听力 · 听音辨字', 2),
    buildAudioToHanzi(`${id}-l3`, at(2), bookPool, seed + 503, 'listening', '听力 · 听音辨字', 2),
    buildAudioToMeaning(`${id}-l4`, at(3), bookPool, seed + 504, 'listening', '听力 · 听音辨义', 2),
    buildAudioToMeaning(`${id}-l5`, at(4), bookPool, seed + 505, 'listening', '听力 · 听音辨义', 2),
    buildPinyinMcq(`${id}-l6`, at(5), bookPool, seed + 506, {
      listening: true,
      section: 'listening',
      part: '听力 · 听音辨调',
      maxAudioPlays: 2,
    }),
  ];

  // Reading (8): heavily drawn from each book's authentic 总练习
  const reading: QuizQuestion[] = [];
  if (book === 1) {
    shuffleSeeded(B1_SYNTHESIS, seed + 601).slice(0, 3).forEach((s, i) => {
      reading.push(
        buildSynthesisMcq(`${id}-r-syn-${i + 1}`, s, seed + 610 + i, 'reading', '阅读 · 照例子写汉字')
      );
    });
    shuffleSeeded(B1_LOOKALIKES, seed + 621).slice(0, 3).forEach((la, i) => {
      reading.push(
        buildLookAlikeMcq(`${id}-r-la-${i + 1}`, la, bookPool, seed + 630 + i, 'reading', '阅读 · 比一比')
      );
    });
  } else if (book === 2) {
    const finalCol = B2_COLLOCATIONS.find((c) => c.unit === 'final')!;
    reading.push(buildCollocationMatching(`${id}-r-col`, finalCol, seed + 601, 'reading', '阅读 · 连一连'));
    shuffleSeeded(B2_CLOZE.filter((c) => c.unit === 'final'), seed + 611).forEach((cl, i) => {
      reading.push(buildMcqFromSpec(`${id}-r-${cl.id}-${i}`, cl, seed + 620 + i, 'reading', '阅读 · 选字填空'));
    });
    shuffleSeeded(B2_ODD_ONE_OUT, seed + 631).slice(0, 2).forEach((odd, i) => {
      reading.push(buildMcqFromSpec(`${id}-r-${odd.id}-${i}`, odd, seed + 640 + i, 'reading', '阅读 · 找不同'));
    });
  } else if (book === 3) {
    const finalCol = B3_COLLOCATIONS.find((c) => c.unit === 'final')!;
    reading.push(buildCollocationMatching(`${id}-r-col`, finalCol, seed + 601, 'reading', '阅读 · 连一连'));
    shuffleSeeded(B3_TRUE_FALSE, seed + 611).slice(0, 4).forEach((tf, i) => {
      reading.push({
        id: `${id}-r-${tf.id}-${i}`,
        kind: 'true-false',
        skill: 'Reading · 读课文判断正误',
        prompt: 'According to Book 3, is this statement true or false? (zw3 总练习 p. 104)',
        promptZh: tf.statement,
        options: ['true', 'false'],
        answer: tf.answer,
        explanation: tf.explanation,
        hskSection: 'reading',
        hskPart: '阅读 · 判断正误',
      });
    });
    const ef = shuffleSeeded(B3_ERROR_FIX, seed + 621)[0];
    reading.push({
      id: `${id}-r-${ef.id}`,
      kind: 'fill-blank',
      skill: 'Error Correction · 改病句',
      prompt: 'Rewrite the sentence with the correct word order (zw3 综合练习三 p. 75).',
      detail: ef.flawed,
      answer: ef.answer,
      acceptedAnswers: [ef.answer],
      hint: ef.hint,
      explanation: ef.explanation,
      hskSection: 'reading',
      hskPart: '阅读 · 改病句',
    });
  } else {
    const finalCol = B4_COLLOCATIONS.find((c) => c.unit === 'final')!;
    reading.push(buildCollocationMatching(`${id}-r-col`, finalCol, seed + 601, 'reading', '阅读 · 连一连'));
    shuffleSeeded(B4_TYPO_FIX, seed + 611).slice(0, 3).forEach((tp, i) => {
      reading.push(buildMcqFromSpec(`${id}-r-${tp.id}-${i}`, tp, seed + 620 + i, 'reading', '阅读 · 改错别字'));
    });
    shuffleSeeded(B4_MEASURE_AND_DE, seed + 631).slice(0, 3).forEach((mw, i) => {
      reading.push(buildMcqFromSpec(`${id}-r-${mw.id}-${i}`, mw, seed + 640 + i, 'reading', '阅读 · 语言运用'));
    });
  }

  // Ensure a cross-unit matching question is present (especially for Book 1)
  if (!reading.some((q) => q.kind === 'matching') && reading.length < 8) {
    reading.push(
      buildCharMatching(`${id}-r-match`, sample, bookPool, seed + 660, 'reading', '阅读 · 字义连线', '综合字义连线')
    );
  }
  let fillIdx = 0;
  while (reading.length < 8) {
    const ch = at(6 + fillIdx);
    reading.push(
      buildContextBlankMcq(`${id}-r-ctx-${fillIdx}`, ch, book, bookPool, seed + 670 + fillIdx, 'reading', '阅读 · 选字组词')
    );
    fillIdx += 1;
  }

  // Writing (6): 2 dictation + 2 stroke + 2 scramble (B1 uses 1 scramble + 1 synthesis fill-blank)
  const writing: QuizQuestion[] = [
    buildStrictDictation(`${id}-w1`, at(9), 'writing', '书写 · 看拼音写汉字'),
    buildStrictDictation(`${id}-w2`, at(10), 'writing', '书写 · 看拼音写汉字'),
    buildStrokeQuestion(`${id}-w3`, at(11), 'writing', '书写 · 笔顺书写'),
    buildStrokeQuestion(`${id}-w4`, at(12), 'writing', '书写 · 笔顺书写'),
  ];

  const finalScrambles = shuffleSeeded(BOOK_EXTRA_SCRAMBLES[book], seed + 701);
  writing.push(
    buildScrambleQuestion(`${id}-w5`, finalScrambles[0], seed + 710, 'writing', '书写 · 连词成句')
  );
  if (book === 1) {
    const syn = shuffleSeeded(B1_SYNTHESIS, seed + 721)[0];
    writing.push(buildSynthesisFillBlank(`${id}-w6`, syn, 'writing', '书写 · 照例子写汉字'));
  } else {
    writing.push(
      buildScrambleQuestion(`${id}-w6`, finalScrambles[1], seed + 720, 'writing', '书写 · 连词成句')
    );
  }

  return {
    id,
    variant,
    kind: 'review',
    bookNumber: book,
    title: `Book ${book} Mastery Test · 总练习`,
    subtitle: `Comprehensive Assessment (Lessons 1–12 · ${bookPool.length} 生字)`,
    timeLimitSec: 1200,
    hskLevelLabel: `中文第${book}册 · 总练习 Mastery Test (20 min)`,
    questions: [...listening, ...reading.slice(0, 8), ...writing],
  };
}

// ============================================================================
// Exports & Variant Cache
// ============================================================================

export const BOOKS1TO4_LESSON_QUIZZES: Quiz[] = BOOK1_TO_4_LESSONS.map((m) =>
  buildBook1To4LessonQuiz(m.book, m.lesson, 0)
);

export const BOOKS1TO4_UNIT_REVIEWS: Quiz[] = ([1, 2, 3, 4] as const).flatMap((book) =>
  ([1, 2, 3, 4] as const).map((unit) => buildBook1To4UnitReview(book, unit, 0))
);

export const BOOKS1TO4_BOOK_TESTS: Quiz[] = ([1, 2, 3, 4] as const).map((book) =>
  buildBook1To4FinalTest(book, 0)
);

export const ALL_BOOKS1TO4_QUIZZES: Quiz[] = [
  ...BOOKS1TO4_LESSON_QUIZZES,
  ...BOOKS1TO4_UNIT_REVIEWS,
  ...BOOKS1TO4_BOOK_TESTS,
];

export const BOOKS1TO4_QUIZ_BY_ID: Map<string, Quiz> = new Map(
  ALL_BOOKS1TO4_QUIZZES.map((quiz) => [quiz.id, quiz])
);

const b14VariantCache = new Map<string, Quiz>();

export function getBook1To4QuizById(id: string | undefined | null): Quiz | undefined {
  if (!id) return undefined;
  return BOOKS1TO4_QUIZ_BY_ID.get(id);
}

export function getBook1To4QuizVariant(id: string | undefined | null, variant = 0): Quiz | undefined {
  if (!id) return undefined;
  const canonical = BOOKS1TO4_QUIZ_BY_ID.get(id);
  if (!canonical) return undefined;
  const v = ((Math.floor(variant) % QUIZ_VARIANT_COUNT) + QUIZ_VARIANT_COUNT) % QUIZ_VARIANT_COUNT;
  if (v === 0) return canonical;
  const key = `${id}#${v}`;
  const cached = b14VariantCache.get(key);
  if (cached) return cached;

  let built: Quiz | undefined;
  const lessonMatch = /^b([1-4])-lesson-(\d+)$/.exec(id);
  const reviewMatch = /^b([1-4])-review-([1-4])$/.exec(id);
  const finalMatch = /^b([1-4])-final-test$/.exec(id);
  if (lessonMatch) {
    built = buildBook1To4LessonQuiz(Number(lessonMatch[1]) as Book14, Number(lessonMatch[2]), v);
  } else if (reviewMatch) {
    built = buildBook1To4UnitReview(
      Number(reviewMatch[1]) as Book14,
      Number(reviewMatch[2]) as Unit14,
      v
    );
  } else if (finalMatch) {
    built = buildBook1To4FinalTest(Number(finalMatch[1]) as Book14, v);
  }
  if (built) b14VariantCache.set(key, built);
  return built;
}

export const BOOKS1TO4_QUESTION_PROMPTS: Map<string, { prompt: string; skill: string; quizId: string }> =
  (() => {
    const map = new Map<string, { prompt: string; skill: string; quizId: string }>();
    for (const quiz of ALL_BOOKS1TO4_QUIZZES) {
      for (const q of quiz.questions) {
        const label = q.promptZh ? `${q.promptZh} — ${q.prompt}` : q.prompt;
        map.set(q.id, { prompt: label, skill: q.skill, quizId: quiz.id });
      }
    }
    return map;
  })();
