import { getLessonById, LEXEME_MAP, resolveCharacterLexemeId } from '../data/curriculum.ts';
import { shiftPinyinTone } from '../data/quizBank.ts';
import { derivePinyinAndTones } from '../data/wordLexicon.ts';
import type { GuidedPracticeItem } from './guidedVocabularyPractice.ts';
import { getLessonVocabulary } from './lessonVocabulary.ts';
import type { buildPracticeMistakesSummary } from './practiceMistakes.ts';
import { getWordAudioMetadata } from './audio.ts';
import { shuffleSeeded, hashString } from './quizEngine.ts';
import type { LessonStudyContext } from './studyContext.ts';

function toneQuestion(id: string, target: GuidedPracticeItem['target']): GuidedPracticeItem {
  const options = [...new Set([target.pinyin, ...[1, 2, 3].map((shift) => shiftPinyinTone(target.pinyin, shift))])];
  return {
    id, kind: 'listening', target,
    prompt: 'Play the audio and choose the pinyin you hear.',
    options: options.length > 1 ? shuffleSeeded(options, hashString(id)) : [],
    answer: target.pinyin || target.word,
  };
}

export function buildListeningPractice(context: LessonStudyContext): GuidedPracticeItem[] {
  const vocabulary = getLessonVocabulary(context.bookId, context.lessonNumber);
  if (!vocabulary) return [];
  const targets = [
    ...vocabulary.newWords.filter(({ source }) => source !== 'compound'),
    ...[...vocabulary.introduced, ...vocabulary.reused, ...vocabulary.supplementary]
      .map(({ char, tone, ...entry }) => ({ ...entry, word: char, tones: [tone] })),
  ];
  const items = new Map<string, GuidedPracticeItem>();
  for (const target of targets) {
    if (!target.pinyin || items.has(target.word)) continue;
    const item = toneQuestion('listen:' + target.word, target);
    if (item.options.length) items.set(target.word, item);
    if (items.size >= 6) break;
  }
  return [...items.values()];
}

export function buildMistakePractice({
  quizMistakes, reviewMistakes,
}: ReturnType<typeof buildPracticeMistakesSummary>): GuidedPracticeItem[] {
  const questionItems = quizMistakes.map(({ quizId, variant, question }): GuidedPracticeItem => {
    const id = JSON.stringify([quizId, variant, question.id]);
    const audio = question.audioText?.trim() ?? '';
    const audioLexeme = question.lexemeId ? LEXEME_MAP.get(question.lexemeId) : undefined;
    const audioMetadata = getWordAudioMetadata(audio, audioLexeme);
    const pair = question.pairs?.[0];
    const answer = pair?.right ?? question.zaojuModels?.[0] ?? question.answer;
    const choices = pair
      ? shuffleSeeded(question.pairs?.map(({ right }) => right) ?? [], hashString(id))
      : question.options ?? [];
    const options = [...new Set(choices)];
    const passage = [question.passageTitle, question.passageText].filter(Boolean).join('\n');
    return {
      id, kind: 'quiz-question',
      prompt: pair ? 'Choose the matching answer.' : question.prompt,
      detail: pair
        ? [pair.left, pair.leftSub].filter(Boolean).join(' · ')
        : [question.promptZh, question.detail, question.chunks?.join(' / ')].filter(Boolean).join(' · '),
      passage,
      explanation: question.explanation,
      options: options.length > 1 && options.includes(answer) ? options : [],
      answer,
      target: {
        word: audio,
        en: '',
        lexemeId: audioMetadata.lexemeId,
        pinyin: audioMetadata.expectedPinyin ?? '',
        tones: audioMetadata.tones ?? [],
      },
    };
  });
  const reviewItems = reviewMistakes.map(({ lexeme, tracks }): GuidedPracticeItem => {
    const { lexemeId, word, pinyin, tones, gloss } = lexeme;
    const target = { lexemeId, word, pinyin, tones, en: gloss };
    if (tracks.includes('recognition')) return toneQuestion('card:' + lexemeId, target);
    return {
      id: 'card:' + lexemeId, kind: 'quiz-question', target, options: [],
      prompt: 'Picture the character or write it on paper, then check the model.',
      detail: [pinyin, gloss].filter(Boolean).join(' · '),
      answer: word,
    };
  });
  // Interleave quiz and card items so a short round can draw from both sources.
  return Array.from({ length: Math.max(questionItems.length, reviewItems.length) }, (_, index) =>
    [questionItems[index], reviewItems[index]].filter((item): item is GuidedPracticeItem => Boolean(item)),
  ).flat();
}

export function getPracticeSpeakingPrompts(context: LessonStudyContext) {
  if (context.readingMode === 'full-reader') {
    const lesson = getLessonById(context.canonicalLessonId);
    const prompts = [...lesson.keySentences, ...lesson.dialogue].map(({ tokens, translation }) => ({
      text: tokens.map(({ text }) => text).join(''),
      pinyin: tokens.map(({ pinyin, sandhi }) => sandhi || pinyin).filter(Boolean).join(' '),
      translation,
    }));
    return [...new Map(prompts.filter(({ text }) => {
      const count = (text.match(/\p{Script=Han}/gu) ?? []).length;
      return count > 0 && count <= 24;
    }).map((prompt) => [prompt.text, prompt])).values()].slice(0, 4);
  }
  if (context.keySentence) {
    return [{
      text: context.keySentence,
      pinyin: derivePinyinAndTones(context.keySentence).pinyin,
      translation: context.keySentenceEn,
    }];
  }
  return context.targetChars.slice(0, 4).map((char) => {
    const lexeme = LEXEME_MAP.get(resolveCharacterLexemeId(char) ?? '');
    return { text: char, pinyin: lexeme?.pinyin ?? derivePinyinAndTones(char).pinyin, translation: lexeme?.gloss };
  });
}
