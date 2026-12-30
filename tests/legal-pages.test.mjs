import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderLegalHtml } from '../scripts/generate-legal-pages.mjs';
import {
  CONTACT_EMAIL,
  LEGAL_DOCUMENTS,
  LEGAL_PATHS,
  SITE_ORIGIN,
  getLegalDocumentKind,
} from '../src/content/legal.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const read = (rel) => readFileSync(path.join(rootDir, rel), 'utf8');

test('legal static pages are committed and in sync with src/content/legal.ts', () => {
  for (const kind of ['privacy', 'terms']) {
    const file = `public/${kind}.html`;
    const written = read(file);
    assert.equal(
      written,
      renderLegalHtml(kind),
      `${file} is stale — run \`npm run generate:legal\` after editing src/content/legal.ts`
    );
  }
});

test('legal static pages are crawlable, self-contained documents with canonical URLs', () => {
  for (const kind of ['privacy', 'terms']) {
    const html = read(`public/${kind}.html`);
    const doc = LEGAL_DOCUMENTS[kind];
    assert.match(html, /^<!doctype html>/i, `${kind}.html must declare doctype`);
    assert.match(html, /<html lang="en">/, `${kind}.html must declare language`);
    assert.ok(html.includes(`<title>${doc.title} · Zhongwen Studio</title>`), `${kind}.html title`);
    assert.ok(
      html.includes(`<link rel="canonical" href="${SITE_ORIGIN}${LEGAL_PATHS[kind]}" />`),
      `${kind}.html canonical must match the public URL`
    );
    assert.ok(html.includes('<meta name="robots" content="index, follow" />'));
    assert.ok(html.includes(`<h1>${doc.title}</h1>`));
    assert.ok(html.includes(doc.effectiveDate), `${kind}.html must show the effective date`);
    assert.ok(!/<script\b/i.test(html), `${kind}.html must not require JavaScript`);
    assert.ok(
      !/fonts\.googleapis|fonts\.gstatic|googletagmanager|google-analytics/i.test(html),
      `${kind}.html must not embed trackers or third-party font requests`
    );
    assert.ok(
      html.includes(`href="${LEGAL_PATHS.privacy}"`) &&
        html.includes(`href="${LEGAL_PATHS.terms}"`),
      `${kind}.html must cross-link Privacy Policy and Terms of Service`
    );
  }
  assert.equal(LEGAL_PATHS.privacy, '/privacy');
  assert.equal(LEGAL_PATHS.terms, '/terms');
  assert.equal(SITE_ORIGIN, 'https://xuexizhongwen-gilt.vercel.app');
});

test('privacy policy carries the Google OAuth Limited Use disclosure and accurate data map', () => {
  const html = read('public/privacy.html');
  const required = [
    'Google API Services User Data Policy',
    'including the Limited Use requirements',
    'openid, email, and profile scopes',
    'does not request access to Gmail, Google Drive, Google Contacts, Google Calendar',
    'study_records',
    'prereq_status',
    'review_logs',
    'zaoju_entries',
    'quiz_attempts',
    'item_flags',
    'user_settings',
    'aiApiKey',
    'aiEndpoint',
    'syncPassword',
    'syncEndpoint',
    'syncUsername',
    'shadowingClips',
    'Row-Level Security',
    'does not sell, rent, or share personal information for marketing purposes',
    'Guest Mode',
    CONTACT_EMAIL,
  ];
  for (const needle of required) {
    assert.ok(html.includes(needle), `privacy.html must disclose ${JSON.stringify(needle)}`);
  }
  assert.ok(
    html.includes(`href="mailto:${CONTACT_EMAIL}"`),
    'privacy.html must provide a clickable contact email'
  );
  assert.ok(
    !/we (?:may )?sell your personal information/i.test(html),
    'privacy.html must not contradict its no-sale position'
  );
});

test('terms of service covers acceptance, acceptable use, independence, and disclaimers', () => {
  const html = read('public/terms.html');
  const required = [
    LEGAL_DOCUMENTS.terms.title,
    'not affiliated with or endorsed by Google or any textbook publisher',
    'Acceptable use',
    'Educational content disclaimer',
    'Disclaimers and limitation of liability',
    'Governing law',
    'You may stop using the Service at any time',
    CONTACT_EMAIL,
  ];
  for (const needle of required) {
    assert.ok(html.includes(needle), `terms.html must include ${JSON.stringify(needle)}`);
  }
});

test('vercel.json serves static /privacy and /terms without swallowing SPA routes', () => {
  // Note: `cleanUrls: true` must NOT be set — it breaks the SPA catch-all rewrite
  // to /index.html (deep links such as /b5/lesson/2 and /auth/callback 404).
  const vercel = JSON.parse(read('vercel.json'));
  assert.equal(vercel.cleanUrls, undefined, 'cleanUrls must stay unset to keep SPA deep links working');
  const [spaRewrite, privacyRewrite, termsRewrite] = vercel.rewrites;
  assert.equal(spaRewrite.destination, '/index.html');
  for (const excluded of ['assets/', 'api/', 'sw\\.js', 'manifest\\.webmanifest', 'icon\\.svg']) {
    assert.ok(
      spaRewrite.source.includes(excluded),
      `SPA rewrite must keep excluding ${excluded}`
    );
  }
  assert.ok(
    spaRewrite.source.includes('privacy(?:\\.html)?$') &&
      spaRewrite.source.includes('terms(?:\\.html)?$'),
    'SPA rewrite must not swallow /privacy or /terms (and their .html files)'
  );
  assert.deepEqual(privacyRewrite, { source: '/privacy', destination: '/privacy.html' });
  assert.deepEqual(termsRewrite, { source: '/terms', destination: '/terms.html' });
  assert.ok(read('public/privacy.html').length > 5000, 'public/privacy.html must be the static document');
  assert.ok(read('public/terms.html').length > 5000, 'public/terms.html must be the static document');
});

test('PWA service-worker fallback excludes /privacy and /terms navigations', () => {
  const vite = read('vite.config.ts');
  assert.ok(vite.includes('/^\\/privacy(\\/|$|\\.html)/'), 'denylist must exclude /privacy');
  assert.ok(vite.includes('/^\\/terms(\\/|$|\\.html)/'), 'denylist must exclude /terms');
});

test('getLegalDocumentKind recognizes legal routes and ignores app routes', () => {
  assert.equal(getLegalDocumentKind('/privacy'), 'privacy');
  assert.equal(getLegalDocumentKind('/privacy/'), 'privacy');
  assert.equal(getLegalDocumentKind('/privacy.html'), 'privacy');
  assert.equal(getLegalDocumentKind('/PRIVACY'), 'privacy');
  assert.equal(getLegalDocumentKind('/terms'), 'terms');
  assert.equal(getLegalDocumentKind('/terms/'), 'terms');
  assert.equal(getLegalDocumentKind('/terms.html'), 'terms');
  assert.equal(getLegalDocumentKind('/'), null);
  assert.equal(getLegalDocumentKind('/books'), null);
  assert.equal(getLegalDocumentKind('/b5/lesson/2'), null);
  assert.equal(getLegalDocumentKind('/privacy-policy'), null);
  assert.equal(getLegalDocumentKind('/terms2'), null);
});

test('SPA legal fallback and homepage links are wired without heavy dependencies', () => {
  const main = read('src/main.tsx');
  assert.ok(main.includes('getLegalDocumentKind(window.location.pathname)'));
  assert.ok(main.includes('<LegalPage kind={legalKind} />'));
  assert.ok(main.includes('prefers-color-scheme: dark'), 'fallback respects OS dark mode');

  const links = read('src/components/LegalLinks.tsx');
  assert.ok(links.includes('href={LEGAL_PATHS.privacy}'));
  assert.ok(links.includes('href={LEGAL_PATHS.terms}'));
  assert.ok(links.includes('LEGAL_DOCUMENTS.privacy.shortLabel'));
  assert.ok(links.includes('LEGAL_DOCUMENTS.terms.shortLabel'));

  const legalPage = read('src/pages/LegalPage.tsx');
  assert.ok(legalPage.includes("from '../content/legal.ts'"));
  assert.ok(legalPage.includes('LEGAL_DOCUMENTS[kind]'));
  assert.ok(!/supabaseSync|@supabase\/supabase-js|\/db\.ts/.test(legalPage), 'legal page stays standalone');

  for (const [file, label] of [
    ['src/pages/BookSelectionPage.tsx', 'Book chooser home'],
    ['src/pages/Dashboard.tsx', 'Studio dashboard home'],
    ['src/components/shell/SettingsPanel.tsx', 'Settings panel'],
  ]) {
    const source = read(file);
    assert.ok(source.includes("import { LegalLinks } from"), `${label} must import LegalLinks`);
    assert.ok(source.includes('<LegalLinks />'), `${label} must render LegalLinks`);
  }
  assert.ok(
    read('src/pages/BookSelectionPage.tsx').includes('Guest mode works without an account'),
    'chooser footer should explain the local-first privacy posture'
  );
});
