/**
 * Provider-independent token estimate. This is intentionally NOT a tokenizer for any
 * specific embedding model: Phase 6 may use a different provider. It is a conservative
 * upper-bound-ish heuristic used for metadata and as a safety ceiling.
 *
 * - Non-CJK text: ceil(characters / charsPerToken)
 * - CJK text: roughly one token per ideograph/kana/hangul character
 */
const CJK_PATTERN = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/g;

export const estimateTokenCount = (text: string, charsPerToken: number): number => {
  if (!text) return 0;

  const cjkMatches = text.match(CJK_PATTERN);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const otherCount = text.length - cjkCount;
  const estimate = Math.ceil(otherCount / Math.max(1, charsPerToken)) + cjkCount;

  return Math.max(1, estimate);
};

export const isWithinTokenLimit = (text: string, maxTokens: number, charsPerToken: number): boolean =>
  estimateTokenCount(text, charsPerToken) <= maxTokens;
