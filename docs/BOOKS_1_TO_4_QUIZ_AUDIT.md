# Zhongwen Books 1-4 Lesson Quizzes & Tests Audit

Audit date: 2026-12-21
Scope: Reference textbooks `zw1.pdf`, `zw2.pdf`, `student-book-3.pdf`, and `zw4.pdf` in `D:\01_PERSONNEL\07_CHINESE\05_REFERENCE LIBRARY` vs. `zhongwen5-studio` Quiz Studio (`src/data/quizBank.ts`, `src/pages/QuizPage.tsx`, `src/lib/placementTest.ts`).

---

## 1. Website Coverage Audit (Before Integration)

| Book | Lesson Quizzes | Unit Reviews (`综合练习`) | Comprehensive Book Tests (`总练习`) | HSK Mocks | Diagnostic Placement |
| --- | --- | --- | --- | --- | --- |
| **Book 5** | 12 (`lesson-1`..`lesson-12`) | 4 (`review-1`..`review-4`) | 1 (`final-review`) | 5 (`hsk-unit-1..4`, `hsk-book5-full`) | N/A |
| **Book 1** | **0** | **0** | **0** | 0 | 7 sampled chars (28-item test) |
| **Book 2** | **0** | **0** | **0** | 0 | 7 sampled chars (28-item test) |
| **Book 3** | **0** | **0** | **0** | 0 | 7 sampled chars (28-item test) |
| **Book 4** | **0** | **0** | **0** | 0 | 7 sampled chars (28-item test) |

**Finding:** `src/data/quizBank.ts` contained **22 Book 5-only quizzes** (12 lesson, 5 review, 5 HSK mock). Books 1-4 had **zero** lesson quizzes, **zero** unit reviews, and **zero** comprehensive book mastery tests anywhere in the site. The only Books 1-4 assessment was the 28-item character-recognition placement test inside `DiagnosticPage.tsx`.

---

## 2. Official Textbook Exercise & Assessment Inventory (Books 1-4)

Every volume of 《中文》 Books 1-4 follows the exact 4-unit syllabus structure:
- **12 Lessons per book** (48 total across Books 1-4)
- **4 Unit Reviews (`综合练习（一）～（四）`)** per book (16 total)
- **1 Comprehensive Book Test (`总练习`)** per book (4 total)
- **Total prerequisite assessments:** **68 assessments** (3 rotating variants each = **204 variants**)

### Local Stroke Data Readiness
- **590 / 590 (100%)** unique Books 1-4 `生字` in `PREREQS_BOOKS_1_TO_4` already have local `hanzi-writer-data` JSON files in `public/hanzi-data/`.

| Book | PDF File | Total Entries / Unique `生字` | Official Glossary Multi-Char Words | Unit Review PDF Pages | Final `总练习` PDF Pages |
| --- | --- | --- | --- | --- | --- |
| Book 1 | `zw1.pdf` | 133 / 133 | 29 | pp. 16, 34, 54, 76 (printed) | pp. 80-84 (PDF pp. 96-100) |
| Book 2 | `zw2.pdf` | 145 / 143 | 60 | PDF pp. 36-37, 60-61, 82-83, 108-109 | PDF pp. 110-112 |
| Book 3 | `student-book-3.pdf` | 159 / 158 | 70 | PDF pp. 39-40, 63-64, 88-89, 113-114 | PDF pp. 116-118 |
| Book 4 | `zw4.pdf` | 160 / 160 | 84 | PDF pp. 45-46, 72-73, 101-102, 129-130 | PDF pp. 131-133 |

### Authentic Exercise Types Audited per Book

1. **Book 1 (`zw1.pdf`)**
   - **Character composition (`照例子写汉字`):** `女+子→好`, `女+马→妈`, `亻+门→们`, `门+市→闹`, `禾+火→秋`, `禾+子→季`, `土+也→地`, `日+十→早`.
   - **Look-alike comparisons (`比一比`):** U1 `四/田`, `小/少`, `人/入`; U2 `云/去`, `马/鸟`, `大/太`; U3 `妈/奶`, `右/左`, `后/石`; U4 `草/早`, `学/家`, `同/向`, `夏/身`, `小/水`.
   - **Foundational sentences (`句子`, L7-L12):** `我是小学生。`, `我去学校。`, `这是我的家。`, `我家有个小花园。`, `前面是东，后面是西。`, `新年真热闹。`.
2. **Book 2 (`zw2.pdf`)**
   - **Collocation matching (`连一连组词语`):** `讲中文 / 画画儿 / 写汉字 / 读儿歌 / 问方向`; `喜欢 / 昨天 / 玩具 / 告诉 / 月亮 / 收拾 / 海洋`.
   - **Odd-one-out (`找出不同类的词`):** `面包/牛奶/玩具/水果 → 玩具`, `哥哥/朋友/姐姐/奶奶 → 朋友`, `书包/本子/笔/东西 → 东西`.
   - **Context & function-word cloze (`选字/选词填空`):** WH-questions (`为什么/哪里/什么/谁/哪`), prepositions/verbs (`用/给/跟`), character pairs (`思考`, `明白`, `收拾`).
   - **Sentence scrambles (`连词成句`):** `我们一家去买东西。`, `妈妈买了玩具。`, `我会收拾小房间。`, `你们想去哪儿？`, `我不去动物园。`, `外面要下雨了。`, `长江从西流到东。`, `我在中文学校学习。`.
3. **Book 3 (`student-book-3.pdf`)**
   - **Collocation matching (`连一连组词语`):** `奇怪 / 试验 / 故乡 / 决心 / 方便 / 古代 / 发明 / 公元`; `仍然 / 立刻 / 结果 / 专心`; `量体温 / 讲故事 / 钓鱼 / 采花蜜 / 做试验 / 打针 / 下大雪`.
   - **Context cloze (`选字/选词填空`):** `就 / 现在 / 真`, `灯`, `英`, `三心二意`, `有名的科学家`, `宽宽的街道`.
   - **Sentence error correction (`改病句`):** `爷爷是飞机来坐的。→ 爷爷是坐飞机来的。`, `红红不明白还是。→ 红红还是不明白。`.
   - **Sentence scrambles (`连词成句`):** `兔子不停地向前跑。`, `小猫怎么钓不到鱼？`, `大家又被放羊的孩子欺骗了。`, `人们被那个坏孩子骗了。`, `我去医院看病。`, `小乌龟慢慢地向前爬。`, `我能用中文写信。`, `妈妈一尝就知道了。`.
   - **Reading True/False (`读课文判断句子`, p. 104):** 6 statements covering `红绿灯`, water states, Watt, papermaking, `龟兔赛跑`, and `小猫钓鱼`.
4. **Book 4 (`zw4.pdf`)**
   - **Collocation matching (`连一连组词语`):** `长长的石桥 / 美丽的花 / 绿色的树 / 明净的湖 / 亲爱的爷爷`; `数星星 / 做游戏 / 爬树 / 砸水缸 / 想办法 / 付钱`; `睡眠 / 辛苦 / 聪明 / 游戏 / 办法 / 夜晚 / 努力 / 著名`.
   - **Measure words, `的/地/得`, and vocabulary cloze (`选词/选字填空`):** `两张邮票`, `三封信`, `一头老牛`, `一群猴子`, `飞船飞得非常快`, `宇航员安全地回到了地球`, `白云飘在高高的蓝天上`, `语言 / 安静 / 聪明 / 努力`.
   - **Typo correction (`改错别字`):** `渴→喝`, `由→邮`, `乔→桥`, `荒→慌`, `玩→完`, `听→厅`.
   - **Sentence scrambles (`连词成句`):** `月球上到处都是阳光。`, `这儿的景色可真美啊！`, `我的中文水平是不是有了很大提高？`, `大自然也有语言吗？`, `太阳不晒草不绿。`, `月亮不是还在天上吗？`, `他们正在忙着搬家呢。`, `一九六九年七月二十日，他们登上了月球。`.

---

## 3. Website Integration Summary (After Integration)

- **Dedicated data bank (`src/data/books1to4QuizBank.ts`):** Adds **68** auto-graded Books 1-4 assessments with **3 deterministic variants each (204 quiz variants)**:
  - **48 Lesson Quizzes** (`b1-lesson-1`..`b4-lesson-12`, 10 questions each: Listening 3, Reading 4, Writing 3)
  - **16 Unit Reviews** (`b1-review-1`..`b4-review-4`, 14 questions each: Listening 3, Reading 7, Writing 4)
  - **4 Book Mastery Tests** (`b1-final-test`..`b4-final-test`, 20 questions each: Listening 6, Reading 8, Writing 6, 20-minute timed Exam Mode + Study Mode, twice-only listening replays, 300-point section breakdown)
- **Zero answer leaks:** Listening and meaning-identification MCQs never set `visualCueWord`.
- **Book 5 invariants preserved:** `src/data/quizBank.ts` stays at 22 Book 5 quizzes (`12` lesson, `5` review, `5` HSK mock).
- **Quiz Studio (`src/pages/QuizPage.tsx`):** Added a 5-book switcher (`Book 5 (22) | Book 1 (17) | Book 2 (17) | Book 3 (17) | Book 4 (17)`), scoped `Practiced` stat, unit-grouped lesson grids, and timed Exam Mode support for Books 1-4 Mastery Tests.
- **Diagnostic Bridge (`src/pages/DiagnosticPage.tsx` & `src/App.tsx`):** Placement Summary links each book directly to `Book {N} Test`, and the top bar provides quick access to Books 1-4 Quizzes & Tests.
- **FSRS remediation:** Every Books 1-4 character question carries `lexemeId: 'c-${ch}'` so missed characters can be scheduled straight into FSRS.
