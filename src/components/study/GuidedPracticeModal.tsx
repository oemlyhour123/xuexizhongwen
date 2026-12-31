import { Check, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { stopAllAudio, type VoiceGender } from '../../lib/audio.ts';
import {
  advancePracticeRound,
  buildGuidedPracticeItems,
  checkPracticeAnswer,
  selectPracticeOption,
  startPracticeRound,
  type PracticeScope,
} from '../../lib/guidedVocabularyPractice.ts';
import type { ScriptMode } from '../../lib/scriptConverter.ts';
import { isShortcutBlocked } from '../../lib/shortcutGuard.ts';
import { Sheet } from '../Sheet.tsx';
import { Button, IconButton } from '../ui/index.ts';
import { ChoiceExercise } from './ChoiceExercise.tsx';

export { buildGuidedPracticeItems } from '../../lib/guidedVocabularyPractice.ts';

interface GuidedPracticeModalProps {
  open: boolean;
  sessionId: number;
  scope: PracticeScope;
  scriptMode: ScriptMode;
  voice: VoiceGender;
  onClose: () => void;
  onComplete?: () => void;
}

export function GuidedPracticeModal({ open, sessionId, scope, scriptMode, voice, onClose, onComplete }: GuidedPracticeModalProps) {
  const titleId = useId();
  return (
    <Sheet
      open={open}
      onClose={onClose}
      variant="responsive-modal"
      titleId={titleId}
      backdropLabel="Close guided practice"
      header={
        <div className="flex items-center justify-between gap-3 border-b border-[var(--divider)] px-5 pb-2 sm:pt-2">
          <h2 id={titleId} className="font-songti text-xl font-semibold text-[var(--ink)]">Guided practice</h2>
          <IconButton label="Close guided practice" onClick={onClose}><X className="size-5" aria-hidden="true" /></IconButton>
        </div>
      }
    >
      <PracticeRound key={sessionId} open={open} scope={scope} scriptMode={scriptMode} voice={voice} onClose={onClose} onComplete={onComplete} />
    </Sheet>
  );
}

function PracticeRound({ open, scope, scriptMode, voice, onClose, onComplete }: Omit<GuidedPracticeModalProps, 'sessionId'>) {
  const [roundNumber, setRoundNumber] = useState(0);
  const [round, setRound] = useState(() => startPracticeRound(buildGuidedPracticeItems(scope)));
  const root = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLHeadingElement>(null);
  const reportedRound = useRef(-1);
  const turn = round.queue[0];
  const { phase, selected } = round;
  const select = (option: string) => setRound((current) => selectPracticeOption(current, option));
  const check = (skip = false) => setRound((current) => checkPracticeAnswer(current, skip));
  const advance = () => setRound(advancePracticeRound);

  useEffect(() => {
    if (!open) return;
    return stopAllAudio;
  }, [open, turn]);

  useEffect(() => {
    if (phase !== 'complete' || !open) return;
    summaryRef.current?.focus();
  }, [open, phase]);

  useEffect(() => {
    if (!open || phase !== 'complete' || round.itemCount === 0 || reportedRound.current === roundNumber) return;
    reportedRound.current = roundNumber;
    onComplete?.();
  }, [open, phase, round.itemCount, roundNumber, onComplete]);

  useEffect(() => {
    if (!open || phase === 'complete') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const dialog = root.current?.closest('[role="dialog"]');
      if (!dialog || !(event.target instanceof Node) || !dialog.contains(event.target)) return;
      if (isShortcutBlocked(event, { allowWhenDialogOpen: true }) || event.shiftKey) return;
      if (phase === 'choosing' && /^[1-4]$/.test(event.key)) {
        const option = turn.item.options[Number(event.key) - 1];
        if (option) {
          event.preventDefault();
          select(option);
        }
      } else if (event.key === 'Enter' && (phase === 'checked' || selected !== null)) {
        event.preventDefault();
        if (phase === 'checked') advance();
        else check();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, phase, selected, turn]);

  return (
    <div ref={root} className="space-y-4 px-5 pt-4 pb-[max(1.25rem,var(--safe-bottom))] text-[var(--ink)]">
      {phase !== 'complete' && turn ? (
        <>
          <p aria-live="polite" className="text-sm font-medium text-[var(--ink-muted)]">
            {turn.retry > 0 ? 'Try this one again' : `Item ${round.itemCount - round.queue.filter(({ retry }) => retry === 0).length + 1} of ${round.itemCount}`}
          </p>
          <ChoiceExercise
            item={turn.item}
            phase={phase}
            selected={selected}
            scriptMode={scriptMode}
            voice={voice}
            onSelect={select}
            onCheck={() => check()}
            onSkip={() => check(true)}
            onContinue={advance}
          />
        </>
      ) : (
        <>
          <div className="space-y-2 rounded-[16px] border border-[var(--jade)] bg-[var(--jade-soft)] p-5 text-[var(--jade-text)]">
            <Check className="size-6" aria-hidden="true" />
            <h3 ref={summaryRef} tabIndex={-1} className="font-songti text-2xl font-semibold outline-none">
              {round.itemCount ? 'Practice complete!' : 'No word questions yet'}
            </h3>
            <p role="status" className="text-sm">
              {round.itemCount
                ? `${round.itemCount} items practiced · ${Math.round(100 * round.firstPassCorrect / round.itemCount)}% correct on the first try`
                : 'Try another lesson or practice words across the whole unit.'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {round.itemCount > 0 && <Button onClick={() => {
              const next = roundNumber + 1;
              setRoundNumber(next);
              setRound(startPracticeRound(buildGuidedPracticeItems(scope, next)));
            }}>Practice again</Button>}
            <Button variant="primary" onClick={onClose}>Done</Button>
          </div>
        </>
      )}
    </div>
  );
}
