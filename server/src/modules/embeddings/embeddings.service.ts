import { config } from '../../config';
import { AppError, AuthorizationError, ConflictError, NotFoundError } from '../../shared/errors/AppError';
import { embeddingsRepository } from './embeddings.repository';
import { geminiEmbeddingService } from './services/gemini-embedding.service';
import { vectorStoreService } from '../vector-store/vector-store.service';
import type { EmbeddingMode, EmbeddingStatusResponse, GenerateEmbeddingsResult } from './embeddings.types';
import type { Document, VectorStatus } from '@prisma/client';

const activeEmbeddings = new Set<string>();

const toStatus = (document: Document, totalChunks?: number | null): EmbeddingStatusResponse => ({
  documentId: document.id,
  embeddingStatus: document.embeddingStatus,
  embeddingModel: document.embeddingModel,
  embeddingDimensions: document.embeddingDimensions,
  embeddedChunkCount: document.embeddedChunkCount,
  totalChunks: totalChunks ?? document.chunkCount ?? null,
  embeddingStartedAt: document.embeddingStartedAt,
  embeddingCompletedAt: document.embeddingCompletedAt,
  embeddingError: document.embeddingError,
  vectorStatus: document.vectorStatus,
  vectorStoredCount: document.vectorStoredCount,
  vectorFailedCount: document.vectorFailedCount,
  vectorCompletedAt: document.vectorCompletedAt,
  vectorError: document.vectorError,
});

const assertReadyForEmbedding = (document: Document & { workspace: { organizationId: string } }) => {
  if (document.organizationId !== document.workspace.organizationId) {
    throw new AuthorizationError('Document organization and workspace do not match');
  }
  if (document.status !== 'UPLOADED') {
    throw new AppError('DOCUMENT_NOT_UPLOADED', 'Only uploaded documents can be embedded.', 409);
  }
  if (document.extractionStatus !== 'COMPLETED') {
    throw new AppError('EXTRACTION_NOT_COMPLETED', 'Text extraction must complete before embedding.', 409);
  }
  if (document.chunkingStatus !== 'COMPLETED') {
    throw new AppError('CHUNKING_NOT_COMPLETED', 'Chunking must complete before embedding.', 409);
  }
};

export const embeddingsService = {
  async enqueue(documentId: string, userId: string, mode: EmbeddingMode, force = false): Promise<EmbeddingStatusResponse> {
    const document = await embeddingsRepository.findAccessibleById(documentId, userId);
    if (!document) throw new NotFoundError('Document');

    assertReadyForEmbedding(document);

    if (activeEmbeddings.has(documentId)) {
      throw new ConflictError('Embedding generation is already running for this document');
    }

    if (!force && document.embeddingStatus === 'COMPLETED' && document.vectorStatus === 'COMPLETED') {
      return toStatus(document);
    }

    const staleBefore = new Date(Date.now() - config.embeddings.timeoutMs * 2);
    const claimed = await embeddingsRepository.claim(documentId, mode, staleBefore);
    if (!claimed) {
      throw new ConflictError('This document cannot be embedded in its current state.');
    }

    activeEmbeddings.add(documentId);
    setImmediate(() => {
      void embeddingsService.runEmbedding(documentId, force).finally(() => {
        activeEmbeddings.delete(documentId);
      });
    });

    return toStatus(
      {
        ...document,
        embeddingStatus: 'PROCESSING',
        embeddingStartedAt: new Date(),
        embeddingCompletedAt: null,
        embeddingError: null,
        vectorStatus: 'PROCESSING',
        vectorStartedAt: new Date(),
        vectorCompletedAt: null,
        vectorError: null,
      },
      document.chunkCount
    );
  },

  async runEmbedding(documentId: string, force = false): Promise<void> {
    const startedAt = Date.now();
    const { embeddings } = config;

    try {
      const document = await embeddingsRepository.findById(documentId);
      if (!document || document.deletedAt || document.status !== 'UPLOADED') {
        throw new AppError('DOCUMENT_UNAVAILABLE', 'The document is no longer available for embedding.', 409);
      }
      if (document.extractionStatus !== 'COMPLETED' || document.chunkingStatus !== 'COMPLETED') {
        throw new AppError('DOCUMENT_NOT_READY', 'Document extraction and chunking must be completed before embedding.', 409);
      }

      const chunks = await embeddingsRepository.listChunks(documentId);
      if (!chunks.length) {
        throw new AppError('NO_CHUNKS_FOUND', 'No chunks found for this document.', 422);
      }

      const validChunks = chunks.filter((c) => c.content && c.content.trim().length > 0);
      if (validChunks.length !== chunks.length) {
        throw new AppError('INVALID_CHUNK_CONTENT', 'One or more chunks contain empty content.', 422);
      }

      // Idempotency: only skip when generation metadata AND vectors are complete.
      if (
        !force &&
        document.embeddingStatus === 'COMPLETED' &&
        document.vectorStatus === 'COMPLETED' &&
        document.embeddingModel === embeddings.model &&
        document.embeddingDimensions === embeddings.dimensions &&
        document.embeddedChunkCount === validChunks.length
      ) {
        return;
      }

      // Resume safely: a partial previous run leaves successfully persisted vectors
      // in pgvector. Those chunks are skipped unless the caller explicitly forces a
      // full regeneration.
      const storedChunkIds = force
        ? new Set<string>()
        : new Set(await vectorStoreService.listStoredChunkIds(documentId));
      const targets = validChunks.filter((chunk) => !storedChunkIds.has(chunk.id));

      let processed = 0;
      for (let i = 0; i < targets.length; i += embeddings.batchSize) {
        if (Date.now() - startedAt > embeddings.timeoutMs) {
          throw new AppError('EMBEDDING_TIMEOUT', 'Embedding generation exceeded the configured timeout.', 504);
        }

        const batch = targets.slice(i, i + embeddings.batchSize).map((c) => ({
          chunkId: c.id,
          chunkIndex: c.chunkIndex,
          content: c.content,
        }));

        const records = await geminiEmbeddingService.embedBatch(batch);

        await embeddingsRepository.markChunksEmbedded({
          documentId,
          organizationId: document.organizationId,
          workspaceId: document.workspaceId,
          model: embeddings.model,
          dimensions: embeddings.dimensions,
          chunks: records.map((r) => ({ chunkId: r.chunkId, chunkIndex: r.chunkIndex })),
        });

        // Phase 7: persist the exact validated vectors per batch. A later batch
        // failure never rolls back batches that already succeeded.
        await vectorStoreService.persistValidatedBatch({
          documentId,
          organizationId: document.organizationId,
          model: embeddings.model,
          dimensions: embeddings.dimensions,
          records,
        });

        processed += records.length;
        const storedNow = await vectorStoreService.countStored(documentId);
        await embeddingsRepository.markVectorProgress(documentId, storedNow, Math.max(validChunks.length - storedNow, 0));
        console.info(`[embeddings] ${documentId} batch ${Math.floor(i / embeddings.batchSize) + 1}: ${processed}/${validChunks.length}`);
      }

      const storedCount = await vectorStoreService.countStored(documentId);
      if (storedCount !== validChunks.length) {
        throw new AppError(
          'VECTOR_STORE_INCOMPLETE',
          `Stored ${storedCount} of ${validChunks.length} expected vectors.`,
          409
        );
      }

      await embeddingsRepository.complete(documentId, {
        embeddedChunkCount: validChunks.length,
        model: embeddings.model,
        dimensions: embeddings.dimensions,
        vector: { status: 'COMPLETED', storedCount, failedCount: 0 },
      });

      console.info(`[embeddings] completed ${documentId} (${processed} chunks, ${embeddings.model}, ${embeddings.dimensions}d, ${storedCount} vectors)`);
    } catch (error) {
      const appError = error instanceof AppError ? error : new AppError('EMBEDDING_FAILED', 'Embedding generation failed.', 500);

      let storedCount: number;
      try {
        storedCount = await vectorStoreService.countStored(documentId);
      } catch {
        storedCount = 0;
      }
      const document = await embeddingsRepository.findById(documentId).catch(() => null);
      const totalChunks = document?.chunkCount ?? 0;
      const failedCount = Math.max(totalChunks - storedCount, 0);
      const vectorStatus: Extract<VectorStatus, 'COMPLETED' | 'PARTIALLY_COMPLETED' | 'FAILED'> =
        totalChunks > 0 && storedCount === totalChunks
          ? 'COMPLETED'
          : storedCount > 0
            ? 'PARTIALLY_COMPLETED'
            : 'FAILED';

      try {
        await embeddingsRepository.fail(documentId, appError.code, appError.message, {
          status: vectorStatus,
          storedCount,
          failedCount,
        });
      } catch (persistError) {
        console.error(`[embeddings] could not persist failure for ${documentId}:`, persistError instanceof Error ? persistError.message : 'unknown error');
      }
      console.error(`[embeddings] failed ${documentId}: ${appError.code}: ${appError.message}`);
    }
  },

  async getStatus(documentId: string, userId: string): Promise<EmbeddingStatusResponse> {
    const document = await embeddingsRepository.findAccessibleById(documentId, userId);
    if (!document) throw new NotFoundError('Document');
    return toStatus(document);
  },

  toGenerateResponse(status: EmbeddingStatusResponse): GenerateEmbeddingsResult {
    const totalChunks = status.totalChunks ?? 0;
    const processedChunks = status.embeddedChunkCount ?? 0;
    return {
      documentId: status.documentId,
      totalChunks,
      processedChunks,
      failedChunks: status.embeddingStatus === 'FAILED' ? Math.max(totalChunks - processedChunks, 0) : 0,
      embeddingModel: status.embeddingModel ?? config.embeddings.model,
      dimensions: status.embeddingDimensions ?? config.embeddings.dimensions,
      status: status.embeddingStatus === 'FAILED' ? 'FAILED' : 'COMPLETED',
      vectorStatus: status.vectorStatus,
      vectorsStored: status.vectorStoredCount ?? 0,
      vectorsFailed: status.vectorFailedCount ?? 0,
    };
  },
};