import type { Document, MemberRole, VectorStatus } from '@prisma/client';
import { config } from '../../config';
import { AppError, AuthorizationError, ConflictError, NotFoundError } from '../../shared/errors/AppError';
import { embeddingsRepository } from '../embeddings/embeddings.repository';
import { geminiEmbeddingService } from '../embeddings/services/gemini-embedding.service';
import { vectorStoreRepository as repository } from './vector-store.repository';
import type {
  DeleteVectorsResult,
  PersistVectorBatchInput,
  PersistVectorBatchResult,
  SimilaritySearchParams,
  SimilaritySearchResult,
  ValidatedVectorRecord,
  VectorStatsResponse,
  VectorStatusResponse,
} from './vector-store.types';

/** In-process guard; the database claim remains the cross-process guard. */
const activeVectorSync = new Set<string>();

const terminalStatuses: VectorStatus[] = ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED'];

const failedForStatus = (document: Document, totalChunks: number, storedCount: number): number => {
  if (terminalStatuses.includes(document.vectorStatus)) {
    return Math.max(totalChunks - storedCount, 0);
  }
  return document.vectorFailedCount ?? 0;
};

const assertReadyForVectors = (document: Document): void => {
  if (document.status !== 'UPLOADED') {
    throw new AppError('DOCUMENT_NOT_UPLOADED', 'Only uploaded documents can store vectors.', 409);
  }
  if (document.extractionStatus !== 'COMPLETED') {
    throw new AppError('EXTRACTION_NOT_COMPLETED', 'Text extraction must complete before vector storage.', 409);
  }
  if (document.chunkingStatus !== 'COMPLETED') {
    throw new AppError('CHUNKING_NOT_COMPLETED', 'Chunking must complete before vector storage.', 409);
  }
  if (document.chunkCount === 0) {
    throw new AppError('NO_CHUNKS_FOUND', 'No chunks found for this document.', 422);
  }
};

const assertConfiguredEmbedding = (model: string, dimensions: number): void => {
  if (model !== config.embeddings.model) {
    throw new AppError(
      'EMBEDDING_MODEL_MISMATCH',
      `Vector model ${model} does not match the configured model ${config.embeddings.model}.`,
      422
    );
  }
  if (dimensions !== config.embeddings.dimensions || dimensions !== config.vectorStore.dimensions) {
    throw new AppError(
      'VECTOR_DIMENSION_MISMATCH',
      `Vector dimensions ${dimensions} do not match the pgvector column (${config.vectorStore.dimensions}).`,
      422
    );
  }
};

const validateVectorRecords = (records: ValidatedVectorRecord[], dimensions: number): void => {
  const seenChunkIds = new Set<string>();

  records.forEach((record) => {
    if (!record.chunkId || typeof record.chunkId !== 'string') {
      throw new AppError('INVALID_VECTOR_RECORD', 'A vector is missing its chunk id.', 422);
    }
    if (seenChunkIds.has(record.chunkId)) {
      throw new AppError('DUPLICATE_VECTOR_RECORD', 'A chunk appeared more than once in the same batch.', 422);
    }
    seenChunkIds.add(record.chunkId);

    if (!Array.isArray(record.vector) || record.vector.length !== dimensions) {
      throw new AppError(
        'INVALID_VECTOR_DIMENSIONS',
        `Expected a ${dimensions}-dimension vector for chunk ${record.chunkId}.`,
        422
      );
    }
    if (!record.vector.every((value) => typeof value === 'number' && Number.isFinite(value))) {
      throw new AppError('INVALID_VECTOR_VALUE', 'A vector contains a non-finite value.', 422);
    }
  });
};

const canManageVectors = (document: Document, role: MemberRole, userId: string): boolean =>
  role === 'OWNER' || role === 'ADMIN' || document.uploadedById === userId;

const buildStatus = (
  document: Document,
  totalChunks: number,
  storedCount: number,
  model = document.embeddingModel ?? config.embeddings.model,
  dimensions = document.embeddingDimensions ?? config.embeddings.dimensions
): VectorStatusResponse => ({
  documentId: document.id,
  vectorStatus: document.vectorStatus,
  totalChunks,
  embeddedChunkCount: document.embeddedChunkCount,
  vectorStoredCount: storedCount,
  vectorFailedCount: failedForStatus(document, totalChunks, storedCount),
  embeddingModel: model,
  embeddingDimensions: dimensions,
  vectorStartedAt: document.vectorStartedAt,
  vectorCompletedAt: document.vectorCompletedAt,
  vectorError: document.vectorError,
});

const isProcessingFresh = (document: Document): boolean => {
  if (document.vectorStatus !== 'PROCESSING') return false;
  if (!document.vectorStartedAt) return false;
  return document.vectorStartedAt.getTime() > Date.now() - config.vectorStore.timeoutMs * 2;
};

const assertNotBusy = (documentId: string, document: Document): void => {
  if (activeVectorSync.has(documentId) || isProcessingFresh(document)) {
    throw new ConflictError('Vector synchronization is already running for this document');
  }
};

export const vectorStoreService = {
  /** Authorizes, claims and schedules vector synchronization. */
  async syncDocument(
    documentId: string,
    userId: string,
    options: { force?: boolean } = {}
  ): Promise<VectorStatusResponse> {
    const accessible = await repository.findAccessibleDocument(documentId, userId);
    if (!accessible) throw new NotFoundError('Document');

    const { document } = accessible;
    if (document.organizationId !== document.workspace.organizationId) {
      throw new AuthorizationError('Document organization and workspace do not match');
    }
    assertReadyForVectors(document);

    const totalChunks = document.chunkCount ?? (await repository.countChunks(document.id));
    const storedCount = await repository.countStored(document.id, config.embeddings.model);

    if (!options.force && document.vectorStatus === 'COMPLETED' && storedCount === totalChunks) {
      return buildStatus(document, totalChunks, storedCount);
    }

    assertNotBusy(document.id, document);

    const staleBefore = new Date(Date.now() - config.vectorStore.timeoutMs * 2);
    const claimed = await repository.claimSync(document.id, staleBefore);
    if (!claimed) {
      throw new ConflictError('This document cannot be synchronized in its current state.');
    }

    activeVectorSync.add(document.id);
    setImmediate(() => {
      void vectorStoreService.runSync(document.id, Boolean(options.force)).finally(() => {
        activeVectorSync.delete(document.id);
      });
    });

    return buildStatus(
      {
        ...document,
        vectorStatus: 'PROCESSING',
        vectorStartedAt: new Date(),
        vectorCompletedAt: null,
        vectorError: null,
      },
      totalChunks,
      storedCount
    );
  },

  /**
   * Worker boundary. Reuses the Phase 6 Gemini client and validator; only chunks
   * without a persisted vector are generated unless force is set.
   */
  async runSync(documentId: string, force = false): Promise<void> {
    const startedAt = Date.now();
    const { model, dimensions } = config.embeddings;
    let document: Document | null = null;
    let totalChunks = 0;

    try {
      document = await repository.findById(documentId);
      if (!document) {
        throw new AppError('DOCUMENT_UNAVAILABLE', 'The document is no longer available for vector storage.', 409);
      }
      assertReadyForVectors(document);

      const chunks = await repository.listChunks(document.id);
      totalChunks = chunks.length;
      if (!totalChunks) {
        throw new AppError('NO_CHUNKS_FOUND', 'No chunks found for this document.', 422);
      }

      const storedIds = force
        ? new Set<string>()
        : new Set(await repository.listStoredChunkIds(document.id, model));
      const targets = chunks.filter((chunk) => !storedIds.has(chunk.id));

      let processed = 0;
      for (let i = 0; i < targets.length; i += config.vectorStore.batchSize) {
        if (Date.now() - startedAt > config.vectorStore.timeoutMs) {
          throw new AppError('VECTOR_STORE_TIMEOUT', 'Vector synchronization exceeded the configured timeout.', 504);
        }

        const batch = targets
          .slice(i, i + config.vectorStore.batchSize)
          .map((chunk) => ({ chunkId: chunk.id, chunkIndex: chunk.chunkIndex, content: chunk.content }));

        // Existing Phase 6 service generates and validates vectors. This module
        // never instantiates its own Gemini client or duplicates that logic.
        const records = await geminiEmbeddingService.embedBatch(batch);

        await embeddingsRepository.markChunksEmbedded({
          documentId: document.id,
          organizationId: document.organizationId,
          workspaceId: document.workspaceId,
          model,
          dimensions,
          chunks: records.map((record) => ({ chunkId: record.chunkId, chunkIndex: record.chunkIndex })),
        });

        await vectorStoreService.persistValidatedBatch({
          documentId: document.id,
          organizationId: document.organizationId,
          model,
          dimensions,
          records,
        });

        processed += records.length;
        const storedNow = await repository.countStored(document.id, model);
        await repository.updateVectorProgress(document.id, storedNow, Math.max(totalChunks - storedNow, 0));

        console.info(
          `[vector-store] ${document.id} batch ${Math.floor(i / config.vectorStore.batchSize) + 1}: ${processed}/${targets.length}`
        );
      }

      const storedCount = await repository.countStored(document.id, model);
      if (storedCount !== totalChunks) {
        throw new AppError(
          'VECTOR_STORE_INCOMPLETE',
          `Stored ${storedCount} of ${totalChunks} expected vectors.`,
          409
        );
      }

      await embeddingsRepository.complete(document.id, {
        embeddedChunkCount: totalChunks,
        model,
        dimensions,
        vector: { status: 'COMPLETED', storedCount, failedCount: 0 },
      });

      console.info(`[vector-store] completed ${document.id} (${storedCount} vectors, ${model}, ${dimensions}d)`);
    } catch (error) {
      const appError = error instanceof AppError
        ? error
        : new AppError('VECTOR_STORE_FAILED', 'Vector storage failed.', 500);

      let storedCount = 0;
      if (document) {
        try {
          storedCount = await repository.countStored(document.id, model);
        } catch {
          storedCount = document.vectorStoredCount ?? 0;
        }
      } else {
        try {
          totalChunks = await repository.countChunks(documentId);
        } catch {
          totalChunks = 0;
        }
      }

      const failedCount = Math.max(totalChunks - storedCount, 0);
      const status: Extract<VectorStatus, 'COMPLETED' | 'PARTIALLY_COMPLETED' | 'FAILED'> =
        storedCount === totalChunks && totalChunks > 0
          ? 'COMPLETED'
          : storedCount > 0
            ? 'PARTIALLY_COMPLETED'
            : 'FAILED';

      try {
        await embeddingsRepository.fail(documentId, appError.code, appError.message, {
          status,
          storedCount,
          failedCount,
        });
      } catch (persistError) {
        console.error(
          `[vector-store] could not persist failure for ${documentId}:`,
          persistError instanceof Error ? persistError.message : 'unknown error'
        );
      }

      console.error(`[vector-store] failed ${documentId}: ${appError.code}: ${appError.message}`);
    }
  },

  /** Called by both the Phase 7 sync worker and the Phase 6 embedding pipeline. */
  async persistValidatedBatch(input: PersistVectorBatchInput): Promise<PersistVectorBatchResult> {
    assertConfiguredEmbedding(input.model, input.dimensions);
    validateVectorRecords(input.records, input.dimensions);

    const result = await repository.persistBatch(input);
    if (result.stored !== result.requested) {
      throw new AppError(
        'VECTOR_CHUNK_ASSOCIATION_FAILED',
        `${result.requested - result.stored} vector(s) did not map to a chunk in this document and organization.`,
        409
      );
    }
    return result;
  },

  async countStored(documentId: string): Promise<number> {
    return repository.countStored(documentId, config.embeddings.model);
  },

  async listStoredChunkIds(documentId: string): Promise<string[]> {
    return repository.listStoredChunkIds(documentId, config.embeddings.model);
  },

  async getStatus(documentId: string, userId: string): Promise<VectorStatusResponse> {
    const accessible = await repository.findAccessibleDocument(documentId, userId);
    if (!accessible) throw new NotFoundError('Document');

    const { document } = accessible;
    const totalChunks = document.chunkCount ?? (await repository.countChunks(document.id));
    const storedCount = await repository.countStored(document.id, config.embeddings.model);
    return buildStatus(document, totalChunks, storedCount);
  },

  async getStats(documentId: string, userId: string): Promise<VectorStatsResponse> {
    const accessible = await repository.findAccessibleDocument(documentId, userId);
    if (!accessible) throw new NotFoundError('Document');

    const { document } = accessible;
    const totalChunks = document.chunkCount ?? (await repository.countChunks(document.id));
    const storedCount = await repository.countStored(document.id, config.embeddings.model);
    const models = await repository.getModelStats(document.id);

    return {
      ...buildStatus(document, totalChunks, storedCount),
      organizationId: document.organizationId,
      models,
      isComplete: totalChunks > 0 && storedCount === totalChunks,
    };
  },

  async deleteDocumentVectors(documentId: string, userId: string): Promise<DeleteVectorsResult> {
    const accessible = await repository.findAccessibleDocument(documentId, userId);
    if (!accessible) throw new NotFoundError('Document');

    const { document, memberRole } = accessible;
    if (!canManageVectors(document, memberRole, userId)) {
      throw new AuthorizationError('You can only delete vectors for your own documents');
    }
    assertNotBusy(document.id, document);

    const deletedCount = await repository.deleteByDocument(document.id, document.organizationId);
    await repository.resetVectorState(document.id);

    return { documentId: document.id, deletedCount, vectorStatus: 'PENDING' };
  },

  async deleteChunkVector(documentId: string, chunkId: string, userId: string): Promise<DeleteVectorsResult> {
    const accessible = await repository.findAccessibleDocument(documentId, userId);
    if (!accessible) throw new NotFoundError('Document');

    const { document, memberRole } = accessible;
    if (!canManageVectors(document, memberRole, userId)) {
      throw new AuthorizationError('You can only delete vectors for your own documents');
    }
    assertNotBusy(document.id, document);

    const chunk = await repository.findChunkForDocument(document.id, chunkId, document.organizationId);
    if (!chunk) throw new NotFoundError('Chunk');

    const deletedCount = await repository.deleteByChunk(chunkId, document.id, document.organizationId);
    const totalChunks = document.chunkCount ?? (await repository.countChunks(document.id));
    const storedCount = await repository.countStored(document.id, config.embeddings.model);
    const status = storedCount === 0 ? 'PENDING' : storedCount === totalChunks ? 'COMPLETED' : 'PARTIALLY_COMPLETED';

    await repository.setVectorState(document.id, status, storedCount, Math.max(totalChunks - storedCount, 0));
    return { documentId: document.id, deletedCount, vectorStatus: status };
  },

  /**
   * Phase 8 preparation. Not routed yet; organizationId must come from the
   * authenticated server-side context, never from a request body.
   */
  async searchSimilar(params: SimilaritySearchParams): Promise<SimilaritySearchResult[]> {
    if (!params.organizationId) {
      throw new AuthorizationError('An organization context is required for vector search');
    }
    assertConfiguredEmbedding(params.model, params.dimensions);
    if (!Array.isArray(params.queryVector) || params.queryVector.length !== params.dimensions) {
      throw new AppError('INVALID_QUERY_VECTOR', `Expected a ${params.dimensions}-dimension query vector.`, 422);
    }
    if (!params.queryVector.every((value) => typeof value === 'number' && Number.isFinite(value))) {
      throw new AppError('INVALID_QUERY_VECTOR', 'Query vector contains a non-finite value.', 422);
    }
    return repository.searchSimilar(params);
  },
};
