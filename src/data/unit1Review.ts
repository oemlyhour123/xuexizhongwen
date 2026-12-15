import type { LookAlikePair } from '../types/curriculum.ts';

export const UNIT1_LOOK_ALIKES: LookAlikePair[] = [
  {
    id: 'la-xing-jie',
    unitId: 'unit-1',
    chars: ['行', '街'],
    pinyins: ['háng / xíng', 'jiē'],
    glosses: ['row; line; walk; okay', 'street'],
    distinctionHint: '街 inserts 圭 (two earths 土+土 = paved street) inside the crossroads frame 行!',
    sampleWords: [
      ['一行字', '银行', '不行'],
      ['街道', '唐人街', '上街'],
    ],
  },
  {
    id: 'la-chao-qi',
    unitId: 'unit-1',
    chars: ['超', '起'],
    pinyins: ['chāo', 'qǐ'],
    glosses: ['super; exceed', 'to rise; get up'],
    distinctionHint: 'Both share 走 (running/walking). 超 has 召 (zhào→chāo); 起 has 己 (jǐ→qǐ).',
    sampleWords: [
      ['超市', '超出', '超过'],
      ['起来', '起床', '对不起'],
    ],
  },
  {
    id: 'la-cai-cha',
    unitId: 'unit-1',
    chars: ['菜', '茶'],
    pinyins: ['cài', 'chá'],
    glosses: ['vegetable; dish', 'tea'],
    distinctionHint: 'Both start with grass 艹! 菜 has 采 (cǎi, hand picking); 茶 has 人 + 朩 (person under tea leaves).',
    sampleWords: [
      ['青菜', '点菜', '中国菜'],
      ['茶叶', '绿茶', '喝茶'],
    ],
  },
  {
    id: 'la-pao-bao',
    unitId: 'unit-1',
    chars: ['跑', '饱'],
    pinyins: ['pǎo', 'bǎo'],
    glosses: ['to run', 'full (from eating)'],
    distinctionHint: 'Both use phonetic 包! ⻊ (foot) = 跑 run; 饣 (food) = 饱 full.',
    sampleWords: [
      ['跑步', '飞跑', '跑得快'],
      ['很饱', '吃饱了', '饱极了'],
    ],
  },
  {
    id: 'la-you-you',
    unitId: 'unit-1',
    chars: ['油', '邮'],
    pinyins: ['yóu', 'yóu'],
    glosses: ['oil; gas', 'mail; post'],
    distinctionHint: 'Exact homophones (both yóu + phonetic 由)! 氵 (liquid) = 油 gas/oil; 阝 (city/post) = 邮 mail.',
    sampleWords: [
      ['加油', '油表', '加油站'],
      ['邮票', '邮局', '集邮'],
    ],
  },
  {
    id: 'la-jing-jing',
    unitId: 'unit-1',
    chars: ['净', '静'],
    pinyins: ['jìng', 'jìng'],
    glosses: ['clean', 'quiet'],
    distinctionHint: 'Exact homophones (both jìng + 争)! 冫 (water/ice) = 净 clean; 青 (peaceful blue-green) = 静 quiet.',
    sampleWords: [
      ['干净', '干干净净', '洗净'],
      ['安静', '静静地', '冷静'],
    ],
  },
];

export interface ComponentBuilderItem {
  id: string;
  base: string;
  radical: string;
  target: string;
  pinyin: string;
  gloss: string;
  radicalChoices: string[];
}

export const UNIT1_COMPONENT_DRILL: ComponentBuilderItem[] = [
  { id: 'cb-1', base: '采', radical: '艹', target: '菜', pinyin: 'cài', gloss: 'vegetable / dish', radicalChoices: ['艹', '氵', '革', '车'] },
  { id: 'cb-2', base: '圭', radical: '革', target: '鞋', pinyin: 'xié', gloss: 'shoe', radicalChoices: ['革', '鱼', '木', '力'] },
  { id: 'cb-3', base: '羊', radical: '鱼', target: '鲜', pinyin: 'xiān', gloss: 'fresh', radicalChoices: ['鱼', '艹', '氵', '车'] },
  { id: 'cb-4', base: '由', radical: '氵', target: '油', pinyin: 'yóu', gloss: 'oil / gas', radicalChoices: ['氵', '阝', '木', '革'] },
  { id: 'cb-5', base: '又', radical: '木', target: '极', pinyin: 'jí', gloss: 'extreme', radicalChoices: ['木', '氵', '艹', '力'] },
  { id: 'cb-6', base: '两', radical: '车', target: '辆', pinyin: 'liàng', gloss: 'vehicle MW', radicalChoices: ['车', '革', '鱼', '木'] },
  { id: 'cb-7', base: '工', radical: '力', target: '功', pinyin: 'gōng', gloss: 'merit / success (or 纟→红)', radicalChoices: ['力', '氵', '艹', '鱼'] },
];

export interface CollocationMatchItem {
  id: string;
  left: string;
  right: string;
  result: string;
  pinyin: string;
  gloss: string;
}

export const UNIT1_COLLOCATIONS_GROUP1: CollocationMatchItem[] = [
  { id: 'col-1a', left: '练习', right: '本', result: '练习本', pinyin: 'liànxíběn', gloss: 'exercise notebook' },
  { id: 'col-1b', left: '空', right: '位子', result: '空位子', pinyin: 'kòng wèizi', gloss: 'empty seat' },
  { id: 'col-1c', left: '高速', right: '公路', result: '高速公路', pinyin: 'gāosù gōnglù', gloss: 'expressway' },
  { id: 'col-1d', left: '加油', right: '站', result: '加油站', pinyin: 'jiāyóuzhàn', gloss: 'gas station' },
  { id: 'col-1e', left: '画', right: '笔', result: '画笔', pinyin: 'huàbǐ', gloss: 'paintbrush' },
];

export const UNIT1_COLLOCATIONS_GROUP2: CollocationMatchItem[] = [
  { id: 'col-2a', left: '等', right: '同学', result: '等同学', pinyin: 'děng tóngxué', gloss: 'wait for classmates' },
  { id: 'col-2b', left: '花', right: '钱', result: '花钱', pinyin: 'huā qián', gloss: 'spend money' },
  { id: 'col-2c', left: '上', right: '餐馆', result: '上餐馆', pinyin: 'shàng cānguǎn', gloss: 'go to a restaurant' },
  { id: 'col-2d', left: '买', right: '文具', result: '买文具', pinyin: 'mǎi wénjù', gloss: 'buy stationery' },
  { id: 'col-2e', left: '吃', right: '中国菜', result: '吃中国菜', pinyin: 'chī Zhōngguócài', gloss: 'eat Chinese food' },
];

export interface MeasureWordClozeItem {
  id: string;
  before: string;
  after: string;
  answer: string;
  explanation: string;
}

export const UNIT1_MW_BANK = ['行', '把', '辆', '支', '张', '顿', '位', '本'];

export const UNIT1_MW_CLOZE: MeasureWordClozeItem[] = [
  { id: 'mw-1', before: '妈妈拿了一', after: '刷子来刷汽车上的挡风玻璃。', answer: '把', explanation: 'Tools with handles (刷子, 尺子, 小刀, 椅子) take 把.' },
  { id: 'mw-2', before: '我们这', after: '饭才花了二十多美元。', answer: '顿', explanation: 'Meals take 顿 (一顿饭).' },
  { id: 'mw-3', before: '我的书包上有一', after: '英文字。', answer: '行', explanation: 'A horizontal row/line of text takes 行 (háng).' },
  { id: 'mw-4', before: '旁边一', after: '先生和爸爸谈了起来。', answer: '位', explanation: 'Polite measure word for people (一位先生) is 位.' },
  { id: 'mw-5', before: '爸爸买了一', after: '新汽车。', answer: '辆', explanation: 'Wheeled vehicles (汽车, 自行车) take 辆.' },
  { id: 'mw-6', before: '云云送给我一', after: '生日卡。', answer: '张', explanation: 'Flat sheets/cards/paper take 张.' },
  { id: 'mw-7a', before: '我在超市买了几', after: '圆珠笔', answer: '支', explanation: 'Stick-shaped pens take 支.' },
  { id: 'mw-7b', before: '和两', after: '练习本。', answer: '本', explanation: 'Bound notebooks/books take 本.' },
];

export interface WordOrderMcqItem {
  id: string;
  prompt: string;
  options: { key: 'A' | 'B' | 'C' | 'D'; text: string }[];
  correct: 'A' | 'B' | 'C' | 'D';
  ruleNote: string;
}

export const UNIT1_WORD_ORDER_MCQS: WordOrderMcqItem[] = [
  {
    id: 'wo-1',
    prompt: '超市里________。',
    options: [
      { key: 'A', text: '有漂亮许多的书包' },
      { key: 'B', text: '有许多漂亮的书包' },
      { key: 'C', text: '有多漂亮的书包' },
      { key: 'D', text: '有漂亮的多书包' },
    ],
    correct: 'B',
    ruleNote: 'Quantity (许多) precedes descriptive adjectives (漂亮的) before the noun.',
  },
  {
    id: 'wo-2',
    prompt: '要是你喜欢，________！',
    options: [
      { key: 'A', text: '就妈妈买一个给你吧' },
      { key: 'B', text: '就妈妈给你买一个吧' },
      { key: 'C', text: '妈妈就买一个给你吧' },
      { key: 'D', text: '妈妈就给你买一个吧' },
    ],
    correct: 'D',
    ruleNote: 'Subject (妈妈) goes BEFORE 就, and beneficiary (给你) goes BEFORE verb 买.',
  },
  {
    id: 'wo-3',
    prompt: '我们到了餐馆，________。',
    options: [
      { key: 'A', text: '妈妈已经在里面等我们了' },
      { key: 'B', text: '妈妈在里面等我们了已经' },
      { key: 'C', text: '妈妈已经等我们了在里面' },
      { key: 'D', text: '妈妈已经在里面了等我们' },
    ],
    correct: 'A',
    ruleNote: 'Mandarin order: Subject + Time/Adverb (已经) + Location (在里面) + Verb + Object + 了.',
  },
  {
    id: 'wo-4',
    prompt: '这顿饭________。',
    options: [
      { key: 'A', text: '花了才二十多美元' },
      { key: 'B', text: '才花了二十多美元' },
      { key: 'C', text: '花了二十多美元才' },
      { key: 'D', text: '花了二十多才美元' },
    ],
    correct: 'B',
    ruleNote: 'Adverb 才 ("only / less than expected") ALWAYS precedes the verb 花.',
  },
  {
    id: 'wo-5',
    prompt: '旁边________。',
    options: [
      { key: 'A', text: '一位先生正在加油的和爸爸谈了起来' },
      { key: 'B', text: '正在加油的先生一位和爸爸谈了起来' },
      { key: 'C', text: '一位正在加油的先生和爸爸谈了起来' },
      { key: 'D', text: '一位正在加油的先生谈了起来和爸爸' },
    ],
    correct: 'C',
    ruleNote: 'Numeral+MW (一位) + modifier clause (正在加油的) + noun (先生) + 和爸爸 + 谈了起来.',
  },
];

export const MEASURE_WORD_REFERENCE = [
  { mw: '支', pinyin: 'zhī', nouns: '圆珠笔、画笔、铅笔、笔', pitfall: 'Never use 个 for pens' },
  { mw: '本', pinyin: 'běn', nouns: '书、练习本、词典', pitfall: 'For bound books/notebooks' },
  { mw: '双', pinyin: 'shuāng', nouns: '皮鞋、凉鞋、球鞋、鞋子、袜子', pitfall: 'Pairs; never 一双衣服' },
  { mw: '件', pinyin: 'jiàn', nouns: '衣服、衬衫、外套、事', pitfall: 'Never 这个衣服 → 这件衣服' },
  { mw: '把', pinyin: 'bǎ', nouns: '尺子、小刀、刷子、椅子、伞', pitfall: 'Objects with handles or grip' },
  { mw: '辆', pinyin: 'liàng', nouns: '汽车、小轿车、大卡车、自行车', pitfall: 'Never 这个汽车 → 这辆汽车' },
  { mw: '家', pinyin: 'jiā', nouns: '商店、超市、中餐馆、书店、医院', pitfall: 'Shops/businesses (not 这个商店)' },
  { mw: '顿', pinyin: 'dùn', nouns: '饭、早饭、午饭、晚饭', pitfall: 'Counts meals (一顿饭)' },
  { mw: '行', pinyin: 'háng', nouns: '英文字、汉字', pitfall: 'Line of text; pronounced háng' },
  { mw: '张', pinyin: 'zhāng', nouns: '纸、卡片、地图、桌子、照片', pitfall: 'Flat rectangular surfaces' },
  { mw: '位', pinyin: 'wèi', nouns: '先生、老师、医生、朋友', pitfall: 'Polite MW for people' },
];
