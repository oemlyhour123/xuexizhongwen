import { useEffect } from 'react';
import { LegalLinks } from '../components/LegalLinks.tsx';
import {
  LEGAL_DOCUMENTS,
  getLegalDocumentKind,
  type LegalDocumentKind,
  type LegalSection,
} from '../content/legal.ts';

function renderEmailLinked(text: string) {
  const match = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(text);
  if (!match || match.index === undefined) return text;
  const email = match[0];
  return (
    <>
      {text.slice(0, match.index)}
      <a
        href={`mailto:${email}`}
        className="font-medium text-[var(--accent-text)] underline underline-offset-[3px] rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
      >
        {email}
      </a>
      {text.slice(match.index + email.length)}
    </>
  );
}

function LegalSectionBlock({ section, index }: { section: LegalSection; index: number }) {
  return (
    <section
      aria-labelledby={`legal-${section.id}`}
      className="mt-8 border-t border-[color-mix(in_srgb,var(--divider)_55%,transparent)] pt-7 first:mt-6"
    >
      <h2
        id={`legal-${section.id}`}
        className="flex items-baseline gap-2.5 text-xl font-semibold leading-snug text-[var(--ink)]"
        style={{ fontFamily: 'var(--font-editorial)' }}
      >
        <span
          aria-hidden="true"
          className="shrink-0 text-xs font-semibold tracking-[0.06em] text-[var(--accent-text)]"
          style={{ fontFamily: 'var(--font-ui)' }}
        >
          {String(index + 1).padStart(2, '0')}
        </span>
        <span>{section.heading}</span>
      </h2>
      {section.paragraphs?.map((text) => (
        <p key={text} className="mt-3 text-[0.9375rem] leading-7 text-[var(--ink-secondary-text)]">
          {renderEmailLinked(text)}
        </p>
      ))}
      {section.bullets?.length ? (
        <ul className="mt-3 list-disc space-y-2 pl-5 text-[0.9375rem] leading-7 text-[var(--ink-secondary-text)] marker:text-[var(--accent-text)]">
          {section.bullets.map((item) => (
            <li key={item}>{renderEmailLinked(item)}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/**
 * In-app renderer for /privacy and /terms. The canonical public documents are
 * the static HTML files generated from the same content module, but rendering
 * them here too guarantees that a navigation served from an older service
 * worker's index.html fallback still shows the legal text instead of the app.
 */
export default function LegalPage({ kind }: { kind: LegalDocumentKind }) {
  const documentContent = LEGAL_DOCUMENTS[kind];

  useEffect(() => {
    document.title = `${documentContent.title} · Zhongwen Studio`;
    window.scrollTo(0, 0);
  }, [documentContent.title]);

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--ink)]">
      <header className="border-b border-[var(--divider)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-[820px] flex-wrap items-center justify-between gap-4 px-5 py-3">
          <a
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2.5 rounded-[8px] font-semibold tracking-[0.01em] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <span
              aria-hidden="true"
              className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[6px] bg-[var(--seal-fill)] text-[17px] leading-none text-[var(--ink-on-fill)]"
              style={{ fontFamily: 'var(--font-editorial)' }}
            >
              中
            </span>
            <span>Zhongwen Studio</span>
          </a>
          <a
            href="/"
            className="inline-flex min-h-[44px] items-center rounded-[8px] px-1 text-sm font-medium text-[var(--accent-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            ← Back to the study studio
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-[820px] px-5 pb-14 pt-10">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent-text)]">
          Zhongwen Studio · Legal
        </p>
        <h1
          className="mt-2 text-[clamp(1.9rem,5vw,2.6rem)] font-semibold leading-tight text-[var(--ink)]"
          style={{ fontFamily: 'var(--font-editorial)' }}
        >
          {documentContent.title}
        </h1>
        <p className="mt-3.5 text-sm text-[var(--ink-muted)]">
          Effective date: <time dateTime="2026-12-30">{documentContent.effectiveDate}</time>
        </p>

        <article
          aria-label={documentContent.title}
          className="mt-8 rounded-[14px] border border-[var(--divider)] bg-[var(--surface)] p-5 sm:p-10"
        >
          <div className="space-y-4">
            {documentContent.intro.map((text) => (
              <p
                key={text}
                className="text-[1.0625rem] leading-7 text-[var(--ink-secondary-text)]"
              >
                {renderEmailLinked(text)}
              </p>
            ))}
          </div>
          {documentContent.sections.map((section, index) => (
            <LegalSectionBlock key={section.id} section={section} index={index} />
          ))}
        </article>
      </main>

      <footer className="mx-auto flex max-w-[820px] flex-wrap items-center justify-between gap-3 px-5 pb-12 text-[0.8125rem] text-[var(--ink-muted)]">
        <span>© 2026 Zhongwen Studio · Local-first Mandarin study for Zhongwen Books 1–5</span>
        <LegalLinks />
      </footer>
    </div>
  );
}

export { getLegalDocumentKind };
