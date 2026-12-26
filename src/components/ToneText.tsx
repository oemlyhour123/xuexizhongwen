import { splitMarkedSyllables } from '../lib/pinyinTools.ts';
import type { ToneNum } from '../types/curriculum.ts';

export function toneClass(tone: ToneNum, enabled: boolean): string {
  if (!enabled) return '';
  return `tone-${tone}`;
}

export function ToneColoredWord({
  text,
  tones,
  enabled = true,
  className = '',
}: {
  text: string;
  tones: ToneNum[];
  enabled?: boolean;
  className?: string;
}) {
  const chars = Array.from(text);
  let toneIdx = 0;

  return (
    <span className={className}>
      {chars.map((ch, idx) => {
        const isHan = /\p{Script=Han}/u.test(ch);
        if (!isHan) {
          return <span key={idx}>{ch}</span>;
        }
        const tone = tones[toneIdx] ?? 5;
        toneIdx += 1;
        return (
          <span key={idx} className={toneClass(tone, enabled)}>
            {ch}
          </span>
        );
      })}
    </span>
  );
}

/**
 * Renders multi-syllable Pinyin with per-syllable tone colors aligned to `tones`
 * instead of tinting the whole token with `tones[0]`.
 */
export function ToneColoredPinyin({
  pinyin,
  tones,
  text,
  enabled = true,
  className = '',
  separator = ' ',
}: {
  pinyin: string;
  tones: ToneNum[];
  text?: string;
  enabled?: boolean;
  className?: string;
  separator?: string;
}) {
  const clean = pinyin.trim();
  if (!clean) return null;
  if (!enabled || tones.length <= 1) {
    return (
      <span
        lang="zh-Latn"
        className={`font-pinyin ${enabled ? toneClass(tones[0] ?? 5, true) : ''} ${className}`.trim()}
      >
        {clean}
      </span>
    );
  }

  const expectedCount = text
    ? Array.from(text).filter((ch) => /\p{Script=Han}/u.test(ch)).length || tones.length
    : tones.length;
  const syllables = splitMarkedSyllables(clean, expectedCount);

  if (syllables.length <= 1) {
    return (
      <span lang="zh-Latn" className={`font-pinyin ${toneClass(tones[0] ?? 5, true)} ${className}`.trim()}>
        {clean}
      </span>
    );
  }

  return (
    <span lang="zh-Latn" className={`font-pinyin ${className}`.trim()}>
      {syllables.map((syl, idx) => (
        <span
          key={`${syl}-${idx}`}
          className={toneClass(tones[idx] ?? tones[tones.length - 1] ?? 5, true)}
        >
          {idx > 0 ? separator : ''}
          {syl}
        </span>
      ))}
    </span>
  );
}
