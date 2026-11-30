import { config } from '../../config';
import { AppError, ConflictError, NotFoundError, AuthorizationError } from '../../shared/errors/AppError';
import type { ExtractionMetadata } from '../document-processing/document-processing.types';
import type { Document, DocumentChunk } from '@prisma/client';
import { chunkingRepository as repository } from './chunking.repository';
import { documentChunkingService } from './services/document-chunking.service';
import { assertUsableExtraction } from './services/chunk-validation.service';
import type {
  ChunkListResult,
  ChunkMode,
  ChunkResponse,
  ChunkSourceMetadata,
  ChunkingStatusResponse,
  ListChunksParams,
} from './chunking.types';

/** In-process guard; a future queue/worker can replace it with a distributed lease. */
const activeChunking = new Set<string>();

const toStatusResponse = (document: Document): ChunkingStatusResponse => ({
  documentId: document.id,
  chunkingStatus: document.chunkingStatus,
  chunkCount: document.chunkCount,
  totalChunkTokens: document.totalChunkTokens,
  chunkingStartedAt: document.chunkingStartedAt,
  chunkingCompletedAt: document.chunkingCompletedAt,
  chunkingError: document.chunkingError,
});

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const defaultMetadata = (): ChunkSourceMetadata => ({ sourceFormat: 'unknown', boundaryStrategy: 'character' });

const toChunkResponse = (chunk: DocumentChunk): ChunkResponse => ({
  id: chunk.id,
  documentId: chunk.documentId,
  organizationId: chunk.organizationId,
  workspaceId: chunk.workspaceId,
  chunkIndex: chunk.chunkIndex,
  content: chunk.content,
  tokenCount: chunk.tokenCount,
  characterCount: chunk.characterCount,
  pageNumber: chunk.pageNumber,
  pageStart: chunk.pageStart,
  pageEnd: chunk.pageEnd,
  sectionTitle: chunk.sectionTitle,
  headingPath: isStringArray(chunk.headingPath) ? chunk.headingPath : [],
  metadata: chunk.metadata && typeof chunk.metadata === 'object' && !Array.isArray(chunk.metadata)
    ? (chunk.metadata as unknown as ChunkSourceMetadata)
    : defaultMetadata(),
  createdAt: chunk.createdAt,
  updatedAt: chunk.updatedAt,
});

export const chunkingService = {
  /**
   * Authorizes, claims and schedules chunk generation. Returns immediately; the
   * chunks are generated on the next event-loop tick.
   */
  async enqueue(documentId: string, userId: string, mode: ChunkMode): Promise<ChunkingStatusResponse> {
    const document = await repository.findAccessibleById(documentId, userId);
    if (!document) throw new NotFoundError('Document');
    if (document.organizationId !== document.workspace.organizationId) {
      throw new AuthorizationError('Document organization and workspace do not match');
    }
    if (document.status !== 'UPLOADED') {
      throw new AppError('DOCUMENT_NOT_UPLOADED', 'Only uploaded documents can be chunked.', 409);
    }

    assertUsableExtraction(document);

    if (activeChunking.has(documentId)) {
      throw new ConflictError('Chunk generation is already running for this document');
    }

    const staleBefore = new Date(Date.now() - config.chunking.timeoutMs * 2);
    const claimed = await repository.claim(documentId, mode, staleBefore);
    if (!claimed) {
      throw new ConflictError(
        mode === 'retry'
          ? 'This document cannot be retried. Only failed or stale chunking jobs are eligible.'
          : 'Chunking has already been started for this document'
      );
    }

    activeChunking.add(documentId);
    setImmediate(() => {
      void chunkingService.runChunking(documentId).finally(() => {
        activeChunking.delete(documentId);
      });
    });

    return toStatusResponse({
      ...document,
      chunkingStatus: 'PROCESSING',
      chunkingStartedAt: new Date(),
      chunkingCompletedAt: null,
      chunkingError: null,
      chunkCount: null,
      totalChunkTokens: null,
    });
  },

  /** Worker boundary: no Express dependencies; safe to call from a future background worker. */
  async runChunking(documentId: string): Promise<void> {
    const startedAt = Date.now();

    try {
      const document = await repository.findById(documentId);
      if (!document || document.deletedAt || document.status !== 'UPLOADED') {
        throw new AppError('DOCUMENT_UNAVAILABLE', 'The document is no longer available for chunking.', 409);
      }

      const text = assertUsableExtraction(document);
      const result = documentChunkingService.chunkDocument({
        extension: document.extension,
        text,
        extractionMetadata: document.extractionMetadata as ExtractionMetadata | null | undefined,
      });

      if (Date.now() - startedAt > config.chunking.timeoutMs) {
        throw new AppError('CHUNKING_TIMEOUT', 'Document chunking exceeded the configured timeout.', 504);
      }

      await repository.replace(documentId, {
        organizationId: document.organizationId,
        workspaceId: document.workspaceId,
        chunks: result.chunks,
        totalTokenCount: result.stats.totalTokenCount,
      });

      console.info(`[chunking] completed ${documentId} (${result.stats.chunkCount} chunks, ${result.stats.totalTokenCount} estimated tokens)`);
    } catch (error) {
      const appError = error instanceof AppError
        ? error
        : new AppError('CHUNKING_FAILED', 'Document chunking failed.', 500);

      try {
        await repository.fail(documentId, appError.code, appError.message);
      } catch (persistError) {
        console.error(`[chunking] could not persist failure for ${documentId}:`, persistError instanceof Error ? persistError.message : 'unknown error');
      }

      // Never log document content or raw library stack traces.
      console.error(`[chunking] failed ${documentId}: ${appError.code}: ${appError.message}`);
    }
  },

  async getStatus(documentId: string, userId: string): Promise<ChunkingStatusResponse> {
    const document = await repository.findAccessibleById(documentId, userId);
    if (!document) throw new NotFoundError('Document');
    return toStatusResponse(document);
  },

  async listChunks(documentId: string, userId: string, params: ListChunksParams): Promise<ChunkListResult> {
    const document = await repository.findAccessibleById(documentId, userId);
    if (!document) throw new NotFoundError('Document');
    return repository.listForDocument(document.id, params);
  },

  async getChunk(documentId: string, chunkId: string, userId: string): Promise<ChunkResponse> {
    const document = await repository.findAccessibleById(documentId, userId);
    if (!document) throw new NotFoundError('Document');

    const chunk = await repository.findForDocument(document.id, chunkId);
    if (!chunk) throw new NotFoundError('Chunk');

    return toChunkResponse(chunk);
  },
};
