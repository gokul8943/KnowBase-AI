import { AppError } from '../../../shared/errors/AppError';
import { chunkingConfig, effectiveChunkLimit, resolveChunkingConfig } from '../chunking.config';
import type { ChunkingInput, ChunkingResult, GeneratedChunk, PageOffset, SourceFormat } from '../chunking.types';
import { getSourceFormat, parseDocument } from '../utils/section-parser';
import { estimateTokenCount } from '../utils/token-counter';
import { packUnits, splitIntoUnits, type TextUnit } from '../utils/text-splitter';
import { buildChunkMetadata, resolvePageRange } from './chunk-metadata.service';
import { mergeShortChunks, validateGeneratedChunks } from './chunk-validation.service';

interface ContextUnit extends TextUnit {
  pageNumber: number | null;
  headingPath: string[];
  sectionTitle: string | null;
  rowNumber?: number;
  columnHeaders?: string[];
  isCodeBlock: boolean;
}

const pageOffsetsFrom = (metadata: ChunkingInput['extractionMetadata']): PageOffset[] | undefined => {
  if (!metadata || typeof metadata !== 'object' || !Array.isArray(metadata.pages)) return undefined;
  return metadata.pages.filter(
    (page): page is PageOffset =>
      !!page &&
      typeof page.pageNumber === 'number' &&
      typeof page.startOffset === 'number' &&
      typeof page.endOffset === 'number'
  );
};

/** Split a block wherever a page boundary intersects it, keeping page metadata exact. */
const splitByPages = (
  block: { text: string; start: number; end: number },
  pages: PageOffset[] | undefined
): Array<{ text: string; start: number; end: number }> => {
  if (!pages?.length) return [{ text: block.text, start: block.start, end: block.end }];

  const pageSegments: Array<{ text: string; start: number; end: number }> = [];
  for (const page of pages) {
    const start = Math.max(block.start, page.startOffset);
    const end = Math.min(block.end, page.endOffset);
    if (end > start) {
      pageSegments.push({ text: block.text.slice(start - block.start, end - block.start), start, end });
    }
  }

  if (pageSegments.length === 0) {
    return [{ text: block.text, start: block.start, end: block.end }];
  }

  // Preserve text in gaps between page ranges rather than silently dropping it.
  const segments: Array<{ text: string; start: number; end: number }> = [];
  let cursor = block.start;
  for (const segment of [...pageSegments].sort((a, b) => a.start - b.start)) {
    if (segment.start > cursor) {
      const gap = {
        text: block.text.slice(cursor - block.start, segment.start - block.start),
        start: cursor,
        end: segment.start,
      };
      if (gap.text.trim()) segments.push(gap);
    }
    segments.push(segment);
    cursor = Math.max(cursor, segment.end);
  }
  if (cursor < block.end) {
    const gap = { text: block.text.slice(cursor - block.start), start: cursor, end: block.end };
    if (gap.text.trim()) segments.push(gap);
  }

  return segments.sort((a, b) => a.start - b.start);
};

const contextKey = (unit: ContextUnit): string =>
  [
    unit.pageNumber ?? 'none',
    ...unit.headingPath,
    unit.sectionTitle ?? '',
    unit.isCodeBlock ? 'code' : 'text',
  ].join('\u0000');

/**
 * Pure, Express-free chunking pipeline. Safe to call from an HTTP service today or a
 * background worker later. No database, storage or embedding-provider dependencies.
 */
export const documentChunkingService = {
  chunkDocument(input: ChunkingInput): ChunkingResult {
    const options = resolveChunkingConfig(input.options);
    const text = input.text;

    if (!text.trim()) {
      throw new AppError('EMPTY_EXTRACTED_TEXT', 'The extracted document has no usable text to chunk.', 422);
    }

    const format: SourceFormat = getSourceFormat(input.extension);
    const pages = pageOffsetsFrom(input.extractionMetadata);
    const parsed = parseDocument(text, format);
    const hardLimit = effectiveChunkLimit(options);

    const units: ContextUnit[] = [];
    for (const block of parsed.blocks) {
      for (const segment of splitByPages(block, pages)) {
        const pageNumber = resolvePageRange(segment.start, segment.end, pages).pageNumber;
        const blockUnits = splitIntoUnits(segment, block.kind, hardLimit);
        for (const unit of blockUnits) {
          units.push({
            ...unit,
            headingPath: block.headingPath,
            sectionTitle: block.sectionTitle,
            rowNumber: block.rowNumber,
            columnHeaders: block.columnHeaders,
            isCodeBlock: block.kind === 'code',
            pageNumber,
          });
        }
      }
    }

    if (!units.length) {
      throw new AppError('NO_CHUNKS_GENERATED', 'No meaningful chunks could be generated.', 422);
    }

    const runs = new Map<string, ContextUnit[]>();
    for (const unit of units) {
      const key = contextKey(unit);
      const run = runs.get(key) ?? [];
      run.push(unit);
      runs.set(key, run);
    }

    const sourceSpan = { text, start: 0, end: text.length };
    const drafts: GeneratedChunk[] = [];

    for (const run of runs.values()) {
      const packed = packUnits(sourceSpan, run, options);
      const first = run[0];

      for (const piece of packed) {
        const leading = piece.content.length - piece.content.trimStart().length;
        const trailing = piece.content.length - piece.content.trimEnd().length;
        const content = piece.content.slice(leading, piece.content.length - trailing);
        if (!content.trim()) continue;

        const start = piece.start + leading;
        const end = piece.end - trailing;
        const rowNumbers = run
          .filter((unit) => unit.rowNumber !== undefined && unit.start >= piece.start && unit.end <= piece.end)
          .map((unit) => unit.rowNumber as number);

        drafts.push({
          start,
          end,
          content,
          characterCount: content.length,
          tokenCount: estimateTokenCount(content, options.charsPerToken),
          headingPath: first.headingPath,
          sectionTitle: first.sectionTitle,
          ...resolvePageRange(start, end, pages),
          metadata: buildChunkMetadata({
            sourceFormat: format,
            boundaryStrategy: piece.boundaryStrategy,
            overlapCharacters: Math.max(0, Math.min(piece.overlapCharacters, content.length)),
            rowNumbers,
            columnHeaders: first.columnHeaders,
            isCodeBlock: first.isCodeBlock,
          }),
          overlapCharacters: Math.max(0, Math.min(piece.overlapCharacters, content.length)),
          chunkIndex: 0,
        });
      }
    }

    drafts.sort((a, b) => a.start - b.start || a.end - b.end);
    const merged = mergeShortChunks(drafts, options);

    if (merged.length > options.maxChunksPerDocument) {
      throw new AppError(
        'DOCUMENT_TOO_LARGE',
        'This document would produce too many chunks. Increase MAX_CHUNKS_PER_DOCUMENT or split the document.',
        413
      );
    }

    const chunks = merged.map((chunk, index) => ({ ...chunk, chunkIndex: index }));
    validateGeneratedChunks(chunks, options);

    return {
      chunks,
      stats: {
        chunkCount: chunks.length,
        totalTokenCount: chunks.reduce((sum, chunk) => sum + chunk.tokenCount, 0),
        totalCharacterCount: chunks.reduce((sum, chunk) => sum + chunk.characterCount, 0),
      },
    };
  },
};

export { chunkingConfig };
