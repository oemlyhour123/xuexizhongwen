import { ArrowRight, Check, CheckCircle2, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { playMandarinAudio } from '../lib/audio.ts';
import type { AppSettings } from '../lib/db.ts';
import type { ComponentChoiceTile, ComponentPuzzle } from '../lib/hanziGuidedPractice.ts';
import { ToneColoredWord } from './ToneText.tsx';

export interface GuidedBuildStepProps {
  puzzle: ComponentPuzzle;
  voiceGender: AppSettings['voiceGender'];
  toneColors: boolean;
  onAdvance: () => void;
}

const TONE_JADE = 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]';
const TONE_SEAL = 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)]';

export function GuidedBuildStep({ puzzle, voiceGender, toneColors, onAdvance }: GuidedBuildStepProps) {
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
    if (ok) void playMandarinAudio({ text: puzzle.contextWord, voice: voiceGender });
  };

  const handleRetry = () => {
    setSlots(Array.from({ length: slotCount }, () => null));
    setStatus('idle');
  };

  const renderSlot = (idx: number) => {
    const placed = slots[idx];
    const expected = puzzle.slots[idx];
    const surround = puzzle.layout === 'surround' && slotCount === 2;
    const tone = status === 'correct'
      ? TONE_JADE
      : status === 'wrong' && placed && expected && placed.glyph !== expected.glyph
        ? TONE_SEAL
        : 'border-transparent';
    const layout = surround
      ? idx === 0
        ? 'absolute inset-0 flex items-start justify-start p-3.5'
        : 'absolute inset-11 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)]/90 flex items-center justify-center'
      : 'h-full w-full flex items-center justify-center';
    return (
      <button
        key={idx}
        type="button"
        onClick={() => handleSlot(idx)}
        disabled={!placed || locked}
        aria-label={`Slot ${idx + 1} of ${slotCount}${placed ? `: ${placed.glyph}` : ' (empty)'}`}
        className={`${layout} ${tone} rounded-xl ${placed ? 'cursor-pointer' : 'cursor-default'}`}
      >
        {placed ? (
          <span className={`font-hanzi font-bold leading-none ${slotCount >= 3 ? 'text-3xl' : 'text-4xl'}`}>
            {placed.glyph}
          </span>
        ) : (
          <span
            className={`${
              slotCount >= 3 ? 'h-9 w-9' : idx === 0 ? 'h-10 w-10' : 'h-12 w-12'
            } rounded-xl border-2 border-dashed border-[var(--border)]`}
          />
        )}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="relative max-w-[260px] w-full aspect-square mx-auto rounded-2xl border-2 border-[var(--border)] bg-[var(--bg)] overflow-hidden editorial-sheet">
        {slotCount >= 3 ? (
          puzzle.layout === 'top-bottom' ? (
            <div
              className="grid divide-y divide-[var(--border)] h-full"
              style={{ gridTemplateRows: `repeat(${slotCount}, minmax(0, 1fr))` }}
            >
              {puzzle.slots.map((_, idx) => renderSlot(idx))}
            </div>
          ) : (
            <div className="grid grid-cols-2 grid-rows-2 divide-x divide-y divide-[var(--border)] h-full">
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
              <div className="grid grid-cols-2 divide-x divide-[var(--border)] h-full">
                {renderSlot(0)}
                {renderSlot(1)}
              </div>
            )}
            {puzzle.layout === 'top-bottom' && (
              <div className="grid grid-rows-2 divide-y divide-[var(--border)] h-full">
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

      {slotCount >= 3 && (
        <p className="text-center text-xs text-[var(--ink-muted)]">
          Place all {slotCount} components in order ({slots.filter(Boolean).length} / {slotCount})
        </p>
      )}

      <div className="flex flex-wrap justify-center gap-2.5">
        {puzzle.choices.map((tile) => {
          const used = slots.some((s) => s?.id === tile.id);
          return (
            <button
              key={tile.id}
              type="button"
              disabled={used || locked}
              onClick={() => handleChoice(tile)}
              className={`min-w-[52px] min-h-[52px] px-3 rounded-2xl border-2 font-hanzi text-2xl font-bold flex items-center justify-center ${
                used
                  ? 'border-[var(--border)] bg-[var(--surface)] opacity-40 cursor-default'
                  : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--jade)] cursor-pointer disabled:cursor-default'
              }`}
            >
              {tile.glyph}
            </button>
          );
        })}
      </div>

      {status === 'correct' && (
        <div className="panel-reveal rounded-2xl border-2 border-[var(--jade)] bg-[var(--jade-soft)] p-4 text-[var(--jade-text)] space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <ToneColoredWord text={puzzle.char} tones={[puzzle.tone]} enabled={toneColors} className="font-hanzi text-3xl font-bold" />
            <span className="text-sm font-semibold">{puzzle.pinyin} · {puzzle.gloss}</span>
          </div>
          <ul className="space-y-1 text-sm">
            {puzzle.slots.map((part) => (
              <li key={part.id}>
                <span className="font-hanzi font-bold">{part.glyph}</span>{' '}
                <span className="capitalize font-semibold">{part.role}</span> — {part.hint}
              </li>
            ))}
          </ul>
          <p className="text-sm leading-relaxed">{puzzle.etymologyNote}</p>
        </div>
      )}

      {status === 'wrong' && (
        <div className="panel-reveal rounded-2xl border-2 border-[var(--seal)] bg-[var(--seal-soft)] p-4 text-[var(--seal-text)] space-y-2">
          <p className="text-sm font-semibold">Not quite — make sure all {slotCount} parts match their roles:</p>
          <ul className="space-y-1 text-sm">
            {puzzle.slots.map((part) => (
              <li key={part.id}>
                <span className="capitalize font-semibold">{part.role}</span> — {part.hint}
              </li>
            ))}
          </ul>
        </div>
      )}

      {status === 'idle' && (
        <button
          type="button"
          onClick={handleCheck}
          disabled={!allFilled}
          className="min-h-[48px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--jade-fill)] text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Check className="h-5 w-5" aria-hidden="true" /> Check
        </button>
      )}

      {status === 'correct' && (
        <button
          type="button"
          onClick={onAdvance}
          className="min-h-[48px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--jade-fill)] text-white font-semibold"
        >
          Continue <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </button>
      )}

      {status === 'wrong' && (
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleRetry}
            className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[var(--border)] bg-[var(--surface)] font-semibold"
          >
            <RotateCcw className="h-5 w-5" aria-hidden="true" /> Try Again
          </button>
          <button
            type="button"
            onClick={onAdvance}
            className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[var(--border)] bg-[var(--surface)] font-semibold"
          >
            Continue
          </button>
        </div>
      )}
    </div>
  );
}
