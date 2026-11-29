import type { ExtractionStatus, ProcessingStatus } from '@prisma/client';

/** Input shared by every format-specific extractor. The buffer comes from the storage abstraction. */
export interface ExtractorInput {
  buffer: Buffer;
  mimeType: string;
  extension: string;
  originalName: string;
}

export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

export interface ExtractionResult {
  text: string;
  /** Stable identifier of the library/strategy used, stored on the document. */
  method: string;
  pages?: ExtractedPage[];
  metadata?: Record<string, unknown>;
  warnings?: string[];
}

export interface DocumentExtractor {
  readonly name: string;
  supports(input: Pick<ExtractorInput, 'mimeType' | 'extension'>): boolean;
  extract(input: ExtractorInput): Promise<ExtractionResult>;
}

export type ProcessingMode = 'process' | 'retry';

export interface ProcessingStatusResponse {
  documentId: string;
  processingStatus: ProcessingStatus;
  extractionStatus: ExtractionStatus;
  extractedTextLength: number | null;
  extractedWordCount: number | null;
  processingStartedAt: Date | null;
  processingCompletedAt: Date | null;
  extractionError: string | null;
  extractionMethod: string | null;
}

export interface ExtractedContentResponse {
  documentId: string;
  content: string;
  totalLength: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  nextOffset: number | null;
  processingStatus: ProcessingStatus;
  extractedWordCount: number | null;
  pages?: Array<{ pageNumber: number; startOffset: number; endOffset: number }>;
}

export interface PageOffset {
  pageNumber: number;
  startOffset: number;
  endOffset: number;
}

export interface ExtractionMetadata {
  pageCount?: number;
  pages?: PageOffset[];
  rowCount?: number;
  columnCount?: number;
  warnings?: string[];
  [key: string]: unknown;
}
