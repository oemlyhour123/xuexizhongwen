import type { ReactNode } from 'react';
import type { ScriptMode } from '../../lib/scriptConverter.ts';

export type UnitMotifNumber = 1 | 2 | 3 | 4;

export interface UnitMotifMeta {
  unit: UnitMotifNumber;
  zh: string;
  zhTrad: string;
  pinyin: string;
  en: string;
  meaning: string;
  note: string;
}

/** 四君子 (Four Gentlemen) motif metadata — one motif per unit, 1–4. */
export const UNIT_MOTIF_META: Record<UnitMotifNumber, UnitMotifMeta> = {
  1: {
    unit: 1,
    zh: '梅',
    zhTrad: '梅',
    pinyin: 'Méi',
    en: 'Plum blossom',
    meaning: 'Perseverance',
    note: 'Plum blossom (梅), one of the Four Gentlemen (四君子), traditionally represents perseverance through winter.',
  },
  2: {
    unit: 2,
    zh: '兰',
    zhTrad: '蘭',
    pinyin: 'Lán',
    en: 'Orchid',
    meaning: 'Quiet refinement',
    note: 'Orchid (兰), one of the Four Gentlemen, traditionally suggests quiet refinement and modesty.',
  },
  3: {
    unit: 3,
    zh: '竹',
    zhTrad: '竹',
    pinyin: 'Zhú',
    en: 'Bamboo',
    meaning: 'Integrity and resilience',
    note: 'Bamboo (竹), one of the Four Gentlemen, traditionally stands for integrity and resilience.',
  },
  4: {
    unit: 4,
    zh: '菊',
    zhTrad: '菊',
    pinyin: 'Jú',
    en: 'Chrysanthemum',
    meaning: 'Composure and reflection',
    note: 'Chrysanthemum (菊), one of the Four Gentlemen, traditionally evokes composure and reflection.',
  },
};

const PETALS = (cx: number, cy: number): ReactNode => (
  <>
    <circle cx={cx} cy={cy - 3.2} r="2.1" />
    <circle cx={cx + 3} cy={cy - 1} r="2.1" />
    <circle cx={cx + 1.9} cy={cy + 2.6} r="2.1" />
    <circle cx={cx - 1.9} cy={cy + 2.6} r="2.1" />
    <circle cx={cx - 3} cy={cy - 1} r="2.1" />
    <circle cx={cx} cy={cy} r="0.9" fill="currentColor" stroke="none" />
  </>
);

function MotifArt({ unit }: { unit: UnitMotifNumber }) {
  switch (unit) {
    case 1:
      return (
        <>
          <path d="M6 44c8-4 13-11 17-19 3-5 8-10 15-13" />
          {PETALS(16, 36)}
          {PETALS(30, 19)}
          <circle cx="38" cy="12" r="2" />
        </>
      );
    case 2:
      return (
        <>
          <path d="M24 43c-1-10-6-19-15-26M24 43c1-13 4-24 11-33M24 43c-5-7-11-11-18-12M24 43c5-6 11-9 18-10" />
          <path d="M25 43c0-11 3-20 8-28" />
          <circle cx="33" cy="15" r="2.2" />
          <circle cx="37" cy="18" r="1.9" />
          <circle cx="30" cy="20" r="1.7" />
          <circle cx="33" cy="15" r="0.8" fill="currentColor" stroke="none" />
        </>
      );
    case 3:
      return (
        <>
          <path d="M17 44V33M17 29V18M17 14V4M30 44V35M30 31V21M30 17V8" />
          <path d="M13 29h8M13 14h8M26 31h8M26 17h8" />
          <path d="M17 14c5-4 10-6 16-6-4 5-9 7-16 6ZM30 21c-5-3-9-4-14-4 3 4 8 6 14 4Z" />
          <path d="M17 4c4 1 8 3 10 7-4-1-8-3-10-7ZM30 8c4-1 8-1 11 1-4 2-8 2-11-1Z" />
        </>
      );
    case 4:
      return (
        <>
          <path d="M24 44V26" />
          <path d="M24 39c-5 0-9-2-12-6 5-1 9 1 12 6ZM24 35c5-1 9-3 11-7-5 0-9 2-11 7Z" />
          <circle cx="31" cy="16" r="2.7" />
          <circle cx="28.95" cy="20.95" r="2.7" />
          <circle cx="24" cy="23" r="2.7" />
          <circle cx="19.05" cy="20.95" r="2.7" />
          <circle cx="17" cy="16" r="2.7" />
          <circle cx="19.05" cy="11.05" r="2.7" />
          <circle cx="24" cy="9" r="2.7" />
          <circle cx="28.95" cy="11.05" r="2.7" />
          <circle cx="27.4" cy="16" r="2.1" />
          <circle cx="24" cy="19.4" r="2.1" />
          <circle cx="20.6" cy="16" r="2.1" />
          <circle cx="24" cy="12.6" r="2.1" />
          <circle cx="24" cy="16" r="1.4" fill="currentColor" stroke="none" />
        </>
      );
  }
}

export interface UnitMotifProps {
  /** Unit 1–4: 梅 plum, 兰 orchid, 竹 bamboo, 菊 chrysanthemum. */
  unit: UnitMotifNumber;
  className?: string;
  /** When true, renders an accessible disclosure with the factual motif meaning. */
  showNoteToggle?: boolean;
  scriptMode?: ScriptMode;
}

/**
 * Lightweight inline 四君子 unit motif. Decorative by default (aria-hidden,
 * focusable="false"), zero animation, zero network requests.
 */
export function UnitMotif({
  unit,
  className = '',
  showNoteToggle = false,
  scriptMode = 'simplified',
}: UnitMotifProps) {
  const meta = UNIT_MOTIF_META[unit];
  const isTraditional = scriptMode === 'traditional';
  const zh = isTraditional ? meta.zhTrad : meta.zh;
  const zhLang = isTraditional ? 'zh-Hant' : 'zh-Hans';

  const art = (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={`h-7 w-7 shrink-0 text-[var(--ink-muted)] ${showNoteToggle ? '' : className}`}
    >
      <MotifArt unit={unit} />
    </svg>
  );

  if (!showNoteToggle) return art;

  return (
    <span className={`inline-flex flex-wrap items-start gap-x-2 gap-y-1 ${className}`}>
      {art}
      <details className="min-w-0 text-xs leading-snug text-[var(--ink-muted)]">
        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-sm text-xs text-[var(--ink-secondary-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
          <span lang={zhLang} className="font-songti tracking-normal">
            {zh}
          </span>
          <span lang="zh-Latn" className="font-pinyin tracking-normal">
            {meta.pinyin}
          </span>
          <span>· {meta.meaning}</span>
        </summary>
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--ink-muted)]">{meta.note}</p>
      </details>
    </span>
  );
}
