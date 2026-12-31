import type { LessonVocabularyResult, UnitVocabularyResult } from './lessonVocabulary.ts';
import type { ToneNum } from '../types/curriculum.ts';

export type ChoiceKind = 'pronunciation' | 'meaning' | 'cloze';

interface PracticeTarget {
  word: string;
  pinyin: string;
  tones: readonly ToneNum[];
  en: string;
  lexemeId?: string;
  example?: { text: string; pinyin: string; en: string };
}

export interface GuidedPracticeItem {
  id: string;
  kind: ChoiceKind | 'listening' | 'quiz-question';
  target: PracticeTarget;
  prompt: string;
  options: readonly string[];
  answer: string;
  detail?: string;
  passage?: string;
  explanation?: string;
}

export type PracticeScope = LessonVocabularyResult | UnitVocabularyResult;

function rotate<T>(items: readonly T[], offset: number): T[] {
  const start = items.length ? offset % items.length : 0;
  return [...items.slice(start), ...items.slice(0, start)];
}

const compactLabel = (value: string) => value.normalize('NFC').trim().toLowerCase();
const meaningParts = (gloss: string) => gloss.split(';').map(compactLabel);

function buildChoice(
  kind: ChoiceKind,
  target: PracticeTarget,
  pool: readonly PracticeTarget[],
  offset: number
): GuidedPracticeItem | undefined {
  const example = target.example;
  if (kind === 'cloze' && (!example || example.text.split(target.word).length !== 2)) return;
  const labelOf = (entry: PracticeTarget) => {
    if (kind === 'meaning') return entry.en;
    if (kind === 'pronunciation') return entry.pinyin;
    return entry.word;
  };
  const answer = labelOf(target);
  if (!answer) return;
  const keyOf = (label: string) => kind === 'pronunciation'
    ? compactLabel(label).replace(/\s+/g, '')
    : compactLabel(label);
  const labels = new Set([keyOf(answer)]);
  const alternatives: string[] = [];
  const answerMeanings = meaningParts(target.en);
  for (const choice of rotate(pool, offset)) {
    const label = labelOf(choice);
    if (!label || labels.has(keyOf(label)) || choice.word === target.word) continue;
    if (kind === 'meaning' && meaningParts(label).some((part) => answerMeanings.includes(part))) continue;
    if (kind === 'cloze' && example?.text.includes(label)) continue;
    labels.add(keyOf(label));
    alternatives.push(label);
    if (alternatives.length === 3) break;
  }
  if (alternatives.length < 2) return;
  return {
    id: `${kind}:${target.word}`,
    kind,
    target,
    prompt: kind === 'cloze' && example ? example.text.replace(target.word, '＿＿') : target.word,
    options: rotate([answer, ...alternatives], offset),
    answer,
  };
}

/** Stable per scope and round number so React renders and retries keep the same questions. */
export function buildGuidedPracticeItems(scope: PracticeScope, roundNumber = 0): GuidedPracticeItem[] {
  const characters: PracticeTarget[] = [...scope.introduced, ...scope.reused, ...scope.supplementary]
    .map(({ char, tone, ...entry }) => ({ ...entry, word: char, tones: [tone] }));
  const coreWords = scope.newWords.filter((entry) => entry.source !== 'compound');
  const compounds = scope.newWords.filter((entry) => entry.source === 'compound');
  const offset = Math.max(0, Math.floor(roundNumber));
  const targets = new Map<string, PracticeTarget>();
  for (const target of [...rotate(coreWords, offset), ...rotate(compounds, offset), ...rotate(characters, offset)]) {
    if (!targets.has(target.word)) targets.set(target.word, target);
  }
  const pool = [...targets.values()];
  const wordPool = [...coreWords, ...compounds];
  const items: GuidedPracticeItem[] = [];
  const kinds: readonly ChoiceKind[] = ['pronunciation', 'meaning', 'cloze'];
  for (const [index, target] of pool.entries()) {
    for (const kind of rotate(kinds, index + offset)) {
      const item = buildChoice(kind, target, kind === 'cloze' ? wordPool : pool, index + offset);
      if (!item) continue;
      items.push(item);
      break;
    }
    if (items.length === 6) break;
  }
  return items;
}

export type ChoicePhase = 'choosing' | 'checked' | 'complete';

interface PracticeTurn {
  item: GuidedPracticeItem;
  retry: number;
}

export interface GuidedPracticeRound {
  phase: ChoicePhase;
  queue: readonly PracticeTurn[];
  selected: string | null;
  firstPassCorrect: number;
  itemCount: number;
}

export function startPracticeRound(items: readonly GuidedPracticeItem[]): GuidedPracticeRound {
  return {
    phase: items.length ? 'choosing' : 'complete',
    queue: items.map((item) => ({ item, retry: 0 })),
    selected: null,
    firstPassCorrect: 0,
    itemCount: items.length,
  };
}

export function selectPracticeOption(round: GuidedPracticeRound, option: string): GuidedPracticeRound {
  if (round.phase !== 'choosing' || !round.queue[0]?.item.options.includes(option)) return round;
  return { ...round, selected: option };
}

export function checkPracticeAnswer(round: GuidedPracticeRound, skip = false): GuidedPracticeRound {
  if (round.phase !== 'choosing' || (!skip && round.selected === null)) return round;
  const turn = round.queue[0];
  const correct = !skip && round.selected === turn.item.answer;
  return {
    ...round,
    phase: 'checked',
    selected: skip ? null : round.selected,
    firstPassCorrect: round.firstPassCorrect + (correct && turn.retry === 0 ? 1 : 0),
  };
}

export function advancePracticeRound(round: GuidedPracticeRound): GuidedPracticeRound {
  if (round.phase !== 'checked') return round;
  const [turn, ...remaining] = round.queue;
  if (turn.item.options.length > 0 && round.selected !== turn.item.answer && turn.retry < 2) {
    remaining.push({ item: turn.item, retry: turn.retry + 1 });
  }
  return {
    ...round,
    queue: remaining,
    phase: remaining.length ? 'choosing' : 'complete',
    selected: null,
  };
}
