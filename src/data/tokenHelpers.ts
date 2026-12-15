import type { TextToken, ToneNum, TokenSource } from '../types/curriculum.ts';

export function t(
  text: string,
  pinyin: string,
  tones: ToneNum[],
  gloss: string,
  source: TokenSource = 'book1-4',
  lexemeId?: string,
  sandhi?: string
): TextToken {
  return { text, pinyin, tones, gloss, source, lexemeId, sandhi };
}

export function p(text: string): TextToken {
  return { text, pinyin: '', tones: [], gloss: '', source: 'punct' };
}
