import { ArrowRight, Check, CheckCircle2, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { playMandarinAudio } from '../lib/audio.ts';
import type { AppSettings } from '../lib/db.ts';
import type { ComponentChoiceTile, ComponentPuzzle } from '../lib/hanziGuidedPractice.ts';
import { ToneColoredWord } from './ToneText.tsx';
import { Button, InlineNotice } from './ui/index.ts';

export interface GuidedBuildStepProps {
  puzzle: ComponentPuzzle;
  voiceGender: AppSettings['voiceGender'];
  toneColors: boolean;
  onAdvance: () => void;
}

const SLOT_CORRECT =
  'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]';
const SLOT_WRONG =
  'border-[var(--danger-fill)] bg-[var(--danger-soft)] text-[var(--danger-text)]';

export function GuidedBuildStep({
  puzzle,
  voiceGender,
  toneColors,
  onAdvance,
}: GuidedBuildStepProps) {
  const slotCount = puzzle.slots.length;
  const [slots, setSlots] = useState<Array<ComponentChoiceTile | null>>(() =>
    Array.from({ length: slotCount }, () => null)
  );
  const [status, setStatus] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const locked = status === 'correct';
  const allFilled = slots.length === slotCount && slots.every((s) => s !== null);

  const handleChoice = (tile: ComponentChoiceTile) => {
    if (locked || slots.some((s) => s?.id === tile.id)) return;
    const emptyIdx = slots.findIndex((s) => s === null);
    if (emptyIdx === -1) return;
    const next = [...slots];
    next[emptyIdx] = tile;
    setSlots(next);
    setStatus('idle');
  };

  const handleSlot = (idx: number) => {
    if (locked || !slots[idx]) return;
    const next = [...slots];
    next[idx] = null;
    setSlots(next);
    setStatus('idle');
  };

  const handleCheck = () => {
    if (!allFilled) return;
    const ok = puzzle.slots.every((expected, idx) => slots[idx]?.glyph === expected.glyph);
    setStatus(ok ? 'correct' : 'wrong');
    if (ok) {
      void playMandarinAudio({
        text: puzzle.contextWord,
        voice: voiceGender,
        expectedPinyin: puzzle.contextPinyin,
        preferNeural: true,
        strictCompleteWord: true,
      });
    }
  };

  const handleRetry = () => {
    setSlots(Array.from({ length: slotCount }, () => null));
    setStatus('idle');
  };

  const renderSlot = (idx: number) => {
    const placed = slots[idx];
    const expected = puzzle.slots[idx];
    const surround = puzzle.layout === 'surround' && slotCount === 2;
    const tone =
      status === 'correct'
        ? SLOT_CORRECT
        : status === 'wrong' && placed && expected && placed.glyph !== expected.glyph
          ? SLOT_WRONG
          : placed
            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]'
            : 'border-transparent text-[var(--ink-muted)]';

    const layout = surround
      ? idx === 0
        ? 'absolute inset-0 flex items-start justify-start p-4'
        : 'absolute inset-12 rounded-[12px] border border-dashed border-[var(--border-strong)] bg-[var(--canvas-paper)] flex items-center justify-center'
      : 'h-full w-full flex items-center justify-center';

    return (
      <button
        key={idx}
        type="button"
        onClick={() => handleSlot(idx)}
        disabled={!placed || locked}
        aria-label={`Slot ${idx + 1} of ${slotCount}${placed ? `: ${placed.glyph}` : ' (empty)'}`}
        className={`${layout} ${tone} rounded-[12px] transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] ${
          placed && !locked ? 'cursor-pointer hover:bg-[var(--surface-selected)]' : 'cursor-default'
        }`}
      >
        {placed ? (
          <span
            lang="zh-Hans"
            className={`font-hanzi font-semibold leading-none ${
              slotCount >= 3 ? 'text-3xl' : 'text-[2.75rem]'
            }`}
          >
            {placed.glyph}
          </span>
        ) : (
          <span
            aria-hidden="true"
            className={`${
              slotCount >= 3 ? 'h-10 w-10' : idx === 0 ? 'h-12 w-12' : 'h-14 w-14'
            } rounded-[10px] border-2 border-dashed border-[var(--border-strong)] flex items-center justify-center text-xs font-mono tabular-nums`}
          >
            {idx + 1}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Spatial component assembly grid */}
      <div className="relative max-w-[260px] w-full aspect-square mx-auto rounded-[16px] border border-[var(--border-strong)] bg-[var(--canvas-paper)] overflow-hidden editorial-sheet">
        {slotCount >= 3 ? (
          puzzle.layout === 'top-bottom' ? (
            <div
              className="grid divide-y divide-[var(--divider)] h-full"
              style={{ gridTemplateRows: `repeat(${slotCount}, minmax(0, 1fr))` }}
            >
              {puzzle.slots.map((_, idx) => renderSlot(idx))}
            </div>
          ) : (
            <div className="grid grid-cols-2 grid-rows-2 divide-x divide-y divide-[var(--divider)] h-full">
              {puzzle.slots.map((_, idx) => (
                <div key={idx} className={idx === 0 && slotCount === 3 ? 'row-span-2' : ''}>
                  {renderSlot(idx)}
                </div>
              ))}
            </div>
          )
        ) : (
          <>
            {puzzle.layout === 'left-right' && (
              <div className="grid grid-cols-2 divide-x divide-[var(--divider)] h-full">
                {renderSlot(0)}
                {renderSlot(1)}
              </div>
            )}
            {puzzle.layout === 'top-bottom' && (
              <div className="grid grid-rows-2 divide-y divide-[var(--divider)] h-full">
                {renderSlot(0)}
                {renderSlot(1)}
              </div>
            )}
            {puzzle.layout === 'surround' && (
              <>
                {renderSlot(0)}
                {renderSlot(1)}
              </>
            )}
          </>
        )}
      </div>

      <p className="text-center text-xs text-[var(--ink-muted)] tabular-nums">
        {slotCount >= 3
          ? `Place all ${slotCount} components in order (${slots.filter(Boolean).length} / ${slotCount})`
          : 'Tap components to place them. Tap a placed slot to remove it.'}
      </p>

      {/* Choice tiles */}
      <div className="flex flex-wrap justify-center gap-2.5" aria-label="Component choices">
        {puzzle.choices.map((tile) => {
          const used = slots.some((s) => s?.id === tile.id);
          return (
            <button
              key={tile.id}
              type="button"
              disabled={used || locked}
              onClick={() => handleChoice(tile)}
              lang="zh-Hans"
              className={`min-w-[54px] min-h-[54px] px-3.5 rounded-[12px] border font-hanzi text-2xl font-semibold flex items-center justify-center transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                used
                  ? 'border-[var(--divider)] bg-[var(--surface-muted)] text-[var(--ink-muted)] cursor-default'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--surface-selected)] cursor-pointer disabled:cursor-default'
              }`}
            >
              {tile.glyph}
            </button>
          );
        })}
      </div>

      {/* Feedback */}
      {status === 'correct' && (
        <div className="panel-reveal">
          <InlineNotice tone="success">
            <div className="space-y-2">
              <div className="flex items-center gap-2.5 flex-wrap">
                <CheckCircle2 className="h-4 w-4 text-[var(--jade-text)] shrink-0" aria-hidden="true" />
                <ToneColoredWord
                  text={puzzle.char}
                  tones={[puzzle.tone]}
                  enabled={toneColors}
                  className="font-hanzi text-2xl font-bold text-[var(--ink)]"
                />
                <span className="font-pinyin text-sm font-medium text-[var(--ink)]">
                  {puzzle.pinyin} · {puzzle.gloss}
                </span>
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-[var(--ink-secondary-text)]">
                {puzzle.slots.map((part) => (
                  <li key={part.id}>
                    <span lang="zh-Hans" className="font-hanzi font-semibold text-[var(--ink)]">
                      {part.glyph}
                    </span>{' '}
                    <span className="capitalize font-medium text-[var(--ink)]">{part.role}</span> —{' '}
                    {part.hint}
                  </li>
                ))}
              </ul>
              <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                {puzzle.etymologyNote}
              </p>
            </div>
          </InlineNotice>
        </div>
      )}

      {status === 'wrong' && (
        <div className="panel-reveal">
          <InlineNotice
            tone="danger"
            title={`Not quite — match all ${slotCount} parts to their roles`}
          >
            <ul className="space-y-1 text-xs leading-relaxed">
              {puzzle.slots.map((part) => (
                <li key={part.id}>
                  <span className="capitalize font-semibold text-[var(--ink)]">{part.role}</span> —{' '}
                  {part.hint}
                </li>
              ))}
            </ul>
          </InlineNotice>
        </div>
      )}

      {/* Single clear primary action per state */}
      {status === 'idle' && (
        <Button
          variant="primary"
          size="lg"
          fullWidth
          onClick={handleCheck}
          disabled={!allFilled}
          leadingIcon={<Check className="h-4 w-4" />}
        >
          Check
        </Button>
      )}

      {status === 'correct' && (
        <Button
          variant="primary"
          size="lg"
          fullWidth
          onClick={onAdvance}
          trailingIcon={<ArrowRight className="h-4 w-4" />}
        >
          Continue
        </Button>
      )}

      {status === 'wrong' && (
        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="secondary"
            size="md"
            fullWidth
            onClick={handleRetry}
            leadingIcon={<RotateCcw className="h-4 w-4" />}
          >
            Try Again
          </Button>
          <Button variant="quiet" size="md" fullWidth onClick={onAdvance}>
            Continue
          </Button>
        </div>
      )}
    </div>
  );
}
