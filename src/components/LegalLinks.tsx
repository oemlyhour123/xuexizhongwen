import { LEGAL_DOCUMENTS, LEGAL_PATHS } from '../content/legal.ts';

export interface LegalLinksProps {
  className?: string;
}

/**
 * Footer links to the public, crawlable legal pages served at /privacy and
 * /terms. Plain anchors intentionally trigger a full navigation so the static
 * HTML documents load directly (and so Google OAuth verification can find the
 * same URLs linked from the homepage).
 */
export function LegalLinks({ className = '' }: LegalLinksProps) {
  const linkClass =
    'inline-flex items-center min-h-[44px] px-1 rounded-[8px] text-xs font-medium text-[var(--ink-muted)] underline decoration-[color-mix(in_srgb,currentColor_45%,transparent)] underline-offset-[3px] transition-colors hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]';

  return (
    <nav aria-label="Legal" className={`flex flex-wrap items-center gap-x-2 gap-y-0 ${className}`}>
      <a href={LEGAL_PATHS.privacy} className={linkClass}>
        {LEGAL_DOCUMENTS.privacy.shortLabel}
      </a>
      <span aria-hidden="true" className="text-xs text-[var(--ink-muted)]">
        ·
      </span>
      <a href={LEGAL_PATHS.terms} className={linkClass}>
        {LEGAL_DOCUMENTS.terms.shortLabel}
      </a>
    </nav>
  );
}
