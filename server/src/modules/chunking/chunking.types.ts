import type { ChunkingStatus, DocumentChunk } from '@prisma/client';
import type { ExtractionMetadata, PageOffset } from '../document-processing/document-processing.types';
import type { ChunkingConfig } from './chunking.config';

export type SourceFormat = 'pdf' | 'docx' | 'markdown' | 'txt' | 'csv' | 'unknown';

export type ChunkMode = 'chunk' | 'retry';

export interface ChunkSourceMetadata {
  sourceFormat: SourceFormat;
  /** Boundary used most recently while packing: sentence, word, paragraph or character. */
  boundaryStrategy: 'paragraph' | 'line' | 'sentence' | 'word' | 'character';
  overlapCharacters?: number;
  /** 1-based data-row numbers for CSV chunks (the header row is not counted). */
  sourceRows?: { start: number; end: number };
  columnHeaders?: string[];
  isCodeBlock?: boolean;
}

export interface TextSpan {
  text: string;
  start: number;
  end: number;
}

/** A paragraph, heading section, list block, code fence or single CSV row. */
export interface SourceBlock extends TextSpan {
  kind: 'paragraph' | 'heading' | 'list' | 'code' | 'row';
  headingPath: string[];
  sectionTitle: string | null;
  rowNumber?: number;
  columnHeaders?: string[];
}

export interface ChunkDraft {
  start: number;
  end: number;
  content: string;
  characterCount: number;
  tokenCount: number;
  headingPath: string[];
  sectionTitle: string | null;
  pageNumber: number | null;
  pageStart: number | null;
  pageEnd: number | null;
  metadata: ChunkSourceMetadata;
  /** Internal: number of leading characters reused from the previous chunk. */
  overlapCharacters: number;
}

export interface GeneratedChunk extends ChunkDraft {
  chunkIndex: number;
}

export interface ChunkingStats {
  chunkCount: number;
  totalTokenCount: number;
  totalCharacterCount: number;
}

export interface ChunkingInput {
  extension: string;
  text: string;
  extractionMetadata?: ExtractionMetadata | null;
  options?: Partial<ChunkingConfig>;
}

export interface ChunkingResult {
  chunks: GeneratedChunk[];
  stats: ChunkingStats;
}

export interface ChunkingStatusResponse {
  documentId: string;
  chunkingStatus: ChunkingStatus;
  chunkCount: number | null;
  totalChunkTokens: number | null;
  chunkingStartedAt: Date | null;
  chunkingCompletedAt: Date | null;
  chunkingError: string | null;
}

export interface ChunkResponse {
  id: string;
  documentId: string;
  organizationId: string;
  workspaceId: string;
  chunkIndex: number;
  content: string;
  tokenCount: number;
  characterCount: number;
  pageNumber: number | null;
  pageStart: number | null;
  pageEnd: number | null;
  sectionTitle: string | null;
  headingPath: string[];
  metadata: ChunkSourceMetadata;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListChunksParams {
  page: number;
  limit: number;
  pageNumber?: number;
  sectionTitle?: string;
  chunkId?: string;
}

export interface ChunkListResult {
  chunks: DocumentChunk[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export type { PageOffset };
