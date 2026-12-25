export interface LintIssue {
  severity: 'error' | 'tip';
  ruleId: string;
  span: string;
  message: string;
  suggestion: string;
}

const MEASURE_WORD_TRAPS: Array<{
  nouns: string[];
  correctMw: string;
  pinyin: string;
}> = [
  { nouns: ['衣服', '外套', '衬衫', '毛衣'], correctMw: '件', pinyin: 'jiàn' },
  { nouns: ['圆珠笔', '画笔', '铅笔', '钢笔', '笔'], correctMw: '支', pinyin: 'zhī' },
  { nouns: ['商店', '超市', '中餐馆', '西餐馆', '餐馆', '饭馆', '书店', '医院', '公司'], correctMw: '家', pinyin: 'jiā' },
  { nouns: ['汽车', '小轿车', '面包车', '越野车', '大卡车', '自行车', '车'], correctMw: '辆', pinyin: 'liàng' },
  { nouns: ['练习本', '书', '词典'], correctMw: '本', pinyin: 'běn' },
  { nouns: ['鞋子', '皮鞋', '凉鞋', '球鞋', '旅游鞋', '鞋', '袜子'], correctMw: '双', pinyin: 'shuāng' },
  { nouns: ['尺子', '小刀', '刷子', '椅子', '伞'], correctMw: '把', pinyin: 'bǎ' },
  { nouns: ['饭', '早饭', '午饭', '晚饭', '晚餐'], correctMw: '顿', pinyin: 'dùn' },
  { nouns: ['英文字', '汉字', '字'], correctMw: '行', pinyin: 'háng (or 个 for a single char)' },
  { nouns: ['卡片', '生日卡', '纸', '照片', '桌子'], correctMw: '张', pinyin: 'zhāng' },
  // Units 2–4 measure word traps
  { nouns: ['大象', '牛', '猪'], correctMw: '头', pinyin: 'tóu' },
  { nouns: ['小羊', '狼', '狐狸', '兔子'], correctMw: '只', pinyin: 'zhī' },
  { nouns: ['大树', '松树', '果树'], correctMw: '棵', pinyin: 'kē' },
  { nouns: ['航天飞船', '飞船', '轮船'], correctMw: '艘', pinyin: 'sōu' },
  { nouns: ['古诗', '诗'], correctMw: '首', pinyin: 'shǒu' },
  { nouns: ['数学题', '题'], correctMw: '道', pinyin: 'dào' },
  { nouns: ['牌楼', '大桥'], correctMw: '座', pinyin: 'zuò' },
  { nouns: ['著作'], correctMw: '部', pinyin: 'bù' },
];

/**
 * Short nouns above are also the first character of common compounds that take
 * a different measure word (or 个). Skip those prefix-only matches so
 * “这个书包”, “这个车站”, “这个笔记本” and “这个饭馆” are not false positives.
 */
const COMPOUND_TAILS: Record<string, string[]> = {
  书: ['包', '店', '本', '桌', '架', '信', '房', '籍', '法'],
  车: ['站', '票', '厢', '牌', '灯', '道', '位', '库', '轮', '夫'],
  笔: ['记', '袋', '筒', '画', '尖', '杆', '墨'],
  饭: ['馆', '店', '菜', '盒', '票', '碗', '勺'],
};

const HOMOPHONE_TYPOS: Array<{
  wrong: RegExp;
  span: string;
  fix: string;
  explanation: string;
}> = [
  {
    wrong: /热机了/,
    span: '热机了',
    fix: '热极了 (rè jíle)',
    explanation: 'IME homophone slip: 极 (jí, extremely) vs 机 (jī, machine).',
  },
  {
    wrong: /快在学/,
    span: '快在学',
    fix: '快开学 (kuài kāixué)',
    explanation: 'Character confusion: 开 (kāi, open/start) vs 在 (zài, at).',
  },
  {
    wrong: /有个样/,
    span: '有个样',
    fix: '有这样 (yǒu zhèyàng)',
    explanation: 'Character confusion: 这 (zhè, this) vs 个 (gè).',
  },
  {
    wrong: /真么/,
    span: '真么',
    fix: '怎么 (zěnme)',
    explanation: 'IME/pronunciation slip: 怎么 (zěnme, how), not 真么.',
  },
  {
    wrong: /ziyongpin/i,
    span: 'ziyongpin',
    fix: 'rìyòngpǐn (日用品)',
    explanation: 'Phonetic slip: 日 starts with r- (rì), not z- (zi).',
  },
  {
    wrong: /以经/,
    span: '以经',
    fix: '已经 (yǐjīng)',
    explanation: 'Unit 2 Review trap: 已经 (already) uses 己 (jǐ), whereas 以前 uses 以.',
  },
  {
    wrong: /年记/,
    span: '年记',
    fix: '年纪 (niánjì)',
    explanation: 'Compare 记 vs 纪: 年纪 / 世纪 take silk-thread 纪, while 记号 / 日记 take 记.',
  },
  {
    wrong: /记念/,
    span: '记念',
    fix: '纪念 (jìniàn)',
    explanation: 'Unit 2/3 trap: 纪念 (commemorate) takes silk-thread 纪, not 记.',
  },
  {
    wrong: /华桥/,
    span: '华桥',
    fix: '华侨 (Huáqiáo)',
    explanation: 'Unit 3 比一比 trap: 华侨 takes person radical 亻 (侨), not wood radical 木 (桥 bridge).',
  },
  {
    wrong: /大像/,
    span: '大像',
    fix: '大象 (dàxiàng)',
    explanation: 'Unit 4 character distinction: 大象 (elephant) has NO 亻, whereas 好像 takes 像.',
  },
  {
    wrong: /好象/,
    span: '好象',
    fix: '好像 (hǎoxiàng)',
    explanation: 'Modern standard orthography for "seem like" is 好像 (with 亻), distinct from 大象 (elephant).',
  },
];

/**
 * Deterministic Tier-1 L2 Rule Linter for Book 5 造句 (Sentence Production).
 * Catches real slide errors + Book 5 Review traps offline with 0 API calls.
 */
export function lintZaojuSentence(input: string, targetWord?: string): LintIssue[] {
  const text = input.trim();
  const issues: LintIssue[] = [];
  if (!text) return issues;

  // 1. Target word inclusion check
  if (targetWord && !text.includes(targetWord)) {
    issues.push({
      severity: 'error',
      ruleId: 'missing-target',
      span: targetWord,
      message: `Include the target word “${targetWord}” in your sentence.`,
      suggestion: `Make sure “${targetWord}” appears naturally in your sentence.`,
    });
  }

  // 1b. Meaningless repeated-target-only / minimal non-target content check
  if (targetWord && text.includes(targetWord)) {
    const strippedTarget = text.split(targetWord).join('');
    const nonTargetHanzi = strippedTarget.match(/\p{Script=Han}/gu) ?? [];
    const uniqueNonTarget = new Set(nonTargetHanzi);
    const totalHanzi = text.match(/\p{Script=Han}/gu)?.length ?? 0;
    const occurrences = text.split(targetWord).length - 1;
    if (
      totalHanzi >= 4 &&
      (uniqueNonTarget.size < 2 || (occurrences >= 2 && nonTargetHanzi.length < 2))
    ) {
      issues.push({
        severity: 'error',
        ruleId: 'repeated-target-filler',
        span: text,
        message: `Repeating “${targetWord}” does not form a meaningful sentence.`,
        suggestion: `Write a complete clause around “${targetWord}” with a subject and predicate.`,
      });
    }
  }

  // 2. Measure word misuse: [这/那/一/几/每/两/三/四/五/六/七/八/九/十] + 个 + Specific Noun
  for (const rule of MEASURE_WORD_TRAPS) {
    // Match longer nouns first to avoid partial match
    for (const noun of rule.nouns) {
      const regex = new RegExp(`([这那哪一两三四五六七八九十几每])个(${noun})`);
      const m = text.match(regex);
      if (m) {
        const tail = text.charAt((m.index ?? 0) + m[0].length);
        const compoundTails = COMPOUND_TAILS[noun];
        if (compoundTails && compoundTails.includes(tail)) continue;

        const det = m[1];
        const fixDet = det === '一' ? '一' : det;
        issues.push({
          severity: 'error',
          ruleId: 'measure-word-mismatch',
          span: m[0],
          message: `“${noun}” normally takes the measure word “${rule.correctMw}” (${rule.pinyin}), not “个”.`,
          suggestion: `Replace “${m[0]}” with “${fixDet}${rule.correctMw}${noun}”.`,
        });
        break;
      }
    }
  }

  // 3. 极了 placed BEFORE an adjective/verb (e.g., 极了容易, 极了热, 极了好)
  const jileBeforeMatch = text.match(/极了([容易好看漂亮热忙饱香干净宽阔快慢高兴简单便宜贵大]+)/);
  if (jileBeforeMatch) {
    const adj = jileBeforeMatch[1];
    issues.push({
      severity: 'error',
      ruleId: 'jile-word-order',
      span: jileBeforeMatch[0],
      message: '“极了” (extremely) is a post-adjective complement and must come AFTER the adjective, never before.',
      suggestion: `Use “${adj}极了” or “非常${adj}” (e.g., 非常好用 / 容易极了).`,
    });
  }

  // 4. 越来越 + 很/非常/真 redundancy (Book 5 Review 3 trap)
  const yuelaiyueMatch = text.match(/越来越(很|非常|真|十分)/);
  if (yuelaiyueMatch) {
    issues.push({
      severity: 'error',
      ruleId: 'yuelaiyue-redundancy',
      span: yuelaiyueMatch[0],
      message: '“越来越” already expresses rising degree; do not stack “很 / 非常 / 真” after it.',
      suggestion: `Remove “${yuelaiyueMatch[1]}” → “越来越 + Adj”.`,
    });
  }

  // 5. 多 + V (context-dependent: advice like "请多吃水果，少吃糖。" is completely valid!)
  const duoQuMatch = text.match(/多(去|来|吃|看|买)/);
  if (duoQuMatch) {
    issues.push({
      severity: 'tip',
      ruleId: 'frequency-duo-vs-changchang',
      span: duoQuMatch[0],
      message: `Tip: “多${duoQuMatch[1]}” is natural for advice ("eat/do more"). If you meant habitual frequency ("often"), use “常常${duoQuMatch[1]}”.`,
      suggestion: `Keep “${duoQuMatch[0]}” for advice, or use “常常${duoQuMatch[1]}” for frequency.`,
    });
  }

  // 6. 很饱吃了 / 很快跑了 (Pre-verbal degree complement instead of V + 得 + 很 + Adj)
  const preVerbalComplement = text.match(/(很饱|很快|很慢|很干净)(吃|跑|刷|洗)了?/);
  if (preVerbalComplement) {
    issues.push({
      severity: 'error',
      ruleId: 'de-complement-order',
      span: preVerbalComplement[0],
      message: 'Result/degree descriptions follow the verb with “得”: Verb + 得 + Adj.',
      suggestion: `Rewrite as “${preVerbalComplement[2]}得${preVerbalComplement[1]}”.`,
    });
  }

  // 7. 常常我... (Frequency adverb before subject)
  const freqBeforeSubject = text.match(/^(常常|经常|每天)([我你他她]们?)(?!的)/);
  if (freqBeforeSubject) {
    issues.push({
      severity: 'error',
      ruleId: 'adverb-before-subject',
      span: freqBeforeSubject[0],
      message: `Frequency adverbs like “${freqBeforeSubject[1]}” normally go AFTER the subject in Chinese.`,
      suggestion: `Swap to “${freqBeforeSubject[2]}${freqBeforeSubject[1]}…”.`,
    });
  }

  // 8. 花了才 + Number (Book 5 Review 1 trap: 才 before 花)
  const huaCaiMatch = text.match(/花了才(\d+|[一二两三四五六七八九十百千万]+)/);
  if (huaCaiMatch) {
    issues.push({
      severity: 'error',
      ruleId: 'cai-placement',
      span: huaCaiMatch[0],
      message: '“才” ("only / less than expected") must come BEFORE the verb 花, not after.',
      suggestion: `Rewrite as “才花了${huaCaiMatch[1]}…”.`,
    });
  }

  // 9. Western Day-Month-Year order (e.g., 15日6月1998年) -> Year-Month-Day
  const dateOrderMatch = text.match(/\d{1,2}日\s*\d{1,2}月/);
  if (dateOrderMatch) {
    issues.push({
      severity: 'error',
      ruleId: 'date-order',
      span: dateOrderMatch[0],
      message: 'Chinese dates always go largest-to-smallest: Year → Month → Day (年 → 月 → 日).',
      suggestion: 'Put 年 first, then 月, then 日 (e.g., 2026年12月15日).',
    });
  }

  // 10. 费了我不少钱 -> 花了我不少钱 (Spend money uses 花, not 费)
  const feiMoneyMatch = text.match(/费了我?.*钱/);
  if (feiMoneyMatch) {
    issues.push({
      severity: 'error',
      ruleId: 'spend-money-hua',
      span: feiMoneyMatch[0],
      message: 'Spending money uses the verb “花” (huā), not “费” alone.',
      suggestion: 'Use “花了我不少钱” or “花了很多钱”.',
    });
  }

  // 11. Unnecessary 的 before location nouns (家的后面 -> 家后面, 超市的里面 -> 超市里面)
  const locationDeMatch = text.match(/(家|超市|商店|餐馆|学校|医院)的(里面|后面|前面|旁边)/);
  if (locationDeMatch) {
    issues.push({
      severity: 'tip',
      ruleId: 'location-redundant-de',
      span: locationDeMatch[0],
      message: `More natural without “的” between “${locationDeMatch[1]}” and “${locationDeMatch[2]}”.`,
      suggestion: `Tighten to “${locationDeMatch[1]}${locationDeMatch[2]}” (or “${locationDeMatch[1]}里”).`,
    });
  }

  // 12. 跑步的鞋子 -> 跑步鞋 / 走路的鞋子 -> 走路鞋 (natural compound phrasing)
  if (/跑步的鞋子|走的鞋子/.test(text)) {
    issues.push({
      severity: 'tip',
      ruleId: 'shoe-compound-style',
      span: text.match(/跑步的鞋子|走的鞋子/)![0],
      message: 'In Chinese, shoe categories omit “的” and form crisp compounds.',
      suggestion: 'Prefer “跑步鞋” and “走路鞋”.',
    });
  }

  // 13. Review 4: 因为……但是 (Cause + Contrast mismatch)
  if (/因为.*(?:但是|可是|然而)/.test(text)) {
    const m = text.match(/因为.*(?:但是|可是|然而)/)!;
    issues.push({
      severity: 'error',
      ruleId: 'yinwei-danshi',
      span: m[0],
      message: 'Never pair “因为” (because) with “但是 / 可是” (but) in the same sentence.',
      suggestion: 'Either drop “但是” (因为……，所以……) or replace “因为” with “虽然” (虽然……，但是……).',
    });
  }

  // 14. Review 3: Approximate 多 must follow the round number before the unit (e.g., 二十多分钟, not 二十分钟多)
  const duoOrderMatch = text.match(/(\d+|[一二两三四五六七八九]*[十百千万])(分钟|小时|块钱|美元|年|天|岁|米|公里|个|本|家|种)多/);
  if (duoOrderMatch) {
    issues.push({
      severity: 'error',
      ruleId: 'approximate-duo-order',
      span: duoOrderMatch[0],
      message: `Approximate “多” attaches right after the round number “${duoOrderMatch[1]}”, before “${duoOrderMatch[2]}”.`,
      suggestion: `Rewrite as “${duoOrderMatch[1]}多${duoOrderMatch[2]}”.`,
    });
  }

  // 15. Review 4: 怎么……吗 conflict (Interrogative word + yes/no 吗)
  const zenmeMaMatch = text.match(/^(?!.*(?:知道|记得|明白|问|听说)).*(怎么能|怎么会|为什么)[^。！？?!]*吗[？?]?$/);
  if (zenmeMaMatch) {
    issues.push({
      severity: 'error',
      ruleId: 'zenme-ma-conflict',
      span: zenmeMaMatch[0],
      message: `Sentences containing “${zenmeMaMatch[1]}” cannot end with the yes/no particle “吗”.`,
      suggestion: 'Replace trailing “吗” with “呢” (or remove “吗”).',
    });
  }

  // 16. Total Review: 几重 vs 多重 (Asking about weight/measure)
  const jiZhongMatch = text.match(/有?几重/);
  if (jiZhongMatch) {
    issues.push({
      severity: 'error',
      ruleId: 'ji-vs-duo-weight',
      span: jiZhongMatch[0],
      message: 'Questions about weight use “多重” (how heavy), not “几重”.',
      suggestion: 'Replace “几重” with “有多重”.',
    });
  }

  // 17. Unit 2/4 比一比: 棵 (tree) vs 颗 (small round bean/grape/star)
  const treeKeMatch = text.match(/一棵(葡萄|星星|心|糖|豆)|一颗(大?树|松树|果树)/);
  if (treeKeMatch) {
    const wrong = treeKeMatch[0];
    const fixed = wrong.startsWith('一棵') ? wrong.replace('一棵', '一颗') : wrong.replace('一颗', '一棵');
    issues.push({
      severity: 'error',
      ruleId: 'tree-ke-vs-seed-ke',
      span: wrong,
      message: 'Distinguish “棵” (wood radical 木 for trees/plants) from “颗” (for small round grains/fruits/stars).',
      suggestion: `Change “${wrong}” to “${fixed}”.`,
    });
  }

  // 18. Total Review: Separable verb-object frequency/duration placement (跳舞了一次 -> 跳了一次舞)
  const sepVoMatch = text.match(/(跳舞|唱歌|游泳|跑步|睡觉)了(一次又一次|半天|一会儿|很久|[\d一二两三四五六七八九十几]+个?小时|[\d一二两三四五六七八九十几]+次)/);
  if (sepVoMatch) {
    const v = sepVoMatch[1][0];
    const o = sepVoMatch[1].slice(1);
    issues.push({
      severity: 'error',
      ruleId: 'separable-vo-placement',
      span: sepVoMatch[0],
      message: `“${sepVoMatch[1]}” is a separable Verb+Object compound: insert duration or frequency between “${v}” and “${o}”.`,
      suggestion: `Rewrite as “${v}了${sepVoMatch[2]}${o}” (or put the adverbial before ${sepVoMatch[1]}).`,
    });
  }

  // 19. Total Review: Origin/Location phrase trailing outside 是……的 (是掉下去的从这儿 -> 是从这儿掉下去的)
  const shideOutsideMatch = text.match(/是.+的(从这儿|从那儿|从南方|在那儿|在这里)/);
  if (shideOutsideMatch) {
    issues.push({
      severity: 'error',
      ruleId: 'shide-location-order',
      span: shideOutsideMatch[0],
      message: `In a “是……的” sentence, origin/location “${shideOutsideMatch[1]}” goes INSIDE “是” and the verb, not after “的”.`,
      suggestion: `Move “${shideOutsideMatch[1]}” directly after “是”.`,
    });
  }

  // 20. Total Review: 弄 my-obj 脏了 -> 把 + obj + 弄脏了 + 块钱 typo
  const nongObjMatch = text.match(/弄(我的|你的|他的|她的|我|你|他)[^，。！？]{1,8}(脏|坏|湿|碎|乱)了/);
  if (nongObjMatch) {
    issues.push({
      severity: 'error',
      ruleId: 'ba-before-result',
      span: nongObjMatch[0],
      message: 'When an action changes an object\'s state (弄脏 / 弄坏), place the object after “把” before the verb.',
      suggestion: 'Use “把 + [object] + 弄脏了”.',
    });
  }

  const kuaiMoneyMatch = text.match(/(\d+|[一二两三四五六七八九十百千万]+)快钱/);
  if (kuaiMoneyMatch) {
    issues.push({
      severity: 'error',
      ruleId: 'ime-homophone',
      span: kuaiMoneyMatch[0],
      message: 'Money units use “块” (earth radical 土), not “快” (fast).',
      suggestion: `Change “${kuaiMoneyMatch[0]}” to “${kuaiMoneyMatch[1]}块钱”.`,
    });
  }

  // 21. Known IME homophone & character-mix typos
  for (const typo of HOMOPHONE_TYPOS) {
    if (typo.wrong.test(text)) {
      issues.push({
        severity: 'error',
        ruleId: 'ime-homophone',
        span: typo.span,
        message: typo.explanation,
        suggestion: `Change “${typo.span}” to “${typo.fix}”.`,
      });
    }
  }

  // 22. Missing Chinese ending punctuation
  if (!/[。！？?!.]$/.test(text)) {
    issues.push({
      severity: 'tip',
      ruleId: 'missing-punctuation',
      span: text.slice(-4),
      message: 'End Chinese sentences with full-width punctuation (。！？).',
      suggestion: `Add “。” or “？” at the end.`,
    });
  }

  // 23. Redundant stacked frequency adverbs (e.g., 每天常常, 经常天天)
  const redundantFreqMatch = text.match(/(每天|天天)(常常|经常|总是)|(常常|经常|总是)(每天|天天)/);
  if (redundantFreqMatch) {
    issues.push({
      severity: 'tip',
      ruleId: 'redundant-frequency',
      span: redundantFreqMatch[0],
      message: '“每天/天天” (every day) and “常常/经常/总是” (often/always) overlap in meaning—choose one for natural phrasing.',
      suggestion: 'Keep either “每天” (daily routine) or “常常/经常” (general habit), not both together.',
    });
  }

  return issues;
}
