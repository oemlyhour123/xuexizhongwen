export interface KaraokeTokenLike {
  text: string;
  source?: string;
}

/**
 * Maps an approximate spoken character offset to the index of the token that
 * should carry the moving "running box". Punctuation tokens are skipped so the
 * box always rests on a readable word.
 */
export function computeActiveTokenIndex(
  tokens: readonly KaraokeTokenLike[],
  charIndex: number
): number {
  if (tokens.length === 0) return -1;
  const totalChars = tokens.reduce((sum, tk) => sum + tk.text.length, 0);
  if (totalChars === 0) return -1;

  let target = Number.isFinite(charIndex) ? Math.floor(charIndex) : 0;
  if (target < 0) target = 0;

  const pickNonPunct = (from: number, step: 1 | -1): number => {
    for (let i = from; i >= 0 && i < tokens.length; i += step) {
      if (tokens[i].source !== 'punct') return i;
    }
    return -1;
  };

  if (target >= totalChars) {
    const last = pickNonPunct(tokens.length - 1, -1);
    return last >= 0 ? last : tokens.length - 1;
  }

  let cursor = 0;
  let hit = -1;
  for (let i = 0; i < tokens.length; i++) {
    const len = tokens[i].text.length;
    if (len === 0) continue;
    if (target >= cursor && target < cursor + len) {
      hit = i;
      break;
    }
    cursor += len;
  }
  if (hit === -1) return -1;
  if (tokens[hit].source !== 'punct') return hit;

  const forward = pickNonPunct(hit + 1, 1);
  if (forward >= 0) return forward;
  const backward = pickNonPunct(hit - 1, -1);
  return backward >= 0 ? backward : hit;
}

export function firstSpokenTokenIndex(tokens: readonly KaraokeTokenLike[]): number {
  return tokens.findIndex((tk) => tk.source !== 'punct');
}

export function charIndexFromFraction(totalChars: number, fraction: number): number {
  if (totalChars <= 0) return 0;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  return Math.min(totalChars, Math.floor(clamped * totalChars));
}
