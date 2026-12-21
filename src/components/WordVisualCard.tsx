import {
  BookOpen,
  Car,
  Hand,
  Landmark,
  Leaf,
  MessageSquare,
  PawPrint,
  Rocket,
  Shirt,
  ShoppingBag,
  Stethoscope,
  Utensils,
} from 'lucide-react';
import { getWordVisualCue, type VisualCategory } from '../data/wordVisuals.ts';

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

const CATEGORY_STYLE: Record<
  VisualCategory,
  { Icon: typeof ShoppingBag; accent: string; soft: string }
> = {
  commerce: { Icon: ShoppingBag, accent: 'text-[var(--seal-text)]', soft: 'bg-[var(--seal-soft)]' },
  food: { Icon: Utensils, accent: 'text-[var(--amber-text)]', soft: 'bg-[var(--amber-soft)]' },
  transport: { Icon: Car, accent: 'text-[var(--seal-text)]', soft: 'bg-[var(--seal-soft)]' },
  nature: { Icon: Leaf, accent: 'text-[var(--jade-text)]', soft: 'bg-[var(--jade-soft)]' },
  animal: { Icon: PawPrint, accent: 'text-[var(--amber-text)]', soft: 'bg-[var(--amber-soft)]' },
  school: { Icon: BookOpen, accent: 'text-[var(--jade-text)]', soft: 'bg-[var(--jade-soft)]' },
  clothing: { Icon: Shirt, accent: 'text-[var(--seal-text)]', soft: 'bg-[var(--seal-soft)]' },
  space: { Icon: Rocket, accent: 'text-[var(--jade-text)]', soft: 'bg-[var(--jade-soft)]' },
  heritage: { Icon: Landmark, accent: 'text-[var(--amber-text)]', soft: 'bg-[var(--amber-soft)]' },
  body: { Icon: Stethoscope, accent: 'text-[var(--seal-text)]', soft: 'bg-[var(--seal-soft)]' },
  action: { Icon: Hand, accent: 'text-[var(--jade-text)]', soft: 'bg-[var(--jade-soft)]' },
  grammar: {
    Icon: MessageSquare,
    accent: 'text-[var(--ink-muted)]',
    soft: 'bg-[var(--surface-muted)]',
  },
};

/**
 * Calm dual-coding card. Concrete items show a category badge + emoji glyph +
 * scene; abstract items show a grammar/usage frame and no picture.
 *
 * When `hideWordText` is true no Hanzi is rendered anywhere (target word,
 * radical, or embedded examples), so card fronts never leak the answer.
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
        className={`rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-muted)] ${
          compact ? 'px-2.5 py-2' : 'px-3 py-2.5'
        } ${className}`}
      >
        <div className="flex items-start gap-2">
          <MessageSquare
            className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--ink-muted)]"
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-0.5">
            <div className="text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
              {sceneLabel}
            </div>
            <div
              className={`text-[var(--ink-muted)] leading-relaxed ${
                compact ? 'text-[0.6875rem]' : 'text-xs'
              }`}
            >
              {frame || 'Grammar or function cue. No picture needed.'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const { Icon, accent, soft } = CATEGORY_STYLE[cue.category];

  return (
    <div
      className={`rounded-xl border border-[var(--border)] bg-[var(--bg)] ${
        compact ? 'p-2.5' : 'p-3'
      } ${className}`}
    >
      <div className={`flex items-center gap-3 ${hideEnglishLabel ? 'justify-center' : ''}`}>
        <span
          className={`shrink-0 inline-flex items-center justify-center rounded-xl ${soft} ${accent} ${
            compact ? 'w-8 h-8' : 'w-9 h-9'
          }`}
          aria-hidden="true"
        >
          <Icon className="w-4 h-4" />
        </span>
        <span
          className={`${compact ? 'text-3xl' : 'text-4xl'} leading-none`}
          aria-hidden="true"
        >
          {cue.glyph}
        </span>
        {!hideEnglishLabel && (
          <div className="min-w-0">
            <div
              className={`font-semibold text-[var(--ink)] ${
                compact ? 'text-[0.6875rem]' : 'text-xs'
              }`}
            >
              {sceneLabel}
            </div>
            {!hideWordText && cue.visualHook && (
              <div className="text-[0.6875rem] text-[var(--ink-muted)] leading-snug">
                {cue.visualHook}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
