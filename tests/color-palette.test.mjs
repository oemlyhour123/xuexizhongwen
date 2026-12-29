import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

function extractBlock(css, selector) {
  const start = css.indexOf(`\n${selector} {`);
  assert.ok(start !== -1, `index.css must declare ${selector}`);
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') {
      depth--;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error(`Unterminated ${selector} block`);
}

function extractTokens(css, selector) {
  const tokens = {};
  for (const match of extractBlock(css, selector).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

function resolveToken(value, tokens) {
  let resolved = value;
  for (let guard = 0; resolved.includes('var(') && guard < 10; guard++) {
    resolved = resolved.replace(
      /var\(\s*(--[a-z0-9-]+)\s*(?:,\s*([^)]+))?\)/gi,
      (_, name, fallback) => tokens[name] ?? fallback ?? ''
    );
  }
  return resolved;
}

function parseHex(color) {
  const hex = color.trim().replace('#', '');
  assert.match(hex, /^[0-9a-f]{6}$/i, `Expected a 6-digit hex color, received "${color}"`);
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

function relativeLuminance(color) {
  const [r, g, b] = parseHex(color).map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const css = read('src/index.css');
const themes = {
  light: extractTokens(css, ':root'),
  dark: extractTokens(css, '.dark'),
};

const TEXT_TOKENS = [
  '--ink',
  '--ink-secondary-text',
  '--ink-muted',
  '--accent-text',
  '--seal-text',
  '--jade-text',
  '--amber-text',
  '--danger-text',
  '--mastery-gold-text',
  '--tone-1',
  '--tone-2',
  '--tone-3',
  '--tone-4',
  '--tone-5',
  '--book-1-text',
  '--book-2-text',
  '--book-3-text',
  '--book-4-text',
  '--book-5-text',
];

const CONTENT_SURFACES = [
  '--bg',
  '--surface',
  '--surface-muted',
  '--surface-navigation',
  '--surface-raised',
  '--surface-selected',
];

const OWN_SOFT_SURFACE = {
  '--accent-text': '--accent-soft',
  '--seal-text': '--seal-soft',
  '--jade-text': '--jade-soft',
  '--amber-text': '--amber-soft',
  '--danger-text': '--danger-soft',
  '--mastery-gold-text': '--mastery-gold-soft',
  '--book-1-text': '--book-1-soft',
  '--book-2-text': '--book-2-soft',
  '--book-3-text': '--book-3-soft',
  '--book-4-text': '--book-4-soft',
  '--book-5-text': '--book-5-soft',
};

const FILL_TOKENS = [
  '--accent-fill',
  '--seal-fill',
  '--jade-fill',
  '--amber-fill',
  '--danger-fill',
  '--book-1-fill',
  '--book-2-fill',
  '--book-3-fill',
  '--book-4-fill',
  '--book-5-fill',
  '--accent-hover',
  '--accent-pressed',
];

const NON_TEXT_TOKENS = [
  '--border',
  '--border-strong',
  '--divider',
  '--focus-ring',
  '--canvas-stroke',
  '--canvas-outline',
  '--canvas-ghost',
  '--canvas-grid',
  '--canvas-drawing',
  '--canvas-radical',
  '--canvas-phonetic',
  '--canvas-dimmed',
];

const CANVAS_INK = ['--canvas-drawing', '--canvas-radical', '--canvas-phonetic'];
const CANVAS_LINES = ['--canvas-outline', '--canvas-ghost', '--canvas-grid', '--canvas-dimmed'];
const CANVAS_TOKENS = [
  '--canvas-paper',
  '--canvas-stroke',
  '--canvas-outline',
  '--canvas-ghost',
  '--canvas-grid',
  '--canvas-drawing',
  '--canvas-radical',
  '--canvas-phonetic',
  '--canvas-dimmed',
];

test('Color palette 1: Xuan Paper light and Pine-Soot Inkstone dark token values', () => {
  const expectedLight = {
    '--bg': '#FAF7F2',
    '--surface': '#FFFDF7',
    '--ink': '#26251F',
    '--ink-on-fill': '#FFFFFF',
    '--accent': '#24595F',
    '--seal': '#A23828',
    '--jade': '#21634A',
    '--amber': '#795013',
    '--danger': '#932443',
    '--canvas-paper': '#FFFDF7',
  };
  const expectedDark = {
    '--bg': '#191A17',
    '--surface': '#22231F',
    '--ink': '#F7F1E5',
    '--ink-on-fill': '#181B18',
    '--accent': '#9AD4D1',
    '--accent-fill': '#81BDBA',
    '--seal': '#FFAC94',
    '--jade': '#91D6AE',
    '--amber': '#F2C47E',
    '--danger': '#FFA6BC',
    '--canvas-paper': '#22231F',
  };

  for (const [token, value] of Object.entries(expectedLight)) {
    assert.equal(
      resolveToken(themes.light[token], themes.light).toUpperCase(),
      value,
      `Light theme ${token}`
    );
  }
  for (const [token, value] of Object.entries(expectedDark)) {
    assert.equal(
      resolveToken(themes.dark[token], themes.dark).toUpperCase(),
      value,
      `Dark theme ${token}`
    );
  }
});

for (const [themeName, tokens] of Object.entries(themes)) {
  test(`Color palette 2 (${themeName}): text and tone tokens meet WCAG AA 4.5:1`, () => {
    for (const textToken of TEXT_TOKENS) {
      const fg = resolveToken(tokens[textToken], tokens);
      const backgrounds = [...CONTENT_SURFACES];
      if (OWN_SOFT_SURFACE[textToken]) backgrounds.push(OWN_SOFT_SURFACE[textToken]);

      for (const bgToken of backgrounds) {
        const bg = resolveToken(tokens[bgToken], tokens);
        const ratio = contrastRatio(fg, bg);
        assert.ok(
          ratio >= 4.5,
          `${themeName}: ${textToken} (${fg}) on ${bgToken} (${bg}) is ${ratio.toFixed(2)}:1, expected >= 4.5:1`
        );
      }
    }
  });

  test(`Color palette 3 (${themeName}): ink-on-fill meets WCAG AA 4.5:1 on every fill`, () => {
    const inkOnFill = resolveToken(tokens['--ink-on-fill'], tokens);
    for (const fillToken of FILL_TOKENS) {
      const fill = resolveToken(tokens[fillToken], tokens);
      const ratio = contrastRatio(inkOnFill, fill);
      assert.ok(
        ratio >= 4.5,
        `${themeName}: --ink-on-fill (${inkOnFill}) on ${fillToken} (${fill}) is ${ratio.toFixed(2)}:1, expected >= 4.5:1`
      );
    }
  });

  test(`Color palette 4 (${themeName}): borders, dividers, focus ring and canvas lines meet 3:1`, () => {
    const paper = resolveToken(tokens['--canvas-paper'], tokens);
    for (const token of NON_TEXT_TOKENS) {
      const color = resolveToken(tokens[token], tokens);
      const ratio = contrastRatio(color, paper);
      assert.ok(
        ratio >= 3,
        `${themeName}: ${token} (${color}) on --canvas-paper (${paper}) is ${ratio.toFixed(2)}:1, expected >= 3:1`
      );
    }

    for (const inkToken of CANVAS_INK) {
      for (const lineToken of CANVAS_LINES) {
        const ink = resolveToken(tokens[inkToken], tokens);
        const line = resolveToken(tokens[lineToken], tokens);
        const ratio = contrastRatio(ink, line);
        assert.ok(
          ratio >= 3,
          `${themeName}: ${inkToken} (${ink}) over ${lineToken} (${line}) is ${ratio.toFixed(2)}:1, expected >= 3:1`
        );
      }
    }
  });
}

test('Color palette 5: StrokeQuizCanvas canvas fallbacks mirror index.css tokens', () => {
  const source = read('src/components/StrokeQuizCanvas.tsx');

  for (const token of CANVAS_TOKENS) {
    const match = source.match(
      new RegExp(`readCssColor\\(\\s*'${token}'\\s*,\\s*isDark\\s*\\?\\s*'([^']+)'\\s*:\\s*'([^']+)'\\s*\\)`)
    );
    assert.ok(match, `StrokeQuizCanvas must resolve ${token} with isDark fallbacks`);
    assert.equal(
      match[1].toUpperCase(),
      resolveToken(themes.dark[token], themes.dark).toUpperCase(),
      `StrokeQuizCanvas dark fallback for ${token}`
    );
    assert.equal(
      match[2].toUpperCase(),
      resolveToken(themes.light[token], themes.light).toUpperCase(),
      `StrokeQuizCanvas light fallback for ${token}`
    );
  }
});

test('Color palette 6: OriginalReading.css --or-* fallbacks mirror light theme tokens', () => {
  const source = read('src/components/OriginalReading.css');
  const aliasMap = {
    '--or-surface': '--surface',
    '--or-surface-muted': '--surface-muted',
    '--or-ink': '--ink',
    '--or-ink-muted': '--ink-muted',
    '--or-border': '--border',
    '--or-border-strong': '--border-strong',
    '--or-divider': '--divider',
    '--or-accent': '--accent-fill',
    '--or-accent-hover': '--accent-hover',
    '--or-accent-text': '--accent-text',
    '--or-accent-soft': '--accent-soft',
    '--or-ink-on-fill': '--ink-on-fill',
    '--or-accent-pressed': '--accent-pressed',
    '--or-focus': '--focus-ring',
    '--or-danger-text': '--danger-text',
    '--or-danger-soft': '--danger-soft',
    '--or-amber-text': '--amber-text',
    '--or-amber-soft': '--amber-soft',
  };

  for (const [alias, token] of Object.entries(aliasMap)) {
    const match = source.match(
      new RegExp(`${alias}\\s*:\\s*var\\(\\s*${token}\\s*,\\s*(#[0-9a-fA-F]{6})\\s*\\)`)
    );
    assert.ok(match, `OriginalReading.css must declare ${alias} with ${token} and a hex fallback`);
    assert.equal(
      match[1].toUpperCase(),
      resolveToken(themes.light[token], themes.light).toUpperCase(),
      `OriginalReading.css fallback for ${alias} (${token})`
    );
  }
});

function collectSourceFiles(dir, extension) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = `${dir}/${entry.name}`;
    if (entry.isDirectory()) files.push(...collectSourceFiles(full, extension));
    else if (entry.name.endsWith(extension)) files.push(full);
  }
  return files;
}

test('Color palette 7: no hard-coded white text or opacity-dimmed writing grids in components', () => {
  const srcRoot = new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  const tsxFiles = collectSourceFiles(srcRoot.replace(/\\/g, '/'), '.tsx');

  assert.ok(tsxFiles.length > 20, 'Expected to scan the full src tree');

  for (const file of tsxFiles) {
    const source = readFileSync(file, 'utf8');
    assert.ok(
      !/\b(text|bg|border)-white\b/.test(source),
      `${file} must not use hard-coded white utilities; use --ink-on-fill or surface tokens`
    );
    assert.ok(
      !/hover:brightness-|active:brightness-/.test(source),
      `${file} must not use brightness filter hacks for hover/active states`
    );
  }

  const writingSurfaceFiles = [
    'src/components/StrokeQuizCanvas.tsx',
    'src/components/GuidedTraceStep.tsx',
    'src/pages/HanziLabPage.tsx',
    'src/components/GuidedBuildStep.tsx',
  ];
  for (const rel of writingSurfaceFiles) {
    assert.ok(
      !read(rel).includes('opacity-45'),
      `${rel} must not dim the writing grid with opacity-45; grid contrast comes from --canvas-grid`
    );
  }
});

test('Color palette 8: active spoken word uses the gold reader-running-box in both themes', () => {
  const ruleStart = css.indexOf('.reader-running-box {');
  assert.ok(ruleStart !== -1, 'index.css must declare .reader-running-box');
  const rule = css.slice(ruleStart, css.indexOf('}', ruleStart));

  assert.ok(rule.includes('var(--mastery-gold'), '.reader-running-box must use mastery-gold tokens');
  assert.ok(rule.includes('background'), '.reader-running-box must paint a soft background');
  assert.ok(
    !css.includes('.dark .reader-running-box'),
    'index.css must not override .reader-running-box with a separate dark-theme rule'
  );
});

const LEGACY_PALETTE_HEXES = [
  '#172433',
  '#264F86',
  '#111820',
  '#18222C',
  '#222F3A',
  '#E4EBF6',
  '#005DC0',
  '#AE372C',
  '#186951',
  '#982339',
];
const LEGACY_COLD_SHADOW = /rgba?\(\s*23[ ,]+36[ ,]+51\b/i;

for (const [themeName, tokens] of Object.entries(themes)) {
  test(`Color palette 9 (${themeName}): accent hover/active states are visually distinct from the base fill`, () => {
    const fill = resolveToken(tokens['--accent-fill'], tokens).toUpperCase();
    const hover = resolveToken(tokens['--accent-hover'], tokens).toUpperCase();
    const pressed = resolveToken(tokens['--accent-pressed'], tokens).toUpperCase();

    assert.notEqual(hover, fill, `${themeName}: --accent-hover must differ from --accent-fill`);
    assert.notEqual(pressed, hover, `${themeName}: --accent-pressed must differ from --accent-hover`);
    assert.notEqual(pressed, fill, `${themeName}: --accent-pressed must differ from --accent-fill`);
  });
}

test('Color palette 10: no legacy palette hexes or cold shadows remain in the stylesheets', () => {
  const stylesheetFiles = [
    'src/index.css',
    'src/components/OriginalReading.css',
    'src/components/LessonStudio.css',
  ];

  for (const rel of stylesheetFiles) {
    const source = read(rel);
    const upper = source.toUpperCase();
    for (const legacy of LEGACY_PALETTE_HEXES) {
      assert.ok(
        !upper.includes(legacy),
        `${rel} must not contain legacy palette value ${legacy}`
      );
    }
    assert.ok(
      !LEGACY_COLD_SHADOW.test(source),
      `${rel} must not contain cold rgb(23 36 51 ...) shadows; use warm --shadow-* tokens`
    );
  }
});

test('Color palette 11: no legacy palette values or cold shadows remain anywhere in src (excluding src/data)', () => {
  const srcRoot = new URL('../src', import.meta.url).pathname
    .replace(/^\/([A-Za-z]:)/, '$1')
    .replace(/\\/g, '/');
  const sourceFiles = ['.css', '.ts', '.tsx']
    .flatMap((extension) => collectSourceFiles(srcRoot, extension))
    .filter((file) => !file.replace(/\\/g, '/').includes('/src/data/'));

  assert.ok(sourceFiles.length > 50, 'Expected to scan the full src tree');

  for (const file of sourceFiles) {
    const source = readFileSync(file, 'utf8');
    const upper = source.toUpperCase();
    for (const legacy of LEGACY_PALETTE_HEXES) {
      assert.ok(
        !upper.includes(legacy),
        `${file} must not contain legacy palette value ${legacy}`
      );
    }
    assert.ok(
      !LEGACY_COLD_SHADOW.test(source),
      `${file} must not contain cold rgb(23 36 51 ...) shadows; use warm --shadow-* tokens`
    );
  }
});

test('Color palette 12: StudyStepRow recommended CTA uses --accent-fill and keeps volume-themed cues', () => {
  const source = read('src/components/study/StudyStepRow.tsx');
  const ctaMatch = source.match(/const ctaClass = recommended\s*\?\s*'([^']+)'/);

  assert.ok(ctaMatch, 'StudyStepRow must declare a recommended ctaClass branch');
  assert.equal(
    ctaMatch[1],
    'bg-[var(--accent-fill)] text-[var(--ink-on-fill)]',
    'Recommended row CTA must use --accent-fill with --ink-on-fill'
  );
  assert.ok(
    source.includes('rounded-r-full bg-[var(--step-accent)]'),
    'Recommended row must keep its volume-colored left rule'
  );
  assert.ok(
    source.includes("'border-[var(--step-accent)] bg-[var(--surface)] hover:border-[var(--step-accent-fill)]'"),
    'Recommended row must keep its volume-colored border'
  );
  assert.ok(
    /bg-\[var\(--step-accent-soft\)\][^>]*text-\[var\(--step-accent-text\)\][^>]*>\s*Next\s*</.test(
      source
    ),
    'Recommended row Next badge must keep the volume-soft tokens'
  );
});

test('Color palette 13: StudioSidebar active navigation uses --accent for its left rule', () => {
  const source = read('src/components/shell/StudioSidebar.tsx');

  assert.ok(
    source.includes('before:bg-[var(--accent)]'),
    'Active navigation item must paint its 3px left rule with --accent'
  );
  assert.ok(
    !source.includes('before:bg-[var(--accent-fill)]'),
    'Active navigation left rule must not use --accent-fill'
  );
  assert.ok(
    source.includes('bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold'),
    'Active navigation item must keep --surface-selected and --accent-text'
  );
});
