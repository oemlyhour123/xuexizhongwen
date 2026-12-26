import { MessageSquare } from 'lucide-react';
import { getWordVisualCue } from '../data/wordVisuals.ts';

export interface WordVisualCardProps {
  word: string;
  pos?: string;
  gloss?: string;
  radical?: string;
  radicalName?: string;
  hideWordText?: boolean;
  hideEnglishLabel?: boolean;
  compact?: boolean;
  className?: string;
}

const HANZI_RE = /\p{Script=Han}/gu;

function stripHanzi(text: string): string {
  return text.replace(HANZI_RE, '').replace(/\s{2,}/g, ' ').trim();
}

/**
 * Calm dual-coding visual cue. Concrete items pair one generous primary glyph
 * (40–56px) with a single concise supporting line and no redundant category
 * badge; abstract/function items display an aligned English usage frame.
 *
 * When `hideWordText` is true no Hanzi is rendered anywhere (target word,
 * radical, visual hook, or embedded examples), so card fronts never leak the
 * answer.
 */
export function WordVisualCard({
  word,
  pos,
  gloss,
  radical,
  radicalName,
  hideWordText = false,
  hideEnglishLabel = false,
  compact = false,
  className = '',
}: WordVisualCardProps) {
  const cue = getWordVisualCue(word, { pos, gloss, radical, radicalName });
  const sceneLabel = hideWordText ? stripHanzi(cue.sceneLabel) : cue.sceneLabel;

  if (cue.concreteness === 'abstract') {
    if (hideEnglishLabel) return null;
    const rawFrame = cue.grammarFrame ?? '';
    const frame = hideWordText ? stripHanzi(rawFrame) : rawFrame;
    return (
      <div
        className={`border-l-2 border-[var(--border-strong)] bg-[var(--surface-muted)]/60 rounded-r-[12px] ${
          compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
        } ${className}`}
      >
        <div className="flex items-start gap-2.5">
          <MessageSquare
            className="w-4 h-4 mt-0.5 shrink-0 text-[var(--ink-muted)]"
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-0.5 text-left">
            <div className="text-xs font-semibold text-[var(--ink-muted)]">
              {sceneLabel}
            </div>
            <div className="text-[0.8125rem] text-[var(--ink-secondary-text)] leading-relaxed">
              {frame || 'Grammar or function cue. No picture needed.'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const supportingLine =
    !hideWordText && cue.visualHook
      ? `${sceneLabel} — ${cue.visualHook}`
      : sceneLabel;

  return (
    <div
      className={`rounded-[14px] border border-[var(--divider)] bg-[var(--bg)]/80 ${
        compact ? 'px-3 py-2.5' : 'px-4 py-3'
      } ${className}`}
    >
      <div
        className={`flex items-center gap-3.5 ${
          hideEnglishLabel ? 'justify-center' : ''
        }`}
      >
        <span
          className={`shrink-0 leading-none select-none ${
            compact ? 'text-[2.5rem]' : 'text-[3rem]'
          }`}
          aria-hidden="true"
        >
          {cue.glyph}
        </span>
        {!hideEnglishLabel && (
          <div className="min-w-0 text-left">
            <div
              className={`text-[var(--ink-secondary-text)] leading-snug ${
                compact ? 'text-xs' : 'text-[0.8125rem]'
              }`}
            >
              {supportingLine}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
