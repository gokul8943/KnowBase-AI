import { config } from '../../config';

/**
 * Phase 5 sizing rules:
 * - chunkSize / minChunkSize / maxChunkSize / chunkOverlap are CHARACTER counts.
 * - maxEstimatedTokens is a provider-independent safety ceiling for future embedding models.
 *   It is compared against `tokenCount`, never against `characterCount`.
 */
export type ChunkingConfig = typeof config.chunking;

export const chunkingConfig: ChunkingConfig = config.chunking;

export const resolveChunkingConfig = (overrides: Partial<ChunkingConfig> = {}): ChunkingConfig => ({
  ...chunkingConfig,
  ...overrides,
});

/** Character equivalent of the estimated-token ceiling. */
export const tokenCharacterCap = (options: ChunkingConfig): number =>
  Math.max(options.minChunkSize, Math.floor(options.maxEstimatedTokens * options.charsPerToken));

/** Greedy packing target: normally CHUNK_SIZE, lowered when the token ceiling is tighter. */
export const packingLimit = (options: ChunkingConfig): number =>
  Math.min(options.chunkSize, tokenCharacterCap(options));

/** Absolute character ceiling for one chunk. */
export const effectiveChunkLimit = (options: ChunkingConfig): number =>
  Math.min(options.maxChunkSize, tokenCharacterCap(options));
