import {
  ALL_HANZI,
  ALL_LESSONS,
  ALL_VOCAB,
} from '../data/curriculum.ts';
import { BOOK5_POLYPHONES } from '../data/book5Reviews.ts';
import {
  BOOK1_TO_4_GLOSSARY,
  EXTRA_BOOK1_TO_4_COMPOUNDS,
} from '../data/zhongwenBridge.ts';

export interface PrereqContextInfo {
  /** Up to 3 deduplicated example compounds that contain this character. */
  compounds: string[];
  /** True when the character has multiple readings (Book 5 polyphone list). */
  isPolyphone: boolean;
  /** Contrasting reading → example pairs for polyphones. */
  polyphoneReadings?: Array<{ pinyin: string; sample: string }>;
}

const HANZI_ONLY_RE = /^[\u3400-\u4dbf\u4e00-\u9fff]+$/;
const HANZI_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/g;
const MAX_COMPOUNDS = 3;

/**
 * Curated everyday Books 1–4 compounds. Indexed first so hints stay approachable
 * before Book 5 corpus compounds are appended, ensuring every common prereq gets a hint.
 */
const FALLBACK_COMPOUNDS: Record<string, string[]> = {
  爱: ['爱好', '可爱', '爱心'],
  八: ['八个', '八十', '八月'],
  爸: ['爸爸', '爸妈'],
  白: ['白色', '白天', '白菜'],
  百: ['一百', '百货', '百姓'],
  北: ['北方', '北京', '东北'],
  草: ['草地', '小草', '草原'],
  车: ['汽车', '车站', '火车'],
  出: ['出去', '出发', '出来'],
  穿: ['穿衣服', '穿过', '穿上'],
  春: ['春天', '春节', '春雨'],
  大: ['大家', '大学', '大小'],
  到: ['到达', '得到', '看到'],
  的: ['我的', '好的', '真的'],
  地: ['地方', '土地', '草地'],
  电: ['电脑', '电视', '电话'],
  东: ['东方', '东西', '东边'],
  冬: ['冬天', '冬季', '冬瓜'],
  多: ['多少', '很多', '许多'],
  儿: ['儿子', '女儿', '一会儿'],
  耳: ['耳朵', '耳机', '木耳'],
  二: ['二月', '二十', '第二'],
  方: ['方向', '地方', '方法'],
  风: ['风筝', '大风', '风景'],
  高: ['高兴', '高度', '高中'],
  个: ['一个', '个人', '个子'],
  好: ['你好', '好吃', '好看'],
  禾: ['禾苗', '禾田'],
  和: ['和平', '和气', '暖和'],
  黑: ['黑色', '黑板', '黑夜'],
  红: ['红色', '红茶', '红包'],
  后: ['后来', '后面', '以后'],
  花: ['花园', '鲜花', '开花'],
  家: ['家人', '国家', '回家'],
  叫: ['叫做', '大叫', '叫车'],
  姐: ['姐姐', '姐妹', '大姐'],
  今: ['今天', '今年', '如今'],
  九: ['九月', '九十', '第九'],
  开: ['开始', '打开', '开心'],
  看: ['看见', '看书', '观看'],
  口: ['门口', '人口', '出口'],
  来: ['回来', '未来', '原来'],
  老: ['老师', '老人', '老虎'],
  了: ['了解', '为了', '除了'],
  里: ['里面', '心里', '公里'],
  六: ['六月', '六十', '第六'],
  妈: ['妈妈', '大妈'],
  马: ['马路', '马上', '木马'],
  买: ['买卖', '购买', '买菜'],
  猫: ['小猫', '熊猫', '花猫'],
  米: ['米饭', '大米', '玉米'],
  明: ['明天', '明白', '聪明'],
  木: ['木头', '树木', '木板'],
  目: ['目的', '题目', '目光'],
  男: ['男人', '男孩', '男生'],
  你: ['你好', '你们'],
  年: ['今年', '年级', '新年'],
  女: ['女儿', '女人', '女孩'],
  七: ['七月', '七十', '第七'],
  前: ['前面', '以前', '目前'],
  钱: ['花钱', '钱包', '金钱'],
  青: ['青菜', '青年', '青山'],
  去: ['去年', '出去', '回去'],
  人: ['人们', '工人', '人口'],
  日: ['日子', '生日', '今日'],
  三: ['三个', '三月', '第三'],
  山: ['大山', '山羊', '山水'],
  上: ['上面', '上课', '早上'],
  少: ['多少', '少年', '减少'],
  谁: ['是谁', '谁的'],
  什: ['什么', '为什么'],
  十: ['十个', '十月', '第十'],
  时: ['时间', '小时', '时候'],
  书: ['书包', '看书', '图书馆'],
  水: ['水果', '喝水', '开水'],
  说: ['说话', '说明', '听说'],
  四: ['四个', '四月', '第四'],
  天: ['今天', '天气', '天空'],
  听: ['听见', '听说', '好听'],
  同: ['同学', '相同', '共同'],
  头: ['头发', '木头', '石头'],
  外: ['外面', '外国', '外语'],
  玩: ['玩儿', '好玩', '玩具'],
  王: ['国王', '王子', '女王'],
  文: ['中文', '文化', '语文'],
  我: ['我们', '自我'],
  五: ['五个', '五月', '第五'],
  西: ['西瓜', '东西', '西方'],
  喜: ['喜欢', '喜爱', '恭喜'],
  下: ['下面', '下午', '下雨'],
  先: ['先生', '首先', '先后'],
  小: ['小学', '小孩', '大小'],
  笑: ['笑话', '大笑', '微笑'],
  心: ['开心', '心里', '小心'],
  星: ['星星', '星期', '明星'],
  学: ['学生', '学习', '学校'],
  雪: ['下雪', '雪花', '白雪'],
  一: ['一个', '一起', '第一'],
  衣: ['衣服', '大衣', '毛衣'],
  医: ['医生', '医院', '中医'],
  有: ['有名', '没有', '只有'],
  雨: ['下雨', '雨伞', '雨水'],
  语: ['语文', '汉语', '外语'],
  月: ['月亮', '一月', '月饼'],
  云: ['白云', '云朵', '乌云'],
  在: ['现在', '正在', '在家'],
  早: ['早上', '早安', '过早'],
  这: ['这里', '这个', '这样'],
  中: ['中国', '中午', '中间'],
  子: ['孩子', '儿子', '桌子'],
  走: ['走路', '走开', '行走'],
  坐: ['坐下', '坐车', '请坐'],
  做: ['做饭', '做事', '做梦'],
  行: ['银行', '飞行', '行动'],
  长: ['长大', '校长', '很长'],
  乐: ['快乐', '音乐', '可乐'],
  生: ['学生', '生日', '先生'],
  话: ['说话', '电话', '笑话'],
  国: ['中国', '国家', '外国'],
  校: ['学校', '校长', '校园'],
  班: ['班级', '上班', '班长'],
  室: ['教室', '办公室', '卧室'],
  院: ['医院', '学院', '院子'],
  店: ['商店', '饭店', '书店'],
  站: ['车站', '站立', '火车站'],
  路: ['马路', '走路', '路线'],
  河: ['小河', '黄河', '河边'],
  海: ['大海', '海边', '上海'],
  城: ['城市', '长城', '进城'],
  市: ['城市', '市场', '超市'],
  楼: ['楼房', '上楼', '高楼'],
  门: ['门口', '开门', '大门'],
  桌: ['桌子', '书桌', '饭桌'],
  椅: ['椅子', '桌椅'],
  灯: ['电灯', '红灯', '台灯'],
  笔: ['铅笔', '毛笔', '画笔'],
  纸: ['白纸', '报纸', '纸张'],
  本: ['课本', '本子', '一本'],
  包: ['书包', '面包', '钱包'],
  鞋: ['鞋子', '皮鞋', '球鞋'],
  饭: ['米饭', '吃饭', '饭店'],
  菜: ['青菜', '白菜', '做菜'],
  肉: ['牛肉', '羊肉', '吃肉'],
  鱼: ['鱼汤', '小鱼', '金鱼'],
  蛋: ['鸡蛋', '蛋糕', '鸭蛋'],
  奶: ['牛奶', '奶奶', '奶茶'],
  茶: ['喝茶', '红茶', '茶馆'],
  果: ['水果', '苹果', '如果'],
  面: ['面包', '前面', '面条'],
  汤: ['鱼汤', '喝汤', '鸡汤'],
};

const compoundIndex = new Map<string, string[]>();
const polyphoneIndex = new Map<string, Array<{ pinyin: string; sample: string }>>();
const polyphoneWords = new Map<string, string[][]>();

function addCompound(char: string, word: string): void {
  if (!char || !word || word.length < 2 || word.length > 4) return;
  if (!HANZI_ONLY_RE.test(word) || !word.includes(char)) return;
  let list = compoundIndex.get(char);
  if (!list) {
    list = [];
    compoundIndex.set(char, list);
  }
  if (!list.includes(word)) list.push(word);
}

function addWord(word: string): void {
  if (!word || word.length < 2 || word.length > 4) return;
  if (!HANZI_ONLY_RE.test(word)) return;
  const chars = new Set(Array.from(word));
  for (const ch of chars) addCompound(ch, word);
}

const contextIndex: {
  compounds: Map<string, string[]>;
  polyphones: Map<string, Array<{ pinyin: string; sample: string }>>;
  polyphoneWords: Map<string, string[][]>;
} = (() => {
  // 1. Official Z1–Z4 音序生词表 compounds (243 verified multi-char entries).
  for (const entry of BOOK1_TO_4_GLOSSARY) addWord(entry.word);

  // 2. Curated everyday compounds for remaining Z1–Z4 characters (590/590 coverage).
  for (const [char, words] of Object.entries(EXTRA_BOOK1_TO_4_COMPOUNDS)) {
    for (const word of words) addCompound(char, word);
  }

  // 3. Curated fallback compounds (common Books 1–4 characters).
  for (const [char, words] of Object.entries(FALLBACK_COMPOUNDS)) {
    for (const word of words) addCompound(char, word);
  }

  // 4. Book 5 polyphones: expose contrasting readings + example words.
  for (const poly of BOOK5_POLYPHONES) {
    const readings: Array<{ pinyin: string; sample: string }> = [];
    const wordsByReading: string[][] = [];
    for (const reading of poly.readings ?? []) {
      const examples = (reading.exampleWords ?? []).filter((w) => w.includes(poly.char));
      const sample = examples[0] ?? reading.contextSentence ?? '';
      if (sample) readings.push({ pinyin: reading.pinyin, sample });
      wordsByReading.push(examples);
      for (const w of examples) addCompound(poly.char, w);
    }
    if (readings.length > 0) {
      polyphoneIndex.set(poly.char, readings);
      polyphoneWords.set(poly.char, wordsByReading);
    }
  }

  // 5. ALL_VOCAB words + ALL_HANZI single characters and compounds.
  for (const v of ALL_VOCAB) addWord(v.word);
  for (const h of ALL_HANZI) {
    for (const comp of h.compounds ?? []) addWord(comp.word);
  }

  // 6. Multi-character Hanzi tokens (2–4 chars) across ALL_LESSONS texts.
  for (const lesson of ALL_LESSONS) {
    const sentenceGroups = [
      lesson.mainText,
      lesson.dialogue,
      lesson.readingText,
      lesson.adultDialogue,
      lesson.keySentences,
    ];
    for (const sentences of sentenceGroups) {
      for (const sentence of sentences ?? []) {
        for (const token of sentence.tokens ?? []) {
          if (token.source === 'punct') continue;
          addWord(token.text);
        }
      }
    }
  }

  // Promote polyphone example words to the front of their compound list so
  // the first pills shown contrast the readings.
  for (const poly of BOOK5_POLYPHONES) {
    const list = compoundIndex.get(poly.char);
    if (!list) continue;
    const preferred = (polyphoneWords.get(poly.char) ?? []).flat();
    const reordered = [
      ...preferred.filter((w) => list.includes(w)),
      ...list.filter((w) => !preferred.includes(w)),
    ];
    compoundIndex.set(poly.char, reordered);
  }

  return {
    compounds: compoundIndex,
    polyphones: polyphoneIndex,
    polyphoneWords,
  };
})();

export const PREREQ_CONTEXT_COMPOUND_COUNT = contextIndex.compounds.size;

/**
 * Pure lookup of contextual clues for a prerequisite Hanzi character:
 * up to 3 deduplicated example compounds plus polyphone readings when known.
 */
export function getPrereqContext(char: string): PrereqContextInfo {
  const key = Array.from((char ?? '').trim())[0] ?? '';
  if (!key) return { compounds: [], isPolyphone: false };

  const readings = contextIndex.polyphones.get(key);
  const isPolyphone = Boolean(readings && readings.length > 0);
  const all = contextIndex.compounds.get(key) ?? [];
  let compounds: string[];

  if (isPolyphone) {
    // Interleave one example word per reading first so the pills contrast
    // the distinct pronunciations (e.g. 一行英文字 / 飞行 / 银行).
    const wordsByReading = contextIndex.polyphoneWords.get(key) ?? [];
    const interleaved: string[] = [];
    const seen = new Set<string>();
    const maxLen = Math.max(0, ...wordsByReading.map((w) => w.length));
    for (let i = 0; i < maxLen; i++) {
      for (const words of wordsByReading) {
        const w = words[i];
        if (w && !seen.has(w)) {
          seen.add(w);
          interleaved.push(w);
        }
      }
    }
    for (const w of all) {
      if (!seen.has(w)) {
        seen.add(w);
        interleaved.push(w);
      }
    }
    compounds = interleaved.slice(0, MAX_COMPOUNDS);
  } else {
    compounds = all.slice(0, MAX_COMPOUNDS);
  }

  return {
    compounds,
    isPolyphone,
    ...(isPolyphone && readings ? { polyphoneReadings: readings } : {}),
  };
}

/** Extract unique Hanzi characters (1–4 char tokens) from arbitrary text. */
export function extractHanziChars(text: string): string[] {
  const chars = text.match(HANZI_CHAR_RE) ?? [];
  return Array.from(new Set(chars));
}
