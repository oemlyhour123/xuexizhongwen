import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import {
  getStudyExpression,
  STUDY_EXPRESSION_CONTEXTS,
  STUDY_EXPRESSIONS,
} from '../src/data/studyExpressions.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const read = (rel) => readFileSync(path.join(rootDir, rel), 'utf8');

function cssBlock(source, selector) {
  const start = source.indexOf(selector);
  assert.ok(start !== -1, `${selector} must exist`);
  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  assert.ok(open !== -1 && close !== -1, `${selector} must have a declaration block`);
  return source.slice(open + 1, close);
}

test('studyExpressions: exactly six curated expressions in fixed context order with no attributions', () => {
  const expectedContexts = [
    'today',
    'study-path',
    'readiness-review',
    'listen-speak',
    'reading',
    'writing',
  ];
  assert.deepEqual([...STUDY_EXPRESSION_CONTEXTS], expectedContexts);
  assert.deepEqual(Object.keys(STUDY_EXPRESSIONS), expectedContexts);

  const expected = {
    today: {
      context: 'today',
      simplified: '学而时习之',
      traditional: '學而時習之',
      pinyin: 'Xué ér shí xí zhī',
      meaning: 'Learn and practise what you have learned regularly.',
    },
    'study-path': {
      context: 'study-path',
      simplified: '循序渐进',
      traditional: '循序漸進',
      pinyin: 'Xún xù jiàn jìn',
      meaning: 'Advance gradually, step by step.',
    },
    'readiness-review': {
      context: 'readiness-review',
      simplified: '温故而知新',
      traditional: '溫故而知新',
      pinyin: 'Wēn gù ér zhī xīn',
      meaning: 'Review what you know to discover something new.',
    },
    'listen-speak': {
      context: 'listen-speak',
      simplified: '字正腔圆',
      traditional: '字正腔圓',
      pinyin: 'Zì zhèng qiāng yuán',
      meaning: 'Pronounce clearly, with well-rounded articulation.',
    },
    reading: {
      context: 'reading',
      simplified: '读书百遍，其义自见',
      traditional: '讀書百遍，其義自見',
      pinyin: 'Dú shū bǎi biàn, qí yì zì xiàn',
      meaning: 'With repeated reading, the meaning becomes clear.',
    },
    writing: {
      context: 'writing',
      simplified: '熟能生巧',
      traditional: '熟能生巧',
      pinyin: 'Shú néng shēng qiǎo',
      meaning: 'Practice develops skill.',
    },
  };

  assert.equal(Object.keys(STUDY_EXPRESSIONS).length, 6);

  const simplifiedSet = new Set();
  for (const context of expectedContexts) {
    const entry = STUDY_EXPRESSIONS[context];
    assert.deepEqual(entry, expected[context], `${context}: exact expression entry with no extra fields`);
    assert.deepEqual(getStudyExpression(context), expected[context], `${context}: getStudyExpression`);
    assert.equal(Object.keys(entry).length, 5, `${context}: only the five declared fields`);
    for (const field of ['simplified', 'traditional', 'pinyin', 'meaning']) {
      assert.equal(typeof entry[field], 'string', `${context}.${field}: string`);
      assert.ok(entry[field].trim().length > 0, `${context}.${field}: non-empty`);
    }
    assert.ok(!simplifiedSet.has(entry.simplified), `${context}: simplified saying must be unique`);
    simplifiedSet.add(entry.simplified);
    assert.ok(!('author' in entry), `${context}: must not attach an author field`);
  }

  const source = read('src/data/studyExpressions.ts');
  const attributionPattern = /Confucius|Laozi|Mencius|孔子|老子|孟子/;
  assert.ok(!attributionPattern.test(source), 'expressions source must not include author attributions');
  assert.ok(!/\bauthor\b\s*[:=]/.test(source), 'expressions source must not assign an author field');
  const serialized = JSON.stringify(STUDY_EXPRESSIONS);
  assert.ok(!attributionPattern.test(serialized), 'serialized expressions must not include attributions');
  assert.ok(!serialized.includes('"author"'), 'serialized expressions must not include an author field');
});

test('UnitMotif: static lightweight inline 四君子 SVG with hidden decorative art and no network or animation', () => {
  const rel = 'src/components/ui/UnitMotif.tsx';
  const source = read(rel);
  const bytes = readFileSync(path.join(rootDir, rel));
  assert.ok(gzipSync(bytes).length < 4096, 'UnitMotif must stay under 4KB gzipped');

  for (const needle of [
    'aria-hidden="true"',
    'focusable="false"',
    'stroke="currentColor"',
    'fill="currentColor"',
    'viewBox="0 0 48 48"',
    'UNIT_MOTIF_META',
    "zh: '梅'",
    "zh: '兰'",
    "zh: '竹'",
    "zh: '菊'",
    'showNoteToggle = false',
  ]) {
    assert.ok(source.includes(needle), `UnitMotif must include ${needle}`);
  }
  assert.ok(!source.includes('animate-'), 'UnitMotif must not animate');
  assert.ok(!source.includes('http'), 'UnitMotif must not reference network resources');
  assert.ok(!source.includes('fetch('), 'UnitMotif must not fetch');
  assert.ok(!source.includes('<img'), 'UnitMotif must remain inline SVG, not raster images');
});

test('SealStamp: warm seal tracking uses tracking-normal, supports scriptMode/ariaLabel, and respects reduced motion', () => {
  const source = read('src/components/SealStamp.tsx');
  for (const needle of [
    'tracking-normal',
    'scriptMode',
    'ariaLabel',
    'motion-reduce:animate-none',
    'seal-stamp-animate',
    "role={ariaLabel ? 'img' : undefined}",
    'aria-label={ariaLabel}',
    "lang={scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans'}",
    'font-songti',
  ]) {
    assert.ok(source.includes(needle), `SealStamp must include ${needle}`);
  }
  assert.ok(!source.includes('tracking-[0.06em]'), 'SealStamp must not use wide arbitrary tracking');
  assert.ok(!source.includes('tracking-[0.04em]'), 'SealStamp must not use arbitrary tracking');
  assert.ok(!/tracking-\[/.test(source), 'SealStamp must not use arbitrary tracking values');
});

test('ChapterHeading: one accessible sr-only prefix and lg-only vertical unit margin tags', () => {
  const source = read('src/components/ui/ChapterHeading.tsx');

  for (const needle of [
    '<span className="sr-only">{ariaPrefix}</span>',
    'ariaPrefix &&',
    'hidden lg:flex',
    'lg:hidden',
    'data-unit-tag="margin"',
    'data-unit-tag="inline"',
    'motifUnit && <UnitMotif',
    "headingAs?: 'h1' | 'h2' | 'h3' | 'div'",
    'aria-hidden="true"',
  ]) {
    assert.ok(source.includes(needle), `ChapterHeading must include ${needle}`);
  }

  assert.equal(
    (source.match(/className="sr-only"/g) || []).length,
    1,
    'ChapterHeading must render exactly one sr-only accessible prefix'
  );

  const marginIdx = source.indexOf('hidden lg:flex');
  const verticalMatches = [...source.matchAll(/\[writing-mode:vertical-rl\]/g)];
  assert.equal(verticalMatches.length, 2, 'both vertical margin tags must use vertical-rl');
  for (const match of verticalMatches) {
    assert.ok(
      match.index > marginIdx,
      'vertical-rl writing mode must only appear inside the hidden lg:flex margin container'
    );
  }
  assert.ok(
    source.indexOf('data-unit-tag="inline"') < marginIdx,
    'inline unit tag must be the compact-screen lg:hidden variant'
  );
});

test('index.css: xuan-paper grain is static, theme-tuned, low-opacity, and isolated to the outer canvas', () => {
  const css = read('src/index.css');
  const darkIdx = css.indexOf('.dark {');
  assert.ok(darkIdx > 0, 'index.css must declare a .dark theme');
  const lightCss = css.slice(0, darkIdx);
  const darkCss = css.slice(darkIdx);

  const extractOpacity = (chunk, label) => {
    const match = chunk.match(/--xuan-grain-opacity:\s*([0-9.]+)\s*;/);
    assert.ok(match, `${label}: --xuan-grain-opacity must be declared`);
    return Number(match[1]);
  };
  const lightOpacity = extractOpacity(lightCss, 'light');
  const darkOpacity = extractOpacity(darkCss, 'dark');
  assert.ok(
    lightOpacity >= 0.015 && lightOpacity <= 0.025,
    `light xuan-paper grain must stay around 2% opacity, got ${lightOpacity}`
  );
  assert.ok(
    darkOpacity > 0 && darkOpacity < 0.015,
    `dark xuan-paper grain must stay below 1.5% opacity, got ${darkOpacity}`
  );

  for (const [label, chunk] of [
    ['light', lightCss],
    ['dark', darkCss],
  ]) {
    assert.ok(
      chunk.includes('--xuan-grain: url("data:image/svg+xml'),
      `${label}: --xuan-grain must be an inline SVG data URI`
    );
    assert.ok(chunk.includes('feTurbulence'), `${label}: grain must use feTurbulence noise`);
    assert.ok(!/@keyframes[^{]*grain/i.test(chunk), `${label}: grain must not define animations`);
  }

  const shellBlock = cssBlock(css, '.app-shell::before');
  for (const needle of [
    'position: fixed',
    'z-index: -1',
    'pointer-events: none',
    'background-image: var(--xuan-grain)',
    'opacity: var(--xuan-grain-opacity)',
  ]) {
    assert.ok(shellBlock.includes(needle), `.app-shell::before must include ${needle}`);
  }

  const stitchedBlock = cssBlock(css, '.book-frame-stitched');
  for (const needle of ['repeating-linear-gradient', 'padding-left: 10px', 'border: 1px solid var(--border)']) {
    assert.ok(stitchedBlock.includes(needle), `.book-frame-stitched must include ${needle}`);
  }
  for (const banned of ['box-shadow', 'perspective', 'rotateY', 'transform', 'animation']) {
    assert.ok(!stitchedBlock.includes(banned), `.book-frame-stitched must not use ${banned}`);
  }

  const cleanBlock = cssBlock(css, '.study-surface-clean');
  assert.ok(cleanBlock.includes('background-image: none'), 'reading surfaces must opt out of grain');
  assert.ok(
    css.includes('.study-canvas-grain::before') &&
      css.includes('opacity: var(--xuan-grain-opacity)'),
    'explicit canvas grain utility must share the same low-opacity token'
  );
});

test('design sweep: forbidden legacy utilities are absent across all public source files', () => {
  const srcDir = path.join(rootDir, 'src');
  const files = readdirSync(srcDir, { recursive: true })
    .filter((rel) => /\.(?:ts|tsx|css)$/.test(rel))
    .map((rel) => ({
      rel: String(rel).replaceAll('\\', '/'),
      contents: readFileSync(path.join(srcDir, rel), 'utf8'),
    }));
  assert.ok(files.length > 20, 'source sweep must cover the whole src tree');

  const forbidden = [
    'animate-pulse',
    'transition-all',
    'scale(0)',
    'text-[8px]',
    'text-[9px]',
    'text-[10px]',
  ];

  for (const { rel, contents } of files) {
    for (const pattern of forbidden) {
      assert.ok(
        !contents.includes(pattern),
        `src/${rel} must not contain forbidden legacy utility ${pattern}`
      );
    }
  }
});
