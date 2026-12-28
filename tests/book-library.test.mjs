import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { getBookVolumeMeta, ZHONGWEN_BOOK_VOLUMES } from '../src/data/bookCatalog.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const read = (rel) => readFileSync(path.join(rootDir, rel), 'utf8');

function readWebpDimensions(buf) {
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF', 'WebP must start with RIFF');
  assert.equal(buf.toString('ascii', 8, 12), 'WEBP', 'WebP must declare WEBP container');

  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') {
    assert.equal(buf[23], 0x9d, 'VP8 keyframe start code');
    assert.equal(buf[24], 0x01, 'VP8 keyframe start code');
    assert.equal(buf[25], 0x2a, 'VP8 keyframe start code');
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunk === 'VP8L') {
    assert.equal(buf[20], 0x2f, 'VP8L signature byte');
    const bits = buf.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  if (chunk === 'VP8X') {
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    return { width, height };
  }
  assert.fail(`Unsupported WebP chunk type: ${chunk}`);
}

test('Book library covers: all 5 WebP assets exist with RIFF/WEBP signatures and exact 420×588 (5:7) dimensions', () => {
  let totalBytes = 0;
  for (const book of [1, 2, 3, 4, 5]) {
    const rel = `public/covers/book-${book}.webp`;
    const file = path.join(rootDir, rel);
    assert.ok(existsSync(file), `${rel} must exist`);
    const bytes = statSync(file).size;
    assert.ok(bytes > 1024, `${rel} must be a non-empty cover asset (${bytes} bytes)`);
    totalBytes += bytes;

    const buf = readFileSync(file);
    const { width, height } = readWebpDimensions(buf);
    assert.equal(width, 420, `${rel} width must be 420px`);
    assert.equal(height, 588, `${rel} height must be 588px`);
    assert.equal(
      Math.round((width / height) * 1000),
      Math.round((5 / 7) * 1000),
      `${rel} must keep a 5:7 portrait aspect ratio`
    );
  }
  assert.ok(totalBytes < 400 * 1024, `cover bundle should stay lightweight, got ${totalBytes} bytes`);
});

test('Book catalog: every volume declares complete cover metadata', () => {
  assert.equal(ZHONGWEN_BOOK_VOLUMES.length, 5);
  const seen = new Set();
  for (const vol of ZHONGWEN_BOOK_VOLUMES) {
    assert.deepEqual(getBookVolumeMeta(vol.book), vol);
    assert.equal(vol.coverSrc, `/covers/book-${vol.book}.webp`);
    assert.ok(vol.coverAlt.includes(`Book ${vol.book}`), 'coverAlt must identify the volume');
    assert.ok(vol.coverAlt.toLowerCase().includes('cover'), 'coverAlt must describe the cover');
    assert.equal(vol.coverWidth, 420);
    assert.equal(vol.coverHeight, 588);
    assert.equal(vol.coverWidth / vol.coverHeight, 5 / 7);
    assert.ok(vol.hskBadge.length > 0, 'hskBadge must be present');
    assert.ok(vol.difficultyLabel.length > 0, 'difficultyLabel must be present');
    assert.ok(vol.difficultyLabel.includes(vol.hskBadge.replace('Studio · ', '')), 'difficultyLabel must align with HSK badge');
    assert.ok(!seen.has(vol.coverSrc), 'coverSrc must be unique per volume');
    seen.add(vol.coverSrc);
    assert.ok(existsSync(path.join(rootDir, 'public', vol.coverSrc)), `${vol.coverSrc} must exist`);
  }
});

test('BookCoverImage: lazy decoded 5:7 cover with skeleton fade-in and graceful editorial fallback', () => {
  const src = read('src/components/BookCoverImage.tsx');
  for (const needle of [
    'aspect-[5/7]',
    'loading="lazy"',
    'decoding="async"',
    'onError={() => setFailed(true)}',
    'const showFallback = !src || failed;',
    'BookCoverImageProps',
    'Skeleton',
    'shadow-[var(--shadow-book-cover)]',
  ]) {
    assert.ok(src.includes(needle), `BookCoverImage must include ${needle}`);
  }
  for (const needle of [
    'book-frame-stitched',
    'stitched?: boolean',
    'useStitchedFrame',
    "stitched ?? size === 'card'",
    'if (!useStitchedFrame) return cover;',
  ]) {
    assert.ok(src.includes(needle), `BookCoverImage must include ${needle}`);
  }
  assert.ok(!src.includes('animate-pulse'), 'BookCoverImage must not use animate-pulse');
});

test('BookSeriesShelf: cover cards with HSK badge, bottom-pinned CTA, thumbnail tabs & container-query invariants', () => {
  const shelf = read('src/components/BookSeriesShelf.tsx');

  for (const needle of [
    '@container',
    '@[840px]:grid-cols-5',
    '@[680px]:grid-cols-4',
    'BookCoverImage',
    'Continue Learning',
    'Start Learning',
    'difficultyLabel',
    'meta.hskBadge',
    'meta.coverSrc',
    'mt-auto',
    'size="thumb"',
    'size="card"',
    "role={isTabs ? 'tablist' : undefined}",
    'role="tab"',
    'handleRovingTabKeyDown',
    'tabIndex={active ? 0 : -1}',
    'role="progressbar"',
  ]) {
    assert.ok(shelf.includes(needle), `BookSeriesShelf must include ${needle}`);
  }
  assert.ok(
    !shelf.includes('md:grid-cols-5') && !shelf.includes('md:min-w-0'),
    'BookSeriesShelf must not use md: viewport breakpoints'
  );
  assert.ok(
    shelf.includes('const ctaLabel = (progress?.completed ?? 0) > 0 ? \'Continue Learning\' : \'Start Learning\';'),
    'BookSeriesShelf CTA must switch on completed progress'
  );

  for (const needle of [
    "ctaMode?: 'generic' | 'volume'",
    'suggestedBook?: ZhongwenBookNumber',
    "ctaMode = 'generic'",
    "ctaMode === 'volume'",
    'Continue ${meta.titleEn}',
    'Start ${meta.titleEn}',
    'Suggested',
    'suggestedBook === bookNum',
    'isSuggested',
  ]) {
    assert.ok(shelf.includes(needle), `BookSeriesShelf must include ${needle}`);
  }
});

test('Book cover caching configuration: Workbox /covers runtime cache & Vercel immutable headers', () => {
  const vite = read('vite.config.ts');
  const vercel = read('vercel.json');

  assert.ok(vite.includes('/^\\/covers\\//'), 'Workbox navigateFallbackDenylist must exclude /covers/');
  assert.ok(vite.includes('urlPattern: /\\/covers\\/.*\\.(?:webp|png|jpg|jpeg)$/i'), 'Workbox must cache /covers images');
  assert.ok(vite.includes("cacheName: 'covers-cache-v1'"), 'Workbox must use covers-cache-v1');
  assert.ok(vite.includes("handler: 'CacheFirst'"), 'Workbox covers rule must use CacheFirst');
  assert.ok(vercel.includes('"/covers/(.*)"'), 'Vercel must declare a /covers/* header rule');
  assert.ok(vercel.includes('public, max-age=31536000, immutable'), 'Vercel must serve covers as immutable');
});
