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
];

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
      severity: 'tip',
      ruleId: 'missing-target',
      span: targetWord,
      message: `Include the target word “${targetWord}” in your sentence.`,
      suggestion: `Make sure “${targetWord}” appears naturally in your sentence.`,
    });
  }

  // 2. Measure word misuse: [这/那/一/几/每/两/三/四/五/六/七/八/九/十] + 个 + Specific Noun
  for (const rule of MEASURE_WORD_TRAPS) {
    // Match longer nouns first to avoid partial match
    for (const noun of rule.nouns) {
      const regex = new RegExp(`([这那哪一两三四五六七八九十几每])个(${noun})`);
      const m = text.match(regex);
      if (m) {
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

  // 5. 多 + 去 (L1 "go often" -> 常常去)
  const duoQuMatch = text.match(/多(去|来|吃|看|买)/);
  if (duoQuMatch) {
    issues.push({
      severity: 'error',
      ruleId: 'frequency-duo-vs-changchang',
      span: duoQuMatch[0],
      message: `Use “常常${duoQuMatch[1]}” for habitual frequency ("often"), rather than “多${duoQuMatch[1]}” (which usually gives advice like "eat more").`,
      suggestion: `Change “${duoQuMatch[0]}” to “常常${duoQuMatch[1]}”.`,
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

  // 13. Known IME homophone & character-mix typos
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

  // 14. Missing Chinese ending punctuation
  if (!/[。！？?!.]$/.test(text)) {
    issues.push({
      severity: 'tip',
      ruleId: 'missing-punctuation',
      span: text.slice(-4),
      message: 'End Chinese sentences with full-width punctuation (。！？).',
      suggestion: `Add “。” or “？” at the end.`,
    });
  }

  return issues;
}
