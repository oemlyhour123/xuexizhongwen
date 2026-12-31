export interface HanziStrokeData {
  strokes: string[];
  medians: number[][][];
  radStrokes?: number[];
}

const charDataCache = new Map<string, HanziStrokeData>();

export function loadHanziData(char: string): Promise<HanziStrokeData> {
  return new Promise((resolve, reject) => offlineCharDataLoader(char, resolve, reject));
}

export function charToHexFile(char: string): string {
  const cp = char.codePointAt(0);
  if (!cp) throw new Error(`Invalid character: ${char}`);
  return `u${cp.toString(16).toLowerCase()}.json`;
}

export function offlineCharDataLoader(
  char: string,
  onLoad: (data: HanziStrokeData) => void,
  onError: (err?: unknown) => void
): void {
  const cached = charDataCache.get(char);
  if (cached) {
    onLoad(cached);
    return;
  }

  let filename: string;
  try {
    filename = charToHexFile(char);
  } catch (err) {
    onError(err);
    return;
  }

  fetch(`/hanzi-data/${filename}`)
    .then((res) => {
      if (!res.ok) throw new Error(`Missing local stroke data for ${char} (${filename})`);
      return res.json() as Promise<HanziStrokeData>;
    })
    .then((data) => {
      charDataCache.set(char, data);
      onLoad(data);
    })
    .catch((err) => onError(err));
}
