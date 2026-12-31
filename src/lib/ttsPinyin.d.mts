export const TTS_MAX_PINYIN_LENGTH: number;
export function sanitizeTtsPinyin(raw: string | null | undefined): string | null;
export function toAzureSapiPinyin(pinyin: string, textOrHanCount?: string | number): string;
export function validateTtsPinyin(raw: string | null | undefined, text: string): string | null;
