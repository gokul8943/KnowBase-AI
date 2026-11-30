import { AppError } from '../../../shared/errors/AppError';
import { effectiveChunkLimit, type ChunkingConfig } from '../chunking.config';
import type { GeneratedChunk } from '../chunking.types';
import { estimateTokenCount } from '../utils/token-counter';

export interface ExtractionState {
  extractionStatus: string;
  extractedText: string | null;
}

/** Reject documents that Phase 4 has not successfully extracted. */
export const assertUsableExtraction = (document: ExtractionState): string => {
  if (document.extractionStatus !== 'COMPLETED') {
    throw new AppError(
      'EXTRACTION_NOT_COMPLETED',
      'Text extraction must complete before chunks can be generated.',
      409
    );
  }

  const text = document.extractedText ?? '';
  if (!text.trim()) {
    throw new AppError('EMPTY_EXTRACTED_TEXT', 'The extracted document has no usable text to chunk.', 422);
  }

  return text;
};

/**
 * Best-effort minimum-size merge. Short chunks are joined to the previous chunk when
 * they share a section and the combined chunk still fits the character/token limits.
 */
export const mergeShortChunks = (chunks: GeneratedChunk[], options: ChunkingConfig): GeneratedChunk[] => {
  const merged = chunks.map((chunk) => ({ ...chunk }));
  const limit = effectiveChunkLimit(options);

  for (let index = merged.length - 1; index > 0; index -= 1) {
    const current = merged[index];
    const previous = merged[index - 1];

    if (current.characterCount >= options.minChunkSize) continue;
    if (current.headingPath.join('\0') !== previous.headingPath.join('\0')) continue;
    if (current.overlapCharacters >= current.content.length) continue;

    const suffix = current.content.slice(current.overlapCharacters);
    const combined = `${previous.content}\n\n${suffix}`;
    if (combined.length > limit || estimateTokenCount(combined, options.charsPerToken) > options.maxEstimatedTokens) {
      continue;
    }

    previous.content = combined;
    previous.characterCount = combined.length;
    previous.tokenCount = estimateTokenCount(combined, options.charsPerToken);
    previous.end = current.end;
    previous.pageEnd = current.pageEnd ?? previous.pageEnd;
    if (previous.pageNumber !== current.pageNumber) previous.pageNumber = null;
    previous.metadata.boundaryStrategy = current.metadata.boundaryStrategy;

    if (current.metadata.sourceRows && previous.metadata.sourceRows) {
      previous.metadata.sourceRows = {
        start: Math.min(previous.metadata.sourceRows.start, current.metadata.sourceRows.start),
        end: Math.max(previous.metadata.sourceRows.end, current.metadata.sourceRows.end),
      };
    }

    merged.splice(index, 1);
  }

  return merged;
};

/** Final guard before persistence: sizes, counts and ordering must be internally consistent. */
export const validateGeneratedChunks = (chunks: GeneratedChunk[], options: ChunkingConfig): void => {
  if (!chunks.length) {
    throw new AppError('NO_CHUNKS_GENERATED', 'No meaningful chunks could be generated.', 422);
  }

  const limit = effectiveChunkLimit(options);

  chunks.forEach((chunk, index) => {
    if (chunk.chunkIndex !== index) {
      throw new AppError('INVALID_CHUNK_INDEX', 'Generated chunk indexes are not sequential.', 500);
    }
    if (!chunk.content.trim()) {
      throw new AppError('EMPTY_CHUNK', `Chunk ${index} is empty.`, 500);
    }
    if (chunk.characterCount !== chunk.content.length) {
      throw new AppError('INVALID_CHARACTER_COUNT', 'Chunk character count is inconsistent.', 500);
    }
    if (chunk.characterCount > limit) {
      throw new AppError('CHUNK_TOO_LARGE', `Chunk ${index} exceeds the configured size limit.`, 500);
    }
    if (chunk.tokenCount !== estimateTokenCount(chunk.content, options.charsPerToken)) {
      throw new AppError('INVALID_TOKEN_COUNT', 'Chunk token estimate is inconsistent.', 500);
    }
    if (chunk.tokenCount > options.maxEstimatedTokens) {
      throw new AppError('CHUNK_TOO_MANY_TOKENS', `Chunk ${index} exceeds the estimated token ceiling.`, 500);
    }
    if (index > 0 && chunk.content === chunks[index - 1].content) {
      throw new AppError('DUPLICATE_CHUNK', `Chunk ${index} duplicates the previous chunk.`, 500);
    }
  });
};
