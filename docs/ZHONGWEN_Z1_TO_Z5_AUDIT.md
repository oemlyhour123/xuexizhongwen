# Zhongwen Books 1–5 Curriculum Connection Audit (Phase A)

**Repository:** `zhongwen5-studio`
**Scope:** Phase A — audit and bridge data layer only. No UI pages were changed and nothing was committed or pushed.
**Deliverables covered here:** `src/data/zhongwenBridge.ts` (A2), `docs/ZHONGWEN_Z1_TO_Z5_AUDIT.md` (A1), plus A3 upgrades in `src/lib/prereqContext.ts`, `src/lib/pinyinTools.ts`, and one token-source correction in `src/data/lesson03.ts`.

---

## 1. Sources & Method

| Source | Role |
|---|---|
| `src/data/prereqsBooks1to4.ts` | 597 `PrereqChar` entries → **590 unique characters** (authoritative Z1–Z4 prerequisite set). |
| `src/data/lesson01.ts` … `lesson12.ts` via `curriculum.ts` | Book 5 corpus: 12 lessons, 237 生字 entries (171 main + 66 reading-only), 195 vocab entries, 24 grammar points, 5,591 tokens. |
| `src/data/book5Reviews.ts` (`BOOK5_POLYPHONES`) | 24 Book 5 多音字 entries. |
| `z2_to_z5_extracted.txt` | Book 2–5 TOC titles, 阅读 titles, 句子 lists (Chinese/English only — Pinyin column is mojibake, ignored). |
| `05_REFERENCE LIBRARY` PDFs (`zw1.pdf`, `zw2.pdf`, `student-book-3.pdf`, `zw4.pdf`, `179403097-Zhongwen-Tomo-5.pdf`) | Ground truth for Z1–Z5 scope. |
| `src/data/lesson03.ts` | Source of the single mis-tagged `book1-4` token corrected in Phase A (`干净`). |

**Counting conventions**

- **Reading dependency / `getLessonBridgeStats`:** counts Hanzi in **3 learner-facing groups** — `mainText`, `dialogue`, `readingText` — over non-`punct` tokens, comparing every character against `PREREQ_CHAR_SET` (590 chars).
- **Mis-tag audit (token provenance):** counts `book1-4` tokens across **all 5 sentence groups** — `mainText`, `dialogue`, `readingText`, `adultDialogue`, `keySentences` — because those extra two groups also render with the provenance badge in Phase B.
- **Book 5 first lesson index:** earliest lesson (1→12) where a character appears in `lesson.hanzi` or `lesson.readingHanzi`; main 生字 wins ties against reading-only.

---

## 2. Books 1–4 Audited Inventory (Z1–Z4)

| Book | Prereq entries | Unique chars | Notes |
|---:|---:|---:|---|
| 1 (Z1) | 133 | 133 | Includes the six 识字 primers (L1–L6) and L7–L12. |
| 2 (Z2) | 145 | 143 | `长` (L9 zhǎng / L11 cháng), `教` (L1 jiāo / L2 jiào) appear twice. |
| 3 (Z3) | 159 | 158 | `干` (L9 gān / L12 gàn) appears twice. |
| 4 (Z4) | 160 | 160 | — |
| **Total** | **597** | **590** | 7 multi-entry chars: `地` `长` `得` `动` `教` `觉` `干`. |

Multi-entry characters (both entries preserved in `getPrereqOrigin`):

| Char | Entries |
|---|---|
| 地 | B1·L5 `dì` (earth; ground) · B2·L8 `de` (adverbial marker) |
| 长 | B2·L11 `cháng` (long) · B2·L9 `zhǎng` (to grow) |
| 得 | B2·L7 `de` (complement marker) · B3·L10 `dé` (to obtain; get) |
| 动 | B2·L9 `dòng` · B3·L4 `dòng` (same reading, re-listed) |
| 教 | B2·L1 `jiāo` (to teach) · B2·L2 `jiào` (teaching; classroom) |
| 觉 | B2·L8 `jué` (to feel) · B3·L5 `jiào` (sleep — 睡觉) |
| 干 | B3·L9 `gān` (dry; clean) · B3·L12 `gàn` (to do; work) |

### 2.1 Complete 48-lesson catalog (`BOOK1_TO_4_LESSONS`)

Book 1 识字（一）–（六） have no separate 阅读/句子 lines in the source; Book 1 L7–L12 are given with their 阅读 title and a representative 句子. For Books 2–4, `unit = ceil(lesson / 3)` per the TOC (Units 1–4 × 3 lessons each).

| Book | Lesson | Unit | 课文 Title | 阅读 Reading | 句子 Key Sentence |
|---:|:---:|:---:|---|---|---|
| 1 | 1 | 1 | 识字（一） (Character Recognition 1 (Numbers)) | — | — |
| 1 | 2 | 1 | 识字（二） (Character Recognition 2 (Body & Size)) | — | — |
| 1 | 3 | 1 | 识字（三） (Character Recognition 3 (Nature)) | — | — |
| 1 | 4 | 2 | 识字（四） (Character Recognition 4 (Position & Motion)) | — | — |
| 1 | 5 | 2 | 识字（五） (Character Recognition 5 (Weather & Seasons)) | — | — |
| 1 | 6 | 2 | 识字（六） (Character Recognition 6 (Colors & Animals)) | — | — |
| 1 | 7 | 3 | 小学生 (Primary School Student) | 中文学校是我家 | 我是小学生。 — I am a primary school student. |
| 1 | 8 | 3 | 我去学校 (I Go to School) | 去学校 | 我去学校。 — I go to school. |
| 1 | 9 | 3 | 我的家 (My Family) | 放学歌 | 这是我的家。 — This is my home. |
| 1 | 10 | 4 | 花园 (The Garden) | 公园里 | 我家有个小花园。 — My home has a small garden. |
| 1 | 11 | 4 | 认方向 (Learning Directions) | 大象的朋友 | 前面是东，后面是西。 — East is in front, west is behind. |
| 1 | 12 | 4 | 新年到 (New Year Is Here) | 过新年 | 新年真热闹。 — New Year is so lively. |
| 2 | 1 | 1 | 在中文学校 (At a Chinese School) | 中文学校真是好 (What a Great Chinese School) | 我在中文学校学习。 — I study at a Chinese school. |
| 2 | 2 | 1 | 教室里 (In the Classroom) | 我长大了 (I Have Grown Up) | 这是你的书吗？ — Is this your book? |
| 2 | 3 | 1 | 放学了 (Class Is Over) | 云云画画儿 (Yunyun Is Drawing Pictures) | 他是谁？ — Who is he? |
| 2 | 4 | 2 | 讲礼貌 (Practise Good Manners) | 拍手歌 (Clapping Hands) | 小朋友讲礼貌。 — Children practise good manners. |
| 2 | 5 | 2 | 买东西 (Go Shopping) | 加横歌 (Magic Chinese Characters) | 妈妈买了面包。 — Mom bought bread. |
| 2 | 6 | 2 | 我会做的事 (Things I Can Do) | 绕口令 (Tongue Twister) | 我会收拾小房间。 — I can tidy up my small room. |
| 2 | 7 | 3 | 人有两件宝 (Two Precious Organs of Man) | 猜一猜 (Make a Guess) | 用手不用脑，工作做不好。 — If you use your hands but not your brain, the work won't be done well. |
| 2 | 8 | 3 | 月亮会不会跟人走 (Does the Moon Follow Us) | 弯弯的月亮 (A Crescent Moon) | 月亮会不会跟人走？ — Does the moon follow people? |
| 2 | 9 | 3 | 为什么 (Why) | 小好奇 (Curious Kid) | 为什么河水会流动？ — Why does the river water flow? |
| 2 | 10 | 4 | 春雨 (Spring Rain) | 种子 (Seeds) | 我要种瓜。 — I want to plant melons. |
| 2 | 11 | 4 | 江河 (Rivers) | 泉水和大海 (Spring Water and Sea) | 长江从西流到东。 — The Yangtze River flows from west to east. |
| 2 | 12 | 4 | 放假了 (School Is Over) | 我们绝不开门 (We Will Never Open the Door) | 我想去中国旅游。 — I want to travel to China. |
| 3 | 1 | 1 | 红绿灯 (Traffic Lights) | 交通歌 (A Song of Traffic) | 看见绿灯往前走。 — When you see the green light, walk forward. |
| 3 | 2 | 1 | 去书店 (Going to the Bookstore) | “一”和“万” (One and Ten Thousand) | 我高高兴兴地走出了书店。 — Happily, I walked out of the bookstore. |
| 3 | 3 | 1 | 在医院里 (In the Hospital) | 虚惊一场 (A False Alarm) | 我去医院看病。 — I go to the hospital to see a doctor. |
| 3 | 4 | 2 | 猜一猜 (Make a Guess) | 猜谜语 (Make a Guess) | 一边说话一边听。 — Talk on one side and listen on the other. |
| 3 | 5 | 2 | 我是谁 (Who Am I) | 猜猜我是谁 (Guess Who I Am) | 你们知道我是谁吗？ — Do you know who I am? |
| 3 | 6 | 2 | 雪 (Snow) | 白云娃娃 (Baby White Cloud) | 大家尝一尝就知道了。 — Everyone will know once they taste it. |
| 3 | 7 | 3 | 古诗二首 (Two Ancient Poems) | 古诗二首今译 (Contemporary Translation of the Two Ancient Poems) | 床前明月光，疑是地上霜。 — Moonlight shines before my bed; I suspect it is frost on the ground. |
| 3 | 8 | 3 | 壶盖为什么会动 (Why Does the Kettle Lid Move) | 鲁班与锯子 (Lu Ban and the Saw) | 水蒸气能让壶盖动起来。 — Steam can make the kettle lid move. |
| 3 | 9 | 3 | 蔡伦造纸 (Cai Lun Invented the Paper) | 古代的纸 (Ancient Paper) | 纸是蔡伦发明的。 — Paper was invented by Cai Lun. |
| 3 | 10 | 4 | 龟兔赛跑 (A Race between the Hare and the Tortoise) | 龟兔第二次赛跑 (The Second Round Race between the Hare and the Tortoise) | 兔子飞快地跑了出去。 — The hare ran out very fast. |
| 3 | 11 | 4 | 小猫钓鱼 (The Kitten Goes Fishing) | 小白猫和小黑猫 (White Kitten and Black Kitten) | 我怎么钓不到鱼呢？ — Why can't I catch any fish? |
| 3 | 12 | 4 | 狼来了 (Wolves Are Coming Soon) | 诚实的孩子 (An Honest Child) | 人们又被他欺骗了。 — People were deceived by him again. |
| 4 | 1 | 1 | 给爷爷的信 (A Letter to Grandfather) | 给亮亮的回信 (A Letter in Reply to Liangliang) | 我的中文水平是不是有了很大提高？ — Hasn't my Chinese improved a lot? |
| 4 | 2 | 1 | 颐和园 (The Summer Palace) | 天坛 (The Garden of Heaven) | 这儿的景色可真美啊！ — The scenery here is really beautiful! |
| 4 | 3 | 1 | 凡尔赛宫 (The Versailles Palace) | 故宫 (The Forbidden City) | 凡尔赛宫有七百多间大厅和房间。 — The Palace of Versailles has more than 700 halls and rooms. |
| 4 | 4 | 2 | 晒太阳 (Enjoy the Sunshine) | 太阳和彩虹 (The Sun and the Rainbow) | 太阳不晒草不绿。 — Grass is not green without sunshine. |
| 4 | 5 | 2 | 小马过河 (The Little Horse Crosses the River) | 折筷子 (Breaking Chopsticks) | 河水既不像老牛说的那样浅，也不像松鼠说的那样深。 — The river water is neither as shallow as the old ox said nor as deep as the squirrel said. |
| 4 | 6 | 2 | 猴子捞月亮 (Monkeys Try to Scoop up the Moon) | 猴子掰玉米 (A Monkey Harvests Corns) | 月亮不是还在天上吗？ — Isn't the moon still in the sky? |
| 4 | 7 | 3 | 古诗二首 (Two Ancient Poems) | 古诗二首 (Two Ancient Poems) | 春眠不觉晓，处处闻啼鸟。 — Sleeping in spring, I don't notice dawn; everywhere I hear birds singing. |
| 4 | 8 | 3 | 司马光 (Sima Guang) | 华盛顿的故事 (The Story of President Washington) | 他们在花园里玩儿，有的做游戏，有的爬树。 — They were playing in the garden: some were playing games, some were climbing trees. |
| 4 | 9 | 3 | 数星星的孩子 (The Boy Who Counted Stars) | 聪明的爱迪生 (Clever Edison) | 爷爷过来了。 — Grandpa came over. |
| 4 | 10 | 4 | 问答 (Ask and Answer) | 特别的朋友 (A Special Friend) | 什么弯弯挂天边？ — What hangs curved in the sky? |
| 4 | 11 | 4 | 大自然的语言 (The Language of Nature) | 要下雨了 (It Will Soon Rain) | 他们正在忙着搬家呢。 — They are busy moving house. |
| 4 | 12 | 4 | 月亮上有什么 (What's There on the Moon) | 人造卫星 (Satellites) | 一九六九年七月二十日，他们登上了月球。 — On July 20, 1969, they landed on the moon. |

---

## 3. Official Z1–Z4 音序生词表 Glossary & Compound Coverage

### 3.1 `BOOK1_TO_4_GLOSSARY` — 243 official multi-character compounds

| Book | Entries | Notes |
|---:|---:|---|
| 1 | 29 | Family, school, directions, New Year words. |
| 2 | 60 | Classroom, shopping, animals, seasons, feelings. |
| 3 | 70 | Hospital, story/fable, science, time adverbs, book/comic words. |
| 4 | 84 | Letter writing, landmarks, science, descriptive adverbs, idioms set-up. |
| **Total** | **243** | All Hanzi-only, 2–4 characters, each mapped to `{ word, book, lesson }`. |

All 243 entries are also mirrored into `getPrereqContext(char).compounds` through `addWord(entry.word)` as **priority 1**, before `EXTRA_BOOK1_TO_4_COMPOUNDS`, `FALLBACK_COMPOUNDS`, `BOOK5_POLYPHONES`, `ALL_VOCAB`/`ALL_HANZI`, and `ALL_LESSONS` text.

### 3.2 Zero-compound baseline and 590/590 closure

Before Phase A, **113 of the 590** prerequisite characters had no compound in any context source:

`戴黄季蓝帽入足吧帮宝房放瓜湖苗诉它她洗芽洋泳鼻步猜采层尝弟钓朵粉付狗龟喊壶护谎交静拉狼妹蜜爬骗飘破欺仍烧糖通童温盐疑争之竹搬冰伯察达岛登滴封缸宫观既尖皆劲康哭啦粒落迷眠妙泥暖盘碰苹浅桥晴取趣群伞晒勺提啼弯握戏细吓晓辛寻仰影砸照`

| Disposition | Chars | Detail |
|---|---:|---|
| Resolved by `BOOK1_TO_4_GLOSSARY` alone | 34 | 房放诉它洋泳鼻步弟朵护交静妹骗欺仍烧通童争伯察封观康苹取趣伞勺提戏细 |
| Not covered by the glossary | 79 | 戴黄季蓝帽入足吧帮宝瓜湖苗她洗芽猜采层尝钓粉付狗龟喊壶谎拉狼蜜爬飘破糖温盐疑之竹搬冰达岛登滴缸宫既尖皆劲哭啦粒落迷眠妙泥暖盘碰浅桥晴群晒啼弯握吓晓辛寻仰影砸照 |
| Curated in `EXTRA_BOOK1_TO_4_COMPOUNDS` | **87 keys** | Covers all 79 remaining chars **plus** 8 insurance entries (鼻弟朵护交烧通童) that overlap the glossary so provenance/context never depends on ordering. Each key holds 2–3 natural Hanzi-only compounds (e.g. 戴 → 戴帽子 / 穿戴 / 佩戴; 狼 → 大灰狼 / 狼狗 / 狼群; 疑 → 怀疑 / 疑问 / 无疑). |
| Remaining zero-compound characters | **0** | **590 / 590 = 100%** of `PREREQ_CHAR_SET` now return ≥1 compound from `getPrereqContext`. |

Of the 113 baseline zero-compound characters, **28** actively appear in the Book 5 learner text (`BOOK5_TEXT_CHAR_SET`): `黄入吧放它她层钓朵付喊壶拉狼疑滴既皆啦粒落眠盘浅啼晓辛照`. None of the 113 is a Book 5 生字; they are Z1–Z4 characters whose compounds simply weren't present in the earlier lesson data.

---

## 4. Book 5 Reading Dependencies & Lesson Curriculum Bridges

### 4.1 Per-lesson reading dependency (`getLessonBridgeStats`, 3 groups)

Counts are Hanzi occurrences in `mainText` + `dialogue` + `readingText` (punctuation excluded). `b14ByBook` splits the lesson's unique B1–4 characters by their **earliest** Z1–Z4 origin.

| Lesson | Title | B1–4 occurrences / total Hanzi | Share | Unique B1–4 chars | B1 / B2 / B3 / B4 origin split | Helper `b14SharePct` |
|---:|---|---:|---:|---:|---|---:|
| 1 | 买文具 | 505 / 564 | 89.5% | 146 | 55 / 59 / 20 / 12 | 90 |
| 2 | 上餐馆 | 415 / 475 | 87.4% | 142 | 58 / 49 / 21 / 14 | 87 |
| 3 | 加油站 | 447 / 546 | 81.9% | 145 | 52 / 47 / 26 / 20 | 82 |
| 4 | 狼和小羊 | 645 / 723 | 89.2% | 136 | 45 / 43 / 27 / 21 | 89 |
| 5 | 狐狸和葡萄 | 583 / 669 | 87.1% | 157 | 46 / 50 / 31 / 30 | 87 |
| 6 | 成语故事 | 592 / 660 | 89.7% | 176 | 50 / 59 / 42 / 25 | 90 |
| 7 | 古诗二首 | 214 / 288 | 74.3% | 135 | 56 / 34 / 24 / 21 | 74 |
| 8 | 唐人街 | 479 / 568 | 84.3% | 169 | 62 / 61 / 27 / 19 | 84 |
| 9 | “神舟”飞天 | 421 / 541 | 77.8% | 161 | 48 / 49 / 27 / 37 | 78 |
| 10 | 曹冲称象 | 413 / 516 | 80.0% | 141 | 52 / 38 / 27 / 24 | 80 |
| 11 | 普林斯顿的老人 | 391 / 459 | 85.2% | 160 | 56 / 51 / 30 / 23 | 85 |
| 12 | 李时珍 | 437 / 522 | 83.7% | 156 | 48 / 51 / 31 / 26 | 84 |
| **All** | **5,542 / 6,531 pooled** | | **84.9%** | — | — | — |

**Aggregate reading dependency:** pooled **84.9%** (5,542 / 6,531 Hanzi occurrences); average of the 12 lesson percentages **84.2%**; range **74.3% (L7 古诗二首) – 89.7% (L6 成语故事)**.

**Recurring character set:** **473 of 590** prerequisite characters (**80.2%**) appear in Book 5's learner text (`BOOK5_TEXT_CHAR_SET`; reading-only/extra groups bring the count to 485). The 117 non-recurring characters are the pool for pre-teaching / review in Phase B.

**Discrepancy note:** the original brief quoted an "84.6% average" and "90/170". Recomputing from the actual `curriculum.ts` data (3 learner-facing groups, all non-punct Hanzi) gives **84.2% average-of-lessons / 84.9% pooled**; alternative groupings (e.g. excluding proper nouns, or pooling different sentence groups) produce 82.4%–85.4%, and none reproduces 84.6% exactly. This audit reports the computed figures and the exact formula in `getLessonBridgeStats`, rather than forcing the brief's figure. `90/170` is confirmed exactly: 90 of the 170 unique main Book 5 生字 (52.9% ≈ 53%) have at least one Books 1–4 component origin, across 116 component links.

### 4.2 Book 5 predecessor arcs (`LESSON_CURRICULUM_BRIDGES`, 12 lessons × 3 arcs)

Every Book 5 lesson has three predecessor arcs pointing back to concrete Z1–Z4 lessons and their recurring vocabulary/patterns.

| Book 5 Lesson | Title | Predecessor arcs (Book·Lesson → connection) |
|---|---|---|
| lesson-1 (L1) | 买文具 (Buy Stationery) | B2·L5 买东西 — Shopping dialogue, money and measure words (买东西: 买, 东西, 面包, 水果, 玩具) seed the stationery-store exchange.<br>B3·L2 去书店 — Bookstore browsing and paying (去书店: 书店, 课本, 付钱, 买) transfer to buying notebooks and pens at the 文具店.<br>B2·L2 教室里 — Classroom supplies and possession questions (教室里: 教室, 本子, 笔, 书) return in the stationery shopping list. |
| lesson-2 (L2) | 上餐馆 (Go to the Restaurant) | B2·L5 买东西 — Food and shopping vocabulary (买东西: 买, 面包, 水果, 牛奶, 鸡蛋) expands into ordering dishes at a restaurant.<br>B3·L6 雪 — Taste words 甜, 咸, 尝 from 雪 return for describing and tasting dishes (尝一尝).<br>B2·L4 讲礼貌 — Polite requests and thanks (讲礼貌: 请, 谢谢, 对不起, 没关系) frame ordering and service talk at the table. |
| lesson-3 (L3) | 加油站 (Gas Station) | B3·L1 红绿灯 — Street, traffic and direction words (红绿灯: 交通, 街道, 停, 往, 灯) set the roadside gas-station scene.<br>B1·L8 我去学校 — Vehicle and school-commute words (我去学校: 车, 校车, 走, 去) extend to 汽车, 开车 and 加油站.<br>B4·L3 凡尔赛宫 — Numbers and quantity phrasing (凡尔赛宫有七百多间大厅和房间) support prices, litres and pump readings. |
| lesson-4 (L4) | 狼和小羊 (The Wolf and the Lamb) | B3·L12 狼来了 — Wolf-and-deception fable (狼来了: 狼, 喊, 谎, 骗, 被) is the direct narrative predecessor for 狼和小羊.<br>B1·L6 识字（六） — Animal and nature characters 羊, 草, 鱼, 鸟, 牛 from 识字（六） form the fable cast and setting.<br>B3·L11 小猫钓鱼 — Rhetorical 怎么…呢 pattern (我怎么钓不到鱼呢？) recurs in the lamb’s indignant questions. |
| lesson-5 (L5) | 狐狸和葡萄 (The Fox and the Grapes) | B4·L5 小马过河 — Aesop-style animal dialogue with 既不像…也不像… reasoning (小马过河) previews the fox’s self-justification.<br>B4·L6 猴子捞月亮 — Animal fable built on mistaken perception (猴子捞月亮) parallels the fox’s sour-grapes misjudgement.<br>B4·L10 问答 — 葡萄, 弯弯 and question-answer rhyming (问答) supply the key vocabulary and riddle-like phrasing. |
| lesson-6 (L6) | 成语故事 (Stories about Idioms) | B3·L10 龟兔赛跑 — Classic fable-to-idiom lesson (龟兔赛跑) models how a story yields a four-character idiom.<br>B3·L11 小猫钓鱼 — 三心二意 from 小猫钓鱼 is the direct target idiom behind one of Book 5’s idiom stories.<br>B3·L9 蔡伦造纸 — The 是…的 emphasis pattern and historical narrative (蔡伦造纸) carry over into explaining idiom origins. |
| lesson-7 (L7) | 古诗二首 (Two Ancient Poems) | B3·L7 古诗二首 — First two-poem classical lesson (床前明月光，疑是地上霜 / 登鹳雀楼) builds classical-poem reading routines.<br>B4·L7 古诗二首 — Second two-poem lesson (春眠不觉晓，处处闻啼鸟) extends classical metre, imagery and the 首/诗 measure words.<br>B1·L5 识字（五） — Weather and sky characters 雪, 风, 天, 云, 雨 supply recurring classical imagery. |
| lesson-8 (L8) | 唐人街 (The Chinatown) | B1·L12 新年到 — New Year celebration vocabulary (新年到 / 过新年: 新年, 热闹, 穿, 祝) carries into Chinatown’s Spring Festival scenes.<br>B4·L2 颐和园 — Chinese cultural-landmark description (颐和园: 美丽, 景色, 桥) frames Chinatown as a heritage landmark.<br>B2·L11 江河 — 中华, 江河 and 古老/故乡 vocabulary from 江河 anchor the Chinese-identity theme. |
| lesson-9 (L9) | “神舟”飞天 (Spacecraft Shenzhou) | B4·L12 月亮上有什么 — Moon landing and 人造卫星 reading (月亮上有什么) set up spaceflight and 飞船 vocabulary.<br>B2·L8 月亮会不会跟人走 — Curious sky-and-moon questions (月亮会不会跟人走) spark the space-exploration theme.<br>B4·L9 数星星的孩子 — Stars and astronomy vocabulary (数星星的孩子: 星星, 夜空, 著名) feed the Shenzhou mission text. |
| lesson-10 (L10) | 曹冲称象 (Cao Chong Weighed an Elephant) | B4·L8 司马光 — Clever-child problem-solving story (司马光) is the structural model for 曹冲称象.<br>B1·L11 认方向 — Elephant vocabulary and direction words (大象的朋友 / 认方向: 大象, 前面, 后面) return in weighing the elephant.<br>B3·L8 壶盖为什么会动 — Observation-driven science story (壶盖为什么会动: 水蒸气, 试验) parallels the displacement insight. |
| lesson-11 (L11) | 普林斯顿的老人 (The Old Man of Princeton) | B3·L8 壶盖为什么会动 — Scientist and invention theme (壶盖为什么会动: 科学家, 发明, 试验) previews Einstein at Princeton.<br>B4·L9 数星星的孩子 — The 聪明的爱迪生 reading pairs with the brilliant-scientist portrait in 普林斯顿的老人.<br>B2·L4 讲礼貌 — Politeness and respect vocabulary (讲礼貌: 请, 谢谢, 礼貌) shapes the young narrator’s tone toward the old man. |
| lesson-12 (L12) | 李时珍 (Li Shizhen) | B3·L3 在医院里 — Hospital and medicine vocabulary (在医院里: 医院, 医生, 病, 药) returns for Li Shizhen’s 医生/药物 story.<br>B3·L9 蔡伦造纸 — Ancient Chinese inventor biography (蔡伦造纸: 古代, 发明, 纸) mirrors the Li Shizhen biography genre.<br>B3·L12 狼来了 — The 被 passive (人们又被他欺骗了) expands to the resultative 被…成… in the book’s final lesson. |

`getLessonBridgeStats(lessonId, prereqMap)` enriches each predecessor with `lessonMeta` from `BOOK1_TO_4_LESSONS` and returns `clearedCount` / `flaggedCount` / `unassessedCount` / `flaggedChars` for the lesson's unique prerequisite characters using the caller-supplied `Map<char, 'unknown' | 'known' | 'needs-review'>`.

---

## 5. Grammar Prerequisite Bridges (`GRAMMAR_PREREQUISITE_BRIDGES`, 24 / 24)

All 24 grammar IDs in Book 5 (`lesson.grammar[].id`) resolve through `getGrammarBridge(id)` with a validated Books 1–4 model sentence and `lessonMeta`.

| Grammar ID | Book 5 Grammar Point | Z1–Z4 Bridge | Model 句子 | Bridge Note |
|---|---|---|---|---|
| `g-l1-yaoshi` | Conditional "If … then …" (要是…就…) (L1) | B3·L6 雪 | 大家尝一尝就知道了。 | Expands Book 3’s compact …就… conditional (V一V就知道了) into the explicit hypothetical frame 要是…就… (“if… then…”). |
| `g-l1-mw` | Specific Measure Words (支 / 本 / 双 / 件 / 把 / 家 / 行 / 张) (L1) | B4·L3 凡尔赛宫 | 凡尔赛宫有七百多间大厅和房间。 | Upgrades general 个/间 measure words (also Book 1 L10 我家有个小花园) to Book 5’s specialized measure words 支/本/双/件/把/张. |
| `g-l2-de` | Degree Complement with 得 (我们吃得很饱) (L2) | B2·L7 人有两件宝 | 用手不用脑，工作做不好。 | Shifts from the potential complement 做不好 to the descriptive degree complement V + 得 + 很/真 + Adj. |
| `g-l2-jile` | Placement of 极了 ("Extremely") & 才 ("Only") (L2) | B4·L2 颐和园 | 这儿的景色可真美啊！ | Upgrades the pre-adjective 可真…啊 exclamation to the post-adjective superlative Adj + 极了. |
| `g-l3-ba` | The 把 Disposal Structure + Result Complement (L3) | B3·L10 龟兔赛跑 | 兔子飞快地跑了出去。 | Adds 把 object-fronting before the V + 得 + result complement seen in Book 3’s action narrative. |
| `g-l3-xianranhou` | Sequential Actions (先…然后再…) (L3) | B2·L11 江河 | 长江从西流到东。 | Parallels Book 2’s spatial sequence 从…到… with the temporal sequence 先…然后再…. |
| `g-l4-ba` | The 把 Disposal Construction (把水弄脏了) (L4) | B3·L12 狼来了 | 人们又被他欺骗了。 | Active disposal counterpart: 把 moves the patient before the verb, paired against Book 3’s passive 被. |
| `g-l4-zenme` | Rhetorical Refutation (怎么会……呢) (L4) | B3·L11 小猫钓鱼 | 我怎么钓不到鱼呢？ | Elevates Book 3’s puzzled 怎么…呢？ into the emphatic rhetorical refutation 怎么会/怎么敢…呢？. |
| `g-l5-potential` | Potential Complements (吃不到 / 够得着 / 够不着) (L5) | B3·L11 小猫钓鱼 | 我怎么钓不到鱼呢？ | Generalizes 钓不到 (小猫钓鱼) into the productive affirmative/negative potential complements V + 得/不 + 到/着. |
| `g-l5-conglai` | "Never Before" & "Never Usually" (从来没……过) (L5) | B4·L5 小马过河 | 河水既不像老牛说的那样浅，也不像松鼠说的那样深。 | Builds absolute negation 从来没…过 on Book 4’s emphatic negation frame 既不…也不…. |
| `g-l6-shide` | 是……的 Focus Construction (是从这儿掉下去的) (L6) | B3·L9 蔡伦造纸 | 纸是蔡伦发明的。 | Expands Book 3’s agent-focus 是…的 to emphasize place/origin (是从这儿掉下去的). |
| `g-l6-tiantian` | Universal Quantifiers & Reduplication (天天 / 人人) (L6) | B4·L7 古诗二首 | 春眠不觉晓，处处闻啼鸟。 | Builds on the reduplicated universal quantifier 处处 (处处闻啼鸟) with 天天 / 人人 + 都. |
| `g-l7-lin` | Action on the Brink of Happening (临行 / 临走) (L7) | B3·L1 红绿灯 | 看见绿灯往前走。 | Shifts from 看见 + action (看见绿灯往前走) to the literary pre-verbal 临 + action (临行 / 临走). |
| `g-l7-measure-shoushi` | Measure Word 首 (shǒu) for Poems & Songs (L7) | B3·L7 古诗二首 | 床前明月光，疑是地上霜。 | Lesson 7 (古诗二首) introduced 首 and 诗; Book 5 reinforces the measure word in 一首诗/歌. |
| `g-l8-yuelaiyue` | "More and More …" (越来越 + Adj) (L8) | B4·L1 给爷爷的信 | 我的中文水平是不是有了很大提高？ | Upgrades static progress statements (有了很大提高) into the continuous-change pattern 越来越 + Adj. |
| `g-l8-weile` | "In Order To / For the Sake Of" (为了……) (L8) | B2·L9 为什么 | 为什么河水会流动？ | Turns Book 2’s question word 为什么 into the goal-oriented preposition 为了 + [Goal]. |
| `g-l9-duration` | Action Location & Duration Complement (在太空遨游了二十多个小时) (L9) | B2·L1 在中文学校 | 我在中文学校学习。 | Expands 在 + Place + V (我在中文学校学习) by appending the duration complement V + 了 + Duration. |
| `g-l9-zhongyu` | "Finally / At Last" (终于) & Big-to-Small Dates (L9) | B4·L12 月亮上有什么 | 一九六九年七月二十日，他们登上了月球。 | Mirrors Book 4’s big-to-small date format Y年M月D日 (一九六九年七月二十日) with the milestone adverb 终于. |
| `g-l10-duozhong` | Asking Extent with 多 (这么大的象有多重？) (L10) | B4·L3 凡尔赛宫 | 凡尔赛宫有七百多间大厅和房间。 | Upgrades 多少 / 多 + MW (七百多间) into extent questions 有多 + Adj?. |
| `g-l10-yundirection` | Origin + Means Before Verb (从南方用船运来一头大象) (L10) | B2·L11 江河 | 长江从西流到东。 | Adds means (用船) and the directional complement (运来) onto Book 2’s 从 [Source] frame. |
| `g-l11-yijiu` | Immediate Sequence: 一……就…… (L11) | B3·L6 雪 | 大家尝一尝就知道了。 | Upgrades V一V就 (尝一尝就知道了) into the immediate two-event sequence 一 + Event A + 就 + Event B. |
| `g-l11-pivotal` | Pivotal Sentences (她请我吃干果) (L11) | B3·L8 壶盖为什么会动 | 水蒸气能让壶盖动起来。 | Expands Book 3’s causative 让 pivotal frame (水蒸气能让壶盖动起来) to 请 / 让 / 叫 + Person + V. |
| `g-l12-yinwei` | Never Mix 因为……但是…… (Cause vs. Contrast) (L12) | B2·L9 为什么 | 为什么河水会流动？ | Answers Book 2’s 为什么 question with formal paired conjunctions 因为…所以… contrasted with 但是. |
| `g-l12-passive` | Passive Result Construction (被译成了多国文字) (L12) | B3·L12 狼来了 | 人们又被他欺骗了。 | Upgrades Book 3’s simple 被 + Agent + V + 了 (人们又被他欺骗了) to the resultative 被 + V + 成 + Result. |

Coverage: **24 / 24 grammar IDs**, **24 bridge keys**, every `lessonMeta` resolves to the same `book`/`lesson` recorded in the bridge.

---

## 6. Token Provenance & Mis-tagged `book1-4` Audit

`BOOK5_FIRST_LESSON_BY_CHAR` indexes the earliest Book 5 lesson for every character appearing in `lesson.hanzi` or `lesson.readingHanzi`. `getTokenProvenance(token, currentLessonNumber?)` classifies any token into:

| Kind | Condition | Badge (example) |
|---|---|---|
| `punct` | `source === 'punct'` | (empty) |
| `proper` | `source === 'proper'` | `Proper Noun` |
| `book5-current` | `source` is `book5-new` / `book5-reading` | `Book 5 Lesson 生字` / `Book 5 Reading 生字` |
| `book1-4` | all Hanzi are in `PREREQ_CHAR_SET` | `Book 3 · L6 《雪》` or `Books 1–4` |
| `book5-upcoming` | missing chars are Book 5 生字 first taught at/after `currentLessonNumber` | `Ahead in Book 5 · L9` / `Book 5 · L2 生字` |
| `book5-earlier` | missing chars are Book 5 生字 already passed | `Book 5 · L4 《狼和小羊》` |
| `extension` | any missing char is not in Books 1–4 or Book 5 生字表 | `Extension · Beyond B1–4` |

It also returns per-character earliest B1–4 origins (`charOrigins`), matching official glossary words (`glossaryWords`, up to 3), optional Book 5 origin, and `untaughtChars`.

### 6.1 Mis-tag audit (5 sentence groups: `mainText`, `dialogue`, `readingText`, `adultDialogue`, `keySentences`)

Of 4,354 non-punctuation/non-proper tokens, **3,576 (82.1%)** are tagged `book1-4`; all of them contain Hanzi. Tagging was checked character-by-character against `PREREQ_CHAR_SET`:

| Metric | Before `干净` fix | After `干净` fix (committed state) |
|---|---:|---:|
| Tokens tagged `book1-4` containing ≥1 char outside Books 1–4 | 168 | **167** |
| Unique missing chars | 111 | **110** |
| …of which are Book 5 生字 (`BOOK5_FIRST_LESSON_BY_CHAR`) | 48 | **47** |
| …of which are extension chars (not in B1–4, not a B5 生字) | 63 | **63** |

Missing Book 5 生字 (47, with their Book 5 first lesson): `错→L5 顺→L9 客→L9 但→L12 路→L3 改→L12 急→L6 极→L2 题→L11 相→L11 功→L8 民→L7 难→L1 始→L5 终→L5 市→L1 行→L1 川→L3 野→L3 所→L1 商→L1 各→L1 象→L10 加→L3 菜→L2 顿→L2 品→L1 荣→L8 害→L4 许→L1 表→L3 味→L2 吞→L5 反→L4 线→L7 站→L3 赶→L6 父→L12 因→L1 并→L5 每→L1 切→L10 其→L5 旁→L2 哈→L5 忘→L11 算→L4`

Missing extension chars (63): `价 格 先 哦 吹 差 共 命 司 查 楚 录 推 呀 住 倒 项 肯 却 淘 互 比 户 径 踪 孤 舟 背 由 似 苍 茫 厚 套 联 饺 初 迎 团 压 周 末 遨 另 豪 宙 厉 姑 娘 兽 赠 送 整 班 批 据 女 陪 剧 捡 曲 特 虽`

Per-lesson distribution after the fix:

| Lesson | `book1-4` tokens / all text tokens | Mis-tagged tokens | Unique missing chars | Examples (missing chars in brackets) |
|---:|---:|---:|---:|---|
| L1 买文具 | 390 / 454 | 3 | 4 | 价格[价格] 不错[错] 顺便[顺] |
| L2 上餐馆 | 312 / 377 | 2 | 2 | 做客[客] 先[先] |
| L3 加油站 | 293 / 360 | 10 | 6 | 先生[先] 哦[哦] 但是[但] 差不多[差] 公共汽车[共] |
| L4 狼和小羊 | 501 / 592 | 16 | 10 | 救命[命] 路边[路] 着急[急] 公司[司] 查清楚[查楚] 记录[录] 推[推] |
| L5 狐狸和葡萄 | 377 / 454 | 11 | 10 | 极了[极] 没问题[题] 呀[呀] 相信[相] 接住[住] 项目[项] 肯定[肯] |
| L6 成语故事 | 388 / 454 | 14 | 13 | 农民[民] 难道[难] 不客气[客] 却[却] 互相[互] 开始[始] 终于[终] |
| L7 古诗二首 | 115 / 159 | 17 | 17 | 万径[径] 人踪[踪] 孤舟[孤舟] 举行[行] 苍苍[苍] 茫茫[茫] 厚外套[厚套] |
| L8 唐人街 | 283 / 351 | 23 | 19 | 所以[所] 对联[联] 饺子[饺] 景象[象] 迎新春[迎] 团圆[团] 压岁钱[压] 这周末[周末] 中国菜[菜] |
| L9 “神舟”飞天 | 243 / 296 | 27 | 27 | 顿时[顿] 物品[品] 飞行[行] 终于[终] 光荣[荣] 许多[许] 香味[味] 吞[吞] 反映[反] 上线[线] |
| L10 曹冲称象 | 233 / 309 | 10 | 8 | 站出来[站] 赶到[赶] 父亲[父] 因为[因] 并[并] |
| L11 普林斯顿的老人 | 227 / 276 | 18 | 9 | 每天[每] 问题[题] 客人[客] 一切[切] 商量[商] 饭菜[菜] 其实[其] |
| L12 李时珍 | 214 / 272 | 16 | 15 | 许多[许] 开始[始] 站在[站] 旁边[旁] 哈哈大笑[哈] 忘不了[忘] 才算[算] |
| **Total** | **3,576 / 4,354** | **167** | **110** | — |

### 6.2 The `干净` correction (`src/data/lesson03.ts` L371)

`干净` (`gānjìng`, lexeme `w-ganjing`) in Lesson 3 was tagged `source: 'book1-4'` even though the second character `净` is a **Book 5 L3 main 生字** (`jìng`) not present in Z1–Z4 (only `干` is, at B3·L9 gān). It was corrected to `'book5-new'` (lexemeId preserved). Effects:

- Mis-tag count drops by 1 token and 1 unique character (`净`): 168→167 tokens, 111→110 unique missing chars, 48→47 Book 5 生字.
- `shouldShowPinyin('textbook', 干净)` now returns `true` through the normal `book5-new` path instead of relying on the new provenance fallback.

No other token was modified.

---

## 7. Hanzi Component Origins & Polyphone Evolution

### 7.1 `getHanziComponentOrigins(hanziItem)`

For each component whose `part` is exactly one Hanzi present in `PREREQ_CHAR_SET`, the component is annotated with `origin`: the **earliest** Books 1–4 entry `{ char, book, lesson, lessonTitle, pinyin, gloss }` (lowest book, then lowest lesson). Non-Hanzi parts (e.g. `饣`, `艹`, `氵`) and non-prerequisite parts are returned unchanged.

| Metric | Value |
|---|---:|
| Book 5 main 生字 entries / unique chars | 171 / **170** (`行` duplicated across lessons) |
| Unique main 生字 with ≥1 Books 1–4 component origin | **90 / 170 = 52.9%** (~53%) |
| Component links annotated | **116** |
| Reading-only 生字 entries (`readingHanzi`) | 66 |
| Total all-生字 entries (`ALL_HANZI`) | 237 |

Examples (component → earliest origin):

| Book 5 生字 | Components annotated |
|---|---|
| 鲜 `xiān` | 鱼 (B1·L6 识字（六）) + 羊 (B1·L6 识字（六）) |
| 炒 `chǎo` | 火 (B1·L3 识字（三）) + 少 (B1·L2 识字（二）) |
| 饱 `bǎo` | 饣 + 包 (B2·L5 买东西) |
| 菜 `cài` | 艹 + 采 (B3·L4 猜一猜) |
| 辆 `liàng` | 车 (B1·L8 我去学校) + 两 (B2·L7 人有两件宝) |
| 您 `nín` | 你 (B1·L8 我去学校) + 心 (B2·L3 放学了) |
| 阔 `kuò` | 门 (B1·L10 花园) + 活 (B2·L12 放假了) |
| 漂 `piào` | 氵 + 票 (B4·L1 给爷爷的信) |
| 净 `jìng` | 冫 + 争 (B3·L6 雪) |

### 7.2 `getPolyphoneEvolution(char)`

Compares each Book 5 多音字 in `BOOK5_POLYPHONES` against all its Books 1–4 `PrereqChar` entries. Returns `null` when the character has no Books 1–4 root or is not a Book 5 多音字 (e.g. `getPolyphoneEvolution('行') === null`). Result fields: `priorEntries`, `book5Readings`, `newInBook5Readings`, optional `book5LessonRef` (earliest Book 5 生字 lesson), and `summary`.

**24 Book 5 多音字 → 14 rooted in Z1–Z4, 10 unrooted.**

| # | Char | Books 1–4 prior reading(s) | Book 5 readings | New / contrast in Book 5 | First Book 5 生字 lesson |
|---:|---|---|---|---|---|
| 1 | 得 | B2·L7 `de` · B3·L10 `dé` | dé / děi / de | **adds `děi`** | L4 狼和小羊 |
| 2 | 着 | B2·L11 `zhe` | zhe / zháo | **adds `zháo`** | L5 狐狸和葡萄 |
| 3 | 好 | B1·L8 `hǎo` | hǎo / hào | **adds `hào`** | — |
| 4 | 空 | B4·L9 `kōng` | kōng / kòng | **adds `kòng`** | L2 上餐馆 |
| 5 | 数 | B4·L9 `shǔ` | shù / shǔ | **adds `shù`** | L3 加油站 |
| 6 | 为 | B2·L8 `wèi` | wéi / wèi | **adds `wéi`** | L11 普林斯顿的老人 |
| 7 | 正 | B4·L5 `zhèng` | zhèng / zhēng | adds `zhēng` | — |
| 8 | 中 | B1·L4 `zhōng` | zhōng / zhòng | adds `zhòng` | — |
| 9 | 干 | B3·L9 `gān` · B3·L12 `gàn` | gān / gàn | contrasts both (already rooted) | — |
| 10 | 长 | B2·L9 `zhǎng` · B2·L11 `cháng` | cháng / zhǎng | contrasts both (already rooted) | — |
| 11 | 见 | B1·L8 `jiàn` | jiàn / xiàn | adds `xiàn` | — |
| 12 | 假 | B2·L12 `jià` | jià / jiǎ | adds `jiǎ` | — |
| 13 | 都 | B2·L8 `dōu` | dōu / dū | adds `dū` | — |
| 14 | 还 | B2·L6 `hái` | hái / huán | adds `huán` | — |

**Not rooted in Z1–Z4 (10):** `行 重 称 切 相 待 背 载 散 曲` — these will be introduced fresh in Book 5 and are surfaced by `getPrereqOrigin(char).entries.length === 0`.

Rooted order (as returned by iterating `BOOK5_POLYPHONES`): `得 着 好 空 数 为 正 中 干 长 见 假 都 还`.

---

## 8. Adaptive Textbook Pinyin Visibility (`src/lib/pinyinTools.ts`)

`AdaptiveVisibilityState` keeps its three required fields and gains three optional fields:

```ts
export interface AdaptiveVisibilityState {
  prereqKnownChars: Set<string>;
  prereqNeedsReviewChars: Set<string>;
  masteredLexemeIds: Set<string>;
  knownB14Charset?: Set<string>;
  book5FirstLessonByChar?: Map<string, number>;
  currentLessonNumber?: number;
}
```

`shouldShowPinyin('textbook', token, state)` after the existing mastered-token (`token.lexemeId`), `book5-new` / `book5-reading` / `proper`, empty-Hanzi, and `prereqNeedsReviewChars` checks:

1. Applies only when `token.source === 'book1-4'` **and** `state.knownB14Charset` is provided (existing callers/tests that omit the new fields keep their previous behaviour).
2. For each Hanzi character `ch` in the token:
   - If `knownB14Charset.has(ch)` → skip (it is a genuine Z1–Z4 character).
   - Otherwise look up `state.book5FirstLessonByChar?.get(ch)`:
     - `undefined` → **return `true`** (extension character outside Books 1–5 生字表, e.g. `先生`).
     - If `state.currentLessonNumber !== undefined && b5Lesson >= state.currentLessonNumber && !state.masteredLexemeIds.has('c-' + ch)` → **return `true`** (same/upcoming Book 5 生字 not yet mastered, e.g. `客` at L2, `但` at L2).
     - Otherwise continue to the next character (earlier-lesson Book 5 生字 or already-mastered `c-<char>`).
3. If no character triggers, **return `false`**.

`buildTextbookVisibilityState(prereqKnownChars, prereqNeedsReviewChars, masteredLexemeIds, currentLessonNumber?)` in `zhongwenBridge.ts` builds the state with `knownB14Charset: PREREQ_CHAR_SET` and `book5FirstLessonByChar` derived from `BOOK5_FIRST_LESSON_BY_CHAR`.

`pinyinTools.ts` still has **zero runtime imports** (type-only imports only).

---

## 9. Conflicts & Discrepancies Found in `z2_to_z5_extracted.txt`

1. **Pinyin column is mojibake** throughout the extract (e.g. `w侬`, `h菏`). It was not used for any Pinyin; all readings come from `prereqsBooks1to4.ts`, lesson data, and `book5Reviews.ts`.
2. **Book 3 L7 and Book 4 L7 句子 lines are missing from the extract.** Their key sentences (`床前明月光，疑是地上霜。` and `春眠不觉晓，处处闻啼鸟。`) were verified from the lesson/poem content and the brief, not from the extract.
3. **Book 1 L1–L6** have no separate 阅读或句子 entries in the extract (识字 primers); `readingTitle` / `keySentence` are left `undefined` for these six, and `readingTitleEn` is left `undefined` for Book 1 L7–L12 where the extract gives only Chinese reading titles.
4. **Book 2–4 units** are not printed per lesson in the extract; assigned as `ceil(lesson / 3)` (Units 1–4 × 3 lessons) from the TOC layout. No title conflicts were found between the extract TOC and the brief's lesson list.
5. **Reading-dependency average:** the brief's "84.6% average" could not be reproduced from the corpus under any natural grouping (computed 84.2% average-of-lessons, 84.9% pooled over the 3 learner-facing groups; alternative group/proper-noun treatments give 82.4%–85.4%). See §4.1.
6. **Mis-tag counts after the `干净` fix:** the brief's baseline (168 tokens / 111 chars / 48 Book 5 生字 / 63 extension) matches the pre-fix data; with the corrected `干净` source the committed state is 167 / 110 / 47 / 63 (§6.1).
7. **Glossary vs. zero-compound baseline:** 34 of the 113 baseline zero-compound chars are covered by the 243-entry glossary (not 26); the remaining 79 plus 8 redundant glossary-covered chars make up the 87-key `EXTRA_BOOK1_TO_4_COMPOUNDS`.

---

## 10. Phase A Verification Summary

### 10.1 Changed / added files

| File | Change |
|---|---|
| `src/data/zhongwenBridge.ts` | **NEW** — pure, typed curriculum bridge module. Runtime imports only `./prereqsBooks1to4.ts`, `./curriculum.ts`, `./book5Reviews.ts`; type-only imports from `../types/curriculum.ts` and `../lib/pinyinTools.ts` (`AdaptiveVisibilityState`); no `db.ts`, no cycles. Exports: `BOOK1_TO_4_LESSONS`, `BOOK1_TO_4_GLOSSARY`, `EXTRA_BOOK1_TO_4_COMPOUNDS`, `LESSON_CURRICULUM_BRIDGES`, `GRAMMAR_PREREQUISITE_BRIDGES`, `PREREQ_CHAR_SET`, `BOOK5_FIRST_LESSON_BY_CHAR`, `getBook1To4Lesson`, `getPrereqOrigin`, `getHanziComponentOrigins`, `getPolyphoneEvolution`, `getGrammarBridge`, `getTokenProvenance`, `getLessonBridgeStats`, `buildTextbookVisibilityState`, plus exported types. |
| `src/lib/prereqContext.ts` | Imports `BOOK1_TO_4_GLOSSARY` and `EXTRA_BOOK1_TO_4_COMPOUNDS`; indexing priority is now (1) glossary via `addWord`, (2) extra compounds, (3) `FALLBACK_COMPOUNDS`, (4) `BOOK5_POLYPHONES` with polyphone promotion reordering intact, (5) `ALL_VOCAB` / `ALL_HANZI`, (6) `ALL_LESSONS` text tokens. |
| `src/lib/pinyinTools.ts` | Extends `AdaptiveVisibilityState` with the three optional fields; adds provenance-aware `book1-4` branch in `shouldShowPinyin('textbook', …)`; still zero runtime imports. |
| `src/data/lesson03.ts` | L371 `干净` token `source` `'book1-4'` → `'book5-new'` (lexeme `w-ganjing` unchanged). |
| `docs/ZHONGWEN_Z1_TO_Z5_AUDIT.md` | **NEW** — this audit (Deliverable A1). |

No git commit or push was made; `git status --short` shows only the four source files above (three modified, `zhongwenBridge.ts` untracked) plus this doc.

### 10.2 Gate results

- **`npm test`** — `tests 44`, `pass 44`, `fail 0` (including "4C: prereq context returns compounds and contrasting polyphone readings" and the textbook Pinyin visibility tests).
- **`npm run verify`** — `CORPUS VERIFICATION PASSED` (597 prereq entries; 12 Book 5 lessons; 237 生字 entries; 195 vocab entries; 5,591 tokens / 4,474 Hanzi tokens verified; 5 reviews; 30 比一比 pairs; 24 多音字; 13/13 critical polyphone locks; local hanzi-data verified).
- **`npm run build`** — `tsc -b` exits 0 (no TS errors) and Vite production build succeeds (2,378 modules transformed, `built in 3.11s`, PWA service worker generated). `prepare:hanzi` copies 1,658 stroke files; 9 rare component glyphs (`𠂒 𠂉 㕣 朩 𠃓 ⻊ 龷 爲 𠬤`) are absent from `hanzi-writer-data` (pre-existing, non-blocking).
- **Node ESM gate (`--experimental-strip-types`)** — all checks pass:
  - `BOOK1_TO_4_LESSONS.length === 48`
  - `BOOK1_TO_4_GLOSSARY.length === 243` (29 / 60 / 70 / 84 per book), all Hanzi-only 2–4 chars
  - `EXTRA_BOOK1_TO_4_COMPOUNDS` 87 keys, all Hanzi-only compounds containing their key char
  - **590 / 590** prereq chars return ≥1 compound from `getPrereqContext` (zero-compound = 0)
  - **24 / 24** Book 5 grammar IDs resolve via `getGrammarBridge`, with matching `lessonMeta`
  - **12 / 12** lessons return stats with 3 enriched predecessors, valid `b14ByBook`, and consistent cleared/flagged/unassessed counts
  - `getHanziComponentOrigins`: **90** unique main 生字 with origins, **116** links (≥ 80 required)
  - `getPolyphoneEvolution`: **14** rooted polyphones (`得着好空数为正中干长见假都还`), each of `空 数 得 着 为` returns a non-null evolution (`行` returns `null`)
  - `shouldShowPinyin('textbook', …)`: shows Pinyin for same/upcoming Book 5 生字 and extension chars inside `book1-4` tokens, hides for pure Z1–Z4 tokens, hides when `c-<char>` is mastered, and still returns `true` for `book5-new` tokens.

### 10.3 Expected audit invariants (quick reference)

| Invariant | Value |
|---|---:|
| Books 1–4 lessons catalogued | 48 |
| Prereq entries / unique prerequisite chars | 597 / 590 |
| Official glossary compounds | 243 |
| Extra curated compound keys | 87 |
| Prerequisite chars with ≥1 compound | 590 / 590 (100%) |
| Book 5 lessons with predecessor arcs | 12 / 12 (3 arcs each) |
| Book 5 grammar IDs with bridges | 24 / 24 |
| Book 5→Z1–Z4 recurring prerequisite chars | 473 / 590 (80.2%) |
| Pooled reading dependency (3 groups) | 84.9% (5,542 / 6,531) |
| Average-of-lessons reading dependency | 84.2% (range 74.3%–89.7%) |
| Mis-tagged `book1-4` tokens (5 groups, post-fix) | 167 tokens / 110 chars (47 B5 生字 + 63 extension) |
| Main Book 5 生字 with component origin | 90 / 170 (52.9%), 116 links |
| Rooted Book 5 polyphones | 14 / 24 |
