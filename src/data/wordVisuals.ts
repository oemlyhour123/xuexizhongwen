/**
 * Dual-coding visual cues for Book 5 vocabulary & hanzi.
 *
 * Pure data + pure lookup helpers (no React / DOM imports) so the same cues can
 * be rendered in the review card and asserted in Node unit tests.
 *
 * Design rule: never force a literal picture. Concrete items get a crisp glyph
 * and scene; grammar / function words get an English usage frame instead.
 */

export type VisualConcreteness = 'concrete' | 'action' | 'abstract';

export type VisualCategory =
  | 'commerce'
  | 'food'
  | 'transport'
  | 'nature'
  | 'animal'
  | 'school'
  | 'clothing'
  | 'space'
  | 'heritage'
  | 'body'
  | 'action'
  | 'grammar';

export interface WordVisualCue {
  word: string;
  concreteness: VisualConcreteness;
  category: VisualCategory;
  glyph: string;
  sceneLabel: string;
  visualHook?: string;
  grammarFrame?: string;
}

function concrete(
  word: string,
  category: VisualCategory,
  glyph: string,
  sceneLabel: string,
  visualHook?: string
): WordVisualCue {
  return { word, concreteness: 'concrete', category, glyph, sceneLabel, visualHook };
}

function action(
  word: string,
  glyph: string,
  sceneLabel: string,
  visualHook?: string
): WordVisualCue {
  return { word, concreteness: 'action', category: 'action', glyph, sceneLabel, visualHook };
}

function abstract(word: string, grammarFrame: string): WordVisualCue {
  return {
    word,
    concreteness: 'abstract',
    category: 'grammar',
    glyph: '',
    sceneLabel: 'Abstract / Function Concept',
    grammarFrame,
  };
}

/**
 * Curated concrete & action cues: 119 entries spanning Lessons 1–12.
 * Glyphs are Unicode emoji (not Hanzi) so they never leak the target character.
 */
const CONCRETE_CUES: WordVisualCue[] = [
  // L1 · Stationery & shopping
  concrete('超市', 'commerce', '🏪', 'Supermarket aisle', 'Basket, shelves, checkout'),
  concrete('商店', 'commerce', '🏬', 'Neighbourhood shop', 'Door, counter, shopkeeper'),
  concrete('练习本', 'school', '📒', 'Exercise notebook', 'Open page with ruled lines'),
  concrete('尺子', 'school', '📏', 'Ruler on the desk', 'Measure a line edge to edge'),
  concrete('小刀', 'commerce', '🔪', 'Small knife', 'Short blade on the table'),
  concrete('书包', 'school', '🎒', 'School backpack', 'Straps over both shoulders'),
  concrete('鞋子', 'clothing', '👟', 'Pair of shoes', 'Two shoes side by side'),
  concrete('皮鞋', 'clothing', '👞', 'Leather shoes', 'Shiny toe caps by the door'),
  concrete('凉鞋', 'clothing', '🩴', 'Sandals', 'Open straps for summer'),
  concrete('球鞋', 'clothing', '👟', 'Sneakers', 'Laces tied for the court'),
  concrete('旅游鞋', 'clothing', '🥾', 'Walking shoes', 'Thick soles for the trail'),
  concrete('圆珠笔', 'commerce', '🖊️', 'Ballpoint pen', 'Click the top, ink flows'),
  concrete('画笔', 'school', '🖌️', 'Paintbrush', 'Bristles dipped in colour'),
  concrete('铅笔', 'school', '✏️', 'Pencil', 'Wooden tip and eraser'),
  concrete('衣服', 'clothing', '👕', 'Clothes on a hanger', 'Sleeves and collar'),
  concrete('颜色', 'commerce', '🎨', 'Colour palette', 'Splash of many colours'),
  concrete('日用品', 'commerce', '🧴', 'Daily necessities', 'Soap, towel, toothpaste'),
  concrete('支', 'commerce', '🖊️', 'Measure word for long thin items', 'One pen, one brush'),
  concrete('尺', 'school', '📏', 'Chi: a Chinese foot', 'Three chi of cloth'),
  concrete('刀', 'commerce', '🔪', 'Knife', 'Single sharp edge'),
  concrete('鞋', 'clothing', '👟', 'Shoe', 'One step at a time'),

  // L2 · Highway & vehicles
  concrete('汽车', 'transport', '🚗', 'Car on the road', 'Four wheels, one driver'),
  concrete('小轿车', 'transport', '🚘', 'Sedan', 'Low roof, family car'),
  concrete('面包车', 'transport', '🚐', 'Van', 'Boxy like a loaf of bread'),
  concrete('越野车', 'transport', '🚙', 'Off-road SUV', 'Big tyres on gravel'),
  concrete('大卡车', 'transport', '🚚', 'Truck', 'Heavy load in the back'),
  concrete('加油站', 'transport', '⛽', 'Petrol station', 'Pump, hose, fuel gauge'),
  concrete('高速公路', 'transport', '🛣️', 'Highway', 'Long fast lanes'),
  concrete('公里', 'transport', '🧭', 'Kilometre', 'Distance sign by the road'),
  action('休息', '😴', 'Taking a rest', 'Sit down, breathe out'),
  concrete('车', 'transport', '🚗', 'Vehicle', 'Wheels turning'),
  concrete('油', 'transport', '🛢️', 'Fuel oil', 'Liquid in the tank'),
  concrete('站', 'transport', '🚏', 'Stop / station', 'Wait under the sign'),

  // L3 · Restaurant & food
  concrete('中餐馆', 'food', '🥢', 'Chinese restaurant', 'Round table, shared dishes'),
  concrete('西餐馆', 'food', '🍽️', 'Western restaurant', 'Fork and knife place setting'),
  concrete('餐馆', 'food', '🍽️', 'Restaurant', 'Tables and a menu board'),
  concrete('菜单', 'food', '📋', 'Menu', 'List of dishes with prices'),
  concrete('筷子', 'food', '🥢', 'Chopsticks', 'A pair held in one hand'),
  concrete('汤', 'food', '🍲', 'Soup', 'Steam rising from the bowl'),
  concrete('茶', 'food', '🍵', 'Tea', 'Leaves in hot water'),
  concrete('饺子', 'food', '🥟', 'Dumplings', 'Crescent shapes in a row'),
  concrete('烤鸭', 'food', '🦆', 'Roast duck', 'Crisp golden skin'),
  concrete('米饭', 'food', '🍚', 'Cooked rice', 'White grains in a bowl'),
  concrete('味道', 'food', '👅', 'Taste / flavour', 'Sweet, sour, salty on the tongue'),
  concrete('饱', 'food', '😋', 'Feeling full', 'Push the plate away, content'),
  concrete('菜', 'food', '🥬', 'Dish / vegetables', 'Greens on the plate'),
  concrete('餐', 'food', '🍽️', 'Meal', 'One sitting at the table'),
  concrete('碗', 'food', '🥣', 'Bowl', 'Two hands around warm soup'),

  // L4–L6 · Fables, animals & nature
  concrete('狼', 'animal', '🐺', 'Wolf', 'Grey coat, sharp ears'),
  concrete('小羊', 'animal', '🐑', 'Lamb', 'Soft wool, small hooves'),
  concrete('狐狸', 'animal', '🦊', 'Fox', 'Bushy tail, clever eyes'),
  concrete('葡萄', 'food', '🍇', 'Grapes', 'Bunch hanging from the trellis'),
  concrete('兔子', 'animal', '🐇', 'Rabbit', 'Long ears, quick hop'),
  concrete('大树', 'nature', '🌳', 'Big tree', 'Thick trunk, wide shade'),
  concrete('树桩', 'nature', '🪵', 'Tree stump', 'Flat cut, rings visible'),
  concrete('河', 'nature', '🏞️', 'River', 'Water between two banks'),
  concrete('小溪', 'nature', '💦', 'Stream', 'Shallow water over stones'),
  concrete('水', 'nature', '💧', 'Water', 'Clear drop in the palm'),
  concrete('架子', 'school', '🗄️', 'Rack / shelf', 'Tiers holding books or grapes'),
  concrete('剑', 'heritage', '🗡️', 'Sword', 'Straight blade, carved scabbard'),
  concrete('船', 'transport', '⛵', 'Boat', 'Hull on the water'),
  concrete('羊', 'animal', '🐑', 'Sheep / goat', 'Horns and wool'),
  action('摘', '🍇', 'Picking fruit', 'Reach up and twist the stem'),
  action('撞', '💥', 'Bumping / colliding', 'Two things meet with a thud'),
  action('扑', '🫳', 'Pouncing', 'Spring forward with both hands'),
  action('跑', '🏃', 'Running', 'Arms pumping, feet quick'),

  // L7–L9 · Poetry, Chinatown & space
  concrete('月亮', 'space', '🌙', 'Moon', 'Crescent over the roof'),
  concrete('星星', 'space', '⭐', 'Stars', 'Pinpricks in the night sky'),
  concrete('梅花', 'nature', '🌸', 'Plum blossom', 'Five petals in the cold'),
  concrete('松树', 'nature', '🌲', 'Pine tree', 'Evergreen needles'),
  concrete('雪', 'nature', '❄️', 'Snow', 'Flakes on a dark sleeve'),
  concrete('太阳', 'nature', '☀️', 'Sun', 'Warm light at noon'),
  concrete('风', 'nature', '🌬️', 'Wind', 'Cloth lifting in the breeze'),
  concrete('云', 'nature', '☁️', 'Cloud', 'Soft shapes drifting'),
  concrete('山', 'nature', '⛰️', 'Mountain', 'Peaks above the mist'),
  concrete('唐人街', 'heritage', '🏮', 'Chinatown', 'Red lanterns over the street'),
  concrete('牌楼', 'heritage', '⛩️', 'Paifang archway', 'Ornate gate at the street mouth'),
  concrete('华侨', 'heritage', '🌏', 'Overseas Chinese', 'Family across two shores'),
  concrete('广场', 'heritage', '🏛️', 'Public square', 'Open paving, people gathered'),
  concrete('航天飞船', 'space', '🛸', 'Spacecraft', 'Capsule above the clouds'),
  concrete('火箭', 'space', '🚀', 'Rocket', 'Flame and lift-off'),
  concrete('太空', 'space', '🌌', 'Outer space', 'Dark sky full of stars'),
  concrete('地球', 'space', '🌍', 'Earth', 'Blue sphere in the dark'),
  concrete('宇宙', 'space', '🌌', 'Universe', 'Endless field of stars'),
  concrete('宇航员', 'space', '👨‍🚀', 'Astronaut', 'Helmet, suit, floating step'),
  concrete('旗', 'heritage', '🚩', 'Flag', 'Cloth on a pole'),
  concrete('桥', 'heritage', '🌉', 'Bridge', 'Span over the water'),

  // L10–L12 · Cao Chong, Einstein & Li Shizhen
  concrete('大象', 'animal', '🐘', 'Elephant', 'Trunk and wide ears'),
  action('称', '⚖️', 'Weighing', 'Balance beam levels out'),
  concrete('秤', 'school', '⚖️', 'Scale / steelyard', 'Hook, beam, sliding weight'),
  concrete('石头', 'nature', '🪨', 'Stone', 'Heavy grey block'),
  concrete('数学题', 'school', '➗', 'Maths problem', 'Numbers on a slate'),
  concrete('实验室', 'school', '🧪', 'Laboratory', 'Flasks and a bench'),
  concrete('书', 'school', '📖', 'Book', 'Open pages in both hands'),
  concrete('词典', 'school', '📚', 'Dictionary', 'Thick volume, thumb index'),
  concrete('药', 'body', '💊', 'Medicine', 'Pill and a glass of water'),
  concrete('中药', 'body', '🌿', 'Chinese medicine', 'Herbs tied in a paper packet'),
  concrete('草药', 'nature', '🌿', 'Herbal medicine', 'Dried leaves and roots'),
  concrete('医生', 'body', '🩺', 'Doctor', 'Stethoscope around the neck'),
  concrete('病人', 'body', '🤒', 'Patient', 'Blanket, thermometer, rest'),
  concrete('著作', 'school', '📕', 'Written work', 'Bound volume with a title'),
  concrete('象', 'animal', '🐘', 'Elephant (bound form)', 'Trunk and tusks'),
  action('医', '🩺', 'Healing / medicine', 'Hands that treat'),
  concrete('病', 'body', '🤒', 'Illness', 'Fever and a quiet room'),
  concrete('笔', 'school', '🖊️', 'Pen / writing brush', 'Ink to paper'),
  concrete('纸', 'school', '📄', 'Paper', 'A clean white sheet'),

  // Extra concrete Book 5 items (keeps the dictionary above 110 entries)
  concrete('手表', 'commerce', '⌚', 'Wristwatch', 'Strap and ticking hands'),
  concrete('刷子', 'commerce', '🧹', 'Brush', 'Bristles scrubbing'),
  concrete('鸡蛋', 'food', '🥚', 'Egg', 'Shell cracked into the pan'),
  concrete('炒饭', 'food', '🍛', 'Fried rice', 'Rice tossing in the wok'),
  concrete('书架', 'school', '🗄️', 'Bookshelf', 'Rows of spines'),
  concrete('椅子', 'school', '🪑', 'Chair', 'Four legs and a back'),
  concrete('卫星', 'space', '🛰️', 'Satellite', 'Panel wings in orbit'),
  concrete('牛肉', 'food', '🥩', 'Beef', 'Red cut on the board'),
  concrete('羊肉', 'food', '🍖', 'Lamb / mutton', 'Bone-in roast'),
  concrete('鸡肉', 'food', '🍗', 'Chicken', 'Drumstick on the plate'),
  concrete('鱼汤', 'food', '🍲', 'Fish soup', 'Milky broth, steam'),
  concrete('青菜', 'food', '🥬', 'Green vegetables', 'Fresh leaves in a basket'),
  concrete('白菜', 'food', '🥬', 'Chinese cabbage', 'Pale stalks, green tips'),
];

/**
 * Abstract / function words. Frames are English-only by design: they stay
 * helpful on a masked front where no Hanzi may be shown.
 */
const ABSTRACT_CUES: WordVisualCue[] = [
  abstract('因为', 'Cause connector: introduce the reason before the result.'),
  abstract('所以', 'Result connector: introduce the consequence after a cause.'),
  abstract('虽然', "Concession opener: 'although' — the second clause turns with 'but'."),
  abstract('但是', 'Contrast connector: introduce the unexpected second clause.'),
  abstract('可是', "Contrast connector (spoken): a softer 'but' for the second clause."),
  abstract('要是', "Hypothesis opener: 'if' — the result clause takes 'then'."),
  abstract('如果', "Hypothesis opener: 'if' — the result clause takes 'then'."),
  abstract('各种各样', "Descriptive phrase: 'all kinds of' before a noun."),
  abstract('各种', "Determiner: 'various kinds of' before a noun."),
  abstract('许多', "Quantity word: 'many / a lot of' before a noun."),
  abstract('极了', 'Degree complement: place AFTER an adjective or verb.'),
  abstract('越来越', "Change over time: 'more and more' before an adjective."),
  abstract('已经', "Aspect adverb: 'already' before the verb."),
  abstract('一直', "Duration adverb: 'all along / continuously' before the verb."),
  abstract('原来', "Discovery adverb: 'it turns out' at the start of a clause."),
  abstract('忽然', "Suddenness adverb: 'suddenly' before the verb."),
  abstract('突然', "Suddenness word: 'sudden / suddenly' before the verb."),
  abstract('终于', "Outcome adverb: 'finally' after a long wait."),
  abstract('结果', "Connector: 'as a result' introducing the outcome."),
  abstract('一定', "Certainty adverb: 'definitely' before the verb."),
  abstract('必须', "Obligation modal: 'must' before the verb."),
  abstract('应该', "Advice modal: 'should' before the verb."),
  abstract('怎么', 'Question word: ask how an action is done.'),
  abstract('为什么', 'Question phrase: ask for a reason.'),
  abstract('好像', "Similarity verb: 'seem like' before a clause."),
  abstract('非常', "Degree adverb: 'very / extremely' before an adjective."),
  abstract('十分', "Degree adverb (formal): 'fully / very' before an adjective."),
  abstract('常常', 'Frequency adverb: place AFTER the subject.'),
  abstract('经常', 'Frequency adverb: place AFTER the subject.'),
  abstract('大概', "Probability adverb: 'probably / roughly'."),
  abstract('也许', "Probability adverb: 'perhaps' before the verb."),
  abstract('专心', "Manner word: 'with full attention' before the verb."),
  abstract('决心', "Noun or verb: 'determination / to resolve'."),
  abstract('骄傲', "Attitude word: 'proud' — positive or negative by context."),
  abstract('纪念', "Verb or noun: 'commemorate / a keepsake'."),
  abstract('研究', "Verb or noun: 'research / to study in depth'."),
  abstract('成就', "Noun: 'achievement' built over time."),
  abstract('道理', "Noun: 'reason / principle' behind an action."),
  abstract('办法', "Noun: 'method / way to solve' a problem."),
  abstract('问题', "Noun: 'question / problem'."),
  abstract('机会', "Noun: 'opportunity / chance'."),
  abstract('时间', "Noun: 'time' as a resource."),
  abstract('前天', 'Time word: the day before yesterday.'),
  abstract('今年', 'Time word: this year.'),
  abstract('明年', 'Time word: next year.'),
  abstract('世纪', 'Time noun: a century (100 years).'),
  abstract('年纪', "Noun: a person's age."),
  abstract('每', "Determiner: 'every / each' before a measure word."),
  abstract('各', "Determiner: 'each / various' before a noun."),
  abstract('因', "Bound cause morpheme: carries 'reason' inside compounds."),
  abstract('所', 'Structural particle: marks the object of a verb in formal clauses.'),
  abstract('但', "Bound contrast morpheme: the short form of 'but'."),
  abstract('越', "Bound degree morpheme: used in 'more and more' patterns."),
  abstract('曾', "Bound time morpheme: 'once / formerly'."),
  abstract('将', "Formal future marker: 'will / about to' before a verb."),
];

const CURATED_CUES: Map<string, WordVisualCue> = new Map(
  [...CONCRETE_CUES, ...ABSTRACT_CUES].map((cue) => [cue.word, cue])
);

/** Number of hand-curated entries available for exact lookup. */
export const VISUAL_CUE_COUNT = CURATED_CUES.size;

/**
 * Curated concrete picture cues only: entries whose `concreteness` is
 * `'concrete'` and whose `glyph` is non-empty. Used by Listening
 * Picture-Match items and never populated by category heuristics.
 */
export const CURATED_CONCRETE_CUES: readonly WordVisualCue[] = Object.freeze(
  CONCRETE_CUES.filter(
    (cue) => cue.concreteness === 'concrete' && cue.glyph.trim().length > 0
  )
);

const CURATED_CONCRETE_BY_WORD: Map<string, WordVisualCue> = new Map(
  CURATED_CONCRETE_CUES.map((cue) => [cue.word, cue])
);

/**
 * Exact-match lookup in the curated concrete cues ONLY — never falls back to
 * keyword / radical / category heuristics.
 */
export function getCuratedConcreteCue(word: string): WordVisualCue | undefined {
  return CURATED_CONCRETE_BY_WORD.get(word.trim());
}

const ABSTRACT_POS = [
  'conjunction',
  'adverb',
  'particle',
  'pronoun',
  'preposition',
  'modal',
  'complement',
];

const ABSTRACT_RADICALS = new Set(['讠', '心', '忄']);

const RADICAL_CATEGORY: Record<string, VisualCategory> = {
  氵: 'nature',
  水: 'nature',
  木: 'nature',
  艹: 'nature',
  扌: 'action',
  手: 'action',
  足: 'action',
  辶: 'action',
  钅: 'commerce',
  金: 'commerce',
  车: 'transport',
  飠: 'food',
  饣: 'food',
  米: 'food',
  犭: 'animal',
  犬: 'animal',
  马: 'animal',
  鸟: 'animal',
  月: 'body',
  目: 'body',
  口: 'body',
};

const CATEGORY_GLYPH: Record<VisualCategory, string> = {
  commerce: '🛍️',
  food: '🍽️',
  transport: '🚗',
  nature: '🌿',
  animal: '🐾',
  school: '📚',
  clothing: '👕',
  space: '🌌',
  heritage: '🏮',
  body: '🩺',
  action: '🏃',
  grammar: '',
};

const CATEGORY_LABEL: Record<VisualCategory, string> = {
  commerce: 'Shop / goods scene',
  food: 'Food / meal scene',
  transport: 'Vehicle / road scene',
  nature: 'Outdoor nature scene',
  animal: 'Animal scene',
  school: 'Study / school scene',
  clothing: 'Clothing scene',
  space: 'Sky / space scene',
  heritage: 'Heritage / landmark scene',
  body: 'Health / body scene',
  action: 'Action scene',
  grammar: 'Abstract / Function Concept',
};

const GLOSS_HINTS: Array<{
  category: VisualCategory;
  concreteness: VisualConcreteness;
  keywords: string[];
}> = [
  {
    category: 'food',
    concreteness: 'concrete',
    keywords: [
      'rice',
      'soup',
      'tea',
      'dish',
      'meal',
      'food',
      'eat',
      'drink',
      'taste',
      'fruit',
      'vegetable',
      'meat',
      'egg',
      'dumpling',
      'noodle',
      'bread',
      'cook',
      'restaurant',
      'flavour',
      'flavor',
    ],
  },
  {
    category: 'transport',
    concreteness: 'concrete',
    keywords: [
      'car',
      'vehicle',
      'bus',
      'train',
      'truck',
      'drive',
      'road',
      'highway',
      'fuel',
      'petrol',
      'station',
      'boat',
      'ship',
      'aeroplane',
      'airplane',
      'flight',
      'bicycle',
      'transport',
      'kilometre',
      'kilometer',
    ],
  },
  {
    category: 'nature',
    concreteness: 'concrete',
    keywords: [
      'water',
      'river',
      'stream',
      'tree',
      'mountain',
      'snow',
      'wind',
      'cloud',
      'rain',
      'flower',
      'grass',
      'stone',
      'sky',
      'sea',
      'forest',
      'plant',
      'wood',
      'herb',
    ],
  },
  {
    category: 'animal',
    concreteness: 'concrete',
    keywords: [
      'wolf',
      'fox',
      'rabbit',
      'sheep',
      'lamb',
      'goat',
      'dog',
      'cat',
      'bird',
      'horse',
      'fish',
      'animal',
      'elephant',
      'duck',
      'chicken',
      'insect',
    ],
  },
  {
    category: 'school',
    concreteness: 'concrete',
    keywords: [
      'book',
      'study',
      'school',
      'student',
      'teacher',
      'learn',
      'pen',
      'pencil',
      'paper',
      'dictionary',
      'homework',
      'class',
      'lesson',
      'notebook',
      'ruler',
      'laboratory',
    ],
  },
  {
    category: 'clothing',
    concreteness: 'concrete',
    keywords: [
      'clothes',
      'clothing',
      'shoe',
      'shirt',
      'coat',
      'wear',
      'dress',
      'hat',
      'sock',
      'trousers',
      'sandal',
    ],
  },
  {
    category: 'space',
    concreteness: 'concrete',
    keywords: [
      'moon',
      'star',
      'sun',
      'space',
      'universe',
      'rocket',
      'planet',
      'earth',
      'astronaut',
      'satellite',
      'spacecraft',
    ],
  },
  {
    category: 'commerce',
    concreteness: 'concrete',
    keywords: [
      'shop',
      'store',
      'buy',
      'sell',
      'money',
      'price',
      'market',
      'supermarket',
      'customer',
      'goods',
      'daily necessity',
      'watch',
      'brush',
    ],
  },
  {
    category: 'heritage',
    concreteness: 'concrete',
    keywords: [
      'chinatown',
      'flag',
      'bridge',
      'archway',
      'temple',
      'celebrate',
      'festival',
      'tradition',
      'square',
    ],
  },
  {
    category: 'body',
    concreteness: 'concrete',
    keywords: [
      'doctor',
      'medicine',
      'ill',
      'sick',
      'patient',
      'body',
      'hand',
      'eye',
      'ear',
      'mouth',
      'head',
      'heart',
      'health',
      'fever',
    ],
  },
  {
    category: 'action',
    concreteness: 'action',
    keywords: [
      'run',
      'jump',
      'pick',
      'throw',
      'catch',
      'climb',
      'pounce',
      'collide',
      'bump',
      'rest',
      'walk',
      'swim',
      'fly',
      'push',
      'pull',
      'carry',
      'hit',
      'kick',
      'weigh',
      'heal',
    ],
  },
];

function inferredCue(
  word: string,
  category: VisualCategory,
  concreteness: VisualConcreteness
): WordVisualCue {
  return {
    word,
    concreteness,
    category,
    glyph: CATEGORY_GLYPH[category],
    sceneLabel: CATEGORY_LABEL[category],
    visualHook: 'Inferred visual — link it to one concrete memory.',
  };
}

function fallbackAbstract(word: string): WordVisualCue {
  return abstract(
    word,
    'No reliable picture — learn this item inside a full sentence.'
  );
}

/**
 * Resolve the best visual cue for a word.
 *
 * Order: exact curated entry → abstract part-of-speech → gloss keywords →
 * semantic radical → safe abstract fallback. A picture is never forced onto a
 * function word.
 */
export function getWordVisualCue(
  word: string,
  opts?: {
    pos?: string;
    gloss?: string;
    radical?: string;
    radicalName?: string;
  }
): WordVisualCue {
  const trimmed = word.trim();
  const exact = CURATED_CUES.get(trimmed);
  if (exact) return exact;

  const pos = opts?.pos?.toLowerCase() ?? '';
  if (pos && ABSTRACT_POS.some((tag) => pos.includes(tag))) {
    return abstract(
      trimmed,
      'Function word: learn its position in the sentence, not a picture.'
    );
  }

  const gloss = opts?.gloss?.toLowerCase() ?? '';
  if (gloss) {
    for (const hint of GLOSS_HINTS) {
      if (hint.keywords.some((keyword) => gloss.includes(keyword))) {
        return inferredCue(trimmed, hint.category, hint.concreteness);
      }
    }
  }

  const radical = opts?.radical?.trim() ?? '';
  if (radical) {
    if (ABSTRACT_RADICALS.has(radical)) {
      return abstract(
        trimmed,
        'Meaning is carried by the radical and context — no literal picture.'
      );
    }
    const category = RADICAL_CATEGORY[radical];
    if (category) {
      return inferredCue(
        trimmed,
        category,
        category === 'action' ? 'action' : 'concrete'
      );
    }
  }

  return fallbackAbstract(trimmed);
}
