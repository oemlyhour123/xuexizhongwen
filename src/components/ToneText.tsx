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
