import { normalizeText } from './text-normalizer';

/** Single entry point for cleaning extracted text. Kept separate so it can be reused by other pipelines. */
export const cleanText = (text: string): string => normalizeText(text);

export const countWords = (text: string): number => {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
};
