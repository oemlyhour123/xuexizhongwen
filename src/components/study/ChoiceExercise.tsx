import { Check, ChevronRight, Volume2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { playMandarinAudio, type VoiceGender } from '../../lib/audio.ts';
import type { ChoicePhase, GuidedPracticeItem } from '../../lib/guidedVocabularyPractice.ts';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import { Button, IconButton } from '../ui/index.ts';

interface ChoiceExerciseProps {
  item: GuidedPracticeItem;
  phase: Exclude<ChoicePhase, 'complete'>;
  selected: string | null;
  scriptMode: ScriptMode;
  voice: VoiceGender;
  beforeAudio?: () => void;
  onSelect: (option: string) => void;
  onCheck: () => void;
  onSkip: () => void;
  onContinue: () => void;
}

const instructions = {
  pronunciation: 'Select the correct pronunciation',
  meaning: 'Select the correct meaning',
  cloze: 'Choose the missing word',
  listening: 'Listen for the tones',
  'quiz-question': 'Try this one again',
};

export function ChoiceExercise({
  item, phase, selected, scriptMode, voice, beforeAudio, onSelect, onCheck, onSkip, onContinue,
}: ChoiceExerciseProps) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const [audioError, setAudioError] = useState('');
  const checked = phase === 'checked';
  const correct = selected === item.answer;
  const cloze = item.kind === 'cloze';
  const listen = item.kind === 'listening';
  const quizQuestion = item.kind === 'quiz-question';
  const hasAudio = Boolean(item.target.word);
  const zhLang = scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans';
  const label = (option: string) => cloze || quizQuestion ? formatScript(option, scriptMode) : option;
  const explanation = item.explanation ?? (item.kind === 'meaning'
    ? `${formatScript(item.target.word, scriptMode)} is pronounced ${item.target.pinyin}.`
    : item.target.en);

  useEffect(() => {
    if (checked) footerRef.current?.querySelector('button')?.focus();
    else headingRef.current?.focus();
  }, [item, checked]);

  const playAnswer = () => {
    beforeAudio?.();
    setAudioError('');
    void playMandarinAudio({
      text: item.target.word,
      expectedPinyin: item.target.pinyin,
      tones: item.target.tones,
      lexemeId: item.target.lexemeId,
      voice,
      preferNeural: true,
      strictCompleteWord: true,
      onError: (code, message) => { if (code !== 'interrupted') setAudioError(message); },
    });
  };

  const playPrompt = () => {
    if (!cloze) {
      playAnswer();
      return;
    }
    const example = item.target.example;
    if (!example || !checked) return;
    beforeAudio?.();
    void playMandarinAudio({
      text: example.text,
      expectedPinyin: example.pinyin,
      voice,
      preferNeural: true,
      strictCompleteWord: true,
    });
  };

  return (
    <div className="space-y-4">
      <h3 id={headingId} ref={headingRef} tabIndex={-1} className="font-songti text-xl font-semibold text-[var(--ink)] outline-none">
        {instructions[item.kind]}
      </h3>
      <div className="flex items-center gap-3">
        {hasAudio && (!cloze || checked) && (
          <IconButton label={cloze ? 'Hear the full sentence' : 'Play prompt audio'} variant="secondary" onClick={playPrompt}>
            <Volume2 className="h-5 w-5" aria-hidden="true" />
          </IconButton>
        )}
        <div className="min-w-0 flex-1 rounded-[16px] rounded-bl-sm border border-[var(--border)] bg-[var(--bg)] px-4 py-3">
          {item.passage && <p className="mb-3 whitespace-pre-line text-sm leading-relaxed">{formatScript(item.passage, scriptMode)}</p>}
          <p lang={quizQuestion || listen ? undefined : zhLang} className={`font-semibold text-[var(--ink)] ${quizQuestion || listen ? 'text-base' : cloze ? 'font-kaiti text-2xl' : 'font-kaiti text-4xl'}`}>
            {formatScript(checked && cloze ? item.target.example?.text ?? item.prompt : item.prompt, scriptMode)}
          </p>
          {cloze && <p className="mt-1 text-sm text-[var(--ink-muted)]">{item.target.example?.en}</p>}
          {item.detail && <p className="mt-1 text-sm text-[var(--ink-muted)]">{formatScript(item.detail, scriptMode)}</p>}
        </div>
      </div>
      {audioError && <p role="status" className="text-sm text-[var(--danger-text)]">{audioError}</p>}
      {item.options.length > 0 && <div role="group" aria-labelledby={headingId} className="space-y-2">
        {item.options.map((option, index) => {
          const isSelected = selected === option;
          let tone = 'border-[var(--border)] bg-[var(--surface)] enabled:hover:border-[var(--accent)]';
          if (checked && option === item.answer) tone = 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]';
          else if (checked && isSelected) tone = 'border-[var(--amber)] bg-[var(--amber-soft)] text-[var(--amber-text)]';
          else if (isSelected) tone = 'border-[var(--accent)] bg-[var(--surface-selected)]';
          return (
            <button
              key={option}
              type="button"
              aria-pressed={isSelected}
              aria-keyshortcuts={String(index + 1)}
              disabled={checked}
              onClick={() => onSelect(option)}
              className={`flex min-h-[52px] w-full items-center gap-3 rounded-[12px] border px-3 py-2 text-left shadow-[var(--shadow-subtle)] transition-[background-color,border-color] enabled:cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${tone}`}
            >
              <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-md border border-[var(--border)] text-xs font-semibold">{index + 1}</span>
              <span lang={cloze ? zhLang : undefined} className={`min-w-0 flex-1 ${cloze ? 'font-kaiti text-xl' : 'text-sm'}`}>{label(option)}</span>
              {checked && option === item.answer && <Check className="size-5 shrink-0" aria-hidden="true" />}
            </button>
          );
        })}
      </div>}
      <div aria-live="polite" aria-atomic="true">
        {checked && (
          <div className={`flex items-center gap-2 rounded-[12px] border py-2 pl-3 pr-2 ${correct
            ? 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]'
            : 'border-[var(--amber)] bg-[var(--amber-soft)] text-[var(--amber-text)]'}`}>
            <div className="min-w-0 flex-1 py-1">
              <p className="font-semibold">
                {correct ? 'Nicely done!' : selected === null ? 'Correct answer' : 'Almost — correct answer'}
                {!correct && <span lang={cloze ? zhLang : undefined}>{` · ${label(item.answer)}`}</span>}
              </p>
              {explanation && <p className="mt-1 text-sm">{explanation}</p>}
            </div>
            {hasAudio && <IconButton label="Replay answer audio" className="!text-current" onClick={playAnswer}>
              <Volume2 className="size-5" aria-hidden="true" />
            </IconButton>}
          </div>
        )}
      </div>
      <div ref={footerRef} className="flex gap-2">
        {checked ? (
          <Button variant="primary" fullWidth onClick={onContinue} trailingIcon={<ChevronRight className="size-4" />}>
            Continue
          </Button>
        ) : item.options.length === 0 ? (
          <Button variant="primary" fullWidth onClick={onSkip}>Reveal answer</Button>
        ) : (
          <>
            <Button variant="quiet" onClick={onSkip}>Skip</Button>
            <Button variant="primary" fullWidth disabled={selected === null} onClick={onCheck}>Check</Button>
          </>
        )}
      </div>
    </div>
  );
}
