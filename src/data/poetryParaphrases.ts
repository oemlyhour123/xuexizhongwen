export interface PoemMeta {
  id: 'youziyin' | 'jiangxue' | 'chilege' | 'zashi';
  title: string;
  titleEn: string;
  dynasty: string;
  poet: string;
  register: 'main' | 'reading';
  sentenceIds: string[];
}

export const LESSON7_POEMS: PoemMeta[] = [
  {
    id: 'youziyin',
    title: '游子吟',
    titleEn: 'Song of the Parting Son',
    dynasty: '唐',
    poet: '孟郊',
    register: 'main',
    sentenceIds: ['l7-m1', 'l7-m2', 'l7-m3'],
  },
  {
    id: 'jiangxue',
    title: '江雪',
    titleEn: 'River Snow',
    dynasty: '唐',
    poet: '柳宗元',
    register: 'main',
    sentenceIds: ['l7-m4', 'l7-m5'],
  },
  {
    id: 'chilege',
    title: '敕勒歌',
    titleEn: 'Song of the Chile Steppe',
    dynasty: '北朝民歌',
    poet: '佚名',
    register: 'reading',
    sentenceIds: ['l7-r1', 'l7-r2'],
  },
  {
    id: 'zashi',
    title: '杂诗',
    titleEn: 'Miscellaneous Poem',
    dynasty: '唐',
    poet: '王维',
    register: 'reading',
    sentenceIds: ['l7-r3', 'l7-r4'],
  },
];

export const POETRY_PARAPHRASES: Record<string, string> = {
  'l7-m1': '慈爱的母亲手里拿着针线，为即将远行的儿子缝制身上的衣服。',
  'l7-m2': '临出发前，她一针一线缝得密密的，心里担心儿子很久才能回来。',
  'l7-m3': '谁说像小草一样微小的心意，能够报答春天阳光那样温暖的母爱呢？',
  'l7-m4': '群山之中看不到飞鸟的影子，所有小路上也看不到行人的足迹。',
  'l7-m5': '江面上一条孤零零的小船里，坐着一位披蓑衣、戴斗笠的老渔翁，独自在寒冷的江雪中垂钓。',
  'l7-r1': '敕勒川平原就在阴山脚下，天空像巨大的圆顶帐篷，笼罩着辽阔的原野。',
  'l7-r2': '天空苍茫辽阔，草原无边无际，微风吹过、牧草低伏时，就露出了成群的牛羊。',
  'l7-r3': '您是从我的故乡来的，应该知道故乡发生的事情吧。',
  'l7-r4': '请问您离开故乡的那天，我家雕花窗前的腊梅花开了没有？',
};
