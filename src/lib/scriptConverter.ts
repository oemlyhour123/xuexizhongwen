import { HANZI_BY_CHAR, UNIQUE_PREREQ_CATALOG } from '../data/curriculum.ts';

export type ScriptMode = 'simplified' | 'traditional';

/**
 * Context-sensitive Simplified -> Traditional phrase overrides.
 * Sorted longest-key-first so multi-character phrases always beat shorter matches.
 * Every entry strictly preserves 1:1 character length.
 */
const RAW_PHRASE_OVERRIDES: ReadonlyArray<readonly [string, string]> = [
  ['干什么', '幹什麼'],
  ['曹冲', '曹沖'],
  ['公里', '公里'],
  ['千里', '千里'],
  ['游泳', '游泳'],
  ['游子', '遊子'],
  ['旅游', '旅遊'],
  ['游戏', '遊戲'],
  ['面条', '麵條'],
  ['面包', '麵包'],
  ['周末', '週末'],
  ['头发', '頭髮'],
  ['干净', '乾淨'],
  ['干活', '幹活'],
  ['一只', '一隻'],
  ['两只', '兩隻'],
  ['手表', '手錶'],
  ['钟表', '鐘錶'],
  ['表演', '表演'],
  ['表示', '表示'],
  ['只要', '只要'],
  ['只有', '只有'],
  ['只好', '只好'],
  ['只能', '只能'],
  ['什么', '什麼'],
  ['以后', '以後'],
  ['后来', '後來'],
  ['最后', '最後'],
  ['然后', '然後'],
  ['后面', '後面'],
  ['家里', '家裡'],
  ['里面', '裡面'],
  ['这里', '這裡'],
  ['那里', '那裡'],
  ['哪里', '哪裡'],
  ['发现', '發現'],
  ['出发', '出發'],
  ['发生', '發生'],
  ['台湾', '臺灣'],
  ['复习', '複習'],
  ['采购', '採購'],
  ['纽约', '紐約'],
  ['白云', '白雲'],
  ['乌云', '烏雲'],
  ['云朵', '雲朵'],
  ['云彩', '雲彩'],
  ['斗笠', '斗笠'],
  ['手里', '手裡'],
  ['心里', '心裡'],
  ['船里', '船裡'],
];

const PHRASE_OVERRIDE_ENTRIES: ReadonlyArray<readonly [string, string]> = [
  ...RAW_PHRASE_OVERRIDES,
].sort((a, b) => b[0].length - a[0].length);

/**
 * Context-sensitive characters that must NOT be unconditionally replaced
 * outside PHRASE_OVERRIDE_ENTRIES.
 */
const SAFE_SKIP_CHARS = new Set([
  '游',
  '里',
  '干',
  '只',
  '面',
  '后',
  '表',
  '发',
  '冲',
  '着',
  '著',
  '云',
]);

/**
 * Compact 1:1 Simplified -> Traditional supplemental pairs (adjacent char pairs).
 * Fills gaps not already provided by HANZI_BY_CHAR / UNIQUE_PREREQ_CATALOG
 * across Book 5 Reader, poetry, and common prose.
 */
const SUPPLEMENTAL_PAIRS =
  '爱愛袄襖摆擺败敗办辦帮幫宝寶报報备備辈輩贝貝笔筆闭閉毕畢边邊编編变變辩辯标標别別宾賓饼餅驳駁补補' +
  '参參苍蒼蚕蠶惨慘沧滄层層产產颤顫长長场場偿償尝嘗车車彻徹尘塵衬襯称稱诚誠迟遲驰馳齿齒筹籌' +
  '厨廚处處传傳创創闯闖辞辭赐賜聪聰从從错錯达達带帶担擔单單弹彈诞誕当當档檔岛島导導盗盜灯燈' +
  '敌敵递遞点點颠顛垫墊钓釣调調叠疊订訂东東栋棟动動斗鬥独獨读讀断斷对對兑兌队隊吨噸顿頓夺奪' +
  '饿餓额額恶惡儿兒尔爾罚罰烦煩饭飯范範贩販访訪飞飛费費废廢奋奮风風缝縫讽諷肤膚辅輔负負妇婦' +
  '复複赋賦该該盖蓋赶趕纲綱钢鋼岗崗个個阁閣鸽鴿给給购購构構沟溝钩鉤够夠顾顧关關观觀馆館贯貫' +
  '广廣归歸龟龜规規轨軌柜櫃贵貴国國锅鍋过過还還汉漢号號鹤鶴恒恆贺賀户戶沪滬护護华華画畫划劃' +
  '怀懷坏壞欢歡环環换換唤喚焕煥谎謊辉輝晖暉汇匯会會绘繪毁毀浑渾获獲祸禍击擊机機积積极極辑輯' +
  '几幾济濟计計记記继繼际際绩績价價驾駕夹夾坚堅间間监監简簡捡撿检檢碱鹼减減见見舰艦键鍵荐薦' +
  '贱賤践踐将將奖獎讲講酱醬胶膠饺餃轿轎较較阶階节節结結届屆紧緊仅僅进進尽盡谨謹锦錦惊驚经經' +
  '径徑颈頸镜鏡竞競净淨纠糾旧舊驹駒举舉剧劇据據惧懼绝絕觉覺决決诀訣开開凯凱颗顆课課垦墾况況' +
  '块塊夸誇宽寬矿礦亏虧溃潰裤褲阔闊蜡蠟腊臘来來赖賴兰蘭栏欄蓝藍览覽懒懶烂爛劳勞乐樂类類垒壘' +
  '离離历曆厉厲励勵礼禮丽麗俩倆连連联聯怜憐练練恋戀粮糧两兩辆輛凉涼谅諒辽遼猎獵邻鄰临臨龄齡' +
  '铃鈴灵靈领領刘劉龙龍笼籠楼樓鲁魯录錄陆陸炉爐芦蘆庐廬卢盧驴驢虑慮绿綠轮輪论論罗羅逻邏锣鑼' +
  '妈媽马馬玛瑪码碼买買麦麥卖賣迈邁满滿猫貓贸貿么麼门門闷悶们們梦夢庙廟灭滅鸣鳴谜謎绵綿' +
  '亩畝纳納难難恼惱脑腦闹鬧拟擬鸟鳥聂聶宁寧纽紐钮鈕浓濃诺諾欧歐盘盤赔賠鹏鵬骗騙飘飄飙飆贫貧' +
  '频頻评評凭憑颇頗铺鋪朴樸齐齊骑騎启啟气氣铅鉛签簽迁遷谦謙潜潛浅淺枪槍墙牆强強桥橋乔喬亲親' +
  '钦欽轻輕倾傾庆慶穷窮区區驱驅劝勸权權鹊鵲确確却卻让讓绕繞热熱认認绳繩荣榮软軟锐銳润潤萨薩' +
  '赛賽洒灑伞傘扫掃涩澀杀殺晒曬闪閃伤傷赏賞烧燒摄攝设設审審渗滲肾腎胜勝圣聖声聲师師狮獅湿濕' +
  '诗詩识識时時实實蚀蝕驶駛势勢释釋适適视視试試饰飾寿壽兽獸书書输輸属屬树樹术術数數帅帥双雙' +
  '谁誰税稅顺順说說丝絲耸聳颂頌苏蘇肃肅诉訴虽雖随隨岁歲孙孫损損缩縮琐瑣锁鎖谈談摊攤叹嘆吁籲' +
  '汤湯涛濤腾騰体體条條贴貼铁鐵听聽厅廳铜銅统統头頭图圖团團脱脫袜襪湾灣弯彎顽頑网網伪偽围圍' +
  '违違维維伟偉稳穩温溫闻聞问問窝窩卧臥乌烏无無吴吳雾霧习習戏戲细細虾蝦狭狹峡峽辖轄厦廈吓嚇' +
  '险險显顯现現线線县縣献獻乡鄉详詳响響项項晓曉啸嘯销銷挟挾携攜协協写寫谢謝兴興须須许許绪緒' +
  '续續轩軒悬懸选選学學寻尋询詢训訓逊遜压壓鸦鴉哑啞讶訝亚亞盐鹽严嚴颜顏验驗阳陽杨楊扬揚养養' +
  '样樣谣謠遥遙药藥钥鑰爷爺业業叶葉医醫仪儀遗遺蚁蟻艺藝亿億议議译譯异異阴陰银銀饮飲隐隱鹰鷹' +
  '应應莹瑩萤螢营營赢贏拥擁踊踴优優忧憂邮郵渔漁鱼魚与與语語预預誉譽渊淵员員圆圓园園远遠愿願' +
  '缘緣跃躍阅閱酝醞运運晕暈杂雜灾災载載赞贊脏髒凿鑿责責择擇贼賊赠贈崭嶄战戰涨漲帐帳账賬张張' +
  '这這针針侦偵镇鎮阵陣征徵挣掙睁睜郑鄭证證织織质質滞滯制製钟鐘终終种種肿腫众眾昼晝猪豬驻駐' +
  '筑築妆妝装裝壮壯庄莊专專砖磚转轉准準资資总總踪蹤钻鑽组組诅詛骤驟绮綺锄鋤谊誼诱誘误誤讨討' +
  '诈詐词詞锋鋒铝鋁闸閘阀閥闲閒闺閨迹跡邓鄧酱醬钱錢茧繭蝇蠅贪貪贱賤贷貸贸貿贺賀赖賴缴繳罢罷' +
  '肠腸胁脅胶膠脚腳脸臉舰艦荆荊矫矯础礎禅禪筝箏篇篇厘釐厌厭坠墜垒壘垦墾壳殼娇嬌娱娛寝寢尧堯' +
  '岭嶺币幣彦彥挂掛挥揮攒攢栈棧残殘毁毀泻瀉滨濱滩灘溃潰洁潔泼潑浇澆涡渦烫燙牵牽犹猶疮瘡疡瘍' +
  '痒癢瘫癱瘸瘸皱皺瞒瞞瞩矚砌砌砸砸砚硯碍礙硕碩秃禿秆稈窑窯窥窺窜竄窍竅竖豎纠糾红紅约約级級' +
  '纪紀纬緯纵縱纷紛纸紙纹紋纺紡绅紳绑綁绒絨络絡绞絞绰綽绷繃绸綢综綜绽綻缀綴缅緬缆纜缠纏翘翹' +
  '耻恥聋聾职職胀脹胆膽脉脈脐臍脓膿腻膩舱艙芜蕪苇葦苹蘋茎莖荚莢荟薈荤葷荧螢莱萊莲蓮莺鶯萝蘿' +
  '萧蕭葱蔥蓟薊蔷薔蔼藹蕴蘊虫蟲蛎蠣顶頂没沒';

const CHAR_MAP: Map<string, string> = (() => {
  const map = new Map<string, string>();

  for (const [ch, item] of HANZI_BY_CHAR) {
    if (item.traditional && item.traditional !== ch && !SAFE_SKIP_CHARS.has(ch)) {
      map.set(ch, item.traditional);
    }
  }

  for (const item of UNIQUE_PREREQ_CATALOG) {
    if (item.traditional && item.traditional !== item.char && !SAFE_SKIP_CHARS.has(item.char)) {
      if (!map.has(item.char)) {
        map.set(item.char, item.traditional);
      }
    }
  }

  const pairChars = Array.from(SUPPLEMENTAL_PAIRS);
  for (let i = 0; i + 1 < pairChars.length; i += 2) {
    const s = pairChars[i];
    const t = pairChars[i + 1];
    if (s !== t && !SAFE_SKIP_CHARS.has(s) && !map.has(s)) {
      map.set(s, t);
    }
  }

  return map;
})();

/**
 * Converts Simplified Chinese text to Traditional Chinese using Book 5
 * phrase overrides (longest-first, 1:1 length) followed by character mapping.
 */
export function toTraditional(text: string): string {
  if (!text) return text;
  let out = '';
  let i = 0;

  while (i < text.length) {
    let matched = false;
    for (const [src, dst] of PHRASE_OVERRIDE_ENTRIES) {
      if (text.startsWith(src, i)) {
        out += dst;
        i += src.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    const cp = text.codePointAt(i);
    if (cp === undefined) break;
    const ch = String.fromCodePoint(cp);
    out += CHAR_MAP.get(ch) ?? ch;
    i += ch.length;
  }

  return out;
}

const SIMPLIFIED_PHRASES = PHRASE_OVERRIDE_ENTRIES.filter(([simplified, traditional]) => simplified !== traditional);
const SIMPLIFIED_CHARS = new Map([...CHAR_MAP].map(([simplified, traditional]) => [traditional, simplified]));
for (const [traditional, simplified] of [
  ['遊', '游'], ['裡', '里'], ['裏', '里'], ['幹', '干'], ['乾', '干'],
  ['隻', '只'], ['麵', '面'], ['後', '后'], ['錶', '表'], ['發', '发'],
  ['髮', '发'], ['沖', '冲'], ['雲', '云'], ['麼', '么'],
]) {
  SIMPLIFIED_CHARS.set(traditional, simplified);
}

/** Convert recognized Traditional forms into the existing Simplified vocabulary. */
export function toSimplified(text: string): string {
  let out = '';
  for (let i = 0; i < text.length;) {
    const phrase = SIMPLIFIED_PHRASES.find(([, traditional]) => text.startsWith(traditional, i));
    if (phrase) {
      out += phrase[0];
      i += phrase[1].length;
      continue;
    }
    const ch = String.fromCodePoint(text.codePointAt(i)!);
    out += SIMPLIFIED_CHARS.get(ch) ?? ch;
    i += ch.length;
  }
  return out;
}

export function formatScript(text: string, mode: ScriptMode): string {
  return mode === 'traditional' ? toTraditional(text) : text;
}

/**
 * Converts a sequence of token texts at the full-sentence level so cross-token
 * phrase overrides (e.g. ["一", "只", "兔子"] or ["一只", "兔子"] -> "一隻兔子")
 * convert accurately, then slices the 1:1 result back to each token's span.
 */
export function convertTokensToScript<T extends { text: string }>(
  tokens: readonly T[],
  mode: ScriptMode
): string[] {
  if (mode !== 'traditional' || tokens.length === 0) {
    return tokens.map((t) => t.text);
  }
  const joined = tokens.map((t) => t.text).join('');
  const converted = toTraditional(joined);
  // All phrase overrides and char mappings preserve UTF-16 code unit length 1:1;
  // guard with code-point fallback if a length mismatch ever occurs.
  if (converted.length === joined.length) {
    const out: string[] = [];
    let cursor = 0;
    for (const tok of tokens) {
      out.push(converted.slice(cursor, cursor + tok.text.length));
      cursor += tok.text.length;
    }
    return out;
  }
  const cps = Array.from(converted);
  const out: string[] = [];
  let cursor = 0;
  for (const tok of tokens) {
    const len = Array.from(tok.text).length;
    out.push(cps.slice(cursor, cursor + len).join(''));
    cursor += len;
  }
  return out;
}
