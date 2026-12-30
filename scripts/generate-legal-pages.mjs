/**
 * Generates the crawlable, zero-JavaScript legal pages required for Google
 * OAuth verification:
 *   public/privacy.html  -> served at /privacy (vercel.json rewrite)
 *   public/terms.html    -> served at /terms   (vercel.json rewrite)
 *
 * Content comes from src/content/legal.ts so the static pages and the in-app
 * LegalPage component can never drift apart. Run with `npm run generate:legal`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CONTACT_EMAIL,
  LEGAL_DOCUMENTS,
  LEGAL_PATHS,
  SITE_ORIGIN,
} from '../src/content/legal.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const escapeHtml = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Escape text for HTML, then turn the contact email into a mailto link. */
function richText(value) {
  return escapeHtml(value).replace(
    new RegExp(escapeRegExp(CONTACT_EMAIL), 'g'),
    `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`
  );
}

function renderSection(section, index) {
  const paragraphs = (section.paragraphs ?? [])
    .map((text) => `        <p>${richText(text)}</p>`)
    .join('\n');
  const bullets = section.bullets?.length
    ? [
        '        <ul>',
        ...section.bullets.map((item) => `          <li>${richText(item)}</li>`),
        '        </ul>',
      ].join('\n')
    : '';
  const number = String(index + 1).padStart(2, '0');

  return [
    `      <section aria-labelledby="${section.id}">`,
    `        <h2 id="${section.id}"><span class="num" aria-hidden="true">${number}</span>${escapeHtml(section.heading)}</h2>`,
    paragraphs,
    bullets,
    '      </section>',
  ]
    .filter(Boolean)
    .join('\n');
}

const STYLES = /* css */ `
:root {
  color-scheme: light;
  --bg: #FAF7F2;
  --surface: #FFFDF7;
  --surface-muted: #EFE9DD;
  --ink: #26251F;
  --ink-secondary: #46443B;
  --ink-muted: #5C594F;
  --divider: #827C71;
  --accent-text: #17494E;
  --accent-fill: #24595F;
  --accent-soft: #DDEBE9;
  --seal-fill: #A23828;
  --ink-on-fill: #FFFFFF;
  --focus-ring: #005D67;
  --font-ui: -apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", Inter, "PingFang SC", "Microsoft YaHei", sans-serif;
  --font-editorial: "Noto Serif SC", "Songti SC", STSong, SimSun, Georgia, serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --bg: #191A17;
    --surface: #22231F;
    --surface-muted: #30312B;
    --ink: #F7F1E5;
    --ink-secondary: #DCD6C8;
    --ink-muted: #BFB9AC;
    --divider: #918C80;
    --accent-text: #A9DEDB;
    --accent-fill: #81BDBA;
    --accent-soft: #263E3E;
    --seal-fill: #F08F76;
    --ink-on-fill: #181B18;
    --focus-ring: #8ADBD7;
  }
}
*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-ui);
  font-size: 16px;
  line-height: 1.7;
}
a { color: var(--accent-text); text-decoration-thickness: 1px; text-underline-offset: 3px; }
a:hover { color: var(--ink); }
a:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: 4px; }
.site-header {
  border-bottom: 1px solid var(--divider);
  background: var(--surface);
}
.site-header__inner {
  max-width: 820px;
  margin: 0 auto;
  padding: 0.85rem 1.25rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}
.brand {
  display: inline-flex;
  align-items: center;
  gap: 0.65rem;
  min-height: 44px;
  color: var(--ink);
  text-decoration: none;
  font-weight: 600;
  letter-spacing: 0.01em;
}
.seal {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 6px;
  background: var(--seal-fill);
  color: var(--ink-on-fill);
  font-family: var(--font-editorial);
  font-size: 17px;
  line-height: 1;
  flex: none;
}
.back-link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 0.25rem;
  font-size: 0.875rem;
  font-weight: 500;
  text-decoration: none;
}
main {
  max-width: 820px;
  margin: 0 auto;
  padding: 2.5rem 1.25rem 3.5rem;
}
.eyebrow {
  margin: 0;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--accent-text);
}
h1 {
  margin: 0.45rem 0 0;
  font-family: var(--font-editorial);
  font-size: clamp(1.9rem, 5vw, 2.6rem);
  line-height: 1.2;
  font-weight: 600;
  letter-spacing: 0.005em;
}
.meta {
  margin: 0.9rem 0 0;
  font-size: 0.875rem;
  color: var(--ink-muted);
}
.doc {
  margin-top: 2rem;
  padding: clamp(1.25rem, 4vw, 2.5rem);
  background: var(--surface);
  border: 1px solid var(--divider);
  border-radius: 14px;
}
.intro p {
  margin: 0 0 1rem;
  font-size: 1.0625rem;
  color: var(--ink-secondary);
}
.doc section {
  margin-top: 2rem;
  padding-top: 1.75rem;
  border-top: 1px solid color-mix(in srgb, var(--divider) 55%, transparent);
}
.doc section:first-of-type { margin-top: 1.5rem; }
h2 {
  display: flex;
  align-items: baseline;
  gap: 0.65rem;
  margin: 0 0 0.75rem;
  font-family: var(--font-editorial);
  font-size: 1.25rem;
  line-height: 1.35;
  font-weight: 600;
}
.num {
  flex: none;
  font-family: var(--font-ui);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--accent-text);
}
p { margin: 0 0 0.85rem; color: var(--ink-secondary); }
p:last-child { margin-bottom: 0; }
ul { margin: 0.35rem 0 0.85rem; padding-left: 1.25rem; color: var(--ink-secondary); }
li { margin: 0.35rem 0; }
li::marker { color: var(--accent-text); }
.doc-footer {
  max-width: 820px;
  margin: 0 auto;
  padding: 0 1.25rem 3rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1.25rem;
  font-size: 0.8125rem;
  color: var(--ink-muted);
}
.legal-links { display: inline-flex; flex-wrap: wrap; gap: 0.25rem 1.1rem; }
.legal-links a { display: inline-flex; align-items: center; min-height: 44px; font-weight: 500; }
@media print {
  .site-header, .doc-footer { display: none; }
  body { background: #FFFFFF; }
  .doc { border: none; padding: 0; }
}
`;

export function renderLegalHtml(kind) {
  const doc = LEGAL_DOCUMENTS[kind];
  if (!doc) throw new Error(`Unknown legal document: ${kind}`);
  const canonicalUrl = `${SITE_ORIGIN}${LEGAL_PATHS[kind]}`;
  const otherKind = kind === 'privacy' ? 'terms' : 'privacy';
  const otherPath = LEGAL_PATHS[otherKind];
  const otherLabel = LEGAL_DOCUMENTS[otherKind].shortLabel;

  const intro = doc.intro.map((text) => `        <p>${richText(text)}</p>`).join('\n');
  const sections = doc.sections.map(renderSection).join('\n');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light dark" />
    <meta name="theme-color" content="#FAF7F2" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#191A17" media="(prefers-color-scheme: dark)" />
    <title>${escapeHtml(doc.title)} · Zhongwen Studio</title>
    <meta name="description" content="${escapeHtml(doc.metaDescription)}" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${canonicalUrl}" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Zhongwen Studio" />
    <meta property="og:title" content="${escapeHtml(doc.title)} · Zhongwen Studio" />
    <meta property="og:description" content="${escapeHtml(doc.metaDescription)}" />
    <meta property="og:url" content="${canonicalUrl}" />
    <style>${STYLES}</style>
  </head>
  <body>
    <header class="site-header">
      <div class="site-header__inner">
        <a class="brand" href="/">
          <span class="seal" aria-hidden="true">中</span>
          <span>Zhongwen Studio</span>
        </a>
        <a class="back-link" href="/">← Back to the study studio</a>
      </div>
    </header>

    <main>
      <p class="eyebrow">Zhongwen Studio · Legal</p>
      <h1>${escapeHtml(doc.title)}</h1>
      <p class="meta">Effective date: <time datetime="2026-12-30">${escapeHtml(doc.effectiveDate)}</time></p>

      <article class="doc" aria-label="${escapeHtml(doc.title)}">
        <div class="intro">
${intro}
        </div>
${sections}
      </article>
    </main>

    <footer class="doc-footer">
      <span>© 2026 Zhongwen Studio · Local-first Mandarin study for Zhongwen Books 1–5</span>
      <nav class="legal-links" aria-label="Legal documents">
        <a href="${LEGAL_PATHS.privacy}"${kind === 'privacy' ? ' aria-current="page"' : ''}>Privacy Policy</a>
        <a href="${LEGAL_PATHS.terms}"${kind === 'terms' ? ' aria-current="page"' : ''}>Terms of Service</a>
        <a href="/">Open the app</a>
      </nav>
    </footer>
  </body>
</html>
`;
}

export function generateLegalPages(rootDir = ROOT_DIR) {
  const publicDir = path.join(rootDir, 'public');
  mkdirSync(publicDir, { recursive: true });
  const written = [];
  for (const kind of Object.keys(LEGAL_DOCUMENTS)) {
    const filePath = path.join(publicDir, `${kind}.html`);
    writeFileSync(filePath, renderLegalHtml(kind), 'utf8');
    written.push(filePath);
  }
  return written;
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const files = generateLegalPages();
  for (const file of files) {
    console.log(`Generated ${path.relative(ROOT_DIR, file).replaceAll('\\', '/')}`);
  }
}
