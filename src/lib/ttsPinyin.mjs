export const TTS_MAX_PINYIN_LENGTH = 120;
const TTS_PINYIN_ALLOWLIST = /^[A-Za-z\u00C0-\u024F\u0300-\u0301\u0304\u030C0-5'’\- ]+$/u;
const TONE_MARK_TO_NUM = {
  '\u0304': '1',
  '\u0301': '2',
  '\u030C': '3',
  '\u0300': '4',
};

/** Normalize/validate an optional pinyin hint; returns null when invalid. */
export function sanitizeTtsPinyin(raw) {
  if (typeof raw !== 'string') return null;
  const normalized = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!normalized || normalized.length > TTS_MAX_PINYIN_LENGTH) return null;
  if (!TTS_PINYIN_ALLOWLIST.test(normalized)) return null;
  if (!/[A-Za-z\u00C0-\u024F]/u.test(normalized)) return null;
  return normalized;
}

const MANDARIN_SYLLABLES = new Set((
  'a ai an ang ao e ei en eng er o ou ' +
  'ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu ' +
  'pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu ' +
  'ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu ' +
  'fa fan fang fei fen feng fo fou fu ' +
  'da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo ' +
  'ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo ' +
  'na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nuo nv nve ' +
  'la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lun luo lv lve ' +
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

function segmentPinyinToken(letters, toneAt) {
  const best = new Array(letters.length + 1).fill(null);
  best[0] = [];
  for (let start = 0; start < letters.length; start += 1) {
    if (!best[start]) continue;
    for (let end = Math.min(letters.length, start + 7); end > start; end -= 1) {
      const syllable = letters.slice(start, end);
      const erhua = !MANDARIN_SYLLABLES.has(syllable) &&
        syllable.endsWith('r') && MANDARIN_SYLLABLES.has(syllable.slice(0, -1));
      if (!erhua && !MANDARIN_SYLLABLES.has(syllable)) continue;
      const marks = toneAt.slice(start, end).filter(Boolean);
      if (marks.length > 1) continue;
      const candidate = [...best[start], {
        base: erhua ? syllable.slice(0, -1) : syllable,
        erhua,
        tone: marks[0] || '5',
      }];
      if (!best[end] || candidate.length < best[end].length) best[end] = candidate;
    }
  }
  return best[letters.length];
}

function parsePinyin(pinyin) {
  const normalized = sanitizeTtsPinyin(pinyin);
  if (!normalized) return null;

  const syllables = [];
  let letters = '';
  let toneAt = [];
  const flush = (numberTone) => {
    if (!letters) return !numberTone;
    const parts = segmentPinyinToken(letters, toneAt);
    if (!parts) return false;
    if (numberTone) {
      if (parts.length !== 1 || toneAt.some(Boolean)) return false;
      parts[0].tone = numberTone;
    }
    syllables.push(...parts);
    letters = '';
    toneAt = [];
    return true;
  };

  for (const ch of normalized.normalize('NFD')) {
    if (TONE_MARK_TO_NUM[ch]) {
      if (!/[aeiouv]$/.test(letters) || toneAt.at(-1)) return null;
      toneAt[letters.length - 1] = TONE_MARK_TO_NUM[ch];
    } else if (ch === '\u0308' && letters.endsWith('u')) {
      letters = letters.slice(0, -1) + 'v';
    } else if (/[A-Za-z]/.test(ch)) {
      letters += ch.toLowerCase();
      toneAt.push('');
    } else if (/[1-5]/.test(ch)) {
      if (!flush(ch)) return null;
    } else if (/[\s'’\-]/.test(ch)) {
      if (!flush()) return null;
    } else {
      return null;
    }
  }
  return flush() && syllables.length > 0 ? syllables : null;
}

/** Convert a reading to Azure's Mandarin SAPI format, including the separated erhua phone. */
export function toAzureSapiPinyin(pinyin, textOrHanCount) {
  const syllables = parsePinyin(pinyin);
  if (!syllables) return '';
  const hanzi = typeof textOrHanCount === 'string' ? textOrHanCount.match(/\p{Script=Han}/gu) ?? [] : null;
  const hanCount = hanzi?.length ?? textOrHanCount;
  let consumed = 0;
  for (const syllable of syllables) {
    consumed += 1;
    if (syllable.erhua) {
      if (hanzi && !/[儿兒]/u.test(hanzi[consumed] ?? '')) return '';
      consumed += 1;
    }
  }
  if (Number.isInteger(hanCount) && consumed !== hanCount) return '';
  // SAPI writes 一会儿 as yi 2 - hui r 4.
  return syllables.map(({ base, erhua, tone }) => base + (erhua ? ' r ' : ' ') + tone).join(' ');
}

export function validateTtsPinyin(raw, text) {
  const normalized = sanitizeTtsPinyin(raw);
  if (normalized && toAzureSapiPinyin(normalized, text)) return normalized;
  return null;
}
