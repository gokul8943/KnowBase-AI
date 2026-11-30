import type { PageOffset } from '../chunking.types';
import type { ChunkSourceMetadata, SourceFormat } from '../chunking.types';

export interface PageRange {
  pageNumber: number | null;
  pageStart: number | null;
  pageEnd: number | null;
}

/**
 * Maps absolute extracted-text offsets to the page offsets produced in Phase 4.
 * A chunk that crosses pages keeps the range but no single page number.
 */
export const resolvePageRange = (start: number, end: number, pages: PageOffset[] | undefined): PageRange => {
  if (!pages?.length || end <= start) {
    return { pageNumber: null, pageStart: null, pageEnd: null };
  }

  const intersecting = pages
    .filter((page) => page.startOffset < end && page.endOffset > start)
    .sort((a, b) => a.startOffset - b.startOffset);

  if (intersecting.length === 0) {
    return { pageNumber: null, pageStart: null, pageEnd: null };
  }

  const first = intersecting[0];
  const last = intersecting[intersecting.length - 1];
  return {
    pageNumber: intersecting.length === 1 ? first.pageNumber : null,
    pageStart: Math.max(start, first.startOffset),
    pageEnd: Math.min(end, last.endOffset),
  };
};

export interface BuildMetadataInput {
  sourceFormat: SourceFormat;
  boundaryStrategy: ChunkSourceMetadata['boundaryStrategy'];
  overlapCharacters: number;
  rowNumbers?: number[];
  columnHeaders?: string[];
  isCodeBlock?: boolean;
}

export const buildChunkMetadata = (input: BuildMetadataInput): ChunkSourceMetadata => {
  const dataRows = (input.rowNumbers ?? []).filter((row) => row > 0).sort((a, b) => a - b);

  return {
    sourceFormat: input.sourceFormat,
    boundaryStrategy: input.boundaryStrategy,
    ...(input.overlapCharacters > 0 ? { overlapCharacters: input.overlapCharacters } : {}),
    ...(dataRows.length ? { sourceRows: { start: dataRows[0], end: dataRows[dataRows.length - 1] } } : {}),
    ...(input.columnHeaders?.length ? { columnHeaders: input.columnHeaders } : {}),
    ...(input.isCodeBlock ? { isCodeBlock: true } : {}),
  };
};
