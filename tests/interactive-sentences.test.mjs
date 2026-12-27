import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { segmentSentence, segmentsToText, findTargetSegment } from '../src/lib/chineseSegmenter.ts';
import { getWordLexicon, lookupLexiconEntry } from '../src/data/wordLexicon.ts';
import { EXAMPLE_WORD_LEXICON } from '../src/data/exampleWordLexicon.ts';
import { COMPOUND_EXAMPLE_SENTENCES } from '../src/data/compoundExampleSentences.ts';
import { BOOK5_POLYPHONES } from '../src/data/book5Reviews.ts';
import { ALL_LESSONS, LEXEME_MAP } from '../src/data/curriculum.ts';
import { getWordExampleSentence, getWordPinyin } from '../src/lib/hanziWordSentences.ts';

const IMAGE5 = '我有个好主意：像曹冲称象那样，切成小块，一块一块算出来就行了！';
const IMAGE5_REQUIRED = ['主意', '曹冲', '称象', '那样', '切成', '小块', '一块', '算出来', '就行'];

function allCorpusSentences() {
  const sentences = new Map();
  for (const [key, sentence] of Object.entries(COMPOUND_EXAMPLE_SENTENCES)) {
    sentences.set(`example:${key}`, sentence);
  }
  for (const lesson of ALL_LESSONS) {
    for (const s of lesson.keySentences) {
      sentences.set(`key:${s.id}`, s.tokens.map((t) => t.text).join(''));
    }
    for (const s of lesson.mainText) {
      sentences.set(`main:${s.id}`, s.tokens.map((t) => t.text).join(''));
    }
    for (const g of lesson.grammar ?? []) {
      for (const ex of g.examples ?? []) sentences.set(`grammar:${g.id}:${ex.zh}`, ex.zh);
    }
    for (const v of [...lesson.vocab, ...lesson.readingVocab]) {
      sentences.set(`vocab:${v.id}`, v.exampleSentence);
    }
  }
  for (const poly of BOOK5_POLYPHONES) {
    for (const reading of poly.readings) {
      sentences.set(`poly:${poly.id}:${reading.pinyin}`, reading.contextSentence);
    }
  }
  sentences.set('image5', IMAGE5);
  return sentences;
}

test('Image 5 exact sentence: multi-character words segment intact (no isolated-character splits)', () => {
  const segments = segmentSentence(IMAGE5);
  assert.equal(segmentsToText(segments), IMAGE5);

  const tokenList = segments.map((s) => s.text);
  for (const word of IMAGE5_REQUIRED) {
    assert.ok(tokenList.includes(word), `Expected ${word} as a whole token, got: ${tokenList.join(' | ')}`);
    for (const ch of Array.from(word)) {
      if (ch === word) continue;
      const solo = segments.some((s) => !s.isPunct && s.text === ch);
      // A character may appear elsewhere as its own word (e.g. 就 in 就行 is not required solo),
      // but no character belonging to a required compound is allowed to substitute for it as
      // consecutive single-character tokens.
      if (solo) {
        const idx = segments.findIndex((s) => s.text === ch);
        const next = segments[idx + 1];
        assert.ok(
          !next || !Array.from(word).includes(next.text) || next.text === word,
          `${word} was split into isolated characters around ${ch}`
        );
      }
    }
  }
  // `有` + `个` or `有个` are both accepted by the plan.
  assert.ok(tokenList.includes('有个') || (tokenList.includes('有') && tokenList.includes('个')));
});

test('targetWord boundary lock always produces an exact isTarget: true segment', () => {
  for (const [sentence, target] of [
    [IMAGE5, '称象'],
    [IMAGE5, '主意'],
    [IMAGE5, '算出来'],
    [COMPOUND_EXAMPLE_SENTENCES['市场'], '市场'],
    [COMPOUND_EXAMPLE_SENTENCES['银行'], '银行'],
    [COMPOUND_EXAMPLE_SENTENCES['找得到'], '找得到'],
  ]) {
    const segments = segmentSentence(sentence, { targetWord: target });
    assert.equal(segmentsToText(segments), sentence);
    const targets = segments.filter((s) => s.isTarget);
    assert.ok(targets.length >= 1, `Expected a locked target for ${target}`);
    for (const token of targets) assert.equal(token.text, target);
    assert.equal(findTargetSegment(segments)?.text, target);
    assert.equal(targets[0].isPunct, false);
    assert.ok(targets[0].pinyin.length > 0);
  }

  const absent = segmentSentence(IMAGE5, { targetWord: '不存在的词' });
  assert.equal(absent.filter((s) => s.isTarget).length, 0);
  assert.equal(segmentsToText(absent), IMAGE5);
});

test('pre-tokenized TextToken[] passthrough preserves exact Reader pinyin, tones and sandhi', () => {
  const lesson10 = ALL_LESSONS.find((l) => l.id === 'lesson-10');
  const sentence = lesson10.adultDialogue.find((s) => s.id === 'l10-ad2');
  assert.ok(sentence, 'lesson-10 l10-ad2 sentence must exist');
  const expectedText = sentence.tokens.map((t) => t.text).join('');
  assert.equal(expectedText, IMAGE5);

  const segments = segmentSentence(expectedText, { preTokens: sentence.tokens, targetWord: '称象' });
  assert.equal(segmentsToText(segments), IMAGE5);
  const outputTexts = segments.map((s) => s.text);
  assert.deepEqual(outputTexts, [
    '我', '有个', '好', '主意', '：', '像', '曹冲', '称象', '那样', '，',
    '切成', '小块', '，', '一块一块', '算出来', '就', '行', '了', '！',
  ]);

  const tokenByText = new Map(sentence.tokens.map((t) => [t.text, t]));
  for (const seg of segments) {
    if (seg.text === '称象') {
      assert.equal(seg.isTarget, true);
      continue;
    }
    if (seg.text === '曹冲') {
      assert.equal(seg.source, 'example-lexicon');
      continue;
    }
    const source = tokenByText.get(seg.text);
    assert.ok(source, `Missing source token for ${seg.text}`);
    if (source.source === 'punct') {
      assert.equal(seg.isPunct, true);
      assert.equal(seg.source, 'punct');
      continue;
    }
    assert.equal(seg.source, 'pre-tokenized');
    assert.equal(seg.pinyin, source.pinyin);
    assert.deepEqual(seg.tones, source.tones);
    assert.equal(seg.sandhi, source.sandhi);
    assert.equal(seg.text, source.text);
  }

  // Explicit sandhi preservation on whichever classroom token carries sandhi.
  let sandhiToken = null;
  for (const lesson of ALL_LESSONS) {
    for (const s of [...lesson.mainText, ...lesson.dialogue, ...lesson.readingText, ...lesson.adultDialogue, ...lesson.keySentences]) {
      for (const token of s.tokens) {
        if (token.sandhi) {
          sandhiToken = token;
          break;
        }
      }
      if (sandhiToken) break;
    }
    if (sandhiToken) break;
  }
  if (sandhiToken) {
    const [seg] = segmentSentence(sandhiToken.text, { preTokens: [sandhiToken] });
    assert.equal(seg.source, 'pre-tokenized');
    assert.equal(seg.pinyin, sandhiToken.pinyin);
    assert.deepEqual(seg.tones, sandhiToken.tones);
    assert.equal(seg.sandhi, sandhiToken.sandhi);
  }
});

test('every non-punctuation segment has non-empty pinyin, pos and en; km is omitted unless populated', () => {
  for (const seed of EXAMPLE_WORD_LEXICON) {
    if ('km' in seed && seed.km !== undefined) {
      assert.ok(typeof seed.km === 'string' && seed.km.trim().length > 0, `Empty km on ${seed.word}`);
    }
  }
  for (const [word, entry] of getWordLexicon().entries) {
    assert.ok(entry.pinyin.trim().length > 0, `${word} missing pinyin`);
    assert.ok(entry.pos.trim().length > 0, `${word} missing pos`);
    assert.ok(entry.en.trim().length > 0, `${word} missing en`);
    assert.ok(entry.tones.length > 0, `${word} missing tones`);
    if (entry.km !== undefined) assert.ok(entry.km.trim().length > 0, `${word} has empty km`);
  }

  const sentences = allCorpusSentences();
  assert.ok(sentences.size >= 500, `Expected a broad corpus sweep, got ${sentences.size}`);
  for (const [id, sentence] of sentences) {
    const segments = segmentSentence(sentence);
    assert.equal(segmentsToText(segments), sentence, `Reconstruction mismatch for ${id}`);
    for (const seg of segments) {
      if (seg.isPunct) {
        assert.equal(seg.source, 'punct', `punct source for ${id}`);
        continue;
      }
      assert.ok(seg.pinyin.trim().length > 0, `Empty pinyin for ${seg.text} in ${id}`);
      assert.ok(seg.pos.trim().length > 0, `Empty pos for ${seg.text} in ${id}`);
      assert.ok(seg.en.trim().length > 0, `Empty en for ${seg.text} in ${id}`);
      if (/\p{Script=Han}/u.test(seg.text)) {
        assert.ok(seg.tones.length > 0, `Empty tones for ${seg.text} in ${id}`);
      }
      assert.equal(seg.km, undefined, `Unexpected fabricated km for ${seg.text} in ${id}`);
      assert.ok(!seg.pinyin.includes('undefined'), `Bad pinyin for ${seg.text} in ${id}`);
    }
    // Index-key uniqueness within a sentence.
    assert.equal(new Set(segments.map((s) => s.key)).size, segments.length, `Duplicate keys in ${id}`);
  }
});

test('polyphone compounds resolve accurately (有空, 银行, 找到, 找得到)', () => {
  const youkong = lookupLexiconEntry('有空');
  assert.equal(youkong?.pinyin, 'yǒu kòng');
  assert.deepEqual(youkong?.tones, [3, 4]);
  const meikong = lookupLexiconEntry('没空');
  assert.equal(meikong?.pinyin, 'méi kòng');

  const yinhang = lookupLexiconEntry('银行');
  assert.equal(yinhang?.pinyin, 'yín háng');
  assert.deepEqual(yinhang?.tones, [2, 2]);

  const zhaodedao = lookupLexiconEntry('找得到');
  assert.equal(zhaodedao?.pinyin, 'zhǎo de dào');
  assert.deepEqual(zhaodedao?.tones, [3, 5, 4]);

  const zhaodao = lookupLexiconEntry('找到');
  assert.equal(zhaodao?.pinyin, 'zhǎo dào');
  assert.deepEqual(zhaodao?.tones, [3, 4]);

  assert.equal(getWordPinyin('有空'), 'yǒu kòng');
  assert.equal(getWordPinyin('找得到'), 'zhǎo de dào');
  assert.equal(getWordPinyin('找到'), 'zhǎo dào');

  const bankSegments = segmentSentence(COMPOUND_EXAMPLE_SENTENCES['银行'], { targetWord: '银行' });
  const bank = findTargetSegment(bankSegments);
  assert.equal(bank?.pinyin, 'yín háng');
  assert.deepEqual(bank?.tones, [2, 2]);

  const free = findTargetSegment(segmentSentence(COMPOUND_EXAMPLE_SENTENCES['有空'], { targetWord: '有空' }));
  assert.equal(free?.pinyin, 'yǒu kòng');
  assert.deepEqual(free?.tones, [3, 4]);

  const findable = findTargetSegment(
    segmentSentence(COMPOUND_EXAMPLE_SENTENCES['找得到'], { targetWord: '找得到' })
  );
  assert.equal(findable?.pinyin, 'zhǎo de dào');
  assert.deepEqual(findable?.tones, [3, 5, 4]);
  assert.equal(findable?.contextualMeaning?.includes('neutral'), true);
});

test('all lexemeId and constituentLexemeIds resolve inside LEXEME_MAP (zero orphan IDs)', () => {
  const checkSegment = (seg, context) => {
    if (seg.isPunct) return;
    if (seg.lexemeId !== undefined) {
      assert.ok(LEXEME_MAP.has(seg.lexemeId), `Orphan lexemeId ${seg.lexemeId} for ${seg.text} (${context})`);
    }
    for (const id of seg.constituentLexemeIds) {
      assert.ok(LEXEME_MAP.has(id), `Orphan constituent id ${id} for ${seg.text} (${context})`);
    }
    const expectedConstituents = [];
    for (const ch of seg.text) {
      if (!/\p{Script=Han}/u.test(ch)) continue;
      if (LEXEME_MAP.has(`c-${ch}`)) {
        if (!expectedConstituents.includes(`c-${ch}`)) expectedConstituents.push(`c-${ch}`);
      } else if (LEXEME_MAP.has(`p-${ch}`)) {
        if (!expectedConstituents.includes(`p-${ch}`)) expectedConstituents.push(`p-${ch}`);
      }
    }
    assert.deepEqual(seg.constituentLexemeIds, expectedConstituents, `Constituent id mismatch for ${seg.text} (${context})`);
  };

  const sentences = allCorpusSentences();
  for (const [id, sentence] of sentences) {
    for (const seg of segmentSentence(sentence)) checkSegment(seg, id);
  }

  // Pre-tokenized Reader paths also stay orphan-free.
  for (const lesson of ALL_LESSONS) {
    for (const s of [...lesson.mainText, ...lesson.dialogue, ...lesson.readingText, ...lesson.adultDialogue, ...lesson.keySentences]) {
      const text = s.tokens.map((t) => t.text).join('');
      for (const seg of segmentSentence(text, { preTokens: s.tokens })) checkSegment(seg, `pretoken:${s.id}`);
    }
  }

  // LessonData sentences expose their ordered TextToken[] passthrough.
  const example = getWordExampleSentence('称象');
  assert.ok(example, '称象 should resolve a curated/lesson example');
  assert.ok(Array.isArray(example.tokens) && example.tokens.length > 0, 'LessonData example must carry tokens[]');
  assert.equal(example.tokens.map((t) => t.text).join(''), example.sentence);
  for (const seg of segmentSentence(example.sentence, { preTokens: example.tokens, targetWord: '称象' })) {
    checkSegment(seg, `example:${example.sentence}`);
  }
});

const readSrc = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('WordDefinitionPopover contract: inline/floating/sheet modes, safe FSRS enrollment, optional Khmer', () => {
  const src = readSrc('src/components/study/WordDefinitionPopover.tsx');

  for (const fragment of [
    'export interface WordDefinitionPopoverProps',
    "displayMode: 'inline' | 'floating' | 'sheet'",
    'anchorEl?: HTMLElement | null',
    'onRefreshData: () => void',
    'onOpenInHanziLab?: (char: string, lessonId: string) => void',
    "data-word-popover-surface=\"true\"",
    'role="dialog"',
    "variant=\"bottom-sheet\"",
    "backdropLabel=\"Close word definition\"",
  ]) {
    assert.ok(src.includes(fragment), `WordDefinitionPopover must include ${fragment}`);
  }

  // Uses the existing Sheet primitive for the mobile mode.
  assert.match(src, /import \{ Sheet \} from '\.\.\/Sheet\.tsx';/);
  assert.ok(src.includes('<Sheet'), 'sheet display mode must render <Sheet>');

  // Audio playback and definition fields.
  assert.ok(src.includes('playMandarinAudio('), 'must play pronunciation audio');
  assert.ok(src.includes('ToneColoredPinyin'), 'must render tone-colored pinyin');
  assert.ok(src.includes('ToneColoredWord'), 'must render tone-colored Hanzi');
  assert.ok(src.includes('formatScript('), 'must respect scriptMode');
  assert.ok(src.includes('segment.pos'), 'must render POS');
  assert.ok(src.includes('segment.en'), 'must render English definition');
  assert.ok(src.includes('segment.contextualMeaning'), 'must render contextual meaning');
  assert.ok(src.includes('lang="km"'), 'must annotate Khmer definition when present');
  assert.ok(src.includes('segment.km'), 'must gate Khmer definition on km data');

  // FSRS: canonical LEXEME_MAP ids only, constituent fallback, requestReview option.
  assert.ok(src.includes('LEXEME_MAP.has('), 'must validate ids against LEXEME_MAP');
  assert.ok(src.includes('segment.constituentLexemeIds'), 'must support constituent fallback');
  assert.ok(src.includes("enrollLexemeIfMissing(id, { requestReview: true })"), 'must enroll with requestReview');
  assert.ok(src.includes('constituentLexemeIds.filter'), 'must filter constituent ids');
  assert.ok(src.includes('book5-vocab'), 'must reference provenance sources');
  assert.ok(src.includes('HANZI_BY_CHAR'), 'must link Book 5 characters to Hanzi Lab');
});

test('InteractiveSentence contract: clickable tokens, target highlight, keyboard swap, single popover', () => {
  const src = readSrc('src/components/study/InteractiveSentence.tsx');

  for (const fragment of [
    'export interface InteractiveSentenceProps',
    'segmentSentence(sentence, { targetWord, preTokens, lessonId })',
    'data-word-popover-root="true"',
    'data-seg-key={seg.key}',
    'data-target={seg.isTarget ? \'true\' : undefined}',
    'aria-pressed={isActive}',
    'aria-haspopup="dialog"',
    'interactive-word-token',
    'ToneColoredWord',
    'WordDefinitionPopover',
    'ArrowRight',
    'ArrowLeft',
    'Escape',
    'pointerdown',
    '[data-word-popover-surface]',
    'playMandarinAudio({ text: sentence, voice: voiceGender })',
    "isMobile ? 'sheet' : popoverMode",
    "active?.anchorEl?.closest('[aria-modal=\"true\"]')",
    "if (!active || displayMode === 'sheet') return;",
    'event.stopPropagation()',
    'displayMode={displayMode}',
  ]) {
    assert.ok(src.includes(fragment), `InteractiveSentence must include ${fragment}`);
  }

  // Exactly one popover instance, keyed so word-to-word swaps replace content.
  assert.equal((src.match(/<WordDefinitionPopover/g) ?? []).length, 1);
  assert.ok(src.includes('onClose={closePopover}'));

  // Never renders a static highlighted word helper.
  assert.ok(!src.includes('renderHighlightedWord'), 'must not depend on static renderHighlightedWord');
});

test('new interactive sentence components avoid forbidden CSS/Tailwind patterns', () => {
  const forbidden = [
    ['sub-11px text class', /text-\[(?:[0-9]|10|11)px\]|text-\[0\.(?:5|6|5625|625|63|64|65|66|67|68|69)rem\]/],
    ['animate-pulse', /animate-pulse/],
    ['transition-all', /transition-all/],
    ['transition: all', /transition:\s*all/],
    ['scale(0)', /scale\(0\)/],
  ];
  for (const rel of [
    'src/components/study/WordDefinitionPopover.tsx',
    'src/components/study/InteractiveSentence.tsx',
  ]) {
    const src = readSrc(rel);
    for (const [label, re] of forbidden) {
      assert.ok(!re.test(src), `${rel} must not contain forbidden pattern: ${label}`);
    }
  }
});

test('supplementary Han and emoji remain separate from Latin runs', () => {
  const result = segmentSentence('A𠀀🙂B');
  assert.deepEqual(result.map(s => s.text), ['A', '𠀀', '🙂', 'B']);
  assert.equal(result[1].isPunct, false);
  assert.equal(result[2].isPunct, true);
});
