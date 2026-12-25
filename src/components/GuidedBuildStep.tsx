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

type SlotTuple = [ComponentChoiceTile | null, ComponentChoiceTile | null];

const TONE_JADE = 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]';
const TONE_SEAL = 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)]';

export function GuidedBuildStep({ puzzle, voiceGender, toneColors, onAdvance }: GuidedBuildStepProps) {
  const [slots, setSlots] = useState<SlotTuple>([null, null]);
  const [status, setStatus] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const locked = status === 'correct';

  const handleChoice = (tile: ComponentChoiceTile) => {
    if (locked || slots.some((s) => s?.id === tile.id)) return;
    const next: SlotTuple = [...slots];
    if (!next[0]) next[0] = tile;
    else if (!next[1]) next[1] = tile;
    else return;
    setSlots(next);
    setStatus('idle');
  };

  const handleSlot = (idx: 0 | 1) => {
    if (locked || !slots[idx]) return;
    const next: SlotTuple = [...slots];
    next[idx] = null;
    setSlots(next);
    setStatus('idle');
  };

  const handleCheck = () => {
    if (!slots[0] || !slots[1]) return;
    const ok = slots[0].glyph === puzzle.slots[0].glyph && slots[1].glyph === puzzle.slots[1].glyph;
    setStatus(ok ? 'correct' : 'wrong');
    if (ok) playMandarinAudio({ text: puzzle.contextWord, voice: voiceGender });
  };

  const handleRetry = () => { setSlots([null, null]); setStatus('idle'); };

  const renderSlot = (idx: 0 | 1) => {
    const placed = slots[idx];
    const expected = puzzle.slots[idx];
    const surround = puzzle.layout === 'surround';
    const tone = status === 'correct'
      ? TONE_JADE
      : status === 'wrong' && placed && placed.glyph !== expected.glyph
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
        aria-label={`Slot ${idx + 1}${placed ? `: ${placed.glyph}` : ''}`}
        className={`${layout} ${tone} rounded-xl ${placed ? 'cursor-pointer' : 'cursor-default'}`}
      >
        {placed ? (
          <span className="font-hanzi text-4xl font-bold leading-none">{placed.glyph}</span>
        ) : (
          <span className={`${idx === 0 ? 'h-10 w-10' : 'h-12 w-12'} rounded-xl border-2 border-dashed border-[var(--border)]`} />
        )}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="relative max-w-[260px] w-full aspect-square mx-auto rounded-2xl border-2 border-[var(--border)] bg-[var(--bg)] overflow-hidden editorial-sheet">
        {puzzle.layout === 'left-right' && (
          <div className="grid grid-cols-2 divide-x divide-[var(--border)] h-full">{renderSlot(0)}{renderSlot(1)}</div>
        )}
        {puzzle.layout === 'top-bottom' && (
          <div className="grid grid-rows-2 divide-y divide-[var(--border)] h-full">{renderSlot(0)}{renderSlot(1)}</div>
        )}
        {puzzle.layout === 'surround' && <>{renderSlot(0)}{renderSlot(1)}</>}
      </div>

      <div className="flex flex-wrap justify-center gap-2.5">
        {puzzle.choices.map((tile) => {
          const used = slots.some((s) => s?.id === tile.id);
          return (
            <button
              key={tile.id}
              type="button"
              disabled={used || locked}
              onClick={() => handleChoice(tile)}
              className={`min-w-[56px] min-h-[56px] px-3 rounded-2xl border-2 font-hanzi text-2xl font-bold flex items-center justify-center ${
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
          <p className="text-sm font-semibold">Not quite — think about what each part does:</p>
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
        <button type="button" onClick={handleCheck} disabled={!slots[0] || !slots[1]}
          className="min-h-[48px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--jade-fill)] text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed">
          <Check className="h-5 w-5" aria-hidden="true" /> Check
        </button>
      )}

      {status === 'correct' && (
        <button type="button" onClick={onAdvance}
          className="min-h-[48px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--jade-fill)] text-white font-semibold">
          Continue <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </button>
      )}

      {status === 'wrong' && (
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={handleRetry}
            className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[var(--border)] bg-[var(--surface)] font-semibold">
            <RotateCcw className="h-5 w-5" aria-hidden="true" /> Try Again
          </button>
          <button type="button" onClick={onAdvance}
            className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[var(--border)] bg-[var(--surface)] font-semibold">
            Continue
          </button>
        </div>
      )}
    </div>
  );
}
